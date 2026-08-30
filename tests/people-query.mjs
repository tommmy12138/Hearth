/* The filter that answers a question whose answer is a person.

   These grade two things that fail differently. Getting the *filter* wrong means Hearth returns
   the wrong people — annoying, visible, easily caught. Getting the *silence* wrong means Hearth
   returns the right people and says something false about them, and that failure is quiet: a
   person with no interaction record sorted in as "longest since contact" produces a fluent,
   confident sentence telling the user they have neglected somebody, built entirely out of
   Hearth never having been told anything.

   So the assertions that matter most here are the ones about absence. `neverRecorded` is tested
   harder than any filter below it, because it is the only thing standing between "I have no
   record" and "you have not seen your father in a year". */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const { createPeopleQuery, SORT } = require('../js/domain/people-query.js');
const commitmentModule = require('../js/domain/commitment.js');

/* A fixed clock, so "sixty days ago" is the same distance in every run. Mid-month, so nothing
   below is accidentally testing a month boundary. */
const NOW = new Date(2026, 7, 26, 12, 0, 0).getTime();   // 2026-08-26, local
const DAY = 86400000;
const daysAgo = n => NOW - (n * DAY);
const daysAhead = n => NOW + (n * DAY);

const PEOPLE = [
  { id: '1', name: 'Jamie Rivera', cat: 'friends' },
  { id: '2', name: 'Ryan Patel', cat: 'friends' },
  { id: '3', name: 'Arthur Okafor', cat: 'family' },
  { id: '4', name: 'Kelly Moore', cat: 'friends' },
  { id: '5', name: 'Sam Ellis', cat: 'professional', archived: true }
];

const happened = (id, personIds, at) => ({
  id, participantIds: personIds, occurredAt: at, startDate: null,
  lifecycleStatus: 'completed', channel: 'in_person', title: 'Saw them'
});
const standing = (id, personIds, at, lifecycleStatus = 'confirmed') => ({
  id, participantIds: personIds, occurredAt: null, startDate: at, lifecycleStatus, title: 'Dinner'
});
const owes = (id, personId, { dueAt = null, status = 'open' } = {}) => ({
  id, personId, owedToPersonId: personId, text: 'Send the photos', kind: 'promise', dueAt, status
});

const build = ({ people = PEOPLE, occurrences = [], commitments = [] } = {}) =>
  createPeopleQuery({ people, occurrences, commitments, now: () => NOW });

/* Jamie two days ago, Ryan ninety days ago, Arthur four hundred days ago. Kelly has no record
   at all — she is the person every "silence is not evidence" test below turns on. */
const HISTORY = [
  happened('o1', ['1'], daysAgo(2)),
  happened('o2', ['1'], daysAgo(40)),
  happened('o3', ['2'], daysAgo(90)),
  happened('o4', ['3'], daysAgo(400))
];

/* ── Silence is not evidence ─────────────────────────────────────────────────────── */

test('somebody Hearth has no record for is never the person it has been longest', () => {
  const result = build({ occurrences: HISTORY })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });

  const named = result.people.map(row => row.name);
  assert.deepEqual(named, ['Arthur Okafor', 'Ryan Patel'], 'longest first, and only people with a date');
  assert.equal(named.includes('Kelly Moore'), false, 'an absent record is not a long silence');
  assert.deepEqual(result.neverRecorded.map(row => row.name), ['Kelly Moore']);
});

test('the two lists are separate all the way out, so nothing downstream can merge them', () => {
  const result = build({ occurrences: HISTORY })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });

  assert.equal(result.found, 2, 'found counts the answer, not the unknowns');
  for (const row of result.neverRecorded) {
    assert.equal('daysSinceLastInteraction' in row, false, 'no number to misread as a duration');
    assert.equal('lastInteractionAt' in row, false, 'and no date to invent one from');
  }
});

test('with no record anywhere, the answer is empty rather than everybody', () => {
  const result = build({ occurrences: [] })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });

  assert.deepEqual(result.people, []);
  assert.equal(result.found, 0);
  assert.equal(result.neverRecorded.length, 4, 'every unarchived person, and each one honestly unknown');
});

test('days since is floored whole days and never zero for someone unrecorded', () => {
  const result = build({ occurrences: HISTORY }).query({ sort: SORT.NAME });
  const jamie = result.people.find(row => row.name === 'Jamie Rivera');
  const kelly = result.people.find(row => row.name === 'Kelly Moore');

  assert.equal(jamie.daysSinceLastInteraction, 2);
  assert.equal(kelly.daysSinceLastInteraction, null, 'null, not 0 — 0 would read as "today"');
  assert.equal(kelly.lastInteractionAt, null);
});

