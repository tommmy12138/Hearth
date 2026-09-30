/* A whole Hearth, in a sandbox, with a swappable model behind it.

   The evaluation suite needs the real thing: the real tool handlers, the real kernel with
   its real policy tiers, the real stores with their real provenance and supersession, and
   the real conversational whitelist. A hand-built approximation would grade the
   approximation. So this loads the actual application modules into a `vm` context with
   enough of a DOM for the bridge to install, and hands back the runtime the app itself uses.

   The model is reached through a fake `fetch` that speaks the OpenAI Responses API wire
   format. That is deliberate: the adapter's own translation — tool descriptors out, function
   calls in, results back — is part of what an eval should be grading, and stubbing at the
   network boundary is the only place that leaves all of it under test. Pointing the same
   suite at a real provider is then a matter of not installing the stub.

   Not a test file. Lives under `tests/support/` so `node --test tests/*.mjs` does not
   collect it.

   Importing it installs the offline guard, because a world built with `provider: null` reaches
   whatever address it was given over the real network: only loopback is allowed from a test. */
import './offline-guard.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

/* The app's own modules, in `index.html`'s order. `realtime-agent.js` is not among them: the app
   stopped loading it on 2026-09-28, so a world is built without it too, and the few tests that
   still exercise that dormant harness ask for it with `realtime: true`. */
const REALTIME_MODULE = '../../js/integrations/realtime-agent.js';
const MODULES = [
  '../../js/agent/agent-kernel.js',
  '../../js/domain/occurrence.js',
  '../../js/domain/calendar-link.js',
  '../../js/domain/plan-bridge.js',
  '../../js/domain/life-context.js',
  '../../js/domain/journal.js',
  '../../js/domain/opportunity.js',
  '../../js/domain/attention.js',
  '../../js/domain/commitment.js',
  '../../js/domain/people-query.js',
  '../../js/domain/person-history.js',
  '../../js/domain/self-model.js',
  '../../js/domain/person-identity.js',
  '../../js/domain/identity-registry.js',
  '../../js/integrations/apple-contacts-provider.js',
  '../../js/domain/person-lifecycle.js',
  '../../js/domain/person-groups.js',
  '../../js/calendar/event-repository.js',
  '../../js/calendar/sync-coordinator.js',
  '../../js/commands/hearth-commands.js',
  '../../js/agent/entity-resolver.js',
  '../../js/agent/session-working-set.js',
  '../../js/agent/life-context-mutation.js',
  '../../js/agent/turn-trace.js',
  '../../js/agent/dev-trace-store.js',
  '../../js/agent/turn-cost.js',
  '../../js/agent/hearth-instructions.js',
  '../../js/agent/intelligence-runtime.js',
  '../../js/agent/turn-receipt.js',
  '../../js/integrations/openai-responses.js',
  '../../js/integrations/openai-speech.js',
  '../../js/integrations/hearth-agent-bridge.js'
];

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
    style: { display: shown ? 'flex' : 'none' },
    dataset: {}, value: '', disabled: true, childNodes: [],
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); }
  };
}

/* Two Jamies, on purpose. Ambiguity is the normal case in a real address book, and an
   evaluation suite where every name is unique never exercises the one behaviour that
   protects the user from a fact filed under the wrong person. */
export const SEED_PEOPLE = () => ([
  { id: 1, name: 'Jamie Rivera', cat: 'friends', details: ['Climbs at the north gym'] },
  { id: 2, name: 'Jamie Osei', cat: 'professional', details: ['Works with me at Fathom'] },
  { id: 3, name: 'Ryan Patel', cat: 'friends', details: [] },
  { id: 4, name: 'Kelly Moore', cat: 'friends', details: [] },
  { id: 5, name: 'Arthur Okafor', cat: 'family', meta: 'Family', details: ['My dad.'] }
]);

/* A provider that answers from a script.

   Each step is one HTTP round trip and is returned in the Responses API's own shape, so the
   adapter parses it exactly as it would parse OpenAI. A step may be a function, which
   receives the request body — that is how an eval asserts on what the model was actually
   offered, or branches on whether a retrieval already happened. */
