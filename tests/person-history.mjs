/* One person, every evening that was ever about them, whichever door it came in by.

   The defect this file is written against is narrow and was invisible from every angle except
   the one that mattered. `PLANS` is the workflow store Tending owns. Seven paths in Hearth
   write an Occurrence and exactly one of them writes a plan row. The person page read `PLANS`
   and treated it as the definition of shared history — so a dinner accepted from an email was
   a real, dated, canonical record sitting in the store with her id on it, and her page said
   nothing had ever happened between them. Every test passed. The store was right. The page
   was reading the wrong thing.

   The fix is a person-centric query over the canonical records rather than a second copy of
   them, and these tests are mostly about the second half of that sentence. Three properties
   carry the weight:

   - **Nothing is projected.** No plan is manufactured so a page can see an occurrence, and
     `composePersonHistory` writes nothing at all. The store after a read is byte-identical to
     the store before it.
   - **Two records are one when an identifier says so.** A plan and its occurrence join through
     `plan.occurrenceId` and `occurrence.legacyPlanId`, in both directions, because either half
     can be the one that survived a partial write. Nothing joins on a name, a title, or a time.
   - **A missing relationship beats a false one.** An occurrence Hearth could not confidently
     attach to anybody stays in the store, whole, and appears on nobody's page.

   The surface half is at the bottom: `js/app.js` read as text, asserting the render is
   actually wired to this composition. That is the half a domain test cannot see, and it is
   exactly the half that was broken. The rendered DOM is covered by `tests/browser-smoke.mjs`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const History = require('../js/domain/person-history.js');
const Occurrences = require('../js/domain/occurrence.js');
const Links = require('../js/domain/calendar-link.js');
const PlanBridge = require('../js/domain/plan-bridge.js');
const External = require('../js/domain/external-context.js');
const Email = require('../js/integrations/email-source.js');
const Ingestion = require('../js/integrations/external-context-ingestion.js');

const APP = readFileSync('js/app.js', 'utf8');

const DAY = 86400000;
const NOW = new Date(2026, 8, 10, 9, 0, 0).getTime();
const days = n => NOW + n * DAY;

const NADIA = '9101';
const OTHER = '9102';

function memoryStorage() {
  const map = new Map();
  return { map, read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } };
}

const compose = (options = {}) => History.composePersonHistory({ personId: NADIA, now: () => NOW, ...options });
const titles = result => result.entries.map(entry => entry.title);

/* A whole plan stack: the occurrence store the command layer owns, the link store, and the
   bridge that joins a `PLANS` row to its canonical record. Nothing mocked — these are the
   implementations `js/calendar/calendar-surface.js` wires into the running app. */
function planStack({ plans = [] } = {}) {
  const storage = memoryStorage();
  const planList = plans;
  const occurrences = Occurrences.createOccurrenceStore({ storage, now: () => NOW });
  const links = Links.createCalendarLinkStore({ storage });
  const bridge = PlanBridge.createPlanBridge({
    occurrences, links,
    plans: () => planList,
    persistPlans: () => true,
    lifecycleOf: Occurrences.planLifecycle,
    now: () => NOW
  });
  return { storage, occurrences, links, bridge, planList };
}

/* The email half, end to end: a fixture mailbox, the real interpreter, the real proposal
   store, and the real acceptance gate writing into the same occurrence store. */
function emailStack({ occurrences, people, messages }) {
  const proposals = External.createExternalContextStore({ storage: memoryStorage() });
  const provider = Email.createFixtureEmailProvider({ id: 'email', messages, userAddresses: ['me@example.com'] });
  const runtime = Ingestion.createExternalContextIngestion({
    store: proposals, providers: [provider], getPeople: () => people, occurrences
  });
  return { runtime, proposals, provider };
}

const FROM_NADIA = {
  messageId: 'nadia-1', threadId: 'thread-1',
  from: 'Nadia Okonkwo <nadia@example.com>', to: 'me@example.com',
  date: NOW, subject: 'Dinner',
  body: 'We are meeting September 16 at 6 PM.'
};

// ── Case A — a plan made in Hearth ───────────────────────────────────────────

