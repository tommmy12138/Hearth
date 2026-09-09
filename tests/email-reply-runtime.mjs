/* Answering an email, over the real stores.

   The domain test grades the rules. This one grades the pipeline that carries them: the
   provider is the real fixture provider, the proposal store is Phase 08's, the attention
   projection is Phase 09's, and interactions land in the real occurrence store. What is
   worth catching here is not that each part works but that they agree — that a send the
   domain refused reached no provider, that a provider failure wrote no history, and that a
   success settled the one row that asked and nothing else.

   The clock is fixed everywhere, as it is in tests/attention.mjs, because half of what is
   under test is decided by what day it is. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);

const externalDomain = require('../js/domain/external-context.js');
globalThis.HearthExternalContextStore = externalDomain;
const replyDomain = require('../js/domain/email-reply.js');
globalThis.HearthEmailReply = replyDomain;
const interpreter = require('../js/integrations/external-context-interpreter.js');
globalThis.HearthExternalContextInterpreter = interpreter;
const ingestionModule = require('../js/integrations/external-context-ingestion.js');
globalThis.HearthExternalContextIngestion = ingestionModule;

const emailSource = require('../js/integrations/email-source.js');
const runtimeModule = require('../js/integrations/email-reply-runtime.js');
const occurrenceDomain = require('../js/domain/occurrence.js');
const attentionDomain = require('../js/domain/attention.js');

/* A Wednesday morning, local, for the reason attention.mjs gives: every boundary in the
   layers under test is a local day boundary. */
const NOW = new Date(2026, 8, 9, 9, 0, 0).getTime();
const at = when => () => when;

const PEOPLE = () => ([
  { id: 1, name: 'Jenny Alvarez', email: 'jenny@example.com' },
  { id: 2, name: 'Michael Osei', email: 'mike@example.com' },
  { id: 3, name: 'Ruth Adeyemi', email: 'ruth@example.com', archived: true }
]);

const JENNY_ASKS = {
  messageId: 'jenny-1', threadId: 'thread-dinner',
  from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
  date: NOW - 3600000,
  subject: 'Thursday',
  body: 'Hey! Are we still good for dinner Thursday at 6?'
};

function memoryStorage() {
  const map = new Map();
  return { map, read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } };
}

/* One world, from the real modules. `people` is a function so a test can take somebody out
   of Hearth between drafting and sending, which is a thing that happens. */
function world({
  messages = [JENNY_ASKS], people = PEOPLE(), now = NOW, compose = null,
  sendable = true, commitments = [], providerId = 'email-fixture'
} = {}) {
  const storage = memoryStorage();
  const clock = at(now);
  const roster = people;

  const occurrences = occurrenceDomain.createOccurrenceStore({ storage, now: clock });
  const proposalStore = externalDomain.createExternalContextStore({ storage, now: clock });
  const provider = emailSource.createFixtureEmailProvider({
    id: providerId, userAddresses: ['me@example.com'], messages, sendable, now: clock
  });
  const external = ingestionModule.createExternalContextIngestion({
    store: proposalStore, providers: [provider], getPeople: () => roster, occurrences, now: clock
  });
  external.ingest();

  const drafts = replyDomain.createReplyDraftStore({ now: clock });
  let replies = null;
  const attention = attentionDomain.createAttentionProjection({
    store: attentionDomain.createAttentionStore({ storage, now: clock }),
    getPeople: () => roster,
    getCommitments: () => commitments,
    getOccurrences: () => occurrences,
    proposals: external,
    now: clock,
    canReply: candidate => !!replies && replies.replyable(candidate)
  });
  replies = runtimeModule.createEmailReplyRuntime({
    drafts, providers: [provider], proposals: external, attention,
    getPeople: () => roster, occurrences,
    commitments: { unresolved: ({ personId }) => commitments.filter(one => String(one.personId) === String(personId)) },
    getUserName: () => 'Tommy', compose, now: clock
  });

  return { storage, occurrences, proposalStore, provider, external, drafts, attention, replies, roster };
}

const rowFor = world_ => world_.attention.surfaced({ limit: 25 })
  .find(item => item.source === 'proposal') || null;

/* ── Target resolution ──────────────────────────────────────────────────────────────── */

