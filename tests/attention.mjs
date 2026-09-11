/* What deserves attention, and what Hearth is allowed to do about it.

   Five sources used to each hold their own idea of what mattered and their own idea of when
   to say so. This file grades the one model that replaced them, and it grades it over real
   stores rather than mocks wherever a real store will fit — the occurrence store, the
   Journal, and Phase 08's proposal store are the actual modules here, because the failures
   worth catching are the ones where two layers disagree about the same record.

   The clock is the instrument, as it is in tests/proactive-slice.mjs. Every stage below
   fixes `now` explicitly: a layer whose entire job is deciding whether something is pressing
   cannot be tested against whatever time it happens to be. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);

const attention = require('../js/domain/attention.js');
const occurrences = require('../js/domain/occurrence.js');
const journal = require('../js/domain/journal.js');
const external = require('../js/domain/external-context.js');
const opportunity = require('../js/domain/opportunity.js');
const lifeContext = require('../js/domain/life-context.js');

const { SOURCE, BAND, BASE_PRIORITY, BAND_PRIORITY } = attention;

const DAY = 86400000;
/* A Wednesday morning. Local, because every boundary in the model is a local day boundary
   and a UTC midnight would put the whole suite a day out for anyone west of Greenwich. */
const MORNING = new Date(2026, 8, 9, 9, 0, 0).getTime();
const EVENING = new Date(2026, 8, 9, 19, 0, 0).getTime();
const at = when => () => when;

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    read: key => (map.has(key) ? map.get(key) : null),
    write: (key, value) => { map.set(key, value); return true; }
  };
}

const PEOPLE = [
  { id: 1, name: 'Jenny Alvarez' },
  { id: 2, name: 'Michael Osei' },
  { id: 3, name: 'Ruth Adeyemi', archived: true }
];

/* One world, assembled from the real stores, with everything optional left out unless the
   test asks for it. Returning the parts as well as the projection keeps a test able to
   change canonical state and re-read, which is the whole shape of this layer. */
function world({
  now = MORNING, commitments = [], plans = [], state = null,
  withJournal = false, withProposals = false, withOpportunities = false, hasPlanCard = () => false
} = {}) {
  const storage = memoryStorage();
  const occurrenceStore = occurrences.createOccurrenceStore({ storage, now: at(now) });
  const journalStore = journal.createJournalStore({ storage, now: at(now) });
  const proposalStore = external.createExternalContextStore({ storage, now: at(now) });
  const notes = lifeContext.createLifeContextStore
    ? lifeContext.createLifeContextStore({ storage, now: at(now) })
    : null;

  const store = state === false ? null : (state || attention.createAttentionStore({ storage, now: at(now) }));

  const projection = attention.createAttentionProjection({
    store,
    getPeople: () => PEOPLE,
    getCommitments: () => commitments,
    getOccurrences: () => occurrenceStore,
    opportunities: withOpportunities && notes
      ? opportunity.createOpportunityProjection({
        lifeContext: notes, getPeople: () => PEOPLE, now: at(now)
      })
      : null,
    proposals: withProposals ? proposalStore : null,
    journalEntries: withJournal ? journalStore : null,
    hasPlanCard, now: at(now)
  });

  return { projection, store, storage, occurrences: occurrenceStore, journal: journalStore, proposals: proposalStore, notes, plans };
}

const idsOf = items => items.map(item => item.id);
const commitment = extra => ({
  id: 'c1', personId: 1, personName: 'Jenny Alvarez', kind: 'promise',
  text: 'send the photos', status: 'open', made: MORNING - DAY, ...extra
});

/* ── Candidate generation ──────────────────────────────────────────────────────────────── */

test('a commitment due today is something that deserves attention', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING + 3600000 })] });
  const [item] = projection.surfaced();
  assert.ok(item, 'the promise reached the surface');
  assert.equal(item.id, 'commitment:c1');
  assert.equal(item.source, SOURCE.COMMITMENT);
  assert.equal(item.band, BAND.TODAY);
  assert.match(item.headline, /You told Jenny you’d send the photos/);
});

