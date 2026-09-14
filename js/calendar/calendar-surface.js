/* The calendar Hearth opens when you ask for it, and not before.

   Tending stays the warm relationship home and the Gathering stays about people; neither
   shows a grid until the user taps for one. That is the whole reason this is a sheet
   rather than a screen: opening it suspends what you were doing instead of replacing it,
   and closing it puts you back exactly where you were, with the Gathering draft, the
   chosen people, and the scroll position all still there — a calendar that costs you your
   half-made plan is one you stop opening.

   Presented as a `.sheet` so it inherits the drag-to-dismiss gesture and the shell's
   inert/aria handling rather than inventing a second modal system.

   Two modes. From Tending it inspects: what is on the week, which of it is Hearth's, and
   where a plan could go. From a Gathering it chooses: a held time returns to the draft
   and writes nothing, because picking a Thursday is not claiming it.

   In both modes the day is directly editable, the way a calendar is. Press and hold an
   empty stretch to make something there; press and hold an event to lift it and move it;
   drag either end to change how long it lasts; tap it to open it. A form that asks you to
   leave the day in order to describe a time on it is a form asking you to hold the day in
   your head, which is the one thing Hearth exists not to make you do. */
(function installCalendarSurface(root) {
  'use strict';
  if (!root || !root.document) return;

  const doc = root.document;
  const q = id => doc.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DAY = 86400000;

  let wired = null;      // the domain stack, built lazily so load order cannot matter
  let session = null;    // {mode, source, draft, onPick, selectedDay, returnFocus}
  /* Where the calendar is painting. One session exists at a time, so this is the one
     element the whole surface draws into: the modal sheet, or Plan's root. */
  const SHEET_BODY = 'hearthCalendarBody';
  const ROOT_BODY = 'hearthPlanBody';
  const hostId = () => (session && session.mode === 'root') ? ROOT_BODY : SHEET_BODY;
  /* A Plan root set aside while a modal calendar is up — choosing a time inside a Gathering
     opens the sheet, and the sheet and the root cannot both be painting. Plan is handed
     back exactly as it was when the sheet closes. */
  let suspendedRoot = false;
  /* Where Plan was when the user last stepped away from it, for this session and no
     further: the day they were reading, the month behind it, how far apart they had pulled
     the hours, and any event they were half-way through writing. Nothing is persisted — a
     selected day that survived a relaunch would be Hearth deciding which day mattered. */
  let planMemory = null;
  /* How many plans of Hearth's own the loaded span holds. It decides whether a calendar
     that cannot be read may take the day: with nothing of the user's to show, the trouble
     is the whole answer; with their own plans on the screen, it is a sentence beside them. */
  let ownedInSpan = 0;
  const HEARTH_ONLY = 'hearth:';

  /* localStorage behind the storage adapter the stores expect, going through the app's
     own quota-aware writer so a full device fails the same way everywhere else. */
  const storage = {
    read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
    write(key, value) {
      if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
      try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
    }
  };

  /* What Hearth writes into the calendar event's notes.

     Names, not ids, because the notes are for a human reading their own calendar — and
     first names only, since a full name adds nothing to someone reading their own week
     and widens what a shared or synced calendar carries. The intention is included when
     there is one; the private reasoning behind a plan is not, because "why this person
     has been on your mind" is a different kind of sentence from "what we are doing".

     Anything written here travels wherever the user's calendar syncs. That is the point
     of one shared layer, and it is why the permission copy says so plainly. */
  function describeOccurrence(occurrence) {
    if (!occurrence) return '';
    const people = (root.PEOPLE || [])
      .filter(p => (occurrence.participantIds || []).includes(String(p.id)))
      .map(p => String(p.name || '').split(' ')[0])
      .filter(Boolean);
    const lines = [];
    if (people.length === 1) lines.push(`With ${people[0]}.`);
    else if (people.length === 2) lines.push(`With ${people[0]} and ${people[1]}.`);
    else if (people.length > 2) lines.push(`With ${people.slice(0, -1).join(', ')}, and ${people[people.length - 1]}.`);
    if (occurrence.intention) lines.push(String(occurrence.intention));
    if (Array.isArray(occurrence.followUpActions)) {
      const open = occurrence.followUpActions.filter(a => a && !a.done && a.text).map(a => `· ${a.text}`);
      if (open.length) lines.push(open.join('\n'));
    }
    if (!lines.length) return '';
    return lines.join('\n\n') + '\n\nKept by Hearth.';
  }

  function build() {
    if (wired) return wired;
    const O = root.HearthOccurrences, L = root.HearthCalendarLinks,
      R = root.HearthCalendarEventRepository, A = root.HearthCalendarAuthorization,
      S = root.HearthCalendarSync, C = root.HearthCommands, B = root.HearthPlanBridge;
    if (!O || !L || !R || !A || !S || !C) return null;
    const getPlugin = () => {
      const P = root.Capacitor && root.Capacitor.Plugins;
      return P ? (P.CapacitorCalendar || P.Calendar || null) : null;
    };
    const occurrences = O.createOccurrenceStore({ storage });
    const links = L.createCalendarLinkStore({ storage });
    const events = R.createCalendarEventRepository({ getPlugin });
    const authorization = A.createCalendarAuthorizationService({ getPlugin });
    const emit = (type, detail) => { try { root.HearthEvents && root.HearthEvents.emit && root.HearthEvents.emit(type, detail); } catch (e) {} };
    const sync = S.createCalendarSyncCoordinator({
      occurrences, links, events, authorization, emit,
      linkStatus: L.SYNC_STATUS, occurrenceStatus: O.OCCURRENCE_STATUS,
      describeOccurrence
    });
    /* The join between the plan every screen renders and the occurrence the command layer
       owns. Built here because it needs both stores, and exposed on the stack so app.js
       can reconcile at boot without reaching into either. */
    const planBridge = B ? B.createPlanBridge({
      occurrences, links,
      plans: () => root.PLANS || [],
      persistPlans: () => (typeof root.savePlans === 'function' ? root.savePlans() !== false : false),
      lifecycleOf: O.planLifecycle
    }) : null;
    const projectPlan = occurrenceId => {
      if (!planBridge) return;
      try {
        if (planBridge.projectToPlan(occurrenceId).projected) {
          root.HearthStateSync?.refresh?.('people', 'hearth', 'gathering', 'notifications');
        }
      } catch (e) { /* the occurrence is already saved; a stale card is not worth throwing over */ }
    };

    const commands = C.createHearthCommandService({
      occurrences, links, sync, emit,
      formatTime: ms => new Date(ms).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' }),
      confirm: ask,
      onChanged: projectPlan
    });
    wired = { occurrences, links, events, authorization, sync, commands, planBridge, getPlugin, reviewed };
    root.HearthCalendarStack = wired;
    return wired;
  }

  /* A confirmation the user has already given, in a Hearth surface, for exactly this write.

     The calendar export sheet *is* the review: it shows the title, the day, the time, the
     length, the location and the people, and the user presses a button that says what will
     happen. Putting a second browser confirm on top of that would not add a decision — it
     would train the user to dismiss the one that matters.

     So a Hearth surface may hand its own answer down, and this is deliberately narrow
     about it. The ticket is single-use, it is cleared the moment the task settles however
     it settles, and it lives in this closure — the agent's tools reach `stack.commands`,
     never this. The kernel's own confirmation tier is upstream of all of it and is
     untouched: a model asking for a calendar write is still parked until a person answers.

     Spoken assent is still not approval. This is a button, pressed by a person, in Hearth. */
  let reviewedTicket = null;
  async function reviewed(reason, task) {
    /* One at a time. Two overlapping reviews would have the inner one's cleanup drop the
       outer one's ticket, and the confirmation the user was owed would be skipped by the
       wrong command. There is no legitimate nesting here, so the second caller simply runs
       without a ticket and gets the ordinary question. */
    if (reviewedTicket) return task();
    const ticket = { reason: String(reason || 'reviewed_in_hearth') };
    reviewedTicket = ticket;
    try { return await task(); }
    finally { if (reviewedTicket === ticket) reviewedTicket = null; }
  }

  /* Every external calendar mutation passes through here. Deliberately a plain confirm
     for the paths that have no review of their own: the promise that matters is that the
     user sees the sentence and agrees to it, and a prettier sheet can replace this without
     any caller changing. */
  function ask({ summary }) {
    if (reviewedTicket) { reviewedTicket = null; return Promise.resolve(true); }
    try { return Promise.resolve(root.confirm(String(summary || 'Update your calendar?'))); }
    catch (e) { return Promise.resolve(false); }
  }

  const startOfDay = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const startOfWeek = ms => { const d = new Date(ms); d.setDate(d.getDate() - d.getDay()); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const fmtTime = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const startOfMonth = ms => { const d = new Date(ms); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addMonths = (ms, n) => { const d = new Date(ms); d.setDate(1); d.setMonth(d.getMonth() + n); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const monthLabel = ms => new Date(ms).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const monthName = ms => new Date(ms).toLocaleDateString([], { month: 'long' });
  const longDay = ms => new Date(ms).toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  /* What a day is called, when the day is the one you are standing in.

     The heading over the timeline read "Thursday, September 10, 2026" whichever day it was,
     including today — so the one fact a person opens a calendar already knowing was the only
     one it would not say, and the difference between today and next Thursday had to be worked
     out from a small ember ring in the strip above. Tomorrow and yesterday are named for the
     same reason; every other day keeps its full date, because that is what it needs. */
  const dayHeading = ms => {
    const day = startOfDay(ms);
    const today = startOfDay(Date.now());
    const shortDay = new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    if (day === today) return `Today · ${shortDay}`;
    if (day === addDays(today, 1)) return `Tomorrow · ${shortDay}`;
    if (day === addDays(today, -1)) return `Yesterday · ${shortDay}`;
    return longDay(ms);
  };
  const reduceMotion = () => { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };
  const round = n => Math.round(n * 1000) / 1000;
  const dateInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const timeInput = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  /* A date field and a time field back into one local instant. Rejects a wall-clock time
     that does not exist — the hour a spring-forward day skips — rather than letting the
     engine quietly slide it an hour, which would put an event somewhere the user did not
     ask for and could not see they had asked for. */
  function parseLocal(dateStr, timeStr) {
    const d = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(dateStr || ''));
    const t = /^(\d{1,2}):(\d{2})/.exec(String(timeStr || ''));
    if (!d || !t) return null;
    const [year, month, day, hour, minute] = [+d[1], +d[2], +d[3], +t[1], +t[2]];
    const made = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (made.getFullYear() !== year || made.getMonth() !== month - 1 || made.getDate() !== day
      || made.getHours() !== hour || made.getMinutes() !== minute) return null;
    return made.getTime();
  }

  /* Direct manipulation, and the few numbers that make it feel like a hand rather than a
     form. The hold is long enough that reading the day by dragging it never turns into
     rearranging it by accident, and short enough that "press and hold" is a gesture rather
     than a wait. Times land on the quarter hour because nobody means 6:37. */
  const SNAP_HOURS = 0.25;
  const LONG_PRESS_MS = 400;
  const DRAG_TOLERANCE = 12;     // px of travel that turns a press into a scroll
  const NEW_EVENT_HOURS = 1;
  const NOTICE_MS = 8000;
  const snapHour = h => Math.round(h / SNAP_HOURS) * SNAP_HOURS;
  const haptic = kind => { try { doc.dispatchEvent(new root.CustomEvent('hearth:native-feedback', { detail: { kind: kind || 'light' } })); } catch (e) {} };

  /* What went wrong, in words that lead somewhere. "Could not update your calendar" tells
     a user nothing they can act on; "that calendar can't be changed from here" tells them
     to open the event in Calendar, and "Hearth doesn't have permission" tells them where
     to go. Anything unrecognised falls back to the honest general sentence. */
  const REASON_COPY = {
    unavailable: 'Editing your calendar is only available in the iOS app.',
    permissionDenied: 'Hearth does not have permission to change your calendar.',
    readOnlyCalendar: 'That calendar cannot be changed from here.',
    missingExternalEvent: 'That event is no longer in your calendar.',
    invalidInput: 'That time does not work.',
    conflict: 'This event also changed in Apple Calendar. Open it there to settle the difference.',
    not_found: 'Hearth could not find that plan.',
    answered: 'You told Hearth how this one went, so it keeps its day. Nothing was changed. You can make a new plan for another day.',
    failed: 'Your calendar could not be changed just now. Nothing was altered.'
  };
  const sayReason = reason => REASON_COPY[reason] || REASON_COPY.failed;

  /* One read per day, kept for as long as the sheet is open. Moving between days in a
     month you have already looked at should not make the calendar go quiet again. */
  let dayCache = new Map();
  /* Which span of days that cache actually covers. A day with nothing on it has no entry
     in `dayCache`, so "no entry" alone cannot tell a free day from an unread one — and
     Hearth must never answer "open" for a day it has not read. */
  let cacheRange = null;

  async function loadRange(fromMs, toMs) {
    const stack = build();
    if (!stack) return { ok: false, reason: 'unavailable', events: [] };
    if (!(await stack.authorization.canRead())) {
      /* Which of the four it is. "Not asked yet", "you said no", "your device does not
         allow it" and "this build has no calendar at all" are different sentences, and only
         one of them has anything the user can do about it. They were all "no access" while
         this was a sheet somebody opened on purpose; a place they arrive at has to say
         which. Read only on the way out, so the ordinary path costs nothing extra. */
      let access = null;
      try { access = await stack.authorization.status(); } catch (e) {}
      return { ok: false, reason: 'no_access', access, events: [] };
    }
    const result = await stack.events.listInRange(fromMs, toMs);
    if (!result.ok) return { ok: false, reason: result.reason, events: [] };
    // Mark which of these Hearth is already keeping in step with.
    const linked = new Set(stack.links.all().map(l => l.externalEventIdentifier).filter(Boolean));
    return {
      ok: true,
      events: result.events
        .sort((a, b) => a.startDate - b.startDate)
        .map(e => ({ ...e, hearth: linked.has(e.id) }))
    };
  }

  /* Everything Hearth itself is holding in this span, drawn as blocks the day can show.

     This surface has only ever read EventKit, which was right while it was a sheet somebody
     opened to look at their week. It is a place now, and a place that shows nothing at all
     because the phone's calendar is switched off would be a screen that lies: the plans the
     user reviewed and Hearth kept are still real, still theirs, and still the answer to
     "what is ahead". So the canonical occurrence store is read too, beside whatever the
     calendar returned — or on its own, when it returned nothing.

     Strictly a read, through the store the rest of Hearth writes through. Nothing here
     creates, links, or modifies anything, and selecting Plan has never written a record.

     An occurrence that already owns a calendar event is left out when that event came back
     from the read, because it is already on the day wearing `hearth: true`. When the read
     failed, or succeeded without it — its calendar off the device, which EventKit reports by
     leaving the events out rather than by failing — it is not on the day at all, so Hearth
     draws its own copy: hiding it would mean an integration failure had erased a plan. */
  function hearthOwnedInRange(fromMs, toMs, externalRead) {
    const stack = build();
    if (!stack) return [];
    let alreadyDrawn = new Set();
    if (externalRead && externalRead.ok) {
      try {
        const returned = new Set((externalRead.events || []).map(e => String(e.id)));
        alreadyDrawn = new Set(stack.links.all()
          .filter(l => l && l.externalEventIdentifier && returned.has(String(l.externalEventIdentifier)))
          .map(l => String(l.occurrenceId)));
      } catch (e) { /* an unreadable link table is not a reason to hide a plan */ }
    }
    let scheduled = [];
    try { scheduled = stack.occurrences.scheduled({ from: fromMs, to: toMs, limit: 50 }); } catch (e) { return []; }
    return scheduled
      .filter(o => o && o.startDate !== null && !alreadyDrawn.has(String(o.id)))
      .map(o => ({
        id: HEARTH_ONLY + o.id,
        calendarId: null,
        title: o.title || 'A plan',
        location: o.location || null,
        description: describeOccurrence(o),
        startDate: o.startDate,
        endDate: (o.endDate !== null && o.endDate > o.startDate) ? o.endDate : o.startDate + 3600000,
        allDay: false,
        timeZone: o.timeZone || null,
        lastModifiedDate: null,
        isDetached: false,
        hearth: true,
        hearthOnly: true
      }));
  }

  /* Hearth's own Calendar switch, which is a different question from iOS's permission.

     Somebody who turned Calendar off in Settings has not been refused anything — they said
     no, and Plan should say so in those words and offer the way back rather than reporting
     it as a missing permission. A device with no storage at all falls through to the real
     permission check, because that is the more honest of the two answers. */
  const calendarConnected = () => {
    try { return root.localStorage.getItem('hearth_calendar_context') === 'on'; }
    catch (e) { return true; }
  };

  async function loadMonth(monthStart) {
    const from = monthStart - 7 * DAY;
    const to = addMonths(monthStart, 1) + 7 * DAY;
    /* Arriving at Plan asks iOS for nothing. Selecting a destination is not consent, so
       with Hearth's own switch off the plugin is not reached at all — and what Hearth is
       keeping is still drawn below. The sheet is deliberately unchanged: it is opened on
       purpose, from a Gathering, to choose a time. */
    const result = (session && session.mode === 'root' && !calendarConnected())
      ? { ok: false, reason: 'disconnected', events: [] }
      : await loadRange(from, to);
    const owned = hearthOwnedInRange(from, to, result);
    ownedInSpan = owned.length;
    /* A failed read with nothing of Hearth's own behind it leaves the cache empty and
       unclaimed, exactly as before: a day Hearth has not read must never be able to say it
       is free. With the user's own plans to show, the span is cached so they can be drawn,
       and `paint` keeps the day from claiming to be empty on the strength of it. */
    if (!result.ok && !owned.length) return result;
    dayCache = new Map();
    cacheRange = { from: startOfDay(from), to: startOfDay(to) };
    (result.ok ? result.events : []).concat(owned)
      .sort((a, b) => a.startDate - b.startDate)
      .forEach(e => {
        const key = startOfDay(e.startDate);
        if (!dayCache.has(key)) dayCache.set(key, []);
        dayCache.get(key).push(e);
      });
    return result;
  }

  const eventsOn = dayStart => (dayCache.get(dayStart) || []);
  const timedEventsOn = dayStart => eventsOn(dayStart).filter(e => !e.allDay);

  /* Where something could actually go on a day.

     Two questions, not one: is there room, and does the hour suit the thing? A free eight
     in the evening is not an answer to lunch, and a Hearth that offered one would be
     confidently useless. So a caller can name the hours an activity belongs in and how long
     it takes, and the search happens inside those hours. With nothing named, the day offers
     the same two evening windows it always has.

     Same restraint as the rest of Hearth either way: one opening per range, earliest first,
     so the user chooses between a few real openings rather than reading a grid of them. And
     it says nothing about whether an opening is reachable — the events around it are shown,
     and named in the label, so the user can tell. */
  const DEFAULT_WINDOWS = [[17.5, 19], [19, 20.5]];
  const DEFAULT_WINDOW_MINUTES = 90;
  function openWindows(dayStart, events, prefer) {
    const ranges = prefer && Array.isArray(prefer.windows) && prefer.windows.length ? prefer.windows : DEFAULT_WINDOWS;
    const minutes = prefer && Number(prefer.minutes) > 0 ? Number(prefer.minutes) : DEFAULT_WINDOW_MINUTES;
    const need = minutes * 60000;
    const step = SNAP_HOURS * 3600000;
    const windows = [];
    ranges.forEach(range => {
      const from = atHour(dayStart, Math.max(0, Math.min(24, Number(range && range[0]))));
      const until = atHour(dayStart, Math.max(0, Math.min(24, Number(range && range[1]))));
      if (!Number.isFinite(from) || !Number.isFinite(until) || until <= from) return;
      /* A range too short for the activity still offers its own start rather than nothing:
         an hour-and-a-half dinner beginning at half five is what the user asked for, and
         running past eight is theirs to shorten. */
      const latest = Math.max(from, until - need);
      for (let start = from; start <= latest; start += step) {
        if (start < Date.now()) continue;
        const end = start + need;
        if (events.some(e => e.startDate < end && e.endDate > start)) continue;
        const before = events.filter(e => e.endDate <= start).sort((a, b) => b.endDate - a.endDate)[0] || null;
        const after = events.filter(e => e.startDate >= end).sort((a, b) => a.startDate - b.startDate)[0] || null;
        windows.push({ start, end, before, after });
        return;
      }
    });
    return windows;
  }

  /* The first opening that suits, looking forward a day at a time.

     Only ever over days Hearth has actually read — `cacheRange` is what makes the
     difference between "nothing is on that day" and "we have not looked at that day", and
     only the first of those is safe to offer someone. Running out of read days ends the
     search rather than guessing at the ones beyond it. */
  function firstFittingSlot(prefer, fromDay) {
    if (!prefer) return null;
    const span = Math.max(1, Math.min(28, Number(prefer.searchDays) || 14));
    let day = startOfDay(Number(fromDay) || Date.now());
    for (let i = 0; i < span; i++) {
      if (!cacheRange || day < cacheRange.from || day >= cacheRange.to) return null;
      const found = openWindows(day, timedEventsOn(day), prefer)[0];
      if (found) return found;
      day = addDays(day, 1);
    }
    return null;
  }

  function contextLine(before, after) {
    if (!before?.location && !after?.location) return '';
    const bits = [];
    if (before) bits.push(`Before: ${before.title || 'something'}${before.location ? ' in ' + before.location : ''}, until ${fmtTime(before.endDate)}`);
    if (after) bits.push(`After: ${after.title || 'something'}${after.location ? ' in ' + after.location : ''}, at ${fmtTime(after.startDate)}`);
    return bits.join(' · ');
  }

  /* The day, in the shape everybody already knows from iOS Calendar: a month name with
     the week under it, then the hours themselves with each event drawn where it actually
     falls. A list can tell you what is on a day; only the hours can show you that the
     evening is wide open, which is the question Hearth is really being asked. */
  const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  /* One hour of timeline. JS owns this number because JS is what positions the blocks;
     it is published to CSS as --hcal-hour on the timeline element and every inline
     position is a calc() against it, so the two can never drift apart.

     That one indirection is also what makes the day pinchable: every hour rule, every
     block, and the timeline's own height are expressions in this variable, so changing it
     under two fingers moves all of them together without redrawing anything.

     The range is bounded at both ends by what the day still has to be able to say. Below
     the floor the hour labels start to touch each other and a short event has nowhere to
     print its name; above the ceiling a day is so tall that scrolling it stops being
     reading and starts being travel. */
  const HOUR_PX = 56;
  const HOUR_PX_MIN = 30;
  const HOUR_PX_MAX = 168;
  const ZOOM_KEY = 'hearth_calendar_hour_px';
  /* How close you were looking last time. Kept because a zoom is a preference about how
     you read a day, not a thing to be re-chosen every time the calendar opens. */
  function rememberedHourPx() {
    /* Nothing saved has to be tested before the number is, because `Number(null)` is 0 and
       zero is a perfectly finite number — clamped, it becomes the floor, so every first
       open would have arrived fully zoomed out with no one having asked for it. */
    const raw = storage.read(ZOOM_KEY);
    if (raw === null || raw === undefined || raw === '') return HOUR_PX;
    const saved = Number(raw);
    if (!Number.isFinite(saved) || saved <= 0) return HOUR_PX;
    return Math.min(HOUR_PX_MAX, Math.max(HOUR_PX_MIN, saved));
  }
  const hourPx = () => (session && session.hourPx) || HOUR_PX;
  /* A fifteen-minute event still needs room for its name and its time. This is the space
     a block is guaranteed, and — critically — it is the same space the layout reserves
     when deciding whether two events collide. Those were two different numbers once: the
     layout reserved fifteen minutes while the renderer drew thirty, so anything shorter
     than half an hour was painted over whatever came next. A covered event is a plan the
     user cannot see they have, so the two must be derived from one value. Anything under
     this length now pushes its neighbour into a column beside it rather than under it. */
  const MIN_BLOCK_HOURS = 0.75;
  const MIN_BLOCK_MS = MIN_BLOCK_HOURS * 3600000;

  /* Local wall-clock arithmetic, not elapsed milliseconds. `dayStart + hour * 3600000`
     assumes every day is exactly 24 hours, which is false twice a year in most of the
     world: on a spring-forward day it lands an hour late, so Hearth offered 6:30pm as
     "5:30pm" and drew every block one row off its own label. The hour rules are wall
     clock, so everything measured against them has to be too. */
  const hourOfDay = ms => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };
  const atHour = (dayStart, hour) => {
    const d = new Date(dayStart);
    d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
    return d.getTime();
  };

  function hourLabel(h) {
    if (h === 0) return 'Midnight';
    if (h === 12) return 'Noon';
    return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'a.m.' : 'p.m.'}`;
  }

  /* A way out, the month with an arrow either side, a way back to today, and one way to
     add — and nothing else. A calendar opened from inside a Gathering is not a place to
     search or file things.

     The close is here because the sheet is the whole screen now and the pull that dismisses
     it is a gesture. A pull is not something everyone can perform, and Escape is not
     something a screen reader announces, so there is one control that says it in words.

     The plus is here for the same reason: press-and-hold is a finger's gesture, and a
     keyboard, a switch, or VoiceOver reaches the same act through this button, which lands
     on the same editor the gesture does. */
  function dayBar(monthStart, selected, reading) {
    const today = startOfDay(Date.now());
    const sameYear = new Date(monthStart).getFullYear() === new Date(today).getFullYear();
    return `<div class="hcal-daybar">
      <div class="hcal-daybar-lead">
        ${session && session.mode === 'root' ? '' : '<button type="button" class="hcal-close" data-hcal-close aria-label="Close calendar">✕</button>'}
      </div>
      <div class="hcal-daybar-mid">
        <button type="button" class="hcal-nav" data-hcal-month="-1" aria-label="Previous month">‹</button>
        <div class="hcal-monthname" role="heading" aria-level="2">${esc(sameYear ? monthName(monthStart) : monthLabel(monthStart))}</div>
        <button type="button" class="hcal-nav" data-hcal-month="1" aria-label="Next month">›</button>
      </div>
      <div class="hcal-daybar-trail">
        ${reading ? '<span class="hcal-reading" role="status">Reading…</span>' : ''}
        ${selected === today ? '' : '<button type="button" class="hcal-today" data-hcal-today>Today</button>'}
        <button type="button" class="hcal-nav hcal-new" data-hcal-new aria-label="New event on ${esc(longDay(selected))}">+</button>
      </div>
    </div>`;
  }

  /* The week the selected day sits in: initial above number, a filled circle on the
     chosen day, the ember on today. Moving to a day in another week simply moves the
     strip, because the strip is only ever a view of wherever you are. */
  function weekStrip(selected) {
    const today = startOfDay(Date.now());
    const weekStart = startOfWeek(selected);
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(weekStart, i);
      const list = eventsOn(day);
      const classes = ['hcal-wday'];
      if (day === today) classes.push('today');
      if (day === selected) classes.push('on');
      return `<button type="button" class="${classes.join(' ')}" data-hcal-day="${day}"
        aria-current="${day === selected ? 'date' : 'false'}"
        aria-label="${esc(longDay(day))}${list.length ? `, ${list.length} event${list.length === 1 ? '' : 's'}` : ''}">
        <span class="hcal-wday-initial" aria-hidden="true">${WEEKDAY_INITIALS[i]}</span>
        <span class="hcal-wday-num">${new Date(day).getDate()}</span>
        <span class="hcal-wday-dots" aria-hidden="true">${list.some(e => !e.hearth) ? '<i class="hcal-dot"></i>' : ''}${list.some(e => e.hearth) ? '<i class="hcal-dot hearth"></i>' : ''}</span>
      </button>`;
    }).join('');
    return `<div class="hcal-weekstrip" role="group" aria-label="Week of ${esc(longDay(weekStart))}">${days}</div>`;
  }

  /* Two things happening at once should sit beside each other, never on top of each
     other: a covered event is a plan the user cannot see they have. Events that overlap
     form a cluster, each takes the first column free at its start time, and the cluster
     shares the width. Open time is packed with everything else, so an offered window
     can never hide the meeting that argues against it. */
  function layoutSideBySide(entries) {
    const sorted = entries.slice().sort((a, b) => a.start - b.start || b.end - a.end);
    const placed = [];
    let cluster = [], columnEnds = [], clusterEnd = -Infinity;
    const settle = () => { cluster.forEach(item => { item.columns = columnEnds.length || 1; }); cluster = []; columnEnds = []; clusterEnd = -Infinity; };
    sorted.forEach(entry => {
      const end = Math.max(entry.end, entry.start + MIN_BLOCK_MS);
      if (cluster.length && entry.start >= clusterEnd) settle();
      let column = columnEnds.findIndex(free => free <= entry.start);
      if (column === -1) { columnEnds.push(end); column = columnEnds.length - 1; }
      else columnEnds[column] = end;
      const item = { entry, column, columns: 1 };
      cluster.push(item); placed.push(item);
      clusterEnd = Math.max(clusterEnd, end);
    });
    settle();
    return placed;
  }

  /* Where a block starts and how far down the day it reaches. One place, because the
     drawing and the deciding-what-will-fit both have to agree about it. */
  function drawnSpan(day, start, end) {
    const top = Math.min(24, Math.max(0, start <= day ? 0 : hourOfDay(start)));
    // An event running past midnight, or one whose end fell into the next day, is drawn
    // to the bottom of this day rather than wrapping to an hour it does not occupy here.
    const endsLater = end >= day + 24 * 3600000 || startOfDay(end) !== day;
    const finish = Math.min(24, Math.max(top, endsLater ? 24 : hourOfDay(end)));
    return { top, hours: Math.max(MIN_BLOCK_HOURS, finish - top) };
  }

  /* The only inline styles in this file, and the only ones that belong there: where a
     block starts, how long it lasts, and which share of the width it was given are data,
     not appearance. Everything about how it looks lives in the stylesheet.

     `height`, not `min-height`. A floor let a block grow to fit its own words, which was
     invisible at the old fixed hour height and wrong the moment the day could be pinched
     shut: at half the height an hour-long event still drew itself three-quarters of an
     hour too tall and printed over the one after it. A block is exactly as tall as the
     time it takes, and words that will not fit are cut inside it — a plan the user cannot
     see they have is the one thing this layout must never produce. */
  function blockPosition(day, start, end, slot) {
    const { top, hours } = drawnSpan(day, start, end);
    const width = 100 / slot.columns;
    return `top:calc(var(--hcal-hour) * ${round(top)});`
      + `height:calc(var(--hcal-hour) * ${round(hours)});`
      + `left:${round(slot.column * width)}%;`
      + `width:calc(${round(width)}% - var(--hcal-block-gap, 4px))`;
  }

  /* Whether there is room in the block for more than its name. Below this the time and the
     badge step aside rather than being sliced in half — the block's own position on the
     hours already says when it is. */
  const TIGHT_PX = 46;
  const isTight = (day, start, end) => drawnSpan(day, start, end).hours * hourPx() < TIGHT_PX;

  /* The two grips a lifted block grows, at its start and at its end. Hidden from the
     accessibility tree on purpose: dragging a pixel handle is not an act anyone can
     perform with a keyboard or a screen reader, and the editor — which those users reach
     by opening the event — changes the same two times with real fields. Pretending the
     handles are operable would be worse than not announcing them. */
  const grips = () => '<span class="hcal-handle top" data-hcal-handle="top" aria-hidden="true"></span>'
    + '<span class="hcal-handle bottom" data-hcal-handle="bottom" aria-hidden="true"></span>';

  /* An event the way a calendar shows one: a colour bar, the title, the time beneath.
     Hearth's own plans take the ember; everything else takes the calm slate Hearth uses
     for the parts of a week it did not make. Colour is never the only signal — a Hearth
     event also says so in words, so the distinction survives Dark Mode, sunlight, and
     colour-blindness alike.

     The same row, positioned, is the block in the timeline; all-day events keep it in
     flow above the hours, since an all-day event has no hour to be drawn at.

     Every one of them opens. `role="button"` and a tab stop rather than a real <button>
     because a positioned block carries a title, a time, a place and a badge, and burying
     that inside a button flattens it into one long announcement — the role says what it
     does, the structure keeps what it says. */
  function eventRow(e, position, lifted, tight) {
    const when = e.allDay ? 'All day' : `${fmtTime(e.startDate)} to ${fmtTime(e.endDate)}`;
    /* The colour this event already has in the user's own calendar, when the plugin reports
       one. Work stays Work-coloured, so the week reads the way the week reads everywhere
       else on the phone. It is only ever an addition: the time is in words, and a Hearth
       plan says "Kept by Hearth" in words too, so nothing here is carried by colour. */
    const tint = colorForEvent(e);
    const style = [position, tint ? `--hcal-event-color:${tint}` : ''].filter(Boolean).join(';');
    // Said in words in the block and in its label, never by the dashed edge alone.
    const kept = e.hearthOnly ? 'Kept by Hearth only' : e.hearth ? 'Kept by Hearth' : '';
    return `<div class="hcal-event${position ? ' hcal-block' : ''}${e.hearth ? ' hearth' : ''}${e.hearthOnly ? ' hearth-only' : ''}${tint ? ' tinted' : ''}${lifted ? ' lifted' : ''}${tight ? ' tight' : ''}"${style ? ` style="${esc(style)}"` : ''}
      data-hcal-event="${esc(e.id)}"${position ? ' data-hcal-drag' : ''} role="button" tabindex="0"
      aria-label="${esc(`${e.title || 'Busy'}, ${when}${e.location ? ', ' + e.location : ''}${kept ? ', ' + kept.toLowerCase() : ''}. Open`)}">
      <span class="hcal-event-bar" aria-hidden="true"></span>
      <span class="hcal-event-body">
        <span class="hcal-event-title">${esc(e.title || 'Busy')}</span>
        <span class="hcal-event-meta">${e.allDay ? 'All day' : `${esc(fmtTime(e.startDate))} – ${esc(fmtTime(e.endDate))}`}${e.location ? ` · ${esc(e.location)}` : ''}</span>
        ${kept ? `<span class="hcal-event-kept">${esc(kept)}</span>` : ''}
      </span>
      ${lifted ? grips() : ''}
    </div>`;
  }

  /* A time being held, drawn on the day itself rather than described in a field below it.
     It is not on anyone's calendar and does not claim to be — dashed, in Hearth's own
     colour, and saying in words that it is only being held. Drag it, stretch it, and when
     it sits where the evening actually allows, the bar underneath hands it back. */
  function holdBlock(day, hold, slot) {
    return `<div class="hcal-block hcal-holdblock lifted${isTight(day, hold.start, hold.end) ? ' tight' : ''}" data-hcal-hold data-hcal-drag role="button" tabindex="0"
      style="${blockPosition(day, hold.start, hold.end, slot)}"
      aria-label="${esc(`Time being held, ${fmtTime(hold.start)} to ${fmtTime(hold.end)}, ${longDay(day)}. Open to adjust`)}">
      <span class="hcal-event-bar" aria-hidden="true"></span>
      <span class="hcal-event-body">
        <span class="hcal-event-title">${esc(holdTitle())}</span>
        <span class="hcal-event-meta">${esc(fmtTime(hold.start))} – ${esc(fmtTime(hold.end))}</span>
      </span>
      ${grips()}
    </div>`;
  }
  /* The block says what it is when the caller knows — "Lunch", not "Holding this time" —
     because the whole point of arriving with a time already held is that the user is
     looking at their plan on the day rather than at a placeholder. */
  const holdTitle = () => {
    const named = session && session.prefer && session.prefer.label;
    if (named) return named;
    return session && session.source === 'gathering' ? 'Holding this time' : 'New event';
  };

  /* Open time drawn where it actually sits. A window between two commitments explains
     itself in a way a list at the bottom of the screen never could — you can see what it
     is between. Tapping one hands the time back and writes nothing.

     What is around the window is left to the timeline for anyone who can see it, and
     said aloud in the label for anyone who cannot: without the picture, "after this is
     dinner across town" is the whole reason to choose a different hour. */
  function openBlock(w, day, slot) {
    const label = w.label || (session.source === 'gathering' ? 'Choose this time' : 'Looks open');
    const line = contextLine(w.before, w.after);
    return `<button type="button" class="hcal-block hcal-open${isTight(day, w.start, w.end) ? ' tight' : ''}" data-hcal-pick="${w.start}" data-hcal-pick-end="${w.end}"
      style="${blockPosition(day, w.start, w.end, slot)}"
      aria-label="${esc(`${fmtTime(w.start)} to ${fmtTime(w.end)}, ${longDay(day)}, looks open, choose this time${line ? '. ' + line : ''}`)}">
      <span class="hcal-open-time">${esc(fmtTime(w.start))} – ${esc(fmtTime(w.end))}</span>
      <span class="hcal-open-label">${esc(label)}</span>
    </button>`;
  }

  function nowLine(day) {
    if (day !== startOfDay(Date.now())) return '';
    return `<div class="hcal-now" style="top:calc(var(--hcal-hour) * ${round(hourOfDay(Date.now()))})" aria-hidden="true">
      <span class="hcal-now-time">${esc(fmtTime(Date.now()))}</span><span class="hcal-now-line"></span></div>`;
  }

  function timeline(day, timed, highlights) {
    const hold = session && session.hold && startOfDay(session.hold.start) === day ? session.hold : null;
    const entries = timed.map(e => ({ start: e.startDate, end: e.endDate, event: e }))
      .concat(highlights.map(w => ({ start: w.start, end: w.end, open: w })))
      .concat(hold ? [{ start: hold.start, end: hold.end, hold }] : []);
    const blocks = layoutSideBySide(entries)
      .map(slot => slot.entry.event
        ? eventRow(slot.entry.event, blockPosition(day, slot.entry.start, slot.entry.end, slot),
          session.lifted === slot.entry.event.id, isTight(day, slot.entry.start, slot.entry.end))
        : slot.entry.hold
          ? holdBlock(day, slot.entry.hold, slot)
          : openBlock(slot.entry.open, day, slot))
      .join('');
    const hours = Array.from({ length: 24 }, (_, h) => `<div class="hcal-hour" style="top:calc(var(--hcal-hour) * ${h})">
      <span class="hcal-hour-label">${esc(hourLabel(h))}</span><span class="hcal-hour-rule"></span></div>`).join('');
    return `<div class="hcal-timeline" id="hearthCalendarTimeline" role="group"
        aria-label="${esc(longDay(day))}, hour by hour"
        style="--hcal-hour:${hourPx()}px;height:calc(var(--hcal-hour) * 24)">
      <div class="hcal-hours" aria-hidden="true">${hours}</div>
      <div class="hcal-lane" data-hcal-lane="${day}">${blocks}</div>
      ${nowLine(day)}
    </div>`;
  }

  /* Where the open time comes from: a caller's own windows if it brought some, Hearth's
     own reading of the day otherwise. Never both, and never invented. */
  function highlightsFor(day, timed) {
    if (!session) return [];
    const offers = Array.isArray(session.highlight)
      ? session.highlight.filter(w => startOfDay(w.start) === day)
      // With an activity named, the offered openings are the ones that suit it.
      : session.suggest ? openWindows(day, timed, session.prefer) : [];
    /* A time already being held is the answer to "when could this happen", so the same hour
       is not offered again beside it. Without this, arriving with a held block drew a second
       identical "Choose this time" next to it and squeezed both into half the day — Hearth
       appearing to make the same suggestion twice and disagree with itself about the width. */
    const hold = session.hold;
    if (!hold) return offers;
    return offers.filter(w => w.end <= hold.start || w.start >= hold.end);
  }

  /* One day, whole: its name, anything all-day on it, and the hours themselves. At rest
     there is a single one of these in the track; while a swipe is in flight there are
     three, and the two either side are stripped of their ids and their handles by
     `nearPane` so that only the day you are actually on can be worked on.

     `read` is whether Hearth has an answer about this month at all, and `cacheRange` is
     whether it has one about this particular day. Both have to be true before the day may
     say it is empty or offer an hour — a bare grid is honest about a day nobody has looked
     at yet, and "Nothing on this day" is not. */
  function dayPane(day, panel, read, standing) {
    const inCache = !!(cacheRange && day >= cacheRange.from && day < cacheRange.to);
    const allDay = panel ? [] : eventsOn(day).filter(e => e.allDay);
    const timed = panel ? [] : timedEventsOn(day);
    const highlights = !panel && read && inCache ? highlightsFor(day, timed) : [];
    /* "Nothing on this day" is a claim about the user's whole day, and only a calendar
       Hearth actually read may make it. The span can now be cached without a successful
       read — Hearth's own plans are drawn from it — so this asks for the read explicitly
       rather than taking the cache as proof of one, which is what it used to do when the
       two could not come apart. */
    const empty = !panel && read && inCache && !allDay.length && !timed.length;
    return `<div class="hcal-pane">
      <div class="hcal-dayhead" role="heading" aria-level="3">${esc(dayHeading(day))}</div>
      ${standing || ''}
      ${allDay.length ? `<div class="hcal-allday">${allDay.map(e => eventRow(e)).join('')}</div>` : ''}
      ${empty ? '<p class="hcal-dayempty">Nothing on this day.</p>' : ''}
      <div class="hcal-scroll" id="hearthCalendarScroll">${panel || timeline(day, timed, highlights)}</div>
    </div>`;
  }

  /* What is true about the calendar right now, in four sentences that are not the same
     sentence. Each offers at most one next step, and none of them asks for a permission:
     arriving at Plan must never cause iOS to be asked anything.

       disconnected  the user turned Calendar off in Hearth's own settings — they said no,
                     which is not the same as having been refused
       no_access     iOS has not granted the read: never asked, denied, or restricted
       unavailable   this build has no calendar to talk to at all
       failed        there is a calendar, Hearth asked, and the read did not come back */
  function calendarTrouble(status) {
    if (!status || status.ok) return null;
    if (status.reason === 'loading') return null;
    if (status.reason === 'disconnected') return 'disconnected';
    if (status.reason === 'unavailable') return 'unavailable';
    if (status.reason !== 'no_access') return 'failed';
    if (status.access === 'unavailable') return 'unavailable';
    if (status.access === 'denied') return 'denied';
    if (status.access === 'restricted') return 'restricted';
    return 'no_access';
  }
  const TROUBLE_COPY = {
    disconnected: { say: 'Calendar is switched off in Settings, so this is only what Hearth is keeping.', act: 'settings' },
    no_access: { say: 'Hearth does not have calendar access yet.', act: 'connect' },
    denied: { say: 'Calendar access is turned off for Hearth. Your phone\u2019s Settings is where that changes.', act: null },
    restricted: { say: 'This device does not allow calendar access.', act: null },
    unavailable: { say: 'Your calendar is only available in the iOS app.', act: null },
    failed: { say: 'Hearth could not read your calendar just now. Nothing was changed.', act: null }
  };
  const troubleAction = act => act === 'connect'
    ? '<button type="button" class="hcal-connect" id="hearthCalendarConnect">Connect calendar</button>'
    : act === 'settings'
      ? '<button type="button" class="hcal-standing-do" id="hearthCalendarSettings">Open Settings</button>'
      : '';
  /* The whole day, when there is nothing of the user's own to put under it. */
  function troublePanel(kind) {
    const copy = TROUBLE_COPY[kind] || TROUBLE_COPY.failed;
    return `<div class="hcal-empty"><p>${esc(copy.say)}</p>
      ${troubleAction(copy.act)}
      ${kind === 'no_access' ? '<p class="hcal-note">iOS asks for full access. Hearth reads times, names, and places on this device, and only ever adds a plan you have reviewed.</p>' : ''}</div>`;
  }
  /* One line above the day, when the user's own plans are on it. An integration that is
     off, refused or broken must never take those off the screen. */
  function troubleStanding(kind) {
    const copy = TROUBLE_COPY[kind] || TROUBLE_COPY.failed;
    return `<div class="hcal-standing" role="status"><p>${esc(copy.say)}</p>${troubleAction(copy.act)}</div>`;
  }

  /* Everything is drawn from the same cache, so changing day is instant and only changing
     month costs a read. The header and the week keep their place while a read is in
     flight rather than blanking the whole sheet. */
  function paint(status) {
    const body = q(hostId());
    if (!body || !session) return;
    /* Never replace the day out from under a hand. A repaint arriving mid-press — a receipt
       timing out, a refresh from elsewhere in the app — detaches the very node the touch is
       being delivered to, and from that moment the browser has nowhere to send the rest of
       the gesture. Any live press counts, not only one that has become a drag: the four
       hundred milliseconds before a lift are long enough for a notice to expire. The
       gesture ends in a repaint of its own, so whatever asked for this one is honoured a
       moment later. */
    if (gesture) { paintOwed = true; return; }
    paintOwed = false;
    if (session.editor) { paintEditor(body); return; }
    const day = session.selectedDay;
    /* Where the day was, kept across everything except arriving.

       Repainting replaces the DOM, so a scroll position has to be carried by hand — and it
       used to be carried only when the day had not changed, which meant tapping a date in
       the week or stepping a month threw you back to the top of the day. You are usually
       reading one part of the week: comparing this Thursday evening with last Thursday's
       is the ordinary reason to move between days, and a calendar that answers each tap by
       dropping you at breakfast makes you find your place again every single time. The
       hour you are looking at now survives changing day, changing month, and coming back
       out of an opened event.

       Only a day with nothing drawn behind it is positioned: the first day of a session,
       or one arriving after a panel had the screen. Reading the previous timeline out of
       the DOM rather than tracking it in a field is what makes that distinction exact. */
    const previous = q('hearthCalendarScroll');
    let keepTop = previous && previous.querySelector('.hcal-timeline') ? previous.scrollTop : null;
    /* Coming back out of an opened event, there is no timeline left to read a position
       from — it was replaced. Without the position the editor set aside, closing an event
       at four in the afternoon dropped the day back at this morning. */
    if (keepTop == null && session.resumeTop != null) keepTop = session.resumeTop;
    session.resumeTop = null;

    /* A read in flight is a sentence, and only the first one gets the screen for it.
       After that the hours stay where they are and the month says "Reading…" beside its
       own name, because emptying the day you are looking at in order to fetch the next
       month is the calendar losing your place to tell you it is busy.

       Nothing is claimed while it reads. No open time is offered, and a day outside what
       Hearth has actually read draws its hours bare rather than saying the day is free. */
    const loading = !!(status && status.reason === 'loading');
    const read = !!(status && status.ok);
    const trouble = calendarTrouble(status);
    let panel = '';
    let standing = '';
    /* Whether the trouble may have the day.

       It may, when there is nothing else to put there — which is exactly what this surface
       did before, and what the sheet still does on a build with no calendar. It may not,
       when Hearth is holding plans of the user's own in this span: those are theirs, they
       are still true, and a screen that replaced them with a message about an integration
       would have made a failure look like an empty life. */
    if (trouble && !ownedInSpan) panel = troublePanel(trouble);
    else if (trouble) standing = troubleStanding(trouble);
    else if (loading && !session.drawnOnce) panel = '<div class="hcal-empty" role="status"><p>Reading your calendar…</p></div>';

    body.innerHTML = `${dayBar(session.monthStart, day, loading && session.drawnOnce)}
      ${weekStrip(day)}
      <div class="hcal-pager${session.dayArriving && !reduceMotion() ? ' hcal-arrive' : ''}" id="hearthCalendarPager">
        <div class="hcal-track" id="hearthCalendarTrack">${dayPane(day, panel, read, standing)}</div>
      </div>
      ${noticeBar()}${holdBar()}`;

    session.dayArriving = false;
    if (panel) { session.timelineDay = null; return; }
    session.drawnOnce = true;
    /* Put the day back where it was in the same task that replaced it, not only in the
       frame afterwards. A second repaint arriving before that frame — a receipt landing on
       a write that returned quickly — would otherwise read a scroll position of zero off
       the not-yet-restored timeline and take it as the truth, dropping the user at
       midnight the instant their event finished moving. */
    const restored = q('hearthCalendarScroll');
    if (keepTop != null && restored) restored.scrollTop = keepTop;
    /* A day that arrived by being pushed comes in from the side it was pushed from, so the
       gesture is answered by the thing that moved rather than by a silent replacement. */
    if (session.slideFrom && !reduceMotion()) {
      const arrived = q('hearthCalendarTimeline');
      if (arrived) arrived.classList.add(session.slideFrom > 0 ? 'hcal-slide-next' : 'hcal-slide-prev');
    }
    session.slideFrom = 0;
    const arriving = session.timelineDay == null;   // opening, rather than moving days
    session.timelineDay = day;
    const later = typeof root.requestAnimationFrame === 'function'
      ? root.requestAnimationFrame.bind(root)
      : (fn => root.setTimeout(fn, 0));
    later(() => { if (session && session.selectedDay === day) positionTimeline(keepTop, arriving); });
  }

  /* A day should open where the day is: at now if it is today, at the first thing on it
     otherwise, and at a reasonable morning if it holds nothing yet. Arriving is instant —
     a long animated scroll every time the sheet opens would be motion for its own sake —
     while moving between days glides, unless the user asked for less movement. */
  function positionTimeline(keepTop, arriving) {
    const scroller = q('hearthCalendarScroll');
    const element = q('hearthCalendarTimeline');
    if (!scroller || !element || !session) return;
    if (showFocus(scroller)) return;
    if (keepTop != null) { scroller.scrollTop = keepTop; return; }
    let hour1 = hourPx();
    try { const height = element.getBoundingClientRect().height; if (height > 0) hour1 = height / 24; } catch (e) {}
    const day = session.selectedDay;
    let hour;
    // A time already held is the reason this day is on screen, so it is what the day opens on.
    const held = session.hold && startOfDay(session.hold.start) === day ? session.hold : null;
    if (held) hour = hourOfDay(held.start);
    else if (day === startOfDay(Date.now())) hour = hourOfDay(Date.now());
    else {
      const first = timedEventsOn(day)[0];
      /* An empty day used to open on a bare 8 a.m. grid with the open-time blocks below
         the fold — the most "productivity dashboard" frame in the product, on the surface
         that exists to feel like the opposite. Show the warm thing it does have. */
      const firstOffer = session.status && session.status.ok ? (highlightsFor(day, timedEventsOn(day))[0] || null) : null;
      hour = first ? hourOfDay(first.startDate) : firstOffer ? hourOfDay(firstOffer.start) : 8;
    }
    const top = Math.max(0, (hour - 0.75) * hour1);
    const behavior = arriving || reduceMotion() ? 'auto' : 'smooth';
    try { scroller.scrollTo({ top, behavior }); } catch (e) { scroller.scrollTop = top; }
  }

  /* Arriving to look at one plan — "View plan" on a Tending card.

     The day opens on that plan rather than on now, and the plan is marked and focused, so
     the evening the user tapped is the thing in front of them and the thing a screen reader
     lands on. Once, and only on the day it was asked for: moving to another day, or the
     next repaint after it has been shown, is the user looking at their week again. The plan
     may be drawn as Hearth's own block or as the calendar event it is linked to, and both
     are looked for, because which one appears depends on whether the calendar is on. */
  function focusFor(options, day) {
    const occurrenceId = options && options.focusOccurrenceId != null ? String(options.focusOccurrenceId) : null;
    return occurrenceId && day != null ? { occurrenceId, day } : null;
  }
  function focusedBlock() {
    const focus = session && session.focus;
    if (!focus) return null;
    const ids = [HEARTH_ONLY + focus.occurrenceId];
    try {
      const link = build()?.links?.forOccurrence?.(focus.occurrenceId);
      if (link && link.externalEventIdentifier) ids.push(String(link.externalEventIdentifier));
    } catch (e) { /* no link table: Hearth's own block is still looked for */ }
    const lane = q('hearthCalendarTimeline');
    if (!lane) return null;
    return [...lane.querySelectorAll('[data-hcal-event]')].find(block => ids.includes(block.getAttribute('data-hcal-event'))) || null;
  }
  function showFocus(scroller) {
    const focus = session && session.focus;
    if (!focus) return false;
    if (focus.day !== session.selectedDay) { session.focus = null; return false; }
    const block = focusedBlock();
    if (!block) return false;
    session.focus = null;
    block.classList.add('hcal-focus');
    const top = Math.max(0, block.offsetTop - scroller.clientHeight / 3);
    try { scroller.scrollTo({ top, behavior: 'auto' }); } catch (e) { scroller.scrollTop = top; }
    try { block.focus({ preventScroll: true }); } catch (e) { /* focus is a courtesy here */ }
    return true;
  }

  /* The time Hearth would choose, already sitting on the day when the calendar opens.

     Choosing a time used to mean arriving at a grid and finding somewhere yourself, which
     is the part of planning Hearth exists to carry. The activity already says which hours
     it belongs in and how long it takes, and the week has just been read — so the block is
     placed where it would go, and the user says yes, moves it, or stretches it. It is a
     proposal drawn on the day, not a write: nothing reaches the calendar until the plan is
     confirmed, and the bar underneath says so.

     Placed once per session, and only from days Hearth actually read. No opening in the
     activity's hours means nothing is held and the day is left alone — arriving at a
     made-up time would be worse than arriving at none. */
  function applyPreferredHold() {
    if (!session || !session.prefer || session.hold || session.preferSettled) return;
    if (!session.status || !session.status.ok) return;
    session.preferSettled = true;
    const slot = firstFittingSlot(session.prefer, session.selectedDay);
    if (!slot) return;
    session.hold = { start: slot.start, end: slot.end };
    const day = startOfDay(slot.start);
    if (day !== session.selectedDay) {
      session.selectedDay = day;
      // The day it landed on may belong to the month next door.
      if (startOfMonth(day) !== session.monthStart) session.monthStart = startOfMonth(day);
      // Treat it as an arrival so the hours open on the held time rather than on this morning.
      session.timelineDay = null;
    }
  }

  /* Each calendar's own colour, so the week looks like the user's week. Read once per
     session: colours change when someone edits a calendar in Settings, which is not
     something that happens while a sheet is open. A plugin that does not report colours
     leaves this empty and every event keeps Hearth's neutral slate. */
  async function loadCalendarColors() {
    if (!session || session.calendarColors) return;
    session.calendarColors = {};
    const stack = build();
    if (!stack) return;
    try {
      const result = await stack.events.listCalendars();
      if (!result.ok || !session) return;
      const map = {};
      result.calendars.forEach(c => { if (c.color) map[c.id] = c.color; });
      session.calendarColors = map;
    } catch (e) { /* A week without colours is still a week. */ }
  }
  const colorForEvent = e => {
    if (!session || !session.calendarColors || !e || e.hearth) return '';
    return session.calendarColors[String(e.calendarId || '')] || '';
  };

  async function render({ reload = true } = {}) {
    if (!session) return;
    /* An event the user is part-way through writing outranks a refresh. Repainting under
       them would take the sentence they were typing with it, so the read still happens and
       the day is simply redrawn when they come back out. */
    if (session.editor) { session.staleWhileEditing = session.staleWhileEditing || reload; return; }
    const month = session.monthStart;
    if (!reload) { paint(session.status); return; }
    session.status = { ok: false, reason: 'loading' };
    paint(session.status);
    const result = await loadMonth(month);
    if (!session || session.monthStart !== month) return; // the user moved on
    session.status = result;
    await loadCalendarColors();
    if (!session || session.monthStart !== month) return;
    applyPreferredHold();
    paint(result);
  }

  /* Windows a caller already worked out for itself. Kept to the shape the timeline can
     draw and nothing else: anything malformed is dropped rather than guessed at, because
     an offered time is a small promise about a day Hearth has read. */
  function normalizeHighlight(list) {
    if (!Array.isArray(list)) return null;
    return list
      .map(w => ({
        start: Number(w && w.start),
        end: Number(w && w.end),
        label: w && typeof w.label === 'string' ? w.label : '',
        before: (w && w.before) || null,
        after: (w && w.after) || null
      }))
      .filter(w => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start);
  }

  /* What a caller knows about the activity it is finding a time for: how long it lasts, the
     hours it belongs in, and what to call the block. Anything malformed is dropped rather
     than guessed at — the same rule as normalizeHighlight, for the same reason. A caller
     with no usable hours gets no preference at all, and the calendar behaves as it did
     before, rather than being handed a search over a range that means nothing. */
  function normalizePrefer(prefer) {
    if (!prefer || typeof prefer !== 'object') return null;
    const minutes = Number(prefer.minutes);
    const windows = (Array.isArray(prefer.windows) ? prefer.windows : [])
      .map(range => [Number(range && range[0]), Number(range && range[1])])
      .filter(([from, until]) => Number.isFinite(from) && Number.isFinite(until) && until > from
        && from >= 0 && until <= 24);
    if (!windows.length || !Number.isFinite(minutes) || minutes <= 0) return null;
    return {
      minutes: Math.min(24 * 60, Math.round(minutes)),
      windows,
      label: typeof prefer.label === 'string' ? prefer.label.trim() : '',
      searchDays: Number(prefer.searchDays) || 14
    };
  }

  /* Opening never disturbs what is underneath. The Gathering layer keeps its draft, its
     selected people, and its scroll; this sheet simply sits in front of it. */
  function open(options = {}) {
    const sheet = q('hearthCalendarSheet');
    if (!sheet) return false;
    /* Choosing a time from inside a Gathering opens this sheet, and the user may well have
       been standing in Plan when the Gathering began. One session paints at a time, so Plan
       steps aside here and is handed back — its day, its month, its hours, and anything it
       was half-way through writing — when the sheet closes. */
    if (session && session.mode === 'root') { unmount(); suspendedRoot = true; }
    const selectedDay = startOfDay(options.day || Date.now());
    session = {
      mode: 'modal',
      source: options.source === 'gathering' ? 'gathering' : 'tending',
      draft: options.draft || null,
      onPick: typeof options.onPick === 'function' ? options.onPick : null,
      // Windows the caller brought, or — the default, and what both existing entry points
      // get — Hearth's own reading of the day it is showing.
      highlight: normalizeHighlight(options.highlight),
      suggest: options.suggest !== false,
      // What the caller is looking for, if it knows: an activity's length and its hours.
      prefer: normalizePrefer(options.prefer),
      preferSettled: false,
      calendarColors: null,
      hourPx: rememberedHourPx(),   // how far apart the hours are, as last left
      selectedDay,
      monthStart: startOfMonth(selectedDay),
      timelineDay: null,
      drawnOnce: false,  // whether any day has been on screen yet this session
      status: null,
      hold: null,        // a time being held for the caller, on the day but not on the calendar
      lifted: null,      // the event currently picked up, which is the one wearing grips
      editor: null,      // the open event, when the day has stepped aside for it
      dayArriving: false,// the day coming back out from behind an opened event
      notice: null,      // what just happened, and the way to take it back
      staleWhileEditing: false,
      resumeTop: null,   // where the day was when an event took the screen
      returnFocus: doc.activeElement
    };
    dayCache = new Map();
    cacheRange = null;
    const overlay = q('overlay');
    if (overlay) overlay.classList.add('show');
    sheet.classList.add('show');
    doc.addEventListener('keydown', onKeydown, true);
    root.syncHiddenStates && root.syncHiddenStates();
    render();
    /* The sheet itself takes the focus, not anything inside it. Every repaint replaces the
       day bar, so a heading focused on open would be a heading that stopped existing the
       moment the month finished reading — and the promise that nothing reaches the calendar
       unasked is kept where it is acted on now: by the bar under a held time, and by the
       editor, rather than by a caption over a day. */
    requestAnimationFrame(() => { try { sheet.focus({ preventScroll: true }); } catch (e) {} });
    return true;
  }

  /* Escape closes the calendar, like every other dialog in Hearth. This used to do
     nothing at all, which was survivable while the calendar was a quiet detour off
     Tending — it is not now that choosing a time routes through here, because the
     sheet that opened it steps aside while it is up, so there was no Escape left in
     the stack for a keyboard or a Smart Keyboard user to reach.

     Escape steps back one layer at a time rather than dropping the whole calendar: out of
     an open event first, then out of a lifted block, and only then out of the sheet. A key
     that discards a half-written event because it was also the key that closes things is a
     key nobody presses twice. */
  function onKeydown(event) {
    if (!session) return;
    /* A block announces itself as a button, so it has to behave like one. Without this the
       only way to open an event would be a tap, and the plus in the day bar would be the
       one thing on the whole surface a keyboard could reach. */
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      const target = event.target && event.target.closest && event.target.closest('[data-hcal-event],[data-hcal-hold]');
      if (!target) return;
      event.preventDefault();
      if (target.hasAttribute('data-hcal-hold')) { if (session.hold) handOverHold(); }
      else openEditorForEvent(String(target.dataset.hcalEvent));
      return;
    }
    if (event.key !== 'Escape') return;
    if (session.editor) { event.preventDefault(); event.stopPropagation(); closeEditor(); return; }
    if (session.lifted) { event.preventDefault(); event.stopPropagation(); session.lifted = null; paint(session.status); return; }
    /* Plan is a destination, not something presenting over one, so there is nothing here for
       Escape to close. The key is deliberately left alone rather than swallowed: whatever
       else in the app is listening for it should still hear it. */
    if (session.mode === 'root') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function close() {
    const sheet = q('hearthCalendarSheet');
    if (sheet) sheet.classList.remove('show');
    /* A gesture and a countdown both outlive the DOM they were started on. Ending them
       here is what keeps a half-finished drag from committing against a session that is
       already gone, and a pending "Undo" from firing at a calendar nobody is looking at. */
    endGesture();
    if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
    const overlay = q('overlay');
    if (overlay) overlay.classList.remove('show');
    doc.removeEventListener('keydown', onKeydown, true);
    /* The cache is what makes `findOpenWindows` able to say "I have not read that day"
       instead of guessing, so it must not outlive the session that filled it. Cleared on
       open already; clearing it here too means a caller between sessions gets an honest
       empty answer rather than one built from a week Hearth looked at some time ago. */
    dayCache = new Map();
    cacheRange = null;
    const focus = session && session.returnFocus;
    session = null;
    root.syncHiddenStates && root.syncHiddenStates();
    // Back to precisely where the user was, including the control they opened it from.
    if (focus && typeof focus.focus === 'function') { try { focus.focus({ preventScroll: true }); } catch (e) {} }
    /* And if Plan was underneath, back to Plan — on the day the user left it, not today. */
    if (suspendedRoot) {
      suspendedRoot = false;
      const plan = doc.getElementById('screen-plan');
      if (plan && plan.style.display !== 'none') mount();
    }
  }

  /* ── Plan ──────────────────────────────────────────────────────────────────
     The same calendar, standing still. `mount` paints the session into Plan's root instead
     of into the sheet; everything else — the day, the week strip, the timeline, the lift,
     the editor, the notices — is the code above, unchanged. There is no second calendar
     here and no second idea of an occurrence.

     It reads. It does not write, and arriving at Plan has never created a record of any
     kind: the only calls made on the way in are `listInRange` on the calendar and
     `scheduled` on the occurrence store. */
  function mount(options = {}) {
    const host = q(ROOT_BODY);
    if (!host) return false;
    // Already standing here — a repeated arrival refreshes the day rather than restarting it,
    // and an arrival that names a day goes to that day. Plan is the one calendar somebody can
    // already be standing on when something asks it to show a date, so ignoring the date it was
    // handed left the caller looking at whichever day happened to be open.
    if (session && session.mode === 'root') {
      const wanted = options.day != null ? startOfDay(options.day) : null;
      session.focus = focusFor(options, wanted);
      if (wanted != null && wanted !== session.selectedDay) goToDay(wanted); else render();
      return true;
    }
    // A modal calendar is up. It is the thing in front of the user; it goes first.
    if (session) close();
    const remembered = planMemory;
    const day = startOfDay(options.day != null ? options.day : (remembered ? remembered.selectedDay : Date.now()));
    session = {
      mode: 'root',
      source: 'plan',
      draft: null,
      onPick: null,
      highlight: null,
      suggest: options.suggest !== false,
      prefer: null,
      preferSettled: true,
      calendarColors: null,
      hourPx: (remembered && remembered.hourPx) || rememberedHourPx(),
      selectedDay: day,
      monthStart: startOfMonth(day),
      timelineDay: null,
      drawnOnce: false,
      status: null,
      hold: null,
      lifted: null,
      // An event the user was half-way through writing when they stepped away from Plan.
      editor: (remembered && remembered.editor) || null,
      focus: focusFor(options, day),
      dayArriving: false,
      notice: null,
      staleWhileEditing: false,
      resumeTop: null,
      returnFocus: null
    };
    planMemory = null;
    dayCache = new Map();
    cacheRange = null;
    ownedInSpan = 0;
    doc.addEventListener('keydown', onKeydown, true);
    render();
    return true;
  }

  /* Leaving Plan. The day is set aside rather than forgotten, so coming back lands where the
     user was, and nothing is left painting into a screen nobody is looking at. */
  function unmount() {
    if (!session || session.mode !== 'root') return false;
    if (session.editor) syncEditorFields();   // whatever they had typed goes with it
    planMemory = {
      selectedDay: session.selectedDay,
      monthStart: session.monthStart,
      hourPx: session.hourPx,
      editor: session.editor
    };
    endGesture();
    if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
    doc.removeEventListener('keydown', onKeydown, true);
    dayCache = new Map();
    cacheRange = null;
    ownedInSpan = 0;
    session = null;
    const host = q(ROOT_BODY);
    if (host) host.innerHTML = '';
    return true;
  }

  /* The day Plan is showing, as the date string the agent's context already speaks in.
     Read from the live session, or from what Plan was left on. */
  function selectedDay() {
    if (session && session.mode === 'root') return dateInput(session.selectedDay);
    if (planMemory) return dateInput(planMemory.selectedDay);
    return null;
  }

  doc.addEventListener('click', event => {
    /* Tapping the scrim. The app's shared `closeSheet()` is wired to `#overlay` and
       clears the overlay plus the sheets it knows by id — the calendar is not one of
       them, so a backdrop tap used to strip the scrim and leave the calendar floating
       over the app with its session still live. Hearth closes its own sheet here
       rather than adding another id to a list in a file this module does not own. */
    if (session && event.target && event.target.id === 'overlay') { close(); return; }
    if (!session || !event.target || !event.target.closest) return;
    /* A drag ends in a click the browser sends anyway. Without this, letting go of an
       event you had just moved would open it — the calendar would answer one deliberate
       gesture with two. */
    if (Date.now() - lastDragEnd < 350) return;
    /* After the editor, so that an open event keeps the screen. Escape steps back one layer
       at a time for the same reason: a control that discards a half-written event because
       it is also the way out of the calendar is a control nobody presses twice. */
    if (routeEditorClick(event)) return;
    /* Plan is a destination and has nothing to close — leaving it is choosing another
       destination. The control is not drawn there, and this refuses it anyway, because a
       tap that emptied the screen the user was standing on would leave them nowhere. */
    if (event.target.closest('[data-hcal-close]')) { if (session.mode !== 'root') close(); return; }
    const newButton = event.target.closest('[data-hcal-new]');
    if (newButton) { openEditorForNew(defaultNewStart(session.selectedDay)); return; }
    const undoButton = event.target.closest('[data-hcal-undo]');
    if (undoButton) { takeItBack(); return; }
    const dismiss = event.target.closest('[data-hcal-notice-dismiss]');
    if (dismiss) { clearNotice(); return; }
    const holdConfirm = event.target.closest('[data-hcal-hold-confirm]');
    if (holdConfirm) { handOverHold(); return; }
    const holdCancel = event.target.closest('[data-hcal-hold-cancel]');
    if (holdCancel) { session.hold = null; paint(session.status); return; }
    // Tapping the block you just made is the shortest way to say "yes, that one".
    if (event.target.closest('[data-hcal-hold]') && session.hold) { handOverHold(); return; }
    const eventEl = event.target.closest('[data-hcal-event]');
    if (eventEl) { openEditorForEvent(String(eventEl.dataset.hcalEvent)); return; }
    const monthButton = event.target.closest && event.target.closest('[data-hcal-month]');
    if (monthButton && session) {
      const target = addMonths(session.monthStart, Number(monthButton.dataset.hcalMonth));
      session.monthStart = target;
      /* The same date, one month over. This used to land on the 1st — so leaving the 20th
         of August put you on the 1st of September, three weeks from where you had been
         reading, and coming back put you on the 1st of August rather than the 20th. A month
         arrow should move a month and nothing else. Clamped to however many days the month
         it lands in actually has, so the 31st of a thirty-day month is its 30th. */
      const wanted = new Date(session.selectedDay).getDate();
      const lastOfMonth = new Date(addMonths(target, 1) - DAY).getDate();
      session.selectedDay = addDays(target, Math.min(wanted, lastOfMonth) - 1);
      render();
      return;
    }
    const todayButton = event.target.closest && event.target.closest('[data-hcal-today]');
    if (todayButton && session) { goToDay(startOfDay(Date.now())); return; }
    const dayButton = event.target.closest && event.target.closest('[data-hcal-day]');
    if (dayButton && session) { goToDay(Number(dayButton.dataset.hcalDay)); return; }
    const pick = event.target.closest && event.target.closest('[data-hcal-pick]');
    if (pick && session) {
      const start = Number(pick.dataset.hcalPick);
      const end = Number(pick.dataset.hcalPickEnd) || null;
      /* A chosen time goes back to whoever opened the calendar. Nothing is written here:
         in a Gathering this is still a draft, and in Tending it is a starting point. */
      if (session.onPick) { try { session.onPick(start, end); } catch (e) {} }
      else if (root.showToast) root.showToast(`Held ${new Date(start).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. Nothing is on your calendar yet.`);
      close();
      return;
    }
    /* Hearth's own Calendar switch lives in Settings, and this is the way to it. It opens a
       presentation; it asks iOS for nothing, because arriving somewhere is not consent. */
    if (event.target.closest && event.target.closest('#hearthCalendarSettings')) {
      root.openHearthSettings && root.openHearthSettings();
      return;
    }
    if (event.target.closest && event.target.closest('#hearthCalendarConnect')) {
      const stack = build();
      if (!stack) return;
      stack.authorization.request({
        explain: () => Promise.resolve(root.confirm('Hearth will read the times, names, and places on your coming week so it can show open time and notice when a plan is far from where you already are.\n\niOS will ask next. Hearth only adds a plan you have reviewed.'))
      }).then(() => render());
    }
  });

  /* One way to change day when it was asked for rather than carried — a number tapped in
     the week, or Today. The day arrives from the side it lives on, so the week answers in
     the same direction the eye just moved. Carrying the day sideways does not come through
     here: a swipe has already shown its own movement, and animating it a second time on
     arrival would be the calendar saying it twice.

     A day at either end of the week can belong to the month next door, which is the one
     case that costs a read. */
  function goToDay(day) {
    if (!session || !Number.isFinite(day)) return;
    const target = startOfDay(day);
    if (target === session.selectedDay) return;
    session.slideFrom = target > session.selectedDay ? 1 : -1;
    session.selectedDay = target;
    if (startOfMonth(target) !== session.monthStart) { session.monthStart = startOfMonth(target); render(); return; }
    render({ reload: false });
  }

  /* ── Carrying the day sideways ─────────────────────────────────────────────────────

     A day view whose only exit is a small number in a row of seven is a day view that
     fights the thumb, and every other day view on the phone answers a sideways push. Left
     goes forward, right goes back.

     This used to be a threshold: push far enough and a different day appeared where the
     last one had been. Two things were wrong with that. Nothing moved with the hand, so
     there was no way to feel whether the push had registered until it already had, and no
     way to change your mind halfway. And it was hung off pointer events, which WebKit
     cancels the instant a scroller so much as looks at a touch — `pointercancel` arrived
     before the finger had travelled its fifty-two pixels and quietly threw the gesture
     away, which is why swiping between days did nothing on a phone and worked on a
     trackpad. Touch is the truth for a finger; the pointer path below is only for a mouse.

     So: the neighbouring days are built when the gesture commits to being horizontal, the
     track follows the finger exactly, and letting go either carries it the rest of the way
     or puts it back. It still has to lose gracefully to everything else a hand might be
     doing here — scrolling the hours, holding a block to lift it, a drag already in
     flight — so it locks direction once and never takes a finger that is already holding
     something. `touch-action: pan-y` on the scroller is what leaves the horizontal part of
     the gesture available to be claimed at all. */
  const PAGE_LOCK_PX = 10;        // travel before the gesture commits to a direction
  const PAGE_COMMIT = 0.22;       // share of the width that carries the day the rest of the way
  const PAGE_FLICK = 0.4;         // px/ms at release, so a short flick still turns the page
  let page = null;

  const pagePoint = event => (event.touches && event.touches.length === 1)
    ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
    : (event.clientX !== undefined ? { x: event.clientX, y: event.clientY } : null);

  /* A day either side of this one, ready to be carried in. Stripped of everything that
     makes a day workable: no ids, because the one `#hearthCalendarScroll` in the document
     has to stay the day you are actually on; no lane, no drag, no handles, because a
     preview sliding past is not something to press. `inert` stops the rest, including the
     focus order and the accessibility tree. */
  function nearPane(day, read) {
    const host = doc.createElement('div');
    host.innerHTML = dayPane(day, '', read);
    const pane = host.firstElementChild;
    if (!pane) return null;
    pane.classList.add('hcal-pane-near');
    pane.setAttribute('aria-hidden', 'true');
    pane.setAttribute('inert', '');
    try { pane.inert = true; } catch (e) {}
    pane.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    pane.querySelectorAll('[data-hcal-lane],[data-hcal-drag],[data-hcal-event],[data-hcal-hold],[data-hcal-pick]')
      .forEach(el => {
        ['hcalLane', 'hcalDrag', 'hcalEvent', 'hcalHold', 'hcalPick', 'hcalPickEnd']
          .forEach(key => { delete el.dataset[key]; });
        el.removeAttribute('tabindex');
        if (el.getAttribute('role') === 'button') el.removeAttribute('role');
        if (el.tagName === 'BUTTON') el.disabled = true;
      });
    pane.querySelectorAll('.hcal-handle').forEach(el => el.remove());
    return pane;
  }

  /* Build the two neighbours and hold the track one pane to the left, so that what was on
     screen stays exactly where it is and there is a day waiting on either side. Both
     arrive at the hour the day you are on is showing — landing at midnight because you
     swiped away from an evening would be the calendar undoing the gesture. */
  function beginPaging() {
    const track = q('hearthCalendarTrack');
    const pager = q('hearthCalendarPager');
    const centre = q('hearthCalendarScroll');
    if (!track || !pager || !centre || track.children.length !== 1) return false;
    let width = 0;
    try { width = pager.getBoundingClientRect().width; } catch (e) { return false; }
    if (!(width > 0)) return false;
    const read = !!(session.status && session.status.ok);
    const before = nearPane(addDays(session.selectedDay, -1), read);
    const after = nearPane(addDays(session.selectedDay, 1), read);
    if (!before || !after) return false;
    track.insertBefore(before, track.firstChild);
    track.appendChild(after);
    track.classList.remove('hcal-paging');
    track.classList.add('hcal-carrying');
    track.style.transform = `translate3d(${-width}px,0,0)`;
    const top = centre.scrollTop;
    [before, after].forEach(pane => {
      const scroller = pane.querySelector('.hcal-scroll');
      if (scroller) scroller.scrollTop = top;
    });
    page.width = width;
    page.track = track;
    return true;
  }

  function carryTo(dx) {
    if (!page || !page.track) return;
    page.track.style.transform = `translate3d(${-page.width + dx}px,0,0)`;
  }

  /* Let go. Either the day is carried the rest of the way and the one that arrives becomes
     the day, or it goes back where it was. Both end in the same repaint, so the track is
     never left holding three days. */
  function settlePaging(dx, velocity) {
    const track = page && page.track;
    const width = page ? page.width : 0;
    page = null;
    if (!track) return;
    if (!session) { resetTrack(track); return; }
    const far = Math.abs(dx) > width * PAGE_COMMIT;
    const thrown = Math.abs(velocity) > PAGE_FLICK && Math.abs(dx) > PAGE_LOCK_PX;
    const step = (far || thrown) ? (dx < 0 ? 1 : -1) : 0;
    const land = () => {
      if (!session) return;
      if (step) {
        const target = addDays(session.selectedDay, step);
        session.selectedDay = target;
        if (startOfMonth(target) !== session.monthStart) {
          session.monthStart = startOfMonth(target);
          render();
          return;
        }
      }
      render({ reload: false });
    };
    if (reduceMotion()) { resetTrack(track); land(); return; }
    track.classList.add('hcal-paging');
    track.style.transform = `translate3d(${-width + step * -width}px,0,0)`;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      track.removeEventListener('transitionend', finish);
      resetTrack(track);
      land();
    };
    track.addEventListener('transitionend', finish);
    // transitionend never fires when the value did not change — a release with no travel.
    // Comfortably past the CSS duration, so the fallback never cuts the settle short.
    root.setTimeout(finish, 520);
  }

  /* The track back to one day, in the same task that will draw the new one — so the moment
     where three days are on screen and none of them is the right one is never painted. */
  function resetTrack(track) {
    track.classList.remove('hcal-paging', 'hcal-carrying');
    track.style.transform = '';
    track.querySelectorAll('.hcal-pane-near').forEach(pane => pane.remove());
  }

  /* ── Pinching the hours ────────────────────────────────────────────────────────────

     How close you want to look at a day is not a fixed thing. A packed Tuesday wants the
     hours pulled apart far enough that a half-hour has room to say what it is; a quiet
     Sunday you are only scanning wants the whole evening on the screen at once. Fifty-six
     pixels an hour was one answer to both.

     Nothing is redrawn while the fingers move. Every hour rule, every block, and the
     timeline's own height are calc() expressions in `--hcal-hour`, so setting that one
     variable moves all of them together — which is also why this is smooth rather than a
     repaint per frame. The hour under the middle of the two fingers is held still, so the
     day grows around what you were already looking at instead of sliding out from under
     you.

     A second finger cancels whatever one finger had begun. A press that was on its way to
     becoming a lift, or a swipe on its way to the next day, is not what someone spreading
     two fingers apart is asking for. */
  let pinch = null;

  const spread = touches => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  function onPinchStart(event) {
    if (pinch || !session || session.editor) return;
    if (!event.touches || event.touches.length !== 2) return;
    const inPager = event.target && event.target.closest && event.target.closest('#hearthCalendarPager');
    if (!inPager) return;
    // A block already in hand keeps the finger; nothing else does.
    if (gesture && gesture.armed) return;
    if (gesture) endGesture();
    if (page) endPaging();
    const scroller = q('hearthCalendarScroll');
    const element = q('hearthCalendarTimeline');
    if (!scroller || !element) return;
    const distance = spread(event.touches);
    if (!(distance > 0)) return;
    let top;
    try { top = scroller.getBoundingClientRect().top; } catch (e) { return; }
    const midpoint = (event.touches[0].clientY + event.touches[1].clientY) / 2;
    const from = hourPx();
    pinch = {
      distance, from, scroller, element,
      // The hour under the fingers, and where on the screen it currently sits.
      hour: (scroller.scrollTop + midpoint - top) / from,
      offset: midpoint - top
    };
    listenDuringPinch(true);
  }

  function onPinchMove(event) {
    if (!pinch) return;
    if (!event.touches || event.touches.length !== 2) { onPinchEnd(); return; }
    const distance = spread(event.touches);
    if (!(distance > 0)) return;
    if (event.cancelable) event.preventDefault();
    const to = Math.min(HOUR_PX_MAX, Math.max(HOUR_PX_MIN, pinch.from * (distance / pinch.distance)));
    pinch.to = to;
    pinch.element.style.setProperty('--hcal-hour', to + 'px');
    retighten(pinch.element);
    const midpoint = (event.touches[0].clientY + event.touches[1].clientY) / 2;
    let top;
    try { top = pinch.scroller.getBoundingClientRect().top; } catch (e) { top = null; }
    // Hold the hour that was between the fingers exactly where it was.
    if (top !== null) pinch.scroller.scrollTop = pinch.hour * to - (midpoint - top);
  }

  /* Which blocks still have room to say more than their name, now that the hours have
     moved. The renderer works this out for itself on every paint, but a pinch deliberately
     does not repaint — so while the fingers are moving, the same question is answered from
     the heights the browser has just laid out. Without it, closing the day up left every
     block still printing a second line it no longer had room for. */
  function retighten(element) {
    element.querySelectorAll('.hcal-block').forEach(block => {
      let height = 0;
      try { height = block.getBoundingClientRect().height; } catch (e) { return; }
      block.classList.toggle('tight', height > 0 && height < TIGHT_PX);
    });
  }

  function onPinchEnd() {
    const held = pinch;
    pinch = null;
    if (!held) return;
    listenDuringPinch(false);
    if (!session || !held.to) return;
    session.hourPx = held.to;
    /* Nothing is repainted. The inline variable the pinch has been writing is the same one
       the next paint would write, so the day is already correct — and a repaint here would
       answer letting go with a flicker. */
    storage.write(ZOOM_KEY, String(Math.round(held.to)));
  }

  function listenDuringPinch(on) {
    const bind = on ? 'addEventListener' : 'removeEventListener';
    doc[bind]('touchmove', onPinchMove, { passive: false, capture: true });
    doc[bind]('touchend', onPinchEnd, true);
    doc[bind]('touchcancel', onPinchEnd, true);
  }

  /* Everything past the first touch is bound for the life of one gesture and unbound with
     it, for the same reason the block drag does it: a permanently attached non-passive
     `touchmove` on the document would tax every scroll in Hearth for a swipe that only
     happens inside one sheet. Non-passive is the whole point — without it the browser has
     already begun scrolling by the time the day could be carried. */
  function listenDuringPaging(on, touch) {
    const bind = on ? 'addEventListener' : 'removeEventListener';
    if (touch) {
      doc[bind]('touchmove', onPageMove, { passive: false, capture: true });
      doc[bind]('touchend', onPageEnd, true);
      doc[bind]('touchcancel', onPageEnd, true);
    } else {
      doc[bind]('pointermove', onPageMove, true);
      doc[bind]('pointerup', onPageEnd, true);
      doc[bind]('pointercancel', onPageEnd, true);
    }
  }

  function onPageStart(event) {
    if (page || pinch) return;
    const touch = !!(event.touches);
    // A touch arrives twice, as a pointer and as a touch. The touch is the one to keep.
    if (!touch && event.pointerType === 'touch') return;
    if (!touch && event.button !== undefined && event.button !== 0) return;
    if (touch && event.touches.length !== 1) return;
    if (!session || session.editor) return;
    if (gesture && gesture.armed) return;      // something is in hand; that gesture owns it
    const inPager = event.target && event.target.closest && event.target.closest('#hearthCalendarPager');
    if (!inPager) return;
    const point = pagePoint(event);
    if (!point) return;
    page = { x: point.x, y: point.y, dx: 0, locked: '', width: 0, track: null,
      lastX: point.x, lastT: Date.now(), velocity: 0, touch };
    listenDuringPaging(true, touch);
  }

  function onPageMove(event) {
    if (!page) return;
    if (!session || session.editor) { endPaging(); return; }
    if (page.locked === 'y') return;
    const point = pagePoint(event);
    if (!point) return;
    const dx = point.x - page.x, dy = point.y - page.y;
    if (!page.locked) {
      if (Math.abs(dx) < PAGE_LOCK_PX && Math.abs(dy) < PAGE_LOCK_PX) return;
      if (Math.abs(dy) >= Math.abs(dx)) { page.locked = 'y'; return; }
      /* Sideways wins over a press that has not become a lift yet: a finger travelling
         this far is reading the week, not picking something up. */
      if (gesture && !gesture.armed) endGesture();
      if (gesture && gesture.armed) { endPaging(); return; }
      if (!beginPaging()) { endPaging(); return; }
      page.locked = 'x';
    }
    const now = Date.now();
    if (now > page.lastT) {
      page.velocity = (point.x - page.lastX) / (now - page.lastT);
      page.lastX = point.x;
      page.lastT = now;
    }
    /* Resistance at the ends of what has been built, so a long drag is one day rather than
       a fast-forward through the month. */
    page.dx = Math.abs(dx) > page.width ? Math.sign(dx) * (page.width + Math.pow(Math.abs(dx) - page.width, 0.6)) : dx;
    carryTo(page.dx);
    if (event.cancelable) event.preventDefault();
  }

  function onPageEnd() {
    if (!page) return;
    if (page.locked !== 'x') { endPaging(); return; }
    const { dx, velocity } = page;
    listenDuringPaging(false, page.touch);
    /* A gesture that moved the day sideways ends in the click the browser sends anyway,
       and if it began on top of an event that click opens it. Carrying the week is not
       also asking to read Tuesday's dentist appointment. The block drag already claimed
       the same grace; a swipe needs it for exactly the same reason, and needs it whether
       it turned the page or sprang back. */
    lastDragEnd = Date.now();
    settlePaging(dx, velocity);
  }

  /* Nothing was carried, so nothing has to be put back — only the listeners let go. */
  function endPaging() {
    if (!page) return;
    const held = page;
    page = null;
    listenDuringPaging(false, held.touch);
    if (held.track) resetTrack(held.track);
  }

  /* Open time for a day, for a caller that wants to hand the calendar a highlight rather
     than have it work one out. Answered only from days Hearth has actually read: an
     unread day returns nothing at all, because "we have no idea" and "you are free" are
     not the same sentence, and only one of them is safe to act on. */
  function findOpenWindows(dayMs, durationMinutes) {
    const day = startOfDay(Number(dayMs));
    if (!Number.isFinite(day)) return [];
    if (!cacheRange || day < cacheRange.from || day >= cacheRange.to) return [];
    const needed = Number(durationMinutes) > 0 ? Number(durationMinutes) * 60000 : 0;
    return openWindows(day, timedEventsOn(day))
      .filter(w => w.end - w.start >= needed)
      .map(w => ({ start: w.start, end: needed ? w.start + needed : w.end }));
  }

  /* ══ The day, edited directly ═══════════════════════════════════════════════════════

     Everything below this line exists so that the calendar can be worked on rather than
     only read. Three things had to be true for that to be safe.

     A gesture is not a form, so it has to be reversible instead of interrogated. A press
     that lands writes to Apple Calendar straight away — that immediacy is the whole point —
     and says what it did with Undo beside the sentence for as long as anyone would want it.
     Deleting still asks first, because deleting is the one thing Undo cannot honour.

     Hearth's own plans and their calendar events are one thing in two places, so an edit
     made here goes through the sync coordinator rather than around it. Moving a Hearth
     plan on the calendar moves it in Tending, on the person's profile, and everywhere else
     it is shown, in the same breath.

     And the calendar can always say no. A read-only calendar, a revoked permission, an
     event deleted in Calendar a moment ago — each comes back as a sentence that leads
     somewhere, and the day is put back exactly as it was. */

  let gesture = null;       // the press currently in the user's hand
  let noticeTimer = null;   // how long "Undo" stays offered
  let autoScroll = null;    // the day walking under a finger held at its edge
  let lastDragEnd = 0;      // a drag ends in a click the browser sends anyway
  let paintOwed = false;    // a repaint that arrived while the day was being held

  const fmtWhen = ms => new Date(ms).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' });

  /* ── What is drawn, kept in step with what was written ── */

  function cachedEvent(id) {
    for (const list of dayCache.values()) {
      const hit = list.find(e => e.id === id);
      if (hit) return hit;
    }
    return null;
  }

  /* Move an event inside the cache the day is drawn from, and hand back what it looked
     like before. The write is the truth; this only keeps the block from snapping back to
     where it was for the moment EventKit takes to answer — and the copy it returns is what
     puts the day back honestly when the answer is no. */
  function patchCache(id, changes) {
    let found = null, fromKey = null;
    dayCache.forEach((list, key) => {
      const hit = list.find(e => e.id === id);
      if (hit) { found = hit; fromKey = key; }
    });
    if (!found) return null;
    const before = { ...found };
    Object.assign(found, changes);
    const toKey = startOfDay(found.startDate);
    if (toKey !== fromKey) {
      dayCache.set(fromKey, (dayCache.get(fromKey) || []).filter(e => e !== found));
      if (!dayCache.has(toKey)) dayCache.set(toKey, []);
      dayCache.get(toKey).push(found);
    }
    (dayCache.get(toKey) || []).sort((a, b) => a.startDate - b.startDate);
    return before;
  }

  function insertCache(event) {
    const key = startOfDay(event.startDate);
    if (!dayCache.has(key)) dayCache.set(key, []);
    dayCache.get(key).push(event);
    dayCache.get(key).sort((a, b) => a.startDate - b.startDate);
  }

  function dropCache(id) {
    dayCache.forEach((list, key) => {
      if (list.some(e => e.id === id)) dayCache.set(key, list.filter(e => e.id !== id));
    });
  }

  /* Which Hearth plan, if any, this calendar event is the other half of. */
  function occurrenceIdFor(externalId) {
    /* A plan Hearth is holding on its own has no external event to look a link up from, so
       it carries its occurrence in its id. Checked before the link table rather than after,
       because there is nothing in that table to find. */
    const raw = String(externalId || '');
    if (raw.startsWith(HEARTH_ONLY)) return raw.slice(HEARTH_ONLY.length) || null;
    const stack = build();
    if (!stack || !externalId) return null;
    try {
      const link = stack.links.all().find(l => l.externalEventIdentifier === String(externalId));
      return link ? link.occurrenceId : null;
    } catch (e) { return null; }
  }

  /* ── What just happened, and the way back ── */

  function notice(message, undo) {
    if (!session) return;
    session.notice = { message: String(message || ''), undo: typeof undo === 'function' ? undo : null };
    const mine = session.notice;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = root.setTimeout(() => {
      noticeTimer = null;
      if (session && session.notice === mine) { session.notice = null; if (!session.editor) paint(session.status); }
    }, NOTICE_MS);
    if (!session.editor) paint(session.status);
  }

  function clearNotice() {
    if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
    if (!session) return;
    session.notice = null;
    if (!session.editor) paint(session.status);
  }

  function noticeBar() {
    if (!session || !session.notice) return '';
    const n = session.notice;
    return `<div class="hcal-notice" role="status">
      <span class="hcal-notice-text">${esc(n.message)}</span>
      ${n.undo
        ? '<button type="button" class="hcal-notice-action" data-hcal-undo>Undo</button>'
        : '<button type="button" class="hcal-notice-action" data-hcal-notice-dismiss>OK</button>'}
    </div>`;
  }

  function takeItBack() {
    const n = session && session.notice;
    if (!n || !n.undo) return;
    const undo = n.undo;
    clearNotice();
    Promise.resolve().then(undo);
  }

  /* ── A time being held for whoever opened the calendar ── */

  function holdBar() {
    if (!session || !session.hold || !session.onPick) return '';
    const { start, end } = session.hold;
    return `<div class="hcal-holdbar">
      <div class="hcal-holdbar-said">
        <span class="hcal-holdbar-when">${esc(longDay(start))}</span>
        <span class="hcal-holdbar-note">${esc(fmtTime(start))} – ${esc(fmtTime(end))} · not on your calendar yet</span>
      </div>
      <div class="hcal-holdbar-acts">
        <button type="button" class="hcal-holdbar-cancel" data-hcal-hold-cancel>Clear</button>
        <button type="button" class="hcal-holdbar-confirm" data-hcal-hold-confirm>Choose this time</button>
      </div>
    </div>`;
  }

  function handOverHold() {
    if (!session || !session.hold) return;
    const held = session.hold;
    if (session.onPick) {
      /* The end as well as the start, because the block can be stretched from either grip
         and a length chosen by dragging it against the hours is a real answer. A caller that
         only cares when it starts can still ignore the second argument. */
      try { session.onPick(held.start, held.end); } catch (e) {}
      close();
      return;
    }
    session.hold = null;
    openEditorForNew(held.start, held.end);
  }

  /* ── The event, opened ── */

  function defaultNewStart(day) {
    if (day !== startOfDay(Date.now())) return atHour(day, 9);
    return atHour(day, Math.min(23, Math.ceil(hourOfDay(Date.now()) + 0.01)));
  }

  function openEditorForNew(startMs, endMs) {
    if (!session) return;
    const start = Number(startMs);
    if (!Number.isFinite(start)) return;
    const end = Number(endMs) > start ? Number(endMs) : start + NEW_EVENT_HOURS * 3600000;
    session.lifted = null;
    session.hold = null;
    session.editor = {
      mode: 'create', id: null, hearth: false, occurrenceId: null, allDay: false, notesLocked: false,
      title: '', location: '', notes: '',
      date: dateInput(start), start: timeInput(start), end: timeInput(end),
      error: '', busy: false
    };
    paint(session.status);
  }

  function openEditorForEvent(id) {
    if (!session) return;
    const found = cachedEvent(id);
    if (!found) return;
    const occurrenceId = occurrenceIdFor(found.id);
    session.lifted = null;
    session.editor = {
      mode: 'edit', id: found.id, hearth: !!found.hearth, occurrenceId,
      allDay: !!found.allDay,
      /* A Hearth plan's notes are written from the plan itself — who it is with, what it
         is for, what is still open. Letting them be typed over here would mean the next
         time anything about the plan changed, the typing would silently vanish. */
      notesLocked: !!occurrenceId,
      title: found.title || '', location: found.location || '', notes: found.description || '',
      date: dateInput(found.startDate), start: timeInput(found.startDate), end: timeInput(found.endDate),
      /* The hours this event already had, so a save that only changed its name does not send a
         time nobody touched — the fields are minute-precision, so re-sending them can differ
         from the stored value by seconds, and for a plan already answered for that is the
         difference between a title being saved and the whole save being refused. */
      wasStart: found.startDate, wasEnd: found.endDate,
      error: '', busy: false
    };
    paint(session.status);
  }

  function closeEditor() {
    if (!session) return;
    const wasId = session.editor && session.editor.id;
    session.editor = null;
    session.dayArriving = true;   // the day is coming back, so let it come back gently
    // A refresh that arrived while the event was open is owed the day now.
    if (session.staleWhileEditing) { session.staleWhileEditing = false; render(); return; }
    paint(session.status);
    if (!wasId) return;
    // Back to the block that was opened, so a keyboard does not land at the top again.
    requestAnimationFrame(() => {
      const block = findBlock(wasId);
      if (block) { try { block.focus({ preventScroll: true }); } catch (e) {} }
    });
  }

  const FIELDS = {
    title: 'hearthCalendarFieldTitle', date: 'hearthCalendarFieldDate',
    start: 'hearthCalendarFieldStart', end: 'hearthCalendarFieldEnd',
    location: 'hearthCalendarFieldLocation', notes: 'hearthCalendarFieldNotes'
  };

  /* Typed text lives in the DOM until something asks for it. Reading it back before every
     repaint is what lets an error message appear without taking the sentence the user was
     halfway through writing with it. */
  function syncEditorFields() {
    const ed = session && session.editor;
    if (!ed) return;
    Object.keys(FIELDS).forEach(key => {
      const el = q(FIELDS[key]);
      if (el && !el.disabled && !el.readOnly) ed[key] = el.value;
    });
  }

  function paintEditor(body) {
    const ed = session.editor;
    const creating = ed.mode === 'create';
    // Where the day was, so it is still there when the event closes.
    const scroller = q('hearthCalendarScroll');
    if (scroller) session.resumeTop = scroller.scrollTop;
    body.innerHTML = `<div class="hcal-editor${reduceMotion() ? '' : ' hcal-arrive'}">
      <div class="hcal-editor-bar">
        <button type="button" class="hcal-editor-back" data-hcal-editor-cancel>Cancel</button>
        <h2 class="hcal-editor-heading" id="hearthCalendarEditorHeading" tabindex="-1">${creating ? 'New event' : 'Event'}</h2>
        <button type="button" class="hcal-editor-save" data-hcal-editor-save${ed.busy ? ' disabled' : ''}>${creating ? 'Add' : 'Done'}</button>
      </div>
      <!-- The promise about when a change reaches the calendar, said where the change is
           actually made. It used to live in a caption above the whole sheet, which meant it
           was also on screen over the day itself, describing nothing. -->
      <p class="hcal-editor-note">${creating
        ? 'Nothing is added to your calendar until you tap Add.'
        : 'Changes reach your calendar when you tap Done.'}</p>
      <div class="hcal-editor-fields">
        <label class="hcal-field"><span class="hcal-field-label">Title</span>
          <input type="text" class="hcal-input" id="${FIELDS.title}" value="${esc(ed.title)}" placeholder="What is it?" enterkeyhint="done"></label>
        <label class="hcal-field"><span class="hcal-field-label">Day</span>
          <input type="date" class="hcal-input" id="${FIELDS.date}" value="${esc(ed.date)}"${ed.allDay ? ' disabled' : ''}></label>
        ${ed.allDay
          ? '<p class="hcal-field-note">This is an all-day event. Hearth keeps it that way — its day and hours can be changed in Calendar.</p>'
          : `<div class="hcal-field-pair">
              <label class="hcal-field"><span class="hcal-field-label">Starts</span>
                <input type="time" class="hcal-input" id="${FIELDS.start}" value="${esc(ed.start)}"></label>
              <label class="hcal-field"><span class="hcal-field-label">Ends</span>
                <input type="time" class="hcal-input" id="${FIELDS.end}" value="${esc(ed.end)}"></label>
            </div>`}
        <label class="hcal-field"><span class="hcal-field-label">Where</span>
          <input type="text" class="hcal-input" id="${FIELDS.location}" value="${esc(ed.location)}" placeholder="Optional"></label>
        <label class="hcal-field"><span class="hcal-field-label">Notes</span>
          <textarea class="hcal-input hcal-textarea" id="${FIELDS.notes}" rows="3" placeholder="Optional"${ed.notesLocked ? ' readonly' : ''}>${esc(ed.notes)}</textarea></label>
        <p class="hcal-editor-error" role="alert">${esc(ed.error)}</p>
        ${ed.hearth ? '<p class="hcal-field-note">Kept by Hearth. Changing the time here changes the plan in Tending too, and Hearth writes these notes from the plan.</p>' : ''}
        ${creating
          ? '<p class="hcal-field-note">This goes on your default calendar. No one is invited.</p>'
          : '<button type="button" class="hcal-delete" data-hcal-editor-delete>Delete event</button>'}
      </div>
    </div>`;
    requestAnimationFrame(() => {
      if (!session || !session.editor) return;
      const target = creating ? q(FIELDS.title) : q('hearthCalendarEditorHeading');
      if (target) { try { target.focus({ preventScroll: true }); } catch (e) {} }
    });
  }

  function routeEditorClick(event) {
    if (!session || !session.editor) return false;
    if (event.target.closest('[data-hcal-editor-cancel]')) { closeEditor(); return true; }
    if (event.target.closest('[data-hcal-editor-save]')) { saveEditor(); return true; }
    if (event.target.closest('[data-hcal-editor-delete]')) { deleteFromEditor(); return true; }
    return true;  // while an event is open, nothing behind it is reachable
  }

  /* The one place a change leaves Hearth. A linked plan goes through the sync coordinator
     so both halves move together; anything else is the user's own calendar event and is
     written straight. */
  async function writeEvent(id, occurrenceId, changes) {
    const stack = build();
    if (!stack) return { ok: false, reason: 'unavailable' };
    if (occurrenceId) {
      const mapped = {};
      if (changes.title !== undefined) mapped.title = changes.title;
      if (changes.startDate !== undefined) mapped.startDate = changes.startDate;
      if (changes.endDate !== undefined) mapped.endDate = changes.endDate;
      if (changes.location !== undefined) mapped.location = changes.location || null;
      const pushed = await stack.sync.pushUpdate(occurrenceId, mapped);
      if (!pushed.ok) return { ok: false, reason: pushed.reason };
      /* A plan Hearth is keeping that never reached a calendar is finished when the plan is
         written; there is no external event, so there is nothing else to wait for and
         nothing to report as failed. Reporting `unlinked` as a failure told the user their
         change had not been made while it sat saved in front of them — which is the exact
         shape of lie this surface exists not to tell. Every other reason still means what it
         has always meant: the record moved and the calendar did not. */
      if (!pushed.externalWritten && pushed.reason !== 'unlinked') return { ok: false, reason: pushed.reason || 'failed' };
      return { ok: true };
    }
    return stack.events.update(id, changes);
  }

  async function saveEditor() {
    const ed = session && session.editor;
    if (!ed || ed.busy) return;
    syncEditorFields();
    const title = String(ed.title || '').trim();
    const location = String(ed.location || '').trim();
    if (!title) {
      ed.error = 'Give it a name, so the day tells you what it is.';
      paint(session.status);
      requestAnimationFrame(() => { const el = q(FIELDS.title); if (el) el.focus({ preventScroll: true }); });
      return;
    }
    let start = null, end = null;
    if (!ed.allDay) {
      start = parseLocal(ed.date, ed.start);
      end = parseLocal(ed.date, ed.end);
      if (start === null || end === null) {
        ed.error = 'That day and time do not work. Check them and try again.';
        paint(session.status);
        return;
      }
      // An evening that ends before it began is one that runs past midnight.
      if (end <= start) end += DAY;
    }
    ed.busy = true; ed.error = '';
    paint(session.status);

    const stack = build();
    if (!stack) { failEditor(ed, 'unavailable'); return; }

    if (ed.mode === 'create') {
      const made = await stack.events.create({ title, startDate: start, endDate: end, location, description: ed.notes });
      if (!session || session.editor !== ed) return;
      if (!made.ok) { failEditor(ed, made.reason); return; }
      session.editor = null;
      session.staleWhileEditing = false;
      session.selectedDay = startOfDay(start);
      insertCache({
        id: String(made.externalEventIdentifier), calendarId: null, title,
        location: location || null, description: String(ed.notes || '') || null,
        startDate: start, endDate: end, allDay: false, timeZone: null,
        lastModifiedDate: Date.now(), isDetached: false, hearth: false
      });
      haptic('success');
      if (startOfMonth(start) !== session.monthStart) { session.monthStart = startOfMonth(start); render(); }
      notice(`“${title}” is on your calendar for ${fmtWhen(start)}.`, () => undoCreate(String(made.externalEventIdentifier), title));
      return;
    }

    const changes = { title, location };
    if (!ed.notesLocked) changes.description = String(ed.notes || '');
    if (!ed.allDay && (start !== ed.wasStart || end !== ed.wasEnd)) { changes.startDate = start; changes.endDate = end; }
    const result = await writeEvent(ed.id, ed.occurrenceId, changes);
    if (!session || session.editor !== ed) return;
    if (!result.ok) { failEditor(ed, result.reason); return; }
    const patch = { title, location: location || null };
    if (!ed.notesLocked) patch.description = String(ed.notes || '') || null;
    if (!ed.allDay) { patch.startDate = start; patch.endDate = end; }
    patchCache(ed.id, patch);
    session.editor = null;
    session.staleWhileEditing = false;
    session.staleWhileEditing = false;
    if (!ed.allDay) session.selectedDay = startOfDay(start);
    haptic('success');
    if (!ed.allDay && startOfMonth(start) !== session.monthStart) { session.monthStart = startOfMonth(start); render(); }
    notice(`“${title}” is saved${ed.allDay ? '' : ` for ${fmtWhen(start)}`}.`, null);
  }

  function failEditor(ed, reason) {
    if (!session || session.editor !== ed) return;
    ed.busy = false;
    ed.error = sayReason(reason);
    paint(session.status);
  }

  /* The one act Undo cannot honour, so it is the one act that still asks. */
  async function deleteFromEditor() {
    const ed = session && session.editor;
    if (!ed || ed.mode !== 'edit' || ed.busy) return;
    syncEditorFields();
    const label = String(ed.title || '').trim() || 'this event';
    // A plan Hearth is holding on its own is not on anybody's calendar, and saying it is
    // would be asking the user to agree to something that is not what happens.
    const hearthOnly = !!(ed.id && String(ed.id).startsWith(HEARTH_ONLY));
    /* A plan the user already answered for is not taken with its event — only the event goes,
       and the question must not say otherwise. */
    const known = ed.occurrenceId ? build() : null;
    const plan = known ? known.occurrences.find(ed.occurrenceId) : null;
    const answered = !!(plan && known.occurrences.isAnswered(plan));
    const agreed = await ask({
      summary: hearthOnly
        ? `Let go of “${label}”? Hearth stops keeping this plan. Nothing on your calendar changes.`
        : answered
          ? `Delete “${label}” from your calendar? It stays in your shared history.`
          : ed.occurrenceId
            ? `Delete “${label}” from your calendar? The plan Hearth is keeping goes with it.`
            : `Delete “${label}” from your calendar? This cannot be undone.`
    });
    if (agreed !== true || !session || session.editor !== ed) return;
    ed.busy = true; ed.error = '';
    paint(session.status);
    const stack = build();
    let result;
    if (!stack) result = { ok: false, reason: 'unavailable' };
    else if (ed.occurrenceId) {
      const done = await stack.sync.cancelOccurrence(ed.occurrenceId, { externalAction: hearthOnly ? 'leave' : 'delete' });
      const settled = done.ok && done.externalAction === (hearthOnly ? 'leave' : 'delete');
      result = settled ? { ok: true } : { ok: false, reason: done.reason || 'failed' };
    } else result = await stack.events.remove(ed.id);
    if (!session || session.editor !== ed) return;
    if (!result.ok) { failEditor(ed, result.reason); return; }
    dropCache(ed.id);
    session.editor = null;
    session.staleWhileEditing = false;
    session.staleWhileEditing = false;
    haptic('light');
    notice(hearthOnly ? `Hearth has let go of “${label}”.`
      : answered ? `“${label}” was deleted from your calendar. It stays in your shared history.`
        : `“${label}” was deleted from your calendar.`, null);
  }

  async function undoCreate(id, title) {
    const stack = build();
    if (!stack || !session) return;
    const result = await stack.events.remove(id);
    if (!session) return;
    if (!result.ok) { notice(sayReason(result.reason), null); return; }
    dropCache(id);
    notice(`“${title}” was taken back off your calendar.`, null);
  }

  function undoTimes(id, occurrenceId, before, label) {
    return async () => {
      if (!session) return;
      const result = await writeEvent(id, occurrenceId, { startDate: before.startDate, endDate: before.endDate });
      if (!session) return;
      if (!result.ok) { notice(sayReason(result.reason), null); return; }
      patchCache(id, { startDate: before.startDate, endDate: before.endDate });
      session.selectedDay = startOfDay(before.startDate);
      notice(`“${label}” is back at ${fmtWhen(before.startDate)}.`, null);
    };
  }

  /* ── Press, lift, drag ── */

  function laneMetrics() {
    const element = q('hearthCalendarTimeline');
    if (!element) return null;
    let rect;
    try { rect = element.getBoundingClientRect(); } catch (e) { return null; }
    if (!rect || rect.height <= 0) return null;
    return { top: rect.top, hourPx: rect.height / 24 };
  }
  const hourAt = (clientY, metrics) => Math.max(0, Math.min(24, (clientY - metrics.top) / metrics.hourPx));

  function findBlock(id) {
    const all = doc.querySelectorAll('.hcal-block[data-hcal-event]');
    for (let i = 0; i < all.length; i++) if (all[i].dataset.hcalEvent === String(id)) return all[i];
    return null;
  }

  function onPointerDown(event) {
    if (!session || session.editor || gesture || pinch) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target;
    if (!target || !target.closest) return;
    const lane = target.closest('[data-hcal-lane]');
    if (!lane) return;
    // An offered window is a tap that means "this one", not a canvas to draw on.
    if (target.closest('[data-hcal-pick]')) return;
    const metrics = laneMetrics();
    if (!metrics) return;
    const block = target.closest('[data-hcal-drag]');
    const handle = target.closest('[data-hcal-handle]');
    const isHold = !!(block && block.hasAttribute('data-hcal-hold'));
    gesture = {
      pointerId: event.pointerId, day: Number(lane.dataset.hcalLane), metrics, lane,
      startX: event.clientX, startY: event.clientY,
      element: block || null, isHold, eventId: block && !isHold ? String(block.dataset.hcalEvent || '') : '',
      kind: 'press', armed: false, moved: false, timer: null, scroller: null,
      origin: null, current: null, grab: 0
    };
    listenDuringGesture(true);
    if (handle && block) {
      // A grip only exists on a block already lifted, so it needs no second hold.
      gesture.kind = handle.dataset.hcalHandle === 'top' ? 'resize-top' : 'resize-bottom';
      beginDrag(event.clientY);
      return;
    }
    if (block && (isHold || session.lifted === gesture.eventId)) {
      gesture.kind = 'move';
      beginDrag(event.clientY);
      return;
    }
    /* With someone waiting for a time, a press on top of something still means "put it
       here". The user came to choose an hour, not to rearrange their week; two things can
       share an hour, and the day already draws them side by side. Lifting an existing event
       is a real calendar write, and it is not what was asked for on this screen. In Tending,
       where the point is the week itself, a press on an event still lifts it. */
    gesture.kind = (block && !session.onPick) ? 'lift' : 'create';
    const x = event.clientX, y = event.clientY;
    gesture.timer = root.setTimeout(() => onLongPress(x, y), LONG_PRESS_MS);
  }

  function currentTimes(g) {
    if (g.isHold) return session.hold ? { start: session.hold.start, end: session.hold.end } : null;
    const found = cachedEvent(g.eventId);
    return found ? { start: found.startDate, end: found.endDate } : null;
  }

  function beginDrag(clientY) {
    const g = gesture;
    const times = g && currentTimes(g);
    if (!times) { endGesture(); return; }
    g.origin = times;
    g.current = { start: times.start, end: times.end };
    // Where in the block the finger actually landed, so it does not jump under the touch.
    const drawnStart = startOfDay(times.start) === g.day ? hourOfDay(times.start) : 0;
    g.grab = hourAt(clientY, g.metrics) - drawnStart;
    g.armed = true;
    if (g.element) {
      g.element.classList.add('dragging');
      try { g.element.setPointerCapture(g.pointerId); } catch (e) {}
    }
    const scroller = q('hearthCalendarScroll');
    if (scroller) { scroller.classList.add('hcal-locked'); g.scroller = scroller; }
  }

  /* ── Nothing may replace the DOM while a finger is on it ──────────────────────────

     A browser sends the whole of a touch to the node the touch began on. Take that node
     out of the document and the rest of the gesture goes with it: the path no longer
     reaches the document, so every `touchmove` and the `touchend` are delivered to nothing.
     The pointer stream is no help either, because the scroller has usually had it cancelled
     a moment earlier.

     Lifting a block used to repaint the entire calendar body to draw the grips, which did
     exactly that. The block picked itself up and then froze: the drag went nowhere, the
     release was never seen, no write happened, and the day was left holding an event that
     was still stuck to the finger until the sheet was closed. That is why an event could
     not be moved or stretched on a phone while both worked perfectly with a mouse — a mouse
     keeps its pointer, so nothing about it was ever cancelled.

     So the two things a long press produces are made in place instead. The block already on
     screen grows its grips, and a new held time is inserted into the lane that is already
     there. Everything else about the day is left exactly as it was drawn, and the release
     repaints properly once the finger has gone. */
  function liftInPlace(element) {
    doc.querySelectorAll('.hcal-block.lifted').forEach(other => {
      if (other === element) return;
      other.classList.remove('lifted');
      other.querySelectorAll('.hcal-handle').forEach(handle => handle.remove());
    });
    element.classList.add('lifted');
    if (!element.querySelector('.hcal-handle')) element.insertAdjacentHTML('beforeend', grips());
  }

  function onLongPress(clientX, clientY) {
    const g = gesture;
    if (!g || g.armed || !session || session.editor) return;
    g.timer = null;
    if (g.kind === 'lift') {
      if (!g.eventId || !g.element) { endGesture(); return; }
      session.lifted = g.eventId;
      haptic('light');
      liftInPlace(g.element);
      g.kind = 'move';
      beginDrag(clientY);
      return;
    }
    /* Something new, centred where the finger is — as long as the activity usually lasts
       when Hearth knows what it is, an hour when it does not. */
    if (!g.lane) { endGesture(); return; }
    const lengthHours = session.prefer ? Math.min(24, session.prefer.minutes / 60) : NEW_EVENT_HOURS;
    const hour = Math.max(0, Math.min(24 - lengthHours, snapHour(hourAt(clientY, g.metrics) - lengthHours / 2)));
    const start = atHour(g.day, hour);
    session.lifted = null;
    session.hold = { start, end: start + lengthHours * 3600000 };
    haptic('light');
    g.lane.querySelectorAll('[data-hcal-hold]').forEach(old => old.remove());
    g.lane.insertAdjacentHTML('beforeend', holdBlock(g.day, session.hold, { column: 0, columns: 1 }));
    const fresh = g.lane.querySelector('[data-hcal-hold]');
    if (!fresh) { endGesture(); return; }
    g.element = fresh;
    g.isHold = true;
    g.kind = 'move';
    beginDrag(clientY);
  }

  function onPointerMove(event) {
    const g = gesture;
    if (!g || event.pointerId !== g.pointerId) return;
    if (!g.armed) {
      // Travel before the hold completes means the day is being read, not rearranged.
      if (Math.abs(event.clientX - g.startX) > DRAG_TOLERANCE || Math.abs(event.clientY - g.startY) > DRAG_TOLERANCE) endGesture();
      return;
    }
    g.moved = true;
    event.preventDefault();
    applyDrag(event.clientY);
    edgeScroll(event.clientY);
  }

  function applyDrag(clientY) {
    const g = gesture;
    if (!g || !g.armed) return;
    g.metrics = laneMetrics() || g.metrics;
    const pointerHour = hourAt(clientY, g.metrics);
    if (g.kind === 'move') {
      const length = g.origin.end - g.origin.start;
      const lengthHours = Math.min(24, length / 3600000);
      const hour = Math.max(0, Math.min(24 - lengthHours, snapHour(pointerHour - g.grab)));
      const start = atHour(g.day, hour);
      g.current = { start, end: start + length };
    } else if (g.kind === 'resize-top') {
      const hour = Math.max(0, Math.min(24, snapHour(pointerHour)));
      const latest = g.current.end - MIN_BLOCK_MS;
      g.current = { start: Math.min(atHour(g.day, hour), latest), end: g.current.end };
    } else {
      const hour = Math.max(0, Math.min(24, snapHour(pointerHour)));
      const earliest = g.current.start + MIN_BLOCK_MS;
      g.current = { start: g.current.start, end: Math.max(atHour(g.day, hour), earliest) };
    }
    drawDrag();
  }

  function drawDrag() {
    const g = gesture;
    if (!g || !g.element) return;
    // Full width while it is in the air, so nothing it passes over hides it.
    g.element.style.cssText = blockPosition(g.day, g.current.start, g.current.end, { column: 0, columns: 1 });
    const meta = g.element.querySelector('.hcal-event-meta');
    if (meta) meta.textContent = `${fmtTime(g.current.start)} – ${fmtTime(g.current.end)}`;
  }

  /* A finger held at the top or bottom edge walks the day under it, because an evening you
     cannot scroll to is an evening you cannot drag to.

     The speed ramps with how far into the edge the finger has gone. A flat rate was the
     first version and it was unusable: a fixed nine pixels a frame is nearly ten hours a
     second, so brushing the edge on the way to somewhere else threw the event halfway
     across the day. Barely inside the band it creeps; pressed right to the edge it covers
     the day in a few seconds. */
  function edgeScroll(clientY) {
    const g = gesture;
    const scroller = g && g.scroller;
    if (!scroller) return;
    let rect;
    try { rect = scroller.getBoundingClientRect(); } catch (e) { return; }
    const EDGE = 44, MAX_STEP = 4;
    const near = rect.top + EDGE, far = rect.bottom - EDGE;
    const delta = clientY < near ? -Math.ceil(Math.min(1, (near - clientY) / EDGE) * MAX_STEP)
      : clientY > far ? Math.ceil(Math.min(1, (clientY - far) / EDGE) * MAX_STEP)
      : 0;
    if (!delta) { stopEdgeScroll(); return; }
    if (autoScroll) { autoScroll.delta = delta; autoScroll.clientY = clientY; return; }
    autoScroll = { delta, clientY, frame: 0 };
    const step = () => {
      if (!gesture || !autoScroll) return;
      const before = scroller.scrollTop;
      scroller.scrollTop = before + autoScroll.delta;
      if (scroller.scrollTop !== before) applyDrag(autoScroll.clientY);
      autoScroll.frame = root.requestAnimationFrame(step);
    };
    autoScroll.frame = root.requestAnimationFrame(step);
  }

  function stopEdgeScroll() {
    if (!autoScroll) return;
    try { root.cancelAnimationFrame(autoScroll.frame); } catch (e) {}
    autoScroll = null;
  }

  function endGesture() {
    stopEdgeScroll();
    const g = gesture;
    gesture = null;
    listenDuringGesture(false);
    if (!g) return;
    if (g.timer) clearTimeout(g.timer);
    if (g.element) {
      if (g.element.classList) g.element.classList.remove('dragging');
      if (g.armed) { try { g.element.releasePointerCapture(g.pointerId); } catch (e) {} }
    }
    if (g.scroller) g.scroller.classList.remove('hcal-locked');
    // Whatever asked to redraw the day while it was being held is owed it now.
    if (paintOwed && session) { paintOwed = false; paint(session.status); }
  }

  function onPointerUp(event) {
    const g = gesture;
    if (!g || (event && event.pointerId !== undefined && event.pointerId !== g.pointerId)) return;
    finishGesture(g);
  }

  /* The finger left. Reached from either `pointerup` or `touchend`, whichever the engine
     still bothers to send — for a touch that WebKit has already cancelled the pointer for,
     `touchend` is the only one that arrives. Whichever gets here first ends the gesture,
     and the other finds nothing left to end. */
  function finishGesture(g) {
    if (!g || g !== gesture) return;
    if (!g.armed) { endGesture(); return; }   // a plain tap; the click that follows opens it
    const settled = { day: g.day, isHold: g.isHold, eventId: g.eventId, origin: g.origin, current: g.current };
    endGesture();
    lastDragEnd = Date.now();
    settleDrag(settled);
  }

  async function settleDrag(g) {
    if (!session || session.editor || !g.current || !g.origin) return;
    if (g.isHold) {
      session.hold = { start: g.current.start, end: g.current.end };
      /* In Tending a new block is a real event waiting for a name, so the day steps aside
         for it the moment the finger lifts. When somebody is waiting for a time instead,
         the block stays where it was put and the bar underneath hands it over. */
      if (!session.onPick) { openEditorForNew(g.current.start, g.current.end); return; }
      haptic('light');
      paint(session.status);
      return;
    }
    const changed = g.current.start !== g.origin.start || g.current.end !== g.origin.end;
    if (!g.eventId || !changed) { paint(session.status); return; }
    const before = patchCache(g.eventId, { startDate: g.current.start, endDate: g.current.end });
    if (!before) { render(); return; }
    session.lifted = g.eventId;
    session.selectedDay = startOfDay(g.current.start);
    haptic('success');
    paint(session.status);
    const label = before.title || 'That event';
    const occurrenceId = before.hearth ? occurrenceIdFor(g.eventId) : null;
    const result = await writeEvent(g.eventId, occurrenceId, { startDate: g.current.start, endDate: g.current.end });
    if (!session) return;
    if (!result.ok) {
      // Put the day back exactly as it was, and say why rather than leaving a lie on screen.
      patchCache(g.eventId, { startDate: before.startDate, endDate: before.endDate });
      session.selectedDay = startOfDay(before.startDate);
      notice(sayReason(result.reason), null);
      return;
    }
    notice(g.current.start !== g.origin.start
      ? `“${label}” moved to ${fmtWhen(g.current.start)}.`
      : `“${label}” now runs until ${fmtTime(g.current.end)}.`,
    undoTimes(g.eventId, occurrenceId, before, label));
  }

  /* Everything except the first touch is bound for the life of one gesture and unbound
     with it. A permanently attached non-passive `touchmove` on the document would tax
     every scroll in Hearth — the person list, the memory book, Tending — for a lift that
     happens inside one sheet, and a calendar cannot be allowed to slow down the app it
     lives in. */
  function cancelGesture() {
    const wasArmed = !!(gesture && gesture.armed);
    endGesture();
    if (wasArmed && session && !session.editor) paint(session.status);
  }

  /* A cancelled pointer is not a cancelled finger.

     WebKit fires `pointercancel` the moment a scroller decides it might want a touch — which
     inside a timeline is almost immediately, before the four hundred milliseconds a lift
     takes have passed. Taking that at face value threw away the press every time, so on a
     phone a block could not be picked up, and therefore could not be moved and its grips
     never appeared to be dragged. Both worked on a trackpad, which is exactly the shape of
     a bug that survives being tested on a desktop.

     So for a touch the pointer's opinion is ignored entirely and the touch events are the
     truth: `onTouchMove` below cancels a press that travels too far, and `touchend` ends
     it. A real mouse has no such second channel, so a cancelled mouse pointer still ends
     the gesture. */
  function onPointerCancel(event) {
    if (event && event.pointerType === 'touch') return;
    cancelGesture();
  }

  /* The finger, for a gesture the pointer stream may already have abandoned. Before the
     press has become a lift this is what notices the hand moving away and lets the scroll
     have it; afterwards it is both the thing that drives the drag and the one thing that
     reliably stops a WebKit scroll the engine has already begun classifying — `touch-action`
     set after the fact does not apply to a gesture in flight, so a lift has to answer in
     the language the engine is still listening to. */
  function onTouchMove(event) {
    const g = gesture;
    if (!g) return;
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    if (!g.armed) {
      // Travel before the hold completes means the day is being read, not rearranged.
      if (Math.abs(touch.clientX - g.startX) > DRAG_TOLERANCE
        || Math.abs(touch.clientY - g.startY) > DRAG_TOLERANCE) endGesture();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    g.moved = true;
    applyDrag(touch.clientY);
    edgeScroll(touch.clientY);
  }

  function onTouchEnd(event) {
    const g = gesture;
    if (!g) return;
    if (event && event.touches && event.touches.length) return;  // a second finger is still down
    finishGesture(g);
  }

  // iOS answers a long press with a selection callout. Not while the press means something.
  function onContextMenu(event) { if (gesture && gesture.armed) event.preventDefault(); }

  function listenDuringGesture(on) {
    const bind = on ? 'addEventListener' : 'removeEventListener';
    doc[bind]('pointermove', onPointerMove, true);
    doc[bind]('pointerup', onPointerUp, true);
    doc[bind]('pointercancel', onPointerCancel, true);
    doc[bind]('touchmove', onTouchMove, { passive: false, capture: true });
    doc[bind]('touchend', onTouchEnd, true);
    doc[bind]('touchcancel', cancelGesture, true);
    doc[bind]('contextmenu', onContextMenu, true);
  }

  doc.addEventListener('pointerdown', onPointerDown, true);
  /* Only the first touch is bound for the life of the sheet, and both entry points into a
     gesture are passive: a press or a swipe reads the finger before it decides whether it
     wants it. Everything that fights for the finger is bound afterwards, per gesture. */
  doc.addEventListener('touchstart', onPageStart, { passive: true });
  doc.addEventListener('pointerdown', onPageStart, { passive: true });
  doc.addEventListener('touchstart', onPinchStart, { passive: true });

  root.HearthCalendarSurface = {
    open, close, render, stack: build,
    // `isOpen` has always meant the modal sheet, and callers depend on that meaning.
    isOpen: () => !!(session && session.mode !== 'root'),
    mount, unmount, selectedDay, isMounted: () => !!(session && session.mode === 'root'),
    describeOccurrence, findOpenWindows
  };

  /* Built at load rather than on first open. The stack used to appear only once the
     calendar sheet had been opened, so a command arriving from the agent, a notification,
     or a restored session before that found nothing wired and refused — a confirmation
     gate that fails closed is correct, but failing because the machinery was never
     assembled is not the same thing, and read like a permission problem to the user. */
  function installEagerly() {
    if (build()) return;
    // Module scripts can finish out of order; try again once the document is ready.
    doc.addEventListener('DOMContentLoaded', () => build(), { once: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', installEagerly, { once: true });
  else installEagerly();
})(typeof globalThis !== 'undefined' ? globalThis : this);