test('a known sender resolves to a person, an address and the exact message', () => {
  const w = world();
  const resolved = w.replies.resolveTarget({ attentionId: rowFor(w).id });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.target.personId, '1');
  assert.equal(resolved.target.recipient.address, 'jenny@example.com');
  assert.equal(resolved.target.sourceId, 'jenny-1');
  assert.equal(resolved.target.threadId, 'thread-dinner');
  assert.equal(resolved.target.provider, 'email-fixture',
    'the account that actually holds the message, not the kind of source it is');
});

test('a sender Hearth cannot name blocks the reply rather than writing to a stranger', () => {
  const w = world({ messages: [{ ...JENNY_ASKS, from: 'Someone <nobody@example.com>' }] });
  const targeted = w.replies.resolveTarget({ provider: 'email', sourceId: 'jenny-1' });
  assert.equal(targeted.ok, false);
  assert.equal(targeted.reason, 'unresolved_person');
  assert.equal(w.replies.createDraft({ provider: 'email', sourceId: 'jenny-1' }).ok, false,
    'and there is no draft to send');
});

test('a message with no address to reply to blocks the reply', () => {
  const w = world({ messages: [{ ...JENNY_ASKS, from: 'Jenny Alvarez' }] });
  const targeted = w.replies.resolveTarget({ provider: 'email', sourceId: 'jenny-1' });
  assert.equal(targeted.ok, false);
  assert.equal(targeted.reason, 'unresolved_recipient');
});

test('an address two people share is ambiguous, and ambiguity blocks', () => {
  const shared = PEOPLE().map(person => (String(person.id) === '2' ? { ...person, email: 'jenny@example.com' } : person));
  const w = world({ people: shared });
  const targeted = w.replies.resolveTarget({ provider: 'email', sourceId: 'jenny-1' });
  assert.equal(targeted.ok, false);
  assert.equal(targeted.reason, 'unresolved_person');
});

test('two conversations matching a direct request are surfaced, not chosen between', () => {
  const w = world({
    messages: [
      JENNY_ASKS,
      { ...JENNY_ASKS, messageId: 'jenny-2', threadId: 'thread-photos', subject: 'Photos', body: 'Could you send the photos?', date: NOW - 7200000 }
    ]
  });
  const targeted = w.replies.resolveTarget({ personId: '1' });
  assert.equal(targeted.ok, false);
  assert.equal(targeted.reason, 'ambiguous_target');
  assert.equal(targeted.candidates.length, 2);
  assert.equal(w.replies.createDraft({ personId: '1' }).ok, false, 'and nothing sendable is made');
});

test('two messages in one conversation are one conversation, and the newest is replied to', () => {
  const w = world({
    messages: [
      { ...JENNY_ASKS, messageId: 'jenny-0', body: 'Dinner this week?', date: NOW - 7200000 },
      JENNY_ASKS
    ]
  });
  const targeted = w.replies.resolveTarget({ personId: '1' });
  assert.equal(targeted.ok, true);
  assert.equal(targeted.target.sourceId, 'jenny-1');
});

test('a direct request narrowed by what the user said finds the one conversation', () => {
  const w = world({
    messages: [
      JENNY_ASKS,
      { ...JENNY_ASKS, messageId: 'jenny-2', threadId: 'thread-photos', subject: 'Photos', body: 'Could you send the photos?', date: NOW - 7200000 }
    ]
  });
  const targeted = w.replies.resolveTarget({ personId: '1', query: 'photos' });
  assert.equal(targeted.ok, true);
  assert.equal(targeted.target.sourceId, 'jenny-2');
});

test('the user’s own sent mail is never something to reply to', () => {
  const w = world({
    messages: [{
      messageId: 'mine-1', threadId: 'thread-mine', from: 'me@example.com',
      to: 'Jenny Alvarez <jenny@example.com>', date: NOW - 3600000, subject: 'Hi', body: 'Thinking of you.'
    }]
  });
  assert.equal(w.replies.resolveTarget({ personId: '1' }).reason, 'no_matching_message');
});

test('a proposal names the kind of source, and the account holding the message is found', () => {
  /* Every email item normalizes its provider to `email`, whatever the account is called, so
     a lookup by that name finds nothing on a device with an account named anything else.
     Resolution asks the providers instead. */
  const w = world({ providerId: 'work-mail' });
  const proposal = w.external.pending({ limit: 10 })[0];
  assert.equal(proposal.provider, 'email');
  const resolved = w.replies.resolveTarget({ proposalId: proposal.id });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.target.provider, 'work-mail');
  assert.equal(w.replies.replyable({ provider: 'email', sourceId: 'jenny-1', itemId: 'email:jenny-1' }), true);
});

