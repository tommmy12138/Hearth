import fs from 'node:fs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_SCREENSHOT || '/private/tmp/hearth-demo-smoke.png';
const viewportWidth = Number(process.env.HEARTH_WIDTH || 390);
const viewportHeight = Number(process.env.HEARTH_HEIGHT || 844);

import { acquireBrowserLock } from './support/browser-lock.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* One browser suite at a time. Both files here drive the same Chrome and the same
   `file://` origin, so they share one localStorage however many tabs they open. */
const releaseBrowserLock = await acquireBrowserLock('browser-smoke');

/* A tab of this file's own.

   `tests/browser-navigation.mjs` drives the same browser and `npm test` runs the two in
   parallel. This file clears storage and reloads to prove the first meeting; that one seeds
   a returning Hearth and reloads into it. Sharing a page means each reload lands under the
   other's feet, and whichever loses reports a failure that has nothing to do with the code.
   Falling back to an existing page keeps this working against a browser that will not open
   one, which is how it always behaved. */
let ownTab = null;
try {
  const made = await fetch(`${chromeEndpoint}/json/new?about:blank`, { method: 'PUT' }).then(r => r.ok ? r.json() : null);
  if (made && made.webSocketDebuggerUrl) ownTab = made;
} catch (e) { /* fall through to whatever page is already open */ }
const tab = ownTab || (await fetch(`${chromeEndpoint}/json/list`).then(response => response.json()))
  .find(candidate => candidate.type === 'page');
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

// Hearth waits for a person rather than a timer, so the drive helpers wait for it too.
const waitFor = async (expression, timeoutMs = 30000) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await evaluate(expression)) return true;
    await sleep(250);
  }
  return false;
};
/* A reload is finished when the app has finished booting, which is not a fixed number of
   milliseconds. It was one — a bare `sleep` — and on a loaded machine that is sometimes not
   enough: the checks that follow then read an empty screen and report a failure about the
   stopwatch rather than about Hearth.

   `go('home')` is the last line of the boot sequence and the only thing that puts
   `aria-current` on a destination — the static markup has the class but not the attribute —
   so its appearance means the boot ran to the end, `renderPeople()` included. */
const appReady = () => waitFor(`Boolean(window.go) && Boolean(document.querySelector('.navitem[aria-current="page"]'))`, 15000);

await evaluate(`localStorage.clear(); location.reload(); true`);
await appReady();
await sleep(900);
/* ── The first meeting ────────────────────────────────────────────────────
   Onboarding no longer asks for a person, so the two people the rest of this file needs are
   added afterwards through My Folks — which is the only place a person is added now, and
   therefore the more honest thing for the downstream checks to be standing on. */

const meetingReady = () => waitFor(`Boolean(window.HearthOnboardingMeeting?.isAwaiting?.()) || !document.querySelector('#hearthMeeting.show')`);
const answer = async text => {
  await evaluate(`(() => {
    const field = document.getElementById('hearthMeetingInput');
    field.value = ${JSON.stringify(text)};
    field.dispatchEvent(new Event('input', {bubbles:true}));
    document.getElementById('hearthMeetingSend').click();
    return true;
  })()`);
  return meetingReady();
};
const meetingLines = () => evaluate(`[...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent)`);

const onboarding = await evaluate(`(() => {
  const shell = document.querySelector('#hearthOnboarding');
  return {
    exists: Boolean(shell),
    visible: Boolean(shell && shell.classList.contains('show')),
    title: document.querySelector('.ob-title')?.textContent || '',
    body: document.querySelector('.ob-lede')?.textContent || '',
    action: document.querySelector('.ob-btn.primary')?.textContent || '',
    /* Nothing on the opening screen names a feature, a permission, or an AI. */
    controls: document.querySelectorAll('#hearthOnboardingCard button').length,
    fields: document.querySelectorAll('#hearthOnboardingCard input, #hearthOnboardingCard textarea').length,
    focused: document.activeElement?.id || '',
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`);
check('Fresh install opens on the promise, and nothing else', onboarding.exists && onboarding.visible
  && onboarding.title === 'Live more fully'
  && onboarding.body === 'Be present for the people, moments, and possibilities that make life yours.'
  && onboarding.action === 'Begin' && onboarding.controls === 1 && onboarding.fields === 0
  && onboarding.focused === 'obHeading', onboarding);
check('Fresh install has no horizontal overflow', onboarding.overflow === 0, onboarding);

/* The rule the whole first meeting is built on: a screen with a field on it does not open the
   keyboard. Focus lands on the heading, which is a heading, so nothing rises. */
const nameStep = await evaluate(`(async () => {
  document.querySelector('[data-ob-action="begin"]').click();
  await new Promise(resolve => setTimeout(resolve, 1400));
  return {
    kicker: document.querySelector('.ob-kicker')?.textContent || '',
    title: document.querySelector('.ob-title')?.textContent || '',
    field: Boolean(document.getElementById('obUserName')),
    focused: document.activeElement?.id || '',
    focusedIsField: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
  };
})()`);
check('Hearth asks for a name before anything else', nameStep.kicker === 'Before we meet—' && nameStep.title === 'What should I call you?' && nameStep.field, nameStep);
check('The name field does not take focus, so no keyboard appears', nameStep.focusedIsField === false && nameStep.focused === 'obHeading', nameStep);

const named = await evaluate(`(async () => {
  const field = document.getElementById('obUserName');
  field.focus();
  const focusedOnTap = document.activeElement === field;
  field.value = 'Tommy';
  field.dispatchEvent(new Event('input', {bubbles:true}));
  document.querySelector('[data-ob-action="keepName"]').click();
  await new Promise(resolve => setTimeout(resolve, 1200));
  const acknowledgement = {
    title: document.querySelector('.ob-title')?.textContent || '',
    fields: document.querySelectorAll('#hearthOnboardingCard input, #hearthOnboardingCard textarea').length,
    buttons: document.querySelectorAll('#hearthOnboardingCard button').length,
    keyboardGone: !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
  };
  await new Promise(resolve => setTimeout(resolve, 4600));
  return {
    focusedOnTap,
    acknowledgement,
    stored: window.HearthSelf.getName(),
    styleTitle: document.querySelector('.ob-title')?.textContent || '',
    styles: [...document.querySelectorAll('[data-ob-style]')].map(button => button.querySelector('.ob-choice-title')?.textContent),
    defaulted: document.querySelector('[data-ob-style].sel')?.getAttribute('data-ob-style'),
  };
})()`);
check('Tapping the field is what focuses it', named.focusedOnTap, named);
check('The name is acknowledged on its own, with nothing to answer', named.acknowledgement.title === 'Tommy. Nice to meet you.'
  && named.acknowledgement.fields === 0 && named.acknowledgement.buttons === 0 && named.acknowledgement.keyboardGone, named.acknowledgement);
check('The name is kept in one place, and the style step opens on Natural', named.stored === 'Tommy'
  && named.styleTitle === 'How should I be with you?'
  && named.styles.join('|') === 'Gentle|Natural|Direct' && named.defaulted === 'natural', named);

/* Interrupted and relaunched. What the user has already answered is not asked again — the
   phase is derived from durable flags rather than from a remembered screen. */
await evaluate(`location.reload(); true`);
await appReady();
await sleep(1200);
const resumedIntro = await evaluate(`(() => ({
  visible: Boolean(document.querySelector('#hearthOnboarding.show')),
  title: document.querySelector('.ob-title')?.textContent || '',
  name: window.HearthSelf.getName(),
  phase: window.HearthOnboardingState.phase(),
}))()`);
check('An interrupted first meeting resumes where it was', resumedIntro.visible && resumedIntro.phase === 'style'
  && resumedIntro.title === 'How should I be with you?' && resumedIntro.name === 'Tommy', resumedIntro);

const customStyle = await evaluate(`(async () => {
  document.querySelector('[data-ob-action="customStyle"]').click();
  await new Promise(resolve => setTimeout(resolve, 1400));
  const opened = {
    title: document.querySelector('.ob-title')?.textContent || '',
    field: Boolean(document.getElementById('obCustomStyle')),
    focusedIsField: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
  };
  document.querySelector('[data-ob-action="backToStyle"]').click();
  await new Promise(resolve => setTimeout(resolve, 1400));
  document.querySelector('[data-ob-style="gentle"]').click();
  document.querySelector('[data-ob-action="keepStyle"]').click();
  await new Promise(resolve => setTimeout(resolve, 1400));
  return {
    opened,
    style: window.HearthPersona.getStyle(),
    voiceKicker: document.querySelector('.ob-kicker')?.textContent || '',
    voiceTitle: document.querySelector('.ob-title')?.textContent || '',
    voices: [...document.querySelectorAll('[data-ob-voice]')].map(button => button.querySelector('.ob-choice-title')?.textContent),
    /* "This one." refers to a choice, so it is not offered before there is one. */
    actionHidden: document.querySelector('[data-ob-action="activate"]')?.hidden,
  };
})()`);
check('The custom style field does not take focus either', customStyle.opened.title === 'How would you like me to be?'
  && customStyle.opened.field && customStyle.opened.focusedIsField === false, customStyle.opened);
check('A chosen style is stored as an instruction, not only a label', customStyle.style.id === 'gentle'
  && /warm/i.test(customStyle.style.instruction), customStyle.style);
check('Two voices are offered, and no provider name is shown', customStyle.voiceTitle === 'How should I sound?'
  && customStyle.voiceKicker === 'One last thing before we really meet.'
  && customStyle.voices.join('|') === 'Warm|Clear', customStyle);
check('“This one.” appears only once a voice has been chosen', customStyle.actionHidden === true, customStyle);

const voiceChosen = await evaluate(`(async () => {
  const spoken = [];
  window.HearthVoice.stop();
  /* Watched at the point where the device's own voice would actually be made. Hearth's voice is
     its natural voice or nothing (2026-09-28): with none set up yet, choosing plays nothing, and
     the device must never read the sample in its place. */
  window.speechSynthesis.speak = utterance => spoken.push({text: utterance.text, pitch: utterance.pitch, rate: utterance.rate});
  document.querySelector('[data-ob-voice="clear"]').click();
  await new Promise(resolve => setTimeout(resolve, 500));
  const afterFirst = { selected: document.querySelector('[data-ob-voice].sel')?.getAttribute('data-ob-voice'), action: document.querySelector('[data-ob-action="activate"]')?.textContent };
  document.querySelector('[data-ob-voice="warm"]').click();
  await new Promise(resolve => setTimeout(resolve, 500));
  return {
    spoken,
    afterFirst,
    selected: document.querySelector('[data-ob-voice].sel')?.getAttribute('data-ob-voice'),
    note: document.querySelector('#hearthOnboardingCard .ob-footnote')?.textContent || '',
    playLabels: document.querySelectorAll('#hearthOnboardingCard .ob-voice-play').length,
    realtimeId: window.HearthVoice.realtimeVoiceIdFor('warm'),
    exposesProviderNames: /cedar|marin|alloy|openai/i.test(document.getElementById('hearthOnboardingCard').textContent),
  };
})()`);
check('Choosing a voice never has the device read the sample in Hearth’s place, offers no play control it cannot honour, and says when it will be heard',
  voiceChosen.spoken.length === 0 && voiceChosen.playLabels === 0
  && voiceChosen.note === 'Pick whichever feels more like you — I’ll remember it, and use it whenever I speak.', voiceChosen);
check('Switching voices moves the selection and reveals the one action', voiceChosen.afterFirst.selected === 'clear'
  && voiceChosen.afterFirst.action.trim() === 'This one.' && voiceChosen.selected === 'warm', voiceChosen);
check('The provider’s own voice names stay out of the interface', voiceChosen.realtimeId === 'cedar' && !voiceChosen.exposesProviderNames, voiceChosen);

/* The boundary. Everything before this configured Hearth; everything after it is Hearth. */
const embersBefore = await evaluate(`document.querySelectorAll('.tending-ember').length`);
await evaluate(`document.querySelector('[data-ob-action="activate"]').click(); true`);
await sleep(2400);
const activation = await evaluate(`(() => ({
  shellGone: !document.querySelector('#hearthOnboarding.show'),
  meeting: Boolean(document.querySelector('#hearthMeeting.show')),
  ambientAwake: Boolean(document.getElementById('hearthAmbient')?.classList.contains('awake')),
  /* The embers are the ones Tending and the affirmation already use, rising out of the one
     ember field, not a second particle system stood up for onboarding. */
  emberField: document.querySelectorAll('.tending-ember-field').length,
  embers: document.querySelectorAll('#tendingEmberField .tending-ember').length,
  canvases: document.querySelectorAll('#hearthMeeting canvas, #hearthMeeting svg:not(.spark-svg)').length,
  /* The meeting is inside the phone so the firelight, which sits behind every in-flow child
     of it, is what shows through. */
  insidePhone: Boolean(document.querySelector('.phone > #hearthMeeting')),
  voiceStored: window.HearthPersona.getVoiceId(),
  focusedIsField: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
  springs: [...document.querySelectorAll('#hearthMeeting *, #hearthOnboardingCard')]
    .map(element => getComputedStyle(element).transitionTimingFunction + ' ' + getComputedStyle(element).animationTimingFunction)
    .filter(value => /cubic-bezier\\(\\s*[\\d.]+\\s*,\\s*-/.test(value) || /\\bbounce\\b|\\bspring\\b/.test(value)).length,
}))()`);
check('“This one.” ends onboarding and raises the hearth that was already there', activation.shellGone && activation.meeting
  && activation.ambientAwake && activation.insidePhone && activation.emberField === 1 && activation.voiceStored === 'warm', activation);
check('The sparks rising are the existing ones, with no second animation system', activation.embers > 0 && activation.canvases === 0, activation);
check('Nothing in the transition overshoots or springs', activation.springs === 0, activation);
check('Arriving in the meeting does not summon the keyboard', activation.focusedIsField === false, activation);

await meetingReady();
const greeting = await evaluate(`(() => ({
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  composerVisible: Boolean(document.getElementById('hearthMeetingInput')),
  focusedIsField: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
}))()`);
check('Hearth speaks first, by name, and tells the founder’s name without explaining it', greeting.lines[0] === 'Hey, Tommy.'
  && /The founder calls me Andie/.test(greeting.lines[1] || '')
  && /this Hearth is yours/.test(greeting.lines[1] || ''), greeting.lines);
check('The composer is there without the keyboard', greeting.composerVisible && greeting.focusedIsField === false, greeting);

/* Naming by text. Voice and text are the same conversation; only the device's speech engine
   differs, and there is none to drive from here. */
await answer('I’ll call you Andie');
const namingByText = await evaluate(`(() => ({
  hearthName: window.HearthPersona.getName(),
  named: window.HearthPersona.isNamed(),
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  echoed: [...document.querySelectorAll('.meeting-line.from-user')].map(line => line.textContent),
}))()`);
check('A Hearth named in conversation keeps that name', namingByText.hearthName === 'Andie' && namingByText.named
  && namingByText.lines.includes('Andie, then.') && namingByText.echoed.includes('I’ll call you Andie'), namingByText);
check('Naming leads straight into the first real question', namingByText.lines.includes('Alright. Tell me about you.'), namingByText.lines);

/* Relaunched after the hearth has come up. The configuring screens are behind the user and
   are not shown again. */
await evaluate(`location.reload(); true`);
await appReady();
await sleep(1400);
await meetingReady();
const resumedMeeting = await evaluate(`(() => ({
  shell: Boolean(document.querySelector('#hearthOnboarding.show')),
  meeting: Boolean(document.querySelector('#hearthMeeting.show')),
  phase: window.HearthOnboardingState.phase(),
  ambient: Boolean(document.getElementById('hearthAmbient')?.classList.contains('awake')),
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  focusedIsField: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''),
}))()`);
check('Relaunching after activation returns to the hearth, not to the voice screen', !resumedMeeting.shell && resumedMeeting.meeting
  && resumedMeeting.phase === 'meeting' && resumedMeeting.ambient, resumedMeeting);
check('A resumed meeting does not greet or ask for a name again', !resumedMeeting.lines.some(line => /Hey, Tommy|call me/.test(line))
  && resumedMeeting.lines[0] === 'Alright. Tell me about you.' && resumedMeeting.focusedIsField === false, resumedMeeting.lines);

/* Telling Hearth about a life, entirely by typing. What is said is kept as it was said, and
   nothing is asked twice. */
await answer('I’m at BYU studying strategy, and I’m building a startup right now.');
const firstAnswer = await evaluate(`(() => ({
  notes: window.HearthSelf.notes().map(note => note.text),
  source: window.HearthSelf.notes()[0]?.source,
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
}))()`);
check('What the user says about themselves is kept, in their own words', firstAnswer.notes.length === 1
  && /BYU studying strategy/.test(firstAnswer.notes[0]) && firstAnswer.source === 'first_meeting', firstAnswer);
/* Hearth says what it did — kept the sentence — and nothing about having understood it. */
check('Hearth claims only what it actually did with it', firstAnswer.lines.includes('Thank you. I’ll hold on to that.'), firstAnswer.lines);
check('Hearth does not ask about something already answered', !firstAnswer.lines.some(line => /biggest part of your life/.test(line))
  && firstAnswer.lines.some(line => /make up your world|working toward/.test(line)), firstAnswer.lines);

await answer('My family means a lot to me — my parents and my sister especially.');
const enough = await evaluate(`(async () => {
  /* The unobtrusive way out of the questions, at any point. */
  const chip = [...document.querySelectorAll('.meeting-answer')].find(button => /enough for now/.test(button.textContent));
  const present = Boolean(chip);
  chip?.click();
  return {present};
})()`);
await meetingReady();
const releasedPressure = await evaluate(`(() => ({
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  sufficient: window.HearthOnboardingState.is('initialProfileSufficient'),
  notes: window.HearthSelf.notes().length,
}))()`);
check('“That’s enough for now” is always available and always answered', enough.present
  && releasedPressure.lines.includes('That’s plenty for now.')
  && releasedPressure.lines.includes('You don’t need to tell me your whole life today. I’ll get to know you as we go.')
  && releasedPressure.sufficient && releasedPressure.notes === 2, releasedPressure);

/* Permissions, in conversation, after the value has been shown — and never a wall of them
   before Hearth has been experienced. */
const permission = await evaluate(`(() => ({
  offered: window.HearthOnboardingState.snapshot().permissionsOffered,
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  chips: [...document.querySelectorAll('.meeting-answer')].map(button => button.textContent.trim()),
  nativeSheets: document.querySelectorAll('.sheet.show, .reach-prompt.show').length,
}))()`);
check('The first permission is offered as a sentence with a way to decline', permission.chips.length === 2
  && /Let Hearth remind me/.test(permission.chips[0]) && /Not now/.test(permission.chips[1])
  && permission.lines.some(line => /bring it back to you at the right moment/.test(line))
  && permission.nativeSheets === 0, permission);

await evaluate(`[...document.querySelectorAll('.meeting-answer')].pop().click(); true`);
await meetingReady();
const secondPermission = await evaluate(`(() => ({
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  chips: [...document.querySelectorAll('.meeting-answer')].map(button => button.textContent.trim()),
  /* "Your weeks sound full" is said only to somebody who said something of the sort. This
     user did not. */
  claimsUnsaid: [...document.querySelectorAll('.meeting-line.from-hearth')].some(line => /weeks sound full/.test(line.textContent)),
}))()`);
check('Declining is answered warmly and moves on to the next offer', secondPermission.lines.some(line => /You can turn it on whenever/.test(line))
  && /Connect my calendar/.test(secondPermission.chips[0] || ''), secondPermission);
check('Hearth never reports back words the user did not say', !secondPermission.claimsUnsaid, secondPermission);

await evaluate(`[...document.querySelectorAll('.meeting-answer')].pop().click(); true`);
await meetingReady();
const closing = await evaluate(`(() => ({
  lines: [...document.querySelectorAll('.meeting-line.from-hearth')].map(line => line.textContent),
  chips: [...document.querySelectorAll('.meeting-answer')].map(button => button.textContent.trim()),
  completed: window.HearthOnboardingState.is('onboardingCompleted'),
}))()`);
check('Onboarding is not blocked by a declined permission', closing.lines.some(line => /just talk to me when something happens/.test(line))
  && closing.lines.includes('So — what’s on your mind right now?') && !closing.completed, closing);

await answer('Honestly, just trying to keep up with everything.');
await sleep(2600);
const finished = await evaluate(`(() => ({
  meeting: Boolean(document.querySelector('#hearthMeeting.show')),
  onboardingClass: document.body.classList.contains('onboarding-active'),
  ambient: Boolean(document.getElementById('hearthAmbient')?.classList.contains('awake')),
  onboarded: localStorage.getItem('hearth_has_onboarded'),
  completed: window.HearthOnboardingState.is('onboardingCompleted'),
  notes: window.HearthSelf.notes().length,
  screen: [...document.querySelectorAll('.screen')].filter(element => element.style.display !== 'none').map(element => element.id),
  /* No badge, no "you're all set" — the app is simply there. */
  celebration: document.querySelectorAll('.glow-moment').length,
  /* Free onboarding usage is real and internal. Nothing was spent, because no model was
     configured in this build, and no counter was ever shown. */
  allowance: window.HearthUsageAllowance.status(),
  usageInUI: /token|credit|quota|usage/i.test(document.body.textContent),
}))()`);
check('The meeting ends by the app simply being there', !finished.meeting && !finished.onboardingClass
  && !finished.ambient && finished.screen.join(',') === 'screen-home' && finished.celebration === 0, finished);
check('Onboarding is recorded as finished in one place the whole app reads', finished.onboarded === 'true'
  && finished.completed && finished.notes === 3, finished);
check('Free first-meeting usage is granted internally and never shown', finished.allowance.granted > 0
  && finished.allowance.used === 0 && !finished.usageInUI, finished.allowance);

await evaluate(`location.reload(); true`);
await appReady();
await sleep(1100);
const returning = await evaluate(`(() => ({
  shell: Boolean(document.querySelector('#hearthOnboarding.show')),
  meeting: Boolean(document.querySelector('#hearthMeeting.show')),
  name: window.HearthSelf.getName(),
  hearthName: window.HearthPersona.getName(),
  screen: [...document.querySelectorAll('.screen')].filter(element => element.style.display !== 'none').map(element => element.id),
}))()`);
check('A returning user is never met by onboarding again', !returning.shell && !returning.meeting
  && returning.name === 'Tommy' && returning.hearthName === 'Andie' && returning.screen.length === 1, returning);

/* Somebody who finished the old onboarding, before any of this existed. The legacy key is the
   one the whole app has always read, and it still decides. */
await evaluate(`(() => {
  const people = localStorage.getItem('fireside_people');
  localStorage.clear();
  if (people) localStorage.setItem('fireside_people', people);
  localStorage.setItem('hearth_has_onboarded', 'true');
  return true;
})()`);
await evaluate(`location.reload(); true`);
await appReady();
await sleep(1100);
const legacy = await evaluate(`(() => ({
  shell: Boolean(document.querySelector('#hearthOnboarding.show')),
  meeting: Boolean(document.querySelector('#hearthMeeting.show')),
  phase: window.HearthOnboardingState.phase(),
}))()`);
check('An existing user with no first-meeting record is not onboarded again', !legacy.shell && !legacy.meeting && legacy.phase === 'done', legacy);

/* The Hearth this test needs from here: two people, added the way people are added now, and
   the adjacent state that must survive it. */
