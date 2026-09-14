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
      changed on purpose from the person's page, in two presses, surviving a reload.

   The seventh is Phase 17's:

   7. What Apple Calendar says is evidence about a plan, not a rewrite of what happened. A plan
      deleted or moved there is followed on Tending at once, and a calendar that leaves the
      device for a while deletes nothing and comes back to the same plans.

   The eighth is Phase 18's, and it is the loop as a person meets it on a morning:

   8. Open Hearth → see what matters today → understand why → act → Hearth updates. One small
      life (tests/support/daily-life.mjs), and every step a tap on what Tending actually drew. */
import fs from 'node:fs';
import { acquireBrowserLock } from './support/browser-lock.mjs';
import { seedDailyLife, dayAt as lifeDayAt } from './support/daily-life.mjs';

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

/* ── 7. What Apple Calendar says is evidence about a plan, not a rewrite of what happened ──
   Three things were still reproducible here against `0237f18`. A Tending plan whose event was
   deleted in Apple Calendar stayed on Tending, reminder and all, beside a toast saying Hearth had
   let it go. One whose event was moved went on showing the old time. And a calendar that left the
   device for a while took every plan in it with it for good, saying they had been deleted. This
   calendar lists its calendars and can lose one without a single read failing — which is how
   EventKit reports an account signed out. */
scenario('What Apple Calendar says is evidence about a plan, not a rewrite of what happened');
const REALITY_CALENDAR = `(() => {
  const KEY = '__phase17_calendar';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || { events: {}, away: [], next: 0 }; } catch (e) { return { events: {}, away: [], next: 0 }; } };
  const write = state => localStorage.setItem(KEY, JSON.stringify(state));
  const shown = state => Object.values(state.events).filter(e => !state.away.includes(e.calendarId));
  const listeners = [];
  window.__phase17Calendar = {
    remove: id => { const s = read(); delete s.events[id]; write(s); },
    move: (id, startDate, endDate) => { const s = read(); s.events[id] = { ...s.events[id], startDate, endDate, lastModifiedDate: Date.now() + 1000 }; write(s); },
    takeAway: id => { const s = read(); s.away = [...new Set([...s.away, id])]; write(s); },
    bringBack: id => { const s = read(); s.away = s.away.filter(one => one !== id); write(s); },
    count: () => Object.keys(read().events).length,
    notify: () => listeners.forEach(fn => { try { fn({}); } catch (e) {} })
  };
  window.Capacitor = { Plugins: {
    CapacitorCalendar: {
      checkPermission: async () => ({ result: 'granted' }),
      listCalendars: async () => ({ result: ['CAL-HOME'].filter(id => !read().away.includes(id)).map(id => ({ id, title: 'Home' })) }),
      listEventsInRange: async ({ from, to }) => ({ result: shown(read()).filter(e => e.startDate < to && e.endDate > from) }),
      createEvent: async payload => { const s = read(); s.next += 1; const id = 'EK-p17-' + s.next; s.events[id] = { id, isAllDay: false, lastModifiedDate: Date.now(), ...payload, calendarId: payload.calendarId || 'CAL-HOME' }; write(s); return { id }; },
      modifyEvent: async payload => { const s = read(); const e = s.events[payload.id]; if (!e || s.away.includes(e.calendarId)) throw new Error('Event not found'); s.events[payload.id] = { ...e, ...payload, lastModifiedDate: Date.now() }; write(s); return {}; },
      deleteEvent: async ({ id }) => { const s = read(); delete s.events[id]; write(s); return {}; }
    },
    HearthCalendarObserver: { addListener: (name, fn) => { if (name === 'calendarChanged') listeners.push(fn); return { remove() {} }; }, start() {} }
  } };
})();`;
const realityCalendar = await send('Page.addScriptToEvaluateOnNewDocument', { source: REALITY_CALENDAR });
await boot();
await evaluate(`(() => {
  localStorage.setItem('hearth_calendar_context', 'on');
  window.confirm = () => true;
  window.__p17Pulled = [];
  HearthEvents.on('calendar:pulled', event => window.__p17Pulled.push(event.detail));
  return true;
})()`);
const priya = await call('add_hearth_person', { name: 'Priya', reason: 'The user has picnics and suppers with her' });
const priyaId = priya?.value?.personId;
await call('record_interaction', { mutation_id: mutation(), person_refs: ['Priya'], channel: 'phone', title: 'Called Priya', occurred_at: dayAt(-6, 9).toISOString() });
const p17Dinner = await planned('Dinner', -2, 18, 120, priyaId);
const p17Label = ms => `new Date(${ms}).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})`;
const p17Setup = await evaluate(`(async () => {
  const person = ${JSON.stringify(priyaId)};
  const card = (id, what, when) => ({ id, personId: person, personIds: [String(person)], activity: what, what, whenTimestamp: when,
    whenLabel: ${p17Label('when')}, planned: Date.now() - 86400000, done: false, state: 'confirmed', everConfirmed: true });
  PLANS.push(card('plan-p17-picnic', 'Picnic', ${dayAt(3, 12).getTime()}), card('plan-p17-supper', 'Supper', ${dayAt(5, 19).getTime()}));
  savePlans();
  hearthReconcilePlans('phase-17');
  const ids = { picnic: PLANS.find(p => p.id === 'plan-p17-picnic').occurrenceId, supper: PLANS.find(p => p.id === 'plan-p17-supper').occurrenceId, dinner: ${JSON.stringify(p17Dinner)} };
  const out = {};
  for (const [name, id] of Object.entries(ids)) {
    const receipt = await HearthCalendarStack.commands.commit_occurrence(id);
    const link = HearthCalendarStack.links.forOccurrence(id);
    out[name] = { id, written: receipt.externalWritten === true, event: link?.externalEventIdentifier || null, calendar: link?.externalCalendarIdentifier || null };
  }
  out.answered = (await HearthCalendarStack.commands.mark_occurrence_happened(ids.dinner)).ok === true;
  return out;
})()`);
check('Two Tending plans ahead and a dinner that happened are events in her calendar, and each link knows which calendar holds it',
  !!priyaId && p17Setup.answered && ['picnic', 'supper', 'dinner'].every(name => p17Setup[name]?.written && p17Setup[name].event && p17Setup[name].calendar === 'CAL-HOME'), p17Setup);
