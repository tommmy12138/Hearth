import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

/* The shipped whitelist, read directly rather than loaded into the fixture: installing it
   there would change which instructions the realtime transport sends, which other tests in
   this file assert on. What is being checked is the list itself. */
const { createRequire } = await import('node:module');
const Instructions = createRequire(import.meta.url)('../js/agent/hearth-instructions.js');

const classList = (initial = []) => {
  const values = new Set(initial);
  return {
    add: (...names) => names.forEach(name => values.add(name)),
    remove: (...names) => names.forEach(name => values.delete(name)),
    contains: name => values.has(name),
    toggle(name, force) {
      const next = force === undefined ? !values.has(name) : !!force;
      next ? values.add(name) : values.delete(name);
      return next;
    }
  };
};

function element(id, { shown = false, screen = false } = {}) {
  const attributes = new Map();
  return {
    id,
    classList: classList(shown ? ['show'] : screen ? ['screen'] : []),
    style: { display: screen ? (shown ? 'flex' : 'none') : (shown ? 'flex' : 'none') },
    dataset: {},
    value: '',
    disabled: true,
    childNodes: [],
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); }
  };
}

function fixture() {
  const elements = new Map();
  const add = (id, options) => { const value = element(id, options); elements.set(id, value); return value; };
  const screens = [
    add('screen-home', { shown: true, screen: true }),
    add('screen-circle', { screen: true }),
    add('screen-tales', { screen: true }),
    // Plan took You's place in the bar on 2026-09-09; Settings is a layer, not a screen.
    add('screen-plan', { screen: true })
  ];
  for (const id of [
    'hearthGatheringLayer', 'hearthSettingsLayer', 'showUpSheet', 'heCalendarExport', 'sheet', 'talesMemoryBookSheet',
    'memoryDetailSheet', 'talesEvening', 'hearthCapture', 'editPersonSheet',
    'editSaveBtn', 'navSpark', 'quickCaptureLiveStatus',
    'showUpDraft', 'showUpManualDate', 'showUpManualTime'
  ]) add(id);
  add('fsText');
  const suggestedMemory = add('fsSuggestedMemory');
  delete suggestedMemory.value;
  const listeningLine = add('hearthListeningLine');
  listeningLine.childNodes = [{ nodeType: 1 }, { nodeType: 3, nodeValue: ' the hearth is listening · tap to finish' }];

  const storage = new Map([
    ['hearth_calendar_context', 'off'],
    ['fireside_people', '[]'],
    ['fireside_plans', '[]'],
    ['fireside_commitments', '[]']
  ]);
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); }
  };
  const document = {
    body: { classList: classList() },
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) {
      if (selector === '.screen') return screens;
      return [];
    },
    addEventListener() {}
  };
  const refreshes = [];
  const surfaceCalls = [];
  const testConsole = { ...console, warn() {} };
  const globalObject = {
    console: testConsole,
    document,
    localStorage,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    JSON,
    Error,
    TypeError,
    RangeError,
    RegExp,
    String,
    Number,
    Boolean,
    Uint8Array,
    MutationObserver: class { observe() {} },
    HearthEvent: { STATE_PLANS: 'state:plans', FOLLOWUP_CREATED: 'followup:created' },
    HearthEvents: { on() {}, emit(type) { refreshes.push(`event:${type}`); } },
    HearthStateSync: { refresh(...views) { refreshes.push(`views:${views.join(',')}`); } },
    HearthMemories: {
      records: [{ id: 'memory-1', personIds: ['1'], scope: 'personal', text: 'Maya laughed about the burnt pie.', ts: 1754000000000 }],
      failCreates: false,
      all() { return this.records; },
      create(input) {
        if (this.failCreates) return null;
        const existing = this.records.find(item => input.idempotencyKey && item.idempotencyKey === input.idempotencyKey);
        if (existing) return existing;
        const record = { ...input, id: `memory-${this.records.length + 1}` };
        this.records.push(record);
        return record;
      },
      reload() { return this.records; }
    },
    hearthSafeSet(key, value) { localStorage.setItem(key, value); return true; },
    // What app.js's `save` does, reduced to what the identity store needs: persist people.
    save() { localStorage.setItem('fireside_people', JSON.stringify(globalObject.PEOPLE || [])); return true; },
    showToast(message) { surfaceCalls.push(`toast:${message}`); },
    openHearthReview() { elements.get('hearthCapture').classList.add('show'); },
    openHearthReviewForSource() { elements.get('hearthCapture').classList.add('show'); },
    hearthReviewCapture(text) {
      elements.get('fsSuggestedMemory').textContent = text;
      elements.get('hearthCapture').classList.add('confirming');
    },
    closeHearthReview() { elements.get('hearthCapture').classList.remove('show', 'confirming'); },
    /* The four roots, and the names Settings still answers to. */
    go(root) {
      if (root === 'profile' || root === 'you' || root === 'settings') { elements.get('hearthSettingsLayer').classList.add('show'); return; }
      elements.get('hearthSettingsLayer').classList.remove('show');
      screens.forEach(screen => { screen.style.display = screen.id === `screen-${root}` ? 'flex' : 'none'; });
    },
    openHearthSettings() { elements.get('hearthSettingsLayer').classList.add('show'); },
    closeHearthSettings() { elements.get('hearthSettingsLayer').classList.remove('show'); },
    openPerson() {},
    openShowUpSheet() {},
    closeShowUpSheet() {},
    rescheduleProposedPlan() {},
    openHearthEvening() {},
    closeHearthEvening() {},
    hearthOpenCalendarExport() {},
    openMemoryBook() {},
    openMemoryDetail() {}
  };
  globalObject.window = globalObject;
  globalObject.globalThis = globalObject;
  const context = vm.createContext(globalObject);
  vm.runInContext(fs.readFileSync(new URL('../js/agent/agent-kernel.js', import.meta.url), 'utf8'), context);
  vm.runInContext(fs.readFileSync(new URL('../js/integrations/realtime-agent.js', import.meta.url), 'utf8'), context);
  for (const module of [
    '../js/domain/occurrence.js',
    '../js/domain/calendar-link.js',
    '../js/domain/life-context.js',
    '../js/domain/journal.js',
    '../js/domain/commitment.js',
    '../js/domain/person-identity.js',
    '../js/agent/entity-resolver.js',
    '../js/agent/session-working-set.js',
    '../js/agent/life-context-mutation.js',
    '../js/agent/turn-trace.js'
  ]) vm.runInContext(fs.readFileSync(new URL(module, import.meta.url), 'utf8'), context);
  vm.runInContext(`
    let PEOPLE = [{id:1,name:'Maya Chen',cat:'friends',details:['Interview this week'],phone:'5551234',email:'maya@example.test',photo:'private-photo'}];
    let PLANS = [{id:'plan-1',personId:1,what:'Call Maya',when:'Sunday',planned:1,done:false,state:'reach_out_later'}];
    let COMMITMENTS = [];
    let openPersonId = null;
    function tendingOpenPlans(){ return PLANS.filter(plan => !plan.done); }
    function planSortValue(plan){ return plan.planned; }
    /* Enough of the calendar stack for the tools that reach it. There is no plugin here,
       so nothing can write outward — which is exactly what these tests want to prove
       about the tools that are not supposed to. */
    const __storage = {
      read(key){ try { return localStorage.getItem(key); } catch (e) { return null; } },
      write(key, value){ return hearthSafeSet(key, value) !== false; }
    };
    HearthCalendarStack = {
      occurrences: HearthOccurrences.createOccurrenceStore({ storage: __storage }),
      links: HearthCalendarLinks.createCalendarLinkStore({ storage: __storage })
    };
  `, context);
  vm.runInContext(fs.readFileSync(new URL('../js/integrations/hearth-agent-bridge.js', import.meta.url), 'utf8'), context);
  return { context, globalObject, elements, storage, refreshes, surfaceCalls };
}

