/* The environment an intelligence will operate in, driven deterministically.

   No language model runs here. Every tool call below is written by hand, in the order a
   capable model would plausibly choose, so that what is being tested is the substrate's
   answer rather than a model's judgment. That distinction is the whole point: when the
   first real model gets something wrong, this file is what says whether the ground it was
   standing on was solid.

   Scenarios marked GAP assert what Hearth does today rather than what it should do. They
   are not failures — they are the audit's findings, written as executable evidence so that
   closing a gap flips a test rather than requiring someone to re-read the architecture.

   Run with: node --test tests/life-intelligence-harness.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Occ = require('../js/domain/occurrence.js');
const Links = require('../js/domain/calendar-link.js');
const Repo = require('../js/calendar/event-repository.js');
const Sync = require('../js/calendar/sync-coordinator.js');
const Commands = require('../js/commands/hearth-commands.js');
const LifeContext = require('../js/domain/life-context.js');
const Commitments = require('../js/domain/commitment.js');
const Identity = require('../js/domain/person-identity.js');
const PlanBridge = require('../js/domain/plan-bridge.js');
const Resolver = require('../js/agent/entity-resolver.js');
const WorkingSet = require('../js/agent/session-working-set.js');
const Mutation = require('../js/agent/life-context-mutation.js');
const Kernel = require('../js/agent/agent-kernel.js');

const memoryStorage = () => {
  const map = new Map();
  return {
    map,
    failWrites: false,
    read(key) { return map.has(key) ? map.get(key) : null; },
    write(key, value) { if (this.failWrites) return false; map.set(key, value); return true; }
  };
};

/* Two Jamies on purpose. Ambiguity is the normal case in a real address book, not the
   edge case, and a substrate that only behaves when names are unique is untested. */
const PEOPLE = () => [
  { id: 1, name: 'Jamie Rivera', cat: 'friends', details: ['Loves climbing'] },
  { id: 2, name: 'Jamie Osei', cat: 'work', details: [] },
  { id: 3, name: 'Ryan Patel', cat: 'friends', details: [] },
  { id: 4, name: 'Kelly Moore', cat: 'friends', details: [] },
  { id: 5, name: 'Diane Okafor', cat: 'family', meta: 'Family', details: ['My mom. Lives in South Jordan.'] },
  { id: 6, name: 'Arthur Okafor', cat: 'family', meta: 'Family', details: ['My dad.'] }
];

function fakePlugin(seed = []) {
  let nextId = 1, clock = 1000;
  const store = new Map(seed.map(e => [e.id, { ...e }]));
  return {
    calls: [],
    failNext: null,
    listEventsInRange({ from, to }) {
      this.calls.push(['list', from, to]);
      if (this.failNext) { const e = this.failNext; this.failNext = null; return Promise.reject(new Error(e)); }
      return Promise.resolve({ result: [...store.values()].filter(e => e.startDate < to && e.endDate > from) });
    },
    createEvent(payload) {
      this.calls.push(['create', payload]);
      if (this.failNext) { const e = this.failNext; this.failNext = null; return Promise.reject(new Error(e)); }
      const id = `EK-${nextId++}`;
      store.set(id, { id, calendarId: 'CAL-1', lastModifiedDate: clock += 10, isAllDay: false, ...payload });
      return Promise.resolve({ id });
    },
    modifyEvent(payload) {
      this.calls.push(['modify', payload]);
      if (this.failNext) { const e = this.failNext; this.failNext = null; return Promise.reject(new Error(e)); }
      const existing = store.get(payload.id);
      if (!existing) return Promise.reject(new Error('not found'));
      store.set(payload.id, { ...existing, ...payload, lastModifiedDate: clock += 10 });
      return Promise.resolve({});
    },
    deleteEvent(payload) {
      this.calls.push(['delete', payload]);
      if (this.failNext) { const e = this.failNext; this.failNext = null; return Promise.reject(new Error(e)); }
      store.delete(payload.id);
      return Promise.resolve({});
    },
    __editExternally(id, changes) {
      const existing = store.get(id);
      store.set(id, { ...existing, ...changes, lastModifiedDate: clock += 100 });
    },
    __get: id => store.get(id),
    __size: () => store.size,
    __createCount() { return this.calls.filter(c => c[0] === 'create').length; }
  };
}

/* The whole deterministic substrate, wired the way the app wires it, with storage and
   clocks injected so a scenario can fail a write or move time on purpose. */
function substrate({ confirmAll = true, plugin = fakePlugin(), people = PEOPLE() } = {}) {
  const storage = memoryStorage();
  let occN = 0, lnkN = 0, noteN = 0;
  const occurrences = Occ.createOccurrenceStore({ storage, now: () => 5000, createId: () => `occ-${++occN}` });
  const links = Links.createCalendarLinkStore({ storage, now: () => 5000, createId: () => `lnk-${++lnkN}` });
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events, now: Date.now,
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS
  });
  /* The plan array every Hearth surface renders, and the bridge that keeps it and the
     occurrence store describing the same dinner. */
  const planList = [];
  const planBridge = PlanBridge.createPlanBridge({
    occurrences, links,
    plans: () => planList,
    persistPlans: () => { storage.map.set('fireside_plans', JSON.stringify(planList)); return !storage.failWrites; },
    lifecycleOf: Occ.planLifecycle,
    now: () => 5000
  });

  const confirmations = [];
  const projected = [];
  const commands = Commands.createHearthCommandService({
    occurrences, links, sync, now: () => 5000,
    formatTime: ms => `t${ms}`,
    confirm: async prompt => { confirmations.push(prompt); return confirmAll; },
    onChanged: (occurrenceId, reason) => {
      projected.push({ occurrenceId, reason });
      planBridge.projectToPlan(occurrenceId);
    }
  });

  const lifeContext = LifeContext.createLifeContextStore({
    storage, now: () => 7000, createId: () => `note-${++noteN}`
  });
  const workingSet = WorkingSet.createSessionWorkingSet({});
  const resolver = Resolver.createEntityResolver({ getPeople: () => people, workingSet });

  /* Tending's follow-up list, in the shape app.js keeps it, behind the discipline the
     commitment store adds to it. Same array, same records, same readers. */
  const intentionList = [];
  let cmtN = 0;
  const commitments = Commitments.createCommitmentStore({
    list: () => intentionList,
    persist: list => { storage.map.set('fireside_commitments', JSON.stringify(list)); return !storage.failWrites; },
    now: () => 7000,
    createId: () => `cmt-${++cmtN}`
  });
  const intentions = {
    create: record => {
      const made = commitments.create(record);
      return made.ok ? { ok: true, id: made.commitment.id, duplicate: made.duplicate === true } : made;
    },
    byMutationId: id => commitments.byMutationId(id),
    forget: id => commitments.forget(id)
  };

  const identity = Identity.createPersonIdentityStore({
    list: () => people,
    persist: () => { storage.map.set('fireside_people', JSON.stringify(people)); return !storage.failWrites; },
    now: () => 7000
  });

  const memoryList = [];
  const memories = {
    create(input) {
      const existing = memoryList.find(m => input.idempotencyKey && m.idempotencyKey === input.idempotencyKey);
      if (existing) return existing;
      if (storage.failWrites) return null;
      const record = { ...input, id: `mem-${memoryList.length + 1}` };
      memoryList.unshift(record);
      return record;
    },
    all: () => memoryList.slice(),
    reload: () => memoryList.length,
    byMutationId: id => memoryList.filter(m => String(m.sourceContext?.mutationId || '') === String(id)),
    forgetFromMutation(memoryId, mutationId) {
      const index = memoryList.findIndex(m => String(m.id) === String(memoryId));
      if (index < 0) return true;
      if (String(memoryList[index].sourceContext?.mutationId || '') !== String(mutationId)) return false;
      memoryList.splice(index, 1);
      return true;
    }
  };

  const KEYS = [lifeContext.storageKey, occurrences.storageKey, links.storageKey];
  const journal = {
    snapshot: () => KEYS.map(key => [key, storage.read(key)])
      .concat([['__intentions', JSON.stringify(intentionList)], ['__memories', JSON.stringify(memoryList)], ['__people', JSON.stringify(people)]]),
    restore(token) {
      for (const [key, value] of token) {
        if (key === '__intentions') { intentionList.splice(0, intentionList.length, ...JSON.parse(value)); continue; }
        if (key === '__memories') { memoryList.splice(0, memoryList.length, ...JSON.parse(value)); continue; }
        if (key === '__people') { people.splice(0, people.length, ...JSON.parse(value)); continue; }
        if (value === null) storage.map.delete(key); else storage.map.set(key, value);
      }
      lifeContext.reload();
      occurrences.reload();
      links.reload();
      return true;
    }
  };

  const coordinator = Mutation.createLifeContextCoordinator({
    lifeContext, memories, commitments: intentions, occurrences, identity,
    resolver, workingSet, journal, now: () => 7000
  });

  return {
    storage, occurrences, links, events, sync, commands, confirmations, projected, plugin,
    lifeContext, resolver, workingSet, coordinator, intentions, intentionList, commitments,
    identity, planBridge, planList, memories, memoryList, people
  };
}

/* A plan in the shape `js/app.js` writes one, so migration scenarios are exercised against
   the real record rather than an idealised one. */
const uiPlan = (overrides = {}) => ({
  id: `plan-${Math.random().toString(36).slice(2, 8)}`,
  personId: 1, what: 'Dinner', when: 'This week', planned: 1000,
  done: false, state: 'reach_out_later', durationMinutes: 60,
  ...overrides
});
const migrate = s => s.planBridge.reconcile({ fromPlan: Occ.occurrenceFromPlan });

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 1 — Person context
   ──────────────────────────────────────────────────────────────────────────── */

test('person context returns current records with stable ids, and never the superseded ones', () => {
  const s = substrate();

  s.coordinator.apply({
    mutationId: 'm1',
    notes: [
      { person_ref: 'Jamie Rivera', kind: 'preference', text: 'Loves bouldering at the north gym' },
      { person_ref: 'Jamie Rivera', kind: 'fact', text: 'Started a new job at Fathom' }
    ],
    memories: [{ person_refs: ['Jamie Rivera'], text: 'Climbed together on Saturday' }]
  });

  const found = s.lifeContext.search({ personIds: ['1'], query: 'job', limit: 8 });
  assert.equal(found.length, 1, 'retrieval is scoped by query, not a dump of everything');
  assert.equal(found[0].kind, 'fact');
  assert.ok(found[0].id, 'every record carries a stable id the model can reference later');
  assert.equal(found[0].provenance.sourceType, 'conversation');
  assert.equal(found[0].status, 'active');

  // Everything for the person, unfiltered, is also bounded and current-only.
  const all = s.lifeContext.forPerson('1');
  assert.equal(all.length, 2);
  assert.ok(all.every(note => note.status === 'active'));
});