/* "I should catch up with Jake sometime." No date was given, and none may be invented.

   The record still has a `made` timestamp, and ripeness and ordering are allowed to fall
   back to it — but it was being handed to the band as though it were a deadline, so an
   undated intention read as due the day it was said and OVERDUE every morning after, at the
   highest band bonus there is, while the commitment store went on correctly reporting it as
   not overdue at all. Hearth may name the load. It may never tell someone they are late for
   something they never put a time on. */
test('an intention with no date is open, not due today', () => {
  const { projection } = world({ commitments: [commitment({ kind: 'intention', text: 'catch up with him', dueAt: null })] });
  const [item] = projection.surfaced();
  assert.ok(item, 'Hearth is still holding it');
  assert.equal(item.band, BAND.OPEN);
  assert.equal(item.when, null, 'no time is reported for something the user never timed');
});

test('an intention with no date never becomes overdue, however long it sits', () => {
  const { projection } = world({
    now: MORNING + 30 * DAY,
    commitments: [commitment({ kind: 'intention', text: 'catch up with him', dueAt: null, made: MORNING })]
  });
  const [item] = projection.surfaced();
  assert.ok(item, 'a month on, Hearth is still holding it');
  assert.equal(item.band, BAND.OPEN, 'a month of not doing an undated thing is not lateness');
  assert.ok(item.priority < BASE_PRIORITY[SOURCE.COMMITMENT] + BAND_PRIORITY[BAND.OVERDUE],
    'and it never outranks something genuinely owed today');
});

test('a dated promise still becomes overdue when its date passes', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING - 2 * DAY })] });
  const [item] = projection.surfaced();
  assert.equal(item.band, BAND.OVERDUE, 'the fix must not blunt a real deadline');
});

test('a promise owed a fortnight out is held rather than surfaced', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING + 14 * DAY })] });
  assert.deepEqual(projection.surfaced(), [], 'holding it is the service; saying it is noise');
});

test('an upcoming occurrence deserves attention, and a cancelled one does not', () => {
  const { projection, occurrences: store } = world();
  const made = store.create({
    title: 'Dinner', participantIds: ['1'], startDate: MORNING + 6 * 3600000, lifecycleStatus: 'draft'
  });
  assert.equal(made.ok, true);
  const [item] = projection.surfaced();
  assert.equal(item.source, SOURCE.OCCURRENCE);
  assert.match(item.headline, /Dinner with Jenny/);

  store.cancel(made.occurrence.id);
  assert.deepEqual(projection.surfaced(), [], 'letting go of a plan is the user saying it is not happening');
});

test('an occurrence Tending already draws as a plan card does not also become a row', () => {
  const { projection, occurrences: store } = world({ hasPlanCard: () => true });
  store.create({ title: 'Dinner', participantIds: ['1'], startDate: MORNING + 6 * 3600000 });
  const rows = projection.surfaced({ presentation: 'row' });
  const all = projection.surfaced();
  assert.equal(all.length, 1, 'the occurrence is still something attention knows about');
  assert.equal(all[0].presentation, 'card');
  assert.deepEqual(rows, [], 'and the card is its surface, so no second row is drawn');
});