test('bridge exposes compact home context and stays disabled without transport plus matching consent', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = setup.globalObject.HearthAgent.getContext();
  assert.equal(snapshot.providers.screen.route.screen, 'hearth_home');
  assert.deepEqual(snapshot.providers.screen.visible.planIds, ['plan-1']);
  assert.equal(JSON.stringify(snapshot).includes('5551234'), false);
  assert.equal(JSON.stringify(snapshot).includes('private-photo'), false);
  assert.equal(setup.globalObject.HearthAgent.isAvailable(), false);

  /* Nothing configured at all: there is no voice session, and nothing is announced. The center
     hearth opens the conversation now (2026-09-28), so nothing in the app asks for one, and the
     old "realtime voice isn't available" line can no longer reach the screen. */
  const noVoice = await setup.globalObject.HearthAgent.start();
  assert.equal(noVoice.reason, 'transport_or_consent_unavailable');
  assert.equal(setup.elements.get('quickCaptureLiveStatus').textContent || '', '');
  assert.equal(setup.surfaceCalls.some(call => /realtime/i.test(call)), false);

  /* A transport whose consent is for an older version is a different situation, and gets a
     different answer: the voice exists and is waiting on the user, so the caller is told to
     ask rather than told it is unavailable. A widened promise is a new promise. */
  assert.equal(setup.globalObject.HearthAgent.configure({ transport: {}, consent: { granted: true, version: 'wrong' } }), false);
  assert.equal(setup.globalObject.HearthAgent.needsConsent(), true);
  const needsConsent = await setup.globalObject.HearthAgent.start();
  assert.equal(needsConsent.reason, 'consent_required');
  assert.equal(setup.globalObject.HearthAgent.isActive(), false);
  assert.equal(setup.globalObject.openHearth, undefined);
  assert.equal(setup.globalObject.closeHearth, undefined);
  assert.equal(setup.globalObject.HearthAgent.expand, undefined);
  assert.equal(setup.globalObject.HearthAgent.collapse, undefined);
});

test('configured agent remains contextual and a typed plan update persists and can be rolled back', async () => {
  const setup = fixture();
  let connectOptions;
  const sent = [];
  const transport = {
    async connect(options) {
      connectOptions = options;
      return { async send(message) { sent.push(message); }, async close() {} };
    }
  };
  assert.equal(setup.globalObject.HearthAgent.configure({
    transport,
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  }), true);
  const started = await setup.globalObject.HearthAgent.start();
  assert.equal(started.state, 'listening');
  assert.equal(setup.globalObject.document.body.classList.contains('recording'), true);
  assert.equal(connectOptions.context.providers.screen.route.screen, 'hearth_home');
  assert.equal(connectOptions.tools.some(tool => tool.name === 'update_plan_draft'), true);

  connectOptions.onEvent({ type: 'interrupted' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.globalObject.document.body.classList.contains('recording'), true);
  assert.equal(setup.elements.get('navSpark').getAttribute('aria-label'), 'Hearth is paused — activate to finish');
  connectOptions.onEvent({ type: 'listening' });
  await new Promise(resolve => setImmediate(resolve));

  await connectOptions.onEvent({
    type: 'tool.call',
    callId: 'tool-1',
    name: 'update_plan_draft',
    arguments: { plan_id: 'plan-1', activity: 'Dinner with Maya' },
    contextRevision: connectOptions.context.revision
  });
  await new Promise(resolve => setImmediate(resolve));
  const storedPlans = JSON.parse(setup.storage.get('fireside_plans'));
  assert.equal(storedPlans[0].what, 'Dinner with Maya');
  const toolResult = sent.find(message => message.type === 'tool.result' && message.result.ok);
  assert.equal(typeof toolResult.result.rollbackToken, 'string');
  assert.equal(setup.refreshes.some(value => value.startsWith('views:people,gathering')), true);

  const rollback = await setup.globalObject.HearthAgent.rollback(toolResult.result.rollbackToken);
  assert.equal(rollback.ok, true);
  assert.equal(JSON.parse(setup.storage.get('fireside_plans'))[0].what, 'Call Maya');

  await setup.globalObject.HearthAgent.stop();
  assert.equal(setup.globalObject.document.body.classList.contains('recording'), false);
  assert.deepEqual(setup.surfaceCalls.filter(call => call === 'openHearth' || call === 'closeHearth'), []);
});

test('direct agent toggle starts and stops in place without a legacy hearthTap compatibility hook', async () => {
  const setup = fixture();
  const originalHearthTap = setup.globalObject.hearthTap;
  setup.globalObject.HearthAgent.configure({
    transport: { async connect() { return { async send() {}, async close() {} }; } },
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  assert.equal(setup.globalObject.hearthTap, originalHearthTap);
  assert.equal((await setup.globalObject.HearthAgent.toggle({ origin: 'center_control' })).state, 'listening');
  assert.equal(setup.globalObject.HearthAgent.isActive(), true);
  assert.equal((await setup.globalObject.HearthAgent.toggle({ origin: 'center_control' })).state, 'idle');
  assert.equal(setup.globalObject.HearthAgent.isActive(), false);
  assert.deepEqual(setup.surfaceCalls.filter(call => call === 'openHearth' || call === 'closeHearth'), []);
});

test('person retrieval is bounded and omits contact, photo, and unrelated records', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  const revision = setup.globalObject.HearthAgent.getContext().revision;
  const result = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'read-1',
    name: 'get_person_context',
    arguments: { person_id: '1' },
    contextRevision: revision
  }, { sessionId: 'test-session' });
  assert.equal(result.ok, true);
  assert.equal(result.value.person.name, 'Maya Chen');
  const encoded = JSON.stringify(result.value);
  assert.equal(encoded.includes('5551234'), false);
  assert.equal(encoded.includes('maya@example.test'), false);
  assert.equal(encoded.includes('private-photo'), false);
});

