/* The adapter and the proposal store: what an outside message becomes, and what stops it
   becoming true on its own.

   These tests grade the two rules that make it safe to let something other than the user
   write into Hearth at all:

   - **A proposal is inert.** It names a canonical store and a payload and does nothing. The
     only path from a message to a record runs through an explicit acceptance, and an
     ambiguous reading cannot take that path however many times it is offered.
   - **Being seen twice is not being said twice.** Deduplication is by what the proposal would
     write, so re-ingesting a message finds the proposal that already exists — pending,
     accepted, or rejected — rather than proposing it again. That single rule is what makes
     idempotency and a durable dismissal the same mechanism.

   The reading rules themselves are graded in tests/external-context-interpreter.mjs, and the
   pipeline that joins the two in tests/external-context-ingestion.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const External = require('../js/domain/external-context.js');
const Email = require('../js/integrations/email-source.js');

function memoryStorage() {
  const map = new Map();
  return {
    map,
    read: key => (map.has(key) ? map.get(key) : null),
    write: (key, value) => { map.set(key, value); return true; }
  };
}

const store = (storage = memoryStorage()) => External.createExternalContextStore({ storage });

const SENT = new Date(2026, 8, 1, 9, 0, 0).getTime();

const message = (overrides = {}) => ({
  messageId: 'm-1',
  threadId: 't-1',
  from: 'Sarah Chen <sarah.chen@example.com>',
  to: 'me@example.com',
  date: SENT,
  subject: 'Dinner next week',
  body: 'We are meeting September 10 at 6 PM.',
  ...overrides
});

const itemOf = (overrides = {}) => Email.normalizeEmailMessage(message(overrides), { userAddresses: ['me@example.com'] });

const draft = (overrides = {}) => ({
  kind: External.PROPOSAL_KIND.PLAN,
  certainty: External.CERTAINTY.EXPLICIT,
  personId: '1',
  personName: 'Sarah Chen',
  summary: 'Dinner',
  mutation: { type: 'occurrence', title: 'Dinner', startDate: SENT + 86400000, participantIds: ['1'] },
  evidence: { rule: 'plan_dated_time', quote: 'We are meeting September 10 at 6 PM.' },
  ...overrides
});

// ── Normalization ────────────────────────────────────────────────────────────

test('a fixture email normalizes into the provider-neutral item everything above reads', () => {
  const item = itemOf();
  assert.equal(item.provider, 'email');
  assert.equal(item.sourceId, 'm-1');
  assert.equal(item.id, 'email:m-1');
  assert.equal(item.threadId, 't-1');
  assert.equal(item.occurredAt, SENT);
  assert.equal(item.subject, 'Dinner next week');
  assert.equal(item.sender.name, 'Sarah Chen');
  assert.equal(item.sender.address, 'sarah.chen@example.com');
  assert.equal(item.sender.role, External.PARTICIPANT_ROLE.SENDER);
  assert.equal(item.direction, External.DIRECTION.INCOMING);
  assert.ok(item.participants.some(one => one.role === External.PARTICIPANT_ROLE.RECIPIENT));
});

test('the source id is stable across ingestions, so nothing downstream renumbers', () => {
  assert.equal(itemOf().id, itemOf().id);
  assert.equal(itemOf().fingerprint, itemOf().fingerprint);
  assert.notEqual(itemOf().id, itemOf({ messageId: 'm-2' }).id);
});

test('a message with no id, or no date, is refused rather than given one', () => {
  assert.equal(itemOf({ messageId: '' }), null);
  assert.equal(itemOf({ date: null }), null);
  assert.equal(itemOf({ date: 'not a date' }), null);
  assert.equal(Email.normalizeEmailMessage(null), null);
  assert.equal(Email.normalizeEmailMessage('a string'), null);
  assert.equal(Email.normalizeEmailMessage([]), null);
});

test('a malformed item cannot be received, so nothing partial reaches the store', () => {
  const held = store();
  assert.equal(held.receive(null, [draft()]).ok, false);
  assert.equal(held.receive({ id: 'x' }, [draft()]).ok, false);
  assert.equal(held.all().length, 0);
});

test('an address the user sent is read as outgoing, and an unknown one stays unknown', () => {
  const sent = Email.normalizeEmailMessage(
    message({ from: 'Me <me@example.com>', to: 'sarah.chen@example.com' }),
    { userAddresses: ['me@example.com'] }
  );
  assert.equal(sent.direction, External.DIRECTION.OUTGOING);
  /* No user address configured means Hearth genuinely does not know which way it went, and
     saying "incoming" would be a claim it cannot support. */
  assert.equal(Email.normalizeEmailMessage(message()).direction, External.DIRECTION.UNKNOWN);
});