test('a message another account happens to number the same is not this message', () => {
  const w = world({ providerId: 'work-mail' });
  assert.equal(w.replies.replyable({ provider: 'email', sourceId: 'jenny-1', itemId: 'email:someone-else' }), false);
});

/* ── Context assembly ───────────────────────────────────────────────────────────────── */

test('the context carries this conversation and this person, and nobody else', () => {
  const commitments = [
    { id: 'c1', personId: '1', text: 'send Jenny the photos', kind: 'promise', status: 'open', dueAt: NOW + 86400000 },
    { id: 'c2', personId: '2', text: 'call Michael back', kind: 'promise', status: 'open', dueAt: NOW + 86400000 }
  ];
  const w = world({
    commitments,
    messages: [
      { ...JENNY_ASKS, messageId: 'jenny-0', body: 'Are you around this week?', date: NOW - 200000000 },
      JENNY_ASKS
    ]
  });
  w.occurrences.recordInteraction({ title: 'Coffee', participantIds: ['1'], occurredAt: NOW - 400000000, channel: 'in_person' });
  w.occurrences.recordInteraction({ title: 'Lunch with Michael', participantIds: ['2'], occurredAt: NOW - 400000000, channel: 'in_person' });
  w.occurrences.create({ title: 'Dinner with Jenny', startDate: NOW + 172800000, participantIds: ['1'] });
  w.occurrences.create({ title: 'Squash with Michael', startDate: NOW + 172800000, participantIds: ['2'] });

  const target = w.replies.resolveTarget({ provider: 'email', sourceId: 'jenny-1' }).target;
  const context = w.replies.assembleContext(target, { instruction: 'tell her Thursday works' });

  assert.equal(context.incoming.sourceId, 'jenny-1');
  assert.ok(context.incoming.body.includes('dinner Thursday at 6'));
  assert.equal(context.person.id, '1');
  assert.deepEqual(context.commitments.map(one => one.id), ['c1']);
  assert.deepEqual(context.occurrences.map(one => one.title), ['Dinner with Jenny']);
  assert.deepEqual(context.interactions.map(one => one.title), ['Coffee']);
  assert.equal(context.instruction, 'tell her Thursday works');
  assert.equal(context.user.name, 'Tommy');
  const serialised = JSON.stringify(context);
  assert.ok(!serialised.includes('Michael'), 'nobody else’s life reaches the drafting step');
});

test('thread context is bounded and excludes the message being answered', () => {
  const older = Array.from({ length: 6 }, (unused, index) => ({
    ...JENNY_ASKS, messageId: `jenny-old-${index}`, body: `Older note ${index}`, date: NOW - (10 - index) * 3600000
  }));
  const w = world({ messages: [...older, JENNY_ASKS] });
  const target = w.replies.resolveTarget({ provider: 'email', sourceId: 'jenny-1' }).target;
  const context = w.replies.assembleContext(target);
  assert.equal(context.thread.length, runtimeModule.MAX_THREAD_MESSAGES);
  assert.ok(!context.thread.some(one => one.sourceId === 'jenny-1'));
  assert.deepEqual(context.thread.map(one => one.body), ['Older note 3', 'Older note 4', 'Older note 5']);
});

/* ── Drafting ───────────────────────────────────────────────────────────────────────── */

test('a draft is created unapproved, addressed exactly, and on the same thread', () => {
  const w = world();
  const created = w.replies.createDraft({ attentionId: rowFor(w).id });
  assert.equal(created.ok, true);
  assert.equal(created.draft.approval, null);
  assert.equal(created.draft.recipient.address, 'jenny@example.com');
  assert.equal(created.draft.threadId, 'thread-dinner');
  assert.equal(created.draft.subject, 'Re: Thursday');
  assert.equal(created.draft.origin.attentionId, rowFor(w).id);
  assert.equal(w.provider.sent().length, 0, 'and drafting sends nothing');
});

test('with no composer configured, Hearth writes the frame and leaves the answer to the user', () => {
  const w = world();
  const created = w.replies.createDraft({ attentionId: rowFor(w).id });
  assert.equal(created.draft.requiresUserInput, true);
  assert.ok(created.draft.body.includes(replyDomain.PLACEHOLDER));
});