await evaluate(`localStorage.setItem('fireside_commitments', JSON.stringify([{id:'c-smoke',personId:99,personName:'Prior',text:'kept',status:'open',made:Date.now()}])); localStorage.removeItem('fireside_people'); location.reload(); true`);
await appReady();
await sleep(1100);
const addedPeople = await evaluate(`(async () => {
  const add = async name => {
    go('circle');
    openAddPerson({name});
    await new Promise(resolve => requestAnimationFrame(resolve));
    const focusedIsField = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
    saveAddPerson();
    await new Promise(resolve => requestAnimationFrame(resolve));
    return focusedIsField;
  };
  const firstAutofocus = await add('Draft Person');
  const secondAutofocus = await add('Second Person');
  const stored = JSON.parse(localStorage.getItem('fireside_people') || '[]');
  return {
    firstAutofocus, secondAutofocus,
    count: stored.length,
    newest: stored[0]?.name,
    firstPersonId: stored.find(person => person.name === 'Draft Person')?.id,
  };
})()`);
check('People are added through My Folks, without the keyboard rising on its own', addedPeople.count === 2
  && addedPeople.newest === 'Second Person' && !addedPeople.firstAutofocus && !addedPeople.secondAutofocus, addedPeople);

/* Something Hearth was told once, arriving in Tending on its own.

   Seeded as canonical life context rather than as a plan or a reminder, because that is the
   whole claim being tested: nothing was scheduled when the fact was learned, and Tending is
   reading a projection over what Hearth already knew. The date is ten days out, inside the
   relevance window, so the same record would have surfaced nothing a month ago. */
const noticed = await evaluate(`(async () => {
  const personId = String(JSON.parse(localStorage.getItem('fireside_people')||'[]').find(p => p.name === 'Draft Person')?.id);
  const soon = new Date(Date.now() + 10 * 86400000);
  const dateOnly = soon.getFullYear() + '-' + String(soon.getMonth()+1).padStart(2,'0') + '-' + String(soon.getDate()).padStart(2,'0');
  const written = HearthLifeContext.record({
    kind: 'life_event', personIds: [personId], text: 'Moving to Seattle',
    occurredOn: dateOnly, confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  go('home');
  renderPeople();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const rows = () => [...document.querySelectorAll('[data-opportunity-id]')];
  const firstPass = rows().map(row => row.dataset.opportunityId);

  // Rendering again must not accumulate. The identity is derived, so this is one row forever.
  renderPeople();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const secondPass = rows().map(row => row.dataset.opportunityId);

  const line = rows()[0]?.querySelector('.tc-line')?.textContent || '';
  const label = rows()[0]?.querySelector('.tc-label')?.textContent || '';
  /* Since Phase 18 "Coming up" is the heading of the section the row sits in, and the row's
     own label is only when — "Next week" — rather than saying "Coming up" a second time. */
  const heading = document.querySelector('#screen-home .section-row');
  const underComingUp = !!rows()[0]?.closest('#peopleRest') && heading?.style.display !== 'none' && /Coming up/i.test(heading?.innerText || '');

  /* Tending is the loudest it may get. The notification queue is built from the same live
     state and must not have grown an entry for any of this. */
  const queue = typeof buildGentleNotificationQueue === 'function' ? buildGentleNotificationQueue() : [];
  const queueMentionsIt = JSON.stringify(queue).includes('Seattle')
    || queue.some(item => String(item.id||'').startsWith('opp-') || String(item.type||'') === 'opportunity');

  // Retiring the fact retires the row, with nothing to clean up.
  HearthLifeContext.supersede(written.note.id);
  renderPeople();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const afterSupersede = rows().length;

  return { personId, firstPass, secondPass, line, label, underComingUp, queueMentionsIt, afterSupersede, noteWritten: !!written.ok };
})()`);
check('A dated fact Hearth was told once reaches Tending on its own', noticed.noteWritten
  && noticed.firstPass.length === 1 && /Moving to Seattle/.test(noticed.line) && noticed.underComingUp && /Next week|This week/.test(noticed.label), noticed);
check('Rendering Tending again does not duplicate what Hearth noticed', noticed.secondPass.length === 1
  && noticed.secondPass[0] === noticed.firstPass[0], noticed);
check('Nothing Hearth noticed becomes a notification', !noticed.queueMentionsIt, noticed);
check('Retiring the fact retires what Hearth noticed', noticed.afterSupersede === 0, noticed);

const onboardingGroupCreate = await evaluate(`(async () => {
  const firstPersonId = JSON.parse(localStorage.getItem('fireside_people')||'[]').find(person => person.name === 'Draft Person')?.id;
  go('circle'); renderCircle();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const entry = document.getElementById('myFolksCreateGroup');
  entry.focus(); entry.click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const title = document.getElementById('hearthGroupEditorTitle');
  const boxes = [...document.querySelectorAll('#hearthGroupEditorPeople input[type="checkbox"]')];
  const initial = {title:title?.textContent||'',titleFocused:document.activeElement===title,count:boxes.length,selected:boxes.filter(box=>box.checked).length,disabled:document.getElementById('hearthGroupEditorSave')?.disabled===true,phoneInert:document.querySelector('.phone')?.inert===true};
  const name = document.getElementById('hearthGroupEditorName');
  name.value='Book club'; name.dispatchEvent(new Event('input',{bubbles:true}));
  /* A group needs only a name: people can be added now or later, one at a time. */
  const nameOnlyReady = !document.getElementById('hearthGroupEditorSave').disabled;
  boxes[0].click();
  boxes[1].click();
  const ready = !document.getElementById('hearthGroupEditorSave').disabled;
  const originalSafeSet = window.hearthSafeSet;
  window.hearthSafeSet = (key,value) => key==='hearth_groups_v1' ? false : originalSafeSet(key,value);
  document.getElementById('hearthGroupEditorSave').click();
  const failure = {open:document.getElementById('hearthGroupEditor').classList.contains('show'),status:document.getElementById('hearthGroupEditorStatus').textContent,preservedName:name.value,groups:window.HearthGroups.active().length};
  window.hearthSafeSet = originalSafeSet;
  document.getElementById('hearthGroupEditorSave').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const stored = JSON.parse(localStorage.getItem('hearth_groups_v1')||'{}');
  const group = window.HearthGroups.active()[0];
  return {
    firstPersonId, initial, nameOnlyReady, ready, failure,
    success:{card:document.querySelector('.hearth-group-card')?.textContent.replace(/\\s+/g,' ').trim()||'',version:stored.version,groups:stored.groups?.length||0,members:window.HearthGroups.activeMemberIds(group).length,categories:Object.keys(window.CATEGORIES||{}).length},
  };
})()`);
check('Group membership starts explicit and accessible, and a name is enough to begin', onboardingGroupCreate.initial.title==='Who belongs together?' && onboardingGroupCreate.initial.titleFocused && onboardingGroupCreate.initial.count===2 && onboardingGroupCreate.initial.selected===0 && onboardingGroupCreate.initial.disabled && onboardingGroupCreate.initial.phoneInert && onboardingGroupCreate.nameOnlyReady && onboardingGroupCreate.ready, onboardingGroupCreate);
check('A failed Group write changes nothing and preserves the editor draft', onboardingGroupCreate.failure.open && /Nothing was changed/.test(onboardingGroupCreate.failure.status) && onboardingGroupCreate.failure.preservedName==='Book club' && onboardingGroupCreate.failure.groups===0, onboardingGroupCreate.failure);
check('My Folks creates one durable Group without changing categories', onboardingGroupCreate.success.version===1 && onboardingGroupCreate.success.groups===1 && onboardingGroupCreate.success.members===2 && onboardingGroupCreate.success.categories===5 && /Book club/.test(onboardingGroupCreate.success.card), onboardingGroupCreate.success);

await evaluate(`location.reload(); true`);
await appReady();
await sleep(900);
const onboardingRealPeople = await evaluate(`(async () => {
  const stored = JSON.parse(localStorage.getItem('fireside_people') || '[]');
  const chosenId = stored.find(person => person.name === 'Draft Person')?.id;
  go('circle'); renderCircle();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const groupAfterReload = {cards:document.querySelectorAll('.hearth-group-card').length,groups:window.HearthGroups.active().length};
  /* Contact access indexes names so Hearth can recognise them; it adds nobody. Driven the way
     any surface reaches it, from You, which is where it now lives. */
  window.Capacitor={Plugins:{Contacts:{
    checkPermissions:async()=>({contacts:'prompt'}),
    requestPermissions:async()=>({contacts:'denied'}),
    getContacts:async()=>({contacts:[]})
  }}};
  hearthOpenContactsImport();
  await new Promise(resolve => requestAnimationFrame(resolve));
  await hearthGrantContactAccess();
  const deniedExit = {
    title: document.getElementById('contactsImportTitle')?.textContent||'',
    titleFocused: document.activeElement===document.getElementById('contactsImportTitle'),
    people: (window.PEOPLE||[]).length,
  };
  hearthCloseContactsImport();
  await new Promise(resolve => requestAnimationFrame(resolve));
  window.Capacitor={Plugins:{Contacts:{
    checkPermissions:async()=>({contacts:'prompt'}),
    requestPermissions:async()=>({contacts:'granted'}),
    getContacts:async()=>({contacts:[{contactId:'onboarding-import-1',name:{display:'Imported Person'},phones:[],emails:[]}]})
  }}};
  const peopleBeforeAccess=(window.PEOPLE||[]).length;
  hearthOpenContactsImport();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const overlayLayer=Number(getComputedStyle(document.getElementById('contactsImportOverlay')).zIndex)||0;
  const sheetLayer=Number(getComputedStyle(document.getElementById('contactsImportSheet')).zIndex)||0;
  const importPresentation={
    title:document.getElementById('contactsImportTitle')?.textContent||'',
    phoneInert:document.querySelector('.phone')?.inert===true,
    stacked:sheetLayer>overlayLayer,
  };
  await hearthGrantContactAccess();
  hearthCloseContactsImport();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const importResult={
    closed:!document.getElementById('contactsImportSheet')?.classList.contains('show'),
    importedCount:(window.PEOPLE||[]).filter(person=>person.contactId==='onboarding-import-1').length,
    peopleUnchanged:(window.PEOPLE||[]).length===peopleBeforeAccess,
    recognisable:window.HearthIdentity.registry.search('Imported Person').status,
  };
  /* A group card opens on the people in it; Edit is where people are chosen. */
  document.querySelector('.hearth-group-card').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const groupView={
    mode:document.getElementById('hearthGroupEditor').dataset.mode,
    title:document.getElementById('hearthGroupEditorTitle').textContent,
    members:[...document.querySelectorAll('#hearthGroupViewMembers .hearth-group-view-person-name')].map(element=>element.textContent),
    editorHidden:document.querySelector('#hearthGroupEditor .hearth-group-name-field').hidden===true
  };
  document.getElementById('hearthGroupViewEdit').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const onboardingGroupCandidates=[...document.querySelectorAll('#hearthGroupEditorPeople .hearth-group-member-choice span')].map(element=>element.textContent);
  closeHearthGroupEditor();
  await new Promise(resolve => requestAnimationFrame(resolve));
  /* The guided first Gathering is still real and still first-run; onboarding simply no longer
     triggers it, so the test starts it the way the only remaining caller would. */
  window.hearthFirstGathering.begin(chosenId);
  go('home'); openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 600));
  const promisedPerson=(window.PEOPLE||[]).find(person=>String(person.id)===String(chosenId))||null;
  const firstGatheringPerson={
    seededAsKept:[...(window.HE_SWIPE_KEPT||[])].map(String).includes(String(chosenId)),
    triagePersonId:document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId||null,
    promisedName:promisedPerson?promisedPerson.name:null,
  };
  closeHearthEvening(); go('circle'); renderCircle();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const groupCard=document.querySelector('.hearth-group-card');
  const myFolksBefore={card:groupCard?.textContent.replace(/\\s+/g,' ').trim()||'',actions:[...document.querySelectorAll('#screen-circle .circle-action .ca-label')].map(element=>element.textContent)};
  groupCard.click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  document.getElementById('hearthGroupViewEdit').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const myFolksCandidates=document.querySelectorAll('#hearthGroupEditorPeople input[type="checkbox"]').length;
  const groupName=document.getElementById('hearthGroupEditorName');
  groupName.value='Sunday book club'; groupName.dispatchEvent(new Event('input',{bubbles:true}));
  document.getElementById('hearthGroupEditorSave').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  /* Saving an edit returns to the group it was opened on, showing what it holds now; Back
     leaves the sheet and lands on the card. */
  const savedView={mode:document.getElementById('hearthGroupEditor').dataset.mode,title:document.getElementById('hearthGroupEditorTitle').textContent,open:document.getElementById('hearthGroupEditor').classList.contains('show')};
  document.getElementById('hearthGroupEditorBack').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  await new Promise(resolve => requestAnimationFrame(resolve));
  const myFolksAfter={card:document.querySelector('.hearth-group-card')?.textContent.replace(/\\s+/g,' ').trim()||'',stored:window.HearthGroups.active()[0]?.name||'',savedView,editorClosed:!document.getElementById('hearthGroupEditor').classList.contains('show'),focusedCard:document.activeElement===document.querySelector('.hearth-group-card')};
  document.querySelector('.hearth-group-card').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const deleteHiddenWhileViewing=document.getElementById('hearthGroupEditorArchive').hidden===true;
  document.getElementById('hearthGroupViewEdit').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const archiveVisible=deleteHiddenWhileViewing&&document.getElementById('hearthGroupEditorArchive').hidden===false;
  /* Deleting asks once, in place; Never mind puts the actions back and deletes nothing. */
  document.getElementById('hearthGroupEditorArchive').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const asked={shown:document.getElementById('hearthGroupDeleteConfirm').hidden===false,question:document.getElementById('hearthGroupDeleteQuestion').textContent,actionsHidden:document.querySelector('#hearthGroupEditor .hearth-group-editor-actions').hidden===true};
  document.getElementById('hearthGroupDeleteNo').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const keptOnNeverMind=window.HearthGroups.active().length===1&&document.getElementById('hearthGroupDeleteConfirm').hidden===true;
  document.getElementById('hearthGroupEditorArchive').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  document.getElementById('hearthGroupDeleteYes').click();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const myFolksArchive={visible:archiveVisible,asked,keptOnNeverMind,active:window.HearthGroups.active().length,records:window.HearthGroups.all().length,peopleKept:(window.PEOPLE||[]).filter(person=>!person.archived).length,cardGone:!document.querySelector('.hearth-group-card')};
  go('home'); openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 400));
  return {
    storedPeople: stored.length,
    storedName: stored[0] && stored[0].name,
    commitmentsKept: JSON.parse(localStorage.getItem('fireside_commitments') || '[]').length,
    onboarded: localStorage.getItem('hearth_has_onboarded'),
    firstGathering: localStorage.getItem('hearth_first_gathering_v1'),
    stage: document.querySelector('#talesEvening')?.dataset.stage || '',
    groupAfterReload, groupView, onboardingGroupCandidates, myFolksBefore, myFolksCandidates, myFolksAfter, myFolksArchive,
    importPresentation, deniedExit, importResult, chosenId, firstGatheringPerson,
  };
})()`);
check('People added in My Folks are stored immediately', onboardingRealPeople.storedPeople === 2 && onboardingRealPeople.storedName === 'Second Person', onboardingRealPeople);
check('A saved Group survives relaunch without duplication', onboardingRealPeople.groupAfterReload.cards===1 && onboardingRealPeople.groupAfterReload.groups===1, onboardingRealPeople.groupAfterReload);
check('The contact-access sheet presents above the app and inerts it', onboardingRealPeople.importPresentation.title === 'Let Hearth recognise your contacts?' && onboardingRealPeople.importPresentation.phoneInert && onboardingRealPeople.importPresentation.stacked, onboardingRealPeople.importPresentation);
check('Denied Contacts access names itself and adds nobody', onboardingRealPeople.deniedExit.title === 'Hearth doesn’t have access to Contacts' && onboardingRealPeople.deniedExit.titleFocused && onboardingRealPeople.deniedExit.people===2, onboardingRealPeople.deniedExit);
check('Granting contact access adds nobody and only makes a name recognisable', onboardingRealPeople.importResult.closed && onboardingRealPeople.importResult.importedCount===0 && onboardingRealPeople.importResult.peopleUnchanged && onboardingRealPeople.importResult.recognisable==='resolved', onboardingRealPeople.importResult);
check('Opening a group shows the people in it before anything can be edited', onboardingRealPeople.groupView.mode==='view' && onboardingRealPeople.groupView.title==='Book club' && onboardingRealPeople.groupView.members.length===2 && onboardingRealPeople.groupView.editorHidden, onboardingRealPeople.groupView);
check('Contacts Hearth may recognise are not offered as Group members', onboardingRealPeople.onboardingGroupCandidates.length===2 && !onboardingRealPeople.onboardingGroupCandidates.includes('Imported Person'), onboardingRealPeople.onboardingGroupCandidates);
check('My Folks offers Groups only, with the confusable category action gone', /Book club/.test(onboardingRealPeople.myFolksBefore.card) && !onboardingRealPeople.myFolksBefore.actions.includes('Add a category') && onboardingRealPeople.myFolksBefore.actions.includes('Create group') && onboardingRealPeople.myFolksCandidates===2 && onboardingRealPeople.myFolksAfter.savedView.open && onboardingRealPeople.myFolksAfter.savedView.mode==='view' && onboardingRealPeople.myFolksAfter.savedView.title==='Sunday book club' && onboardingRealPeople.myFolksAfter.editorClosed && onboardingRealPeople.myFolksAfter.focusedCard && onboardingRealPeople.myFolksAfter.stored==='Sunday book club' && /Sunday book club/.test(onboardingRealPeople.myFolksAfter.card), onboardingRealPeople);
check('My Folks deletes a Group after asking once, and keeps its people', onboardingRealPeople.myFolksArchive.visible && onboardingRealPeople.myFolksArchive.asked.shown && onboardingRealPeople.myFolksArchive.asked.actionsHidden && onboardingRealPeople.myFolksArchive.asked.question==='Delete Sunday book club?' && onboardingRealPeople.myFolksArchive.keptOnNeverMind && onboardingRealPeople.myFolksArchive.active===0 && onboardingRealPeople.myFolksArchive.records===0 && onboardingRealPeople.myFolksArchive.peopleKept===2 && onboardingRealPeople.myFolksArchive.cardGone, onboardingRealPeople.myFolksArchive);
check('Adding people preserves adjacent saved state', onboardingRealPeople.commitmentsKept === 1, onboardingRealPeople);
check('The first Hearth Gathering still opens on the person it was given', onboardingRealPeople.onboarded === 'true' && onboardingRealPeople.firstGathering === 'pending' && onboardingRealPeople.stage === 'forward' && onboardingRealPeople.firstGatheringPerson.seededAsKept && !!onboardingRealPeople.firstGatheringPerson.triagePersonId && String(onboardingRealPeople.firstGatheringPerson.triagePersonId)!==String(onboardingRealPeople.chosenId), onboardingRealPeople.firstGatheringPerson);

// The Gathering can always be answered without a swipe, and can be undone.
const gatheringControls = await evaluate(`(() => {
  const controls = document.querySelector('#talesEvening .he-swipe-controls');
  const card = document.querySelector('#heSwipeCurrentCardV21');
  return {
    controlsVisible: Boolean(controls) && getComputedStyle(controls).display !== 'none',
    labels: [...document.querySelectorAll('#talesEvening .he-swipe-control')].map(b => b.textContent.trim()).filter(Boolean),
    whyNow: card ? card.querySelector('.he-reason')?.textContent.replace(/\\s+/g, ' ').trim() : '',
  };
})()`);
check('Gathering choices are reachable without a swipe', gatheringControls.controlsVisible && gatheringControls.labels.length === 2, gatheringControls);
/* Any of the three begin-reasons is correct — HE_BEGIN_REASONS picks one per person so a
   name keeps its own sentence — so this asserts the property rather than the variant. It was
   pinned to the first wording, which only held while a bulk-imported contact happened to be
   the person the Gathering opened on. */
check('A brand-new person gets a true reason, not a setup note', /good week to begin|good place for the first one|nothing has been asked of you since/.test(gatheringControls.whyNow) && !/first Hearth setup/.test(gatheringControls.whyNow), gatheringControls);

const gatheringUndo = await evaluate(`(async () => {
  heSwipeSkipCurrentV21();
  await new Promise(resolve => setTimeout(resolve, 400));
  const undoVisible = Boolean(document.querySelector('#talesEvening .he-swipe-control.undo'));
  heUndoLastSwipe();
  await new Promise(resolve => setTimeout(resolve, 400));
  return { undoVisible, backInQueue: Boolean(document.querySelector('#heSwipeCurrentCardV21')) };
})()`);
check('Passing on someone can be undone', gatheringUndo.undoVisible && gatheringUndo.backInQueue, gatheringUndo);

// The weekly time is asked for at the end of the first Gathering, not before it.
const firstGatheringSchedule = await evaluate(`(async () => {
  finishHearthEvening();
  await new Promise(resolve => setTimeout(resolve, 700));
  const shown = Boolean(document.getElementById('heRewardSchedule'));
  const day = document.getElementById('heRewardDay');
  const time = document.getElementById('heRewardTime');
  if (day) day.value = '3';
  if (time) time.value = '19:30';
  document.querySelector('[data-schedule="set"]')?.click();
  await new Promise(resolve => setTimeout(resolve, 500));
  const notifyStep = document.querySelector('[data-schedule="skip-notify"]');
  notifyStep?.click();
  await new Promise(resolve => setTimeout(resolve, 300));
  document.querySelector('.he-warmth-primary')?.click();
  await new Promise(resolve => setTimeout(resolve, 1800));
  return {
    shown,
    evening: localStorage.getItem('hearth_evening'),
    firstGathering: localStorage.getItem('hearth_first_gathering_v1'),
  };
})()`);
check('The weekly time is offered after the first Gathering', firstGatheringSchedule.shown && firstGatheringSchedule.evening === '{"day":3,"time":"19:30"}', firstGatheringSchedule);
check('Carrying forward ends the guided first Gathering', firstGatheringSchedule.firstGathering === 'done', firstGatheringSchedule);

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
await appReady();
await sleep(800);
const emptyTending = await evaluate(`(() => {
  /* What this check is about is a Hearth with nobody in it, and Tending's answer to that.
     Phase 09 raises the Journal invitation on its own at the end of a day, and when it does
     it occupies the row — so whether this passed depended on the hour the suite happened to
     run at. Dismissing what Hearth raised for reasons of its own leaves the state this check
     is named for, and the assertion below is untouched. */
  hearthAttention().surfaced({ limit: 25 }).forEach(item => hearthAttention().dismiss(item.id));
  renderPeople();
  go('home');
  const legend = document.querySelector('#hearthEveningLegend');
  return {
    title: document.querySelector('#people .today-empty-title')?.textContent || '',
    sub: document.querySelector('#people .today-empty-sub')?.textContent || '',
    action: document.querySelector('#people .today-empty button')?.textContent || '',
    gatheringEntranceVisible: Boolean(legend && !legend.hidden && legend.innerHTML.trim()),
  };
})()`);
check('Skipping people leaves an Add someone path', emptyTending.title.trim().length > 0 && emptyTending.sub.trim().length > 0 && emptyTending.action.trim() === 'Add someone', emptyTending);
check('Tending explains itself before there is anyone in it', !emptyTending.gatheringEntranceVisible, emptyTending);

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
await appReady();
await sleep(800);
const migrationFirst = await evaluate(`(() => ({store:JSON.parse(localStorage.getItem('fireside_memories_v1')),legacy:JSON.parse(localStorage.getItem('fireside_people'))[0].memories}))()`);
await evaluate(`location.reload(); true`);
await appReady();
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
await appReady();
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
await appReady();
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
await appReady();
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
  openHearthReview('day');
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
  closeHearthReview();
  return {
    initial,
    delta:HearthMemories.all().length-before,
    scope:memory?.scope,
    personIds:memory?.personIds,
    remoteCalls,
  };
})()`);
check('A locally inferred person starts unselected and the user controls the association', inferredAssociation.initial.choices === 2 && !inferredAssociation.initial.checked && inferredAssociation.initial.disabled && inferredAssociation.delta === 1 && inferredAssociation.scope === 'weekly' && inferredAssociation.personIds.length === 0, inferredAssociation);
check('Keeping a typed reflection makes no remote AI request', inferredAssociation.remoteCalls === 0, inferredAssociation);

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
  openHearthReview('person','Maya Chen');
  document.querySelector('#fsText').value = 'I want to follow up with Maya next week.';
  fsPrimary();
  fsKeepPending();
  const beforeSeparateApproval = PLANS.length-plansBefore;
  fsNextAfterSave();
  const heading = document.querySelector('#fsConfirmHeading')?.textContent || '';
  fsAcceptProposal();
  const plan = PLANS.find(item=>item.source==='local_interpretation');
  closeHearthReview();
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

/* Planning forward now runs Gather -> triage -> the yes pile. The triage card asks one
   question and carries no actions of its own; how to show up is chosen afterwards, over
   everyone who got a yes. */
const gathering = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  const gatherStage = Boolean(document.querySelector('.he-planner-v21.gather-stage'));
  const groupRouteReachable = Boolean(document.querySelector('#heGroupSelectV20'));
  heGatherContinueV21();
  await new Promise(resolve => setTimeout(resolve, 120));
  const card = document.querySelector('#heSwipeCurrentCardV21');
  const personID = card && card.dataset.personId;
  return {
    gatherStage,
    groupRouteReachable,
    personID,
    cardHasNoActions: Boolean(card) && !card.querySelector('.he-care-choice, .he-care-composer'),
    cardHasNoTiles: Boolean(card) && !card.querySelector('.he-reason-grid'),
    controls: [...document.querySelectorAll('.he-swipe-control:not(.undo)')].map(b => b.textContent.trim()),
  };
})()`);
check('Gather is asked before anyone is considered one at a time', gathering.gatherStage && gathering.groupRouteReachable, gathering);
check('The triage card carries no competing actions', Boolean(gathering.personID) && gathering.cardHasNoActions && gathering.cardHasNoTiles, gathering);
check('Triage offers exactly one pair of answers', gathering.controls.length === 2 && /Not this week/.test(gathering.controls[0]) && /This week/.test(gathering.controls[1]), gathering);

