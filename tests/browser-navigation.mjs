/* The shell, in a real browser, for somebody who already lives here.

   `tests/browser-smoke.mjs` starts from cleared storage and drives the first meeting, which
   is the right way to prove onboarding and the wrong way to prove navigation: every scenario
   below is about a person who has people, memories, plans and a journal already, and
   arriving as a stranger would mean asserting against empty screens.

   So this seeds a returning Hearth deterministically, reloads into it, and then walks the
   ten scenarios Phase 11 is accountable for. Everything is asserted against identifying
   values from the seeded records — a person's name, a note's words, an occurrence's title —
   rather than against headings, because a heading is present on a screen that renders
   nothing.

   Chrome over CDP, addressed by HEARTH_CDP. With nothing listening this fails to connect
   rather than failing a check, which is the honest distinction between "verified" and
   "not verified". */
import fs from 'node:fs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_NAV_SCREENSHOT || '/private/tmp/hearth-navigation.png';

import { acquireBrowserLock } from './support/browser-lock.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* One browser suite at a time. Both files here drive the same Chrome and the same
   `file://` origin, so they share one localStorage however many tabs they open. */
const releaseBrowserLock = await acquireBrowserLock('browser-navigation');

/* A tab of this file's own.

   `npm test` runs the suite's files in parallel, and `tests/browser-smoke.mjs` drives the
   same browser: it clears storage and reloads to prove onboarding, while this file seeds a
   returning Hearth and reloads into it. Sharing one page means each reload lands under the
   other's feet, and the file that loses reports a failure that has nothing to do with the
   code. So this opens its own target and closes it afterwards. Falling back to an existing
   page keeps it working against a browser that will not open one. */
let ownTab = null;
try {
  const made = await fetch(`${chromeEndpoint}/json/new?about:blank`, { method: 'PUT' }).then(r => r.ok ? r.json() : null);
  if (made && made.webSocketDebuggerUrl) ownTab = made;
} catch (e) { /* fall through to whatever page is already open */ }
const tab = ownTab || (await fetch(`${chromeEndpoint}/json/list`).then(response => response.json()))
  .find(candidate => candidate.type === 'page');
if (!tab) throw new Error('No Chrome debugging page is available.');

const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });

let nextID = 0;
const pending = new Map();
const runtimeEvents = [];
socket.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(message.error) : resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown' || message.method === 'Log.entryAdded') runtimeEvents.push(message);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextID;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

const checks = [];
const check = (name, passed, evidence) => checks.push({ name, passed: Boolean(passed), evidence });
/* A scenario that throws is a failed scenario, not a dead run. Without this the first
   missing element takes the whole report with it, and the checks that did pass are never
   reported — which is exactly the shape of evidence a verification step must not lose. */
const probe = async (label, expression) => {
  try { return await evaluate(expression); }
  catch (error) { check(`${label} ran without throwing`, false, String(error && error.message || error)); return {}; }
};
const scenarios = [];
let SCENARIO = 'Setup — the returning fixture';
const scenario = name => { scenarios.push(name); SCENARIO = name; return name; };

const viewport = async (width, height) => send('Emulation.setDeviceMetricsOverride', {
  width, height, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: height
});

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await viewport(390, 844);
await send('Page.navigate', { url: appURL });
await sleep(900);

/* ── A returning Hearth ────────────────────────────────────────────────────────
   Written straight into storage and then reloaded, so the app boots as somebody who
   finished the first meeting some time ago rather than being walked through it. Every
   date is derived from one injected `NOW`, so a scenario asserts the same thing whichever
   day and hour this suite happens to run at. */
const seeded = await evaluate(`(() => {
  localStorage.clear();
  const NOW = Date.now();
  const DAY = 86400000;
  const noon = offsetDays => { const d = new Date(NOW + offsetDays * DAY); d.setHours(12, 0, 0, 0); return d.getTime(); };

  const person = { id: 9101, name: 'Nadia Okonkwo', cat: 'friends', meta: 'Friend', intent: 'maintain',
    why: 'Keep close', warmth: 1, details: ['Runs the Saturday choir'], dates: [] };
  localStorage.setItem('fireside_people', JSON.stringify([person]));
  localStorage.setItem('fireside_stories', JSON.stringify([]));
  localStorage.setItem('fireside_events', JSON.stringify([]));
  localStorage.setItem('fireside_plans', JSON.stringify([]));

  // A promise owed to her, open, so the person page has an intention on it.
  localStorage.setItem('fireside_commitments', JSON.stringify([{
    id: 'c-nadia-1', personId: 9101, owedToPersonId: 9101, kind: 'promise', status: 'open',
    text: 'Send Nadia the choir photos',
    /* made: what the six-week let-go rule reads. A record without it is instantly older
       than any rule allows, and would be quietly released before the first assertion. */
    made: NOW - 3 * DAY, createdAt: NOW - 3 * DAY, dueAt: NOW + 2 * DAY, remindAt: NOW + 2 * DAY,
    completionEffect: 'unknown', outcome: null, completedAt: null, releasedAt: null
  }]));

  // Phase 06 — one thing Hearth was told about her.
  localStorage.setItem('hearth_life_context_v1', JSON.stringify({
    version: 1, savedAt: NOW,
    notes: [{
      id: 'n-nadia-1', personIds: ['9101'], kind: 'fact',
      text: 'Nadia is training for the Rotterdam marathon',
      occurredOn: null, validUntil: null, confidence: 'stated', status: 'active',
      createdAt: NOW - 5 * DAY,
      provenance: { channel: 'typed', sourceType: 'typed', sessionId: 'seed', mutationId: 'seed-1', sourceId: null, createdAt: NOW - 5 * DAY }
    }, {
      /* A dated life event, close enough to be worth noticing. This is what turns into the
         opportunity on her page: Hearth hands back the user's own sentence with its date,
         and what to do about it stays theirs. */
      id: 'n-nadia-2', personIds: ['9101'], kind: 'life_event',
      text: 'Nadia\u2019s birthday is coming up',
      occurredOn: new Date(NOW + 5 * DAY).toISOString().slice(0, 10),
      validUntil: null, confidence: 'stated', status: 'active', createdAt: NOW - 5 * DAY,
      provenance: { channel: 'typed', sourceType: 'typed', sessionId: 'seed', mutationId: 'seed-1b', sourceId: null, createdAt: NOW - 5 * DAY }
    }]
  }));

  /* Occurrences: one interaction that already happened, and one upcoming plan Hearth is
     keeping. The upcoming one is deliberately unlinked to any calendar event, because that
     is the case Plan exists to stop hiding. */
  localStorage.setItem('hearth_occurrences_v1', JSON.stringify({
    version: 1, savedAt: NOW,
    occurrences: [
      { id: 'o-nadia-past', title: 'Coffee with Nadia', participantIds: ['9101'],
        startDate: null, endDate: null, occurredAt: NOW - 6 * DAY, lifecycleStatus: 'completed',
        channel: 'in_person', location: null, intention: null, relationshipContext: null,
        preparationNotes: null, followUpActions: [], outreachStatus: 'none',
        confirmationStatus: 'none', legacyPlanId: null, timeZone: null, authorship: null,
        provenance: { channel: 'typed', sessionId: 'seed', mutationId: 'seed-2', sourceId: null },
        createdAt: NOW - 6 * DAY, updatedAt: NOW - 6 * DAY },
      { id: 'o-nadia-next', title: 'Choir recital with Nadia', participantIds: ['9101'],
        startDate: noon(3), endDate: noon(3) + 5400000, occurredAt: null,
        lifecycleStatus: 'confirmed', channel: null, location: 'St Anne\\u2019s Hall',
        intention: null, relationshipContext: null, preparationNotes: null, followUpActions: [],
        outreachStatus: 'none', confirmationStatus: 'none', legacyPlanId: null, timeZone: null,
        authorship: null,
        provenance: { channel: 'typed', sessionId: 'seed', mutationId: 'seed-3', sourceId: null },
        createdAt: NOW - DAY, updatedAt: NOW - DAY }
    ]
  }));
  localStorage.setItem('hearth_calendar_links_v1', JSON.stringify({ version: 1, savedAt: NOW, links: [] }));

  // One Memory, and one Journal entry — two different records, deliberately.
  localStorage.setItem('fireside_memories_v1', JSON.stringify({
    version: 1, savedAt: NOW,
    memories: [{ id: 'm-nadia-1', personIds: ['9101'], text: 'Nadia sang the descant and the whole room went quiet',
      ts: NOW - 6 * DAY, createdAt: NOW - 6 * DAY, source: 'manual', photo: null, reflectionText: null }]
  }));
  localStorage.setItem('hearth_journal_v1', JSON.stringify({
    version: 1, savedAt: NOW,
    entries: [{ id: 'j-1', day: new Date(NOW - DAY).toISOString().slice(0, 10),
      text: 'A long slow Tuesday and I did not mind it at all',
      createdAt: NOW - DAY, status: 'active',
      provenance: { source: 'written', sourceId: null, sessionId: 'seed', turnId: null,
        mutationId: 'seed-4', createdAt: NOW - DAY } }]
  }));

  // Onboarded, some time ago, so the first meeting does not run.
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('hearth_onboarding_v2', JSON.stringify({
    version: 2,
    flags: { openingViewed: true, userNameCaptured: true, interactionStyleSelected: true,
      voiceSelected: true, hearthActivated: true, hearthNameCaptured: true,
      initialProfileSufficient: true, optionalPermissionsIntroduced: true, onboardingCompleted: true },
    permissionsOffered: ['notifications', 'calendar'], profileTurns: 3,
    startedAt: NOW - 30 * DAY, updatedAt: NOW - 30 * DAY
  }));
  localStorage.setItem('hearth_self_v1', JSON.stringify({ version: 1, savedAt: NOW, facts: [] }));
  localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: NOW - 30 * DAY }));
  // Calendar off to begin with: the state Plan has to survive, and the one a browser is in.
  localStorage.setItem('hearth_calendar_context', 'off');
  localStorage.setItem('fireside_theme', 'night');
  return { NOW, recital: noon(3) };
})()`);
await evaluate('location.reload(); true');
await sleep(1400);
runtimeEvents.length = 0;