const p17Tending = () => evaluate(`(() => {
  const cardFor = id => document.querySelector('.lifecycle-plan-card[data-lifecycle-plan-id="' + id + '"]');
  const reminders = window.buildGentleNotificationQueue();
  const plan = id => { const p = PLANS.find(one => one.id === id); return p && { state: p.state, done: p.done === true, outcome: p.outcome || null, whenTimestamp: p.whenTimestamp, occurrenceId: p.occurrenceId || null }; };
  return {
    picnic: { card: !!cardFor('plan-p17-picnic'), reminders: reminders.filter(n => n.relatedId === 'plan-p17-picnic').length, plan: plan('plan-p17-picnic') },
    supper: { card: !!cardFor('plan-p17-supper'), when: (cardFor('plan-p17-supper')?.querySelector('.lifecycle-plan-when')?.innerText || '').trim(),
      reminder: reminders.find(n => n.relatedId === 'plan-p17-supper')?.scheduledFor ?? null, plan: plan('plan-p17-supper') },
    occurrences: HearthCalendarStack.occurrences.all().length
  };
})()`);
const p17Notify = async () => {
  await evaluate(`(() => { window.__p17Pulled.length = 0; const toast = document.getElementById('toast'); if (toast) toast.innerHTML = ''; __phase17Calendar.notify(); return true; })()`);
  await sleep(1200);
  return { pulled: await evaluate(`window.__p17Pulled.slice()`), toast: await evaluate(`(document.getElementById('toast')?.innerText || '').trim()`) };
};
await evaluate(`window.go('home')`);
await sleep(500);
const p17Before = await p17Tending();
check('Before the calendar changes anything, both plans are on Tending with a reminder queued',
  p17Before.picnic.card && p17Before.picnic.reminders === 1 && p17Before.supper.card && p17Before.supper.reminder !== null
  && p17Before.supper.when === await evaluate(p17Label(dayAt(5, 19).getTime())), p17Before);