test('a quoted reply is left behind, so a thread does not re-propose itself every message', () => {
  const item = itemOf({ body: 'Yes, that works.\n\nOn Monday Sarah wrote:\n> We are meeting September 10 at 6 PM.' });
  assert.match(item.body, /Yes, that works/);
  assert.equal(/September 10/.test(item.body), false);
});

test('a display name that is only the address again does not become somebody called an address', () => {
  assert.deepEqual(Email.parseAddress('sarah@example.com <sarah@example.com>'), { name: null, address: 'sarah@example.com' });
  assert.deepEqual(Email.parseAddress('"Chen, Sarah" <sarah@example.com>'), { name: 'Chen, Sarah', address: 'sarah@example.com' });
  assert.equal(Email.parseAddress(''), null);
});

test('the body is bounded, because a proposal is something to review rather than an archive', () => {
  const item = itemOf({ body: 'word '.repeat(4000) });
  assert.ok(item.body.length <= External.MAX_BODY);
});

// ── The fixture provider ─────────────────────────────────────────────────────

test('the fixture provider answers the same four questions a live one would', () => {
  const provider = Email.createFixtureEmailProvider({ messages: [message(), message({ messageId: 'm-2', date: SENT + 86400000 })] });
  assert.equal(provider.canRead(), true);
  assert.equal(provider.items().length, 2);
  assert.equal(provider.items({ since: SENT + 1 }).length, 1);
  assert.equal(provider.describe().provider, 'email');
  assert.equal(provider.describe().held, 2);
});

test('a provider that cannot be read returns nothing rather than pretending it is empty', () => {
  const provider = Email.createFixtureEmailProvider({ messages: [message()], available: false });
  assert.equal(provider.canRead(), false);
  assert.equal(provider.items().length, 0);
  assert.equal(provider.describe().availability, Email.AVAILABILITY.NOT_CONNECTED);
});

test('a message the provider cannot normalize is dropped rather than held half-built', () => {
  const provider = Email.createFixtureEmailProvider({ messages: [message(), { messageId: 'no-date' }, null] });
  assert.equal(provider.items().length, 1);
});

// ── Proposal state ───────────────────────────────────────────────────────────

test('a received draft is pending, and pending is the only state that can be accepted', () => {
  const held = store();
  const received = held.receive(itemOf(), [draft()]);
  assert.equal(received.ok, true);
  assert.equal(received.created.length, 1);
  assert.equal(received.firstTime, true);
  const [proposal] = held.pending();
  assert.equal(proposal.status, External.PROPOSAL_STATUS.PENDING);
  assert.equal(proposal.acceptable, true);
  assert.equal(External.acceptability(proposal).ok, true);
});

test('accepting records which store and which record it became', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const [proposal] = held.pending();
  const accepted = held.markAccepted(proposal.id, { store: 'occurrences', recordId: 'occ-1' });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.proposal.status, External.PROPOSAL_STATUS.ACCEPTED);
  assert.deepEqual(accepted.proposal.result, { store: 'occurrences', recordId: 'occ-1' });
  assert.equal(held.pending().length, 0);
  // Terminal. A second acceptance cannot write a second record.
  assert.equal(held.markAccepted(proposal.id, { store: 'occurrences', recordId: 'occ-2' }).ok, false);
});