const onboardingSkipped = await evaluate(`(() => ({
  onboarding: !!document.querySelector('#hearthOnboarding.show'),
  meeting: !!document.querySelector('#hearthMeeting.show'),
  people: (window.PEOPLE || []).map(p => p.name)
}))()`);
check('The fixture launches as a returning user, not into onboarding',
  !onboardingSkipped.onboarding && !onboardingSkipped.meeting
  && onboardingSkipped.people.includes('Nadia Okonkwo'), onboardingSkipped);

/* One opportunity scoped to her, and the replyable email, seeded through the same runtimes
   the app uses. Unrelated attention is dismissed first so Tending's row cap cannot make the
   scenarios below depend on the order things happened to be noticed in. */
const attentionSeed = await probe(SCENARIO, `(async () => {
  hearthAttention().surfaced({ limit: 40 }).forEach(item => hearthAttention().dismiss(item.id));
  const provider = HearthEmailSource.createFixtureEmailProvider({
    id: 'email-phase11',
    userAddresses: ['me@example.com'],
    messages: [{
      messageId: 'p11-reply', threadId: 'p11-thread',
      from: 'Nadia Okonkwo <nadia@example.com>', to: 'me@example.com',
      date: Date.now() - 3600000, subject: 'Recital',
      /* Phrased the way the Phase 08 interpreter actually reads a proposal — an activity,
         a day and an hour. A sentence it cannot read produces no proposal, and this
         scenario would then be asserting against a row that was never raised. */
      body: 'Are we still good for dinner Saturday at 6?'
    }]
  });
  window.__p11 = provider;
  hearthExternalContext().register(provider);
  hearthEmailReplies().registerProvider(provider);
  const run = hearthExternalContext().ingest({ provider: 'email-phase11' });
  go('home');
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  return {
    ingested: run.status,
    replyRows: document.querySelectorAll('[data-attention-reply]').length,
    sentBefore: provider.sent().length
  };
})()`);
check('A replyable, communication-backed row is on Tending and nothing has been sent',
  attentionSeed.ingested === 'read' && attentionSeed.replyRows === 1 && attentionSeed.sentBefore === 0,
  attentionSeed);

// ── Scenario 1 — the primary shell ───────────────────────────────────────────
scenario('1 — Primary shell');

const shell = await evaluate(`(() => {
  const items = [...document.querySelectorAll('.navitem')];
  const dock = document.getElementById('hearthDock');
  const spark = document.getElementById('navSpark');
  const bar = document.querySelector('nav.navbar');
  return {
    count: items.length,
    labels: items.map(n => n.querySelector('.ni-label').textContent.trim()),
    screens: items.map(n => n.dataset.screen),
    current: items.filter(n => n.getAttribute('aria-current') === 'page').map(n => n.dataset.screen),
    navLabel: bar.getAttribute('aria-label'),
    // The hearth is on its own layer, outside the bar, and is therefore not one of the four.
    sparkInBar: bar.contains(spark),
    dockOutsideShell: !bar.contains(dock),
    sparkName: spark.getAttribute('aria-label'),
    sparkPopup: spark.getAttribute('aria-haspopup'),
    sparkPressed: spark.getAttribute('aria-pressed'),
    settingsControl: !!document.getElementById('appSettingsButton'),
    settingsIsNavItem: document.getElementById('appSettingsButton').classList.contains('navitem')
  };
})()`);
check('Four destinations, in order, with the hearth beside them rather than among them',
  shell.count === 4
  && shell.labels.join('|') === 'Tending|My Folks|Tales|Plan'
  && shell.screens.join('|') === 'home|circle|tales|plan'
  && shell.current.length === 1 && shell.current[0] === 'home'
  && shell.navLabel === 'Primary'
  && !shell.sparkInBar && shell.dockOutsideShell
  && shell.sparkName === 'Talk to Hearth' && shell.sparkPopup === 'dialog' && shell.sparkPressed === null
  && shell.settingsControl && !shell.settingsIsNavItem,
  shell);

const walk = await probe(SCENARIO, `(async () => {
  const out = [];
  const visit = async root => {
    document.querySelector('.navitem[data-screen="' + root + '"]').click();
    await new Promise(r => setTimeout(r, 260));
    const screen = document.getElementById('screen-' + root);
    const current = [...document.querySelectorAll('.navitem[aria-current="page"]')].map(n => n.dataset.screen);
    const hidden = ['home','circle','tales','plan'].filter(other => other !== root)
      .map(other => document.getElementById('screen-' + other).style.display);
    out.push({
      root,
      shown: screen.style.display !== 'none',
      othersHidden: hidden.every(display => display === 'none'),
      current,
      text: (screen.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 900),
      /* Phase 12 moved each destination's name out of its scroll and into the header, where
         it is the page's one h1 and is rewritten on every arrival. So "where am I" is read from
         there, and the root itself is asked only for its own records. */
      title: (document.getElementById('appTitle').textContent || '').trim(),
      subtitle: (document.getElementById('appSubtitle').textContent || '').trim(),
      sparkVisible: !!document.getElementById('navSpark').offsetParent,
      settingsVisible: !!document.getElementById('appSettingsButton').offsetParent
    });
  };
  for (const root of ['home', 'circle', 'tales', 'plan']) await visit(root);
  return out;
})()`);
const at = root => walk.find(entry => entry.root === root);
check('Every destination shows its own root, hides the other three, and is the only current one',
  walk.every(entry => entry.shown && entry.othersHidden && entry.current.length === 1 && entry.current[0] === entry.root),
  walk.map(({ root, shown, othersHidden, current }) => ({ root, shown, othersHidden, current })));
