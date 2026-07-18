import fs from 'node:fs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_SCREENSHOT || '/private/tmp/hearth-demo-smoke.png';
const viewportWidth = Number(process.env.HEARTH_WIDTH || 390);
const viewportHeight = Number(process.env.HEARTH_HEIGHT || 844);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const tabs = await fetch(`${chromeEndpoint}/json/list`).then(response => response.json());
if (!tabs.length) throw new Error('No Chrome debugging tab is available.');

const socket = new WebSocket(tabs[0].webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});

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
  if (message.method === 'Runtime.exceptionThrown' || message.method === 'Log.entryAdded') {
    runtimeEvents.push(message);
  }
};

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextID;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
}

const checks = [];
function check(name, passed, evidence) {
  checks.push({ name, passed: Boolean(passed), evidence });
}

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: viewportWidth,
  height: viewportHeight,
  deviceScaleFactor: 1,
  mobile: true,
  screenWidth: viewportWidth,
  screenHeight: viewportHeight,
});
await send('Page.navigate', { url: appURL });
await sleep(900);

await evaluate(`localStorage.clear(); location.reload(); true`);
await sleep(900);
const onboarding = await evaluate(`(() => {
  const shell = document.querySelector('#hearthOnboarding');
  return {
    exists: Boolean(shell),
    visible: Boolean(shell && shell.classList.contains('show')),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`);
check('Fresh install shows onboarding', onboarding.exists && onboarding.visible, onboarding);
check('Fresh install has no horizontal overflow', onboarding.overflow === 0, onboarding);

await evaluate(`(async () => {
  hearthOnboarding.next();
  document.querySelector('#obDay').value = '3';
  document.querySelector('#obTime').value = '19:30';
  hearthOnboarding.saveEvening();
  hearthOnboarding.showTell();
  await new Promise(resolve => setTimeout(resolve, 220));
  const input = document.querySelector('#obPersonName');
  input.value = 'Draft Person';
  input.dispatchEvent(new Event('input', {bubbles:true}));
  return true;
})()`);
await sleep(260);
await evaluate(`location.reload(); true`);
await sleep(800);
const onboardingResume = await evaluate(`(() => ({
  visible: document.querySelector('#hearthOnboarding')?.classList.contains('show') || false,
  name: document.querySelector('#obPersonName')?.value || '',
  step: JSON.parse(localStorage.getItem('hearth_onboarding_draft_v1') || '{}').step,
  day: JSON.parse(localStorage.getItem('hearth_onboarding_draft_v1') || '{}').day,
  time: JSON.parse(localStorage.getItem('hearth_onboarding_draft_v1') || '{}').time,
}))()`);
check('Interrupted onboarding restores its step and draft', onboardingResume.visible && onboardingResume.name === 'Draft Person' && onboardingResume.step === 2 && onboardingResume.day === 3 && onboardingResume.time === '19:30', onboardingResume);

await evaluate(`(() => {
  localStorage.clear();
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('fireside_people', '[]');
  localStorage.setItem('fireside_stories', '[]');
  localStorage.setItem('fireside_events', '[]');
  localStorage.setItem('fireside_commitments', '[]');
  localStorage.setItem('fireside_plans', '[]');
  location.reload();
  return true;
})()`);
await sleep(800);
const emptyTending = await evaluate(`(() => {
  go('home');
  return {
    title: document.querySelector('#people .today-empty-title')?.textContent || '',
    action: document.querySelector('#people .today-empty button')?.textContent || '',
  };
})()`);
check('Skipping people leaves an Add someone path', /begins with one person/.test(emptyTending.title) && emptyTending.action.trim() === 'Add someone', emptyTending);

const person = {
  id: 1,
  name: 'Maya Chen',
  cat: 'friends',
  intent: 'maintain',
  meta: 'Close friend',
  why: 'You wanted to keep this friendship warm.',
  warmth: 1,
  lastContact: Date.now() - (18 * 86400000),
  details: ['Loves long walks'],
  dates: [],
  memories: [],
};
const secondPerson = {
  id: 2,
  name: 'Alex Rivera',
  cat: 'family',
  intent: 'maintain',
  meta: 'Family',
  why: 'You wanted to keep family close.',
  warmth: 1,
  lastContact: Date.now() - (10 * 86400000),
  details: [],
  dates: [],
  memories: [],
};
await evaluate(`(() => {
  localStorage.clear();
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('fireside_people', ${JSON.stringify(JSON.stringify([person, secondPerson]))});
  localStorage.setItem('fireside_stories', '[]');
  localStorage.setItem('fireside_events', '[]');
  localStorage.setItem('fireside_commitments', '[]');
  localStorage.setItem('fireside_plans', '[]');
  localStorage.setItem('hearth_evening', JSON.stringify({day:3,time:'20:00'}));
  location.reload();
  return true;
})()`);
await sleep(1000);