test('a plan made in Hearth reaches the person exactly once, through its occurrence', () => {
  const plan = { id: 'plan-1', personId: 9101, personIds: [NADIA], activity: 'Walk by the river',
    what: 'Walk by the river', whenTimestamp: days(4), planned: NOW - DAY, done: false, state: 'confirmed' };
  const { occurrences, bridge, planList } = planStack({ plans: [plan] });

  const reconciled = bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });
  assert.equal(reconciled.created, 1, 'the bridge made the canonical record');
  assert.ok(plan.occurrenceId, 'and wrote the join back onto the plan');

  const result = compose({ occurrences: occurrences.all(), plans: planList });
  assert.deepEqual(titles(result), ['Walk by the river']);
  assert.equal(result.entries[0].occurrenceId, plan.occurrenceId, 'the canonical record is what the entry is');
  assert.equal(result.entries[0].planId, 'plan-1', 'and the plan is named, because Tending still holds it');
  assert.equal(result.entries[0].inTending, true);
  assert.equal(result.entries[0].tense, 'ahead');
});

test('a plan the user closed reads as something that happened, not as something ahead', () => {
  const plan = { id: 'plan-1', personId: 9101, personIds: [NADIA], activity: 'Coffee', what: 'Coffee',
    whenTimestamp: days(-5), planned: NOW - 9 * DAY, done: true, state: 'completed' };
  const { occurrences, bridge, planList } = planStack({ plans: [plan] });
  bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });

  const [entry] = compose({ occurrences: occurrences.all(), plans: planList }).entries;
  assert.equal(entry.tense, 'past');
  assert.equal(entry.lifecycleStatus, 'completed');
  assert.equal(entry.occurredAt, days(-5), 'at the hour it was held, not the hour it was closed');
});

test('a plan whose evening went by unanswered is past in time and still open in Tending', () => {
  /* Two different questions. A surface that reads one for the other tells somebody a dinner
     is upcoming three weeks after the evening went by. */
  const plan = { id: 'plan-1', personId: 9101, personIds: [NADIA], activity: 'Dinner', what: 'Dinner',
    whenTimestamp: days(-3), planned: NOW - 10 * DAY, done: false, state: 'confirmed' };
  const { occurrences, bridge, planList } = planStack({ plans: [plan] });
  bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });

  const [entry] = compose({ occurrences: occurrences.all(), plans: planList }).entries;
  assert.equal(entry.tense, 'past');
  assert.equal(entry.occurredAt, null, 'nobody said it happened');
  assert.equal(entry.inTending, true);
});

// ── Case B — a plan that arrived in an email ─────────────────────────────────

test('an accepted email lands on the sender’s page without a plan being manufactured for it', () => {
  const people = [{ id: 9101, name: 'Nadia Okonkwo', cat: 'friends', email: 'nadia@example.com', details: [] }];
  const { occurrences, planList } = planStack({ plans: [] });
  const { runtime } = emailStack({ occurrences, people, messages: [FROM_NADIA] });

  assert.equal(runtime.ingest().status, 'read');
  const proposal = runtime.pending({ limit: 20 }).find(one => one.kind === 'plan');
  assert.equal(proposal.personId, NADIA, 'resolved by her address, not by her name');
  const accepted = runtime.accept(proposal.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.store, 'occurrences');

  assert.equal(planList.length, 0, 'no plan row was invented so a page could see it');
  const result = compose({ occurrences: occurrences.all(), plans: planList });
  assert.equal(result.entries.length, 1, 'and her page sees it anyway');
  assert.equal(result.entries[0].occurrenceId, accepted.recordId);
  assert.equal(result.entries[0].planId, null, 'nothing in Tending owns it');
  assert.equal(result.entries[0].inTending, false);
  assert.equal(result.entries[0].origin, 'external', 'and the page can say where it came from');
  assert.equal(result.entries[0].tense, 'ahead');
});

test('an email-derived evening and a Hearth-made plan sit in one history, newest first', () => {
  const people = [{ id: 9101, name: 'Nadia Okonkwo', cat: 'friends', email: 'nadia@example.com', details: [] }];
  const plan = { id: 'plan-1', personId: 9101, personIds: [NADIA], activity: 'Walk by the river',
    what: 'Walk by the river', whenTimestamp: days(2), planned: NOW - DAY, done: false, state: 'confirmed' };
  const { occurrences, bridge, planList } = planStack({ plans: [plan] });
  bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });
  const { runtime } = emailStack({ occurrences, people, messages: [FROM_NADIA] });
  runtime.ingest();
  runtime.accept(runtime.pending({ limit: 20 }).find(one => one.kind === 'plan').id);

  const result = compose({ occurrences: occurrences.all(), plans: planList });
  // 16 September is after the walk two days from 10 September, so it leads.
  assert.deepEqual(titles(result), ['Dinner', 'Walk by the river']);
  assert.equal(result.counts.ahead, 2);
  assert.equal(result.counts.past, 0);
});