/* ── Filters ─────────────────────────────────────────────────────────────────────── */

test('no interaction since a date excludes anyone seen after it', () => {
  const result = build({ occurrences: HISTORY })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });
  assert.equal(result.people.some(row => row.name === 'Jamie Rivera'), false, 'seen two days ago');
});

test('the boundary is exclusive on the same millisecond, so "since X" means strictly before X', () => {
  const at = daysAgo(30);
  const query = build({ occurrences: [happened('o1', ['1'], at)] });

  assert.equal(query.query({ noInteractionSince: at }).people.length, 0, 'contact exactly at the bound is not before it');
  assert.equal(query.query({ noInteractionSince: at + 1 }).people.length, 1);
});

test('interaction since a date is the complement, and excludes the unrecorded', () => {
  const result = build({ occurrences: HISTORY }).query({ interactionSince: daysAgo(60) });
  assert.deepEqual(result.people.map(row => row.name), ['Jamie Rivera']);
  assert.deepEqual(result.neverRecorded, [], 'no floor was asked about, so nothing is set aside');
});

test('open commitments filter on unresolved only, and count them', () => {
  const result = build({
    occurrences: HISTORY,
    commitments: [
      owes('c1', '2', { dueAt: daysAhead(3) }),
      owes('c2', '2', { dueAt: daysAhead(9) }),
      owes('c3', '1', { status: 'completed' })
    ]
  }).query({ hasOpenCommitment: true });

  assert.deepEqual(result.people.map(row => row.name), ['Ryan Patel'], 'a kept promise asks nothing');
  assert.equal(result.people[0].openCommitmentCount, 2);
  assert.equal(new Date(result.people[0].nextCommitmentDueAt).getTime(), daysAhead(3), 'soonest of the two');
});

test('the unresolved states here are the ones the commitment store actually uses', () => {
  /* A literal list in two files drifts. This is the assertion that notices. */
  assert.deepEqual([...commitmentModule.UNRESOLVED].sort(), ['open', 'waiting']);
});

test('upcoming occurrences exclude what is past, cancelled, or already happened', () => {
  const result = build({
    occurrences: [
      standing('s1', ['1'], daysAhead(3)),
      standing('s2', ['2'], daysAhead(5), 'cancelled'),
      standing('s3', ['3'], daysAgo(5)),
      happened('s4', ['4'], daysAgo(1))
    ]
  }).query({ hasUpcomingOccurrence: true });

  assert.deepEqual(result.people.map(row => row.name), ['Jamie Rivera']);
  assert.equal(result.people[0].upcomingCount, 1);
});

test('upcoming can be bounded to a window', () => {
  const query = build({
    occurrences: [standing('s1', ['1'], daysAhead(3)), standing('s2', ['2'], daysAhead(40))]
  });
  const soon = query.query({ hasUpcomingOccurrence: true, upcomingWithin: daysAhead(7) });
  assert.deepEqual(soon.people.map(row => row.name), ['Jamie Rivera'], 'next month is not this week');
});

test('category filters on the display category and nothing more', () => {
  const result = build({ occurrences: HISTORY }).query({ category: 'family' });
  assert.deepEqual(result.people.map(row => row.name), ['Arthur Okafor']);
});

test('archived people are not in anybody\'s answer', () => {
  const result = build({ occurrences: [happened('o9', ['5'], daysAgo(400))] })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });
  assert.equal(JSON.stringify(result).includes('Sam Ellis'), false);
});

/* ── Ordering ────────────────────────────────────────────────────────────────────── */

test('most interactions counts within the window it was given, not all of history', () => {
  /* Ryan has the longer history and Jamie the busier month, so the two orderings disagree.
     Getting this wrong would answer "who have I seen most lately" with whoever the user has
     known longest, which is a different question with a much less useful answer. */
  const result = build({
    occurrences: [
      happened('a', ['1'], daysAgo(2)), happened('b', ['1'], daysAgo(4)), happened('c', ['1'], daysAgo(6)),
      happened('d', ['2'], daysAgo(3)), happened('e', ['2'], daysAgo(5)),
      happened('f', ['2'], daysAgo(300)), happened('g', ['2'], daysAgo(400)), happened('h', ['2'], daysAgo(500))
    ]
  }).query({ interactionSince: daysAgo(30), sort: SORT.MOST_INTERACTIONS });

  assert.deepEqual(result.people.map(row => row.name), ['Jamie Rivera', 'Ryan Patel'],
    'three this month beats two this month, even though Ryan has five altogether');
  assert.equal(result.people[1].interactionCount, 5, 'the lifetime count still travels');
});