test('a person with nothing recorded returns empty rather than something adjacent', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'Started a new job' }] });
  assert.deepEqual(s.lifeContext.search({ personIds: ['4'], query: 'job' }), [],
    'Kelly has nothing; retrieval must not leak Ryan');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 2 — Interaction
   ──────────────────────────────────────────────────────────────────────────── */

test('"I saw Ryan today" becomes an answerable interaction, not prose to be re-read', () => {
  const s = substrate();

  const receipt = s.coordinator.apply({
    mutationId: 'm-saw-ryan',
    interactions: [{ person_refs: ['Ryan Patel'], occurred_at: '2026-08-16T15:00:00Z', channel: 'in_person', title: 'Coffee' }],
    memories: [{ person_refs: ['Ryan Patel'], text: 'Got coffee with Ryan this afternoon', occurred_on: '2026-08-16' }]
  });
  assert.equal(receipt.ok, true, 'the moment is captured');
  assert.equal(receipt.written.interactions.length, 1);

  // The deterministic question the audit named, answered by query rather than by reading.
  const last = s.occurrences.lastInteraction('3');
  assert.ok(last, '"when did I last see Ryan" has a record to answer from');
  assert.equal(last.occurredAt, Date.parse('2026-08-16T15:00:00Z'));
  assert.equal(last.channel, 'in_person');
  assert.equal(last.provenance.mutationId, 'm-saw-ryan', 'the moment it came from is on the record');

  // The memory is still a memory. Interaction and meaning stayed in their own stores.
  assert.equal(s.memoryList.length, 1);
  assert.equal(s.memoryList[0].kind, 'memory');
});

test('an interaction needs no plan, and never invents one', () => {
  const s = substrate();

  const receipt = s.coordinator.apply({
    mutationId: 'm-ran-into',
    interactions: [{ person_refs: ['Ryan Patel'], occurred_at: '2026-08-16T11:30:00Z', channel: 'in_person', title: 'Ran into Ryan after church' }]
  });
  assert.equal(receipt.ok, true);

  const [occurrence] = s.occurrences.all();
  assert.equal(occurrence.startDate, null, 'no fabricated Sunday afternoon appears on the calendar side');
  assert.equal(occurrence.endDate, null);
  assert.equal(occurrence.lifecycleStatus, 'completed');
  assert.ok(occurrence.occurredAt, 'it happened, and Hearth knows when');
  assert.deepEqual(s.occurrences.linkable(), [], 'with no start it can never reach a calendar');
  assert.equal(s.planList.length, 0, 'and no plan was invented to hold it');
});

test('channel is honest: unknown contact is never reported as having seen someone', () => {
  const s = substrate();
  s.coordinator.apply({
    mutationId: 'm-called',
    interactions: [
      { person_refs: ['Ryan Patel'], occurred_at: '2026-08-10T18:00:00Z', channel: 'phone' },
      { person_refs: ['Ryan Patel'], occurred_at: '2026-08-14T18:00:00Z', title: 'Caught up somehow' }
    ]
  });

  const inPerson = s.occurrences.interactions('3', { channels: ['in_person'] });
  assert.equal(inPerson.length, 0, '"when did I last see Ryan" must not answer with a phone call');

  const anyContact = s.occurrences.interactions('3');
  assert.equal(anyContact.length, 2, '"have I been in touch with Ryan" sees both');
  assert.equal(anyContact[0].channel, null, 'an unrecorded channel stays unrecorded');

  const byPhone = s.occurrences.interactions('3', { channels: ['phone'] });
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].channel, 'phone');
});

test('a plan that did not happen is never counted as having seen someone', () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'p-fell-through', personId: 3, whenTimestamp: 1000000, state: 'completed', outcome: 'did_not_happen' }));
  s.planList.push(uiPlan({ id: 'p-happened', personId: 3, whenTimestamp: 2000000, state: 'reflected', outcome: 'happened', happenedAt: 2000500 }));
  migrate(s);

  const interactions = s.occurrences.interactions('3');
  assert.equal(interactions.length, 1, 'only the evening that actually happened counts');
  /* Phase 16: this read 2000500 — the moment the card was answered — which dated the evening by
     the tap. It happened when it was held; `happenedAt` stays on the plan as when it was said. */
  assert.equal(interactions[0].occurredAt, 2000000, 'and it happened when it was held, not when the card was answered');
  assert.equal(interactions[0].channel, null, 'Hearth has never known how, so it does not say');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 3 — Fact evolution
   ──────────────────────────────────────────────────────────────────────────── */

test('a fact evolving over four turns leaves exactly one current truth and a full history', () => {
  const s = substrate();

  s.coordinator.apply({
    mutationId: 'm1',
    notes: [{ person_ref: 'Kelly Moore', kind: 'life_event', text: 'Moving to Denver in August' }]
  });
  const first = s.lifeContext.active()[0];

  // "Actually her move got delayed."
  s.coordinator.correct({
    mutationId: 'm2',
    supersedes_note_ids: [first.id],
    replacement: { person_ref: 'Kelly Moore', kind: 'life_event', text: 'Move to Denver delayed, now September' }
  });

  // "She moved last week."
  const second = s.lifeContext.active()[0];
  s.coordinator.correct({
    mutationId: 'm3',
    supersedes_note_ids: [second.id],
    replacement: { person_ref: 'Kelly Moore', kind: 'fact', text: 'Now lives in Denver', occurred_on: '2026-09-03' }
  });

  const current = s.lifeContext.forPerson('4');
  assert.equal(current.length, 1, 'exactly one current truth, so retrieval cannot hand the model a contradiction');
  assert.equal(current[0].text, 'Now lives in Denver');
  assert.equal(current[0].occurredOn, '2026-09-03');

  const history = s.lifeContext.all();
  assert.equal(history.length, 3, 'nothing was deleted');
  const superseded = history.filter(n => n.status === 'superseded');
  assert.equal(superseded.length, 2);
  assert.ok(superseded.every(n => n.supersededBy), 'each retired claim points at what replaced it');
  assert.equal(current[0].supersedes, second.id, 'and the current claim points back at what it replaced');
});

test('a claim with an end date stops being current without being deleted', () => {
  const s = substrate();
  s.coordinator.apply({
    mutationId: 'm1',
    notes: [
      { person_ref: 'Kelly Moore', kind: 'context', text: 'Staying with her sister until the end of August', valid_until: '2026-08-31' },
      { person_ref: 'Kelly Moore', kind: 'fact', text: 'Works at the county library' }
    ]
  });

  const note = s.lifeContext.active().find(n => n.validUntil !== null);
  assert.equal(note.validUntil, '2026-08-31', 'when the claim stops being true is recorded');
  assert.equal(s.lifeContext.current().length, 2, 'while it holds, it is current');

  /* Time passes and the user says nothing, because users do not narrate the passage of
     time. Retrieval stops offering it; history keeps it. */
  const later = substrate();
  later.lifeContext.record({
    kind: 'context', personIds: ['4'], text: 'Staying with her sister until the end of August',
    validUntil: '2026-08-31', createdAt: 7000
  });
  const future = LifeContext.createLifeContextStore({ storage: later.storage, now: () => Date.parse('2026-09-15T12:00:00Z') });
  assert.equal(future.current().length, 0, 'past its end date it is no longer read back');
  assert.equal(future.active().length, 1, 'and it is not deleted — the claim was really made');
  assert.deepEqual(future.forPerson('4'), [], 'person context stops offering it');
  assert.equal(future.forPerson('4', { includeExpired: true }).length, 1, 'history can still reach it');
});

test('an observation ages out of current context; a fact does not', () => {
  const s = substrate();
  s.lifeContext.record({ kind: 'observation', personIds: ['1'], text: 'Seemed pretty nervous about the move', createdAt: 7000 });
  s.lifeContext.record({ kind: 'fact', personIds: ['1'], text: 'Works at Fathom as a designer', createdAt: 7000 });
  assert.equal(s.lifeContext.current().length, 2);

  const monthsLater = LifeContext.createLifeContextStore({
    storage: s.storage, now: () => 7000 + LifeContext.OBSERVATION_RELEVANCE_MS + 86400000
  });
  const current = monthsLater.current();
  assert.equal(current.length, 1, 'a mood from months ago is not news');
  assert.equal(current[0].kind, 'fact', 'a stable fact keeps standing');
  assert.equal(monthsLater.active().length, 2, 'nothing was thrown away');
});

test('"I think" and "definitely" are different claims, and certainty can be raised', () => {
  const s = substrate();
  s.coordinator.apply({
    mutationId: 'm-hedged',
    notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Birthday is April 12', confidence: 'uncertain' }]
  });
  assert.equal(s.lifeContext.active()[0].confidence, 'uncertain');

  // Said again, this time without the hedge. One claim, now known.
  s.coordinator.apply({
    mutationId: 'm-certain',
    notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Birthday is April 12', confidence: 'stated' }]
  });
  assert.equal(s.lifeContext.active().length, 1, 'the same claim twice is one record');
  assert.equal(s.lifeContext.active()[0].confidence, 'stated', 'and the second time the user knew');
});