// ── Case C — identity Hearth could not resolve ───────────────────────────────

test('an occurrence Hearth could not attach to anybody survives, and lands on nobody', () => {
  const people = [{ id: 9101, name: 'Nadia Okonkwo', cat: 'friends', email: 'nadia@example.com', details: [] }];
  const { occurrences, planList } = planStack({ plans: [] });
  const stranger = { ...FROM_NADIA, messageId: 'stranger-1', from: 'Nadia <nadia@elsewhere.example>' };
  const { runtime } = emailStack({ occurrences, people, messages: [stranger] });

  runtime.ingest();
  const proposal = runtime.pending({ limit: 20 }).find(one => one.kind === 'plan');
  assert.equal(proposal.personId, null, 'a first name in a signature attaches nobody');
  assert.equal(runtime.accept(proposal.id).ok, false, 'and it cannot be accepted onto a guess');

  /* The evidence is kept. Hearth read a real message about a real evening; what it does not
     have is a person to file it under, and that is a gap rather than a reason to discard. */
  assert.equal(runtime.pending({ limit: 20 }).some(one => one.kind === 'plan'), true);
  assert.equal(compose({ occurrences: occurrences.all(), plans: planList }).entries.length, 0);
});

test('an occurrence with a participant nobody asked about is not borrowed by the person who was', () => {
  const occurrences = [
    { id: 'o-theirs', title: 'Someone else’s dinner', participantIds: [OTHER], startDate: days(3), occurredAt: null, lifecycleStatus: 'confirmed' },
    { id: 'o-nobody', title: 'An evening with no one on it', participantIds: [], startDate: days(4), occurredAt: null, lifecycleStatus: 'draft' }
  ].map(raw => Occurrences.normalizeOccurrence(raw, { now: () => NOW }));

  assert.equal(compose({ occurrences }).entries.length, 0);
  assert.equal(compose({ occurrences, personId: OTHER }).entries.length, 1, 'it belongs to whoever is on it');
});

test('a read with no person returns nothing rather than everybody', () => {
  const occurrences = [Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Dinner', participantIds: [NADIA], startDate: days(3) }, { now: () => NOW })];
  for (const personId of [null, undefined, '']) {
    assert.deepEqual(History.composePersonHistory({ personId, occurrences }).entries, [],
      'one absent argument must never become somebody else’s history');
  }
});

test('identity is exact, and a matching name is not a match', () => {
  /* The participant id is a string in the store and may be a number on the plan. Those are the
     same person. "Nadia" written as a name is not an identifier and matches nothing. */
  const occurrences = [Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Dinner', participantIds: [9101], startDate: days(3) }, { now: () => NOW })];
  assert.equal(compose({ occurrences }).entries.length, 1, 'a numeric id and a string id are one person');
  assert.equal(History.composePersonHistory({ personId: 'Nadia Okonkwo', occurrences }).entries.length, 0);
});

// ── Case D — one evening, one row ────────────────────────────────────────────

test('a plan and its occurrence are one entry, joined from either side', () => {
  const occurrence = Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Dinner', participantIds: [NADIA], startDate: days(3), legacyPlanId: 'plan-1' },
    { now: () => NOW });

  // Both halves stated — the ordinary case, once the bridge has written back.
  const both = compose({ occurrences: [occurrence], plans: [{ id: 'plan-1', personIds: [NADIA], activity: 'Dinner', occurrenceId: 'o-1' }] });
  assert.equal(both.entries.length, 1);
  assert.equal(both.entries[0].planId, 'plan-1');

  /* Only the occurrence remembers — a plan adopted at migration whose write-back did not
     land. Reading one direction only is exactly how the same evening gets drawn twice. */
  const legacyOnly = compose({ occurrences: [occurrence], plans: [{ id: 'plan-1', personIds: [NADIA], activity: 'Dinner' }] });
  assert.equal(legacyOnly.entries.length, 1);
  assert.equal(legacyOnly.entries[0].planId, 'plan-1');

  // Only the plan remembers.
  const statedOnly = compose({
    occurrences: [Occurrences.normalizeOccurrence({ id: 'o-1', title: 'Dinner', participantIds: [NADIA], startDate: days(3) }, { now: () => NOW })],
    plans: [{ id: 'plan-1', personIds: [NADIA], activity: 'Dinner', occurrenceId: 'o-1' }]
  });
  assert.equal(statedOnly.entries.length, 1);
  assert.equal(statedOnly.entries[0].planId, 'plan-1');
});

test('the three older shapes of the join are all recognised', () => {
  const occurrence = Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Dinner', participantIds: [NADIA], startDate: days(3) }, { now: () => NOW });
  for (const plan of [
    { id: 'p', personIds: [NADIA], activity: 'Dinner', occurrenceId: 'o-1' },
    { id: 'p', personIds: [NADIA], activity: 'Dinner', calendarOccurrenceId: 'o-1' },
    { id: 'p', personIds: [NADIA], activity: 'Dinner', schedule: { occurrenceId: 'o-1' } }
  ]) {
    assert.equal(compose({ occurrences: [occurrence], plans: [plan] }).entries.length, 1, JSON.stringify(plan));
  }
});

test('a plan reached through the participant snapshot is still one entry, not two', () => {
  const occurrence = Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Choir night', participantIds: [NADIA, OTHER], startDate: days(3), legacyPlanId: 'plan-1' },
    { now: () => NOW });
  const plan = { id: 'plan-1', groupActivity: true, activity: 'Choir night', occurrenceId: 'o-1',
    participantSnapshot: [{ id: NADIA, name: 'Nadia Okonkwo' }, { id: OTHER, name: 'Sam Ellery' }] };

  for (const personId of [NADIA, OTHER]) {
    const result = compose({ occurrences: [occurrence], plans: [plan], personId });
    assert.equal(result.entries.length, 1, 'one evening, on each of their pages, once');
  }
});