// The picnic's event is deleted in Apple Calendar, days before the picnic.
await evaluate(`__phase17Calendar.remove(${JSON.stringify(p17Setup.picnic.event)}); true`);
const p17Deleted = await p17Notify();
const p17AfterDelete = await p17Tending();
check('Deleting the picnic’s event lets the picnic go in Hearth at once — its card and its reminder leave Tending with no reload, and the toast is true',
  p17Deleted.pulled[0]?.deleted === 1 && /deleted in Apple Calendar, so Hearth let it go too/.test(p17Deleted.toast)
  && !p17AfterDelete.picnic.card && p17AfterDelete.picnic.reminders === 0
  && p17AfterDelete.picnic.plan?.state === 'released' && p17AfterDelete.picnic.plan.outcome === 'calendar_deleted', { p17Deleted, p17AfterDelete });
const p17Ahead = await call('get_scheduled_occurrences', { start_at: new Date().toISOString(), end_at: new Date(Date.now() + 30 * 86400000).toISOString() });
const p17ContextAfterDelete = await call('get_person_context', { person_id: priyaId });
check('Nothing that looks ahead holds the picnic, and nothing that looks back was given it',
  !(p17Ahead?.value?.occurrences || []).some(one => one.id === p17Setup.picnic.id || one.occurrenceId === p17Setup.picnic.id)
  && !(p17ContextAfterDelete?.value?.plans || []).some(one => one.occurrenceId === p17Setup.picnic.id)
  && (p17ContextAfterDelete?.value?.recentInteractions || []).map(one => one.id)[0] === p17Setup.dinner.id,
  { ahead: p17Ahead?.value, plans: p17ContextAfterDelete?.value?.plans, recent: p17ContextAfterDelete?.value?.recentInteractions });

// The supper's event is dragged a day later in Apple Calendar.
await evaluate(`__phase17Calendar.move(${JSON.stringify(p17Setup.supper.event)}, ${dayAt(6, 20).getTime()}, ${dayAt(6, 22).getTime()}); true`);
const p17Moved = await p17Notify();
const p17AfterMove = await p17Tending();
check('Moving the supper’s event moves the same supper on Tending at once — same plan, same record, the new time on its card, and its reminder with it',
  p17Moved.pulled[0]?.changed === 1 && p17AfterMove.supper.card
  && p17AfterMove.supper.plan?.whenTimestamp === dayAt(6, 20).getTime() && p17AfterMove.supper.plan.occurrenceId === p17Setup.supper.id
  && p17AfterMove.supper.when === await evaluate(p17Label(dayAt(6, 20).getTime()))
  && p17AfterMove.supper.reminder > p17Before.supper.reminder
  && p17AfterMove.occurrences === p17AfterDelete.occurrences, { p17Moved, p17AfterMove, before: p17Before.supper });

/* The supper as Plan draws it on its own day, read fresh: arriving at Plan again starts a new
   session, which reads the calendar again rather than drawing from what it read before. */
const p17OnPlan = async () => {
  await evaluate(`window.go('circle')`); await sleep(300);
  await evaluate(`window.go('plan')`); await sleep(800);
  await evaluate(`HearthCalendarSurface.mount({ day: ${dayAt(6, 20).getTime()} })`); await sleep(700);
  const drawn = await evaluate(`[...document.querySelectorAll('#hearthPlanBody [data-hcal-event]')].filter(el => /Supper/.test(el.innerText || '')).map(el => el.dataset.hcalEvent)`);
  await evaluate(`window.go('home')`); await sleep(400);
  return drawn;
};
const p17PlanBefore = await p17OnPlan();
check('Plan draws the moved supper once, as the calendar event it is', p17PlanBefore.length === 1 && p17PlanBefore[0] === p17Setup.supper.event, p17PlanBefore);

// The account holding the calendar is signed out: nothing fails, the events are simply not there.
const p17Stores = () => evaluate(`JSON.stringify({ occurrences: HearthCalendarStack.occurrences.all(), plans: PLANS,
  links: HearthCalendarStack.links.all().map(link => [link.occurrenceId, link.externalEventIdentifier, link.externalCalendarIdentifier]) })`);