const yesPile = await evaluate(`(async () => {
  const before = document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId;
  heSwipePlanCurrentV21();
  await new Promise(resolve => setTimeout(resolve, 260));
  return {
    before,
    kept: [...(window.HE_SWIPE_KEPT || [])],
    plansMade: PLANS.filter(pl => String(pl.personId) === String(before) && pl.state !== 'released').length,
    movedOn: document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId !== before,
  };
})()`);
check('A yes records attention without scheduling anything', yesPile.kept.includes(String(yesPile.before)) && yesPile.plansMade === 0 && yesPile.movedOn, yesPile);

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
  openHearthReview('person', 'Maya Chen');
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
check('Hearth review uses exact local review copy and preserves full visible text', editLetGo.presentation.kicker === 'Hearth heard you' && editLetGo.presentation.heading === 'Keep this memory?' && editLetGo.presentation.label === 'Suggested memory' && editLetGo.presentation.provenance === 'Based only on what you just shared.' && editLetGo.presentation.fullText === 'Original visible words.', editLetGo);
check('Edit never saves and Let go announces nothing saved', editLetGo.afterEdit === 0 && editLetGo.afterLetGo === 0 && editLetGo.announcement === 'Nothing was saved.', editLetGo);

const centralConsent = await evaluate(`(async () => {
  const memoriesBefore = HearthMemories.forPerson(1).length;
  const storiesBefore = STORIES.length;
  openHearthReview('day');
  hearthReviewCapture('I saw Maya today.', 'typed');
  const beforeChoice = {
    memoryDelta: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
    reviewVisible: document.querySelector('#hearthCapture')?.classList.contains('show') && document.querySelector('#fsReflect')?.classList.contains('show'),
    fullText: document.querySelector('#fsSuggestedMemory')?.textContent || '',
    disabled: document.querySelector('#fsKeepButton')?.disabled,
  };
  document.querySelector('input[name="fsDestination"][value="person"]').click();
  fsKeepPending();
  await new Promise(resolve => setTimeout(resolve, 80));
  closeHearthReview();
  return {
    beforeChoice,
    memoryDeltaAfterKeep: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDeltaAfterKeep: STORIES.length - storiesBefore,
  };
})()`);
check('Manual memory entry reaches the full-text Hearth review consent boundary', centralConsent.beforeChoice.reviewVisible && centralConsent.beforeChoice.fullText === 'I saw Maya today.' && centralConsent.beforeChoice.disabled && centralConsent.beforeChoice.memoryDelta === 0 && centralConsent.beforeChoice.storyDelta === 0, centralConsent.beforeChoice);
check('Manual memory Keep writes one authoritative memory', centralConsent.memoryDeltaAfterKeep === 1 && centralConsent.storyDeltaAfterKeep === 0, centralConsent);

const repeatedCapture = await evaluate(`(async () => {
  const memoriesBefore = HearthMemories.forPerson(1).length;
  const storiesBefore = STORIES.length;
  openHearthReview('day');
  hearthReviewCapture('${'A long Hearth reflection. '.repeat(12)}', 'typed');
  const visibleText = document.querySelector('#fsSuggestedMemory')?.textContent || '';
  fsLetGoPending();
  closeHearthReview();
  return {
    visibleLength:visibleText.length,
    memoryDelta: HearthMemories.forPerson(1).length - memoriesBefore,
    storyDelta: STORIES.length - storiesBefore,
  };
})()`);
check('Long manual memory review shows the complete text and Let go saves nothing', repeatedCapture.visibleLength === 311 && repeatedCapture.memoryDelta === 0 && repeatedCapture.storyDelta === 0, repeatedCapture);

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
  const fire=document.querySelector('#hearthCapture');
  const modal={
    groupChoice:Boolean(document.querySelector('input[name="fsDestination"][value="group"]')),
    attendeeChoices:document.querySelectorAll('input[name="fsAttendee"]').length,
    inputHidden:getComputedStyle(document.querySelector('.fs-compose')).display==='none',
    scrollable:getComputedStyle(ref).overflowY==='auto' && ref.clientHeight>200,
    cardOverflow:getComputedStyle(document.querySelector('.fs-confirm-card')).overflow,
    actionSize:[...document.querySelectorAll('#fsReflect .fs-confirm-actions button')].map(button=>button.getBoundingClientRect().height),
    backgroundInert:document.querySelector('.phone')?.inert===true,
    reviewOnly:fire.classList.contains('confirming') && !document.getElementById('screen-insights'),
  };
  const focusables=[...fire.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(el=>!el.disabled&&el.getAttribute('tabindex')!=='-1'&&!el.closest('[hidden]')&&el.getClientRects().length>0);
  focusables.at(-1)?.focus();
  fire.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
  modal.focusContained=fire.contains(document.activeElement);
  fsLetGoPending();closeHearthReview();
  return {tended,modal,sourceState:plan.state};
})()`);
check('Onboarding group participants remain available for truthful Group Memory ownership', onboardingGroupOwnership.tended && onboardingGroupOwnership.modal.groupChoice && onboardingGroupOwnership.modal.attendeeChoices === 2 && onboardingGroupOwnership.sourceState === 'completed', onboardingGroupOwnership);
check('Hearth review is reachable, contained, and uses accessible touch sizing', onboardingGroupOwnership.modal.inputHidden && onboardingGroupOwnership.modal.scrollable && onboardingGroupOwnership.modal.cardOverflow === 'visible' && onboardingGroupOwnership.modal.actionSize.length > 0 && onboardingGroupOwnership.modal.actionSize.every(size=>size>=44) && onboardingGroupOwnership.modal.backgroundInert && onboardingGroupOwnership.modal.reviewOnly && onboardingGroupOwnership.modal.focusContained, onboardingGroupOwnership.modal);

const staleContext = await evaluate(`(() => {
  const source={id:'smoke-stale-context',groupActivity:true,groupName:'Old group',peopleIds:[1,2],what:'Old group plan',when:'Today',planned:Date.now(),done:false,state:'confirmed'};
  PLANS.unshift(source);savePlans();
  rememberGroupPlan(source.id);
  closeHearthReview();
  openHearthReview('day');
  document.querySelector('#fsText').value='A generic reflection without a named person.';
  fsPrimary();
  const context=window.__hearthLastPending?.context;
  fsLetGoPending();closeHearthReview();
  return {personIds:context?.personIds||[],sourceType:context?.sourceType||null,oldState:source.state};
})()`);
check('Closing the scoped Hearth review clears ownership before the next generic reflection', staleContext.personIds.length === 0 && staleContext.sourceType === null && staleContext.oldState === 'completed', staleContext);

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
check('Legacy group completion never auto-saves or adds a third lifecycle prompt', groupMemoryFlow.afterFeedback === 0 && groupMemoryFlow.feedback === '', groupMemoryFlow);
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
  closeHearthReview();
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
  /* Earlier checks have triaged everyone and put both remaining candidates into group
     plans, which now correctly keeps them out of the queue. Add someone untouched so this
     check is about pass-persistence and nothing else. */
  localStorage.removeItem('hearth_swipe_kept_v1');
  localStorage.removeItem('hearth_swipe_skipped_v1');
  window.HE_SWIPE_KEPT = new Set();
  window.HE_SWIPE_SKIPPED = new Set();
  PEOPLE.unshift({
    id: window.nextId++, name: 'Pass Test Person', cat: 'friends', meta: 'Friends',
    intent: 'spark', why: 'Added for the pass-persistence check.', warmth: 1,
    details: [], dates: [], phone: '', email: '', photo: null,
    createdAt: new Date().toISOString(),
  });
  save();
  window.HE_SWIPE_INDEX = 0;
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  heGatherContinueV21();
  await new Promise(resolve => setTimeout(resolve, 120));
  const id = document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId || null;
  if (id) heSwipeSkipCurrentV21();
  await new Promise(resolve => setTimeout(resolve, 260));
  return {
    id,
    stored: JSON.parse(localStorage.getItem('hearth_swipe_skipped_v1') || '{}'),
    diag: {
      candidates: (typeof hearthPriorityCandidates === 'function' ? hearthPriorityCandidates() : []).map(c => String(c.p.id)),
      groupPlanPeople: PLANS.filter(pl => pl.groupActivity && pl.state !== 'released').flatMap(pl => (pl.personIds || []).map(String)),
      soloPlanPeople: PLANS.filter(pl => !pl.groupActivity && pl.state !== 'released').map(pl => String(pl.personId)),
      stageHTML: (document.querySelector('#hearthPlanner .he-planner-v21')?.className || 'none'),
    },
  };
})()`);
await evaluate(`location.reload(); true`);
await appReady();
await sleep(800);
const skippedAfterReload = await evaluate(`(async () => {
  go('tales');
  openHearthEvening('forward');
  await new Promise(resolve => setTimeout(resolve, 120));
  heGatherContinueV21();
  await new Promise(resolve => setTimeout(resolve, 120));
  return document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId || null;
})()`);
check('Not this week persists through reload', Boolean(skippedPerson.id && skippedPerson.stored[skippedPerson.id]) && skippedAfterReload !== skippedPerson.id, {skippedPerson, skippedAfterReload});

/* A yes is attention for the week, not a standing obligation: it expires the same way a
   pass does, so an unplanned yes never accumulates into a backlog. */
const keptPersistence = await evaluate(`(() => {
  const stored = JSON.parse(localStorage.getItem('hearth_swipe_kept_v1') || '{}');
  const ids = Object.keys(stored);
  const week = 7 * 86400000;
  return {
    count: ids.length,
    allExpireWithinAWeek: ids.every(id => Number(stored[id]) - Date.now() <= week + 60000),
    noneAlreadyExpired: ids.every(id => Number(stored[id]) > Date.now()),
  };
})()`);
check('A yes expires with the week rather than becoming a backlog', keptPersistence.allExpireWithinAWeek && keptPersistence.noneAlreadyExpired, keptPersistence);

const calendarPresentation = await evaluate(`(async () => {
  const future=Date.now()+5*86400000;
  const loose={id:'smoke-calendar-loose',personId:1,personIds:[1,2],participantSnapshot:[{id:'1',name:'Maya Chen'},{id:'2',name:'Alex Rivera'}],what:'Share an unhurried meal',when:'This week',planned:Date.now(),done:false,state:'reach_out_later',calendarReady:true};
  const exact={id:'smoke-calendar-exact',personId:1,personIds:[1,2],participantSnapshot:[{id:'1',name:'Maya Chen'},{id:'2',name:'Alex Rivera'}],what:'Coffee and a long conversation',when:'This week',whenTimestamp:future,duration:'45 minutes',planned:Date.now(),done:false,state:'reach_out_later',calendarReady:true};
  PLANS=PLANS.filter(plan=>![loose.id,exact.id].includes(plan.id));PLANS.unshift(exact,loose);savePlans();
  const shelf=document.createElement('div');shelf.id='smokeCalendarShelf';document.body.appendChild(shelf);renderHearthPlanShelf(shelf);
  const rows=[...shelf.querySelectorAll('.he-plan-row')];
  const looseRow=rows.find(row=>/Share an unhurried meal/.test(row.textContent));
  const exactRow=rows.find(row=>/Coffee and a long conversation/.test(row.textContent));
  openHearthEvening('reward');await new Promise(resolve=>setTimeout(resolve,140));
  const warmthButton=[...document.querySelectorAll('.he-warmth-calendar-action')].find(button=>button.getAttribute('onclick')?.includes(exact.id))||document.querySelector('.he-warmth-calendar-action');
  const shelfButton=exactRow?.querySelector('.he-calendar-export-action');
  const origin=document.createElement('button');origin.textContent='Calendar origin';document.body.appendChild(origin);origin.focus();
  hearthOpenCalendarExport(exact.id);await new Promise(resolve=>requestAnimationFrame(resolve));
  const modal=document.querySelector('#heCalendarExport');
  const review={
    title:document.querySelector('#heCalendarTitle').value,
    date:document.querySelector('#heCalendarDate').value,
    time:document.querySelector('#heCalendarTime').value,
    duration:document.querySelector('#heCalendarDuration').value,
    checked:document.querySelectorAll('#heCalendarPeopleList input:checked').length,
    people:document.querySelectorAll('#heCalendarPeopleList input').length,
    nothingSent:/nothing is sent/i.test(document.querySelector('#heCalendarExportIntro').textContent),
    backgroundInert:document.querySelector('.phone')?.inert===true,
    aria:modal.getAttribute('aria-hidden'),
    overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    shelfHeight:shelfButton?.getBoundingClientRect().height||0,
    warmthHeight:warmthButton?.getBoundingClientRect().height||0,
    warmthMinHeight:parseFloat(warmthButton?getComputedStyle(warmthButton).minHeight:'0')||0,
  };
  const focusables=[...modal.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(el=>!el.disabled&&el.getAttribute('tabindex')!=='-1'&&el.offsetParent!==null);
  focusables.at(-1)?.focus();modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
  review.focusContained=modal.contains(document.activeElement);
  document.querySelector('.he-calendar-export-close').click();await new Promise(resolve=>requestAnimationFrame(resolve));
  review.focusRestored=document.activeElement===origin;review.backgroundRestored=document.querySelector('.phone')?.inert===false;
  shelf.remove();origin.remove();
  return {
    looseText:looseRow?.textContent||'',exactText:exactRow?.textContent||'',
    looseMeta:hearthCalendarExportMeta(loose),exactMeta:hearthCalendarExportMeta(exact),review
  };
})()`);
check('Loose plans ask for an exact time while exact plans offer Calendar review', /Choose a time/.test(calendarPresentation.looseText) && !/Calendar-ready/.test(calendarPresentation.looseText) && /Review calendar event/.test(calendarPresentation.exactText) && calendarPresentation.looseMeta.state==='draft' && calendarPresentation.exactMeta.state==='draft', calendarPresentation);
check('Calendar review prefills exact details and leaves every participant unselected', calendarPresentation.review.title==='Coffee and a long conversation' && calendarPresentation.review.date && calendarPresentation.review.time && calendarPresentation.review.duration==='45' && calendarPresentation.review.people===2 && calendarPresentation.review.checked===0 && calendarPresentation.review.nothingSent, calendarPresentation.review);
check('Calendar review contains focus, restores focus, inerts the app, and keeps export actions touch-sized', calendarPresentation.review.backgroundInert && calendarPresentation.review.backgroundRestored && calendarPresentation.review.aria===null && calendarPresentation.review.focusContained && calendarPresentation.review.focusRestored && calendarPresentation.review.shelfHeight>=44 && calendarPresentation.review.warmthMinHeight>=44 && calendarPresentation.review.overflow===0, calendarPresentation.review);

const calendarValidation = await evaluate(`(() => {
  const plan=PLANS.find(item=>item.id==='smoke-calendar-exact');
  hearthOpenCalendarExport(plan.id);
  const before=JSON.stringify({state:plan.state,done:plan.done,stateLog:plan.stateLog||null,calendarEvent:plan.calendarEvent||null,calendarExport:plan.calendarExport||null});
  document.querySelector('#heCalendarTitle').value='';
  document.querySelector('#heCalendarExportForm').requestSubmit();
  const required={error:document.querySelector('#heCalendarExportError').textContent,event:plan.calendarEvent||null};
  document.querySelector('#heCalendarTitle').value='Past conversation';
  const past=new Date(Date.now()-86400000);const pad=n=>String(n).padStart(2,'0');
  document.querySelector('#heCalendarDate').value=past.getFullYear()+'-'+pad(past.getMonth()+1)+'-'+pad(past.getDate());
  document.querySelector('#heCalendarTime').value='10:00';
  document.querySelector('#heCalendarExportForm').requestSubmit();
  const pastResult={error:document.querySelector('#heCalendarExportError').textContent,event:plan.calendarEvent||null};
  document.querySelector('.he-calendar-export-close').click();
  return {required,past:pastResult,before,after:JSON.stringify({state:plan.state,done:plan.done,stateLog:plan.stateLog||null,calendarEvent:plan.calendarEvent||null,calendarExport:plan.calendarExport||null})};
})()`);
check('Required and past-time validation keeps the plan unchanged in Tending', /title/.test(calendarValidation.required.error) && calendarValidation.required.event===null && /future/.test(calendarValidation.past.error) && calendarValidation.past.event===null && calendarValidation.before===calendarValidation.after, calendarValidation);

const calendarExport = await evaluate(`(async () => {
  const plan=PLANS.find(item=>item.id==='smoke-calendar-exact');
  localStorage.setItem('hearth_calendar_context','off');
  const originalState=JSON.stringify({state:plan.state,done:plan.done,stateLog:plan.stateLog||null});
  const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL,originalClick=HTMLAnchorElement.prototype.click;
  let captured=null;
  URL.createObjectURL=blob=>{captured=blob;return 'blob:hearth-smoke';};URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){};
  const fillAndSubmit=async (title)=>{
    hearthOpenCalendarExport(plan.id);
    document.querySelector('#heCalendarTitle').value=title;
    document.querySelector('#heCalendarLocation').value='Café; north, room \\\\A';
    [...document.querySelectorAll('#heCalendarPeopleList input')].forEach(input=>{input.checked=true;});
    document.querySelector('#heCalendarExportForm').requestSubmit();
    await new Promise(resolve=>setTimeout(resolve,550));
    return captured.text();
  };
  const longTitle='Coffee, stories; and a very long gentle conversation with emoji ☕ and enough words to require safe UTF-8 line folding';
  const firstICS=await fillAndSubmit(longTitle);const first=JSON.parse(JSON.stringify(plan.calendarExport));const firstEvent=JSON.parse(JSON.stringify(plan.calendarEvent));
  const repeatICS=await fillAndSubmit(longTitle);const repeat=JSON.parse(JSON.stringify(plan.calendarExport));
  const changedICS=await fillAndSubmit(longTitle+' changed');const changed=JSON.parse(JSON.stringify(plan.calendarExport));
  const failedPlan={id:'smoke-calendar-failure',personId:1,what:'A walk',when:'Tomorrow',whenTimestamp:Date.now()+6*86400000,planned:Date.now(),done:false,state:'confirmed'};PLANS.unshift(failedPlan);savePlans();
  hearthOpenCalendarExport(failedPlan.id);URL.createObjectURL=()=>{throw new Error('delivery failure');};document.querySelector('#heCalendarExportForm').requestSubmit();
  const failure={error:document.querySelector('#heCalendarExportError').textContent,event:Boolean(failedPlan.calendarEvent),export:failedPlan.calendarExport||null,state:failedPlan.state,done:failedPlan.done};
  document.querySelector('.he-calendar-export-close').click();
  URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;HTMLAnchorElement.prototype.click=originalClick;
  const lines=firstICS.split('\\r\\n').filter(Boolean);const encoder=new TextEncoder();
  const confirmedICS=hearthCalendarFile.buildICS(failedPlan,failedPlan.calendarEvent,{uid:hearthCalendarFile.stableUID(failedPlan),sequence:0});
  return {
    firstICS,repeatICS,changedICS,first,repeat,changed,firstEvent,failure,confirmedICS,
    lineBytes:Math.max(...lines.map(line=>encoder.encode(line).length)),
    crlf:firstICS.endsWith('\\r\\n')&&!/(^|[^\\r])\\n/.test(firstICS),
    stateUnchanged:originalState===JSON.stringify({state:plan.state,done:plan.done,stateLog:plan.stateLog||null}),
    meta:hearthCalendarExportMeta(plan),
  };
})()`);
check('Calendar export creates a standards-based publish file without invitations', calendarExport.firstICS.includes('METHOD:PUBLISH\r\n') && calendarExport.firstICS.includes('BEGIN:VEVENT\r\n') && calendarExport.firstICS.includes('STATUS:TENTATIVE\r\n') && !/ATTENDEE|ORGANIZER|VALARM/.test(calendarExport.firstICS) && calendarExport.firstICS.includes('DESCRIPTION:Created from a Hearth plan. With: Maya Chen\\, Alex Rivera.') && calendarExport.firstICS.includes('LOCATION:Café\\; north\\, room \\\\A') && calendarExport.crlf && calendarExport.lineBytes<=75, {ics:calendarExport.firstICS,lineBytes:calendarExport.lineBytes,crlf:calendarExport.crlf});
check('Calendar export uses UTC start/end and stores only the reviewed nested snapshot and audit', /DTSTART:\d{8}T\d{6}Z/.test(calendarExport.firstICS) && /DTEND:\d{8}T\d{6}Z/.test(calendarExport.firstICS) && calendarExport.firstEvent.v===1 && calendarExport.firstEvent.fingerprint && calendarExport.first.uid && calendarExport.first.count===1 && calendarExport.stateUnchanged, calendarExport);
check('Same-event re-export reuses UID and sequence; a changed event increments sequence once', calendarExport.repeat.uid===calendarExport.first.uid && calendarExport.repeat.sequence===calendarExport.first.sequence && calendarExport.repeat.count===2 && calendarExport.changed.uid===calendarExport.first.uid && calendarExport.changed.sequence===calendarExport.first.sequence+1 && calendarExport.changed.count===3 && calendarExport.meta.state==='exported', {first:calendarExport.first,repeat:calendarExport.repeat,changed:calendarExport.changed,meta:calendarExport.meta});
check('Confirmed plans export CONFIRMED while failed delivery records no export audit', calendarExport.confirmedICS.includes('STATUS:CONFIRMED\r\n') && /could not prepare/.test(calendarExport.failure.error) && calendarExport.failure.event && calendarExport.failure.export===null && calendarExport.failure.state==='confirmed' && calendarExport.failure.done===false, {failure:calendarExport.failure,confirmedICS:calendarExport.confirmedICS});