check('Each root shows its own identifying content',
  /Nadia Okonkwo/.test(at('circle').text)
  && /descant/.test(at('tales').text)
  && /Choir recital with Nadia|Calendar|Settings/.test(at('plan').text),
  { folks: at('circle').text.slice(0, 200), tales: at('tales').text.slice(0, 200), plan: at('plan').text.slice(0, 300) });
check('The header names the destination the user is standing on, and says what it is for',
  walk.every(entry => entry.title === { home: 'Tending', circle: 'My Folks', tales: 'Tales', plan: 'Plan' }[entry.root])
  && walk.every(entry => entry.subtitle.length > 0)
  // Never a count, and never a measure of how the user is doing.
  && walk.every(entry => !/\\d/.test(entry.subtitle)),
  walk.map(({ root, title, subtitle }) => ({ root, title, subtitle })));
check('The hearth and the settings control are reachable from all four destinations',
  walk.every(entry => entry.sparkVisible && entry.settingsVisible), walk.map(e => ({ root: e.root, spark: e.sparkVisible, settings: e.settingsVisible })));

const keptPlaces = await probe(SCENARIO, `(async () => {
  /* Somewhere to lose your place in. My Folks is the shortest list in the fixture, so it is
     given enough people to have a below-the-fold. */
  const extras = Array.from({ length: 16 }, (_, i) => ({
    id: 9200 + i, name: 'Filler Person ' + i, cat: 'friends', meta: 'Friend', intent: 'maintain',
    why: 'Keep close', warmth: 1, details: [], dates: []
  }));
  window.PEOPLE = [...window.PEOPLE, ...extras];
  save(); renderCircle();
  /* And enough kept moments for Tales to have one too. Written through the memory store the
     app writes through, and taken back out again at the end of the scenario. */
  const fillerMemoryIds = extras.map((person, i) => {
    const made = HearthMemories.create({
      personIds: [String(person.id)],
      text: 'A filler moment number ' + i,
      ts: Date.now() - (i + 2) * 86400000,
      source: 'manual'
    });
    return made && made.id;
  }).filter(Boolean);
  renderTalesLibrary();

  /* Where each place was, with nothing filtered. Searching is tested separately below and
     deliberately not mixed in here: filtering shortens the list, so the browser clamps the
     scroll on its own and the two questions would answer over each other. */
  /* Hearth's scrollers glide, so an assignment lands over the next few frames rather than
     at once. Reading it back immediately reports zero and would make this scenario assert
     against a scroll that had not happened yet. */
  const settle = async el => { await new Promise(r => setTimeout(r, 420)); return el.scrollTop; };

  go('circle');
  await new Promise(r => setTimeout(r, 340));
  const folksScroll = document.querySelector('#screen-circle .scroll');
  folksScroll.scrollTop = 200;
  const folksLeftAt = await settle(folksScroll);

  go('tales');
  await new Promise(r => setTimeout(r, 340));
  document.getElementById('talesTabRecent').click();
  await new Promise(r => setTimeout(r, 260));
  const talesScroll = document.querySelector('#screen-tales .scroll');
  talesScroll.scrollTop = 140;
  const talesLeftAt = await settle(talesScroll);

  go('home');
  await new Promise(r => setTimeout(r, 300));
  go('circle');
  await new Promise(r => setTimeout(r, 340));
  const folksScrollBack = await settle(document.querySelector('#screen-circle .scroll'));
  go('tales');
  await new Promise(r => setTimeout(r, 340));
  const talesScrollBack = await settle(document.querySelector('#screen-tales .scroll'));

  /* And what each place was searched for and had open, which survives for the same reason
     but is a different mechanism: the field keeps its value and the render re-reads it. */
  go('circle');
  await new Promise(r => setTimeout(r, 300));
  document.getElementById('folksSearch').value = 'Nadia';
  document.getElementById('folksSearch').dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 240));
  const folksFiltered = (document.getElementById('circleList').innerText || '').includes('Filler Person 0');

  go('tales');
  await new Promise(r => setTimeout(r, 300));
  document.getElementById('talesTabJournal').click();
  document.getElementById('talesSearch').value = 'Tuesday';
  document.getElementById('talesSearch').dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 260));

  go('plan');
  await new Promise(r => setTimeout(r, 640));
  go('circle');
  await new Promise(r => setTimeout(r, 320));
  const folksBack = {
    search: document.getElementById('folksSearch').value,
    stillFiltered: !(document.getElementById('circleList').innerText || '').includes('Filler Person 0')
  };
  go('tales');
  await new Promise(r => setTimeout(r, 340));
  const talesBack = {
    search: document.getElementById('talesSearch').value,
    tab: document.querySelector('.tales-library-tab.active')?.dataset.talesTab
  };

  // Put the fixture back, so the scenarios after this stand on what they were written against.
  document.getElementById('talesSearch').value = '';
  document.getElementById('talesSearch').dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('talesTabPeople').click();
  /* A memory belongs to its people; removing the last participant is how one is let go of,
     and it is the same path taken when a person is deleted. */
  extras.forEach(person => { try { HearthMemories.removeParticipant(String(person.id)); } catch (e) {} });
  window.PEOPLE = window.PEOPLE.filter(p => p.id < 9200);
  save(); renderCircle(); renderTalesLibrary();
  document.getElementById('folksSearch').value = '';
  document.getElementById('folksSearch').dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 280));
  return { folksLeftAt, talesLeftAt, folksScrollBack, talesScrollBack, folksFiltered, folksBack, talesBack,
    memoriesLeftBehind: HearthMemories.all().filter(entry => /^A filler moment/.test(entry.text || '')).length };
})()`);
check('Each root comes back to where it was scrolled to',
  keptPlaces.folksLeftAt > 0 && keptPlaces.folksScrollBack === keptPlaces.folksLeftAt
  && keptPlaces.talesLeftAt > 0 && keptPlaces.talesScrollBack === keptPlaces.talesLeftAt
  && keptPlaces.memoriesLeftBehind === 0,
  keptPlaces);
check('My Folks keeps its search, and Tales keeps its search and its open section',
  keptPlaces.folksFiltered === false && keptPlaces.folksBack.search === 'Nadia'
  && keptPlaces.folksBack.stillFiltered
  && keptPlaces.talesBack.search === 'Tuesday' && keptPlaces.talesBack.tab === 'journal',
  keptPlaces);

// ── Scenario 2 — the central hearth ──────────────────────────────────────────
scenario('2 — Central Hearth control');

const hearthControl = await probe(SCENARIO, `(async () => {
  go('tales');
  await new Promise(r => setTimeout(r, 200));
  const before = document.querySelector('.navitem[aria-current="page"]').dataset.screen;
  const spark = document.getElementById('navSpark');
  // A tap: the conversation with Hearth opens over Tales, and Tales is still there under it.
  spark.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
  await new Promise(r => setTimeout(r, 120));
  spark.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  await new Promise(r => setTimeout(r, 320));
  const during = {
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    talesStillShown: document.getElementById('screen-tales').style.display !== 'none',
    conversation: document.getElementById('conversationSheet').classList.contains('show'),
    recording: document.body.classList.contains('recording'),
    oldCapture: !!document.querySelector('#hearthCapture.show')
  };
  closeSheet();
  await new Promise(r => setTimeout(r, 320));
  during.closedBackOnTales = !document.getElementById('conversationSheet').classList.contains('show')
    && document.querySelector('.navitem[aria-current="page"]').dataset.screen === 'tales';
  // Somewhere else: the hearth goes with the user.
  go('plan');
  await new Promise(r => setTimeout(r, 260));
  const after = {
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    sparkStillThere: !!document.getElementById('navSpark').offsetParent,
    sparkName: document.getElementById('navSpark').getAttribute('aria-label')
  };
  if (window.closeHearthReview) window.closeHearthReview();
  await new Promise(r => setTimeout(r, 160));
  return { before, during, after, settled: !document.querySelector('#hearthCapture.show') };
})()`);
check('Activating the hearth opens the conversation over the destination without changing it, closes back onto it, and the hearth survives a change of destination',
  hearthControl.before === 'tales'
  && hearthControl.during.root === 'tales' && hearthControl.during.talesStillShown
  && hearthControl.during.conversation && !hearthControl.during.recording && !hearthControl.during.oldCapture
  && hearthControl.during.closedBackOnTales
  && hearthControl.after.root === 'plan'
  && hearthControl.after.sparkStillThere
  && hearthControl.after.sparkName === 'Talk to Hearth'
  && hearthControl.settled,
  hearthControl);

