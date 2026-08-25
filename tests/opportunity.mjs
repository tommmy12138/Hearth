/* Noticing, and the policy that decides whether anything comes of it.

   These grade the two questions separately, because they fail separately. `notice()` getting
   it wrong means Hearth misread canonical state — it invented a date, or missed a correction,
   or built an opportunity about somebody who is not there. `evaluate()` getting it wrong means
   Hearth read state correctly and then bothered someone about it at the wrong moment.

   The assertions that matter most are the negative ones. A proactive layer is judged by what it
   declines to say, and every test below that expects nothing is protecting the user from
   Hearth deciding it knows better than the fact it was given. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const lifeContextModule = require('../js/domain/life-context.js');
const opportunityModule = require('../js/domain/opportunity.js');
const { ATTENTION, OPPORTUNITY_KIND } = opportunityModule;

/* A fixed clock, so "three weeks out" is the same distance in every run. Chosen mid-month so
   nothing below is accidentally testing a month boundary. */
const TODAY = new Date(2026, 8, 4, 10, 0, 0).getTime();   // 2026-09-04, local
const dateOnly = (year, month, day) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

function build({ notes = [], people = null, occurrences = [], commitments = [], now = () => TODAY } = {}) {
  const written = new Map();
  const store = lifeContextModule.createLifeContextStore({
    storage: {
      read: key => (written.has(key) ? written.get(key) : null),
      write: (key, value) => { written.set(key, value); return true; }
    },
    now
  });
  for (const note of notes) store.record(note);

  const roster = people || [
    { id: 1, name: 'Josh Alvarez' },
    { id: 2, name: 'Mom' },
    { id: 3, name: 'Archived Andy', archived: true }
  ];

  const projection = opportunityModule.createOpportunityProjection({
    lifeContext: store,
    getPeople: () => roster,
    getOccurrences: () => ({ all: () => occurrences }),
    getCommitments: () => commitments,
    now
  });
  return { store, projection, roster };
}

/* The canonical shape the agent writes when someone says "Josh is moving to Seattle next
   month" — a stated life event, about one person, with the structured date the model resolved. */
const joshIsMoving = (day = 25) => ({
  kind: 'life_event',
  personIds: ['1'],
  text: 'Moving to Seattle',
  occurredOn: dateOnly(2026, 9, day),
  confidence: 'stated',
  provenance: { sourceType: 'conversation', mutationId: 'moment-josh' }
});

/* ── Generation ──────────────────────────────────────────────────────────────────── */

test('a dated explicit fact inside its window becomes one candidate, bound for Tending', () => {
  const { projection } = build({ notes: [joshIsMoving(20)] });   // 16 days out, inside the 21-day lead
  const candidates = projection.notice();

  assert.equal(candidates.length, 1);
  const [candidate] = candidates;
  assert.equal(candidate.kind, OPPORTUNITY_KIND.APPROACHING_LIFE_EVENT);
  assert.deepEqual(candidate.personIds, ['1']);
  assert.equal(candidate.subject.name, 'Josh Alvarez');
  assert.equal(candidate.date, '2026-09-20');
  assert.equal(candidate.text, 'Moving to Seattle', 'the user’s own words, not a summary');
  assert.equal(projection.evaluate(candidate), ATTENTION.TENDING);
  assert.deepEqual(projection.surfaced().map(item => item.id), [candidate.id]);
});

/* ── Too early ───────────────────────────────────────────────────────────────────── */

test('a fact whose date is still far off is held, not shown', () => {
  const { projection } = build({ notes: [joshIsMoving(30)] });   // 26 days out, outside the lead
  const [candidate] = projection.notice();

  assert.ok(candidate, 'Hearth has noticed it');
  assert.equal(projection.evaluate(candidate), ATTENTION.BACKGROUND, 'and is saying nothing yet');
  assert.deepEqual(projection.surfaced(), [], 'nothing reaches Tending');
});

/* ── Expired ─────────────────────────────────────────────────────────────────────── */

test('once the date has passed there is no candidate at all', () => {
  const { projection } = build({ notes: [joshIsMoving(1)] });    // 2026-09-01, three days ago
  assert.deepEqual(projection.notice(), [], 'expired candidates are not produced, not merely hidden');
  assert.deepEqual(projection.surfaced(), []);
});