test('an eligible relationship opportunity deserves attention', () => {
  const { projection, notes } = world({ withOpportunities: true });
  assert.ok(notes, 'the life context store is available');
  notes.record({
    kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle',
    occurredOn: '2026-09-18', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  const [item] = projection.surfaced();
  assert.equal(item.source, SOURCE.OPPORTUNITY);
  assert.match(item.headline, /Jenny — Moving to Seattle/);
  assert.equal(item.reason, 'Coming up');
});

test('a pending external proposal deserves attention, and carries the sentence it came from', () => {
  const { projection, proposals } = world({ withProposals: true });
  proposals.receive(
    { id: 'item-1', fingerprint: 'f1', provider: 'email', sourceId: 'msg-1' },
    [{
      kind: 'commitment', certainty: 'explicit', personId: '1', personName: 'Jenny Alvarez',
      summary: 'send the photos by Friday',
      mutation: { text: 'send the photos', kind: 'follow_up', dueAt: MORNING + 2 * DAY },
      evidence: { rule: 'request', quote: 'Can you send the photos by Friday?' }
    }]
  );
  const [item] = projection.surfaced();
  assert.equal(item.source, SOURCE.PROPOSAL);
  assert.equal(item.acceptable, true);
  assert.match(item.headline, /Jenny wrote: “Can you send the photos by Friday\?”/);
  assert.deepEqual([...item.actions], ['accept', 'dismiss']);
});

test('the Journal invitation appears in the evening, and only when the day is unwritten', () => {
  const morning = world({ withJournal: true });
  assert.deepEqual(morning.projection.surfaced(), [], 'nobody wants to be asked about their day at 9am');

  const evening = world({ now: EVENING, withJournal: true });
  const [item] = evening.projection.surfaced();
  assert.equal(item.source, SOURCE.JOURNAL_INVITATION);
  assert.equal(item.id, 'journal_invitation:2026-09-09');
  assert.equal(item.headline, 'Wanna tell me about your day?');

  evening.journal.record({ day: '2026-09-09', text: 'A good one.', provenance: { source: 'written' } });
  assert.deepEqual(evening.projection.surfaced(), [],
    'the invitation was to write, so writing answers it');
});

test('showing the invitation writes nothing', () => {
  const evening = world({ now: EVENING, withJournal: true });
  evening.projection.surfaced();
  evening.projection.brief();
  assert.deepEqual(evening.journal.all(), [], 'Hearth does not compose the user’s day for them');
});

/* ── Priority ──────────────────────────────────────────────────────────────────────────── */

test('overdue outranks a routine upcoming thing', () => {
  const { projection, occurrences: store } = world({
    commitments: [commitment({ id: 'late', dueAt: MORNING - 3 * DAY })]
  });
  store.create({ title: 'Dinner', participantIds: ['2'], startDate: MORNING + 2 * DAY });
  const order = idsOf(projection.surfaced());
  assert.equal(order[0], 'commitment:late');
  assert.equal(order.length, 2);
});

test('today outranks later, within one source', () => {
  /* Occurrences rather than commitments, because a promise owed in two days is not ripe and
     so the pair would never both exist to be compared. Two plans, same source, same base. */
  const { projection, occurrences: store } = world();
  store.create({ id: 'o-later', title: 'Coffee', participantIds: ['1'], startDate: MORNING + 3 * DAY });
  store.create({ id: 'o-today', title: 'Dinner', participantIds: ['2'], startDate: MORNING + 5 * 3600000 });
  assert.deepEqual(idsOf(projection.surfaced()), ['occurrence:o-today', 'occurrence:o-later']);
});

test('an urgent actionable thing outranks passive context', () => {
  const evening = world({
    now: EVENING, withJournal: true, withOpportunities: true,
    commitments: [commitment({ dueAt: EVENING - 3600000 })]
  });
  evening.notes.record({
    kind: 'life_event', personIds: ['2'], text: 'Starting a new job',
    occurredOn: '2026-09-20', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  const order = evening.projection.surfaced().map(item => item.source);
  assert.equal(order[0], SOURCE.COMMITMENT, 'the thing the user owes leads');
  assert.equal(order[order.length - 1], SOURCE.JOURNAL_INVITATION, 'an invitation asks for nothing and goes last');
  assert.ok(order.indexOf(SOURCE.COMMITMENT) < order.indexOf(SOURCE.OPPORTUNITY));
});

test('the user’s own word outranks Hearth’s bookkeeping at the same due time', () => {
  const { projection } = world({
    commitments: [
      commitment({ id: 'bookkeeping', kind: 'follow_up', dueAt: MORNING + 3600000 }),
      commitment({ id: 'promised', kind: 'promise', dueAt: MORNING + 3600000 })
    ]
  });
  assert.deepEqual(idsOf(projection.surfaced()), ['commitment:promised', 'commitment:bookkeeping']);
});

test('ordering is deterministic across identical recomputation', () => {
  const build = () => world({
    now: EVENING, withJournal: true,
    commitments: [
      commitment({ id: 'a', dueAt: EVENING + 3600000 }),
      commitment({ id: 'b', kind: 'intention', dueAt: EVENING + 3600000 }),
      commitment({ id: 'c', kind: 'follow_up', dueAt: EVENING - DAY })
    ]
  });
  const first = build().projection;
  assert.deepEqual(idsOf(first.surfaced()), idsOf(first.surfaced()), 'twice in one process');
  assert.deepEqual(idsOf(build().projection.surfaced()), idsOf(first.surfaced()), 'and again from scratch');
});

/* ── Suppression ───────────────────────────────────────────────────────────────────────── */

test('one canonical record produces one attention item, however often it is recomputed', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING + 3600000 })] });
  const runs = [projection.surfaced(), projection.surfaced(), projection.surfaced()];
  for (const run of runs) assert.equal(run.length, 1);
  assert.equal(new Set(runs.flatMap(idsOf)).size, 1, 'the same id every time, because identity is derived');
});