const calendarAuditHardening = await evaluate(`(async () => {
  const plan=PLANS.find(item=>item.id==='smoke-calendar-exact');
  const control=String.fromCharCode(1);
  const injectedEvent={
    ...plan.calendarEvent,
    title:'Safe title\\r\\nATTENDEE:mailto:bad@example.com'+control,
    location:'Room\\rORGANIZER:mailto:bad@example.com'+control,
    participantSnapshot:[{id:'1',name:'Maya\\nBEGIN:VALARM'+control}],
    personIds:['1']
  };
  injectedEvent.fingerprint=hearthCalendarFile.fingerprint(injectedEvent);
  const poisonedAudit={v:1,uid:'evil\\r\\nATTENDEE:mailto:bad@example.com',lastFingerprint:injectedEvent.fingerprint,sequence:9,count:4,fileExportedAt:new Date().toISOString()};
  const injectedICS=hearthCalendarFile.buildICS({...plan,id:'bad\\r\\nORGANIZER:evil'},injectedEvent,poisonedAudit);
  plan.calendarExport={v:1,uid:'evil\\r\\nATTENDEE:mailto:bad@example.com',lastFingerprint:plan.calendarEvent.fingerprint,sequence:99,count:99,fileExportedAt:new Date().toISOString()};
  const malformed={valid:hearthCalendarFile.validExportAudit(plan),meta:hearthCalendarExportMeta(plan)};
  const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL,originalClick=HTMLAnchorElement.prototype.click;
  let captured=null,createdAt=0,revokedAt=0;
  URL.createObjectURL=blob=>{captured=blob;createdAt=Date.now();return 'blob:calendar-hardening';};
  URL.revokeObjectURL=()=>{revokedAt=Date.now();};HTMLAnchorElement.prototype.click=function(){};
  hearthOpenCalendarExport(plan.id);document.querySelector('#heCalendarExportForm').requestSubmit();await new Promise(resolve=>setTimeout(resolve,560));
  const resetAudit=JSON.parse(JSON.stringify(plan.calendarExport));const resetICS=await captured.text();
  hearthOpenCalendarExport(plan.id);const repeatIntro=document.querySelector('#heCalendarExportIntro').textContent;document.querySelector('#heCalendarExportForm').requestSubmit();await new Promise(resolve=>setTimeout(resolve,560));
  const repeatStatus=document.querySelector('#heCalendarExportStatus').textContent;const repeatAudit=JSON.parse(JSON.stringify(plan.calendarExport));
  document.querySelector('.he-calendar-export-close').click();URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;HTMLAnchorElement.prototype.click=originalClick;
  return {injectedICS,malformed,resetAudit,resetICS,repeatIntro,repeatStatus,repeatAudit,revokeDelay:revokedAt-createdAt,stable:hearthCalendarFile.stableUID(plan)};
})()`);
check('Tampered audit UID and control characters cannot inject Calendar properties', !/\r\n(?:ATTENDEE|ORGANIZER|BEGIN:VALARM|VALARM):/i.test(calendarAuditHardening.injectedICS) && !/[\u0000-\u0009\u000B-\u000C\u000E-\u001F\u007F]/.test(calendarAuditHardening.injectedICS.replace(/\r\n/g,'')) && calendarAuditHardening.injectedICS.includes('SUMMARY:Safe title\\nATTENDEE:mailto:bad@example.com') && calendarAuditHardening.injectedICS.includes('LOCATION:Room\\nORGANIZER:mailto:bad@example.com') && calendarAuditHardening.injectedICS.includes('UID:hearth-'), calendarAuditHardening.injectedICS);
check('Malformed audit cannot claim exported state or poison UID and sequence', !calendarAuditHardening.malformed.valid && calendarAuditHardening.malformed.meta.state==='ready' && calendarAuditHardening.resetAudit.uid===calendarAuditHardening.stable && calendarAuditHardening.resetAudit.sequence===0 && calendarAuditHardening.resetAudit.count===1 && calendarAuditHardening.resetICS.includes('UID:'+calendarAuditHardening.stable+'\r\n'), calendarAuditHardening);
check('Repeat export warns about duplicates and delays URL revocation', /duplicate/i.test(calendarAuditHardening.repeatIntro) && /duplicate/i.test(calendarAuditHardening.repeatStatus) && calendarAuditHardening.repeatAudit.sequence===0 && calendarAuditHardening.repeatAudit.count===2 && calendarAuditHardening.revokeDelay>=400, calendarAuditHardening);

const calendarPersistenceRollback = await evaluate(`(async () => {
  const originalSet=Storage.prototype.setItem,originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL,originalClick=HTMLAnchorElement.prototype.click;
  let handoffs=0;
  URL.createObjectURL=()=>{handoffs+=1;return 'blob:rollback-smoke';};URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){};
  const eventPlan={id:'smoke-calendar-event-rollback',personId:1,what:'Event rollback',when:'Next week',whenTimestamp:Date.now()+7*86400000,planned:Date.now(),done:false,state:'reach_out_later'};
  PLANS.unshift(eventPlan);savePlans();hearthOpenCalendarExport(eventPlan.id);
  let failEventWrite=true;
  Storage.prototype.setItem=function(key,value){if(key==='fireside_plans'&&failEventWrite){failEventWrite=false;throw new Error('event persistence failure');}return originalSet.call(this,key,value);};
  document.querySelector('#heCalendarExportForm').requestSubmit();
  Storage.prototype.setItem=originalSet;
  const eventStored=JSON.parse(localStorage.getItem('fireside_plans')||'[]').find(item=>item.id===eventPlan.id);
  const eventFailure={error:document.querySelector('#heCalendarExportError').textContent,handoffs,memoryEvent:Object.prototype.hasOwnProperty.call(eventPlan,'calendarEvent'),storedEvent:Object.prototype.hasOwnProperty.call(eventStored||{},'calendarEvent'),state:eventPlan.state};
  document.querySelector('.he-calendar-export-close').click();

  const auditPlan={id:'smoke-calendar-audit-rollback',personId:1,what:'Audit rollback',when:'Next week',whenTimestamp:Date.now()+8*86400000,planned:Date.now(),done:false,state:'reach_out_later'};
  PLANS.unshift(auditPlan);savePlans();hearthOpenCalendarExport(auditPlan.id);
  let planWrites=0;
  Storage.prototype.setItem=function(key,value){if(key==='fireside_plans'){planWrites+=1;if(planWrites===2)throw new Error('audit persistence failure');}return originalSet.call(this,key,value);};
  document.querySelector('#heCalendarExportForm').requestSubmit();await new Promise(resolve=>setTimeout(resolve,550));
  Storage.prototype.setItem=originalSet;
  const auditStored=JSON.parse(localStorage.getItem('fireside_plans')||'[]').find(item=>item.id===auditPlan.id);
  const auditFailure={status:document.querySelector('#heCalendarExportStatus').textContent,handoffs,memoryEvent:Boolean(auditPlan.calendarEvent),storedEvent:Boolean(auditStored?.calendarEvent),memoryAudit:Object.prototype.hasOwnProperty.call(auditPlan,'calendarExport'),storedAudit:Object.prototype.hasOwnProperty.call(auditStored||{},'calendarExport'),state:auditPlan.state};
  document.querySelector('.he-calendar-export-close').click();
  URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;HTMLAnchorElement.prototype.click=originalClick;
  return {eventFailure,auditFailure};
})()`);
check('Calendar-event persistence failure rolls back before handoff and preserves relationship state', /could not save this review/i.test(calendarPersistenceRollback.eventFailure.error) && calendarPersistenceRollback.eventFailure.handoffs===0 && !calendarPersistenceRollback.eventFailure.memoryEvent && !calendarPersistenceRollback.eventFailure.storedEvent && calendarPersistenceRollback.eventFailure.state==='reach_out_later', calendarPersistenceRollback.eventFailure);
check('Audit persistence failure removes false audit while keeping the reviewed event', /file prepared.*could not remember/i.test(calendarPersistenceRollback.auditFailure.status) && calendarPersistenceRollback.auditFailure.handoffs===1 && calendarPersistenceRollback.auditFailure.memoryEvent && calendarPersistenceRollback.auditFailure.storedEvent && !calendarPersistenceRollback.auditFailure.memoryAudit && !calendarPersistenceRollback.auditFailure.storedAudit && calendarPersistenceRollback.auditFailure.state==='reach_out_later', calendarPersistenceRollback.auditFailure);

