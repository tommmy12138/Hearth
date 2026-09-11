/* Hearth's core loop, driven end to end in a real browser.

   `browser-smoke.mjs` proves the first meeting and `browser-navigation.mjs` proves the shell.
   Neither follows one thing the user said all the way through to its outcome, and that path —

     life input → understanding → person and time → resurfacing → action → outcome understood

   — is what the product is. The node suites hold each seam of it with the real domain modules;
   this holds the whole of it against the running app, where the render paths in `js/app.js`
   and the wiring in the agent bridge are the parts that can disagree with the domain.

   Every write goes through the typed tool boundary the model calls, because that is the entry
   point a spoken sentence actually reaches. Nothing here stubs a Hearth store.

   The first three scenarios are the ones Phase 14 dogfooding found broken:

   1. A promise reported as kept stops asking to be kept.
   2. An intention with no date is never given one.
   3. An evening whose date has gone by stops being something coming up.

   The fourth is the step Phase 14 found missing rather than broken, and Phase 15 built:

   4. An evening that went by is asked about — once, by its own id — and the answer is kept.
      Whether it came from a conversation, an email or a Tending plan, "it happened" becomes
      contact and "it didn't happen" becomes nothing of the kind, and both survive a reload.

   The fifth is Phase 16's:

   5. An answer outlives its calendar event — deleted or moved in Apple Calendar — and can be
      changed on purpose from the person's page, in two presses, surviving a reload. */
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

/* Wait for the app to have finished assembling itself, rather than assuming it has after a
   fixed sleep. Under load — the whole suite running at once — the kernel and the calendar stack
   can take longer to appear than any sleep chosen in advance, and a test that reads them a
   moment too early fails for a reason that has nothing to do with Hearth. */
