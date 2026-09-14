/* Once the user has said how a plan went, that answer is theirs — and a calendar cannot take it.

   Phase 15 made "scheduled" and "happened" two different facts. It left them tied together at
   one place: the calendar link. An evening the user said happened, whose event they later
   tidied out of Apple Calendar, vanished from their history, and "when did I last see Carly"
   went backwards. An evening they said fell through, whose event they dragged to next week,
   became next week's plan while still reading "Didn't happen". And an answer, once given,
   could never be changed — beside two small buttons that are easy to mis-tap.

   These stories hold the rules that replaced that, over the real stores, the real sync
   coordinator, the real command layer and the real plan bridge, with a calendar that records
   what reached it and a clock that moves only when a story moves it:

   - **The calendar owns when a plan is meant to be; Hearth owns what became of it.** Once
     answered, a moved or deleted event lets go of the link and leaves the record alone. A
     plan nobody has answered for follows its calendar exactly as it always did.
   - **An answered plan's time is history.** Nothing — a drag, the agent, a confirm — moves it.
     A new evening is a new plan.
   - **`occurredAt` is when the evening was held**, never when somebody tapped. Only a plan that
     never had a time falls back to the moment it was answered.
   - **An answer can be changed, on purpose, and only on purpose.** One record, one answer, the
     latest; every consequence follows it, and a correction twice is one correction. */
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
const Mutation = require('../js/agent/life-context-mutation.js');
const LifeContext = require('../js/domain/life-context.js');

const APP = readFileSync('js/app.js', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');
const CALENDAR = readFileSync('js/calendar/calendar-surface.js', 'utf8');

const HOUR = 3600000;
const DAY = 24 * HOUR;
/* A Thursday evening, local. */
const NOW = new Date(2026, 8, 10, 20, 0, 0).getTime();
const at = (daysFromNow, hour, minute = 0) => {
  const d = new Date(NOW + daysFromNow * DAY);
  d.setHours(hour, minute, 0, 0);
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

/* Apple Calendar, as far as Hearth can see it: calendars, events by id, and every call that
   reached it. `deleteInCalendar` and `moveInCalendar` are the user acting in Apple Calendar
   itself. `takeAway` is a calendar leaving the device — an account signed out, a subscription
   switched off — which EventKit reports by leaving its events out of every read, not by failing
   one; `bringBack` is it returning with its events intact. */
function calendar() {
  let nextId = 1, modified = 1000;
  const events = new Map();
  const calendars = ['CAL-1', 'CAL-2'];
  const away = new Set();
  const present = event => !away.has(event.calendarId);
  return {
    calls: [],
    failListing: false,
    listCalendars() {
      if (this.failListing) return Promise.reject(new Error('calendar database unavailable'));
      return Promise.resolve({ result: calendars.filter(id => !away.has(id)).map(id => ({ id, title: id })) });
    },
    listEventsInRange({ from, to }) {
      return Promise.resolve({ result: [...events.values()].filter(e => present(e) && e.startDate < to && e.endDate > from) });
    },
    createEvent(payload) {
      this.calls.push('create');
      const id = `EK-${nextId++}`;
      events.set(id, { id, lastModifiedDate: modified += 10, isAllDay: false, ...payload, calendarId: payload.calendarId || 'CAL-1' });
      return Promise.resolve({ id });
    },
    modifyEvent(payload) {
      this.calls.push('modify');
      const existing = events.get(payload.id);
      if (!existing || !present(existing)) return Promise.reject(new Error('not found'));
      events.set(payload.id, { ...existing, ...payload, lastModifiedDate: modified += 10 });
      return Promise.resolve({});
    },
    deleteEvent(payload) {
      this.calls.push('delete');
      events.delete(payload.id);
      return Promise.resolve({});
    },
    deleteInCalendar: id => events.delete(id),
    moveInCalendar(id, startDate, endDate = startDate + 2 * HOUR) {
      events.set(id, { ...events.get(id), startDate, endDate, lastModifiedDate: modified += 100 });
    },
    moveToCalendar(id, calendarId) {
      events.set(id, { ...events.get(id), calendarId, lastModifiedDate: modified += 100 });
    },
    takeAway: calendarId => away.add(calendarId),
    bringBack: calendarId => away.delete(calendarId),
    get: id => events.get(id) || null,
    size: () => events.size
  };
}

/* One Hearth, wired as the running app wires it, over one storage and one clock. */
function hearth({ now = NOW, plans = [] } = {}) {
  let clock = now;
  const storage = memoryStorage();
  const plugin = calendar();
  const occurrences = Occurrences.createOccurrenceStore({ storage, now: () => clock });
  const links = Links.createCalendarLinkStore({ storage, now: () => clock });
  const events = EventRepository.createCalendarEventRepository({ getPlugin: () => plugin });
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events, now: () => clock,
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occurrences.OCCURRENCE_STATUS
  });
  const bridge = PlanBridge.createPlanBridge({
    occurrences, links, plans: () => plans, persistPlans: () => true,
    lifecycleOf: Occurrences.planLifecycle, now: () => clock
  });
  const asked = [];
  const commands = Commands.createHearthCommandService({
    occurrences, links, sync, now: () => clock,
    confirm: async prompt => { asked.push(prompt.summary); return true; },
    onChanged: id => bridge.projectToPlan(id)
  });
  const reconcile = () => bridge.reconcile({ fromPlan: p => Occurrences.occurrenceFromPlan(p, { now: () => clock }) });
  return {
    storage, plugin, occurrences, links, sync, bridge, commands, plans, asked, reconcile,
    clock: () => clock,
    advance: ms => { clock += ms; },
    reopen: () => Occurrences.createOccurrenceStore({ storage, now: () => clock })
  };
}

const bytes = h => JSON.stringify([...h.storage.map.entries()].filter(([key]) => key === Occurrences.STORAGE_KEY));

/* A plan on the calendar: made, confirmed, and written to Apple Calendar as the user reviewed it. */
async function onCalendar(h, input) {
  const made = h.occurrences.create({ lifecycleStatus: 'draft', ...input });
  assert.equal(made.ok, true, JSON.stringify(made));
  const committed = await h.commands.commit_occurrence(made.occurrence.id);
  assert.equal(committed.externalWritten, true, committed.message);
  return made.occurrence;
}
const eventOf = (h, id) => h.links.forOccurrence(id)?.externalEventIdentifier || null;
const outcome = (h, id) => Occurrences.settledOutcome(h.occurrences.find(id));
const questions = h => Attention.createAttentionProjection({
  getPeople: () => PEOPLE, getOccurrences: () => h.occurrences, now: h.clock
}).surfaced().filter(item => item.source === 'occurrence_outcome');
const historyOf = (h, personId, plans = h.plans) =>
  History.composePersonHistory({ personId, occurrences: h.occurrences.all(), plans, now: h.clock });
const quietest = (h, personId) => [...(PeopleQuery.createPeopleQuery({ people: PEOPLE, occurrences: h.occurrences.all(), now: h.clock })
  .query({ sort: PeopleQuery.SORT.LEAST_RECENT_CONTACT }).people || [])].find(one => String(one.personId) === personId);

/* The page's own words and the page's own clock rules, run rather than read. */
function functionSource(name, source = APP) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js`);
  let depth = 0;
  for (let cursor = source.indexOf('{', start); cursor < source.length; cursor++) {
    if (source[cursor] === '{') depth++;
    else if (source[cursor] === '}' && --depth === 0) return source.slice(start, cursor + 1);
  }
  assert.fail(`${name} has no closing brace`);
}
const entryStatus = new Function(`
  const planById = () => null;
  const historyStatus = () => 'In Tending';
  ${functionSource('entryStatus')}
  return entryStatus;
`)();
const entryDate = new Function(`${functionSource('entryDate')} return entryDate;`)();
const statusOf = (h, personId, title) => {
  const entry = historyOf(h, personId).entries.find(one => one.title === title);
  assert.ok(entry, `${title} is not on the page`);
  return entryStatus(entry);
};
const limit = APP.match(/const OUTREACH_ANSWER_LIMIT=(\d+);/);
assert.ok(limit, 'the outreach clock keeps a bounded record of the moves answers made');
const clockOver = store => new Function('window', `
  const OUTREACH_ANSWER_LIMIT=${limit[1]};
  ${functionSource('moveOutreachClockForOutcome')}
  ${functionSource('restoreOutreachClockForOutcome')}
  ${functionSource('answeredContactBefore')}
  return { move: moveOutreachClockForOutcome, restore: (person, id, stillHappened) =>
    restoreOutreachClockForOutcome(person, id, stillHappened, answeredContactBefore) };
