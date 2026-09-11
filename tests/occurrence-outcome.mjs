/* A plan was supposed to happen. Does Hearth know whether it did?

   Before this, an evening whose time had passed could only ever be "Went by". That word was
   honest — Hearth had not been told — but nothing ever asked, so an evening agreed in
   conversation or accepted from an email stayed "Went by" for as long as Hearth held it, and
   the loop the product is built on stopped one step short:

     plan → time passes → outcome understood → history updated

   These stories hold the step that was missing, over the real stores and the real command
   layer, with the clock as the instrument. The rules they defend:

   - **Time passing is never evidence.** An evening that is over is unknown, not happened, and
     nothing is written when it becomes unknown. Only an answer settles it.
   - **"It happened" is contact, once.** The occurrence becomes the interaction — there is no
     second record, so there is nothing to deduplicate and nothing to count twice.
   - **"It didn't happen" is not "let go", and not a meeting.** It closes the plan, keeps it
     in the history as something planned, and writes no contact at all.
   - **An answer is idempotent, and a different answer is refused.** A double tap is one
     answer. A second tap on the other button is not a correction.
   - **One evening, one question, by id.** Two dinners with the same person are two
     questions, and nothing is ever settled because its title or its day looks like another.
   - **Wherever the plan came from, the same path.** Made in conversation or accepted from an
     email, it is asked the same way and settled by the same write. A plan Tending holds is
     asked on its own card, and that answer reaches the same canonical record. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
const Occurrences = require('../js/domain/occurrence.js');
const Attention = require('../js/domain/attention.js');
const History = require('../js/domain/person-history.js');
const PeopleQuery = require('../js/domain/people-query.js');
const Links = require('../js/domain/calendar-link.js');
const PlanBridge = require('../js/domain/plan-bridge.js');
const Commands = require('../js/commands/hearth-commands.js');
const Sync = require('../js/calendar/sync-coordinator.js');
const EventRepository = require('../js/calendar/event-repository.js');
const External = require('../js/domain/external-context.js');
const Email = require('../js/integrations/email-source.js');
const Ingestion = require('../js/integrations/external-context-ingestion.js');

const APP = readFileSync('js/app.js', 'utf8');

const HOUR = 3600000;
const DAY = 24 * HOUR;
/* A Thursday evening, local — every boundary here is a local one. */
const NOW = new Date(2026, 8, 10, 20, 0, 0).getTime();
const at = (daysFromNow, hour) => {
  const d = new Date(NOW + daysFromNow * DAY);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

const CARLY = '11';
const MOM = '12';
const NADIA = '13';
const PEOPLE = [
  { id: 11, name: 'Carly Tran' },
  { id: 12, name: 'Mom' },
  { id: 13, name: 'Nadia Okonkwo', email: 'nadia@example.com' }
];

function memoryStorage() {
  const map = new Map();
  return { map, read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } };
}

/* One Hearth, from the modules the running app wires together: the occurrence store, the
   link store, the sync coordinator with no calendar plugin (so nothing can reach one), the
   command layer every mutation passes through, and the one attention projection Tending
   renders. The clock moves only when a story moves it. */
function hearth({ now = NOW, plans = [] } = {}) {
  let clock = now;
  const storage = memoryStorage();
  const occurrences = Occurrences.createOccurrenceStore({ storage, now: () => clock });
  const links = Links.createCalendarLinkStore({ storage });
  const events = EventRepository.createCalendarEventRepository({ getPlugin: () => null });
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events,
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occurrences.OCCURRENCE_STATUS
  });
  const bridge = PlanBridge.createPlanBridge({
    occurrences, links, plans: () => plans, persistPlans: () => true,
    lifecycleOf: Occurrences.planLifecycle, now: () => clock
  });
  let confirmations = 0;
  const commands = Commands.createHearthCommandService({
    occurrences, links, sync, now: () => clock,
    confirm: async () => { confirmations += 1; return true; },
    onChanged: id => bridge.projectToPlan(id)
  });
  const attentionStore = Attention.createAttentionStore({ storage, now: () => clock });
  const attention = ({ hasPlanCard = () => false } = {}) => Attention.createAttentionProjection({
    store: attentionStore, getPeople: () => PEOPLE, getOccurrences: () => occurrences,
    hasPlanCard, now: () => clock
  });
  return {
    storage, occurrences, links, bridge, commands, attention, plans,
    confirmations: () => confirmations,
    advance: ms => { clock += ms; },
    clock: () => clock,
    reopen: () => Occurrences.createOccurrenceStore({ storage, now: () => clock })
  };
}

const plan = (h, input) => {
  const made = h.occurrences.create({ lifecycleStatus: 'draft', ...input });
  assert.equal(made.ok, true, JSON.stringify(made));
  return made.occurrence;
};
const asked = (h, options) => h.attention(options).surfaced().filter(item => item.source === 'occurrence_outcome');
const bytes = h => JSON.stringify([...h.storage.map.entries()]);