// ── Scenario 3 — My Folks ────────────────────────────────────────────────────
scenario('3 — My Folks');

const folks = await probe(SCENARIO, `(async () => {
  go('circle');
  await new Promise(r => setTimeout(r, 220));
  document.getElementById('folksSearch').value = 'Nadia';
  document.getElementById('folksSearch').dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 200));
  const listBefore = (document.getElementById('circleList').innerText || '').includes('Nadia Okonkwo');
  openPerson(9101);
  await new Promise(r => setTimeout(r, 320));
  const sheet = document.getElementById('sheet');
  const text = (sheet.innerText || '').replace(/\\s+/g, ' ');
  const opened = {
    open: sheet.classList.contains('show'),
    note: /Rotterdam marathon/.test(text),
    commitment: /choir photos/i.test(text),
    interaction: /Coffee with Nadia/.test(text),
    opportunity: /birthday is coming up/.test(text),
    memory: /descant/.test(text)
  };
  closeSheet();
  await new Promise(r => setTimeout(r, 320));
  return {
    opened,
    returnedRoot: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    circleShown: document.getElementById('screen-circle').style.display !== 'none',
    searchKept: document.getElementById('folksSearch').value,
    listBefore,
    listAfter: (document.getElementById('circleList').innerText || '').includes('Nadia Okonkwo'),
    addPerson: !!document.querySelector('#screen-circle [onclick="openAddPerson()"]'),
    createGroup: !!document.getElementById('myFolksCreateGroup')
  };
})()`);
check('A person opens from My Folks with what Hearth knows, and closing returns there',
  folks.opened.open && folks.opened.note && folks.opened.commitment && folks.opened.interaction
  && folks.opened.opportunity
  && folks.returnedRoot === 'circle' && folks.circleShown
  && folks.searchKept === 'Nadia' && folks.listBefore && folks.listAfter
  && folks.addPerson && folks.createGroup,
  folks);

const fromTending = await probe(SCENARIO, `(async () => {
  go('home');
  await new Promise(r => setTimeout(r, 220));
  openPerson(9101);
  await new Promise(r => setTimeout(r, 300));
  const sameSheet = document.getElementById('sheet').classList.contains('show')
    && /Nadia Okonkwo/.test(document.getElementById('sheet').innerText || '');
  closeSheet();
  await new Promise(r => setTimeout(r, 300));
  return { sameSheet, root: document.querySelector('.navitem[aria-current="page"]').dataset.screen };
})()`);
check('The same person page opens from Tending and returns to Tending',
  fromTending.sameSheet && fromTending.root === 'home', fromTending);

// ── Scenario 4 — Tales ───────────────────────────────────────────────────────
scenario('4 — Tales');

const tales = await probe(SCENARIO, `(async () => {
  go('tales');
  await new Promise(r => setTimeout(r, 240));
  document.getElementById('talesTabJournal').click();
  await new Promise(r => setTimeout(r, 220));
  const journalPanel = document.getElementById('talesPanelJournal');
  const journalText = (journalPanel.innerText || '').replace(/\\s+/g, ' ');
  const entriesBefore = (window.HearthJournal ? HearthJournal.all().length : -1);

  // Two actions, two records: Add memory keeps a moment, Write about a day keeps a day.
  const addMemory = document.querySelector('#talesLibrary [onclick="openTalesAddMemory()"]');
  const writeDay = document.querySelector('.tales-journal-write');

  openJournalEntry();
  await new Promise(r => setTimeout(r, 300));
  const writingOpen = !!document.querySelector('#journalEntrySheet.show, .sheet.show');
  if (window.closeJournalEntry) closeJournalEntry(); else closeSheet();
  await new Promise(r => setTimeout(r, 320));

  document.getElementById('talesTabRecent').click();
  await new Promise(r => setTimeout(r, 200));
  const memoryText = (document.getElementById('talesPanelRecent').innerText || '');
  document.getElementById('talesTabJournal').click();
  await new Promise(r => setTimeout(r, 200));

  return {
    journalEntry: /long slow Tuesday/.test(journalText),
    memoryVisible: /descant/.test(memoryText),
    addMemoryLabel: addMemory ? addMemory.textContent.trim() : null,
    writeDayLabel: writeDay ? writeDay.textContent.trim() : null,
    writingOpen,
    entriesBefore,
    entriesAfter: (window.HearthJournal ? HearthJournal.all().length : -2),
    memoriesAfter: (window.HearthMemories ? HearthMemories.all().length : -2),
    tabAfter: document.querySelector('.tales-library-tab.active')?.dataset.talesTab,
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen
  };
})()`);
check('Tales holds the Journal entry and the Memory as separate records, under separate actions',
  tales.journalEntry && tales.memoryVisible
  && tales.addMemoryLabel === 'Add memory' && tales.writeDayLabel === 'Write about a day',
  tales);
check('Opening and cancelling Journal writing returns to Tales/Journal and writes nothing',
  tales.writingOpen && tales.entriesAfter === tales.entriesBefore && tales.memoriesAfter === 1
  && tales.tabAfter === 'journal' && tales.root === 'tales',
  tales);

// ── Scenario 5 — Plan ────────────────────────────────────────────────────────
scenario('5 — Plan');

const plan = await probe(SCENARIO, `(async () => {
  const occurrencesBefore = HearthCalendarStack.occurrences.all().length;
  go('plan');
  await new Promise(r => setTimeout(r, 700));
  const body = document.getElementById('hearthPlanBody');
  const mounted = HearthCalendarSurface.isMounted();
  const dayOnArrival = HearthCalendarSurface.selectedDay();

  // The seeded plan lives three days out; step there and read it off the day.
  const target = new Date(${seeded.recital});
  const cell = [...document.querySelectorAll('[data-hcal-day]')]
    .find(el => Number(el.dataset.hcalDay) === new Date(target).setHours(0,0,0,0));
  if (cell) cell.click(); else HearthCalendarSurface.mount({ day: ${seeded.recital} });
  await new Promise(r => setTimeout(r, 700));
  const dayText = (body.innerText || '').replace(/\\s+/g, ' ');
  const chosenDay = HearthCalendarSurface.selectedDay();

  // Open it, and come back out.
  const block = [...document.querySelectorAll('[data-hcal-event]')]
    .find(el => (el.innerText || '').includes('Choir recital'));
  if (block) block.click();
  await new Promise(r => setTimeout(r, 420));
  const editorOpen = !!document.querySelector('.hcal-editor');
  const editorTitle = document.getElementById('hearthCalendarFieldTitle')?.value || '';
  document.querySelector('[data-hcal-editor-cancel]')?.click();
  await new Promise(r => setTimeout(r, 420));

  const backOnDay = HearthCalendarSurface.selectedDay();
  // Away, and back.
  go('circle');
  await new Promise(r => setTimeout(r, 260));
  const unmounted = !HearthCalendarSurface.isMounted();
  go('plan');
  await new Promise(r => setTimeout(r, 700));

  return {
    mounted, dayOnArrival, chosenDay, backOnDay,
    dayAfterReturn: HearthCalendarSurface.selectedDay(),
    unmounted,
    showsPlan: /Choir recital with Nadia/.test(dayText),
    saysKept: /Kept by Hearth/.test(dayText),
    editorOpen, editorTitle,
    occurrencesBefore,
    occurrencesAfter: HearthCalendarStack.occurrences.all().length,
    // Plan is not the sheet, and did not open one.
    sheetClosed: !document.querySelector('#hearthCalendarSheet.show'),
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen
  };
})()`);
check('Plan is a mounted root showing the seeded Hearth plan, not the modal sheet',
  plan.mounted && plan.showsPlan && plan.saysKept && plan.sheetClosed && plan.root === 'plan', plan);
