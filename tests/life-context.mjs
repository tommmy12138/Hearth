/* The conversational memory lifecycle: heard, kept, found again, corrected.

   These are the scenarios from the intelligence specification, written as fixtures rather
   than prose, because every one of them is a way Hearth could quietly lie to someone — by
   filing a fact under the wrong person, by keeping two copies of one moment, by answering
   from a cache the user already corrected, or by saying it remembered something it did not
   manage to save. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const LifeContext = require('../js/domain/life-context.js');
const Resolver = require('../js/agent/entity-resolver.js');
const WorkingSet = require('../js/agent/session-working-set.js');
const Mutation = require('../js/agent/life-context-mutation.js');
const TurnTrace = require('../js/agent/turn-trace.js');

function memoryStorage() {
  const map = new Map();
  return {
    map,
    failWrites: false,
    read(key) { return map.has(key) ? map.get(key) : null; },
    write(key, value) {
      if (this.failWrites) return false;
      map.set(key, value);
      return true;
    }
  };
}

const PEOPLE = [
  { id: 1, name: 'Claire Thompson', cat: 'friends', details: [] },
  { id: 2, name: 'Sarah Nguyen', cat: 'friends', details: [] },
  { id: 3, name: 'Diane Okafor', cat: 'family', meta: 'Family', details: ['My mom. Lives in Ogden.'] },
  { id: 4, name: 'Alex Chen', cat: 'friends', details: [] },
  { id: 5, name: 'Alex Miller', cat: 'work', details: [] },
  { id: 6, name: 'Jake Ellis', cat: 'friends', aliases: ['jakey'], details: [] }
];

/* A stand-in for the canonical Memory store, matching the shape the app's real one
   exposes: idempotent by key, and able to fail. */
function fakeMemories() {
  const records = [];
  return {
    records,
    failCreates: false,
    create(input) {
      if (this.failCreates) return null;
      const existing = records.find(item => input.idempotencyKey && item.idempotencyKey === input.idempotencyKey);
      if (existing) return existing;
      const record = { ...input, id: `mem-${records.length + 1}` };
      records.push(record);
      return record;
    }
  };
}

function fakeIntentions() {
  const records = [];
  return {
    records,
    failAdds: false,
    add(record) {
      if (this.failAdds) return { ok: false, reason: 'persistence_failed' };
      const existing = records.find(item => record.idempotencyKey && item.idempotencyKey === record.idempotencyKey);
      if (existing) return { ok: true, id: existing.id, duplicate: true };
      const entry = { ...record, id: `int-${records.length + 1}` };
      records.push(entry);
      return { ok: true, id: entry.id, duplicate: false };
    }
  };
}

function harness({ people = PEOPLE, storage = memoryStorage() } = {}) {
  let clock = 1_000;
  let counter = 0;
  const lifeContext = LifeContext.createLifeContextStore({
    storage,
    now: () => (clock += 10),
    createId: () => `note-${++counter}`
  });
  const workingSet = WorkingSet.createSessionWorkingSet({ now: () => clock });
  const resolver = Resolver.createEntityResolver({ getPeople: () => people, workingSet });
  const memories = fakeMemories();
  const intentions = fakeIntentions();
  const traces = [];

  /* The same all-or-nothing journal the app wires over localStorage, so the transaction
     tests exercise the real code path rather than a friendlier one. */
  const journal = {
    snapshot: () => [...storage.map],
    restore(token) {
      storage.map.clear();
      for (const [key, value] of token) storage.map.set(key, value);
      lifeContext.reload();
      return true;
    }
  };

  const coordinator = Mutation.createLifeContextCoordinator({
    lifeContext, memories, intentions, resolver, workingSet, journal,
    now: () => clock,
    createId: prefix => `${prefix}-${++counter}`,
    onTrace: (stage, detail) => traces.push({ stage, detail })
  });

  return { lifeContext, workingSet, resolver, memories, intentions, coordinator, storage, traces };
}

/* ── Scenario A — one moment, several records, one transaction ──────────────────── */