/* The surface's own words, run rather than read, over entries the real composition produced. */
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
const entryStatus = new Function(`
  const planById = () => null;
  const historyStatus = () => 'In Tending';
  ${functionSource('entryStatus')}
  return entryStatus;
`)();
const personInteractionsOver = occurrences => new Function('window', `
  ${functionSource('personInteractions')}
  return personInteractions;
`)({ HearthCalendarStack: { occurrences }, HearthPersonHistory: History });
const historyFor = (h, personId, plans = []) =>
  History.composePersonHistory({ personId, occurrences: h.occurrences.all(), plans, now: h.clock });
const statusOf = (h, personId, title) => {
  const entry = historyFor(h, personId).entries.find(one => one.title === title);
  assert.ok(entry, `${title} is not on the page`);
  return entryStatus(entry);
};

// ── Scenario 1 — an evening still ahead ──────────────────────────────────────

test('an evening still ahead is not asked about, and cannot be answered early', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(1, 18) });

  assert.deepEqual(h.occurrences.awaitingOutcome(), [], 'nothing has gone by');
  assert.deepEqual(asked(h), [], 'Tending does not ask whether tomorrow happened');
  const ahead = h.attention().surfaced().find(item => item.id === `occurrence:${dinner.id}`);
  assert.ok(ahead, 'it is still something on the week');
  assert.equal(ahead.reason, 'Tomorrow');

  const before = bytes(h);
  const early = await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(early.ok, false);
  assert.equal(early.reason, 'not_yet', 'a plan cannot have happened before it begins');
  assert.equal((await h.commands.mark_occurrence_did_not_happen(dinner.id)).reason, 'not_yet',
    'and before its time, letting it go is a cancellation — a different question with its own path');
  assert.equal(bytes(h), before, 'a refusal writes nothing');
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Coming up');
});

// ── Scenario 2 — time passes, and nothing is assumed ─────────────────────────

test('an evening that went by is unknown rather than happened, and becomes a question', () => {
  const h = hearth();
  const lunch = plan(h, { title: 'Lunch', participantIds: [CARLY], startDate: at(-1, 12) });
  const before = bytes(h);

  // Honest while unresolved: not ahead, not contact, not cancelled.
  const stored = h.occurrences.find(lunch.id);
  assert.equal(stored.occurredAt, null, 'the clock did not record a meeting');
  assert.equal(stored.lifecycleStatus, 'draft', 'and did not close the plan either');
  assert.equal(Occurrences.settledOutcome(stored), null);
  assert.deepEqual(h.occurrences.interactions(CARLY), [], '"when did I last see Carly" is not answered by a plan');
  assert.equal(statusOf(h, CARLY, 'Lunch'), 'Went by', 'no longer coming up, and not claimed as happened');

  // Eligible, and asked about once, as itself.
  assert.deepEqual(h.occurrences.awaitingOutcome().map(one => one.id), [lunch.id]);
  const [question, ...more] = asked(h);
  assert.deepEqual(more, []);
  assert.equal(question.id, `occurrence_outcome:${lunch.id}`);
  assert.equal(question.headline, 'Lunch with Carly', 'the plan and the person it was with');
  assert.equal(question.reason, 'Went by');
  assert.deepEqual([...question.actions], ['happened', 'did_not_happen']);
  assert.equal(question.evidence.type, 'occurrence');
  assert.equal(h.attention().surfaced().some(item => item.id === `occurrence:${lunch.id}`), false,
    'and it is not still "on the day" beside the question');

  assert.equal(bytes(h), before, 'becoming unknown wrote nothing — it is derived, not recorded');
});

test('an evening still under way is not over; the question waits for its end', () => {
  const h = hearth();
  const walk = plan(h, { title: 'Walk', participantIds: [MOM], startDate: NOW - HOUR / 2, endDate: NOW + 90 * 60000 });

  assert.deepEqual(h.occurrences.awaitingOutcome(), []);
  assert.deepEqual(asked(h), []);
  const onTheDay = h.attention().surfaced().find(item => item.id === `occurrence:${walk.id}`);
  assert.equal(onTheDay?.reason, 'Happening today');

  h.advance(2 * HOUR);
  assert.deepEqual(h.occurrences.awaitingOutcome().map(one => one.id), [walk.id]);
  const items = h.attention().surfaced().filter(item => item.sourceId === walk.id);
  assert.deepEqual(items.map(item => item.id), [`occurrence_outcome:${walk.id}`],
    'one record, one item — "Happening today" stops at its end, and the question starts there');
});

test('an all-day plan is over when its day is, not an hour after it began', () => {
  const h = hearth({ now: at(0, 15) });
  const day = new Date(at(0, 0));
  plan(h, { title: 'Moving day', participantIds: [MOM], startDate: day.getTime(), allDay: true });
  assert.deepEqual(h.occurrences.awaitingOutcome(), [], 'the afternoon of the day itself');
  h.advance(10 * HOUR);   // past midnight
  assert.equal(h.occurrences.awaitingOutcome().length, 1);
});

// ── Scenario 3 — it happened ─────────────────────────────────────────────────

