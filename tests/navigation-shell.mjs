/* Four places, one hearth, and no fifth thing.

   Hearth's shell was rearranged on 2026-09-09 by an owner decision recorded in
   `docs/DECISIONS.md`: the destinations are Tending, My Folks, Tales and Plan; You stopped
   being one of them; Settings became a presentation reached from the header; and the central
   hearth stayed exactly where it was, over all four, counted among none of them.

   This file guards the parts of that which are easy to break silently and expensive to
   notice. Three of them are worth naming, because each is a specific failure rather than a
   general worry:

   **A root the agent does not know about.** `screenContext` falls back to `hearth_home` for
   an unrecognised root. A missing `plan` entry would not throw — it would quietly tell the
   agent the user was standing in Tending while they were looking at their week, and hand it
   Tending's actions to act on. Nothing would fail. The wrong thing would simply be true.

   **A settings control that lost a row.** Thirteen groups of controls moved from a screen to
   a layer in one edit. "It looks right" is not a check; the inventory below is.

   **A calendar that says a life is empty when the integration is off.** Plan reads canonical
   occurrences as well as EventKit precisely so that a disconnected phone hides nothing the
   user asked Hearth to keep, and the three sentences it can say instead are not the same
   sentence.

   Static where the question is "is this wired", live where the question is "does this
   behave" — the same division as `tests/journal-surface.mjs` and `tests/person-context-
   surface.mjs` beside it. The full DOM path is `tests/browser-navigation.mjs`, which drives
   real Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld } from './support/hearth-world.mjs';

const HTML = readFileSync('index.html', 'utf8');
const APP = readFileSync('js/app.js', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');
const BRIDGE = readFileSync('js/integrations/hearth-agent-bridge.js', 'utf8');
const SURFACE = readFileSync('js/calendar/calendar-surface.js', 'utf8');

function functionSource(name, source = APP) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing`);
  let depth = 0;
  let cursor = source.indexOf('{', start);
  for (; cursor < source.length; cursor++) {
    if (source[cursor] === '{') depth++;
    else if (source[cursor] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, cursor + 1);
    }
  }
  assert.fail(`${name} has no closing brace`);
}

/* The bottom bar as the document actually declares it, in document order. */
function navItems() {
  const nav = HTML.match(/<nav class="navbar ui"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(nav, 'the bottom navigation is missing');
  return [...nav[1].matchAll(/data-screen="([a-z]+)"[\s\S]*?<span class="ni-label">([^<]+)<\/span>/g)]
    .map(match => ({ screen: match[1], label: match[2].trim() }));
}

const ready = async world => { await new Promise(resolve => setImmediate(resolve)); return world; };
const route = world => JSON.parse(JSON.stringify(world.globalObject.HearthAgent.getContext().providers.screen.route));
const tools = world => world.globalObject.HearthAgent.getTools().map(tool => tool.name);

// ── Navigation definition ────────────────────────────────────────────────────

test('the bar holds exactly four destinations, named and ordered as decided', () => {
  const items = navItems();
  assert.equal(items.length, 4, 'four destinations, no more and no fewer');
  assert.deepEqual(items.map(item => item.screen), ['home', 'circle', 'tales', 'plan']);
  assert.deepEqual(items.map(item => item.label), ['Tending', 'My Folks', 'Tales', 'Plan']);
});

test('You and Settings are not destinations', () => {
  const items = navItems();
  assert.equal(items.some(item => /^(you|profile|settings)$/i.test(item.screen)), false,
    'no destination control targets You, profile or Settings');
  assert.equal(items.some(item => /^(You|Settings|Profile)$/.test(item.label)), false,
    'no destination is labelled You, Settings or Profile');
  assert.equal(HTML.includes('id="screen-profile"'), false,
    'the You screen is gone; its contents live in the Settings presentation');
});

test('the hearth stays a control over the four places and is not one of them', () => {
  // Still on its own layer, outside the bar, where it was put so it survives every sheet — and
  // since 2026-09-28 it opens the conversation with Hearth over whichever of them is showing.
  assert.match(HTML, /<div class="hearth-dock" id="hearthDock">/);
  assert.match(HTML, /<button class="navspark" id="navSpark" aria-label="Talk to Hearth" aria-haspopup="dialog">/);
  // And still not inside the bar, which is the only way it could be counted as a fifth.
  const nav = HTML.match(/<nav class="navbar ui"[^>]*>([\s\S]*?)<\/nav>/)[1];
  assert.equal(nav.includes('navspark'), false, 'the hearth is not an item in the bar');
  assert.equal(nav.includes('hearth-dock'), false);
  // The room it occupies between My Folks and Tales is still held, so the four keep their places.
  assert.match(nav, /<span class="nav-gap" aria-hidden="true"><\/span>/);
  assert.equal(navItems().length, 4, 'the hearth is excluded from the count');
});

test('navigation and every destination carry a name assistive technology can hear', () => {
  assert.match(HTML, /<nav class="navbar ui" aria-label="Primary">/);
  for (const label of ['Tending', 'My Folks', 'Tales', 'Plan']) {
    assert.ok(HTML.includes(`<span class="ni-label">${label}</span>`), `${label} has a discernible name`);
  }
  /* Each root names itself, so arriving somewhere says where you arrived.

     Phase 11 did this with four sr-only headings, one per screen, announced and never
     drawn — while the header above them spent its space repeating the name of the app on
     every destination. Phase 12 moved the name into the header, where it is the page's one
     h1: visible, announced, and the focus target on arrival. So the contract is stronger
     than it was, and it is asserted on the mechanism that now carries it. */
  const header = HTML.match(/<header class="ui" id="appHeader">([\s\S]*?)<\/header>/)[1];
  assert.match(header, /<h1 class="app-title" id="appTitle" tabindex="-1">Tending<\/h1>/);
  assert.match(header, /<p class="app-subtitle" id="appSubtitle">/);
  assert.equal(/class="sr-only" id="(tending|myFolks|plan)Heading"/.test(HTML), false,
    'and no screen keeps a silent second heading beside it');

  // One title per destination, written on arrival, and never a count or a measure.
  assert.match(APP, /const HEARTH_ROOT_TITLES=\{/);
  for (const [root, name] of [['home', 'Tending'], ['circle', 'My Folks'], ['tales', 'Tales'], ['plan', 'Plan']]) {
    assert.match(APP, new RegExp(`${root}:\\{title:'${name}'`), `${root} has no header title`);
  }
  const write = functionSource('hearthWriteAppTitle');
  assert.match(write, /getElementById\('appTitle'\)/);
  assert.match(write, /getElementById\('appSubtitle'\)/);
  assert.match(functionSource('go'), /hearthWriteAppTitle\(screen\);/,
    'the header is rewritten by the same pass that changes destination');
});

test('exactly one destination is current, and selection is not carried by colour alone', () => {
  const go = functionSource('go');
  assert.match(go, /n\.setAttribute\('aria-current','page'\)/);
  assert.match(go, /n\.removeAttribute\('aria-current'\)/);
  // Set on the arrived destination and cleared on every other one, in the same pass.
  assert.match(go, /const on=n\.dataset\.screen===screen;[\s\S]*?if\(on\) n\.setAttribute\('aria-current','page'\); else n\.removeAttribute\('aria-current'\);/);
  // The class carries the colour; the attribute carries the meaning.
  assert.match(CSS, /\.navitem\.active\{color:var\(--ember\); background:var\(--tint-8\)\}/);
});

test('Tending is what a launched Hearth opens on', () => {
  assert.match(HTML, /<button class="navitem active" data-screen="home"/);
  assert.match(APP, /^go\('home'\);$/m, 'boot selects Tending');
  // And nothing reads a stored destination on the way in.
  assert.equal(/localStorage[^\n]*(hearth_root|hearth_tab|hearth_screen|hearth_nav)/.test(APP), false,
    'no persisted navigation key is read at launch');
});

// ── Root mapping ─────────────────────────────────────────────────────────────

test('the four destinations are the four roots, and nothing else is', () => {
  const roots = APP.match(/const HEARTH_ROOTS = Object\.freeze\((\[[^\]]*\])\)/);
  assert.ok(roots, 'HEARTH_ROOTS is missing');
  assert.deepEqual(eval(roots[1]), ['home', 'circle', 'tales', 'plan']);
  for (const root of ['home', 'circle', 'tales', 'plan']) {
    assert.ok(HTML.includes(`id="screen-${root}"`), `${root} has a root screen`);
  }
});

test('Plan is recognised by the agent, and never falls through to Tending', async () => {
  const world = await ready(createWorld({}));
  world.globalObject.go('plan');
  await ready(world);
  const seen = route(world);
  assert.equal(seen.root, 'plan');
  assert.equal(seen.screen, 'plan', 'Plan reports itself, not hearth_home');
  assert.notEqual(seen.screen, 'hearth_home');
  assert.equal(seen.presentation, null, 'Plan is a root, not something presenting over one');
  // The table itself, so the fallback can never quietly cover a missing entry again.
  assert.match(BRIDGE, /const ROOT_SCREENS = Object\.freeze\(\{[\s\S]*?plan: 'plan'[\s\S]*?\}\);/);
  assert.equal(/ROOT_SCREENS = Object\.freeze\(\{[\s\S]*?profile:/.test(BRIDGE), false,
    'profile is no longer a root in the agent table');
});

test('every destination resolves to its own root', async () => {
  const world = await ready(createWorld({}));
  const expected = { home: 'hearth_home', circle: 'my_folks', tales: 'tales', plan: 'plan' };
  for (const [root, screen] of Object.entries(expected)) {
    world.globalObject.go(root);
    await ready(world);
    assert.deepEqual({ root: route(world).root, screen: route(world).screen }, { root, screen });
  }
});

test('the names Settings used to answer to open Settings, and become no destination', async () => {
  const go = functionSource('go');
  assert.match(go, /if\(screen==='profile'\|\|screen==='you'\|\|screen==='settings'\)\{ openHearthSettings\(\); return; \}/);
  for (const alias of ['profile', 'you', 'settings']) {
    const world = await ready(createWorld({}));
    world.globalObject.go('plan');
    await ready(world);
    world.globalObject.go(alias);
    await ready(world);
    const seen = route(world);
    assert.equal(seen.presentation, 'settings', `${alias} opens the Settings presentation`);
    assert.equal(seen.root, 'plan', `${alias} leaves the destination underneath alone`);
    assert.notEqual(seen.screen, alias);
  }
});

test('an unknown destination lands somewhere real rather than on a blank shell', async () => {
  const world = await ready(createWorld({}));
  world.globalObject.go('insights');       // a fifth screen that was deleted years ago
  await ready(world);
  assert.equal(route(world).root, 'home');
  assert.match(functionSource('go'), /if\(!HEARTH_ROOTS\.includes\(screen\)\) screen='home';/);
});

// ── Agent and action context ─────────────────────────────────────────────────

test('Plan is offered the calendar’s actions — no fewer, and no more', async () => {
  const world = await ready(createWorld({}));
  world.globalObject.go('plan');
  await ready(world);
  const offered = tools(world);
  // The week is genuinely in front of the user, so the calendar's own actions are available.
  for (const name of ['propose_occurrence', 'commit_occurrence', 'update_calendar_event', 'cancel_occurrence']) {
    assert.ok(offered.includes(name), `${name} is offered on Plan`);
  }
  // Becoming a root did not make it a different surface. Tending's extra reach is not here.
  for (const name of ['create_tending_intention', 'draft_outreach_message', 'open_memory_draft', 'draft_email_reply']) {
    assert.equal(offered.includes(name), false, `${name} is not broadened onto Plan`);
  }
});

test('Settings has a truthful context and widens nothing', async () => {
  const world = await ready(createWorld({}));
  world.globalObject.go('circle');
  await ready(world);
  world.globalObject.openHearthSettings();
  await ready(world);
  const seen = route(world);
  assert.equal(seen.presentation, 'settings');
  assert.equal(seen.root, 'circle', 'the place underneath is still the place underneath');
  const offered = tools(world);
  for (const name of ['commit_occurrence', 'update_calendar_event', 'create_tending_intention', 'draft_email_reply', 'open_memory_draft']) {
    assert.equal(offered.includes(name), false, `${name} is not offered from Settings`);
  }
  // Reading and remembering are ambient everywhere, and Settings is not an exception.
  assert.ok(offered.includes('remember_life_context'));
  assert.ok(offered.includes('navigate_to_existing_screen'));
});

test('navigate_to_existing_screen knows Plan and Settings, and keeps the old names working', () => {
  const enum_ = BRIDGE.match(/destination: \{ type: 'string', enum: (\[[^\]]*\]) \}/);
  assert.ok(enum_, 'the navigation tool has no destination enum');
  const destinations = eval(enum_[1]);
  assert.deepEqual(destinations, [
    'hearth_home', 'my_folks', 'tales', 'plan', 'settings', 'you',
    'person_profile', 'gathering_flow', 'calendar_event_review'
  ]);
  // Plan is a root; Settings and its old name are not, and both reach the presentation.
  assert.match(BRIDGE, /const roots = \{ hearth_home: 'home', my_folks: 'circle', tales: 'tales', plan: 'plan' \};/);
  assert.match(BRIDGE, /destination === 'settings' \|\| destination === 'you'[\s\S]{0,200}openHearthSettings\(\)/);
});

test('the tool actually reaches Plan and Settings, and rolls back to where it started', async () => {
  const world = await ready(createWorld({}));
  const call = async (name, args) => {
    const revision = world.globalObject.HearthAgent.getContext().revision;
    return world.globalObject.HearthAgentKernelInstance.tools.execute(
      { id: `call-${name}-${Math.random()}`, name, arguments: args, contextRevision: revision },
      { sessionId: 'navigation-test' }
    );
  };
  const toPlan = await call('navigate_to_existing_screen', { destination: 'plan' });
  assert.equal(toPlan.ok, true);
  await ready(world);
  assert.equal(route(world).root, 'plan');

  const toSettings = await call('navigate_to_existing_screen', { destination: 'settings' });
  assert.equal(toSettings.ok, true);
  await ready(world);
  assert.equal(route(world).presentation, 'settings');
  assert.equal(route(world).root, 'plan', 'Settings did not become a root');
});

test('the removed destination is not reported as a root anywhere', async () => {
  const world = await ready(createWorld({}));
  for (const root of ['home', 'circle', 'tales', 'plan']) {
    world.globalObject.go(root);
    await ready(world);
    assert.notEqual(route(world).screen, 'you');
  }
  assert.equal(/HE_SCREEN_NAMES=\{[^}]*profile:/.test(APP), false,
    'the Gathering no longer believes it can return to You');
  assert.match(APP, /HE_SCREEN_NAMES=\{home:'Tending', circle:'My Folks', tales:'Tales', plan:'Plan'\}/);
});

// ── Settings, and everything it must not have dropped ────────────────────────

test('Settings is one presentation over the active root, not a screen', () => {
  assert.match(HTML, /<div class="settings-layer" id="hearthSettingsLayer" role="dialog" aria-modal="true"\s*\n\s*aria-labelledby="hearthSettingsHeading" aria-hidden="true" inert>/);
  // A layer over the shell, above the bar, so a destination cannot be chosen behind it.
  assert.match(CSS, /\.settings-layer\{[\s\S]*?position:absolute; inset:0; z-index:32;/);
  // And it is not a `.screen`, so nothing that enumerates roots can find it.
  assert.equal(/class="screen"[^>]*id="hearthSettingsLayer"/.test(HTML), false);
});

test('the control that opens it is on every destination, named, and big enough to hit', () => {
  // In the global header, which is outside every root and therefore on all four.
  const header = HTML.match(/<header class="ui" id="appHeader">([\s\S]*?)<\/header>/);
  assert.ok(header, 'the global header is missing');
  assert.match(header[1], /id="appSettingsButton" aria-label="Settings"/);
  assert.match(header[1], /aria-haspopup="dialog"/);
  assert.match(header[1], /onclick="openHearthSettings\(\)"/);
  assert.match(CSS, /\.header-settings\{[\s\S]*?width:44px; height:44px; min-width:44px; min-height:44px;/);
  assert.match(CSS, /\.settings-close\{[\s\S]*?min-height:44px;/);
});

test('opening Settings refreshes what only the outside world knows, and takes the focus', () => {
  const open = functionSource('openHearthSettings');
  // The rows that report iOS state are re-read on open rather than trusted from boot.
  assert.match(open, /window\.hearthCalendar\) window\.hearthCalendar\.refresh\(\)/);
  assert.match(open, /hearthNotificationChannel&&window\.hearthNotificationChannel\.refresh\(\)/);
  assert.match(open, /renderGentleToggles&&window\.renderGentleToggles\(\)/);
  assert.match(open, /renderContactAccessRow&&window\.renderContactAccessRow\(\)/);
  assert.match(open, /renderGatheringSetting\(\)/);
  assert.match(open, /renderHearthIdentity\(\)/);
  assert.match(open, /getElementById\('hearthSettingsHeading'\)\?\.focus\(\{preventScroll:true\}\)/);
  assert.match(open, /if\(layer\.classList\.contains\('show'\)\) return true;/, 'repeated activation stacks nothing');
});

test('closing Settings gives back the focus, the destination, and the shell', () => {
  const close = functionSource('closeHearthSettings');
  assert.match(close, /const focus=hearthSettingsReturnFocus\|\|trigger;/);
  assert.match(close, /focus\.focus\(\{preventScroll:true\}\)/);
  assert.match(close, /el\.removeAttribute\('aria-hidden'\)/);
  assert.match(close, /el\.inert=false/);
  assert.equal(/\bgo\(/.test(close), false, 'closing Settings does not navigate anywhere');
  // Escape steps out of it, and only after everything Settings itself can open.
  assert.match(APP, /getElementById\('hearthSettingsLayer'\)\?\.classList\.contains\('show'\)\)\{ event\.preventDefault\(\); window\.closeHearthSettings&&window\.closeHearthSettings\(\); \}/);
  const escape = APP.slice(APP.indexOf("/* Escape is a web-prototype equivalent"));
  assert.ok(escape.indexOf('hearthCapture') < escape.indexOf('hearthSettingsLayer'));
  assert.ok(escape.indexOf('SHEET_SELECTOR') < escape.indexOf('hearthSettingsLayer'));
  assert.ok(escape.indexOf('hearthGatheringLayer') < escape.indexOf('hearthSettingsLayer'));
});

test('Settings holds the shell inert while it is up, and the healer knows it', () => {
  assert.match(APP, /const MODAL_OPEN_SELECTOR='[^']*\.settings-layer\.show'/,
    'without this the shell would be healed back to interactive underneath an open Settings');
});

/* Every control the You screen carried, by the thing that identifies it. Thirteen groups
   moved in one edit; this is the difference between having checked and having looked. */
const SETTINGS_CONTROLS = [
  ['Calendar access and status', /id="permToggleCalendar"[\s\S]*?aria-label="Calendar access"/],
  ['Calendar status line', /id="calendarStatusLine"/],
  ['Contacts access', /id="contactAccessRow"[\s\S]*?onclick="hearthOpenContactsImport\(\)"/],
  ['Gathering day', /id="youGatheringDay"[\s\S]*?onchange="hearthSetGatheringDay\(this\.value\)"/],
  ['Gathering time', /id="youGatheringTime"[\s\S]*?onchange="hearthSetGatheringTime\(this\.value\)"/],
  ['Gentle reminders', /id="gentleToggleAll"[\s\S]*?onclick="toggleGentleReminder\('enabled'\)"/],
  ['Backup export', /onclick="hearthExportBackup\(\)"/],
  ['Restore from backup', /id="hearthImportInput"[\s\S]*?onchange="hearthImportBackup\(event\)"/],
  ['Developer, in a development build', /id="developerRow" data-open-developer hidden/],
  ['Conversation toggle', /id="conversationRow" hidden[\s\S]*?onclick="hearthToggleConversation\(\)"/],
  ['Open conversation', /id="conversationOpenRow" hidden[\s\S]*?onclick="openHearthConversation\(\)"/],
  ['Feedback', /onclick="hearthOpenFeedback\(\)"/],
  ['Appearance', /class="theme-toggle"[\s\S]*?onclick="setTheme\('auto'\)"[\s\S]*?onclick="setTheme\('day'\)"[\s\S]*?onclick="setTheme\('night'\)"/],
  ['Reset Hearth', /onclick="resetState\(\)"[\s\S]*?Reset Hearth/],
  ['About Hearth', /onclick="hearthOpenAbout\(\)"[\s\S]*?About Hearth/]
];

test('every control that was on You is inside the Settings presentation', () => {
  const layer = HTML.match(/<div class="settings-layer" id="hearthSettingsLayer"[\s\S]*?\n  <\/div>/);
  assert.ok(layer, 'the Settings presentation is missing');
  for (const [name, pattern] of SETTINGS_CONTROLS) {
    assert.match(layer[0], pattern, `${name} is no longer reachable`);
  }
});

/* The address Hearth thinks at, and the older reflection service's, are a developer's to set
   (2026-09-29): Settings never asks the person using Hearth for an address. Both rows moved to
   Developer, which only a development build draws. */
test('the address rows moved from Settings to Developer, and are still reachable there', () => {
  const layer = HTML.match(/<div class="settings-layer" id="hearthSettingsLayer"[\s\S]*?\n  <\/div>/)[0];
  const developer = HTML.match(/<div class="sheet" id="developerSheet"[\s\S]*?\n<\/div>/);
  assert.ok(developer, 'the Developer sheet is missing');
  for (const [name, pattern] of [
    ['Hearth’s address', /id="conversationSetupRow" hidden[\s\S]*?onclick="hearthConfigureConversation\(\)"/],
    ['Written reflections', /onclick="hearthConfigureAI\(\)"/]
  ]) {
    assert.match(developer[0], pattern, `${name} is no longer reachable`);
    assert.doesNotMatch(layer, pattern, `${name} is still in Settings`);
  }
  assert.doesNotMatch(layer, /address to think at|works fully without it/);
});

test('the conditional conversation rows are still conditional, and the Calendar row still syncs', () => {
  // A dead switch is worse than no row: they stay hidden until a build actually has them. The
  // realtime voice row went with the realtime voice (2026-09-28): there is nothing to switch.
  assert.equal(HTML.includes('realtimeVoiceRow'), false);
  assert.match(HTML, /id="conversationSetupRow" hidden/);
  assert.match(HTML, /id="conversationRow" hidden/);
  assert.match(HTML, /id="developerRow" data-open-developer hidden/);
  // The Gathering keeps the Calendar switch looking right, and now looks for it where it is.
  assert.match(APP, /const profileRows=qa\('#hearthSettingsLayer \.prow'\);/);
});

// ── Plan ─────────────────────────────────────────────────────────────────────

test('Plan is a root drawn by the calendar that already existed', () => {
  assert.match(HTML, /<div class="screen" id="screen-plan" style="display:none">/);
  assert.match(HTML, /<div id="hearthPlanBody" class="hcal-body plan-body"><\/div>/);
  // Arriving mounts the existing surface rather than opening a sheet over an empty root.
  const go = functionSource('go');
  assert.match(go, /if\(screen==='plan' && window\.HearthCalendarSurface && typeof window\.HearthCalendarSurface\.mount==='function'\)\{\s*\n\s*window\.HearthCalendarSurface\.mount\(\);/);
  assert.equal(/screen==='plan'[\s\S]{0,200}HearthCalendarSurface\.open\(/.test(go), false,
    'Plan does not open the modal sheet');
  // And leaving hands the day back rather than abandoning a live session.
  assert.match(go, /leaving==='plan' && window\.HearthCalendarSurface && typeof window\.HearthCalendarSurface\.unmount==='function'/);
});

test('Plan has nothing to close, because it is a place rather than a layer', () => {
  // A "Close calendar" control on a destination would empty the screen the user is standing on.
  assert.match(SURFACE, /\$\{session && session\.mode === 'root' \? '' : '<button type="button" class="hcal-close" data-hcal-close aria-label="Close calendar">/);
  assert.match(SURFACE, /if \(event\.target\.closest\('\[data-hcal-close\]'\)\) \{ if \(session\.mode !== 'root'\) close\(\); return; \}/);
});

test('Plan and the modal calendar are one surface with one session', () => {
  assert.match(SURFACE, /root\.HearthCalendarSurface = \{[\s\S]*?mount, unmount, selectedDay,/);
  assert.match(SURFACE, /const hostId = \(\) => \(session && session\.mode === 'root'\) \? ROOT_BODY : SHEET_BODY;/);
  assert.match(SURFACE, /const body = q\(hostId\(\)\);/);
  // A modal calendar over Plan suspends it and hands it back, rather than racing it.
  assert.match(SURFACE, /if \(session && session\.mode === 'root'\) \{ unmount\(\); suspendedRoot = true; \}/);
  assert.match(SURFACE, /if \(suspendedRoot\) \{\s*\n\s*suspendedRoot = false;[\s\S]*?mount\(\);/);
  // `isOpen` still means the sheet, because callers depend on that meaning.
  assert.match(SURFACE, /isOpen: \(\) => !!\(session && session\.mode !== 'root'\)/);
});

test('the Gathering’s pick-a-time calendar is still a modal that hands a time back', () => {
  const gathering = functionSource('hearthOpenCalendarFromGathering');
  assert.match(gathering, /HearthCalendarSurface\.open\(\{/);
  assert.match(gathering, /source:'gathering'/);
  assert.match(gathering, /onPick\(startMs\)/);
  assert.equal(/go\('plan'\)/.test(gathering), false, 'choosing a time is not a trip to Plan');
});

/* Tending used to carry its own "Calendar" pill, from a time when there was no other way
   through to a calendar from this screen. Phase 11 put Plan in the bar; a second route to
   it sitting at the top of Tending is the navigation saying the same thing twice, and it
   was the first thing the eye met on the screen whose question is about today. Removed in
   Phase 12 — the bar is the route, and this asserts there is no second one. */
test('Tending does not carry a second route to Plan', () => {
  const home = HTML.slice(HTML.indexOf('id="screen-home"'), HTML.indexOf('id="screen-circle"'));
  assert.equal(/tending-calendar-action/.test(home), false);
  assert.equal(/go\('plan'\)/.test(home), false);
  assert.equal(/hearthOpenCalendarFromTending/.test(APP), false, 'and nothing is left behind it');
  // Plan is still one tap away, from the bar, on every destination.
  assert.match(HTML, /<button class="navitem" data-screen="plan" onclick="go\('plan'\)">/);
});

test('Plan reads canonical occurrences, so a switched-off calendar hides nothing', () => {
  assert.match(SURFACE, /function hearthOwnedInRange\(fromMs, toMs, externalRead\) \{/);
  assert.match(SURFACE, /stack\.occurrences\.scheduled\(\{ from: fromMs, to: toMs, limit: 50 \}\)/);
  // Read only: nothing in the Plan path creates, links or modifies a record.
  const owned = SURFACE.slice(SURFACE.indexOf('function hearthOwnedInRange'), SURFACE.indexOf('async function loadMonth'));
  for (const write of ['.create(', '.update(', '.remove(', '.cancel(', 'linkAndCreate', 'pushUpdate', 'recordInteraction']) {
    assert.equal(owned.includes(write), false, `hearthOwnedInRange must not ${write}`);
  }
  // A plan already on the calendar is not drawn twice — but only when its event came back from
  // the read. A read that succeeded without it (its calendar off the device) hides nothing.
  assert.match(SURFACE, /if \(externalRead && externalRead\.ok\) \{[\s\S]*?alreadyDrawn = new Set\(stack\.links\.all\(\)/);
  assert.match(SURFACE, /\.filter\(l => l && l\.externalEventIdentifier && returned\.has\(String\(l\.externalEventIdentifier\)\)\)/);
  assert.match(SURFACE, /const owned = hearthOwnedInRange\(from, to, result\);/);
  assert.match(SURFACE, /\.filter\(o => o && o\.startDate !== null && !alreadyDrawn\.has\(String\(o\.id\)\)\)/);
});

test('a calendar that could not be read never claims a day is empty', () => {
  // "Nothing on this day" now requires a successful read, not merely a cached span.
  assert.match(SURFACE, /const empty = !panel && read && inCache && !allDay\.length && !timed\.length;/);
  // And an integration failure is a sentence beside the user's own plans, not instead of them.
  assert.match(SURFACE, /if \(trouble && !ownedInSpan\) panel = troublePanel\(trouble\);\s*\n\s*else if \(trouble\) standing = troubleStanding\(trouble\);/);
});

test('the states a calendar can be in are told apart, and none of them asks for a permission', () => {
  const copy = SURFACE.match(/const TROUBLE_COPY = \{[\s\S]*?\n  \};/);
  assert.ok(copy, 'TROUBLE_COPY is missing');
  for (const kind of ['disconnected', 'no_access', 'denied', 'restricted', 'unavailable', 'failed']) {
    assert.ok(copy[0].includes(`${kind}:`), `${kind} has a sentence of its own`);
  }
  // Six states, six distinct sentences.
  const sentences = [...copy[0].matchAll(/say: '((?:[^'\\]|\\.)*)'/g)].map(match => match[1]);
  assert.equal(sentences.length, 6);
  assert.equal(new Set(sentences).size, 6, 'no two states say the same thing');
  // Hearth's own switch is read before the plugin, so arriving at Plan asks iOS nothing.
  assert.match(SURFACE, /const result = \(session && session\.mode === 'root' && !calendarConnected\(\)\)\s*\n\s*\? \{ ok: false, reason: 'disconnected', events: \[\] \}\s*\n\s*: await loadRange\(from, to\);/);
  assert.match(SURFACE, /id="hearthCalendarSettings"[\s\S]*?Open Settings/);
  // The one action that does ask is still the one the user presses on purpose.
  assert.match(SURFACE, /hearthCalendarConnect'\)\) \{[\s\S]*?authorization\.request\(\{/);
});

test('why the calendar refused is carried, rather than collapsed into “no access”', () => {
  assert.match(SURFACE, /let access = null;\s*\n\s*try \{ access = await stack\.authorization\.status\(\); \} catch \(e\) \{\}\s*\n\s*return \{ ok: false, reason: 'no_access', access, events: \[\] \};/);
  assert.match(SURFACE, /if \(status\.access === 'denied'\) return 'denied';/);
  assert.match(SURFACE, /if \(status\.access === 'restricted'\) return 'restricted';/);
});

test('a plan Hearth keeps alone can be corrected and let go of honestly', () => {
  // It carries its occurrence in its id, because there is no link to look one up from.
  assert.match(SURFACE, /if \(raw\.startsWith\(HEARTH_ONLY\)\) return raw\.slice\(HEARTH_ONLY\.length\) \|\| null;/);
  // Saving it is finished when the record is written; there is no calendar to wait for.
  assert.match(SURFACE, /if \(!pushed\.externalWritten && pushed\.reason !== 'unlinked'\) return \{ ok: false, reason: pushed\.reason \|\| 'failed' \};/);
  // Letting go of it says what actually happens, and does not claim a calendar changed.
  assert.match(SURFACE, /Hearth stops keeping this plan\. Nothing on your calendar changes\./);
  assert.match(SURFACE, /externalAction: hearthOnly \? 'leave' : 'delete'/);
  // And it says so in words, never by the dashed edge alone.
  assert.match(SURFACE, /const kept = e\.hearthOnly \? 'Kept by Hearth only' : e\.hearth \? 'Kept by Hearth' : '';/);
});

// ── Route and return ─────────────────────────────────────────────────────────

test('the Gathering opens over Tending and gives Tending back', () => {
  const handler = APP.slice(APP.indexOf('window.handleNotificationOpen=function(payload)'));
  const gathering = handler.slice(handler.indexOf("if(payload.type==='gathering')"), handler.indexOf("payload.type==='on_your_mind'"));
  assert.match(gathering, /go\('home'\)/);
  assert.equal(gathering.includes("go('tales')"), false, 'the stale route through Tales is gone');
  // The Gathering already presents over its entry screen and returns there.
  assert.match(APP, /window\.heReturnScreen = heCurrentScreen\(\);/);
  assert.match(APP, /const back=window\.heReturnScreen\|\|'home';[\s\S]{0,300}go\(back\)/);
  // Tending's own way in no longer detours through Tales either.
  assert.equal(/go\('tales'\);setTimeout\(\(\)=>openHearthEvening/.test(APP), false);
});

test('the Journal invitation reaches the Journal, in Tales', () => {
  const handler = APP.slice(APP.indexOf('window.handleNotificationOpen=function(payload)'));
  const journal = handler.slice(handler.indexOf("if(payload.route==='journal')"));
  assert.match(journal.slice(0, 400), /go\('tales'\)/);
  assert.match(journal.slice(0, 400), /setTalesTab\('journal'\)/);
  assert.match(journal.slice(0, 400), /openJournalEntry\(\)/);
});

test('ordinary attention, promises and follow-ups still land on Tending', () => {
  const handler = APP.slice(APP.indexOf('window.handleNotificationOpen=function(payload)'), APP.indexOf('window.handleNotificationOpen=function(payload)') + 3000);
  assert.match(handler, /if\(payload\.type==='attention'\)\{[\s\S]*?go\('home'\);[\s\S]*?renderPeople/);
  assert.match(handler, /go\('home'\);\s*\n\s*if\(payload\.personId!=null\)\{[\s\S]*?renderFollowUp/);
  // "Still on your mind" still opens the way to act on it.
  assert.match(handler, /payload\.type==='on_your_mind'[\s\S]*?go\('circle'\)[\s\S]*?openShowUpSheet/);
});

test('no notification routes to the destination that no longer exists', () => {
  const handler = APP.slice(APP.indexOf('window.handleNotificationOpen=function(payload)'), APP.indexOf('window.handleNotificationOpen=function(payload)') + 3000);
  for (const dead of ["go('profile')", "go('you')", "go('settings')"]) {
    assert.equal(handler.includes(dead), false, `${dead} is not a notification route`);
  }
});

test('a destination change closes a presentation rather than leaving it hanging', () => {
  const go = functionSource('go');
  assert.match(go, /if\(hearthSettingsIsOpen\(\)\) closeHearthSettings\(\);/);
  // The same rule the Gathering already followed, for the same reason.
  assert.match(APP, /if\(TALES_RITUAL_OPEN\)\{\s*\n\s*TALES_RITUAL_OPEN=false;/);
});

// ── State ────────────────────────────────────────────────────────────────────

test('each place keeps where it was, for this session and no longer', () => {
  const go = functionSource('go');
  assert.match(go, /if\(from\) hearthRootScroll\.set\(leaving, from\.scrollTop\);/);
  assert.match(go, /if\(arrivedScroll\) arrivedScroll\.scrollTop=hearthRootScroll\.get\(screen\)\|\|0;/);
  assert.match(APP, /const hearthRootScroll = new Map\(\);/);
  // A Map in a module, not a store: nothing about where the user was is written down.
  const block = APP.slice(APP.indexOf('const hearthRootScroll'), APP.indexOf('function hearthRootScroller'));
  assert.equal(/localStorage|sessionStorage|hearthSafeSet/.test(block), false);
});

test('search and the selected section survive leaving and coming back', () => {
  // My Folks holds its query in the module and re-reads it when the list is drawn.
  assert.match(APP, /function filterFolks\(value\)\{\s*\n\s*folksQuery=String\(value\|\|''\)\.trim\(\)\.toLowerCase\(\);/);
  // Tales re-reads its own search field rather than being handed an empty one.
  assert.match(APP, /function renderTalesLibrary\(q\)\{\s*\n\s*q=\(q\|\|document\.getElementById\('talesSearch'\)\?\.value\|\|''\)/);
  // And nothing on the way into Tales resets the selected section.
  const go = functionSource('go');
  assert.equal(/setTalesTab|talesActiveTab/.test(go), false, 'arriving at Tales does not reset its section');
});

test('Plan keeps its day and its hours across a destination change', () => {
  assert.match(SURFACE, /planMemory = \{\s*\n\s*selectedDay: session\.selectedDay,\s*\n\s*monthStart: session\.monthStart,\s*\n\s*hourPx: session\.hourPx,\s*\n\s*editor: session\.editor\s*\n\s*\};/);
  assert.match(SURFACE, /const day = startOfDay\(options\.day != null \? options\.day : \(remembered \? remembered\.selectedDay : Date\.now\(\)\)\);/);
  // An event half-written when the user stepped away is not thrown out with the screen.
  assert.match(SURFACE, /if \(session\.editor\) syncEditorFields\(\);/);
  assert.match(SURFACE, /editor: \(remembered && remembered\.editor\) \|\| null,/);
});

test('Settings changes no root state at all', () => {
  const open = functionSource('openHearthSettings');
  const close = functionSource('closeHearthSettings');
  for (const source of [open, close]) {
    assert.equal(/hearthRootScroll/.test(source), false, 'Settings does not touch remembered scroll');
    assert.equal(/scrollTop\s*=/.test(source), false);
    assert.equal(/navitem/.test(source), false, 'Settings does not change the selected destination');
    assert.equal(/aria-current/.test(source), false);
  }
});

test('nothing about navigation is written to storage', () => {
  const inventory = eval(APP.match(/const HEARTH_STORAGE_INVENTORY = Object\.freeze\(\[[\s\S]*?\n\]\);/)[0]
    .replace('const HEARTH_STORAGE_INVENTORY = ', '').replace(/;$/, ''));
  const declared = inventory.map(entry => entry.key);
  for (const invented of ['hearth_root_v1', 'hearth_last_screen', 'hearth_nav_v1', 'hearth_tab', 'hearth_plan_day_v1', 'hearth_settings_v1']) {
    assert.equal(declared.includes(invented), false, `${invented} must not exist`);
  }
  // Plan's day, the remembered scroll and the Settings layer all live in memory only.
  for (const source of [SURFACE, APP]) {
    assert.equal(/['"`]hearth_(plan|nav|root|tab|settings)_[a-z0-9_]+['"`]/.test(source), false);
  }
  // The one key Plan does read is Hearth's own Calendar switch, which already existed.
  assert.ok(declared.includes('hearth_calendar_context'));
  assert.match(SURFACE, /root\.localStorage\.getItem\('hearth_calendar_context'\)/);
});
