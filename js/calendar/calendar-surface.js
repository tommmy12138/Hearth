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
  const dayName = ms => new Date(ms).toLocaleDateString([], { weekday: 'short' });

  async function loadDay(dayStart) {
    const stack = build();
    if (!stack) return { ok: false, reason: 'unavailable', events: [] };
    if (!(await stack.authorization.canRead())) return { ok: false, reason: 'no_access', events: [] };
    const result = await stack.events.listInRange(dayStart, dayStart + DAY);
    if (!result.ok) return { ok: false, reason: result.reason, events: [] };
    // Mark which of these Hearth is already keeping in step with.
    const linked = new Set(stack.links.all().map(l => l.externalEventIdentifier).filter(Boolean));
    return {
      ok: true,
      events: result.events
        .filter(e => !e.allDay)
        .sort((a, b) => a.startDate - b.startDate)
        .map(e => ({ ...e, hearth: linked.has(e.id) }))
    };
  }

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

  function weekStrip(selected) {
    const today = startOfDay(Date.now());
    return `<div class="hcal-week" role="tablist" aria-label="Days">${Array.from({ length: 7 }, (_, i) => {
      const day = today + i * DAY;
      const on = day === selected;
      return `<button type="button" class="hcal-day${on ? ' on' : ''}${day === today ? ' today' : ''}" role="tab" aria-selected="${on}" data-hcal-day="${day}">
        <span class="hcal-day-name">${esc(dayName(day))}</span>
        <span class="hcal-day-num">${new Date(day).getDate()}</span></button>`;
    }).join('')}</div>`;
  }

  async function render() {
    const body = q('hearthCalendarBody');
    if (!body || !session) return;
    const day = session.selectedDay;
    body.innerHTML = `${weekStrip(day)}<div class="hcal-agenda" role="status">Reading your calendar…</div>`;
    const result = await loadDay(day);
    if (!session || session.selectedDay !== day) return; // the user moved on
    let agenda;
    if (!result.ok) {
      agenda = result.reason === 'no_access'
        ? `<div class="hcal-empty"><p>Hearth does not have calendar access yet.</p>
           <button type="button" class="hcal-connect" id="hearthCalendarConnect">Connect calendar</button>
           <p class="hcal-note">iOS asks for full access. Hearth reads times, names, and places on this device, and only ever adds a plan you have reviewed.</p></div>`
        : `<div class="hcal-empty"><p>Hearth could not read your calendar just now. Nothing was changed.</p></div>`;
    } else {
      const rows = result.events.map(e => `<div class="hcal-event${e.hearth ? ' hearth' : ''}">
        <span class="hcal-event-time">${esc(fmtTime(e.startDate))}</span>
        <span class="hcal-event-main"><span class="hcal-event-title">${esc(e.title || 'Busy')}</span>${e.location ? `<span class="hcal-event-where">${esc(e.location)}</span>` : ''}</span>
        ${e.hearth ? '<span class="hcal-event-mark" aria-label="Kept by Hearth"></span>' : ''}</div>`).join('');
      const windows = openWindows(day, result.events);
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
    body.innerHTML = `${weekStrip(day)}<div class="hcal-agenda">${agenda}</div>`;
  }

  /* Opening never disturbs what is underneath. The Gathering layer keeps its draft, its
     selected people, and its scroll; this sheet simply sits in front of it. */
  function open(options = {}) {
    const sheet = q('hearthCalendarSheet');
    if (!sheet) return false;
    session = {
      source: options.source === 'gathering' ? 'gathering' : 'tending',
      draft: options.draft || null,
      onPick: typeof options.onPick === 'function' ? options.onPick : null,
      selectedDay: startOfDay(options.day || Date.now()),
      returnFocus: doc.activeElement
    };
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
    const dayButton = event.target.closest && event.target.closest('[data-hcal-day]');
    if (dayButton && session) {
      session.selectedDay = Number(dayButton.dataset.hcalDay);
      render();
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
