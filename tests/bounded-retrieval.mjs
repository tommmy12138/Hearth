/* The reads that were bounded by a count when they should have been bounded by a period —
   and the one store the model could not reach at all.

   Four gaps closed here, and they share a shape. In each case the canonical store could already
   answer the question and the tool that wrapped it could not ask, so the model's only route to
   "last month" was to request the last ten of something and reason about dates in a sentence. A
   model doing arithmetic over timestamps to decide what counts as March is a model that will
   eventually get March wrong, fluently, in a sentence the user has no reason to doubt.

   - `get_recent_interactions` had no `since`/`until`; the store had `since` and no `until`.
   - `get_open_commitments` had neither `due_before` nor `overdue`; `unresolved()` has always
     taken a `dueBefore` ceiling and `overdue()` has always been derived from it.
   - `search_hearth_context` had no window at all.
   - `get_self_context` did not exist, and `js/domain/self-model.js` — written at the first
     meeting, holding the user's own words — reached the model only as a name inside the persona
     block. Hearth could greet somebody by name and could not say what it had been told about
     them, which is a stranger failure than not knowing.

   `tests/people-query.mjs` grades the cross-person filter as a pure function. This file grades
   the tool boundary: that the schemas accept and reject the right things, that an unparseable
   date fails loudly rather than quietly widening a query to everything, and that no read here
   writes anything. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const DAY = 86400000;
const iso = ms => new Date(ms).toISOString();
const ago = days => Date.now() - (days * DAY);
const ahead = days => Date.now() + (days * DAY);

/* A world with no model in it. Every test below calls a tool directly through the kernel,
   because what is being graded is the capability rather than any model's use of it — that
   separation is the whole point of this milestone. */