test('the four kinds of thing a person can say about someone stay apart', () => {
  const s = substrate();
  const receipt = s.coordinator.apply({
    mutationId: 'm-kinds',
    notes: [
      { person_ref: 'Jamie Rivera', kind: 'fact', text: 'Starts his new job on Monday' },
      { person_ref: 'Jamie Rivera', kind: 'preference', text: 'Loves Korean food' },
      { person_ref: 'Jamie Rivera', kind: 'observation', text: 'Seemed stressed today' },
      { person_ref: 'Kelly Moore', kind: 'context', text: 'Has a lot going on right now' }
    ]
  });
  assert.equal(receipt.ok, true);
  assert.deepEqual(
    s.lifeContext.active().map(n => n.kind).sort(),
    ['context', 'fact', 'observation', 'preference'],
    'one store, four meanings — not four stores and not one blob'
  );
  // Retrieval can ask for one kind without reading the rest.
  const preferences = s.lifeContext.search({ personIds: ['1'], kinds: ['preference'], limit: 8 });
  assert.equal(preferences.length, 1);
  assert.match(preferences[0].text, /Korean/);
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 4 — Commitment
   ──────────────────────────────────────────────────────────────────────────── */

test('"I told Dad I would call him tomorrow" keeps the promise, the person, and the day', () => {
  const s = substrate();
  const tomorrow = Date.parse('2026-08-17T17:00:00Z');

  const receipt = s.coordinator.apply({
    mutationId: 'm-promise',
    intentions: [{ person_ref: 'Arthur Okafor', text: 'Call Dad', kind: 'promise', due_at: '2026-08-17T17:00:00Z' }]
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.written.intentions.length, 1);

  const commitment = s.intentionList[0];
  assert.equal(commitment.personId, '6', 'it is attached to the right person');
  assert.equal(commitment.status, 'open');
  assert.equal(commitment.dueAt, tomorrow, '"tomorrow" survived the sentence it arrived in');
  assert.equal(commitment.owedTo === undefined && commitment.owedToPersonId === '6', true,
    'a promise names who it was made to');
  assert.equal(commitment.kind, 'promise');
  assert.equal(commitment.provenance.mutationId, 'm-promise', 'Hearth can say why it believes this exists');
});

test('a promise, an intention and a reminder are three different things', () => {
  const s = substrate();
  s.coordinator.apply({
    mutationId: 'm-three',
    intentions: [
      { person_ref: 'Arthur Okafor', text: 'Call Dad', kind: 'promise', owed_to_ref: 'Arthur Okafor' },
      { person_ref: 'Arthur Okafor', text: 'I should call Dad more often', kind: 'intention' },
      { person_ref: 'Arthur Okafor', text: 'Remind me to call Dad', kind: 'reminder' }
    ]
  });

  const kinds = s.commitments.unresolved({ personId: '6' }).map(c => c.kind).sort();
  assert.deepEqual(kinds, ['intention', 'promise', 'reminder']);

  /* Only one of them may ever be described as something the user told another person.
     Saying it about the other two manufactures an obligation the user never made. */
  const promises = s.commitments.unresolved({ personId: '6', kinds: ['promise'] });
  assert.equal(promises.length, 1);
  assert.equal(promises[0].owedToPersonId, '6');
  assert.equal(s.commitments.unresolved({ kinds: ['intention'] })[0].owedToPersonId, null,
    'a self-reminder is owed to nobody');
});

test('a promise can be made to one person about another without collapsing them', () => {
  const s = substrate();
  const receipt = s.coordinator.apply({
    mutationId: 'm-two-people',
    intentions: [{ person_ref: 'Arthur Okafor', text: 'Check on Dad this week', kind: 'promise', owed_to_ref: 'Diane Okafor' }]
  });
  assert.equal(receipt.ok, true);
  const commitment = s.intentionList[0];
  assert.equal(commitment.personId, '6', 'it is about Dad');
  assert.equal(commitment.owedToPersonId, '5', 'and it was promised to Mom');
  // Both people can find it, because it genuinely concerns both.
  assert.equal(s.commitments.unresolved({ personId: '5' }).length, 1);
  assert.equal(s.commitments.unresolved({ personId: '6' }).length, 1);
});

test('open commitments sort by when they are owed, and undated ones do not jump the queue', () => {
  const s = substrate();
  s.commitments.create({ personId: '6', text: 'Someday thing', kind: 'intention' });
  s.commitments.create({ personId: '6', text: 'Due Friday', kind: 'promise', dueAt: 5_000_000 });
  s.commitments.create({ personId: '6', text: 'Due this afternoon', kind: 'promise', dueAt: 1_000_000 });

  const order = s.commitments.unresolved().map(c => c.text);
  assert.deepEqual(order, ['Due this afternoon', 'Due Friday', 'Someday thing']);
  assert.equal(s.commitments.overdue(2_000_000).length, 1, 'only what is actually past due is overdue');
});

test('the commitment lifecycle: due, kept, and let go — with history intact', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', intentions: [{ person_ref: 'Arthur Okafor', text: 'Call Dad', kind: 'promise', due_at: '2026-08-17T17:00:00Z' }] });
  const id = s.intentionList[0].id;

  assert.equal(s.commitments.unresolved().length, 1, '"what did I say I would do" returns it');

  const kept = s.commitments.complete(id, { at: 9000 });
  assert.equal(kept.ok, true);
  assert.equal(kept.commitment.status, 'closed');
  assert.equal(kept.commitment.completedAt, 9000);
  assert.deepEqual(s.commitments.unresolved(), [], 'a kept promise is no longer unresolved');
  assert.equal(s.commitments.all().length, 1, 'history remains available');

  // Letting go is a different answer, and it is not a failure.
  const other = s.commitments.create({ personId: '4', text: 'Send Kelly the link', kind: 'intention' });
  const released = s.commitments.release(other.commitment.id);
  assert.equal(released.ok, true);
  assert.equal(released.commitment.status, 'released');
  assert.equal(released.commitment.outcome, 'let_go');
  assert.deepEqual(s.commitments.unresolved(), []);
});

test('rescheduling a promise moves when it is owed, not when it was made', () => {
  const s = substrate();
  const made = s.commitments.create({ personId: '6', text: 'Call Dad', kind: 'promise', dueAt: 1_000_000, made: 500 });
  const moved = s.commitments.reschedule(made.commitment.id, 9_000_000);
  assert.equal(moved.ok, true);
  assert.equal(moved.commitment.dueAt, 9_000_000);
  assert.equal(moved.commitment.made, 500, 'when the user said it is untouched');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 5 — Plan + Calendar, full lifecycle
   ──────────────────────────────────────────────────────────────────────────── */

test('plan lifecycle: propose, commit to calendar, move, cancel — one event throughout', async () => {
  const s = substrate();

  const proposed = await s.commands.propose_occurrence({
    title: 'Dinner with Jamie', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1']
  });
  assert.equal(proposed.ok, true);
  assert.equal(s.plugin.__createCount(), 0, 'proposing writes nothing outward');
  const id = proposed.occurrence.id;

  const committed = await s.commands.commit_occurrence(id);
  assert.equal(committed.ok, true);
  assert.equal(committed.externalWritten, true);
  assert.equal(s.plugin.__createCount(), 1);
  assert.equal(s.confirmations.length, 1, 'the external write was confirmed, not assumed');

  const moved = await s.commands.update_calendar_event(id, { startDate: 2000086400000, endDate: 2000090000000 });
  assert.equal(moved.ok, true);
  assert.equal(moved.externalWritten, true);
  assert.equal(s.plugin.__createCount(), 1, 'moving edited the existing event rather than creating a second');
  assert.equal(s.plugin.__size(), 1);

  const cancelled = await s.commands.cancel_occurrence(id, { externalAction: 'delete' });
  assert.equal(cancelled.ok, true);
  assert.equal(s.plugin.__size(), 0, 'the calendar event is gone');
  assert.equal(s.occurrences.find(id).lifecycleStatus, 'cancelled', 'the Hearth record survives as cancelled, not deleted');
});

test('an external deletion in Apple Calendar removes the plan here, but only on clean evidence', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Dinner', startDate: Date.now() + 86400000, endDate: Date.now() + 90000000, participantIds: ['1'] });
  const id = proposed.occurrence.id;
  await s.commands.commit_occurrence(id);
  const link = s.links.forOccurrence(id);

  // A read that fails is not evidence of deletion.
  s.plugin.failNext = 'boom';
  const flaky = await s.sync.pullOccurrence(id);
  assert.equal(flaky.ok, false);
  assert.ok(s.occurrences.find(id), 'a failed read never deletes a plan');

  // A genuine deletion does remove it.
  s.plugin.deleteEvent({ id: link.externalEventIdentifier });
  const gone = await s.sync.pullOccurrence(id);
  assert.equal(gone.deleted, true);
  assert.equal(s.occurrences.find(id), null);
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 5b — One plan, however it was made
   ──────────────────────────────────────────────────────────────────────────── */

test('a plan made in the UI joins the occurrence store once, and rejoining is a no-op', () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'plan-ui', personId: 1, what: 'Dinner with Jamie', whenTimestamp: 2000000000000, state: 'confirmed' }));

  const first = migrate(s);
  assert.equal(first.created, 1);
  assert.equal(s.occurrences.all().length, 1);

  const occurrence = s.occurrences.all()[0];
  assert.equal(occurrence.legacyPlanId, 'plan-ui', 'the occurrence knows which plan it is');
  assert.equal(s.planList[0].occurrenceId, occurrence.id, 'and the plan knows which occurrence it is');
  assert.equal(occurrence.startDate, 2000000000000);
  assert.deepEqual(occurrence.participantIds, ['1']);

  // Every launch runs this. Running it again must cost a comparison, not a duplicate week.
  const second = migrate(s);
  assert.equal(second.created, 0);
  assert.equal(second.changed, 0);
  assert.equal(s.occurrences.all().length, 1);
});

test('P0: a plan already exported to Calendar adopts its event rather than creating a second one', async () => {
  const s = substrate();
  /* Exactly the shape the old direct-write export path left behind: an event id on the
     plan and no link record anywhere. This is the state on a real user's device. */
  s.planList.push(uiPlan({
    id: 'plan-old', personId: 1, what: 'Dinner with Jamie',
    whenTimestamp: 2000000000000, state: 'confirmed',
    calendarWrite: { v: 1, eventId: 'EK-legacy', fingerprint: 'abc', writtenAt: '2026-08-01T00:00:00Z' }
  }));
  s.plugin.createEvent({ title: 'Dinner with Jamie', startDate: 2000000000000, endDate: 2000003600000 });
  const before = s.plugin.__createCount();

  const summary = migrate(s);
  assert.equal(summary.adoptedLinks, 1, 'the event Hearth already created is now a proper link');

  const occurrenceId = s.planList[0].occurrenceId;
  const link = s.links.forOccurrence(occurrenceId);
  assert.equal(link.externalEventIdentifier, 'EK-legacy');
  assert.equal(link.lastKnownExternalModificationDate, null,
    'the baseline Hearth never saw is left unknown rather than invented');

  /* The failure this whole bridge exists to prevent: the same dinner reached through the
     command path afterwards. Before, the coordinator found no link and wrote a second
     calendar event. */
  const committed = await s.commands.commit_occurrence(occurrenceId);
  assert.equal(committed.ok, true);
  assert.equal(committed.externalWritten, false);
  assert.match(committed.message, /already on your calendar/);
  assert.equal(s.plugin.__createCount(), before, 'no second event, no second dinner to go and delete');
  assert.equal(s.occurrences.all().length, 1);
  assert.equal(s.planList.length, 1);
});

test('a plan moved through the command path moves in Tending too', async () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'plan-move', personId: 1, what: 'Dinner with Jamie', whenTimestamp: 2000000000000, state: 'confirmed' }));
  migrate(s);
  const occurrenceId = s.planList[0].occurrenceId;
  await s.commands.commit_occurrence(occurrenceId);

  const moved = await s.commands.update_calendar_event(occurrenceId, { startDate: 2000086400000, endDate: 2000090000000 });
  assert.equal(moved.ok, true);
  assert.equal(moved.externalWritten, true);
  assert.equal(s.planList[0].whenTimestamp, 2000086400000,
    'the plan every Hearth surface renders followed the occurrence');
  assert.equal(s.plugin.__createCount(), 1, 'and one calendar event throughout');
});