/* The tool is named for the person's context, so it has to carry the store that holds
   what Hearth was told. It used to return plans, follow-ups and memories and silently
   leave out every fact and preference the user had said out loud — a model reading this
   would answer "I don't have anything about that" about something it had been told. */
test('person retrieval carries what Hearth was told, not only what the app recorded', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const written = setup.globalObject.HearthLifeContext.record({
    kind: 'preference',
    personIds: ['1'],
    text: 'Maya only drinks decaf after four',
    provenance: { sourceType: 'conversation' }
  });
  assert.equal(written.ok, true);

  const revision = setup.globalObject.HearthAgent.getContext().revision;
  const result = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'read-context',
    name: 'get_person_context',
    arguments: { person_id: '1' },
    contextRevision: revision
  }, { sessionId: 'test-session' });

  assert.equal(result.ok, true);
  assert.equal(result.value.context.length, 1);
  assert.equal(result.value.context[0].text, 'Maya only drinks decaf after four');
  assert.equal(result.value.context[0].kind, 'preference');
  assert.equal(result.value.context[0].source, 'conversation', 'provenance travels with the record');
  assert.ok(result.value.context[0].id, 'a stable id, so a later correction can name it');

  // A corrected claim stops being context rather than becoming a second opinion.
  setup.globalObject.HearthLifeContext.supersede(written.note.id);
  const after = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'read-context-2',
    name: 'get_person_context',
    arguments: { person_id: '1' },
    contextRevision: setup.globalObject.HearthAgent.getContext().revision
  }, { sessionId: 'test-session' });
  assert.equal(after.value.context.length, 0);
});

test('relevant retrieval includes only the selected bounded memory', async () => {
  const setup = fixture();
  setup.elements.get('memoryDetailSheet').classList.add('show');
  setup.globalObject.openMemoryDetail({ memoryId: 'memory-1' });
  await new Promise(resolve => setImmediate(resolve));
  const revision = setup.globalObject.HearthAgent.getContext().revision;
  const result = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'relevant-memory',
    name: 'get_relevant_hearth_context',
    arguments: {},
    contextRevision: revision
  }, { sessionId: 'test-session' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.memories.map(memory => memory.id), ['memory-1']);
  assert.equal(result.value.memories[0].text, 'Maya laughed about the burnt pie.');
});

test('a proposed memory uses the existing review and becomes current unsaved context', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  const revision = setup.globalObject.HearthAgent.getContext().revision;
  const result = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'memory-draft',
    name: 'open_memory_draft',
    arguments: { text: 'Maya laughed about the burnt pie.', person_ids: ['1'] },
    contextRevision: revision
  }, { sessionId: 'test-session' });
  assert.equal(result.ok, true);
  assert.equal(result.value.saved, false);
  await new Promise(resolve => setTimeout(resolve, 10));
  const screen = setup.globalObject.HearthAgent.getContext().providers.screen;
  assert.equal(screen.unsavedChanges, true);
  assert.equal(screen.draft.fields.text, 'Maya laughed about the burnt pie.');
  assert.equal(setup.globalObject.HearthAgent.getTools().some(tool => tool.name === 'navigate_to_existing_screen'), false);
  const blocked = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'replace-unsaved',
    name: 'navigate_to_existing_screen',
    arguments: { destination: 'tales' },
    contextRevision: setup.globalObject.HearthAgent.getContext().revision
  }, { sessionId: 'test-session' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 'unsaved_changes');
});