function bench() {
  const world = createWorld({ provider: scriptedProvider([{ text: 'unused' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = (name, args = {}) => kernel.tools.execute(
    { id: `call-${name}`, name, arguments: args, contextRevision: world.globalObject.HearthAgent.getContext().revision },
    { sessionId: 'bounded-retrieval' }
  );
  return { world, call };
}

const record = (world, { personIds, at, title = 'Saw them', channel = 'in_person' }) =>
  world.evaluate(`HearthCalendarStack.occurrences.recordInteraction({
    participantIds: ${JSON.stringify(personIds)}, occurredAt: ${at},
    channel: ${JSON.stringify(channel)}, title: ${JSON.stringify(title)}
  }).occurrence.id`);

const owe = (world, { id, personId, text, dueAt = null, status = 'open' }) =>
  world.evaluate(`(() => {
    COMMITMENTS.push({ id: ${JSON.stringify(id)}, personId: ${JSON.stringify(personId)},
      owedToPersonId: ${JSON.stringify(personId)}, text: ${JSON.stringify(text)}, kind: 'promise',
      status: ${JSON.stringify(status)}, dueAt: ${dueAt === null ? 'null' : dueAt}, made: ${Date.now()},
      createdAt: ${Date.now()} });
    return COMMITMENTS.length;
  })()`);

/* ── Interactions, bounded by a period ───────────────────────────────────────────── */

test('a month is askable, and a month with nothing in it comes back empty', async () => {
  const { world, call } = bench();
  record(world, { personIds: ['1'], at: ago(5) });
  record(world, { personIds: ['1'], at: ago(45) });
  record(world, { personIds: ['1'], at: ago(50) });

  const lastMonth = await call('get_recent_interactions',
    { person_id: '1', since: iso(ago(60)), until: iso(ago(40)) });
  assert.equal(lastMonth.ok, true);
  assert.equal(lastMonth.value.found, 2, 'the two inside the window, and not the recent one');

  const quiet = await call('get_recent_interactions',
    { person_id: '1', since: iso(ago(200)), until: iso(ago(100)) });
  assert.equal(quiet.value.found, 0, 'an empty period is a real answer, not a reason to widen');
  assert.deepEqual(quiet.value.interactions, []);
});

test('both bounds are inclusive, so the last millisecond of a day is in that day', async () => {
  const { world, call } = bench();
  const at = ago(30);
  record(world, { personIds: ['1'], at });

  const onTheEdge = await call('get_recent_interactions', { person_id: '1', since: iso(at), until: iso(at) });
  assert.equal(onTheEdge.value.found, 1);

  const justPast = await call('get_recent_interactions', { person_id: '1', since: iso(at + 1) });
  assert.equal(justPast.value.found, 0);
});

test('interactions stay newest first inside a window', async () => {
  const { world, call } = bench();
  record(world, { personIds: ['1'], at: ago(20), title: 'Older' });
  record(world, { personIds: ['1'], at: ago(10), title: 'Newer' });

  const found = await call('get_recent_interactions', { person_id: '1', since: iso(ago(30)) });
  assert.deepEqual(found.value.interactions.map(item => item.title), ['Newer', 'Older']);
});

test('a backwards period is refused rather than silently answered', async () => {
  const { call } = bench();
  const backwards = await call('get_recent_interactions',
    { person_id: '1', since: iso(ago(10)), until: iso(ago(40)) });
  assert.equal(backwards.ok, false);
  assert.equal(backwards.status, 'tool_error');
});

test('a date the model could not form fails loudly instead of widening the query', async () => {
  const { world, call } = bench();
  record(world, { personIds: ['1'], at: ago(400) });
  const bad = await call('get_recent_interactions', { person_id: '1', since: 'last Tuesday' });
  assert.equal(bad.ok, false, 'not an answer built from every interaction ever recorded');
  assert.equal(bad.status, 'tool_error');
});

/* ── Commitments, bounded by when they are due ───────────────────────────────────── */

test('what is due this week is askable without reading everything', async () => {
  const { world, call } = bench();
  owe(world, { id: 'c1', personId: '1', text: 'Send the photos', dueAt: ahead(2) });
  owe(world, { id: 'c2', personId: '2', text: 'Book the table', dueAt: ahead(20) });

  const thisWeek = await call('get_open_commitments', { due_before: iso(ahead(7)) });
  assert.equal(thisWeek.value.found, 1);
  assert.equal(thisWeek.value.commitments[0].text, 'Send the photos');
});

test('overdue is past its date, and something never given a date is never late', async () => {
  const { world, call } = bench();
  owe(world, { id: 'c1', personId: '1', text: 'Call him back', dueAt: ago(3) });
  owe(world, { id: 'c2', personId: '2', text: 'Book the table', dueAt: ahead(5) });
  owe(world, { id: 'c3', personId: '3', text: 'Send the recipe sometime' });

  const late = await call('get_open_commitments', { overdue: true });
  assert.deepEqual(late.value.commitments.map(item => item.text), ['Call him back']);
  assert.equal(JSON.stringify(late.value).includes('recipe'), false,
    'no date was ever promised, so no date was ever missed');
});

test('overdue and a ceiling together take the tighter of the two', async () => {
  const { world, call } = bench();
  owe(world, { id: 'c1', personId: '1', text: 'Already late', dueAt: ago(3) });
  owe(world, { id: 'c2', personId: '2', text: 'Due next week', dueAt: ahead(5) });

  const both = await call('get_open_commitments', { overdue: true, due_before: iso(ahead(30)) });
  assert.deepEqual(both.value.commitments.map(item => item.text), ['Already late'],
    'asking for both cannot widen either');
});

test('what is already kept or let go stays out of every commitment window', async () => {
  const { world, call } = bench();
  owe(world, { id: 'c1', personId: '1', text: 'Done already', dueAt: ago(3), status: 'completed' });
  owe(world, { id: 'c2', personId: '2', text: 'Released', dueAt: ago(2), status: 'released' });

  const late = await call('get_open_commitments', { overdue: true });
  assert.equal(late.value.found, 0);
});

/* ── What the user said about themselves ─────────────────────────────────────────── */

const tellHearth = (world, text, source = 'conversation') =>
  world.evaluate(`JSON.stringify(HearthSelf.remember(${JSON.stringify(text)}, { source: ${JSON.stringify(source)} }))`);

test('what the user said about themselves is reachable at all', async () => {
  const { world, call } = bench();
  world.evaluate("HearthSelf.setName('Tommy')");
  tellHearth(world, 'I am at BYU studying strategy', 'first_meeting');
  tellHearth(world, 'I want to start my own company one day');

  const known = await call('get_self_context');
  assert.equal(known.ok, true);
  assert.equal(known.value.name, 'Tommy');
  assert.equal(known.value.found, 2);
  assert.equal(known.value.notes.some(note => note.text.includes('BYU')), true);
});

test('where a sentence came from travels, so Hearth can say the user told it', async () => {
  const { world, call } = bench();
  tellHearth(world, 'I am at BYU studying strategy', 'first_meeting');

  const known = await call('get_self_context');
  assert.equal(known.value.notes[0].source, 'first_meeting');
  assert.ok(known.value.notes[0].savedAt, 'and when');
  assert.ok(known.value.notes[0].id, 'and an id it can be corrected by');
});

test('a query narrows to the sentences that match rather than the most recent', async () => {
  const { world, call } = bench();
  tellHearth(world, 'I like spending weekends outdoors');
  tellHearth(world, 'My favourite food is tteokbokki');
  tellHearth(world, 'I am studying strategy');

  const weekends = await call('get_self_context', { query: 'weekends' });
  assert.equal(weekends.value.found, 1);
  assert.equal(weekends.value.notes[0].text.includes('weekends'), true);
  assert.equal(weekends.value.totalHeld, 3, 'and says how much it is holding altogether');
});

test('having been told nothing is a real answer, and the name is a string rather than null', async () => {
  const { call } = bench();
  const known = await call('get_self_context');
  assert.equal(known.ok, true);
  assert.deepEqual(known.value.notes, []);
  assert.equal(known.value.found, 0);
  assert.equal(known.value.name, '', 'never null — a model would say the user is called "null"');
});

test('self context is bounded like every other read', async () => {
  const { world, call } = bench();
  for (let i = 0; i < 30; i += 1) tellHearth(world, `A distinct thing about me number ${i}`);
  const known = await call('get_self_context', { limit: 5 });
  assert.equal(known.value.notes.length, 5);
  assert.equal(known.value.totalHeld, 30);
});

/* ── Searching what Hearth was told, inside a period ─────────────────────────────── */

const remember = (world, { personId, text, kind = 'fact', createdAt = null }) =>
  world.evaluate(`(() => {
    const made = HearthLifeContext.record({ personIds: [${JSON.stringify(personId)}], kind: ${JSON.stringify(kind)},
      text: ${JSON.stringify(text)}, provenance: { sourceType: 'conversation' } });
    ${createdAt === null ? '' : `(() => {
      const all = HearthLifeContext.all();
      const found = all.find(note => note.id === made.note.id);
      found.createdAt = ${createdAt};
      HearthLifeContext.reload();
    })();`}
    return made.note.id;
  })()`);

test('a search can be bounded to when Hearth was told', async () => {
  const { world, call } = bench();
  remember(world, { personId: '1', text: 'Jamie is thinking about moving to Seattle' });

  const inside = await call('search_hearth_context', { query: 'moving', since: iso(ago(1)) });
  assert.equal(inside.value.notes.length, 1);

  const before = await call('search_hearth_context', { query: 'moving', since: iso(ago(400)), until: iso(ago(300)) });
  assert.equal(before.value.notes.length, 0, 'a window that predates the telling holds nothing');
});

test('the window is part of the cache key, so a second period is not served the first answer', async () => {
  const { world, call } = bench();
  remember(world, { personId: '1', text: 'Jamie is thinking about moving to Seattle' });

  const wide = await call('search_hearth_context', { query: 'moving' });
  assert.equal(wide.value.notes.length, 1);
  const narrow = await call('search_hearth_context', { query: 'moving', since: iso(ago(400)), until: iso(ago(300)) });
  assert.equal(narrow.value.notes.length, 0, 'the cached wide answer must not stand in for a narrow one');
});

test('a backwards search period is refused', async () => {
  const { call } = bench();
  const backwards = await call('search_hearth_context',
    { query: 'moving', since: iso(ago(1)), until: iso(ago(40)) });
  assert.equal(backwards.ok, false);
  assert.equal(backwards.status, 'tool_error');
});

/* ── Schemas ─────────────────────────────────────────────────────────────────────── */

test('every new read rejects what its schema does not describe', async () => {
  const { call } = bench();
  const rejections = await Promise.all([
    call('list_people', { sort: 'whoever_matters_most' }),
    call('list_people', { limit: 500 }),
    call('list_people', { has_open_commitment: 'yes' }),
    call('list_people', { unknown_filter: true }),
    call('get_self_context', { limit: 0 }),
    call('get_self_context', { person_id: '1' }),
    call('get_open_commitments', { overdue: 'true' }),
    call('get_recent_interactions', { person_id: '1', since: 5 })
  ]);
  for (const rejected of rejections) {
    assert.equal(rejected.ok, false);
    assert.equal(rejected.status, 'invalid_arguments', JSON.stringify(rejected));
  }
});

test('every new read accepts what it does describe', async () => {
  const { call } = bench();
  /* Sequentially, because each call reads the context revision as it goes and a batch fired at
     once would have the later ones rejected as stale — which is the kernel working, not the
     schemas failing. */
  const cases = [
    ['list_people', { no_interaction_since: iso(ago(60)), sort: 'least_recent_contact', limit: 5 }],
    ['list_people', { has_open_commitment: true }],
    ['list_people', { has_upcoming_occurrence: true, upcoming_within: iso(ahead(7)) }],
    ['list_people', { sort: 'needs_attention' }],
    ['list_people', { sort: 'most_interactions', interaction_since: iso(ago(30)) }],
    ['get_self_context', { query: 'weekends', limit: 3 }],
    ['get_open_commitments', { due_before: iso(ahead(7)) }],
    ['get_recent_interactions', { person_id: '1', since: iso(ago(30)), until: iso(ago(1)) }]
  ];
  for (const [name, args] of cases) {
    const result = await call(name, args);
    assert.equal(result.ok, true, `${name}: ${JSON.stringify(result)}`);
  }
});

test('the new reads are registered, read-only, and offered to conversation', async () => {
  const { world } = bench();
  const registered = world.globalObject.HearthAgentKernelInstance.tools.listTools();
  for (const name of ['list_people', 'get_self_context']) {
    const tool = registered.find(item => item.name === name);
    assert.ok(tool, `${name} is registered`);
    assert.equal(tool.policy, 'read', `${name} is a read`);
    assert.ok(tool.description.length > 40, `${name} tells a model when to reach for it`);
  }
  const offered = world.globalObject.HearthInstructions.conversationTools({});
  assert.equal(offered.includes('list_people'), true);
  assert.equal(offered.includes('get_self_context'), true);
});

/* ── Reading is not writing ──────────────────────────────────────────────────────── */

test('none of these reads changes anything, however it is called', async () => {
  const { world, call } = bench();
  record(world, { personIds: ['1'], at: ago(90) });
  owe(world, { id: 'c1', personId: '2', text: 'Send the photos', dueAt: ago(2) });
  remember(world, { personId: '1', text: 'Jamie is thinking about moving' });
  tellHearth(world, 'I want to start my own company');

  const before = JSON.stringify(world.state());
  const roster = JSON.stringify(world.roster());

  await call('list_people', { no_interaction_since: iso(ago(30)), sort: 'least_recent_contact' });
  await call('list_people', { sort: 'needs_attention' });
  await call('get_self_context', { query: 'company' });
  await call('get_open_commitments', { overdue: true });
  await call('get_recent_interactions', { person_id: '1', since: iso(ago(200)) });
  await call('search_hearth_context', { query: 'moving', since: iso(ago(200)) });

  assert.equal(JSON.stringify(world.state()), before, 'canonical state is untouched by being read');
  assert.equal(JSON.stringify(world.roster()), roster, 'and nobody joined Hearth by being counted');
});
