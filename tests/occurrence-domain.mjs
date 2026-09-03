import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const Occ = require('../js/domain/occurrence.js');
const Links = require('../js/domain/calendar-link.js');

// A storage adapter that can be told to fail, so rollback paths are testable.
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
const makeStore = (storage = memoryStorage()) => ({
  storage,
  store: Occ.createOccurrenceStore({ storage, now: () => 1_000, createId: (() => { let n = 0; return () => `occ-${++n}`; })() })
});

test('an occurrence round-trips through storage', () => {
  const { storage, store } = makeStore();
  const created = store.create({ title: 'Dinner', startDate: 5_000, endDate: 8_000, participantIds: ['1', '2'] });
  assert.equal(created.ok, true);
  const reopened = Occ.createOccurrenceStore({ storage, now: () => 2_000 });
  assert.equal(reopened.all().length, 1);
  assert.equal(reopened.find(created.occurrence.id).title, 'Dinner');
});

test('a new occurrence starts as a draft that owns no calendar event', () => {
  const { store } = makeStore();
  const { occurrence } = store.create({ title: 'Coffee', startDate: 5_000 });
  assert.equal(occurrence.lifecycleStatus, Occ.OCCURRENCE_STATUS.DRAFT);
  assert.equal(store.linkable().length, 0, 'a draft must never be eligible for a calendar write');
});

test('only confirmed occurrences holding a real time may own a calendar event', () => {
  const { store } = makeStore();
  const timed = store.create({ title: 'Dinner', startDate: 5_000, lifecycleStatus: 'confirmed' }).occurrence;
  store.create({ title: 'Someday', lifecycleStatus: 'confirmed' });          // confirmed, no time
  store.create({ title: 'Maybe', startDate: 9_000, lifecycleStatus: 'proposed' }); // time, not confirmed
  const linkable = store.linkable();
  assert.equal(linkable.length, 1);
  assert.equal(linkable[0].id, timed.id);
});

test('an end date at or before its start is repaired rather than stored', () => {
  const { store } = makeStore();
  const { occurrence } = store.create({ title: 'Backwards', startDate: 5_000, endDate: 4_000 });
  assert.equal(occurrence.endDate, 5_000 + 3600000);
});

test('a corrupt stored record does not take the rest of the store with it', () => {
  const storage = memoryStorage();
  storage.map.set('hearth_occurrences_v1', JSON.stringify({
    version: 1,
    occurrences: [null, 'nonsense', { id: 'good', title: 'Real', startDate: 1 }, []]
  }));
  const store = Occ.createOccurrenceStore({ storage });
  assert.equal(store.all().length, 1);
  assert.equal(store.find('good').title, 'Real');
});

test('an unknown lifecycle status falls back to draft, the state that can do least', () => {
  const { store } = makeStore();
  const { occurrence } = store.create({ title: 'X', lifecycleStatus: 'somethingElse' });
  assert.equal(occurrence.lifecycleStatus, Occ.OCCURRENCE_STATUS.DRAFT);
});

