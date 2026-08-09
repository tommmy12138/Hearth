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
   where a plan could go. From a Gathering it chooses: a tap returns a time to the draft
   and writes nothing, because picking a Thursday is not claiming it. */
(function installCalendarSurface(root) {
  'use strict';
  if (!root || !root.document) return;

  const doc = root.document;
  const q = id => doc.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DAY = 86400000;

  let wired = null;      // the domain stack, built lazily so load order cannot matter
  let session = null;    // {source, draft, onPick, selectedDay, returnFocus}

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
      S = root.HearthCalendarSync, C = root.HearthCommands;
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
    const commands = C.createHearthCommandService({
      occurrences, links, sync, emit,
      formatTime: ms => new Date(ms).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' }),
      confirm: ask
    });
    wired = { occurrences, links, events, authorization, sync, commands, getPlugin };
    root.HearthCalendarStack = wired;
    return wired;
  }

  /* Every external calendar mutation passes through here. Deliberately a plain confirm
     for now: the promise that matters is that the user sees the sentence and agrees to
     it, and a prettier sheet can replace this without any caller changing. */
  function ask({ summary }) {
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
  const reduceMotion = () => { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };
  const round = n => Math.round(n * 1000) / 1000;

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
    if (!(await stack.authorization.canRead())) return { ok: false, reason: 'no_access', events: [] };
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

  async function loadMonth(monthStart) {
    const from = monthStart - 7 * DAY;
    const to = addMonths(monthStart, 1) + 7 * DAY;
    const result = await loadRange(from, to);
    if (!result.ok) return result;
    dayCache = new Map();
    cacheRange = { from: startOfDay(from), to: startOfDay(to) };
    result.events.forEach(e => {
      const key = startOfDay(e.startDate);
      if (!dayCache.has(key)) dayCache.set(key, []);
      dayCache.get(key).push(e);
    });
    return result;
  }

  const eventsOn = dayStart => (dayCache.get(dayStart) || []);
  const timedEventsOn = dayStart => eventsOn(dayStart).filter(e => !e.allDay);

  /* Evening windows with nothing in them. Same restraint as the rest of Hearth: it
     offers a few openings rather than tiling the day, and says nothing about whether a
     given opening is reachable — the events around it are shown so the user can tell. */
  function openWindows(dayStart, events) {
    const windows = [];
    [17.5, 19].forEach(hour => {
      const start = atHour(dayStart, hour);
      const end = start + 5400000;
      if (start < Date.now()) return;
      if (events.some(e => e.startDate < end && e.endDate > start)) return;
      const before = events.filter(e => e.endDate <= start).sort((a, b) => b.endDate - a.endDate)[0] || null;
      const after = events.filter(e => e.startDate >= end).sort((a, b) => a.startDate - b.startDate)[0] || null;
      windows.push({ start, end, before, after });
    });
    return windows;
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
     position is a calc() against it, so the two can never drift apart. */
  const HOUR_PX = 56;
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

  /* Month name, previous, next, and a way back to today — and nothing else. A calendar
     opened from inside a Gathering is not a place to search or file things. */
  function dayBar(monthStart, selected) {
    const today = startOfDay(Date.now());
    const sameYear = new Date(monthStart).getFullYear() === new Date(today).getFullYear();
    return `<div class="hcal-daybar">
      <div class="hcal-daybar-lead">
        <button type="button" class="hcal-nav" data-hcal-month="-1" aria-label="Previous month">‹</button>
        <div class="hcal-monthname" role="heading" aria-level="2">${esc(sameYear ? monthName(monthStart) : monthLabel(monthStart))}</div>
      </div>
      <div class="hcal-daybar-trail">
        ${selected === today ? '' : '<button type="button" class="hcal-today" data-hcal-today>Today</button>'}
        <button type="button" class="hcal-nav" data-hcal-month="1" aria-label="Next month">›</button>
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

  /* The only inline styles in this file, and the only ones that belong there: where a
     block starts, how long it lasts, and which share of the width it was given are data,
     not appearance. Everything about how it looks lives in the stylesheet. */
  function blockPosition(day, start, end, slot) {
    const top = Math.min(24, Math.max(0, start <= day ? 0 : hourOfDay(start)));
    // An event running past midnight, or one whose end fell into the next day, is drawn
    // to the bottom of this day rather than wrapping to an hour it does not occupy here.
    const endsLater = end >= day + 24 * 3600000 || startOfDay(end) !== day;
    const finish = Math.min(24, Math.max(top, endsLater ? 24 : hourOfDay(end)));
    const width = 100 / slot.columns;
    return `top:calc(var(--hcal-hour) * ${round(top)});`
      + `min-height:calc(var(--hcal-hour) * ${round(Math.max(MIN_BLOCK_HOURS, finish - top))});`
      + `left:${round(slot.column * width)}%;`
      + `width:calc(${round(width)}% - var(--hcal-block-gap, 4px))`;
  }

  /* An event the way a calendar shows one: a colour bar, the title, the time beneath.
     Hearth's own plans take the ember; everything else takes the calm slate Hearth uses
     for the parts of a week it did not make. Colour is never the only signal — a Hearth
     event also says so in words, so the distinction survives Dark Mode, sunlight, and
     colour-blindness alike.

     The same row, positioned, is the block in the timeline; all-day events keep it in
     flow above the hours, since an all-day event has no hour to be drawn at. */
  function eventRow(e, position) {
    return `<div class="hcal-event${position ? ' hcal-block' : ''}${e.hearth ? ' hearth' : ''}"${position ? ` style="${position}"` : ''}>
      <span class="hcal-event-bar" aria-hidden="true"></span>
      <span class="hcal-event-body">
        <span class="hcal-event-title">${esc(e.title || 'Busy')}</span>
        <span class="hcal-event-meta">${e.allDay ? 'All day' : `${esc(fmtTime(e.startDate))} – ${esc(fmtTime(e.endDate))}`}${e.location ? ` · ${esc(e.location)}` : ''}</span>
        ${e.hearth ? '<span class="hcal-event-kept">Kept by Hearth</span>' : ''}
      </span>
    </div>`;
  }

  /* Open time drawn where it actually sits. A window between two commitments explains
     itself in a way a list at the bottom of the screen never could — you can see what it
     is between. Tapping one hands the time back and writes nothing.

     What is around the window is left to the timeline for anyone who can see it, and
     said aloud in the label for anyone who cannot: without the picture, "after this is
     dinner across town" is the whole reason to choose a different hour. */
  function openBlock(w, day, slot) {
    const label = w.label || (session.source === 'gathering' ? 'Choose this time' : 'Looks open');
    const line = contextLine(w.before, w.after);
    return `<button type="button" class="hcal-block hcal-open" data-hcal-pick="${w.start}"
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
    const entries = timed.map(e => ({ start: e.startDate, end: e.endDate, event: e }))
      .concat(highlights.map(w => ({ start: w.start, end: w.end, open: w })));
    const blocks = layoutSideBySide(entries)
      .map(slot => slot.entry.event
        ? eventRow(slot.entry.event, blockPosition(day, slot.entry.start, slot.entry.end, slot))
        : openBlock(slot.entry.open, day, slot))
      .join('');
    const hours = Array.from({ length: 24 }, (_, h) => `<div class="hcal-hour" style="top:calc(var(--hcal-hour) * ${h})">
      <span class="hcal-hour-label">${esc(hourLabel(h))}</span><span class="hcal-hour-rule"></span></div>`).join('');
    return `<div class="hcal-timeline" id="hearthCalendarTimeline" role="group"
        aria-label="${esc(longDay(day))}, hour by hour"
        style="--hcal-hour:${HOUR_PX}px;height:calc(var(--hcal-hour) * 24)">
      <div class="hcal-hours" aria-hidden="true">${hours}</div>
      <div class="hcal-lane">${blocks}</div>
      ${nowLine(day)}
    </div>`;
  }

  /* Where the open time comes from: a caller's own windows if it brought some, Hearth's
     own reading of the day otherwise. Never both, and never invented. */
  function highlightsFor(day, timed) {
    if (!session) return [];
    if (Array.isArray(session.highlight)) return session.highlight.filter(w => startOfDay(w.start) === day);
    if (!session.suggest) return [];
    return openWindows(day, timed);
  }

  /* Everything is drawn from the same cache, so changing day is instant and only changing
     month costs a read. The header and the week keep their place while a read is in
     flight rather than blanking the whole sheet. */
  function paint(status) {
    const body = q('hearthCalendarBody');
    if (!body || !session) return;
    const day = session.selectedDay;
    // Repainting replaces the DOM, so a scroll position has to be carried across by hand.
    const previous = q('hearthCalendarScroll');
    const keepTop = previous && session.timelineDay === day ? previous.scrollTop : null;

    let panel = '';
    if (status && status.reason === 'no_access') {
      panel = `<div class="hcal-empty"><p>Hearth does not have calendar access yet.</p>
        <button type="button" class="hcal-connect" id="hearthCalendarConnect">Connect calendar</button>
        <p class="hcal-note">iOS asks for full access. Hearth reads times, names, and places on this device, and only ever adds a plan you have reviewed.</p></div>`;
    } else if (status && status.reason === 'loading') {
      panel = '<div class="hcal-empty" role="status"><p>Reading your calendar…</p></div>';
    } else if (status && !status.ok) {
      panel = '<div class="hcal-empty"><p>Hearth could not read your calendar just now. Nothing was changed.</p></div>';
    }

    const allDay = panel ? [] : eventsOn(day).filter(e => e.allDay);
    const timed = panel ? [] : timedEventsOn(day);
    const highlights = panel ? [] : highlightsFor(day, timed);

    body.innerHTML = `${dayBar(session.monthStart, day)}
      ${weekStrip(day)}
      <div class="hcal-dayhead" role="heading" aria-level="3">${esc(longDay(day))}</div>
      ${allDay.length ? `<div class="hcal-allday">${allDay.map(e => eventRow(e)).join('')}</div>` : ''}
      ${!panel && !allDay.length && !timed.length ? '<p class="hcal-dayempty">Nothing on this day.</p>' : ''}
      <div class="hcal-scroll" id="hearthCalendarScroll">${panel || timeline(day, timed, highlights)}</div>`;

    if (panel) { session.timelineDay = null; return; }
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
    if (keepTop != null) { scroller.scrollTop = keepTop; return; }
    let hourPx = HOUR_PX;
    try { const height = element.getBoundingClientRect().height; if (height > 0) hourPx = height / 24; } catch (e) {}
    const day = session.selectedDay;
    let hour;
    if (day === startOfDay(Date.now())) hour = hourOfDay(Date.now());
    else {
      const first = timedEventsOn(day)[0];
      /* An empty day used to open on a bare 8 a.m. grid with the open-time blocks below
         the fold — the most "productivity dashboard" frame in the product, on the surface
         that exists to feel like the opposite. Show the warm thing it does have. */
      const firstOffer = session.status && session.status.ok ? (highlightsFor(day, timedEventsOn(day))[0] || null) : null;
      hour = first ? hourOfDay(first.startDate) : firstOffer ? hourOfDay(firstOffer.start) : 8;
    }
    const top = Math.max(0, (hour - 0.75) * hourPx);
    const behavior = arriving || reduceMotion() ? 'auto' : 'smooth';
    try { scroller.scrollTo({ top, behavior }); } catch (e) { scroller.scrollTop = top; }
  }

  async function render({ reload = true } = {}) {
    if (!session) return;
    const month = session.monthStart;
    if (!reload) { paint(session.status); return; }
    session.status = { ok: false, reason: 'loading' };
    paint(session.status);
    const result = await loadMonth(month);
    if (!session || session.monthStart !== month) return; // the user moved on
    session.status = result;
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

  /* Opening never disturbs what is underneath. The Gathering layer keeps its draft, its
     selected people, and its scroll; this sheet simply sits in front of it. */
  function open(options = {}) {
    const sheet = q('hearthCalendarSheet');
    if (!sheet) return false;
    const selectedDay = startOfDay(options.day || Date.now());
    session = {
      source: options.source === 'gathering' ? 'gathering' : 'tending',
      draft: options.draft || null,
      onPick: typeof options.onPick === 'function' ? options.onPick : null,
      // Windows the caller brought, or — the default, and what both existing entry points
      // get — Hearth's own reading of the day it is showing.
      highlight: normalizeHighlight(options.highlight),
      suggest: options.suggest !== false,
      selectedDay,
      monthStart: startOfMonth(selectedDay),
      timelineDay: null,
      status: null,
      returnFocus: doc.activeElement
    };
    dayCache = new Map();
    cacheRange = null;
    const title = q('hearthCalendarTitle');
    if (title) title.textContent = session.source === 'gathering' ? 'When could this happen?' : 'Your week';
    const sub = q('hearthCalendarSub');
    if (sub) {
      sub.textContent = session.source === 'gathering'
        ? 'Choosing a time here holds it in your plan. Nothing reaches your calendar until you confirm.'
        : 'What is on your week, and where a little time could go.';
    }
    const overlay = q('overlay');
    if (overlay) overlay.classList.add('show');
    sheet.classList.add('show');
    doc.addEventListener('keydown', onKeydown, true);
    root.syncHiddenStates && root.syncHiddenStates();
    render();
    requestAnimationFrame(() => q('hearthCalendarTitle')?.focus({ preventScroll: true }));
    return true;
  }

  /* Escape closes the calendar, like every other dialog in Hearth. This used to do
     nothing at all, which was survivable while the calendar was a quiet detour off
     Tending — it is not now that choosing a time routes through here, because the
     sheet that opened it steps aside while it is up, so there was no Escape left in
     the stack for a keyboard or a Smart Keyboard user to reach. */
  function onKeydown(event) {
    if (!session || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function close() {
    const sheet = q('hearthCalendarSheet');
    if (sheet) sheet.classList.remove('show');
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
  }

  doc.addEventListener('click', event => {
    /* Tapping the scrim. The app's shared `closeSheet()` is wired to `#overlay` and
       clears the overlay plus the sheets it knows by id — the calendar is not one of
       them, so a backdrop tap used to strip the scrim and leave the calendar floating
       over the app with its session still live. Hearth closes its own sheet here
       rather than adding another id to a list in a file this module does not own. */
    if (session && event.target && event.target.id === 'overlay') { close(); return; }
    const monthButton = event.target.closest && event.target.closest('[data-hcal-month]');
    if (monthButton && session) {
      session.monthStart = addMonths(session.monthStart, Number(monthButton.dataset.hcalMonth));
      /* Landing on the 1st keeps the month you asked for in view; landing on today keeps
         "today" selected when you come back to this month. */
      const today = startOfDay(Date.now());
      session.selectedDay = startOfMonth(today) === session.monthStart ? today : session.monthStart;
      render();
      return;
    }
    const todayButton = event.target.closest && event.target.closest('[data-hcal-today]');
    if (todayButton && session) {
      const today = startOfDay(Date.now());
      session.selectedDay = today;
      if (startOfMonth(today) !== session.monthStart) { session.monthStart = startOfMonth(today); render(); return; }
      render({ reload: false });
      return;
    }
    const dayButton = event.target.closest && event.target.closest('[data-hcal-day]');
    if (dayButton && session) {
      const day = Number(dayButton.dataset.hcalDay);
      session.selectedDay = day;
      // A day at either end of the week can belong to the month next door.
      if (startOfMonth(day) !== session.monthStart) { session.monthStart = startOfMonth(day); render(); return; }
      render({ reload: false });
      return;
    }
    const pick = event.target.closest && event.target.closest('[data-hcal-pick]');
    if (pick && session) {
      const start = Number(pick.dataset.hcalPick);
      /* A chosen time goes back to whoever opened the calendar. Nothing is written here:
         in a Gathering this is still a draft, and in Tending it is a starting point. */
      if (session.onPick) { try { session.onPick(start); } catch (e) {} }
      else if (root.showToast) root.showToast(`Held ${new Date(start).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. Nothing is on your calendar yet.`);
      close();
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

  root.HearthCalendarSurface = { open, close, render, stack: build, isOpen: () => !!session, describeOccurrence, findOpenWindows };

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