test('revoking remote consent closes an active session immediately', async () => {
  const setup = fixture();
  let closes = 0;
  const transport = {
    async connect() { return { async send() {}, async close() { closes += 1; } }; }
  };
  setup.globalObject.HearthAgent.configure({
    transport,
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  await setup.globalObject.HearthAgent.start();
  assert.equal(setup.globalObject.HearthAgent.isActive(), true);

  /* `configure` updates only the keys it is given, so that an integration handing over a
     transport cannot silently revoke a permission the user granted — and so that granting
     consent cannot silently drop the transport. An empty call therefore changes nothing. */
  assert.equal(setup.globalObject.HearthAgent.configure({}), true);
  assert.equal(setup.globalObject.HearthAgent.isActive(), true);

  // Revocation is said explicitly, either by passing consent: null or by asking for it.
  assert.equal(setup.globalObject.HearthAgent.configure({ consent: null }), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.globalObject.HearthAgent.isActive(), false);
  assert.equal(setup.globalObject.HearthAgent.getStatus().available, false);
  assert.equal(setup.globalObject.document.body.classList.contains('recording'), false);
  assert.equal(closes, 1);
});

test('revokeConsent closes an active session and leaves the transport in place', async () => {
  const setup = fixture();
  let closes = 0;
  const transport = { async connect() { return { async send() {}, async close() { closes += 1; } }; } };
  setup.globalObject.HearthAgent.configure({
    transport,
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  await setup.globalObject.HearthAgent.start();
  assert.equal(setup.globalObject.HearthAgent.isActive(), true);

  assert.equal(setup.globalObject.HearthAgent.revokeConsent(), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.globalObject.HearthAgent.isActive(), false);
  assert.equal(closes, 1);

  // The build still has a voice; this user has simply said no to it, and can say yes again
  // without the deployer reconfiguring anything.
  assert.equal(setup.globalObject.HearthAgent.hasTransport(), true);
  assert.equal(setup.globalObject.HearthAgent.needsConsent(), true);
  assert.equal(setup.globalObject.HearthAgent.grantConsent(), true);
  assert.equal(setup.globalObject.HearthAgent.isAvailable(), true);
});

test('a failed realtime connection disables that transport without falling back to local capture', async () => {
  const setup = fixture();
  const originalHearthTap = setup.globalObject.hearthTap;
  setup.globalObject.HearthAgent.configure({
    transport: { async connect() { throw new Error('offline'); } },
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  const result = await setup.globalObject.HearthAgent.start();
  assert.equal(result.state, 'error');
  assert.equal(result.available, false);
  assert.equal(setup.globalObject.HearthAgent.isAvailable(), false);
  assert.equal(setup.globalObject.hearthTap, originalHearthTap);
  const retried = await setup.globalObject.HearthAgent.toggle();
  assert.equal(retried.reason, 'transport_or_consent_unavailable');
  assert.equal(setup.refreshes.includes('legacy-capture'), false);
  assert.deepEqual(setup.surfaceCalls.filter(call => call === 'openHearth' || call === 'closeHearth'), []);
});

test('a failed shared-state write rolls the in-memory plan back', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  setup.globalObject.hearthSafeSet = () => false;
  const revision = setup.globalObject.HearthAgent.getContext().revision;
  const failed = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'write-failure',
    name: 'update_plan_draft',
    arguments: { plan_id: 'plan-1', activity: 'This should not remain' },
    contextRevision: revision
  }, { sessionId: 'test-session' });
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'tool_error');
  const plan = await setup.globalObject.HearthAgentKernelInstance.tools.execute({
    id: 'read-after-failure',
    name: 'get_plan',
    arguments: { plan_id: 'plan-1' },
    contextRevision: revision
  }, { sessionId: 'test-session' });
  assert.equal(plan.ok, true);
  assert.equal(plan.value.activity, 'Call Maya');
});

/* ── What Hearth was told, reached through the bridge ──────────────────────────────
   The domain tests in life-context.mjs prove the mutation pipeline. These prove the
   wiring: that the tools register, that they are reachable from wherever the user is
   standing rather than only from the screens planning happens on, and that a failure
   crossing two stores puts everything back. */

/* `let` bindings from a vm script live in the context's lexical scope rather than on the
   context object, so the app's own arrays have to be read from inside. */
const evaluate = (setup, expression) => vm.runInContext(expression, setup.context);

const run = (setup, name, args, sessionId = 'test-session') =>
  setup.globalObject.HearthAgentKernelInstance.tools.execute(
    { id: `call-${name}`, name, arguments: args, contextRevision: setup.globalObject.HearthAgent.getContext().revision },
    { sessionId }
  );

test('something said in passing is kept, and found again by a later question', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const kept = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-1',
    notes: [{ person_ref: 'Maya', kind: 'preference', text: 'Maya really liked that gold necklace we saw' }]
  });
  assert.equal(kept.ok, true);
  assert.equal(kept.value.ok, true);
  assert.equal(kept.value.written.notes.length, 1);

  const found = await run(setup, 'search_hearth_context', { person_ids: ['1'], query: 'necklace' });
  assert.equal(found.ok, true);
  assert.equal(found.value.notes.length, 1);
  assert.match(found.value.notes[0].text, /gold necklace/);

  // And it survives the session: the store is on the same storage the app reloads from.
  assert.match(setup.storage.get('hearth_life_context_v1'), /gold necklace/);
});

test('remembering is offered on every screen, and moving a calendar event is not', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  setup.globalObject.go('profile');
  await new Promise(resolve => setImmediate(resolve));

  const offered = setup.globalObject.HearthAgent.getTools().map(tool => tool.name);
  assert.equal(offered.includes('remember_life_context'), true);
  assert.equal(offered.includes('search_hearth_context'), true);
  assert.equal(offered.includes('resolve_person'), true);
  assert.equal(offered.includes('commit_occurrence'), false, 'a calendar write still needs the plan in view');

  const kept = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-you',
    notes: [{ person_ref: 'Maya', kind: 'fact', text: 'Maya started medical school' }]
  });
  assert.equal(kept.value.ok, true);
});

test('a half-typed draft blocks screen actions but not quiet remembering', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  setup.elements.get('showUpSheet').classList.add('show');
  setup.elements.get('showUpDraft').value = 'Dinner on Thursday maybe';
  await new Promise(resolve => setImmediate(resolve));

  const blocked = await run(setup, 'update_plan_draft', { plan_id: 'plan-1', activity: 'Rewritten' });
  assert.equal(blocked.status, 'unsaved_changes');

  const kept = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-draft',
    notes: [{ person_ref: 'Maya', kind: 'fact', text: 'Maya is moving to Denver in spring' }]
  });
  assert.equal(kept.ok, true);
  assert.equal(kept.value.ok, true);
});