test('two plans on the same evening stay two evenings', () => {
  /* Deduplication rests on identifiers and never on proximity in time. Two dinners on one
     night are two dinners, and a read that folds them together has deleted one of them. */
  const occurrences = [
    { id: 'o-1', title: 'Lunch', participantIds: [NADIA], startDate: days(3) },
    { id: 'o-2', title: 'Dinner', participantIds: [NADIA], startDate: days(3) }
  ].map(raw => Occurrences.normalizeOccurrence(raw, { now: () => NOW }));
  const result = compose({ occurrences });
  assert.equal(result.entries.length, 2);
  assert.deepEqual([...new Set(result.entries.map(entry => entry.key))].length, 2, 'and they keep distinct keys');
});

test('contact that needed no plan stays with the interactions read that owns it', () => {
  /* An Occurrence with an `occurredAt` and no `startDate` is "I ran into Ryan after church".
     The person page already draws those under Interactions; drawing them here as well would
     have one phone call appear twice on one page under two headings. */
  const occurrences = [
    { id: 'o-call', title: 'Called Nadia', participantIds: [NADIA], startDate: null, occurredAt: days(-2), channel: 'phone', lifecycleStatus: 'completed' },
    { id: 'o-dinner', title: 'Dinner', participantIds: [NADIA], startDate: days(-6), occurredAt: days(-6), lifecycleStatus: 'completed' }
  ].map(raw => Occurrences.normalizeOccurrence(raw, { now: () => NOW }));

  assert.deepEqual(titles(compose({ occurrences })), ['Dinner'], 'the planned evening, not the phone call');
  assert.equal(History.isRecordedInteraction(occurrences[0]), true);
  assert.equal(History.isRecordedInteraction(occurrences[1]), false);
});

test('an intention with no time yet is still reachable through the person it belongs to', () => {
  const occurrences = [Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Time together', participantIds: [NADIA], startDate: null, occurredAt: null, lifecycleStatus: 'draft' },
    { now: () => NOW })];
  const [entry] = compose({ occurrences }).entries;
  assert.equal(entry.tense, 'undated');
  assert.equal(entry.at, null, 'and it never invents a date to be sortable');
});

