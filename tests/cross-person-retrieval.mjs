/* "Who haven't I seen in a while?" — the question whose answer is a person the asker cannot name.

   Every read Hearth had needed an identifier first. `get_person_context` needs a person,
   `get_plan` and `get_occurrence` need an id, `get_scheduled_occurrences` needs a window, and
   `find_person` needs a name — which is no help at all when the name is what is being asked for.
   Hearth held every fact required and there was no way in.

   `docs/architecture/life-model.md` §15 said this would never be built, on the grounds that
   ranking people is not something Hearth does. The owner reversed that on 2026-08-26 and the
   document records it. What the reversal did not do is license Hearth to invent a standard the
   user is failing, so the tests below are weighted accordingly: the filters get one assertion
   each, and the two properties that keep an honest answer honest get several.

   `tests/people-query.mjs` grades the filter as a pure function over canonical records. This
   file grades what crosses the tool boundary — that the shape a model receives is honest, that
   the model can reach it in one round without knowing a name, and that asking changes nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, toolsUsed } from './support/hearth-world.mjs';

const TOOL = 'list_people';
const DAY = 86400000;
const iso = ms => new Date(ms).toISOString();
const ago = days => Date.now() - (days * DAY);
const ahead = days => Date.now() + (days * DAY);

function bench() {
  const world = createWorld({ provider: scriptedProvider([{ text: 'unused' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = (args = {}) => kernel.tools.execute(
    { id: 'call-list-people', name: TOOL, arguments: args, contextRevision: world.globalObject.HearthAgent.getContext().revision },
    { sessionId: 'cross-person' }
  );
  return { world, call };
}

const record = (world, personIds, at) =>
  world.evaluate(`HearthCalendarStack.occurrences.recordInteraction({
    participantIds: ${JSON.stringify(personIds)}, occurredAt: ${at}, channel: 'in_person', title: 'Saw them'
  }).occurrence.id`);

const plan = (world, personIds, at) =>
  world.evaluate(`HearthCalendarStack.occurrences.create({
    title: 'Dinner', startDate: ${at}, participantIds: ${JSON.stringify(personIds)}, lifecycleStatus: 'confirmed'
  }).occurrence.id`);

const owe = (world, id, personId, text, dueAt = null) =>
  world.evaluate(`(() => { COMMITMENTS.push({ id: ${JSON.stringify(id)}, personId: ${JSON.stringify(personId)},
    owedToPersonId: ${JSON.stringify(personId)}, text: ${JSON.stringify(text)}, kind: 'promise', status: 'open',
    dueAt: ${dueAt === null ? 'null' : dueAt}, made: ${Date.now()}, createdAt: ${Date.now()} }); return COMMITMENTS.length; })()`);

/* The seed roster is Jamie Rivera (1), Jamie Osei (2), Ryan Patel (3), Kelly Moore (4) and
   Arthur Okafor (5). Jamie Rivera seen recently, Ryan a long time ago, Arthur longer. Kelly has
   no record at all, and she is what most of this file is about. */
function life(world) {
  record(world, ['1'], ago(3));
  record(world, ['3'], ago(90));
  record(world, ['5'], ago(300));
}

/* ── Silence is not evidence ─────────────────────────────────────────────────────── */

test('people Hearth has no record for come back separately, never as the longest silence', async () => {
  const { world, call } = bench();
  life(world);

  const found = await call({ no_interaction_since: iso(ago(60)), sort: 'least_recent_contact' });
  assert.equal(found.ok, true);
  assert.deepEqual(found.value.people.map(row => row.name), ['Arthur Okafor', 'Ryan Patel']);

  const unrecorded = found.value.neverRecorded.map(row => row.name);
  assert.equal(unrecorded.includes('Kelly Moore'), true, 'Hearth was never told, and says so');
  for (const row of found.value.neverRecorded) {
    assert.equal('daysSinceLastInteraction' in row, false, 'no duration a model could read as neglect');
    assert.equal('lastInteractionAt' in row, false);
  }
});

test('the days count and the date both travel, so the model never does the arithmetic', async () => {
  const { world, call } = bench();
  life(world);

  const found = await call({ no_interaction_since: iso(ago(60)), sort: 'least_recent_contact' });
  const ryan = found.value.people.find(row => row.name === 'Ryan Patel');
  assert.equal(ryan.daysSinceLastInteraction, 90);
  assert.equal(typeof ryan.lastInteractionAt, 'string', 'an ISO date, not a raw epoch');
  assert.ok(ryan.personId, 'and an id, so a follow-up read can reach the same person');
});

