import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Occ = require('../js/domain/occurrence.js');
const Links = require('../js/domain/calendar-link.js');
const Repo = require('../js/calendar/event-repository.js');
const Auth = require('../js/calendar/authorization.js');
const Sync = require('../js/calendar/sync-coordinator.js');
const Commands = require('../js/commands/hearth-commands.js');

const memoryStorage = () => {
  const map = new Map();
  return { map, failWrites: false, read: k => map.has(k) ? map.get(k) : null, write(k, v) { if (this.failWrites) return false; map.set(k, v); return true; } };
};

/* A stand-in for the calendar plugin. Records every call so tests can assert on what
   actually reached EventKit, which is the only thing that matters for the safety rules. */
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
    // Lets a test simulate someone editing the event in Apple Calendar.
    __editExternally(id, changes) {
      const existing = store.get(id);
      store.set(id, { ...existing, ...changes, lastModifiedDate: clock += 100 });
    },
    __get: id => store.get(id),
    __size: () => store.size
  };
}

function harness({ confirmAll = true, plugin = fakePlugin() } = {}) {
  const storage = memoryStorage();
  let occN = 0, lnkN = 0;
  const occurrences = Occ.createOccurrenceStore({ storage, now: () => 5000, createId: () => `occ-${++occN}` });
  const links = Links.createCalendarLinkStore({ storage, now: () => 5000, createId: () => `lnk-${++lnkN}` });
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  /* The stores run on a frozen clock so record timestamps stay deterministic, but the
     coordinator gets real time: its clock is used to locate events in a calendar, and a
     1970 clock would search a window no real event is ever in. */
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events, now: Date.now,
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS
  });
  const confirmations = [];
  const commands = Commands.createHearthCommandService({
    occurrences, links, sync, now: () => 5000,
    formatTime: ms => `t${ms}`,
    confirm: async p => { confirmations.push(p); return confirmAll; }
  });
  return { storage, occurrences, links, events, sync, commands, plugin, confirmations };
}

const confirmedOccurrence = h => h.occurrences.create({
  title: 'Dinner with Ali', startDate: 100_000, endDate: 107_200_00 > 100_000 ? 103_600_000 : 0,
  lifecycleStatus: 'confirmed', participantIds: ['7']
}).occurrence;

/* ── Repository mapping and error translation ───────────────────────────── */

test('plugin errors become named reasons, not thrown exceptions', () => {
  assert.equal(Repo.mapError(new Error('Access denied by user')), Repo.REASON.PERMISSION_DENIED);
  assert.equal(Repo.mapError(new Error('Calendar is read-only')), Repo.REASON.READ_ONLY_CALENDAR);
  assert.equal(Repo.mapError(new Error('Event not found')), Repo.REASON.MISSING_EXTERNAL_EVENT);
  assert.equal(Repo.mapError(new Error('something odd')), Repo.REASON.FAILED);
});

test('an event maps with the fields feasibility depends on', () => {
  const mapped = Repo.mapEvent({ id: 'EK-1', title: 'Site visit', startDate: 10, endDate: 20, location: 'Provo, UT', timezone: 'America/Denver', lastModifiedDate: 99 });
  assert.equal(mapped.location, 'Provo, UT');
  assert.equal(mapped.timeZone, 'America/Denver');
  assert.equal(mapped.lastModifiedDate, 99);
});

test('a whole-series edit is refused rather than silently narrowed', async () => {
  const h = harness();
  const result = await h.events.update('EK-1', { title: 'x' }, { span: 'entireSeries' });
  assert.equal(result.ok, false);
  assert.equal(result.unsupported, 'entireSeries');
  assert.equal(h.plugin.calls.length, 0, 'nothing may reach the calendar');
});

/* ── Authorization ──────────────────────────────────────────────────────── */

test('no adapter means unavailable, never granted', async () => {
  const service = Auth.createCalendarAuthorizationService({ getPlugin: () => null });
  assert.equal(await service.status(), Auth.STATUS.UNAVAILABLE);
  assert.equal(await service.canWrite(), false);
});

