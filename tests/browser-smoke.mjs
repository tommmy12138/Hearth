import fs from 'node:fs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_SCREENSHOT || '/private/tmp/hearth-demo-smoke.png';
const viewportWidth = Number(process.env.HEARTH_WIDTH || 390);
const viewportHeight = Number(process.env.HEARTH_HEIGHT || 844);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const tabs = await fetch(`${chromeEndpoint}/json/list`).then(response => response.json());
const tab = tabs.find(candidate => candidate.type === 'page');
if (!tab) throw new Error('No Chrome debugging page is available.');

const socket = new WebSocket(tab.webSocketDebuggerUrl);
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
runtimeEvents.length = 0;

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
  localStorage.setItem('fireside_people', ${JSON.stringify(JSON.stringify([{...person, memories:[{id:'legacy-memory-1',ts:1700000000000,text:'A legacy lunch.',source:'text'}]}]))});
  localStorage.setItem('fireside_stories', JSON.stringify([{id:'legacy-story-1',ts:1700000001000,text:'A weekly story.'}]));
  localStorage.setItem('fireside_events', '[]');
  localStorage.setItem('fireside_commitments', '[]');
  localStorage.setItem('fireside_plans', '[]');
  location.reload();
  return true;
})()`);
await sleep(800);
const migrationFirst = await evaluate(`(() => ({store:JSON.parse(localStorage.getItem('fireside_memories_v1')),legacy:JSON.parse(localStorage.getItem('fireside_people'))[0].memories}))()`);
await evaluate(`location.reload(); true`);
await sleep(800);
const migrationSecond = await evaluate(`(() => JSON.parse(localStorage.getItem('fireside_memories_v1')))()`);
check('Legacy migration verifies readback, preserves IDs/content, removes the verified embedded copy, and is idempotent', migrationFirst.store?.legacyMigrationVerified === true && migrationFirst.store.memories.length === 2 && migrationFirst.store.memories.some(memory=>memory.id==='legacy-memory-1'&&memory.personIds[0]==='1') && migrationFirst.legacy.length === 0 && migrationSecond.memories.length === 2, {migrationFirst,migrationSecond});

const corruptCanonicalRaw = JSON.stringify({version:99,memories:[{text:'Recovered canonical words.',ts:1701000000000,personIds:'not-an-array',participantSnapshot:[null]}]});
await evaluate(`(() => {
  localStorage.setItem('fireside_memories_v1', ${JSON.stringify(corruptCanonicalRaw)});
  localStorage.removeItem('fireside_memories_v1_recovery_backup');
  localStorage.setItem('fireside_people', ${JSON.stringify(JSON.stringify([{...person, memories:[{id:'hybrid-person-memory',ts:1702000000000,text:'Hybrid person memory.'}]}]))});
  localStorage.setItem('fireside_stories', JSON.stringify([
    {date:'2023-10-01',text:'Same words on different days.'},
    {date:'2023-10-02',text:'Same words on different days.'}
  ]));
  location.reload();
  return true;
})()`);
await sleep(1100);
const corruptRecovery = await evaluate(`(() => ({
  backup:localStorage.getItem('fireside_memories_v1_recovery_backup'),
  memories:HearthMemories.all(),
  embedded:JSON.parse(localStorage.getItem('fireside_people'))[0].memories,
  stories:JSON.parse(localStorage.getItem('fireside_stories')),
}))()`);
const recoveredStoryDates = corruptRecovery.memories.filter(memory=>memory.text==='Same words on different days.').map(memory=>new Date(memory.ts).toISOString().slice(0,10)).sort();
check('Malformed canonical storage is preserved and recoverable data remains visible', corruptRecovery.backup === corruptCanonicalRaw && corruptRecovery.memories.some(memory=>memory.text==='Recovered canonical words.') && corruptRecovery.memories.some(memory=>memory.id==='hybrid-person-memory'), corruptRecovery);
check('Date-only duplicate stories retain distinct chronology before legacy copies retire', recoveredStoryDates.join(',') === '2023-10-01,2023-10-02' && corruptRecovery.embedded.length === 0 && corruptRecovery.stories.length === 0, {recoveredStoryDates,corruptRecovery});

await evaluate(`(() => {
  const saved=JSON.parse(localStorage.getItem('fireside_people'));
  saved[0].memories=[{id:'late-hybrid-memory',ts:1703000000000,text:'Arrived after canonical migration.'}];
  localStorage.setItem('fireside_people',JSON.stringify(saved));
  location.reload();return true;
})()`);
await sleep(800);
const hybridReconciliation = await evaluate(`(() => ({
  found:HearthMemories.all().some(memory=>memory.id==='late-hybrid-memory'),
  embedded:JSON.parse(localStorage.getItem('fireside_people'))[0].memories.length,
}))()`);
check('Later hybrid legacy records reconcile before embedded cleanup', hybridReconciliation.found && hybridReconciliation.embedded === 0, hybridReconciliation);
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

const canonicalContract = await evaluate(`(() => {
  const before = HearthMemories.all().length;
  const first = createMemory({text:'Idempotent memory',personIds:[1],scope:'person',idempotencyKey:'smoke-idempotent'});
  const second = createMemory({text:'Idempotent memory',personIds:[1],scope:'person',idempotencyKey:'smoke-idempotent'});
  const stored = JSON.parse(localStorage.getItem('fireside_memories_v1') || 'null');
  const interpreted = hearthInterpretMemory('I want to follow up with Maya.', {personIds:['1']});
  return {
    version: stored?.version,
    verified: stored?.legacyMigrationVerified,
    delta: HearthMemories.all().length - before,
    sameID: first?.id === second?.id,
    personQuery: HearthMemories.forPerson(1).some(memory => memory.id === first?.id),
    localRaw: interpreted.raw,
    proposals: interpreted.proposals.map(item => item.type),
  };
})()`);
check('Canonical memory store is versioned, verified, queryable, and idempotent', canonicalContract.version === 1 && canonicalContract.verified === true && canonicalContract.delta === 1 && canonicalContract.sameID && canonicalContract.personQuery, canonicalContract);
check('Local interpreter preserves raw input and offers bounded proposals', canonicalContract.localRaw === 'I want to follow up with Maya.' && canonicalContract.proposals.length === 1 && canonicalContract.proposals[0] === 'followup', canonicalContract);

const interpretationSafety = await evaluate(`(() => {
  const exact = hearthInterpretation.interpret({transcript:'Maya told me about her garden.'});
  const ann = {id:'smoke-ann',name:'Ann Smith',cat:'friends',details:[],dates:[],memories:[]};
  PEOPLE.push(ann);
  const substring = hearthInterpretation.interpret({transcript:'Joanne told me a funny story.'});
  PEOPLE.splice(PEOPLE.indexOf(ann),1);
  return {
    processor: exact.processor,
    exactIDs: exact.selectedPersonIds,
    exactBasis: exact.personSuggestions[0]?.basis,
    substringIDs: substring.selectedPersonIds,
  };
})()`);
check('Local name interpretation uses exact phrases and never substring-matches a person', interpretationSafety.processor === 'local_rules_v1' && interpretationSafety.exactIDs.length === 1 && interpretationSafety.exactIDs[0] === '1' && interpretationSafety.exactBasis === 'unique_first_name' && interpretationSafety.substringIDs.length === 0, interpretationSafety);

const inferredAssociation = await evaluate(`(async () => {
  const before = HearthMemories.all().length;
  const originalFetch = window.fetch;
  let remoteCalls = 0;
  window.fetch = async function(){ remoteCalls += 1; throw new Error('Unexpected remote call'); };
  openFireside('day');
  document.querySelector('#fsText').value = 'Maya showed me her garden.';
  fsPrimary();
  const initial = {
    choices: document.querySelectorAll('input[name="fsDestination"]').length,
    checked: Boolean(document.querySelector('input[name="fsDestination"]:checked')),
    disabled: document.querySelector('#fsKeepButton')?.disabled,
  };
  document.querySelector('input[name="fsDestination"][value="weekly"]').click();
  const memory = fsKeepPending();
  window.fetch = originalFetch;
  closeFireside();
  return {
    initial,
    delta:HearthMemories.all().length-before,
    scope:memory?.scope,
    personIds:memory?.personIds,
    remoteCalls,
  };
})()`);
check('A locally inferred person starts unselected and the user controls the association', inferredAssociation.initial.choices === 2 && !inferredAssociation.initial.checked && inferredAssociation.initial.disabled && inferredAssociation.delta === 1 && inferredAssociation.scope === 'weekly' && inferredAssociation.personIds.length === 0, inferredAssociation);
check('Keeping a voice or text reflection makes no remote AI request', inferredAssociation.remoteCalls === 0, inferredAssociation);

const oneTapFeedback = await evaluate(`(() => {
  const commitment = {id:'smoke-feedback',personId:1,personName:'Maya Chen',text:'Send a note',made:Date.now(),status:'open',outcome:null};
  COMMITMENTS.unshift(commitment);
  hhActiveIntention = commitment;
  const before = HearthMemories.all().length;
  answerIntention('good');
  return {delta:HearthMemories.all().length-before,status:commitment.status,outcome:commitment.outcome};
})()`);
check('One-tap tending feedback records the outcome but never invents a Memory', oneTapFeedback.delta === 0 && oneTapFeedback.status === 'closed' && oneTapFeedback.outcome === 'good', oneTapFeedback);

const explicitFollowup = await evaluate(`(async () => {
  const plansBefore = PLANS.length;
  const commitmentsBefore = COMMITMENTS.length;
  openFireside('person','Maya Chen');
  document.querySelector('#fsText').value = 'I want to follow up with Maya next week.';
  fsPrimary();
  fsKeepPending();
  const beforeSeparateApproval = PLANS.length-plansBefore;
  fsNextAfterSave();
  const heading = document.querySelector('#fsConfirmHeading')?.textContent || '';
  fsAcceptProposal();
  const plan = PLANS.find(item=>item.source==='local_interpretation');
  closeFireside();
  return {
    beforeSeparateApproval,
    heading,
    planDelta:PLANS.length-plansBefore,
    commitmentDelta:COMMITMENTS.length-commitmentsBefore,
    state:plan?.state,
    kind:plan?.planKind,
    when:plan?.when,
  };
})()`);
check('A follow-up suggestion waits for separate approval, shows timing, then enters Tending as a plan', explicitFollowup.beforeSeparateApproval === 0 && /Keep a Tending follow-up/.test(explicitFollowup.heading) && explicitFollowup.planDelta === 1 && explicitFollowup.commitmentDelta === 0 && explicitFollowup.state === 'reach_out_later' && explicitFollowup.kind === 'voice_follow_up' && explicitFollowup.when === 'Next week', explicitFollowup);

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
  const before = HearthMemories.forPerson(1).length;
  openTalesAddMemory(1);
  await new Promise(resolve => setTimeout(resolve, 220));
  const field = document.querySelector('#fsText');
  if (field) field.value = 'We had lunch today.';
  fsPrimary();
  const destination = document.querySelector('.fs-confirm-destination')?.textContent || '';
  fsKeepPending();
  await new Promise(resolve => setTimeout(resolve, 80));
  return {
    mode: typeof fsMode === 'undefined' ? null : fsMode,
    personName: typeof fsPersonName === 'undefined' ? null : fsPersonName,
    memoryDelta: HearthMemories.forPerson(1).length - before,
    latest: HearthMemories.forPerson(1)[0]?.text,
    storiesAdded: STORIES.length - beforeStories,
    legacyCopies: PEOPLE[0].memories.length,
    destination,
  };
})()`);
check('Tales person-book memory restates and uses one canonical person association', /Maya Chen’s Memory Book/.test(personMemory.destination) && personMemory.memoryDelta === 1 && personMemory.latest === 'We had lunch today.' && personMemory.storiesAdded === 0 && personMemory.legacyCopies === 0, personMemory);