test('an empty Hearth answers empty rather than reaching for something nearby', async () => {
  const { call } = bench();
  const found = await call({ no_interaction_since: iso(ago(60)), sort: 'least_recent_contact' });
  assert.deepEqual(found.value.people, []);
  assert.equal(found.value.found, 0);
  assert.equal(found.value.neverRecorded.length > 0, true, 'the roster exists; the records do not');
});

/* ── The other filters ───────────────────────────────────────────────────────────── */

test('who the user owes something to is a filter, not a search', async () => {
  const { world, call } = bench();
  life(world);
  owe(world, 'c1', '3', 'Send Ryan the photos', ahead(2));

  const found = await call({ has_open_commitment: true });
  assert.deepEqual(found.value.people.map(row => row.name), ['Ryan Patel']);
  assert.equal(found.value.people[0].openCommitmentCount, 1);
  assert.equal(typeof found.value.people[0].nextCommitmentDueAt, 'string');
});

test('who there is something coming up with reads the canonical occurrence, not a plan row', async () => {
  const { world, call } = bench();
  plan(world, ['1'], ahead(3));

  const found = await call({ has_upcoming_occurrence: true, upcoming_within: iso(ahead(7)) });
  assert.deepEqual(found.value.people.map(row => row.name), ['Jamie Rivera']);
  assert.equal(found.value.people[0].upcomingCount, 1, 'one dinner is one row');
});

test('needs attention is only what is concretely pending, never merely quiet', async () => {
  const { world, call } = bench();
  life(world);                                  // Arthur has been quiet for 300 days
  owe(world, 'c1', '1', 'Send Jamie the photos', ahead(2));

  const found = await call({ sort: 'needs_attention' });
  assert.deepEqual(found.value.people.map(row => row.name), ['Jamie Rivera']);
  assert.equal(found.value.people.some(row => row.name === 'Arthur Okafor'), false,
    'a long silence is not, by itself, something asking for the user');
});

test('results are capped and the total says so, so "and others" is never a guess', async () => {
  const { world, call } = bench();
  world.evaluate(`(() => {
    for (let i = 0; i < 20; i += 1) PEOPLE.push({ id: 'x' + i, name: 'Extra ' + i, cat: 'friends' });
    return PEOPLE.length;
  })()`);

  const found = await call({ limit: 3 });
  assert.equal(found.value.people.length, 3);
  assert.equal(found.value.found, 3);
  assert.ok(found.value.totalMatched > 3);
});

/* ── Reachable in one round, without a name ──────────────────────────────────────── */

test('a model can answer the question in one round without knowing who the answer is', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: TOOL, arguments: { no_interaction_since: iso(ago(60)), sort: 'least_recent_contact', limit: 5 } }] },
      { text: 'It has been a while since Arthur and Ryan.' }
    ])
  });
  life(world);

  const result = await world.intelligence.send("Who haven't I seen in a while?");
  assert.deepEqual([...toolsUsed(result)], [TOOL], 'one read, and no identifier known in advance');
  const value = result.actions.find(action => action.tool === TOOL).value;
  assert.deepEqual(value.people.map(row => row.name), ['Arthur Okafor', 'Ryan Patel']);
});

/* ── Reading is not writing ──────────────────────────────────────────────────────── */

test('counting people changes nothing about them', async () => {
  const { world, call } = bench();
  life(world);
  owe(world, 'c1', '3', 'Send Ryan the photos', ahead(2));
  const before = JSON.stringify(world.state());
  const roster = JSON.stringify(world.roster());

  await call({ no_interaction_since: iso(ago(60)), sort: 'least_recent_contact' });
  await call({ sort: 'needs_attention' });
  await call({ has_open_commitment: true });
  await call({ sort: 'most_interactions', interaction_since: iso(ago(30)) });

  assert.equal(JSON.stringify(world.state()), before);
  assert.equal(JSON.stringify(world.roster()), roster, 'and nobody was promoted by being counted');
});

test('archived people are in nobody\'s answer', async () => {
  const { world, call } = bench();
  life(world);
  world.evaluate("(() => { const p = PEOPLE.find(x => String(x.id) === '5'); p.archived = true; return true; })()");

  const found = await call({ no_interaction_since: iso(ago(60)), sort: 'least_recent_contact' });
  assert.equal(JSON.stringify(found.value).includes('Arthur'), false);
});
