/* Hearth's core loop, driven end to end in a real browser.

   `browser-smoke.mjs` proves the first meeting and `browser-navigation.mjs` proves the shell.
   Neither follows one thing the user said all the way through to its outcome, and that path —

     life input → understanding → person and time → resurfacing → action → outcome understood

   — is what the product is. The node suites hold each seam of it with the real domain modules;
   this holds the whole of it against the running app, where the render paths in `js/app.js`
   and the wiring in the agent bridge are the parts that can disagree with the domain.

   Every write goes through the typed tool boundary the model calls, because that is the entry
   point a spoken sentence actually reaches. Nothing here stubs a Hearth store.

   The three scenarios are the ones Phase 14 dogfooding found broken:

   1. A promise reported as kept stops asking to be kept.
   2. An intention with no date is never given one.
   3. An evening whose date has gone by stops being something coming up. */
import fs from 'node:fs';
import { acquireBrowserLock } from './support/browser-lock.mjs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_CORE_LOOP_SCREENSHOT || '/private/tmp/hearth-core-loop.png';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const releaseBrowserLock = await acquireBrowserLock('browser-core-loop');

let ownTab = null;
try {
  const made = await fetch(`${chromeEndpoint}/json/new?about:blank`, { method: 'PUT' }).then(r => r.ok ? r.json() : null);
  if (made && made.webSocketDebuggerUrl) ownTab = made;
} catch (e) { /* fall back to whatever page is open */ }
const tab = ownTab || (await fetch(`${chromeEndpoint}/json/list`).then(r => r.json())).find(c => c.type === 'page');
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
const scenarios = [];
let SCENARIO = 'Setup';
const scenario = name => { scenarios.push(name); SCENARIO = name; return name; };
const check = (name, passed, evidence) => checks.push({ scenario: SCENARIO, name, passed: Boolean(passed), evidence });

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });

/* A Hearth that finished the first meeting some time ago and holds nobody yet. Everyone below
   is added the way a conversation adds them, so identity comes from the product's own path. */
async function boot() {
  await send('Page.navigate', { url: appURL });
  await sleep(900);
  await evaluate(`(() => {
    localStorage.clear();
    localStorage.setItem('fireside_people', '[]');
    localStorage.setItem('fireside_plans', '[]');
    localStorage.setItem('fireside_commitments', '[]');
    localStorage.setItem('hearth_has_onboarded', 'true');
    localStorage.setItem('hearth_onboarding_v2', JSON.stringify({ version: 2, completed: true, completedAt: Date.now() }));
    localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: Date.now() }));
    localStorage.setItem('hearth_calendar_context', 'off');
    localStorage.setItem('fireside_theme', 'night');
    return true;
  })()`);
  await send('Page.navigate', { url: appURL });
  await sleep(900);
  /* The kernel, addressed exactly as the realtime and typed transports address it: one
     session id, the live context revision, and no privileged path of any kind. */
  await evaluate(`(() => {
    const kernel = window.HearthAgentKernelInstance;
    window.__loopDrive = (name, args) => kernel.tools.execute(
      { name, arguments: args || {}, contextRevision: kernel.context.getRevision(), id: 'loop-' + Math.random().toString(36).slice(2) },
      { sessionId: 'browser-core-loop' }
    );
    return true;
  })()`);
}
const call = (name, args) => evaluate(`window.__loopDrive(${JSON.stringify(name)}, ${JSON.stringify(args || {})})`);
const settle = async () => { await evaluate(`window.HearthStateSync?.refresh?.('people','hearth','gathering','notifications')`); await sleep(500); };
const tendingText = async () => { await settle(); await evaluate(`window.go('home')`); await sleep(500); return evaluate(`document.getElementById('screen-home').innerText`); };
const mutation = () => 'loop-' + Math.random().toString(36).slice(2, 10);

/* ── 1. A promise reported as kept stops asking to be kept ──────────────────────────────
   "I told Mom I'd call her." → "I called Mom." The interaction names the promise it was the
   doing of, which is the whole claim; Tending must then stop asking for it. Before Phase 14
   the call was recorded and the promise stayed open, so Hearth went on asking the user to do
   the thing they had just said they did. */
scenario('A promise reported as kept closes the loop');
await boot();
const mom = await call('add_hearth_person', { name: 'Mom', reason: 'The user promised to call her today' });
check('Mom is held after one sentence about her', mom?.value?.ok === true && mom.value.personId, mom?.value);

const promise = await call('create_commitment', {
  mutation_id: mutation(), person_ref: 'Mom', text: 'call her', kind: 'promise',
  completion_effect: 'interaction', due_at: new Date(Date.now() + 3 * 3600000).toISOString(), owed_to_ref: 'Mom'
});
const promiseId = promise?.value?.written?.intentions?.[0];
check('The promise is one commitment, owed to her', Boolean(promiseId), promise?.value?.written);

const asking = await tendingText();
check('Tending asks for the promise before it is kept', /You told Mom you’d call her/.test(asking), asking.slice(0, 300));

const called = await call('record_interaction', {
  mutation_id: mutation(), person_refs: ['Mom'], channel: 'phone', title: 'Called Mom',
  completes_commitment_id: promiseId
});
check('Reporting the call settles the promise it kept',
  Array.isArray(called?.value?.closed) && called.value.closed.includes(promiseId), called?.value?.closed);