export function scriptedProvider(steps) {
  const requests = [];
  let index = 0;
  let sequence = 0;
  return {
    requests,
    get requestCount() { return requests.length; },
    async fetch(url, options) {
      const body = JSON.parse(options.body);
      requests.push(body);
      const step = typeof steps === 'function' ? steps(body, requests.length - 1) : steps[Math.min(index, steps.length - 1)];
      index += 1;
      const resolved = typeof step === 'function' ? step(body, requests.length - 1) : step;

      if (resolved?.httpStatus) {
        return { ok: false, status: resolved.httpStatus, async text() { return resolved.errorBody || ''; } };
      }
      if (resolved?.networkError) throw Object.assign(new Error('network down'), { name: resolved.networkError });

      const output = [];
      /* A reasoning model under `store: false` emits one of these before the calls it led to,
         carrying opaque `encrypted_content`, and the adapter is required to send it back
         untouched on the next pass. Opt-in per step so the existing evals stay unchanged,
         because the point of the flag is to test the replay path rather than to make every
         scenario carry a shape only some models produce. */
      if (resolved?.reasoning) {
        sequence += 1;
        output.push({
          id: `rs_${sequence}`,
          type: 'reasoning',
          summary: [],
          encrypted_content: `opaque-${sequence}`
        });
      }
      for (const call of resolved?.toolCalls || []) {
        sequence += 1;
        output.push({
          id: `fc_${sequence}`,
          call_id: call.callId || `call_${sequence}`,
          type: 'function_call',
          name: call.name,
          arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments || {})
        });
      }
      if (resolved?.text) {
        output.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: resolved.text }] });
      }
      return {
        ok: true, status: 200,
        async json() {
          /* A step may state its own usage. The default stays exactly what it was, so no
             existing scenario changes; the override exists because the dimensions that decide
             whether a cost figure is right — cached input, reasoning tokens, and a provider
             that omits a field rather than reporting zero — cannot be exercised against a
             usage block that is the same on every request. `null` for the whole block models
             a provider that reported no usage at all. */
          const usage = resolved && 'usage' in resolved
            ? resolved.usage
            : { input_tokens: 400 + requests.length * 50, output_tokens: 30, total_tokens: 430 };
          return {
            id: `resp_${requests.length}`, status: 'completed', output,
            ...(resolved?.model ? { model: resolved.model } : {}),
            ...(usage === null ? {} : { usage })
          };
        }
      };
    }
  };
}

/* `provider` has three meanings, and the difference between two of them was silently wrong.

     omitted      a do-nothing scripted stub, for tests that only need the modules loaded
     a provider   that script answers every request
     null         no stub at all — requests go to the real network, which is what a live
                  evaluation means

   The third case used to fall back to the stub, so setting HEARTH_EVAL_ENDPOINT produced a
   run that looked live, passed, and never once reached a model. An eval that cannot fail is
   worse than no eval, so the distinction is now explicit: `undefined` is a stub, `null` is
   the network. */
/* An address book that is deliberately larger than the Hearth, and deliberately awkward.

   Two Alex Chens, because a real directory has them and a suite where every name is unique
   never exercises the one behaviour protecting the user from a memory filed under a stranger.
   A dentist, because most of what a person says names someone they are not trying to stay
   close to. And Jamie Rivera, who is already a Hearth Person, so "the Hearth Person wins"
   has something to win against. */
export const SEED_CONTACTS = () => ([
  { contactId: 'c-daniel', name: 'Daniel Chen', phone: '+1 555 0100', email: 'daniel@example.com' },
  { contactId: 'c-eric', name: 'Eric Zhang', phone: '555-0101', email: '' },
  { contactId: 'c-alex-1', name: 'Alex Chen', organization: 'Northwind', phone: '555-0102', email: '' },
  { contactId: 'c-alex-2', name: 'Alex Chen', organization: 'Fathom', phone: '555-0103', email: '' },
  { contactId: 'c-wong', name: 'Dr. Wong', organization: 'Bright Dental', phone: '555-0104', email: '' },
  { contactId: 'c-jamie', name: 'Jamie Rivera', phone: '555-0105', email: 'jamie@example.com' }
]);