test('a durable life update writes a fact, a memory and a shared interaction together', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-1',
    notes: [{ person_ref: 'Claire', kind: 'life_event', text: 'Claire got the internship' }],
    memories: [{ person_refs: ['Claire'], text: 'Drove to Park City to celebrate the internship' }]
  });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.written.notes.length, 1);
  assert.equal(receipt.written.memories.length, 1);
  assert.deepEqual(receipt.people, ['1']);
  assert.equal(h.lifeContext.forPerson(1)[0].text, 'Claire got the internship');
  assert.equal(h.memories.records[0].personIds[0], '1');
  // The memory is linked back to the turn that produced it, so the two halves of the
  // moment can be recognised as one thing later.
  assert.equal(h.memories.records[0].sourceContext.mutationId, 'turn-1');
});

test('a note carries provenance identifying the conversation it came from', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-9',
    sessionId: 'session-3',
    turnId: 'turn-9',
    notes: [{ person_ref: 'Jake', kind: 'fact', text: 'Jake moved back to Utah' }]
  });
  const note = h.lifeContext.forPerson(6)[0];
  assert.equal(note.provenance.sourceType, 'conversation');
  assert.equal(note.provenance.sessionId, 'session-3');
  assert.equal(note.provenance.mutationId, 'turn-9');
});

/* ── Scenario B — precise recall ────────────────────────────────────────────────── */

test('a preference said once is found again by a later question', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-2',
    notes: [{ person_ref: 'Diane', kind: 'preference', text: 'Mom really liked that gold necklace we saw' }]
  });

  const found = h.lifeContext.search({ personIds: ['3'], query: 'necklace' });
  assert.equal(found.length, 1);
  assert.match(found[0].text, /gold necklace/);
});

test('search returns nothing rather than something when Hearth was never told', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-3',
    notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire started medical school' }]
  });
  assert.deepEqual(h.lifeContext.search({ personIds: ['1'], query: 'necklace' }), []);
});

test('search is scoped to the people asked about', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 't1', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire loves climbing' }] });
  h.coordinator.apply({ mutationId: 't2', notes: [{ person_ref: 'Sarah', kind: 'fact', text: 'Sarah loves climbing' }] });
  const found = h.lifeContext.search({ personIds: ['2'], query: 'climbing' });
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].personIds, ['2']);
});

/* ── Scenario D — someone Hearth does not have ──────────────────────────────────── */

test('a person Hearth does not have is a question, never a new person', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-4',
    notes: [{ person_ref: 'Brian', kind: 'fact', text: 'Brian and I went hiking' }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.rejected[0].reason, 'unresolved_person');
  assert.equal(h.lifeContext.active().length, 0);
  assert.equal(PEOPLE.length, 6, 'nobody was created');
});

/* ── Scenario E — ambiguous identity ────────────────────────────────────────────── */

test('two people matching equally well is asked about, not guessed', () => {
  const h = harness();
  const result = h.resolver.resolve('Alex');
  assert.equal(result.status, 'ambiguous');
  assert.deepEqual(result.candidates.map(person => person.name), ['Alex Chen', 'Alex Miller']);
});

test('an ambiguous name blocks the durable write it was for', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-5',
    notes: [{ person_ref: 'Alex', kind: 'life_event', text: 'Alex got engaged' }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.questions[0].status, 'ambiguous');
  assert.equal(h.lifeContext.active().length, 0);
});

test('the person on screen settles an ambiguous first name', () => {
  const h = harness();
  const result = h.resolver.resolve('Alex', { focusPersonIds: ['4'] });
  assert.equal(result.status, 'resolved');
  assert.equal(result.personId, '4');
});

test('a weaker rung never breaks a stronger tie', () => {
  // Both Alexes match on first name. A later rung would separate them; it must not run.
  const h = harness({ people: [...PEOPLE, { id: 7, name: 'Someone Else', details: ['knows alex'] }] });
  assert.equal(h.resolver.resolve('Alex').status, 'ambiguous');
});

test('a full name resolves past people who share a first name', () => {
  const h = harness();
  const result = h.resolver.resolve('Alex Miller');
  assert.equal(result.status, 'resolved');
  assert.equal(result.name, 'Alex Miller');
  assert.equal(result.via, 'exact_name');
});

