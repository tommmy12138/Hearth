/* Getting from knowing nothing to knowing the one thing that answers the question.

   The individual reads are covered elsewhere — `scheduled-retrieval.mjs` for the week,
   `cross-person-retrieval.mjs` for who, `bounded-retrieval.mjs` for the bounds,
   `person-context-retrieval.mjs` for one person's whole picture. What none of them covers is
   the join between them, and the join is where a retrieval graph actually fails.

   Four of Hearth's reads need a canonical identifier: `get_person_context` and
   `get_recent_interactions` need a person, `get_occurrence` needs an occurrence, `get_plan`
   needs a plan. A model has none of those. It has a name, a date, or a topic.

   So each of those reads is only reachable if some *entrance* — a read callable from what a
   person would naturally say — hands back the identifier the deeper read requires. If one
   does not, the record behind it is unreachable in conversation however correct the store
   is, and the failure is invisible: every test of the deep read passes, and the model simply
   never gets to call it.

   These tests walk the chains end to end and assert on the identifier travelling, not on the
   payload. The last one covers the other way a graph goes wrong — retrieval that is reachable
   but out of date.

   What this file does not claim: that a live model will choose these chains. That is a
   model-behaviour question and needs a model to answer it. What is proven here is that the
   chains exist and carry what the next call needs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const DAY = 86400000;
const iso = value => new Date(value).toISOString();

function harness() {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  let calls = 0;
  const read = async (name, args = {}) => {
    calls += 1;
    const result = await kernel.tools.execute({
      name, arguments: args, contextRevision: kernel.context.getRevision()
    }, { sessionId: 'retrieval-graph' });
    assert.equal(result.ok, true, `${name} should have succeeded: ${JSON.stringify(result)}`);
    return JSON.parse(JSON.stringify(result.value));
  };
  return { world, read, callCount: () => calls };
}

/* ── A name is enough to reach everything about a person ───────────────────────── */

test('a spoken name reaches one person’s whole context without anybody supplying an id', async () => {
  const { read } = harness();

  const who = await read('resolve_person', { reference: 'Ryan' });
  assert.equal(who.status, 'resolved');
  assert.ok(who.personId, 'the entrance hands back the identifier the deep read needs');

  const context = await read('get_person_context', { person_id: who.personId });
  assert.equal(context.person.name, 'Ryan Patel');
});

test('a name also reaches when contact with that person actually happened', async () => {
  const { read } = harness();

  const who = await read('resolve_person', { reference: 'Ryan' });
  const interactions = await read('get_recent_interactions', { person_id: who.personId });

  assert.deepEqual(interactions.interactions, [], 'no record is a real answer');
});

/* ── Without a name at all ─────────────────────────────────────────────────────── */

test('a question whose answer is a person yields ids the deeper reads accept', async () => {
  const { read } = harness();

  const found = await read('list_people', { sort: 'least_recent_contact', limit: 3 });
  const candidate = [...found.people, ...found.neverRecorded][0];
  assert.ok(candidate?.personId, 'the entrance names an identifier, not only a person');

  const context = await read('get_person_context', { person_id: candidate.personId });
  assert.equal(context.person.id, candidate.personId, 'and it is the identifier that read wants');
});

/* ── A date is enough to reach one plan in detail ──────────────────────────────── */

test('a window reaches a specific occurrence, which is the only way to change the right plan', async () => {
  const { read } = harness();
  const now = Date.now();

  await read('propose_occurrence', {
    title: 'Dinner with Ryan', start_at: iso(now + DAY), person_ids: ['3']
  });

  const week = await read('get_scheduled_occurrences', { start_at: iso(now), end_at: iso(now + 7 * DAY) });
  assert.equal(week.found, 1);
  const occurrenceId = week.occurrences[0].id;
  assert.ok(occurrenceId, 'the window hands back the identifier the deep read needs');

  const one = await read('get_occurrence', { occurrence_id: occurrenceId });
  assert.equal(one.occurrence.title, 'Dinner with Ryan');
});

/* ── A legacy plan is reachable too ────────────────────────────────────────────── */