test('saying it happened settles it as contact, once, at the hour it was held', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const countBefore = h.occurrences.all().length;

  const receipt = await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(receipt.changed, true);
  assert.equal(receipt.outcome, 'happened');
  assert.equal(h.confirmations(), 0, 'local only: nothing asks, because nothing leaves Hearth');

  const settled = h.occurrences.find(dinner.id);
  assert.equal(settled.lifecycleStatus, 'completed');
  assert.equal(settled.occurredAt, at(-2, 18), 'a dinner confirmed two days later happened at dinner');
  assert.equal(settled.outcome, null, '"it happened" is occurredAt; there is no second copy of it');

  // The occurrence *is* the interaction. No second record exists to deduplicate.
  assert.equal(h.occurrences.all().length, countBefore, 'nothing was added');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [dinner.id]);
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id, '"when did I last see Carly" is this dinner');
  const quiet = PeopleQuery.createPeopleQuery({ people: PEOPLE, occurrences: h.occurrences.all(), now: h.clock })
    .query({ sort: PeopleQuery.SORT.LEAST_RECENT_CONTACT });
  const row = [...(quiet.people || [])].find(one => String(one.personId) === CARLY);
  assert.equal(row?.lastInteractionAt, at(-2, 18), 'and "who haven’t I seen" reads it too');

  // Tending stops asking, and the page says what it was told.
  assert.deepEqual(asked(h), []);
  assert.deepEqual(h.occurrences.awaitingOutcome(), []);
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Happened');
});

test('saying it happened twice is one answer, one record, one contact', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const afterFirst = bytes(h);

  h.advance(HOUR);
  const again = await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(again.ok, true, 'a double tap is not an error');
  assert.equal(again.changed, false, 'and the receipt says nothing changed rather than a second success');
  assert.equal(again.outcome, 'happened');
  assert.equal(bytes(h), afterFirst, 'not even updatedAt moved');
  assert.equal(h.occurrences.interactions(CARLY).length, 1);
});

// ── Scenario 4 — it didn't happen ────────────────────────────────────────────

test('saying it did not happen closes it without inventing a meeting, and keeps it as planned', async () => {
  const h = hearth();
  const lunch = plan(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-3, 12) });

  const receipt = await h.commands.mark_occurrence_did_not_happen(lunch.id);
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(receipt.changed, true);
  assert.match(receipt.message, /calendar is unchanged/i, 'the event, if any, is exactly where it was');

  const settled = h.occurrences.find(lunch.id);
  assert.equal(settled.lifecycleStatus, 'cancelled');
  assert.equal(settled.outcome, 'did_not_happen', 'not "let go" — the user reported, after, that it did not take place');
  assert.equal(settled.occurredAt, null);
  assert.equal(Occurrences.settledOutcome(settled), 'did_not_happen');

  assert.deepEqual(h.occurrences.interactions(MOM), [], 'no false interaction');
  assert.equal(h.occurrences.lastInteraction(MOM), null);
  assert.ok(h.occurrences.find(lunch.id), 'and the plan is not erased: it was planned, and it stays planned');
  assert.equal(h.occurrences.scheduled({ from: at(-7, 0), to: at(7, 0) }).length, 0, 'but it is not standing');

  assert.deepEqual(asked(h), []);
  assert.equal(statusOf(h, MOM, 'Lunch'), 'Didn’t happen', 'in the words a plan in Tending uses for the same answer');
});

test('saying it did not happen twice changes nothing the second time', async () => {
  const h = hearth();
  const lunch = plan(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-3, 12) });
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  const afterFirst = bytes(h);
  h.advance(HOUR);
  const again = await h.commands.mark_occurrence_did_not_happen(lunch.id);
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(bytes(h), afterFirst);
});

test('a plan let go and a plan that did not happen are told apart on the page', async () => {
  const h = hearth();
  const letGo = plan(h, { title: 'Picnic', participantIds: [MOM], startDate: at(2, 12) });
  await h.commands.cancel_occurrence(letGo.id, { externalAction: 'leave' });
  const fellThrough = plan(h, { title: 'Brunch', participantIds: [MOM], startDate: at(-2, 11) });
  await h.commands.mark_occurrence_did_not_happen(fellThrough.id);

  assert.equal(statusOf(h, MOM, 'Picnic'), 'Let rest');
  assert.equal(statusOf(h, MOM, 'Brunch'), 'Didn’t happen');
});

// ── Conflicts ────────────────────────────────────────────────────────────────

test('a settled answer is not quietly rewritten by the other button', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const lunch = plan(h, { title: 'Lunch', participantIds: [CARLY], startDate: at(-1, 12) });
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  const settled = bytes(h);

  const unmeet = await h.commands.mark_occurrence_did_not_happen(dinner.id);
  assert.equal(unmeet.ok, false);
  assert.equal(unmeet.reason, 'already_settled');
  assert.equal(unmeet.outcome, 'happened', 'the refusal says what Hearth already holds');

  const unmiss = await h.commands.mark_occurrence_happened(lunch.id);
  assert.equal(unmiss.ok, false);
  assert.equal(unmiss.reason, 'already_settled');
  assert.equal(unmiss.outcome, 'did_not_happen');

  assert.equal(bytes(h), settled, 'neither refusal wrote anything');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [dinner.id]);
});