test('a composer that invents availability is refused, and the restrained draft is used instead', () => {
  const w = world({ compose: () => ({ body: 'Hi Jenny,\n\nThursday at 6 works perfectly. See you then.\n\nTommy' }) });
  const created = w.replies.createDraft({ attentionId: rowFor(w).id });
  assert.equal(created.ok, true);
  assert.equal(created.restrainedFrom, 'unsupported_claim');
  assert.ok(created.violations.some(one => one.kind === 'availability'));
  assert.ok(!/works perfectly/.test(created.draft.body));
  assert.equal(created.draft.requiresUserInput, true);
});

test('a composer that invents a promise is refused', () => {
  const w = world({
    messages: [{ ...JENNY_ASKS, body: 'Can you send the photos tonight?' }],
    compose: () => ({ body: "Hi Jenny,\n\nI'll send them tonight.\n\nTommy" })
  });
  const created = w.replies.createDraft({ provider: 'email', sourceId: 'jenny-1' });
  assert.equal(created.restrainedFrom, 'unsupported_claim');
  assert.ok(!/send them tonight/.test(created.draft.body));
});

test('a composer that invents a detail nobody named is refused', () => {
  const w = world({ compose: () => ({ body: 'Hi Jenny,\n\nCould we make it Saturday instead?\n\nTommy' }) });
  const created = w.replies.createDraft({ attentionId: rowFor(w).id });
  assert.equal(created.restrainedFrom, 'unsupported_claim');
  assert.ok(created.violations.some(one => one.kind === 'stated_detail'));
});

test('a restrained composition is used as written', () => {
  const w = world({ compose: () => ({ body: 'Hi Jenny,\n\nLet me look at the week and come back to you.\n\nTommy', composer: 'test' }) });
  const created = w.replies.createDraft({ attentionId: rowFor(w).id });
  assert.equal(created.restrainedFrom, null);
  assert.equal(created.composer, 'test');
  assert.ok(created.draft.body.includes('come back to you'));
});

/* ── The approval boundary, at the execution layer ──────────────────────────────────── */

test('an unapproved draft reaches no provider', () => {
  const w = world();
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, 'Hi Jenny,\n\nLet me check.\n\nTommy');
  const refused = w.replies.send(draft.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'approval_required');
  assert.equal(w.provider.sent().length, 0);
  assert.deepEqual(w.occurrences.interactions('1'), [], 'and no history is written');
});

test('an approval that belonged to earlier words reaches no provider', () => {
  const w = world();
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, 'Hi Jenny,\n\nFirst version.\n\nTommy');
  w.replies.approve(draft.id);
  w.replies.edit(draft.id, 'Hi Jenny,\n\nSecond version.\n\nTommy');
  const refused = w.replies.send(draft.id);
  assert.equal(refused.reason, 'approval_stale');
  assert.equal(w.provider.sent().length, 0);
});

test('a discarded draft reaches no provider', () => {
  const w = world();
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, 'Hi Jenny,\n\nSomething.\n\nTommy');
  w.replies.approve(draft.id);
  w.replies.discard(draft.id);
  assert.equal(w.replies.send(draft.id).reason, 'draft_discarded');
  assert.equal(w.provider.sent().length, 0);
});

test('the runtime is the boundary, so reaching past every surface still cannot send', () => {
  const w = world();
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, 'Hi Jenny,\n\nA reply nobody approved.\n\nTommy');
  /* Every way in, with no approval anywhere: the runtime, the draft store's own check, and
     a caller holding the draft object itself. */
  assert.equal(w.replies.send(draft.id).reason, 'approval_required');
  assert.equal(w.drafts.sendable(draft.id).reason, 'approval_required');
  assert.equal(replyDomain.checkSendable(w.drafts.find(draft.id)).reason, 'approval_required');
  assert.equal(w.provider.sent().length, 0);
});

/* ── The provider ───────────────────────────────────────────────────────────────────── */

const approved = (w, body = 'Hi Jenny,\n\nThat works for me.\n\nTommy') => {
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, body);
  w.replies.approve(draft.id);
  return draft;
};

test('an approved reply goes exactly once, and comes back with a stable id', () => {
  const w = world();
  const draft = approved(w);
  const sent = w.replies.send(draft.id);
  assert.equal(sent.ok, true);
  assert.equal(sent.sent, true);
  assert.ok(sent.messageId);
  const log = w.provider.sent();
  assert.equal(log.length, 1);
  assert.equal(log[0].to, 'jenny@example.com');
  assert.equal(log[0].inReplyTo, 'jenny-1');
  assert.equal(log[0].threadId, 'thread-dinner');
  assert.equal(log[0].messageId, sent.messageId);
});