test('the day of the event still counts, right up to midnight', () => {
  const { projection } = build({ notes: [joshIsMoving(4)] });    // today
  const [candidate] = projection.notice();
  assert.ok(candidate, 'the day it happens is not the day it stops mattering');
  assert.equal(projection.evaluate(candidate), ATTENTION.TENDING);
});

/* ── Superseded ──────────────────────────────────────────────────────────────────── */

test('correcting the fact ends the old opportunity and begins a different one', () => {
  const { store, projection } = build({ notes: [joshIsMoving(20)] });
  const [before] = projection.notice();

  /* The correction path as `life-context-mutation.js` performs it: record the replacement,
     then retire the claim it replaces against it. */
  const original = store.current()[0];
  const replacement = store.record({
    kind: 'life_event',
    personIds: ['1'],
    text: 'Moving to Seattle on the 22nd',
    occurredOn: dateOnly(2026, 9, 22),
    confidence: 'stated',
    provenance: { sourceType: 'conversation' }
  });
  store.supersede(original.id, { replacementId: replacement.note ? replacement.note.id : replacement.id });

  const after = projection.notice();
  assert.equal(after.length, 1, 'still one opportunity, not two');
  assert.notEqual(after[0].id, before.id, 'and it is a different one, because the evidence changed');
  assert.equal(after[0].date, '2026-09-22');
  assert.equal(after[0].evidence[0].id !== before.evidence[0].id, true, 'pointing at the corrected record');
});

/* ── Resolved ────────────────────────────────────────────────────────────────────── */

test('a plan already made with that person before the date discards the opportunity', () => {
  const { projection } = build({
    notes: [joshIsMoving(20)],
    occurrences: [{
      id: 'occ-1', lifecycleStatus: 'confirmed', occurredAt: null,
      startDate: new Date(2026, 8, 15, 19, 0, 0).getTime(), participantIds: ['1']
    }]
  });
  const [candidate] = projection.notice();
  assert.deepEqual(candidate.resolvedBy, { type: 'occurrence', id: 'occ-1' }, 'and it says why');
  assert.equal(projection.evaluate(candidate), ATTENTION.DISCARD);
  assert.deepEqual(projection.surfaced(), []);
});

test('something already owed to that person discards it too', () => {
  const { projection } = build({
    notes: [joshIsMoving(20)],
    commitments: [{ id: 'c-1', status: 'open', personId: '1', dueAt: new Date(2026, 8, 12).getTime() }]
  });
  const [candidate] = projection.notice();
  assert.deepEqual(candidate.resolvedBy, { type: 'commitment', id: 'c-1' });
  assert.equal(projection.evaluate(candidate), ATTENTION.DISCARD);
});

test('a cancelled plan does not count as already acting on it', () => {
  const { projection } = build({
    notes: [joshIsMoving(20)],
    occurrences: [{
      id: 'occ-1', lifecycleStatus: 'cancelled', occurredAt: null,
      startDate: new Date(2026, 8, 15).getTime(), participantIds: ['1']
    }]
  });
  assert.equal(projection.evaluate(projection.notice()[0]), ATTENTION.TENDING);
});

/* ── Dedupe ──────────────────────────────────────────────────────────────────────── */

test('scanning repeatedly is the same one opportunity, every time', () => {
  const { projection } = build({ notes: [joshIsMoving(20)] });
  const monday = projection.notice();
  const tuesday = projection.notice();
  const wednesday = projection.notice();

  assert.equal(monday.length, 1);
  assert.equal(monday[0].id, tuesday[0].id);
  assert.equal(tuesday[0].id, wednesday[0].id);
  assert.equal(new Set([...monday, ...tuesday, ...wednesday].map(item => item.id)).size, 1);
});

test('the same fact said twice is still one opportunity', () => {
  /* The life-context store already collapses a repeated sentence by fingerprint. This asserts
     the projection inherits that rather than quietly reintroducing a duplicate above it. */
  const { projection } = build({ notes: [joshIsMoving(20), joshIsMoving(20)] });
  assert.equal(projection.notice().length, 1);
});

/* ── Provenance ──────────────────────────────────────────────────────────────────── */

test('a candidate points back at the exact record it came from', () => {
  const { store, projection } = build({ notes: [joshIsMoving(20)] });
  const note = store.current()[0];
  const [candidate] = projection.notice();

  assert.equal(candidate.evidence.length, 1);
  const [evidence] = candidate.evidence;
  assert.equal(evidence.type, 'life_context');
  assert.equal(evidence.id, note.id, 'the canonical id, so the claim is checkable');
  assert.equal(evidence.fingerprint, note.fingerprint);
  assert.equal(evidence.confidence, 'stated');
  assert.equal(evidence.sourceType, 'conversation');
  assert.equal(evidence.mutationId, 'moment-josh', 'so the whole moment can be found');
});

