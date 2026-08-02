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

function fixture({ permission = 'authorized', reviewOpen = false, recording = false, visibility = 'visible', blockingId = null, agent = false } = {}) {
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
    hearthIsCaptureListening() { return recording; },
    hearthReviewCaptureNow() { calls.push('review'); },
    hearthCancelCapture() { calls.push('cancel'); },
    openHearthReview() { calls.push('openHearthReview'); },
    closeHearthReview() { calls.push('closeHearthReview'); },
    openHearth() { calls.push('openHearth'); },
    closeHearth() { calls.push('closeHearth'); },
    openAddPerson(initial) { calls.push('openAddPerson:' + JSON.stringify(initial || {})); },
    addEventListener(name, handler) { globalListeners.set(name, handler); }
  };
  if (agent) {
    let active = false;
    globalObject.HearthAgent = {
      isAvailable() { return true; },
      isActive() { return active; },
      async start(options) { active = true; calls.push('agentStart:' + JSON.stringify(options)); },
      async stop(options) { active = false; calls.push('agentStop:' + JSON.stringify(options)); }
    };
  }
  const documentObject = {
    body: { classList: classList(recording ? ['recording'] : []), children: [] },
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
  const speechFacade = {
    async permissionStatus() { return { status: permission }; },
    async requestPermissions() { return { status: permission }; }
  };
  const scheduled = [];
  const coordinator = createCaptureCoordinator({
    globalObject,
    documentObject,
    quickPlugin,
    speechFacade,
    schedule(fn) { scheduled.push(fn); }
  });
  const flush = () => { while (scheduled.length) scheduled.shift()(); };
  return {
    coordinator, calls, elements, quickPlugin, globalObject, documentObject, flush,
    emitDocument(name, event = {}) { documentListeners.get(name)?.(event); },
    emitGlobal(name, event = {}) { globalListeners.get(name)?.(event); }
  };
}

test('only a trusted internal App Intent token may auto-start capture', async () => {
  const untrusted = fixture();
  const result = await untrusted.coordinator.open({ source: 'url', startWhenReady: true });
  untrusted.flush();
  assert.equal(result.status, 'opened-without-autostart');
  assert.equal(untrusted.calls.includes('hearthTap'), false);

  const trusted = fixture();
  const invocation = { source: 'appIntent', token: 'token-1', requestedAt: Date.now() };
  trusted.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await trusted.coordinator.processInvocation(invocation);
  trusted.flush();
  assert.equal(trusted.calls.filter(call => call === 'hearthTap').length, 1);
  assert.equal(trusted.calls.includes('go:home'), true);
});

test('a repeated native delivery is idempotent and acknowledged once', async () => {
  const { coordinator, quickPlugin, flush } = fixture();
  const invocation = { source: 'appIntent', token: 'same-token', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  assert.equal(await coordinator.processInvocation(invocation), true);
  assert.equal(await coordinator.processInvocation(invocation), false);
  flush();
  assert.deepEqual(quickPlugin.acknowledged, ['same-token']);
});

test('a second trusted invocation stops for review instead of starting another recorder', async () => {
  const { coordinator, calls, flush, quickPlugin } = fixture({ recording: true });
  const invocation = { source: 'appIntent', token: 'token-2', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await coordinator.processInvocation(invocation);
  flush();
  assert.equal(calls.filter(call => call === 'review').length, 1);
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

test('first use explains voice access before requesting it', async () => {
  const { coordinator, calls, elements, flush, quickPlugin } = fixture({ permission: 'notDetermined' });
  const invocation = { source: 'appIntent', token: 'token-4', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  const accepted = await coordinator.processInvocation(invocation);
  flush();
  assert.equal(accepted, true);
  assert.equal(elements.get('quickCaptureSheet').classList.contains('show'), true);
  assert.equal(calls.includes('hearthTap'), false);
});

test('cold-launch invocation waits until Hearth is foreground-visible', async () => {
  const setup = fixture({ visibility: 'hidden' });
  setup.quickPlugin.pendingInvocation = { pending: true, foreground: true, source: 'appIntent', token: 'cold-token', requestedAt: Date.now() };
  await setup.coordinator.initialize();
  setup.flush();
  assert.equal(setup.calls.includes('hearthTap'), false);
  assert.deepEqual(setup.quickPlugin.acknowledged, []);

  setup.documentObject.visibilityState = 'visible';
  setup.emitDocument('visibilitychange');
  await new Promise(resolve => setImmediate(resolve));
  setup.flush();
  assert.equal(setup.calls.filter(call => call === 'hearthTap').length, 1);
  assert.deepEqual(setup.quickPlugin.acknowledged, ['cold-token']);
});

test('unavailable voice routes external entry home and offers the typed surface instead', async () => {
  const { coordinator, elements, flush, quickPlugin, calls } = fixture({ permission: 'unavailable' });
  const invocation = { source: 'appIntent', token: 'unavailable-token', requestedAt: Date.now() };
  quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await coordinator.processInvocation(invocation);
  flush();
  assert.equal(elements.get('quickCaptureSheet').classList.contains('show'), false);
  // A fire that cannot hear still has a typed way in, and it is on the fire itself, so
  // the quick action never leaves the hearth for a surface of its own.
  assert.equal(calls.includes('openHearth'), true);
  assert.equal(calls.includes('openHearthReview'), true);
  assert.equal(calls.includes('closeHearth'), false);
  assert.equal(calls.includes('go:home'), true);
});

test('a configured realtime agent starts contextually without opening the full fire', async () => {
  const setup = fixture({ agent: true });
  const invocation = { source: 'appIntent', token: 'agent-token', requestedAt: Date.now() };
  setup.quickPlugin.pendingInvocation = { ...invocation, pending: true, foreground: true };
  await setup.coordinator.processInvocation(invocation);
  setup.flush();
  assert.equal(setup.calls.includes('go:home'), true);
  assert.equal(setup.calls.includes('openHearth'), false);
  assert.equal(setup.calls.some(call => call === 'agentStart:{"origin":"external_quick_action"}'), true);
  assert.equal(setup.calls.includes('hearthTap'), false);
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

test('setup dialog traps focus and restores background state when closed', async () => {
  const setup = fixture({ permission: 'notDetermined' });
  const background = {
    tagName: 'MAIN', inert: false, aria: null,
    getAttribute() { return this.aria; },
    setAttribute(name, value) { if (name === 'aria-hidden') this.aria = value; },
    removeAttribute(name) { if (name === 'aria-hidden') this.aria = null; }
  };
  const first = { hidden: false, focus() { setup.calls.push('focus:first'); } };
  const last = { hidden: false, focus() { setup.calls.push('focus:last'); } };
  setup.elements.get('quickCaptureSheet').querySelectorAll = () => [first, last];
  setup.documentObject.body.children = [background, setup.elements.get('overlay'), setup.elements.get('quickCaptureSheet')];
  await setup.coordinator.initialize();
  setup.coordinator.showPermissionSheet();
  setup.flush();
  assert.equal(background.inert, true);
  assert.equal(background.aria, 'true');

  setup.documentObject.activeElement = setup.elements.get('quickCaptureTitle');
  setup.emitDocument('keydown', { key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.equal(setup.calls.includes('focus:last'), true);

  setup.documentObject.activeElement = last;
  setup.emitDocument('keydown', { key: 'Tab', shiftKey: false, preventDefault() {} });
  assert.equal(setup.calls.includes('focus:first'), true);
  setup.coordinator.closeSetup();
  setup.flush();
  assert.equal(background.inert, false);
  assert.equal(background.aria, null);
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