test('a plan let go after its calendar event was deleted stays in the person’s history', () => {
  /* `plan-bridge.js` › `releaseDeleted` clears the pointer and leaves the plan released,
     deliberately keeping it in profile history. Building history from occurrences alone
     would delete an evening out of somebody's past because they tidied their calendar. */
  const released = { id: 'plan-gone', personIds: [NADIA], activity: 'Choir recital',
    whenTimestamp: days(-8), planned: NOW - 20 * DAY, done: true, state: 'released', outcome: 'calendar_deleted' };
  const result = compose({ occurrences: [], plans: [released] });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].occurrenceId, null);
  assert.equal(result.entries[0].lifecycleStatus, 'cancelled');
  assert.equal(result.entries[0].inTending, false);
});

test('a plan pointing at an occurrence that is present is never also drawn as an orphan', () => {
  const occurrence = Occurrences.normalizeOccurrence(
    { id: 'o-1', title: 'Dinner', participantIds: [OTHER], startDate: days(3) }, { now: () => NOW });
  /* The plan names Nadia and its occurrence does not — a disagreement that can only be
     resolved one way. The occurrence is canonical for who is coming, so she does not get a
     second row out of the stale plan. */
  const plan = { id: 'plan-1', personIds: [NADIA], activity: 'Dinner', occurrenceId: 'o-1' };
  assert.equal(compose({ occurrences: [occurrence], plans: [plan] }).entries.length, 0);
  assert.equal(compose({ occurrences: [occurrence], plans: [plan], personId: OTHER }).entries.length, 1);
});

// ── Case E — after a reload ──────────────────────────────────────────────────

test('the same relationships come back after the store is reloaded from disk', () => {
  const people = [{ id: 9101, name: 'Nadia Okonkwo', cat: 'friends', email: 'nadia@example.com', details: [] }];
  const plan = { id: 'plan-1', personId: 9101, personIds: [NADIA], activity: 'Walk by the river',
    what: 'Walk by the river', whenTimestamp: days(2), planned: NOW - DAY, done: false, state: 'confirmed' };
  const { storage, occurrences, bridge, planList } = planStack({ plans: [plan] });
  bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });
  const { runtime } = emailStack({ occurrences, people, messages: [FROM_NADIA] });
  runtime.ingest();
  runtime.accept(runtime.pending({ limit: 20 }).find(one => one.kind === 'plan').id);

  const before = compose({ occurrences: occurrences.all(), plans: planList });

  // A cold boot: the same bytes, a store that has never held anything in memory.
  const reopened = Occurrences.createOccurrenceStore({ storage, now: () => NOW });
  const after = compose({ occurrences: reopened.all(), plans: JSON.parse(JSON.stringify(planList)) });

  assert.deepEqual(after.entries, before.entries, 'identical, entry for entry');
  assert.deepEqual(titles(after), ['Dinner', 'Walk by the river']);
});

test('asking twice gives the same answer in the same order', () => {
  const occurrences = [
    { id: 'o-b', title: 'Lunch', participantIds: [NADIA], startDate: days(3) },
    { id: 'o-a', title: 'Dinner', participantIds: [NADIA], startDate: days(3) },
    { id: 'o-c', title: 'Coffee', participantIds: [NADIA], startDate: null, occurredAt: null }
  ].map(raw => Occurrences.normalizeOccurrence(raw, { now: () => NOW }));
  assert.deepEqual(titles(compose({ occurrences })), titles(compose({ occurrences: occurrences.slice().reverse() })),
    'an unstable order would have a page rearrange itself between opens');
});

// ── A read, and only a read ──────────────────────────────────────────────────

test('composing a history changes nothing about the person or the stores', () => {
  const plan = { id: 'plan-1', personIds: [NADIA], activity: 'Dinner', whenTimestamp: days(3), planned: NOW, done: false };
  const { storage, occurrences, bridge, planList } = planStack({ plans: [plan] });
  bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => NOW }) });

  const storedBefore = JSON.stringify([...storage.map.entries()]);
  const plansBefore = JSON.stringify(planList);
  compose({ occurrences: occurrences.all(), plans: planList });
  compose({ occurrences: occurrences.all(), plans: planList, personId: OTHER });

  assert.equal(JSON.stringify([...storage.map.entries()]), storedBefore, 'no occurrence, no link written');
  assert.equal(JSON.stringify(planList), plansBefore, 'and no plan manufactured or touched');
});

test('the history is bounded, and a bound cannot be talked past', () => {
  const many = Array.from({ length: 260 }, (unused, index) => Occurrences.normalizeOccurrence(
    { id: `o-${index}`, title: `Evening ${index}`, participantIds: [NADIA], startDate: days(-index - 1) }, { now: () => NOW }));
  assert.equal(compose({ occurrences: many }).entries.length, History.DEFAULT_LIMIT);
  assert.equal(compose({ occurrences: many, limit: 9999 }).entries.length, History.MAX_LIMIT);
  assert.equal(compose({ occurrences: many, limit: 3 }).entries.length, 3);
});