test('a dismissed item stays dismissed, and comes back only if it materially changed', () => {
  const storage = memoryStorage();
  const state = attention.createAttentionStore({ storage, now: at(MORNING) });
  const owed = commitment({ dueAt: MORNING + 3600000 });
  const held = world({ commitments: [owed], state });

  assert.equal(held.projection.surfaced().length, 1);
  assert.equal(held.projection.dismiss('commitment:c1').ok, true);
  assert.deepEqual(held.projection.surfaced(), [], 'not now means not now');

  /* Moving the due date is genuinely a different question, so it may be asked again. */
  owed.dueAt = MORNING + 6 * 3600000;
  assert.equal(held.projection.surfaced().length, 1, 'a rescheduled promise is a new question');
});

test('a resolved commitment disappears without anything having to notice', () => {
  const owed = commitment({ dueAt: MORNING + 3600000 });
  const { projection } = world({ commitments: [owed] });
  assert.equal(projection.surfaced().length, 1);
  owed.status = 'closed';
  assert.deepEqual(projection.surfaced(), [], 'resolution is not an event here, it is an absence');
});

test('an accepted or rejected proposal stops asking', () => {
  const { projection, proposals } = world({ withProposals: true });
  const received = proposals.receive(
    { id: 'item-2', fingerprint: 'f2', provider: 'email', sourceId: 'msg-2' },
    [
      { kind: 'person_context', certainty: 'explicit', personId: '1', summary: 'new job',
        mutation: { kind: 'life_event', text: 'Starting a new job', personIds: ['1'] },
        evidence: { rule: 'life_event', quote: 'I am starting a new job.' } },
      { kind: 'commitment', certainty: 'explicit', personId: '2', summary: 'photos',
        mutation: { text: 'send the photos', kind: 'follow_up', dueAt: MORNING + DAY },
        evidence: { rule: 'request', quote: 'Send the photos?' } }
    ]
  );
  assert.equal(received.created.length, 2);
  assert.equal(projection.surfaced().length, 2);

  proposals.markAccepted(received.created[0].id, { store: 'life_context', recordId: 'n1' });
  proposals.reject(received.created[1].id);
  assert.deepEqual(projection.surfaced(), [], 'a question that has been answered stops being asked');
});

test('an item about somebody who has been archived is not raised', () => {
  const { projection } = world({
    commitments: [commitment({ id: 'gone', personId: 3, personName: 'Ruth Adeyemi', dueAt: MORNING })]
  });
  assert.deepEqual(projection.surfaced(), [], 'someone stepped back from should not still be asking');
});

test('repeated recomputation is idempotent, and writes nothing', () => {
  const storage = memoryStorage();
  const state = attention.createAttentionStore({ storage, now: at(MORNING) });
  const built = world({ now: EVENING, withJournal: true, state, commitments: [commitment({ dueAt: EVENING })] });
  const before = new Map(storage.map);
  for (let run = 0; run < 5; run += 1) built.projection.surfaced();
  built.projection.brief();
  built.projection.notifications();
  built.projection.describe();
  assert.deepEqual([...storage.map.entries()], [...before.entries()],
    'reading what deserves attention changes nothing about the user’s life or their answers');
});

/* ── The morning brief ─────────────────────────────────────────────────────────────────── */