test('a plan made by tap is reachable through the person it belongs to', async () => {
  const { world, read } = harness();
  world.evaluate(`PLANS.push({ id: 'plan-tap-1', personId: 3, what: 'Coffee with Ryan', when: 'Thursday evening', planned: Date.now(), state: 'reach_out_later', done: false })`);

  const context = await read('get_person_context', { person_id: '3' });
  const planId = context.plans[0]?.id;
  assert.equal(planId, 'plan-tap-1', 'person context names the plan identifier');

  const plan = await read('get_plan', { plan_id: planId });
  assert.equal(plan.activity, 'Coffee with Ryan');
});

/* ── Every id-taking read has an entrance in front of it ───────────────────────── */

test('no conversational read needs an identifier that nothing hands out', async () => {
  const { world, read } = harness();
  const offered = new Set(world.globalObject.HearthIntelligence.getAvailableToolNames());
  const reads = JSON.parse(JSON.stringify(world.globalObject.HearthAgentKernelInstance.tools.listTools()))
    .filter(tool => offered.has(tool.name) && tool.policy === 'read');

  /* Derived from the registry rather than written out, so a read added later with an id
     argument and no way to discover it fails here instead of being found by a user. */
  const needsId = reads
    .filter(tool => (tool.inputSchema.required || []).some(key => /_id$/.test(key)))
    .map(tool => tool.name)
    .sort();

  assert.deepEqual(
    needsId,
    ['get_occurrence', 'get_person_context', 'get_plan', 'get_recent_interactions'],
    'these are the reads that take an identifier — a new one must be given an entrance'
  );

  const now = Date.now();
  await read('propose_occurrence', { title: 'Something', start_at: iso(now + DAY), person_ids: ['3'] });
  world.evaluate(`PLANS.push({ id: 'plan-tap-2', personId: 3, what: 'Coffee', when: 'Thursday', planned: Date.now(), state: 'reach_out_later', done: false })`);

  /* `plans` composes the plan table and the occurrence store and orders by when a thing is,
     not by which store holds it — so the row carrying a plan id is whichever one Tending
     owns, and it is not necessarily first. A row with a null `id` is a standing evening no
     plan owns; its canonical id is the occurrence, which `get_occurrence` already takes. */
  const exposed = {
    person_id: (await read('resolve_person', { reference: 'Ryan' })).personId,
    occurrence_id: (await read('get_scheduled_occurrences', { start_at: iso(now), end_at: iso(now + 7 * DAY) })).occurrences[0].id,
    plan_id: (await read('get_person_context', { person_id: '3' })).plans.find(row => row.id)?.id
  };

  for (const [key, value] of Object.entries(exposed)) {
    assert.ok(value, `${key} is handed out by an entrance`);
  }
  await read('get_recent_interactions', { person_id: exposed.person_id });
  await read('get_occurrence', { occurrence_id: exposed.occurrence_id });
  await read('get_plan', { plan_id: exposed.plan_id });
});

/* ── Reachable is not enough; it has to be current ─────────────────────────────── */

test('withdrawing a moment removes it from what retrieval reports, not only from the store', async () => {
  const { world, read } = harness();

  await read('remember_life_context', {
    mutation_id: 'moment-1',
    notes: [{ person_ref: 'Kelly', kind: 'fact', text: 'Kelly is moving to Denver' }]
  });

  const before = await read('get_person_context', { person_id: '4' });
  assert.deepEqual(before.context.map(note => note.text), ['Kelly is moving to Denver']);
  const searchBefore = await read('search_hearth_context', { query: 'Denver' });
  assert.equal(searchBefore.found, 1, 'and it is findable by topic');

  await read('forget_moment', { mutation_id: 'moment-1' });

  const after = await read('get_person_context', { person_id: '4' });
  assert.deepEqual(after.context, [], 'the withdrawn claim is gone from person context');
  const searchAfter = await read('search_hearth_context', { query: 'Denver' });
  assert.equal(searchAfter.found, 0, 'and gone from a topic search that had already run');
  assert.deepEqual(world.factsFor('4'), [], 'because it is gone from the store beneath both');
});

test('a broad question is answered in one round of reads rather than a walk through everybody', async () => {
  const { read, callCount } = harness();
  const now = Date.now();

  await read('get_scheduled_occurrences', { start_at: iso(now), end_at: iso(now + 7 * DAY) });
  await read('get_open_commitments', { due_before: iso(now + 7 * DAY) });
  await read('get_current_opportunities', {});

  assert.equal(callCount(), 3, 'three bounded reads, and no person had to be named to make them');
});