test('a person Hearth cannot identify is a question, and nothing is written', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  const attempted = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-unknown',
    notes: [{ person_ref: 'Brian', kind: 'fact', text: 'Brian and I went hiking today' }]
  });
  assert.equal(attempted.ok, true, 'the tool ran');
  assert.equal(attempted.value.ok, false, 'and reported that it kept nothing');
  assert.equal(attempted.value.rejected[0].reason, 'unresolved_person');
  assert.equal(setup.storage.get('hearth_life_context_v1'), undefined);
});

test('a memory that fails to save takes the whole moment back with it', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  setup.globalObject.HearthMemories.failCreates = true;

  const attempted = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-partial',
    notes: [{ person_ref: 'Maya', kind: 'life_event', text: 'Maya got the internship' }],
    memories: [{ person_refs: ['Maya'], text: 'Drove to Park City to celebrate' }]
  });

  assert.equal(attempted.value.ok, false);
  assert.equal(attempted.value.failure.stage, 'memory');
  assert.equal(attempted.value.failure.restored, true);

  const found = await run(setup, 'search_hearth_context', { person_ids: ['1'], query: 'internship' });
  assert.deepEqual(found.value.notes, [], 'the fact did not survive its own memory failing');
});

test('a correction stops the earlier version being treated as true', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  await run(setup, 'remember_life_context', {
    mutation_id: 'turn-a',
    notes: [{ person_ref: 'Maya', kind: 'life_event', text: 'Maya got the Adobe job' }]
  });
  const corrected = await run(setup, 'correct_life_context', {
    mutation_id: 'turn-b',
    supersedes_about: 'Maya',
    supersedes_query: 'Adobe job',
    replacement: { person_ref: 'Maya', kind: 'life_event', text: 'Maya got the Figma job' }
  });
  assert.equal(corrected.value.ok, true);
  assert.equal(corrected.value.superseded.length, 1);

  const found = await run(setup, 'search_hearth_context', { person_ids: ['1'], query: 'job' });
  assert.equal(found.value.notes.length, 1);
  assert.match(found.value.notes[0].text, /Figma/);
});

test('remembering is reversible, and rolling back restores every store it touched', async () => {
  const setup = fixture();
  const transport = { async connect() { return { async send() {}, async close() {} }; } };
  setup.globalObject.HearthAgent.configure({
    transport,
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  const session = await setup.globalObject.HearthAgent.start();
  await new Promise(resolve => setImmediate(resolve));

  const kept = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-rollback',
    notes: [{ person_ref: 'Maya', kind: 'fact', text: 'Maya took up bouldering' }],
    intentions: [{ person_ref: 'Maya', text: 'Ask how the climbing gym is going' }]
  }, session.sessionId);
  assert.equal(kept.value.ok, true);
  assert.ok(kept.rollbackToken, 'an internal write is reversible');
  assert.equal(evaluate(setup, 'COMMITMENTS.length'), 1);

  const undone = await setup.globalObject.HearthAgent.rollback(kept.rollbackToken);
  assert.equal(undone.ok, true);
  assert.equal(undone.value.restored, true);
  // Both stores go back together: the note and the follow-up were one moment.
  assert.equal(evaluate(setup, 'COMMITMENTS.length'), 0);
  const found = await run(setup, 'search_hearth_context', { person_ids: ['1'], query: 'bouldering' }, session.sessionId);
  assert.deepEqual(found.value.notes, []);
});

test('a spoken reference resolves without creating or merging anyone', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  const resolved = await run(setup, 'resolve_person', { reference: 'Maya' });
  assert.equal(resolved.value.status, 'resolved');
  assert.equal(resolved.value.personId, '1');

  const unknown = await run(setup, 'resolve_person', { reference: 'Brian' });
  assert.equal(unknown.value.status, 'unresolved');
  assert.equal(evaluate(setup, 'PEOPLE.length'), 1, 'nobody was created');
});

/* ── The tools the substrate gained ─────────────────────────────────────────
   These are the model-facing surface for interaction, commitment, alias and undo. What
   is under test here is the tool contract itself: what a model can reach, what comes
   back, and what the kernel refuses. */

test('an interaction is recorded through the tool and answers "when did I last see them"', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const kept = await run(setup, 'record_interaction', {
    mutation_id: 'turn-saw-maya',
    person_refs: ['Maya'],
    occurred_at: '2026-08-16T15:00:00Z',
    channel: 'in_person',
    title: 'Coffee after church'
  });
  assert.equal(kept.value.ok, true);
  assert.equal(kept.value.written.interactions.length, 1);

  const asked = await run(setup, 'get_recent_interactions', { person_id: '1' });
  assert.equal(asked.value.found, 1);
  assert.equal(asked.value.interactions[0].occurredAt, '2026-08-16T15:00:00.000Z');
  assert.equal(asked.value.interactions[0].channel, 'in_person');
  assert.equal(asked.value.interactions[0].channelKnown, true);

  // Asking specifically about seeing someone must not be answered by other contact.
  const byPhone = await run(setup, 'get_recent_interactions', { person_id: '1', channels: ['phone'] });
  assert.equal(byPhone.value.found, 0);
});

test('an interaction whose channel was not said is reported as unknown, never as seen', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  await run(setup, 'record_interaction', { mutation_id: 'turn-vague', person_refs: ['Maya'], occurred_at: '2026-08-16T15:00:00Z' });

  const asked = await run(setup, 'get_recent_interactions', { person_id: '1' });
  assert.equal(asked.value.interactions[0].channel, null);
  assert.equal(asked.value.interactions[0].channelKnown, false);
  assert.match(asked.value.interactions[0].description, /unrecorded/);
});