test('a plan that was let go cannot be answered as having happened', async () => {
  const h = hearth();
  const picnic = plan(h, { title: 'Picnic', participantIds: [MOM], startDate: at(-2, 12) });
  h.occurrences.cancel(picnic.id);
  assert.deepEqual(h.occurrences.awaitingOutcome(), [], 'a plan let go is not asked about');
  const late = await h.commands.mark_occurrence_happened(picnic.id);
  assert.equal(late.reason, 'already_settled');
  assert.equal(late.outcome, 'cancelled');
  assert.deepEqual(h.occurrences.interactions(MOM), []);
});

// ── Scenario 7 — two evenings, the same person ───────────────────────────────

test('two evenings with the same person are two questions, answered one at a time by id', async () => {
  const h = hearth();
  const monday = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-3, 18) });
  const wednesday = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-1, 18) });

  const questions = asked(h);
  assert.deepEqual(questions.map(item => item.sourceId).sort(), [monday.id, wednesday.id].sort(),
    'the same title, the same person, and still two questions');
  assert.equal(new Set(questions.map(item => item.id)).size, 2, 'no prompt is duplicated');
  assert.notEqual(questions[0].when, questions[1].when, 'and each carries its own day, so the rows can say which');

  await h.commands.mark_occurrence_happened(wednesday.id);
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(wednesday.id)), 'happened');
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(monday.id)), null,
    'no title or name heuristic settled the other dinner');
  assert.deepEqual(asked(h).map(item => item.sourceId), [monday.id]);

  await h.commands.mark_occurrence_did_not_happen(monday.id);
  assert.deepEqual(asked(h), []);
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [wednesday.id]);
});

test('two plans on the same evening are never folded into one question', () => {
  const h = hearth();
  plan(h, { title: 'Drinks', participantIds: [CARLY], startDate: at(-1, 18) });
  plan(h, { title: 'Drinks', participantIds: [CARLY], startDate: at(-1, 18) });
  assert.equal(asked(h).length, 2, 'proximity is never evidence that two records are one');
});

// ── Scenario 5 — an evening accepted from an email ───────────────────────────

test('an evening accepted from an email is asked about and settled exactly like one made in Hearth', async () => {
  // Accepted on Saturday, for the following Tuesday; asked about on Thursday.
  const h = hearth({ now: at(-5, 9) });
  const proposals = External.createExternalContextStore({ storage: memoryStorage(), now: h.clock });
  const provider = Email.createFixtureEmailProvider({
    id: 'email', userAddresses: ['me@example.com'],
    messages: [{
      messageId: 'nadia-1', threadId: 'thread-1',
      from: 'Nadia Okonkwo <nadia@example.com>', to: 'me@example.com',
      date: h.clock(), subject: 'Dinner',
      body: `We are meeting ${new Date(at(-2, 18)).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} at 6 PM.`
    }]
  });
  const runtime = Ingestion.createExternalContextIngestion({
    store: proposals, providers: [provider], getPeople: () => PEOPLE, occurrences: h.occurrences, now: h.clock
  });
  assert.equal(runtime.ingest().status, 'read');
  const proposal = runtime.pending({ limit: 20 }).find(one => one.kind === 'plan');
  assert.ok(proposal, 'the message proposed a plan');
  assert.equal(proposal.personId, NADIA, 'resolved by her address');
  const accepted = runtime.accept(proposal.id);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.equal(accepted.store, 'occurrences');

  h.advance(at(0, 20) - h.clock());
  const [question] = asked(h);
  assert.equal(question?.sourceId, accepted.recordId, 'the canonical occurrence, not a copy of it');
  assert.equal(question.reason, 'Went by — from an email', 'and the row can say where it came from');
  assert.equal(question.headline, 'Dinner with Nadia');

  const receipt = await h.commands.mark_occurrence_happened(accepted.recordId);
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(h.plans.length, 0, 'no PLANS row was manufactured to be asked about or answered through');
  assert.equal(h.occurrences.all().length, 1, 'and no second record of the evening exists');
  assert.equal(h.occurrences.lastInteraction(NADIA)?.id, accepted.recordId);
  assert.equal(statusOf(h, NADIA, 'Dinner'), 'Happened');
  assert.deepEqual(asked(h), []);

  const replay = runtime.accept(proposal.id);
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'already_accepted', 'Phase 08 does not accept the same reading twice');
  runtime.ingest();
  assert.equal(runtime.pending({ limit: 20 }).some(one => one.kind === 'plan'), false,
    'and reading the same mailbox again does not bring the evening back as a proposal');
  assert.equal(h.occurrences.all().length, 1);
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(accepted.recordId)), 'happened',
    'and nothing about the email reopens the answer');
});

// ── Scenario 8 — everything, after a cold reload ─────────────────────────────