`)({ HearthCalendarStack: { occurrences: store } });
const clock = clockOver({ forPerson: () => [] });

// ── Scenario 1 — an unanswered plan still follows its calendar ───────────────

test('an unanswered plan deleted in Apple Calendar is let go exactly as before', async () => {
  const h = hearth();
  const ahead = await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  const wentBy = await onCalendar(h, { title: 'Walk', participantIds: [CARLY], startDate: at(-1, 9) });
  assert.equal(outcome(h, wentBy.id), null, 'went by, and nobody has said');

  h.plugin.deleteInCalendar(eventOf(h, ahead.id));
  h.plugin.deleteInCalendar(eventOf(h, wentBy.id));
  const pulled = await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });

  assert.equal(pulled.deleted, 2, 'the 2026-08-05 rule, unchanged: a deletion there is a deletion here');
  assert.equal(pulled.detached, 0);
  assert.equal(h.occurrences.find(ahead.id), null);
  assert.equal(h.occurrences.find(wentBy.id), null, 'a plan that went by unanswered is still a plan, and goes with its event');
});

test('an unanswered plan moved in Apple Calendar still moves in Hearth', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-1, 18) });
  h.plugin.moveInCalendar(eventOf(h, dinner.id), at(4, 19));
  const pulled = await h.sync.pullOccurrence(dinner.id);
  assert.equal(pulled.changed, true);
  assert.equal(h.occurrences.find(dinner.id).startDate, at(4, 19), 'the calendar owns when a plan is meant to be');
  assert.equal(h.links.forOccurrence(dinner.id).syncStatus, 'synced', 'and the two go on following each other');
});

// ── Scenario 2 — happened, then the event is deleted ─────────────────────────

test('an evening that happened survives its calendar event being deleted', async () => {
  const h = hearth();
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-5, 9) }).occurrence;
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const before = h.occurrences.find(dinner.id);
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id);

  const eventId = eventOf(h, dinner.id);
  h.plugin.deleteInCalendar(eventId);
  const pulled = await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });

  assert.equal(pulled.deleted, 0, 'nothing in Hearth was deleted');
  assert.equal(pulled.detached, 1, 'the link was let go instead');
  assert.deepEqual(h.occurrences.find(dinner.id), before, 'the record is exactly as it was — not even updatedAt moved');
  assert.equal(h.links.forOccurrence(dinner.id).externalEventIdentifier, null);
  assert.equal(h.links.forOccurrence(dinner.id).syncStatus, 'unlinked');

  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id, '"when did I last see Carly" did not go backwards');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [dinner.id, call.id], 'and nothing else about her moved');
  assert.equal(quietest(h, CARLY)?.lastInteractionAt, at(-2, 18), '"who haven’t I seen" reads the same');
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Happened');
  assert.equal(historyOf(h, CARLY).entries.length, 1, 'one evening, one row');
  assert.deepEqual(questions(h), [], 'and it is not asked about again');

  const again = await h.sync.pullOccurrence(dinner.id);
  assert.equal(again.reason, 'unlinked', 'a later sweep has nothing left to follow');
  assert.ok(h.occurrences.find(dinner.id));
});

// ── Scenario 3 — didn't happen, then the event is deleted ────────────────────

test('an evening that did not happen stays that way when its event is deleted', async () => {
  const h = hearth();
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-3, 12) });
  const receipt = await h.commands.mark_occurrence_did_not_happen(lunch.id);
  assert.match(receipt.message, /calendar is unchanged/i);
  assert.ok(h.plugin.get(eventOf(h, lunch.id)), 'the event is still on the calendar after the answer');

  h.plugin.deleteInCalendar(eventOf(h, lunch.id));
  const pulled = await h.sync.pullOccurrence(lunch.id);
  assert.equal(pulled.detached, true);
  assert.equal(pulled.deleted, false);

  assert.equal(outcome(h, lunch.id), 'did_not_happen');
  assert.equal(h.occurrences.find(lunch.id).outcome, 'did_not_happen', 'not quietly turned into a plan that was let go');
  assert.deepEqual(h.occurrences.interactions(MOM), [], 'and no meeting was invented for it');
  assert.equal(statusOf(h, MOM, 'Lunch'), 'Didn’t happen');
  assert.deepEqual(questions(h), []);
});

// ── Scenario 4 — happened, then the event is moved ───────────────────────────

test('moving the event of an evening that happened does not move the evening', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const before = h.occurrences.find(dinner.id);

  // Dragged to next week in Apple Calendar — perhaps to do it again. Hearth does not guess.
  const eventId = eventOf(h, dinner.id);
  h.plugin.moveInCalendar(eventId, at(6, 18));
  const pulled = await h.sync.pullOccurrence(dinner.id);
  assert.equal(pulled.detached, true);
  assert.equal(pulled.reason, 'movedExternally');

  assert.deepEqual(h.occurrences.find(dinner.id), before, 'the evening keeps the day it was held');
  assert.equal(h.occurrences.find(dinner.id).occurredAt, at(-2, 18));
  assert.equal(h.occurrences.scheduled({ from: NOW, to: at(14, 0) }).some(one => one.id === dinner.id), false,
    'it is not coming up');
  assert.equal(historyOf(h, CARLY).entries[0].tense, 'past');
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Happened');
  assert.equal(h.plugin.get(eventId).startDate, at(6, 18), 'and the event stays where the user put it — it is theirs now');
  assert.equal(h.occurrences.all().length, 1, 'no second plan was made from the moved event');
  assert.equal(h.links.byExternalId(eventId), null, 'nor is it still tied to the evening');
});

test('an event moved a long way — past where Hearth first looks — is still a move, and still detaches', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  h.plugin.moveInCalendar(eventOf(h, dinner.id), at(200, 18));
  const pulled = await h.sync.pullOccurrence(dinner.id);
  assert.equal(pulled.detached, true, 'found by the year-wide sweep, and treated like any other move');
  assert.equal(h.occurrences.find(dinner.id).startDate, at(-2, 18));
});

// ── Scenario 5 — didn't happen, then the event is moved ──────────────────────

test('moving the event of an evening that did not happen does not make it a plan again', async () => {
  const h = hearth();
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-1, 12) });
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  h.plugin.moveInCalendar(eventOf(h, lunch.id), at(7, 12));
  await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });

  const record = h.occurrences.find(lunch.id);
  assert.equal(record.startDate, at(-1, 12), 'it keeps the day it was meant for');
  assert.equal(record.outcome, 'did_not_happen');
  assert.equal(h.occurrences.scheduled({ from: NOW, to: at(14, 0) }).length, 0, 'it is not an upcoming plan');
  const entry = historyOf(h, MOM).entries[0];
  assert.equal(entry.tense, 'past', 'Phase 15 gave it next week’s date here, while it still read "Didn’t happen"');
  assert.equal(statusOf(h, MOM, 'Lunch'), 'Didn’t happen');
  assert.equal(h.links.forOccurrence(lunch.id).syncStatus, 'unlinked');
});

// ── Hearth's own edits cannot rewrite an answered evening either ─────────────

test('no Hearth path moves an answered evening, and each says what to do instead', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [CARLY], startDate: at(-1, 12) });
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  const settled = bytes(h);
  const callsBefore = h.plugin.calls.length;
  h.asked.length = 0;

  // A drag on Plan's day goes through the sync coordinator.
  const dragged = await h.sync.pushUpdate(dinner.id, { startDate: at(5, 18), endDate: at(5, 20) });
  assert.equal(dragged.ok, false);
  assert.equal(dragged.reason, 'answered');
  // The agent: "make it Sunday", with and without a calendar event in reach.
  const moved = await h.commands.update_calendar_event(dinner.id, { startDate: at(3, 18), endDate: at(3, 20) });
  assert.equal(moved.reason, 'answered');
  assert.match(moved.message, /You told Hearth how this one went/);
  assert.match(moved.message, /Nothing was changed/);
  const proposed = await h.commands.propose_occurrence_change(lunch.id, { startDate: at(3, 12), endDate: at(3, 13) });
  assert.equal(proposed.reason, 'answered');
  // Confirming it again would put an evening that fell through back on the week.
  const recommitted = await h.commands.commit_occurrence(lunch.id);
  assert.equal(recommitted.reason, 'answered');
  // And letting go of something that already happened is not a thing to do.
  const letGo = await h.commands.cancel_occurrence(dinner.id, { externalAction: 'leave' });
  assert.equal(letGo.reason, 'answered');

  assert.deepEqual(h.asked, [], 'nobody was asked to approve a change that cannot happen');
  assert.equal(h.plugin.calls.length, callsBefore, 'nothing reached the calendar');
  assert.equal(bytes(h), settled, 'and nothing in Hearth was written');

  // What stays editable: what it was called, and where.
  const renamed = await h.commands.propose_occurrence_change(dinner.id, { title: 'Dinner at Sol', location: 'Sol' });
  assert.equal(renamed.ok, true, 'a title and a place are not its time');
  assert.equal(h.occurrences.find(dinner.id).startDate, at(-2, 18));
  const unchangedTime = await h.sync.pushUpdate(dinner.id, { startDate: at(-2, 18) });
  assert.equal(unchangedTime.ok, true, 'restating the time it already has is not a move');
});

test('deleting an answered evening’s event from Hearth takes the event and leaves the evening', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const eventId = eventOf(h, dinner.id);

  const receipt = await h.commands.cancel_occurrence(dinner.id, { externalAction: 'delete' });
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(receipt.externalWritten, true);
  assert.match(h.asked.at(-1), /It stays in your shared history/, 'the question says only the event goes');
  assert.match(receipt.message, /It stays in your shared history/);
  assert.equal(h.plugin.get(eventId), null, 'the event is gone from the calendar');
  assert.equal(h.occurrences.find(dinner.id).lifecycleStatus, 'completed', 'the evening is not "let go"');
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id);

  // The calendar sheet's own delete reaches the coordinator directly, with the same result.
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [CARLY], startDate: at(-1, 12) });
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  const fromSheet = await h.sync.cancelOccurrence(lunch.id, { externalAction: 'delete' });
  assert.deepEqual([fromSheet.ok, fromSheet.externalAction, fromSheet.answered], [true, 'delete', true]);
  assert.equal(h.occurrences.find(lunch.id).outcome, 'did_not_happen');
  assert.equal(h.occurrences.find(lunch.id).startDate, at(-1, 12));
});

// ── occurredAt is when the evening was held ──────────────────────────────────

test('an evening confirmed later the same night happened at dinner, not at the tap', async () => {
  const h = hearth({ now: at(0, 21) });
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(0, 18), endDate: at(0, 20), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(h.occurrences.find(dinner.id).occurredAt, at(0, 18));
  assert.equal(entryDate(historyOf(h, CARLY).entries[0]), new Date(at(0, 18)).toLocaleString(undefined,
    { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }), 'and the page says six');
});

test('Wednesday’s dinner confirmed on Thursday morning happened on Wednesday', async () => {
  const h = hearth({ now: at(0, 9) });
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-1, 18), endDate: at(-1, 20), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(h.occurrences.find(dinner.id).occurredAt, at(-1, 18), 'not Thursday at nine');
  assert.equal(h.occurrences.lastInteraction(CARLY).occurredAt, at(-1, 18));
  assert.equal(quietest(h, CARLY).lastInteractionAt, at(-1, 18));
});

test('a plan card’s "it happened" is dated when the plan was held, like every other answer', () => {
  /* The two paths used to disagree: the Tending question dated an evening at its start, the plan
     card at the moment of the tap. One rule now — and the tap is still kept, on the plan. */
  const plans = [
    { id: 'plan-lunch', personId: 11, personIds: [CARLY], activity: 'Lunch', what: 'Lunch', whenTimestamp: at(-1, 12), planned: NOW - 9 * DAY, done: false, state: 'confirmed' }
  ];
  const h = hearth({ plans, now: at(0, 9) });
  h.reconcile();
  Object.assign(plans[0], { outcome: 'happened', happenedAt: h.clock(), state: 'reflected', done: true });
  h.reconcile();
  const record = h.occurrences.find(plans[0].occurrenceId);
  assert.equal(record.occurredAt, at(-1, 12), 'lunch, yesterday');
  assert.equal(plans[0].happenedAt, at(0, 9), 'and when the card was answered is the plan’s own record of it');
});

test('a plan card that never had a time keeps the one honest time Hearth has, and invents none', async () => {
  const plans = [
    { id: 'plan-undated', personId: 11, personIds: [CARLY], activity: 'Coffee', what: 'Coffee', when: 'sometime', planned: NOW - 9 * DAY, done: false, state: 'awaiting_response' }
  ];
  const h = hearth({ plans });
  h.reconcile();
  Object.assign(plans[0], { outcome: 'happened', happenedAt: NOW - HOUR, state: 'reflected', done: true });
  h.reconcile();
  assert.equal(h.occurrences.find(plans[0].occurrenceId).occurredAt, NOW - HOUR, 'the moment it was answered, because there is nothing else');

  // A plan-free evening with no time is never answered at all, so no time is made up for it.
  const vague = h.occurrences.create({ title: 'Catch up', participantIds: [MOM], lifecycleStatus: 'draft' }).occurrence;
  assert.equal((await h.commands.mark_occurrence_happened(vague.id)).reason, 'not_scheduled');
  assert.equal((await h.commands.correct_occurrence_outcome(vague.id, 'happened')).reason, 'not_scheduled');
  assert.equal(h.occurrences.find(vague.id).occurredAt, null);
});

test('an all-day plan happened on its day, and the page says a day rather than an hour', async () => {
  const h = hearth({ now: at(0, 9) });
  const moving = h.occurrences.create({ title: 'Moving day', participantIds: [MOM], startDate: at(-1, 0), allDay: true, lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(moving.id);
  const record = h.occurrences.find(moving.id);
  assert.equal(record.occurredAt, at(-1, 0), 'the start of its day — the record carries allDay, so this is a date');
  const entry = historyOf(h, MOM).entries[0];
  assert.equal(entry.allDay, true);
  const said = entryDate(entry);
  assert.equal(said, new Date(at(-1, 0)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }));
  assert.doesNotMatch(said, /12:00|AM|PM/, 'no hour was invented for it');
});

// ── Scenarios 6–8 — correcting an answer ─────────────────────────────────────

test('"it happened" corrected to "it didn’t" takes away the contact it made, and only that', async () => {
  const h = hearth();
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-6, 9) }).occurrence;
  const momDinner = h.occurrences.create({ title: 'Dinner', participantIds: [MOM], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(momDinner.id);
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(dinner.id);
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id);
  const count = h.occurrences.all().length;

  const receipt = await h.commands.correct_occurrence_outcome(dinner.id, 'did_not_happen');
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(receipt.changed, true);
  assert.equal(receipt.previous, 'happened', 'the surface is told what it was, so it can put back what it moved');
  assert.equal(receipt.message, 'Now marked as didn’t happen.');

  const record = h.occurrences.find(dinner.id);
  assert.deepEqual([record.lifecycleStatus, record.occurredAt, record.outcome, record.channel], ['cancelled', null, 'did_not_happen', null]);
  assert.equal(record.startDate, at(-2, 18), 'still the evening it was planned for');
  assert.equal(h.occurrences.all().length, count, 'one record, changed in place — nothing added, nothing removed');

  assert.equal(h.occurrences.lastInteraction(CARLY).id, call.id, '"when did I last see Carly" goes back to the call');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [call.id]);
  assert.equal(quietest(h, CARLY).lastInteractionAt, at(-6, 9));
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Didn’t happen');
  assert.equal(h.occurrences.lastInteraction(MOM).id, momDinner.id, 'Mom’s dinner the same evening is untouched');
  assert.equal(outcome(h, momDinner.id), 'happened');
  assert.deepEqual(questions(h), [], 'and a corrected answer is still an answer — nothing is asked again');

  const reopened = h.reopen();
  assert.equal(Occurrences.settledOutcome(reopened.find(dinner.id)), 'did_not_happen', 'and it comes back from disk that way');
  assert.equal(reopened.lastInteraction(CARLY).id, call.id);
});

test('"it didn’t happen" corrected to "it did" becomes contact at the hour it was held, once', async () => {
  const h = hearth({ now: at(0, 9) });
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-1, 18), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_did_not_happen(dinner.id);
  h.advance(2 * DAY);   // corrected on Saturday

  const receipt = await h.commands.correct_occurrence_outcome(dinner.id, 'happened');
  assert.equal(receipt.ok, true, receipt.message);
  assert.equal(receipt.previous, 'did_not_happen');
  assert.equal(receipt.message, 'Now kept as time together.');
  const record = h.occurrences.find(dinner.id);
  assert.deepEqual([record.lifecycleStatus, record.occurredAt, record.outcome], ['completed', at(-1, 18), null],
    'the same record "It happened" writes — dated Wednesday, not the Saturday it was corrected');
  assert.equal(h.occurrences.all().length, 1, 'no second record of the evening');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [dinner.id], 'one contact');
  assert.equal(historyOf(h, CARLY).entries.length, 1, 'one row');
  assert.equal(statusOf(h, CARLY, 'Dinner'), 'Happened');
  assert.equal(h.plans.length, 0, 'and no plan row was made for it');
  assert.equal(Occurrences.settledOutcome(h.reopen().find(dinner.id)), 'happened');
});

test('the same correction twice is one correction', async () => {
  const h = hearth();
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.correct_occurrence_outcome(dinner.id, 'did_not_happen');
  const once = bytes(h);
  h.advance(HOUR);
  const again = await h.commands.correct_occurrence_outcome(dinner.id, 'did_not_happen');
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(again.message, 'Hearth already has this. Nothing was changed.');
  assert.equal(bytes(h), once, 'not even updatedAt moved');

  await h.commands.correct_occurrence_outcome(dinner.id, 'happened');
  const back = bytes(h);
  assert.equal((await h.commands.correct_occurrence_outcome(dinner.id, 'happened')).changed, false);
  assert.equal(bytes(h), back);
  assert.equal(h.occurrences.interactions(CARLY).length, 1, 'there and back again is still one contact');
});

test('only an answer can be corrected, and only the one it names', async () => {
  const plans = [];
  const h = hearth({ plans });
  const unknown = h.occurrences.create({ title: 'Coffee', participantIds: [CARLY], startDate: at(-1, 10), lifecycleStatus: 'confirmed' }).occurrence;
  const letGo = h.occurrences.create({ title: 'Picnic', participantIds: [CARLY], startDate: at(-3, 12), lifecycleStatus: 'confirmed' }).occurrence;
  h.occurrences.cancel(letGo.id);
  const before = bytes(h);

  assert.equal((await h.commands.correct_occurrence_outcome(unknown.id, 'happened')).reason, 'not_answered',
    'answering is the question’s job, not a correction');
  assert.equal((await h.commands.correct_occurrence_outcome(letGo.id, 'happened')).reason, 'not_answered',
    'a plan let go was never an answer');
  assert.equal((await h.commands.correct_occurrence_outcome('nope', 'happened')).reason, 'not_found');
  assert.equal((await h.commands.correct_occurrence_outcome(unknown.id, 'maybe')).ok, false);
  assert.equal(bytes(h), before, 'no refusal writes anything');

  // The other button on the question is still not a correction.
  await h.commands.mark_occurrence_happened(unknown.id);
  assert.equal((await h.commands.mark_occurrence_did_not_happen(unknown.id)).reason, 'already_settled');
  assert.equal(outcome(h, unknown.id), 'happened');
});

test('correcting an answer never touches the calendar', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const calls = h.plugin.calls.length;
  h.asked.length = 0;
  await h.commands.correct_occurrence_outcome(dinner.id, 'did_not_happen');
  await h.commands.correct_occurrence_outcome(dinner.id, 'happened');
  assert.equal(h.plugin.calls.length, calls);
  assert.deepEqual(h.asked, [], 'local, like the answer it corrects, so nothing asks');
  assert.equal(Commands.EXTERNAL.includes('correct_occurrence_outcome'), false);
  assert.ok(h.plugin.get(eventOf(h, dinner.id)), 'the event is where it was');
});

test('a correction survives the calendar afterwards, as the first answer did', async () => {
  const h = hearth();
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_did_not_happen(dinner.id);
  await h.commands.correct_occurrence_outcome(dinner.id, 'happened');
  h.plugin.deleteInCalendar(eventOf(h, dinner.id));
  await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });
  assert.equal(outcome(h, dinner.id), 'happened');
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id);
});

// ── The outreach clock ───────────────────────────────────────────────────────

test('"it happened" moves the outreach clock to the evening, never to the tap and never backwards', () => {
  const carly = { id: 11, lastTended: at(-9, 9) };
  const dinner = { id: 'occ-dinner', occurredAt: at(-2, 18) };
  assert.equal(clock.move(carly, dinner), true);
  assert.equal(carly.lastTended, at(-2, 18), 'Wednesday, although it was answered on Thursday');
  assert.deepEqual(carly.lastTendedByOutcome, [{ occurrenceId: 'occ-dinner', set: at(-2, 18), previous: at(-9, 9) }],
    'and the move is recorded beside the clock it moved');

  const mom = { id: 12, lastTended: at(-1, 9) };
  assert.equal(clock.move(mom, { id: 'occ-old', occurredAt: at(-4, 18) }), false, 'an older evening does not undo a newer call');
  assert.equal(mom.lastTended, at(-1, 9));
  assert.equal(mom.lastTendedByOutcome, undefined, 'and a move that did not happen is not recorded');
});

test('a correction puts the clock back exactly — and only where this evening is what moved it', () => {
  const stillHappened = set => id => set.has(id);

  // Nothing else touched the clock: it goes back to where it was.
  const carly = { id: 11, lastTended: at(-9, 9) };
  clock.move(carly, { id: 'occ-dinner', occurredAt: at(-2, 18) });
  assert.equal(clock.restore(carly, 'occ-dinner', stillHappened(new Set())), true);
  assert.equal(carly.lastTended, at(-9, 9));
  assert.equal('lastTendedByOutcome' in carly, false);

  // A person with no clock before gets no clock back.
  const nadia = { id: 13 };
  clock.move(nadia, { id: 'occ-email', occurredAt: at(-2, 18) });
  clock.restore(nadia, 'occ-email', stillHappened(new Set()));
  assert.equal('lastTended' in nadia, false, 'unknown stays unknown');

  // Something real moved the clock since — a call yesterday. It stays.
  const mom = { id: 12, lastTended: at(-9, 9) };
  clock.move(mom, { id: 'occ-lunch', occurredAt: at(-3, 12) });
  mom.lastTended = at(-1, 17);
  assert.equal(clock.restore(mom, 'occ-lunch', stillHappened(new Set())), false);
  assert.equal(mom.lastTended, at(-1, 17));

  // Two evenings: the later one holds the clock, so correcting the earlier moves nothing…
  const two = { id: 11, lastTended: at(-9, 9) };
  clock.move(two, { id: 'occ-a', occurredAt: at(-4, 18) });
  clock.move(two, { id: 'occ-b', occurredAt: at(-2, 18) });
  assert.equal(clock.restore(two, 'occ-a', stillHappened(new Set(['occ-b']))), false);
  assert.equal(two.lastTended, at(-2, 18));
  // …and correcting the later one too drops past both, to the last thing that really set it.
  assert.equal(clock.restore(two, 'occ-b', stillHappened(new Set())), true);
  assert.equal(two.lastTended, at(-9, 9));

  // Correcting only the later one lands on the earlier evening, which still happened.
  const three = { id: 11, lastTended: at(-9, 9) };
  clock.move(three, { id: 'occ-a', occurredAt: at(-4, 18) });
  clock.move(three, { id: 'occ-b', occurredAt: at(-2, 18) });
  clock.restore(three, 'occ-b', stillHappened(new Set(['occ-a'])));
  assert.equal(three.lastTended, at(-4, 18));
});

test('the record of those moves stays small', () => {
  const carly = { id: 11, lastTended: 0 };
  for (let day = 20; day >= 1; day--) clock.move(carly, { id: `occ-${day}`, occurredAt: at(-day, 18) });
  assert.equal(carly.lastTendedByOutcome.length, Number(limit[1]));
  assert.equal(carly.lastTended, at(-1, 18));
});

test('the surface moves the clock through that one rule, on answers and on corrections alike', () => {
  const apply = functionSource('applyOutcomeToOutreachClock');
  assert.match(apply, /receipt\.outcome==='happened'[\s\S]*moveOutreachClockForOutcome/);
  assert.match(apply, /receipt\.previous==='happened'[\s\S]*restoreOutreachClockForOutcome/,
    'only a correction away from "happened" puts anything back');
  assert.match(apply, /HearthCalendarStack\?\.occurrences/, 'and whether an evening still happened is read from its record');
  const correct = functionSource('correctOccurrenceOutcome');
  assert.match(correct, /correct_occurrence_outcome\(occurrenceId,answer\)/);
  assert.match(correct, /applyOutcomeToOutreachClock\(receipt\)/);
  assert.doesNotMatch(correct, /settleOutcome|correctOutcome\(|markOccurred|\.update\(/, 'nothing is written around the command layer');
});

// ── Scenario 17 — an evening accepted from an email ──────────────────────────

test('an evening accepted from an email keeps its answer through the calendar and can be corrected', async () => {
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
  runtime.ingest();
  const accepted = runtime.accept(runtime.pending({ limit: 20 }).find(one => one.kind === 'plan').id);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  const id = accepted.recordId;
  const committed = await h.commands.commit_occurrence(id);
  assert.equal(committed.externalWritten, true, committed.message);

  h.advance(at(0, 20) - h.clock());
  await h.commands.mark_occurrence_happened(id);
  h.plugin.deleteInCalendar(eventOf(h, id));
  await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });
  assert.equal(outcome(h, id), 'happened', 'the same protection, whoever proposed the evening');
  assert.equal(h.occurrences.lastInteraction(NADIA)?.id, id);
  assert.equal(h.occurrences.find(id).occurredAt, at(-2, 18));

  const corrected = await h.commands.correct_occurrence_outcome(id, 'did_not_happen');
  assert.equal(corrected.ok, true, corrected.message);
  assert.equal(h.occurrences.lastInteraction(NADIA), null);
  assert.equal(h.occurrences.find(id).provenance.sourceType, External.SOURCE_TYPE, 'still the email’s record, provenance and all');
  assert.equal(h.plans.length, 0, 'and no PLANS row was manufactured at any step');
  assert.equal(h.occurrences.all().length, 1);
});

// ── Scenario 18 — a plan Tending holds ───────────────────────────────────────

test('a plan card’s answer survives its event being deleted, and the plan is not let go', async () => {
  const plans = [
    { id: 'plan-lunch', personId: 11, personIds: [CARLY], activity: 'Lunch', what: 'Lunch', whenTimestamp: at(-1, 12), planned: NOW - 9 * DAY, done: false, state: 'confirmed' }
  ];
  const h = hearth({ plans });
  h.reconcile();
  const occurrenceId = plans[0].occurrenceId;
  assert.equal((await h.commands.commit_occurrence(occurrenceId)).externalWritten, true);

  // "How'd it go?" on the card — the plan's own answer, carried by the bridge.
  Object.assign(plans[0], { outcome: 'happened', happenedAt: NOW, state: 'reflected', done: true });
  h.reconcile();
  assert.equal(outcome(h, occurrenceId), 'happened');
  assert.equal(h.occurrences.find(occurrenceId).occurredAt, at(-1, 12));

  h.plugin.deleteInCalendar(eventOf(h, occurrenceId));
  const pulled = await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });
  assert.equal(pulled.detached, 1);
  const summary = h.reconcile();
  assert.equal(summary.released, 0, 'before Phase 16 this released the plan as "calendar_deleted"');
  assert.equal(plans[0].state, 'reflected');
  assert.equal(plans[0].occurrenceId, occurrenceId);
  assert.equal(h.occurrences.lastInteraction(CARLY)?.id, occurrenceId);
  assert.equal(historyOf(h, CARLY).entries.length, 1);
  assert.equal(historyOf(h, CARLY).entries[0].planId, 'plan-lunch', 'drawn once, through its plan');

  // Its answer belongs to the card: the correction path does not reach around it.
  assert.equal((await h.commands.correct_occurrence_outcome(occurrenceId, 'did_not_happen')).reason, 'owned_by_plan');
  assert.equal(outcome(h, occurrenceId), 'happened');
});

test('an unanswered plan card whose event is deleted is still released, as before', async () => {
  const plans = [
    { id: 'plan-dinner', personId: 11, personIds: [CARLY], activity: 'Dinner', what: 'Dinner', whenTimestamp: at(3, 18), planned: NOW - DAY, done: false, state: 'confirmed' }
  ];
  const h = hearth({ plans });
  h.reconcile();
  const occurrenceId = plans[0].occurrenceId;
  await h.commands.commit_occurrence(occurrenceId);
  h.plugin.deleteInCalendar(eventOf(h, occurrenceId));
  await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });
  assert.equal(h.occurrences.find(occurrenceId), null);
  assert.equal(h.reconcile().released, 1);
  assert.equal(plans[0].state, 'released');
});

// ── The person's page, all at once ───────────────────────────────────────────

test('one page holds every state without a duplicate or a contradiction, and comes back from disk the same', async () => {
  const h = hearth();
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-8, 9) }).occurrence;
  await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  const make = (title, day, hour) => h.occurrences.create({ title, participantIds: [CARLY], startDate: at(day, hour), lifecycleStatus: 'confirmed' }).occurrence;
  make('Coffee', -1, 10);
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const lunch = make('Lunch', -3, 12);
  const walk = make('Walk', -4, 9);
  const film = make('Film', -5, 20);
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  await h.commands.mark_occurrence_happened(walk.id);
  await h.commands.correct_occurrence_outcome(walk.id, 'did_not_happen');
  await h.commands.mark_occurrence_did_not_happen(film.id);
  await h.commands.correct_occurrence_outcome(film.id, 'happened');
  h.plugin.deleteInCalendar(eventOf(h, dinner.id));
  await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });

  const read = store => {
    const entries = History.composePersonHistory({ personId: CARLY, occurrences: store.all(), now: h.clock }).entries;
    return {
      rows: Object.fromEntries(entries.map(entry => [entry.title, entryStatus(entry)])),
      keys: entries.map(entry => entry.key),
      interactions: store.interactions(CARLY).map(one => one.title),
      last: store.lastInteraction(CARLY).title
    };
  };
  const now = read(h.occurrences);
  assert.deepEqual(now.rows, {
    Brunch: 'Coming up', Coffee: 'Went by', Dinner: 'Happened', Lunch: 'Didn’t happen', Walk: 'Didn’t happen', Film: 'Happened'
  });
  assert.equal(new Set(now.keys).size, now.keys.length, 'no row twice');
  assert.deepEqual(now.interactions, ['Dinner', 'Film', 'Called Carly'], 'contact claimed only for what happened');
  assert.equal(now.last, 'Dinner', 'the deleted event’s evening is still the last time they saw each other');
  assert.deepEqual(read(h.reopen()), now, 'and a cold reload reads every one of them the same');
  assert.ok(call);
});

// ── The agent cannot correct anything ────────────────────────────────────────

test('correcting an answer is not a model-layer capability', () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const names = world.globalObject.HearthAgentKernelInstance.tools.listTools().map(tool => tool.name);
  assert.equal(names.some(name => /correct.*outcome|outcome.*correct|mark_occurrence/.test(name)), false,
    'a person changes an answer, in Hearth; spoken assent is not approval');
});

// ── The surfaces ─────────────────────────────────────────────────────────────

test('Shared history offers a change only for an answer it can change, in two presses', () => {
  const pick = functionSource('entryCorrection');
  assert.match(pick, /entry\.planId/, 'a plan card keeps its own answer');
  assert.match(pick, /legacyPlanId!==null/);
  assert.match(pick, /isAnswered/, 'and a plan nobody answered has nothing to change');
  const row = functionSource('historyRowMarkup');
  assert.match(row, /data-outcome-change="\$\{id\}" aria-expanded="false" aria-controls="\$\{panel\}"/);
  assert.match(row, /class="plan-history-correct" id="\$\{panel\}" role="group" aria-labelledby="\$\{panel\}-question" hidden/,
    'the other answer is not on screen until asked for, and the question names the group it belongs to');
  assert.match(row, /class="plan-history-correct-line" id="\$\{panel\}-question" tabindex="-1"/, 'and the question can take focus');
  assert.match(row, /data-outcome-correct="\$\{correction\}" data-occurrence-id="\$\{id\}"/, 'and it names one plan by its id');
  assert.match(row, />Never mind</, 'leaving a confirm is "Never mind", as everywhere');
  assert.match(row, /Happened after all\?/);
  assert.match(row, /Didn’t happen after all\?/);

  const click = APP.slice(APP.indexOf("const outcomeChange=event.target.closest(")).slice(0, 1400);
  assert.match(click, /panel\.hidden=!open/, 'Change only opens the question');
  assert.match(click, /open\?panel\.querySelector\('\.plan-history-correct-line'\)/,
    'and focus lands on the question, never on the answer — so a repeated press cannot write');
  assert.match(click, /plan-history-correct:not\(\[hidden\]\)/, 'one question is open at a time');
  const correctClick = APP.slice(APP.indexOf("const outcomeCorrect=event.target.closest('[data-outcome-correct]')"));
  assert.match(correctClick.slice(0, 500), /button\.disabled=true/, 'and the answer inside it stands down at the first press');
  assert.match(correctClick.slice(0, 500), /correctOccurrenceOutcome\(/);
});

test('every control that answers or changes an answer is at least 44pt tall', () => {
  assert.match(CSS, /\.tending-attention\[data-outcome-occurrence-id\] \.tc-open\{min-height:44px\}/);
  assert.match(CSS, /\.plan-history-change\{min-height:44px;min-width:44px/);
  assert.match(CSS, /\.plan-history-correct-actions \.tc-open\{min-height:44px\}/);
});

// ── What the reviews found ───────────────────────────────────────────────────

test('a link let go stays let go — the next reconciliation does not adopt the old event back', async () => {
  /* `plan.calendarWrite` is written on every commit and outlives an unlink, so the bridge would
     re-link a detached event at the next launch — and the year-wide deletion sweep would run
     again on every one after that. */
  const plans = [
    { id: 'plan-supper', personId: 11, personIds: [CARLY], activity: 'Supper', what: 'Supper',
      whenTimestamp: at(-1, 19), planned: NOW - 9 * DAY, done: false, state: 'confirmed' }
  ];
  const h = hearth({ plans });
  h.reconcile();
  const occurrenceId = plans[0].occurrenceId;
  await h.commands.commit_occurrence(occurrenceId);
  const eventId = eventOf(h, occurrenceId);
  // Exactly what the export sheet leaves on the plan after a successful write.
  plans[0].calendarWrite = { v: 1, eventId, fingerprint: 'f', writtenAt: new Date(h.clock()).toISOString() };
  Object.assign(plans[0], { outcome: 'happened', happenedAt: h.clock(), state: 'reflected', done: true });
  h.reconcile();

  h.plugin.deleteInCalendar(eventId);
  assert.equal((await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) })).detached, 1);
  assert.equal(eventOf(h, occurrenceId), null);

  const summary = h.reconcile();
  assert.equal(eventOf(h, occurrenceId), null, 'the reconciliation left it let go');
  assert.equal(summary.adoptedLinks, 0);
  assert.equal(h.links.forOccurrence(occurrenceId).syncStatus, 'unlinked');
  // And a second pass finds nothing to follow, so the deletion sweep does not run again.
  h.reconcile();
  const swept = await h.sync.pullAll({ fromMs: at(-7, 0), toMs: at(30, 0) });
  assert.equal(swept.checked, 0, 'nothing linked is left to check');
  assert.equal(outcome(h, occurrenceId), 'happened');
});

test('a correction never leaves the clock behind an evening the user still says happened', () => {
  /* Tending asks about the newest evening first, so the newest is usually answered first — and
     an older evening answered second moves nothing, because the clock is already ahead of it.
     Nothing is recorded for a move that did not happen, so the floor is read from the records. */
  const h = hearth();
  const older = h.occurrences.create({ title: 'Walk', participantIds: [CARLY], startDate: at(-4, 9), lifecycleStatus: 'confirmed' }).occurrence;
  const newer = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  h.occurrences.settleOutcome(newer.id, 'happened');
  h.occurrences.settleOutcome(older.id, 'happened');
  const moves = clockOver(h.occurrences);

  const carly = { id: 11, lastTended: at(-9, 9) };
  assert.equal(moves.move(carly, h.occurrences.find(newer.id)), true);
  assert.equal(moves.move(carly, h.occurrences.find(older.id)), false, 'an older evening does not move it');
  assert.equal(carly.lastTended, at(-2, 18));

  h.occurrences.correctOutcome(newer.id, 'did_not_happen');
  assert.equal(moves.restore(carly, newer.id, () => false), true);
  assert.equal(carly.lastTended, at(-4, 9), 'the walk still happened, so the clock stops there');

  // A contact the user merely logged never moved the clock, so it may not hold it up either.
  const h2 = hearth();
  const evening = h2.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  h2.occurrences.settleOutcome(evening.id, 'happened');
  h2.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-3, 9) });
  const only = { id: 11, lastTended: at(-9, 9) };
  const moves2 = clockOver(h2.occurrences);
  moves2.move(only, h2.occurrences.find(evening.id));
  h2.occurrences.correctOutcome(evening.id, 'did_not_happen');
  moves2.restore(only, evening.id, () => false);
  assert.equal(only.lastTended, at(-9, 9), 'back where it was, not forward to a call that never moved it');
});

test('the store itself refuses every other way to rewrite an answer', async () => {
  const h = hearth();
  const dinner = h.occurrences.create({ title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed' }).occurrence;
  await h.commands.mark_occurrence_did_not_happen(dinner.id);
  const settled = bytes(h);

  assert.equal(h.occurrences.markOccurred(dinner.id).reason, 'answered', 'not through the older completion path either');
  assert.equal(h.occurrences.cancel(dinner.id).reason, 'answered', 'and an answered evening has nothing to let go of');
  const smuggled = h.occurrences.update(dinner.id, { startDate: undefined, endDate: undefined });
  assert.equal(smuggled.reason, 'answered', 'an explicit undefined is a change, because the merge would take it');
  assert.equal(bytes(h), settled);
  assert.equal(h.occurrences.find(dinner.id).startDate, at(-2, 18));
});

test('an evening still ahead cannot be corrected into contact next week', async () => {
  /* A record an older build left sitting in the future — answered, then moved by its calendar —
     must not be repaired into an interaction that has not happened yet. */
  const h = hearth();
  const ahead = h.occurrences.create({
    title: 'Dinner', participantIds: [CARLY], startDate: at(4, 18), lifecycleStatus: 'cancelled', outcome: 'did_not_happen'
  }).occurrence;
  assert.equal(Occurrences.settledOutcome(h.occurrences.find(ahead.id)), 'did_not_happen');
  const refused = await h.commands.correct_occurrence_outcome(ahead.id, 'happened');
  assert.equal(refused.reason, 'not_yet');
  assert.equal(h.occurrences.interactions(CARLY).length, 0);
});

test('forgetting a moment withdraws contact the user reported, never an evening they answered for', () => {
  const h = hearth();
  const moment = 'external:proposal-1';
  const evening = h.occurrences.create({
    title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18), lifecycleStatus: 'confirmed',
    provenance: { sourceType: 'external', mutationId: moment, createdAt: NOW }
  }).occurrence;
  h.occurrences.settleOutcome(evening.id, 'happened');
  const call = h.occurrences.recordInteraction({
    title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-2, 9),
    provenance: { sourceType: 'conversation', mutationId: moment, createdAt: NOW }
  }).occurrence;

  const coordinator = Mutation.createLifeContextCoordinator({
    lifeContext: LifeContext.createLifeContextStore({ storage: memoryStorage(), now: h.clock }),
    occurrences: h.occurrences, resolver: { resolve: () => ({ ok: false }) }, now: h.clock
  });
  const receipt = coordinator.revertMoment(moment);
  assert.equal(receipt.ok, true, JSON.stringify(receipt));
  assert.deepEqual(receipt.removed.interactions, [call.id], 'the reported call is unsaid');
  assert.ok(receipt.unreachable.some(one => one.id === evening.id && one.reason === 'not_an_interaction'),
    'and the evening they answered for is not');
  assert.equal(outcome(h, evening.id), 'happened');
  assert.equal(h.occurrences.lastInteraction(CARLY).id, evening.id);
});

test('the calendar sheet sends a time only when the time changed', () => {
  const save = functionSource('saveEditor', CALENDAR);
  assert.match(save, /!ed\.allDay && \(start !== ed\.wasStart \|\| end !== ed\.wasEnd\)/,
    'so renaming an answered evening’s event is not refused as a move it never made');
  assert.match(CALENDAR, /wasStart: found\.startDate, wasEnd: found\.endDate/);
});

// ── Phase 17 — what a calendar says is evidence, not history ─────────────────
/* Phase 16 stopped a calendar rewriting an answer. Three things were still reproducible in the
   running app: a calendar that left the device for a while took every unanswered plan in it
   with it for good, because its events were absent without a single read failing; and a plan
   Tending holds went on drawing a card, and queueing a reminder, for an evening deleted in
   Apple Calendar — or at the time it used to be, when the event was moved — until something
   else happened to save a plan. */

const WINDOW = { fromMs: at(-7, 0), toMs: at(30, 0) };
const cardPlan = (id, title, whenTimestamp) => ({
  id, personId: 11, personIds: [CARLY], activity: title, what: title, whenTimestamp, planned: NOW - DAY, done: false, state: 'confirmed'
});
const upcoming = h => Attention.createAttentionProjection({
  getPeople: () => PEOPLE, getOccurrences: () => h.occurrences, now: h.clock
}).surfaced().filter(item => item.source === 'occurrence');
const linkIdentity = (h, ids) => ids.map(id => {
  const link = h.links.forOccurrence(id);
  return link && { event: link.externalEventIdentifier, calendar: link.externalCalendarIdentifier, status: link.syncStatus };
});

test('a calendar that leaves the device is an outage, not a deletion — nothing is let go, unlinked or rewritten', async () => {
  const plans = [cardPlan('plan-supper', 'Supper', at(4, 19))];
  const h = hearth({ plans });
  h.reconcile();
  const supper = plans[0].occurrenceId;
  assert.equal((await h.commands.commit_occurrence(supper)).externalWritten, true);
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-6, 9) }).occurrence;
  const brunch = await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  const walk = await onCalendar(h, { title: 'Walk', participantIds: [CARLY], startDate: at(-1, 9) });
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-3, 12) });
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  const ids = [supper, brunch.id, walk.id, dinner.id, lunch.id];
  assert.ok(ids.every(id => h.links.forOccurrence(id).externalCalendarIdentifier === 'CAL-1'),
    'every link knows which calendar its event lives in');
  const before = { records: bytes(h), events: linkIdentity(h, ids).map(link => link.event) };

  // The account holding that calendar is signed out. Every read still succeeds; the events are simply in none of them.
  h.plugin.takeAway('CAL-1');
  const pulled = await h.sync.pullAll(WINDOW);
  assert.equal(pulled.checked, 5);
  assert.deepEqual([pulled.deleted, pulled.detached, pulled.changed, pulled.missing], [0, 0, 0, 0],
    'before Phase 17 the two unanswered plans were removed here and the two answered ones unlinked — and nothing in Hearth changed, so nothing is said');
  assert.equal(bytes(h), before.records, 'every record is exactly as it was');
  assert.deepEqual(linkIdentity(h, ids).map(link => link.event), before.events, 'and each still knows its own event');
  assert.ok(ids.every(id => h.links.forOccurrence(id).lastError === 'calendarUnavailable'), 'the link says why it could not look');

  assert.equal(h.reconcile().released, 0, 'the plan card is not let go');
  assert.equal(plans[0].state, 'confirmed');
  assert.deepEqual(h.occurrences.scheduled({ from: NOW, to: at(14, 0) }).map(one => one.title), ['Brunch', 'Supper'], 'what was ahead is still ahead');
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id, '"when did I last see Carly" did not move');
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [dinner.id, call.id]);
  assert.equal(outcome(h, lunch.id), 'did_not_happen');
  assert.deepEqual(h.plugin.calls.filter(one => one !== 'create'), [], 'and nothing was asked of the calendar but to be read');
});

test('when the calendar comes back, each plan finds its own event again — nothing is made twice, and the next pass writes nothing', async () => {
  const plans = [cardPlan('plan-supper', 'Supper', at(4, 19))];
  const h = hearth({ plans });
  h.reconcile();
  const supper = plans[0].occurrenceId;
  await h.commands.commit_occurrence(supper);
  const brunch = await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  await h.commands.mark_occurrence_happened(dinner.id);
  const ids = [supper, brunch.id, dinner.id];
  const linked = linkIdentity(h, ids);

  h.plugin.takeAway('CAL-1');
  await h.sync.pullAll(WINDOW);
  h.advance(HOUR);
  await h.sync.pullAll(WINDOW);
  h.plugin.bringBack('CAL-1');
  h.advance(HOUR);
  const back = await h.sync.pullAll(WINDOW);

  assert.deepEqual([back.deleted, back.detached, back.changed, back.conflicts], [0, 0, 0, 0]);
  assert.deepEqual(linkIdentity(h, ids), linked, 'each plan is linked to the same event in the same calendar, in step again');
  assert.ok(ids.every(id => h.links.forOccurrence(id).lastError === null));
  assert.equal(h.plugin.size(), 3, 'three events, as there always were');
  assert.equal(h.plugin.calls.filter(one => one === 'create').length, 3, 'none written a second time');
  assert.equal(h.occurrences.all().length, 3, 'and no plan made twice');
  assert.equal(h.reconcile().released, 0);
  assert.equal(h.occurrences.lastInteraction(CARLY).id, dinner.id);

  const settled = () => ({ records: bytes(h), plans: JSON.stringify(plans), links: JSON.stringify(linkIdentity(h, ids)) });
  const once = settled();
  h.advance(HOUR);
  const again = await h.sync.pullAll(WINDOW);
  const summary = h.reconcile();
  assert.deepEqual([again.deleted, again.detached, again.changed, again.conflicts, again.missing], [0, 0, 0, 0, 0]);
  assert.deepEqual([summary.created, summary.changed, summary.released], [0, 0, 0]);
  assert.deepEqual(settled(), once, 'the same calendar read again is the same Hearth');
});

test('a calendar list that cannot be read is not evidence either — and a deletion from a calendar that is there is still a deletion', async () => {
  const h = hearth();
  const brunch = await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  h.plugin.deleteInCalendar(eventOf(h, brunch.id));
  h.plugin.failListing = true;
  const unsure = await h.sync.pullOccurrence(brunch.id);
  assert.equal(unsure.ok, false);
  assert.equal(unsure.occurrenceKept, true);
  assert.ok(h.occurrences.find(brunch.id), 'Hearth could not see whether the calendar is there, so it cannot say the event left it');
  assert.equal(h.links.forOccurrence(brunch.id).syncStatus, 'failed');

  h.plugin.failListing = false;
  const confirmed = await h.sync.pullOccurrence(brunch.id);
  assert.equal(confirmed.deleted, true, 'the 2026-08-05 rule, unchanged, once the calendar is there to be read');
  assert.equal(h.occurrences.find(brunch.id), null);
});

test('a link from an older build learns its calendar at the first read, and follows its event to another one', async () => {
  const h = hearth();
  const brunch = await onCalendar(h, { title: 'Brunch', participantIds: [CARLY], startDate: at(2, 11) });
  const eventId = eventOf(h, brunch.id);
  // Written before Hearth kept the calendar: the event, and nothing about where it lives.
  h.links.upsert({ ...h.links.forOccurrence(brunch.id), externalCalendarIdentifier: null });
  assert.equal(h.links.forOccurrence(brunch.id).externalCalendarIdentifier, null);

  await h.sync.pullOccurrence(brunch.id);
  assert.equal(h.links.forOccurrence(brunch.id).externalCalendarIdentifier, 'CAL-1', 'learned from the first read that found it');

  h.plugin.moveToCalendar(eventId, 'CAL-2');
  await h.sync.pullOccurrence(brunch.id);
  assert.equal(h.links.forOccurrence(brunch.id).externalCalendarIdentifier, 'CAL-2', 'and followed to where it lives now');
  assert.equal(h.occurrences.find(brunch.id).startDate, at(2, 11), 'a different calendar is not a different time');

  h.plugin.takeAway('CAL-2');
  const away = await h.sync.pullOccurrence(brunch.id);
  assert.equal(away.reason, 'calendarUnavailable');
  assert.ok(h.occurrences.find(brunch.id), 'so its own calendar going away is an outage');

  h.plugin.bringBack('CAL-2');
  h.plugin.takeAway('CAL-1');
  h.plugin.deleteInCalendar(eventId);
  const gone = await h.sync.pullOccurrence(brunch.id);
  assert.equal(gone.deleted, true, 'and its deletion from the calendar it lives in is a deletion, whatever became of the one it left');
});

test('a plan deleted in Apple Calendar before its evening leaves everything that looks ahead, and nothing that looks back', async () => {
  const plans = [cardPlan('plan-picnic', 'Picnic', at(3, 12))];
  const h = hearth({ plans });
  const call = h.occurrences.recordInteraction({ title: 'Called Carly', participantIds: [CARLY], channel: 'phone', occurredAt: at(-6, 9) }).occurrence;
  h.reconcile();
  const picnic = plans[0].occurrenceId;
  await h.commands.commit_occurrence(picnic);
  const film = await onCalendar(h, { title: 'Film', participantIds: [CARLY], startDate: at(1, 20) });
  assert.deepEqual(upcoming(h).map(item => item.sourceId).sort(), [picnic, film.id].sort(), 'both are ahead before anything is deleted');

  h.plugin.deleteInCalendar(eventOf(h, picnic));
  h.plugin.deleteInCalendar(eventOf(h, film.id));
  const pulled = await h.sync.pullAll(WINDOW);
  assert.equal(pulled.deleted, 2);
  assert.equal(h.reconcile().released, 1);
  assert.deepEqual({ state: plans[0].state, done: plans[0].done, outcome: plans[0].outcome },
    { state: 'released', done: true, outcome: 'calendar_deleted' }, 'the card leaves Tending, and the reminder built from it goes with it');

  assert.deepEqual(h.occurrences.scheduled({ from: NOW, to: at(30, 0) }), [], 'nothing that looks ahead holds either one');
  assert.deepEqual(upcoming(h), []);
  assert.deepEqual(h.occurrences.interactions(CARLY).map(one => one.id), [call.id], 'no contact was made up for an evening that never came');
  assert.equal(h.occurrences.lastInteraction(CARLY).id, call.id);
  assert.equal(quietest(h, CARLY)?.lastInteractionAt, at(-6, 9));
  const entries = historyOf(h, CARLY).entries;
  assert.equal(entries.length, 1, 'the card stays in her history, once; the plan-free evening went with its event');
  assert.deepEqual({ planId: entries[0].planId, occurredAt: entries[0].occurredAt, inTending: entries[0].inTending },
    { planId: 'plan-picnic', occurredAt: null, inTending: false });
  assert.equal(statusOf(h, CARLY, 'Picnic'), 'Let rest', 'as a plan let go, never as something that happened');

  const settled = { records: bytes(h), plans: JSON.stringify(plans) };
  const again = await h.sync.pullAll(WINDOW);
  assert.equal(again.checked, 0, 'nothing is left linked to look for');
  assert.equal(h.reconcile().released, 0, 'and nothing is let go twice');
  assert.deepEqual({ records: bytes(h), plans: JSON.stringify(plans) }, settled);
  h.advance(4 * DAY);
  assert.deepEqual(questions(h), [], 'nor does either become a question once its evening would have gone by');
});

test('a plan moved in Apple Calendar before its evening is the same plan at its new time — on Tending, ahead, and on her page, once', async () => {
  const plans = [cardPlan('plan-picnic', 'Picnic', at(3, 12))];
  const h = hearth({ plans });
  h.reconcile();
  const picnic = plans[0].occurrenceId;
  await h.commands.commit_occurrence(picnic);
  const film = await onCalendar(h, { title: 'Film', participantIds: [CARLY], startDate: at(1, 20) });
  const events = [eventOf(h, picnic), eventOf(h, film.id)];
  const writes = h.plugin.calls.length;

  h.plugin.moveInCalendar(events[0], at(5, 13));
  h.plugin.moveInCalendar(events[1], at(6, 19));
  const pulled = await h.sync.pullAll(WINDOW);
  assert.equal(pulled.changed, 2);
  h.reconcile();

  assert.equal(h.occurrences.all().length, 2, 'the same two plans — nothing made from the moved events');
  assert.deepEqual([h.occurrences.find(picnic).startDate, h.occurrences.find(film.id).startDate], [at(5, 13), at(6, 19)]);
  assert.deepEqual({ occurrenceId: plans[0].occurrenceId, whenTimestamp: plans[0].whenTimestamp, state: plans[0].state },
    { occurrenceId: picnic, whenTimestamp: at(5, 13), state: 'confirmed' }, 'the card Tending draws is the same card, at the new time');
  assert.deepEqual(h.occurrences.scheduled({ from: NOW, to: at(30, 0) }).map(one => [one.id, one.startDate]),
    [[picnic, at(5, 13)], [film.id, at(6, 19)]], 'each ahead once, at its new time');
  assert.deepEqual(upcoming(h).map(item => `${item.sourceId}@${item.when}`).sort(), [`${picnic}@${at(5, 13)}`, `${film.id}@${at(6, 19)}`].sort());
  const entries = historyOf(h, CARLY).entries;
  assert.deepEqual(entries.map(entry => entry.startDate).sort(), [at(5, 13), at(6, 19)].sort(), 'one row each on her page, at the new times');
  assert.deepEqual(h.occurrences.interactions(CARLY), [], 'and a move is not contact');
  assert.deepEqual(linkIdentity(h, [picnic, film.id]).map(link => [link.event, link.status]), [[events[0], 'synced'], [events[1], 'synced']]);
  assert.equal(h.plugin.calls.length, writes, 'nothing was written back to the calendar the move came from');

  const settled = { records: bytes(h), plans: JSON.stringify(plans) };
  const again = await h.sync.pullAll(WINDOW);
  assert.equal(again.changed, 0);
  assert.equal(h.reconcile().changed, 0);
  assert.deepEqual({ records: bytes(h), plans: JSON.stringify(plans) }, settled, 'reading the same move twice moves nothing twice');
});

test('the same calendar, read again and again, is the same Hearth — whatever it did to each plan', async () => {
  const plans = [cardPlan('plan-picnic', 'Picnic', at(3, 12)), cardPlan('plan-supper', 'Supper', at(4, 19))];
  const h = hearth({ plans });
  h.reconcile();
  const [picnic, supper] = plans.map(plan => plan.occurrenceId);
  for (const id of [picnic, supper]) await h.commands.commit_occurrence(id);
  const dinner = await onCalendar(h, { title: 'Dinner', participantIds: [CARLY], startDate: at(-2, 18) });
  const lunch = await onCalendar(h, { title: 'Lunch', participantIds: [MOM], startDate: at(-3, 12) });
  const film = await onCalendar(h, { title: 'Film', participantIds: [NADIA], startDate: at(1, 20) });
  await h.commands.mark_occurrence_happened(dinner.id);
  await h.commands.mark_occurrence_did_not_happen(lunch.id);
  h.plugin.moveToCalendar(eventOf(h, film.id), 'CAL-2');
  await h.sync.pullOccurrence(film.id);

  // Everything a calendar can do to a plan, at once.
  h.plugin.deleteInCalendar(eventOf(h, picnic));
  h.plugin.moveInCalendar(eventOf(h, supper), at(5, 20));
  h.plugin.deleteInCalendar(eventOf(h, dinner.id));
  h.plugin.moveInCalendar(eventOf(h, lunch.id), at(8, 12));
  h.plugin.takeAway('CAL-2');
  const first = await h.sync.pullAll(WINDOW);
  h.reconcile();
  assert.deepEqual([first.deleted, first.changed, first.detached], [1, 1, 2]);

  const ids = [picnic, supper, dinner.id, lunch.id, film.id];
  const state = () => ({
    records: bytes(h), plans: JSON.stringify(plans), links: JSON.stringify(linkIdentity(h, ids)),
    events: h.plugin.size(), writes: h.plugin.calls.length,
    last: [CARLY, MOM, NADIA].map(id => h.occurrences.lastInteraction(id)?.id ?? null)
  });
  const settled = state();
  assert.deepEqual(settled.last, [dinner.id, null, null], 'only what happened counts as contact');
  for (const pass of [2, 3, 4]) {
    h.advance(HOUR);
    const again = await h.sync.pullAll(WINDOW);
    const summary = h.reconcile();
    assert.deepEqual([again.deleted, again.changed, again.detached, again.conflicts], [0, 0, 0, 0], `pass ${pass} finds nothing new`);
    assert.deepEqual([summary.created, summary.changed, summary.released], [0, 0, 0]);
    assert.deepEqual(state(), settled, `and after pass ${pass} every store reads exactly as it did after the first`);
  }
});

test('the running app brings a plan into step the moment the calendar moves or deletes what it is', () => {
  const start = APP.indexOf('(function installPlanReconciliation(){');
  const block = APP.slice(start, APP.indexOf('window.hearthReconcilePlans=reconcile;', start));
  assert.match(block, /'calendar:occurrence-updated',event=>\{ if\(event\?\.detail\?\.source==='external'\) reconcile\(/,
    'a move made in Apple Calendar — and only one made there — reaches the plan Tending draws');
  assert.match(block, /'calendar:external-deleted',\(\)=>reconcile\(/, 'and so does a confirmed deletion');
  const SYNC = readFileSync('js/calendar/sync-coordinator.js', 'utf8');
  assert.equal((SYNC.match(/announce\('calendar:occurrence-updated', \{ occurrenceId, source: 'external' \}\)/g) || []).length, 2,
    'which are exactly the two places the coordinator takes a time from the calendar');
  assert.equal((SYNC.match(/announce\('calendar:external-deleted'/g) || []).length, 1, 'and the one place it lets a plan go');
});