test('a plan let go through the command path leaves Tending', async () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'plan-cancel', personId: 1, whenTimestamp: 2000000000000, state: 'confirmed' }));
  migrate(s);
  const occurrenceId = s.planList[0].occurrenceId;

  const cancelled = await s.commands.cancel_occurrence(occurrenceId, { externalAction: 'leave' });
  assert.equal(cancelled.ok, true);
  assert.equal(s.planList[0].state, 'released', 'Hearth does not disagree with itself in front of the user');
  assert.equal(s.planList[0].done, true);
});

test('a plan created by voice, then reconciled, is one plan and not two', () => {
  const s = substrate();
  const proposed = s.occurrences.create({
    title: 'Coffee with Kelly', startDate: 2000000000000, endDate: 2000003600000,
    participantIds: ['4'], lifecycleStatus: 'confirmed'
  });
  /* The projection a surface would make from it. What must not happen is reconciliation
     then treating that plan as unjoined and building a *second* occurrence for it. */
  s.planList.push(uiPlan({ id: 'plan-from-voice', personId: 4, what: 'Coffee with Kelly', whenTimestamp: 2000000000000, state: 'confirmed', occurrenceId: proposed.occurrence.id }));

  const summary = migrate(s);
  assert.equal(summary.created, 0, 'the plan already had its occurrence');
  assert.equal(s.occurrences.all().length, 1);
  assert.equal(s.planList.length, 1);
});

test('a half-finished migration is picked up rather than duplicated', () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'plan-half', personId: 1, whenTimestamp: 2000000000000, state: 'confirmed' }));
  migrate(s);
  const occurrenceId = s.planList[0].occurrenceId;

  // The occurrence was written and the write-back onto the plan did not land.
  delete s.planList[0].occurrenceId;

  const again = migrate(s);
  assert.equal(again.created, 0, 'the orphan is adopted by legacyPlanId, not replaced');
  assert.equal(s.occurrences.all().length, 1);
  assert.equal(s.planList[0].occurrenceId, occurrenceId);
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 6 — Ambiguous entity
   ──────────────────────────────────────────────────────────────────────────── */

test('a write against an ambiguous name is refused and returns a question, not a guess', () => {
  const s = substrate();

  const receipt = s.coordinator.apply({
    mutationId: 'm-ambiguous',
    notes: [{ person_ref: 'Jamie', kind: 'fact', text: 'Started a new job at Fathom' }]
  });

  assert.equal(receipt.ok, false, 'nothing was written');
  assert.equal(s.lifeContext.all().length, 0, 'and nothing reached the store');
  assert.equal(receipt.questions.length, 1);
  assert.equal(receipt.questions[0].status, 'ambiguous');
  assert.deepEqual(receipt.questions[0].candidates.map(c => c.name), ['Jamie Rivera', 'Jamie Osei'],
    'the model is handed both options so it can ask a real question');
});

test('the same ambiguous name resolves when the user is looking at one of them', () => {
  const s = substrate();
  const receipt = s.coordinator.apply({
    mutationId: 'm1',
    focusPersonIds: ['1'],
    notes: [{ person_ref: 'Jamie', kind: 'fact', text: 'Started a new job at Fathom' }]
  });
  assert.equal(receipt.ok, true, 'context resolves the tie — that is the screen doing the work, not a coin flip');
  assert.deepEqual(s.lifeContext.active()[0].personIds, ['1']);
});

test('an unknown name is never invented into a person', () => {
  const s = substrate();
  const before = s.people.length;
  const receipt = s.coordinator.apply({
    mutationId: 'm1',
    notes: [{ person_ref: 'Audrey', kind: 'fact', text: 'Met her at the climbing gym' }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(s.people.length, before, 'no person was created from conversation');
  assert.equal(receipt.questions[0].status, 'unresolved');
});

test('a name the user says they call someone becomes a name Hearth resolves', () => {
  const s = substrate();
  // Before: nothing calls Ryan "the roommate", so the reference goes nowhere.
  assert.equal(s.resolver.resolve('roomie').status, 'unresolved');

  const added = s.identity.addAlias('3', 'Roomie');
  assert.equal(added.ok, true);

  const resolved = s.resolver.resolve('roomie');
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.personId, '3');
  assert.equal(resolved.via, 'alias', 'the rung that was always there is now reachable');

  // It normalizes the way the resolver matches, so case and punctuation cannot strand it.
  assert.equal(s.resolver.resolve('ROOMIE!').status, 'resolved');
});

test('a relationship word can be recorded as an alias, and beats prose that merely mentions it', () => {
  const s = substrate();
  // "sister" resolves to nobody: no detail happens to contain the word.
  assert.equal(s.resolver.resolve('sister').status, 'unresolved');
  assert.equal(s.identity.addAlias('4', 'sister').ok, true);
  const resolved = s.resolver.resolve('sister');
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.personId, '4');
  assert.equal(resolved.via, 'alias', 'a recorded name outranks a word found in free text');
});

test('an alias that would be ambiguous is refused, and says who it collides with', () => {
  const s = substrate();
  assert.equal(s.identity.addAlias('1', 'Jay').ok, true);

  const collision = s.identity.addAlias('2', 'Jay');
  assert.equal(collision.ok, false);
  assert.equal(collision.reason, 'alias_ambiguous');
  assert.deepEqual(collision.candidates, [{ personId: '1', name: 'Jamie Rivera' }],
    'the answer names the other person, because that is something the user can act on');
  assert.deepEqual(s.identity.listAliases('2'), [], 'and nothing was written');

  // Colliding with someone's actual name is the same problem and gets the same answer.
  const withName = s.identity.addAlias('1', 'Ryan Patel');
  assert.equal(withName.ok, false);
  assert.equal(withName.reason, 'alias_ambiguous');
});

test('aliases do not duplicate, can be taken back, and never create a person', () => {
  const s = substrate();
  assert.equal(s.identity.addAlias('1', 'Jay').ok, true);
  const again = s.identity.addAlias('1', 'jay');
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true, 'the same name twice is one alias');
  assert.deepEqual(s.identity.listAliases('1'), ['Jay']);

  // Their own name is not a second name for them.
  const ownName = s.identity.addAlias('1', 'Jamie Rivera');
  assert.equal(ownName.duplicate, true);
  assert.equal(ownName.reason, 'is_their_name');

  assert.equal(s.identity.removeAlias('1', 'JAY').removed, true, 'a wrong nickname is repairable');
  assert.deepEqual(s.identity.listAliases('1'), []);

  // The doctrine that matters most: no alias path reaches a person who does not exist.
  const invented = s.identity.addAlias('999', 'Audrey');
  assert.equal(invented.ok, false);
  assert.equal(invented.reason, 'person_not_found');
  assert.equal(s.people.length, 6, 'nobody was created');
});

test('an alias heard in conversation still resolves the person before writing anything', () => {
  const s = substrate();
  // Ambiguous: two Jamies. An alias write is durable, so it asks rather than guessing.
  const guessed = s.coordinator.apply({ mutationId: 'm-alias-ambiguous', aliases: [{ person_ref: 'Jamie', alias: 'Jay' }] });
  assert.equal(guessed.ok, false);
  assert.equal(guessed.questions.length, 1);
  assert.equal(s.people.every(p => !p.aliases), true, 'nothing was written under a guess');

  const named = s.coordinator.apply({ mutationId: 'm-alias', aliases: [{ person_ref: 'Jamie Rivera', alias: 'Jay' }] });
  assert.equal(named.ok, true);
  assert.deepEqual(named.written.aliases, [{ personId: '1', alias: 'Jay' }]);
  assert.equal(s.resolver.resolve('jay').personId, '1');
});

test('an alias Hearth cannot safely add does not take the rest of the moment down with it', () => {
  const s = substrate();
  s.identity.addAlias('2', 'Jay');

  const receipt = s.coordinator.apply({
    mutationId: 'm-mixed',
    notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Started a new job at Fathom' }],
    aliases: [{ person_ref: 'Jamie Rivera', alias: 'Jay' }]
  });
  assert.equal(receipt.ok, true, 'the fact was worth keeping regardless');
  assert.equal(receipt.written.notes.length, 1);
  assert.equal(receipt.rejected.some(r => r.what === 'alias' && r.reason === 'alias_ambiguous'), true,
    'and the question about the name is returned to be asked');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 7 — Duplicate retry
   ──────────────────────────────────────────────────────────────────────────── */

test('the same semantic action delivered twice writes once', () => {
  const s = substrate();
  const proposal = {
    mutationId: 'm-retry',
    notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Started at a new firm downtown' }],
    memories: [{ person_refs: ['Kelly Moore'], text: 'Celebrated with her on Friday' }],
    intentions: [{ person_ref: 'Kelly Moore', text: 'Ask how the first week went' }]
  };

  const first = s.coordinator.apply(proposal);
  const second = s.coordinator.apply(proposal);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true, 'a retry succeeds rather than erroring');
  assert.equal(s.lifeContext.all().length, 1, 'one note');
  assert.equal(s.memoryList.length, 1, 'one memory');
  assert.equal(s.intentionList.length, 1, 'one intention');
  assert.equal(second.written.notes.length, 0, 'and the receipt is honest that it wrote nothing new');
  assert.ok(second.duplicates.length >= 1);
});

test('the same fact said again in different words is not stored twice', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'Ryan started a new job' }] });
  s.coordinator.apply({ mutationId: 'm2', notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'a new job Ryan started!' }] });
  assert.equal(s.lifeContext.active().length, 1, 'the semantic fingerprint catches the human duplicate');
});