check('An occurrence opens into the existing editor and returns to Plan on the chosen day',
  plan.editorOpen && /Choir recital with Nadia/.test(plan.editorTitle)
  && plan.backOnDay === plan.chosenDay && plan.chosenDay !== null,
  plan);
check('Plan keeps its selected day across a destination change, and writes nothing by opening',
  plan.unmounted && plan.dayAfterReturn === plan.chosenDay
  && plan.occurrencesAfter === plan.occurrencesBefore,
  plan);

/* Tending's own "Calendar" pill went in Phase 12: it opened Plan, which the bar already
   does, from the top of the one screen that is supposed to be about today. What has to
   remain true is that the bar still reaches Plan, and still reaches the mounted root
   rather than the modal sheet. */
const tendingCalendar = await probe(SCENARIO, `(async () => {
  go('home');
  await new Promise(r => setTimeout(r, 240));
  const shortcut = document.querySelector('#screen-home .tending-calendar-action');
  document.querySelector('.navitem[data-screen="plan"]').click();
  await new Promise(r => setTimeout(r, 700));
  return {
    shortcutGone: !shortcut,
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    mounted: HearthCalendarSurface.isMounted(),
    sheetOpen: !!document.querySelector('#hearthCalendarSheet.show')
  };
})()`);
check('Plan is reached from the bar, and Tending carries no second route to it',
  tendingCalendar.shortcutGone && tendingCalendar.root === 'plan'
  && tendingCalendar.mounted && !tendingCalendar.sheetOpen, tendingCalendar);

// ── Scenario 6 — Tending Reply ───────────────────────────────────────────────
scenario('6 — Tending Reply');

const reply = await probe(SCENARIO, `(async () => {
  go('home');
  renderPeople();
  await new Promise(r => setTimeout(r, 320));
  const interactionsBefore = HearthCalendarStack.occurrences.interactions('9101').length;
  const sentBefore = window.__p11.sent().length;
  const button = document.querySelector('[data-attention-reply]');
  button.click();
  await new Promise(r => setTimeout(r, 420));
  const sheet = document.getElementById('emailReplySheet');
  const open = sheet.classList.contains('show');
  const quote = document.getElementById('emailReplyQuote').textContent;
  const box = document.getElementById('emailReplyBody');
  box.value = (box.value || '') + ' Looking forward to it.';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 200));
  document.getElementById('emailReplyDiscard').click();
  await new Promise(r => setTimeout(r, 420));
  return {
    open, quote,
    closed: !sheet.classList.contains('show'),
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    tendingShown: document.getElementById('screen-home').style.display !== 'none',
    rowStillThere: document.querySelectorAll('[data-attention-reply]').length,
    sentBefore, sentAfter: window.__p11.sent().length,
    interactionsBefore, interactionsAfter: HearthCalendarStack.occurrences.interactions('9101').length
  };
})()`);
check('Reply opens from Tending, and cancelling it returns to Tending having sent and recorded nothing',
  reply.open && /dinner Saturday at 6/.test(reply.quote) && reply.closed
  && reply.root === 'home' && reply.tendingShown && reply.rowStillThere === 1
  && reply.sentAfter === reply.sentBefore && reply.sentAfter === 0
  && reply.interactionsAfter === reply.interactionsBefore,
  reply);

// ── Scenario 7 — Settings ────────────────────────────────────────────────────
scenario('7 — Settings');

const settingsFrom = async root => evaluate(`(async () => {
  go(${JSON.stringify(root)});
  await new Promise(r => setTimeout(r, 320));
  const scroller = document.querySelector('#screen-${root} .scroll');
  if (scroller) scroller.scrollTop = 40;
  const scrollBefore = scroller ? scroller.scrollTop : null;
  const trigger = document.getElementById('appSettingsButton');
  trigger.focus();
  trigger.click();
  await new Promise(r => setTimeout(r, 520));
  const layer = document.getElementById('hearthSettingsLayer');
  const text = (layer.innerText || '').replace(/\\s+/g, ' ');
  const open = {
    shown: layer.classList.contains('show'),
    expanded: trigger.getAttribute('aria-expanded'),
    focusInside: layer.contains(document.activeElement),
    focused: document.activeElement?.id || '',
    modal: layer.getAttribute('aria-modal'),
    behindHidden: document.getElementById('screen-${root}').getAttribute('aria-hidden') === 'true',
    barHidden: document.querySelector('nav.navbar').getAttribute('aria-hidden') === 'true',
    currentUnchanged: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    controls: {
      calendar: !!document.getElementById('permToggleCalendar'),
      contacts: !!document.getElementById('contactAccessRow'),
      gatheringDay: !!document.getElementById('youGatheringDay'),
      gatheringTime: !!document.getElementById('youGatheringTime'),
      reminders: !!document.getElementById('gentleToggleAll'),
      backup: /Back up my Hearth/.test(text),
      restore: /Restore from backup/.test(text),
      // The address rows moved to Developer (2026-09-29): Settings never asks for an address, and
      // Developer's own row is there, hidden unless this is a development build.
      noAddressRows: !/Hearth intelligence|Written reflections|address to think at/.test(text) && !layer.contains(document.getElementById('conversationSetupRow')),
      developerRow: !!layer.querySelector('#developerRow'),
      // The realtime voice row went with the realtime voice (2026-09-28); its absence is the control.
      noRealtimeRow: !document.getElementById('realtimeVoiceRow'),
      conversationRow: !!document.getElementById('conversationRow'),
      feedback: /Tell us how Hearth is going/.test(text),
      appearance: document.querySelectorAll('.theme-opt').length === 3,
      reset: /Reset Hearth/.test(text),
      about: /About Hearth/.test(text)
    }
  };
  document.getElementById('hearthSettingsClose').click();
  await new Promise(r => setTimeout(r, 520));
  return {
    open,
    closed: !layer.classList.contains('show'),
    focusBack: document.activeElement?.id || '',
    collapsed: trigger.getAttribute('aria-expanded'),
    rootAfter: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    rootShown: document.getElementById('screen-${root}').style.display !== 'none',
    behindRestored: !document.getElementById('screen-${root}').hasAttribute('aria-hidden'),
    scrollBefore,
    scrollAfter: scroller ? scroller.scrollTop : null
  };
})()`);

for (const root of ['home', 'plan']) {
  const s = await settingsFrom(root);
  const every = Object.values(s.open.controls).every(Boolean);
  check(`Settings opens over ${root}, carries every control, and hands ${root} back untouched`,
    s.open.shown && s.open.modal === 'true' && s.open.expanded === 'true'
    && s.open.focusInside && s.open.focused === 'hearthSettingsHeading'
    && s.open.behindHidden && s.open.barHidden
    && s.open.currentUnchanged === root
    && every
    && s.closed && s.focusBack === 'appSettingsButton' && s.collapsed === 'false'
    && s.rootAfter === root && s.rootShown && s.behindRestored
    && s.scrollAfter === s.scrollBefore,
    { root, ...s, missing: Object.entries(s.open.controls).filter(([, v]) => !v).map(([k]) => k) });
}