const p17BeforeOutage = await p17Stores();
await evaluate(`__phase17Calendar.takeAway('CAL-HOME'); true`);
const p17Outage = await p17Notify();
const p17DuringOutage = await p17Tending();
check('A calendar that leaves the device deletes nothing, unlinks nothing, and says nothing — the supper stays on Tending',
  !p17Outage.pulled.some(one => one.deleted || one.detached || one.changed) && !/deleted in Apple Calendar/.test(p17Outage.toast)
  && await p17Stores() === p17BeforeOutage && p17DuringOutage.supper.card && p17DuringOutage.supper.reminder !== null,
  { p17Outage, p17DuringOutage });
const p17ContextOutage = await call('get_person_context', { person_id: priyaId });
const p17RecentOutage = await call('get_recent_interactions', { person_id: priyaId });
check('And the dinner that happened is still the last time they saw each other',
  (p17ContextOutage?.value?.recentInteractions || [])[0]?.id === p17Setup.dinner.id && p17RecentOutage?.value?.found === 2,
  { recent: p17ContextOutage?.value?.recentInteractions, found: p17RecentOutage?.value?.found });
const p17PlanOutage = await p17OnPlan();
check('While the calendar is away, Plan still draws the supper — once, as the plan Hearth is keeping',
  p17PlanOutage.length === 1 && p17PlanOutage[0] === `hearth:${p17Setup.supper.id}`, p17PlanOutage);

// The account comes back, with its events intact.
await evaluate(`__phase17Calendar.bringBack('CAL-HOME'); true`);
const p17Return = await p17Notify();
const p17Linked = await evaluate(`[${JSON.stringify(p17Setup.supper.id)}, ${JSON.stringify(p17Setup.dinner.id)}].map(id => { const link = HearthCalendarStack.links.forOccurrence(id); return { event: link?.externalEventIdentifier, status: link?.syncStatus, error: link?.lastError ?? null }; })`);
check('When it comes back, the supper and the dinner are each linked to their own event again — nothing re-created, nothing doubled',
  !p17Return.pulled.some(one => one.deleted || one.detached || one.changed)
  && p17Linked[0].event === p17Setup.supper.event && p17Linked[1].event === p17Setup.dinner.event
  && p17Linked.every(link => link.status === 'synced' && link.error === null)
  && await evaluate(`__phase17Calendar.count()`) === 2 && await p17Stores() === p17BeforeOutage, { p17Return, p17Linked });
const p17Again = await p17Notify();
check('And hearing from the calendar again changes nothing at all', p17Again.pulled.length === 0 && await p17Stores() === p17BeforeOutage, p17Again);
const p17PlanBack = await p17OnPlan();
check('And Plan draws the supper once again as its calendar event, never twice', p17PlanBack.length === 1 && p17PlanBack[0] === p17Setup.supper.event, p17PlanBack);

// Reload: the let-go picnic, the moved supper and the dinner that happened come back as themselves.
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const p17Reloaded = await evaluate(`(() => {
  const picnic = PLANS.find(p => p.id === 'plan-p17-picnic'), supper = PLANS.find(p => p.id === 'plan-p17-supper');
  const dinner = HearthCalendarStack.occurrences.find(${JSON.stringify(p17Setup.dinner.id)});
  return { picnic: picnic && { state: picnic.state, occurrenceId: picnic.occurrenceId || null }, supper: supper && supper.whenTimestamp,
    dinner: dinner && { occurredAt: dinner.occurredAt, event: HearthCalendarStack.links.forOccurrence(dinner.id)?.externalEventIdentifier || null },
    occurrences: HearthCalendarStack.occurrences.all().length };
})()`);
check('After a reload the picnic is still let go and was not rebuilt, the supper keeps its new time, and the dinner still happened',
  p17Reloaded.picnic?.state === 'released' && p17Reloaded.picnic.occurrenceId === null && p17Reloaded.supper === dayAt(6, 20).getTime()
  && p17Reloaded.dinner?.occurredAt === dayAt(-2, 18).getTime() && p17Reloaded.dinner.event === p17Setup.dinner.event
  && p17Reloaded.occurrences === p17AfterDelete.occurrences, p17Reloaded);
