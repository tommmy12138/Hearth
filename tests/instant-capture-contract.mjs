import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createCaptureCoordinator } = require('../js/integrations/instant-capture.js');

function classList(initial = []) {
  const values = new Set(initial);
  return {
    add: (...items) => items.forEach(item => values.add(item)),
    remove: (...items) => items.forEach(item => values.delete(item)),
    contains: item => values.has(item)
  };
}

/* `conversation`: the app has the conversation sheet to open (`openHearthConversation`), as every
   build does since 2026-09-28. `agent`: a realtime agent is present anyway — it must never be
   reached. */
function fixture({ reviewOpen = false, visibility = 'visible', blockingId = null, conversation = false, agent = false, agentActive = false } = {}) {
  const calls = [];
  const elements = new Map();
  const documentListeners = new Map();
  const globalListeners = new Map();
  for (const id of [
    'hearthCapture', 'fsConfirmHeading', 'overlay', 'quickCaptureSheet', 'quickCaptureTitle',
    'quickCaptureStatus', 'quickCaptureIntro', 'quickCaptureDenied', 'quickCaptureAllow',
    'quickCaptureUnavailable', 'quickCaptureOpenSettings', 'quickCaptureLiveStatus', 'fsText', 'addPersonSheet',
    'hearthOnboarding', 'hearthOnboardingCard',
    'heCalendarExport', 'heCalendarExportTitle', 'sheet', 'detailSheet', 'memorySheet', 'addSheet', 'editPersonSheet',
    'groupSheet', 'chooseSheet', 'eventSheet', 'detectSheet', 'cropSheet', 'reachPromptSheet', 'showUpSheet'
  ]) {
    elements.set(id, {
      id,
      hidden: false,
      textContent: '',
      value: '',
      classList: classList((id === 'hearthCapture' && reviewOpen) || id === blockingId ? ['show'] : []),
      inert: false,
      getAttribute() { return null; },
      removeAttribute() {},
      setAttribute() {},
      focus() { calls.push(`focus:${id}`); },
      dispatchEvent() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    });
  }
  const globalObject = {
    Event: class {},
    go(page) { calls.push(`go:${page}`); },
    hearthTap() { calls.push('hearthTap'); },
    openHearthReview() { calls.push('openHearthReview'); },
    closeHearthReview() { calls.push('closeHearthReview'); },
    openHearth() { calls.push('openHearth'); },
    closeHearth() { calls.push('closeHearth'); },
    showToast(message) { calls.push(`toast:${message}`); },
    openAddPerson(initial) { calls.push('openAddPerson:' + JSON.stringify(initial || {})); },
    addEventListener(name, handler) { globalListeners.set(name, handler); }
  };
  if (conversation) {
    globalObject.openHearthConversation = options => { calls.push('openConversation:' + JSON.stringify(options)); return true; };
  }
  if (agent) {
    let active = agentActive;
    globalObject.HearthAgent = {
      isAvailable() { return true; },
      isActive() { return active; },
      async toggle(options) {
        active = !active;
        calls.push('agentToggle:' + JSON.stringify(options));
        return { state: active ? 'listening' : 'idle', available: true };
      }
    };
  }
  const documentObject = {
    body: { classList: classList(), children: [] },
    activeElement: null,
    visibilityState: visibility,
    getElementById(id) { return elements.get(id) || null; },
    contains() { return true; },
    addEventListener(name, handler) { documentListeners.set(name, handler); }
  };
  const quickPlugin = {
    acknowledged: [],
    async acknowledge({ token }) { this.acknowledged.push(token); },
    async addListener() {},
    pendingInvocation: { pending: false, foreground: true },
    async getPendingInvocation() { return this.pendingInvocation; }
  };
  const scheduled = [];
  const coordinator = createCaptureCoordinator({
    globalObject,
    documentObject,
    quickPlugin,
    schedule(fn) { scheduled.push(fn); }
  });
  const flush = () => { while (scheduled.length) scheduled.shift()(); };
  return {
    coordinator, calls, elements, quickPlugin, globalObject, documentObject, flush,
    emitDocument(name, event = {}) { documentListeners.get(name)?.(event); },
    emitGlobal(name, event = {}) { globalListeners.get(name)?.(event); }
  };
}

test('only a trusted internal App Intent token may open the Hearth conversation', async () => {
  const untrusted = fixture({ conversation: true });
  const result = await untrusted.coordinator.open({ source: 'url', startWhenReady: true });
  untrusted.flush();
  assert.equal(result.status, 'ignored-untrusted-autostart');
  assert.equal(untrusted.calls.some(call => call.startsWith('openConversation:')), false);
  assert.equal(untrusted.calls.some(call => call.startsWith('go:')), false);

  const trusted = fixture({ conversation: true });
  const invocation = { source: 'appIntent', token: 'token-1', requestedAt: Date.now() };
  trusted.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await trusted.coordinator.processInvocation(invocation);
  trusted.flush();
  assert.deepEqual(trusted.calls.filter(call => call.startsWith('openConversation:')), ['openConversation:{"listen":false}'],
    'opened once, and the microphone waits for the user to hold the hearth');
  assert.equal(trusted.calls.some(call => call.startsWith('go:')), false, 'over the screen the user left, not a different one');
  assert.equal(trusted.calls.includes('hearthTap'), false);
});