/* `storage` stands for the same device on a later launch: pass a previous world's map and
   this one boots on top of whatever that one left behind, seeding nothing. Without it every
   world starts empty, which is right for grading a conversation and useless for grading
   anything that is supposed to outlive the tab. */
/* `contactCards` stands for what reading one contact in full returns — the photo, birthday and job
   title the index never holds — keyed by contactId. Promotion reads it the way js/app.js reads the
   card through the Contacts plugin, and a contact with no card promotes from the index alone. */
export function createWorld({ people = SEED_PEOPLE(), contacts = SEED_CONTACTS(), contactAccess = 'granted', contactCards = {}, provider, endpoint = 'https://hearth.example/intelligence', consent = true, storage: existingStorage = null, realtime = false, build = null } = {}) {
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
    'hearthGatheringLayer', 'hearthSettingsLayer', 'showUpSheet', 'heCalendarExport', 'sheet',
    'talesMemoryBookSheet',
    'memoryDetailSheet', 'talesEvening', 'hearthCapture', 'editPersonSheet', 'editSaveBtn',
    'navSpark', 'quickCaptureLiveStatus', 'showUpDraft', 'showUpManualDate', 'showUpManualTime',
    'fsText', 'hearthListeningLine'
  ]) add(id);

  const storage = existingStorage || new Map([
    ['hearth_calendar_context', 'off'],
    ['fireside_people', JSON.stringify(people)],
    ['fireside_plans', '[]'],
    ['fireside_commitments', '[]']
  ]);
  if (endpoint) storage.set('hearth_intelligence_endpoint_v1', endpoint);
  if (consent) storage.set('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v2', grantedAt: 1 }));

  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); }
  };

  const document = {
    body: { classList: classList() },
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) { return selector === '.screen' ? screens : []; },
    addEventListener() {}
  };

  const memoryRecords = [];
  const traces = [];
  const activeProvider = provider === undefined ? scriptedProvider([{ text: 'ok' }]) : provider;

  const globalObject = {
    console: { ...console, warn() {}, info() {} },
    document, localStorage,
    setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, Date, Math, JSON, Error, TypeError, RangeError, RegExp,
    String, Number, Boolean, Uint8Array, AbortController,
    MutationObserver: class { observe() {} },
    // No stub means the real one: a live run must actually leave the process.
    fetch: (...args) => (activeProvider ? activeProvider.fetch(...args) : fetch(...args)),
    HearthEvent: { STATE_PLANS: 'state:plans', FOLLOWUP_CREATED: 'followup:created', FOLLOWUP_COMPLETED: 'followup:completed', FOLLOWUP_RELEASED: 'followup:released' },
    HearthEvents: { on() {}, emit() {} },
    HearthStateSync: { refresh() {} },
    HearthMemories: {
      all: () => memoryRecords.slice(),
      create(input) {
        const seen = memoryRecords.find(item => input.idempotencyKey && item.idempotencyKey === input.idempotencyKey);
        if (seen) return seen;
        const record = { ...input, id: `mem-${memoryRecords.length + 1}` };
        memoryRecords.unshift(record);
        return record;
      },
      reload: () => memoryRecords.length,
      byMutationId: id => memoryRecords.filter(item => String(item.sourceContext?.mutationId || '') === String(id)),
      forgetFromMutation(memoryId, mutationId) {
        const index = memoryRecords.findIndex(item => String(item.id) === String(memoryId));
        if (index < 0) return true;
        if (String(memoryRecords[index].sourceContext?.mutationId || '') !== String(mutationId)) return false;
        memoryRecords.splice(index, 1);
        return true;
      }
    },
    hearthSafeSet(key, value) { localStorage.setItem(key, value); return true; },
    savePlans() { localStorage.setItem('fireside_plans', JSON.stringify(globalObject.PLANS || [])); return true; },
    showToast() {},
    /* The four roots, and the names Settings still answers to. `profile` and `you` open the
       presentation rather than a fifth screen, which is what the app does. */
    go(root) {
      if (root === 'profile' || root === 'you' || root === 'settings') { elements.get('hearthSettingsLayer').classList.add('show'); return; }
      elements.get('hearthSettingsLayer').classList.remove('show');
      screens.forEach(screen => { screen.style.display = screen.id === `screen-${root}` ? 'flex' : 'none'; });
    },
    openHearthSettings() { elements.get('hearthSettingsLayer').classList.add('show'); },
    closeHearthSettings() { elements.get('hearthSettingsLayer').classList.remove('show'); },
    openPerson() {}, openShowUpSheet() {}, closeShowUpSheet() {}, rescheduleProposedPlan() {},
    openHearthEvening() {}, closeHearthEvening() {}, hearthOpenCalendarExport() {},
    openMemoryBook() {}, openMemoryDetail() {},
    openHearthReview() {}, openHearthReviewForSource() {}, hearthReviewCapture() {}, closeHearthReview() {},
    HearthIdentity: null
  };
  globalObject.window = globalObject;
  globalObject.globalThis = globalObject;
  /* What a development build carries (`hearth-build.js`, written by `npm run cap:sync`), loaded
     before any of the app's own scripts as it is in the app. */
  if (build) globalObject.HearthBuild = build;

  const context = vm.createContext(globalObject);
  const modules = realtime ? [MODULES[0], REALTIME_MODULE, ...MODULES.slice(1)] : MODULES;
  for (const module of modules.slice(0, modules.length - 1)) {
    vm.runInContext(fs.readFileSync(new URL(module, import.meta.url), 'utf8'), context);
  }

  /* App-level state and the calendar stack, in the shape `js/app.js` and
     `js/calendar/calendar-surface.js` build them. Constructed here rather than by loading the
     surface, which needs far more of a DOM than an evaluation does. */
  /* People and groups are read back from storage, the way js/app.js reads them at boot, so a
     world built over an earlier world's storage is that device relaunched — including anyone
     the earlier conversation started holding. A fresh world's storage was seeded with `people`
     just above, so it reads back exactly what it was given. */
  vm.runInContext(`
    let PEOPLE = (() => {
      try { const stored = JSON.parse(localStorage.getItem('fireside_people') || 'null'); if (Array.isArray(stored)) return stored; }
      catch (e) {}
      return ${JSON.stringify(people)};
    })();
    /* Written here rather than on the global object outside, because PEOPLE is a script-scope
       binding and not a property of that object: the outer save() wrote an empty array every
       time, which nothing noticed until a relaunch read people back. */
    save = function save() { localStorage.setItem('fireside_people', JSON.stringify(PEOPLE)); return true; };
    let PLANS = [];
    /* Read back like people, the way js/app.js reads them at boot, so a promise made before a
       relaunch is still owed after it. */
    let COMMITMENTS = (() => {
      try { const stored = JSON.parse(localStorage.getItem('fireside_commitments') || 'null'); if (Array.isArray(stored)) return stored; }
      catch (e) {}
      return [];
    })();
    let GROUPS = HearthPersonGroups.normalizeStore((() => {
      try { return JSON.parse(localStorage.getItem('hearth_groups_v1') || 'null'); } catch (e) { return null; }
    })()).groups;
    /* The one group store, over the live array, as js/app.js builds it. */
    HearthGroups = HearthPersonGroups.createPersonGroupStore({
      list: () => GROUPS,
      persist: () => {
        const serialized = JSON.stringify({ version: 1, groups: GROUPS });
        return hearthSafeSet('hearth_groups_v1', serialized) !== false && localStorage.getItem('hearth_groups_v1') === serialized;
      },
      getPeople: () => PEOPLE
    });
    let openPersonId = null;
    function tendingOpenPlans(){ return PLANS.filter(plan => !plan.done); }
    function planSortValue(plan){ return plan.planned || 0; }

    const __storage = {
      read(key){ try { return localStorage.getItem(key); } catch (e) { return null; } },
      write(key, value){ return hearthSafeSet(key, value) !== false; }
    };
    const __occurrences = HearthOccurrences.createOccurrenceStore({ storage: __storage });
    const __links = HearthCalendarLinks.createCalendarLinkStore({ storage: __storage });
    /* No calendar plugin. Every external write therefore reports 'unavailable', which is the
       honest state for a build with no verified EventKit — and exactly what an eval about
       tool failure should be exercising. */
    const __events = HearthCalendarEventRepository.createCalendarEventRepository({ getPlugin: () => null });
    const __sync = HearthCalendarSync.createCalendarSyncCoordinator({
      occurrences: __occurrences, links: __links, events: __events,
      linkStatus: HearthCalendarLinks.SYNC_STATUS, occurrenceStatus: HearthOccurrences.OCCURRENCE_STATUS
    });
    const __planBridge = HearthPlanBridge.createPlanBridge({
      occurrences: __occurrences, links: __links,
      plans: () => PLANS, persistPlans: () => savePlans() !== false,
      lifecycleOf: HearthOccurrences.planLifecycle
    });
    const __commands = HearthCommands.createHearthCommandService({
      occurrences: __occurrences, links: __links, sync: __sync,
      // Stands for the user answering the sheet. The kernel tier upstream is the real gate.
      confirm: async () => true,
      onChanged: id => { try { __planBridge.projectToPlan(id); } catch (e) {} }
    });
    HearthCalendarStack = {
      occurrences: __occurrences, links: __links, events: __events, sync: __sync,
      commands: __commands, planBridge: __planBridge,
      reviewed: async (reason, task) => task()
    };

    /* The identity stack, in the shape js/app.js wires it: providers that know nothing about
       Hearth People, a registry over them, and the one lifecycle service that may cross between
       them. No plugin — the index is seeded directly, which is what a device with permission
       ends up holding anyway and keeps the eval away from a fake Capacitor bridge. */
    const __appleContacts = HearthAppleContactsProvider.createAppleContactsProvider({
      getPlugin: () => null, storage: __storage
    });
    const __registry = HearthIdentityRegistry.createIdentityRegistry({ providers: [__appleContacts] });
    let __nextPersonId = PEOPLE.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0) + 1;
    const __people = HearthPersonLifecycle.createPersonLifecycle({
      registry: __registry,
      list: () => PEOPLE,
      persist: () => save() !== false,
      createPerson: ({ name, contactId, phone, email, organization, why, attributes }) => {
        const person = {
          id: __nextPersonId++, name, cat: 'friends', meta: 'Someone who matters',
          intent: 'maintain', why: why || '', warmth: 1, details: [], dates: [],
          phone: phone || '', email: email || '', createdAt: new Date().toISOString()
        };
        if (organization) person.contactOrganization = { company: organization, jobTitle: '', department: '' };
        if (contactId) person.contactId = String(contactId);
        for (const [key, value] of Object.entries(attributes || {})) {
          if (key === 'id' || key === 'name' || key === 'createdAt' || value === undefined || value === null || value === '') continue;
          person[key] = value;
        }
        return person;
      }
    });
    const __contactCards = ${JSON.stringify(contactCards)};
    HearthIdentity = {
      registry: __registry, people: __people, appleContacts: __appleContacts,
      promotionAttributes: async identity => (identity && __contactCards[identity.providerId]) || null,
      AUTHORIZATION: HearthAppleContactsProvider.AUTHORIZATION,
      MATCH: HearthIdentityRegistry.MATCH, PROVIDER: HearthIdentityRegistry.PROVIDER
    };
    if (${JSON.stringify(contactAccess)} !== 'none') {
      __appleContacts.seed(${JSON.stringify(contacts)}, { status: ${JSON.stringify(contactAccess)} });
    }
  `, context);

  vm.runInContext(fs.readFileSync(new URL(MODULES[MODULES.length - 1], import.meta.url), 'utf8'), context);

  const evaluate = expression => vm.runInContext(expression, context);
  const snapshot = () => evaluate(`JSON.stringify({
    people: PEOPLE,
    plans: PLANS,
    commitments: COMMITMENTS,
    notes: HearthLifeContext ? HearthLifeContext.all() : [],
    current: HearthLifeContext ? HearthLifeContext.current() : [],
    occurrences: HearthCalendarStack.occurrences.all(),
    links: HearthCalendarStack.links.all(),
    groups: GROUPS
  })`);

  return {
    globalObject, evaluate, traces, provider: activeProvider, storage, memoryRecords,
    intelligence: globalObject.HearthIntelligence,
    state: () => JSON.parse(snapshot()),
    // What Hearth holds about one person, read straight from the stores.
    factsFor: personId => JSON.parse(evaluate(`JSON.stringify(HearthLifeContext.forPerson('${personId}'))`)),
    allNotesFor: personId => JSON.parse(evaluate(`JSON.stringify(HearthLifeContext.all().filter(n => n.personIds.includes('${personId}')))`)),
    interactionsFor: personId => JSON.parse(evaluate(`JSON.stringify(HearthCalendarStack.occurrences.interactions('${personId}'))`)),
    commitmentsFor: personId => JSON.parse(evaluate(`JSON.stringify(COMMITMENTS.filter(c => String(c.personId) === '${personId}'))`)),
    // Who Hearth is actually holding, which is the number this whole separation is about.
    roster: () => JSON.parse(evaluate('JSON.stringify(PEOPLE.filter(p => !p.archived).map(p => ({ id: p.id, name: p.name, contactId: p.contactId || null, identities: p.identities || null })))')),
    directory: () => JSON.parse(evaluate('JSON.stringify(HearthIdentity.appleContacts.describe())')),
    registry: () => JSON.parse(evaluate('JSON.stringify(HearthIdentity.registry.describe())')),
    openCommitments: () => JSON.parse(evaluate('JSON.stringify(COMMITMENTS.filter(c => c.status === "open" || c.status === "waiting"))')),
    occurrences: () => JSON.parse(evaluate('JSON.stringify(HearthCalendarStack.occurrences.all())')),
    /* Noticing, over this world's own canonical state. Built here rather than in the sandbox
       preamble so a test can move the clock forward — which is the entire point of a layer
       whose job is to notice that time has passed. */
    /* What deserves attention, over this world's canonical state. Built here rather than in
       the sandbox preamble so a test can move the clock and hand in its own ledger — a
       dismissal made at one hour has to still be a dismissal at the next. */
    attention: ({ now = Date.now, store = null, proposals = null, journalEntries = null, hasPlanCard = () => false } = {}) =>
      globalObject.HearthAttentionModel.createAttentionProjection({
        store,
        getPeople: () => JSON.parse(evaluate('JSON.stringify(PEOPLE)')),
        getCommitments: () => JSON.parse(evaluate('JSON.stringify(COMMITMENTS)')),
        getOccurrences: () => globalObject.HearthCalendarStack.occurrences,
        opportunities: globalObject.HearthOpportunity.createOpportunityProjection({
          lifeContext: globalObject.HearthLifeContext,
          getPeople: () => JSON.parse(evaluate('JSON.stringify(PEOPLE)')),
          getOccurrences: () => globalObject.HearthCalendarStack.occurrences,
          getCommitments: () => JSON.parse(evaluate('JSON.stringify(COMMITMENTS)')),
          now
        }),
        proposals, journalEntries, hasPlanCard, now
      }),
    noticing: ({ now = Date.now } = {}) => globalObject.HearthOpportunity.createOpportunityProjection({
      lifeContext: globalObject.HearthLifeContext,
      getPeople: () => JSON.parse(evaluate('JSON.stringify(PEOPLE)')),
      getOccurrences: () => globalObject.HearthCalendarStack.occurrences,
      getCommitments: () => JSON.parse(evaluate('JSON.stringify(COMMITMENTS)')),
      now
    })
  };
}

/* Which tools a turn actually reached, in order. The single most useful line in an eval
   report: it separates "the model did not understand" from "the model understood and chose
   the wrong capability" from "the capability did the wrong thing". */
export const toolsUsed = result => (result.actions || []).map(action => action.tool);
export const toolCallsIn = provider => provider.requests
  .flatMap(body => (body.input || []).filter(item => item.type === 'function_call'))
  .map(item => ({ name: item.name, arguments: JSON.parse(item.arguments || '{}') }));