test('a duplicate calendar commit does not create a second event', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1'] });
  await s.commands.commit_occurrence(proposed.occurrence.id);
  const again = await s.commands.commit_occurrence(proposed.occurrence.id);
  assert.equal(again.ok, true);
  assert.equal(again.externalWritten, false, 'the receipt says plainly that nothing new was written');
  assert.equal(s.plugin.__createCount(), 1);
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 8 — Partial failure
   ──────────────────────────────────────────────────────────────────────────── */

test('a compound moment whose second write fails leaves nothing behind', () => {
  const s = substrate();

  // The note store writes to injected storage; the memory store refuses when storage does.
  const original = s.memories.create;
  let calls = 0;
  s.memories.create = input => { calls += 1; return null; };

  const coordinator = Mutation.createLifeContextCoordinator({
    lifeContext: s.lifeContext, memories: s.memories, intentions: s.intentions,
    resolver: s.resolver, workingSet: s.workingSet,
    journal: {
      snapshot: () => [[s.lifeContext.storageKey, s.storage.read(s.lifeContext.storageKey)]],
      restore(token) {
        for (const [key, value] of token) { if (value === null) s.storage.map.delete(key); else s.storage.map.set(key, value); }
        s.lifeContext.reload();
        return true;
      }
    },
    now: () => 7000
  });

  const receipt = coordinator.apply({
    mutationId: 'm-partial',
    notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Got the promotion at work' }],
    memories: [{ person_refs: ['Kelly Moore'], text: 'Took her out to celebrate' }]
  });

  assert.equal(receipt.ok, false, 'the receipt reports failure, so the model cannot claim it remembered');
  assert.equal(receipt.failure.stage, 'memory');
  assert.equal(receipt.failure.restored, true);
  assert.equal(calls, 1);
  assert.equal(s.lifeContext.all().length, 0, 'the note that had already succeeded was rolled back');
  s.memories.create = original;
});

test('a calendar write failing after the plan is saved reports the truth, and keeps the plan', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1'] });
  const id = proposed.occurrence.id;

  s.plugin.failNext = 'calendar unavailable';
  const committed = await s.commands.commit_occurrence(id);

  assert.equal(committed.ok, true, 'the plan itself was kept');
  assert.equal(committed.externalWritten, false);
  assert.match(committed.message, /could not be added to Apple Calendar/,
    'the message states what actually happened, not what was attempted');
  assert.equal(s.occurrences.find(id).lifecycleStatus, 'confirmed');
  assert.equal(s.links.forOccurrence(id).syncStatus, 'failed', 'the link carries the failure for later repair');
});

test('a refused confirmation writes nothing at all', async () => {
  const s = substrate({ confirmAll: false });
  const proposed = await s.commands.propose_occurrence({ title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1'] });
  const committed = await s.commands.commit_occurrence(proposed.occurrence.id);
  assert.equal(committed.ok, false);
  assert.equal(committed.reason, 'not_confirmed');
  assert.equal(s.plugin.__createCount(), 0);
});

test('an external command with no confirmer wired fails closed', async () => {
  const storage = memoryStorage();
  const occurrences = Occ.createOccurrenceStore({ storage, now: () => 5000 });
  const links = Links.createCalendarLinkStore({ storage, now: () => 5000 });
  const plugin = fakePlugin();
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  const sync = Sync.createCalendarSyncCoordinator({ occurrences, links, events, linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS });
  const commands = Commands.createHearthCommandService({ occurrences, links, sync, now: () => 5000 }); // no confirm

  const proposed = await commands.propose_occurrence({ title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000 });
  const committed = await commands.commit_occurrence(proposed.occurrence.id);
  assert.equal(committed.ok, false);
  assert.equal(committed.reason, 'not_confirmed');
  assert.equal(plugin.__createCount(), 0, 'a missing gate is a closed gate');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 9 — Stale revision
   ──────────────────────────────────────────────────────────────────────────── */

test('a write built on stale context is refused with the current revision', async () => {
  let value = { screen: 'home' };
  const context = Kernel.createContextProviderRegistry({});
  context.register('screen', () => value);
  const tools = Kernel.createToolRegistry({ getRevision: () => context.getRevision() });

  let writes = 0;
  tools.register({
    name: 'write_thing', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    handler: () => { writes += 1; return { ok: true }; }
  });

  await context.refresh({ force: true });
  const stale = context.getRevision();

  // Something else changes the world between the read and the write.
  value = { screen: 'person_profile' };
  await context.refresh({});
  assert.notEqual(context.getRevision(), stale);

  const refused = await tools.execute({ name: 'write_thing', arguments: { text: 'hi' }, contextRevision: stale }, { sessionId: 'S1' });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 'stale_context');
  assert.equal(refused.currentRevision, context.getRevision(), 'the model is told what to retry with');
  assert.equal(writes, 0, 'nothing was written on stale ground');

  const retried = await tools.execute({ name: 'write_thing', arguments: { text: 'hi' }, contextRevision: context.getRevision() }, { sessionId: 'S1' });
  assert.equal(retried.ok, true);
  assert.equal(writes, 1);
});

test('GAP: revision tracks the screen, not the records — a person can change without invalidating a read', async () => {
  const s = substrate();
  const context = Kernel.createContextProviderRegistry({});
  context.register('screen', () => ({ screen: 'home' }));
  await context.refresh({ force: true });
  const before = context.getRevision();

  // A durable fact about Jamie changes.
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Moved to Portland last month' }] });
  await context.refresh({});

  assert.equal(context.getRevision(), before,
    'GAP: the context revision did not move, because it only fingerprints screen state');

  /* The session working set is what actually protects this, and it does work — but it is
     per-session memory, not a guarantee the kernel enforces. A tool result held by the
     model from before the mutation is not detectably stale. */
  s.workingSet.remember('search', 'jamie', { note: 'old' }, { personIds: ['1'] });
  const dropped = s.workingSet.invalidatePeople(['1']);
  assert.equal(dropped.length, 1, 'the working set does invalidate correctly when told who changed');
});

/* ────────────────────────────────────────────────────────────────────────────
   Scenario 10 — Correction
   ──────────────────────────────────────────────────────────────────────────── */

test('a correction retires the wrong claim, records the right one, and explains the difference', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Birthday is April 12' }] });
  const wrong = s.lifeContext.active()[0];

  const receipt = s.coordinator.correct({
    mutationId: 'm2',
    supersedes_note_ids: [wrong.id],
    replacement: { person_ref: 'Jamie Rivera', kind: 'fact', text: 'Birthday is April 13' }
  });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.superseded[0], wrong.id);
  assert.equal(s.lifeContext.find(wrong.id).status, 'superseded');
  assert.equal(s.lifeContext.find(wrong.id).supersededBy, receipt.written.notes[0]);
  assert.equal(s.lifeContext.forPerson('1').length, 1);
  assert.equal(s.lifeContext.forPerson('1')[0].text, 'Birthday is April 13');
  assert.equal(s.lifeContext.all().length, 2, 'the history explains itself');
});

test('a correction can find its target by description rather than by id', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Kelly Moore', kind: 'life_event', text: 'Moving to Denver in August' }] });

  const receipt = s.coordinator.correct({
    mutationId: 'm2',
    supersedes_about: 'Kelly Moore',
    supersedes_query: 'moving Denver',
    replacement: { person_ref: 'Kelly Moore', kind: 'fact', text: 'Not moving after all, staying put' }
  });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.superseded.length, 1);
  assert.equal(s.lifeContext.forPerson('4').length, 1);
  assert.match(s.lifeContext.forPerson('4')[0].text, /Not moving/);
});

test('a correction cannot reach across people to retire something unrelated', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Ryan Patel', kind: 'life_event', text: 'Moving to Denver in August' }] });
  s.coordinator.apply({ mutationId: 'm2', notes: [{ person_ref: 'Kelly Moore', kind: 'life_event', text: 'Moving to Denver in August' }] });

  s.coordinator.correct({
    mutationId: 'm3',
    supersedes_about: 'Kelly Moore',
    supersedes_query: 'moving Denver',
    replacement: { person_ref: 'Kelly Moore', kind: 'fact', text: 'Not moving after all, staying put' }
  });

  assert.equal(s.lifeContext.forPerson('3').length, 1, "Ryan's identical fact is untouched");
  assert.match(s.lifeContext.forPerson('3')[0].text, /Moving to Denver/);
});

test('"forget what I just said" withdraws the whole moment, across every store it touched', () => {
  const s = substrate();
  const receipt = s.coordinator.apply({
    mutationId: 'm-turn-1',
    notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Got the promotion at work' }],
    memories: [{ person_refs: ['Kelly Moore'], text: 'We went out to celebrate the promotion' }],
    interactions: [{ person_refs: ['Kelly Moore'], channel: 'in_person', title: 'Celebration dinner' }],
    intentions: [{ person_ref: 'Kelly Moore', text: 'Ask how the first week went', kind: 'intention' }]
  });
  assert.equal(receipt.ok, true);

  // Something from a different moment, to prove the reach is bounded by the mutation id.
  s.coordinator.apply({ mutationId: 'm-turn-2', notes: [{ person_ref: 'Kelly Moore', kind: 'preference', text: 'Prefers mornings for calls' }] });

  const reverted = s.coordinator.revertMoment('m-turn-1');
  assert.equal(reverted.ok, true);
  assert.equal(reverted.removed.notes.length, 1);
  assert.equal(reverted.removed.memories.length, 1);
  assert.equal(reverted.removed.interactions.length, 1);
  assert.equal(reverted.removed.intentions.length, 1);
  assert.deepEqual(reverted.unreachable, [], 'nothing was left behind unmentioned');

  assert.equal(s.lifeContext.all().length, 1, 'only the other moment survives');
  assert.match(s.lifeContext.all()[0].text, /mornings/);
  assert.equal(s.memoryList.length, 0);
  assert.equal(s.intentionList.length, 0);
  assert.equal(s.occurrences.all().length, 0);
});

test('withdrawing a correction puts back the claim it retired', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm-first', notes: [{ person_ref: 'Jamie Rivera', kind: 'fact', text: 'Starts the new job on Monday' }] });
  s.coordinator.correct({
    mutationId: 'm-fix',
    supersedes_about: 'Jamie Rivera', supersedes_query: 'starts new job',
    replacement: { person_ref: 'Jamie Rivera', kind: 'fact', text: 'Starts the new job on Wednesday' }
  });
  assert.match(s.lifeContext.current()[0].text, /Wednesday/);

  const reverted = s.coordinator.revertMoment('m-fix');
  assert.equal(reverted.ok, true);
  assert.equal(reverted.reinstated.length, 1, 'the correction is withdrawn, so Monday was never wrong');
  assert.equal(s.lifeContext.current().length, 1);
  assert.match(s.lifeContext.current()[0].text, /Monday/);
});