const editLetGo = await evaluate(`(async () => {
  const before = HearthMemories.all().length;
  openFireside('person', 'Maya Chen');
  document.querySelector('#fsText').value = 'Original visible words.';
  fsPrimary();
  const presentation = {
    kicker: document.querySelector('#fsReflect .fs-confirm-kicker')?.textContent,
    heading: document.querySelector('#fsConfirmHeading')?.textContent,
    label: document.querySelector('.fs-suggested-label')?.textContent,
    provenance: document.querySelector('.fs-confirm-provenance')?.textContent,
    fullText: document.querySelector('#fsSuggestedMemory')?.textContent,
  };
  fsEditPending();
  const editor = document.querySelector('#fsSuggestedMemory');
  editor.value = 'Edited but not saved.';
  const afterEdit = HearthMemories.all().length;
  fsLetGoPending();
  return {presentation, afterEdit:afterEdit-before, afterLetGo:HearthMemories.all().length-before, announcement:document.querySelector('#fsConfirmHeading')?.textContent};
})()`);
check('Fireside uses exact local review copy and preserves full visible text', editLetGo.presentation.kicker === 'Hearth heard you' && editLetGo.presentation.heading === 'Keep this memory?' && editLetGo.presentation.label === 'Suggested memory' && editLetGo.presentation.provenance === 'Based only on what you just shared.' && editLetGo.presentation.fullText === 'Original visible words.', editLetGo);
check('Edit never saves and Let go announces nothing saved', editLetGo.afterEdit === 0 && editLetGo.afterLetGo === 0 && editLetGo.announcement === 'Nothing was saved.', editLetGo);

