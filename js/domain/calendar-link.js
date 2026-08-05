/* The link between one Hearth occurrence and one Apple Calendar event.

   Kept as its own record rather than a field on the occurrence, because the two have
   different lifetimes and different owners. An occurrence survives the calendar being
   disconnected, an event being deleted in Apple Calendar, or permission being revoked;
   the link is the part that can go stale, and isolating it means a broken link never
   endangers the relationship data around it.

   Identity is the external event identifier and its calendar identifier, never the title,
   date, or participants. Those all change — a rescheduled dinner is the same event — and
   matching on them is how an integration ends up linking to the wrong thing.

   `lastKnownExternalModificationDate` is the whole basis of conflict detection: it records
   what Hearth last saw, so a later `lastModifiedDate` from EventKit means the event moved
   under us, and can be told apart from a change Hearth itself made. */
(function installCalendarLinks(root, factory) {
  const api = factory();
  if (root) root.HearthCalendarLinks = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function calendarLinkFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_calendar_links_v1';
  const SCHEMA_VERSION = 1;

  const SYNC_STATUS = Object.freeze({
    UNLINKED: 'unlinked',
    PENDING_CREATION: 'pendingCreation',
    SYNCED: 'synced',
    EXTERNALLY_MODIFIED: 'externallyModified',
    LOCALLY_MODIFIED: 'locallyModified',
    CONFLICT: 'conflict',
    PERMISSION_DENIED: 'permissionDenied',
    MISSING_EXTERNAL_EVENT: 'missingExternalEvent',
    READ_ONLY_CALENDAR: 'readOnlyCalendar',
    FAILED: 'failed'
  });
  const STATUS_VALUES = Object.freeze(Object.values(SYNC_STATUS));

  /* States where Hearth still believes it owns a usable external event. Everything else
     needs the user before Hearth writes again — pushing into a conflict or a read-only
     calendar is how one side silently overwrites the other. */
  const WRITABLE = Object.freeze([SYNC_STATUS.SYNCED, SYNC_STATUS.LOCALLY_MODIFIED]);
  const NEEDS_USER = Object.freeze([
    SYNC_STATUS.CONFLICT,
    SYNC_STATUS.MISSING_EXTERNAL_EVENT,
    SYNC_STATUS.READ_ONLY_CALENDAR,
    SYNC_STATUS.PERMISSION_DENIED
  ]);

  /* `Number(null)` is 0, so a plain Number.isFinite check would record "never seen a
     modification date" as the epoch — and an epoch baseline makes every real event look
     externally modified. An absent value has to be rejected before it is coerced. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const oneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;

  function defaultCreateId() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `lnk-${c.randomUUID()}`;
    return `lnk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function normalizeLink(raw, { now = Date.now, createId = defaultCreateId } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.occurrenceId === undefined || raw.occurrenceId === null || raw.occurrenceId === '') return null;
    const external = String(raw.externalEventIdentifier || '').slice(0, 256);
    return {
      id: String(raw.id || createId()),
      schemaVersion: SCHEMA_VERSION,
      occurrenceId: String(raw.occurrenceId),
      externalCalendarIdentifier: String(raw.externalCalendarIdentifier || '').slice(0, 256) || null,
      externalEventIdentifier: external || null,
      lastKnownExternalModificationDate: finite(raw.lastKnownExternalModificationDate, null),
      lastSuccessfulSyncDate: finite(raw.lastSuccessfulSyncDate, null),
      // A link with no external event cannot be anything but unlinked, whatever it claims.
      syncStatus: external
        ? oneOf(raw.syncStatus, STATUS_VALUES, SYNC_STATUS.SYNCED)
        : oneOf(raw.syncStatus, [SYNC_STATUS.UNLINKED, SYNC_STATUS.PENDING_CREATION, SYNC_STATUS.FAILED, SYNC_STATUS.PERMISSION_DENIED], SYNC_STATUS.UNLINKED),
      lastError: raw.lastError ? String(raw.lastError).slice(0, 200) : null,
      createdAt: finite(raw.createdAt, now()),
      updatedAt: finite(raw.updatedAt, now())
    };
  }

  function createCalendarLinkStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createCalendarLinkStore requires a storage adapter with read and write');
    }
    let records = null;

    function load() {
      if (records) return records;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); }
      catch (e) { parsed = null; }
      const list = parsed && Array.isArray(parsed.links) ? parsed.links : [];
      records = list.map(r => normalizeLink(r, { now, createId })).filter(Boolean);
      return records;
    }
    function persist() {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, savedAt: now(), links: load() });
      return storage.write(storageKey, payload) !== false;
    }

    const all = () => load().slice();
    const forOccurrence = occurrenceId => load().find(l => String(l.occurrenceId) === String(occurrenceId)) || null;
    const byExternalId = externalEventIdentifier => load()
      .find(l => l.externalEventIdentifier && l.externalEventIdentifier === String(externalEventIdentifier)) || null;
    const needingAttention = () => load().filter(l => NEEDS_USER.includes(l.syncStatus));

    /* One link per occurrence. Re-linking replaces rather than appends, which is what
       stops a retried creation from leaving Hearth pointing at two events — the duplicate
       calendar entry is the classic failure of this kind of integration. */
    function upsert(input) {
      const link = normalizeLink({ ...input, updatedAt: now() }, { now, createId });
      if (!link) return { ok: false, reason: 'invalid_link' };
      const list = load();
      const index = list.findIndex(l => String(l.occurrenceId) === String(link.occurrenceId));
      const previous = index === -1 ? null : list[index];
      if (previous) link.createdAt = previous.createdAt;
      if (index === -1) list.push(link); else list[index] = link;
      if (!persist()) {
        if (index === -1) list.pop(); else list[index] = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, link, previous };
    }

    function setStatus(occurrenceId, syncStatus, extra = {}) {
      const existing = forOccurrence(occurrenceId);
      if (!existing) return { ok: false, reason: 'not_found' };
      return upsert({ ...existing, ...extra, syncStatus });
    }

    /* Records a completed round trip: what Hearth wrote is what the calendar now holds,
       and the modification date it saw becomes the baseline for the next comparison. */
    function markSynced(occurrenceId, { externalEventIdentifier, externalCalendarIdentifier, externalModificationDate } = {}) {
      const existing = forOccurrence(occurrenceId);
      if (!existing) return { ok: false, reason: 'not_found' };
      return upsert({
        ...existing,
        externalEventIdentifier: externalEventIdentifier || existing.externalEventIdentifier,
        externalCalendarIdentifier: externalCalendarIdentifier || existing.externalCalendarIdentifier,
        lastKnownExternalModificationDate: finite(externalModificationDate, existing.lastKnownExternalModificationDate),
        lastSuccessfulSyncDate: now(),
        syncStatus: SYNC_STATUS.SYNCED,
        lastError: null
      });
    }

    /* Unlinking forgets the external event and keeps the occurrence. It never deletes
       anything in Apple Calendar; that is a separate, separately confirmed act. */
    function unlink(occurrenceId) {
      const existing = forOccurrence(occurrenceId);
      if (!existing) return { ok: false, reason: 'not_found' };
      return upsert({
        ...existing,
        externalEventIdentifier: null,
        externalCalendarIdentifier: null,
        lastKnownExternalModificationDate: null,
        syncStatus: SYNC_STATUS.UNLINKED,
        lastError: null
      });
    }

    /* Did the event move under us? A modification date newer than the one Hearth recorded
       means someone else edited it. Combined with an unsynced local change that is a
       conflict; on its own it is simply news, and the external value wins. */
    function classifyExternalChange(occurrenceId, externalModificationDate) {
      const link = forOccurrence(occurrenceId);
      if (!link || !link.externalEventIdentifier) return SYNC_STATUS.UNLINKED;
      const seen = finite(externalModificationDate, null);
      const known = link.lastKnownExternalModificationDate;
      const movedExternally = seen !== null && known !== null && seen > known;
      if (!movedExternally) return link.syncStatus;
      return link.syncStatus === SYNC_STATUS.LOCALLY_MODIFIED
        ? SYNC_STATUS.CONFLICT
        : SYNC_STATUS.EXTERNALLY_MODIFIED;
    }

    const reload = () => { records = null; return load().length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, forOccurrence, byExternalId, needingAttention,
      upsert, setStatus, markSynced, unlink, classifyExternalChange, reload
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION, SYNC_STATUS, WRITABLE, NEEDS_USER,
    normalizeLink, createCalendarLinkStore
  });
});