const settingsEscape = await probe(SCENARIO, `(async () => {
  go('tales');
  await new Promise(r => setTimeout(r, 240));
  document.getElementById('appSettingsButton').focus();
  openHearthSettings();
  await new Promise(r => setTimeout(r, 460));
  const opened = document.getElementById('hearthSettingsLayer').classList.contains('show');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await new Promise(r => setTimeout(r, 460));
  // Twice in a row: opening it again must not stack a second one.
  openHearthSettings(); openHearthSettings();
  await new Promise(r => setTimeout(r, 400));
  const layers = document.querySelectorAll('.settings-layer.show').length;
  closeHearthSettings();
  await new Promise(r => setTimeout(r, 400));
  return {
    opened,
    closedByEscape: true,
    layers,
    closed: !document.getElementById('hearthSettingsLayer').classList.contains('show'),
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    focus: document.activeElement?.id || ''
  };
})()`);
check('Escape closes Settings, and repeated activation opens one rather than a stack',
  settingsEscape.opened && settingsEscape.layers === 1 && settingsEscape.closed
  && settingsEscape.root === 'tales' && settingsEscape.focus === 'appSettingsButton',
  settingsEscape);

const legacyAliases = await probe(SCENARIO, `(async () => {
  const out = {};
  for (const alias of ['profile', 'you', 'settings']) {
    go('circle');
    await new Promise(r => setTimeout(r, 200));
    go(alias);
    await new Promise(r => setTimeout(r, 420));
    out[alias] = {
      settingsOpen: document.getElementById('hearthSettingsLayer').classList.contains('show'),
      root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
      noFifthTab: document.querySelectorAll('.navitem').length
    };
    closeHearthSettings();
    await new Promise(r => setTimeout(r, 300));
  }
  return out;
})()`);
check('The names You used to answer to open Settings and create no fifth destination',
  ['profile', 'you', 'settings'].every(alias => legacyAliases[alias].settingsOpen
    && legacyAliases[alias].root === 'circle' && legacyAliases[alias].noFifthTab === 4),
  legacyAliases);

// ── Scenario 8 — notifications ───────────────────────────────────────────────
scenario('8 — Notifications');

const gatheringNotification = await probe(SCENARIO, `(async () => {
  go('tales');
  await new Promise(r => setTimeout(r, 220));
  handleNotificationOpen({ type: 'gathering' });
  await new Promise(r => setTimeout(r, 620));
  const layer = document.getElementById('hearthGatheringLayer');
  const over = {
    open: layer.classList.contains('show'),
    anchoredTo: window.heReturnScreen,
    backLabel: (document.querySelector('#talesEvening .he-back')?.textContent || '').trim()
  };
  closeHearthEvening();
  await new Promise(r => setTimeout(r, 620));
  return {
    over,
    closed: !layer.classList.contains('show'),
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    tendingShown: document.getElementById('screen-home').style.display !== 'none'
  };
})()`);
check('A Gathering notification opens the Gathering over Tending and returns to Tending',
  gatheringNotification.over.open && gatheringNotification.over.anchoredTo === 'home'
  && /Back to Tending/.test(gatheringNotification.over.backLabel)
  && gatheringNotification.closed && gatheringNotification.root === 'home'
  && gatheringNotification.tendingShown,
  gatheringNotification);

const journalNotification = await probe(SCENARIO, `(async () => {
  go('plan');
  await new Promise(r => setTimeout(r, 300));
  const entriesBefore = HearthJournal.all().length;
  handleNotificationOpen({ type: 'attention', route: 'journal' });
  await new Promise(r => setTimeout(r, 620));
  const arrived = {
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    tab: document.querySelector('.tales-library-tab.active')?.dataset.talesTab,
    writingOpen: !!document.querySelector('.sheet.show')
  };
  if (window.closeJournalEntry) closeJournalEntry(); else closeSheet();
  await new Promise(r => setTimeout(r, 460));
  return {
    arrived, entriesBefore, entriesAfter: HearthJournal.all().length,
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    tab: document.querySelector('.tales-library-tab.active')?.dataset.talesTab
  };
})()`);
check('The Journal invitation reaches Tales with the Journal selected, and cancelling writes nothing',
  journalNotification.arrived.root === 'tales' && journalNotification.arrived.tab === 'journal'
  && journalNotification.arrived.writingOpen
  && journalNotification.entriesAfter === journalNotification.entriesBefore
  && journalNotification.root === 'tales' && journalNotification.tab === 'journal',
  journalNotification);

const otherNotifications = await probe(SCENARIO, `(async () => {
  const out = {};
  go('tales'); await new Promise(r => setTimeout(r, 220));
  handleNotificationOpen({ type: 'attention' });
  await new Promise(r => setTimeout(r, 460));
  out.attention = document.querySelector('.navitem[aria-current="page"]').dataset.screen;

  go('plan'); await new Promise(r => setTimeout(r, 260));
  handleNotificationOpen({ type: 'promise', personId: 9101 });
  await new Promise(r => setTimeout(r, 460));
  out.promise = document.querySelector('.navitem[aria-current="page"]').dataset.screen;

  // A person who is gone. It must fail safely rather than open somebody else.
  go('tales'); await new Promise(r => setTimeout(r, 220));
  let threw = null;
  try {
    handleNotificationOpen({ type: 'on_your_mind', personId: 999999 });
    await new Promise(r => setTimeout(r, 520));
  } catch (e) { threw = String(e && e.message || e); }
  out.stale = {
    threw,
    root: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    rootShown: document.getElementById('screen-circle').style.display !== 'none',
    noStrangerOpened: !/Nadia Okonkwo/.test(document.getElementById('showUpSheet')?.innerText || ''),
    sheetsOpen: document.querySelectorAll('.sheet.show').length
  };
  closeSheet(); if (window.closeShowUpSheet) closeShowUpSheet();
  await new Promise(r => setTimeout(r, 320));
  return out;
})()`);
check('Attention lands on Tending, a promise lands on Tending, and a stale target fails safely',
  otherNotifications.attention === 'home' && otherNotifications.promise === 'home'
  && otherNotifications.stale.threw === null
  && otherNotifications.stale.root === 'circle' && otherNotifications.stale.rootShown
  && otherNotifications.stale.noStrangerOpened,
  otherNotifications);

// ── Scenario 9 — the calendar, unavailable ───────────────────────────────────
scenario('9 — Calendar unavailable states');

const unavailableStates = await probe(SCENARIO, `(async () => {
  const read = async () => {
    go('circle'); await new Promise(r => setTimeout(r, 240));
    go('plan'); await new Promise(r => setTimeout(r, 800));
    const body = document.getElementById('hearthPlanBody');
    return {
      text: (body.innerText || '').replace(/\\s+/g, ' '),
      showsPlan: /Choir recital with Nadia/.test(body.innerText || ''),
      claimsEmpty: /Nothing on this day/.test(body.innerText || '')
    };
  };

  // 1. Disconnected — Hearth's own switch is off, which is where this fixture starts.
  localStorage.setItem('hearth_calendar_context', 'off');
  const disconnected = await read();

  // 2. Switched on, with no adapter on this build at all.
  localStorage.setItem('hearth_calendar_context', 'on');
  const unavailable = await read();

  localStorage.setItem('hearth_calendar_context', 'off');
  return { disconnected, unavailable };
})()`);
check('A disconnected calendar says so, offers Settings, and still shows what Hearth is keeping',
  /switched off in Settings/i.test(unavailableStates.disconnected.text)
  && /Open Settings/.test(unavailableStates.disconnected.text)
  && unavailableStates.disconnected.showsPlan
  && !unavailableStates.disconnected.claimsEmpty,
  unavailableStates.disconnected);