test('an ambiguous proposal is held, is visible, and cannot be accepted', () => {
  const held = store();
  held.receive(itemOf(), [draft({ certainty: External.CERTAINTY.AMBIGUOUS })]);
  const [proposal] = held.pending();
  assert.equal(proposal.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(proposal.acceptable, false);
  assert.equal(External.acceptability(proposal).reason, 'ambiguous_interpretation');
  assert.equal(held.markAccepted(proposal.id).ok, false);
});

test('a proposal about nobody cannot be accepted, and a journal entry needs no person', () => {
  const held = store();
  held.receive(itemOf(), [
    draft({ personId: null, personName: null }),
    draft({
      kind: External.PROPOSAL_KIND.JOURNAL, personId: null, personName: null,
      mutation: { type: 'journal_entry', day: '2026-08-29', text: 'Sarah Chen wrote: “good seeing you”' }
    })
  ]);
  const byKind = Object.fromEntries(held.pending().map(one => [one.kind, one]));
  assert.equal(External.acceptability(byKind.plan).reason, 'unresolved_person');
  assert.equal(byKind.plan.acceptable, false);
  /* A journal entry belongs to a day rather than to somebody — the distinction Phase 07 drew
     — so it is the one kind that stands without a person. */
  assert.equal(byKind.journal.acceptable, true);
});

test('rejecting keeps the answer rather than deleting the question', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const [proposal] = held.pending();
  assert.equal(held.reject(proposal.id).ok, true);
  assert.equal(held.pending().length, 0);
  assert.equal(held.find(proposal.id).status, External.PROPOSAL_STATUS.REJECTED);
  // Rejecting twice is not an error, and accepting a rejection is not a way around it.
  assert.equal(held.reject(proposal.id).alreadyRejected, true);
  assert.equal(held.markAccepted(proposal.id).ok, false);
});

test('an accepted proposal cannot be rejected out from under the record it created', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const [proposal] = held.pending();
  held.markAccepted(proposal.id, { store: 'occurrences', recordId: 'occ-1' });
  assert.equal(held.reject(proposal.id).reason, 'already_accepted');
});

// ── Idempotency and dismissal ────────────────────────────────────────────────

test('the same unchanged item ingested twice yields one proposal', () => {
  const held = store();
  const first = held.receive(itemOf(), [draft()]);
  const second = held.receive(itemOf(), [draft()]);
  assert.equal(first.created.length, 1);
  assert.equal(second.created.length, 0);
  assert.equal(second.existing.length, 1);
  assert.equal(second.firstTime, false);
  assert.equal(second.changed, false);
  assert.equal(held.all().length, 1);
  assert.equal(held.seen('email:m-1').ingestions, 2);
});

test('a rejection survives the same source being processed again, and again', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  held.reject(held.pending()[0].id);
  held.receive(itemOf(), [draft()]);
  held.receive(itemOf(), [draft()]);
  assert.equal(held.all().length, 1);
  assert.equal(held.pending().length, 0);
  assert.equal(held.all()[0].status, External.PROPOSAL_STATUS.REJECTED);
});

test('an accepted proposal is not proposed again by a later ingestion of its own message', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  held.markAccepted(held.pending()[0].id, { store: 'occurrences', recordId: 'occ-1' });
  const again = held.receive(itemOf(), [draft()]);
  assert.equal(again.created.length, 0);
  assert.equal(again.existing[0].status, External.PROPOSAL_STATUS.ACCEPTED);
  assert.equal(held.all().length, 1);
});

test('a dismissal survives a reload, because it was written rather than remembered', () => {
  const storage = memoryStorage();
  const first = store(storage);
  first.receive(itemOf(), [draft()]);
  first.reject(first.pending()[0].id);

  const second = store(storage);
  assert.equal(second.all().length, 1);
  assert.equal(second.all()[0].status, External.PROPOSAL_STATUS.REJECTED);
  second.receive(itemOf(), [draft()]);
  assert.equal(second.pending().length, 0);
});