test('a promise carries its due time and who it was made to, and completes once', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const made = await run(setup, 'create_commitment', {
    mutation_id: 'turn-promise',
    person_ref: 'Maya',
    text: 'Check in about the interview',
    kind: 'promise',
    due_at: '2026-08-21T17:00:00Z'
  });
  assert.equal(made.value.ok, true);

  const open = await run(setup, 'get_open_commitments', {});
  assert.equal(open.value.found, 1);
  assert.equal(open.value.commitments[0].kind, 'promise');
  assert.equal(open.value.commitments[0].dueAt, '2026-08-21T17:00:00.000Z');
  assert.equal(open.value.commitments[0].owedToPersonId, '1');

  const done = await run(setup, 'complete_commitment', { commitment_id: open.value.commitments[0].id });
  assert.equal(done.value.status, 'closed');
  assert.equal((await run(setup, 'get_open_commitments', {})).value.found, 0);
  assert.equal(evaluate(setup, 'COMMITMENTS.length'), 1, 'history remains');

  // Doing it twice is refused rather than quietly moving when the user actually did it.
  const again = await run(setup, 'complete_commitment', { commitment_id: open.value.commitments[0].id });
  assert.equal(again.ok, false);
  assert.equal(again.status, 'tool_error');
  assert.match(again.message, /already settled/);

  /* Nothing said what "check in" would be, so nothing is claimed about whether they spoke. */
  assert.equal(done.value.interactionRecorded, false);
  assert.deepEqual((await run(setup, 'get_recent_interactions', { person_id: '1' })).value.interactions, []);
});

/* The same invariant the Tending answer holds, reached the other way. A model closing a
   promise to call someone is the user confirming contact, and it has to land in the one
   occurrence store the question "when did I last talk to them" is answered from. */
test('completing a promise whose action was contact records it, exactly once', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'create_commitment', {
    mutation_id: 'turn-call',
    person_ref: 'Maya',
    text: 'call her tomorrow',
    kind: 'promise',
    completion_effect: 'interaction'
  });
  const open = await run(setup, 'get_open_commitments', {});
  assert.equal((await run(setup, 'get_recent_interactions', { person_id: '1' })).value.interactions.length, 0,
    'promising is not doing');

  const done = await run(setup, 'complete_commitment', { commitment_id: open.value.commitments[0].id });
  assert.equal(done.value.status, 'closed');
  assert.equal(done.value.interactionRecorded, true, 'the model is told what was written, so it does not write it again');

  const asked = await run(setup, 'get_recent_interactions', { person_id: '1' });
  assert.equal(asked.value.interactions.length, 1);
  assert.equal(asked.value.interactions[0].channelKnown, false, 'Hearth was told it happened, not how');
  assert.equal(evaluate(setup, 'HearthCalendarStack.occurrences.all().length'), 1);
});

test('completing a commitment that was an errand claims no contact', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'create_commitment', {
    mutation_id: 'turn-gift',
    person_ref: 'Maya',
    text: 'order flowers for her',
    kind: 'intention',
    completion_effect: 'non_interaction'
  });
  const open = await run(setup, 'get_open_commitments', {});
  const done = await run(setup, 'complete_commitment', { commitment_id: open.value.commitments[0].id });

  assert.equal(done.value.status, 'closed');
  assert.equal(done.value.interactionRecorded, false);
  assert.deepEqual((await run(setup, 'get_recent_interactions', { person_id: '1' })).value.interactions, []);
});

/* "I just called Maya" while a promise to call her is open. Saying the call happened is
   saying the promise was kept, so reporting it settles the promise — one sentence from the
   user, one closed loop — and one phone call still leaves exactly one record.

   This test used to close the promise with a second `complete_commitment` call and assert
   that it was still open until then. That was the defect: `completes_commitment_id` stamped
   the occurrence with the commitment's causal identity — this call *was* the doing of that
   promise — while the commitment store went on holding it open, so Tending kept asking the
   user to do the thing they had just said they did. The one-record invariant below is
   unchanged and is still the point; only who closes the loop has been corrected. */
test('recording a call as the doing of a commitment closes it and leaves one record', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'create_commitment', {
    mutation_id: 'turn-promise', person_ref: 'Maya', text: 'call her', kind: 'promise', completion_effect: 'interaction'
  });
  const open = await run(setup, 'get_open_commitments', {});
  const commitmentId = open.value.commitments[0].id;

  const spoken = await run(setup, 'record_interaction', {
    mutation_id: 'turn-called', person_refs: ['Maya'], channel: 'phone',
    title: 'Called Maya', completes_commitment_id: commitmentId
  });
  assert.equal(spoken.value.written.interactions.length, 1);
  assert.deepEqual(spoken.value.closed, [commitmentId], 'the promise the call kept is settled by reporting it');

  const still = await run(setup, 'get_open_commitments', {});
  assert.equal(still.value.found, 0, 'nothing is left asking to be done');

  // Closing it a second time changes nothing and says so, rather than writing another call.
  const again = await run(setup, 'complete_commitment', { commitment_id: commitmentId });
  assert.equal(again.ok, false);
  assert.match(again.message, /already settled/);

  const asked = await run(setup, 'get_recent_interactions', { person_id: '1' });
  assert.equal(asked.value.interactions.length, 1, 'one call, one record');
  assert.equal(asked.value.interactions[0].channel, 'phone', 'and the record the model wrote is the one kept');
  assert.equal(evaluate(setup, 'HearthCalendarStack.occurrences.all().length'), 1);
});

/* Two calls with the same person on the same afternoon are two calls. Nothing about their
   proximity may collapse them, and only a claim that they are the same action could. */