const open = await call('get_open_commitments', {});
check('Nothing is left owed', open?.value?.found === 0, open?.value);

const quiet = await tendingText();
check('And Tending stops asking for what was just done', !/You told Mom you’d call her/.test(quiet), quiet.slice(0, 300));

const heldOnce = await call('get_recent_interactions', { person_id: mom.value.personId });
check('One phone call is one record', heldOnce?.value?.found === 1, heldOnce?.value?.interactions);

/* Closing it again changes nothing and writes nothing — the occurrence already carries the
   commitment's causal identity, so the second answer finds it rather than adding to it. */
await call('complete_commitment', { commitment_id: promiseId });
const stillOne = await call('get_recent_interactions', { person_id: mom.value.personId });
check('Answering twice still leaves one record', stillOne?.value?.found === 1, stillOne?.value?.found);

/* ── 2. An intention with no date is never given one ────────────────────────────────────
   "I should catch up with Jake sometime." Hearth may hold it and may raise it. It may not
   print a deadline the user never gave, and it may never call it late. */
scenario('A vague intention is never turned into a deadline');
await boot();
await call('add_hearth_person', { name: 'Jake', reason: 'The user said they should catch up with him sometime' });
await call('create_commitment', {
  mutation_id: mutation(), person_ref: 'Jake', text: 'catch up with him', kind: 'intention', completion_effect: 'interaction'
});

const vague = await tendingText();
check('Hearth is holding it and says so in the user’s own words', /You wanted to catch up with him/.test(vague), vague.slice(0, 300));
check('It carries no invented date', !/You meant to · /.test(vague), (vague.match(/You meant to[^\n]*/) || [''])[0]);
check('And Hearth never says the user is behind on it', !/Overdue|overdue/.test(vague), vague.slice(0, 400));

const notOverdue = await call('get_open_commitments', { overdue: true });
check('Nothing undated is reported as overdue', notOverdue?.value?.found === 0, notOverdue?.value);

const noPlan = await call('get_scheduled_occurrences', {
  start_at: new Date().toISOString(), end_at: new Date(Date.now() + 60 * 86400000).toISOString()
});
check('And "sometime" never became a time on the calendar', noPlan?.value?.found === 0, noPlan?.value);

/* ── 3. An evening that has gone by is no longer coming up ──────────────────────────────
   Nothing closes an ordinary plan when its evening passes, so the occurrence keeps
   `lifecycleStatus: 'draft'` for as long as nobody answers for it. Person context reported
   every such plan as still standing — sorted soonest-first, so last week's dinner led the
   list — and the person page printed "Coming up" beside it under Shared history. */
scenario('An evening already behind the user reads as behind them');
await boot();
const dad = await call('add_hearth_person', { name: 'Dad', reason: 'The user has dinner with him and talks about him often' });
await call('propose_occurrence', {
  title: 'Dinner at Dad’s', start_at: new Date(Date.now() - 5 * 86400000).toISOString(),
  duration_minutes: 120, person_ids: [dad.value.personId]
});
await call('propose_occurrence', {
  title: 'Lunch on Saturday', start_at: new Date(Date.now() + 3 * 86400000).toISOString(),
  duration_minutes: 90, person_ids: [dad.value.personId]
});

const context = await call('get_person_context', { person_id: dad.value.personId });
const standing = (context?.value?.plans || []).map(plan => plan.activity);
check('Only what is actually ahead of him is standing', standing.length === 1 && standing[0] === 'Lunch on Saturday', standing);

await evaluate(`window.go('circle')`);
await sleep(600);
await evaluate(`window.openPerson(PEOPLE.find(p => p.name === 'Dad').id)`);
await sleep(1100);
const page = await evaluate(`document.getElementById('sheet').innerText`);
const rows = page.slice(page.indexOf('Shared history'));
check('The evening that went by is still part of their history', /Dinner at Dad’s/.test(rows), rows.slice(0, 400));
check('And it no longer reads as coming up', /Went by/.test(rows), (rows.match(/Dinner at Dad’s[\s\S]{0,80}/) || [''])[0]);
check('While Hearth still does not claim it happened',
  !/Dinner at Dad’s[\s\S]{0,60}Happened/.test(rows), (rows.match(/Dinner at Dad’s[\s\S]{0,80}/) || [''])[0]);

/* ── The page still behaves like a page ─────────────────────────────────────────────── */
scenario('Nothing broke around it');
const overflow = await evaluate(`(() => {
  const wide = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  return { wide, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
})()`);
check('No horizontal overflow at 390px', overflow.wide === false, overflow);

await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true, screenWidth: 320, screenHeight: 568 });
await sleep(500);
const narrow = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, scrollWidth: document.documentElement.scrollWidth })`);
check('No horizontal overflow at 320px', narrow.wide === false, narrow);

await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath, Buffer.from(result.data, 'base64')))
  .catch(() => {});

const consoleTrouble = runtimeEvents
  .filter(event => event.method === 'Runtime.exceptionThrown'
    || (event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error'))
  .map(event => event.params?.exceptionDetails?.exception?.description || event.params?.entry?.text || JSON.stringify(event.params).slice(0, 300));
check('Nothing threw and nothing was logged as an error across every scenario', consoleTrouble.length === 0, consoleTrouble.slice(0, 10));

const report = { passed: checks.every(item => item.passed), scenarios, checks, screenshotPath, ownTab: !!ownTab };
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
