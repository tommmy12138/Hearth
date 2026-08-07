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
  const fmtTime = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const startOfMonth = ms => { const d = new Date(ms); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addMonths = (ms, n) => { const d = new Date(ms); d.setDate(1); d.setMonth(d.getMonth() + n); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const monthLabel = ms => new Date(ms).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const longDay = ms => new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  /* One read per day, kept for as long as the sheet is open. Moving between days in a
     month you have already looked at should not make the calendar go quiet again. */
  let dayCache = new Map();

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
      const start = dayStart + hour * 3600000;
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

  /* The familiar month grid: weekday initials, the weeks this month touches, a filled
     circle on the selected day, and a dot under any day that has something on it.
     Deliberately the shape everybody already knows from iOS Calendar — the only thing
     Hearth adds is the colour it uses for its own plans. */
  const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  function monthGrid(monthStart, selected) {
    const today = startOfDay(Date.now());
    const first = new Date(monthStart);
    const leading = first.getDay();
    const gridStart = monthStart - leading * DAY;
    // Only the weeks this month actually touches. A fixed six rows left an empty band
    // under most months and pushed the day's events off the bottom of the sheet.
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cellCount = Math.ceil((leading + daysInMonth) / 7) * 7;
    const cells = Array.from({ length: cellCount }, (_, i) => {
      const day = startOfDay(gridStart + i * DAY);
      const d = new Date(day);
      const outside = d.getMonth() !== first.getMonth();
      const list = timedEventsOn(day);
      const hasHearth = list.some(e => e.hearth);
      const hasOther = list.some(e => !e.hearth);
      const classes = ['hcal-cell'];
      if (outside) classes.push('outside');
      if (day === today) classes.push('today');
      if (day === selected) classes.push('on');
      return `<button type="button" class="${classes.join(' ')}" data-hcal-day="${day}"
        aria-label="${esc(longDay(day))}${list.length ? `, ${list.length} event${list.length === 1 ? '' : 's'}` : ''}"
        aria-current="${day === selected ? 'date' : 'false'}">
        <span class="hcal-cell-num">${d.getDate()}</span>
        <span class="hcal-cell-dots" aria-hidden="true">${hasOther ? '<i class="hcal-dot"></i>' : ''}${hasHearth ? '<i class="hcal-dot hearth"></i>' : ''}</span>
      </button>`;
    }).join('');
    return `<div class="hcal-monthbar">
        <button type="button" class="hcal-nav" data-hcal-month="-1" aria-label="Previous month">‹</button>
        <div class="hcal-monthname" role="heading" aria-level="2">${esc(monthLabel(monthStart))}</div>
        <button type="button" class="hcal-nav" data-hcal-month="1" aria-label="Next month">›</button>
      </div>
      <div class="hcal-weekdays" aria-hidden="true">${WEEKDAY_INITIALS.map(w => `<span>${w}</span>`).join('')}</div>
      <div class="hcal-grid" role="grid" aria-label="${esc(monthLabel(monthStart))}">${cells}</div>`;
  }

  /* An event row the way a calendar shows one: a colour bar, the time, the title, where.
     Hearth's own plans take the ember; everything else takes the calm slate Hearth uses
     for the parts of a week it did not make. Colour is never the only signal — a Hearth
     row also says so in words, so the distinction survives Dark Mode, sunlight, and
     colour-blindness alike. */
  function eventRow(e) {
    return `<div class="hcal-event${e.hearth ? ' hearth' : ''}">
      <span class="hcal-event-bar" aria-hidden="true"></span>
      <span class="hcal-event-body">
        <span class="hcal-event-title">${esc(e.title || 'Busy')}</span>
        <span class="hcal-event-meta">${e.allDay ? 'All day' : `${esc(fmtTime(e.startDate))} – ${esc(fmtTime(e.endDate))}`}${e.location ? ` · ${esc(e.location)}` : ''}</span>
        ${e.hearth ? '<span class="hcal-event-kept">Kept by Hearth</span>' : ''}
      </span>
    </div>`;
  }

  /* The month is drawn from the cache and the day list from the same cache, so changing
     day is instant and only changing month costs a read. The month keeps its place while
     a read is in flight rather than blanking the whole sheet. */
  function paint(status) {
    const body = q('hearthCalendarBody');
    if (!body || !session) return;
    const day = session.selectedDay;
    let agenda;
    if (status && status.reason === 'no_access') {
      agenda = `<div class="hcal-empty"><p>Hearth does not have calendar access yet.</p>
        <button type="button" class="hcal-connect" id="hearthCalendarConnect">Connect calendar</button>
        <p class="hcal-note">iOS asks for full access. Hearth reads times, names, and places on this device, and only ever adds a plan you have reviewed.</p></div>`;
    } else if (status && status.reason === 'loading') {
      agenda = '<div class="hcal-empty" role="status"><p>Reading your calendar…</p></div>';
    } else if (status && !status.ok) {
      agenda = '<div class="hcal-empty"><p>Hearth could not read your calendar just now. Nothing was changed.</p></div>';
    } else {
      const list = eventsOn(day);
      const rows = list.map(eventRow).join('');
      const windows = openWindows(day, timedEventsOn(day));
      const openRows = windows.map(w => {
        const line = contextLine(w.before, w.after);
        return `<button type="button" class="hcal-open" data-hcal-pick="${w.start}">
          <span class="hcal-open-time">${esc(fmtTime(w.start))} – ${esc(fmtTime(w.end))}</span>
          <span class="hcal-open-label">${session.source === 'gathering' ? 'Choose this time' : 'Looks open'}</span>
          ${line ? `<span class="hcal-open-context">${esc(line)}</span>` : ''}</button>`;
      }).join('');
      agenda = `${rows || '<div class="hcal-empty"><p>Nothing on this day.</p></div>'}
        ${openRows ? `<div class="hcal-open-head">${session.source === 'gathering' ? 'Open, if it helps' : 'Open time'}</div>${openRows}` : ''}`;
    }
    body.innerHTML = `<div class="hcal-month">${monthGrid(session.monthStart, day)}</div>
      <div class="hcal-dayhead">${esc(longDay(day))}</div>
      <div class="hcal-agenda" id="hearthCalendarAgenda">${agenda}</div>`;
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
      selectedDay,
      monthStart: startOfMonth(selectedDay),
      status: null,
      returnFocus: doc.activeElement
    };
    dayCache = new Map();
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
    root.syncHiddenStates && root.syncHiddenStates();
    render();
    requestAnimationFrame(() => q('hearthCalendarTitle')?.focus({ preventScroll: true }));
    return true;
  }

  function close() {
    const sheet = q('hearthCalendarSheet');
    if (sheet) sheet.classList.remove('show');
    const overlay = q('overlay');
    if (overlay) overlay.classList.remove('show');
    const focus = session && session.returnFocus;
    session = null;
    root.syncHiddenStates && root.syncHiddenStates();
    // Back to precisely where the user was, including the control they opened it from.
    if (focus && typeof focus.focus === 'function') { try { focus.focus({ preventScroll: true }); } catch (e) {} }
  }

  doc.addEventListener('click', event => {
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
    const dayButton = event.target.closest && event.target.closest('[data-hcal-day]');
    if (dayButton && session) {
      const day = Number(dayButton.dataset.hcalDay);
      session.selectedDay = day;
      // A date from the greyed edge of the grid belongs to its own month.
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

  root.HearthCalendarSurface = { open, close, render, stack: build, isOpen: () => !!session, describeOccurrence };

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