test('withdrawing a moment cannot reach a memory the user typed themselves', () => {
  const s = substrate();
  s.memoryList.unshift({ id: 'mem-typed', text: 'The night we drove to the coast', personIds: ['4'] });
  s.coordinator.apply({ mutationId: 'm-spoken', notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Bought a new car' }] });

  const reverted = s.coordinator.revertMoment('m-spoken');
  assert.equal(reverted.ok, true);
  assert.equal(s.memoryList.length, 1, 'a memory with no mutation id is out of reach by construction');
  assert.equal(s.memoryList[0].id, 'mem-typed');
});

test('withdrawing a moment never reaches a plan that is on a calendar', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({
    title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1']
  });
  s.occurrences.update(proposed.occurrence.id, { provenance: { sourceType: 'conversation', mutationId: 'm-plan' } });
  await s.commands.commit_occurrence(proposed.occurrence.id);

  const reverted = s.coordinator.revertMoment('m-plan');
  assert.equal(reverted.ok, true);
  assert.deepEqual(reverted.removed.interactions, []);
  assert.equal(reverted.unreachable.some(u => u.reason === 'not_an_interaction'), true,
    'letting go of a real plan asks about the calendar event first — it is not a sentence to unsay');
  assert.ok(s.occurrences.find(proposed.occurrence.id));
  assert.equal(s.plugin.__size(), 1, 'and the calendar is untouched');
});

/* ────────────────────────────────────────────────────────────────────────────
   Phase 38 — Adversarial: the substrate must fail safely on bad arguments
   ──────────────────────────────────────────────────────────────────────────── */

test('adversarial: malformed and hostile ids are refused rather than acted on', () => {
  const s = substrate();

  for (const bad of ['', '   ', '../../etc', '__proto__', 'constructor', '999999']) {
    const receipt = s.coordinator.apply({
      mutationId: `m-${bad || 'empty'}`,
      notes: [{ person_ref: bad, kind: 'fact', text: 'Something durable about them' }]
    });
    assert.equal(receipt.ok, false, `"${bad}" must not resolve to anyone`);
    assert.equal(s.lifeContext.all().length, 0);
  }
});

test('adversarial: a deleted person takes their notes with them', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Started at a new firm' }] });
  assert.equal(s.lifeContext.active().length, 1);

  s.lifeContext.removeParticipant('4');
  assert.equal(s.lifeContext.active().length, 0, 'no claim survives about a person Hearth no longer has');
});

test('adversarial: an occurrence with an end before its start is repaired, not stored corrupt', () => {
  const s = substrate();
  const created = s.occurrences.create({ title: 'Backwards', startDate: 2000000000000, endDate: 1000000000000, participantIds: ['1'] });
  assert.equal(created.ok, true);
  assert.ok(created.occurrence.endDate > created.occurrence.startDate, 'an impossible interval is corrected to a sane one');
});

test('adversarial: an unparseable time never becomes the epoch', () => {
  const s = substrate();
  const created = s.occurrences.create({ title: 'No time yet', startDate: null, endDate: null, participantIds: ['1'] });
  assert.equal(created.occurrence.startDate, null, 'absent stays absent rather than becoming 1 Jan 1970');
  assert.equal(created.occurrence.lifecycleStatus, 'draft');
});

test('adversarial: committing a plan with no time is refused before any calendar call', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Someday', participantIds: ['1'] });
  const committed = await s.commands.commit_occurrence(proposed.occurrence.id);
  assert.equal(committed.ok, false);
  assert.equal(committed.reason, 'no_time');
  assert.equal(s.plugin.calls.length, 0);
});

test('adversarial: operating on an unknown occurrence id fails cleanly', async () => {
  const s = substrate();
  for (const call of [
    () => s.commands.commit_occurrence('occ-nope'),
    () => s.commands.update_calendar_event('occ-nope', { startDate: 2000000000000 }),
    () => s.commands.cancel_occurrence('occ-nope')
  ]) {
    const receipt = await call();
    assert.equal(receipt.ok, false);
    assert.equal(receipt.reason, 'not_found');
  }
});

test('adversarial: deleting an already-deleted plan does not corrupt state', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Dinner', startDate: 2000000000000, endDate: 2000003600000, participantIds: ['1'] });
  const id = proposed.occurrence.id;
  await s.commands.commit_occurrence(id);
  await s.commands.cancel_occurrence(id, { externalAction: 'delete' });
  const again = await s.commands.cancel_occurrence(id, { externalAction: 'delete' });
  assert.equal(again.ok, true, 'a second cancel is harmless');
  assert.equal(s.plugin.__size(), 0);
});

test('adversarial: a superseded note cannot be superseded a second time into a loop', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Lives in Boulder' }] });
  const note = s.lifeContext.active()[0];
  s.lifeContext.supersede(note.id);
  const again = s.lifeContext.supersede(note.id);
  assert.equal(again.ok, true);
  assert.equal(again.alreadySuperseded, true);
});

test('adversarial: a confirmation token cannot be replayed, reused across sessions, or altered', async () => {
  const context = Kernel.createContextProviderRegistry({});
  context.register('screen', () => ({ screen: 'home' }));
  const tools = Kernel.createToolRegistry({ getRevision: () => context.getRevision() });
  let ran = 0;
  tools.register({
    name: 'external_write', policy: Kernel.POLICIES.CONFIRMATION_REQUIRED,
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    handler: () => { ran += 1; return { ok: true }; }
  });
  await context.refresh({ force: true });
  const revision = context.getRevision();

  const held = await tools.execute({ name: 'external_write', arguments: { id: 'a' }, contextRevision: revision }, { sessionId: 'S1' });
  assert.equal(held.status, 'confirmation_required');
  assert.equal(ran, 0, 'the model asking is not the user approving');

  const wrongSession = await tools.confirmationController.approve(held.confirmationToken, { sessionId: 'S2' });
  assert.equal(wrongSession.status, 'confirmation_session_mismatch');
  assert.equal(ran, 0);

  const approved = await tools.confirmationController.approve(held.confirmationToken, { sessionId: 'S1' });
  assert.equal(approved.ok, true);
  assert.equal(ran, 1);

  const replayed = await tools.confirmationController.approve(held.confirmationToken, { sessionId: 'S1' });
  assert.equal(replayed.status, 'confirmation_replayed');
  assert.equal(ran, 1, 'approving twice runs the action once');
});

test('adversarial: a forbidden tool cannot be reached, with or without confirmation', async () => {
  const tools = Kernel.createToolRegistry({ getRevision: () => 0 });
  tools.register({
    name: 'send_message', policy: Kernel.POLICIES.FORBIDDEN,
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false }
  });
  const refused = await tools.execute({ name: 'send_message', arguments: {}, contextRevision: 0 }, { sessionId: 'S1' });
  assert.equal(refused.status, 'forbidden');
});

test('adversarial: arguments outside the schema never reach a handler', async () => {
  const tools = Kernel.createToolRegistry({ getRevision: () => 0 });
  let ran = 0;
  tools.register({
    name: 'save', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
    inputSchema: { type: 'object', properties: { text: { type: 'string', maxLength: 10 } }, required: ['text'], additionalProperties: false },
    handler: () => { ran += 1; return {}; }
  });

  for (const args of [{}, { text: 123 }, { text: 'x'.repeat(50) }, { text: 'ok', extra: true }]) {
    const result = await tools.execute({ name: 'save', arguments: args, contextRevision: 0 }, { sessionId: 'S1' });
    assert.equal(result.ok, false, `${JSON.stringify(args)} must be rejected`);
    assert.equal(result.status, 'invalid_arguments');
  }
  assert.equal(ran, 0);
});

test('adversarial: a tool call with no session is refused', async () => {
  const tools = Kernel.createToolRegistry({ getRevision: () => 0 });
  tools.register({
    name: 'read', policy: Kernel.POLICIES.READ,
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    handler: () => ({})
  });
  const refused = await tools.execute({ name: 'read', arguments: {}, contextRevision: 0 }, {});
  assert.equal(refused.status, 'invalid_session');
});

/* ────────────────────────────────────────────────────────────────────────────
   Cross-domain composition — what a broad question actually costs
   ──────────────────────────────────────────────────────────────────────────── */

test('GAP: answering "should I check in on anyone this week" requires N+1 reads with no ranking', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Kelly Moore', kind: 'life_event', text: 'Having surgery next week' }] });
  s.coordinator.apply({ mutationId: 'm2', notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'Started a new job at Fathom' }] });

  /* There is no tool that answers this. The only composition available is: search each
     person individually. With six people that is six calls; with a real address book it
     does not terminate. Nothing ranks, nothing filters by significance, and nothing
     surfaces "who has something going on" without naming the people first. */
  const perPerson = s.people.map(person => ({
    personId: String(person.id),
    notes: s.lifeContext.forPerson(String(person.id))
  }));
  const withSomething = perPerson.filter(entry => entry.notes.length);
  assert.equal(withSomething.length, 2);
  assert.equal(perPerson.length, 6, 'GAP: six reads to answer one question, and the caller had to know all six names');

  // There is no store-wide "what is going on" retrieval.
  assert.equal(typeof s.lifeContext.recent, 'undefined',
    'GAP: no cross-person retrieval by recency, importance, or life-change signal');
});

test('a question that names nobody has an entry point, still bounded and still honest', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm1', notes: [{ person_ref: 'Kelly Moore', kind: 'life_event', text: 'Having surgery next week' }] });
  s.coordinator.apply({ mutationId: 'm2', notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'Started a new job at Fathom' }] });

  const unscoped = s.lifeContext.search({ personIds: [], query: 'surgery' });
  assert.equal(unscoped.length, 1, 'searching across everyone finds it without naming them first');
  assert.equal(unscoped[0].personIds[0], '4');

  // Bounded, like every other read here.
  assert.ok(s.lifeContext.search({ personIds: [], query: '', limit: 1 }).length <= 1);
  // And it still says nothing when it knows nothing.
  assert.deepEqual(s.lifeContext.search({ personIds: [], query: 'wedding' }), []);
});

/* ────────────────────────────────────────────────────────────────────────────
   Phase 30 — "Move dinner with Jamie to Sunday", the whole way round

   One plan, made by tap, exported by tap, moved by voice, edited by tap again, retried,
   deleted in Apple Calendar, and finally let go. There must be exactly one Hearth record
   and exactly one calendar event at every step, and no orphans at the end.
   ──────────────────────────────────────────────────────────────────────────── */

const SATURDAY = Date.parse('2026-08-22T19:00:00Z');
const SUNDAY_DINNER = Date.parse('2026-08-23T19:00:00Z');