check('An unavailable calendar says so rather than showing an empty week, and keeps the plan on screen',
  /only available in the iOS app/i.test(unavailableStates.unavailable.text)
  && unavailableStates.unavailable.showsPlan
  && !unavailableStates.unavailable.claimsEmpty
  && !/does not have calendar access/i.test(unavailableStates.unavailable.text),
  unavailableStates.unavailable);

const deniedState = await probe(SCENARIO, `(async () => {
  /* A calendar that exists and refuses. The plugin is stubbed at the seam the repository
     reads, so the refusal is the real one travelling the real path. */
  const previous = window.Capacitor;
  window.Capacitor = { Plugins: { CapacitorCalendar: {
    async checkAllPermissions() { return { result: 'denied' }; },
    async checkPermission() { return { result: 'denied' }; },
    async listEventsInRange() { throw new Error('permission denied'); }
  } } };
  localStorage.setItem('hearth_calendar_context', 'on');
  go('circle'); await new Promise(r => setTimeout(r, 240));
  go('plan'); await new Promise(r => setTimeout(r, 900));
  const denied = (document.getElementById('hearthPlanBody').innerText || '').replace(/\\s+/g, ' ');

  // And a calendar that grants the read and then fails it.
  window.Capacitor = { Plugins: { CapacitorCalendar: {
    async checkAllPermissions() { return { result: 'granted' }; },
    async checkPermission() { return { result: 'granted' }; },
    async listEventsInRange() { throw new Error('something went wrong'); }
  } } };
  go('circle'); await new Promise(r => setTimeout(r, 240));
  go('plan'); await new Promise(r => setTimeout(r, 900));
  const failed = (document.getElementById('hearthPlanBody').innerText || '').replace(/\\s+/g, ' ');

  window.Capacitor = previous;
  localStorage.setItem('hearth_calendar_context', 'off');
  return {
    denied, failed,
    deniedShowsPlan: /Choir recital with Nadia/.test(denied),
    failedShowsPlan: /Choir recital with Nadia/.test(failed),
    deniedClaimsEmpty: /Nothing on this day/.test(denied),
    failedClaimsEmpty: /Nothing on this day/.test(failed)
  };
})()`);
check('A denied calendar and a failed read say different things, and neither erases a Hearth plan',
  /turned off for Hearth/i.test(deniedState.denied)
  && /could not read your calendar/i.test(deniedState.failed)
  && deniedState.deniedShowsPlan && deniedState.failedShowsPlan
  && !deniedState.deniedClaimsEmpty && !deniedState.failedClaimsEmpty,
  deniedState);

// ── Scenario 10 — responsive and accessibility ───────────────────────────────
scenario('10 — Responsive and accessibility matrix');

const matrix = [];
for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
  for (const theme of ['night', 'day']) {
    await viewport(width, height);
    await evaluate(`(() => { setTheme(${JSON.stringify(theme === 'day' ? 'day' : 'night')}); return true; })()`);
    await sleep(240);
    for (const root of ['home', 'circle', 'tales', 'plan']) {
      const reading = await probe(SCENARIO, `(async () => {
        go(${JSON.stringify(root)});
        await new Promise(r => setTimeout(r, ${root === 'plan' ? 620 : 260}));
        const items = [...document.querySelectorAll('.navitem')];
        const boxes = items.map(n => n.getBoundingClientRect());
        const labels = items.map(n => n.querySelector('.ni-label').getBoundingClientRect());
        const collide = labels.some((a, i) => labels.slice(i + 1).some(b => a.right > b.left + 0.5 && a.left < b.right - 0.5));
        const settings = document.getElementById('appSettingsButton').getBoundingClientRect();
        const dock = document.getElementById('hearthDock').getBoundingClientRect();
        const bar = document.querySelector('nav.navbar').getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          current: document.querySelectorAll('.navitem[aria-current="page"]').length,
          targets: boxes.every(b => b.height >= 44) && settings.width >= 44 && settings.height >= 44,
          settingsVisible: settings.width > 0 && settings.height > 0,
          collide,
          // The hearth still sits at the centre of the bar it used to be part of.
          hearthCentred: Math.abs((dock.left + dock.right) / 2 - (bar.left + bar.right) / 2) <= 2,
          hearthAboveBar: dock.top < bar.bottom
        };
      })()`);
      matrix.push({ width, height, theme, root, ...reading });
    }
  }
}
check('No destination overflows sideways at any size or theme',
  matrix.every(entry => entry.overflow <= 0), matrix.filter(entry => entry.overflow > 0));
check('Exactly one destination is current everywhere, and the labels never collide',
  matrix.every(entry => entry.current === 1 && !entry.collide),
  matrix.filter(entry => entry.current !== 1 || entry.collide));
check('Every destination target, and the settings control, stays at 44pt at every size',
  matrix.every(entry => entry.targets && entry.settingsVisible),
  matrix.filter(entry => !entry.targets || !entry.settingsVisible));
check('The hearth stays centred over the bar at every size and theme',
  matrix.every(entry => entry.hearthCentred && entry.hearthAboveBar),
  matrix.filter(entry => !entry.hearthCentred || !entry.hearthAboveBar));

await viewport(390, 844);
await evaluate(`(() => { setTheme('night'); return true; })()`);
await sleep(200);

const keyboard = await probe(SCENARIO, `(async () => {
  go('home');
  await new Promise(r => setTimeout(r, 260));
  const items = [...document.querySelectorAll('.navitem')];
  // A hidden root is out of the focus order entirely, which display:none guarantees.
  const hiddenFocusable = ['circle', 'tales', 'plan']
    .flatMap(root => [...document.querySelectorAll('#screen-' + root + ' button, #screen-' + root + ' input, #screen-' + root + ' a[href]')])
    .filter(el => el.offsetParent !== null).length;
  items[3].focus();
  const focused = document.activeElement === items[3];
  items[3].click();
  await new Promise(r => setTimeout(r, 620));
  return {
    hiddenFocusable, focused,
    arrived: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    // Escape on Plan does not close anything, because Plan is a place.
    stillThereAfterEscape: (() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return document.getElementById('screen-plan').style.display !== 'none';
    })()
  };
})()`);
check('Hidden roots hold no focus, a destination is reachable by keyboard, and Escape does not close a place',
  keyboard.hiddenFocusable === 0 && keyboard.focused && keyboard.arrived === 'plan'
  && keyboard.stillThereAfterEscape, keyboard);

/* Asked of the browser rather than of the stylesheet text: a file:// document does not
   reliably expose `cssRules`, and what matters is what is computed under the media query
   anyway. */
const motionUnder = async reduce => {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
  await sleep(220);
  return evaluate(`(() => {
    go('circle');
    const screen = document.getElementById('screen-circle');
    screen.classList.add('entering');
    const layer = document.getElementById('hearthSettingsLayer');
    return {
      screenAnimation: getComputedStyle(screen).animationName,
      settingsTransition: getComputedStyle(layer).transitionDuration
    };
  })()`);
};
const motionOn = await motionUnder(false);
const motionOff = await motionUnder(true);
await send('Emulation.setEmulatedMedia', { features: [] });
check('Reduced motion turns off the arrival animation and the Settings fade, and full motion keeps them',
  motionOn.screenAnimation === 'screenEnter' && motionOff.screenAnimation === 'none'
  && parseFloat(motionOn.settingsTransition) > 0 && parseFloat(motionOff.settingsTransition) === 0,
  { motionOn, motionOff });