test('a failed write leaves the store as it was', () => {
  const { storage, store } = makeStore();
  store.create({ title: 'Kept', startDate: 1_000 });
  storage.failWrites = true;
  const result = store.create({ title: 'Lost', startDate: 2_000 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'persistence_failed');
  assert.equal(store.all().length, 1);
  assert.equal(store.all()[0].title, 'Kept');
});

test('a failed update restores the previous record', () => {
  const { storage, store } = makeStore();
  const { occurrence } = store.create({ title: 'Original', startDate: 1_000 });
  storage.failWrites = true;
  const result = store.update(occurrence.id, { title: 'Changed' });
  assert.equal(result.ok, false);
  assert.equal(store.find(occurrence.id).title, 'Original');
});

test('an update merges onto the stored record, not a stale copy', () => {
  const { store } = makeStore();
  const { occurrence } = store.create({ title: 'Dinner', startDate: 1_000, intention: 'catch up' });
  store.update(occurrence.id, { location: 'Provo' });          // one surface
  store.update(occurrence.id, { title: 'Dinner and a walk' }); // another, holding the older copy
  const merged = store.find(occurrence.id);
  assert.equal(merged.location, 'Provo', 'the first edit must survive the second');
  assert.equal(merged.title, 'Dinner and a walk');
  assert.equal(merged.intention, 'catch up');
});

test('cancelling is a state change and never a deletion', () => {
  const { store } = makeStore();
  const { occurrence } = store.create({ title: 'Dinner', startDate: 1_000, lifecycleStatus: 'confirmed' });
  store.cancel(occurrence.id);
  assert.equal(store.all().length, 1);
  assert.equal(store.find(occurrence.id).lifecycleStatus, Occ.OCCURRENCE_STATUS.CANCELLED);
});

test('plans with a real timestamp migrate as confirmed; vague ones stay drafts', () => {
  const { store } = makeStore();
  const result = store.migrateFromPlans([
    { id: 'p1', what: 'Dinner with Ali', personId: 7, whenTimestamp: 500_000, planned: 100 },
    { id: 'p2', what: 'Call sometime', when: 'this week', personId: 8, planned: 100 }
  ]);
  assert.equal(result.added, 2);
  const [dinner, call] = store.all();
  assert.equal(dinner.lifecycleStatus, Occ.OCCURRENCE_STATUS.CONFIRMED);
  assert.equal(dinner.startDate, 500_000);
  assert.deepEqual(dinner.participantIds, ['7']);
  assert.equal(call.lifecycleStatus, Occ.OCCURRENCE_STATUS.DRAFT);
  assert.equal(call.startDate, null, 'a free-text "when" must not become a fabricated time');
});

test('migration is idempotent, so a retry cannot duplicate a week', () => {
  const { store } = makeStore();
  const plans = [{ id: 'p1', what: 'Dinner', personId: 7, whenTimestamp: 500_000 }];
  assert.equal(store.migrateFromPlans(plans).added, 1);
  assert.equal(store.migrateFromPlans(plans).added, 0);
  assert.equal(store.all().length, 1);
});

test('a closed plan migrates to a closed occurrence', () => {
  const { store } = makeStore();
  store.migrateFromPlans([
    { id: 'a', what: 'Done', personId: 1, whenTimestamp: 1, state: 'reflected' },
    { id: 'b', what: 'Let go', personId: 1, whenTimestamp: 1, state: 'released' }
  ]);
  const [done, released] = store.all();
  assert.equal(done.lifecycleStatus, Occ.OCCURRENCE_STATUS.COMPLETED);
  assert.equal(released.lifecycleStatus, Occ.OCCURRENCE_STATUS.CANCELLED);
});

test('a group plan carries every participant across', () => {
  const { store } = makeStore();
  store.migrateFromPlans([{ id: 'g1', groupActivity: true, groupKey: 'friends', what: 'Board games', personIds: [1, 2, 3], whenTimestamp: 900 }]);
  const occurrence = store.all()[0];
  assert.deepEqual(occurrence.participantIds, ['1', '2', '3']);
  assert.equal(occurrence.gatheringId, 'friends');
});

test('an unknown interaction channel stays present generally and absent from in-person results', () => {
  const { store } = makeStore();
  const created = store.recordInteraction({
    participantIds: ['7'],
    title: 'A conversation Hearth was told happened',
    channel: null,
    occurredAt: 900
  });
  assert.equal(created.ok, true);

  const allInteractions = store.interactions('7');
  assert.equal(allInteractions.length, 1);
  assert.equal(allInteractions[0].channel, null,
    'unknown is a real channel value and must survive an unfiltered read');
  assert.deepEqual(store.interactions('7', { channels: ['in_person'] }), [],
    'unknown contact cannot answer a question about when people met in person');
});

/* ── CalendarLink ───────────────────────────────────────────────────────── */

const makeLinks = (storage = memoryStorage()) => ({
  storage,
  links: Links.createCalendarLinkStore({ storage, now: () => 1_000, createId: (() => { let n = 0; return () => `lnk-${++n}`; })() })
});

test('a link is identified by the external event id, never by title or date', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', externalCalendarIdentifier: 'CAL-1' });
  assert.equal(links.byExternalId('EK-1').occurrenceId, 'occ-1');
  assert.equal(links.forOccurrence('occ-1').externalEventIdentifier, 'EK-1');
});