test('future, unknown, happened, did not happen and let go each come back from disk as themselves', async () => {
  const h = hearth();
  const ahead = plan(h, { title: 'Brunch on Saturday', participantIds: [CARLY], startDate: at(2, 11) });
  const unknown = plan(h, { title: 'Coffee on Tuesday', participantIds: [CARLY], startDate: at(-2, 10) });
  const happened = plan(h, { title: 'Dinner on Monday', participantIds: [CARLY], startDate: at(-3, 18) });
  const missed = plan(h, { title: 'Lunch on Sunday', participantIds: [CARLY], startDate: at(-4, 12) });
  const letGo = plan(h, { title: 'Gig on Friday', participantIds: [CARLY], startDate: at(1, 20) });
  await h.commands.mark_occurrence_happened(happened.id);
  await h.commands.mark_occurrence_did_not_happen(missed.id);
  await h.commands.cancel_occurrence(letGo.id, { externalAction: 'leave' });

  const reopened = h.reopen();
  const outcome = id => Occurrences.settledOutcome(reopened.find(id));
  assert.equal(outcome(ahead.id), null);
  assert.equal(outcome(unknown.id), null);
  assert.equal(outcome(happened.id), 'happened');
  assert.equal(outcome(missed.id), 'did_not_happen');
  assert.equal(outcome(letGo.id), 'cancelled');
  assert.deepEqual(reopened.awaitingOutcome().map(one => one.id), [unknown.id], 'only the unanswered one is asked again');

  const words = new Map(History.composePersonHistory({ personId: CARLY, occurrences: reopened.all(), now: h.clock })
    .entries.map(entry => [entry.title, entryStatus(entry)]));
  assert.deepEqual(Object.fromEntries(words), {
    'Brunch on Saturday': 'Coming up',
    'Coffee on Tuesday': 'Went by',
    'Dinner on Monday': 'Happened',
    'Lunch on Sunday': 'Didn’t happen',
    'Gig on Friday': 'Let rest'
  });
  assert.deepEqual(reopened.interactions(CARLY).map(one => one.id), [happened.id]);
});

// ── The person's page ────────────────────────────────────────────────────────

test('a dinner that happened is on the page once — in shared history, not again as an interaction', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-1, 9) }).occurrence;
  await h.commands.mark_occurrence_happened(dinner.id);

  // The retrieval that answers "when did we last connect" sees both, and must keep seeing both.
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [call.id, dinner.id]);

  const shared = historyFor(h, CARLY).entries.map(entry => entry.occurrenceId);
  const interactionRows = personInteractionsOver(h.occurrences)(CARLY).map(one => one.id);
  assert.deepEqual(shared, [dinner.id], 'the planned evening is in shared history');
  assert.deepEqual(interactionRows, [call.id], 'and the page lists only contact that needed no plan beside it');
  assert.equal(shared.filter(id => interactionRows.includes(id)).length, 0, 'no record is drawn under both headings');
});

test('the page still shows three plan-free contacts when planned evenings are the most recent', () => {
  const h = hearth();
  for (let day = 1; day <= 4; day++) {
    h.occurrences.recordInteraction({ title: `Text ${day}`, participantIds: [CARLY], channel: 'text', occurredAt: at(-10 - day, 9) });
  }
  for (let day = 1; day <= 5; day++) {
    const evening = plan(h, { title: `Evening ${day}`, participantIds: [CARLY], startDate: at(-day, 18) });
    h.occurrences.settleOutcome(evening.id, 'happened');
  }
  assert.deepEqual(personInteractionsOver(h.occurrences)(CARLY).map(one => one.title), ['Text 1', 'Text 2', 'Text 3'],
    'planned evenings do not crowd the plan-free contact out of its own section');
});

// ── Tending ──────────────────────────────────────────────────────────────────

test('Tending asks about a fortnight back, two at a time, under anything current, and never calls it late', () => {
  const h = hearth();
  for (const [title, day] of [['Coffee', -1], ['Dinner', -2], ['Walk', -3], ['Film', -9]]) {
    plan(h, { title, participantIds: [CARLY], startDate: at(day, 18) });
  }
  const stale = plan(h, { title: 'Picnic', participantIds: [MOM], startDate: at(-16, 12) });
  assert.equal(Attention.OUTCOME_WINDOW_DAYS, 14, 'the same fortnight a plan card stays in Tending after its evening');

  const questions = asked(h);
  assert.equal(questions.length, Attention.OUTCOME_QUESTION_LIMIT, 'two at once, never a checklist');
  assert.deepEqual(questions.map(item => item.headline).sort(), ['Coffee with Carly', 'Dinner with Carly'],
    'the freshest evenings are the ones asked about');
  assert.equal(questions.every(item => item.band === Attention.BAND.OPEN), true, 'nothing about it is overdue');
  assert.equal(questions.every(item => item.priority <= Attention.BASE_PRIORITY.occurrence_outcome), true);
  assert.equal(questions.some(item => item.sourceId === stale.id), false, 'past the fortnight, "Went by" is the record');
  assert.equal(h.occurrences.awaitingOutcome().some(one => one.id === stale.id), true,
    'though the store still knows it is unanswered — leaving Tending is not being answered');
  assert.equal(h.occurrences.find(stale.id).lifecycleStatus, 'draft', 'and it was not closed for being old');

  const projection = h.attention();
  assert.equal(projection.brief().items.some(item => item.source === 'occurrence_outcome'), false,
    'a question about last week is not news this morning');
  assert.equal(projection.notifications().some(item => item.source === 'occurrence_outcome'), false,
    'and never a reason to light up a phone');

  const due = Attention.BASE_PRIORITY.commitment + Attention.BAND_PRIORITY[Attention.BAND.TODAY];
  assert.ok(questions[0].priority < due, 'a promise owed today outranks it');
  assert.ok(questions[0].priority < Attention.BASE_PRIORITY.proposal, 'so does an email waiting for an answer');

  // Answering one brings the next.
  h.occurrences.settleOutcome(questions[0].sourceId, 'happened');
  assert.equal(asked(h).length, 2);
  assert.equal(asked(h).some(item => item.headline === 'Walk with Carly'), true);
});