const calendarDSTGap = await evaluate(`(async () => {
  const now=new Date();let gap=null;
  outer:for(let year=now.getFullYear();year<=now.getFullYear()+5;year+=1){for(let month=0;month<12;month+=1){for(let day=1;day<=31;day+=1){const noon=new Date(year,month,day,12,0,0,0);if(noon.getFullYear()!==year||noon.getMonth()!==month||noon.getDate()!==day)continue;for(let hour=0;hour<24;hour+=1){const candidate=new Date(year,month,day,hour,30,0,0);if((candidate.getHours()!==hour||candidate.getMinutes()!==30)&&noon>Date.now()){gap={year,month,day,hour};break outer;}}}}}
  if(!gap)return {supported:false,skipped:true,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone};
  const pad=value=>String(value).padStart(2,'0');const plan={id:'smoke-calendar-dst-gap',personId:1,what:'DST gap',when:'Next week',whenTimestamp:Date.now()+9*86400000,planned:Date.now(),done:false,state:'reach_out_later'};PLANS.unshift(plan);savePlans();
  let handoffs=0;const originalCreate=URL.createObjectURL;URL.createObjectURL=()=>{handoffs+=1;return 'blob:dst-gap';};
  hearthOpenCalendarExport(plan.id);document.querySelector('#heCalendarDate').value=gap.year+'-'+pad(gap.month+1)+'-'+pad(gap.day);document.querySelector('#heCalendarTime').value=pad(gap.hour)+':30';document.querySelector('#heCalendarExportForm').requestSubmit();
  const result={supported:true,error:document.querySelector('#heCalendarExportError').textContent,handoffs,event:Boolean(plan.calendarEvent),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,gap};
  document.querySelector('.he-calendar-export-close').click();URL.createObjectURL=originalCreate;return result;
})()`);
check('DST-gap validation rejects a nonexistent local time when the timezone has one', !calendarDSTGap.supported || (/does not exist/i.test(calendarDSTGap.error) && calendarDSTGap.handoffs===0 && !calendarDSTGap.event), calendarDSTGap);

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
  await hearthClearNativeMirrors(['fireside_people','fireside_memories_v1','hearth_groups_v1']);
  window.Capacitor=original;
  return removed;
})()`);
check('Native reset helper removes mirrored people, Groups, and canonical Memories', nativeMirrorDeletion.includes('mirror_fireside_people') && nativeMirrorDeletion.includes('mirror_hearth_groups_v1') && nativeMirrorDeletion.includes('mirror_fireside_memories_v1'), nativeMirrorDeletion);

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
    {_hearth_backup:1,data:{fireside_people:'{}'}},
    {_hearth_backup:1,data:{fireside_people:'[]',hearth_groups_v1:'{"version":1,"groups":[{"name":"Missing stable id","memberships":[]}]}'}},
    {_hearth_backup:1,data:{fireside_people:'[]',hearth_groups_v1:'{"version":1,"groups":[{"id":"bad-member","name":"Bad member","state":"active","createdAt":1,"updatedAt":1,"memberships":[{}]}]}'}},
    {_hearth_backup:1,data:{fireside_people:'[]',hearth_groups_v1:'{"version":1,"groups":[{"id":"missing-person","name":"Missing person","state":"active","createdAt":1,"updatedAt":1,"memberships":[{"personId":99,"addedAt":1,"removedAt":null}]}]}'} }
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

/* ── The interface arranged around the loop (docs/DECISIONS.md, 2026-07-27) ── */

await evaluate(`(() => {
  localStorage.clear();
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('fireside_people', JSON.stringify([
    {id:9001,name:'Ali Reyes',cat:'friends',meta:'an old friend',why:'stay close',intent:'maintain',details:[],dates:[],last:Date.now()-9*86400000}
  ]));
  localStorage.setItem('fireside_plans', JSON.stringify([
    {id:'loop-exact',personId:9001,what:'dinner together',when:'Friday',whenTimestamp:Date.now()+86400000,planned:Date.now(),source:'show_up',state:'confirmed',everConfirmed:true},
    {id:'loop-loose',personId:9001,what:'a quick note',when:'This week',planned:Date.now(),state:'reach_out_later'}
  ]));
  location.reload();
  return true;
})()`);
await appReady();
await sleep(1200);

const launchScreen = await evaluate(`[...document.querySelectorAll('.screen')].filter(el => el.style.display !== 'none').map(el => el.id)`);
check('The app launches on Tending', launchScreen.length === 1 && launchScreen[0] === 'screen-home', launchScreen);

const gatheringEntrance = await evaluate(`(() => {
  const legend = document.querySelector('#hearthEveningLegend');
  return {
    onTending: Boolean(legend && document.getElementById('screen-home').contains(legend)),
    visible: Boolean(legend && !legend.hidden && legend.innerHTML.trim()),
    inTales: Boolean(document.querySelector('#screen-tales #hearthEveningLegend')),
    gatheringInTales: Boolean(document.querySelector('#screen-tales #talesEvening')),
  };
})()`);
check('The Gathering is entered from Tending, and Tales is only a library', gatheringEntrance.onTending && gatheringEntrance.visible && !gatheringEntrance.inTales && !gatheringEntrance.gatheringInTales, gatheringEntrance);

const gatheringPresentation = await evaluate(`(() => {
  openHearthEvening('arrive');
  const layer = document.getElementById('hearthGatheringLayer');
  return {
    open: Boolean(layer && layer.classList.contains('show')),
    backLabel: (document.querySelector('#talesEvening .he-back')?.textContent || '').trim(),
    behindInert: Boolean(document.getElementById('screen-home').inert),
    navReachable: !document.querySelector('nav.navbar').inert,
    screenBehind: [...document.querySelectorAll('.screen')].filter(el => el.style.display !== 'none').map(el => el.id)[0],
  };
})()`);
check('The Gathering presents over the screen it was entered from', gatheringPresentation.open && /Tending/.test(gatheringPresentation.backLabel) && gatheringPresentation.behindInert && gatheringPresentation.navReachable && gatheringPresentation.screenBehind === 'screen-home', gatheringPresentation);

const gatheringReturn = await evaluate(`(() => {
  closeHearthEvening();
  const layer = document.getElementById('hearthGatheringLayer');
  return {
    closed: !layer.classList.contains('show'),
    restored: !document.getElementById('screen-home').inert,
    screen: [...document.querySelectorAll('.screen')].filter(el => el.style.display !== 'none').map(el => el.id)[0],
  };
})()`);
check('Leaving the Gathering returns to the entry screen', gatheringReturn.closed && gatheringReturn.restored && gatheringReturn.screen === 'screen-home', gatheringReturn);

/* The center hearth opens the conversation with Hearth over the current screen (2026-09-28). It
   never opens the retired surfaces, never starts the retired realtime voice, and never navigates. */
const globalCapture = await evaluate(`(async () => {
  go('circle');
  document.querySelector('.navspark').click();
  await new Promise(resolve=>setTimeout(resolve,60));
  return {
    screen: [...document.querySelectorAll('.screen')].filter(el => el.style.display !== 'none').map(el => el.id)[0],
    conversation: document.getElementById('conversationSheet').classList.contains('show'),
    realtimeLoaded: typeof window.HearthRealtimeAgent !== 'undefined',
    agentActive: HearthAgent.isActive(),
    recording: document.body.classList.contains('recording'),
    oldSurfaceGone: !document.getElementById('screen-insights') && !document.getElementById('homeHearth'),
    realtimeCopy: /realtime voice/i.test(document.body.innerText),
    setupStep: document.getElementById('conversationSetupAction').hidden ? '' : document.getElementById('conversationSetupAction').textContent,
    notice: document.getElementById('conversationNotice').textContent,
    developerInSheet: !!document.querySelector('#conversationSheet #conversationSetup, #conversationSheet #conversationTrace, #conversationSheet #conversationMemory'),
    emptyLogHidden: document.getElementById('conversationLog').hidden && getComputedStyle(document.getElementById('conversationLog')).display === 'none',
    startOverHidden: getComputedStyle(document.getElementById('conversationReset')).display === 'none',
  };
})()`);
/* With no address in this build, the sheet says it cannot answer and asks for nothing (2026-09-29):
   an address is not the user's to give. It is a capture sheet, not a page: no developer panels, and
   no empty transcript or Start over before anything is said. */
check('Activating the hearth opens the conversation over My Folks — no realtime voice, no retired surface, no address asked for, and nothing but the capture itself',
  globalCapture.screen === 'screen-circle' && globalCapture.conversation && !globalCapture.realtimeLoaded && !globalCapture.agentActive && !globalCapture.recording
  && globalCapture.oldSurfaceGone && !globalCapture.realtimeCopy && globalCapture.setupStep === ''
  && globalCapture.notice === 'Hearth isn’t connected yet, so it can’t answer you.'
  && !globalCapture.developerInSheet && globalCapture.emptyLogHidden && globalCapture.startOverHidden, globalCapture);

const captureSurvivesNav = await evaluate(`(() => {
  closeSheet();
  return { screen: [...document.querySelectorAll('.screen')].filter(el => el.style.display !== 'none').map(el => el.id)[0], conversation: document.getElementById('conversationSheet').classList.contains('show') };
})()`);
check('Closing the conversation leaves the user where they were', captureSurvivesNav.screen === 'screen-circle' && !captureSurvivesNav.conversation, captureSurvivesNav);

const quickTap = await evaluate(`(async () => {
  const spark = document.querySelector('.navspark');
  const opts = { bubbles: true, pointerType: 'touch', button: 0 };
  spark.dispatchEvent(new PointerEvent('pointerdown', opts));
  spark.dispatchEvent(new PointerEvent('pointerup', opts));
  await new Promise(resolve=>setTimeout(resolve,60));
  const result = { conversation: document.getElementById('conversationSheet').classList.contains('show'), agentActive: HearthAgent.isActive(), holding: spark.classList.contains('holding') };
  closeSheet();
  return result;
})()`);
check('A tap on the spark opens the conversation, and starts nothing else', quickTap.conversation && !quickTap.agentActive && !quickTap.holding, quickTap);

const typedCapture = await evaluate(`(() => {
  openHearthReview('day');
  document.getElementById('fsText').value = 'coffee with Ali on Sunday';
  fsPrimary();
  return {
    oldCaptureEntryGone: !document.querySelector('.hh-type-instead'),
    oldSurfaceGone: document.getElementById('screen-insights') === null,
    captureOpen: document.getElementById('hearthCapture').classList.contains('show'),
    reviewStage: document.getElementById('hearthCapture').classList.contains('confirming'),
    reviewShown: /Keep this memory/.test(document.getElementById('fsReflect').textContent || ''),
  };
})()`);
check('Manual memory entry uses a review sheet with no conversational surface',
  typedCapture.oldCaptureEntryGone && typedCapture.oldSurfaceGone
  && typedCapture.captureOpen && typedCapture.reviewStage && typedCapture.reviewShown, typedCapture);

await evaluate(`(() => { fsLetGoPending(); closeHearthReview(); go('home'); return true; })()`);
await sleep(200);

const lifecycleCardActions = await evaluate(`(() => ({
  cards:[...document.querySelectorAll('.lifecycle-plan-card')].map(card=>({phase:card.dataset.lifecyclePhase,labels:[...card.querySelectorAll('.lifecycle-plan-actions button')].map(button=>button.textContent.trim())})),
  forbidden:[...document.querySelectorAll('.lifecycle-plan-card button')].map(button=>button.textContent.trim()).filter(label=>/Choose another time|Change plan|I sent the ask|confirmed|Review calendar/i.test(label))
}))()`);
check('Every Tending card has exactly two phase actions and no visible reschedule or confirmation controls', lifecycleCardActions.cards.length===2 && lifecycleCardActions.cards.every(card=>card.labels.join('|')==='Reach out|Cancel plan') && lifecycleCardActions.forbidden.length===0, lifecycleCardActions);

const orphansGone = await evaluate(`(() => ({
  symbols: ['openReachPrompt','chooseReach','closeReachPrompt','openEventPlanner','saveEvent','checkEvent','renderEvents','switchTale','hearthPlanGroup','hearthPlanPerson','showMoreIdeas','toggleSheetReach','saveCommit','syncCommitBtn','openNextGentleReminder'].filter(name => typeof window[name] !== 'undefined'),
  nodes: ['#reachPromptSheet','#reachOverlay','#eventSheet'].filter(sel => document.querySelector(sel)),
  markup: (document.body.innerHTML.match(/openReachPrompt|chooseReach|openEventPlanner|checkEvent|switchTale|showMoreIdeas|saveCommit/g) || []),
  addMemoryDestination: document.querySelector('#screen-tales .tales-library-head button')?.getAttribute('onclick') || '',
}))()`);
check('Unreachable surfaces are gone, and Add memory has one destination', orphansGone.symbols.length === 0 && orphansGone.nodes.length === 0 && orphansGone.markup.length === 0 && orphansGone.addMemoryDestination === 'openTalesAddMemory()', orphansGone);

const flattenedPaths = await evaluate(`(() => {
  document.querySelector('#heCalendarExport [data-calendar-close]')?.click();
  go('circle');
  const showUp = document.querySelector('.folk-showup');
  openPerson(9001);
  const removeLink = document.getElementById('personRemoveLink');
  removeLink.click();
  const sheetOpen = document.getElementById('removePersonSheet').classList.contains('show');
  closeRemovePersonSheet();
  closeSheet();
  go('profile');
  return {
    showUpLabel: (showUp?.textContent || '').trim(),
    removeLabel: (removeLink?.textContent || '').replace(/\\s+/g,' ').trim(),
    removeReachableFromPerson: sheetOpen,
    gatheringDay: document.getElementById('youGatheringDay')?.value ?? null,
    gatheringTime: document.getElementById('youGatheringTime')?.value ?? null,
  };
})()`);
check('Buried paths are flattened', flattenedPaths.showUpLabel === 'Show up' && flattenedPaths.removeLabel === 'Delete profile' && flattenedPaths.removeReachableFromPerson && flattenedPaths.gatheringDay !== null && flattenedPaths.gatheringTime !== null, flattenedPaths);

const gatheringSettingInYou = await evaluate(`(() => {
  hearthSetGatheringDay('3');
  hearthSetGatheringTime('19:30');
  const stored = JSON.parse(localStorage.getItem('hearth_evening') || '{}');
  return { day: stored.day, time: stored.time, next: document.getElementById('youGatheringNext')?.textContent || '' };
})()`);
check('The weekly Gathering time can be set from Settings', gatheringSettingInYou.day === 3 && gatheringSettingInYou.time === '19:30' && /Wednesday/.test(gatheringSettingInYou.next), gatheringSettingInYou);

await evaluate(`(() => { go('home'); return true; })()`);
await sleep(200);

const buttonOnlyGathering = await evaluate(`(() => {
  localStorage.removeItem('hearth_gathering_progress_v1');
  PEOPLE=[
    {id:701,name:'Button One',cat:'friends',meta:'Friend',intent:'maintain',why:'Keep close',warmth:1,details:[],dates:[]},
    {id:702,name:'Button Two',cat:'family',meta:'Family',intent:'maintain',why:'Keep close',warmth:1,details:[],dates:[]}
  ]; nextId=703; PLANS=[]; save(); savePlans();
  openHearthEvening('forward'); heGatherContinueV21();
  const before=document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId;
  const keptBefore=[...(window.HE_SWIPE_KEPT||[])];
  const card=document.querySelector('#heSwipeCurrentCardV21');
  card?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:250,clientY:300}));
  window.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:40,clientY:300}));
  window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:40,clientY:300}));
  return {before,after:document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId,keptBefore,keptAfter:[...(window.HE_SWIPE_KEPT||[])],signals:document.querySelectorAll('.he-swipe-signal').length,labels:[...document.querySelectorAll('.he-swipe-controls .he-swipe-control:not(.undo)')].map(x=>x.textContent.trim())};
})()`);
check('Gathering cards no longer respond to swipe gestures or show swipe hints', buttonOnlyGathering.before===buttonOnlyGathering.after && JSON.stringify(buttonOnlyGathering.keptBefore)===JSON.stringify(buttonOnlyGathering.keptAfter) && buttonOnlyGathering.signals===0 && buttonOnlyGathering.labels.join('|')==='Not this week|This week', buttonOnlyGathering);

const gatheringResume = await evaluate(`(() => {
  heSetHearthEveningStage('forward');
  const person=document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId||null;
  window.hearthGatheringProgress.save(); closeHearthEvening(); openHearthEvening();
  const progress=window.hearthGatheringProgress.read();
  return {stage:window.HE_STAGE,person,resumed:document.querySelector('#heSwipeCurrentCardV21')?.dataset.personId||null,weekKey:progress?.weekKey||null,cta:(document.querySelector('#hearthEveningLegend .he-legend-cta')?.textContent||'').trim()};
})()`);
check('An unfinished Gathering resumes the same stable stage and person within the current week', gatheringResume.stage==='forward' && gatheringResume.person===gatheringResume.resumed && Boolean(gatheringResume.weekKey), gatheringResume);

const gatheringFocusAndMotion = await evaluate(`(async () => {
  closeHearthEvening(); go('home'); renderHearthEveningLegend();
  const opener=document.getElementById('hearthEveningLegend'); opener.focus(); opener.click();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const openFocus=document.activeElement?.classList.contains('he-back')===true;
  heSetHearthEveningStage('lookback');
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const stageFocus=document.getElementById('heStageBody')?.contains(document.activeElement)===true;
  const bodyAnimation=getComputedStyle(document.getElementById('heStageBody')).animationName;
  const legacyAnimation=[...document.querySelectorAll('#hearthGatheringLayer .he-stage-row,#hearthGatheringLayer .wrapped-highlight')].every(el=>getComputedStyle(el).animationName==='none');
  closeHearthEvening(); await new Promise(resolve=>requestAnimationFrame(resolve));
  return {openFocus,stageFocus,restored:document.activeElement===opener,bodyAnimation,legacyAnimation};
})()`);
check('Gathering focuses each presented state, restores its opener, and uses only the requested fade', gatheringFocusAndMotion.openFocus && gatheringFocusAndMotion.stageFocus && gatheringFocusAndMotion.restored && gatheringFocusAndMotion.bodyAnimation==='heGatheringFade' && gatheringFocusAndMotion.legacyAnimation, gatheringFocusAndMotion);

const exactPhaseBoundary = await evaluate(`(() => {
  closeHearthEvening(); go('home');
  const now=Date.now();
  PLANS=[
    {id:'phase-before',personId:701,activity:'Lunch',what:'Lunch soon',whenTimestamp:now+60000,state:'confirmed',done:false,planned:now},
    {id:'phase-boundary',personId:702,activity:'Walk',what:'Walk now',whenTimestamp:now,state:'confirmed',done:false,planned:now},
    {id:'phase-undated',personId:701,what:'A note',when:'This week',state:'reach_out_later',done:false,planned:now}
  ]; savePlans(); renderPeople();
  return [...document.querySelectorAll('.lifecycle-plan-card')].map(card=>({id:card.dataset.lifecyclePlanId,phase:card.dataset.lifecyclePhase,labels:[...card.querySelectorAll('.lifecycle-plan-actions button')].map(button=>button.textContent.trim())}));
})()`);
check('The exact scheduled start is the before/after boundary and undated plans remain before', exactPhaseBoundary.find(card=>card.id==='phase-before')?.phase==='before' && exactPhaseBoundary.find(card=>card.id==='phase-boundary')?.phase==='after' && exactPhaseBoundary.find(card=>card.id==='phase-undated')?.phase==='before' && exactPhaseBoundary.find(card=>card.id==='phase-boundary')?.labels.join('|')==='How’d it go?|It didn’t happen', exactPhaseBoundary);

// A time is chosen by looking at the week, never by typing a date into a box. Neither
// flow may draw a picker of its own, and where the calendar cannot be shown the step has
// to say so and leave a way back rather than sitting there with nothing on it.
const chooseTimeStep = await evaluate(`(() => {
  const readStep = () => {
    const body=document.getElementById('showUpBody');
    return {
      fields:body.querySelectorAll('input[type="date"],input[type="time"]').length,
      text:body.textContent||'',
      canGoBack:!!body.querySelector('.showup-back'),
      faded:body.classList.contains('he-fade-in')
    };
  };
  PLANS=[]; savePlans(); closeFollowUp(); openShowUpSheet(701);
  document.querySelector('[data-showup="choice-reach"]').click();
  document.querySelector('[data-showup="reach-when"]').click();
  const reach=readStep();
  document.querySelector('[data-showup="back-reach"]').click();
  const backFromReach=(document.getElementById('showUpTitle')?.textContent||'');
  document.querySelector('[data-showup="back-choice"]').click();
  document.querySelector('[data-showup="choice-maketime"]').click();
  document.querySelector('[data-showup="maketime-continue"]').click();
  const makeTime=readStep();
  document.querySelector('[data-showup="back-maketime"]').click();
  const backFromMakeTime=(document.getElementById('showUpTitle')?.textContent||'');
  closeShowUpSheet();
  return {reach,makeTime,backFromReach,backFromMakeTime,plans:PLANS.length};
})()`);
check('Choosing a time draws no date or time picker of its own, explains itself when the calendar cannot be shown, and always leaves a way back',
  chooseTimeStep.reach.fields===0 && chooseTimeStep.makeTime.fields===0
  && /calendar/i.test(chooseTimeStep.reach.text) && /calendar/i.test(chooseTimeStep.makeTime.text)
  && chooseTimeStep.reach.canGoBack && chooseTimeStep.makeTime.canGoBack
  && chooseTimeStep.reach.faded && chooseTimeStep.makeTime.faded
  && /Reach out to/.test(chooseTimeStep.backFromReach) && /Make time with/.test(chooseTimeStep.backFromMakeTime)
  && chooseTimeStep.plans===0, chooseTimeStep);

// Opening the group composer must not summon a picker or the keyboard: the step is asking
// a question the user has not read yet.
const gatherComposerFocus = await evaluate(`(async () => {
  closeShowUpSheet(); closeHearthEvening();
  const previousPlans=PLANS.slice();
  const previousPeople=PEOPLE.slice();
  PLANS=[];
  window.PLANS=PLANS;
  PEOPLE=[
    {id:9701,name:'Gather One',cat:'friends',intent:'maintain',details:[],dates:[]},
    {id:9702,name:'Gather Two',cat:'family',intent:'maintain',details:[],dates:[]}
  ];
  window.PEOPLE=PEOPLE;
  const previousFirstGathering=localStorage.getItem('hearth_first_gathering_v1');
  localStorage.setItem('hearth_first_gathering_v1','done');
  window.HE_GATHER_STEP_DONE=false;
  openHearthEvening('forward');
  await new Promise(resolve=>setTimeout(resolve,160));
  const opener=document.querySelector('#hearthPlanner .he-group-route-btn');
  opener?.click();
  await new Promise(resolve=>setTimeout(resolve,160));
  const active=document.activeElement;
  const shown=!!document.querySelector('#hearthPlanner #heGroupRouteComposerV21.show');
  closeHearthEvening();
  PLANS=previousPlans;
  window.PLANS=PLANS;
  PEOPLE=previousPeople;
  window.PEOPLE=PEOPLE;
  if(previousFirstGathering===null)localStorage.removeItem('hearth_first_gathering_v1');
  else localStorage.setItem('hearth_first_gathering_v1',previousFirstGathering);
  return {tag:(active?.tagName||'').toLowerCase(), id:active?.id||'', composerShown:shown,opener:!!opener};
})()`);
check('Opening Gather people focuses the composer itself, never a select or a text field', gatherComposerFocus.composerShown && gatherComposerFocus.id==='heGroupRouteComposerV21' && gatherComposerFocus.tag==='div', gatherComposerFocus);

const contactAccess = await evaluate(`(async () => {
  PEOPLE=[]; nextId=1; save();
  localStorage.removeItem('hearth_contact_directory_v1');
  window.HearthIdentity.appleContacts.forget();
  window.Capacitor={Plugins:{Contacts:{
    checkPermissions:async()=>({contacts:'prompt'}),
    requestPermissions:async()=>({contacts:'granted'}),
    getContacts:async()=>({contacts:[
      {contactId:'native-1',name:{display:'Birthday Contact'},phones:[{number:'555-111-2222'}],emails:[{address:'birthday@example.com'}],organization:{company:'Garden Club'}},
      {contactId:'native-2',name:{display:'Second Contact'},phones:[],emails:[]}
    ]})
  }}};
  hearthOpenContactsImport(); await new Promise(resolve=>requestAnimationFrame(resolve));
  const titleFocused=document.activeElement===document.getElementById('contactsImportTitle');
  const consent=document.getElementById('contactsImportBody')?.textContent||'';
  document.getElementById('contactsImportTitle').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
  const reverseTabContained=document.getElementById('contactsImportSheet').contains(document.activeElement);
  await hearthGrantContactAccess();
  const outcome=document.getElementById('contactsImportSheet')?.textContent||'';
  hearthCloseContactsImport();
  /* Resolution works on all the things a person might say: the name, the number written
     any way, and the address. None of it put anyone in My Folks. */
  const byName=window.HearthIdentity.registry.search('Birthday Contact');
  const byPhone=window.HearthIdentity.registry.search('+1 (555) 111-2222');
  const byEmail=window.HearthIdentity.registry.search('birthday@example.com');
  const peopleAfterAccess=PEOPLE.length;
  /* And the other half of the split: one of them becomes a person, because something gave
     Hearth a reason to. The rest of the index stays exactly where it is. */
  const promoted=window.HearthIdentity.people.promoteIdentity(window.HearthIdentity.appleContacts.get('native-1'),{reason:'Wants to make time for them this month.'});
  const person=PEOPLE.find(entry=>entry.contactId==='native-1');
  return {
    consent, outcome, titleFocused, reverseTabContained,
    people:peopleAfterAccess,
    indexed:window.HearthIdentity.appleContacts.count(),
    byName:byName.status, byNameId:byName.providerId,
    byPhone:byPhone.providerId, byEmail:byEmail.providerId,
    promotedOk:promoted.ok===true&&promoted.created===true,
    peopleAfterPromotion:PEOPLE.length,
    linked:person?.contactId==='native-1',
    carriedPhone:person?.phone==='555-111-2222',
    stillIndexed:window.HearthIdentity.appleContacts.count()
  };
})()`);
check('Contact access indexes the address book for recognition and adds nobody to My Folks; one promotion adds exactly one person',
  contactAccess.people===0 && contactAccess.indexed===2
  && contactAccess.promotedOk && contactAccess.peopleAfterPromotion===1
  && contactAccess.linked && contactAccess.carriedPhone && contactAccess.stillIndexed===2
  && contactAccess.byName==='resolved' && contactAccess.byNameId==='native-1'
  && contactAccess.byPhone==='native-1' && contactAccess.byEmail==='native-1'
  && /aren’t added to My Folks|not added to My Folks/.test(contactAccess.consent)
  && /2 names/.test(contactAccess.outcome)
  && contactAccess.titleFocused && contactAccess.reverseTabContained, contactAccess);

// The plugin reports a refused read and an empty address book identically, so an empty
// result may not be presented as a finished import with nothing to do.
const contactsAccessEmpty = await evaluate(`(async () => {
  const projections=[];
  window.HearthIdentity.appleContacts.forget();
  window.Capacitor={Plugins:{Contacts:{
    checkPermissions:async()=>({contacts:'prompt'}),
    requestPermissions:async()=>({contacts:'granted'}),
    getContacts:async(options)=>{ projections.push(options?.projection||{}); return {contacts:[]}; }
  }}};
  hearthOpenContactsImport();
  const consent=document.getElementById('contactsImportBody')?.textContent||'';
  await hearthGrantContactAccess();
  const sheet=document.getElementById('contactsImportSheet');
  const result=sheet?.textContent||'';
  const canRetry=[...(sheet?.querySelectorAll('button')||[])].some(button=>/Try again/.test(button.textContent||''));
  hearthCloseContactsImport();
  return {consent,result,canRetry,
    askedForNote:projections.some(projection=>projection.note===true),
    askedForImage:projections.some(projection=>projection.image===true)};
})()`);
/* Two promises in one check. Notes still need an entitlement Hearth does not have, and
   asking for them makes iOS refuse the whole enumeration. Photos are new: an index built to
   recognise names has no use for faces, and reading them would be copying the address book
   rather than indexing it. */
check('A contact read that returns nothing asks iOS for no notes and no photos, never claims the address book is empty, and keeps a way back', contactsAccessEmpty.askedForNote===false && contactsAccessEmpty.askedForImage===false && !/notes/.test(contactsAccessEmpty.consent) && /didn’t find any names/.test(contactsAccessEmpty.result) && contactsAccessEmpty.canRetry, contactsAccessEmpty);

const reachOutStateSafety = await evaluate(`(() => {
  closeHearthReview(); closeFollowUp();
  const personId=PEOPLE[0]?.id;
  PLANS=[{id:'reach-state-test',personId,what:'Reach out',when:'This week',planKind:'reach_out_intention',state:'reach_out_later',stateLog:[],done:false,planned:Date.now()}]; savePlans(); renderPeople();
  completePlan('reach-state-test'); answerReachOutPlan('reach-state-test','connected');
  const beforeClose=PLANS[0].stateLog.filter(item=>item.state==='completed').length;
  closeHearthReview();
  const afterClose=PLANS[0].stateLog.filter(item=>item.state==='completed').length;
  PLANS=[{id:'reach-wait-test',personId,what:'Reach out',when:'This week',planKind:'reach_out_intention',state:'waiting_for_reply',stateLog:[],done:false,planned:Date.now()}]; savePlans();
  const queued=buildGentleNotificationQueue().some(item=>item.relatedId==='reach-wait-test');
  return {beforeClose,afterClose,queued};
})()`);
check('Reach-out outcomes are idempotent and waiting states do not schedule another reach-out reminder', reachOutStateSafety.beforeClose===1 && reachOutStateSafety.afterClose===1 && reachOutStateSafety.queued===false, reachOutStateSafety);

/* What the old bulk import protected against, kept — but now at the one place a person is
   actually created. Duplication is the failure that matters most here: it puts half a
   relationship's history on one record and half on another, and the user cannot see it. */
const promotionSafety = await evaluate(`(async () => {
  PEOPLE=[{id:1,name:'Existing Person',cat:'friends',meta:'Friend',intent:'maintain',why:'Already here',warmth:1,phone:'',email:'',contactPhones:[{number:'+1 (555) 333-4444'}],contactEmails:[],details:['Something they wrote'],dates:[]}]; nextId=2; save();
  const services=window.HearthIdentity;
  services.appleContacts.forget();
  services.appleContacts.seed([
    {contactId:'native-secondary',name:'Duplicate Contact',phone:'5553334444'},
    {contactId:'native-new',name:'New Contact'},
    {contactId:'native-same-name',name:'Existing Person'}
  ],{status:'granted'});

  // Same number as someone already here: link, never a second person.
  const linked=services.people.promoteIdentity(services.appleContacts.get('native-secondary'),{reason:'Wants to see them this month.'});
  const deduped={count:PEOPLE.length,contactId:PEOPLE[0]?.contactId,created:linked.created};

  // A shared name is a question, not a merge and not a duplicate.
  const nameClash=services.people.promoteIdentity(services.appleContacts.get('native-same-name'),{reason:'Wants to reconnect with them.'});
  const askedFirst=nameClash.ok===false&&nameClash.reason==='possible_duplicate'&&PEOPLE.length===1;

  // A real promotion, then letting them go: archived here, untouched in Contacts.
  const promoted=services.people.promoteIdentity(services.appleContacts.get('native-new'),{reason:'Promised to help them move.'});
  const contactsBefore=JSON.stringify(services.appleContacts.identities());
  const demoted=services.people.demote(promoted.personId,{reason:'Not tending this one.'});
  const stillStored=PEOPLE.find(person=>String(person.id)===String(promoted.personId));
  const letGo={
    ok:demoted.ok,
    goneFromFolks:!PEOPLE.filter(person=>!person.archived).some(person=>String(person.id)===String(promoted.personId)),
    recordKept:!!stillStored&&stillStored.archived===true,
    contactUntouched:JSON.stringify(services.appleContacts.identities())===contactsBefore,
    stillRecognisable:services.registry.search('New Contact').status==='resolved'
  };

  // Revoking access keeps everyone, and the write survives a reload.
  services.appleContacts.forget();
  const afterRevoke={people:PEOPLE.length,indexed:services.appleContacts.count(),
    persisted:JSON.parse(localStorage.getItem('fireside_people')||'[]').length};
  delete window.Capacitor;
  return {deduped,askedFirst,letGo,afterRevoke};
})()`);
check('Promotion links rather than duplicates, asks before a name clash, and letting someone go leaves their contact alone',
  promotionSafety.deduped.count===1 && promotionSafety.deduped.contactId==='native-secondary' && promotionSafety.deduped.created===false
  && promotionSafety.askedFirst
  && promotionSafety.letGo.ok && promotionSafety.letGo.goneFromFolks && promotionSafety.letGo.recordKept
  && promotionSafety.letGo.contactUntouched && promotionSafety.letGo.stillRecognisable
  && promotionSafety.afterRevoke.people===2 && promotionSafety.afterRevoke.indexed===0 && promotionSafety.afterRevoke.persisted===2,
  promotionSafety);

/* The archive sheet and the domain used to be two ways to reach one state, and only the
   rarer one recorded why. This drives the actual UI — the sheet the user taps — and asserts
   on the things only the domain operation does, which is how it proves the two are now one. */
const uiArchivePath = await evaluate(`(async () => {
  PEOPLE=[]; nextId=1; save();
  const services=window.HearthIdentity;
  services.appleContacts.forget();
  services.appleContacts.seed([{contactId:'ui-archive-1',name:'Sheet Archived'}],{status:'granted'});
  const promoted=services.people.promoteIdentity(services.appleContacts.get('ui-archive-1'),{reason:'Promised to help them move.'});
  const contactsBefore=JSON.stringify(services.appleContacts.identities());

  // A number, the way the card's own button passes it — the sheet matches ids strictly.
  openRemovePersonSheet(Number(promoted.personId));
  await new Promise(resolve=>requestAnimationFrame(resolve));
  confirmArchivePerson();
  await new Promise(resolve=>requestAnimationFrame(resolve));

  const record=PEOPLE.find(person=>String(person.id)===String(promoted.personId));
  const persisted=JSON.parse(localStorage.getItem('fireside_people')||'[]')
    .find(person=>String(person.id)===String(promoted.personId));
  return {
    archived:record?.archived===true,
    // Only the domain operation writes this, so its presence is the proof of the route taken.
    reasonRecorded:typeof record?.archivedReason==='string'&&record.archivedReason.length>0,
    identitiesKept:(record?.identities||[]).length===1,
    goneFromFolks:!PEOPLE.filter(person=>!person.archived).some(person=>String(person.id)===String(promoted.personId)),
    persistedArchived:persisted?.archived===true,
    contactUntouched:JSON.stringify(services.appleContacts.identities())===contactsBefore,
    stillRecognisable:services.registry.search('Sheet Archived').status==='resolved'
  };
})()`);
check('Archiving from the person sheet goes through the one domain operation, keeping identity links and the contact',
  uiArchivePath.archived && uiArchivePath.reasonRecorded && uiArchivePath.identitiesKept
  && uiArchivePath.goneFromFolks && uiArchivePath.persistedArchived
  && uiArchivePath.contactUntouched && uiArchivePath.stillRecognisable, uiArchivePath);

const groupPersonRemoval = await evaluate(`(() => {
  PEOPLE=[
    {id:81,name:'Group One',cat:'friends',intent:'maintain',details:[],dates:[]},
    {id:82,name:'Group Two',cat:'friends',intent:'maintain',details:[],dates:[]}
  ]; nextId=83; save(); GROUPS=[]; localStorage.removeItem('hearth_groups_v1');
  const created=HearthGroups.create('Removal test',[81,82]).group;
  const originalSafeSet=window.hearthSafeSet;
  window.hearthSafeSet=(key,value)=>key==='hearth_groups_v1'?false:originalSafeSet(key,value);
  const failed=deletePersonCascade(81);
  const afterFailure={people:PEOPLE.length,members:HearthGroups.activeMemberIds(HearthGroups.get(created.id)).length};
  window.hearthSafeSet=(key,value)=>key==='fireside_people'?false:originalSafeSet(key,value);
  const failedPeopleWrite=deletePersonCascade(81);
  const afterPeopleFailure={people:PEOPLE.length,members:HearthGroups.activeMemberIds(HearthGroups.get(created.id)).length,storedPeople:JSON.parse(localStorage.getItem('fireside_people')||'[]').length};
  window.hearthSafeSet=originalSafeSet;
  const removed=deletePersonCascade(81);
  const group=HearthGroups.get(created.id);
  return {failed,afterFailure,failedPeopleWrite,afterPeopleFailure,removed,people:PEOPLE.map(person=>person.id),groupState:group.state,members:HearthGroups.activeMemberIds(group).map(String)};
})()`);
check('Person removal is atomic across Group and Person writes without deleting the Group', groupPersonRemoval.failed===false && groupPersonRemoval.afterFailure.people===2 && groupPersonRemoval.afterFailure.members===2 && groupPersonRemoval.failedPeopleWrite===false && groupPersonRemoval.afterPeopleFailure.people===2 && groupPersonRemoval.afterPeopleFailure.storedPeople===2 && groupPersonRemoval.afterPeopleFailure.members===2 && groupPersonRemoval.removed===true && !groupPersonRemoval.people.includes(81) && groupPersonRemoval.groupState==='active' && groupPersonRemoval.members.join('|')==='82', groupPersonRemoval);

// Show Up is a new intention every time. An existing same-person plan remains untouched,
// and Hearth-authored defaults now lead with Lunch.
const multipleIntentions = await evaluate(`(async () => {
  PEOPLE=[
    {id:901,name:'Maya Chen',cat:'friends',meta:'Friend',intent:'maintain',why:'Keep close',details:[],dates:[]},
    {id:902,name:'Alex Rivera',cat:'friends',meta:'Friend',intent:'maintain',why:'Keep close',details:[],dates:[]}
  ]; nextId=903; save();
  const existing={id:'same-person-existing',personId:901,activity:'Walk',what:'Walk with Maya',when:'This week',state:'reach_out_later',done:false,planned:Date.now()-1000};
  PLANS=[existing];savePlans();renderPeople();
  const oldAvailable=window.hearthCalendar.available;
  const oldOpen=window.HearthCalendarSurface.open;
  localStorage.setItem('hearth_calendar_context','on');
  window.hearthCalendar.available=()=>true;
  window.HearthCalendarSurface.open=options=>{options.onPick(Date.now()+2*86400000);return true;};
  openShowUpSheet(901);
  const freshTitle=document.getElementById('showUpTitle').textContent;
  document.querySelector('[data-showup="choice-maketime"]').click();
  const activityLabels=[...document.querySelectorAll('[data-showup="pick-activity"]')].map(button=>button.textContent.trim());
  const selected=document.querySelector('[data-showup="pick-activity"].selected')?.textContent.trim()||'';
  document.querySelector('[data-showup="maketime-continue"]').click();
  await new Promise(resolve=>setTimeout(resolve,30));
  document.querySelector('[data-showup="propose-keep-tending"]')?.click();
  await new Promise(resolve=>setTimeout(resolve,30));
  window.hearthCalendar.available=oldAvailable;
  window.HearthCalendarSurface.open=oldOpen;
  localStorage.setItem('hearth_calendar_context','off');
  const same=PLANS.filter(plan=>String(plan.personId)==='901');
  return {freshTitle,activityLabels,selected,count:same.length,existing:PLANS.find(plan=>plan.id==='same-person-existing'),ids:same.map(plan=>plan.id),stored:JSON.parse(localStorage.getItem('fireside_plans')||'[]').filter(plan=>String(plan.personId)==='901').length};
})()`);
check('Show Up starts a separate same-person intention and uses Lunch as the authored default', /* The activity list gained Coffee at its head (docs/DECISIONS.md, 2026-08-11) and this
   assertion still demanded Lunch in first position, so it had been failing ever since on
   a change it was never updated for. Lunch remains the authored *default* — which is
   what the check is named for and what `selected` proves — while the order is asserted
   in full, against the list the decision actually settled on. */
/How would you like to show up/.test(multipleIntentions.freshTitle) && JSON.stringify(multipleIntentions.activityLabels)===JSON.stringify(['Coffee','Lunch','Walk','Dinner','Call','Something else']) && multipleIntentions.selected==='Lunch' && multipleIntentions.count===2 && multipleIntentions.stored===2 && multipleIntentions.existing.activity==='Walk' && new Set(multipleIntentions.ids).size===2, multipleIntentions);

await evaluate(`location.reload(); true`);
await appReady();
await sleep(900);
const multipleIntentionsReload = await evaluate(`(() => ({same:PLANS.filter(plan=>String(plan.personId)==='901').length,ids:PLANS.filter(plan=>String(plan.personId)==='901').map(plan=>plan.id),cards:document.querySelectorAll('.lifecycle-plan-card').length}))()`);
check('Multiple same-person intentions survive reload as separate Tending cards', multipleIntentionsReload.same===2 && new Set(multipleIntentionsReload.ids).size===2 && multipleIntentionsReload.cards===2, multipleIntentionsReload);

const lifecycleEditAccess = await evaluate(`(async () => {
  go('home');renderPeople();
  const cards=[...document.querySelectorAll('.lifecycle-plan-card')];
  const firstId=cards[0].dataset.lifecyclePlanId,secondId=cards[1].dataset.lifecyclePlanId;
  const firstBefore=JSON.stringify(PLANS.find(plan=>String(plan.id)===firstId));
  cards[1].dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',button:0,clientX:120,clientY:240}));
  document.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:155,clientY:240}));
  await new Promise(resolve=>setTimeout(resolve,570));
  const movementCanceled=!document.getElementById('hearthLifecycleSheet').classList.contains('show');
  const target=[...document.querySelectorAll('.lifecycle-plan-card')].find(card=>card.dataset.lifecyclePlanId===secondId);
  target.focus();target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const keyboardOpened=document.getElementById('hearthLifecycleSheet').classList.contains('show')&&document.getElementById('hearthLifecycleSheet').dataset.mode==='edit';
  document.getElementById('hleActivity').value='Dinner';
  document.getElementById('hleDetails').value='Dinner near the park';
  document.getElementById('hearthLifecycleEditForm').requestSubmit();
  await new Promise(resolve=>setTimeout(resolve,80));
  const second=PLANS.find(plan=>String(plan.id)===secondId);
  const focusReturnedToEdited=document.activeElement?.dataset?.lifecyclePlanId===secondId;
  const siblingUnchanged=JSON.stringify(PLANS.find(plan=>String(plan.id)===firstId))===firstBefore;
  const displayed=[...document.querySelectorAll('.lifecycle-plan-card')].find(card=>card.dataset.lifecyclePlanId===secondId)?.textContent||'';
  const holdTarget=[...document.querySelectorAll('.lifecycle-plan-card')].find(card=>card.dataset.lifecyclePlanId===firstId);
  holdTarget.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',button:0,clientX:120,clientY:240}));
  await new Promise(resolve=>setTimeout(resolve,570));
  const holdOpened=document.getElementById('hearthLifecycleSheet').classList.contains('show')&&document.getElementById('hearthLifecycleSheet').dataset.mode==='edit';
  document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerType:'touch',clientX:120,clientY:240}));
  document.querySelector('[data-lifecycle-modal="close"]')?.click();
  const accessibleEdit=[...document.querySelectorAll('.lifecycle-plan-card .lifecycle-edit-action')].every(button=>button.tagName==='BUTTON'&&/Edit/.test(button.getAttribute('aria-label')||''));
  return {movementCanceled,keyboardOpened,holdOpened,focusReturnedToEdited,accessibleEdit,secondId,activity:second.activity,details:second.details,siblingUnchanged,displayed,visibleActions:[...document.querySelectorAll('.lifecycle-plan-card')].map(card=>card.querySelectorAll('.lifecycle-plan-actions button').length)};
})()`);
check('Movement cancels hold, hold/Enter/AT can edit, and stable-id editing preserves its sibling and focus', lifecycleEditAccess.movementCanceled && lifecycleEditAccess.keyboardOpened && lifecycleEditAccess.holdOpened && lifecycleEditAccess.focusReturnedToEdited && lifecycleEditAccess.accessibleEdit && lifecycleEditAccess.activity==='Dinner' && lifecycleEditAccess.details==='Dinner near the park' && lifecycleEditAccess.siblingUnchanged && /Dinner near the park/.test(lifecycleEditAccess.displayed) && lifecycleEditAccess.visibleActions.every(count=>count===2), lifecycleEditAccess);

const lifecycleClosures = await evaluate(`(async () => {
  const memoryBefore=HearthMemories.all().length;
  const now=Date.now();
  PLANS=[
    {id:'cancel-history',personId:901,activity:'Lunch',what:'Lunch with Maya',whenTimestamp:now+3600000,state:'confirmed',done:false,planned:now},
    {id:'missed-history',personId:901,activity:'Walk',what:'Walk with Maya',whenTimestamp:now-1,state:'confirmed',done:false,planned:now},
    {id:'group-happened',groupActivity:true,groupName:'Friends',personIds:[901,902],participantSnapshot:[{id:'901',name:'Maya Chen'},{id:'902',name:'Alex Rivera'}],activity:'Lunch',what:'Lunch together',whenTimestamp:now-1,state:'confirmed',done:false,planned:now}
  ];savePlans();renderPeople();
  const oldConfirm=window.confirm;window.confirm=()=>true;
  await HearthPlanLifecycle.cancelPlan('cancel-history');
  HearthPlanLifecycle.didNotHappen('missed-history');
  await HearthPlanLifecycle.happened('group-happened');
  const firstMemory=HearthMemories.all().find(memory=>memory.idempotencyKey==='completed-plan:group-happened');
  document.querySelector('[data-lifecycle-modal="finish"]')?.click();
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const completionFocus=document.activeElement?.id==='hearthEveningLegend';
  await HearthPlanLifecycle.happened('group-happened');
  const afterRetry=HearthMemories.all().filter(memory=>memory.idempotencyKey==='completed-plan:group-happened');
  const manualCopy=document.querySelector('[data-lifecycle-modal="manual"]')?.textContent||'';
  const speakOffered=!!document.querySelector('[data-lifecycle-modal="speak"]');
  document.querySelector('[data-lifecycle-modal="manual"]')?.click();
  await new Promise(resolve=>setTimeout(resolve,40));
  const fallback={manual:!!document.getElementById('hearthLifecycleReflection'),copy:manualCopy,speakOffered};
  const reflection=document.getElementById('hearthLifecycleReflection');reflection.value='We talked about the garden.';
  document.querySelector('[data-lifecycle-modal="save-reflection"]')?.click();
  const input=document.getElementById('hearthLifecycleMedia');
  const transfer=new DataTransfer();transfer.items.add(new File(['tiny-video'],'moment.mp4',{type:'video/mp4'}));
  input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,80));
  document.querySelector('[data-lifecycle-modal="remove-media"]')?.click();
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const removal={focused:document.activeElement===document.getElementById('hearthLifecycleMediaButton'),cleared:HearthMemories.find(firstMemory.id)?.photo===null};
  input.dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,80));
  const enriched=HearthMemories.find(firstMemory.id);
  document.querySelector('[data-lifecycle-modal="finish"]')?.click();
  PLANS.push({id:'long-history',personId:901,activity:'L'.repeat(120),what:'Long history containment',state:'released',outcome:'cancelled',done:true,planned:now});
  openPerson(901);
  const mayaHistory=document.getElementById('personPlanHistory')?.textContent||'';
  const historyNest=document.getElementById('personPlanHistory');
  const historyContained=!!historyNest&&historyNest.scrollWidth<=historyNest.clientWidth&&[...historyNest.querySelectorAll('.plan-history-name')].every(name=>name.scrollWidth<=name.clientWidth);
  closeSheet();openPerson(902);
  const alexHistory=document.getElementById('personPlanHistory')?.textContent||'';
  closeSheet();window.confirm=oldConfirm;
  return {
    cancel:{state:PLANS.find(plan=>plan.id==='cancel-history').state,outcome:PLANS.find(plan=>plan.id==='cancel-history').outcome},
    missed:{state:PLANS.find(plan=>plan.id==='missed-history').state,outcome:PLANS.find(plan=>plan.id==='missed-history').outcome},
    memoryDelta:HearthMemories.all().length-memoryBefore,count:afterRetry.length,text:firstMemory.text,people:firstMemory.personIds,scope:firstMemory.scope,
    fallback,completionFocus,removal,enriched:{text:enriched.text,mediaType:enriched.mediaType,video:/^data:video\\/mp4;base64,/.test(enriched.photo||'')},
    mayaHistory,alexHistory,historyContained,openIds:(typeof tendingOpenPlans==='function'?tendingOpenPlans():[]).map(plan=>plan.id)
  };
})()`);
check('Cancel and didn’t-happen close as profile-history outcomes without creating memories', lifecycleClosures.cancel.state==='released' && lifecycleClosures.cancel.outcome==='cancelled' && lifecycleClosures.missed.state==='completed' && lifecycleClosures.missed.outcome==='did_not_happen' && !lifecycleClosures.openIds.includes('cancel-history') && !lifecycleClosures.openIds.includes('missed-history') && /Canceled/.test(lifecycleClosures.mayaHistory) && /Didn’t happen/.test(lifecycleClosures.mayaHistory), lifecycleClosures);
check('How’d it go writes one factual multi-person Memory idempotently before closing the plan', lifecycleClosures.memoryDelta===1 && lifecycleClosures.count===1 && lifecycleClosures.text==='Lunch with Maya and Alex' && lifecycleClosures.people.map(String).sort().join('|')==='901|902' && lifecycleClosures.scope==='group' && /Happened/.test(lifecycleClosures.mayaHistory) && /Happened/.test(lifecycleClosures.alexHistory), lifecycleClosures);
check('Completion follow-up restores focus, offers writing the details with no word of a realtime voice, and enriches one Memory with removable media', lifecycleClosures.completionFocus && lifecycleClosures.fallback.manual && /Add what you remember to this memory\./.test(lifecycleClosures.fallback.copy) && !/realtime|not available|Nothing was sent/i.test(lifecycleClosures.fallback.copy) && !lifecycleClosures.fallback.speakOffered && lifecycleClosures.removal.focused && lifecycleClosures.removal.cleared && /Lunch with Maya and Alex/.test(lifecycleClosures.enriched.text) && /garden/.test(lifecycleClosures.enriched.text) && lifecycleClosures.enriched.mediaType==='video/mp4' && lifecycleClosures.enriched.video && lifecycleClosures.memoryDelta===1, lifecycleClosures);
check('Profile plan history contains adversarial long activity labels at mobile width', lifecycleClosures.historyContained, lifecycleClosures);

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
      hearth_groups_v1: JSON.stringify({version:1,groups:[{id:'restored-group',name:'Restored group',state:'active',createdAt:1,updatedAt:1,memberships:[]}]}),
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
  groups: window.HearthGroups.active().map(group=>group.name),
  staleEvents: localStorage.getItem('fireside_events'),
  onboarded: localStorage.getItem('hearth_has_onboarded'),
}))()`);
check('Restore replaces stale Hearth keys and restores the Group store', restoreReplacement.people === 0 && restoreReplacement.groups.join('|')==='Restored group' && restoreReplacement.staleEvents === null && restoreReplacement.onboarded === 'true', restoreReplacement);