test('a repeated native delivery is idempotent and acknowledged once', async () => {
  const { coordinator, quickPlugin, flush } = fixture({ conversation: true });
  const invocation = { source: 'appIntent', token: 'same-token', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  assert.equal(await coordinator.processInvocation(invocation), true);
  assert.equal(await coordinator.processInvocation(invocation), false);
  flush();
  assert.deepEqual(quickPlugin.acknowledged, ['same-token']);
});

test('a realtime agent, even one that is present and running, is never reached', async () => {
  const { coordinator, calls, flush, quickPlugin } = fixture({ conversation: true, agent: true, agentActive: true });
  const invocation = { source: 'appIntent', token: 'token-2', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await coordinator.processInvocation(invocation);
  flush();
  assert.equal(calls.some(call => call.startsWith('agentToggle:')), false, 'the retired realtime voice is not in the path');
  assert.equal(calls.filter(call => call.startsWith('openConversation:')).length, 1);
  assert.equal(calls.includes('hearthTap'), false);
});

test('an existing Hearth review remains authoritative', async () => {
  const { coordinator, calls, flush, quickPlugin } = fixture({ reviewOpen: true });
  const invocation = { source: 'appIntent', token: 'token-3', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await coordinator.processInvocation(invocation);
  flush();
  assert.equal(calls.includes('hearthTap'), false);
  assert.equal(calls.includes('focus:fsConfirmHeading'), true);
});

test('with no conversation to open, the feedback is truthful and nothing else opens', async () => {
  const { coordinator, calls, elements, flush, quickPlugin } = fixture();
  const invocation = { source: 'appIntent', token: 'token-4', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  const accepted = await coordinator.processInvocation(invocation);
  flush();
  assert.equal(accepted, true);
  assert.equal(elements.get('quickCaptureSheet').classList.contains('show'), false);
  assert.equal(elements.get('quickCaptureLiveStatus').textContent, 'Hearth can’t open here. Nothing was sent.');
  assert.equal(calls.includes('toast:Hearth can’t open here. Nothing was sent.'), true);
  assert.equal(calls.some(call => /realtime/i.test(call)), false, 'the retired voice is never named');
  assert.equal(calls.includes('openHearth'), false);
  assert.equal(calls.includes('openHearthReview'), false);
  assert.equal(calls.includes('hearthTap'), false);
});

test('cold-launch invocation waits until Hearth is foreground-visible', async () => {
  const setup = fixture({ visibility: 'hidden', conversation: true });
  setup.quickPlugin.pendingInvocation = { pending: true, foreground: true, source: 'appIntent', token: 'cold-token', requestedAt: Date.now() };
  await setup.coordinator.initialize();
  setup.flush();
  assert.equal(setup.calls.includes('hearthTap'), false);
  assert.deepEqual(setup.quickPlugin.acknowledged, []);

  setup.documentObject.visibilityState = 'visible';
  setup.emitDocument('visibilitychange');
  await new Promise(resolve => setImmediate(resolve));
  setup.flush();
  assert.equal(setup.calls.filter(call => call.startsWith('openConversation:')).length, 1);
  assert.deepEqual(setup.quickPlugin.acknowledged, ['cold-token']);
});

test('on a cold launch, "Tell Hearth" waits for the conversation to finish loading instead of giving up on it', async () => {
  const setup = fixture();
  setup.documentObject.readyState = 'loading';
  const invocation = { source: 'appIntent', token: 'early-token', requestedAt: Date.now() };
  setup.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  const accepted = setup.coordinator.processInvocation(invocation);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(setup.quickPlugin.acknowledged, [], 'not used up while the page is still loading');
  assert.equal(setup.calls.some(call => call.startsWith('toast:')), false, 'and not reported as unable to open');

  // The conversation's own script has run, and the page has finished loading.
  setup.globalObject.openHearthConversation = options => { setup.calls.push('openConversation:' + JSON.stringify(options)); return true; };
  setup.documentObject.readyState = 'interactive';
  setup.emitDocument('DOMContentLoaded');
  assert.equal(await accepted, true);
  setup.flush();
  assert.deepEqual(setup.calls.filter(call => call.startsWith('openConversation:')), ['openConversation:{"listen":false}']);
  assert.deepEqual(setup.quickPlugin.acknowledged, ['early-token']);
});

test('an external entry never opens the legacy voice or typed surfaces, and stays where the user was', async () => {
  const { coordinator, elements, flush, quickPlugin, calls } = fixture({ conversation: true });
  const invocation = { source: 'appIntent', token: 'external-token', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await coordinator.processInvocation(invocation);
  flush();
  assert.equal(elements.get('quickCaptureSheet').classList.contains('show'), false);
  assert.equal(calls.includes('openHearth'), false);
  assert.equal(calls.includes('openHearthReview'), false);
  assert.equal(calls.includes('closeHearth'), false);
  assert.equal(calls.some(call => call.startsWith('go:')), false);
  assert.equal(elements.get('quickCaptureLiveStatus').textContent, '', 'nothing to announce: the conversation itself is what opened');
});

test('a forged page token cannot autostart when the bridge reports no matching pending invocation', async () => {
  const setup = fixture();
  const fake = { source: 'appIntent', token: 'made-up', requestedAt: Date.now() };
  assert.equal(await setup.coordinator.processInvocation(fake), false);
  setup.flush();
  assert.equal(setup.calls.includes('hearthTap'), false);
  assert.deepEqual(setup.quickPlugin.acknowledged, []);
});

test('an App Intent does not disturb onboarding, Calendar review, or another blocking sheet', async () => {
  for (const blockingId of ['hearthOnboarding', 'heCalendarExport', 'detailSheet', 'editPersonSheet']) {
    const setup = fixture({ blockingId });
    const invocation = { source: 'appIntent', token: `token-${blockingId}`, requestedAt: Date.now() };
    setup.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
    assert.equal(await setup.coordinator.processInvocation(invocation), true);
    setup.flush();
    assert.equal(setup.calls.includes('hearthTap'), false);
    assert.equal(setup.calls.some(call => call.startsWith('go:')), false);
  }
});

test('expired and implausibly future native invocations are rejected', async () => {
  for (const requestedAt of [Date.now() - 6 * 60 * 1000, Date.now() + 60 * 1000]) {
    const setup = fixture();
    const invocation = { source: 'appIntent', token: `token-${requestedAt}`, requestedAt };
    setup.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
    assert.equal(await setup.coordinator.processInvocation(invocation), false);
    assert.equal(setup.calls.includes('hearthTap'), false);
  }
});

test('coordinator has no legacy permission, local speech, typed fallback, or review controls', () => {
  const setup = fixture();
  for (const name of ['showPermissionSheet', 'closeSetup', 'enableVoice', 'typeInstead', 'openSettings', 'review', 'cancel']) {
    assert.equal(setup.coordinator[name], undefined);
  }
});

test('a new-person proposal prefills the real add-person form, without saving', () => {
  const { coordinator, calls, elements, flush } = fixture();
  const heading = {
    setAttribute() {},
    focus() { calls.push('focus:add-person-heading'); }
  };
  elements.get('addPersonSheet').querySelector = selector => selector === '.sheet-name' ? heading : null;

  assert.equal(coordinator.openPersonDraft({
    name: 'Maya',
    groupKey: 'friends',
    details: ['Pottery', 'Jazz'],
    dates: [{ occ: 'Birthday', when: '2026-10-12' }]
  }), true);
  flush();

  const opened = calls.find(call => call.startsWith('openAddPerson:'));
  assert.ok(opened, 'the proposal should open the shared add-person form');
  const prefill = JSON.parse(opened.slice('openAddPerson:'.length));
  assert.equal(prefill.name, 'Maya');
  assert.equal(prefill.cat, 'friends');
  assert.equal(prefill.detail, 'Pottery. Jazz');
  assert.deepEqual(prefill.dates, [{ occ: 'Birthday', when: '2026-10-12' }]);
  assert.equal(calls.at(-1), 'focus:add-person-heading');
  assert.equal(calls.some(call => call.includes('save')), false);
});

test('a date the interpreter could not resolve is kept as a note rather than dropped', () => {
  const { coordinator, calls, flush } = fixture();

  assert.equal(coordinator.openPersonDraft({
    name: 'Maya',
    dates: [
      { occ: 'Birthday', when: '2026-10-12' },
      { occ: 'Anniversary', spokenDate: 'sometime in June' }
    ]
  }), true);
  flush();

  const prefill = JSON.parse(calls.find(call => call.startsWith('openAddPerson:')).slice('openAddPerson:'.length));
  assert.deepEqual(prefill.dates, [{ occ: 'Birthday', when: '2026-10-12' }]);
  assert.equal(prefill.detail, 'Anniversary: sometime in June');
});

test('a proposal cannot open the add-person form when the app has not exposed one', () => {
  const { coordinator, globalObject, calls, flush } = fixture();
  delete globalObject.openAddPerson;

  assert.equal(coordinator.openPersonDraft({ name: 'Maya' }), false);
  flush();
  assert.equal(calls.some(call => call.startsWith('openAddPerson')), false);
});