test('access is not requested when the explanation is declined', async () => {
  let requested = false;
  const service = Auth.createCalendarAuthorizationService({
    getPlugin: () => ({
      checkPermission: async () => ({ result: 'prompt' }),
      requestFullCalendarAccess: async () => { requested = true; return { result: 'granted' }; }
    })
  });
  const status = await service.request({ explain: async () => false });
  assert.equal(requested, false, 'iOS must not be asked before Hearth has explained');
  assert.equal(status, Auth.STATUS.NOT_REQUESTED);
});

test('write-only access cannot read the week', async () => {
  const service = Auth.createCalendarAuthorizationService({
    getPlugin: () => ({ checkPermission: async ({ scope }) => ({ result: scope === 'writeCalendar' ? 'granted' : 'denied' }) })
  });
  assert.equal(await service.status(), Auth.STATUS.WRITE_ONLY);
  assert.equal(await service.canRead(), false);
  assert.equal(await service.canWrite(), true);
});

/* ── Linking and duplicate prevention ───────────────────────────────────── */

test('confirming a plan creates and links one calendar event', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  const result = await h.sync.linkAndCreate(occurrence.id);
  assert.equal(result.ok, true);
  const link = h.links.forOccurrence(occurrence.id);
  assert.equal(link.syncStatus, Links.SYNC_STATUS.SYNCED);
  assert.ok(link.externalEventIdentifier);
  assert.equal(link.lastKnownExternalModificationDate !== null, true, 'a baseline is needed for later comparison');
});

test('linking twice does not create a second event', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const again = await h.sync.linkAndCreate(occurrence.id);
  assert.equal(again.alreadyLinked, true);
  assert.equal(h.plugin.calls.filter(c => c[0] === 'create').length, 1);
  assert.equal(h.plugin.__size(), 1);
});

test('a draft can never reach the calendar', async () => {
  const h = harness();
  const draft = h.occurrences.create({ title: 'Maybe Thursday', startDate: 100_000, endDate: 103_600_000 }).occurrence;
  const result = await h.sync.linkAndCreate(draft.id);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not_confirmed');
  assert.equal(h.plugin.calls.length, 0);
});

test('the created event carries no relationship detail', async () => {
  const h = harness();
  const occurrence = h.occurrences.create({
    title: 'Dinner', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed',
    participantIds: ['7'], relationshipContext: 'Ali has been on your mind', intention: 'ask about the move'
  }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  const payload = h.plugin.calls.find(c => c[0] === 'create')[1];
  const serialized = JSON.stringify(payload);
  assert.equal(payload.description, undefined);
  assert.ok(!/Ali has been on your mind/.test(serialized));
  assert.ok(!/ask about the move/.test(serialized));
});

/* ── Push ───────────────────────────────────────────────────────────────── */

test('a confirmed move updates Hearth and Apple Calendar', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const result = await h.commands.update_calendar_event(occurrence.id, { startDate: 200_000, endDate: 203_600_000 });
  assert.equal(result.ok, true);
  assert.equal(result.externalWritten, true);
  assert.equal(h.occurrences.find(occurrence.id).startDate, 200_000);
  assert.match(result.message, /moved to t200000/);
});

test('a failed external write keeps the Hearth plan and says so plainly', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  h.plugin.failNext = 'Calendar is read-only';
  const result = await h.commands.update_calendar_event(occurrence.id, { startDate: 200_000, endDate: 203_600_000 });
  assert.equal(result.ok, true);
  assert.equal(result.externalWritten, false, 'a failed write must never be reported as success');
  assert.match(result.message, /could not be updated/);
  assert.equal(h.occurrences.find(occurrence.id).startDate, 200_000, 'the plan the user made is not lost');
  assert.equal(h.links.forOccurrence(occurrence.id).syncStatus, Links.SYNC_STATUS.READ_ONLY_CALENDAR);
});