test('an evening nobody is on is held but not asked about', () => {
  const h = hearth();
  const errand = plan(h, { title: 'Dentist', participantIds: [], startDate: at(-1, 9) });
  assert.deepEqual(h.occurrences.awaitingOutcome().map(one => one.id), [errand.id], 'still answerable');
  assert.deepEqual(asked(h), [], 'but the answer would change nobody’s history, so Tending does not spend a place on it');
});

test('Tending does not ask again after an answer, including after a reload', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  assert.equal(asked(h).length, 1);
  await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(asked(h).length, 0);

  const cold = Attention.createAttentionProjection({
    getPeople: () => PEOPLE, getOccurrences: () => h.reopen(), now: h.clock
  });
  assert.equal(cold.surfaced().some(item => item.source === 'occurrence_outcome'), false);
});

// ── A plan Tending holds ─────────────────────────────────────────────────────

test('a plan Tending holds is asked on its own card, and its card’s answer reaches the same record', () => {
  const plans = [
    { id: 'plan-missed', personId: 11, personIds: [CARLY], activity: 'Dinner', what: 'Dinner', whenTimestamp: at(-2, 18), planned: NOW - 9 * DAY, done: false, state: 'confirmed' },
    { id: 'plan-kept', personId: 11, personIds: [CARLY], activity: 'Lunch', what: 'Lunch', whenTimestamp: at(-1, 12), planned: NOW - 9 * DAY, done: false, state: 'confirmed' }
  ];
  const h = hearth({ plans });
  h.bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: h.clock }) });
  const occurrenceOf = id => h.occurrences.find(plans.find(p => p.id === id).occurrenceId);

  assert.deepEqual(h.occurrences.awaitingOutcome(), [], 'its card asks; the store does not ask a second time');
  assert.deepEqual(asked(h, { hasPlanCard: () => true }), []);
  const refused = h.occurrences.settleOutcome(occurrenceOf('plan-missed').id, 'did_not_happen');
  assert.equal(refused.reason, 'owned_by_plan', 'the bridge would overwrite an answer written here from the plan');

  // What the card writes, and what reconciliation then carries to the canonical record.
  Object.assign(plans[0], { outcome: 'did_not_happen', didNotHappenAt: NOW, closedAt: NOW, state: 'completed', done: true });
  Object.assign(plans[1], { outcome: 'happened', happenedAt: NOW, state: 'reflected', done: true });
  const carried = h.bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: h.clock }) });
  assert.equal(carried.changed, 2);

  assert.equal(Occurrences.settledOutcome(occurrenceOf('plan-missed')), 'did_not_happen',
    'the plan’s "it didn’t happen" is the occurrence’s too — not a plan let go');
  assert.equal(occurrenceOf('plan-missed').occurredAt, null);
  assert.equal(Occurrences.settledOutcome(occurrenceOf('plan-kept')), 'happened');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [occurrenceOf('plan-kept').id]);
  assert.equal(h.bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: h.clock }) }).changed, 0,
    'and carrying it again changes nothing');
});

test('a plan joined the older way is still known to own its occurrence, so the store never answers beside it', () => {
  /* An older build could point a plan at an occurrence through `schedule.occurrenceId`
     without the occurrence naming the plan back. The bridge records the join on the
     occurrence's side when it finds one, once, so `legacyPlanId` is the whole of what the
     store needs to know a plan owns this evening. */
  const plans = [];
  const h = hearth({ plans });
  const evening = plan(h, { title: 'Supper', participantIds: [MOM], startDate: at(-2, 19), lifecycleStatus: 'confirmed' });
  plans.push({ id: 'plan-older', personId: 12, personIds: [MOM], activity: 'Supper', what: 'Supper',
    whenTimestamp: at(-2, 19), planned: NOW - 9 * DAY, done: false, state: 'confirmed', schedule: { occurrenceId: evening.id } });
  assert.deepEqual(h.occurrences.awaitingOutcome().map(one => one.id), [evening.id], 'before the join is recorded it looks unowned');

  h.bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: h.clock }) });
  assert.equal(h.occurrences.find(evening.id).legacyPlanId, 'plan-older');
  assert.deepEqual(h.occurrences.awaitingOutcome(), [], 'its card asks, not the store');
  assert.equal(h.occurrences.settleOutcome(evening.id, 'happened').reason, 'owned_by_plan');
  assert.equal(h.occurrences.all().length, 1, 'recorded on the record that exists; nothing new was made for it');

  const settled = bytes(h);
  h.bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: h.clock }) });
  assert.equal(bytes(h), settled, 'and it is written once — the next reconciliation writes nothing');
});