const gathering = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  const card = document.querySelector('#heSwipeCurrentCardV21');
  const personID = card && card.dataset.personId;
  if (personID) heChooseCareStyle(personID, 'one');
  await new Promise(resolve => setTimeout(resolve, 80));
  const composer = personID && document.querySelector('#heCareComposer-' + CSS.escape(String(personID)));
  return {
    personID,
    composerVisible: Boolean(composer && composer.classList.contains('show')),
    hasAction: Boolean(composer && composer.querySelector('[id^="heOneAction-"]')),
    hasSave: Boolean(composer && /Add to Tending/.test(composer.innerText)),
  };
})()`);
check('Gathering one-on-one composer opens', gathering.composerVisible && gathering.hasAction && gathering.hasSave, gathering);

const personMemory = await evaluate(`(async () => {
  const beforeStories = STORIES.length;
  openTalesAddMemory(1);
  await new Promise(resolve => setTimeout(resolve, 220));
  const field = document.querySelector('#fsText');
  if (field) field.value = 'We had lunch today.';
  fsPrimary();
  fsKeepPending();
  await new Promise(resolve => setTimeout(resolve, 80));
  return {
    mode: typeof fsMode === 'undefined' ? null : fsMode,
    personName: typeof fsPersonName === 'undefined' ? null : fsPersonName,
    memoryCount: PEOPLE[0].memories.length,
    latest: PEOPLE[0].memories[0] && PEOPLE[0].memories[0].text,
    storiesAdded: STORIES.length - beforeStories,
  };
})()`);
check('Tales person-book memory stays person-scoped', personMemory.memoryCount === 1 && personMemory.latest === 'We had lunch today.' && personMemory.storiesAdded === 0, personMemory);

const centralConsent = await evaluate(`(async () => {
  const memoriesBefore = PEOPLE[0].memories.length;
  const storiesBefore = STORIES.length;
  window.__hhTranscript = 'I saw Maya today.';
  showConfirm(5);
  const beforeChoice = {
    memoryDelta: PEOPLE[0].memories.length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
    promptVisible: document.querySelector('#hhAsk')?.classList.contains('show') || false,
  };
  const ask = document.querySelector('#hhAsk');
  ask.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:100}));
  document.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX:240}));
  document.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX:240}));
  await new Promise(resolve => setTimeout(resolve, 500));
  return {
    beforeChoice,
    memoryDeltaAfterKeep: PEOPLE[0].memories.length - memoriesBefore,
    storyDeltaAfterKeep: STORIES.length - storiesBefore,
  };
})()`);
check('Central Hearth waits for consent', centralConsent.beforeChoice.promptVisible && centralConsent.beforeChoice.memoryDelta === 0 && centralConsent.beforeChoice.storyDelta === 0, centralConsent.beforeChoice);
check('Central Hearth Keep writes one authoritative memory', centralConsent.memoryDeltaAfterKeep === 1 && centralConsent.storyDeltaAfterKeep === 0, centralConsent);

const repeatedCapture = await evaluate(`(async () => {
  const memoriesBefore = PEOPLE[0].memories.length;
  const storiesBefore = STORIES.length;
  window.__hhTranscript = '${'A long Hearth reflection. '.repeat(12)}';
  showConfirm(8);
  const hintVisible = document.querySelector('#hhAskHint')?.style.display !== 'none';
  const promptLength = document.querySelector('#hhAskLine')?.textContent.length || 0;
  document.querySelector('#hhAsk .ah-no')?.click();
  await new Promise(resolve => setTimeout(resolve, 450));
  return {
    hintVisible,
    promptLength,
    memoryDelta: PEOPLE[0].memories.length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
  };
})()`);
check('Repeated Hearth capture restores controls and safely truncates its prompt', repeatedCapture.hintVisible && repeatedCapture.promptLength < 260 && repeatedCapture.memoryDelta === 0 && repeatedCapture.storyDelta === 0, repeatedCapture);

const groupDuplicate = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 100));
  heOpenGroupRouteV21();
  document.querySelector('#heGroupSelectV20').value = 'family';
  heUpdateActivityFirstPeopleV21();
  hePlanGroupV20();
  await new Promise(resolve => setTimeout(resolve, 120));
  openHearthEvening('forward');
  heOpenGroupRouteV21();
  document.querySelector('#heGroupSelectV20').value = 'family';
  heUpdateActivityFirstPeopleV21();
  hePlanGroupV20();
  await new Promise(resolve => setTimeout(resolve, 120));
  return {groupPlans: PLANS.filter(plan => plan.groupActivity).length};
})()`);
check('Repeated group-plan save creates one plan', groupDuplicate.groupPlans === 1, groupDuplicate);