test('the brief carries the highest-value items and is bounded', () => {
  const many = Array.from({ length: 8 }, (_, index) => commitment({
    id: `c${index}`, dueAt: MORNING + index * 60000
  }));
  const { projection } = world({ commitments: many });
  const composed = projection.brief();
  assert.equal(composed.quiet, false);
  assert.equal(composed.items.length, attention.BRIEF_LIMIT);
  assert.deepEqual(composed.items.map(item => item.id).slice(0, 2), ['commitment:c0', 'commitment:c1']);
});

test('a quiet day is allowed to be quiet', () => {
  const composed = world().projection.brief();
  assert.equal(composed.quiet, true);
  assert.deepEqual([...composed.items], [], 'nothing is invented to fill the space');
});

test('the brief carries no empty categories, only the items that exist', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING + 3600000 })] });
  const composed = projection.brief();
  assert.equal(composed.items.length, 1);
  assert.equal(composed.items.every(item => item.source === SOURCE.COMMITMENT), true,
    'four sources had nothing to say and therefore say nothing');
});

test('the brief leaves out what is neither pressing nor near', () => {
  const { projection, notes } = world({ withOpportunities: true });
  notes.record({
    kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle',
    occurredOn: '2026-09-20', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  assert.equal(projection.surfaced().length, 1, 'it is worth a row');
  assert.equal(projection.brief().quiet, true, 'and not worth a morning');
});

/* ── Notifications ─────────────────────────────────────────────────────────────────────── */

test('a due commitment can yield a notification; one due next week cannot', () => {
  const soon = world({ commitments: [commitment({ dueAt: MORNING + 3600000 })] });
  const sent = soon.projection.notifications().filter(item => item.source === SOURCE.COMMITMENT);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /send the photos/);

  const later = world({ commitments: [commitment({ dueAt: MORNING + 3 * DAY })] });
  assert.deepEqual(later.projection.notifications().filter(item => item.source === SOURCE.COMMITMENT), [],
    'a promise owed on Saturday is being held, not announced');
});

test('nothing Hearth merely noticed can become a notification', () => {
  const { projection, notes } = world({ withOpportunities: true });
  notes.record({
    kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle',
    occurredOn: '2026-09-18', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  assert.equal(projection.surfaced().length, 1, 'Tending is the loudest this may get');
  assert.deepEqual(projection.notifications(), []);
  assert.equal(attention.NOTIFIABLE.has(SOURCE.OPPORTUNITY), false,
    'the absence of the value is the enforcement, as it is in opportunity.js');
});

test('an ambiguous reading of an email is never spoken out loud', () => {
  const { projection, proposals } = world({ withProposals: true });
  proposals.receive(
    { id: 'item-3', fingerprint: 'f3', provider: 'email', sourceId: 'msg-3' },
    [{
      kind: 'plan', certainty: 'ambiguous', personId: '1', personName: 'Jenny Alvarez',
      summary: 'Dinner Thursday at 6', mutation: { title: 'Dinner', startDate: null },
      evidence: { rule: 'bare_hour', quote: 'Dinner Thursday at 6' }
    }]
  );
  const [item] = projection.surfaced();
  assert.equal(item.acceptable, false);
  assert.deepEqual([...item.actions], ['dismiss'], 'a button that the store would refuse is a button that lies');
  assert.deepEqual(projection.notifications(), [], 'half-understanding an email is not worth a phone lighting up');
});

test('one item is not notified twice for the same unchanged obligation', () => {
  const storage = memoryStorage();
  const state = attention.createAttentionStore({ storage, now: at(MORNING) });
  const owed = commitment({ dueAt: MORNING + 3600000 });
  const { projection } = world({ commitments: [owed], state });

  assert.equal(projection.notifications().some(item => item.id === 'commitment:c1'), true);
  projection.markNotified('commitment:c1');
  assert.equal(projection.notifications().some(item => item.id === 'commitment:c1'), false);
  assert.equal(projection.surfaced().length, 1, 'it is still on Tending — it was said once, not resolved');

  owed.dueAt = MORNING + 2 * 3600000;
  owed.text = 'send the photos and the letter';
  assert.equal(projection.notifications().some(item => item.id === 'commitment:c1'), true,
    'a materially different obligation may be raised again');
});

test('a resolved or dismissed item never notifies', () => {
  const storage = memoryStorage();
  const state = attention.createAttentionStore({ storage, now: at(MORNING) });
  const owed = commitment({ dueAt: MORNING + 3600000 });
  const { projection } = world({ commitments: [owed], state });

  projection.dismiss('commitment:c1');
  assert.deepEqual(projection.notifications(), []);
  projection.restore('commitment:c1');
  assert.equal(projection.notifications().length > 0, true);
  owed.status = 'closed';
  assert.deepEqual(projection.notifications(), []);
});

test('the Journal invitation does not come back after it is dismissed for the day', () => {
  const storage = memoryStorage();
  const state = attention.createAttentionStore({ storage, now: at(EVENING) });
  const evening = world({ now: EVENING, withJournal: true, state });

  assert.equal(evening.projection.notifications().length, 1);
  assert.equal(evening.projection.dismiss('journal_invitation:2026-09-09').ok, true);
  assert.deepEqual(evening.projection.surfaced(), []);
  assert.deepEqual(evening.projection.notifications(), []);

  /* Tomorrow is a different day and therefore a different question — the id carries the
     date, which is the whole of the same-day suppression. */
  const tomorrow = world({
    now: new Date(2026, 8, 10, 19, 0, 0).getTime(), withJournal: true, state
  });
  assert.equal(tomorrow.projection.surfaced().length, 1);
  assert.equal(tomorrow.projection.surfaced()[0].id, 'journal_invitation:2026-09-10');
});

test('the morning brief can be spoken, and never speaks what it may not', () => {
  const built = world({
    withOpportunities: true, commitments: [commitment({ dueAt: MORNING + 3600000 })]
  });
  built.notes.record({
    kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle',
    occurredOn: '2026-09-09', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  const brief = built.projection.notifications().find(item => item.source === 'brief');
  assert.ok(brief, 'a morning with something in it can be announced');
  assert.equal(/Seattle/.test(JSON.stringify(brief)), false,
    'what Hearth merely noticed does not reach a lock screen, even inside a composed sentence');
});

test('a quiet morning is not announced', () => {
  assert.deepEqual(world().projection.notifications(), []);
});

/* ── Provenance ────────────────────────────────────────────────────────────────────────── */

test('the reason a user is shown reflects the actual source', () => {
  const morning = world({
    withProposals: true,
    commitments: [
      commitment({ id: 'late', dueAt: MORNING - 2 * DAY }),
      commitment({ id: 'now', dueAt: MORNING + 3600000 }),
      commitment({ id: 'mine', kind: 'intention', dueAt: MORNING + 3600000 })
    ]
  });
  morning.proposals.receive(
    { id: 'item-4', fingerprint: 'f4', provider: 'email', sourceId: 'msg-4' },
    [{ kind: 'commitment', certainty: 'explicit', personId: '2', personName: 'Michael Osei',
      summary: 'photos', mutation: { text: 'send the photos', kind: 'follow_up', dueAt: MORNING + DAY },
      evidence: { rule: 'request', quote: 'Send the photos by Friday?' } }]
  );
  const reasons = new Map(morning.projection.surfaced().map(item => [item.id, item.reason]));
  assert.equal(reasons.get('commitment:late'), 'You meant to do this by now');
  assert.equal(reasons.get('commitment:now'), 'Due today');
  assert.match([...reasons].find(([id]) => id.startsWith('proposal:'))[1], /^From an email Michael sent you$/);

  const evening = world({ now: EVENING, withJournal: true });
  assert.equal(evening.projection.surfaced()[0].reason, 'The day is winding down');
});

test('every item names the canonical record it came from', () => {
  const built = world({ withProposals: true, commitments: [commitment({ dueAt: MORNING })] });
  built.occurrences.create({ title: 'Dinner', participantIds: ['1'], startDate: MORNING + 2 * DAY });
  const kinds = built.projection.surfaced().map(item => item.evidence.type).sort();
  assert.deepEqual(kinds, ['commitment', 'occurrence']);
  assert.equal(built.projection.surfaced().every(item => !!item.evidence.id), true);
});

/* ── Persistence ───────────────────────────────────────────────────────────────────────── */

test('a dismissal, a delivery and a viewing survive a reload', () => {
  const storage = memoryStorage();
  const first = attention.createAttentionStore({ storage, now: at(MORNING) });
  first.dismiss('journal_invitation:2026-09-09', 'mk1');
  first.markNotified('commitment:c1', 'mk2');
  first.markSeen(['commitment:c1']);

  const second = attention.createAttentionStore({ storage, now: at(MORNING) });
  assert.deepEqual(second.dismissed().map(entry => entry.id), ['journal_invitation:2026-09-09']);
  assert.deepEqual(second.notified().map(entry => entry.id), ['commitment:c1']);
  assert.deepEqual(second.seen().map(entry => entry.id), ['commitment:c1']);
  assert.equal(second.dismissed()[0].materialKey, 'mk1');
});

test('the ledgers are bounded, and a dismissal outlives a delivery', () => {
  const storage = memoryStorage();
  const old = new Date(2026, 5, 1, 9, 0).getTime();   // well past the 45-day window
  const stale = attention.createAttentionStore({ storage, now: at(old) });
  stale.dismiss('commitment:ancient', 'mk');
  stale.markNotified('commitment:ancient', 'mk');
  stale.markSeen(['commitment:ancient']);

  const later = attention.createAttentionStore({ storage, now: at(MORNING) });
  later.dismiss('commitment:fresh', 'mk');
  const reloaded = attention.createAttentionStore({ storage, now: at(MORNING) });
  assert.equal(reloaded.dismissed().some(entry => entry.id === 'commitment:ancient'), true,
    'forgetting an answer means asking again, which is the failure this whole layer avoids');
  assert.equal(reloaded.notified().length, 0, 'a receipt from June is not a fact anybody needs');
  assert.equal(reloaded.seen().length, 0);
});

test('a build with no attention store still computes, and simply remembers nothing', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING })], state: false });
  assert.equal(projection.surfaced().length, 1);
  assert.equal(projection.dismiss('commitment:c1').ok, false);
  assert.equal(projection.surfaced().length, 1, 'nothing was silently lost; there was nowhere to keep it');
});