test('a store that is missing entirely is an empty history, not a thrown render', () => {
  const result = History.composePersonHistory({ personId: NADIA });
  assert.deepEqual(result.entries, []);
  assert.deepEqual(result.counts, { total: 0, ahead: 0, past: 0, undated: 0 });
});

// ── The surface is actually wired to it ──────────────────────────────────────

function functionSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js`);
  let depth = 0;
  for (let cursor = APP.indexOf('{', start); cursor < APP.length; cursor++) {
    if (APP[cursor] === '{') depth++;
    else if (APP[cursor] === '}' && --depth === 0) return APP.slice(start, cursor + 1);
  }
  assert.fail(`${name} has no closing brace`);
}

test('shared history is rendered from the composition, not from PLANS', () => {
  const render = functionSource('renderProfileHistory');
  assert.ok(/personHistoryEntries\(/.test(render), 'the render asks the person-centric read');
  assert.equal(/\bPLANS\b/.test(render), false, 'and no longer treats the workflow store as the whole truth');
});

test('the person-history read composes the canonical stores and injects one definition of who a plan is with', () => {
  const source = functionSource('personHistoryEntries');
  assert.ok(/HearthPersonHistory\?\.composePersonHistory/.test(source));
  assert.ok(/HearthCalendarStack\?\.occurrences\?\.all/.test(source), 'occurrences are the spine');
  assert.ok(/plans:\s*PLANS\s*\|\|\s*\[\]/.test(source), 'and plans are consulted');
  assert.ok(/planPersonIds/.test(source), 'with app.js’s own reading of who a plan is with');
});

test('a status word is never claimed for a record Tending is not holding', () => {
  const source = functionSource('entryStatus');
  assert.ok(/historyStatus\(plan\)/.test(source), 'a plan still says where it stands, in Tending’s words');
  assert.equal(/In Tending/.test(source), false, 'and nothing else may borrow that claim');
  assert.ok(/Coming up/.test(source) && /Happened/.test(source) && /Let rest/.test(source));
});

/* ── The word the row actually prints ────────────────────────────────────────────────────

   Run rather than read, over entries the real composition produced.

   Nothing closes an ordinary plan when its evening passes, so an occurrence sits at
   `lifecycleStatus: 'draft'` with `occurredAt: null` indefinitely. `entryStatus` decided the
   tense itself from those two fields and so printed "Coming up" beside a dinner from last
   week, in a section headed Shared history. The entry already carries a tense the domain
   decided; the surface's job is only to choose the word.

   And the word may not be "Happened". Hearth was never told whether it did. */

const statusEntry = new Function(`
  const planById = () => null;
  const historyStatus = () => 'In Tending';
  ${functionSource('entryStatus')}
  return entryStatus;
`)();

test('an evening whose date has gone by does not read as coming up', () => {
  const { occurrences } = planStack();
  occurrences.create({ title: 'Dinner last week', startDate: days(-5), participantIds: [NADIA], lifecycleStatus: 'draft' });
  occurrences.create({ title: 'Lunch on Saturday', startDate: days(3), participantIds: [NADIA], lifecycleStatus: 'draft' });

  const said = new Map(compose({ occurrences: occurrences.all(), plans: [] })
    .entries.map(entry => [entry.title, statusEntry(entry)]));

  assert.equal(said.get('Lunch on Saturday'), 'Coming up');
  assert.equal(said.get('Dinner last week'), 'Went by', 'the date passed; what happened is still unknown');
});

test('a plan the user closed still reads as having happened', () => {
  const { occurrences } = planStack();
  occurrences.create({
    title: 'The supper', startDate: days(-9), occurredAt: days(-9),
    participantIds: [NADIA], lifecycleStatus: 'completed'
  });
  const [entry] = compose({ occurrences: occurrences.all(), plans: [] }).entries;
  assert.equal(statusEntry(entry), 'Happened', 'the correction must not blunt what Hearth was actually told');
});

test('the module is loaded by the page that needs it', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.ok(html.includes('js/domain/person-history.js'), 'a domain nothing loads is a domain nothing uses');
});