const finishMove = await evaluate(`(async () => {
  const plan = PLANS.find(item => item.groupActivity);
  plan.when = 'This week';
  saveExtras();
  finishHearthEvening();
  await new Promise(resolve => setTimeout(resolve, 100));
  heMoveWarmthPlan(plan.id);
  const editor = document.getElementById('heWarmthEdit-' + String(plan.id));
  const action = document.getElementById('heWarmthAction-' + String(plan.id));
  const when = document.getElementById('heWarmthWhen-' + String(plan.id));
  const opened = Boolean(editor && editor.classList.contains('show'));
  const preservedWhen = when.value;
  action.value = 'Plan a family walk';
  when.value = 'Next week';
  heSaveWarmthPlan(plan.id);
  return {opened, preservedWhen, action:plan.what, when:plan.when};
})()`);
check('Finish review Move preserves and edits the selected plan', finishMove.opened && finishMove.preservedWhen === 'This week' && finishMove.action === 'Plan a family walk' && finishMove.when === 'Next week', finishMove);

const skippedPerson = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  const id = document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId || null;
  if (id) heSwipeSkipCurrentV21();
  await new Promise(resolve => setTimeout(resolve, 260));
  return {id, stored: JSON.parse(localStorage.getItem('hearth_swipe_skipped_v1') || '{}')};
})()`);
await evaluate(`location.reload(); true`);
await sleep(800);
const skippedAfterReload = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  return document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId || null;
})()`);
check('Not this week persists through reload', Boolean(skippedPerson.id && skippedPerson.stored[skippedPerson.id]) && skippedAfterReload !== skippedPerson.id, {skippedPerson, skippedAfterReload});

const metrics = await evaluate(`(() => ({
  viewport: innerWidth,
  overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  activeScreens: [...document.querySelectorAll('.screen')].filter(node => getComputedStyle(node).display !== 'none').map(node => node.id),
  people: PEOPLE.length,
  plans: PLANS.length,
  stories: STORIES.length,
  memories: PEOPLE.reduce((count, item) => count + (item.memories || []).length, 0),
}))()`);
check('Seeded demo state has no horizontal overflow', metrics.overflow === 0, metrics);

const themes = await evaluate(`(() => {
  setTheme('day');
  const day = {theme:document.body.dataset.theme, overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
  setTheme('night');
  const night = {theme:document.body.dataset.theme, overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
  return {day, night};
})()`);
check('Light and Dark Mode apply without overflow', themes.day.theme === 'day' && themes.night.theme === 'night' && themes.day.overflow === 0 && themes.night.overflow === 0, themes);

await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
const reducedMotion = await evaluate(`(() => {
  const ember = document.querySelector('.spark-svg .sp');
  const screen = document.querySelector('.screen.entering');
  return {
    emberAnimation: ember ? getComputedStyle(ember).animationName : 'missing',
    screenAnimation: screen ? getComputedStyle(screen).animationName : 'none',
  };
})()`);
check('Reduce Motion disables signature looping motion', reducedMotion.emberAnimation === 'none' && reducedMotion.screenAnimation === 'none', reducedMotion);
await send('Emulation.setEmulatedMedia', {features:[]});

const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));

const errors = runtimeEvents.filter(event => {
  if (event.method === 'Runtime.exceptionThrown') return true;
  return event.params?.entry?.level === 'error';
});
check('Browser emitted no runtime errors', errors.length === 0, errors);

await evaluate(`(() => {
  localStorage.setItem('fireside_events', JSON.stringify([{id:'old-event'}]));
  window.confirm = () => true;
  const backup = {
    _hearth_backup: 1,
    exported: '2026-07-17T00:00:00.000Z',
    data: {
      fireside_people: '[]',
      hearth_has_onboarded: 'true'
    }
  };
  const file = new File([JSON.stringify(backup)], 'hearth-backup.json', {type:'application/json'});
  hearthImportBackup({target:{files:[file],value:'hearth-backup.json'}});
  return true;
})()`);
await sleep(1300);
const restoreReplacement = await evaluate(`(() => ({
  people: JSON.parse(localStorage.getItem('fireside_people') || '[]').length,
  staleEvents: localStorage.getItem('fireside_events'),
  onboarded: localStorage.getItem('hearth_has_onboarded'),
}))()`);
check('Restore replaces stale Hearth keys', restoreReplacement.people === 0 && restoreReplacement.staleEvents === null && restoreReplacement.onboarded === 'true', restoreReplacement);

const report = {
  passed: checks.every(item => item.passed),
  checks,
  metrics,
  screenshotPath,
};
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