const p17Page = await shared('Priya');
check('Her page holds each evening once, in the right words',
  p17Page.rows.filter(row => row.name === 'Picnic').length === 1 && p17Page.rows.find(row => row.name === 'Picnic')?.status === 'Let rest'
  && p17Page.rows.filter(row => row.name === 'Supper').length === 1 && p17Page.rows.find(row => row.name === 'Supper')?.status === 'In Tending'
  && p17Page.rows.filter(row => row.name === 'Dinner').length === 1 && p17Page.rows.find(row => row.name === 'Dinner')?.status === 'Happened', p17Page.rows);
await evaluate(`window.go('home')`);
await sleep(300);
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: realityCalendar.identifier });

/* ── 8. The day Hearth opens on ──────────────────────────────────────────────────────────
   Phase 18. Before it, Tending drew plans first and everything else second, so the least
   pressing thing on a morning could be the largest, a promise due in an hour sat under "Also
   this week", and nothing on the screen said why it was there. Every check below reads what a
   person would see and presses what a person would press. */
scenario('The day Hearth opens on: see it, understand it, act, and watch it update');
await boot();
await evaluate(`(() => {
  /* A conversation Hearth can actually hold, so "Ask Hearth" is honestly offered. The model
     behind it is a script at the endpoint, and it answers only from what the page sent it. */
  localStorage.setItem('hearth_intelligence_endpoint_v1', 'https://hearth.test/intelligence');
  localStorage.setItem('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v1', grantedAt: Date.now() }));
  return true;
})()`);
await send('Page.navigate', { url: appURL });
await sleep(900);
await ready();
await evaluate(`(() => {
  const kernel = window.HearthAgentKernelInstance;
  window.__loopDrive = (name, args) => kernel.tools.execute(
    { name, arguments: args || {}, contextRevision: kernel.context.getRevision(), id: 'loop-' + Math.random().toString(36).slice(2) },
    { sessionId: 'browser-core-loop' });
  window.confirm = () => true;
  return true;
})()`);
const life = await seedDailyLife({ call, evaluate, mutation, sleep });
check('A small, believable morning is held through the tool boundary',
  Object.values(life.people).every(Boolean) && life.dinner.occurrenceId && life.commitments.promise && life.commitments.intention
  && life.commitments.reminder && life.rested?.ok === true, life);

const dayView = () => evaluate(`(() => {
  const text = el => (el?.innerText || '').replace(/\\s+/g, ' ').trim();
  const today = [...document.querySelectorAll('#people > .today-card, #people > .lifecycle-plan-card')].map(card => ({
    kind: card.classList.contains('lifecycle-plan-card') ? 'plan' : 'item',
    commitment: card.dataset.commitmentId || null, plan: card.dataset.lifecyclePlanId || null,
    kicker: text(card.querySelector('.today-kicker, .lifecycle-plan-kicker')),
    line: text(card.querySelector('.today-line, .lifecycle-plan-copy')),
    when: text(card.querySelector('.lifecycle-plan-when')),
    why: (card.querySelector('.today-why p')?.textContent || '').trim(),
    person: card.querySelector('[data-today-action="person"], [data-lifecycle-action="profile"]') ? true : false,
    actions: [...card.querySelectorAll('.today-actions button, .lifecycle-plan-actions button, .today-foot button')].map(b => b.textContent.trim())
  }));
  const later = text(document.getElementById('peopleRest'));
  const sectionShown = document.querySelector('#screen-home .section-row')?.style.display !== 'none';
  return {
    today, later, sectionShown,
    quiet: text(document.querySelector('#people .today-quiet')),
    quietButtons: document.querySelectorAll('#people .today-quiet button').length,
    followUp: text(document.getElementById('tendingFollowUp')),
    screen: text(document.getElementById('screen-home'))
  };
})()`);
const home = async () => { await evaluate(`window.go('home')`); await sleep(500); return dayView(); };

let day = await home();
check('Opening Tending shows three things for today, in the order that matters: the promise due, tonight’s dinner, then James',
  day.today.length === 3 && day.today[0].commitment === life.commitments.promise && day.today[1].plan === life.dinner.planId
  && day.today[2].commitment === life.commitments.intention, day.today);