test('a recorded relationship word resolves, and an unrecorded one does not', () => {
  const h = harness();
  assert.equal(h.resolver.resolve('Mom').personId, '3');
  assert.equal(h.resolver.resolve('Dad').status, 'unresolved');
});

test('an alias the user saved resolves', () => {
  const h = harness();
  const result = h.resolver.resolve('Jakey');
  assert.equal(result.status, 'resolved');
  assert.equal(result.via, 'alias');
});

test('a pronoun resolves only against a single person in view', () => {
  const h = harness();
  assert.equal(h.resolver.resolve('her', { focusPersonIds: ['1'] }).personId, '1');
  assert.equal(h.resolver.resolve('her', { focusPersonIds: ['1', '2'] }).status, 'ambiguous');
  assert.equal(h.resolver.resolve('her', { focusPersonIds: [] }).status, 'unresolved');
});

/* ── Scenario F — correction ────────────────────────────────────────────────────── */

test('a correction retires the wrong claim instead of adding a contradiction', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-6',
    notes: [{ person_ref: 'Claire', kind: 'life_event', text: 'Claire got the Adobe job' }]
  });

  const receipt = h.coordinator.correct({
    mutationId: 'turn-7',
    supersedes_about: 'Claire',
    supersedes_query: 'Adobe job',
    replacement: { person_ref: 'Sarah', kind: 'life_event', text: 'Sarah got the Adobe job' }
  });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.superseded.length, 1);
  // The wrong claim is no longer active anywhere, and the right one is on the right person.
  assert.deepEqual(h.lifeContext.search({ personIds: ['1'], query: 'Adobe' }), []);
  assert.equal(h.lifeContext.search({ personIds: ['2'], query: 'Adobe' })[0].text, 'Sarah got the Adobe job');
});

test('a correction keeps the retired note and links it to its replacement', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire lives in Provo' }] });
  const original = h.lifeContext.forPerson(1)[0];
  const receipt = h.coordinator.correct({
    mutationId: 'b',
    supersedes_note_ids: [original.id],
    replacement: { person_ref: 'Claire', kind: 'fact', text: 'Claire lives in Salt Lake City' }
  });

  const retired = h.lifeContext.find(original.id);
  assert.equal(retired.status, 'superseded');
  assert.equal(retired.supersededBy, receipt.written.notes[0]);
  assert.equal(h.lifeContext.find(receipt.written.notes[0]).supersedes, original.id);
});

test('a correction that cannot resolve its replacement retires nothing', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire got the Adobe job' }] });
  const original = h.lifeContext.forPerson(1)[0];
  const receipt = h.coordinator.correct({
    mutationId: 'b',
    supersedes_note_ids: [original.id],
    replacement: { person_ref: 'Brian', kind: 'fact', text: 'Brian got the Adobe job' }
  });
  assert.equal(receipt.ok, false);
  assert.equal(h.lifeContext.find(original.id).status, 'active', 'the user is not left with less than they started with');
});

/* ── Scenario G — filler ────────────────────────────────────────────────────────── */

test('a passing mood about nobody is not written anywhere', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-8',
    notes: [{ person_ref: '', kind: 'fact', text: "I'm exhausted" }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(h.lifeContext.active().length, 0);
  assert.equal(h.memories.records.length, 0);
});

test('an acknowledgment proposed as a fact is refused', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-8b',
    notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Haha' }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.rejected[0].reason, 'not_durable');
});

test('a single word is too vague to keep', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-8c',
    notes: [{ person_ref: 'Claire', kind: 'fact', text: 'busy' }]
  });
  assert.equal(receipt.rejected[0].reason, 'too_vague');
});

/* ── Scenario L — the same turn delivered twice ─────────────────────────────────── */