test('retrying after a known success sends no second copy', () => {
  const w = world();
  const draft = approved(w);
  const first = w.replies.send(draft.id);
  const again = w.replies.send(draft.id);
  assert.equal(again.ok, true);
  assert.equal(again.sent, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.messageId, first.messageId);
  assert.equal(w.provider.sent().length, 1);
  assert.equal(w.occurrences.interactions('1').length, 1, 'and one send is one interaction');
});

test('a provider that already honoured the idempotency key answers without sending again', () => {
  const w = world();
  const draft = approved(w);
  const key = w.drafts.idempotencyKey(draft.id);
  const direct = w.provider.sendReply({
    sourceId: 'jenny-1', threadId: 'thread-dinner', to: 'jenny@example.com',
    subject: 'Re: Thursday', body: 'Hi Jenny,\n\nThat works for me.\n\nTommy', idempotencyKey: key
  });
  assert.equal(direct.ok, true);
  const sent = w.replies.send(draft.id);
  assert.equal(sent.ok, true);
  assert.equal(sent.messageId, direct.messageId, 'the same message, reported once');
  assert.equal(sent.duplicate, true);
  assert.equal(w.provider.sent().length, 1);
});

test('a provider that cannot send is not a provider that quietly did', () => {
  const w = world({ sendable: false });
  const draft = approved(w);
  const refused = w.replies.send(draft.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'provider_unavailable');
  assert.equal(w.provider.sent().length, 0);
  assert.deepEqual(w.occurrences.interactions('1'), []);
});

test('a provider failure records nothing, claims nothing, and stays retryable', () => {
  const w = world();
  const draft = approved(w);
  w.provider.failNextSend('mailbox_full');
  const failed = w.replies.send(draft.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'provider_send_failed');
  assert.equal(failed.detail, 'mailbox_full');
  assert.equal(w.provider.sent().length, 0);
  assert.deepEqual(w.occurrences.interactions('1'), [], 'no interaction from a send that did not happen');
  assert.ok(rowFor(w), 'and the row that asked is still there to answer');

  const retried = w.replies.send(draft.id);
  assert.equal(retried.ok, true, 'the same approval still stands, so the retry needs no second one');
  assert.equal(w.provider.sent().length, 1);
});

/* ── What a successful send changes ─────────────────────────────────────────────────── */

test('one send writes one email interaction, against the right person, with its provenance', () => {
  const w = world();
  const draft = approved(w);
  const sent = w.replies.send(draft.id);
  const interactions = w.occurrences.interactions('1');
  assert.equal(interactions.length, 1);
  const written = interactions[0];
  assert.equal(written.channel, 'email');
  assert.equal(written.participantIds.join(','), '1');
  assert.equal(written.occurredAt, NOW);
  assert.equal(written.startDate, null, 'so it can never reach a calendar');
  assert.equal(written.provenance.sourceType, replyDomain.SOURCE_TYPE);
  assert.equal(written.provenance.sourceId, `email-fixture:${sent.messageId}`);
  assert.equal(written.provenance.authorship, replyDomain.AUTHORSHIP.EDITED_AND_APPROVED);
  assert.equal(sent.interactionRecorded, true);
  assert.equal(sent.interactionId, written.id);
});

test('a reply Hearth wrote and the user only approved says exactly that', () => {
  const w = world({ compose: () => ({ body: 'Hi Jenny,\n\nLet me look at the week and come back to you.\n\nTommy' }) });
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.approve(draft.id);
  w.replies.send(draft.id);
  assert.equal(w.occurrences.interactions('1')[0].provenance.authorship,
    replyDomain.AUTHORSHIP.DRAFTED_AND_APPROVED);
});

test('a successful reply settles the row that asked, and nothing else', () => {
  const commitments = [{ id: 'c1', personId: '1', text: 'send Jenny the photos', kind: 'promise', status: 'open', dueAt: NOW + 3600000 }];
  const w = world({ commitments });
  const before = w.attention.surfaced({ limit: 25 }).map(item => item.id);
  assert.ok(before.some(id => id.startsWith('proposal:')));
  assert.ok(before.some(id => id.startsWith('commitment:')));

  const draft = approved(w);
  const sent = w.replies.send(draft.id);
  assert.ok(sent.attentionResolved);

  const after = w.attention.surfaced({ limit: 25 }).map(item => item.id);
  assert.ok(!after.some(id => id.startsWith('proposal:')), 'the answered message stops asking');
  assert.ok(after.some(id => id.startsWith('commitment:')), 'and the promise is still owed');
});