test('a corrupt store is dropped rather than repaired', () => {
  const storage = memoryStorage({ hearth_attention_v1: '{"version":99,"dismissed":"nope"}' });
  const store = attention.createAttentionStore({ storage, now: at(MORNING) });
  assert.deepEqual(store.dismissed(), []);
  assert.deepEqual(store.notified(), []);
});

/* ── The delivery boundary, structurally ───────────────────────────────────────────────── */

test('a developer can see one attention run, and it carries no sentence about anyone', () => {
  const { projection } = world({ commitments: [commitment({ dueAt: MORNING + 3600000 })] });
  const described = JSON.stringify(projection.describe());
  assert.match(described, /"considered":1/);
  assert.match(described, /"evidence":"commitment:c1"/, 'enough to find the record it came from');
  for (const secret of ['send the photos', 'Jenny', 'You told']) {
    assert.equal(described.includes(secret), false,
      'a diagnostic that accumulates sentences about someone’s life is a transcript wearing a different hat');
  }
});

test('the set of sources that may leave the app is smaller than the set that may reach Tending', () => {
  assert.deepEqual([...attention.SOURCE_VALUES].sort(),
    ['commitment', 'journal_invitation', 'occurrence', 'occurrence_outcome', 'opportunity', 'proposal']);
  assert.deepEqual([...attention.NOTIFIABLE].sort(),
    ['commitment', 'journal_invitation', 'proposal']);
  /* An occurrence is absent because the gentle-reminder queue has sent a reminder before a
     confirmed plan since long before this layer; an opportunity is absent on principle; and
     whether last week's dinner happened is never worth waking somebody for. */
  assert.equal(attention.NOTIFIABLE.has('occurrence'), false);
  assert.equal(attention.NOTIFIABLE.has('opportunity'), false);
  assert.equal(attention.NOTIFIABLE.has('occurrence_outcome'), false);
});