test('one dinner with Jamie, from tap to voice to Apple Calendar and back', async () => {
  const s = substrate();

  // 1–2. Made in the UI, then exported. The export path reaches the same command layer.
  s.planList.push(uiPlan({ id: 'plan-jamie', personId: 1, what: 'Dinner with Jamie', whenTimestamp: SATURDAY, state: 'confirmed' }));
  migrate(s);
  const occurrenceId = s.planList[0].occurrenceId;
  const exported = await s.commands.commit_occurrence(occurrenceId);
  assert.equal(exported.externalWritten, true);

  // 3. One link, one event.
  const link = s.links.forOccurrence(occurrenceId);
  assert.ok(link.externalEventIdentifier);
  assert.equal(link.syncStatus, 'synced');
  assert.equal(s.plugin.__createCount(), 1);
  assert.equal(s.links.all().length, 1);

  // 4–5. Moved through the command path, the way a voice request would.
  const moved = await s.commands.update_calendar_event(occurrenceId, { startDate: SUNDAY_DINNER, endDate: SUNDAY_DINNER + 3600000 });
  assert.equal(moved.externalWritten, true);
  assert.equal(s.plugin.__get(link.externalEventIdentifier).startDate, SUNDAY_DINNER, 'the existing event moved');
  assert.equal(s.plugin.__createCount(), 1, 'nothing was created to move it');

  // 6–7. Back through the UI. Reconciliation must find the same canonical record.
  const afterUi = migrate(s);
  assert.equal(afterUi.created, 0);
  assert.equal(s.occurrences.all().length, 1);
  assert.equal(s.planList[0].occurrenceId, occurrenceId);
  assert.equal(s.planList[0].whenTimestamp, SUNDAY_DINNER, 'and Tending shows Sunday');

  // 8–9. A retried command — the classic duplicate-event moment.
  const retried = await s.commands.commit_occurrence(occurrenceId);
  assert.equal(retried.ok, true);
  assert.equal(retried.externalWritten, false);
  assert.equal(s.plugin.__createCount(), 1);
  assert.equal(s.links.all().length, 1);

  // 10–12. Deleted in Apple Calendar. Hearth is honest about it rather than rebuilding it.
  s.plugin.deleteEvent({ id: link.externalEventIdentifier });
  const pulled = await s.sync.pullOccurrence(occurrenceId);
  assert.equal(pulled.deleted, true);
  assert.equal(s.occurrences.find(occurrenceId), null, 'one shared layer: deleted there is let go here');

  const afterDeletion = migrate(s);
  assert.equal(afterDeletion.created, 0, 'reconciliation must never resurrect a cancelled dinner');
  assert.equal(afterDeletion.released, 1);
  assert.equal(s.planList[0].state, 'released');
  assert.equal(s.planList[0].occurrenceId, undefined, 'and the stale pointer is gone');
  assert.equal(s.occurrences.all().length, 0);

  // 13–14. No orphan links anywhere.
  assert.deepEqual(s.links.all().filter(l => l.externalEventIdentifier), []);
  assert.equal(s.plugin.__size(), 0);
});

test('a plan with no calendar event is not asked for calendar permission it does not need', async () => {
  const s = substrate();
  const proposed = await s.commands.propose_occurrence({ title: 'Walk', startDate: SATURDAY, endDate: SATURDAY + 3600000, participantIds: ['1'] });
  const before = s.confirmations.length;

  const moved = await s.commands.update_calendar_event(proposed.occurrence.id, { startDate: SUNDAY_DINNER, endDate: SUNDAY_DINNER + 3600000 });
  assert.equal(moved.ok, true);
  assert.equal(moved.externalWritten, false);
  assert.equal(s.confirmations.length, before,
    'a question about a calendar it will not touch is one the user learns to dismiss unread');
  assert.equal(s.occurrences.find(proposed.occurrence.id).startDate, SUNDAY_DINNER, 'and the change still happened');

  // The gate is exactly as it was wherever something really does leave the device.
  await s.commands.commit_occurrence(proposed.occurrence.id);
  assert.equal(s.confirmations.length, before + 1);
  const cancelled = await s.commands.cancel_occurrence(proposed.occurrence.id, { externalAction: 'delete' });
  assert.equal(cancelled.ok, true);
  assert.equal(s.confirmations.length, before + 2, 'deleting from the calendar is still asked about');
});

/* ────────────────────────────────────────────────────────────────────────────
   Phase 31 — Migration regression: an old device's data, joined once
   ──────────────────────────────────────────────────────────────────────────── */

test('a week of real persisted plans migrates to exactly one record each', () => {
  const s = substrate();
  /* Representative of what is actually on disk: a Gathering plan, a group plan, an
     undated intention, one already exported to Calendar, one completed, one let go. */
  s.planList.push(
    uiPlan({ id: 'he-1', personId: 1, what: 'Coffee', whenTimestamp: SATURDAY, state: 'confirmed', source: 'hearth_evening' }),
    uiPlan({ id: 'heg-1', groupActivity: true, personId: undefined, personIds: [1, 3, 4], groupKey: 'friends', what: 'Board games', whenTimestamp: SUNDAY_DINNER }),
    uiPlan({ id: 'p-vague', personId: 4, what: 'Call sometime', when: 'This week' }),
    uiPlan({
      id: 'p-exported', personId: 3, what: 'Dinner', whenTimestamp: SATURDAY, state: 'confirmed',
      calendarWrite: { v: 1, eventId: 'EK-old', fingerprint: 'f', writtenAt: '2026-08-01T00:00:00Z' }
    }),
    uiPlan({ id: 'p-done', personId: 3, what: 'Lunch', whenTimestamp: 1000, state: 'reflected', outcome: 'happened', happenedAt: 1500, done: true }),
    uiPlan({ id: 'p-gone', personId: 4, what: 'Hike', whenTimestamp: 2000, state: 'released', done: true })
  );

  const first = migrate(s);
  assert.equal(first.created, 6);
  assert.equal(first.adoptedLinks, 1);
  assert.equal(first.failed.length, 0);

  // Running it again — every launch does — must change nothing at all.
  const second = migrate(s);
  assert.equal(second.created, 0);
  assert.equal(second.changed, 0);
  assert.equal(second.adoptedLinks, 0);
  assert.equal(s.occurrences.all().length, 6, 'six plans, six occurrences, no duplicates');
  assert.equal(s.planList.length, 6, 'and six plans, none added');
  assert.equal(s.links.all().length, 1, 'one link, for the one plan that really has an event');

  // Nothing was lost in translation.
  const group = s.occurrences.byLegacyPlanId('heg-1');
  assert.deepEqual(group.participantIds, ['1', '3', '4'], 'participants survived');
  assert.equal(group.gatheringId, 'friends');
  assert.equal(s.occurrences.byLegacyPlanId('p-vague').startDate, null, 'a free-text "when" stayed a free-text when');
  assert.equal(s.occurrences.byLegacyPlanId('p-done').lifecycleStatus, 'completed');
  // Phase 16: was 1500, the plan's `happenedAt` — the answer's time standing in for the lunch's.
  assert.equal(s.occurrences.byLegacyPlanId('p-done').occurredAt, 1000, 'it happened at the time it was held');
  assert.equal(s.planList.find(plan => plan.id === 'p-done').happenedAt, 1500, 'and when it was answered is still on the plan');
  assert.equal(s.occurrences.byLegacyPlanId('p-gone').lifecycleStatus, 'cancelled');
  assert.equal(s.occurrences.byLegacyPlanId('he-1').createdAt, 1000, 'timestamps survived');

  // Tending still shows exactly what it showed: the three that are still open.
  assert.equal(s.planList.filter(plan => !plan.done).length, 4);
});

test('migration reports failure honestly rather than half-joining a plan', () => {
  const s = substrate();
  s.planList.push(uiPlan({ id: 'p-1', personId: 1, whenTimestamp: SATURDAY, state: 'confirmed' }));
  s.storage.failWrites = true;

  const summary = migrate(s);
  assert.equal(summary.ok, false);
  assert.equal(summary.created, 0);
  assert.equal(summary.failed[0].reason, 'persistence_failed');
  assert.equal(s.planList[0].occurrenceId, undefined, 'the plan is exactly as it was');

  // And it succeeds cleanly once the device has room, with no leftover from the attempt.
  s.storage.failWrites = false;
  const retry = migrate(s);
  assert.equal(retry.created, 1);
  assert.equal(s.occurrences.all().length, 1);
});

/* ────────────────────────────────────────────────────────────────────────────
   Phase 25–29 — One real life moment, start to finish

   The sentence the whole substrate exists to hold:

     "I ran into Ryan after church today. He's starting a new job Monday and seemed
      pretty nervous about it. I told him I'd check in later this week."

   No model runs. The structured writes below are what a capable one would produce, so
   what is under test is whether the ground beneath it holds.
   ──────────────────────────────────────────────────────────────────────────── */

const SUNDAY = Date.parse('2026-08-16T11:30:00Z');
const MONDAY = '2026-08-17';
const LATER_THIS_WEEK = Date.parse('2026-08-21T17:00:00Z');

function ryanMoment(s, mutationId = 'moment-ryan') {
  return s.coordinator.apply({
    mutationId,
    sessionId: 'session-1',
    turnId: 'turn-4',
    interactions: [{
      person_refs: ['Ryan Patel'], occurred_at: SUNDAY, channel: 'in_person',
      title: 'Ran into Ryan after church'
    }],
    notes: [
      { person_ref: 'Ryan Patel', kind: 'life_event', text: 'Starts a new job on Monday', occurred_on: MONDAY },
      { person_ref: 'Ryan Patel', kind: 'observation', text: 'Seemed pretty nervous about the new job' }
    ],
    intentions: [{
      person_ref: 'Ryan Patel', text: 'Check in about the new job',
      kind: 'promise', due_at: LATER_THIS_WEEK
    }]
  });
}

test('the whole moment lands as four typed records sharing one transaction', () => {
  const s = substrate();
  const receipt = ryanMoment(s);

  assert.equal(receipt.ok, true);
  assert.equal(receipt.written.interactions.length, 1);
  assert.equal(receipt.written.notes.length, 2);
  assert.equal(receipt.written.intentions.length, 1);
  assert.deepEqual(receipt.people, ['3'], 'one person, correctly identified, nothing filed elsewhere');

  const interaction = s.occurrences.lastInteraction('3');
  assert.equal(interaction.occurredAt, SUNDAY);
  assert.equal(interaction.channel, 'in_person');
  assert.equal(interaction.startDate, null, 'no plan was invented for something that already happened');

  const event = s.lifeContext.current().find(n => n.kind === 'life_event');
  assert.equal(event.occurredOn, MONDAY);
  const observation = s.lifeContext.current().find(n => n.kind === 'observation');
  assert.match(observation.text, /nervous/);
  assert.equal(observation.kind, 'observation',
    'what the user perceived is never stored as an objective fact about Ryan');

  const promise = s.commitments.unresolved({ personId: '3' })[0];
  assert.equal(promise.kind, 'promise');
  assert.equal(promise.dueAt, LATER_THIS_WEEK);
  assert.equal(promise.owedToPersonId, '3');

  // Every record can be traced to the same moment, which is what makes it undoable as one.
  const moment = 'moment-ryan';
  assert.equal(s.occurrences.byMutationId(moment).length, 1);
  assert.equal(s.lifeContext.byMutationId(moment).length, 2);
  assert.equal(s.commitments.byMutationId(moment).length, 1);
  assert.equal(s.lifeContext.byMutationId(moment)[0].provenance.sourceType, 'conversation');
  assert.equal(s.lifeContext.byMutationId(moment)[0].provenance.sessionId, 'session-1');
});