async function ready(what = 'window.HearthAgentKernelInstance && window.HearthCalendarStack', patience = 12000) {
  const until = Date.now() + patience;
  for (;;) {
    if (await evaluate(`!!(${what})`)) return true;
    if (Date.now() > until) throw new Error(`The app never became ready: ${what}`);
    await sleep(200);
  }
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
  await ready();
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

/* ── 4. An evening that went by is asked about, and the answer is kept ──────────────────
   Before Phase 15 "Went by" was the whole story forever: nothing asked whether an evening
   nothing in Tending owned had happened, so it could never become contact, and a dinner that
   fell through could never be told apart from one that simply went unmentioned. Every answer
   below is a tap on the row Tending actually drew. */
scenario('An evening that went by is asked about, and the answer is kept');
await boot();
const dayAt = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
const carly = await call('add_hearth_person', { name: 'Carly', reason: 'The user has dinners and lunches with her' });
const carlyId = carly?.value?.personId;
const planned = async (title, day, hour, minutes, personId) => (await call('propose_occurrence', {
  title, start_at: dayAt(day, hour).toISOString(), duration_minutes: minutes, person_ids: [personId]
}))?.value?.value?.occurrenceId;
const aheadId = await planned('Dinner', 1, 18, 120, carlyId);
const dinnerId = await planned('Dinner', -2, 18, 120, carlyId);
const lunchId = await planned('Lunch', -1, 12, 60, carlyId);

const outcomeRows = async () => { await tendingText(); return evaluate(`[...document.querySelectorAll('#screen-home [data-outcome-occurrence-id]')].map(row => ({ id: row.dataset.outcomeOccurrenceId, text: row.innerText.replace(/\\s+/g, ' ').trim() }))`); };
const answer = async (occurrenceId, which) => {
  const pressed = await evaluate(`(() => { const button = document.querySelector('#screen-home [data-outcome-occurrence-id="${occurrenceId}"] [data-outcome-answer="${which}"]'); if (!button) return false; button.click(); return true; })()`);
  await sleep(600);
  return { pressed, toast: await evaluate(`(document.getElementById('toast')?.innerText || '').trim()`) };
};
const shared = async name => {
  await evaluate(`window.go('circle')`); await sleep(400);
  await evaluate(`window.openPerson(PEOPLE.find(p => p.name === ${JSON.stringify(name)}).id)`); await sleep(900);
  const read = await evaluate(`({
    rows: [...document.querySelectorAll('#personPlanHistory .plan-history-row')].map(row => ({
      name: (row.querySelector('.plan-history-name')?.innerText || '').trim(),
      when: (row.querySelector('.plan-history-date')?.innerText || '').trim(),
      status: (row.querySelector('.plan-history-status')?.innerText || '').trim() })),
    interactions: [...document.querySelectorAll('#personKnowledge [data-person-interaction-id]')].map(row => row.dataset.personInteractionId)
  })`);
  await evaluate(`typeof closeSheet === 'function' && closeSheet()`); await sleep(300);
  return read;
};
const stored = id => evaluate(`(() => { const o = HearthCalendarStack.occurrences.find(${JSON.stringify(id)}); return o && { lifecycleStatus: o.lifecycleStatus, occurredAt: o.occurredAt, outcome: o.outcome, startDate: o.startDate }; })()`);

// Before anything is answered: ahead is ahead, and gone by is unknown rather than happened.
const firstAsk = await outcomeRows();
check('An evening still ahead is not asked about', !firstAsk.some(row => row.id === aheadId), firstAsk);
check('Both evenings that went by are asked about, separately, each by its own day',
  firstAsk.length === 2 && firstAsk.some(row => row.id === dinnerId) && firstAsk.some(row => row.id === lunchId)
  && firstAsk.every(row => /Went by/i.test(row.text) && /with Carly — did it happen\?/.test(row.text))
  && firstAsk[0].text !== firstAsk[1].text, firstAsk);
const unknownContext = await call('get_person_context', { person_id: carlyId });
check('Until somebody answers, nothing is claimed: no contact, and nothing gone by is standing',
  (unknownContext?.value?.recentInteractions || []).length === 0
  && (unknownContext?.value?.plans || []).length === 1 && unknownContext.value.plans[0].occurrenceId === aheadId,
  { recent: unknownContext?.value?.recentInteractions, plans: unknownContext?.value?.plans });
const unknownPage = await shared('Carly');
check('Her page reads the two as having gone by, not as having happened',
  unknownPage.rows.filter(row => row.status === 'Went by').length === 2 && !unknownPage.rows.some(row => row.status === 'Happened'), unknownPage);

// "It happened", on the lunch only.
const clockBefore = await evaluate(`PEOPLE.find(p => p.name === 'Carly').lastTended || null`);
const yes = await answer(lunchId, 'happened');
check('Tapping "It happened" answers it, and says so', yes.pressed && /time together/i.test(yes.toast), yes);
const afterYes = await outcomeRows();
check('That question is gone, and only that one — the other dinner with her is still asked',
  !afterYes.some(row => row.id === lunchId) && afterYes.some(row => row.id === dinnerId), afterYes);
const lunchRecord = await stored(lunchId);
check('The lunch is settled as having happened, at the hour it was held',
  lunchRecord?.lifecycleStatus === 'completed' && lunchRecord.occurredAt === lunchRecord.startDate, lunchRecord);
const yesContext = await call('get_person_context', { person_id: carlyId });
check('Person context now knows they saw each other',
  (yesContext?.value?.recentInteractions || []).map(one => one.id).join() === lunchId, yesContext?.value?.recentInteractions);
check('And the outreach clock moved with it, as it does for a kept call',
  clockBefore === null && await evaluate(`Number.isFinite(PEOPLE.find(p => p.name === 'Carly').lastTended)`), clockBefore);

// "It didn't happen", on the dinner.
const no = await answer(dinnerId, 'did_not_happen');
check('Tapping "It didn’t happen" answers it, and says the plan is kept', no.pressed && /didn’t happen/i.test(no.toast), no);
const afterNo = await outcomeRows();
check('Tending stops asking about her evenings altogether', afterNo.length === 0, afterNo);
const carlyContacts = await call('get_recent_interactions', { person_id: carlyId });
check('No interaction was invented for the dinner that fell through',
  carlyContacts?.value?.found === 1 && carlyContacts.value.interactions?.[0]?.id === lunchId, carlyContacts?.value);
const settledPage = await shared('Carly');
check('Her page says what was answered, in Tending’s own words',
  settledPage.rows.some(row => row.name === 'Lunch' && row.status === 'Happened')
  && settledPage.rows.some(row => row.name === 'Dinner' && row.status === 'Didn’t happen')
  && settledPage.rows.some(row => row.name === 'Dinner' && row.status === 'Coming up'), settledPage.rows);
check('And the lunch is on her page once — in shared history, not again as an interaction',
  settledPage.rows.filter(row => row.name === 'Lunch').length === 1 && !settledPage.interactions.includes(lunchId), settledPage);

// An evening accepted from an email goes through the same question and the same write.
const nadia = await call('add_hearth_person', { name: 'Nadia Okonkwo', reason: 'She emails about dinners' });
const nadiaId = nadia?.value?.personId;
/* Her address, as the edit sheet would store it — sender resolution is by address, never by name. */
await evaluate(`(() => { const p = PEOPLE.find(x => String(x.id) === ${JSON.stringify(String(nadiaId))}); p.email = 'nadia@example.com'; save(); return true; })()`);
const emailed = await evaluate(`(() => {
  const MONTH = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const evening = new Date(); evening.setDate(evening.getDate() - 2); evening.setHours(18, 0, 0, 0);
  const sent = new Date(); sent.setDate(sent.getDate() - 5); sent.setHours(9, 0, 0, 0);
  const provider = HearthEmailSource.createFixtureEmailProvider({
    id: 'email-phase15', userAddresses: ['me@example.com'],
    messages: [{ messageId: 'p15-dinner', threadId: 'p15-thread', from: 'Nadia Okonkwo <nadia@example.com>', to: 'me@example.com',
      date: sent.getTime(), subject: 'Dinner', body: 'We are meeting ' + MONTH[evening.getMonth()] + ' ' + evening.getDate() + ' at 6 PM.' }]
  });
  const runtime = hearthExternalContext();
  runtime.register(provider);
  runtime.ingest({ provider: 'email-phase15' });
  const proposal = runtime.pending({ limit: 50 }).find(one => one.kind === 'plan' && one.acceptable && String(one.personId) === ${JSON.stringify(String(nadiaId))});
  const accepted = proposal ? runtime.accept(proposal.id) : { ok: false, reason: 'no_proposal' };
  return { ok: accepted.ok === true, store: accepted.store || accepted.reason, recordId: accepted.recordId || null, plans: PLANS.length };
})()`);
check('The email’s evening was accepted into the occurrence store, and no plan row was made for it',
  emailed.ok && emailed.store === 'occurrences' && emailed.plans === 0, emailed);
const emailAsk = await outcomeRows();
const emailRow = emailAsk.find(row => row.id === emailed.recordId);
check('Once it has gone by, it is asked about exactly like one made in Hearth, and says where it came from',
  !!emailRow && /from an email/i.test(emailRow.text) && /Dinner with Nadia — did it happen\?/.test(emailRow.text), emailAsk);
const emailYes = await answer(emailed.recordId, 'happened');
const emailRecord = await stored(emailed.recordId);
const nadiaPage = await shared('Nadia Okonkwo');
check('Answering it settles the canonical occurrence and nothing else',
  emailYes.pressed && emailRecord?.lifecycleStatus === 'completed' && emailRecord.occurredAt === emailRecord.startDate
  && await evaluate(`PLANS.length`) === 0
  && await evaluate(`HearthCalendarStack.occurrences.forPerson(${JSON.stringify(String(nadiaId))}).length`) === 1,
  { emailYes, emailRecord });
check('And her page says it happened, once',
  nadiaPage.rows.length === 1 && nadiaPage.rows[0].status === 'Happened', nadiaPage);

// A plan Tending holds is asked on its own card, and its answer reaches the same record at once.
const momPerson = await call('add_hearth_person', { name: 'Mom', reason: 'Sunday lunches' });
const momId = momPerson?.value?.personId;
const cardPlan = await evaluate(`(() => {
  const when = new Date(); when.setDate(when.getDate() - 2); when.setHours(12, 0, 0, 0);
  PLANS.push({ id: 'plan-p15-lunch', personId: ${JSON.stringify(momId)}, personIds: [String(${JSON.stringify(momId)})],
    activity: 'Lunch', what: 'Lunch', whenTimestamp: when.getTime(), planned: Date.now() - 6 * 86400000, done: false, state: 'confirmed' });
  savePlans();
  hearthReconcilePlans('phase-15');
  return PLANS.find(p => p.id === 'plan-p15-lunch').occurrenceId || null;
})()`);
await tendingText();
const cardState = await evaluate(`({
  card: !!document.querySelector('.lifecycle-plan-card[data-lifecycle-plan-id="plan-p15-lunch"][data-lifecycle-phase="after"]'),
  row: !!document.querySelector('#screen-home [data-outcome-occurrence-id="${cardPlan}"]')
})`);
check('Its card asks how it went, and no second question about the same lunch appears', cardState.card && !cardState.row && !!cardPlan, cardState);
await evaluate(`document.querySelector('.lifecycle-plan-card[data-lifecycle-plan-id="plan-p15-lunch"] [data-lifecycle-action="missed"]').click()`);
await sleep(600);
const cardRecord = await stored(cardPlan);
check('The card’s “It didn’t happen” is on the canonical occurrence at once, in the same word',
  cardRecord?.lifecycleStatus === 'cancelled' && cardRecord.outcome === 'did_not_happen' && cardRecord.occurredAt === null, cardRecord);

// One evening nobody answers, so the reload carries all four states: ahead, unknown,
// happened, and did not happen.
const walkId = await planned('Walk', -4, 10, 60, momId);

// Reload: every answer comes back as itself, and only the unanswered evening is asked about.
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const afterReload = {
  ahead: await stored(aheadId), dinner: await stored(dinnerId), lunch: await stored(lunchId),
  email: await stored(emailed.recordId), card: await stored(cardPlan), walk: await stored(walkId)
};
check('Every outcome survives a reload unchanged, and the unanswered one is still unanswered',
  afterReload.ahead?.lifecycleStatus === 'draft' && afterReload.ahead.occurredAt === null
  && afterReload.dinner?.outcome === 'did_not_happen' && afterReload.dinner.occurredAt === null
  && afterReload.lunch?.lifecycleStatus === 'completed' && afterReload.lunch.occurredAt !== null
  && afterReload.email?.lifecycleStatus === 'completed'
  && afterReload.card?.outcome === 'did_not_happen'
  && afterReload.walk?.lifecycleStatus === 'draft' && afterReload.walk.occurredAt === null && afterReload.walk.outcome === null,
  afterReload);
const reloadedAsk = await outcomeRows();
check('After the reload Tending asks only about the evening nobody answered',
  reloadedAsk.length === 1 && reloadedAsk[0].id === walkId && /Walk with Mom — did it happen\?/.test(reloadedAsk[0].text), reloadedAsk);
const momPage = await shared('Mom');
check('And her page tells the lunch that fell through from the walk nobody has answered for',
  momPage.rows.some(row => row.name === 'Lunch' && row.status === 'Didn’t happen')
  && momPage.rows.some(row => row.name === 'Walk' && row.status === 'Went by'), momPage.rows);

// The four places still render their own records after all of that.
const places = {};
for (const root of ['home', 'circle', 'tales', 'plan']) {
  await evaluate(`document.querySelector('.navitem[data-screen="${root}"]').click()`);
  await sleep(350);
  places[root] = await evaluate(`({ shown: document.getElementById('screen-${root}').style.display !== 'none', title: (document.getElementById('appTitle')?.textContent || '').trim() })`);
}
check('Tending, My Folks, Tales and Plan all still render',
  places.home.shown && places.circle.shown && places.tales.shown && places.plan.shown
  && places.home.title === 'Tending' && places.circle.title === 'My Folks' && places.tales.title === 'Tales' && places.plan.title === 'Plan', places);
const reopenedPage = await shared('Carly');
check('And her page is the same page after the reload',
  reopenedPage.rows.some(row => row.name === 'Lunch' && row.status === 'Happened')
  && reopenedPage.rows.some(row => row.name === 'Dinner' && row.status === 'Didn’t happen'), reopenedPage.rows);
await evaluate(`window.go('home')`);
await sleep(400);
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 1, mobile: true, screenWidth: 430, screenHeight: 932 });
await sleep(400);
const wide = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, scrollWidth: document.documentElement.scrollWidth })`);
check('No horizontal overflow at 430px', wide.wide === false, wide);
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
await sleep(300);

/* ── 5. An answer outlives its calendar event, and can be changed on purpose ─────────────
   Phase 15 left the answer tied to the calendar link: an evening the user said happened
   vanished from their history when they tidied its event out of Apple Calendar, and one they
   said fell through became next week's plan when they dragged its event. And an answer could
   never be changed. Here the calendar is a stand-in for Apple Calendar installed before the
   app loads — the same plugin surface EventKit presents, and the native observer's
   "calendarChanged" signal — so every sync below runs through the app's own refresh path. */
scenario('An answer outlives its calendar event, and can be changed on purpose');
const FAKE_CALENDAR = `(() => {
  const KEY = '__phase16_calendar';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const write = events => localStorage.setItem(KEY, JSON.stringify(events));
  const listeners = [];
  window.__phase16Calendar = {
    remove: id => { const e = read(); delete e[id]; write(e); },
    move: (id, startDate, endDate) => { const e = read(); e[id] = { ...e[id], startDate, endDate, lastModifiedDate: Date.now() + 1000 }; write(e); },
    get: id => read()[id] || null,
    notify: () => listeners.forEach(fn => { try { fn({}); } catch (e) {} })
  };
  window.Capacitor = { Plugins: {
    CapacitorCalendar: {
      checkPermission: async () => ({ result: 'granted' }),
      listEventsInRange: async ({ from, to }) => ({ result: Object.values(read()).filter(e => e.startDate < to && e.endDate > from) }),
      createEvent: async payload => { const e = read(); const id = 'EK-p16-' + (Object.keys(e).length + 1); e[id] = { id, calendarId: 'CAL-1', isAllDay: false, lastModifiedDate: Date.now(), ...payload }; write(e); return { id }; },
      modifyEvent: async payload => { const e = read(); if (!e[payload.id]) throw new Error('Event not found'); e[payload.id] = { ...e[payload.id], ...payload, lastModifiedDate: Date.now() }; write(e); return {}; },
      deleteEvent: async ({ id }) => { const e = read(); delete e[id]; write(e); return {}; }
    },
    HearthCalendarObserver: { addListener: (name, fn) => { if (name === 'calendarChanged') listeners.push(fn); return { remove() {} }; }, start() {} }
  } };
})();`;
const fakeCalendar = await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_CALENDAR });
await boot();
await evaluate(`(() => {
  localStorage.setItem('hearth_calendar_context', 'on');
  window.confirm = () => true;
  window.__p16Pulled = [];
  HearthEvents.on('calendar:pulled', event => window.__p16Pulled.push(event.detail));
  return true;
})()`);
const p16 = await call('add_hearth_person', { name: 'Carly', reason: 'The user has dinners and lunches with her' });
const p16Id = p16?.value?.personId;
await call('record_interaction', { mutation_id: mutation(), person_refs: ['Carly'], channel: 'phone', title: 'Called Carly', occurred_at: dayAt(-6, 9).toISOString() });
const p16Lunch = await planned('Lunch', -2, 12, 60, p16Id);
const p16Dinner = await planned('Dinner', -1, 18, 120, p16Id);
const p16Walk = await planned('Walk', -3, 9, 60, p16Id);
const p16Committed = await evaluate(`(async () => {
  const out = [];
  for (const id of ${JSON.stringify([p16Lunch, p16Dinner])}) {
    const receipt = await HearthCalendarStack.commands.commit_occurrence(id);
    out.push({ id, externalWritten: receipt.externalWritten === true, event: HearthCalendarStack.links.forOccurrence(id)?.externalEventIdentifier || null });
  }
  return out;
})()`);
check('The lunch and the dinner are real events on the calendar before anything is answered',
  p16Committed.length === 2 && p16Committed.every(one => one.externalWritten && one.event), p16Committed);
const p16Events = Object.fromEntries(p16Committed.map(one => [one.id, one.event]));
const p16Clock = () => evaluate(`PEOPLE.find(p => p.name === 'Carly').lastTended ?? null`);
const p16ClockBefore = await p16Clock();
const notifyCalendar = async () => {
  await evaluate(`window.__p16Pulled.length = 0; __phase16Calendar.notify(); true`);
  await sleep(1200);
  return { pulled: await evaluate(`window.__p16Pulled.slice()`), toast: await evaluate(`(document.getElementById('toast')?.innerText || '').trim()`) };
};

// The answers, tapped on the rows Tending drew — the dinner on the morning after.
await outcomeRows();
const p16Yes = await answer(p16Dinner, 'happened');
const p16No = await answer(p16Lunch, 'did_not_happen');
check('Both answers were given on Tending', p16Yes.pressed && p16No.pressed, { p16Yes, p16No });
const p16DinnerAnswered = await stored(p16Dinner);
check('Answered the next day, the dinner happened yesterday at six — not at the moment of the tap',
  p16DinnerAnswered?.occurredAt === dayAt(-1, 18).getTime() && p16DinnerAnswered.occurredAt === p16DinnerAnswered.startDate, p16DinnerAnswered);
const p16ClockAfterYes = await p16Clock();
check('And the outreach clock moved to the evening, not to the tap',
  (p16ClockBefore === null || p16ClockBefore < dayAt(-1, 18).getTime()) && p16ClockAfterYes === dayAt(-1, 18).getTime(),
  { p16ClockBefore, p16ClockAfterYes });
const p16Page = await shared('Carly');
check('Her page dates the dinner at the evening it was held',
  p16Page.rows.some(row => row.name === 'Dinner' && row.status === 'Happened'
    && row.when === dayAt(-1, 18).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })), p16Page.rows);

// The dinner's event is deleted in Apple Calendar.
await evaluate(`__phase16Calendar.remove(${JSON.stringify(p16Events[p16Dinner])}); true`);
const p16Deleted = await notifyCalendar();
check('Deleting the answered dinner’s event lets go of the link — nothing in Hearth is deleted, and nobody is told Hearth let it go',
  p16Deleted.pulled.length === 1 && p16Deleted.pulled[0].detached === 1 && p16Deleted.pulled[0].deleted === 0
  && !/let (it|them) go too/.test(p16Deleted.toast), p16Deleted);
const p16DinnerAfterDelete = await stored(p16Dinner);
check('The dinner is still a dinner that happened, exactly as it was',
  JSON.stringify(p16DinnerAfterDelete) === JSON.stringify(p16DinnerAnswered)
  && await evaluate(`HearthCalendarStack.links.forOccurrence(${JSON.stringify(p16Dinner)})?.externalEventIdentifier ?? null`) === null,
  { before: p16DinnerAnswered, after: p16DinnerAfterDelete });
const p16Context = await call('get_person_context', { person_id: p16Id });
const p16Recent = await call('get_recent_interactions', { person_id: p16Id });
check('Person context still counts the dinner as the last time they saw each other',
  (p16Context?.value?.recentInteractions || [])[0]?.id === p16Dinner && p16Recent?.value?.found === 2
  && await p16Clock() === dayAt(-1, 18).getTime(), { recent: p16Context?.value?.recentInteractions, found: p16Recent?.value?.found });
const p16PageAfterDelete = await shared('Carly');
check('Her page still says it happened, once',
  p16PageAfterDelete.rows.filter(row => row.name === 'Dinner').length === 1
  && p16PageAfterDelete.rows.find(row => row.name === 'Dinner')?.status === 'Happened', p16PageAfterDelete.rows);

// The lunch's event is dragged to next week in Apple Calendar.
const p16LunchAnswered = await stored(p16Lunch);
await evaluate(`__phase16Calendar.move(${JSON.stringify(p16Events[p16Lunch])}, ${dayAt(5, 12).getTime()}, ${dayAt(5, 13).getTime()}); true`);
const p16Moved = await notifyCalendar();
check('Moving the lunch that fell through lets go of the link rather than moving the lunch',
  p16Moved.pulled[0]?.detached === 1 && p16Moved.pulled[0]?.changed === 0, p16Moved);
const p16LunchAfterMove = await stored(p16Lunch);
const p16Ahead = await call('get_scheduled_occurrences', { start_at: new Date().toISOString(), end_at: new Date(Date.now() + 30 * 86400000).toISOString() });
check('It keeps the day it was meant for, still did not happen, and is not an upcoming plan',
  JSON.stringify(p16LunchAfterMove) === JSON.stringify(p16LunchAnswered) && p16LunchAfterMove.outcome === 'did_not_happen'
  && !(p16Ahead?.value?.occurrences || []).some(one => one.id === p16Lunch || one.occurrenceId === p16Lunch), { p16LunchAfterMove, ahead: p16Ahead?.value });
check('The moved event is still on the calendar, where the user put it — theirs now, not Hearth’s',
  await evaluate(`__phase16Calendar.get(${JSON.stringify(p16Events[p16Lunch])})?.startDate`) === dayAt(5, 12).getTime()
  && await evaluate(`HearthCalendarStack.links.byExternalId(${JSON.stringify(p16Events[p16Lunch])})`) === null, null);
const p16Outcomes = await outcomeRows();
check('Neither answered evening is asked about again', !p16Outcomes.some(row => row.id === p16Dinner || row.id === p16Lunch), p16Outcomes);

// Correcting both answers from her page: Change, then the other answer.
const historyRow = name => `[...document.querySelectorAll('#personPlanHistory .plan-history-row')].find(row => (row.querySelector('.plan-history-name')?.innerText || '').trim() === ${JSON.stringify(name)})`;
const correctOnPage = async (name, occurrenceId) => {
  await evaluate(`window.go('circle')`); await sleep(400);
  await evaluate(`window.openPerson(PEOPLE.find(p => p.name === 'Carly').id)`); await sleep(900);
  const before = await stored(occurrenceId);
  const opened = await evaluate(`(() => {
    const row = ${historyRow(name)};
    const change = row && row.querySelector('[data-outcome-change]');
    if (!change) return null;
    const hiddenBefore = row.querySelector('.plan-history-correct').hidden;
    change.click();
    return { hiddenBefore, expanded: change.getAttribute('aria-expanded') };
  })()`);
  await sleep(300);
  const afterOneTap = await stored(occurrenceId);
  const pressed = await evaluate(`(() => {
    const row = ${historyRow(name)};
    const panel = row && row.querySelector('.plan-history-correct');
    const button = panel && !panel.hidden && panel.querySelector('[data-outcome-correct]');
    if (!button) return null;
    const focused = document.activeElement === panel.querySelector('.plan-history-correct-line');
    const question = (panel.querySelector('.plan-history-correct-line')?.innerText || '').trim();
    const label = button.innerText.trim();
    button.click();
    return { focused, question, label };
  })()`);
  await sleep(800);
  const after = await evaluate(`({
    toast: (document.getElementById('toast')?.innerText || '').trim(),
    focus: document.activeElement?.dataset?.outcomeChange || null,
    status: (${historyRow(name)}?.querySelector('.plan-history-status')?.innerText || '').trim()
  })`);
  await evaluate(`typeof closeSheet === 'function' && closeSheet()`); await sleep(300);
  return { opened, oneTapWroteNothing: JSON.stringify(before) === JSON.stringify(afterOneTap), pressed, after };
};
const p16Unmeet = await correctOnPage('Dinner', p16Dinner);
check('Change opens the question — focus lands on the question itself, and that one press writes nothing',
  p16Unmeet.opened?.hiddenBefore === true && p16Unmeet.opened.expanded === 'true' && p16Unmeet.oneTapWroteNothing
  && p16Unmeet.pressed?.focused === true, p16Unmeet);
check('"Didn’t happen after all?" → It didn’t happen: the dinner is corrected, said plainly, and focus comes back to its row',
  p16Unmeet.pressed?.question === 'Didn’t happen after all?' && p16Unmeet.pressed.label === 'It didn’t happen'
  && /Now marked as didn’t happen\./.test(p16Unmeet.after.toast) && p16Unmeet.after.status === 'Didn’t happen'
  && p16Unmeet.after.focus === p16Dinner, p16Unmeet);
const p16Unmet = await stored(p16Dinner);
const p16RecentAfterUnmeet = await call('get_recent_interactions', { person_id: p16Id });
check('The contact the dinner made is gone, and only that — the call six days ago is untouched',
  p16Unmet?.occurredAt === null && p16Unmet.outcome === 'did_not_happen'
  && p16RecentAfterUnmeet?.value?.found === 1 && /Called Carly/.test(JSON.stringify(p16RecentAfterUnmeet.value.interactions)),
  { p16Unmet, recent: p16RecentAfterUnmeet?.value });
check('And the outreach clock is back exactly where it was before the dinner moved it', await p16Clock() === p16ClockBefore,
  { before: p16ClockBefore, now: await p16Clock() });

const p16Remeet = await correctOnPage('Lunch', p16Lunch);
check('"Happened after all?" → It happened: the lunch becomes contact at the hour it was held',
  p16Remeet.oneTapWroteNothing && p16Remeet.pressed?.question === 'Happened after all?' && p16Remeet.pressed.label === 'It happened'
  && /Now kept as time together\./.test(p16Remeet.after.toast) && p16Remeet.after.status === 'Happened', p16Remeet);
const p16Met = await stored(p16Lunch);
const p16RecentAfterRemeet = await call('get_recent_interactions', { person_id: p16Id });
check('One lunch, one contact, dated when it was held — and the clock moved to it',
  p16Met?.occurredAt === dayAt(-2, 12).getTime() && p16Met.startDate === dayAt(-2, 12).getTime()
  && p16RecentAfterRemeet?.value?.found === 2 && await p16Clock() === dayAt(-2, 12).getTime()
  && await evaluate(`HearthCalendarStack.occurrences.forPerson(${JSON.stringify(String(p16Id))}).length`) === 4
  && await evaluate('PLANS.length') === 0, { p16Met, found: p16RecentAfterRemeet?.value?.found });
const p16Again = await evaluate(`HearthCalendarStack.commands.correct_occurrence_outcome(${JSON.stringify(p16Lunch)}, 'happened').then(r => ({ ok: r.ok, changed: r.changed }))`);
check('The same correction again changes nothing', p16Again.ok === true && p16Again.changed === false && JSON.stringify(await stored(p16Lunch)) === JSON.stringify(p16Met), p16Again);

// Reload: both corrections, the detached links and the clock come back as themselves.
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const p16Reloaded = { dinner: await stored(p16Dinner), lunch: await stored(p16Lunch), clock: await p16Clock() };
check('After a reload the corrected dinner and lunch read exactly as corrected',
  JSON.stringify(p16Reloaded.dinner) === JSON.stringify(p16Unmet) && JSON.stringify(p16Reloaded.lunch) === JSON.stringify(p16Met)
  && p16Reloaded.clock === dayAt(-2, 12).getTime(), p16Reloaded);
const p16ReloadedPage = await shared('Carly');
check('And her page holds every state once, without a contradiction',
  p16ReloadedPage.rows.length === 3
  && p16ReloadedPage.rows.find(row => row.name === 'Dinner')?.status === 'Didn’t happen'
  && p16ReloadedPage.rows.find(row => row.name === 'Lunch')?.status === 'Happened'
  && p16ReloadedPage.rows.find(row => row.name === 'Walk')?.status === 'Went by', p16ReloadedPage.rows);

// Every control that answers or changes an answer, at three phone widths.
const p16Sizes = {};
for (const width of [320, 390, 430]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: width === 320 ? 568 : 844, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: width === 320 ? 568 : 844 });
  await sleep(300);
  await tendingText();
  const tending = await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('#screen-home [data-outcome-occurrence-id] [data-outcome-answer]')];
    const rows = [...document.querySelectorAll('#screen-home [data-outcome-occurrence-id]')];
    return { count: buttons.length, heights: buttons.map(b => b.offsetHeight),
      rowOverflow: rows.some(r => r.scrollWidth > r.clientWidth + 1 || r.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
      pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  })()`);
  await evaluate(`window.go('circle')`); await sleep(300);
  await evaluate(`window.openPerson(PEOPLE.find(p => p.name === 'Carly').id)`); await sleep(800);
  const page = await evaluate(`(() => {
    const row = ${historyRow('Dinner')};
    row?.querySelector('[data-outcome-change]')?.click();
    return true;
  })()`).then(() => sleep(250)).then(() => evaluate(`(() => {
    const row = ${historyRow('Dinner')};
    const buttons = row ? [...row.querySelectorAll('.plan-history-change, .plan-history-correct button')] : [];
    const sheet = document.getElementById('sheet');
    return { count: buttons.length, heights: buttons.map(b => b.offsetHeight),
      rowOverflow: !!row && (row.scrollWidth > row.clientWidth + 1 || row.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
      sheetOverflow: !!sheet && sheet.scrollWidth > sheet.clientWidth + 1 };
  })()`));
  await evaluate(`typeof closeSheet === 'function' && closeSheet()`); await sleep(300);
  p16Sizes[width] = { tending, page };
}
check('Tending’s answers are at least 44pt tall at 320, 390 and 430px, with nothing pushed off the edge',
  [320, 390, 430].every(width => p16Sizes[width].tending.count === 2 && p16Sizes[width].tending.heights.every(h => h >= 44)
    && !p16Sizes[width].tending.rowOverflow && !p16Sizes[width].tending.pageOverflow), p16Sizes);