/* ── Pull ───────────────────────────────────────────────────────────────── */

test('an edit made in Apple Calendar flows back into Hearth', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  h.plugin.__editExternally(externalId, { startDate: 500_000, endDate: 503_600_000, location: 'Los Angeles, CA' });
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.ok, true);
  assert.equal(pulled.changed, true);
  const updated = h.occurrences.find(occurrence.id);
  assert.equal(updated.startDate, 500_000);
  assert.equal(updated.location, 'Los Angeles, CA');
});

test('an unchanged event is not mistaken for a change', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.ok, true);
  assert.equal(pulled.changed, false);
});

/* Superseded 2026-08-05: Hearth and Apple Calendar are one shared layer now, so a
   deletion there is a deletion here. The replacement lives with the deletion tests below,
   alongside the cases that must never be mistaken for a deletion. */

/* ── Conflict ───────────────────────────────────────────────────────────── */

test('competing changes on both sides become a conflict, not an overwrite', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  h.links.setStatus(occurrence.id, Links.SYNC_STATUS.LOCALLY_MODIFIED);
  h.plugin.__editExternally(externalId, { startDate: 900_000, endDate: 903_600_000 });
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.reason, 'conflict');
  assert.ok(pulled.hearth && pulled.calendar, 'both sides must be shown to the user');
  assert.equal(h.occurrences.find(occurrence.id).startDate, 100_000, 'neither side is overwritten');
});

test('a conflicted plan refuses further pushes until settled', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  h.links.setStatus(occurrence.id, Links.SYNC_STATUS.CONFLICT);
  const result = await h.commands.update_calendar_event(occurrence.id, { startDate: 300_000, endDate: 303_600_000 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
});

test('keeping the calendar version settles the conflict', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  h.links.setStatus(occurrence.id, Links.SYNC_STATUS.LOCALLY_MODIFIED);
  h.plugin.__editExternally(externalId, { startDate: 900_000, endDate: 903_600_000 });
  await h.sync.pullOccurrence(occurrence.id);
  const resolved = await h.commands.resolve_calendar_conflict(occurrence.id, 'keepCalendar');
  assert.equal(resolved.ok, true);
  assert.equal(h.occurrences.find(occurrence.id).startDate, 900_000);
  assert.equal(h.links.forOccurrence(occurrence.id).syncStatus, Links.SYNC_STATUS.SYNCED);
});

/* ── Confirmation is not optional ───────────────────────────────────────── */

test('declining the confirmation writes nothing', async () => {
  const h = harness({ confirmAll: false });
  const occurrence = confirmedOccurrence(h);
  const result = await h.commands.commit_occurrence(occurrence.id);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not_confirmed');
  assert.equal(h.plugin.calls.filter(c => c[0] === 'create').length, 0);
});

test('an external command with no confirmer available fails closed', async () => {
  const storage = memoryStorage();
  const occurrences = Occ.createOccurrenceStore({ storage });
  const links = Links.createCalendarLinkStore({ storage });
  const plugin = fakePlugin();
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  const sync = Sync.createCalendarSyncCoordinator({ occurrences, links, events, linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS });
  const commands = Commands.createHearthCommandService({ occurrences, links, sync }); // no confirm
  const occurrence = occurrences.create({ title: 'X', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed' }).occurrence;
  const result = await commands.commit_occurrence(occurrence.id);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not_confirmed');
  assert.equal(plugin.calls.length, 0, 'a missing gate must never mean permission');
});

test('proposing and exploring need no confirmation and touch no calendar', async () => {
  const h = harness({ confirmAll: false });
  const proposed = await h.commands.propose_occurrence({ title: 'Maybe Thursday', startDate: 100_000, endDate: 103_600_000 });
  assert.equal(proposed.ok, true);
  const changed = await h.commands.propose_occurrence_change(proposed.occurrence.id, { startDate: 200_000 });
  assert.equal(changed.ok, true);
  assert.equal(h.plugin.calls.length, 0);
});

/* ── Cancellation ───────────────────────────────────────────────────────── */

test('cancelling leaves the calendar alone by default', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const result = await h.commands.cancel_occurrence(occurrence.id);
  assert.equal(result.ok, true);
  assert.equal(h.plugin.__size(), 1, 'nothing may be deleted without being asked for');
  assert.match(result.message, /calendar is unchanged/i);
});

test('deleting the calendar event is possible but only when chosen', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const result = await h.commands.cancel_occurrence(occurrence.id, { externalAction: 'delete' });
  assert.equal(result.ok, true);
  assert.equal(result.externalWritten, true);
  assert.equal(h.plugin.__size(), 0);
  assert.ok(h.occurrences.find(occurrence.id), 'the Hearth record survives even a deletion');
});