const centralConsent = await evaluate(`(async () => {
  const memoriesBefore = HearthMemories.forPerson(1).length;
  const storiesBefore = STORIES.length;
  window.__hhTranscript = 'I saw Maya today.';
  showConfirm(5);
  const beforeChoice = {
    memoryDelta: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
    reviewVisible: document.querySelector('#fireside')?.classList.contains('show') && document.querySelector('#fsReflect')?.classList.contains('show'),
    fullText: document.querySelector('#fsSuggestedMemory')?.textContent || '',
    disabled: document.querySelector('#fsKeepButton')?.disabled,
  };
  document.querySelector('input[name="fsDestination"][value="person"]').click();
  fsKeepPending();
  await new Promise(resolve => setTimeout(resolve, 80));
  closeFireside();
  return {
    beforeChoice,
    memoryDeltaAfterKeep: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDeltaAfterKeep: STORIES.length - storiesBefore,
  };
})()`);
check('Central Hearth enters the full-text Fireside consent boundary', centralConsent.beforeChoice.reviewVisible && centralConsent.beforeChoice.fullText === 'I saw Maya today.' && centralConsent.beforeChoice.disabled && centralConsent.beforeChoice.memoryDelta === 0 && centralConsent.beforeChoice.storyDelta === 0, centralConsent.beforeChoice);
check('Central Hearth Keep writes one authoritative memory', centralConsent.memoryDeltaAfterKeep === 1 && centralConsent.storyDeltaAfterKeep === 0, centralConsent);