/* ── Weak or absent evidence ─────────────────────────────────────────────────────── */

test('a hedge never becomes a deadline', () => {
  const { projection } = build({
    notes: [{
      kind: 'fact', personIds: ['2'], text: 'Birthday might be the 20th',
      occurredOn: dateOnly(2026, 9, 20), confidence: 'uncertain',
      provenance: { sourceType: 'conversation' }
    }]
  });
  assert.deepEqual(projection.notice(), [], 'uncertain stays uncertain');
});

test('a fact with no date produces nothing, and no date is invented for it', () => {
  const { projection } = build({
    notes: [{ kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle next month', provenance: { sourceType: 'conversation' } }]
  });
  assert.deepEqual(projection.notice(), [], 'the sentence says "next month"; Hearth does not resolve it here');
});

test('an observation is never treated as a dated event', () => {
  const { projection } = build({
    notes: [{
      kind: 'observation', personIds: ['1'], text: 'Seemed anxious about the move',
      occurredOn: dateOnly(2026, 9, 20), confidence: 'stated', provenance: { sourceType: 'conversation' }
    }]
  });
  assert.deepEqual(projection.notice(), [], 'a perception of a moment is not a date on the calendar');
});

test('nothing is surfaced about someone Hearth is no longer holding', () => {
  const { projection } = build({
    notes: [{
      kind: 'life_event', personIds: ['3'], text: 'Moving away',
      occurredOn: dateOnly(2026, 9, 20), confidence: 'stated', provenance: { sourceType: 'conversation' }
    }]
  });
  assert.deepEqual(projection.notice(), [], 'an archived person does not come back through Tending');
});

/* ── The boundaries this layer is not allowed to cross ───────────────────────────── */

test('there is no attention level louder than Tending', () => {
  /* Structural, not conventional. A notification is a different promise to the user, and the
     way this stays true is that there is no constant to pass and no branch to reach. */
  assert.deepEqual(Object.values(ATTENTION).sort(), ['background', 'discard', 'tending']);
  assert.equal(Object.isFrozen(ATTENTION), true);
  for (const value of Object.values(ATTENTION)) {
    assert.equal(/notif|push|alert/i.test(value), false, `${value} is not a delivery channel`);
  }

  const { projection } = build({ notes: [joshIsMoving(20)] });
  const decisions = new Set(projection.notice().map(candidate => projection.evaluate(candidate)));
  for (const decision of decisions) assert.ok(Object.values(ATTENTION).includes(decision));
});

test('noticing does not touch the record it read', () => {
  const { store, projection } = build({ notes: [joshIsMoving(20)] });
  const before = JSON.stringify(store.all());

  projection.notice();
  projection.surfaced();
  projection.describe();
  projection.evaluate(projection.notice()[0]);

  assert.equal(JSON.stringify(store.all()), before, 'canonical state is untouched by being looked at');
});

test('nothing here counts how long it has been since anything', () => {
  /* The forbidden neighbour. This layer may notice a stated date arriving; it may never decide
     that a relationship is overdue. Read as source rather than asserted behaviourally, because
     the guarantee is the absence of a capability and absence has no call site to test. */
  const source = fs.readFileSync(new URL('../js/domain/opportunity.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')      // the header names these to explain why they are absent
    .replace(/\/\/[^\n]*/g, '');
  for (const forbidden of ['lastInteraction', 'daysSince', 'overdue', 'cadence', 'frequency', 'importance', 'score']) {
    assert.equal(source.includes(forbidden), false, `${forbidden} has no business in noticing`);
  }
});

/* ── The developer's view ────────────────────────────────────────────────────────── */

test('a run can be described without repeating what anyone said', () => {
  const { projection } = build({ notes: [joshIsMoving(20)] });
  const run = projection.describe();

  assert.equal(run.considered, 1);
  assert.equal(run.candidates[0].attention, ATTENTION.TENDING);
  assert.match(run.candidates[0].evidence[0], /^life_context:/);
  assert.equal(JSON.stringify(run).includes('Seattle'), false, 'the fact itself is not in the trace');
});