test('"when did I last see Ryan?" is answered by the record, not by reading prose', () => {
  const s = substrate();
  ryanMoment(s);

  const seen = s.occurrences.lastInteraction('3', { channels: ['in_person'] });
  assert.equal(seen.occurredAt, SUNDAY);
  assert.equal(seen.channel, 'in_person', 'and Hearth can say how, because it was told');

  // Nobody else acquired an interaction from a moment that was not about them.
  assert.equal(s.occurrences.lastInteraction('1'), null);
});

test('"what did I say I would do?" returns the promise and nothing settled', () => {
  const s = substrate();
  ryanMoment(s);
  s.commitments.create({ personId: '4', text: 'Send Kelly the recipe', kind: 'intention', status: 'closed' });

  const open = s.commitments.unresolved();
  assert.equal(open.length, 1);
  assert.match(open[0].text, /Check in/);
  assert.equal(open[0].personName, 'Ryan Patel');
});

test('"what\'s going on with Ryan?" composes without traversing unrelated stores', () => {
  const s = substrate();
  ryanMoment(s);

  /* Exactly what `get_person_context` assembles: current context, recent interactions,
     unresolved commitments. Composed from three deterministic reads keyed by person. */
  const context = {
    context: s.lifeContext.forPerson('3'),
    recentInteractions: s.occurrences.interactions('3', { limit: 3 }),
    commitments: s.commitments.unresolved({ personId: '3' })
  };

  assert.equal(context.context.length, 2, 'the job and the observation');
  assert.equal(context.recentInteractions.length, 1, 'and that they saw each other on Sunday');
  assert.equal(context.commitments.length, 1, 'and that a check-in is owed');
  assert.ok(context.context.every(note => note.status === 'active'));
});

test('"actually his job doesn\'t start until Wednesday" corrects one claim and only that', () => {
  const s = substrate();
  ryanMoment(s);

  const corrected = s.coordinator.correct({
    mutationId: 'moment-ryan-fix',
    supersedes_about: 'Ryan Patel',
    supersedes_query: 'starts new job monday',
    replacement: { person_ref: 'Ryan Patel', kind: 'life_event', text: 'Starts a new job on Wednesday', occurred_on: '2026-08-19' }
  });
  assert.equal(corrected.ok, true);
  assert.equal(corrected.superseded.length, 1);

  const current = s.lifeContext.current();
  assert.equal(current.filter(n => /new job on/.test(n.text)).length, 1, 'exactly one current answer');
  assert.match(current.find(n => /new job on/.test(n.text)).text, /Wednesday/);

  const retired = s.lifeContext.all().find(n => /Monday/.test(n.text));
  assert.equal(retired.status, 'superseded', 'Monday stops being true without stopping having been said');
  assert.equal(retired.supersededBy, current.find(n => /Wednesday/.test(n.text)).id);
  assert.equal(s.lifeContext.find(current.find(n => /Wednesday/.test(n.text)).id).supersedes, retired.id,
    'the link runs both ways, so the correction is explainable later');

  // Nothing else in the moment moved.
  assert.equal(s.occurrences.lastInteraction('3').occurredAt, SUNDAY);
  assert.equal(s.commitments.unresolved({ personId: '3' }).length, 1);
  assert.ok(s.lifeContext.current().some(n => /nervous/.test(n.text)));
});

test('"never mind about checking in" cancels one commitment and damages nothing else', () => {
  const s = substrate();
  ryanMoment(s);
  const promiseId = s.commitments.unresolved({ personId: '3' })[0].id;

  const released = s.commitments.release(promiseId, { outcome: 'let_go' });
  assert.equal(released.ok, true);
  assert.equal(released.commitment.status, 'released');
  assert.equal(released.commitment.outcome, 'let_go', 'not a failure, and never described as one');

  assert.deepEqual(s.commitments.unresolved(), [], 'it stops being owed');
  assert.equal(s.commitments.all().length, 1, 'and stays in history');

  /* The critical property: a conversational correction aimed at one thing must not undo
     the moment around it. */
  assert.equal(s.occurrences.lastInteraction('3').occurredAt, SUNDAY, 'the interaction remains');
  assert.equal(s.lifeContext.current().length, 2, 'the job and the observation remain');
  assert.equal(s.lifeContext.byMutationId('moment-ryan').length, 2);
});

test('"forget everything I just told you" reverses the whole moment, which is a different act', () => {
  const s = substrate();
  ryanMoment(s);
  // Something said in a different breath, which must survive.
  s.coordinator.apply({ mutationId: 'moment-other', notes: [{ person_ref: 'Kelly Moore', kind: 'preference', text: 'Prefers texting to calling' }] });

  const reverted = s.coordinator.revertMoment('moment-ryan');
  assert.equal(reverted.ok, true);
  assert.deepEqual(reverted.unreachable, []);
  assert.equal(reverted.removed.notes.length, 2);
  assert.equal(reverted.removed.interactions.length, 1);
  assert.equal(reverted.removed.intentions.length, 1);

  assert.deepEqual(s.occurrences.interactions('3'), []);
  assert.deepEqual(s.lifeContext.forPerson('3'), []);
  assert.deepEqual(s.commitments.forPerson('3'), []);
  assert.equal(s.lifeContext.current().length, 1, 'the other moment is untouched');
  assert.match(s.lifeContext.current()[0].text, /texting/);
});

test('the same moment delivered twice writes once, across all four stores', () => {
  const s = substrate();
  const first = ryanMoment(s);
  const second = ryanMoment(s);

  assert.equal(first.ok && second.ok, true);
  assert.equal(s.occurrences.all().length, 1);
  assert.equal(s.lifeContext.all().length, 2);
  assert.equal(s.intentionList.length, 1);
  assert.equal(second.written.notes.length, 0, 'the replay wrote nothing new');
  assert.equal(second.duplicates.length, 4, 'and said so for every record');
});

/* ────────────────────────────────────────────────────────────────────────────
   Phase 32 — Failure paths on the new semantics
   ──────────────────────────────────────────────────────────────────────────── */

test('adversarial: an unreadable due time is refused rather than becoming the epoch', () => {
  const s = substrate();
  const receipt = s.coordinator.apply({
    mutationId: 'm-bad-time',
    intentions: [{ person_ref: 'Ryan Patel', text: 'Call him back', kind: 'promise', due_at: 'next Thursdayish' }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.rejected[0].reason, 'unreadable_time');
  assert.equal(s.intentionList.length, 0, 'a permanently-overdue promise is worse than none');
});

test('adversarial: an interaction with nobody Hearth can name writes nothing', () => {
  const s = substrate();
  const unknown = s.coordinator.apply({
    mutationId: 'm-nobody', interactions: [{ person_refs: ['Audrey'], channel: 'in_person' }]
  });
  assert.equal(unknown.ok, false);
  assert.equal(s.occurrences.all().length, 0);
  assert.equal(s.people.length, 6, 'and no person was created to hold it');

  const ambiguous = s.coordinator.apply({
    mutationId: 'm-which-jamie', interactions: [{ person_refs: ['Jamie'], channel: 'in_person' }]
  });
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.questions[0].status, 'ambiguous');
  assert.equal(ambiguous.questions[0].candidates.length, 2, 'it asks which one rather than picking');
});

test('adversarial: completing a commitment twice does not move when it was kept', () => {
  const s = substrate();
  const made = s.commitments.create({ personId: '3', text: 'Call Ryan', kind: 'promise' });
  assert.equal(s.commitments.complete(made.commitment.id, { at: 9000 }).ok, true);

  const again = s.commitments.complete(made.commitment.id, { at: 50000 });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already_resolved');
  assert.equal(s.commitments.find(made.commitment.id).completedAt, 9000, 'the first answer stands');
});

test('adversarial: a kept commitment cannot then be let go', () => {
  const s = substrate();
  const made = s.commitments.create({ personId: '3', text: 'Call Ryan', kind: 'promise' });
  s.commitments.complete(made.commitment.id);

  const released = s.commitments.release(made.commitment.id);
  assert.equal(released.ok, false);
  assert.equal(released.reason, 'already_completed');
  assert.equal(s.commitments.find(made.commitment.id).status, 'closed');
});

test('adversarial: a commitment for nobody is refused', () => {
  const s = substrate();
  assert.equal(s.commitments.create({ text: 'Do a thing', kind: 'intention' }).reason, 'unresolved_person');
  assert.equal(s.commitments.create({ personId: '3', text: '   ' }).reason, 'empty_text');
  assert.equal(s.commitments.reschedule('nope', 1000).reason, 'not_found');
  assert.equal(s.commitments.complete('nope').reason, 'not_found');
});

test('adversarial: a failed write partway through a moment leaves nothing behind', () => {
  const s = substrate();
  s.coordinator.apply({ mutationId: 'm-before', notes: [{ person_ref: 'Kelly Moore', kind: 'fact', text: 'Bought a new car' }] });

  const original = s.memories.create;
  s.memories.create = () => null;
  const receipt = s.coordinator.apply({
    mutationId: 'm-half',
    interactions: [{ person_refs: ['Ryan Patel'], channel: 'in_person' }],
    notes: [{ person_ref: 'Ryan Patel', kind: 'fact', text: 'Moved to a new apartment' }],
    memories: [{ person_refs: ['Ryan Patel'], text: 'Helped him carry boxes all afternoon' }]
  });
  s.memories.create = original;

  assert.equal(receipt.ok, false);
  assert.equal(receipt.failure.stage, 'memory');
  assert.equal(receipt.failure.restored, true);
  assert.deepEqual(s.lifeContext.forPerson('3'), [], 'the note that had already been written was put back');
  assert.deepEqual(s.occurrences.interactions('3'), [], 'so was the interaction');
  assert.equal(s.lifeContext.current().length, 1, 'and the earlier moment was not disturbed');
});

test('adversarial: a superseded claim never comes back as current context', () => {
  const s = substrate();
  ryanMoment(s);
  s.coordinator.correct({
    mutationId: 'm-fix', supersedes_about: 'Ryan Patel', supersedes_query: 'starts new job monday',
    replacement: { person_ref: 'Ryan Patel', kind: 'life_event', text: 'Starts a new job on Wednesday' }
  });

  for (const note of s.lifeContext.forPerson('3')) assert.equal(/Monday/.test(note.text), false);
  for (const note of s.lifeContext.search({ personIds: ['3'], query: 'job' })) assert.equal(/Monday/.test(note.text), false);
  /* `includeExpired` reaches claims whose validity window has passed. It must never reach
     a superseded one: an expiry is time passing, a supersession is the user saying it was
     wrong, and only the first is still worth reading back. */
  const relaxed = s.lifeContext.search({ personIds: ['3'], query: 'job', includeExpired: true });
  assert.equal(relaxed.some(note => /Monday/.test(note.text)), false);
  assert.equal(s.lifeContext.forPerson('3', { includeExpired: true }).some(note => /Monday/.test(note.text)), false);
});