/* ── What Hearth was told, on the surface it is supposed to reach ──────────────

   The defect this covers: life context was rendered into `#details`, an element carrying
   display:none since the first prototype commit. Every store-level test passed; nothing
   was ever visible. So this is checked in a real browser, against the real render path,
   by reading what a person would actually see. */
const contextSurface = await evaluate(`(() => {
  localStorage.clear();
  location.reload();
  return true;
})()`);
await appReady();
await sleep(1600);

const contextVisible = await evaluate(`(async () => {
  // A Hearth with two people and something told about each.
  PEOPLE = [
    {id:1,name:'Jenny Alvarez',cat:'friends',meta:'Friend',intent:'maintain',details:[],dates:[]},
    {id:2,name:'Sarah Nguyen',cat:'friends',meta:'Friend',intent:'maintain',details:[],dates:[]}
  ];
  nextId = 3; save();
  const DAY=86400000;
  const soon=new Date(Date.now()+7*DAY);
  const soonDate=[soon.getFullYear(),String(soon.getMonth()+1).padStart(2,'0'),String(soon.getDate()).padStart(2,'0')].join('-');
  window.HearthLifeContext.record({kind:'life_event',personIds:['1'],text:'Jenny is moving in September',occurredOn:soonDate});
  window.HearthLifeContext.record({kind:'fact',personIds:['1'],text:'Starting a new job afterward'});
  window.HearthLifeContext.record({kind:'preference',personIds:['2'],text:'Sarah loves Korean food'});
  PLANS=[{id:'knowledge-plan',personId:1,activity:'Museum afternoon',what:'Museum afternoon with Jenny',when:'Next week',state:'reach_out_later',done:false,planned:Date.now()}];
  savePlans();
  COMMITMENTS=[{id:'knowledge-promise',personId:1,owedToPersonId:1,personName:'Jenny Alvarez',text:'bring her borrowed field guide',kind:'promise',dueAt:Date.now()+40*DAY,made:Date.now(),status:'open'}];
  saveExtras();
  window.HearthCalendarStack.occurrences.recordInteraction({id:'knowledge-interaction',participantIds:['1'],title:'Garden path conversation',channel:null,occurredAt:Date.now()-DAY});

  openPerson(1);
  await new Promise(r=>setTimeout(r,120));
  const cover = document.getElementById('personBookCover');
  const coverText = cover ? cover.innerText : '';
  const coverShown = cover && cover.offsetParent !== null;
  const knowledge=document.getElementById('personKnowledge');
  const groups=[...knowledge.querySelectorAll('.person-knowledge-group')];
  const interactionRow=knowledge.querySelector('[data-person-interaction-id="knowledge-interaction"]');
  const unknownText=(interactionRow?.innerText||'').toLowerCase();

  return {
    coverShown: !!coverShown,
    showsMove: coverText.includes('Jenny is moving in September'),
    showsJob: coverText.includes('Starting a new job afterward'),
    leaksSarah: coverText.includes('Korean'),
    marksSource: coverText.toLowerCase().includes('you told hearth'),
    hasSeeAll: !!cover.querySelector('.cover-seeall'),
    planRows:document.querySelectorAll('#personPlanHistory .plan-history-row').length,
    groupDomains:groups.map(group=>group.dataset.personKnowledgeDomain),
    groupsVisible:groups.every(group=>getComputedStyle(group).display!=='none'),
    hostVisible:getComputedStyle(knowledge).display!=='none',
    intentionShown:knowledge.innerText.includes('bring her borrowed field guide'),
    interactionShown:knowledge.innerText.includes('Garden path conversation'),
    opportunityShown:knowledge.innerText.includes('Jenny is moving in September'),
    unknownExplicit:unknownText.includes('how you connected wasn’t recorded'),
    unknownNotMeeting:!/(meeting|\\bmet\\b|\\bsaw\\b|in person)/.test(unknownText),
    // The containers that used to swallow this must be gone entirely.
    hiddenDetails: !!document.getElementById('details'),
    hiddenGoal: !!document.getElementById('sheetGoal')
  };
})()`);
check(
  'What Hearth was told is visible on the person cover, marked, and not leaked across people',
  contextVisible.coverShown && contextVisible.showsMove && contextVisible.showsJob
    && !contextVisible.leaksSarah && contextVisible.marksSource && contextVisible.hasSeeAll
    && !contextVisible.hiddenDetails && !contextVisible.hiddenGoal,
  contextVisible
);
check(
  'The person sheet shows one plan and one identifying record from each new canonical domain',
  contextVisible.planRows===1 && contextVisible.hostVisible && contextVisible.groupsVisible
    && contextVisible.groupDomains.join('|')==='intentions|interactions|opportunities'
    && contextVisible.intentionShown && contextVisible.interactionShown && contextVisible.opportunityShown,
  contextVisible
);
check(
  'An interaction with an unknown channel stays explicitly unknown on the person sheet',
  contextVisible.unknownExplicit && contextVisible.unknownNotMeeting,
  contextVisible
);

const contextCorrection = await evaluate(`(async () => {
  const knowledgeBefore=document.getElementById('personKnowledge').innerText;
  openPersonContext(1);
  await new Promise(r=>setTimeout(r,120));
  const sheet = document.getElementById('personContextSheet');
  const listed = sheet ? sheet.innerText : '';
  const rows = sheet ? sheet.querySelectorAll('.pc-item').length : 0;

  /* Correct one specific claim through the surface the user would use. Targeted by its
     text rather than by position: the rows are newest-first and two notes recorded in the
     same millisecond can order either way, which made an earlier version of this check
     correct whichever note happened to sort first and then assert about the other one. */
  const moveRow = [...sheet.querySelectorAll('.pc-item')]
    .find(row => row.innerText.includes('Jenny is moving in September'));
  const correctBtn = moveRow.querySelector('[data-pc-correct]');
  correctBtn.click();
  await new Promise(r=>setTimeout(r,120));
  const correctSheetUp = document.getElementById('contextCorrectSheet').classList.contains('show');
  document.getElementById('contextCorrectText').value = 'Jenny is moving in October';
  hearthSaveContextCorrection();
  await new Promise(r=>setTimeout(r,120));

  const current = window.HearthLifeContext.forPerson(1).map(n=>n.text);
  const everything = window.HearthLifeContext.all().length;
  const original=window.HearthLifeContext.all().find(n=>n.text==='Jenny is moving in September');
  const knowledgeAfter=document.getElementById('personKnowledge').innerText;

  // And let one go — again by name, for the same reason.
  const jobRow = [...document.getElementById('personContextSheet').querySelectorAll('.pc-item')]
    .find(row => row.innerText.includes('Starting a new job afterward'));
  const forgetBtn = jobRow.querySelector('[data-pc-forget]');
  const before = window.HearthLifeContext.forPerson(1).length;
  forgetBtn.click();
  await new Promise(r=>setTimeout(r,120));
  const after = window.HearthLifeContext.forPerson(1).length;

  closePersonContext();
  return {
    rows,
    listedMove: listed.includes('Jenny is moving in September'),
    correctSheetUp,
    correctedCurrent: current.includes('Jenny is moving in October'),
    oldGone: !current.includes('Jenny is moving in September'),
    originalSuperseded:original?.status==='superseded'&&Boolean(original?.supersededBy),
    knowledgeWasPresent:knowledgeBefore.includes('bring her borrowed field guide')&&knowledgeBefore.includes('Garden path conversation'),
    opportunityRefreshed:knowledgeAfter.includes('Jenny is moving in October')&&!knowledgeAfter.includes('Jenny is moving in September'),
    nothingDeleted: everything >= 4,
    letGoRemoved: after === before - 1
  };
})()`);
check(
  'Life context can be inspected, corrected, and let go — and a correction supersedes rather than erases',
  contextCorrection.rows >= 2 && contextCorrection.listedMove && contextCorrection.correctSheetUp
    && contextCorrection.correctedCurrent && contextCorrection.oldGone
    && contextCorrection.originalSuperseded && contextCorrection.knowledgeWasPresent
    && contextCorrection.opportunityRefreshed && contextCorrection.nothingDeleted && contextCorrection.letGoRemoved,
  contextCorrection
);

const knowledgeOmission = await evaluate(`(() => {
  const host=document.getElementById('personKnowledge');
  const has=domain=>Boolean(host.querySelector('[data-person-knowledge-domain="'+domain+'"]'));
  const savedCommitments=COMMITMENTS.slice();
  const occurrences=window.HearthCalendarStack.occurrences;

  COMMITMENTS=[];
  hearthRenderPersonKnowledge(1);
  const withoutIntentions={intentions:has('intentions'),interactions:has('interactions'),opportunities:has('opportunities')};

  COMMITMENTS=savedCommitments;
  occurrences.remove('knowledge-interaction');
  hearthRenderPersonKnowledge(1);
  const withoutInteractions={intentions:has('intentions'),interactions:has('interactions'),opportunities:has('opportunities')};

  occurrences.recordInteraction({id:'knowledge-interaction-restored',participantIds:['1'],title:'Garden path conversation',channel:null,occurredAt:Date.now()-86400000});
  const opportunityNote=HearthLifeContext.forPerson(1).find(note=>note.text==='Jenny is moving in October');
  HearthLifeContext.supersede(opportunityNote.id);
  hearthRenderPersonKnowledge(1);
  const withoutOpportunities={intentions:has('intentions'),interactions:has('interactions'),opportunities:has('opportunities')};

  COMMITMENTS=[];
  occurrences.remove('knowledge-interaction-restored');
  hearthRenderPersonKnowledge(1);
  const allAbsent={
    children:host.childElementCount,
    text:host.textContent.trim(),
    controls:host.querySelectorAll('button,input,select,textarea,a').length,
    sheetEmptyBlocks:document.querySelectorAll('#sheet .mb-empty, #sheet .plan-history-empty, #sheet .person-knowledge-empty').length
  };

  /* This probe emptied each domain by retiring the records the earlier checks seeded, and the
     later restore-isolation check needs person #1 to still have context of their own to prove
     a stranger's backup does not inherit it. Put a current note back, undated so it cannot
     surface as an opportunity and change what the checks above just measured. */
  HearthLifeContext.record({kind:'fact',personIds:['1'],text:'Jenny is moving in October'});

  return {withoutIntentions,withoutInteractions,withoutOpportunities,allAbsent};
})()`);
check(
  'Each empty knowledge domain disappears independently without hiding populated siblings',
  !knowledgeOmission.withoutIntentions.intentions && knowledgeOmission.withoutIntentions.interactions && knowledgeOmission.withoutIntentions.opportunities
    && knowledgeOmission.withoutInteractions.intentions && !knowledgeOmission.withoutInteractions.interactions && knowledgeOmission.withoutInteractions.opportunities
    && knowledgeOmission.withoutOpportunities.intentions && knowledgeOmission.withoutOpportunities.interactions && !knowledgeOmission.withoutOpportunities.opportunities,
  knowledgeOmission
);
check(
  'With every new domain absent, the host adds no empty block, invitation, or control',
  knowledgeOmission.allAbsent.children===0 && knowledgeOmission.allAbsent.text==='' && knowledgeOmission.allAbsent.controls===0
    && knowledgeOmission.allAbsent.sheetEmptyBlocks===1,
  knowledgeOmission.allAbsent
);