check('And so are Change and the answers beneath it on her page',
  [320, 390, 430].every(width => p16Sizes[width].page.count === 3 && p16Sizes[width].page.heights.every(h => h >= 44)
    && !p16Sizes[width].page.rowOverflow && !p16Sizes[width].page.sheetOverflow), p16Sizes);
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
await sleep(300);

const p16Places = {};
for (const root of ['home', 'circle', 'tales', 'plan']) {
  await evaluate(`document.querySelector('.navitem[data-screen="${root}"]').click()`);
  await sleep(450);
  p16Places[root] = await evaluate(`({ shown: document.getElementById('screen-${root}').style.display !== 'none', title: (document.getElementById('appTitle')?.textContent || '').trim() })`);
}
check('With a calendar connected, Tending, My Folks, Tales and Plan all still render',
  Object.values(p16Places).every(place => place.shown)
  && p16Places.home.title === 'Tending' && p16Places.circle.title === 'My Folks' && p16Places.tales.title === 'Tales' && p16Places.plan.title === 'Plan', p16Places);
await evaluate(`window.go('home')`);
await sleep(300);
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fakeCalendar.identifier });

/* ── 6. What a conversation can and cannot settle ───────────────────────────────────────
   "Dinner with Ryan was great." The one typed path that sentence reaches is
   record_interaction, and nothing it accepts names an occurrence. So the contact is kept as
   its own record and the dinner stays unanswered: with no identifier linking the two, Hearth
   does not guess that this contact was that evening — least of all when there could be two. */