test('a replayed turn produces one record, not two', () => {
  const h = harness();
  const proposal = {
    mutationId: 'turn-repeat',
    notes: [{ person_ref: 'Claire', kind: 'life_event', text: 'Claire got the internship' }],
    memories: [{ person_refs: ['Claire'], text: 'Park City to celebrate' }],
    intentions: [{ person_ref: 'Claire', text: 'Check in after her first week' }]
  };
  const first = h.coordinator.apply(proposal);
  const second = h.coordinator.apply(proposal);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(h.lifeContext.active().length, 1);
  assert.equal(h.memories.records.length, 1);
  assert.equal(h.intentions.records.length, 1);
  assert.equal(second.written.notes.length, 0);
  assert.equal(second.duplicates.length, 2, 'the repeat is reported as a repeat');
});

test('the same fact said again in different words is not stored twice', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'x', notes: [{ person_ref: 'Diane', kind: 'preference', text: 'Mom loved that gold necklace' }] });
  h.coordinator.apply({ mutationId: 'y', notes: [{ person_ref: 'Diane', kind: 'preference', text: 'that gold necklace Mom loved' }] });
  assert.equal(h.lifeContext.forPerson(3).length, 1);
});

test('a fact reinstated after correction is allowed back', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'x', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire runs marathons' }] });
  const note = h.lifeContext.forPerson(1)[0];
  h.lifeContext.supersede(note.id);
  h.coordinator.apply({ mutationId: 'z', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire runs marathons' }] });
  assert.equal(h.lifeContext.forPerson(1).length, 1, 'the user may say it again');
});

/* ── Scenario M — persistence failure ───────────────────────────────────────────── */

test('a failed write is reported as a failure, never as remembered', () => {
  const storage = memoryStorage();
  const h = harness({ storage });
  storage.failWrites = true;
  const receipt = h.coordinator.apply({
    mutationId: 'turn-fail',
    notes: [{ person_ref: 'Diane', kind: 'life_event', text: "Mom's flight is Friday at 8" }]
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.failure.stage, 'note');
  assert.equal(receipt.failure.reason, 'persistence_failed');

  storage.failWrites = false;
  h.lifeContext.reload();
  assert.equal(h.lifeContext.active().length, 0, 'nothing was kept');
});

test('a half-written moment is rolled back rather than left in halves', () => {
  const h = harness();
  h.memories.failCreates = true;
  const receipt = h.coordinator.apply({
    mutationId: 'turn-partial',
    notes: [{ person_ref: 'Claire', kind: 'life_event', text: 'Claire got the internship' }],
    memories: [{ person_refs: ['Claire'], text: 'Park City to celebrate' }]
  });

  assert.equal(receipt.ok, false);
  assert.equal(receipt.failure.stage, 'memory');
  assert.equal(receipt.failure.restored, true);
  assert.equal(h.lifeContext.active().length, 0, 'the fact did not survive its own memory failing');
});

/* ── Scenario N — the cache and the correction ──────────────────────────────────── */

test('correcting a fact drops the context loaded before it', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire works at Adobe' }] });
  h.workingSet.remember('person', '1', { stale: 'Claire works at Adobe' }, { personIds: ['1'] });
  assert.ok(h.workingSet.recall('person', '1'));

  const note = h.lifeContext.forPerson(1)[0];
  h.coordinator.correct({
    mutationId: 'b',
    supersedes_note_ids: [note.id],
    replacement: { person_ref: 'Claire', kind: 'fact', text: 'Claire works at Figma' }
  });

  assert.equal(h.workingSet.recall('person', '1'), null, 'the corrected answer cannot be served from cache');
});

test('a write invalidates only the people it touched', () => {
  const h = harness();
  h.workingSet.remember('person', '1', { of: 'claire' }, { personIds: ['1'] });
  h.workingSet.remember('person', '2', { of: 'sarah' }, { personIds: ['2'] });
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire took up pottery' }] });
  assert.equal(h.workingSet.recall('person', '1'), null);
  assert.ok(h.workingSet.recall('person', '2'), 'unrelated context survives');
});

test('a resolution survives a correction, because the person did not change', () => {
  const h = harness();
  h.workingSet.rememberEntity('claire', { personId: '1', name: 'Claire Thompson' });
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire took up pottery' }] });
  assert.equal(h.workingSet.recallEntity('Claire').personId, '1');
});

test('a new session starts knowing nothing it has not looked up', () => {
  const h = harness();
  h.workingSet.rememberEntity('alex', { personId: '4', name: 'Alex Chen' });
  h.workingSet.begin('session-2');
  assert.equal(h.workingSet.recallEntity('alex'), null);
});

/* ── Intentions, and never inventing them ──────────────────────────────────────── */

test('a stated intention becomes an open follow-up in Tending', () => {
  const h = harness();
  const receipt = h.coordinator.apply({
    mutationId: 'turn-10',
    intentions: [{ person_ref: 'Sarah', text: "Check on Sarah after her interview" }]
  });
  assert.equal(receipt.ok, true);
  assert.equal(h.intentions.records[0].personId, '2');
  assert.equal(h.intentions.records[0].status, undefined, 'the port owns the record shape');
  assert.equal(h.intentions.records[0].origin, 'realtime_agent');
});

test('an event about someone creates no intention on its own', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-11',
    notes: [{ person_ref: 'Claire', kind: 'life_event', text: 'Claire has her interview Tuesday', occurred_on: '2026-08-18' }]
  });
  assert.equal(h.intentions.records.length, 0);
  assert.equal(h.lifeContext.forPerson(1)[0].occurredOn, '2026-08-18');
});