const repeatedCapture = await evaluate(`(async () => {
  const memoriesBefore = HearthMemories.forPerson(1).length;
  const storiesBefore = STORIES.length;
  window.__hhTranscript = '${'A long Hearth reflection. '.repeat(12)}';
  showConfirm(8);
  const visibleText = document.querySelector('#fsSuggestedMemory')?.textContent || '';
  fsLetGoPending();
  closeFireside();
  return {
    visibleLength:visibleText.length,
    memoryDelta: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
  };
})()`);
check('Long central Hearth capture shows the complete text and Let go saves nothing', repeatedCapture.visibleLength === 311 && repeatedCapture.memoryDelta === 0 && repeatedCapture.storyDelta === 0, repeatedCapture);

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

const onboardingGroupOwnership = await evaluate(`(async () => {
  PEOPLE.forEach(person=>{person.lastTended=Date.now()-86400000;});save();
  const beforeContacts=PEOPLE.map(person=>person.lastTended||0);
  const plan={id:'smoke-onboarding-group',groupActivity:true,groupName:'Onboarding supper',peopleIds:[1,2],what:'Share supper',when:'Today',planned:Date.now(),done:false,state:'confirmed',source:'onboarding'};
  PLANS.unshift(plan);savePlans();
  completePlan(plan.id);
  const tended=PEOPLE.every((person,index)=>(person.lastTended||0)>beforeContacts[index]);
  rememberGroupPlan(plan.id);
  document.querySelector('#fsText').value='A deliberately longer group reflection that needs enough room for both destination choices and every review action on a small phone.';
  fsPrimary();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const ref=document.querySelector('#fsReflect');
  const fire=document.querySelector('#fireside');
  const modal={
    groupChoice:Boolean(document.querySelector('input[name="fsDestination"][value="group"]')),
    attendeeChoices:document.querySelectorAll('input[name="fsAttendee"]').length,
    inputHidden:getComputedStyle(document.querySelector('.fs-input-wrap')).display==='none',
    scrollable:getComputedStyle(ref).overflowY==='auto' && ref.clientHeight>200,
    cardOverflow:getComputedStyle(document.querySelector('.fs-confirm-card')).overflow,
    closeSize:[document.querySelector('.fs-close').getBoundingClientRect().width,document.querySelector('.fs-close').getBoundingClientRect().height],
    backgroundInert:document.querySelector('.phone')?.inert===true,
  };
  const focusables=[...fire.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(el=>!el.disabled&&el.getAttribute('tabindex')!=='-1'&&!el.closest('[hidden]')&&getComputedStyle(el).display!=='none');
  focusables.at(-1)?.focus();
  fire.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
  modal.focusContained=fire.contains(document.activeElement);
  fsLetGoPending();closeFireside();
  return {tended,modal,sourceState:plan.state};
})()`);
check('Onboarding group participants remain available for truthful Group Memory ownership', onboardingGroupOwnership.tended && onboardingGroupOwnership.modal.groupChoice && onboardingGroupOwnership.modal.attendeeChoices === 2 && onboardingGroupOwnership.sourceState === 'completed', onboardingGroupOwnership);
check('Fireside review is reachable, contained, and uses accessible touch sizing', onboardingGroupOwnership.modal.inputHidden && onboardingGroupOwnership.modal.scrollable && onboardingGroupOwnership.modal.cardOverflow === 'visible' && onboardingGroupOwnership.modal.closeSize.every(size=>size>=44) && onboardingGroupOwnership.modal.backgroundInert && onboardingGroupOwnership.modal.focusContained, onboardingGroupOwnership.modal);