scenario('A conversation cannot settle a plan it cannot name');
await boot();
const ryan = await call('add_hearth_person', { name: 'Ryan', reason: 'The user had dinner with him' });
const ryanDinner = (await call('propose_occurrence', {
  title: 'Dinner', start_at: dayAt(-2, 19).toISOString(), duration_minutes: 90, person_ids: [ryan?.value?.personId]
}))?.value?.value?.occurrenceId;
const reportedDinner = await call('record_interaction', {
  mutation_id: mutation(), person_refs: ['Ryan'], channel: 'in_person', title: 'Dinner with Ryan'
});
check('The reported dinner is kept as contact', reportedDinner?.ok === true && reportedDinner?.value?.ok !== false, reportedDinner?.value);
const ryanRecord = await stored(ryanDinner);
check('And the planned dinner is left unanswered rather than guessed at',
  ryanRecord?.lifecycleStatus === 'draft' && ryanRecord.occurredAt === null && ryanRecord.outcome === null, ryanRecord);
const ryanAsk = await outcomeRows();
check('So Tending still asks about it, and the answer stays the user’s', ryanAsk.some(row => row.id === ryanDinner), ryanAsk);
const smuggled = await call('record_interaction', {
  mutation_id: mutation(), person_refs: ['Ryan'], title: 'Dinner with Ryan', occurrence_id: ryanDinner
});
check('An occurrence link a tool does not define is refused, not quietly honoured',
  smuggled?.ok === false && (await stored(ryanDinner))?.occurredAt === null, smuggled);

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