test('a receipt never claims a calendar write that failed', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  h.plugin.failNext = 'Access denied';
  const result = await h.commands.commit_occurrence(occurrence.id);
  assert.equal(result.externalWritten, false);
  assert.match(result.message, /could not be added/);
  assert.equal(result.occurrenceKept, true);
});

/* ── Relational detail travels with the event ───────────────────────────── */

const withDescription = (plugin = fakePlugin()) => {
  const storage = memoryStorage();
  const occurrences = Occ.createOccurrenceStore({ storage, now: () => 5000, createId: (() => { let n = 0; return () => `occ-${++n}`; })() });
  const links = Links.createCalendarLinkStore({ storage, now: () => 5000, createId: (() => { let n = 0; return () => `lnk-${++n}`; })() });
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events, now: () => 5000,
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS,
    describeOccurrence: o => {
      const names = (o.participantIds || []).map(id => ({ 7: 'Ali', 8: 'Dana' })[id]).filter(Boolean);
      const lines = [];
      if (names.length) lines.push(`With ${names.join(' and ')}.`);
      if (o.intention) lines.push(o.intention);
      return lines.join('\n\n');
    }
  });
  const commands = Commands.createHearthCommandService({ occurrences, links, sync, now: () => 5000, confirm: async () => true });
  return { storage, occurrences, links, events, sync, commands, plugin };
};