test('needs attention returns only people with something concrete pending, soonest first', () => {
  const result = build({
    occurrences: [standing('s1', ['2'], daysAhead(10)), ...HISTORY],
    commitments: [owes('c1', '3', { dueAt: daysAhead(2) })]
  }).query({ sort: SORT.NEEDS_ATTENTION });

  assert.deepEqual(result.people.map(row => row.name), ['Arthur Okafor', 'Ryan Patel']);
  assert.equal(result.people.some(row => row.name === 'Jamie Rivera'), false,
    'being quiet is not, by itself, something asking for the user');
});

test('an undated commitment keeps someone in needs attention without pretending to a date', () => {
  const result = build({ commitments: [owes('c1', '1'), owes('c2', '2', { dueAt: daysAhead(4) })] })
    .query({ sort: SORT.NEEDS_ATTENTION });

  assert.deepEqual(result.people.map(row => row.name), ['Ryan Patel', 'Jamie Rivera'], 'dated first, undated last');
  assert.equal(result.people[1].nextCommitmentDueAt, null);
});

test('ties break the same way every time', () => {
  const sameMoment = daysAgo(100);
  const query = build({
    occurrences: [happened('x', ['1'], sameMoment), happened('y', ['2'], sameMoment), happened('z', ['3'], sameMoment)]
  });
  const once = query.query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });
  const again = query.query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });

  assert.deepEqual(once.people.map(row => row.name), again.people.map(row => row.name));
  assert.deepEqual(once.people.map(row => row.name), ['Arthur Okafor', 'Jamie Rivera', 'Ryan Patel'],
    'alphabetical, because the dates cannot decide');
});

test('the default ordering is alphabetical rather than incidental', () => {
  const result = build({ occurrences: HISTORY }).query({});
  assert.deepEqual(result.people.map(row => row.name),
    ['Arthur Okafor', 'Jamie Rivera', 'Kelly Moore', 'Ryan Patel']);
});

/* ── Bounds ──────────────────────────────────────────────────────────────────────── */

test('results are capped, and the cap is visible as a total rather than hidden', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `Person ${String(i).padStart(2, '0')}`, cat: null }));
  const history = many.map((person, i) => happened(`o${i}`, [person.id], daysAgo(200 + i)));
  const result = createPeopleQuery({ people: many, occurrences: history, commitments: [], now: () => NOW })
    .query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT, limit: 5 });

  assert.equal(result.people.length, 5);
  assert.equal(result.found, 5);
  assert.equal(result.totalMatched, 30, 'so a model can say "and others" without guessing');
});

test('a limit beyond the ceiling is clamped rather than honoured', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, cat: null }));
  const result = createPeopleQuery({ people: many, occurrences: [], commitments: [], now: () => NOW })
    .query({ limit: 500 });
  assert.equal(result.people.length, 25);
});

/* ── Reading, not writing ────────────────────────────────────────────────────────── */

test('being queried changes nothing it was given', () => {
  const people = JSON.parse(JSON.stringify(PEOPLE));
  const occurrences = JSON.parse(JSON.stringify(HISTORY));
  const commitments = [owes('c1', '1', { dueAt: daysAhead(2) })];
  const before = JSON.stringify({ people, occurrences, commitments });

  const query = createPeopleQuery({ people, occurrences, commitments, now: () => NOW });
  query.query({ noInteractionSince: daysAgo(60), sort: SORT.LEAST_RECENT_CONTACT });
  query.query({ sort: SORT.NEEDS_ATTENTION });
  query.query({ hasOpenCommitment: true });

  assert.equal(JSON.stringify({ people, occurrences, commitments }), before);
});

test('nothing here holds an expectation about how often anyone should be seen', () => {
  /* The forbidden neighbour, guarded the way `tests/opportunity.mjs` guards noticing. This
     module may report a date the user's records contain; it may never decide a relationship is
     behind. Read as source, because the guarantee is the absence of a capability and absence
     has no call site. */
  const fs = require('node:fs');
  const source = fs.readFileSync(new URL('../js/domain/people-query.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')      // the header names these to explain why they are absent
    .replace(/\/\/[^\n]*/g, '');
  for (const forbidden of ['cadence', 'overdue', 'importance', 'priority', 'neglect', 'score']) {
    assert.equal(source.includes(forbidden), false, `${forbidden} has no business in a filter`);
  }
});