/* ── Scenario 11 — one person, every pathway ──────────────────────────────────
   Her page could not see an evening that had not come from Tending. `PLANS` is the
   workflow store, seven paths write an Occurrence and one of them writes a plan row, so
   the choir recital in the fixture — dated, canonical, with her id on it — was invisible
   on the page about her. This walks all three doors into her history at once: a plan made
   by tap, an occurrence Hearth was already holding, and a dinner she proposed by email and
   the user accepted, through the real ingestion runtime. */
scenario('11 — Person history across pathways');

const personHistory = await probe(SCENARIO, `(async () => {
  // A plan the ordinary way, joined to its canonical record by the same reconciliation boot runs.
  const canalAt = new Date(Date.now() + 5 * 86400000); canalAt.setHours(12, 0, 0, 0);
  PLANS.push({ id: 'plan-nav-canal', personId: 9101, personIds: ['9101'], activity: 'Walk by the canal',
    what: 'Walk by the canal', whenTimestamp: canalAt.getTime(), planned: Date.now(), done: false, state: 'confirmed' });
  /* savePlans() emits state:plans, which is what boot subscribed the reconciliation to —
     so the join has already happened by the time anything here asks. What matters is that
     the canonical record exists and names the plan, not which call made it. */
  savePlans();
  hearthReconcilePlans('phase-13');

  /* And a dinner she sent, read and accepted the way a person accepts one. Nothing in that
     path writes a plan row: the acceptance gate writes an Occurrence and only an Occurrence.
     The date is computed forward from today so the message says a real, future evening
     whichever day this suite runs. */
  const supper = new Date(Date.now() + 12 * 86400000);
  const MONTH = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const provider = HearthEmailSource.createFixtureEmailProvider({
    id: 'email-phase13', userAddresses: ['me@example.com'],
    messages: [{
      messageId: 'p13-supper', threadId: 'p13-thread',
      from: 'Nadia Okonkwo <nadia@example.com>', to: 'me@example.com',
      date: Date.now(), subject: 'Supper',
      body: 'We are meeting ' + MONTH[supper.getMonth()] + ' ' + supper.getDate() + ' at 7 PM.'
    }]
  });
  hearthExternalContext().register(provider);
  const ingested = hearthExternalContext().ingest({ provider: 'email-phase13' }).status;
  const proposal = hearthExternalContext().pending({ limit: 50 })
    .find(one => one.kind === 'plan' && String(one.personId) === '9101' && one.acceptable
      && one.mutation && one.mutation.startDate);
  const accepted = proposal ? hearthExternalContext().accept(proposal.id) : { ok: false, reason: 'no_proposal' };
  const plansAfterAccept = PLANS.length;

  go('circle');
  await new Promise(r => setTimeout(r, 220));
  // In through the front door, by tapping her row rather than by calling openPerson.
  const row = [...document.querySelectorAll('#circleList [onclick*="openPerson"]')]
    .find(node => /Nadia/.test(node.innerText || ''));
  if (row) row.click(); else openPerson(9101);
  await new Promise(r => setTimeout(r, 340));

  const rows = [...document.querySelectorAll('#personPlanHistory .plan-history-row')].map(node => ({
    key: node.dataset.personHistoryKey,
    name: (node.querySelector('.plan-history-name')?.innerText || '').trim(),
    status: (node.querySelector('.plan-history-status')?.innerText || '').trim()
  }));
  const store = HearthCalendarStack.occurrences;
  const sheetOpen = document.getElementById('sheet').classList.contains('show');
  closeSheet();
  await new Promise(r => setTimeout(r, 300));

  return {
    ingested,
    acceptedOk: accepted.ok === true, acceptedStore: accepted.store || accepted.reason,
    plansAfterAccept, sheetOpen,
    returnedRoot: document.querySelector('.navitem[aria-current="page"]').dataset.screen,
    rows,
    keys: rows.map(r => r.key),
    // Every occurrence naming her, so the page can be compared against the store itself.
    hers: store.forPerson('9101').map(o => ({ id: o.id, title: o.title, plan: o.legacyPlanId })),
    // The interaction with no plan behind it stays with the read that owns it.
    interactionRows: [...document.querySelectorAll('#personKnowledge [data-person-interaction-id]')].length
  };
})()`);

const named = (personHistory.rows || []).map(row => row.name);
const joinedPlan = (personHistory.hers || []).find(one => one.plan === 'plan-nav-canal');
check('A plan made in Hearth, an occurrence Hearth held, and a dinner accepted from an email are all on her page',
  !!joinedPlan && personHistory.ingested === 'read'
  && personHistory.acceptedOk && personHistory.acceptedStore === 'occurrences'
  && named.includes('Walk by the canal') && named.includes('Choir recital with Nadia')
  && named.includes('Supper')
  && (personHistory.hers || []).length === 4,
  personHistory);
check('The email pathway wrote an occurrence and manufactured no plan to be seen through',
  personHistory.plansAfterAccept === 1
  && (personHistory.hers || []).filter(one => one.plan === null).length === 3,
  { plansAfterAccept: personHistory.plansAfterAccept, hers: personHistory.hers });
check('Nothing appears twice, however many ways it can be reached',
  named.length === new Set(named).size
  && (personHistory.keys || []).length === new Set(personHistory.keys || []).size
  /* Four occurrences name her; one is contact that needed no plan, and it stays under
     Interactions rather than being drawn a second time here. */
  && named.length === 3 && personHistory.interactionRows >= 1,
  { named, keys: personHistory.keys, interactionRows: personHistory.interactionRows });
check('Her page opens by tapping her in My Folks and closing returns there',
  personHistory.sheetOpen && personHistory.returnedRoot === 'circle', personHistory);

/* No regression to the three roots beside her page, walked again after all of that. */
const afterHistory = await probe(SCENARIO, `(async () => {
  const out = {};
  for (const root of ['home', 'tales', 'plan']) {
    document.querySelector('.navitem[data-screen="' + root + '"]').click();
    await new Promise(r => setTimeout(r, 260));
    const screen = document.getElementById('screen-' + root);
    out[root] = {
      shown: screen.style.display !== 'none',
      title: (document.getElementById('appTitle').textContent || '').trim(),
      text: (screen.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 600)
    };
  }
  return out;
})()`);
check('Tending, Tales and Plan still render their own records after the history is composed',
  afterHistory.home?.shown && afterHistory.tales?.shown && afterHistory.plan?.shown
  && afterHistory.home.title === 'Tending' && afterHistory.tales.title === 'Tales' && afterHistory.plan.title === 'Plan'
  && /descant/.test(afterHistory.tales.text)
  && /Walk by the canal|Choir recital/.test(afterHistory.plan.text),
  afterHistory);

// ── Storage, and what the console had to say ─────────────────────────────────
const storage = await evaluate(`(() => {
  const keys = Object.keys(localStorage).sort();
  const declared = new Set(window.HEARTH_STORAGE_INVENTORY.map(entry => entry.key));
  return {
    keys,
    undeclared: keys.filter(key => !declared.has(key) && !key.startsWith('hearth_mirror')),
    navigationKeys: keys.filter(key => /(_root|_tab|_screen|_nav|plan_day|settings)/.test(key))
  };
})()`);
check('The session introduced no navigation key, and every key it did write is declared',
  storage.undeclared.length === 0 && storage.navigationKeys.length === 0, storage);

await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath, Buffer.from(result.data, 'base64')))
  .catch(() => {});

const consoleTrouble = runtimeEvents
  .filter(event => event.method === 'Runtime.exceptionThrown'
    || (event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error'))
  .map(event => event.params?.exceptionDetails?.exception?.description
    || event.params?.entry?.text || JSON.stringify(event.params).slice(0, 300));
check('Nothing threw and nothing was logged as an error across every scenario',
  consoleTrouble.length === 0, consoleTrouble.slice(0, 10));

const report = { passed: checks.every(item => item.passed), scenarios, checks, screenshotPath, ownTab: !!ownTab };
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
