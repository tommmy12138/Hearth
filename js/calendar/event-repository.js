/* The only place in Hearth that talks to the calendar plugin.

   Everything above this file works in Hearth's own vocabulary and gets typed results back:
   `{ok:true, event}` or `{ok:false, reason}`. Nothing above it catches a plugin exception,
   inspects an error string, or knows that `description` is the field EventKit calls notes.

   Every failure is a named reason rather than a thrown error, because the layer above has
   to tell the user what did not happen. "Could not update Apple Calendar" is useless;
   "the event was deleted in Calendar" and "that calendar is read-only" lead somewhere. */
(function installCalendarEventRepository(root, factory) {
  const api = factory();
  if (root) root.HearthCalendarEventRepository = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function eventRepositoryFactory() {
  'use strict';

  const REASON = Object.freeze({
    UNAVAILABLE: 'unavailable',
    PERMISSION_DENIED: 'permissionDenied',
    READ_ONLY_CALENDAR: 'readOnlyCalendar',
    MISSING_EXTERNAL_EVENT: 'missingExternalEvent',
    // The calendar that held an event is not on the device right now, so nothing in it can be read.
    CALENDAR_UNAVAILABLE: 'calendarUnavailable',
    INVALID_INPUT: 'invalidInput',
    FAILED: 'failed'
  });

  /* Plugin errors arrive as strings. Matching on them is unpleasant but it is the only
     signal available, and guessing wrong here only ever costs a less specific message —
     never a wrong write. Anything unrecognised stays FAILED. */
  function mapError(error) {
    const message = String(error && (error.message || error.errorMessage || error) || '').toLowerCase();
    if (!message) return REASON.FAILED;
    if (/denied|unauthor|not permitted|no access|permission/.test(message)) return REASON.PERMISSION_DENIED;
    if (/read[- ]?only|immutable|cannot be modified|not writable/.test(message)) return REASON.READ_ONLY_CALENDAR;
    if (/not found|no event|does not exist|missing|invalid identifier/.test(message)) return REASON.MISSING_EXTERNAL_EVENT;
    return REASON.FAILED;
  }

  const num = value => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };

  /* One shape for a calendar event inside Hearth, whatever the plugin returns. `location`
     and `timeZone` are read because an open evening in another state is not an open
     evening; `lastModifiedDate` is read because it is the only basis for noticing that
     an event moved without Hearth. */
  function mapEvent(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const start = num(raw.startDate ?? raw.start);
    if (start === null) return null;
    const end = num(raw.endDate ?? raw.end);
    return {
      id: String(raw.id || raw.eventId || ''),
      calendarId: raw.calendarId ? String(raw.calendarId) : null,
      title: String(raw.title || raw.summary || '').trim(),
      location: raw.location ? String(raw.location).trim() : null,
      description: raw.description ? String(raw.description) : null,
      startDate: start,
      endDate: end === null || end <= start ? start + 3600000 : end,
      allDay: !!(raw.isAllDay ?? raw.allDay),
      timeZone: raw.timezone ? String(raw.timezone) : null,
      lastModifiedDate: num(raw.lastModifiedDate),
      isDetached: raw.isDetached === true
    };
  }

  function createCalendarEventRepository({ getPlugin } = {}) {
    if (typeof getPlugin !== 'function') throw new Error('createCalendarEventRepository requires getPlugin');
    const plugin = () => getPlugin();

    async function listInRange(fromMs, toMs) {
      const P = plugin();
      if (!P || typeof P.listEventsInRange !== 'function') return { ok: false, reason: REASON.UNAVAILABLE, events: [] };
      const from = num(fromMs), to = num(toMs);
      if (from === null || to === null || to <= from) return { ok: false, reason: REASON.INVALID_INPUT, events: [] };
      try {
        const r = await P.listEventsInRange({ from, to });
        const raw = (r && (r.result || r.events)) || [];
        return { ok: true, events: raw.map(mapEvent).filter(Boolean) };
      } catch (e) { return { ok: false, reason: mapError(e), events: [] }; }
    }

    /* EventKit has no "fetch one by id" in this plugin, so a linked event is found by
       looking in a window around where Hearth last believed it was. A miss is reported as
       MISSING_EXTERNAL_EVENT rather than an empty success — the difference decides whether
       Hearth re-links or tells the user their event is gone. */
    async function findById(externalEventIdentifier, { aroundMs, windowMs = 45 * 86400000 } = {}) {
      const centre = num(aroundMs) ?? Date.now();
      const result = await listInRange(centre - windowMs, centre + windowMs);
      if (!result.ok) return { ok: false, reason: result.reason };
      const event = result.events.find(e => e.id && e.id === String(externalEventIdentifier));
      return event ? { ok: true, event } : { ok: false, reason: REASON.MISSING_EXTERNAL_EVENT };
    }

    /* Is this event genuinely gone, or merely somewhere `findById` did not look?

       The distinction matters enormously now that a deleted calendar event deletes the
       Hearth plan with it. An event dragged eight months out is absent from the usual
       window and present in the calendar; treating that as a deletion would destroy a plan
       the user had just rescheduled. So this sweeps a year either side in slices, and any
       read failure anywhere in the sweep returns `ok:false` rather than a confident
       "gone" — an unreadable calendar must never look like an empty one.

       Nor may a missing calendar. An account signed out, a subscription switched off, a
       calendar still coming back after a restore: each takes every event in that calendar
       out of every read without a single read failing, and every plan in it would look
       deleted at once — and stay deleted when the calendar came back. So where Hearth knows
       which calendar held the event, a clean sweep proves a deletion only while that calendar
       is still on the device; otherwise it is an outage, `CALENDAR_UNAVAILABLE`. A link that
       never learned its calendar has only the sweep to go on, as it always did. */
    async function verifyExists(externalEventIdentifier, { aroundMs, calendarId = null } = {}) {
      const id = String(externalEventIdentifier || '');
      if (!id) return { ok: false, reason: REASON.INVALID_INPUT };
      const centre = num(aroundMs) ?? Date.now();
      const SLICE = 90 * 86400000;
      const SPAN = 400 * 86400000;
      for (let offset = -SPAN; offset < SPAN; offset += SLICE) {
        const result = await listInRange(centre + offset, centre + offset + SLICE);
        if (!result.ok) return { ok: false, reason: result.reason };
        const hit = result.events.find(e => e.id && e.id === id);
        if (hit) return { ok: true, exists: true, event: hit };
      }
      if (calendarId) {
        const listed = await listCalendars();
        if (!listed.ok) return { ok: false, reason: listed.reason };
        if (!listed.calendars.some(calendar => calendar.id === String(calendarId))) {
          return { ok: false, reason: REASON.CALENDAR_UNAVAILABLE };
        }
      }
      return { ok: true, exists: false };
    }

    async function create({ title, startDate, endDate, location, description, calendarId } = {}) {
      const P = plugin();
      if (!P || typeof P.createEvent !== 'function') return { ok: false, reason: REASON.UNAVAILABLE };
      const start = num(startDate), end = num(endDate);
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle || start === null || end === null || end <= start) return { ok: false, reason: REASON.INVALID_INPUT };
      try {
        const r = await P.createEvent({
          title: cleanTitle,
          startDate: start,
          endDate: end,
          location: String(location || '').trim() || undefined,
          description: String(description || '').trim() || undefined,
          calendarId: calendarId || undefined
        });
        const id = r && (r.id || r.result || r.eventId);
        return id ? { ok: true, externalEventIdentifier: String(id) } : { ok: false, reason: REASON.FAILED };
      } catch (e) { return { ok: false, reason: mapError(e) }; }
    }

    /* `span` decides how much of a recurring series a change touches. The plugin offers
       only THIS_EVENT and THIS_AND_FUTURE_EVENTS; there is no whole-series option, so a
       caller asking for one is refused rather than quietly given a narrower edit. */
    async function update(externalEventIdentifier, changes = {}, { span = 'thisEvent' } = {}) {
      const P = plugin();
      if (!P || typeof P.modifyEvent !== 'function') return { ok: false, reason: REASON.UNAVAILABLE };
      const id = String(externalEventIdentifier || '');
      if (!id) return { ok: false, reason: REASON.INVALID_INPUT };
      if (span === 'entireSeries') return { ok: false, reason: REASON.INVALID_INPUT, unsupported: 'entireSeries' };
      const payload = { id, span: span === 'thisAndFuture' ? 1 : 0 };
      if (changes.title !== undefined) payload.title = String(changes.title).trim();
      if (changes.startDate !== undefined) payload.startDate = num(changes.startDate);
      if (changes.endDate !== undefined) payload.endDate = num(changes.endDate);
      if (changes.location !== undefined) payload.location = String(changes.location || '').trim();
      if (changes.description !== undefined) payload.description = String(changes.description || '');
      if (changes.calendarId !== undefined) payload.calendarId = changes.calendarId;
      if (payload.startDate !== undefined && payload.endDate !== undefined
        && payload.startDate !== null && payload.endDate !== null && payload.endDate <= payload.startDate) {
        return { ok: false, reason: REASON.INVALID_INPUT };
      }
      try {
        await P.modifyEvent(payload);
        return { ok: true };
      } catch (e) { return { ok: false, reason: mapError(e) }; }
    }

    // Only ever reached through an explicitly confirmed command. Nothing calls it directly.
    async function remove(externalEventIdentifier, { span = 'thisEvent' } = {}) {
      const P = plugin();
      if (!P || typeof P.deleteEvent !== 'function') return { ok: false, reason: REASON.UNAVAILABLE };
      const id = String(externalEventIdentifier || '');
      if (!id) return { ok: false, reason: REASON.INVALID_INPUT };
      try {
        await P.deleteEvent({ id, span: span === 'thisAndFuture' ? 1 : 0 });
        return { ok: true };
      } catch (e) { return { ok: false, reason: mapError(e) }; }
    }

    async function listCalendars() {
      const P = plugin();
      if (!P || typeof P.listCalendars !== 'function') return { ok: false, reason: REASON.UNAVAILABLE, calendars: [] };
      try {
        const r = await P.listCalendars();
        const raw = (r && (r.result || r.calendars)) || [];
        return {
          ok: true,
          calendars: raw.filter(Boolean).map(c => ({
            id: String(c.id || ''),
            title: String(c.title || c.name || '').trim(),
            /* The colour the user's own calendar is drawn in. Read so Hearth can show a week
               that looks like their week — Work green stays green here. Absent on a platform
               or plugin version that does not report it, in which case Hearth colours nothing
               rather than inventing a scheme of its own. */
            color: typeof c.color === 'string' && c.color.trim() ? c.color.trim() : null,
            // Absent means unknown, and unknown is treated as writable until a write says otherwise.
            writable: c.isImmutable === true ? false : true
          })).filter(c => c.id)
        };
      } catch (e) { return { ok: false, reason: mapError(e), calendars: [] }; }
    }

    return Object.freeze({ listInRange, findById, verifyExists, create, update, remove, listCalendars, REASON });
  }

  return Object.freeze({ REASON, mapError, mapEvent, createCalendarEventRepository });
});