/* ── The store's own guarantees ─────────────────────────────────────────────────── */

test('notes survive a reload', () => {
  const storage = memoryStorage();
  const h = harness({ storage });
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Jake', kind: 'fact', text: 'Jake moved back to Utah' }] });
  const reopened = LifeContext.createLifeContextStore({ storage });
  assert.equal(reopened.forPerson(6)[0].text, 'Jake moved back to Utah');
});

test('removing a person removes what was said about them', () => {
  const h = harness();
  h.coordinator.apply({ mutationId: 'a', notes: [{ person_ref: 'Jake', kind: 'fact', text: 'Jake moved back to Utah' }] });
  assert.equal(h.lifeContext.removeParticipant(6), true);
  assert.equal(h.lifeContext.active().length, 0);
});

test('a shared memory keeps the people who remain', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'a',
    notes: [{ person_ref: 'Claire', kind: 'fact', text: 'placeholder for the group note' }]
  });
  h.lifeContext.record({
    kind: 'life_event',
    personIds: ['1', '6'],
    text: 'Claire and Jake ran the canyon trail together',
    provenance: { sourceType: 'conversation' }
  });
  h.lifeContext.removeParticipant(6);
  const remaining = h.lifeContext.forPerson(1).find(note => note.text.includes('canyon'));
  assert.deepEqual(remaining.personIds, ['1']);
});

test('a note with no one left in it is dropped', () => {
  const h = harness();
  h.lifeContext.record({ kind: 'fact', personIds: ['6'], text: 'Jake moved back to Utah', provenance: { sourceType: 'conversation' } });
  h.lifeContext.removeParticipant(6);
  assert.equal(h.lifeContext.all().length, 0);
});

/* ── The development trace ──────────────────────────────────────────────────────── */

test('a turn records what was resolved, written and refused', () => {
  const h = harness();
  h.coordinator.apply({
    mutationId: 'turn-12',
    notes: [{ person_ref: 'Claire', kind: 'fact', text: 'Claire started medical school' }]
  });
  const written = h.traces.find(entry => entry.stage === 'mutation:written');
  assert.ok(written);
  assert.equal(written.detail.mutationId, 'turn-12');
  assert.equal(written.detail.written.notes.length, 1);
});

test('the trace keeps a bounded window and holds no transcript', () => {
  const trace = TurnTrace.createTurnTrace({ limit: 2 });
  trace.begin({ turnId: 'one' });
  trace.record('resolve', { reference: 'Mom', status: 'resolved' });
  trace.end();
  trace.begin({ turnId: 'two' });
  trace.end();
  trace.begin({ turnId: 'three' });
  trace.end();
  const turns = trace.list();
  assert.equal(turns.length, 2);
  assert.deepEqual(turns.map(turn => turn.turnId), ['three', 'two']);
});