test('two separate calls with the same person stay two records', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'record_interaction', {
    mutation_id: 'turn-noon', person_refs: ['Maya'], channel: 'phone',
    title: 'I called Maya about the move', occurred_at: '2026-08-19T12:00:00Z'
  });
  await run(setup, 'record_interaction', {
    mutation_id: 'turn-evening', person_refs: ['Maya'], channel: 'phone',
    title: 'Maya called me back about her sister', occurred_at: '2026-08-19T17:00:00Z'
  });

  const asked = await run(setup, 'get_recent_interactions', { person_id: '1' });
  assert.equal(asked.value.interactions.length, 2, 'both happened, so Hearth holds both');
  assert.match(asked.value.interactions[0].title, /her sister/, 'newest first');
  assert.equal(evaluate(setup, 'HearthCalendarStack.occurrences.all().length'), 2);
});

test('cancelling one commitment leaves everything else from that moment alone', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const kept = await run(setup, 'remember_life_context', {
    mutation_id: 'turn-moment',
    notes: [{ person_ref: 'Maya', kind: 'fact', text: 'Started a new job at Fathom' }],
    interactions: [{ person_refs: ['Maya'], channel: 'in_person', occurred_at: '2026-08-16T15:00:00Z' }],
    intentions: [{ person_ref: 'Maya', text: 'Check in about the new job', kind: 'promise' }]
  });
  assert.equal(kept.value.ok, true);

  const open = await run(setup, 'get_open_commitments', {});
  const released = await run(setup, 'cancel_commitment', { commitment_id: open.value.commitments[0].id });
  assert.equal(released.value.status, 'released');
  assert.equal(released.value.outcome, 'let_go');

  const context = await run(setup, 'get_person_context', { person_id: '1' });
  assert.equal(context.value.intentions.length, 0, 'nothing is owed any more');
  assert.equal(context.value.context.length, 1, 'and the fact stayed');
  assert.equal(context.value.recentInteractions.length, 1, 'and so did the interaction');
});

test('forgetting a moment withdraws it whole, and is reversible in its own right', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'remember_life_context', {
    mutation_id: 'turn-withdraw',
    notes: [{ person_ref: 'Maya', kind: 'fact', text: 'Started a new job at Fathom' }],
    intentions: [{ person_ref: 'Maya', text: 'Ask how week one went', kind: 'intention' }]
  });
  assert.equal(evaluate(setup, 'COMMITMENTS.length'), 1);

  const forgotten = await run(setup, 'forget_moment', { mutation_id: 'turn-withdraw' });
  assert.equal(forgotten.value.ok, true);
  assert.equal(forgotten.value.removed.notes.length, 1);
  assert.equal(forgotten.value.removed.intentions.length, 1);
  assert.equal(evaluate(setup, 'COMMITMENTS.length'), 0);
  assert.deepEqual((await run(setup, 'get_person_context', { person_id: '1' })).value.context, []);
});

test('an alias is written against a real person, refuses a collision, and is reversible', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const added = await run(setup, 'update_person_alias', { person_id: '1', alias: 'May' });
  assert.equal(added.value.ok, true);
  const resolved = await run(setup, 'resolve_person', { reference: 'May' });
  assert.equal(resolved.value.status, 'resolved');
  assert.equal(resolved.value.personId, '1');
  assert.equal(resolved.value.via, 'alias');

  // Nobody is ever created to hold a name.
  const invented = await run(setup, 'update_person_alias', { person_id: '404', alias: 'Audrey' });
  assert.equal(invented.ok, false);
  assert.match(invented.message, /Person not found/);
  assert.equal(evaluate(setup, 'PEOPLE.length'), 1);

  const removed = await run(setup, 'update_person_alias', { person_id: '1', alias: 'May', action: 'remove' });
  assert.equal(removed.value.ok, true);
  assert.equal((await run(setup, 'resolve_person', { reference: 'May' })).value.status, 'unresolved');
});

test('a question that names nobody can still be searched', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  await run(setup, 'remember_life_context', {
    mutation_id: 'turn-open',
    notes: [{ person_ref: 'Maya', kind: 'life_event', text: 'Having surgery next week' }]
  });

  const found = await run(setup, 'search_hearth_context', { query: 'surgery' });
  assert.equal(found.value.notes.length, 1);
  assert.equal(found.value.notes[0].personIds[0], '1');
  // Still honest when it knows nothing.
  assert.deepEqual((await run(setup, 'search_hearth_context', { query: 'wedding' })).value.notes, []);
});

test('the new life tools are reachable wherever the user is standing, and none of them can reach a calendar', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));
  setup.globalObject.go('circle');
  setup.elements.get('sheet').classList.add('show');

  const names = setup.globalObject.HearthAgent.getTools().map(tool => tool.name);
  for (const name of ['record_interaction', 'create_commitment', 'complete_commitment', 'cancel_commitment', 'update_person_alias', 'forget_moment', 'get_recent_interactions', 'get_open_commitments']) {
    assert.equal(names.includes(name), true, `${name} is available on a person profile`);
  }

  const policies = new Map(setup.globalObject.HearthAgent.getTools().map(tool => [tool.name, tool.policy]));
  assert.equal(policies.get('get_recent_interactions'), 'read');
  assert.equal(policies.get('get_open_commitments'), 'read');
  for (const name of ['record_interaction', 'create_commitment', 'complete_commitment', 'cancel_commitment', 'update_person_alias', 'forget_moment']) {
    assert.equal(policies.get(name), 'local_reversible', `${name} writes only inside Hearth`);
  }
  // Nothing here was quietly promoted into the calendar family.
  assert.equal(names.includes('commit_occurrence'), false, 'a person profile still cannot write to a calendar');
});

/* ── The Journal ────────────────────────────────────────────────────────────────
   Registration is not availability: `js/agent/hearth-instructions.js` decides what a model
   may actually call, and nine registered tools are withheld there. These assert the
   whitelist and then call through the runtime, because a name on a list that the kernel
   refuses is the same as no tool at all. */