test('who a plan is with is written into the calendar event', async () => {
  const h = withDescription();
  const occurrence = h.occurrences.create({
    title: 'Dinner', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed',
    participantIds: ['7', '8'], intention: 'ask how the move went'
  }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  const payload = h.plugin.calls.find(c => c[0] === 'create')[1];
  assert.match(payload.description, /With Ali and Dana\./);
  assert.match(payload.description, /ask how the move went/);
});

test('changing who is coming updates the calendar notes too', async () => {
  const h = withDescription();
  const occurrence = h.occurrences.create({
    title: 'Dinner', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed', participantIds: ['7']
  }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  await h.commands.update_calendar_event(occurrence.id, { participantIds: ['7', '8'] });
  const modify = h.plugin.calls.filter(c => c[0] === 'modify').pop();
  assert.ok(modify, 'a participant change must reach the calendar');
  assert.match(modify[1].description, /With Ali and Dana\./);
});

test('an occurrence with no people and no intention writes no notes', async () => {
  const h = withDescription();
  const occurrence = h.occurrences.create({ title: 'Quiet hour', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed' }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  const payload = h.plugin.calls.find(c => c[0] === 'create')[1];
  assert.equal(payload.description, undefined);
});

/* ── Deletion mirrors, but only on real evidence ────────────────────────── */

test('an event deleted in Apple Calendar removes the Hearth plan', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  await h.events.remove(externalId);
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.ok, true);
  assert.equal(pulled.deleted, true);
  assert.equal(h.occurrences.find(occurrence.id), null, 'the plan follows its event');
  assert.equal(h.links.forOccurrence(occurrence.id).externalEventIdentifier, null);
});

test('an event moved far outside the search window is not treated as deleted', async () => {
  const h = harness();
  const soon = Date.now() + 86400000;
  const occurrence = h.occurrences.create({ title: 'Dinner', startDate: soon, endDate: soon + 3600000, lifecycleStatus: 'confirmed' }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  // Eight months out: absent from findById's window, still very much a real event.
  const far = Date.now() + 240 * 86400000;
  h.plugin.__editExternally(externalId, { startDate: far, endDate: far + 3600000 });
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.ok, true);
  assert.equal(pulled.deleted, undefined, 'a rescheduled plan must never be destroyed');
  assert.ok(h.occurrences.find(occurrence.id), 'the plan survives being moved');
  assert.equal(h.occurrences.find(occurrence.id).startDate, far, 'and takes the new time');
});

test('a failed calendar read never deletes a plan', async () => {
  const h = harness();
  const occurrence = confirmedOccurrence(h);
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  await h.events.remove(externalId);
  h.plugin.failNext = 'Access denied';
  const pulled = await h.sync.pullOccurrence(occurrence.id);
  assert.equal(pulled.ok, false);
  assert.equal(pulled.occurrenceKept, true);
  assert.ok(h.occurrences.find(occurrence.id), 'an unreadable calendar is not an empty one');
});

test('a revoked permission cannot delete the whole week', async () => {
  const storage = memoryStorage();
  const plugin = fakePlugin();
  const occurrences = Occ.createOccurrenceStore({ storage, now: () => 5000, createId: (() => { let n = 0; return () => `occ-${++n}`; })() });
  const links = Links.createCalendarLinkStore({ storage, now: () => 5000, createId: (() => { let n = 0; return () => `lnk-${++n}`; })() });
  const events = Repo.createCalendarEventRepository({ getPlugin: () => plugin });
  let readable = true;
  const authorization = { canRead: async () => readable, canWrite: async () => readable };
  const sync = Sync.createCalendarSyncCoordinator({
    occurrences, links, events, authorization, now: () => Date.now(),
    linkStatus: Links.SYNC_STATUS, occurrenceStatus: Occ.OCCURRENCE_STATUS
  });
  for (const title of ['A', 'B', 'C']) {
    const o = occurrences.create({ title, startDate: Date.now() + 86400000, endDate: Date.now() + 90000000, lifecycleStatus: 'confirmed' }).occurrence;
    await sync.linkAndCreate(o.id);
  }
  assert.equal(occurrences.all().length, 3);
  readable = false;
  const results = await sync.pullAll({});
  assert.equal(results.deleted, 0);
  assert.equal(results.checked, 0, 'the sweep must stop before it touches anything');
  assert.equal(occurrences.all().length, 3, 'losing permission must not empty Hearth');
});

test('memories are untouched when a plan is removed with its event', async () => {
  const h = harness();
  const occurrence = h.occurrences.create({
    title: 'Dinner', startDate: 100_000, endDate: 103_600_000, lifecycleStatus: 'confirmed',
    participantIds: ['7'], relationshipContext: 'Ali has been on your mind'
  }).occurrence;
  await h.sync.linkAndCreate(occurrence.id);
  const externalId = h.links.forOccurrence(occurrence.id).externalEventIdentifier;
  await h.events.remove(externalId);
  await h.sync.pullOccurrence(occurrence.id);
  // The occurrence store is the only thing that loses a record; memories live elsewhere.
  assert.equal(h.occurrences.find(occurrence.id), null);
  assert.equal(h.storage.map.has('fireside_memories_v1'), false, 'nothing reached the memory store');
});

test('removing an occurrence rolls back if persistence fails', () => {
  const storage = memoryStorage();
  const store = Occ.createOccurrenceStore({ storage });
  const { occurrence } = store.create({ title: 'Keep me', startDate: 1_000 });
  storage.failWrites = true;
  const result = store.remove(occurrence.id);
  assert.equal(result.ok, false);
  assert.ok(store.find(occurrence.id), 'a failed delete must not lose the record');
});