check('What is only ahead waits under Coming up, and what was already let rest is nowhere',
  day.sectionShown && /Mom — her birthday/.test(day.later) && !/ladder/.test(day.screen), { later: day.later });
check('Every card says why it is here, in plain words, one tap away',
  day.today.every(card => card.kicker && card.why) && /^due today$/i.test(day.today[0].kicker) && /You told Hearth/.test(day.today[0].why)
  && /^happening today$/i.test(day.today[1].kicker) && /^you meant to$/i.test(day.today[2].kicker) && /nothing is late/.test(day.today[2].why), day.today);
check('No question is asked twice: nothing is raised above the day, and each underlying thing is on the screen once',
  day.followUp === '' && (day.screen.match(/catch up with James/g) || []).length === 1
  && (day.screen.match(/internship information/g) || []).length === 1, { followUp: day.followUp, screen: day.screen.slice(0, 600) });
const dinnerRows = await evaluate(`document.querySelectorAll('#screen-home [data-occurrence-id="${life.dinner.occurrenceId}"]:not(button), #screen-home [data-outcome-occurrence-id="${life.dinner.occurrenceId}"]').length`);
check('Tonight’s dinner is one card, never also a row', dinnerRows === 0, { dinnerRows });
check('Every card has a next step', day.today.every(card => card.actions.length > 0)
  && day.today[0].actions.includes('Done') && day.today[0].actions.includes('Let it rest')
  && day.today[1].actions.includes('View plan') && day.today[2].actions.includes('Reach out'), day.today.map(card => card.actions));
await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath.replace(/\.png$/, '-daily.png'), Buffer.from(result.data, 'base64')))
  .catch(() => {});

// Story A — someone the user meant to reach: see them, then let it rest.
await evaluate(`document.querySelector('#people [data-commitment-id="${life.commitments.intention}"] [data-today-action="person"]').click()`);
await sleep(900);
const jamesPage = await evaluate(`({ open: document.getElementById('sheet').classList.contains('show'), person: String(openPersonId),
  name: (document.getElementById('sheet').innerText || '').includes('James Ortiz'),
  intention: [...document.querySelectorAll('#personKnowledge [data-person-intention-id]')].map(row => row.dataset.personIntentionId) })`);
check('Story A: the card leads to James himself, and his page holds what the user meant to do',
  jamesPage.open && jamesPage.person === String(life.people['James Ortiz']) && jamesPage.name && jamesPage.intention.includes(life.commitments.intention), jamesPage);
await evaluate(`closeSheet()`); await sleep(400);
await evaluate(`document.querySelector('#people [data-commitment-id="${life.commitments.intention}"] [data-today-action="rest"]').click()`);
await sleep(300);
day = await dayView();
const restedState = await evaluate(`({ status: COMMITMENTS.find(c => c.id === '${life.commitments.intention}')?.status,
  dismissed: hearthAttention().store.dismissed().some(d => d.id === 'commitment:${life.commitments.intention}'), toast: (document.getElementById('toast')?.innerText || '').trim() })`);
check('Story A: letting it rest takes it off the day at once, without closing it or losing it',
  !day.today.some(card => card.commitment === life.commitments.intention) && restedState.status === 'open' && restedState.dismissed
  && /let this rest/i.test(restedState.toast), { today: day.today.map(card => card.line), restedState });
day = await home();
check('Story A: and it does not come back the next time Tending is drawn', !/catch up with James/.test(day.screen), day.today.map(card => card.line));

// Story B — tonight's plan: the right time, the plan itself in Plan, and a move followed everywhere.
const dinnerTime = await evaluate(`new Date(${life.dinner.at}).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })`);
check('Story B: tonight’s dinner shows tonight’s time', day.today.find(card => card.plan === life.dinner.planId)?.when === dinnerTime,
  { card: day.today.find(card => card.plan === life.dinner.planId), dinnerTime });