test('a materially changed source is a new claim, and retires the pending reading it replaced', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const moved = draft({ mutation: { type: 'occurrence', title: 'Dinner', startDate: SENT + 172800000, participantIds: ['1'] } });
  const second = held.receive(itemOf({ body: 'Actually we are meeting September 11 at 6 PM.' }), [moved]);
  assert.equal(second.changed, true);
  assert.equal(second.created.length, 1);
  assert.equal(second.superseded.length, 1);
  assert.equal(held.pending().length, 1);
  assert.equal(held.pending()[0].mutation.startDate, SENT + 172800000);
  // Nothing was erased. The earlier reading is still there, saying it was replaced.
  assert.equal(held.all().length, 2);
  assert.equal(held.all().filter(one => one.status === External.PROPOSAL_STATUS.SUPERSEDED).length, 1);
});

test('an edited message does not reach back through an already accepted proposal', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const accepted = held.pending()[0];
  held.markAccepted(accepted.id, { store: 'occurrences', recordId: 'occ-1' });
  held.receive(itemOf({ body: 'Actually, September 11.' }), []);
  assert.equal(held.find(accepted.id).status, External.PROPOSAL_STATUS.ACCEPTED);
});

test('a changed message that still says the same thing changes nothing about that proposal', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const before = held.pending()[0].id;
  const second = held.receive(itemOf({ body: 'We are meeting September 10 at 6 PM. Looking forward to it!' }), [draft()]);
  assert.equal(second.changed, true);
  assert.equal(second.created.length, 0);
  assert.equal(held.pending().length, 1);
  assert.equal(held.pending()[0].id, before);
});

// ── What the record has to be able to say ────────────────────────────────────

test('a proposal names the concept, the source, the certainty, the person and the mutation', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const [proposal] = held.pending();
  assert.equal(proposal.kind, External.PROPOSAL_KIND.PLAN);
  assert.equal(proposal.itemId, 'email:m-1');
  assert.equal(proposal.provider, 'email');
  assert.equal(proposal.sourceId, 'm-1');
  assert.equal(proposal.threadId, 't-1');
  assert.equal(proposal.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(proposal.personId, '1');
  assert.equal(proposal.mutation.type, 'occurrence');
  assert.ok(proposal.summary.length > 0);
});

test('the rationale is a rule name and a quote, not a story about the decision', () => {
  const held = store();
  held.receive(itemOf(), [draft()]);
  const [proposal] = held.pending();
  assert.deepEqual(Object.keys(proposal.evidence).sort(), ['quote', 'rule']);
  assert.equal(proposal.evidence.rule, 'plan_dated_time');
  assert.match(proposal.evidence.quote, /September 10/);
});

test('a draft that cannot name a canonical concept, or what it would write, is refused', () => {
  const held = store();
  const received = held.receive(itemOf(), [
    draft({ kind: 'something_else' }),
    draft({ mutation: null }),
    draft({ mutation: 'a string' })
  ]);
  assert.equal(received.created.length, 0);
  assert.equal(held.all().length, 0);
});

test('a store that will not write reports failure and keeps nothing in memory either', () => {
  const refusing = { read: () => null, write: () => false };
  const held = External.createExternalContextStore({ storage: refusing });
  assert.equal(held.receive(itemOf(), [draft()]).reason, 'persistence_failed');
  assert.equal(held.all().length, 0);
});

test('a corrupt stored payload reads as empty rather than as half a proposal', () => {
  const storage = memoryStorage();
  storage.map.set(External.STORAGE_KEY, '{ not json');
  assert.equal(store(storage).all().length, 0);
  storage.map.set(External.STORAGE_KEY, JSON.stringify({ version: 1, proposals: [{ kind: 'plan' }], items: [] }));
  assert.equal(store(storage).all().length, 0);
});

test('the storage key is versioned, so a later shape cannot be read as this one', () => {
  assert.equal(External.STORAGE_KEY, 'hearth_external_context_v1');
  assert.equal(store().storageKey, External.STORAGE_KEY);
});