test('re-linking replaces, so a retried creation cannot leave two events behind', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1' });
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-2' });
  assert.equal(links.all().length, 1);
  assert.equal(links.forOccurrence('occ-1').externalEventIdentifier, 'EK-2');
});

test('a link with no external event cannot claim to be synced', () => {
  const { links } = makeLinks();
  const { link } = links.upsert({ occurrenceId: 'occ-1', syncStatus: 'synced' });
  assert.equal(link.syncStatus, Links.SYNC_STATUS.UNLINKED);
});

test('a newer external modification date is seen as an external change', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', lastKnownExternalModificationDate: 100, syncStatus: 'synced' });
  assert.equal(links.classifyExternalChange('occ-1', 500), Links.SYNC_STATUS.EXTERNALLY_MODIFIED);
});

test('an external change on top of an unsynced local change is a conflict', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', lastKnownExternalModificationDate: 100, syncStatus: 'locallyModified' });
  assert.equal(links.classifyExternalChange('occ-1', 500), Links.SYNC_STATUS.CONFLICT);
});

test('an unchanged modification date is not mistaken for a change', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', lastKnownExternalModificationDate: 100, syncStatus: 'synced' });
  assert.equal(links.classifyExternalChange('occ-1', 100), Links.SYNC_STATUS.SYNCED);
});

test('marking synced records the baseline the next comparison needs', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', syncStatus: 'pendingCreation' });
  links.markSynced('occ-1', { externalEventIdentifier: 'EK-9', externalCalendarIdentifier: 'CAL-9', externalModificationDate: 777 });
  const link = links.forOccurrence('occ-1');
  assert.equal(link.syncStatus, Links.SYNC_STATUS.SYNCED);
  assert.equal(link.externalEventIdentifier, 'EK-9');
  assert.equal(link.lastKnownExternalModificationDate, 777);
  assert.equal(link.lastSuccessfulSyncDate, 1_000);
});

test('unlinking forgets the event and keeps the record', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', syncStatus: 'synced' });
  links.unlink('occ-1');
  const link = links.forOccurrence('occ-1');
  assert.equal(link.externalEventIdentifier, null);
  assert.equal(link.syncStatus, Links.SYNC_STATUS.UNLINKED);
  assert.equal(links.all().length, 1);
});

test('links needing a person are reported, and writable ones are not', () => {
  const { links } = makeLinks();
  links.upsert({ occurrenceId: 'a', externalEventIdentifier: 'EK-1', syncStatus: 'conflict' });
  links.upsert({ occurrenceId: 'b', externalEventIdentifier: 'EK-2', syncStatus: 'readOnlyCalendar' });
  links.upsert({ occurrenceId: 'c', externalEventIdentifier: 'EK-3', syncStatus: 'synced' });
  assert.deepEqual(links.needingAttention().map(l => l.occurrenceId).sort(), ['a', 'b']);
});

test('a failed link write leaves the previous link intact', () => {
  const { storage, links } = makeLinks();
  links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-1', syncStatus: 'synced' });
  storage.failWrites = true;
  const result = links.upsert({ occurrenceId: 'occ-1', externalEventIdentifier: 'EK-2' });
  assert.equal(result.ok, false);
  assert.equal(links.forOccurrence('occ-1').externalEventIdentifier, 'EK-1');
});