await evaluate(`document.querySelector('#people [data-lifecycle-plan-id="${life.dinner.planId}"] [data-today-action="plan"]').click()`);
await sleep(1500);
const planView = await evaluate(`(() => {
  const block = document.querySelector('#screen-plan [data-hcal-event="hearth:${life.dinner.occurrenceId}"]');
  return { root: document.getElementById('screen-plan').style.display !== 'none', day: HearthCalendarSurface.selectedDay(),
    block: !!block, focused: !!block && block.classList.contains('hcal-focus') && document.activeElement === block,
    label: block?.getAttribute('aria-label') || '' };
})()`);
const todayInput = await evaluate(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
check('Story B: View plan lands on that evening in Plan, marked and focused, not on now',
  planView.root && planView.day === todayInput && planView.block && planView.focused && planView.label.includes(dinnerTime), planView);

const movedTo = lifeDayAt(1, 20);
const moved = await call('propose_occurrence_change', { occurrence_id: life.dinner.occurrenceId, start_at: movedTo.toISOString() });
day = await home();
const movedLabel = await evaluate(`'Tomorrow, ' + new Date(${movedTo.getTime()}).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })`);
const movedCard = await evaluate(`(() => { const card = document.querySelector('#peopleRest [data-lifecycle-plan-id="${life.dinner.planId}"]');
  return card && { kicker: card.querySelector('.lifecycle-plan-kicker').innerText.trim(), when: card.querySelector('.lifecycle-plan-when').innerText.trim() }; })()`);
const movedState = await evaluate(`({ plan: PLANS.find(p => p.id === '${life.dinner.planId}')?.whenTimestamp, occurrences: HearthCalendarStack.occurrences.all().filter(o => (o.participantIds || []).map(String).includes(String(${JSON.stringify(life.people['Carly Chen'])}))).length })`);
check('Story B: moved to tomorrow, the same plan leaves today and waits under Coming up at its new time — no reload, no second plan',
  moved?.ok === true && !day.today.some(card => card.plan === life.dinner.planId) && movedCard?.kicker?.toUpperCase() === 'COMING UP'
  && movedCard.when === movedLabel && movedState.plan === movedTo.getTime() && movedState.occurrences === 1, { moved: moved?.value, movedCard, movedLabel, movedState });
await evaluate(`hearthOpenPlanAt({ planId: '${life.dinner.planId}' })`);
await sleep(1500);
const movedPlanView = await evaluate(`(() => { const block = document.querySelector('#screen-plan [data-hcal-event="hearth:${life.dinner.occurrenceId}"]');
  return { day: HearthCalendarSurface.selectedDay(), focused: !!block && block.classList.contains('hcal-focus'), label: block?.getAttribute('aria-label') || '' }; })()`);
const tomorrowInput = await evaluate(`(() => { const d = new Date(${movedTo.getTime()}); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
check('Story B: and Plan finds it where it is now', movedPlanView.day === tomorrowInput && movedPlanView.focused
  && movedPlanView.label.includes(movedLabel.replace('Tomorrow, ', '')), movedPlanView);

// Story E — asking Hearth about what is on the screen, answered from the Life Model.
await evaluate(`(() => {
  const realFetch = window.fetch.bind(window);
  window.__askRequests = [];
  const reply = output => ({ ok: true, status: 200, json: async () => ({ id: 'resp', status: 'completed', output, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } }) });
  window.fetch = async (url, options) => {
    if (!String(url).startsWith('https://hearth.test/')) return realFetch(url, options);
    const body = JSON.parse(options.body);
    window.__askRequests.push(body);
    if (window.__askRequests.length === 1) {
      const situation = JSON.stringify(body.input);
      const person = (situation.match(/Sarah Park is person id (\\w+)/) || [])[1] || 'nobody';
      return reply([{ id: 'fc_1', call_id: 'call_1', type: 'function_call', name: 'get_person_context', arguments: JSON.stringify({ person_id: person }) }]);
    }
    return reply([{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'From what Hearth holds.' }] }]);
  };
  return true;
})()`);
day = await home();
await evaluate(`document.querySelector('#people [data-commitment-id="${life.commitments.promise}"] [data-today-action="ask"]').click()`);
await sleep(600);
const askSheet = await evaluate(`({ open: document.getElementById('conversationSheet').classList.contains('show'),
  about: (document.getElementById('conversationAbout')?.innerText || '').trim() })`);
check('Story E: Ask Hearth opens the conversation already knowing which card it is about',
  askSheet.open && /You told Sarah you’d send her the internship information/.test(askSheet.about), askSheet);
await evaluate(`(async () => { document.getElementById('conversationInput').value = 'Why are you showing me this?'; await hearthConversationSend(); return true; })()`);
await sleep(800);
const asked = await evaluate(`(() => {
  const first = JSON.stringify(window.__askRequests[0]?.input || []);
  const second = JSON.stringify(window.__askRequests[1]?.input || []);
  const actions = HearthIntelligence.getStatus().actions || [];
  return { requests: window.__askRequests.length,
    situationNamesCard: first.includes('asking about this from Tending') && first.includes('You told Sarah you’d send her the internship information'),
    situationIds: first.includes('Sarah Park is person id ${life.people['Sarah Park']}') && first.includes('commitment id ${life.commitments.promise}'),
    retrieval: actions.find(action => action.tool === 'get_person_context')?.status || null,
    retrievedTheRecord: second.includes('send her the internship information'),
    pending: HearthIntelligence.getPendingActions().length,
    log: (document.getElementById('conversationLog')?.innerText || '').trim() };
})()`);
check('Story E: the model is told the card and the ids behind it, and retrieves the promise from the store to answer',
  asked.requests === 2 && asked.situationNamesCard && asked.situationIds && asked.retrieval === 'executed' && asked.retrievedTheRecord
  && asked.pending === 0 && /From what Hearth holds/.test(asked.log), asked);
await evaluate(`closeHearthConversation()`); await sleep(300);
check('Story E: closing the conversation ends the question about that card',
  await evaluate(`hearthConversationFocus() === null`), {});

// Story C — the promise to Sarah: where it came from, then done, with the record kept.
day = await home();
await evaluate(`document.querySelector('#people [data-commitment-id="${life.commitments.promise}"] [data-today-action="done"]').click()`);
await sleep(500);
day = await dayView();
const kept = await evaluate(`({ record: COMMITMENTS.find(c => c.id === '${life.commitments.promise}') || null })`);
const stillOpen = await call('get_open_commitments', {});
check('Story C: Done takes the promise off the day at once and says so warmly',
  !day.today.some(card => card.commitment === life.commitments.promise) && /off your mind/.test(day.followUp), { today: day.today, followUp: day.followUp });
check('Story C: the promise is kept as kept — closed, still in the record, and no longer owed',
  kept.record?.status === 'closed' && kept.record?.outcome === 'kept'
  && !(stillOpen?.value?.commitments || stillOpen?.value?.items || []).some(c => String(c.id || c.commitmentId) === life.commitments.promise)
  && JSON.stringify(stillOpen?.value || {}).includes('internship') === false, { kept: kept.record, open: stillOpen?.value });

// Story D — the plan is let go, and the day is quiet.
await evaluate(`document.querySelector('#peopleRest [data-lifecycle-plan-id="${life.dinner.planId}"] [data-lifecycle-action="cancel"]').click()`);
await sleep(700);
day = await home();
const released = await call('get_scheduled_occurrences', { start_at: new Date().toISOString(), end_at: new Date(Date.now() + 3 * 86400000).toISOString() });
check('A released plan is gone from Tending, from the rows, and from what is scheduled',
  !/Dinner at Lucia’s/.test(day.screen) && released?.value?.found === 0, { screen: day.screen.slice(0, 400), found: released?.value?.found });
check('Story D: with nothing for today, Tending says so calmly and offers nothing to do',
  day.today.length === 0 && /Nothing needs you right now/.test(day.quiet) && day.quietButtons === 0 && /Mom — her birthday/.test(day.later)
  && !/Due today|Happening today/.test(day.screen), { quiet: day.quiet, later: day.later, today: day.today });
await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath.replace(/\.png$/, '-quiet.png'), Buffer.from(result.data, 'base64')))
  .catch(() => {});

await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
day = await home();
check('After a reload the day is the same day: still quiet, nothing let rest returned, nothing kept undone',
  day.today.length === 0 && /Nothing needs you right now/.test(day.quiet) && !/catch up with James|ladder|internship/.test(day.screen), day);
await evaluate(`(() => { localStorage.removeItem('hearth_intelligence_endpoint_v1'); localStorage.removeItem('hearth_conversation_consent_v1'); return true; })()`);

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
