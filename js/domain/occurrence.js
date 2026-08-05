/* The Occurrence: one commitment to spend time with someone, owned by Hearth.

   Tending, the Gathering, person profiles, notifications, and the agent all used to build
   their own idea of a plan from the `PLANS` array and whatever fields happened to be on
   it. That is why the same dinner could read one way on Tending and another inside a
   Gathering. There is one record now, and every surface reads it.

   The split with Apple Calendar is deliberate. The calendar owns schedule facts — when
   it starts, when it ends, where, which time zone, which calendar. Hearth owns what the
   time is *for*: who it is with, why it matters, what was promised, what to prepare, what
   to follow up on. None of that belongs in an event's notes field, where it would be
   readable by anything with calendar access and lost the moment the event is deleted.

   Storage is injected so this can be tested without a browser, and so the same store can
   sit on localStorage in the app and a Map in a test. */
(function installOccurrences(root, factory) {
  const api = factory();
  if (root) root.HearthOccurrences = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function occurrenceFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_occurrences_v1';
  const SCHEMA_VERSION = 1;

  /* Where a plan is in its life. `draft` and `proposed` deliberately write nothing to the
     calendar: exploring a Thursday is not the same as claiming it, and a Hearth that
     blocked out every evening the user considered would make the calendar useless. */
  const OCCURRENCE_STATUS = Object.freeze({
    DRAFT: 'draft',
    PROPOSED: 'proposed',
    AWAITING_RESPONSES: 'awaitingResponses',
    CONFIRMED: 'confirmed',
    COMPLETED: 'completed',
    CANCELLED: 'cancelled'
  });
  // Only these may own a calendar event. Everything earlier is still being decided.
  const CALENDAR_ELIGIBLE = Object.freeze([OCCURRENCE_STATUS.CONFIRMED, OCCURRENCE_STATUS.COMPLETED]);

  const OUTREACH_STATUS = Object.freeze({
    NONE: 'none',
    DRAFTED: 'drafted',
    SENT: 'sent',
    REPLIED: 'replied',
    NO_REPLY: 'noReply'
  });

  const CONFIRMATION_STATUS = Object.freeze({
    UNCONFIRMED: 'unconfirmed',
    CONFIRMED_BY_USER: 'confirmedByUser',
    DECLINED: 'declined'
  });

  const STATUS_VALUES = Object.freeze(Object.values(OCCURRENCE_STATUS));
  const OUTREACH_VALUES = Object.freeze(Object.values(OUTREACH_STATUS));
  const CONFIRMATION_VALUES = Object.freeze(Object.values(CONFIRMATION_STATUS));

  const uniqueIds = ids => [...new Set((Array.isArray(ids) ? ids : [])
    .filter(id => id !== null && id !== undefined && id !== '')
    .map(String))];
  const text = (value, max) => String(value ?? '').slice(0, max);
  /* `Number(null)` is 0 and `Number('')` is 0, so a plain Number.isFinite check turns
     "no time chosen yet" into midnight on 1 January 1970. An absent value has to be
     rejected before it is coerced. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const oneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;

  function defaultCreateId() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `occ-${c.randomUUID()}`;
    return `occ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  // The device zone is a fallback, never an assumption about an event that carries its own.
  function deviceTimeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch (e) { return 'UTC'; }
  }

  /* Anything read back from storage went through here first, so a hand-edited or
     partially-written record becomes a usable occurrence rather than throwing somewhere
     far away in a render. Unknown fields are dropped; a bad status falls back to draft,
     which is the state that can do the least. */
  function normalizeOccurrence(raw, { now = Date.now, createId = defaultCreateId } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const createdAt = finite(raw.createdAt, now());
    const start = finite(raw.startDate, null);
    const proposedEnd = finite(raw.endDate, null);
    // An end before its start is corrupt rather than meaningful; give it an hour.
    const end = start !== null && (proposedEnd === null || proposedEnd <= start)
      ? start + 3600000
      : proposedEnd;
    return {
      id: String(raw.id || createId()),
      schemaVersion: SCHEMA_VERSION,

      title: text(raw.title, 200),
      startDate: start,
      endDate: end,
      allDay: raw.allDay === true,
      timeZone: text(raw.timeZone, 80) || deviceTimeZone(),
      location: raw.location ? text(raw.location, 200) : null,

      participantIds: uniqueIds(raw.participantIds || raw.personIds).slice(0, 32),
      gatheringId: raw.gatheringId ? String(raw.gatheringId) : null,

      relationshipContext: raw.relationshipContext ? text(raw.relationshipContext, 1000) : null,
      intention: raw.intention ? text(raw.intention, 500) : null,
      preparationNotes: raw.preparationNotes ? text(raw.preparationNotes, 1000) : null,
      followUpActions: Array.isArray(raw.followUpActions)
        ? raw.followUpActions.filter(a => a && typeof a === 'object').map(a => ({
            id: String(a.id || createId()),
            text: text(a.text, 300),
            done: a.done === true
          })).slice(0, 32)
        : [],

      outreachStatus: oneOf(raw.outreachStatus, OUTREACH_VALUES, OUTREACH_STATUS.NONE),
      confirmationStatus: oneOf(raw.confirmationStatus, CONFIRMATION_VALUES, CONFIRMATION_STATUS.UNCONFIRMED),
      lifecycleStatus: oneOf(raw.lifecycleStatus, STATUS_VALUES, OCCURRENCE_STATUS.DRAFT),

      // Kept so a migrated record can still be traced back to the plan it came from.
      legacyPlanId: raw.legacyPlanId ? String(raw.legacyPlanId) : null,

      createdAt,
      updatedAt: finite(raw.updatedAt, createdAt)
    };
  }

  /* A plan as it exists today, read as an occurrence.

     `when` on a plan is free text — "Thursday evening", "this week", sometimes a real
     timestamp. Only a genuine timestamp becomes a startDate; everything else stays a
     draft with no time, which is the honest reading. Inventing a Thursday from the word
     "Thursday" is exactly the kind of guess that would then get written to a calendar. */
  function occurrenceFromPlan(plan, options = {}) {
    if (!plan || typeof plan !== 'object') return null;
    const exact = finite(plan.whenTimestamp, null) ?? null;
    const startDate = Number.isFinite(exact) && exact > 0 ? exact : null;
    const durationMinutes = finite(plan.durationMinutes, 60);
    const participants = plan.personIds && plan.personIds.length
      ? plan.personIds
      : (plan.personId !== undefined && plan.personId !== null ? [plan.personId] : []);
    /* A plan that was completed or released is not suddenly a draft. Anything with a real
       time that has not been closed is confirmed — it already had a date the user chose. */
    const lifecycle = plan.state === 'completed' || plan.state === 'reflected'
      ? OCCURRENCE_STATUS.COMPLETED
      : plan.state === 'released'
        ? OCCURRENCE_STATUS.CANCELLED
        : startDate === null
          ? OCCURRENCE_STATUS.DRAFT
          : OCCURRENCE_STATUS.CONFIRMED;
    return normalizeOccurrence({
      id: options.createId ? options.createId() : undefined,
      legacyPlanId: plan.id,
      title: plan.what || plan.title || 'Time together',
      startDate,
      endDate: startDate === null ? null : startDate + durationMinutes * 60000,
      location: plan.location || null,
      participantIds: participants,
      gatheringId: plan.groupActivity ? (plan.groupKey || null) : null,
      relationshipContext: plan.reason || null,
      intention: plan.what || null,
      outreachStatus: plan.state === 'awaiting_response' ? OUTREACH_STATUS.SENT : OUTREACH_STATUS.NONE,
      confirmationStatus: plan.state === 'confirmed' ? CONFIRMATION_STATUS.CONFIRMED_BY_USER : CONFIRMATION_STATUS.UNCONFIRMED,
      lifecycleStatus: lifecycle,
      createdAt: finite(plan.planned, undefined)
    }, options);
  }

  function createOccurrenceStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createOccurrenceStore requires a storage adapter with read and write');
    }
    let records = null;

    function load() {
      if (records) return records;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); }
      catch (e) { parsed = null; }
      const list = parsed && Array.isArray(parsed.occurrences) ? parsed.occurrences : [];
      records = list.map(r => normalizeOccurrence(r, { now, createId })).filter(Boolean);
      return records;
    }
    // Persistence failing must not take the in-memory record with it; the caller is told.
    function persist() {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, savedAt: now(), occurrences: load() });
      return storage.write(storageKey, payload) !== false;
    }

    const all = () => load().slice();
    const find = id => load().find(o => String(o.id) === String(id)) || null;
    const forPerson = personId => load().filter(o => o.participantIds.includes(String(personId)));
    const linkable = () => load().filter(o => CALENDAR_ELIGIBLE.includes(o.lifecycleStatus) && o.startDate !== null);

    function create(input) {
      const occurrence = normalizeOccurrence({ ...input, createdAt: now(), updatedAt: now() }, { now, createId });
      if (!occurrence) return { ok: false, reason: 'invalid_occurrence' };
      load().push(occurrence);
      if (!persist()) {
        load().pop();
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, occurrence };
    }

    /* Patches are merged onto the stored record, never onto a caller's stale copy, so two
       surfaces editing different fields of the same occurrence cannot erase each other. */
    function update(id, patch) {
      const list = load();
      const index = list.findIndex(o => String(o.id) === String(id));
      if (index === -1) return { ok: false, reason: 'not_found' };
      const previous = list[index];
      const merged = normalizeOccurrence({ ...previous, ...(patch || {}), id: previous.id, createdAt: previous.createdAt, updatedAt: now() }, { now, createId });
      if (!merged) return { ok: false, reason: 'invalid_occurrence' };
      list[index] = merged;
      if (!persist()) {
        list[index] = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, occurrence: merged, previous };
    }

    /* Cancelling is a state, not a deletion. What happens to any linked calendar event is
       a separate decision the user makes, and it is never taken from here. */
    function cancel(id) {
      return update(id, { lifecycleStatus: OCCURRENCE_STATUS.CANCELLED });
    }

    /* Actually remove the record. Only the sync coordinator calls this, and only when the
       calendar it mirrors is confirmed to no longer hold the event — the calendar and
       Hearth are meant to be one shared time layer, so an event deleted there is a plan
       that no longer exists here either.

       Memories are untouched by this. They live in their own store keyed by person, not
       by occurrence, so removing a plan never removes what was remembered about it. */
    function remove(id) {
      const list = load();
      const index = list.findIndex(o => String(o.id) === String(id));
      if (index === -1) return { ok: false, reason: 'not_found' };
      const [removed] = list.splice(index, 1);
      if (!persist()) {
        list.splice(index, 0, removed);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, removed };
    }

    /* One-time adoption of existing plans. Idempotent by `legacyPlanId`, so running it
       again after a partial write adds only what is missing rather than duplicating a
       person's whole week. */
    function migrateFromPlans(plans) {
      const list = load();
      const seen = new Set(list.map(o => o.legacyPlanId).filter(Boolean));
      const added = [];
      (Array.isArray(plans) ? plans : []).forEach(plan => {
        if (!plan || plan.id === undefined || seen.has(String(plan.id))) return;
        const occurrence = occurrenceFromPlan(plan, { now, createId });
        if (!occurrence) return;
        seen.add(String(plan.id));
        list.push(occurrence);
        added.push(occurrence);
      });
      if (!added.length) return { ok: true, added: 0, occurrences: [] };
      if (!persist()) {
        added.forEach(o => {
          const i = list.indexOf(o);
          if (i !== -1) list.splice(i, 1);
        });
        return { ok: false, reason: 'persistence_failed', added: 0, occurrences: [] };
      }
      return { ok: true, added: added.length, occurrences: added };
    }

    const reload = () => { records = null; return load().length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, find, forPerson, linkable,
      create, update, cancel, remove, migrateFromPlans, reload
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION,
    OCCURRENCE_STATUS, OUTREACH_STATUS, CONFIRMATION_STATUS, CALENDAR_ELIGIBLE,
    normalizeOccurrence, occurrenceFromPlan, createOccurrenceStore, deviceTimeZone
  });
});