test('both Journal tools are offered to conversation and one of them answers through the runtime', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  const offered = Instructions.conversationTools({});
  assert.equal(offered.includes('get_day'), true, 'the day read is whitelisted, not merely registered');
  assert.equal(offered.includes('write_journal_entry'), true);

  const policies = new Map(setup.globalObject.HearthAgent.getTools().map(tool => [tool.name, tool.policy]));
  assert.equal(policies.get('get_day'), 'read');
  assert.equal(policies.get('write_journal_entry'), 'local_reversible', 'keeping a day is undoable and local');

  const answered = await run(setup, 'get_day', { date: '2026-08-19' });
  assert.equal(answered.ok, true, 'and the whitelisted name actually executes');
  assert.equal(answered.value.day, '2026-08-19');
  assert.equal(answered.value.found, 0, 'an empty day is an honest answer');
});

test('a day composes what Hearth already holds across kinds, and states the period it answered about', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'record_interaction', {
    mutation_id: 'turn-day-1', person_refs: ['Maya'], channel: 'phone',
    title: 'Maya called about her sister', occurred_at: '2026-08-19T17:00:00'
  });
  await run(setup, 'write_journal_entry', {
    mutation_id: 'turn-day-2', date: '2026-08-19', text: 'Long call with Maya. She sounded better than last week.'
  });

  const day = await run(setup, 'get_day', { date: '2026-08-19' });
  assert.equal(day.ok, true);
  assert.equal(day.value.interactions.length, 1);
  assert.equal(day.value.interactions[0].channel, 'phone');
  assert.deepEqual(day.value.interactions[0].people, [{ personId: '1', name: 'Maya Chen' }]);
  assert.equal(day.value.entries.length, 1);
  assert.match(day.value.entries[0].text, /sounded better/);
  assert.ok(day.value.window.startAt < day.value.window.endAt, 'the bounds it answered about are stated');

  const quiet = await run(setup, 'get_day', { date: '2026-08-20' });
  assert.equal(quiet.value.found, 0, 'and a neighbouring day is not reached for');
});

test('a day Hearth cannot bound is refused rather than widened', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  for (const date of ['yesterday ', '2026-02-31', '2026-8-19 ']) {
    const refused = await run(setup, 'get_day', { date });
    assert.equal(refused.ok, false, date);
    assert.match(refused.message, /YYYY-MM-DD/);
  }
});

test('what Hearth writes into a journal is stamped with the channel it actually used', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'write_journal_entry', { mutation_id: 'turn-typed', date: '2026-08-19', text: 'A long, ordinary Tuesday.' });
  const entries = setup.globalObject.HearthJournal.forDay('2026-08-19');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].provenance.source, 'written', 'a typed conversation is writing, not speaking');
  assert.equal(entries[0].provenance.mutationId, 'turn-typed');

  // The model has no way to claim an origin of its own: there is no such argument.
  const schema = setup.globalObject.HearthAgent.getTools().find(tool => tool.name === 'write_journal_entry').inputSchema;
  assert.deepEqual(Object.keys(schema.properties).sort(), ['date', 'mutation_id', 'text']);
});

test('the same journal write delivered twice is one entry', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'write_journal_entry', { mutation_id: 'turn-twice', date: '2026-08-19', text: 'The pears finally ripened.' });
  const again = await run(setup, 'write_journal_entry', { mutation_id: 'turn-twice', date: '2026-08-19', text: 'The pears finally ripened.' });

  assert.equal(again.value.duplicate, true);
  assert.equal(setup.globalObject.HearthJournal.forDay('2026-08-19').length, 1);
});

test('a journal entry written in one moment is withdrawn by forgetting that moment', async () => {
  const setup = fixture();
  await new Promise(resolve => setImmediate(resolve));

  await run(setup, 'write_journal_entry', {
    mutation_id: 'turn-withdraw-day', date: '2026-08-19', text: 'Said more than I meant to about work.'
  });
  assert.equal(setup.globalObject.HearthJournal.forDay('2026-08-19').length, 1);

  const forgotten = await run(setup, 'forget_moment', { mutation_id: 'turn-withdraw-day' });
  assert.equal(forgotten.value.ok, true);
  assert.equal(forgotten.value.removed.entries.length, 1, 'the day the moment wrote goes with it');
  assert.equal(setup.globalObject.HearthJournal.forDay('2026-08-19').length, 0);
  assert.equal((await run(setup, 'get_day', { date: '2026-08-19' })).value.entries.length, 0,
    'and it is gone from the read as well as from the store');
});

test('a journal write can be rolled back, and neither Journal tool can reach a calendar', async () => {
  const setup = fixture();
  const transport = { async connect() { return { async send() {}, async close() {} }; } };
  setup.globalObject.HearthAgent.configure({
    transport,
    consent: { granted: true, version: setup.globalObject.HearthAgent.consentVersion }
  });
  const session = await setup.globalObject.HearthAgent.start();
  await new Promise(resolve => setImmediate(resolve));

  const written = await run(setup, 'write_journal_entry', { mutation_id: 'turn-roll', date: '2026-08-19', text: 'A day I might take back.' }, session.sessionId);
  assert.equal(written.ok, true);
  assert.ok(written.rollbackToken, 'keeping a day is undoable');
  /* Spoken, because this one arrived on the voice session. Hearth stamps the channel it
     knows it used rather than being told one. */
  assert.equal(setup.globalObject.HearthJournal.forDay('2026-08-19')[0].provenance.source, 'spoken');

  const rolled = await setup.globalObject.HearthAgent.rollback(written.rollbackToken);
  assert.equal(rolled.ok, true);
  assert.equal(setup.globalObject.HearthJournal.forDay('2026-08-19').length, 0, 'the entry is gone again');

  const names = setup.globalObject.HearthAgent.getTools().map(tool => tool.name);
  assert.equal(names.includes('get_day'), true);
  assert.equal(names.includes('write_journal_entry'), true);
  for (const tool of setup.globalObject.HearthAgent.getTools()) {
    if (tool.name !== 'get_day' && tool.name !== 'write_journal_entry') continue;
    assert.equal(/calendar|event/i.test(JSON.stringify(tool.inputSchema)), false, `${tool.name} takes nothing about a calendar`);
  }
});