test('an evening that happened and was later let go still reads as having happened', () => {
  /* A contradictory record — contact recorded, then cancelled by some other path. The page
     reads it in the order the domain does, so it cannot say "Let rest" beside an evening that
     "when did we last connect" is counting. */
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  h.occurrences.settleOutcome(dinner.id, 'happened');
  /* Phase 16 closed the path that made this record: `cancel()` now refuses an answered evening,
     because an evening that happened has nothing left to let go of. A record written by an older
     build can still hold both, so the page must still read it in the domain's order. */
  assert.equal(h.occurrences.cancel(dinner.id).reason, 'answered');
  h.occurrences.update(dinner.id, { lifecycleStatus: 'cancelled' });
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(dinner.id)), 'happened');
  assert.equal(h.occurrences.interactions(CARLY).length, 1);
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Happened', 'the page and the retrieval agree');
});

test('a model reading one plan can tell "didn’t happen" from "let go", and see whether it happened', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = (name, args) => kernel.tools.execute({ name, arguments: args, contextRevision: kernel.context.getRevision() }, { sessionId: 'outcome-read' });
  const made = await call('propose_occurrence', {
    title: 'Lunch with Kelly', start_at: new Date(Date.now() - DAY).toISOString(), duration_minutes: 60, person_ids: ['4']
  });
  const id = made.value.value.occurrenceId;
  await world.evaluate(`HearthCalendarStack.commands.mark_occurrence_did_not_happen(${JSON.stringify(id)})`);
  const read = await call('get_occurrence', { occurrence_id: id });
  assert.equal(read.ok, true, JSON.stringify(read));
  assert.equal(read.value.occurrence.lifecycleStatus, 'cancelled');
  assert.equal(read.value.occurrence.outcome, 'did_not_happen', 'not "the user let it go"');
  assert.equal(read.value.occurrence.occurredAt, null, 'and no contact is claimed');
});

test('an outcome is only ever the word for a cancelled plan that did not occur', () => {
  const kept = Occurrences.normalizeOccurrence({ id: 'o', startDate: NOW, occurredAt: NOW, lifecycleStatus: 'completed', outcome: 'did_not_happen' });
  assert.equal(kept.outcome, null, 'a plan that happened cannot also be one that did not');
  const standing = Occurrences.normalizeOccurrence({ id: 'o', startDate: NOW, lifecycleStatus: 'confirmed', outcome: 'did_not_happen' });
  assert.equal(standing.outcome, null, 'nor can one still standing');
  const invented = Occurrences.normalizeOccurrence({ id: 'o', startDate: NOW, lifecycleStatus: 'cancelled', outcome: 'maybe' });
  assert.equal(invented.outcome, null, 'and nothing else is a value it can hold');
  const said = Occurrences.normalizeOccurrence({ id: 'o', startDate: NOW, lifecycleStatus: 'cancelled', outcome: 'did_not_happen' });
  assert.equal(said.outcome, 'did_not_happen');
  assert.equal(Occurrences.normalizeOccurrence({ id: 'o', startDate: NOW }).outcome, null, 'and a record from before the field reads as unanswered');
});

// ── Rescheduling ─────────────────────────────────────────────────────────────

test('moving an evening that went by makes it ahead again, and is never read as "didn’t happen"', async () => {
  const h = hearth();
  const dinner = plan(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-1, 18) });
  assert.equal(asked(h).length, 1);

  const moved = await h.commands.propose_occurrence_change(dinner.id, { startDate: at(3, 18), endDate: at(3, 20) });
  assert.equal(moved.ok, true);
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(dinner.id)), null, 'moving it answers nothing about it');
  assert.deepEqual(asked(h), [], 'and it is not asked about until its new time has gone by');
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Coming up');
});

// ── Scenario 6 — what conversation can and cannot settle ────────────────────

test('a conversation reporting the evening does not settle a plan it cannot name', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = (name, args) => kernel.tools.execute({ name, arguments: args, contextRevision: kernel.context.getRevision() }, { sessionId: 'outcome' });

  const proposed = await call('propose_occurrence', {
    title: 'Dinner with Ryan', start_at: new Date(Date.now() - 2 * DAY).toISOString(), duration_minutes: 90, person_ids: ['3']
  });
  const occurrenceId = proposed.value.value.occurrenceId;
  assert.ok(occurrenceId, JSON.stringify(proposed));
  const awaiting = () => JSON.parse(world.evaluate('JSON.stringify(HearthCalendarStack.occurrences.awaitingOutcome().map(o => o.id))'));
  assert.deepEqual(awaiting(), [occurrenceId]);

  // "Dinner with Ryan was great." The one typed path a sentence like that reaches.
  const reported = await call('record_interaction', {
    mutation_id: 'outcome-1', person_refs: ['Ryan'], channel: 'in_person', title: 'Dinner with Ryan'
  });
  assert.equal(reported.ok, true, JSON.stringify(reported));
  assert.deepEqual(awaiting(), [occurrenceId],
    'no identifier linked the two, so Hearth did not guess that this contact was that dinner');
  assert.equal(world.interactionsFor('3').length, 1, 'the reported contact is kept as its own record');

  // And there is no argument or tool through which a model could claim the link today.
  const tools = kernel.tools.listTools();
  const names = tools.map(tool => tool.name);
  assert.equal(names.includes('mark_occurrence_happened') || names.includes('mark_occurrence_did_not_happen'), false,
    'settling a plan is not yet a model-layer capability');
  const recordSchema = tools.find(tool => tool.name === 'record_interaction').inputSchema;
  assert.equal(Object.keys(recordSchema.properties).some(key => /occurrence/.test(key)), false,
    'record_interaction links only to commitments; an occurrence link would have to be built, not assumed');
  const smuggled = await call('record_interaction', {
    mutation_id: 'outcome-2', person_refs: ['Ryan'], title: 'Dinner with Ryan', occurrence_id: occurrenceId
  });
  assert.equal(smuggled.ok, false, 'an argument the schema does not have is refused, not quietly honoured');
  assert.deepEqual(awaiting(), [occurrenceId]);
});