await send('Emulation.setDeviceMetricsOverride', {
  width:390,height:844,deviceScaleFactor:1,mobile:true,screenWidth:390,screenHeight:844
});
const personKnowledgeContainment = await evaluate(`(() => {
  const personId=3;
  PEOPLE.push({id:personId,name:'AlexandertheUnreasonablyLongSurname Rivera With Many Names',cat:'friends',meta:'Friend with a long profile description',intent:'maintain',details:[],dates:[]});
  for(let index=0;index<9;index++){
    HearthLifeContext.record({kind:'fact',personIds:[String(personId)],text:'A long piece of life context number '+index+' with several words Hearth is holding carefully'});
  }
  COMMITMENTS=Array.from({length:4},(_,index)=>({
    id:'long-intention-'+index,personId,owedToPersonId:null,personName:'AlexandertheUnreasonablyLongSurname Rivera',kind:'intention',status:'open',made:Date.now()-index,
    dueAt:Date.now()+(index+30)*86400000,
    text:'Remember the extraordinarilylongunbrokenwordthatmustwrapwithoutclipping while making room for a thoughtful multi word intention number '+index
  }));
  openPerson(personId);
  const sheet=document.getElementById('sheet');
  const host=document.getElementById('personKnowledge');
  const rows=[...host.querySelectorAll('.person-knowledge-row')];
  const texts=[...host.querySelectorAll('.person-knowledge-text')];
  const coverName=sheet.querySelector('.cover-name');
  const fits=element=>element.scrollWidth<=element.clientWidth+1;
  const wraps=element=>element.scrollHeight>parseFloat(getComputedStyle(element).lineHeight)*1.5;
  const before=sheet.scrollTop;sheet.scrollTop=sheet.scrollHeight;
  return {
    viewport:document.documentElement.clientWidth,
    documentFits:document.documentElement.scrollWidth<=document.documentElement.clientWidth,
    sheetFits:fits(sheet),hostFits:fits(host),rowsFit:rows.every(fits),coverNameFits:fits(coverName),
    nameWraps:wraps(coverName),intentionsWrap:texts.length===4&&texts.every(wraps),
    sheetOverflow:getComputedStyle(sheet).overflowY,
    tallerThanViewport:sheet.scrollHeight>sheet.clientHeight,
    scrollsVertically:sheet.scrollTop>before,
    controls:host.querySelectorAll('button,input,select,textarea,a').length
  };
})()`);
check(
  'At 390px, long person knowledge wraps without horizontal overflow and the sheet remains vertically scrollable',
  personKnowledgeContainment.viewport===390 && personKnowledgeContainment.documentFits && personKnowledgeContainment.sheetFits
    && personKnowledgeContainment.hostFits && personKnowledgeContainment.rowsFit && personKnowledgeContainment.coverNameFits
    && personKnowledgeContainment.nameWraps && personKnowledgeContainment.intentionsWrap
    && personKnowledgeContainment.sheetOverflow==='auto' && personKnowledgeContainment.tallerThanViewport
    && personKnowledgeContainment.scrollsVertically,
  personKnowledgeContainment
);
check('The informational person knowledge groups add no controls', personKnowledgeContainment.controls===0, personKnowledgeContainment);

await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
const personKnowledgeReducedMotion = await evaluate(`(() => {
  const elements=[document.getElementById('personKnowledge'),...document.querySelectorAll('#personKnowledge *')];
  return elements.map(element=>({
    className:element.className,
    animation:getComputedStyle(element).animationName,
    transition:getComputedStyle(element).transitionDuration
  }));
})()`);
check(
  'Person knowledge has no active animation or transition under reduced motion',
  personKnowledgeReducedMotion.every(item=>item.animation==='none'&&item.transition.split(',').every(value=>parseFloat(value)===0)),
  personKnowledgeReducedMotion
);
await send('Emulation.setEmulatedMedia', {features:[]});

/* ── A promise is not asked about before it is due ────────────────────────── */
const commitmentTiming = await evaluate(`(async () => {
  const DAY = 86400000;
  COMMITMENTS = [
    {id:'p-future',personId:1,personName:'Jenny Alvarez',text:'call her',kind:'promise',dueAt:Date.now()+3*DAY,made:Date.now(),status:'open'},
    {id:'i-now',personId:2,personName:'Sarah Nguyen',text:'call Sarah this week',kind:'intention',dueAt:Date.now(),made:Date.now()-DAY,status:'open'}
  ];
  saveExtras();
  go('home');
  renderFollowUp();
  await new Promise(r=>setTimeout(r,150));
  const card = document.getElementById('tendingFollowUp');
  const asked = card ? card.innerText : '';
  const tending = document.getElementById('people').innerText + document.getElementById('peopleRest').innerText;
  return {
    asked,
    asksHowItWent: /how did it go/i.test(asked),
    asksTheIntention: asked.includes('You wanted to call Sarah this week'),
    mentionsFuturePromise: asked.includes('call her'),
    futureNotOnTending: !tending.includes('You told Jenny'),
    intentionOnTending: tending.includes('You wanted to')
  };
})()`);
check(
  'A promise due in three days is not asked about, and an intention is never described as a promise',
  !commitmentTiming.asksHowItWent && commitmentTiming.asksTheIntention
    && !commitmentTiming.mentionsFuturePromise && commitmentTiming.futureNotOnTending,
  commitmentTiming
);

const commitmentAnswer = await evaluate(`(async () => {
  const occurrencesBefore = window.HearthCalendarStack?.occurrences?.interactions?.(2)?.length ?? 0;
  answerCommitment('i-now','did');
  await new Promise(r=>setTimeout(r,150));
  const record = COMMITMENTS.find(c=>c.id==='i-now');
  const occurrencesAfter = window.HearthCalendarStack?.occurrences?.interactions?.(2)?.length ?? 0;
  return {
    status: record.status,
    outcome: record.outcome,
    noInteractionInvented: occurrencesAfter === occurrencesBefore
  };
})()`);
check(
  'Keeping an intention closes it without inventing a meeting that never happened',
  commitmentAnswer.status === 'closed' && commitmentAnswer.outcome === 'kept' && commitmentAnswer.noInteractionInvented,
  commitmentAnswer
);

/* ── The Journal ──────────────────────────────────────────────────────────────
   Tales gains a fifth section, and the day it shows has to be made of what Hearth
   already holds rather than of anything invented for the screen. */
const journalEmpty = await evaluate(`(async () => {
  go('tales');
  await new Promise(r=>setTimeout(r,200));
  setTalesTab('journal');
  renderTalesLibrary();
  const panel = document.getElementById('talesPanelJournal');
  const list = document.getElementById('talesJournalList');
  const tabs = [...document.querySelectorAll('#screen-tales .tales-library-tab')].map(b => b.textContent.trim());
  return {
    tabs,
    panelShown: panel.classList.contains('active') && !panel.hidden && getComputedStyle(panel).display !== 'none',
    othersHidden: [...document.querySelectorAll('#screen-tales .tales-library-panel')]
      .filter(p => p.id !== 'talesPanelJournal').every(p => getComputedStyle(p).display === 'none'),
    listRendered: list.innerText.trim().length > 0,
    text: list.innerText.trim(),
    addMemoryUntouched: document.querySelector('#screen-tales .tales-library-head button')?.getAttribute('onclick') || '',
    writeControl: document.querySelector('.tales-journal-write')?.textContent.trim() || '',
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`);
check(
  'Tales has a Journal section that opens, hides the others, and does not take over Add memory',
  journalEmpty.tabs.join(',') === 'People,Recent,Groups,Shared,Journal'
    && journalEmpty.panelShown && journalEmpty.othersHidden && journalEmpty.listRendered
    && /Nothing is kept until you write it/.test(journalEmpty.text)
    && journalEmpty.addMemoryUntouched === 'openTalesAddMemory()'
    && journalEmpty.writeControl === 'Write about a day'
    && journalEmpty.overflow === 0,
  journalEmpty
);

const journalWrite = await evaluate(`(async () => {
  const before = window.HearthJournal.all().length;
  openJournalEntry('2026-08-19');
  const sheetUp = document.getElementById('journalEntrySheet').classList.contains('show');
  const dayPrefilled = document.getElementById('journalEntryDay').value;
  document.getElementById('journalEntryText').value = 'A long call with Maya, then the walk home in the rain.';
  hearthSaveJournalEntry();
  await new Promise(r=>setTimeout(r,120));
  const list = document.getElementById('talesJournalList');
  return {
    sheetUp,
    dayPrefilled,
    sheetClosed: !document.getElementById('journalEntrySheet').classList.contains('show'),
    kept: window.HearthJournal.all().length - before,
    shows: list.innerText.includes('the walk home in the rain'),
    saysWhoWrote: list.innerText.includes('you wrote this'),
    /* Nothing became a Memory: one act, one home. */
    memoriesUnchanged: (window.HearthMemories?.all?.() || []).every(m => !/walk home in the rain/.test(m.text || '')),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`);
check(
  'A day the user writes about is kept, shown, and attributed to them without becoming a memory',
  journalWrite.sheetUp && journalWrite.dayPrefilled === '2026-08-19' && journalWrite.sheetClosed
    && journalWrite.kept === 1 && journalWrite.shows && journalWrite.saysWhoWrote
    && journalWrite.memoriesUnchanged && journalWrite.overflow === 0,
  journalWrite
);

const journalHolds = await evaluate(`(() => {
  /* Contact Hearth was already told about, on the same day. It has to appear as a record
     Hearth holds, never folded into the user's own words. */
  window.HearthCalendarStack.occurrences.recordInteraction({
    participantIds:['1'], occurredAt:new Date(2026,7,19,17,0,0).getTime(), channel:'phone', title:'Maya called'
  });
  renderTalesLibrary();
  const card = [...document.querySelectorAll('#talesJournalList .tj-day')]
    .find(node => node.innerText.includes('the walk home in the rain'));
  return {
    heading: card?.querySelector('.tj-held-label')?.textContent || '',
    line: card?.querySelector('.tj-held-line')?.textContent || '',
    entryStillSeparate: Boolean(card?.querySelector('.tj-entry')),
    correctable: Boolean(card?.querySelector('[data-journal-correct]'))
  };
})()`);
check(
  'A day shows what Hearth already had for it, said as Hearth’s record and kept apart from the user’s words',
  /already had/i.test(journalHolds.heading) && /by phone/.test(journalHolds.line)
    && journalHolds.entryStillSeparate && journalHolds.correctable,
  journalHolds
);

const journalCorrect = await evaluate(`(async () => {
  const target = document.querySelector('#talesJournalList [data-journal-correct]');
  const entryId = target.getAttribute('data-journal-correct');
  target.click();
  await new Promise(r=>setTimeout(r,80));
  const title = document.getElementById('journalEntryTitle').textContent;
  const prefilled = document.getElementById('journalEntryText').value;
  document.getElementById('journalEntryText').value = 'A long call with Maya, then the walk home in the sun.';
  hearthSaveJournalEntry();
  await new Promise(r=>setTimeout(r,120));
  const list = document.getElementById('talesJournalList').innerText;
  return {
    title,
    prefilled,
    original: window.HearthJournal.find(entryId)?.status,
    showsCorrected: list.includes('the walk home in the sun'),
    hidesOld: !list.includes('the walk home in the rain'),
    stillOneEntry: window.HearthJournal.active().filter(e => e.day === '2026-08-19').length
  };
})()`);
check(
  'Putting a day right replaces what is shown and retires the earlier version rather than erasing it',
  journalCorrect.title === 'Put this right'
    && /walk home in the rain/.test(journalCorrect.prefilled)
    && journalCorrect.original === 'superseded'
    && journalCorrect.showsCorrected && journalCorrect.hidesOld
    && journalCorrect.stillOneEntry === 1,
  journalCorrect
);

const journalLongDay = await evaluate(`(() => {
  window.HearthJournal.record({
    day:'2026-08-18',
    text:'A very long day, written out at length. '.repeat(30) + 'Unbrokenwordthatgoesonandonandonandonandonandonandonandon.',
    provenance:{source:'written'}
  });
  renderTalesLibrary();
  const screen = document.getElementById('screen-tales');
  const entry = document.querySelector('#talesJournalList .tj-entry-text');
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    /* Measured on the screen rather than on the panel: everything inside the Tales default
       shell reports a zero layout box in this environment, and has since long before the
       Journal — the People, Recent, Groups and Shared lists all do the same. The screen box
       is real, so this is the honest place to ask whether anything is pushing sideways. */
    screenOverflow: screen.scrollWidth - screen.clientWidth,
    /* An unbroken word is the case that actually overflows a narrow column. */
    wraps: entry ? getComputedStyle(entry).overflowWrap : '',
    preservesLineBreaks: entry ? getComputedStyle(entry).whiteSpace : ''
  };
})()`);
check(
  'A very long day with an unbroken word pushes nothing sideways at 390px',
  journalLongDay.overflow === 0 && journalLongDay.screenOverflow === 0
    && journalLongDay.wraps === 'anywhere' && journalLongDay.preservesLineBreaks === 'pre-wrap',
  journalLongDay
);

/* ── External context ─────────────────────────────────────────────────────────
   One fixture email, read into proposals, accepted by hand, and then visible on the
   surfaces Hearth already had. Nothing new is built here: the proof is that an outside
   message ends up in the Journal panel and on the person page, said as Hearth's own
   reading rather than as something the user told it. */
const externalRead = await evaluate(`(() => {
  const person = PEOPLE.find(p => String(p.id) === '1');
  person.email = 'jenny@example.com';
  save();

  const external = hearthExternalContext();
  external.register(HearthEmailSource.createFixtureEmailProvider({
    id: 'email',
    userAddresses: ['me@example.com'],
    messages: [
      {
        messageId: 'smoke-1', threadId: 'smoke-thread',
        from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
        date: new Date(2026, 8, 1, 9, 0, 0).getTime(),
        subject: 'Dinner next week',
        body: [
          'We are meeting September 10 at 6 PM.',
          'Can you send the photos by Friday?',
          "I'm starting a new job at Fathom.",
          'It was so good seeing you on Saturday.'
        ].join('\\n')
      },
      {
        messageId: 'smoke-2',
        from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
        date: new Date(2026, 8, 1, 10, 0, 0).getTime(),
        subject: 'thought', body: 'Maybe we should hang out sometime.'
      }
    ]
  }));

  const run = external.ingest();
  const held = external.pending({ limit: 50 });
  const loose = held.find(p => p.kind === 'plan' && p.certainty === 'ambiguous');
  return {
    status: run.status,
    kinds: held.map(p => p.kind + ':' + p.certainty).sort(),
    resolvedToJenny: held.every(p => p.personId === '1'),
    looseRefused: loose ? external.accept(loose.id).reason : 'no loose proposal',
    occurrencesBefore: window.HearthCalendarStack.occurrences.all().length
  };
})()`);
check(
  'A fixture email is read into proposals, and the vague one cannot be accepted',
  externalRead.status === 'read'
    && externalRead.kinds.join(',') === 'commitment:explicit,journal:explicit,person_context:explicit,plan:ambiguous,plan:explicit'
    && externalRead.resolvedToJenny
    && externalRead.looseRefused === 'ambiguous_interpretation',
  externalRead
);

const externalAccepted = await evaluate(`(async () => {
  const external = hearthExternalContext();
  const accepted = external.pending({ limit: 50 })
    .filter(p => p.acceptable)
    .map(p => ({ kind: p.kind, result: external.accept(p.id) }));

  setTalesTab('journal');
  renderTalesLibrary();
  await new Promise(r => setTimeout(r, 120));
  const list = document.getElementById('talesJournalList');
  const card = [...list.querySelectorAll('.tj-day')]
    .find(node => node.innerText.includes('Jenny Alvarez wrote'));

  const scheduled = window.HearthCalendarStack.occurrences.scheduled({
    from: new Date(2026, 8, 1).getTime(), to: new Date(2026, 8, 30).getTime()
  });
  return {
    accepted: accepted.map(a => a.kind + ':' + (a.result.ok ? a.result.store : a.result.reason)).sort(),
    stillPending: external.pending({ limit: 50 }).length,
    journalShown: !!card,
    journalSaysComposed: card ? card.innerText.includes('Hearth put this together') : false,
    scheduledTitles: scheduled.map(o => o.title),
    scheduledProvenance: scheduled.map(o => o.provenance && o.provenance.sourceType),
    reachesCalendar: window.HearthCalendarStack.occurrences.linkable()
      .filter(o => o.provenance && o.provenance.sourceType === 'external').length,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`);
check(
  'Accepting changes canonical Hearth state, and Tales shows the day as Hearth’s own composition',
  externalAccepted.accepted.join(',') === 'commitment:commitments,journal:journal,person_context:life_context,plan:occurrences'
    && externalAccepted.stillPending === 1
    && externalAccepted.journalShown && externalAccepted.journalSaysComposed
    && externalAccepted.scheduledTitles.includes('Dinner next week')
    && externalAccepted.scheduledProvenance.includes('external')
    && externalAccepted.reachesCalendar === 0
    && externalAccepted.overflow === 0,
  externalAccepted
);

const externalOnPerson = await evaluate(`(async () => {
  openPerson(1);
  await new Promise(r => setTimeout(r, 140));
  const knowledge = document.getElementById('personKnowledge');
  openPersonContext(1);
  await new Promise(r => setTimeout(r, 140));
  const sheet = document.getElementById('personContextSheet');
  const emailed = [...sheet.querySelectorAll('.pc-item')]
    .find(row => row.innerText.includes('starting a new job at Fathom'));
  const written = [...sheet.querySelectorAll('.pc-item')]
    .find(row => row.innerText.includes('Jenny is moving in October'));
  const result = {
    intentionShown: knowledge.innerText.includes('send the photos'),
    planRows: document.querySelectorAll('#personPlanHistory .plan-history-row').length,
    emailedSource: emailed ? emailed.querySelector('.pc-meta').innerText : '',
    writtenSource: written ? written.querySelector('.pc-meta').innerText : '',
    correctable: emailed ? !!emailed.querySelector('[data-pc-correct]') : false,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
  closePersonContext();
  await new Promise(r => setTimeout(r, 120));
  return result;
})()`);
check(
  'The person page shows what the email brought, and never says the user told Hearth it',
  externalOnPerson.intentionShown
    && /from an email you received/i.test(externalOnPerson.emailedSource)
    && !/you told hearth/i.test(externalOnPerson.emailedSource)
    && /you (told hearth|wrote this)/i.test(externalOnPerson.writtenSource)
    && !/from an email/i.test(externalOnPerson.writtenSource)
    && externalOnPerson.correctable
    && externalOnPerson.overflow === 0,
  externalOnPerson
);

/* ── Proactive Tending ─────────────────────────────────────────────────────────
   Three things Hearth can now raise on its own, each proved to the point a user would
   actually meet it: an email nobody has answered, a promise coming due, and the end of a
   day. The claim under all three is the same — Hearth decided this deserved attention, it
   said so on the surface the user already opens, and answering it made it go away. */

/* Scenario 1 — an email Hearth read, surfaced, answered, and turned into a real plan.

   The whole arc in one evaluation: Phase 08 reads a fixture message into a proposal, Phase
   09 puts it on Tending as something a person can answer, the answer runs Phase 08's own
   acceptance, and what comes back is a canonical occurrence rather than a second copy of
   an email. The date is computed two days out so the plan lands inside the attention
   horizon whatever day this suite is run on. */
const proposalOnTending = await evaluate(`(async () => {
  const soon = new Date(Date.now() + 2 * 86400000);
  soon.setHours(18, 0, 0, 0);
  const spoken = soon.toLocaleString('en-US', { month: 'long' }) + ' ' + soon.getDate() + ' at 6 PM';

  const external = hearthExternalContext();
  external.register(HearthEmailSource.createFixtureEmailProvider({
    id: 'email-phase09',
    userAddresses: ['me@example.com'],
    messages: [{
      messageId: 'smoke-09', threadId: 'smoke-09-thread',
      from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
      date: Date.now() - 3600000,
      subject: 'Supper',
      body: 'Supper is on ' + spoken + '.'
    }]
  }));
  external.ingest({ provider: 'email-phase09' });

  go('home');
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  const rowFor = () => [...document.querySelectorAll('[data-proposal-id]')]
    .find(node => /Supper is on/.test(node.innerText));
  const row = rowFor();
  // A question waiting for an answer is a Today card since Phase 18, or a row when Today is full.
  const label = row ? row.querySelector('.today-kicker, .tc-label').textContent : '';
  const line = row ? row.querySelector('.today-line, .tc-line').textContent : '';
  const addBtn = row ? row.querySelector('[data-proposal-accept]') : null;
  const usesJargon = /proposal|candidate|canonical|attention item|mutation/i.test(document.getElementById('screen-home').innerText);
  const occurrencesBefore = window.HearthCalendarStack.occurrences.all().length;

  addBtn.click();
  await new Promise(r => setTimeout(r, 160));

  const gone = !rowFor();
  const created = window.HearthCalendarStack.occurrences.all()
    .filter(o => (o.provenance || {}).sourceType === 'external' && /Supper/i.test(o.title || ''));
  const scheduled = window.HearthCalendarStack.occurrences.scheduled({
    from: Date.now(), to: Date.now() + 7 * 86400000, limit: 20
  }).filter(o => /Supper/i.test(o.title || ''));

  renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  const nowShownAsPlan = [...document.querySelectorAll('[data-occurrence-id]')]
    .some(node => /Supper/i.test(node.innerText));

  return {
    surfaced: !!row, label, line, offeredAdd: !!addBtn, usesJargon, gone,
    createdCount: created.length, occurrencesBefore,
    createdIsDraft: created[0] ? created[0].lifecycleStatus : null,
    reachesCalendar: created[0] ? Number(!!(created[0].calendarWrite && created[0].calendarWrite.eventId)) : 0,
    scheduledCount: scheduled.length, nowShownAsPlan,
    stillPending: external.pending({ limit: 50 }).some(pr => pr.itemId.includes('smoke-09'))
  };
})()`);
check(
  'An email Hearth read reaches Tending as something a person can answer, in plain words',
  proposalOnTending.surfaced
    && /From an email Jenny sent you/.test(proposalOnTending.label)
    && /Supper is on/.test(proposalOnTending.line)
    && proposalOnTending.offeredAdd
    && !proposalOnTending.usesJargon,
  proposalOnTending
);
check(
  'Accepting it retires the question and writes one canonical plan that reaches no calendar',
  proposalOnTending.gone
    && proposalOnTending.createdCount === 1
    && proposalOnTending.createdIsDraft === 'draft'
    && proposalOnTending.reachesCalendar === 0
    && proposalOnTending.scheduledCount === 1
    && proposalOnTending.nowShownAsPlan
    && !proposalOnTending.stillPending,
  proposalOnTending
);