const staleContext = await evaluate(`(() => {
  const source={id:'smoke-stale-context',groupActivity:true,groupName:'Old group',peopleIds:[1,2],what:'Old group plan',when:'Today',planned:Date.now(),done:false,state:'confirmed'};
  PLANS.unshift(source);savePlans();
  rememberGroupPlan(source.id);
  closeFireside();
  openFireside('day');
  document.querySelector('#fsText').value='A generic reflection without a named person.';
  fsPrimary();
  const context=window.__hearthLastPending?.context;
  fsLetGoPending();closeFireside();
  return {personIds:context?.personIds||[],sourceType:context?.sourceType||null,oldState:source.state};
})()`);
check('Closing scoped Fireside clears ownership before the next generic reflection', staleContext.personIds.length === 0 && staleContext.sourceType === null && staleContext.oldState === 'completed', staleContext);

const groupMemoryFlow = await evaluate(`(async () => {
  const plan = {id:'smoke-group-reflection',groupActivity:true,groupName:'Sunday supper',personIds:[1,2],what:'Have supper',when:'Today',planned:Date.now(),done:false,state:'confirmed'};
  PLANS.unshift(plan); savePlans();
  const before = HearthMemories.all().length;
  completePlan(plan.id);
  const feedback = document.querySelector('#people .checkin-q, #peopleRest .checkin-q')?.textContent || '';
  const afterFeedback = HearthMemories.all().length;
  rememberGroupPlan(plan.id);
  document.querySelector('#fsText').value = 'We stayed at the table talking.';
  fsPrimary();
  const radios = [...document.querySelectorAll('input[name="fsDestination"]')];
  const initial = {checked:radios.some(input=>input.checked),disabled:document.querySelector('#fsKeepButton')?.disabled};
  document.querySelector('input[name="fsDestination"][value="group"]').click();
  const originalSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key,value){if(key==='fireside_memories_v1') throw new Error('smoke write failure');return originalSet.call(this,key,value);};
  fsKeepPending();
  Storage.prototype.setItem = originalSet;
  const failure = {delta:HearthMemories.all().length-before,done:plan.done,status:document.querySelector('#fsConfirmStatus')?.textContent || ''};
  fsKeepPending();
  const group = HearthMemories.all().find(memory=>memory.idempotencyKey==='memory:plan:smoke-group-reflection');
  const afterSuccess = HearthMemories.all().length;
  fsKeepPending();
  renderTalesLibrary(); setTalesTab('groups');
  const groupCards = [...document.querySelectorAll('#talesCircleBooks .circle-book')].filter(card=>/We stayed at the table talking/.test(card.textContent||'')).length;
  return {
    feedback,afterFeedback:afterFeedback-before,initial,failure,
    successDelta:afterSuccess-before,scope:group?.scope,people:group?.personIds,private:group?.private,shared:group?.shared,
    sourceState:plan.state,sourceDone:plan.done,deduped:HearthMemories.all().length===afterSuccess,
    legacyCopies:PEOPLE.reduce((sum,p)=>sum+(p.memories||[]).length,0),groupCards,
  };
})()`);
check('Group feedback never auto-saves and uses the approved invitation', groupMemoryFlow.afterFeedback === 0 && /Anything from Sunday supper worth remembering/.test(groupMemoryFlow.feedback), groupMemoryFlow);
check('Group destination starts unselected and blocks Keep', !groupMemoryFlow.initial.checked && groupMemoryFlow.initial.disabled, groupMemoryFlow.initial);
check('Failed persistence keeps the source open and reports nothing saved', groupMemoryFlow.failure.delta === 0 && !groupMemoryFlow.failure.done && /Nothing was saved/.test(groupMemoryFlow.failure.status), groupMemoryFlow.failure);
check('Group Keep writes one private canonical record before reflecting the source', groupMemoryFlow.successDelta === 1 && groupMemoryFlow.scope === 'group' && groupMemoryFlow.people.length === 2 && groupMemoryFlow.private === true && groupMemoryFlow.shared === false && groupMemoryFlow.sourceState === 'reflected' && groupMemoryFlow.sourceDone === true && groupMemoryFlow.deduped && groupMemoryFlow.legacyCopies === 0 && groupMemoryFlow.groupCards === 1, groupMemoryFlow);