test('a failed reply leaves the row exactly as it was', () => {
  const w = world();
  const draft = approved(w);
  w.provider.failNextSend('temporary');
  w.replies.send(draft.id);
  const still = rowFor(w);
  assert.ok(still);
  assert.ok(still.actions.includes('reply'), 'and it is still answerable');
});

test('replying is not accepting: the reading underneath keeps its own answer', () => {
  const w = world();
  const pendingBefore = w.external.pending({ limit: 10 }).length;
  const draft = approved(w);
  w.replies.send(draft.id);
  assert.equal(w.external.pending({ limit: 10 }).length, pendingBefore,
    'answering the email did not decide what Hearth should record from it');
});

test('nothing in the outgoing words becomes a commitment', () => {
  const w = world();
  const draft = w.replies.createDraft({ attentionId: rowFor(w).id }).draft;
  w.replies.edit(draft.id, "Hi Jenny,\n\nI'll send the photos tonight.\n\nTommy");
  w.replies.approve(draft.id);
  w.replies.send(draft.id);
  /* One occurrence, and it is the interaction. Reading an outgoing message back into
     somebody's obligations is deferred, deliberately. */
  assert.equal(w.occurrences.all().length, 1);
  assert.equal(w.occurrences.all()[0].channel, 'email');
});

/* ── What Tending is allowed to offer ───────────────────────────────────────────────── */

test('an email-backed row offers Reply even when its reading cannot be accepted', () => {
  const w = world();
  const row = rowFor(w);
  assert.equal(row.acceptable, false, 'a bare hour is not a settled time, so there is nothing to add');
  assert.equal(row.replyable, true);
  assert.deepEqual(row.actions, ['reply', 'dismiss']);
});

test('with no reply runtime wired, no row offers Reply', () => {
  const w = world();
  const plain = attentionDomain.createAttentionProjection({
    getPeople: () => w.roster, proposals: w.external, now: at(NOW)
  });
  const row = plain.surfaced({ limit: 25 }).find(item => item.source === 'proposal');
  assert.equal(row.replyable, false);
  assert.deepEqual(row.actions, ['dismiss']);
});

test('a row that is not a conversation is never replyable', () => {
  const commitments = [{ id: 'c1', personId: '1', text: 'send Jenny the photos', kind: 'promise', status: 'open', dueAt: NOW + 3600000 }];
  const w = world({ commitments });
  const promise = w.attention.surfaced({ limit: 25 }).find(item => item.source === 'commitment');
  assert.equal(promise.replyable, false);
  assert.ok(!promise.actions.includes('reply'));
  assert.equal(w.replies.resolveTarget({ attentionId: promise.id }).reason, 'not_a_communication');
});

test('a message Hearth cannot resolve to a person is not replyable from Tending', () => {
  const w = world({ messages: [{ ...JENNY_ASKS, from: 'Stranger <nobody@example.com>' }] });
  assert.equal(w.replies.replyable({ provider: 'email', sourceId: 'jenny-1' }), false);
});

test('a provider that cannot send makes nothing replyable', () => {
  const w = world({ sendable: false });
  assert.equal(w.replies.replyable({ provider: 'email', sourceId: 'jenny-1' }), false);
  const row = rowFor(w);
  assert.equal(row.replyable, false);
});

/* ── Between drafting and sending ───────────────────────────────────────────────────── */

test('a draft is not persisted, so nothing survives to be sent by somebody who forgot it', () => {
  const w = world();
  const draft = approved(w);
  assert.ok(!JSON.stringify([...w.storage.map.values()]).includes(draft.id),
    'the reply exists in memory and in no store');
});

test('no provider is registered by default, so a shipped build can send to nobody', () => {
  const bare = runtimeModule.createEmailReplyRuntime({
    drafts: replyDomain.createReplyDraftStore({ now: at(NOW) }),
    getPeople: () => PEOPLE(), now: at(NOW)
  });
  assert.deepEqual(bare.providers(), []);
  assert.equal(bare.replyable({ provider: 'email', sourceId: 'jenny-1' }), false);
  assert.equal(bare.createDraft({ personId: '1' }).reason, 'no_matching_message');
});