// ── The surface is wired to all of it ────────────────────────────────────────

test('the Tending row asks about one plan by id, in the existing row shape, and says what it names', () => {
  const row = functionSource('outcomeRowMarkup');
  assert.match(row, /class="tending-commitment tending-attention tending-asking"/);
  assert.match(row, /data-outcome-answer="happened" data-occurrence-id="\$\{id\}"/);
  assert.match(row, /data-outcome-answer="did_not_happen" data-occurrence-id="\$\{id\}"/);
  assert.match(row, />It happened</);
  assert.match(row, />It didn’t happen</);
  assert.match(row, /tc-open tc-quiet/, 'the second answer is the quieter one, as it is everywhere on Tending');
  assert.match(row, /did it happen\?/);
  assert.match(row, /aria-label="\$\{esc\(`It happened: \$\{what\}`\)\}"/, 'each answer names the plan and its day to a screen reader');
});

test('both answers go through the command layer, and only "it happened" moves the outreach clock', () => {
  const answer = functionSource('answerOccurrenceOutcome');
  assert.match(answer, /calendarCommands\(\)/);
  assert.match(answer, /mark_occurrence_happened\(occurrenceId\)/);
  assert.match(answer, /mark_occurrence_did_not_happen\(occurrenceId\)/);
  assert.match(answer, /receipt\.ok&&receipt\.changed&&receipt\.outcome==='happened'/,
    'contact moves the clock once, on the answer that recorded it — never on a repeat or a refusal');
  /* Phase 16: this asserted `tend(person)`, which set the clock to the moment of the tap — so a
     dinner confirmed a week late read as contact today, and nothing recorded which move the
     answer made, so a correction could not take it back. The clock now moves to the evening,
     through the one helper that records the move (see the outreach-clock stories below). */
  assert.match(answer, /applyOutcomeToOutreachClock\(receipt\)/);
  assert.doesNotMatch(answer, /tend\(/);
  assert.doesNotMatch(answer, /HearthCalendarStack\.occurrences|settleOutcome|markOccurred|recordInteraction|HearthMemories/,
    'nothing is written around the command layer, and no memory is assumed');

  const click = APP.slice(APP.indexOf("const outcomeAnswer=event.target.closest('[data-outcome-answer]')"));
  assert.match(click.slice(0, 600), /button\.disabled=true/, 'a double tap is one answer before it ever reaches the store');
  assert.match(answer, /try\{[\s\S]*mark_occurrence_did_not_happen[\s\S]*\}catch\(error\)\{ receipt=\{ok:false/,
    'a command that fails still ends in a redrawn row and a sentence, never answers left disabled');
});

test('the plan card’s answers reach the canonical occurrence at once, not at the next launch', () => {
  assert.match(functionSource('carryPlanOutcome'), /hearthReconcilePlans\('plan-outcome'\)/);
  assert.match(functionSource('didNotHappen'), /carryPlanOutcome\(\);/);
  assert.match(functionSource('happened'), /carryPlanOutcome\(\);/);
});

test('Tending asks for exactly as long as a plan card would, from the one number that decides it', () => {
  const attention = functionSource('hearthAttention');
  assert.match(attention, /outcomeWindowDays:\s*typeof PLAN_FADE_DAYS==='number' \? PLAN_FADE_DAYS : undefined/);
  assert.match(APP, /const PLAN_FADE_DAYS = 14;/, 'and it is the same fortnight the model defaults to');
  const h = hearth();
  plan(h, { title: 'Film', participantIds: [CARLY], startDate: at(-5, 18) });
  const narrow = Attention.createAttentionProjection({ getPeople: () => PEOPLE, getOccurrences: () => h.occurrences, now: h.clock, outcomeWindowDays: 3 });
  assert.equal(narrow.surfaced().some(item => item.source === 'occurrence_outcome'), false, 'the injected window is the one honoured');
});

test('the new answers leave Hearth for nowhere, so neither asks for confirmation', () => {
  assert.equal(Commands.EXTERNAL.includes('mark_occurrence_happened'), false);
  assert.equal(Commands.EXTERNAL.includes('mark_occurrence_did_not_happen'), false);
});