const sourceWriteFailure = await evaluate(`(() => {
  const plan={id:'smoke-source-write',groupActivity:true,groupName:'Source write supper',personIds:[1,2],what:'Share supper',when:'Today',planned:Date.now(),done:false,state:'confirmed'};
  PLANS.unshift(plan);savePlans();
  rememberGroupPlan(plan.id);
  document.querySelector('#fsText').value='A memory whose source state needs a verified write.';
  fsPrimary();document.querySelector('input[name="fsDestination"][value="group"]').click();
  const before=HearthMemories.all().length;
  const originalSet=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){if(key==='fireside_plans')throw new Error('source write failure');return originalSet.call(this,key,value);};
  fsKeepPending();
  Storage.prototype.setItem=originalSet;
  const failed={delta:HearthMemories.all().length-before,state:plan.state,done:plan.done,status:document.querySelector('#fsConfirmStatus')?.textContent||'',actions:[...document.querySelectorAll('#fsReflect .fs-confirm-actions button')].map(button=>button.textContent.trim())};
  fsKeepPending();
  const retried={delta:HearthMemories.all().length-before,state:plan.state,done:plan.done};
  closeFireside();
  return {failed,retried};
})()`);
check('A failed source-state write removes pre-save controls and retries without duplicating the Memory', sourceWriteFailure.failed.delta === 1 && !sourceWriteFailure.failed.done && /memory was saved.*still open/i.test(sourceWriteFailure.failed.status) && sourceWriteFailure.failed.actions.join('|') === 'Try finishing|Done for now' && sourceWriteFailure.retried.delta === 1 && sourceWriteFailure.retried.state === 'reflected' && sourceWriteFailure.retried.done, sourceWriteFailure);