/* Scenario 2 — a promise coming due, answered through the flow that already existed.

   Nothing new resolves a commitment here. "Done" is the same mutation "I did" has always
   been; what Phase 09 changed is that the promise was chosen by one model rather than by
   whichever loop ran first, and what Phase 18 changed is that a promise due today is a card
   for today with its answer on it, rather than a row that opened a question at the top of
   the page. The on-screen brief it used to be checked against was retired in Phase 18. */
const commitmentOnTending = await evaluate(`(async () => {
  const person = PEOPLE.find(p => !p.archived);
  COMMITMENTS.push({
    id: 'phase09-due', personId: person.id, owedToPersonId: person.id, personName: person.name,
    text: 'drop off the book', kind: 'promise', status: 'open',
    made: Date.now() - 86400000, dueAt: Date.now() + 3600000
  });
  saveExtras();
  go('home');
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  const rowFor = () => document.querySelector('#screen-home [data-commitment-id="phase09-due"]');
  const row = rowFor();
  const line = row ? (row.querySelector('.today-line, .tc-line')?.textContent || '') : '';
  const kicker = row ? (row.querySelector('.today-kicker, .tc-label')?.textContent || '') : '';
  // Read before answering: the answer redraws Tending, and the card it replaces is detached.
  const today = !!row?.closest('#people');
  row.querySelector('[data-today-action="done"]').click();
  await new Promise(r => setTimeout(r, 160));
  const answered = document.getElementById('tendingFollowUp').innerText;
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  const record = COMMITMENTS.find(c => c.id === 'phase09-due');
  return {
    surfaced: !!row, today, line, kicker, answered,
    status: record ? record.status : null,
    gone: !rowFor(),
    stillOnScreen: /drop off the book/.test(document.getElementById('screen-home').innerText)
  };
})()`);
check(
  'A promise coming due reaches Today on Tending, says why, and answering it is the flow that already existed',
  commitmentOnTending.surfaced && commitmentOnTending.today
    && /You told .* you’d drop off the book/.test(commitmentOnTending.line)
    && /Due today/i.test(commitmentOnTending.kicker)
    && /off your mind/.test(commitmentOnTending.answered),
  commitmentOnTending
);
check(
  'Resolving the promise removes it from Tending entirely',
  commitmentOnTending.status === 'closed' && commitmentOnTending.gone && !commitmentOnTending.stillOnScreen,
  commitmentOnTending
);

/* Scenario 3 — the end of a day, at a simulated evening.

   The clock is injected by rebuilding the projection Tending reads, which is the same seam
   every store in Hearth already uses: the surface reads the installed singleton, so handing
   it one built on a fixed evening is not a test hook in production code. Nothing about the
   suite's real wall clock is relied on. */
const journalInvitation = await evaluate(`(async () => {
  const real = window.HearthAttention;
  const evening = new Date(); evening.setHours(19, 30, 0, 0);
  const day = evening.getFullYear() + '-' + String(evening.getMonth() + 1).padStart(2, '0')
    + '-' + String(evening.getDate()).padStart(2, '0');

  const atEvening = () => {
    window.HearthAttention = window.HearthAttentionModel.createAttentionProjection({
      store: window.HearthAttentionState,
      getPeople: () => PEOPLE,
      getCommitments: () => COMMITMENTS.filter(c => c.status === 'open'),
      getOccurrences: () => window.HearthCalendarStack.occurrences,
      opportunities: null,
      proposals: hearthExternalContext(),
      journalEntries: window.HearthJournal,
      now: () => evening.getTime()
    });
  };

  go('home');
  atEvening(); renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  const rowFor = () => document.querySelector('[data-journal-day="' + day + '"]');
  const invited = rowFor();
  const line = invited ? invited.querySelector('.tc-line').textContent : '';
  const entriesBefore = window.HearthJournal.forDay(day).length;

  /* Morning is not the time to ask somebody about their day. */
  window.HearthAttention = window.HearthAttentionModel.createAttentionProjection({
    store: window.HearthAttentionState, getPeople: () => PEOPLE, getCommitments: () => [],
    getOccurrences: () => window.HearthCalendarStack.occurrences,
    journalEntries: window.HearthJournal,
    now: () => { const m = new Date(evening); m.setHours(9, 0, 0, 0); return m.getTime(); }
  });
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  const inTheMorning = !!rowFor();

  atEvening(); renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  rowFor().querySelector('[data-attention-dismiss]').click();
  await new Promise(r => setTimeout(r, 160));
  const afterDismiss = !!rowFor();

  /* A reload must not bring it back: the answer is on the device, not in this page. */
  window.HearthAttentionState.reload();
  atEvening(); renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  const afterReload = !!rowFor();
  const stored = JSON.parse(localStorage.getItem('hearth_attention_v1') || '{}');

  window.HearthAttention = real;
  renderPeople();
  return {
    invited: !!invited, line, inTheMorning, afterDismiss, afterReload,
    entriesBefore, entriesAfter: window.HearthJournal.forDay(day).length,
    dismissalStored: (stored.dismissed || []).some(d => d.id === 'journal_invitation:' + day)
  };
})()`);
check(
  'The end of a day is offered in the evening, and not in the morning',
  journalInvitation.invited
    && /Wanna tell me about your day\?/.test(journalInvitation.line)
    && !journalInvitation.inTheMorning,
  journalInvitation
);
check(
  'Declining it settles that day, survives a reload, and writes nothing into the Journal',
  !journalInvitation.afterDismiss && !journalInvitation.afterReload
    && journalInvitation.dismissalStored
    && journalInvitation.entriesBefore === 0 && journalInvitation.entriesAfter === 0,
  journalInvitation
);

/* Nothing about this is allowed to be loud. The queue is built from the same live state
   and must carry the promise once, from the canonical layer, and nothing Hearth noticed. */
const attentionRestraint = await evaluate(`(() => {
  const queue = buildGentleNotificationQueue();
  const forPromise = queue.filter(item => String(item.id || '').includes('phase09-due'));
  return {
    total: queue.length,
    duplicated: forPromise.length,
    carriesNoticed: queue.some(item => String(item.id || '').startsWith('opp-') || item.type === 'opportunity'),
    anchoredNotNow: queue.filter(item => item.type === 'attention')
      .every(item => Number.isFinite(item.scheduledFor)),
    routed: queue.filter(item => item.type === 'attention').every(item => !!item.route)
  };
})()`);
check(
  'A resolved promise is announced by nobody, and nothing noticed can reach the queue',
  attentionRestraint.duplicated === 0 && !attentionRestraint.carriesNoticed
    && attentionRestraint.anchoredNotNow && attentionRestraint.routed,
  attentionRestraint
);


/* ── Answering an email ────────────────────────────────────────────────────────
   Three messages from somebody Hearth knows, and the three ways a reply ends: sent,
   thrown away, and refused by the mail provider. What is being proved is not that a
   sheet opens — it is that the send is impossible until a person has read those exact
   words, that exactly one email leaves for one approval, and that a failure changes
   nothing at all.

   The provider is the deterministic fixture, registered with both runtimes: Phase 08
   reads the messages into proposals, Phase 10 replies through the same object. Every
   message is dated an hour ago so the rows land whatever day this suite runs on, and
   the rows already on Tending from earlier scenarios are dismissed first so the three
   under test are the only ones inside Tending's five-row cap. */
const replySetup = await evaluate(`(async () => {
  hearthAttention().surfaced({ limit: 25 }).forEach(item => hearthAttention().dismiss(item.id));

  const hour = 3600000;
  const provider = HearthEmailSource.createFixtureEmailProvider({
    id: 'email-phase10',
    userAddresses: ['me@example.com'],
    messages: [
      { messageId: 'p10-send', threadId: 'p10-thread-send',
        from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
        date: Date.now() - hour, subject: 'Thursday',
        body: 'Hey! Are we still good for dinner Thursday at 6?' },
      { messageId: 'p10-discard', threadId: 'p10-thread-discard',
        from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
        date: Date.now() - hour, subject: 'Coffee',
        body: 'Are we still good for coffee Tuesday at 5?' },
      { messageId: 'p10-fail', threadId: 'p10-thread-fail',
        from: 'Jenny Alvarez <jenny@example.com>', to: 'me@example.com',
        date: Date.now() - hour, subject: 'Brunch',
        body: 'Are we still good for brunch Sunday at 11?' }
    ]
  });
  window.__p10 = provider;
  hearthExternalContext().register(provider);
  hearthEmailReplies().registerProvider(provider);
  const run = hearthExternalContext().ingest({ provider: 'email-phase10' });

  go('home');
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  const rows = [...document.querySelectorAll('[data-attention-reply]')];
  return {
    ingested: run.status,
    rows: rows.length,
    offersReply: rows.length === 3,
    /* The Reply is offered on a reading Hearth could not accept — a bare hour is not a
       settled time — which is the point: answering somebody is not agreeing with what
       Hearth read. */
    unacceptableStillReplyable: hearthAttention().surfaced({ limit: 25 })
      .filter(item => item.source === 'proposal' && String(item.sourceId).length)
      .filter(item => item.replyable && !item.acceptable).length,
    sentBefore: provider.sent().length,
    jargon: /provider|idempotency|fingerprint|draft version/i.test(document.getElementById('screen-home').innerText)
  };
})()`);
check(
  'An email Hearth read offers a reply, and offers it without agreeing with what it read',
  replySetup.ingested === 'read' && replySetup.offersReply
    && replySetup.unacceptableStillReplyable === 3
    && replySetup.sentBefore === 0 && !replySetup.jargon,
  replySetup
);

/* Scenario 1 — the whole arc. Draft, edit, refuse, approve, send, once. */
const replySent = await evaluate(`(async () => {
  const rowFor = text => [...document.querySelectorAll('[data-attention-reply]')]
    .map(button => button.closest('[data-attention-id]'))
    .find(row => row && row.innerText.includes(text));

  const row = rowFor('dinner Thursday at 6');
  row.querySelector('[data-attention-reply]').click();
  await new Promise(r => setTimeout(r, 160));

  const sheet = document.getElementById('emailReplySheet');
  const box = document.getElementById('emailReplyBody');
  const opened = {
    visible: sheet.classList.contains('show'),
    title: document.getElementById('emailReplyTitle').textContent,
    to: document.getElementById('emailReplyTo').textContent,
    quote: document.getElementById('emailReplyQuote').textContent,
    body: box.value,
    /* Hearth wrote the frame and left the answer alone, because nobody told it what the
       answer was. */
    leavesTheAnswer: /Hearth has not answered this for you/.test(box.value),
    sendOffered: !document.getElementById('emailReplySend').hidden,
    approveOffered: !document.getElementById('emailReplyApprove').hidden,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };

  box.value = 'Hi Jenny,\\n\\nThursday still works on my end. See you at 6.\\n\\nTommy';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));

  const draftId = hearthEmailReplies().all()[0].id;
  /* Straight past the screen, with no approval anywhere: the refusal is in the runtime,
     not in the button. */
  const bypass = hearthEmailReplies().send(draftId);
  const afterEdit = {
    blocked: bypass.ok === false && bypass.reason,
    sentAfterBypass: window.__p10.sent().length,
    sendStillHidden: document.getElementById('emailReplySend').hidden,
    state: document.getElementById('emailReplyState').textContent
  };

  document.getElementById('emailReplyApprove').click();
  await new Promise(r => setTimeout(r, 60));
  const approved = {
    sendOffered: !document.getElementById('emailReplySend').hidden,
    approveGone: document.getElementById('emailReplyApprove').hidden,
    state: document.getElementById('emailReplyState').textContent
  };

  document.getElementById('emailReplySend').click();
  await new Promise(r => setTimeout(r, 120));
  const log = window.__p10.sent();
  const receipt = {
    sentCount: log.length,
    to: log[0] ? log[0].to : null,
    inReplyTo: log[0] ? log[0].inReplyTo : null,
    threadId: log[0] ? log[0].threadId : null,
    carriesTheWords: log[0] ? /Thursday still works on my end/.test(log[0].body) : false,
    state: document.getElementById('emailReplyState').textContent,
    error: document.getElementById('emailReplyError').textContent
  };

  await new Promise(r => setTimeout(r, 700));
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  const interactions = window.HearthCalendarStack.occurrences
    .interactions('1', { channels: ['email'] });

  openPerson(1);
  await new Promise(r => setTimeout(r, 160));
  const knowledge = document.getElementById('personKnowledge').innerText;
  closeSheet();
  await new Promise(r => setTimeout(r, 140));

  return {
    opened, afterEdit, approved, receipt,
    sheetClosed: !document.getElementById('emailReplySheet').classList.contains('show'),
    rowGone: !rowFor('dinner Thursday at 6'),
    othersRemain: document.querySelectorAll('[data-attention-reply]').length,
    interactionCount: interactions.length,
    interactionChannel: interactions[0] ? interactions[0].channel : null,
    interactionProvenance: interactions[0] ? interactions[0].provenance.sourceType : null,
    interactionAuthorship: interactions[0] ? interactions[0].provenance.authorship : null,
    reachesCalendar: window.HearthCalendarStack.occurrences.linkable()
      .filter(o => (o.provenance || {}).sourceType === 'email_reply').length,
    onPersonPage: /Email/.test(knowledge) && /Replied about Thursday/.test(knowledge),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`);
check(
  'Reply opens a draft addressed to the right person, with nothing answered on their behalf',
  replySent.opened.visible && /Reply to Jenny/.test(replySent.opened.title)
    && /jenny@example\.com/.test(replySent.opened.to)
    && /dinner Thursday at 6/.test(replySent.opened.quote)
    && replySent.opened.leavesTheAnswer
    && replySent.opened.approveOffered && !replySent.opened.sendOffered
    && replySent.opened.overflow === 0,
  replySent.opened
);
check(
  'An edited draft cannot be sent, from the screen or around it, until it is approved',
  replySent.afterEdit.blocked === 'approval_required'
    && replySent.afterEdit.sentAfterBypass === 0
    && replySent.afterEdit.sendStillHidden
    && /approve/i.test(replySent.afterEdit.state),
  replySent.afterEdit
);
check(
  'Approving those exact words is what offers the send',
  replySent.approved.sendOffered && replySent.approved.approveGone
    && /approved these exact words/i.test(replySent.approved.state),
  replySent.approved
);
check(
  'One approval sends exactly one reply, onto the same conversation',
  replySent.receipt.sentCount === 1
    && replySent.receipt.to === 'jenny@example.com'
    && replySent.receipt.inReplyTo === 'p10-send'
    && replySent.receipt.threadId === 'p10-thread-send'
    && replySent.receipt.carriesTheWords
    && /Sent/.test(replySent.receipt.state)
    && replySent.receipt.error === '',
  replySent.receipt
);
check(
  'The answered message stops asking, the others do not, and the contact is in the history',
  replySent.sheetClosed && replySent.rowGone && replySent.othersRemain === 2
    && replySent.interactionCount === 1
    && replySent.interactionChannel === 'email'
    && replySent.interactionProvenance === 'email_reply'
    && /approved_by_user$/.test(replySent.interactionAuthorship || '')
    && replySent.reachesCalendar === 0
    && replySent.onPersonPage && replySent.overflow === 0,
  replySent
);

/* Scenario 2 — thrown away. Nothing sent, nothing recorded, and the row is still there
   to answer another day. */
const replyDiscarded = await evaluate(`(async () => {
  const rowFor = text => [...document.querySelectorAll('[data-attention-reply]')]
    .map(button => button.closest('[data-attention-id]'))
    .find(row => row && row.innerText.includes(text));

  const before = window.HearthCalendarStack.occurrences.interactions('1', { channels: ['email'] }).length;
  rowFor('coffee Tuesday at 5').querySelector('[data-attention-reply]').click();
  await new Promise(r => setTimeout(r, 160));

  const box = document.getElementById('emailReplyBody');
  const drafted = box.value.length > 0;
  box.value = 'Hi Jenny,\\n\\nSomething I will not send.\\n\\nTommy';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('emailReplyApprove').click();
  await new Promise(r => setTimeout(r, 60));
  const wasApproved = !document.getElementById('emailReplySend').hidden;

  document.getElementById('emailReplyDiscard').click();
  await new Promise(r => setTimeout(r, 160));

  renderPeople();
  await new Promise(r => requestAnimationFrame(r));
  return {
    drafted, wasApproved,
    closed: !document.getElementById('emailReplySheet').classList.contains('show'),
    sentCount: window.__p10.sent().length,
    interactionsAfter: window.HearthCalendarStack.occurrences.interactions('1', { channels: ['email'] }).length,
    before,
    rowStillThere: !!rowFor('coffee Tuesday at 5')
  };
})()`);
check(
  'A discarded reply sends nothing, records nothing, and leaves the message still answerable',
  replyDiscarded.drafted && replyDiscarded.wasApproved && replyDiscarded.closed
    && replyDiscarded.sentCount === 1
    && replyDiscarded.interactionsAfter === replyDiscarded.before
    && replyDiscarded.rowStillThere,
  replyDiscarded
);

/* Scenario 3 — the provider refuses. The one thing that must never happen here is Hearth
   saying it went. */
const replyFailed = await evaluate(`(async () => {
  const rowFor = text => [...document.querySelectorAll('[data-attention-reply]')]
    .map(button => button.closest('[data-attention-id]'))
    .find(row => row && row.innerText.includes(text));

  const before = window.HearthCalendarStack.occurrences.interactions('1', { channels: ['email'] }).length;
  rowFor('brunch Sunday at 11').querySelector('[data-attention-reply]').click();
  await new Promise(r => setTimeout(r, 160));

  const box = document.getElementById('emailReplyBody');
  box.value = 'Hi Jenny,\\n\\nSunday is good.\\n\\nTommy';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('emailReplyApprove').click();
  await new Promise(r => setTimeout(r, 60));

  window.__p10.failNextSend('mailbox_unreachable');
  document.getElementById('emailReplySend').click();
  await new Promise(r => setTimeout(r, 200));

  /* Snapshotted here rather than read back at the end: the retry below succeeds and closes
     the sheet, and a live element reference would report the state after the recovery
     instead of the state under test. */
  const stillOpen = document.getElementById('emailReplySheet').classList.contains('show');
  const error = document.getElementById('emailReplyError').textContent;
  const state = document.getElementById('emailReplyState').textContent;
  const sentDuringFailure = window.__p10.sent().length;
  const interactionsAfterFailure = window.HearthCalendarStack.occurrences
    .interactions('1', { channels: ['email'] }).length;

  document.getElementById('emailReplySend').click();
  await new Promise(r => setTimeout(r, 200));
  const recovered = {
    sentCount: window.__p10.sent().length,
    state: document.getElementById('emailReplyState').textContent
  };
  await new Promise(r => setTimeout(r, 700));
  renderPeople();
  await new Promise(r => requestAnimationFrame(r));

  return {
    stillOpen, error, state,
    /* "Nothing was sent" is a denial, not a claim. What must never appear is a receipt:
       the sent state, or an error saying it went anyway. */
    claimsSuccess: /^Sent/.test(state) || /has gone|went through|delivered|on its way/i.test(error),
    sentDuringFailure, interactionsAfterFailure, before,
    /* The retry needed no second approval, because the words never changed. */
    recovered,
    rowGoneAfterSuccess: !rowFor('brunch Sunday at 11'),
    interactionsAfterRetry: window.HearthCalendarStack.occurrences.interactions('1', { channels: ['email'] }).length,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`);
check(
  'A provider failure records nothing, claims nothing, and leaves the reply retryable',
  replyFailed.stillOpen && !replyFailed.claimsSuccess
    && /didn’t go through|can’t reach the mail account/i.test(replyFailed.error)
    && replyFailed.sentDuringFailure === 1
    && replyFailed.interactionsAfterFailure === replyFailed.before
    && replyFailed.recovered.sentCount === 2
    && replyFailed.rowGoneAfterSuccess
    && replyFailed.interactionsAfterRetry === 2
    && replyFailed.overflow === 0,
  replyFailed
);

/* ── A backup now carries what Hearth knows, and a restore does not graft ──── */
const backupCoverage = await evaluate(`(() => {
  const backup = (function gather(){
    const keys = window.HEARTH_BACKED_UP;
    const out = {};
    keys.forEach(k=>{ const v = localStorage.getItem(k); if(v!==null) out[k]=v; });
    return out;
  })();
  return {
    total: window.HEARTH_BACKED_UP.length,
    carriesLifeContext: 'hearth_life_context_v1' in backup,
    carriesOccurrences: window.HEARTH_BACKED_UP.includes('hearth_occurrences_v1'),
    carriesSelf: window.HEARTH_BACKED_UP.includes('hearth_self_v1'),
    carriesPersona: window.HEARTH_BACKED_UP.includes('hearth_persona_v1'),
    excludesEndpoint: !window.HEARTH_BACKED_UP.includes('hearth_intelligence_endpoint_v1'),
    excludesContacts: !window.HEARTH_BACKED_UP.includes('hearth_contact_directory_v1'),
    excludesConsent: !window.HEARTH_BACKED_UP.includes('hearth_realtime_consent_v1')
  };
})()`);
check(
  'A backup carries the Life Model and still refuses credentials, consents and the contacts index',
  backupCoverage.carriesLifeContext && backupCoverage.carriesOccurrences && backupCoverage.carriesSelf
    && backupCoverage.carriesPersona && backupCoverage.excludesEndpoint
    && backupCoverage.excludesContacts && backupCoverage.excludesConsent,
  backupCoverage
);

const restoreIsolation = await evaluate(`(async () => {
  // Person #1 has history. Restore a file whose person #1 is somebody else entirely.
  const strangerNotes = window.HearthLifeContext.forPerson(1).length;
  window.confirm = () => true;
  const backup = {
    _hearth_backup: 1,
    exported: '2026-08-19T00:00:00.000Z',
    data: { fireside_people: JSON.stringify([{id:1,name:'Someone Else',cat:'friends',details:[],dates:[]}]), hearth_has_onboarded:'true' }
  };
  const file = new File([JSON.stringify(backup)], 'hearth-backup.json', {type:'application/json'});
  hearthImportBackup({target:{files:[file],value:'hearth-backup.json'}});
  await new Promise(r=>setTimeout(r,900));
  return {
    strangerNotes,
    leftBehind: localStorage.getItem('hearth_life_context_v1'),
    occurrencesLeftBehind: localStorage.getItem('hearth_occurrences_v1')
  };
})()`);
check(
  'A restore does not graft the previous person #1’s history onto the restored person #1',
  restoreIsolation.strangerNotes > 0
    && (restoreIsolation.leftBehind === null || JSON.parse(restoreIsolation.leftBehind).notes.length === 0)
    && restoreIsolation.occurrencesLeftBehind === null,
  restoreIsolation
);

const report = {
  passed: checks.every(item => item.passed),
  checks,
  metrics,
  screenshotPath,
};
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