const finishMove = await evaluate(`(async () => {
  const plan = PLANS.find(item => item.groupActivity && !item.done);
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
  memories: HearthMemories.all().length,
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

const nativeMirrorDeletion = await evaluate(`(async () => {
  const original=window.Capacitor;const removed=[];
  window.Capacitor={Plugins:{Preferences:{remove:async ({key})=>{removed.push(key);}}}};
  await hearthClearNativeMirrors(['fireside_people','fireside_memories_v1']);
  window.Capacitor=original;
  return removed;
})()`);
check('Native reset helper removes mirrored people and canonical Memories', nativeMirrorDeletion.includes('mirror_fireside_people') && nativeMirrorDeletion.includes('mirror_fireside_memories_v1'), nativeMirrorDeletion);

const failedNativeImportRollback = await evaluate(`(async () => {
  const originalCapacitor=window.Capacitor;
  const originalConfirm=window.confirm;
  const mirrors=new Map();
  const previousPeople=localStorage.getItem('fireside_people');
  localStorage.removeItem('hearth_onboarding_draft_v1');
  mirrors.set('mirror_fireside_people',previousPeople);
  let failImportedSnapshot=true;
  window.Capacitor={Plugins:{Preferences:{
    remove:async ({key})=>{mirrors.delete(key);},
    set:async ({key,value})=>{
      if(failImportedSnapshot&&key==='mirror_hearth_has_onboarded'){
        failImportedSnapshot=false;
        throw new Error('simulated native write failure');
      }
      mirrors.set(key,value);
    }
  }}};
  window.confirm=()=>true;
  const backup={_hearth_backup:1,exported:'2026-07-22T00:00:00.000Z',data:{
    fireside_people:'[]',
    hearth_onboarding_draft_v1:'{"step":99}',
    hearth_has_onboarded:'imported'
  }};
  const file=new File([JSON.stringify(backup)],'failed-hearth-backup.json',{type:'application/json'});
  hearthImportBackup({target:{files:[file],value:'failed-hearth-backup.json'}});
  await new Promise(resolve=>setTimeout(resolve,450));
  const result={
    localDraft:localStorage.getItem('hearth_onboarding_draft_v1'),
    nativeDraft:mirrors.get('mirror_hearth_onboarding_draft_v1')||null,
    localPeople:localStorage.getItem('fireside_people'),
    nativePeople:mirrors.get('mirror_fireside_people')||null,
    previousPeople
  };
  window.Capacitor=originalCapacitor;
  window.confirm=originalConfirm;
  return result;
})()`);
check('Failed replacement import rolls local and native mirrors back without resurrectable imported data', failedNativeImportRollback.localDraft===null && failedNativeImportRollback.nativeDraft===null && failedNativeImportRollback.localPeople===failedNativeImportRollback.previousPeople && failedNativeImportRollback.nativePeople===failedNativeImportRollback.previousPeople, failedNativeImportRollback);

const malformedBackupRejection = await evaluate(`(async () => {
  const originalConfirm=window.confirm;
  const previousPeople=localStorage.getItem('fireside_people');
  localStorage.setItem('fireside_events','malformed-backup-sentinel');
  let confirmations=0;
  window.confirm=()=>{confirmations+=1;return true;};
  const payloads=[
    {_hearth_backup:1,data:'x'},
    {_hearth_backup:1,data:[]},
    {_hearth_backup:1,data:{}},
    {_hearth_backup:1,data:{unknown_key:'x'}},
    {_hearth_backup:1,data:{fireside_people:'{}'}}
  ];
  for(let i=0;i<payloads.length;i+=1){
    const file=new File([JSON.stringify(payloads[i])],'malformed-'+i+'.json',{type:'application/json'});
    hearthImportBackup({target:{files:[file],value:'malformed-'+i+'.json'}});
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  const result={
    confirmations,
    peopleUnchanged:localStorage.getItem('fireside_people')===previousPeople,
    sentinel:localStorage.getItem('fireside_events')
  };
  window.confirm=originalConfirm;
  return result;
})()`);
check('Malformed, empty, and unknown-only backup payloads are rejected before replacement', malformedBackupRejection.confirmations===0 && malformedBackupRejection.peopleUnchanged && malformedBackupRejection.sentinel==='malformed-backup-sentinel', malformedBackupRejection);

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
