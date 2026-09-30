(function installHearthAgentBridge(globalObject, documentObject) {
  'use strict';

  const kernelFactory = globalObject.HearthAgentKernel;
  /* The realtime voice session, retired from the app on 2026-09-28: `index.html` no longer
     loads `realtime-agent.js`, so in the app this is absent and nothing below it can start a
     session or be given a transport. Hearth is spoken and written to through the one
     conversation (`HearthIntelligence`, below), which never depended on it. The harness still
     installs where something loads the module on purpose — the tests that exercise it — and is
     otherwise inert. */
  const realtimeFactory = globalObject.HearthRealtimeAgent || null;
  if (!kernelFactory || !documentObject) return;

  const { POLICIES } = kernelFactory;
  const kernel = kernelFactory.createAgentKernel({
    contextOptions: {
      maxBytes: 24576,
      onError(error) { console.warn('[Hearth agent context]', error); }
    }
  });

  const REMOTE_CONSENT_VERSION = 'realtime-audio-context-v1';
  const READ_ACTIONS = Object.freeze([
    'get_current_screen_context', 'find_person', 'get_person_context', 'get_plan', 'get_relevant_hearth_context',
    'resolve_person', 'search_hearth_context', 'get_recent_interactions', 'get_open_commitments',
    // Working out who a name belongs to is a read, and the user can be anywhere when they
    // say one. It reaches the identity sources only; nobody joins Hearth by being found.
    'search_identities',
    /* What Hearth noticed. Not screen-scoped for the same reason as the rest of this list —
       "what should I do this week" is a question about the user's life, not about whatever
       they happen to be looking at — and it derives from canonical state without touching it. */
    'get_current_opportunities',
    /* Both belong here for the same reason as the rest of the list, and neither is screen-
       scoped. "Who haven't I seen in a while" and "what do you know about me" are questions
       about a life; where the user is standing when they ask has nothing to do with the
       answer, and gating them on a screen would mean Hearth could only be asked while the
       user happened to be in the right place. */
    'list_people', 'get_self_context',
    /* One day, across kinds. "What happened on the 12th" is a question about the user's
       life on a date, not about the screen they asked it from, and it writes nothing. */
    'get_day',
    /* The user's groups. "Who is in my Startup Network" is about their life, not about
       whatever screen they asked from. */
    'list_person_groups', 'get_group_members', 'get_person_groups'
  ]);
  /* True wherever the user is standing, because what they are standing on has nothing to do
     with it. See the life-context tools below for why these are not screen-scoped: each
     one is about the user's life rather than about the screen, writes nothing outward, and
     is reversible. Scoping them would only mean Hearth forgets what it was told while the
     user happened to be somewhere else. */
  const AMBIENT_ACTIONS = Object.freeze([
    'remember_life_context', 'correct_life_context', 'record_interaction',
    'create_commitment', 'complete_commitment', 'cancel_commitment',
    'update_person_alias', 'forget_moment',
    /* Starting to hold a relationship, for the same reason as the rest of this list: the
       user saying "I really miss Eric, I want to reach out" has nothing to do with which
       screen they happen to be on, and scoping it would mean Hearth could only help when
       they were standing somewhere particular. Both write locally, contact nobody, leave
       the address book alone, and are undone by archiving. */
    'promote_identity_to_person', 'add_hearth_person',
    /* The user's own words about a day, for the same reason as the rest of this list: they
       may be telling Hearth about their day from anywhere, and scoping it to a screen would
       mean Hearth kept a journal only while Tales happened to be open. */
    'write_journal_entry',
    /* Putting someone in a group, taking them out, starting or renaming one. "I met Kevin
       tonight, add him to Technical Cofounder Prospects" is said walking out of an event, not
       standing in My Folks. Each writes one local record, tells no one, and is undone by the
       opposite sentence. Deleting a group is not here: see GROUP_DELETE. */
    'create_person_group', 'add_person_to_group', 'remove_person_from_group', 'rename_person_group'
  ]);
  /* The four roots, and nothing else.

     `profile: 'you'` sat here until 2026-09-09, when You stopped being a destination and
     Plan took its place in the bar. Plan must be in this table: `screenContext` falls back
     to `hearth_home` for a root it does not recognise, so a missing entry would not fail —
     it would quietly tell the agent the user was standing in Tending while they were
     looking at their week, and hand it Tending's actions to act on. Settings is a
     presentation below rather than a root, because it is not a place. */
  const ROOT_SCREENS = Object.freeze({
    home: 'hearth_home',
    circle: 'my_folks',
    tales: 'tales',
    plan: 'plan'
  });
  const selection = { personIds: [], planIds: [], memoryIds: [], calendarPlanId: null };
  let remoteConfiguration = { transport: null, consent: null };

  /* ── Where a transport and a consent actually come from ───────────────────────────
     Two separate questions, deliberately: configuration is what the person deploying
     Hearth makes possible, consent is what the user agrees to. Both must hold before a
     single second of audio leaves the device (2026-08-03).

     Configuration arrives one of two ways, so load order cannot matter. A file that loads
     after this one calls `HearthAgent.configure({ transport })`; a file that loads before
     it — or an inline script in the page head — can instead set
     `window.HearthRealtimeTransport`, which is picked up here at install. Nothing is
     bundled, and with neither present the harness stays disabled, which is the intended
     resting state.

     Consent is remembered by version. Re-granting is only ever asked for when the version
     changes, because a wider promise is a new promise; consent to less is not consent to
     more. This mirrors how calendar scope consent is already versioned in app.js. */
  const CONSENT_KEY = 'hearth_realtime_consent_v1';
  function storedConsent() {
    try {
      const raw = globalObject.localStorage?.getItem(CONSENT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.granted === true && parsed.version === REMOTE_CONSENT_VERSION ? parsed : null;
    } catch (e) { return null; }
  }
  function persistConsent(consent) {
    try {
      if (consent && consent.granted === true) {
        globalObject.localStorage?.setItem(CONSENT_KEY, JSON.stringify({
          granted: true, version: REMOTE_CONSENT_VERSION, grantedAt: consent.grantedAt || Date.now()
        }));
      } else {
        globalObject.localStorage?.removeItem(CONSENT_KEY);
      }
    } catch (e) { /* a device with no storage simply asks again next launch */ }
  }

  const id = value => value == null ? null : String(value);
  const uniqueIds = values => [...new Set((Array.isArray(values) ? values : []).map(id).filter(Boolean))];
  const people = () => (typeof PEOPLE !== 'undefined' && Array.isArray(PEOPLE)) ? PEOPLE : (Array.isArray(globalObject.PEOPLE) ? globalObject.PEOPLE : []);
  const plans = () => (typeof PLANS !== 'undefined' && Array.isArray(PLANS)) ? PLANS : (Array.isArray(globalObject.PLANS) ? globalObject.PLANS : []);
  const commitments = () => (typeof COMMITMENTS !== 'undefined' && Array.isArray(COMMITMENTS)) ? COMMITMENTS : (Array.isArray(globalObject.COMMITMENTS) ? globalObject.COMMITMENTS : []);
  const memories = () => globalObject.HearthMemories?.all?.() || [];
  /* The one group store js/app.js built over its live array. Never a second one here: two
     stores over one key would each hold a copy and overwrite the other's writes. */
  const personGroups = () => globalObject.HearthGroups || null;
  const byPersonId = personId => people().find(person => id(person.id) === id(personId)) || null;
  const byPlanId = planId => plans().find(plan => id(plan.id) === id(planId)) || null;
  const byMemoryId = memoryId => memories().find(memory => id(memory.id) === id(memoryId)) || null;
  function currentRootScreen() {
    const transitionScreen = globalObject.HearthTransition?.currentScreen;
    if (transitionScreen && ROOT_SCREENS[transitionScreen]) return transitionScreen;
    const visible = [...documentObject.querySelectorAll('.screen')]
      .find(element => element.style.display !== 'none');
    return visible?.id?.replace(/^screen-/, '') || 'home';
  }

  /* What the user asked Hearth about, when they asked from a card.

     "Why are you showing me this?" is unanswerable without knowing what "this" was, and on
     Tending nothing else says: no sheet is open and no person is selected. So the card hands
     over what it showed — its own sentence and reason — and the ids of the records behind it,
     and the conversation retrieves everything else through its tools, exactly as it would for
     any other question. Held until the user goes somewhere else or asks about something else;
     it is never persisted, because it is a fact about this moment and not about their life. */
  let conversationFocus = null;
  const FOCUS_TEXT_MAX = 200;
  function normalizeFocus(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const clip = value => (value == null ? null : String(value).slice(0, FOCUS_TEXT_MAX));
    const focus = {
      kind: clip(raw.kind),
      headline: clip(raw.headline),
      reason: clip(raw.reason),
      personIds: uniqueIds(raw.personIds).slice(0, 4),
      planId: id(raw.planId),
      occurrenceId: id(raw.occurrenceId),
      commitmentId: id(raw.commitmentId),
      attentionId: clip(raw.attentionId)
    };
    return focus.headline || focus.personIds.length || focus.planId || focus.occurrenceId ? focus : null;
  }
  globalObject.hearthSetConversationFocus = raw => {
    conversationFocus = normalizeFocus(raw);
    if (conversationFocus) {
      if (conversationFocus.personIds.length) selection.personIds = conversationFocus.personIds.slice();
      selection.planIds = conversationFocus.planId ? [conversationFocus.planId] : [];
    }
    requestContextRefresh('conversation-focus');
    return conversationFocus ? { ...conversationFocus } : null;
  };
  globalObject.hearthConversationFocus = () => (conversationFocus ? { ...conversationFocus, personIds: conversationFocus.personIds.slice() } : null);

  /* Who is on Tending. The people the day's cards and rows are about, so "her" and "him"
     resolve against what is in front of the user rather than against nobody. Read from the
     same attention list the screen draws. */
  function visibleTendingPersonIds(root) {
    if (root !== 'home') return [];
    const ids = visiblePlanIds(root).map(byPlanId).filter(Boolean).map(plan => plan.personId);
    try {
      /* The projection Tending already built, never one built from here. `hearthAttention()`
         memoizes the first projection it makes, and the screen context is read while the page
         is still installing — so building it here captured a projection made before the email
         runtime existed, and every proposal row vanished from Tending for the whole session. */
      const attention = globalObject.HearthAttention || null;
      (attention ? attention.surfaced({ limit: 6 }) : []).forEach(item => { if (item.personId) ids.push(item.personId); });
    } catch (e) { /* no attention yet: the plans alone say who is on the screen */ }
    return uniqueIds(ids).slice(0, 8);
  }

  function visiblePlanIds(root) {
    if (root !== 'home') return [];
    const list = typeof tendingOpenPlans === 'function' ? tendingOpenPlans() : plans().filter(plan => !plan.done);
    return list.slice().sort((a, b) => {
      if (typeof planSortValue === 'function') return planSortValue(a) - planSortValue(b);
      return Number(a.planned || 0) - Number(b.planned || 0);
    }).slice(0, 6).map(plan => id(plan.id));
  }

  function currentDraft() {
    const review = documentObject.getElementById('hearthCapture');
    if (review?.classList.contains('show')) {
      const suggestion = documentObject.getElementById('fsSuggestedMemory');
      const text = suggestion && 'value' in suggestion
        ? suggestion.value
        : suggestion?.textContent || documentObject.getElementById('fsText')?.value || '';
      return { type: 'memory', dirty: !!text.trim(), fields: { text: text.slice(0, 500) } };
    }
    const showUp = documentObject.getElementById('showUpSheet');
    if (showUp?.classList.contains('show')) {
      const draft = documentObject.getElementById('showUpDraft')?.value || '';
      const date = documentObject.getElementById('showUpManualDate')?.value || '';
      const time = documentObject.getElementById('showUpManualTime')?.value || '';
      return {
        type: 'tending_plan',
        dirty: !!(draft.trim() || date || time),
        fields: { message: draft.slice(0, 500), date: date || null, time: time || null }
      };
    }
    const editSheet = documentObject.getElementById('editPersonSheet');
    if (editSheet?.classList.contains('show')) {
      const name = documentObject.getElementById('editName')?.value || '';
      return { type: 'person', dirty: !documentObject.getElementById('editSaveBtn')?.disabled, fields: { name: name.slice(0, 120) } };
    }
    return null;
  }

  /* What the agent may reach from where the user is standing.

     The allowlist is the safety property: a tool the current screen does not afford is
     refused before it runs, so the model cannot act on something the user is not looking
     at. That stays. What was wrong is that the twelve occurrence and calendar tools were
     registered and then allow-listed out of every screen, so an agent could never see a
     plan's calendar state or move an event no matter what the user asked — the calendar
     work was reachable by tap and by nothing else.

     Three tiers, matching the policies the kernel already enforces:

       reads          — safe wherever the user is, because they leave nothing behind.
       propose        — LOCAL_REVERSIBLE, offered where planning is what the screen is for.
       calendar edits — CONFIRMATION_REQUIRED, offered only where the plan or the week is
                        actually in front of the user, so the sentence they are asked to
                        approve is about something they can see. The kernel holds these
                        until the user approves, and HearthCommands refuses outright when
                        no confirmer is wired, so a missing gate fails closed. */
  const CALENDAR_READS = Object.freeze(['get_calendar_authorization_status', 'get_occurrence', 'get_scheduled_occurrences', 'list_calendar_attention', 'check_calendar_availability']);
  const CALENDAR_PROPOSE = Object.freeze(['propose_occurrence', 'propose_occurrence_change']);
  const CALENDAR_EDITS = Object.freeze(['commit_occurrence', 'update_calendar_event', 'cancel_occurrence', 'unlink_calendar_event', 'resolve_calendar_conflict']);
  /* Drafting a reply is offered where a conversation can be raised or a person is in front
     of the user; sending one is offered only with the draft itself on screen, for the same
     reason a calendar edit is offered only with the plan on screen. The user has to be able
     to see the words they are approving. */
  const EMAIL_REPLY_DRAFT = Object.freeze(['draft_email_reply']);
  const EMAIL_REPLY_SEND = Object.freeze(['send_email_reply']);
  /* Deleting a group is a deletion, and anything that deletes is answered by a person in
     Hearth — so the kernel holds it until the approval card, which names the group, is
     pressed. Offered wherever the user is, because that card is what puts the object in front
     of them; the group's people are never touched either way. */
  const GROUP_DELETE = Object.freeze(['delete_person_group']);
  function availableActions(screen, presentation, hasUnsavedChanges = false) {
    const ambient = [...READ_ACTIONS, ...CALENDAR_READS, ...AMBIENT_ACTIONS];
    if (hasUnsavedChanges) return ambient;
    const common = [...ambient, ...GROUP_DELETE];
    if (presentation === 'email_reply') return [...common, ...EMAIL_REPLY_DRAFT, ...EMAIL_REPLY_SEND];
    if (presentation === 'completed_plan_followup') return [...common, 'enrich_completed_memory', 'navigate_to_existing_screen'];
    if (presentation === 'calendar_event_review') return [...common];
    if (presentation === 'calendar') {
      return [...common, ...CALENDAR_PROPOSE, ...CALENDAR_EDITS, 'update_plan_draft', 'navigate_to_existing_screen'];
    }
    /* Settings holds switches about Hearth, not records about anybody's life. It gets the
       reads and the ambient writes every screen gets, and the way out. Nothing more: a
       presentation that is not about the user's world should not widen what may be done
       to it. */
    if (presentation === 'settings') return [...common, 'navigate_to_existing_screen'];
    if (presentation === 'person_profile' || presentation === 'show_up') {
      return [...common, ...CALENDAR_PROPOSE, ...EMAIL_REPLY_DRAFT, 'create_tending_intention', 'draft_outreach_message', 'open_memory_draft', 'navigate_to_existing_screen'];
    }
    if (presentation === 'gathering_flow') {
      return [...common, ...CALENDAR_PROPOSE, 'update_plan_draft', 'navigate_to_existing_screen'];
    }
    if (screen === 'hearth_home') {
      return [...common, ...CALENDAR_PROPOSE, ...CALENDAR_EDITS, ...EMAIL_REPLY_DRAFT, 'create_tending_intention', 'update_plan_draft', 'draft_outreach_message', 'open_memory_draft', 'navigate_to_existing_screen'];
    }
    if (screen === 'my_folks' || screen === 'tales') {
      return [...common, ...EMAIL_REPLY_DRAFT, 'create_tending_intention', 'draft_outreach_message', 'open_memory_draft', 'navigate_to_existing_screen'];
    }
    /* Plan is the same week the calendar sheet showed, standing still. It is offered
       exactly what that sheet was offered — no less, because the week is genuinely in
       front of the user, and no more, because becoming a root did not make it a different
       surface. */
    if (screen === 'plan') {
      return [...common, ...CALENDAR_PROPOSE, ...CALENDAR_EDITS, 'update_plan_draft', 'navigate_to_existing_screen'];
    }
    return [...common, 'navigate_to_existing_screen'];
  }

  function screenContext() {
    const root = currentRootScreen();
    let presentation = null;
    let section = null;
    const visible = {
      personIds: visibleTendingPersonIds(root),
      planIds: visiblePlanIds(root),
      memoryIds: []
    };

    const completedMemoryContext = globalObject.__hearthCompletedMemoryContext;
    /* The reply sheet is checked first because it opens over everything else. An agent
       asked about "this" while a draft reply fills the screen is being asked about the
       reply, not about whatever screen is behind it. */
    if (documentObject.getElementById('emailReplySheet')?.classList.contains('show')) {
      presentation = 'email_reply';
    } else if (documentObject.getElementById('hearthLifecycleSheet')?.classList.contains('show')
      && documentObject.getElementById('hearthLifecycleSheet')?.dataset.mode === 'followup'
      && completedMemoryContext?.memoryId) {
      presentation = 'completed_plan_followup';
      visible.memoryIds.push(id(completedMemoryContext.memoryId));
      visible.planIds.push(id(completedMemoryContext.planId));
      visible.personIds.push(...uniqueIds(completedMemoryContext.personIds));
    } else if (documentObject.getElementById('hearthSettingsLayer')?.classList.contains('show')) {
      /* Settings, over whichever root the user is on. It is not a root — `route.root` still
         names the place underneath it, which is where closing it returns them — but an
         agent asked about "this" with Settings filling the screen is not being asked about
         the destination behind it. */
      presentation = 'settings';
    } else if (documentObject.getElementById('hearthGatheringLayer')?.classList.contains('show')) {
      presentation = 'gathering_flow';
      section = globalObject.HE_STAGE || documentObject.getElementById('talesEvening')?.dataset.stage || 'arrive';
      const currentPersonId = documentObject.getElementById('heSwipeCurrentCardV21')?.dataset.personId;
      if (currentPersonId) visible.personIds.push(id(currentPersonId));
      documentObject.querySelectorAll('#talesEvening .he-chip-btn.selected[data-person-id]').forEach(element => visible.personIds.push(id(element.dataset.personId)));
    } else if (documentObject.getElementById('showUpSheet')?.classList.contains('show')) {
      presentation = 'show_up';
      visible.personIds.push(...selection.personIds);
      visible.planIds.push(...selection.planIds);
    } else if (documentObject.getElementById('heCalendarExport')?.classList.contains('show')) {
      presentation = 'calendar_event_review';
      if (selection.calendarPlanId) visible.planIds.push(selection.calendarPlanId);
    } else if (documentObject.getElementById('hearthCalendarSheet')?.classList.contains('show')) {
      // The week itself, open in front of the user. It had no presentation of its own, so
      // an agent asked about "this Thursday" while the calendar filled the screen was
      // answering about whatever screen happened to be behind it.
      presentation = 'calendar';
      visible.planIds.push(...selection.planIds);
    } else if (documentObject.getElementById('memoryDetailSheet')?.classList.contains('show')) {
      presentation = 'memory_detail';
      visible.memoryIds.push(...selection.memoryIds);
    } else if (documentObject.getElementById('talesMemoryBookSheet')?.classList.contains('show')) {
      presentation = 'memory_book';
      visible.personIds.push(...selection.personIds);
    } else if (documentObject.getElementById('sheet')?.classList.contains('show')) {
      presentation = 'person_profile';
      const currentPersonId = typeof openPersonId !== 'undefined' ? openPersonId : selection.personIds[0];
      if (currentPersonId != null) visible.personIds.push(id(currentPersonId));
    }

    visible.personIds = uniqueIds(visible.personIds).slice(0, 8);
    visible.planIds = uniqueIds(visible.planIds).slice(0, 8);
    visible.memoryIds = uniqueIds(visible.memoryIds).slice(0, 8);
    const screen = ROOT_SCREENS[root] || 'hearth_home';
    const draft = currentDraft();
    const selected = {
      personIds: uniqueIds(selection.personIds).slice(0, 8),
      planIds: uniqueIds(selection.planIds).slice(0, 8),
      memoryIds: uniqueIds(selection.memoryIds).slice(0, 8)
    };
    const calendarDate = documentObject.getElementById('heCalendarDate')?.value || null;
    /* The day Plan is showing, when Plan is what is showing. Read from the surface's own
       session rather than from a second idea of "the selected day" kept here. */
    const planDay = root === 'plan' && !presentation
      ? (globalObject.HearthCalendarSurface?.selectedDay?.() ?? null)
      : null;

    return {
      schemaVersion: 1,
      route: { screen, root, presentation, section },
      visible,
      selected,
      draft,
      unsavedChanges: !!draft?.dirty,
      dateRange: calendarDate ? { start: calendarDate, end: calendarDate }
        : planDay ? { start: planDay, end: planDay } : null,
      availableActions: availableActions(screen, presentation, !!draft?.dirty),
      ...(conversationFocus ? { focus: { ...conversationFocus, personIds: conversationFocus.personIds.slice() } } : {})
    };
  }

  kernel.context.register('screen', screenContext);

  function requestContextRefresh(reason) {
    void kernel.context.refresh({ reason: reason || 'app-state' });
  }

  function wrap(name, before, after) {
    const original = globalObject[name];
    if (typeof original !== 'function' || original.__hearthAgentWrapped) return;
    function wrapped() {
      before?.(...arguments);
      const result = original.apply(this, arguments);
      after?.(result, ...arguments);
      requestContextRefresh(`action:${name}`);
      return result;
    }
    wrapped.__hearthAgentWrapped = true;
    wrapped.__hearthAgentOriginal = original;
    globalObject[name] = wrapped;
  }

  wrap('go', screen => {
    /* Settings answers to `go` under its old names, and opening it is not going anywhere:
       the destination underneath keeps its place, so it keeps what was selected on it too.
       Clearing here would mean glancing at Settings from a person's page lost the person. */
    if (screen === 'profile' || screen === 'you' || screen === 'settings') return;
    // Going somewhere is no longer asking about the card that was in front of the user.
    conversationFocus = null;
    if (screen !== 'circle' && screen !== 'tales') selection.personIds = [];
    selection.planIds = [];
    selection.memoryIds = [];
    selection.calendarPlanId = null;
  });
  /* Settings changes what is in front of the user without changing where they are, so the
     context has to be re-read when it opens and again when it closes. Without this an agent
     asked "what am I looking at" while Settings filled the screen would answer with the
     destination behind it, which is the same class of mistake as a root the table forgot. */
  wrap('openHearthSettings');
  wrap('closeHearthSettings');
  wrap('openPerson', personId => { selection.personIds = uniqueIds([personId]); });
  wrap('openShowUpSheet', personId => { selection.personIds = uniqueIds([personId]); selection.planIds = []; });
  wrap('rescheduleProposedPlan', planId => {
    const plan = byPlanId(planId);
    selection.planIds = uniqueIds([planId]);
    selection.personIds = uniqueIds([plan?.personId]);
  });
  wrap('closeShowUpSheet', null, () => { selection.planIds = []; });
  wrap('openHearthEvening');
  wrap('closeHearthEvening');
  wrap('hearthOpenCalendarExport', planId => { selection.calendarPlanId = id(planId); selection.planIds = uniqueIds([planId]); });
  wrap('openMemoryBook', personId => { selection.personIds = uniqueIds([personId]); selection.memoryIds = []; });
  wrap('openMemoryDetail', reference => {
    const memoryId = reference?.memoryId ?? reference?.id;
    selection.memoryIds = uniqueIds([memoryId]);
  });

  globalObject.HearthEvents?.on?.('*', () => requestContextRefresh('relationship-state'));
  documentObject.addEventListener('input', () => requestContextRefresh('draft-input'), true);
  documentObject.addEventListener('change', () => requestContextRefresh('selection-change'), true);
  const Observer = globalObject.MutationObserver;
  if (typeof Observer === 'function') {
    const observer = new Observer(() => requestContextRefresh('presentation-change'));
    [
      'hearthGatheringLayer', 'showUpSheet', 'heCalendarExport', 'sheet',
      'talesMemoryBookSheet', 'memoryDetailSheet', 'talesEvening', 'hearthCapture'
    ].map(elementId => documentObject.getElementById(elementId)).filter(Boolean)
      .forEach(element => observer.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'aria-hidden', 'data-stage'] }));
  }

  const objectSchema = properties => ({ type: 'object', properties, required: [], additionalProperties: false });
  const identifierSchema = { type: 'string', minLength: 1, maxLength: 128 };
  const shortTextSchema = { type: 'string', minLength: 1, maxLength: 500 };

  /* Every handler runs inside its own conversation's session scope.

     Wrapped here rather than at each of the thirty-seven call sites, and here rather than in
     `sessionActions.execute`, because this is the point at which the work actually happens:
     the kernel queues calls and then runs handler bodies one at a time, so a scope opened
     here cannot overlap another. Opened around the outer `execute` instead, two sessions
     waiting on the same queue could interleave and one could read the other's memory.

     `execution.sessionId` is the kernel's, not the model's — a call arriving with no session
     is refused before it ever reaches a handler. */
  function registerTool(name, description, policy, inputSchema, handler) {
    kernel.tools.register({
      name, description, policy, inputSchema,
      handler: (args, execution) => withSession(execution?.sessionId, () => handler(args, execution))
    });
  }

  function compactPerson(person) {
    if (!person) return null;
    return {
      id: id(person.id),
      name: String(person.name || '').slice(0, 120),
      category: person.cat || null,
      details: (person.details || []).map(value => String(value).slice(0, 240)).slice(0, 8),
      dates: (person.dates || []).map(date => ({ occasion: String(date.occ || '').slice(0, 80), date: String(date.when || '') })).slice(0, 6)
    };
  }

  function compactPlan(plan) {
    if (!plan) return null;
    return {
      id: id(plan.id),
      /* The canonical id, without which a model can see a plan and not be able to change
         it. Every plan carries one since the plan bridge landed; a change goes to the
         occurrence, and reaching for the plan id instead is how a second dinner appears. */
      occurrenceId: id(plan.occurrenceId || plan.calendarOccurrenceId || plan.schedule?.occurrenceId),
      personId: id(plan.personId),
      participantIds: uniqueIds(plan.personIds || []).slice(0, 8),
      kind: plan.groupActivity ? 'group' : (plan.planKind || 'tending'),
      activity: String(plan.activity || plan.what || '').slice(0, 240),
      when: plan.whenLabel || plan.when || null,
      startsAt: Number.isFinite(plan.whenTimestamp) ? new Date(plan.whenTimestamp).toISOString() : null,
      state: plan.state || (plan.done ? 'completed' : 'open')
    };
  }

  /* A standing plan that nothing in Tending owns.

     Same keys as `compactPlan`, so a model reading the list does not have to branch, with
     `id` null because there is no plan to fetch or change — the canonical record is the
     occurrence, and `get_occurrence` is what takes that id. Everything else about it is as
     real as any plan: an evening accepted from an email is dated, has the person on it, and
     is on the user's week. */
  function compactStandingOccurrence(entry, occurrence) {
    return {
      id: null,
      occurrenceId: entry.occurrenceId,
      personId: null,
      participantIds: uniqueIds(occurrence?.participantIds || []).slice(0, 8),
      kind: occurrence?.gatheringId ? 'group' : 'occurrence',
      activity: String(entry.title || '').slice(0, 240),
      when: null,
      startsAt: entry.startDate === null ? null : new Date(entry.startDate).toISOString(),
      state: entry.lifecycleStatus
    };
  }

  /* Planned time with one person that is still standing, however the record was made.

     This used to read `PLANS` and match `plan.personId`, which failed twice: it could not see
     an occurrence that never came from Tending — the email-derived dinner sitting in the
     store with her id on it — and it missed a group plan where she was a participant rather
     than the named one. `js/domain/person-history.js` composes the two stores and
     deduplicates a plan against its own occurrence, so neither can be lost and neither is
     returned twice. Soonest first, because what is ahead is what the question is usually
     about.

     Standing means still ahead, which is the tense `composePersonHistory` already decides —
     not merely "nobody closed it". Reading only `occurredAt` kept an evening that went by
     last week in the answer to "what has she got coming up", sorted to the top because it
     was the earliest date there. Nothing marks an ordinary plan as done when its evening
     passes, so every plan became a permanent upcoming one. The tense is the domain's
     answer and this is a view over it. */
  function standingPlansFor(personId, limit = 4) {
    const compose = globalObject.HearthPersonHistory?.composePersonHistory;
    const store = occurrenceStore();
    if (typeof compose !== 'function') {
      return plans().filter(plan => !plan.done && id(plan.personId) === id(personId)).slice(0, limit).map(compactPlan);
    }
    const occurrences = store?.all() || [];
    const byOccurrenceId = new Map(occurrences.map(occurrence => [String(occurrence.id), occurrence]));
    return compose({ personId, occurrences, plans: plans() }).entries
      .filter(entry => entry.tense !== 'past'
        && entry.lifecycleStatus !== 'cancelled'
        && entry.lifecycleStatus !== 'completed')
      .sort((left, right) => {
        const a = left.at === null ? Infinity : left.at;
        const b = right.at === null ? Infinity : right.at;
        return a - b || (left.key < right.key ? -1 : left.key > right.key ? 1 : 0);
      })
      .slice(0, limit)
      .map(entry => entry.planId
        ? compactPlan(byPlanId(entry.planId))
        : compactStandingOccurrence(entry, byOccurrenceId.get(entry.occurrenceId)))
      .filter(Boolean);
  }

  function compactMemory(memory) {
    if (!memory) return null;
    return {
      id: id(memory.id),
      personIds: uniqueIds(memory.personIds || []).slice(0, 8),
      scope: memory.scope || 'personal',
      text: String(memory.text || '').slice(0, 500),
      savedAt: Number.isFinite(memory.ts) ? new Date(memory.ts).toISOString() : null
    };
  }

  registerTool('get_current_screen_context', 'Return the compact current screen, selection, draft, and available actions.', POLICIES.READ,
    objectSchema({}), () => kernel.context.getSnapshot());

  registerTool('find_person', 'Find up to five people by name or saved detail.', POLICIES.READ,
    { type: 'object', properties: { query: shortTextSchema }, required: ['query'], additionalProperties: false },
    ({ query }) => {
      const needle = query.toLocaleLowerCase().trim();
      return people().filter(person => !person.archived && [person.name, person.meta, ...(person.details || [])]
        .join(' ').toLocaleLowerCase().includes(needle)).slice(0, 5).map(person => ({ id: id(person.id), name: person.name, category: person.cat || null }));
    });

  /* Everything Hearth holds about one person, in one read.

     `context` is the part that was missing, and its absence was the kind of gap that
     reads as forgetfulness rather than as a bug. A model asked "what's going on with
     Jamie?" called this tool, got plans, follow-ups and memories, and got nothing the
     user had actually told Hearth about Jamie in conversation — because that lives in a
     separate store reachable only through `search_hearth_context`, which the model had to
     independently think to call. A tool named get_person_context that omits the person's
     context will be trusted to be complete and quietly will not be.

     Only active notes, newest first, bounded like every other list here. Superseded
     claims are deliberately excluded: a correction the user made is not context, and
     handing back both versions is how Hearth ends up repeating something already fixed. */
  registerTool('get_person_context', 'Everything Hearth currently holds about one person, in one call: what it has been told about them, when contact actually happened, upcoming plans, what is still owed them, recent memories, and anything Hearth has noticed about them that is worth raising now. Use this to answer "what\'s going on with X" or to prepare for seeing them — you should not need a second lookup. Needs a person id from resolve_person — never a name. Corrected, expired and already-resolved things are left out for you.', POLICIES.READ,
    { type: 'object', properties: { person_id: identifierSchema }, required: ['person_id'], additionalProperties: false },
    ({ person_id }) => {
      const person = byPersonId(person_id);
      if (!person) throw new Error('Person not found');
      const store = occurrenceStore();
      const recent = store ? store.interactions(person_id, { limit: 3 }) : [];
      const owed = commitmentStore
        ? commitmentStore.unresolved({ personId: person_id, limit: 4 })
        : commitments().filter(item => item.status === 'open' && id(item.personId) === id(person_id)).slice(0, 4);
      return {
        person: compactPerson(person),
        aliases: (Array.isArray(person.aliases) ? person.aliases : []).slice(0, 8),
        /* The groups the user has put them in, by name and id and nothing more. A group is the
           user's way of looking at people rather than a fact about this one, so it travels as
           a label; who else is in it is get_group_members, asked for when it is wanted. */
        groups: (personGroups()?.groupsFor(person_id) || []).slice(0, 8).map(group => ({ id: group.id, name: group.name })),
        /* Current only, and the store decides what current means: a corrected claim is
           gone, a claim past its `validUntil` is gone, and an observation from three
           months ago is gone. Handing back an expired claim is how Hearth ends up
           insisting on a mood or a plan the user has moved on from. */
        context: (lifeContextStore?.forPerson(person_id) || []).slice(0, 8).map(note => ({
          id: note.id,
          kind: note.kind,
          text: note.text,
          occurredOn: note.occurredOn,
          validUntil: note.validUntil,
          confidence: note.confidence,
          savedAt: new Date(note.createdAt).toISOString(),
          source: note.provenance?.sourceType || null
        })),
        /* When they actually saw or spoke to each other — never `lastTended`, which is an
           outreach clock and would report an unanswered text as a meeting — and what the user
           said it was about, which is the answer to "what did we last talk about". */
        recentInteractions: recent.map(o => ({
          id: o.id,
          occurredAt: new Date(o.occurredAt).toISOString(),
          channel: o.channel,
          channelKnown: o.channel !== null,
          title: o.title,
          note: o.intention || null
        })),
        plans: standingPlansFor(person_id, 4),
        intentions: owed.slice(0, 4).map(item => ({
          id: id(item.id),
          text: String(item.text || '').slice(0, 240),
          kind: item.kind || null,
          owedToPersonId: id(item.owedToPersonId),
          dueAt: Number.isFinite(item.dueAt) ? new Date(item.dueAt).toISOString() : null,
          remindAt: item.remindAt || null
        })),
        memories: memories().filter(memory => (memory.personIds || []).some(personId => id(personId) === id(person_id))).slice(0, 4)
          .map(memory => ({ id: id(memory.id), text: String(memory.text || '').slice(0, 300), savedAt: memory.ts || null })),
        /* What Hearth worked out about them on its own, as distinct from what it was told.
           Every other field here is the user's own words handed back; this one is Hearth's
           judgment that a date among them has come close enough to matter, which is a
           different kind of claim and stays a separate field for that reason.

           Person-scoped rather than a slice of the global list, and that is the point of
           including it here at all: `get_current_opportunities` fills its cap with whoever's
           date is soonest, so asking about one person could return three other people and
           silently omit them. Narrowing before capping is what makes this answer the question
           that was asked.

           `tending` only, from the same `surfaced()` every other consumer uses. A background
           candidate is Hearth deciding not yet, and person context is not a way around that. */
        opportunities: (noticing()?.surfaced({ personId: id(person_id), limit: 3 }) || []).map(candidate => ({
          id: candidate.id,
          text: candidate.text,
          date: candidate.date,
          daysAway: Math.max(0, Math.round((candidate.relevantUntil - Date.now()) / 86400000)),
          // The claim it rests on, which is also in `context` above — so it can be corrected.
          noteIds: candidate.evidence.map(item => item.id)
        }))
      };
    });

  /* The question whose answer is a person the user cannot name.

     Every read above this one needs an identifier first — a person, a plan, an occurrence — and
     "who haven't I seen in a while" is the question where naming the thing is exactly what the
     user cannot do. `find_person` searches by name, which is no help when the name is the answer.

     The filtering, the arithmetic and the ordering all live in `js/domain/people-query.js`, and
     deliberately not here: a tool adapter that computed "days since" itself would be the second
     place in Hearth that knows what contact means, and the first place — the Occurrence store —
     would stop being the only one. This handler reads three canonical collections, hands them
     over, and shapes the result.

     Two properties of that module are the reason this tool is safe to expose, and both are
     tested in `tests/people-query.mjs`:

     - **`neverRecorded` is a separate list.** Somebody Hearth has no interaction record for is
       not the person the user has neglected longest; they are somebody Hearth was never told
       about. Sorting the two together is how an absence of data becomes an accusation.
     - **Nothing here holds an expectation.** There is no cadence, no "overdue", no per-person
       importance. `least_recent_contact` orders by a date the user's own records contain and
       never compares it against a standard, because Hearth has none to compare it against.

     `needs_attention` returns only people with something concrete and dated pending — an
     unresolved commitment or a plan still standing. What Hearth has *noticed* on its own remains
     `get_current_opportunities`, which owns the attention policy; asking both and reading them
     together is composition, and re-deriving that judgment here would be a second attention
     engine quietly disagreeing with the first. */
  registerTool('list_people', 'Find people by what is true of them rather than by name — the answer to "who haven\'t I seen in a while", "who am I forgetting to get back to", "who have I got something coming up with". Use it when the user\'s question is about people in general and you do not already know which person they mean; use get_person_context when you do. Give group to ask the same question about only the people in one of the user\'s groups. Dates are local ISO times. People Hearth has no record of contact for come back separately in never_recorded, and saying so plainly is the honest answer — it means Hearth was never told, not that the user has not seen them.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        no_interaction_since: { type: 'string', minLength: 10, maxLength: 40 },
        interaction_since: { type: 'string', minLength: 10, maxLength: 40 },
        has_open_commitment: { type: 'boolean' },
        has_upcoming_occurrence: { type: 'boolean' },
        upcoming_within: { type: 'string', minLength: 10, maxLength: 40 },
        category: { type: 'string', minLength: 1, maxLength: 40 },
        group: { type: 'string', minLength: 1, maxLength: 120 },
        sort: { type: 'string', enum: ['least_recent_contact', 'most_interactions', 'needs_attention', 'name'] },
        limit: { type: 'integer', minimum: 1, maximum: 25 }
      },
      required: [],
      additionalProperties: false
    },
    (args) => {
      const factory = globalObject.HearthPeopleQuery;
      if (!factory) throw new Error('Hearth cannot read across people in this build');
      const store = occurrenceStore();
      if (!store) throw new Error('Hearth cannot read interactions in this build');

      /* "Who in my Startup Network haven't I talked to since June" is this same question over
         fewer people. The group narrows the roster before the query sees it, so every rule
         below — the silence rule above all — applies inside a group exactly as it does across
         everyone. A group that does not exist is said so, never widened to everybody. */
      let roster = people();
      let scopedTo = null;
      if (args.group !== undefined) {
        const groups = personGroups();
        if (!groups) throw new Error('Hearth cannot read groups in this build');
        const found = groups.find(args.group);
        if (found.status !== 'found') {
          return {
            people: [], neverRecorded: [], found: 0, totalMatched: 0,
            group: {
              status: found.status === 'ambiguous' ? 'ambiguous_group' : 'no_such_group',
              requested: found.requested,
              candidates: (found.status === 'ambiguous' ? found.candidates : found.similar || [])
                .map(group => groups.summary(group.id)).filter(Boolean).slice(0, 6)
                .map(group => ({ id: group.id, name: group.name, memberCount: group.memberCount }))
            }
          };
        }
        const members = new Set(groups.memberIds(found.group.id).map(String));
        roster = roster.filter(person => members.has(id(person.id)));
        scopedTo = { id: found.group.id, name: found.group.name };
      }

      /* An unparseable date must not become `null` and quietly widen the query to everybody.
         The model is told today's date every turn; a date it cannot form is a bug worth
         surfacing, not one worth answering around. */
      const moment = (value, label) => {
        if (value === undefined) return null;
        const parsed = new Date(value).getTime();
        if (!Number.isFinite(parsed)) throw new Error(`Choose a valid ${label}`);
        return parsed;
      };

      const result = factory.createPeopleQuery({
        people: roster,
        occurrences: store.all(),
        commitments: commitmentStore ? commitmentStore.all() : commitments(),
        now: Date.now
      }).query({
        noInteractionSince: moment(args.no_interaction_since, 'date to look back from'),
        interactionSince: moment(args.interaction_since, 'date to look forward from'),
        hasOpenCommitment: args.has_open_commitment === true,
        hasUpcomingOccurrence: args.has_upcoming_occurrence === true,
        upcomingWithin: moment(args.upcoming_within, 'date to look ahead to'),
        category: args.category || null,
        sort: args.sort || 'name',
        limit: args.limit || 10
      });

      const when = value => (Number.isFinite(value) ? new Date(value).toISOString() : null);
      return {
        people: result.people.map(row => ({
          personId: row.personId,
          name: row.name,
          category: row.category,
          /* The date and the count of days both travel. The date is the canonical fact; the
             count is arithmetic the model would otherwise do itself, and would eventually do
             wrong in a sentence the user reads as Hearth being sure. */
          lastInteractionAt: when(row.lastInteractionAt),
          daysSinceLastInteraction: row.daysSinceLastInteraction,
          interactionCount: row.interactionCount,
          openCommitmentCount: row.openCommitmentCount,
          nextCommitmentDueAt: when(row.nextCommitmentDueAt),
          upcomingCount: row.upcomingCount,
          nextOccurrenceAt: when(row.nextOccurrenceAt)
        })),
        neverRecorded: result.neverRecorded,
        found: result.found,
        /* So a model can say "and a few others" honestly rather than implying the capped list
           was the whole of it. */
        totalMatched: result.totalMatched,
        ...(scopedTo ? { group: scopedTo } : {})
      };
    });

  registerTool('get_plan', 'Look at one plan the user already has, by its id. Use get_person_context first to find which plans exist for someone.', POLICIES.READ,
    { type: 'object', properties: { plan_id: identifierSchema }, required: ['plan_id'], additionalProperties: false },
    ({ plan_id }) => {
      const plan = byPlanId(plan_id);
      if (!plan) throw new Error('Plan not found');
      return compactPlan(plan);
    });

  registerTool('get_relevant_hearth_context', 'Retrieve only the records relevant to the current visible and selected objects.', POLICIES.READ,
    objectSchema({}), () => {
      const context = screenContext();
      const personIds = uniqueIds([...context.visible.personIds, ...context.selected.personIds]);
      const planIds = uniqueIds([...context.visible.planIds, ...context.selected.planIds]);
      const memoryIds = uniqueIds([...context.visible.memoryIds, ...context.selected.memoryIds]);
      return {
        people: personIds.slice(0, 4).map(byPersonId).filter(Boolean).map(compactPerson),
        plans: planIds.slice(0, 6).map(byPlanId).filter(Boolean).map(compactPlan),
        memories: memoryIds.slice(0, 4).map(byMemoryId).filter(Boolean).map(compactMemory)
      };
    });

  registerTool('check_calendar_availability', 'Find free evenings in a range of up to seven days, when suggesting a time would actually help. Returns only open windows — never what the user has on, and never event titles. Says so plainly when the calendar is not connected.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        start_at: { type: 'string', minLength: 10, maxLength: 40 },
        end_at: { type: 'string', minLength: 10, maxLength: 40 },
        minimum_minutes: { type: 'integer', minimum: 15, maximum: 240 }
      },
      required: ['start_at', 'end_at', 'minimum_minutes'],
      additionalProperties: false
    },
    async ({ start_at, end_at, minimum_minutes }) => {
      if (globalObject.localStorage?.getItem('hearth_calendar_context') !== 'on') return { status: 'permission_required', windows: [] };
      const start = new Date(start_at).getTime();
      const end = new Date(end_at).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 7 * 86400000) throw new Error('Choose a valid range of no more than seven days');
      const events = await globalObject.hearthCalendar?.weekAhead?.();
      if (!Array.isArray(events)) return { status: 'unavailable', windows: [] };
      const windows = [];
      const cursor = new Date(start); cursor.setHours(0, 0, 0, 0);
      while (cursor.getTime() < end && windows.length < 8) {
        const windowStart = new Date(cursor); windowStart.setHours(17, 0, 0, 0);
        const windowEnd = new Date(cursor); windowEnd.setHours(21, 0, 0, 0);
        let freeFrom = Math.max(start, windowStart.getTime());
        const freeUntil = Math.min(end, windowEnd.getTime());
        events.filter(event => !event.allDay && event.end > freeFrom && event.start < freeUntil)
          .sort((a, b) => a.start - b.start).forEach(event => {
            if (event.start - freeFrom >= minimum_minutes * 60000) windows.push({ startAt: new Date(freeFrom).toISOString(), endAt: new Date(Math.min(event.start, freeUntil)).toISOString() });
            freeFrom = Math.max(freeFrom, event.end);
          });
        if (freeUntil - freeFrom >= minimum_minutes * 60000) windows.push({ startAt: new Date(freeFrom).toISOString(), endAt: new Date(freeUntil).toISOString() });
        cursor.setDate(cursor.getDate() + 1);
      }
      return { status: 'available', windows: windows.slice(0, 8) };
    });

  function persistArray(key, collection, mutate, eventType, refreshViews) {
    const before = JSON.stringify(collection);
    let value;
    try {
      value = mutate();
      const serialized = JSON.stringify(collection);
      const stored = globalObject.hearthSafeSet?.(key, serialized);
      if (stored === false || globalObject.localStorage?.getItem(key) !== serialized) throw new Error('Hearth could not verify the saved change');
    } catch (error) {
      const restored = JSON.parse(before);
      collection.splice(0, collection.length, ...restored);
      try { globalObject.hearthSafeSet?.(key, before); } catch (_) {}
      throw error;
    }
    if (eventType) globalObject.HearthEvents?.emit?.(eventType, { source: 'agent' });
    globalObject.HearthStateSync?.refresh?.(...refreshViews);
    requestContextRefresh(`persist:${key}`);
    return {
      value,
      rollback() {
        const current = JSON.stringify(collection);
        try {
          const restored = JSON.parse(before);
          collection.splice(0, collection.length, ...restored);
          const stored = globalObject.hearthSafeSet?.(key, before);
          if (stored === false || globalObject.localStorage?.getItem(key) !== before) throw new Error('Hearth could not verify the restored change');
        } catch (error) {
          const restoredCurrent = JSON.parse(current);
          collection.splice(0, collection.length, ...restoredCurrent);
          try { globalObject.hearthSafeSet?.(key, current); } catch (_) {}
          throw error;
        }
        if (eventType) globalObject.HearthEvents?.emit?.(eventType, { source: 'agent_rollback' });
        globalObject.HearthStateSync?.refresh?.(...refreshViews);
        requestContextRefresh(`rollback:${key}`);
        return { restored: true };
      }
    };
  }

  registerTool('create_tending_intention', 'Create a visible internal follow-up for one person. This never contacts them.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: { person_id: identifierSchema, text: shortTextSchema },
      required: ['person_id', 'text'],
      additionalProperties: false
    },
    ({ person_id, text }) => {
      const person = byPersonId(person_id);
      if (!person) throw new Error('Person not found');
      const record = {
        id: `agent-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        personId: person.id,
        personName: person.name,
        text: text.trim(),
        channel: null,
        made: Date.now(),
        createdAt: Date.now(),
        status: 'open',
        outcome: null,
        origin: 'realtime_agent'
      };
      return persistArray('fireside_commitments', commitments(), () => {
        commitments().unshift(record);
        return { intentionId: id(record.id), personId: id(person.id) };
      }, globalObject.HearthEvent?.FOLLOWUP_CREATED, ['people', 'hearth', 'gathering', 'notifications']);
    });

  registerTool('update_plan_draft', 'Update the activity or proposed time on an existing visible Tending plan.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        plan_id: identifierSchema,
        activity: { type: 'string', minLength: 1, maxLength: 240 },
        starts_at: { type: 'string', minLength: 10, maxLength: 40 }
      },
      required: ['plan_id'],
      additionalProperties: false
    },
    ({ plan_id, activity, starts_at }) => {
      const plan = byPlanId(plan_id);
      if (!plan || plan.done || ['completed', 'reflected', 'released'].includes(plan.state)) throw new Error('Editable plan not found');
      if (activity == null && starts_at == null) throw new Error('Choose an activity or time to update');
      const start = starts_at == null ? null : new Date(starts_at);
      if (start && !Number.isFinite(start.getTime())) throw new Error('Proposed time is invalid');
      return persistArray('fireside_plans', plans(), () => {
        if (activity != null) {
          plan.activity = activity.trim();
          plan.what = activity.trim();
        }
        if (start) {
          plan.whenTimestamp = start.getTime();
          plan.whenLabel = start.toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
          plan.when = typeof showUpBucketFor === 'function' ? showUpBucketFor(start.getTime()) : 'This week';
        }
        return compactPlan(plan);
      }, globalObject.HearthEvent?.STATE_PLANS, ['people', 'gathering', 'notifications']);
    });

  registerTool('enrich_completed_memory', 'Add factual reflection details to the completed plan memory currently in view. This updates that one memory and never creates another.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        memory_id: identifierSchema,
        details: { type: 'string', minLength: 1, maxLength: 1200 }
      },
      required: ['memory_id', 'details'],
      additionalProperties: false
    },
    ({ memory_id, details }) => {
      const context=globalObject.__hearthCompletedMemoryContext;
      if(!context||id(context.memoryId)!==id(memory_id))throw new Error('That completed memory is not in view');
      const before=byMemoryId(memory_id);if(!before)throw new Error('Memory not found');
      const snapshot=JSON.parse(JSON.stringify(before));
      const updated=globalObject.hearthEnrichCompletedMemory?.(memory_id,{reflectionText:details.trim()});
      if(!updated)throw new Error('Hearth could not verify the memory update');
      requestContextRefresh('memory:enriched');
      globalObject.renderTalesLibrary?.();
      return {
        value:{memoryId:id(updated.id),updated:true,created:false},
        rollback(){
          const restored=globalObject.HearthMemories?.update?.(memory_id,{text:snapshot.text,factualText:snapshot.factualText,reflectionText:snapshot.reflectionText,photo:snapshot.photo,mediaType:snapshot.mediaType});
          if(!restored)throw new Error('Hearth could not restore the earlier memory');
          requestContextRefresh('memory:enrich-rollback');
          globalObject.renderTalesLibrary?.();
          return {restored:true,memoryId:id(memory_id)};
        }
      };
    });

  registerTool('draft_outreach_message', 'Hold an editable message draft for inspection. This never sends or opens another app.', POLICIES.READ,
    {
      type: 'object',
      properties: { person_id: identifierSchema, message: shortTextSchema },
      required: ['person_id', 'message'],
      additionalProperties: false
    },
    ({ person_id, message }) => {
      const person = byPersonId(person_id);
      if (!person) throw new Error('Person not found');
      return { personId: id(person.id), message: message.trim(), canOpenMessages: !!person.phone, canOpenMail: !!person.email, sent: false };
    });

  registerTool('open_memory_draft', 'Open Hearth’s existing review with a proposed memory. Nothing is saved until the user chooses Keep.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        text: shortTextSchema,
        person_ids: { type: 'array', items: identifierSchema, minItems: 0, maxItems: 8 }
      },
      required: ['text', 'person_ids'],
      additionalProperties: false
    },
    ({ text, person_ids }) => {
      const personIds = uniqueIds(person_ids);
      if (personIds.some(personId => !byPersonId(personId))) throw new Error('One or more people could not be found');
      selection.personIds = personIds;
      const context = { personIds, participantSnapshot: personIds.map(byPersonId).filter(Boolean).map(person => ({ id: id(person.id), name: person.name })), sourceName: 'this conversation' };
      if (personIds.length && typeof globalObject.openHearthReviewForSource === 'function') globalObject.openHearthReviewForSource(context);
      else globalObject.openHearthReview?.('day', null);
      setTimeout(() => {
        globalObject.hearthReviewCapture?.(text.trim(), 'typed');
        requestContextRefresh('agent-memory-draft');
      }, 0);
      return {
        value: { reviewOpened: true, saved: false, personIds },
        rollback() {
          if (documentObject.getElementById('hearthCapture')?.classList.contains('show')) globalObject.closeHearthReview?.();
          return { reviewClosed: true, saved: false };
        }
      };
    });

  registerTool('navigate_to_existing_screen', 'Navigate only to an existing Hearth destination or presentation.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        destination: { type: 'string', enum: ['hearth_home', 'my_folks', 'tales', 'plan', 'settings', 'you', 'person_profile', 'gathering_flow', 'calendar_event_review'] },
        object_id: { type: 'string', minLength: 1, maxLength: 128 }
      },
      required: ['destination'],
      additionalProperties: false
    },
    ({ destination, object_id }) => {
      const previous = screenContext();
      const roots = { hearth_home: 'home', my_folks: 'circle', tales: 'tales', plan: 'plan' };
      if (roots[destination]) globalObject.go?.(roots[destination]);
      /* Settings, and the name it used to answer to. `you` is kept in the enum because a
         model may have been told about it, a saved conversation may still name it, and an
         old value silently doing nothing is worse than an old value doing the right thing.
         Neither is a root: both open the presentation, and `route.root` still names the
         place underneath. */
      else if (destination === 'settings' || destination === 'you') {
        if (!globalObject.openHearthSettings) throw new Error('Settings is not available in this build');
        globalObject.openHearthSettings();
      }
      else if (destination === 'person_profile') {
        if (!object_id || !byPersonId(object_id)) throw new Error('Person not found');
        globalObject.openPerson?.(object_id);
      } else if (destination === 'gathering_flow') globalObject.openHearthEvening?.('arrive');
      else if (destination === 'calendar_event_review') {
        if (!object_id || !byPlanId(object_id)) throw new Error('Plan not found');
        globalObject.hearthOpenCalendarExport?.(object_id);
      }
      return {
        value: { destination, objectId: object_id || null },
        rollback() {
          const priorRoot = previous.route.root;
          globalObject.closeHearthEvening?.();
          globalObject.closeShowUpSheet?.();
          globalObject.closeSheet?.();
          globalObject.closeHearthSettings?.();
          documentObject.querySelector?.('#heCalendarExport [data-calendar-close]')?.click?.();
          globalObject.go?.(priorRoot);
          const priorPersonId = previous.selected.personIds[0] || previous.visible.personIds[0];
          const priorPlanId = previous.selected.planIds[0] || previous.visible.planIds[0];
          if (previous.route.presentation === 'person_profile' && priorPersonId) globalObject.openPerson?.(priorPersonId);
          else if (previous.route.presentation === 'show_up' && priorPersonId) globalObject.openShowUpSheet?.(priorPersonId);
          else if (previous.route.presentation === 'gathering_flow') globalObject.openHearthEvening?.(previous.route.section || 'arrive');
          else if (previous.route.presentation === 'calendar_event_review' && priorPlanId) globalObject.hearthOpenCalendarExport?.(priorPlanId);
          else if (previous.route.presentation === 'settings') globalObject.openHearthSettings?.();
          requestContextRefresh('rollback:navigation');
          return { restored: true, screen: previous.route.screen, presentation: previous.route.presentation };
        }
      };
    });


  /* ── Occurrences and Apple Calendar ──────────────────────────────────────
     The agent reaches the same command layer a tap reaches, and gets no shortcut around
     it. Reads are free; proposing is reversible and local; anything that touches Apple
     Calendar is CONFIRMATION_REQUIRED, so the kernel holds it until the user approves.

     There is no tool here that writes to a calendar directly. `commit_occurrence` and the
     rest go through HearthCommands, which refuses outright when no confirmer is wired —
     a missing gate fails closed rather than becoming a silent permission. */
  const commands = () => globalObject.HearthCalendarStack?.commands || null;
  const requireCommands = () => {
    const c = commands();
    if (!c) throw new Error('Calendar is not available in this build');
    return c;
  };
  /* `occurredAt` and `outcome` so a model reading one plan can tell what became of it. Without
     them "the user said it didn't happen" and "the user let it go" were the same `cancelled`,
     and a model could tell the user they had called off an evening they had only reported
     falling through. */
  const compactOccurrence = o => o && ({
    id: o.id, title: o.title, startDate: o.startDate, endDate: o.endDate,
    location: o.location, participantIds: o.participantIds,
    lifecycleStatus: o.lifecycleStatus, occurredAt: o.occurredAt ?? null, outcome: o.outcome ?? null,
    timeZone: o.timeZone
  });
  /* Fresh objects every time: the kernel's schema clone rejects a repeated reference as
     circular, so these are factories rather than shared constants. */
  const idField = () => ({ type: 'string', minLength: 1, maxLength: 128 });
  const textField = () => ({ type: 'string', minLength: 1, maxLength: 500 });
  const timeField = () => ({ type: 'string', minLength: 10, maxLength: 40 });
  const minutesField = () => ({ type: 'integer', minimum: 15, maximum: 720 });
  const occurrenceIdSchema = () => ({ type: 'object', properties: { occurrence_id: idField() }, required: ['occurrence_id'], additionalProperties: false });

  registerTool('get_calendar_authorization_status', 'Report whether Hearth may read or write the calendar.', POLICIES.READ,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    async () => {
      const stack = globalObject.HearthCalendarStack;
      if (!stack) return { status: 'unavailable' };
      return { status: await stack.authorization.status() };
    });

  registerTool('get_occurrence', 'Look at one planned or past activity in detail — its time, who is coming, and whether it is on the user\'s calendar. Use this before changing a plan, so a change reaches the plan that already exists rather than creating a second one.', POLICIES.READ,
    occurrenceIdSchema(),
    ({ occurrence_id }) => {
      const c = requireCommands();
      const occurrence = c.get_occurrence(occurrence_id);
      if (!occurrence) throw new Error('Occurrence not found');
      return { occurrence: compactOccurrence(occurrence), sync: c.get_sync_state(occurrence_id) };
    });

  /* The "when" way in.

     Hearth could already answer *who* — everything about one person, in one call — and *what
     deserves attention*, and *what is owed*. What it could not answer was the plainest question
     of the four: what have I got on. Every route into a plan required an identifier or a person
     the asker was supposed to name first, which is precisely what someone asking "what do I
     have going on this week" does not have.

     Ranges over Occurrences rather than `PLANS`, because `js/domain/plan-bridge.js` makes the
     Occurrence the canonical record of the activity itself. That is not a preference: a plan
     and its occurrence are the same dinner, and ranging over the canonical one is what makes it
     impossible to hand the user two copies of an evening they are having once.

     The window is the user's requested period, and nothing here is a clock. Deciding what "this
     week" means is the model's job — it is told today's date and the local time every turn —
     while deciding what is *current*, what is cancelled and what has already happened stays
     with the store. Those are different questions and only one of them is safe to let a
     sentence choose. */
  registerTool('get_scheduled_occurrences', 'What the user has on between two times — the answer to "what have I got this week", "what am I doing today", "anything on this weekend". Give the period as local ISO times; today\'s date and local time are in your context. Returns plans that are still standing, soonest first, with who is coming. Says nothing about their Apple Calendar, and returns nothing when the period is empty rather than reaching for something nearby.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        start_at: timeField(),
        end_at: timeField(),
        limit: { type: 'integer', minimum: 1, maximum: 25 }
      },
      required: ['start_at', 'end_at'],
      additionalProperties: false
    },
    ({ start_at, end_at, limit }) => {
      const store = occurrenceStore();
      if (!store) throw new Error('Hearth cannot read plans in this build');
      const from = new Date(start_at).getTime();
      const to = new Date(end_at).getTime();
      if (!Number.isFinite(from) || !Number.isFinite(to)) throw new Error('Give a start and an end Hearth can read');
      if (to < from) throw new Error('The period ends before it starts');
      /* Two months is the outer edge of a question with a useful answer. "What have I got this
         year" is not a schedule question, and answering it would mean handing back a year of
         someone's evenings to be summarised badly. */
      if (to - from > 62 * 86400000) throw new Error('Ask about a period of no more than two months');

      const found = store.scheduled({ from, to, limit: limit || 10 });
      return {
        window: { startAt: new Date(from).toISOString(), endAt: new Date(to).toISOString() },
        occurrences: found.map(occurrence => ({
          id: occurrence.id,
          title: occurrence.title || null,
          startsAt: new Date(occurrence.startDate).toISOString(),
          endsAt: Number.isFinite(occurrence.endDate) ? new Date(occurrence.endDate).toISOString() : null,
          allDay: occurrence.allDay === true,
          location: occurrence.location || null,
          /* Named here so the model does not have to resolve every participant separately to
             say who a dinner is with. Archiving someone does not remove them from an evening
             that exists — letting a relationship go is not a claim about who is coming to
             dinner — so this names whoever the occurrence says, exactly as `get_person_context`
             does. An id with no person behind it has no name to give and drops out. */
          people: occurrence.participantIds.map(byPersonId).filter(Boolean)
            .map(person => ({ personId: id(person.id), name: String(person.name || 'Someone') })),
          /* A draft evening and a confirmed one are both on the user's week and mean different
             things to them; Hearth reports which and does not decide what that is worth. */
          state: occurrence.lifecycleStatus,
          planId: occurrence.legacyPlanId || null
        })),
        found: found.length
      };
    });

  registerTool('list_calendar_attention', 'List plans whose calendar link needs the user: conflicts, missing events, or refused permission.', POLICIES.READ,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    () => ({ links: requireCommands().list_needing_attention() }));

  registerTool('propose_occurrence', 'Make a new plan in Hearth — a time the user wants to spend with someone. Check first whether a plan for this already exists and change that one instead; two plans for one dinner is the failure this warning exists to prevent. Writes nothing to any calendar and needs no approval.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        title: textField(),
        start_at: timeField(),
        duration_minutes: minutesField(),
        person_ids: { type: 'array', items: idField(), maxItems: 12 },
        intention: textField()
      },
      required: ['title'],
      additionalProperties: false
    },
    async ({ title, start_at, duration_minutes, person_ids, intention }) => {
      const start = start_at ? new Date(start_at).getTime() : null;
      const minutes = duration_minutes || 60;
      const receipt = await requireCommands().propose_occurrence({
        title,
        startDate: Number.isFinite(start) ? start : null,
        endDate: Number.isFinite(start) ? start + minutes * 60000 : null,
        participantIds: person_ids || [],
        intention: intention || null
      });
      if (!receipt.ok) throw new Error(receipt.message);
      return { value: { occurrenceId: receipt.occurrence.id, message: receipt.message } };
    });

  registerTool('propose_occurrence_change', 'Move or retitle a plan the user already has. This is how "actually make it Sunday" works. If the plan is on the user\'s calendar, this changes only Hearth\'s side and the calendar keeps the old time — use update_calendar_event for that instead.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        occurrence_id: idField(),
        title: textField(),
        start_at: timeField(),
        duration_minutes: minutesField(),
        location: textField()
      },
      required: ['occurrence_id'],
      additionalProperties: false
    },
    async ({ occurrence_id, title, start_at, duration_minutes, location }) => {
      const changes = {};
      if (title !== undefined) changes.title = title;
      if (location !== undefined) changes.location = location;
      if (start_at !== undefined) {
        const start = new Date(start_at).getTime();
        if (!Number.isFinite(start)) throw new Error('That is not a time Hearth can read');
        changes.startDate = start;
        changes.endDate = start + (duration_minutes || 60) * 60000;
      }
      const receipt = await requireCommands().propose_occurrence_change(occurrence_id, changes);
      if (!receipt.ok) throw new Error(receipt.message);
      return { value: { message: receipt.message } };
    });

  registerTool('commit_occurrence', 'Confirm a plan and add it to Apple Calendar. Requires the user to approve.', POLICIES.CONFIRMATION_REQUIRED,
    occurrenceIdSchema(),
    async ({ occurrence_id }) => {
      const receipt = await requireCommands().commit_occurrence(occurrence_id);
      // The receipt is returned as-is, including a truthful failure. The model must not
      // be able to report a calendar write that did not happen.
      return { value: { ok: receipt.ok, message: receipt.message, externalWritten: receipt.externalWritten === true } };
    });

  registerTool('update_calendar_event', 'Move or retitle a plan and its linked calendar event. Requires the user to approve.', POLICIES.CONFIRMATION_REQUIRED,
    {
      type: 'object',
      properties: {
        occurrence_id: idField(),
        start_at: timeField(),
        duration_minutes: minutesField(),
        title: textField(),
        location: textField()
      },
      required: ['occurrence_id'],
      additionalProperties: false
    },
    async ({ occurrence_id, start_at, duration_minutes, title, location }) => {
      const changes = {};
      if (title !== undefined) changes.title = title;
      if (location !== undefined) changes.location = location;
      if (start_at !== undefined) {
        const start = new Date(start_at).getTime();
        if (!Number.isFinite(start)) throw new Error('That is not a time Hearth can read');
        changes.startDate = start;
        changes.endDate = start + (duration_minutes || 60) * 60000;
      }
      const receipt = await requireCommands().update_calendar_event(occurrence_id, changes);
      return { value: { ok: receipt.ok, message: receipt.message, externalWritten: receipt.externalWritten === true } };
    });

  registerTool('cancel_occurrence', 'Let go of a plan. The calendar event is left alone unless the user chooses otherwise.', POLICIES.CONFIRMATION_REQUIRED,
    {
      type: 'object',
      properties: {
        occurrence_id: idField(),
        external_action: { type: 'string', enum: ['leave', 'unlink', 'delete'] }
      },
      required: ['occurrence_id'],
      additionalProperties: false
    },
    async ({ occurrence_id, external_action }) => {
      const receipt = await requireCommands().cancel_occurrence(occurrence_id, { externalAction: external_action || 'leave' });
      return { value: { ok: receipt.ok, message: receipt.message, externalWritten: receipt.externalWritten === true } };
    });

  registerTool('unlink_calendar_event', 'Stop keeping a plan in step with Apple Calendar, leaving the event untouched.', POLICIES.CONFIRMATION_REQUIRED,
    occurrenceIdSchema(),
    async ({ occurrence_id }) => {
      const receipt = await requireCommands().unlink_calendar_event(occurrence_id);
      return { value: { ok: receipt.ok, message: receipt.message } };
    });

  registerTool('resolve_calendar_conflict', 'Settle a plan that changed in both Hearth and Apple Calendar.', POLICIES.CONFIRMATION_REQUIRED,
    {
      type: 'object',
      properties: {
        occurrence_id: idField(),
        resolution: { type: 'string', enum: ['keepHearth', 'keepCalendar', 'unlink'] }
      },
      required: ['occurrence_id', 'resolution'],
      additionalProperties: false
    },
    async ({ occurrence_id, resolution }) => {
      const receipt = await requireCommands().resolve_calendar_conflict(occurrence_id, resolution);
      return { value: { ok: receipt.ok, message: receipt.message, externalWritten: receipt.externalWritten === true } };
    });

  /* ── What Hearth was told ────────────────────────────────────────────────
     The tools above are all about the screen: what is on it, what may be done to it. They
     are the right shape for planning and the wrong shape for the thing people actually do
     with a voice, which is mention something in passing and expect it to still be there
     next week.

     "Mom really liked that gold necklace" is not about any screen. It arrives while the
     user is standing somewhere unrelated, it names someone who may not be visible, and the
     only acceptable behaviour is to quietly keep it and be able to answer "what was that
     thing Mom liked?" a fortnight later. So these four are deliberately not screen-scoped,
     and that needs justifying against the allowlist rule the rest of this file follows.

     The allowlist exists so the agent cannot act on something the user is not looking at.
     Its subject is *action*: opening a draft, moving a plan, navigating. Every one of those
     changes what is in front of the user, so requiring it to be in front of them is exactly
     right. Remembering changes nothing in front of the user, writes nothing outside the
     device, and is reversible. Scoping it to the screen would not make it safer — it would
     only mean Hearth forgets whatever it was told while the user happened to be somewhere
     else, which is the failure the feature exists to prevent.

     What does not change: the model still cannot write about a person it could not
     identify, still cannot reach a calendar, and still cannot approve its own action. */
  const LIFE_CONTEXT_KEY = 'hearth_life_context_v1';
  const COMMITMENTS_KEY = 'fireside_commitments';
  const MEMORIES_KEY = 'fireside_memories_v1';
  /* The Journal's own key. Named for the entries rather than for the store so it cannot be
     mistaken for JOURNAL_KEYS below, which is the rollback journal and an unrelated thing
     that happens to share the word. */
  const JOURNAL_ENTRIES_KEY = 'hearth_journal_v1';
  const OCCURRENCES_KEY = 'hearth_occurrences_v1';
  const PEOPLE_KEY = 'fireside_people';

  const storage = {
    read(key) { try { return globalObject.localStorage.getItem(key); } catch (e) { return null; } },
    write(key, value) {
      if (typeof globalObject.hearthSafeSet === 'function') return globalObject.hearthSafeSet(key, value) !== false;
      try { globalObject.localStorage.setItem(key, value); return true; } catch (e) { return false; }
    }
  };

  /* One conversational moment can touch three stores, and localStorage has no transaction
     across keys. This is the safest available equivalent: capture every key the mutation
     could reach, and put all of them back the moment any single write fails. Restoring the
     strings is not enough on its own — the live arrays and the memory store hold parsed
     copies, so each is told to re-read. */
  const JOURNAL_KEYS = [LIFE_CONTEXT_KEY, MEMORIES_KEY, COMMITMENTS_KEY, OCCURRENCES_KEY, PEOPLE_KEY, JOURNAL_ENTRIES_KEY];
  const journal = {
    snapshot() {
      return JOURNAL_KEYS.map(key => [key, storage.read(key)]);
    },
    restore(token) {
      if (!Array.isArray(token)) return false;
      let restored = true;
      for (const [key, value] of token) {
        if (value === null) { try { globalObject.localStorage?.removeItem(key); } catch (e) { restored = false; } }
        else if (storage.write(key, value) === false) restored = false;
      }
      /* Restoring the strings is not enough: the live arrays and every store hold their
         own parsed copy, so each is told to re-read or is refilled in place. `PEOPLE` and
         `COMMITMENTS` are spliced rather than reassigned because a dozen render paths
         already hold a reference to those exact arrays. */
      try { lifeContextStore?.reload(); } catch (e) { restored = false; }
      try { journalStore?.reload(); } catch (e) { restored = false; }
      try { globalObject.HearthMemories?.reload?.(); } catch (e) { restored = false; }
      try { occurrenceStore()?.reload(); } catch (e) { restored = false; }
      for (const [key, live] of [[COMMITMENTS_KEY, commitments], [PEOPLE_KEY, people]]) {
        try {
          const parsed = JSON.parse(storage.read(key) || '[]');
          if (Array.isArray(parsed)) live().splice(0, live().length, ...parsed);
        } catch (e) { restored = false; }
      }
      requestContextRefresh('life-context:restore');
      return restored;
    }
  };

  /* Writing the live `COMMITMENTS` array and proving it reached storage. The array itself
     is what a dozen render paths hold a reference to, so it is mutated in place rather
     than replaced — handing them a new array would leave every one of them reading the
     old one. */
  function persistCommitments(list) {
    const serialized = JSON.stringify(list);
    if (storage.write(COMMITMENTS_KEY, serialized) === false || storage.read(COMMITMENTS_KEY) !== serialized) return false;
    globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering', 'notifications');
    requestContextRefresh('life-context:commitment');
    return true;
  }

  /* Tending's open follow-ups already exist and already render. A promise heard in
     conversation becomes one of those rather than a second parallel list, so "I told Sarah
     I'd check on her" shows up where the user already looks for it — now carrying when it
     is due, who it was made to, and whether it was a promise or a note to self. */
  const commitmentStore = globalObject.HearthCommitments?.createCommitmentStore?.({
    list: commitments,
    persist: persistCommitments
  }) || null;

  const intentionsPort = commitmentStore ? {
    create(record) {
      const created = commitmentStore.create(record);
      if (created.ok && !created.duplicate) {
        globalObject.HearthEvents?.emit?.(globalObject.HearthEvent?.FOLLOWUP_CREATED || 'followup:created', { source: 'agent', personId: record.personId });
      }
      return created.ok ? { ok: true, id: created.commitment.id, duplicate: created.duplicate === true } : created;
    },
    byMutationId: id => commitmentStore.byMutationId(id),
    /* So an interaction claiming to be the doing of a commitment can be checked against
       one that actually exists, and against the person it is about. */
    find: id => commitmentStore.find(id),
    /* And so reporting that contact happened can settle the promise it was the keeping of.
       The occurrence carries the commitment's causal identity, so this writes no second
       record of the same call — see `settleCommitment` in life-context-mutation.js. The
       event is the one every other completion emits, because Tending, the Gathering and the
       notification queue must not care which path closed it. */
    complete(id) {
      const closed = commitmentStore.complete(id);
      if (closed.ok) {
        globalObject.HearthEvents?.emit?.(globalObject.HearthEvent?.FOLLOWUP_COMPLETED || 'followup:completed', { source: 'agent', commitmentId: id });
      }
      return closed;
    },
    forget: id => commitmentStore.forget(id)
  } : null;

  /* The names a person is called. Aliases were readable by the resolver and writable by
     nothing; this is the writer. It can only ever add a name to somebody Hearth already
     holds — see person-identity.js for why that boundary is the whole point. */
  const identityStore = globalObject.HearthPersonIdentity?.createPersonIdentityStore?.({
    list: people,
    persist: () => (typeof globalObject.save === 'function' ? globalObject.save() !== false : false)
  }) || null;

  const occurrenceStore = () => globalObject.HearthCalendarStack?.occurrences || null;

  const trace = globalObject.HearthTurnTrace?.createTurnTrace?.({ limit: 25 }) || null;

  /* ── Session-scoped working state ─────────────────────────────────────────────────
     One working set per conversation, not one for Hearth.

     There is a typed conversation and there is a voice session, and they are two different
     conversations that can both be alive at once: a typed session survives its sheet being
     closed, and the hearth control sits in the bottom bar on every screen. For as long as a
     single mutable working set was shared between them, whichever transport last called
     `begin()` owned everybody's session state — so holding the hearth to say one sentence
     silently emptied a typed conversation's memory of who "Alex" was, and the typed side
     was never wired to `begin()` at all, so its state simply never ended.

     Both faults are the same fault: session state was owned by the module rather than by
     the session. So it is keyed by session id now, and the entry point is the one place
     every tool call already declares whose it is — the kernel hands `execution.sessionId`
     to every handler, having refused the call outright if there is no session.

     `workingSet` below is a facade over "the session currently executing a tool", which is
     what lets the resolver, the mutation coordinator and the search cache go on holding a
     single reference and needing to know none of this. The kernel serializes every handler
     body on one queue, so exactly one session is ever executing, and the facade can never
     hand one conversation another's memory. */
  const SESSION_WORKING_SETS = 4;   // typed + voice + a little slack; not a cache of conversations
  const workingSets = new Map();
  let executingSessionId = null;
  /* The two conversations that can be alive, tracked separately so ending one cannot end
     the other. Each is the id of that transport's current session, or null. */
  let typedSessionId = null;
  let voiceSessionId = null;

  /* ── What the user said, where Hearth can see it ──────────────────────────────────
     The typed conversation is the one place the bridge sees both where a turn begins and the
     words that began it. Two things need that. A question Hearth asks is answered only by a
     later turn, so each question records which turn asked it — see "Choosing is the user's"
     below. And a clue offered to tell two people apart is used only when the user actually
     said it, so the model cannot settle a question by inventing the answer.

     `carried` is what the user said earlier that a still-open question is holding — the
     sentence "the BYU one" is an answer to. A voice session has no turns here and no words:
     `turnOf` is null for it, and everything that depends on this falls back to asking. */
  let typedTurn = { serial: 0, text: '', carried: null };
  /* Voice has turns and no words here: the transport keeps the transcript, and the session only
     reports its state. Leaving "listening" is the user having finished speaking, so each time it
     happens a spoken turn begins — which is all the choice guard needs to know. A transport that
     never reports listening leaves every voice question standing, which fails closed. */
  let voiceTurn = 0;
  const turnOf = sessionId => {
    if (sessionId == null) return null;
    if (typedSessionId !== null && String(sessionId) === typedSessionId) return typedTurn.serial;
    if (voiceSessionId !== null && String(sessionId) === voiceSessionId) return voiceTurn;
    return null;
  };
  /* Words only where they are seen: the typed conversation. A voice session's turns are counted
     above, and its words stay with the transport. */
  const isTypedSession = sessionId => sessionId != null && typedSessionId !== null && String(sessionId) === typedSessionId;
  const userWordsFor = sessionId => (isTypedSession(sessionId) ? [...(typedTurn.carried || []), typedTurn.text].filter(Boolean) : []);
  /* The user's sentences a new question should hold: what was being carried, then this turn's
     words — the last three, so a request answered in stages stays readable. */
  const requestBeingCarried = sessionId => {
    const words = userWordsFor(sessionId);
    return words.length ? words.slice(-3) : null;
  };
  const normalizeWords = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  const newWorkingSet = () => globalObject.HearthSessionWorkingSet?.createSessionWorkingSet?.({ maxEntries: 24 }) || null;

  function openSession(sessionId) {
    const key = sessionId == null ? null : String(sessionId);
    if (!key) return null;
    let set = workingSets.get(key);
    if (!set) {
      set = newWorkingSet();
      if (!set) return null;
      workingSets.set(key, set);
    }
    set.begin(key);
    /* Oldest out first, but never a conversation that is still being had.

       The bound exists to stop a long-running app accumulating the residue of every
       conversation it has ever held — sessions nobody closed, a voice session whose
       transport failed before `stop()` could run. Those are exactly what should go.

       A live session is not residue. Evicting one empties a conversation that is still
       happening: the next tool call quietly builds a fresh working set, and Hearth asks
       again which Ryan was meant halfway through talking about him. So liveness is the
       invariant and the cap yields to it — which costs nothing, because the number of
       conversations that can be live at once is the number of transports, and that is two. */
    for (const candidate of [...workingSets.keys()]) {
      if (workingSets.size <= SESSION_WORKING_SETS) break;
      if (candidate === key || isLiveSession(candidate)) continue;
      workingSets.delete(candidate);
    }
    return set;
  }

  const isLiveSession = sessionId => sessionId === typedSessionId || sessionId === voiceSessionId;

  const closeSession = sessionId => {
    const key = sessionId == null ? null : String(sessionId);
    if (key) { heldQuestions.delete(key); answeredQuestions.delete(key); }
    return key ? workingSets.delete(key) : false;
  };

  /* Created on demand, because a session may reach a tool without having been announced —
     a test harness driving the kernel directly, or a transport this file does not own. The
     alternative is silently losing resolution memory for that whole conversation. */
  function workingSetFor(sessionId) {
    const key = sessionId == null ? null : String(sessionId);
    if (!key) return null;
    return workingSets.get(key) || openSession(key);
  }

  /* Runs a tool handler with its own session's working state in scope. Restores rather than
     clears, so a nested execution — a confirmed action running inside another — leaves the
     outer one exactly as it found it. */
  async function withSession(sessionId, run) {
    const previous = executingSessionId;
    executingSessionId = sessionId == null ? null : String(sessionId);
    try { return await run(); }
    finally { executingSessionId = previous; }
  }

  const activeWorkingSet = () => workingSetFor(executingSessionId);
  /* The same shape `createSessionWorkingSet` returns, minus `begin`: starting a session is
     a lifecycle decision and belongs to the two functions above, never to a tool handler. */
  const workingSet = Object.freeze({
    rememberEntity: (...args) => activeWorkingSet()?.rememberEntity(...args) ?? false,
    recallEntity: (...args) => activeWorkingSet()?.recallEntity(...args) ?? null,
    forgetEntity: (...args) => activeWorkingSet()?.forgetEntity(...args) ?? false,
    remember: (kind, key, value, options) => { activeWorkingSet()?.remember(kind, key, value, options); return value; },
    recall: (...args) => activeWorkingSet()?.recall(...args) ?? null,
    invalidatePeople: (...args) => activeWorkingSet()?.invalidatePeople(...args) ?? [],
    invalidateAll: (...args) => activeWorkingSet()?.invalidateAll(...args) ?? [],
    getSessionId: () => activeWorkingSet()?.getSessionId() ?? null,
    describe: () => activeWorkingSet()?.describe() || null
  });

  const resolver = globalObject.HearthEntityResolver?.createEntityResolver?.({ getPeople: people, workingSet }) || null;
  /* The one store the domain module already installed. Creating a second over the same key
     would give each its own stale copy. */
  /* The Journal, adopted if the domain module already built it and built here if it did
     not — the same shape as life context below, and for the same reason: two stores over
     one key would each hold a copy and quietly overwrite the other's writes. */
  let journalStore = globalObject.HearthJournal || null;
  if (!journalStore) {
    try {
      journalStore = globalObject.HearthJournalStore?.createJournalStore?.({ storage }) || null;
      if (journalStore) globalObject.HearthJournal = journalStore;
    } catch (error) {
      console.warn('[Hearth journal]', error);
    }
  }

  let lifeContextStore = globalObject.HearthLifeContext || null;
  if (!lifeContextStore) {
    try {
      lifeContextStore = globalObject.HearthLifeContextStore?.createLifeContextStore?.({ storage }) || null;
      if (lifeContextStore) globalObject.HearthLifeContext = lifeContextStore;
    } catch (error) {
      console.warn('[Hearth life context]', error);
    }
  }
  const lifeContext = (lifeContextStore && resolver)
    ? globalObject.HearthLifeContextMutation?.createLifeContextCoordinator?.({
      lifeContext: lifeContextStore,
      memories: globalObject.HearthMemories || null,
      commitments: intentionsPort,
      /* Read lazily: the calendar stack is built on first use, which may be after this
         file installs. A getter would be cleaner than a proxy, but the coordinator only
         calls four methods on it and forwarding them keeps the lookup honest. */
      occurrences: {
        recordInteraction: input => occurrenceStore()?.recordInteraction(input) || { ok: false, reason: 'unavailable' },
        byMutationId: id => occurrenceStore()?.byMutationId(id) || [],
        // What Hearth already holds for the same underlying action. See bySourceId.
        bySourceId: id => occurrenceStore()?.bySourceId(id) || [],
        remove: id => occurrenceStore()?.remove(id) || { ok: false, reason: 'unavailable' }
      },
      identity: identityStore,
      /* The Journal store, under a name that cannot be confused with `journal` on the next
         line — that one is the cross-key rollback snapshot. */
      journalEntries: journalStore,
      /* The same resolver, answering for writes: somebody this turn already asked "which one?"
         about stays a question however the model names them, so a fact is never filed under the
         Alex the model preferred. See "Choosing is the user's". */
      resolver: Object.freeze({
        ...resolver,
        resolve(reference, options) {
          const result = resolver.resolve(reference, options);
          if (result.status !== 'resolved') return result;
          const pending = choiceNotYetMade(result.personId);
          if (!pending) return result;
          const samePerson = pending.kind === 'possible_duplicate';
          return {
            status: 'ambiguous', reference: samePerson ? String(pending.reference || '') : String(reference ?? ''),
            via: samePerson ? 'awaiting_same_person' : 'awaiting_choice',
            candidates: (pending.candidates || []).map(candidate => ({ personId: String(candidate.personId), name: candidate.name }))
          };
        }
      }),
      workingSet,
      journal,
      onTrace: (stage, detail) => trace?.record(stage, detail)
    }) || null
    : null;

  /* Who the user is talking about, which is what a pronoun resolves against.

     On a screen that is whoever is in front of them. In a typed conversation there may be
     no one in front of them at all, and "when did I last see him?" still has an obvious
     referent: whoever the previous turn was about. The runtime tracks that from the tool
     calls it actually made rather than from the model's prose, and it is the last turn only
     — a wider window would have "him" mean somebody from four exchanges ago.

     Union rather than either/or, because a person on screen and a person just discussed are
     both legitimately in scope. If that leaves two candidates for "him", the resolver
     returns ambiguity and the model asks, which is the right outcome. */
  /* One noticing projection, for every consumer.

     Tending builds its own over the same stores in `js/app.js`; this is the bridge's, and the
     thing that matters is that neither contains any logic — both are thin constructions over
     `js/domain/opportunity.js`, which is the single place an opportunity is derived and the
     single place attention is decided. Two consumers, one interpretation. A second
     implementation of "what deserves attention" is precisely the shadow state this whole
     architecture exists to prevent.

     No clock is passed. The projection defaults to the application's own, and there is
     deliberately no seam here through which a caller — least of all a model — could decide
     what "now" means: relevance is a function of the real date, or it is not a judgment about
     the user's life at all. Tests inject a clock by constructing their own projection. */
  let opportunityProjection = null;
  function noticing() {
    if (!opportunityProjection) {
      try {
        opportunityProjection = globalObject.HearthOpportunity?.createOpportunityProjection?.({
          lifeContext: lifeContextStore,
          getPeople: people,
          getOccurrences: occurrenceStore,
          getCommitments: commitments
        }) || null;
      } catch (error) { return null; }
    }
    return opportunityProjection;
  }

  /* Assigned near the bottom of this file, where the runtime is built. Declared here as a
     mutable holder rather than a `const` down there, because `focusPersonIds` below closes
     over it and a `const` would leave that call in the temporal dead zone. */
  let conversation = null;

  const focusPersonIds = () => {
    const context = screenContext();
    const conversational = conversation ? conversation.getFocusPersonIds() : [];
    return uniqueIds([...context.visible.personIds, ...context.selected.personIds, ...conversational]);
  };
  const requireIntelligence = () => {
    if (!lifeContext || !lifeContextStore || !resolver) throw new Error('Hearth cannot keep new context in this build');
    return lifeContext;
  };
  /* Which conversation is making this write.

     Read from the tool call in hand rather than from a transport, which is the whole
     correction: this used to ask the realtime coordinator, so a note kept during a typed
     conversation was stamped with whatever voice session happened to be open — null on the
     ordinary path, and somebody else's id on the path where both are alive. Neither is the
     conversation that said it.

     Every caller is inside a handler, so `executingSessionId` is set. The fallback covers a
     write made outside a tool call at all, which today means none. */
  const sessionIdNow = () => executingSessionId || globalObject.HearthAgent?.getStatus?.().sessionId || null;

  const personRefSchema = () => ({ type: 'string', minLength: 1, maxLength: 120 });
  const noteKindSchema = () => ({ type: 'string', enum: ['fact', 'preference', 'life_event', 'observation', 'context'] });
  const dateOnlySchema = () => ({ type: 'string', minLength: 10, maxLength: 10, pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
  const confidenceSchema = () => ({ type: 'string', enum: ['stated', 'uncertain'] });
  /* `email` is readable and not writable. An email interaction is written by the reply path
     after a provider confirmed a send, and never by a model saying one happened — so it can
     be filtered for in get_recent_interactions and cannot be claimed in record_interaction.
     See `writableChannelSchema` below. */
  const channelSchema = () => ({ type: 'string', enum: ['in_person', 'phone', 'video', 'text', 'email', 'other'] });
  const writableChannelSchema = () => ({ type: 'string', enum: ['in_person', 'phone', 'video', 'text', 'other'] });
  const commitmentKindSchema = () => ({ type: 'string', enum: ['promise', 'intention', 'reminder', 'follow_up'] });
  /* Whether doing the thing would mean contacting that person. Asked at creation, while
     the sentence is still in view, so completion later is a lookup rather than a second
     reading of "call him". Omitted stays unknown, and unknown records no contact. */
  const completionEffectSchema = () => ({ type: 'string', enum: ['interaction', 'non_interaction'] });

  /* ── People Hearth knows of, versus people Hearth is tending ────────────────────────
     Two different questions, and the tools below keep them apart on purpose. An identity source
     can say a Daniel Chen exists; only promotion makes him someone Hearth holds. See
     `js/domain/identity-registry.js` for why that line is drawn where it is, and
     `js/domain/person-lifecycle.js` for the single crossing.

     The tools are identity-shaped rather than contact-shaped. Today every identity comes from
     Apple Contacts, so the descriptions say "contacts" — that is what is true for this user
     right now, and telling a model about sources that do not exist would be inviting it to
     imagine them. The arguments carry a provider-qualified key, so nothing has to change here
     when a second source arrives. */
  const identityServices = () => globalObject.HearthIdentity || null;
  const compactIdentity = entry => ({
    identity_key: String(entry.key || ''),
    name: String(entry.displayName || ''),
    organization: entry.organization || null,
    source: String(entry.provider || '') === 'apple_contacts' ? 'contacts' : String(entry.provider || '')
  });
  /* A new person changes every surface that draws from the roster at once. Named here
     rather than repeated at each call site, because a promotion that reaches My Folks and
     not the Gathering is a person who half exists. */
  const refreshRelationshipSurfaces = () => {
    globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'tales', 'gathering');
  };

  /* ── Clues the user gave ──────────────────────────────────────────────────────────
     Two contacts called Brian Lee, one at Adobe and one at Qualtrics, and the user has just said
     "he works at Adobe". Asking "which Brian Lee?" then would be asking them to repeat
     themselves; guessing from the fact that the two records differ would be a coin toss. The
     difference is where the evidence came from, so that is what is checked.

     The model says which of the user's words tell the candidates apart — where the person works,
     an email, a phone number. Hearth uses a clue only if it is in what the user actually said in
     this conversation, and only when it leaves exactly one candidate standing. A clue the user
     did not say is ignored and the question is asked. This is not the rung-dropping the identity
     registry refuses: "one of them works at Acme" is not evidence about which one the user
     meant, and "the user said he works at Acme" is. */
  const clueSchema = () => ({
    type: 'object',
    properties: {
      organization: { type: 'string', minLength: 2, maxLength: 80 },
      email: { type: 'string', minLength: 3, maxLength: 120 },
      phone: { type: 'string', minLength: 5, maxLength: 40 }
    },
    required: [],
    additionalProperties: false
  });

  function groundedClues(clues) {
    if (!clues || typeof clues !== 'object') return {};
    const words = userWordsFor(executingSessionId);
    if (!words.length) return {};
    const said = ` ${normalizeWords(words.join(' ')).join(' ')} `;
    const saidLower = words.join(' ').toLocaleLowerCase();
    const helpers = globalObject.HearthIdentityRegistry;
    const grounded = {};
    const organization = normalizeWords(clues.organization).join(' ');
    if (organization && said.includes(` ${organization} `)) grounded.organization = organization;
    const email = String(clues.email || '').trim().toLocaleLowerCase();
    if (email && saidLower.includes(email)) grounded.email = email;
    if (clues.phone && helpers) {
      const wanted = helpers.phoneKeys(clues.phone);
      const spoken = (saidLower.match(/[+(\d][\d\s().-]{5,}\d/g) || []).flatMap(helpers.phoneKeys);
      if (wanted.some(key => spoken.includes(key))) grounded.phone = wanted;
    }
    return grounded;
  }

  /* One candidate left standing by every clue the user gave, or none. `facts` reads what a
     candidate's record says about work, email and phone — a contact's identity, or the contact
     fields a Hearth Person carries. */
  function narrowByClues(candidates, grounded, facts) {
    const kinds = Object.keys(grounded);
    if (!kinds.length || !Array.isArray(candidates) || candidates.length < 2) return null;
    const matching = candidates.filter(candidate => {
      const known = facts(candidate) || {};
      return kinds.every(kind => {
        if (kind === 'organization') {
          const organization = normalizeWords(known.organization).join(' ');
          return !!organization && (` ${organization} `.includes(` ${grounded.organization} `)
            || ` ${grounded.organization} `.includes(` ${organization} `));
        }
        if (kind === 'email') return (known.emailKeys || []).includes(grounded.email);
        if (kind === 'phone') return (known.phoneKeys || []).some(key => grounded.phone.includes(key));
        return false;
      });
    });
    return matching.length === 1 ? { candidate: matching[0], via: `user_said_${kinds.sort().join('_')}` } : null;
  }

  const personFacts = person => {
    const helpers = globalObject.HearthIdentityRegistry;
    if (!person || !helpers) return {};
    return {
      organization: person.contactOrganization?.company || '',
      emailKeys: [person.email, ...((person.contactEmails || []).map(item => item?.address))].filter(Boolean).map(helpers.emailKey),
      phoneKeys: [person.phone, ...((person.contactPhones || []).map(item => item?.number))].filter(Boolean).flatMap(helpers.phoneKeys)
    };
  };
  const identityFacts = candidate => identityServices()?.registry?.identityByKey(candidate.key) || {};

  /* What a held question about contacts keeps of each one: enough to name them and the key a
     promotion needs. */
  const heldIdentity = candidate => ({
    identityKey: String(candidate.key || candidate.identity_key || ''),
    name: String(candidate.displayName || candidate.name || ''),
    organization: candidate.organization || null
  });
  const questionKey = (kind, reference) => `${kind}:${normalizeWords(reference).join(' ')}`;
  /* A pronoun with nobody to point at is not somebody to go looking for. */
  const worthAsking = result => result && result.reason !== 'no_referent' && result.reason !== 'empty_reference';

  /* Only a match on the name is a match on the person. A contact found because the word the
     user said is where they work is a lead, never an identity. */
  const NAME_RUNGS = new Set(['exact_name', 'alias', 'first_name', 'name_part']);
  /* How strong a single contact match is. A full name the user said is who they meant — and so,
     for someone the user brought up, is the one contact in their phone with that first name: the
     owner's rule of 2026-09-28, made safe by the reply naming them in full so a wrong Daniel is
     caught at once. A surname alone, or a match on where someone works, may be somebody else
     entirely, and is worth one question. */
  const matchStrength = via => (via === 'exact_name' || via === 'alias' || via === 'identity_key' || via === 'phone' || via === 'email' || String(via || '').startsWith('user_said')
    ? 'strong' : via === 'first_name' ? 'first_name' : 'partial');
  const identityNote = via => IDENTITY_SEARCH_NOTES[matchStrength(via) === 'partial' ? 'weak' : 'found'];

  registerTool('resolve_person', 'Work out who a name the user said means. Always the first step before anything is kept about someone. Looks at the people Hearth already holds; if none of them match, it looks in the user\'s contacts and reports who is there — contacts are NOT yet people in Hearth. Returns one person, several to choose between, or nobody. Pass clues when the user said something that tells people with the same name apart (where they work, an email, a phone number), in the user\'s own words; Hearth uses a clue only if the user actually said it. Never creates or merges anyone.', POLICIES.READ,
    { type: 'object', properties: { reference: personRefSchema(), clues: clueSchema() }, required: ['reference'], additionalProperties: false },
    ({ reference, clues }) => {
      if (!resolver) throw new Error('Hearth cannot identify people in this build');
      const grounded = groundedClues(clues);
      const cluesIgnored = clues && Object.keys(clues).length && !Object.keys(grounded).length
        ? { cluesIgnored: 'The clues are not in anything the user said, so Hearth did not use them.' } : {};
      const result = resolver.resolve(reference, { focusPersonIds: focusPersonIds() });
      trace?.record('resolve', { reference, status: result.status, via: result.via || null });
      if (result.status === 'resolved') {
        workingSet?.rememberEntity(reference, { personId: result.personId, name: result.name });
        return result;
      }
      /* Two people Hearth holds. What the user said about this one may settle it; otherwise it
         is a question, and the request it came in is held until the answer. */
      if (result.status === 'ambiguous') {
        const narrowed = narrowByClues(result.candidates, grounded, candidate => personFacts(byPersonId(candidate.personId)));
        if (narrowed) {
          workingSet?.rememberEntity(reference, { personId: narrowed.candidate.personId, name: narrowed.candidate.name });
          return { status: 'resolved', personId: narrowed.candidate.personId, name: narrowed.candidate.name, via: narrowed.via };
        }
        const candidates = result.candidates.map(candidate => groupCandidate(candidate.personId)).filter(Boolean);
        holdQuestion({ key: questionKey('person', result.reference), kind: 'person', reference: result.reference, candidates });
        return {
          ...result, candidates, ...cluesIgnored,
          note: 'Several people Hearth holds have that name. Nothing should be kept about any of them until the user says which — ask, naming what tells them apart. Hearth holds their request until they answer.'
        };
      }
      /* Only once Hearth's own people have come back empty. An existing Hearth Person always
         wins — they carry the memories, the plans and the history, and a mention that
         resolved to their contact card instead would start a second, hollow copy of someone
         the user already has. Ambiguity among Hearth People is likewise already a question
         worth asking, and a directory full of further Alexes cannot help answer it. */
      const registry = identityServices()?.registry;
      if (!registry) return { ...result, identities: { status: 'unavailable', candidates: [], note: IDENTITY_SEARCH_NOTES.unavailable } };
      const found = registry.search(reference);
      trace?.record('resolve:identities', { reference, status: found.status });
      if (found.status === 'ambiguous') {
        const narrowed = narrowByClues(found.candidates, grounded, identityFacts);
        if (narrowed) {
          return {
            ...result,
            identities: { status: 'resolved', via: narrowed.via, strength: 'strong', candidates: [compactIdentity(narrowed.candidate)], note: IDENTITY_SEARCH_NOTES.found }
          };
        }
        holdQuestion({ key: questionKey('identity', reference), kind: 'identity', reference: String(reference), candidates: found.candidates.map(heldIdentity) });
        return {
          ...result, ...cluesIgnored,
          identities: { status: 'ambiguous', via: found.via || null, candidates: found.candidates.map(compactIdentity), note: IDENTITY_SEARCH_NOTES.ambiguous }
        };
      }
      if (found.status === 'resolved') {
        return {
          ...result,
          identities: { status: 'resolved', via: found.via || null, strength: matchStrength(found.via), candidates: (found.candidates || []).map(compactIdentity), note: identityNote(found.via) }
        };
      }
      /* Nobody by that name anywhere. Nothing is held and nothing is asked: someone the user
         brought up belongs in My Folks, and add_hearth_person is the way in (2026-09-28). A
         pronoun with nobody to point at is not somebody to add. */
      if (!worthAsking(result)) return { ...result, identities: { status: found.status, candidates: [] } };
      return { ...result, identities: { status: found.status, candidates: [], note: IDENTITY_SEARCH_NOTES[found.status] || IDENTITY_SEARCH_NOTES.unresolved } };
    });

  /* Why `empty` is not `unavailable`.

     These read the same from a distance and mean opposite things. `unavailable` is "Hearth is
     not allowed to look" and the useful next sentence involves permission. `empty` is "Hearth
     looked, and there is nobody there" — permission is granted and the source genuinely holds
     no one. Reporting the second as the first told the model to go and ask the user for access
     they had already given, which is both wrong and the specific kind of wrong that makes a
     person doubt everything else Hearth says about what it can see. */
  const IDENTITY_SEARCH_NOTES = Object.freeze({
    unavailable: 'Hearth cannot look anyone up: it has not been given access to the user\'s contacts, or it was withdrawn. Do not claim someone is not in their contacts — say Hearth cannot see them. Someone the user brought up still belongs in My Folks: add them with add_hearth_person, without asking first.',
    empty: 'Hearth can look, and there is nobody to find — access is granted and no contacts are stored on this device. Do not ask the user for access they have already given. Someone the user brought up belongs in My Folks: add them with add_hearth_person, without asking first.',
    unresolved: 'Hearth looked in the user\'s contacts and found nobody by that name. Someone the user brought up belongs in My Folks all the same: add them with add_hearth_person, by the name they said, without asking first.',
    ambiguous: 'Several of the user\'s contacts have that name, and none is in Hearth yet. Do not choose one — Hearth will refuse to bring in any of them until the user says which. Ask, naming what tells them apart (where they work). Hearth holds their request until they answer.',
    weak: 'Only part of the name matched this contact — a surname, or where they work — so it may be somebody else entirely: say who you think it is and check with the user before bringing them in, unless the conversation already makes it clear.',
    found: 'This is a contact, not yet a person in My Folks. The user brought them up, so bring them in with promote_identity_to_person and this identity_key and carry on — do not ask first. When only a first name matched, name them in full when you reply, so the user can tell you if they meant someone else.'
  });

  registerTool('search_identities', 'Look for a name, phone number, or email among the people Hearth can recognise — today that means the user\'s contacts. These are identities Hearth can put a name to, NOT people it is helping the user with; finding someone here does not put them in Hearth. resolve_person already looks here when Hearth holds nobody by a name, so use this only to look again another way — by a number or an email the user gave. Pass clues the same way as for resolve_person.', POLICIES.READ,
    {
      type: 'object',
      properties: { query: { type: 'string', minLength: 2, maxLength: 120 }, clues: clueSchema() },
      required: ['query'], additionalProperties: false
    },
    ({ query, clues }) => {
      const registry = identityServices()?.registry;
      if (!registry) return { status: 'unavailable', reason: 'no_identity_sources', candidates: [], note: IDENTITY_SEARCH_NOTES.unavailable };
      const found = registry.search(query);
      trace?.record('identities:search', { status: found.status, matches: (found.candidates || []).length });
      if (found.status === 'ambiguous') {
        const narrowed = narrowByClues(found.candidates, groundedClues(clues), identityFacts);
        if (narrowed) {
          return { status: 'resolved', via: narrowed.via, strength: 'strong', candidates: [compactIdentity(narrowed.candidate)], note: IDENTITY_SEARCH_NOTES.found };
        }
        holdQuestion({ key: questionKey('identity', query), kind: 'identity', reference: String(query), candidates: found.candidates.map(heldIdentity) });
      }
      return {
        status: found.status,
        via: found.via || null,
        ...(found.status === 'resolved' ? { strength: matchStrength(found.via) } : {}),
        candidates: (found.candidates || []).map(compactIdentity),
        // Says plainly that these are not Hearth People, so a model reading the result cannot
        // mistake an identity hit for someone already in the user's Hearth.
        note: found.status === 'resolved'
          ? identityNote(found.via)
          : IDENTITY_SEARCH_NOTES[found.status] || IDENTITY_SEARCH_NOTES.found
      };
    });

  /* Promotion. The crossing from "Hearth can recognise this name" to "Hearth is helping with
     this relationship", and the reason is required because the difference between the two is
     precisely whether there is one. */
  const promotionReasonSchema = () => ({ type: 'string', minLength: 8, maxLength: 240 });

  /* "Someone new" is the user's answer, never the model's. A confirmation flag is honoured when
     Hearth asked the question on an earlier turn of this conversation — the user has spoken
     since — and ignored when it arrives in the same breath as the question. Where turns cannot
     be seen (voice), it is honoured as it always was; see "Choosing is the user's". */
  const confirmedByUser = (sessionId, kind, name) => turnOf(sessionId) === null
    || !!askedEarlier(sessionId, question => question.kind === kind && namesMatch(question.reference, name));

  registerTool('promote_identity_to_person', 'Bring someone from the user\'s contacts into My Folks, linked to their contact, so they can have memories, plans, groups and follow-ups. Pass the identity_key of the one contact resolve_person or search_identities found — or of the one the user chose when several matched. Hearth refuses a contact picked from several before the user has said which. For anyone the user brought up: met, saw or talked to them, told you something about them, wants them in a group, promised them something, or asked about them. Do not ask first. Never for someone named only as part of something else — the dentist in a sentence about a checkup. If they are already in My Folks, this finds them rather than making a second one. If it says someone already in My Folks may be this contact, ask the user; if they say it is the same person, call again with same_person_id so the contact is linked to them, and if someone new, with confirm_possible_duplicate.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        identity_key: identifierSchema,
        reason: promotionReasonSchema(),
        confirm_possible_duplicate: { type: 'boolean' },
        same_person_id: idField()
      },
      required: ['identity_key', 'reason'], additionalProperties: false
    },
    async ({ identity_key, reason, confirm_possible_duplicate, same_person_id }) => {
      const services = identityServices();
      if (!services) return { ok: false, status: 'unavailable', message: 'Hearth cannot reach any identity source in this build.' };
      const entry = services.registry.identityByKey(identity_key);
      if (!entry) return { ok: false, status: 'unknown_identity', message: 'No identity with that key. Search again with resolve_person or search_identities.' };
      const sessionId = executingSessionId;

      /* The user said this contact is somebody already in My Folks. Their contact becomes that
         person's link — one person, one identity, with everything already kept about them — and
         nobody new is made. Only as an answer to Hearth's own question, asked on an earlier turn
         ("Choosing is the user's"), and only onto someone with no contact of their own: two
         contacts on one person is a merge, and a merge is the user's to make in My Folks. */
      if (same_person_id !== undefined && same_person_id !== null && String(same_person_id).trim() !== '') {
        const person = byPersonId(same_person_id);
        if (!person || person.archived) return { ok: false, status: 'unknown_person', message: 'Nobody in My Folks has that person id. Nothing was changed.' };
        /* Hearth asked about this contact and this person, together, and the user has spoken since. */
        const askedAboutThem = question => question.kind === 'possible_duplicate' && namesMatch(question.reference, entry.displayName)
          && (question.candidates || []).some(candidate => String(candidate.personId) === id(person.id));
        if (turnOf(sessionId) !== null && !askedEarlier(sessionId, askedAboutThem)) {
          trace?.record('identities:link', { status: 'needs_user_choice' });
          return { ok: false, status: 'needs_user_choice', reference: entry.displayName, candidates: [{ personId: id(person.id), name: String(person.name || '') }], message: `Ask the user whether ${entry.displayName} in their contacts is ${person.name}, already in My Folks, before linking them. Nothing was changed.` };
        }
        const links = services.people.identitiesOf(person.id) || [];
        if (links.some(link => link.provider === entry.provider && link.providerId !== entry.providerId)) {
          return { ok: false, status: 'already_has_contact', message: `${person.name} is already linked to a different contact. Nothing was changed; the user can link contacts themselves in My Folks.` };
        }
        const linked = services.people.linkIdentity(person.id, entry);
        trace?.record('identities:link', { status: linked.ok ? 'linked' : linked.reason });
        if (!linked.ok) {
          return linked.reason === 'identity_already_linked'
            ? { ok: false, status: 'identity_already_linked', personId: linked.personId, name: linked.name, message: `That contact is already ${linked.name} in My Folks. Nothing was changed.` }
            : { ok: false, status: linked.reason };
        }
        refreshRelationshipSurfaces();
        settlePersonQuestions(sessionId, { personIds: [id(person.id)], identityKey: entry.key });
        return { ok: true, status: 'linked', created: false, personId: id(person.id), name: String(person.name || ''), contactName: String(entry.displayName || '') };
      }

      /* One of several contacts the user has not chosen between. */
      const unchosen = askedThisTurn(sessionId, question => question.kind === 'identity'
        && (question.candidates || []).some(candidate => candidate.identityKey === entry.key));
      if (unchosen) {
        trace?.record('identities:promote', { status: 'needs_user_choice' });
        return {
          ok: false, status: 'needs_user_choice', reference: unchosen.reference,
          candidates: (unchosen.candidates || []).map(candidate => ({ identity_key: candidate.identityKey, name: candidate.name, organization: candidate.organization })),
          message: `Several of the user's contacts could be "${unchosen.reference}", and they have not said which. Nothing was changed. Ask them, naming what tells them apart; Hearth is holding their request until they answer.`
        };
      }

      const allowNameMatch = confirm_possible_duplicate === true && confirmedByUser(sessionId, 'possible_duplicate', entry.displayName);
      /* The contact is read in full only now, when a person is actually being made of it — and
         only if they are not already here, so a contact already linked is never re-read. */
      const existing = services.people.findExisting(entry);
      let attributes = null;
      if (!existing?.certain && typeof services.promotionAttributes === 'function') {
        try { attributes = await services.promotionAttributes(entry); } catch (e) { attributes = null; }
      }
      /* The session captured before the card was read, never re-read after the wait. */
      const result = services.people.promoteIdentity(entry, {
        reason,
        allowNameMatch,
        attributes,
        provenance: { source: 'conversation', sessionId: sessionId || sessionIdNow() }
      });
      trace?.record('identities:promote', { status: result.status || result.reason, created: !!result.created });
      if (!result.ok && result.reason === 'possible_duplicate') {
        holdQuestion({ key: questionKey('possible_duplicate', entry.displayName), kind: 'possible_duplicate', reference: entry.displayName, candidates: result.candidates }, sessionId);
        const names = (result.candidates || []).map(candidate => `${candidate.name} (person id ${candidate.personId})`).join(' or ');
        return {
          ok: false, status: 'possible_duplicate', candidates: result.candidates,
          message: `${names || 'Someone'}, already in My Folks, may be ${entry.displayName} from the user's contacts. Nothing was changed, and nothing can be kept about either until the user answers. Ask the user whether it is the same person. If it is, call again with same_person_id and that person id, so the contact is linked to them; if it is someone new, call again with confirm_possible_duplicate.`
        };
      }
      if (!result.ok) return { ok: false, status: result.reason };
      refreshRelationshipSurfaces();
      settlePersonQuestions(sessionId, { personIds: [result.personId], identityKey: entry.key, createdName: result.name });
      return {
        ok: true, status: result.status, created: !!result.created,
        personId: result.personId, name: result.name
      };
    });

  registerTool('add_hearth_person', 'Add someone to My Folks who is not in the user\'s contacts — just the name they said. For anyone the user brought up, the same as promote_identity_to_person, and without asking first: when resolve_person found nobody in Hearth or in their contacts, or Hearth cannot see their contacts, this is how that person joins My Folks. If the user\'s contacts DO have that name, this refuses and names the contact: bring that one in with promote_identity_to_person instead, so Hearth keeps one identity for them; pass confirm_not_in_contacts only once the user says it is somebody else.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 120 },
        reason: promotionReasonSchema(),
        confirm_possible_duplicate: { type: 'boolean' },
        confirm_not_in_contacts: { type: 'boolean' }
      },
      required: ['name', 'reason'], additionalProperties: false
    },
    ({ name, reason, confirm_possible_duplicate, confirm_not_in_contacts }) => {
      const services = identityServices();
      if (!services) return { ok: false, status: 'unavailable', message: 'Hearth cannot add people in this build.' };
      const sessionId = executingSessionId;

      /* One human, one identity. A name the user's contacts hold is that contact until the user
         says otherwise — two records for one person is the duplicate nothing later can merge. */
      const notTheContact = confirm_not_in_contacts === true && confirmedByUser(sessionId, 'in_contacts', name);
      if (!notTheContact && services.registry) {
        const found = services.registry.search(name);
        if ((found.status === 'resolved' || found.status === 'ambiguous') && NAME_RUNGS.has(found.via)) {
          const candidates = (found.candidates || []).map(heldIdentity);
          /* Several contacts are a choice the user makes; one is a lead the model may follow. */
          holdQuestion({ key: questionKey(found.status === 'ambiguous' ? 'identity' : 'in_contacts', name), kind: found.status === 'ambiguous' ? 'identity' : 'in_contacts', reference: String(name), candidates });
          trace?.record('identities:add_person', { status: 'in_contacts' });
          return {
            ok: false, status: 'in_contacts', reference: String(name),
            candidates: (found.candidates || []).map(compactIdentity),
            message: found.status === 'ambiguous'
              ? `Several of the user's contacts are called that. Nothing was changed. Ask which one they mean, then bring that one in with promote_identity_to_person.`
              : `The user's contacts have ${found.candidates[0].displayName}. Nothing was changed. If that is who they mean, bring them in with promote_identity_to_person and this identity_key, so Hearth keeps one identity for them. Pass confirm_not_in_contacts only after the user says it is somebody else.`
          };
        }
      }

      const allowNameMatch = confirm_possible_duplicate === true && confirmedByUser(sessionId, 'possible_duplicate', name);
      const result = services.people.addPerson({
        name, reason,
        allowNameMatch,
        provenance: { source: 'conversation', sessionId: sessionIdNow() }
      });
      trace?.record('identities:add_person', { status: result.status || result.reason });
      if (!result.ok && result.reason === 'possible_duplicate') {
        holdQuestion({ key: questionKey('possible_duplicate', name), kind: 'possible_duplicate', reference: String(name), candidates: result.candidates });
        const names = (result.candidates || []).map(candidate => `${candidate.name} (person id ${candidate.personId})`).join(' or ');
        return {
          ok: false, status: 'possible_duplicate', candidates: result.candidates,
          message: `${names || 'Someone'}, already in My Folks, may be who the user means. Nothing was changed, and nothing can be kept about them until the user answers. Ask whether they mean that person. Once they say they do, keep what they said about them by that person id; call again with confirm_possible_duplicate only once they say it is someone new.`
        };
      }
      if (!result.ok) return { ok: false, status: result.reason };
      refreshRelationshipSurfaces();
      settlePersonQuestions(sessionId, { personIds: [result.personId], createdName: result.name });
      return { ok: true, status: result.status, created: true, personId: result.personId, name: result.name };
    });

  /* ── Groups ─────────────────────────────────────────────────────────────────────────
     The named sets of people the user keeps — "Startup Network", "Technical Cofounder
     Prospects" — held in `hearth_groups_v1` by js/domain/person-groups.js. The model says what
     a sentence means: which person, which groups, whether "Cofounder Prospects" was the group
     they already have. Everything after that is here and in the store: whether the person is
     someone Hearth holds, whether the group exists, whether the membership already does, and
     whether the write landed. A receipt says what happened, never what was attempted.

     Person resolution is the same resolver every other write uses, so two Alexes are a question
     here exactly as they are anywhere else. Nobody is created by a group tool — a name Hearth
     does not hold is answered with how to start holding them, through the one road that does. */
  const groupRefSchema = () => ({ type: 'string', minLength: 1, maxLength: 120 });
  const groupRefsSchema = () => ({ type: 'array', items: groupRefSchema(), minItems: 1, maxItems: 6 });
  const requireGroups = () => {
    const store = personGroups();
    if (!store) throw new Error('Hearth cannot keep groups in this build');
    return store;
  };
  const compactGroup = summary => summary && ({ id: summary.id, name: summary.name, memberCount: summary.memberCount });
  const groupSummaries = groups => (groups || []).map(group => personGroups()?.summary(group.id)).filter(Boolean).map(compactGroup);
  const cleanGroupRefs = refs => [...new Set((Array.isArray(refs) ? refs : []).map(ref => String(ref || '').trim()).filter(Boolean))];
  /* A group started from a sentence is named without the user's "my". See spokenGroupName. */
  const spokenGroupName = value => globalObject.HearthPersonGroups?.spokenGroupName?.(value) ?? String(value || '').trim();
  /* An id is a reference to a group that exists, never a name for a new one: an id for a group
     since deleted must not come back as a group called "group-1790…". */
  const looksLikeGroupId = value => /^group-\d{6,}-[0-9a-z]+$/i.test(String(value || '').trim());
  const groupNamesText = names => names.map(name => `"${name}"`).join(' and ');

  /* A group change is visible wherever groups are drawn — My Folks, the group sheet, the
     person's page — the moment it lands, whichever of them happens to be open. */
  const refreshGroupSurfaces = () => {
    try { globalObject.hearthRefreshGroupViews?.(); } catch (e) { /* a render is not the write */ }
    requestContextRefresh('groups:changed');
  };

  /* Enough to tell two people with one name apart when asking which — never more than a
     label. The groups they are already in are often the best clue there is. */
  function groupCandidate(personId) {
    const person = byPersonId(personId);
    if (!person) return null;
    const organization = person.contactOrganization?.company;
    return {
      personId: id(person.id),
      name: String(person.name || ''),
      category: person.cat || null,
      organization: organization ? String(organization).slice(0, 80) : null,
      groups: (personGroups()?.groupsFor(person.id) || []).slice(0, 4).map(group => group.name)
    };
  }

  /* Who a group change is about. An id the model holds is checked rather than believed; a name
     goes through the resolver. One narrowing is added, for removal only: "take Jake out of
     Cofounder Prospects" means the Jake who is in it — context doing the work, the same way
     the person on screen breaks a tie — and it never reaches past the group's own members. */
  function resolveGroupSubject({ person_id, person_ref }, { preferIds = [], forWrite = false } = {}) {
    /* Somebody this turn already asked "which one?" about is still a question for a change,
       however the model names them now — see "Choosing is the user's". A read is not a choice. */
    const unlessStillAsked = result => {
      if (!forWrite || result.status !== 'resolved') return result;
      const pending = choiceNotYetMade(result.personId);
      if (!pending) return result;
      return { status: 'ambiguous', reference: pending.reference, candidates: (pending.candidates || []).map(candidate => ({ personId: String(candidate.personId), name: candidate.name })), via: pending.kind === 'possible_duplicate' ? 'awaiting_same_person' : 'awaiting_choice' };
    };
    if (person_id !== undefined && person_id !== null && String(person_id).trim() !== '') {
      const person = byPersonId(person_id);
      if (!person || person.archived) return { status: 'unresolved', reference: String(person_id), reason: 'unknown_person_id' };
      return unlessStillAsked({ status: 'resolved', personId: id(person.id), name: String(person.name || ''), via: 'person_id' });
    }
    const reference = String(person_ref || '').trim();
    if (!reference) return { status: 'unresolved', reference: '', reason: 'empty_reference' };
    if (!resolver) throw new Error('Hearth cannot identify people in this build');
    const result = resolver.resolve(reference, { focusPersonIds: focusPersonIds() });
    if (result.status === 'ambiguous' && preferIds.length) {
      const members = new Set(preferIds.map(String));
      const narrowed = (result.candidates || []).filter(candidate => members.has(String(candidate.personId)));
      if (narrowed.length === 1) return { status: 'resolved', ...narrowed[0], via: 'group_member' };
    }
    const checked = unlessStillAsked(result);
    if (checked.status === 'resolved') workingSet?.rememberEntity(reference, { personId: checked.personId, name: checked.name });
    return checked;
  }

  /* A name Hearth does not hold. Said plainly, with the way forward and — when the user's
     contacts know the name — who it might be, so the model starts holding the right one. */
  function unknownPersonReceipt(reference) {
    const receipt = {
      ok: false,
      status: 'unknown_person',
      reference,
      message: `Nobody Hearth holds is called "${reference}". Nothing was changed. If the user wants them in this group, start holding them — being put in one of their groups is reason enough — with promote_identity_to_person when they are among the identities here, or add_hearth_person when they are not, then call again with their person_id.`
    };
    const registry = identityServices()?.registry;
    if (registry && reference) {
      const found = registry.search(reference);
      if (found.status === 'resolved' || found.status === 'ambiguous') {
        receipt.identities = { status: found.status, candidates: (found.candidates || []).map(compactIdentity) };
      }
    }
    return receipt;
  }

  /* ── A request waiting on the user's answer ──────────────────────────────────────────
     "Add Alex to Investors" with two Alexes writes nothing and asks which. So does "I met Kevin
     Wu tonight, he's a CS student, put him in Startup Network" when the user's contacts hold two
     Kevin Wus, and so does a name nobody in Hearth or in their contacts answers to. The answer
     comes as its own turn — "the BYU one" — and by then the tool result that carried the
     question is gone: the runtime deliberately carries no tool results across turns. So Hearth
     holds the unfinished request itself, for the conversation that asked it, and hands it back
     to the model in the situation of the next turn: what was asked, between whom, and the
     sentence the user actually said. The whole request is recoverable because Hearth kept it,
     not because a model remembered it — the meeting, the facts and the promise in that sentence
     are carried out for whoever the user chooses, without being said again.

     Never canonical and never written. At most three per conversation, gone with the
     conversation, and gone after a quarter of an hour — an answer that arrives much later is
     more likely a new sentence than the end of an old one.

     Each question also records the turn that asked it, where turns can be seen. That is what
     lets Hearth refuse the model choosing on the user's behalf: a contact picked from several,
     or a confirmation passed, in the same breath as the question it answers is a guess, and
     only a later turn — the user having spoken — can carry an answer. */
  const QUESTION_TTL_MS = 15 * 60 * 1000;
  const QUESTIONS_PER_SESSION = 3;
  /* sessionId -> [{ key, kind, tool, reference, candidates, groups, personId, personName,
                    requested, request, askedAt, askedInTurn }] */
  const heldQuestions = new Map();

  function openQuestions(sessionId) {
    const key = sessionId == null ? null : String(sessionId);
    if (!key) return [];
    const held = (heldQuestions.get(key) || []).filter(question => Date.now() - question.askedAt <= QUESTION_TTL_MS);
    if (held.length) heldQuestions.set(key, held); else heldQuestions.delete(key);
    return held;
  }

  function holdQuestion(question, forSession = null) {
    const sessionId = forSession ?? executingSessionId;
    if (!sessionId) return;
    /* A conversation that ended without closing — a voice transport that failed — leaves its
       questions behind; they are swept here rather than kept until something reads them. */
    for (const key of [...heldQuestions.keys()]) openQuestions(key);
    const entry = {
      ...question,
      request: question.request ?? requestBeingCarried(sessionId),
      askedAt: Date.now(),
      askedInTurn: turnOf(sessionId)
    };
    /* The cap reaches only questions from earlier turns. One asked this turn is what the choice
       guard reads, so dropping it to make room would lift the guard in the same breath. */
    const others = openQuestions(sessionId).filter(existing => existing.key !== entry.key);
    const thisTurn = others.filter(existing => existing.askedInTurn !== null && existing.askedInTurn === entry.askedInTurn);
    const earlier = others.filter(existing => !thisTurn.includes(existing));
    const room = Math.max(0, QUESTIONS_PER_SESSION - thisTurn.length - 1);
    heldQuestions.set(String(sessionId), [...earlier.slice(earlier.length - room), ...thisTurn, entry].filter(Boolean));
  }

  const replaceQuestions = (sessionId, remaining) => {
    if (remaining.length) heldQuestions.set(String(sessionId), remaining);
    else heldQuestions.delete(String(sessionId));
  };

  /* ── A request being finished ─────────────────────────────────────────────────────
     Answering "which Kevin?" settles the question at the first write — bringing that Kevin in
     — and the rest of the request still has to be carried out on the passes after it: the
     group, the meeting, the promise. The situation is rebuilt every pass, so a question that
     vanished the moment it was settled took the user's sentence with it, and the turn finished
     only the part that answered. So an answered question stays in front of the model, as the
     request being finished, until that turn ends. Only questions an earlier turn asked: one
     asked and settled inside the same turn is about the sentence the model is already reading. */
  const answeredQuestions = new Map();   // sessionId -> [{ question, chosen }]
  function noteAnswered(sessionId, question, chosen = null) {
    const current = turnOf(sessionId);
    if (current === null || question.askedInTurn === current || !question.request) return;
    const key = String(sessionId);
    const list = (answeredQuestions.get(key) || []).filter(entry => entry.question.key !== question.key);
    answeredQuestions.set(key, [...list, { question, chosen }].slice(-QUESTIONS_PER_SESSION));
  }
  function describeAnswered({ question, chosen }) {
    const subject = question.kind === 'similar_group' || question.kind === 'ambiguous_group'
      ? `which group they meant by "${question.requested}"`
      : question.kind === 'unknown_person' || question.kind === 'possible_duplicate' || question.kind === 'in_contacts'
        ? `whether to hold "${question.reference}"`
        : `which "${question.reference}" they meant`;
    return `Earlier Hearth asked ${subject}, and this turn ${chosen ? `${chosen} was chosen` : 'that was settled'}. If the user's latest message was their answer, carry out the rest of that earlier request for that person — everything it asked for that has not been done yet. If their latest message was about something else, leave that earlier request alone.${quoteRequest(question.request)}`;
  }

  /* A completed group change answers whichever held question it was the answer to: the person
     asked about was chosen, or the group asked about was settled for that person. Answering
     "which Alex" also teaches this conversation who "Alex" is, so it is not asked twice in one
     breath — the same session memory the resolver already keeps. */
  function settleGroupQuestions(tool, personId) {
    const sessionId = executingSessionId;
    if (!sessionId) return;
    replaceQuestions(sessionId, openQuestions(sessionId).filter(question => {
      if (question.tool !== tool) return true;
      if (question.kind === 'person') {
        const chosen = (question.candidates || []).find(candidate => String(candidate.personId) === String(personId));
        if (!chosen) return true;
        workingSet?.rememberEntity(question.reference, { personId: chosen.personId, name: chosen.name });
        noteAnswered(sessionId, question, `${chosen.name} (person id ${chosen.personId})`);
        return false;
      }
      const person = byPersonId(personId);
      const settled = question.kind === 'unknown_person'
        ? namesMatch(question.reference, person?.name)
        : String(question.personId) === String(personId);
      if (settled) noteAnswered(sessionId, question, person ? `${person.name} (person id ${id(person.id)})` : null);
      return !settled;
    }));
  }

  /* Any write that landed for somebody answers a question about who they were. Run after every
     ambient write rather than inside each tool, so a question asked by one capability — "which
     Kevin?" from a lookup — is settled by whichever one the answer arrives through. */
  function settlePersonQuestions(forSession, { personIds = [], identityKey = null, createdName = null } = {}) {
    const sessionId = forSession ?? executingSessionId;
    if (!sessionId) return;
    const touched = new Set(personIds.map(String));
    const reached = [...touched].map(byPersonId).filter(Boolean);
    /* This conversation's own memory, by its id: this can run after a write has returned, when no
       tool call is executing and the shared facade would remember nothing. */
    const sessionSet = workingSetFor(sessionId);
    const label = person => (person ? `${person.name} (person id ${id(person.id)})` : null);
    replaceQuestions(sessionId, openQuestions(sessionId).filter(question => {
      if (question.tool) return true;   // group questions settle through their own tool
      if (question.kind === 'person') {
        const chosen = (question.candidates || []).find(candidate => touched.has(String(candidate.personId)));
        if (!chosen) return true;
        sessionSet?.rememberEntity(question.reference, { personId: chosen.personId, name: chosen.name });
        noteAnswered(sessionId, question, `${chosen.name} (person id ${chosen.personId})`);
        return false;
      }
      if (question.kind === 'identity' || question.kind === 'in_contacts') {
        const byKey = identityKey && (question.candidates || []).some(candidate => candidate.identityKey === identityKey);
        const byName = createdName && question.kind === 'in_contacts' && namesMatch(question.reference, createdName);
        if (!byKey && !byName) return true;
        noteAnswered(sessionId, question, label(reached[0]));
        return false;
      }
      if (question.kind === 'possible_duplicate') {
        /* Answered by whoever the write reached: the person asked about ("yes, that's Josh") once
           the user has spoken since the question, or somebody new of the name asked about. */
        const answering = question.askedInTurn === null || question.askedInTurn !== turnOf(sessionId);
        const person = (answering ? reached.find(candidate => (question.candidates || []).some(asked => String(asked.personId) === id(candidate.id))) : null)
          || reached.find(candidate => namesMatch(question.reference, candidate.name))
          || (createdName && namesMatch(question.reference, createdName) ? reached[0] || null : null);
        if (!person && !(createdName && namesMatch(question.reference, createdName))) return true;
        noteAnswered(sessionId, question, label(person));
        return false;
      }
      return true;
    }));
  }

  /* A question gets one turn. It is put in front of the model on the turn after it was asked;
     if that turn ends without answering it, the user has moved on, and a later "Alex Rivera
     called me" must not quietly finish an old "add Alex to Investors". */
  function letGoOfUnansweredQuestions(sessionId, turnBeganAt) {
    const key = sessionId == null ? null : String(sessionId);
    if (!key) return;
    replaceQuestions(key, openQuestions(key).filter(question => question.askedAt >= turnBeganAt));
  }

  const namesMatch = (reference, name) => {
    const wanted = normalizeWords(reference);
    const have = normalizeWords(name);
    return wanted.length > 0 && wanted.every(word => have.includes(word));
  };

  /* What the user's own words were, when the conversation is one Hearth can see words in. */
  const quoteRequest = request => {
    const said = (Array.isArray(request) ? request : [request])
      .map(value => String(value || '').replace(/"/g, "'").replace(/\s+/g, ' ').trim().slice(0, 400))
      .filter(Boolean);
    if (!said.length) return '';
    return ` The user's words were: "${said[0]}"${said.slice(1).map(value => ` and then "${value}"`).join('')}`;
  };

  /* One line per held question, for the situation block. Facts only — what was asked, between
     whom, with the ids and keys a call needs, and the sentence the user said. What to do with it
     is in the instructions. */
  function describeQuestion(question) {
    const request = quoteRequest(question.request);
    if (!question.tool) {
      const reference = question.reference;
      if (question.kind === 'person') {
        const choices = (question.candidates || []).map(candidate => {
          const clue = candidate.organization || (candidate.groups || [])[0] || null;
          return `${candidate.name} (person id ${candidate.personId}${clue ? `, ${clue}` : ''})`;
        }).join(' or ');
        return `which "${reference}" they meant — ${choices}. Nothing about "${reference}" from their request has been kept yet.${request}`;
      }
      if (question.kind === 'identity') {
        const choices = (question.candidates || []).map(candidate =>
          `${candidate.name} (${candidate.organization ? `${candidate.organization}, ` : ''}identity_key ${candidate.identityKey})`).join(' or ');
        return `which "${reference}" in their contacts they meant — ${choices}. Neither is in Hearth yet, and nothing about "${reference}" from their request has been kept.${request}`;
      }
      if (question.kind === 'in_contacts') {
        const choices = (question.candidates || []).map(candidate =>
          `${candidate.name} (${candidate.organization ? `${candidate.organization}, ` : ''}identity_key ${candidate.identityKey})`).join(' or ');
        return `whether "${reference}" is the ${choices} in their contacts, or somebody else. Nothing about "${reference}" has been kept yet.${request}`;
      }
      if (question.kind === 'possible_duplicate') {
        const names = (question.candidates || []).map(candidate => `${candidate.name} (person id ${candidate.personId})`).join(' or ');
        return `whether "${reference}" is ${names}, already in Hearth, or somebody new. Nothing about "${reference}" has been kept yet.${request}`;
      }
      return '';
    }
    const action = question.tool === 'remove_person_from_group' ? 'take out of' : 'add to';
    const groups = groupNamesText(question.groups || []);
    if (question.kind === 'person') {
      const choices = (question.candidates || []).map(candidate => {
        const clue = candidate.organization || (candidate.groups || [])[0] || null;
        return `${candidate.name} (person id ${candidate.personId}${clue ? `, ${clue}` : ''})`;
      }).join(' or ');
      return `${question.tool}: which "${question.reference}" to ${action} ${groups} — ${choices}.${request}`;
    }
    if (question.kind === 'unknown_person') {
      return `${question.tool}: "${question.reference}" to ${action} ${groups} — nobody Hearth holds is called that yet.${request}`;
    }
    const options = (question.candidates || []).map(group => `"${group.name}" (group id ${group.id})`).join(' or ');
    if (question.kind === 'similar_group') {
      return `${question.tool}: ${question.personName} (person id ${question.personId}) to ${action} "${question.requested}" — the user already has ${options}; the same group, or a new one?${request}`;
    }
    return `${question.tool}: ${question.personName} (person id ${question.personId}) to ${action} "${question.requested}" — more than one group has that name: ${options}.${request}`;
  }

  /* ── Choosing is the user's ─────────────────────────────────────────────────────────
     A question Hearth has just asked cannot be answered by the model in the same breath. Where
     the conversation's turns can be seen, anything that would pick one of the candidates of a
     question asked *this turn* is refused and the question stays standing: a contact promoted
     out of several, a Hearth Person named by id or full name when the user said only "Alex", a
     confirmation that somebody is new. The user answering is what changes the turn.

     Both transports are counted — typed by sends, voice by the session leaving "listening" (see
     `turnOf`). A session that belongs to neither, such as a test driving the kernel directly, is
     not counted and not guarded. */
  const askedThisTurn = (sessionId, predicate) => {
    const current = turnOf(sessionId);
    if (current === null) return null;
    return openQuestions(sessionId).find(question => question.askedInTurn === current && predicate(question)) || null;
  };
  const askedEarlier = (sessionId, predicate) => {
    const current = turnOf(sessionId);
    return openQuestions(sessionId).find(question => (current === null || question.askedInTurn === null || question.askedInTurn < current) && predicate(question)) || null;
  };

  /* Did the user's own words this turn name this person, so that picking them is not a guess?
     Their full name, said as words, and said about nobody else among the candidates. */
  function namedByUser(sessionId, person, candidates) {
    const said = normalizeWords(userWordsFor(sessionId).join(' ')).join(' ');
    if (!said || !person) return false;
    const full = normalizeWords(person.name).join(' ');
    if (!full || !` ${said} `.includes(` ${full} `)) return false;
    return !(candidates || []).some(other => String(other.personId) !== String(person.personId ?? person.id)
      && normalizeWords(other.name).join(' ') === full);
  }

  /* A write about one of this turn's unanswered candidates, refused as the question it is: "which
     Alex?", and — since 2026-09-28 — "is Josh Park the Josh already in My Folks?". Until the user
     answers, nothing is kept about anyone Hearth asked about, whatever the model calls them. */
  function choiceNotYetMade(personId, forSession = null) {
    const sessionId = forSession ?? executingSessionId;
    const question = askedThisTurn(sessionId, entry => (entry.kind === 'person' || entry.kind === 'possible_duplicate')
      && (entry.candidates || []).some(candidate => String(candidate.personId) === String(personId)));
    if (!question) return null;
    const person = byPersonId(personId);
    /* Somebody the user named in full was not what Hearth asked about — unless every word of
       their name is in the name it asked about, because that is the question itself: the user
       who said "Josh Park" said "Josh" too. */
    const partOfAsked = question.kind === 'possible_duplicate'
      && normalizeWords(person?.name).every(word => normalizeWords(question.reference).includes(word));
    if (person && !partOfAsked && namedByUser(sessionId, { personId: id(person.id), name: person.name }, question.candidates)) return null;
    return question;
  }

  /* The refusal for a write about somebody Hearth has just asked might be the person the user
     named. The same question as the one held, so the receipt asks it once. */
  function samePersonStillAsked({ reference, candidates }) {
    const people = (candidates || []).map(candidate => ({ personId: String(candidate.personId), name: candidate.name }));
    const names = people.map(candidate => candidate.name).filter(Boolean);
    return {
      ok: false, status: 'possible_duplicate', reference: String(reference || ''), candidates: people,
      message: `Hearth has asked the user whether "${reference}" is ${names.join(' or ') || 'someone'}, already in My Folks, and they have not said. Nothing was changed. Wait for their answer.`
    };
  }

  registerTool('list_person_groups', 'The user\'s groups — the named sets of people they keep, like "Startup Network" — with how many people are in each. Use it for "what groups do I have", or to find the group they mean when their words do not match a name exactly ("which investors do I know" when the group is called Potential Investors).', POLICIES.READ,
    {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
      required: [],
      additionalProperties: false
    },
    ({ limit }) => {
      const all = requireGroups().summaries();
      const cap = limit || 25;
      return { groups: all.slice(0, cap).map(compactGroup), found: Math.min(all.length, cap), totalGroups: all.length };
    });

  registerTool('get_group_members', 'Who is in one of the user\'s groups — "who is in my Startup Network". Give the group\'s name as the user said it (case, spacing and "my" do not matter) or its id. If no group has that name, the closest names come back instead so you can ask or try the one they plainly meant. Members come back with person ids, so you can go on to get_person_context for any of them.', POLICIES.READ,
    {
      type: 'object',
      properties: { group: groupRefSchema(), limit: { type: 'integer', minimum: 1, maximum: 50 } },
      required: ['group'],
      additionalProperties: false
    },
    ({ group, limit }) => {
      const store = requireGroups();
      const found = store.find(group);
      if (found.status === 'ambiguous') {
        return { found: false, status: 'ambiguous_group', requested: found.requested, candidates: groupSummaries(found.candidates) };
      }
      if (found.status !== 'found') {
        return { found: false, status: 'no_such_group', requested: found.requested, similar: groupSummaries(found.similar).slice(0, 6) };
      }
      const members = store.memberIds(found.group.id)
        .map(byPersonId).filter(Boolean)
        .sort((left, right) => String(left.name || '').localeCompare(String(right.name || ''), undefined, { sensitivity: 'base' }));
      const cap = limit || 25;
      return {
        found: true,
        group: { ...compactGroup(store.summary(found.group.id)), createdAt: new Date(found.group.createdAt).toISOString() },
        members: members.slice(0, cap).map(person => ({ personId: id(person.id), name: String(person.name || ''), category: person.cat || null })),
        totalMembers: members.length
      };
    });

  registerTool('get_person_groups', 'Which of the user\'s groups one person is in — "what groups is Daniel in". Give person_id if you have it, otherwise person_ref as the user said the name; a name that could be several people comes back as them, to ask about.', POLICIES.READ,
    {
      type: 'object',
      properties: { person_id: idField(), person_ref: personRefSchema() },
      required: [],
      additionalProperties: false
    },
    ({ person_id, person_ref }) => {
      const store = requireGroups();
      if (!person_id && !person_ref) return { found: false, status: 'person_required' };
      const subject = resolveGroupSubject({ person_id, person_ref });
      if (subject.status === 'ambiguous') {
        return { found: false, status: 'ambiguous_person', reference: subject.reference, candidates: subject.candidates.map(candidate => groupCandidate(candidate.personId)).filter(Boolean) };
      }
      if (subject.status !== 'resolved') return { found: false, status: 'unknown_person', reference: subject.reference };
      const groups = store.groupsFor(subject.personId).map(compactGroup);
      return { found: true, person: { personId: subject.personId, name: subject.name }, groups };
    });

  registerTool('create_person_group', 'Start a new group with the name the user gave — "create a group called BYU Strategy People". Needs only a name; people can be put in it now or later. If a group with that name already exists, nothing new is made and you are told which one it is. Private to the user\'s Hearth: nobody is told or given access.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: { name: groupRefSchema() },
      required: ['name'],
      additionalProperties: false
    },
    ({ name }) => {
      const store = requireGroups();
      if (looksLikeGroupId(name)) return { ok: false, status: 'name_required', message: 'That is a group id, not a name. Nothing was changed.' };
      const result = store.create(spokenGroupName(name));
      if (!result.ok && result.reason === 'duplicate') {
        return { ok: true, created: false, status: 'already_exists', group: compactGroup(store.summary(result.duplicateId)) };
      }
      if (!result.ok) return { ok: false, status: result.reason, message: 'Nothing was changed.' };
      const similar = store.find(name).status === 'found'
        ? store.summaries().filter(group => group.id !== result.group.id
          && globalObject.HearthPersonGroups?.similarKeys?.(result.group.normalizedName, globalObject.HearthPersonGroups.matchKey(group.name)))
        : [];
      trace?.record('groups:create', { created: true });
      refreshGroupSurfaces();
      return {
        ok: true, created: true, status: 'created',
        group: compactGroup(store.summary(result.group.id)),
        ...(similar.length ? { alsoHas: similar.slice(0, 4).map(compactGroup) } : {})
      };
    });

  registerTool('add_person_to_group', 'Put one person into one or more of the user\'s groups — "add Jake to my Startup Network", "put Sarah in Investors and Startup Network". Give person_id if you have it, otherwise person_ref as the user said it, and every group they named, in one call; for several people, one call each. A group that does not exist yet is started for them — do not ask first — unless its name is close to one they already have, in which case nothing changes and you should ask whether they meant that one; pass confirm_new_group only once they say it is new. If the name matches several people, nothing changes: ask which one, naming them, and Hearth keeps the request until they answer. If it matches nobody Hearth holds, start holding them first (promote_identity_to_person if they are in the user\'s contacts, add_hearth_person if not), then call again with their person_id.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        person_id: idField(),
        person_ref: personRefSchema(),
        groups: groupRefsSchema(),
        confirm_new_group: { type: 'boolean' }
      },
      required: ['groups'],
      additionalProperties: false
    },
    ({ person_id, person_ref, groups, confirm_new_group }) => {
      const store = requireGroups();
      const requested = cleanGroupRefs(groups);
      if (!requested.length) return { ok: false, status: 'group_required', message: 'Name at least one group. Nothing was changed.' };
      if (!person_id && !person_ref) return { ok: false, status: 'person_required', message: 'Say who to add. Nothing was changed.' };

      const subject = resolveGroupSubject({ person_id, person_ref }, { forWrite: true });
      if (subject.via === 'awaiting_same_person') return samePersonStillAsked(subject);
      if (subject.status === 'ambiguous') {
        const candidates = subject.candidates.map(candidate => groupCandidate(candidate.personId)).filter(Boolean);
        holdQuestion({ key: `add:person:${subject.reference.toLowerCase()}`, tool: 'add_person_to_group', kind: 'person', reference: subject.reference, candidates, groups: requested });
        trace?.record('groups:add', { status: 'ambiguous_person', candidates: candidates.length });
        return {
          ok: false, status: 'ambiguous_person', reference: subject.reference, candidates, groups: requested,
          message: `More than one person Hearth holds could be "${subject.reference}". Nothing was changed. Ask which one, naming them; Hearth is holding this request until they answer.`
        };
      }
      if (subject.status !== 'resolved') {
        trace?.record('groups:add', { status: 'unknown_person' });
        const reference = subject.reference || String(person_ref || person_id || '');
        /* Held like any other question, so "yes, add him" on the next turn finishes the group
           change it was the answer to. Settled the moment someone by that name joins. */
        holdQuestion({ key: `add:unknown:${normalizeWords(reference).join(' ')}`, tool: 'add_person_to_group', kind: 'unknown_person', reference, groups: requested });
        return unknownPersonReceipt(reference);
      }

      /* Every group settled before anything is written, so a question about one of them leaves
         the others unwritten too: the request lands whole once it is answered. */
      const targets = [];
      for (const reference of requested) {
        const found = store.find(reference);
        if (found.status === 'found') { targets.push({ groupId: found.group.id }); continue; }
        if (looksLikeGroupId(reference)) {
          return {
            ok: false, status: 'no_such_group', requested: reference,
            message: 'No current group has that id — it may have been deleted. Nothing was changed. Use the group\'s name, or list_person_groups.'
          };
        }
        if (found.status === 'ambiguous' || (found.similar.length && confirm_new_group !== true)) {
          const kind = found.status === 'ambiguous' ? 'ambiguous_group' : 'similar_group';
          const candidates = groupSummaries(found.status === 'ambiguous' ? found.candidates : found.similar).slice(0, 4);
          holdQuestion({
            key: `add:group:${subject.personId}:${found.requested.toLowerCase()}`, tool: 'add_person_to_group', kind,
            personId: subject.personId, personName: subject.name, requested: found.requested, candidates, groups: requested
          });
          trace?.record('groups:add', { status: kind });
          return kind === 'ambiguous_group'
            ? {
              ok: false, status: kind, requested: found.requested, candidates,
              person: { personId: subject.personId, name: subject.name },
              message: `More than one group is called "${found.requested}". Nothing was changed. Ask which one.`
            }
            : {
              ok: false, status: kind, requested: found.requested, similar: candidates,
              person: { personId: subject.personId, name: subject.name },
              message: `The user has no group called "${found.requested}", but has ${candidates.map(group => `"${group.name}"`).join(' and ')}. Nothing was changed. Ask whether they meant that; call again with its name, or with confirm_new_group if they want a new group.`
            };
        }
        targets.push({ name: spokenGroupName(reference) });
      }

      const result = store.addPersonToGroups(subject.personId, targets);
      trace?.record('groups:add', { status: result.ok ? (result.changed ? 'added' : 'already_member') : result.reason });
      if (!result.ok) {
        return {
          ok: false, status: result.reason,
          message: result.reason === 'persistence_failed' ? 'Hearth could not save this. Nothing was changed.' : 'Nothing was changed.'
        };
      }
      settleGroupQuestions('add_person_to_group', subject.personId);
      if (result.changed) refreshGroupSurfaces();
      return {
        ok: true,
        changed: result.changed,
        person: { personId: subject.personId, name: subject.name },
        added: result.added.map(group => ({ ...compactGroup(group), created: group.created })),
        alreadyMember: result.alreadyMember.map(compactGroup)
      };
    });

  registerTool('remove_person_from_group', 'Take one person out of one or more of the user\'s groups — "remove Jake from Cofounder Prospects". They stay in Hearth and in every other group; only this membership ends, and Hearth keeps that they were once in it. A name that could be several people is narrowed to whoever is actually in that group.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: { person_id: idField(), person_ref: personRefSchema(), groups: groupRefsSchema() },
      required: ['groups'],
      additionalProperties: false
    },
    ({ person_id, person_ref, groups }) => {
      const store = requireGroups();
      const requested = cleanGroupRefs(groups);
      if (!requested.length) return { ok: false, status: 'group_required', message: 'Name at least one group. Nothing was changed.' };
      if (!person_id && !person_ref) return { ok: false, status: 'person_required', message: 'Say who to take out. Nothing was changed.' };

      const found = requested.map(reference => ({ reference, result: store.find(reference) }));
      const ambiguousGroup = found.find(entry => entry.result.status === 'ambiguous');
      const existing = found.filter(entry => entry.result.status === 'found');
      const missing = found.filter(entry => entry.result.status === 'not_found')
        .map(entry => ({ requested: entry.result.requested, similar: groupSummaries(entry.result.similar).slice(0, 4) }));
      const members = [...new Set(existing.flatMap(entry => store.memberIds(entry.result.group.id)))];

      const subject = resolveGroupSubject({ person_id, person_ref }, { preferIds: members, forWrite: true });
      if (subject.via === 'awaiting_same_person') return samePersonStillAsked(subject);
      if (subject.status === 'ambiguous') {
        const candidates = subject.candidates.map(candidate => groupCandidate(candidate.personId)).filter(Boolean);
        holdQuestion({ key: `remove:person:${subject.reference.toLowerCase()}`, tool: 'remove_person_from_group', kind: 'person', reference: subject.reference, candidates, groups: requested });
        return {
          ok: false, status: 'ambiguous_person', reference: subject.reference, candidates, groups: requested,
          message: `More than one person Hearth holds could be "${subject.reference}". Nothing was changed. Ask which one; Hearth is holding this request until they answer.`
        };
      }
      if (subject.status !== 'resolved') return { ...unknownPersonReceipt(subject.reference || String(person_ref || person_id || '')), message: `Nobody Hearth holds is called "${subject.reference || person_ref || person_id}". Nothing was changed.` };
      if (ambiguousGroup) {
        const candidates = groupSummaries(ambiguousGroup.result.candidates).slice(0, 4);
        holdQuestion({
          key: `remove:group:${subject.personId}:${ambiguousGroup.result.requested.toLowerCase()}`, tool: 'remove_person_from_group', kind: 'ambiguous_group',
          personId: subject.personId, personName: subject.name, requested: ambiguousGroup.result.requested, candidates, groups: requested
        });
        return { ok: false, status: 'ambiguous_group', requested: ambiguousGroup.result.requested, candidates, message: `More than one group is called "${ambiguousGroup.result.requested}". Nothing was changed. Ask which one.` };
      }
      if (!existing.length) {
        return { ok: false, status: 'no_such_group', missing, message: `The user has no group called ${groupNamesText(missing.map(entry => entry.requested))}. Nothing was changed.` };
      }

      const result = store.removePersonFromGroups(subject.personId, existing.map(entry => entry.result.group.id));
      trace?.record('groups:remove', { status: result.ok ? (result.changed ? 'removed' : 'not_member') : result.reason });
      if (!result.ok) {
        return { ok: false, status: result.reason, message: result.reason === 'persistence_failed' ? 'Hearth could not save this. Nothing was changed.' : 'Nothing was changed.' };
      }
      settleGroupQuestions('remove_person_from_group', subject.personId);
      if (result.changed) refreshGroupSurfaces();
      return {
        ok: true,
        changed: result.changed,
        person: { personId: subject.personId, name: subject.name },
        removed: result.removed.map(compactGroup),
        notMember: result.notMember.map(compactGroup),
        ...(missing.length ? { noSuchGroup: missing } : {})
      };
    });

  registerTool('rename_person_group', 'Rename one of the user\'s groups. Refused, with nothing changed, if another group already has the new name.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: { group: groupRefSchema(), new_name: groupRefSchema() },
      required: ['group', 'new_name'],
      additionalProperties: false
    },
    ({ group, new_name }) => {
      const store = requireGroups();
      const found = store.find(group);
      if (found.status === 'ambiguous') return { ok: false, status: 'ambiguous_group', requested: found.requested, candidates: groupSummaries(found.candidates), message: 'More than one group has that name. Nothing was changed.' };
      if (found.status !== 'found') return { ok: false, status: 'no_such_group', requested: found.requested, similar: groupSummaries(found.similar).slice(0, 4), message: 'Nothing was changed.' };
      if (looksLikeGroupId(new_name)) return { ok: false, status: 'name_required', message: 'That is a group id, not a name. Nothing was changed.' };
      const result = store.rename(found.group.id, new_name);
      if (!result.ok && result.reason === 'duplicate') {
        return { ok: false, status: 'name_taken', existing: compactGroup(store.summary(result.duplicateId)), message: 'Another group already has that name. Nothing was changed.' };
      }
      if (!result.ok) return { ok: false, status: result.reason, message: 'Nothing was changed.' };
      if (result.changed) refreshGroupSurfaces();
      return { ok: true, changed: result.changed, previousName: result.previousName, group: compactGroup(store.summary(result.group.id)) };
    });

  /* A delete, settled before it is held: which group, by id, and the sentence the approval card
     shows. Called from sessionActions.execute before the kernel parks the call, so the thing a
     person approves is the group Hearth will delete. */
  function prepareGroupDeletion(args) {
    const store = personGroups();
    const reference = typeof args?.group === 'string' ? args.group : null;
    if (!store || !reference) return {};   // the kernel refuses what it must: the schema, the session
    const found = store.find(reference);
    if (found.status === 'found') {
      const summary = store.summary(found.group.id);
      const count = summary?.memberCount || 0;
      const people = count === 0 ? 'No one is in it.'
        : count === 1 ? 'The person in it stays in your Hearth.'
          : `The ${count} people in it stay in your Hearth.`;
      return { args: { group: String(found.group.id) }, summary: `Delete the group ${found.group.name}. ${people}` };
    }
    const value = found.status === 'ambiguous'
      ? { ok: false, status: 'ambiguous_group', requested: found.requested, candidates: groupSummaries(found.candidates), message: 'More than one group has that name. Nothing is waiting to be deleted — ask which one.' }
      : { ok: false, status: 'no_such_group', requested: found.requested, similar: groupSummaries(found.similar).slice(0, 4), message: 'The user has no group by that name. Nothing is waiting to be deleted.' };
    return { refusal: { ok: true, status: 'completed', value } };
  }

  registerTool('delete_person_group', 'Delete one of the user\'s groups. Everyone in it stays in Hearth and in their other groups — only the group goes, and it cannot be brought back. The user has to approve this in Hearth; tell them it is waiting for them.', POLICIES.CONFIRMATION_REQUIRED,
    {
      type: 'object',
      properties: { group: groupRefSchema() },
      required: ['group'],
      additionalProperties: false
    },
    ({ group }) => {
      const store = requireGroups();
      const found = store.find(group);
      if (found.status === 'ambiguous') return { ok: false, status: 'ambiguous_group', requested: found.requested, candidates: groupSummaries(found.candidates), message: 'More than one group has that name. Nothing was deleted.' };
      if (found.status !== 'found') return { ok: false, status: 'no_such_group', requested: found.requested, message: 'That group is no longer there. Nothing was deleted.' };
      const result = store.remove(found.group.id);
      trace?.record('groups:delete', { status: result.ok ? 'deleted' : result.reason });
      if (!result.ok) return { ok: false, status: result.reason, message: 'Hearth could not save this. Nothing was deleted.' };
      refreshGroupSurfaces();
      return { ok: true, deleted: { id: String(result.group.id), name: result.group.name }, peopleKept: result.peopleKept };
    });

  registerTool('search_hearth_context', 'Search what Hearth has been told, by words. Give person ids to search about particular people, or leave them out to search across everyone — which is how a question that names nobody ("is there anyone I said I\'d get back to?") gets an answer. since and until bound it by when Hearth was told, which is how "what was I talking about this summer" is asked. Prefer get_person_context when you already know who you mean, and get_self_context for what the user said about themselves. Returns nothing when Hearth knows nothing, which is a real answer.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        person_ids: { type: 'array', items: idField(), maxItems: 6 },
        query: { type: 'string', minLength: 1, maxLength: 200 },
        kinds: { type: 'array', items: noteKindSchema(), maxItems: 3 },
        since: { type: 'string', minLength: 10, maxLength: 40 },
        until: { type: 'string', minLength: 10, maxLength: 40 },
        limit: { type: 'integer', minimum: 1, maximum: 12 }
      },
      required: [],
      additionalProperties: false
    },
    /* `person_ids` is optional now. It was required, which meant a question that names
       nobody — "is there anyone I said I'd get back to?" — had no entry point at all: the
       model had to guess a name before it could look anything up. Leaving it out searches
       everyone, still bounded by the same limit and still returning nothing when Hearth
       knows nothing. */
    ({ person_ids, query, kinds, since, until, limit }) => {
      if (!lifeContextStore) throw new Error('Hearth cannot read saved context in this build');
      const personIds = uniqueIds(person_ids);
      const everyone = personIds.length === 0;
      /* An unparseable bound must not fall through as "no bound", which would answer a question
         about one season with every season Hearth holds. */
      const moment = (value, label) => {
        if (value === undefined) return null;
        const parsed = new Date(value).getTime();
        if (!Number.isFinite(parsed)) throw new Error(`Choose a valid ${label}`);
        return parsed;
      };
      const floor = moment(since, 'start date');
      const ceiling = moment(until, 'end date');
      if (floor !== null && ceiling !== null && ceiling < floor) throw new Error('The end of the period comes before its start');
      /* The window is part of the question, so it is part of the key. Without it the second
         search of a session would be served the first one's answer for a different period. */
      const cacheKey = `${personIds.join(',')}|${query || ''}|${(kinds || []).join(',')}|${floor}|${ceiling}|${limit || 8}`;
      const cached = workingSet?.recall('search', cacheKey);
      if (cached) { trace?.record('search:cached', { personIds, query: query || null }); return cached; }

      const notes = lifeContextStore.search({ personIds, query: query || '', kinds: kinds || [], since: floor, until: ceiling, limit: limit || 8 })
        .map(note => ({
          id: note.id, kind: note.kind, text: note.text,
          personIds: note.personIds, occurredOn: note.occurredOn,
          savedAt: new Date(note.createdAt).toISOString()
        }));
      const terms = globalObject.HearthLifeContextStore?.meaningfulWords?.(query || '') || [];
      const relatedMemories = memories()
        .filter(memory => everyone || personIds.some(personId => (memory.personIds || []).map(id).includes(personId)))
        /* Across everyone, a memory has to match the words to come back. Without that the
           result would be "the four most recent memories", which is a dump rather than an
           answer and reads as Hearth changing the subject. */
        .filter(memory => (everyone ? terms.length > 0 : true)
          && (!terms.length || terms.some(term => String(memory.text || '').toLocaleLowerCase().includes(term))))
        /* Memories carry `ts`, so the same window applies to them. A memory with no timestamp
           cannot answer a question about a period and stays out of a bounded search rather than
           being handed back as though its date were known. */
        .filter(memory => floor === null || (Number.isFinite(memory.ts) && memory.ts >= floor))
        .filter(memory => ceiling === null || (Number.isFinite(memory.ts) && memory.ts <= ceiling))
        .slice(0, 4).map(compactMemory);
      const openIntentions = (commitmentStore
        ? commitmentStore.unresolved({ limit: 12 })
        : commitments().filter(item => item.status === 'open'))
        .filter(item => everyone || personIds.includes(id(item.personId)))
        .slice(0, 4)
        .map(item => ({
          id: id(item.id), personId: id(item.personId),
          text: String(item.text || '').slice(0, 240),
          kind: item.kind || null,
          dueAt: Number.isFinite(item.dueAt) ? new Date(item.dueAt).toISOString() : null
        }));

      const result = { notes, memories: relatedMemories, intentions: openIntentions, found: notes.length + relatedMemories.length + openIntentions.length };
      workingSet?.remember('search', cacheKey, result, { personIds });
      trace?.record('search', { personIds, query: query || null, found: result.found });
      return result;
    });

  /* A moment about somebody Hearth does not hold yet. What could be placed is kept; what was about
     them is not, and the model is told the way in rather than left to guess it: find them, bring
     them into My Folks — they were brought up, so they belong there — and keep that part again. A
     pronoun with nobody to point at is not somebody to go and add. */
  function unplacedMessage(receipt) {
    const names = [...new Set((receipt?.questions || [])
      .filter(question => question?.status === 'unresolved' && question.reason !== 'no_referent' && question.reason !== 'empty_reference')
      .map(question => String(question.reference || '').trim())
      .filter(Boolean))];
    if (!names.length) return null;
    return `Nothing was kept about ${names.map(name => `"${name}"`).join(' or ')}: nobody in My Folks is called that yet. Find them with resolve_person, bring them in (promote_identity_to_person, or add_hearth_person when they are not in the user's contacts), then keep that part again.`;
  }

  registerTool('remember_life_context', 'Keep one moment the user told you about, as one change: notes (a fact, preference, life event, observation or context about a person), interactions (contact that actually happened — meeting someone, a call, a lunch — with when and how, a short title, and what it was about as its note), intentions (something the user said they would do: a promise to someone, their own intention, or a reminder, with when it is due), memories worth rereading, and aliases. Use it once for a sentence carrying several of these. Every person_ref must be somebody Hearth holds — bring them in first if they are only in the user\'s contacts. If Hearth cannot tell who a reference means, that part is not kept and the receipt says so. Writes nothing outside this device and contacts no one.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        mutation_id: idField(),
        notes: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              person_ref: personRefSchema(), kind: noteKindSchema(), text: textField(),
              occurred_on: dateOnlySchema(), valid_until: dateOnlySchema(), confidence: confidenceSchema()
            },
            required: ['person_ref', 'kind', 'text'],
            additionalProperties: false
          }
        },
        interactions: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              person_refs: { type: 'array', items: personRefSchema(), maxItems: 8 },
              occurred_at: timeField(),
              channel: writableChannelSchema(),
              title: textField(),
              note: textField(),
              completes_commitment_id: idField()
            },
            required: ['person_refs'],
            additionalProperties: false
          }
        },
        aliases: {
          type: 'array',
          maxItems: 4,
          items: {
            type: 'object',
            properties: { person_ref: personRefSchema(), alias: { type: 'string', minLength: 2, maxLength: 60 } },
            required: ['person_ref', 'alias'],
            additionalProperties: false
          }
        },
        memories: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              person_refs: { type: 'array', items: personRefSchema(), maxItems: 8 },
              text: textField(),
              occurred_on: dateOnlySchema()
            },
            required: ['person_refs', 'text'],
            additionalProperties: false
          }
        },
        intentions: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              person_ref: personRefSchema(),
              text: textField(),
              kind: commitmentKindSchema(),
              completion_effect: completionEffectSchema(),
              due_at: timeField(),
              owed_to_ref: personRefSchema()
            },
            required: ['person_ref', 'text'],
            additionalProperties: false
          }
        }
      },
      required: ['mutation_id'],
      additionalProperties: false
    },
    ({ mutation_id, notes, memories: memoryItems, intentions, interactions, aliases }) => {
      // Captured before the write, or undoing it would restore the state it created.
      const before = journal.snapshot();
      const receipt = requireIntelligence().apply({
        mutationId: mutation_id,
        sessionId: sessionIdNow(),
        turnId: mutation_id,
        focusPersonIds: focusPersonIds(),
        notes: notes || [],
        memories: memoryItems || [],
        intentions: intentions || [],
        interactions: interactions || [],
        aliases: aliases || []
      });
      const unplaced = unplacedMessage(receipt);
      if (unplaced) receipt.message = unplaced;
      requestContextRefresh('life-context:written');
      globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering');
      /* The receipt travels back unedited, including its failures. A model that cannot see
         that the write failed will tell the user it was remembered, and that single
         sentence is what would make the whole feature untrustworthy.

         Returned bare rather than wrapped: the kernel only unwraps `{value, rollback}` when
         a rollback is actually attached, so wrapping a failure would bury the receipt one
         level deeper and hand the model an object with no `ok` on it at all — which reads
         as success to anything that checks casually. There is nothing to undo here anyway. */
      if (!receipt.ok) return receipt;
      return {
        value: receipt,
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering');
          return { restored, mutationId: receipt.mutationId };
        }
      };
    });

  registerTool('correct_life_context', 'Replace something Hearth was told wrongly. The earlier version stops being treated as true. Use this rather than adding a contradicting note.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        mutation_id: idField(),
        supersedes_note_ids: { type: 'array', items: idField(), maxItems: 4 },
        supersedes_about: personRefSchema(),
        supersedes_query: { type: 'string', minLength: 1, maxLength: 200 },
        replacement: {
          type: 'object',
          properties: { person_ref: personRefSchema(), kind: noteKindSchema(), text: textField(), occurred_on: dateOnlySchema() },
          required: ['person_ref', 'kind', 'text'],
          additionalProperties: false
        }
      },
      required: ['mutation_id'],
      additionalProperties: false
    },
    (args) => {
      const before = journal.snapshot();
      const receipt = requireIntelligence().correct({
        mutationId: args.mutation_id,
        sessionId: sessionIdNow(),
        turnId: args.mutation_id,
        focusPersonIds: focusPersonIds(),
        supersedes_note_ids: args.supersedes_note_ids || [],
        supersedes_about: args.supersedes_about || null,
        supersedes_query: args.supersedes_query || null,
        replacement: args.replacement || null
      });
      requestContextRefresh('life-context:corrected');
      globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering');
      if (!receipt.ok) return receipt;
      return {
        value: receipt,
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering');
          return { restored, mutationId: receipt.mutationId };
        }
      };
    });

  /* ── What actually happened, what is owed, and what a person is called ───
     These sit beside `remember_life_context` rather than beside the planning tools,
     for the same reason it does: none of them is about the screen. "When did I last see
     Ryan" is a question about a life, and a Hearth that could only answer it while the
     user happened to be standing on the right screen would be answering the wrong
     question. Each one still resolves people through the same ladder, still writes
     nothing outward, and still cannot approve itself. */

  const describeChannel = channel => channel === null
    ? 'contact of an unrecorded kind'
    : ({ in_person: 'in person', phone: 'by phone', video: 'by video', text: 'by text', email: 'by email', other: 'some other way' })[channel];

  registerTool('get_recent_interactions', 'When contact with one person actually happened, newest first, each with its note — what the user said it was about when they told Hearth. Answers "when did I last see them", "what did I last talk to them about" and, with since and until, "what happened with them last month". Both bounds are local ISO times and both are inclusive; leave them out for the most recent contact of any date. Returns nothing when Hearth has no record rather than guessing from anything else — including when the period asked about is simply empty.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        person_id: idField(),
        channels: { type: 'array', items: channelSchema(), maxItems: 5 },
        since: { type: 'string', minLength: 10, maxLength: 40 },
        until: { type: 'string', minLength: 10, maxLength: 40 },
        limit: { type: 'integer', minimum: 1, maximum: 20 }
      },
      required: ['person_id'],
      additionalProperties: false
    },
    ({ person_id, channels, since, until, limit }) => {
      const store = occurrenceStore();
      if (!store) throw new Error('Hearth cannot read interactions in this build');
      if (!byPersonId(person_id)) throw new Error('Person not found');
      /* A date the model could not form must not silently become "no bound at all", which
         would answer a question about March with everything Hearth has ever held. */
      const moment = (value, label) => {
        if (value === undefined) return null;
        const parsed = new Date(value).getTime();
        if (!Number.isFinite(parsed)) throw new Error(`Choose a valid ${label}`);
        return parsed;
      };
      const floor = moment(since, 'start date');
      const ceiling = moment(until, 'end date');
      if (floor !== null && ceiling !== null && ceiling < floor) throw new Error('The end of the period comes before its start');
      const found = store.interactions(person_id, { channels: channels || [], since: floor, until: ceiling, limit: limit || 10 });
      return {
        /* The channel travels back exactly as stored, null included. A model asked "have
           I seen Ryan recently" must be able to tell "yes, on the 14th, in person" from
           "yes, on the 14th, and Hearth does not know how" — and say the second one. */
        interactions: found.map(o => ({
          id: o.id,
          occurredAt: new Date(o.occurredAt).toISOString(),
          channel: o.channel,
          channelKnown: o.channel !== null,
          description: describeChannel(o.channel),
          title: o.title,
          /* What the user said it was about — "talked about finding a technical cofounder" —
             exactly as kept, or null when they said nothing about it. */
          note: o.intention || null,
          participantIds: o.participantIds,
          fromPlan: o.legacyPlanId !== null || o.startDate !== null
        })),
        found: found.length
      };
    });

  registerTool('record_interaction', 'Keep that contact with someone actually happened, planned or not — on its own. When the same sentence also says something about them or something the user will do, use remember_life_context once instead. Writes nothing to any calendar and contacts no one. When this contact was the user doing something they had said they would, pass that commitment id as completes_commitment_id so closing it keeps one record of one conversation instead of two.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        mutation_id: idField(),
        person_refs: { type: 'array', items: personRefSchema(), maxItems: 8 },
        occurred_at: timeField(),
        channel: writableChannelSchema(),
        title: textField(),
        note: textField(),
        completes_commitment_id: idField()
      },
      required: ['mutation_id', 'person_refs'],
      additionalProperties: false
    },
    ({ mutation_id, person_refs, occurred_at, channel, title, note, completes_commitment_id }) => {
      const before = journal.snapshot();
      const receipt = requireIntelligence().apply({
        mutationId: mutation_id,
        sessionId: sessionIdNow(),
        turnId: mutation_id,
        focusPersonIds: focusPersonIds(),
        interactions: [{ person_refs, occurred_at, channel, title, note, completes_commitment_id }]
      });
      const unplaced = unplacedMessage(receipt);
      if (unplaced) receipt.message = unplaced;
      requestContextRefresh('interaction:written');
      /* The same views a completion refreshes. Reporting the call can settle the promise it
         was, so Tending, the Gathering and the notification queue all have to be told —
         refreshing only people and hearth left a kept promise still asking to be kept. */
      globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering', 'notifications');
      if (!receipt.ok) return receipt;
      return {
        value: receipt,
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'gathering', 'notifications');
          return { restored, mutationId: receipt.mutationId };
        }
      };
    });

  /* ── Answering an email ─────────────────────────────────────────────────────────

     Two tools, and the gap between them is the whole point.

     `draft_email_reply` writes words. It resolves the exact conversation, gathers only what
     bears on it, and holds a draft in front of the user. Nothing leaves the device, nothing
     is promised, and the draft is thrown away by closing the sheet. That is
     LOCAL_REVERSIBLE, and its rollback discards the draft it made.

     `send_email_reply` is the first thing in Hearth that speaks to somebody else, and it is
     gated twice on purpose.

       The kernel holds it as CONFIRMATION_REQUIRED, which is the tier §13 of
       `docs/architecture/life-model.md` assigns to an external consequence: a model asking
       for it is parked until a person answers, and the model cannot approve its own call.

       The runtime refuses it anyway unless the user has already approved these exact words
       in the reply sheet. Spoken assent is not approval, and a confirmation prompt about a
       message the user has not read would be a confirmation about nothing. So this tool can
       only ever complete a send a person has already agreed to — which is what makes it a
       retry after a failure rather than a way to send by talking.

     It is screen-scoped to the reply sheet for the reason the calendar edits are scoped to
     the calendar: the user has to be able to see the thing they are approving. */
  const emailReplies = () => (typeof globalObject.hearthEmailReplies === 'function'
    ? globalObject.hearthEmailReplies() : null);

  registerTool('draft_email_reply', 'Write a reply to an email someone already sent the user, and put it in front of them to read. Give the person id; add what the user actually said they wanted to say as instruction, in their own words. This only makes a draft — it sends nothing, promises nothing, and the user still has to read it and approve it before anything goes. If Hearth cannot work out exactly which conversation is meant, this refuses rather than guessing.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        person_id: idField(),
        about: { type: 'string', minLength: 2, maxLength: 200 },
        instruction: { type: 'string', minLength: 2, maxLength: 500 }
      },
      required: ['person_id'],
      additionalProperties: false
    },
    ({ person_id, about, instruction }) => {
      const runtime = emailReplies();
      if (!runtime) throw new Error('Hearth cannot send email in this build');
      if (!byPersonId(person_id)) throw new Error('Person not found');
      const created = runtime.createDraft({ personId: id(person_id), query: about || null, instruction: instruction || null });
      if (!created.ok) {
        /* Ambiguity is reported as ambiguity, with the conversations that matched, so the
           model can ask which one rather than picking the most recent. */
        if (created.reason === 'ambiguous_target') {
          throw new Error(`More than one conversation could be meant: ${(created.candidates || []).map(one => one.subject || one.sourceId).join('; ')}. Ask which.`);
        }
        if (created.reason === 'no_matching_message') throw new Error('There is no email from them here to reply to');
        if (created.reason === 'unresolved_person') throw new Error('Hearth cannot tell who that address belongs to, so it will not write to them');
        throw new Error('Hearth could not open a reply for that');
      }
      if (typeof globalObject.openEmailReply === 'function') {
        try { globalObject.openEmailReply({ draftId: created.draft.id }); } catch (e) {}
      }
      requestContextRefresh('email_reply:drafted');
      return {
        value: {
          draftId: created.draft.id,
          to: created.draft.recipient.address,
          personId: created.draft.personId,
          subject: created.draft.subject,
          body: created.draft.body,
          /* Said plainly so a model reading its own result cannot report otherwise. */
          needsTheUsersOwnWords: created.draft.requiresUserInput === true,
          approved: false,
          sent: false,
          restrainedFrom: created.restrainedFrom
        },
        rollback() {
          const dropped = runtime.discard(created.draft.id);
          if (typeof globalObject.closeEmailReply === 'function') { try { globalObject.closeEmailReply(); } catch (e) {} }
          return { discarded: dropped.ok };
        }
      };
    });

  registerTool('send_email_reply', 'Send a reply the user has already read and approved in Hearth. Only ever for a draft they approved themselves — this refuses outright if they have not, or if they changed the wording after approving it. Use it to try again after a send failed, never to send something they have not agreed to.', POLICIES.CONFIRMATION_REQUIRED,
    {
      type: 'object',
      properties: { draft_id: { type: 'string', minLength: 1, maxLength: 128 } },
      required: ['draft_id'],
      additionalProperties: false
    },
    ({ draft_id }) => {
      const runtime = emailReplies();
      if (!runtime) throw new Error('Hearth cannot send email in this build');
      const result = runtime.send(draft_id);
      if (!result.ok) {
        /* Named individually, because the model has different true things to say about
           each and "it failed" would let it invent one. */
        if (result.reason === 'approval_required') throw new Error('The user has not approved this reply yet, so nothing was sent');
        if (result.reason === 'approval_stale') throw new Error('The wording changed after the user approved it, so nothing was sent');
        if (result.reason === 'draft_discarded') throw new Error('That reply was thrown away');
        if (result.reason === 'draft_not_found') throw new Error('There is no such reply draft');
        if (result.reason === 'provider_unavailable') throw new Error('Hearth cannot reach the mail account, so nothing was sent');
        throw new Error('The reply did not go through, and nothing was sent');
      }
      requestContextRefresh('email_reply:sent');
      globalObject.HearthStateSync?.refresh?.('people', 'hearth');
      return {
        sent: result.sent === true,
        alreadySent: result.duplicate === true,
        messageId: result.messageId,
        interactionRecorded: result.interactionRecorded === true
      };
    });

  /* ── The Journal ────────────────────────────────────────────────────────────────

     One day, and what the user said about it.

     `get_day` is the read `docs/architecture/retrieval-contract.md` §6 deferred to this
     record. "What happened on the 12th" is a different question from "what was scheduled
     on the 12th", and this is the one that answers it: the plans that stood, the contact
     that actually happened, the moments kept, and whatever the user wrote about the day.
     The composition is `js/domain/journal.js` › composeDay, which the Tales surface calls
     too, so the screen and the model cannot disagree about a Tuesday.

     `write_journal_entry` keeps the user's own words about a day. It is deliberately not a
     composer: the words come from the user, and a model that summarised their day back at
     them in their own diary would be putting sentences in their mouth. Nothing here can
     reach a calendar or any channel outside this device.

     Neither tool takes a provenance argument. Hearth stamps the channel it knows it
     used — the voice session says `spoken`, the typed one says `written` — for the same
     reason no other tool lets a model name its own source. */

  /* Which transport this call actually arrived on. Not inferred from the words, and not
     offered to the model: `spoken` means Hearth heard it, and nothing else may claim it. */
  const entrySourceNow = () => {
    const sessionId = sessionIdNow();
    return (sessionId && sessionId === voiceSessionId) ? 'spoken' : 'written';
  };

  const journalApi = () => globalObject.HearthJournalStore || null;

  registerTool('get_day', 'What Hearth holds for one particular day — the answer to "what happened on the 12th", "what did I do on Saturday", "what was that Tuesday like". Composes the plans that stood that day, the contact that actually happened, the moments kept, and anything the user wrote in their journal about it. Give one day as YYYY-MM-DD; today\'s date is in your context. Returns nothing when the day is empty rather than reaching for a nearby one.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        date: { type: 'string', minLength: 10, maxLength: 10 },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      required: ['date'],
      additionalProperties: false
    },
    ({ date, limit }) => {
      const api = journalApi();
      if (!api) throw new Error('Hearth cannot read the journal in this build');
      /* A day Hearth cannot bound is refused rather than widened. Answering an unreadable
         date with everything Hearth holds would not be an answer about a day at all. */
      if (!api.isDay(date)) throw new Error('Give one day as YYYY-MM-DD');

      const composed = api.composeDay({
        day: date,
        entries: journalStore?.active() || [],
        occurrences: occurrenceStore()?.all() || [],
        memories: globalObject.HearthMemories?.all?.() || [],
        limit: limit || 20
      });
      if (!composed.ok) throw new Error('Give one day as YYYY-MM-DD');

      const named = ids => (ids || []).map(byPersonId).filter(Boolean)
        .map(person => ({ personId: id(person.id), name: String(person.name || 'Someone') }));

      return {
        day: composed.day,
        window: { startAt: new Date(composed.window.from).toISOString(), endAt: new Date(composed.window.to).toISOString() },
        /* The user's own words, with how Hearth came by them. A day they wrote and a day
           Hearth assembled are different things and are never reported as the same. */
        entries: composed.entries.map(entry => ({
          id: entry.id,
          text: entry.text,
          source: entry.provenance.source,
          writtenAt: new Date(entry.createdAt).toISOString()
        })),
        /* The channel travels exactly as stored, null included, so a model can tell "you
           saw them" from "Hearth knows contact happened and not how". */
        interactions: composed.interactions.map(occurrence => ({
          id: occurrence.id,
          occurredAt: new Date(occurrence.occurredAt).toISOString(),
          channel: occurrence.channel,
          channelKnown: occurrence.channel !== null,
          description: describeChannel(occurrence.channel),
          title: occurrence.title,
          people: named(occurrence.participantIds)
        })),
        plans: composed.plans.map(occurrence => ({
          id: occurrence.id,
          title: occurrence.title || null,
          startsAt: new Date(occurrence.startDate).toISOString(),
          allDay: occurrence.allDay === true,
          state: occurrence.lifecycleStatus,
          people: named(occurrence.participantIds)
        })),
        memories: composed.memories.map(compactMemory).filter(Boolean),
        found: composed.found
      };
    });

  registerTool('write_journal_entry', 'Keep what the user said about a day, in their own words, in their journal. Use it when they are telling you about their day and want it kept — never to summarise a conversation back at them, and never for something that belongs somewhere else: a fact about a person is remember_life_context, a moment worth keeping is a memory, something they will do is a commitment. Give the day as YYYY-MM-DD. Writes nothing outside this device and contacts no one.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        mutation_id: idField(),
        date: { type: 'string', minLength: 10, maxLength: 10 },
        text: { type: 'string', minLength: 1, maxLength: 2000 }
      },
      required: ['mutation_id', 'date', 'text'],
      additionalProperties: false
    },
    ({ mutation_id, date, text }) => {
      if (!journalStore) throw new Error('Hearth cannot keep journal entries in this build');
      const api = journalApi();
      if (!api || !api.isDay(date)) throw new Error('Give one day as YYYY-MM-DD');

      const before = journal.snapshot();
      const written = journalStore.record({
        day: date,
        text,
        provenance: {
          source: entrySourceNow(),
          sessionId: sessionIdNow(),
          turnId: mutation_id,
          mutationId: mutation_id
        },
        /* A tool result delivered twice is one entry, not two. */
        idempotencyKey: `journal:${mutation_id}:${date}`
      });
      if (!written.ok) return written;
      requestContextRefresh('journal:written');
      globalObject.HearthStateSync?.refresh?.('tales');
      return {
        value: { ok: true, mutationId: String(mutation_id), entryId: written.entry.id, day: written.entry.day, duplicate: written.duplicate === true, source: written.entry.provenance.source },
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('tales');
          return { restored, mutationId: String(mutation_id) };
        }
      };
    });

  /* What Hearth has noticed on its own, and judged worth the user's attention.

     Everything else in this file answers a question the user just asked. This answers one they
     did not: it returns things Hearth worked out for itself from facts they mentioned once,
     which is why the boundary around it is drawn where it is.

     **Only what has already earned attention.** The projection sorts candidates into discard,
     background and tending, and this returns tending alone. Background is Hearth deciding *not
     yet* — a dated fact it is holding quietly because the date is still far off — and handing
     that to a model would let a fluent sentence undo a deliberate silence. The judgment is the
     application's, made before the model sees anything, and there is no argument here that can
     widen it.

     **No clock argument, deliberately.** Relevance is computed against the application's own
     time. A `now` parameter would let a model ask what deserves attention on a date of its
     choosing, which is the same bypass wearing a different hat.

     **A read, and only a read.** Nothing here promotes, resolves, dismisses or schedules
     anything. The model may use what it is given when answering; it cannot change what Hearth
     thinks. */
  registerTool('get_current_opportunities', 'Things Hearth noticed on its own that are worth the user\'s attention now — a date they mentioned once that is coming up soon. Use it when they ask what is going on, what they should do, or what they might be forgetting; not when they asked about one particular person, which get_person_context answers better. Everything returned has already been judged worth raising, so it can simply be mentioned. Returns nothing when Hearth has noticed nothing, which is a real and common answer.', POLICIES.READ,
    {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 5 } },
      additionalProperties: false
    },
    ({ limit }) => {
      const projection = noticing();
      if (!projection) return { opportunities: [], found: 0, status: 'unavailable' };
      const found = projection.surfaced({ limit: limit || 3 });
      return {
        /* Deliberately narrower than the candidate itself. The model gets what it needs to
           say something useful — who, what it was told, when, and a note id it could correct
           against — and none of the machinery: no fingerprints, no mutation ids, no internal
           hashes, no attention tier to reason about. Developer tracing may know more; the
           model does not need to. */
        opportunities: found.map(candidate => ({
          opportunityId: candidate.id,
          personId: candidate.subject.personId,
          name: candidate.subject.name,
          // What the user themselves said. Not a summary, and not Hearth's interpretation of it.
          text: candidate.text,
          date: candidate.date,
          daysAway: Math.max(0, Math.round((candidate.relevantUntil - Date.now()) / 86400000)),
          noteIds: candidate.evidence.map(item => item.id)
        })),
        found: found.length
      };
    });

  /* `due_before` and `overdue` were the store's already and reached nothing. `unresolved()` has
     always taken a `dueBefore` ceiling and `overdue()` has always been derived from it, so "what
     have I got to do this week" was answerable by the domain and unanswerable by the model,
     which had to ask for everything and filter dates in a sentence. Both are the same read with
     a ceiling: `overdue` is that ceiling set to now, by the store's own clock rather than by an
     argument, for the same reason no other read here takes a `now`.

     Undated commitments are the reason `overdue` excludes rather than includes them. "Send Josh
     the photos" with no date is not late — nothing was ever promised about when — and calling it
     overdue would manufacture a failure out of the user never having named a day. */
  /* What the user has said about themselves — the one part of the Life Model the model could
     not see.

     `js/domain/self-model.js` has held this since the first meeting: the name they asked Hearth
     to call them, and the sentences they gave about their own life, each with where it came from
     and when. Onboarding writes it, `HearthSelf.notes()` reads it, and until now the only thing
     that ever crossed the tool boundary was the name — pulled out inside `personaForModel` to
     address them correctly. So Hearth could greet somebody by name and had no way to answer
     "what do you know about me", which is a stranger failure than not knowing: it had been told,
     and could not reach it.

     Deliberately not `get_person_context` pointed at the user. The user is not a Person in
     Hearth — putting them in their own My Folks was the design this store exists to avoid — and
     they have no interactions with themselves, no plans with themselves, and no commitments owed
     to themselves. A composed person read aimed here would return six empty domains and one
     full one, which is a worse answer than the small true one.

     Sentences, not a profile. The store keeps what the user said and does not parse it into
     fields; this hands the same sentences over so the model can reason from them. There is no
     occupation, no goals array, no interests list, because every one of those would be Hearth
     making a claim about somebody rather than repeating one — and the first time it is wrong,
     the user learns Hearth invents things. `source` travels so the model can say "you told me
     when we met" rather than implying it worked something out. */
  registerTool('get_self_context', 'What the user has told Hearth about themselves: the name they asked to be called, and their own words about their life. The answer to "what do you know about me", "what did I say I wanted", "do you remember what I told you about myself". These are sentences they said, not conclusions Hearth drew — repeat them as theirs. Returns nothing when Hearth has been told nothing, which is a real answer and common early on.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        limit: { type: 'integer', minimum: 1, maximum: 20 }
      },
      required: [],
      additionalProperties: false
    },
    ({ query, limit }) => {
      const store = globalObject.HearthSelf;
      if (!store) throw new Error('Hearth cannot read what it knows about the user in this build');
      const cap = Math.max(1, Math.min(20, Number(limit) || 8));
      const all = store.notes?.() || [];
      /* The same tokenized overlap `life-context.js` uses, borrowed from the self store's own
         `meaningfulWords` so "weekends" matches a sentence about weekends and "the" matches
         nothing. Without a query this is simply the most recent, which is what "what do you know
         about me" means. */
      const terms = query
        ? [...new Set(globalObject.HearthSelfModel?.meaningfulWords?.(query) || [])]
        : [];
      const scored = terms.length
        ? all
          .map(note => {
            const bag = new Set(globalObject.HearthSelfModel?.meaningfulWords?.(note.text) || []);
            return { note, score: terms.filter(term => bag.has(term)).length };
          })
          .filter(entry => entry.score > 0)
          .sort((a, b) => b.score - a.score || b.note.createdAt - a.note.createdAt)
          .map(entry => entry.note)
        : all;
      return {
        // Empty string rather than null when unset, so a model never says the user is called "null".
        name: store.getName?.() || '',
        notes: scored.slice(0, cap).map(note => ({
          id: note.id,
          text: note.text,
          source: note.source,
          savedAt: new Date(note.createdAt).toISOString()
        })),
        found: Math.min(scored.length, cap),
        totalHeld: all.length
      };
    });

  registerTool('get_open_commitments', 'What the user said they would do and has not resolved, soonest due first. Never returns anything already kept or let go. Use due_before for "what is due this week" — a local ISO time — or overdue for what is already past its date. Something the user never gave a date to is never overdue.', POLICIES.READ,
    {
      type: 'object',
      properties: {
        person_id: idField(),
        kinds: { type: 'array', items: commitmentKindSchema(), maxItems: 4 },
        due_before: { type: 'string', minLength: 10, maxLength: 40 },
        overdue: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 20 }
      },
      required: [],
      additionalProperties: false
    },
    ({ person_id, kinds, due_before, overdue, limit }) => {
      if (!commitmentStore) throw new Error('Hearth cannot read commitments in this build');
      let ceiling = null;
      if (due_before !== undefined) {
        ceiling = new Date(due_before).getTime();
        if (!Number.isFinite(ceiling)) throw new Error('Choose a valid date to look up to');
      }
      if (overdue === true) {
        const now = Date.now();
        // The tighter of the two, so asking for both cannot widen either.
        ceiling = ceiling === null ? now : Math.min(ceiling, now);
      }
      const found = commitmentStore.unresolved({
        personId: person_id || null,
        kinds: kinds || [],
        dueBefore: ceiling,
        limit: limit || 10
      });
      return {
        commitments: found.map(item => ({
          id: id(item.id),
          personId: id(item.personId),
          personName: item.personName,
          text: String(item.text || '').slice(0, 240),
          kind: item.kind,
          /* Only a promise names someone it is owed to. Hearth may say "you told your dad
             you'd call" about this one and about nothing else — describing a note to self
             that way manufactures an obligation to another person. */
          owedToPersonId: id(item.owedToPersonId),
          dueAt: Number.isFinite(item.dueAt) ? new Date(item.dueAt).toISOString() : null,
          status: item.status
        })),
        found: found.length
      };
    });

  registerTool('create_commitment', 'Keep one thing the user said they would do, on its own — with when it is owed and who it was promised to. When the same sentence also tells you about the person or a time together, use remember_life_context once instead. This never contacts anyone.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        mutation_id: idField(),
        person_ref: personRefSchema(),
        text: textField(),
        kind: commitmentKindSchema(),
        completion_effect: completionEffectSchema(),
        due_at: timeField(),
        owed_to_ref: personRefSchema()
      },
      required: ['mutation_id', 'person_ref', 'text'],
      additionalProperties: false
    },
    ({ mutation_id, person_ref, text, kind, completion_effect, due_at, owed_to_ref }) => {
      const before = journal.snapshot();
      const receipt = requireIntelligence().apply({
        mutationId: mutation_id,
        sessionId: sessionIdNow(),
        turnId: mutation_id,
        focusPersonIds: focusPersonIds(),
        intentions: [{ person_ref, text, kind, completion_effect, due_at, owed_to_ref }]
      });
      requestContextRefresh('commitment:written');
      if (!receipt.ok) return receipt;
      return {
        value: receipt,
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'notifications');
          return { restored, mutationId: receipt.mutationId };
        }
      };
    });

  /* Resolving one. Kept and let go are different answers and Hearth records which: "not
     this week" is capacity, not failure, and a released commitment must never read later
     as something the user dropped. Both refuse to touch something already settled, so a
     repeated tool call cannot move the timestamp on when the user actually did it. */
  function resolveCommitment(commitmentId, how) {
    if (!commitmentStore) throw new Error('Hearth cannot change commitments in this build');
    const before = commitmentStore.find(commitmentId);
    if (!before) throw new Error('That commitment was not found');
    const snapshot = JSON.parse(JSON.stringify(before));
    const result = how === 'complete'
      ? commitmentStore.complete(commitmentId)
      : commitmentStore.release(commitmentId, { outcome: 'let_go' });
    if (!result.ok) {
      const settled = result.reason === 'already_resolved' || result.reason === 'already_completed';
      throw new Error(settled ? 'That was already settled, so nothing changed.' : 'Hearth could not change this commitment.');
    }
    /* Closing a commitment is not by itself evidence that two people spoke. Closing one
       whose action *was* contact is, once the user says they did it — so the domain reads
       the effect recorded when the commitment was created and writes at most one occurrence
       for it. Everything else closes and writes nothing, which is why "buy Mom a present"
       can never become a conversation with Mom. */
    const interaction = how === 'complete'
      ? (globalObject.HearthCommitments?.recordCompletionInteraction?.({
        commitment: result.commitment,
        occurrences: occurrenceStore(),
        at: result.commitment.completedAt
      }) || { ok: false, created: false, reason: 'unavailable' })
      : { ok: true, created: false, reason: 'not_an_interaction' };
    globalObject.HearthEvents?.emit?.(
      how === 'complete'
        ? (globalObject.HearthEvent?.FOLLOWUP_COMPLETED || 'followup:completed')
        : (globalObject.HearthEvent?.FOLLOWUP_RELEASED || 'followup:released'),
      { source: 'agent', commitmentId }
    );
    trace?.record(`commitment:${how}`, {
      commitmentId: id(commitmentId), kind: before.kind,
      status: result.commitment.status, outcome: result.commitment.outcome,
      interactionRecorded: Boolean(interaction.occurrenceId)
    });
    requestContextRefresh(`commitment:${how}`);
    return {
      value: {
        commitmentId: id(commitmentId),
        status: result.commitment.status,
        outcome: result.commitment.outcome,
        /* Whether Hearth now holds a record of this contact — not whether this call was
           the one that wrote it. A completion that found the interaction the model had
           already recorded created nothing and the contact is still on record, and saying
           `false` there would invite the model to write it a second time. */
        interactionRecorded: Boolean(interaction.occurrenceId),
        ...(interaction.ok === false ? { interactionReason: interaction.reason } : {})
      },
      rollback() {
        const live = commitments();
        const index = live.findIndex(item => item && String(item.id) === String(commitmentId));
        if (index === -1) throw new Error('Hearth could not restore this commitment');
        live[index] = snapshot;
        if (!persistCommitments(live)) throw new Error('Hearth could not restore this commitment');
        // Undoing the completion has to take back what the completion claimed happened.
        if (interaction.created && interaction.occurrenceId) occurrenceStore()?.remove(interaction.occurrenceId);
        return { restored: true, commitmentId: id(commitmentId) };
      }
    };
  }

  registerTool('complete_commitment', 'Record that the user did what they said they would.', POLICIES.LOCAL_REVERSIBLE,
    { type: 'object', properties: { commitment_id: idField() }, required: ['commitment_id'], additionalProperties: false },
    ({ commitment_id }) => resolveCommitment(commitment_id, 'complete'));

  registerTool('cancel_commitment', 'Let go of something the user no longer means to do. This is not a failure and is never described as one.', POLICIES.LOCAL_REVERSIBLE,
    { type: 'object', properties: { commitment_id: idField() }, required: ['commitment_id'], additionalProperties: false },
    ({ commitment_id }) => resolveCommitment(commitment_id, 'cancel'));

  registerTool('update_person_alias', 'Record another name the user calls someone Hearth already holds, or take one back. This never creates a person.', POLICIES.LOCAL_REVERSIBLE,
    {
      type: 'object',
      properties: {
        person_id: idField(),
        alias: { type: 'string', minLength: 2, maxLength: 60 },
        action: { type: 'string', enum: ['add', 'remove'] }
      },
      required: ['person_id', 'alias'],
      additionalProperties: false
    },
    ({ person_id, alias, action }) => {
      if (!identityStore) throw new Error('Hearth cannot change names in this build');
      const wanted = action || 'add';
      const result = wanted === 'remove'
        ? identityStore.removeAlias(person_id, alias)
        : identityStore.addAlias(person_id, alias, {
          sourceType: 'conversation', sessionId: sessionIdNow(), mutationId: null, turnId: null
        });
      if (!result.ok) {
        /* An ambiguous alias comes back as a question with names in it, because "you
           already call someone else Alex" is something the user can act on and "could not
           save" is not. */
        if (result.reason === 'alias_ambiguous') {
          return { value: { ok: false, reason: 'alias_ambiguous', candidates: result.candidates } };
        }
        throw new Error(result.reason === 'person_not_found' ? 'Person not found' : 'Hearth could not keep that name');
      }
      /* Taking a name back has to reach the conversation's own memory of it, or the
         session goes on resolving a word the user has just said is not theirs. */
      if (wanted === 'remove') workingSet?.forgetEntity?.(alias);
      workingSet?.invalidateAll?.();
      trace?.record('alias:changed', { personId: id(person_id), alias, action: wanted, duplicate: result.duplicate === true });
      requestContextRefresh('alias:changed');
      return {
        value: { ok: true, personId: id(person_id), alias, action: wanted, alreadyKnown: result.duplicate === true },
        rollback() {
          const undone = wanted === 'remove'
            ? identityStore.addAlias(person_id, alias)
            : identityStore.removeAlias(person_id, alias);
          if (!undone.ok) throw new Error('Hearth could not restore that name');
          if (wanted === 'add') workingSet?.forgetEntity?.(alias);
          workingSet?.invalidateAll?.();
          return { restored: true };
        }
      };
    });

  registerTool('forget_moment', 'Withdraw everything kept from one earlier moment, when the user says to forget what they just said. Different from correcting one thing or cancelling one commitment.', POLICIES.LOCAL_REVERSIBLE,
    { type: 'object', properties: { mutation_id: idField() }, required: ['mutation_id'], additionalProperties: false },
    ({ mutation_id }) => {
      const before = journal.snapshot();
      const receipt = requireIntelligence().revertMoment(mutation_id);
      requestContextRefresh('moment:reverted');
      globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'tales', 'gathering', 'notifications');
      /* The receipt names anything it could not reach. A partial undo the user believes
         was total is worse than a refusal, so this must travel back unedited. */
      if (!receipt.ok) return receipt;
      return {
        value: receipt,
        rollback() {
          const restored = journal.restore(before);
          globalObject.HearthStateSync?.refresh?.('people', 'hearth', 'tales', 'gathering', 'notifications');
          return { restored, mutationId: receipt.mutationId };
        }
      };
    });

  const sessionActions = Object.freeze({
    listTools() {
      const allowed = new Set(screenContext().availableActions);
      return kernel.tools.listTools().filter(tool => allowed.has(tool.name));
    },
    execute(call, execution) {
      const context = screenContext();
      const name = String(call?.name || '');
      /* A half-typed draft is protected from anything that would touch the screen. Keeping
         what the user just said is not that: it cannot reach the draft, so refusing it here
         would only mean Hearth forgets things said while a sheet happens to be open. */
      if (context.unsavedChanges && !READ_ACTIONS.includes(name) && !AMBIENT_ACTIONS.includes(name)) {
        return Promise.resolve({ ok: false, status: 'unsaved_changes' });
      }
      const allowed = new Set(context.availableActions);
      if (!allowed.has(String(call?.name || ''))) return Promise.resolve({ ok: false, status: 'unavailable_in_current_context' });
      /* What a person approves must be what Hearth will do. The model names a group in its own
         words — or by an id — so the group is found now, the held call carries its id, and the
         card says the group's name in Hearth's sentence rather than repeating the model's. A
         name that finds no single group is answered at once instead of leaving an approval
         waiting for something that cannot happen. */
      if (name === 'delete_person_group' && execution?.sessionId) {
        const prepared = prepareGroupDeletion(call?.arguments);
        if (prepared.refusal) return Promise.resolve(prepared.refusal);
        if (prepared.args) {
          return kernel.tools.execute({ ...call, arguments: prepared.args }, execution)
            .then(result => (result?.status === 'confirmation_required' ? { ...result, summary: prepared.summary } : result));
        }
      }
      /* Every tool that names a person by id, in one place: a plan with them, a name for them, a
         group for them. Somebody this turn already asked "which one?" about stays a question
         whichever tool reaches for them. */
      if (!isReadTool(name)) {
        const pending = unansweredChoiceIn(call?.arguments, execution?.sessionId);
        if (pending?.kind === 'possible_duplicate') {
          return Promise.resolve({ ok: true, status: 'completed', value: samePersonStillAsked(pending) });
        }
        if (pending) {
          return Promise.resolve({
            ok: true, status: 'completed',
            value: {
              ok: false, status: 'needs_user_choice', reference: pending.reference,
              candidates: (pending.candidates || []).map(candidate => ({ personId: String(candidate.personId), name: candidate.name, organization: candidate.organization || null })),
              message: `Hearth has asked the user which "${pending.reference}" they meant and they have not said. Nothing was changed. Wait for their answer.`
            }
          });
        }
      }
      return kernel.tools.execute(call, execution).then(result => {
        settleByWrite(name, result, execution?.sessionId);
        return result;
      });
    }
  });

  /* The person ids a call names directly — `person_id`, `person_ids` — checked against this
     turn's unanswered questions. Names travel through the resolver, which checks them there. */
  function unansweredChoiceIn(args, sessionId) {
    if (!args || typeof args !== 'object' || !sessionId) return null;
    const ids = uniqueIds([args.person_id, ...(Array.isArray(args.person_ids) ? args.person_ids : [])]);
    for (const personId of ids) {
      const pending = choiceNotYetMade(personId, sessionId);
      if (pending) return pending;
    }
    return null;
  }

  /* A write that landed for somebody answers any question held about who they were — "which
     Alex?" is answered by the fact kept about Alex Rivera as surely as by a group change for
     him. Read from the receipt, never from the arguments: only somebody a write actually
     reached counts as chosen. */
  function settleByWrite(tool, result, sessionId) {
    if (!sessionId || !AMBIENT_ACTIONS.includes(tool) || !result?.ok) return;
    const value = result.value;
    if (!value || typeof value !== 'object' || value.ok === false) return;
    const personIds = uniqueIds([
      ...(Array.isArray(value.people) ? value.people : []),
      value.person?.personId, value.personId
    ]);
    if (personIds.length) settlePersonQuestions(sessionId, { personIds });
  }

  /* Voice has no way yet to answer a held action — only the typed conversation draws the card —
     so it is not offered one it could never finish. Calendar edits share that gap where they are
     offered; this does not widen it. */
  const VOICE_WITHHELD = Object.freeze(['delete_person_group']);
  const voiceActions = Object.freeze({
    listTools: () => sessionActions.listTools().filter(tool => !VOICE_WITHHELD.includes(tool.name)),
    execute: (call, execution) => (VOICE_WITHHELD.includes(String(call?.name || ''))
      ? Promise.resolve({ ok: false, status: 'unavailable_in_current_context' })
      : sessionActions.execute(call, execution))
  });

  function configuredTransport() {
    if (!realtimeFactory) return null;
    const consent = remoteConfiguration.consent;
    if (!remoteConfiguration.transport || consent?.granted !== true || consent?.version !== REMOTE_CONSENT_VERSION) return null;
    return remoteConfiguration.transport;
  }

  const stateCopy = Object.freeze({
    connecting: 'Hearth is connecting',
    listening: 'Hearth is listening · tap Hearth to finish',
    thinking: 'Hearth is thinking',
    speaking: 'Hearth is speaking · tap Hearth to interrupt',
    awaiting_confirmation: 'Hearth is waiting for your choice',
    interrupted: 'Hearth paused.',
    error: 'Hearth lost the connection. Your saved changes are still here.'
  });
  const activeStates = new Set(['connecting', 'listening', 'thinking', 'speaking', 'awaiting_confirmation', 'interrupted']);

  function setVisibleStatus(message) {
    const line = documentObject.getElementById('hearthListeningLine');
    if (line) {
      const textNodes = [...line.childNodes].filter(node => node.nodeType === 3);
      const textNode = textNodes.find(node => /hearth|listening|tap/i.test(node.nodeValue || '')) || textNodes[textNodes.length - 1];
      if (textNode) textNode.nodeValue = message ? ` ${message}` : ' the hearth is listening · tap to finish';
    }
    const live = documentObject.getElementById('quickCaptureLiveStatus');
    if (live) live.textContent = message || '';
  }

  /* The hearth environment. It answers to the quick action and nothing else: it rises
     when the hearth wakes and settles the moment the session ends, including on the
     error and interrupted paths. Embers are decoration, so they never start under
     Reduce Motion and the timer never outlives the session. */
  const AMBIENT_EMBER_INTERVAL_MS = 900;
  let ambientAwake = false;
  let ambientEmberTimer = null;

  function motionIsReduced() {
    if (globalObject.HearthMotion?.reduced) return true;
    return !!globalObject.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }

  function riseAmbientEmber() {
    if (typeof globalObject.spawnTendingEmber === 'function') globalObject.spawnTendingEmber();
  }

  function stopAmbientEmbers() {
    if (ambientEmberTimer === null) return;
    if (typeof globalObject.clearInterval === 'function') globalObject.clearInterval(ambientEmberTimer);
    ambientEmberTimer = null;
  }

  function setHearthAmbient(awake) {
    if (awake === ambientAwake) return;
    ambientAwake = awake;
    documentObject.getElementById('hearthAmbient')?.classList.toggle('awake', awake);
    stopAmbientEmbers();
    if (!awake || motionIsReduced() || typeof globalObject.setInterval !== 'function') return;
    riseAmbientEmber();
    ambientEmberTimer = globalObject.setInterval(riseAmbientEmber, AMBIENT_EMBER_INTERVAL_MS);
  }

  const presentation = {
    setAgentState(state) {
      const isActive = activeStates.has(state);
      documentObject.body.classList.toggle('recording', isActive);
      setHearthAmbient(isActive);
      const spark = documentObject.getElementById('navSpark');
      if (spark) {
        spark.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        const label = state === 'speaking' ? 'Hearth is speaking — activate to interrupt'
          : state === 'listening' ? 'Hearth is listening — activate to finish'
          : state === 'connecting' ? 'Hearth is connecting — activate to stop'
          : state === 'thinking' ? 'Hearth is thinking — activate to stop'
          : state === 'awaiting_confirmation' ? 'Hearth is waiting for your choice — activate to stop'
          : state === 'interrupted' ? 'Hearth is paused — activate to finish'
          : 'Talk to Hearth';   // the center hearth's own name since 2026-09-28 (index.html)
        spark.setAttribute('aria-label', label);
      }
      setVisibleStatus(stateCopy[state] || '');
      if ((state === 'error' || state === 'interrupted') && typeof globalObject.showToast === 'function') globalObject.showToast(stateCopy[state]);
      if (!isActive && state !== 'error' && state !== 'interrupted') setVisibleStatus('');
    }
  };

  /* Who Hearth is to this user: the name they gave it, the name it calls them, and the way
     they asked it to be with them. One read, used by both transports, so the model that
     speaks and the model that writes are the same Hearth. Empty on a build without a persona
     store, in which case `withPersona` adds nothing. */
  function personaForModel() {
    const store = globalObject.HearthPersona;
    const identity = globalObject.HearthSelf;
    if (!store && !identity) return {};
    const current = store?.snapshot?.();
    return {
      hearthName: current?.named ? current.name : '',
      userName: identity?.getName?.() || '',
      style: current?.style?.instruction || ''
    };
  }

  /* Doctrine lives in `js/agent/hearth-instructions.js` so the two transports cannot drift
     apart. The fallback below is the older inline instruction, kept only for a build where
     that file did not load — the harness should still be safe, not merely disabled. */
  const baseRealtimeInstructions = globalObject.HearthInstructions?.REALTIME_INSTRUCTIONS || [
    'You are Hearth. You are not a chatbot bolted onto an app — you are the intelligence inside a personal life intelligence the user already lives in.',
    'Hearth holds the details of the people in the user\'s life so they do not have to carry all of it at once: who they are, what is happening to them, what was said, what is planned, what is owed.',
    'Treat the supplied screen context and retrieved Hearth records as bounded, user-controlled context.',
    'Use only the typed tools currently available. Never claim an action succeeded until its tool result says it did.',
    'Do not rank relationships, assign guilt, infer hidden feelings as fact, or pressure the user to contact anyone.',
    'Read-only and reversible internal actions may proceed when clearly requested. External communication, invitations, calendar writes, deletion, sharing, and sensitive saved meaning require application-controlled review or confirmation.',
    'Speak concisely. The screen displays inspectable state; your voice carries only what needs discussion.',
    '',
    'The user should be able to talk normally. They never have to name a record type, a screen, or a field.',
    'When an answer depends on something the user told you before, retrieve it with search_hearth_context and answer from what comes back. Never answer from apparent memory, and never guess. If nothing is found, say plainly that you do not have it.',
    'Resolve who is meant with resolve_person before writing anything durable. If it returns several people and a durable write would go to the wrong one, ask a short question naming the options. If it returns nobody, ask rather than assume.',
    'When the user shares durable life context, keep it with remember_life_context: a fact or preference about someone, a life event, a moment worth remembering, contact that actually happened, or something they said they would do. Send one call for one moment, with everything that moment implies.',
    'Choose the kind of context honestly. A fact is stable. A preference is a lasting liking. A life event happened on a date. An observation is what the user perceived at a moment and may already have passed — "seemed nervous today" is an observation, never a fact. Use context for a situation that is true for now.',
    'Mark a claim uncertain when the user hedged it. "I think her birthday might be April 12" is uncertain; "her birthday is April 12" is stated. Set valid_until only when the user said when something stops being true.',
    'Contact that happened is an interaction, not a memory: record who, when, and how — in person, phone, video, text — and leave the channel unset if they did not say. Never upgrade unknown contact to "saw". Answer "when did I last see them" from get_recent_interactions and from nothing else.',
    'A promise is what the user told someone they would do; an intention is their own resolve; a reminder is a request. Only ever say "you told them you would" about a promise. Carry the due time from the sentence it arrived in.',
    'Do not keep conversational filler, jokes, acknowledgments, passing moods, or the transcript itself. Remember useful life context, not what was said.',
    'Do not invent intentions, promises, memories, relationships, events, or facts. "Claire has an interview Tuesday" is an event. It is not a plan to call her afterwards unless the user said so.',
    'When the user corrects something, use correct_life_context rather than adding a note that contradicts the old one. Leaving both is how you end up repeating something they already fixed.',
    'Cancel one commitment with cancel_commitment when the user drops one thing. Use forget_moment only when they withdraw a whole moment. Confusing the two either leaves a promise standing or erases a conversation they meant to keep.',
    'Record a nickname with update_person_alias only when the user says plainly what they call someone. It never creates a person: if nobody matches, say so and ask.',
    'Do not narrate what you saved. "Claire got the internship" deserves a human reaction, not an inventory of records. Mention the mechanics only when something failed or when consent requires it.',
    'Prefer remembering quietly over asking questions, and restraint over action. Most of what you hear should be kept and nothing more.'
  ].join('\n');

  /* Composed at connect rather than at load. It used to be composed here, once, which meant
     a Hearth named during the first meeting was not named in *any* voice session until the
     next launch — the persona was fixed before the user had been asked for it.

     Connect is as late as it can be resolved: the realtime transport is handed its
     instruction when the session opens and has no way to be given a new one mid-session, so
     a rename made while speaking reaches the next session rather than the live one. That is
     the transport's limit, recorded rather than papered over with prompt text. The typed
     conversation resolves per turn and has no such gap. */
  const instructions = () => (globalObject.HearthInstructions?.withPersona
    ? globalObject.HearthInstructions.withPersona(baseRealtimeInstructions, personaForModel())
    : baseRealtimeInstructions);

  let lastVoiceState = null;
  /* Where the realtime module is not loaded — the app, since 2026-09-28 — a session that can
     never start: disabled, with no id, and nothing to report a confirmation to. */
  const DISABLED_SESSION = Object.freeze({ state: 'disabled', sessionId: null, available: false });
  const coordinator = realtimeFactory ? realtimeFactory.createRealtimeSessionCoordinator({
    context: kernel.context,
    actions: voiceActions,
    getTransport: configuredTransport,
    presentation,
    instructions,
    onError(error, metadata) {
      if (metadata?.source === 'transport-connect' || metadata?.source === 'transport-resolution') {
        remoteConfiguration = { ...remoteConfiguration, transport: null };
      }
      console.warn('[Hearth realtime]', metadata?.source || 'session', error);
    }
  }) : Object.freeze({
    start: async () => DISABLED_SESSION,
    stop: async () => DISABLED_SESSION,
    subscribe: () => () => false,
    getStatus: () => DISABLED_SESSION,
    reportConfirmation: async () => false
  });

  coordinator.subscribe(current => {
    const next = current?.state || null;
    if (lastVoiceState === 'listening' && next && next !== 'listening') voiceTurn += 1;
    lastVoiceState = next;
  });

  function isActive() {
    return activeStates.has(coordinator.getStatus().state);
  }

  function agentStatus() {
    return Object.freeze({ ...coordinator.getStatus(), available: !!configuredTransport() });
  }

  const HearthAgent = Object.freeze({
    consentVersion: REMOTE_CONSENT_VERSION,
    /* Omitting `consent` keeps whatever the user has already agreed to, so an integration
       that only supplies a transport never silently revokes — or silently grants — the
       separate permission. Passing it explicitly records the new answer. */
    configure(configuration = {}) {
      const previous = remoteConfiguration;
      const nextConsent = Object.prototype.hasOwnProperty.call(configuration, 'consent')
        ? (configuration.consent || null)
        : previous.consent;
      if (Object.prototype.hasOwnProperty.call(configuration, 'consent')) persistConsent(nextConsent);
      remoteConfiguration = {
        transport: Object.prototype.hasOwnProperty.call(configuration, 'transport')
          ? (configuration.transport || null)
          : previous.transport,
        consent: nextConsent
      };
      const available = !!configuredTransport();
      const changed = previous.transport !== remoteConfiguration.transport
        || previous.consent?.granted !== remoteConfiguration.consent?.granted
        || previous.consent?.version !== remoteConfiguration.consent?.version;
      if (isActive() && (!available || changed)) void coordinator.stop();
      // A transport can be supplied long after You was first drawn, so the row that offers
      // to switch it off has to learn about it rather than only being right at load.
      try { globalObject.renderRealtimeVoiceRow?.(); } catch (e) {}
      return available;
    },
    /* What the spark needs to know before it decides what a hold means: whether there is
       a voice at all, and whether the user has agreed to it yet. Kept as two questions
       because they have two different answers in the UI — nothing to offer, versus
       something to offer that has not been agreed to. */
    hasTransport() { return !!remoteConfiguration.transport; },
    needsConsent() { return !!remoteConfiguration.transport && !configuredTransport(); },
    grantConsent() {
      const consent = { granted: true, version: REMOTE_CONSENT_VERSION, grantedAt: Date.now() };
      persistConsent(consent);
      remoteConfiguration = { ...remoteConfiguration, consent };
      return !!configuredTransport();
    },
    revokeConsent() {
      persistConsent(null);
      remoteConfiguration = { ...remoteConfiguration, consent: null };
      if (isActive()) void coordinator.stop();
      return false;
    },
    isAvailable() { return !!configuredTransport(); },
    isActive,
    getStatus: agentStatus,
    getContext: kernel.context.getSnapshot,
    getTools: voiceActions.listTools,
    async rollback(rollbackToken) {
      const status = coordinator.getStatus();
      if (!status.sessionId) return { ok: false, status: 'invalid_session' };
      return kernel.tools.rollback(rollbackToken, { sessionId: status.sessionId, contextRevision: kernel.context.getRevision() });
    },
    /* Answering a held action.

       The kernel already refused to run a calendar write until someone approved it, and
       already issued the token that approval needs — but nothing outside the kernel could
       reach `confirmations.approve`, so a confirmation-required call parked the session in
       `awaiting_confirmation` forever with no way to say yes or no. The gate was real; the
       door on the other side of it was missing.

       Deliberately not reachable by the model. These are called by Hearth in response to
       something the user did, which is the whole point of the policy: spoken assent is not
       approval, and a model cannot approve its own action by asking itself. The result is
       returned to the transport as an ordinary tool result so the conversation can carry
       on knowing what happened. */
    async approve(confirmationToken) {
      const status = coordinator.getStatus();
      if (!status.sessionId) return { ok: false, status: 'invalid_session' };
      const result = await kernel.confirmations.approve(confirmationToken, { sessionId: status.sessionId });
      await coordinator.reportConfirmation(result);
      return result;
    },
    async reject(confirmationToken) {
      const status = coordinator.getStatus();
      if (!status.sessionId) return { ok: false, status: 'invalid_session' };
      const result = await kernel.confirmations.reject(confirmationToken, { sessionId: status.sessionId });
      await coordinator.reportConfirmation(result);
      return result;
    },
    async start({ origin = 'in_app_quick_action' } = {}) {
      /* A configured transport the user has not agreed to is not the same as no voice at
         all, and saying "isn't available" for it would be untrue — it is available and
         waiting on them. The caller is told to ask; only a genuinely absent transport
         announces unavailability. */
      if (HearthAgent.needsConsent()) {
        return { state: 'disabled', available: false, reason: 'consent_required' };
      }
      /* Nothing is announced: nothing in the app reaches for this any more, and the center
         hearth opens the conversation instead of a voice session. */
      if (!configuredTransport()) {
        return { state: 'disabled', available: false, reason: 'transport_or_consent_unavailable' };
      }
      if (origin === 'external_quick_action' && currentRootScreen() !== 'home') globalObject.go?.('home');
      await coordinator.start();
      /* A conversation starts knowing nothing it has not looked up. Carrying a previous
         session's resolutions or loaded context across a restart is how Hearth would
         answer about the Alex from last time.

         Scoped to this voice session rather than begun globally: a typed conversation may
         be open at the same time, and starting to speak is not a reason to empty it. */
      const status = agentStatus();
      voiceSessionId = status.sessionId || null;
      openSession(voiceSessionId);
      trace?.begin({ sessionId: status.sessionId });
      return status;
    },
    async stop() {
      await coordinator.stop();
      trace?.end();
      closeSession(voiceSessionId);
      voiceSessionId = null;
      return agentStatus();
    },
    async toggle({ origin = 'in_app_quick_action' } = {}) {
      if (isActive()) return HearthAgent.stop();
      return HearthAgent.start({ origin });
    }
  });

  globalObject.HearthAgent = HearthAgent;
  globalObject.HearthAgentKernelInstance = Object.freeze({ context: kernel.context, tools: sessionActions });

  /* ── Typed conversation with Hearth ──────────────────────────────────────
     The same kernel, the same tools, the same command layer the realtime harness uses —
     reached through the shared runtime rather than through a second architecture. When
     speech arrives it becomes another way into this, not another copy of it.

     Two separate gates, as everywhere else in Hearth. Configuration is what the deployer
     made possible: an endpoint that holds the OpenAI credential server-side. Consent is the
     user's, is versioned, and is its own version rather than the realtime one — typed
     conversation sends different things than a screen summary, and a wider promise is a new
     promise. With either missing, this is disabled and says so.

     v2, 2026-09-26: a reply to something the user said is now read aloud in a natural voice
     made by the same service, so Hearth's own replies leave the device too. v1 promised only
     what the user wrote and what Hearth looked up; anyone who agreed to that is asked again. */
  const CONVERSATION_CONSENT_VERSION = 'conversation-text-context-v2';
  const CONVERSATION_CONSENT_KEY = 'hearth_conversation_consent_v1';
  const INTELLIGENCE_ENDPOINT_KEY = 'hearth_intelligence_endpoint_v1';
  const INTELLIGENCE_MODEL_KEY = 'hearth_intelligence_model_v1';
  /* The endpoint's own access code — what lets this Hearth use that proxy. Not the OpenAI key,
     which never comes near this device: it unlocks one proxy, and whoever runs the proxy can
     change it without touching the key. Kept with the address it belongs to, and let go of when
     the address changes, so an old code is never sent to a new address. */
  const INTELLIGENCE_ACCESS_KEY = 'hearth_intelligence_access_v1';
  /* Which speech model and which voice read a reply aloud, when someone needs to override the
     defaults — the voice otherwise follows the choice made when the user met Hearth. */
  const SPEECH_MODEL_KEY = 'hearth_speech_model_v1';
  const SPEECH_VOICE_KEY = 'hearth_speech_voice_v1';
  /* Calendar writes are withheld from the conversation until EventKit has been verified on a
     real device. The stack is well tested against a fake adapter and unverified against
     Apple's; asking the user to approve a write Hearth may not be able to make is how a
     confirmation becomes something they dismiss without reading. Flipped by whoever has
     done that verification, in one place. */
  const CALENDAR_WRITES_VERIFIED_KEY = 'hearth_calendar_device_verified_v1';

  const readKey = key => { try { return globalObject.localStorage?.getItem(key) || ''; } catch (e) { return ''; } };
  const writeKey = (key, value) => {
    try {
      if (value) globalObject.localStorage?.setItem(key, value);
      else globalObject.localStorage?.removeItem(key);
      return true;
    } catch (e) { return false; }
  };

  /* https, or plain http to this machine's own loopback address — the proxy run on the Mac for
     the simulator (`proxy/serve.mjs`), which never leaves the machine it runs on. Anything else
     over plain http would send what the user wrote across a network in the clear. */
  const acceptableEndpoint = value => /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(value)
    || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(value);
  const acceptableAccessCode = value => /^[\x21-\x7e]{1,200}$/.test(value);

  /* What this build came with. A development build carries its proxy's address and access code
     (`hearth.local.json`, written in by `npm run cap:sync` as `window.HearthBuild`), so the phone
     running it can think from its first launch and nobody is asked for an address. An address set
     on the device, from Settings → Developer, still wins, and the build's code is only ever sent
     to the build's own address. Configuration, not consent: the user is still asked. */
  const builtIntelligence = (() => {
    const given = globalObject.HearthBuild?.intelligence || null;
    const endpoint = String(given?.endpoint || '').trim();
    const code = String(given?.accessCode || '').trim();
    const usable = !!endpoint && acceptableEndpoint(endpoint);
    return Object.freeze({ endpoint: usable ? endpoint : '', accessCode: usable && acceptableAccessCode(code) ? code : '' });
  })();

  /* ── The durable half of the trace ────────────────────────────────────────────────
     `trace` above answers "what just happened" and dies with the tab, which is the right
     default and the wrong tool for the question that actually gets asked: Hearth filed
     something under the wrong person yesterday, and nobody was watching at the time.

     A diagnostic nobody remembered to switch on before the bad turn is a diagnostic that
     was never there, so the switch is remembered rather than re-set each launch. What it
     enables is deliberately narrow — `dev-trace-store.js` keeps the operational skeleton of
     a turn and refuses tokens, credentials and free-text arguments whatever mode it is in,
     so the store cannot become a transcript by accident.

     Rebuilt rather than mutated when the switch moves, because `enabled` and `retainText`
     are read once at construction; the records themselves live under the store's own key
     and survive being rebuilt around. */
  const DEV_TRACE_ENABLED_KEY = 'hearth_dev_trace_enabled_v1';
  function devTraceSettings() {
    try {
      const parsed = JSON.parse(readKey(DEV_TRACE_ENABLED_KEY) || 'null');
      return { enabled: parsed?.enabled === true, retainText: parsed?.retainText === true };
    } catch (e) { return { enabled: false, retainText: false }; }
  }
  let devTrace = null;
  function buildDevTrace() {
    const settings = devTraceSettings();
    devTrace = globalObject.HearthDevTraceStore?.createDevTraceStore?.({
      storage,
      enabled: settings.enabled,
      retainText: settings.retainText
    }) || null;
    return devTrace;
  }
  buildDevTrace();

  /* One finished turn, kept past the tab. Reads the runtime's own public turn and action
     records rather than assembling a parallel account of them, so what is traced is what
     actually happened. Never throws into a turn: a diagnostic that can break a conversation
     is worse than no diagnostic. */
  function recordDevTrace(userText, result) {
    if (!devTrace) return false;
    try {
      return devTrace.recordTurn({
        turnId: result?.turnId || null,
        sessionId: conversation?.getStatus?.()?.sessionId || null,
        model: readKey(INTELLIGENCE_MODEL_KEY) || globalObject.HearthOpenAIResponses?.DEFAULT_MODEL || null,
        turn: result?.turn || null,
        actions: Array.isArray(result?.actions) ? result.actions : [],
        status: result?.turn?.status || result?.status || null,
        userText,
        replyText: result?.text || null
      });
    } catch (e) { return false; }
  }

  function conversationConsent() {
    try {
      const raw = globalObject.localStorage?.getItem(CONVERSATION_CONSENT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.granted === true && parsed.version === CONVERSATION_CONSENT_VERSION ? parsed : null;
    } catch (e) { return null; }
  }

  const intelligenceEndpoint = () => readKey(INTELLIGENCE_ENDPOINT_KEY) || builtIntelligence.endpoint;
  const addressFrom = () => (readKey(INTELLIGENCE_ENDPOINT_KEY) ? 'device' : builtIntelligence.endpoint ? 'build' : null);
  const calendarWritesEnabled = () => readKey(CALENDAR_WRITES_VERIFIED_KEY) === 'device-verified';
  const conversationReady = () => !!intelligenceEndpoint() && !!conversationConsent();

  /* ── What a turn costs ────────────────────────────────────────────────────────────
     `js/agent/turn-cost.js` knows how to price usage and deliberately ships knowing no
     prices, because a wrong per-token rate reports a confident wrong number where an absent
     one reports "unavailable". The rates live under a key rather than in the source for the
     same reason the calendar-write switch does: whoever checked the current price list is
     the one who should be able to set it, without a code change.

       localStorage.setItem('hearth_model_pricing_v1', JSON.stringify({
         'gpt-5.6-terra': { inputPerMillion: 0, cachedInputPerMillion: 0, outputPerMillion: 0,
                            snapshot: '2026-08-30', source: 'openai pricing page' }
       }))

     Until then every cost reads `no_rates_for_model`, and the usage facts are stored anyway
     so any past turn can be repriced once the rates are known. */
  const MODEL_PRICING_KEY = 'hearth_model_pricing_v1';
  function buildPricing() {
    let rates = {};
    try { rates = JSON.parse(readKey(MODEL_PRICING_KEY) || '{}') || {}; } catch (e) { rates = {}; }
    return globalObject.HearthTurnCost?.createPricing?.({ rates }) || null;
  }
  const pricing = buildPricing();

  const intelligenceModel = () => readKey(INTELLIGENCE_MODEL_KEY) || globalObject.HearthOpenAIResponses?.DEFAULT_MODEL || null;
  const accessCode = () => readKey(INTELLIGENCE_ACCESS_KEY)
    || (builtIntelligence.accessCode && intelligenceEndpoint() === builtIntelligence.endpoint ? builtIntelligence.accessCode : '');

  /* The production interpreter: the real Responses adapter, and nothing standing in for it. A
     turn it cannot answer fails and says so; there is no second model to fall back to, because a
     reply from anything else would be Hearth pretending to have understood.

     Wrapped only to remember how the last call failed — status, HTTP status, reason, never a
     body — so the development panel can tell "the access code was refused" from "OpenAI was
     unreachable" from "the model ran out of room". */
  let lastModelFailure = null;
  let lastTurn = null;   // how the last typed or spoken turn ended, for the development panel
  const openAIResponses = globalObject.HearthOpenAIResponses?.createOpenAIResponsesAdapter?.({
    getEndpoint: intelligenceEndpoint,
    getModel: () => intelligenceModel(),
    getAccessCode: accessCode,
    onRequest: detail => trace?.record('model:request', detail)
  }) || null;
  const modelAdapter = openAIResponses ? Object.freeze({
    async respond(request) {
      try { return await openAIResponses.respond(request); }
      catch (error) {
        lastModelFailure = Object.freeze({
          status: String(error?.status || 'model_unavailable'),
          httpStatus: Number.isInteger(error?.httpStatus) ? error.httpStatus : null,
          reason: error?.reason ? String(error.reason).slice(0, 60) : null,
          at: Date.now()
        });
        throw error;
      }
    },
    describeRequestShape: openAIResponses.describeRequestShape
  }) : null;

  /* ── A reply, said in a natural voice ────────────────────────────────────────────
     The same address, the same access code, the same consent: the speech route is the proxy's
     `/speech`. The voice is the one the user chose when they met Hearth, unless someone set
     `hearth_speech_voice_v1` to try another. `natural-voice.js` decides when it is asked, and
     says nothing at all when it cannot be — there is no other voice behind it. */
  function speechVoice() {
    const override = readKey(SPEECH_VOICE_KEY);
    if (override) return override;
    let chosen = null;
    try { chosen = globalObject.HearthPersona?.getVoiceId?.() || null; } catch (e) { chosen = null; }
    return globalObject.HearthVoice?.speechVoiceIdFor?.(chosen) || globalObject.HearthOpenAISpeech?.DEFAULT_VOICE || null;
  }
  const speechModel = () => readKey(SPEECH_MODEL_KEY) || globalObject.HearthOpenAISpeech?.DEFAULT_SPEECH_MODEL || null;
  const speechAdapter = globalObject.HearthOpenAISpeech?.createOpenAISpeechAdapter?.({
    getEndpoint: intelligenceEndpoint,
    getAccessCode: accessCode,
    getModel: () => speechModel(),
    getVoice: speechVoice,
    onRequest: detail => trace?.record('speech:request', detail)
  }) || null;

  /* Set up: in this build, and the conversation has an address and a current consent. */
  const naturalVoiceSetUp = () => !!speechAdapter && !!conversation && conversationReady();
  /* The service just failed to answer at all. The reply to that turn is the notice that it could
     not be reached, already on the screen, and asking the same unreachable service to say it
     would only spend another request on a voice that will not come; for a short while nothing is
     sent to be voiced. */
  const serviceJustUnreachable = () => !!lastTurn && !lastTurn.ok
    && ['model_unavailable', 'model_timeout'].includes(lastTurn.status) && Date.now() - lastTurn.at < 30000;

  /* The host alone, for the development panel: enough to recognise, nothing to copy. */
  const addressHost = address => (String(address || '').match(/^[a-z]+:\/\/([^/?#]+)/i) || [])[1] || null;

  /* The small situation block the model gets for free every turn: today, where the user is,
     and who was just discussed. Everything else about their life is retrieved. */
  function conversationSituation() {
    const context = screenContext();
    const named = ids => uniqueIds(ids).map(byPersonId).filter(Boolean).map(person => String(person.name || '')).filter(Boolean).slice(0, 6);
    const persona = personaForModel();
    return {
      screen: context.route.presentation || context.route.screen,
      visiblePeople: named(context.visible.personIds),
      recentlyDiscussed: named(conversation ? conversation.getFocusPersonIds() : []),
      /* The card the user asked from, with the ids its records can be retrieved by. Ids,
         because a name is what `resolve_person` exists to turn into one, and the card
         already knows which person it meant. */
      ...(context.focus ? {
        focus: {
          headline: context.focus.headline,
          reason: context.focus.reason,
          people: context.focus.personIds.map(byPersonId).filter(Boolean)
            .map(person => ({ id: id(person.id), name: String(person.name || '') })),
          planId: context.focus.planId,
          occurrenceId: context.focus.occurrenceId,
          commitmentId: context.focus.commitmentId
        }
      } : {}),
      /* Read fresh each turn rather than baked into the instruction, so renaming Hearth or
         changing how it should be takes effect on the next sentence rather than the next
         launch. Absent entirely on a build without a persona store. */
      ...(persona.userName ? { user: { name: persona.userName } } : {}),
      ...(persona.hearthName || persona.style ? { hearth: { name: persona.hearthName || undefined, style: persona.style || undefined } } : {}),
      /* A group change this conversation asked the user about and is still holding. */
      ...(openQuestions(typedSessionId).length ? { awaiting: openQuestions(typedSessionId).map(describeQuestion).filter(Boolean) } : {}),
      /* A question the user answered this turn, whose request is still being carried out. */
      ...((answeredQuestions.get(String(typedSessionId)) || []).length ? { finishing: answeredQuestions.get(String(typedSessionId)).map(describeAnswered) } : {})
    };
  }

  /* ── What a turn did, in Hearth's words ─────────────────────────────────────────────
     Composed from the action records by js/agent/turn-receipt.js — never from the model's reply.
     The runtime shows it in place of a reply that claimed more than the receipts do, and the
     conversation sheet shows it under each reply, so what was kept is visible without asking.
     Names are read after the turn, so somebody brought in during it is named. */
  const isReadTool = tool => READ_ACTIONS.includes(tool) || CALENDAR_READS.includes(tool);
  const describeOutcome = actions => {
    const receipts = globalObject.HearthTurnReceipt;
    const outcome = receipts?.describeTurnOutcome?.(actions, {
      nameFor: personId => byPersonId(personId)?.name || '',
      isRead: isReadTool,
      now: Date.now()
    }) || null;
    if (!outcome) return null;
    /* What this turn asked, even when it asked through a lookup. A reply Hearth composes in place
       of the model's must still ask it, or the user would be "answering" a question on the next
       turn that they were never shown. */
    const current = turnOf(typedSessionId);
    const asking = current === null ? [] : openQuestions(typedSessionId)
      .filter(question => question.askedInTurn === current)
      .map(question => receipts.describeQuestion?.(question) || '')
      .filter(text => text && !outcome.lines.some(line => line.text === text));
    if (!asking.length) return outcome;
    return Object.freeze({
      ...outcome,
      lines: Object.freeze([...outcome.lines, ...asking.map(text => Object.freeze({ tone: 'asked', text }))]),
      text: [outcome.text, ...asking].join(' '),
      asked: true
    });
  };
  const TURN_OUTCOMES_KEPT = 24;
  const turnOutcomes = new Map();   // turnId -> outcome, this conversation only
  function keepOutcome(result) {
    if (!result?.turnId) return;
    const outcome = describeOutcome(Array.isArray(result.actions) ? result.actions : []);
    if (!outcome) return;
    turnOutcomes.set(String(result.turnId), outcome);
    for (const key of [...turnOutcomes.keys()]) {
      if (turnOutcomes.size <= TURN_OUTCOMES_KEPT) break;
      turnOutcomes.delete(key);
    }
  }

  conversation = (modelAdapter && globalObject.HearthIntelligenceRuntime && globalObject.HearthInstructions)
    ? globalObject.HearthIntelligenceRuntime.createIntelligenceRuntime({
      actions: sessionActions,
      model: modelAdapter,
      /* Composed per turn, not once here. The persona is the user's — their name, the name
         they gave their Hearth, and how they asked it to be with them — and all three are
         set during the first meeting, after this bridge has already installed. Baked in at
         construction, someone who had just named their Hearth Andie went on being answered
         by something that had never heard the name until the next launch. */
      instructions: () => globalObject.HearthInstructions.withPersona(globalObject.HearthInstructions.CONVERSATION_INSTRUCTIONS, personaForModel()),
      allowedTools: globalObject.HearthInstructions.conversationTools({ calendarWrites: calendarWritesEnabled() }),
      situation: conversationSituation,
      pricing,
      describeOutcome,
      /* The revision guard's two halves. The runtime stamps a turn with the revision it
         started on; when a call comes back stale it refreshes through here and retries once,
         which is the same recovery the realtime coordinator performs by hand. */
      getContextRevision: () => kernel.context.getRevision(),
      refreshContext: reason => kernel.context.refresh({ reason }),
      /* The typed half of session ownership. The runtime opens a conversation the first time
         somebody sends into it and closes it on `end()`; this is where that becomes a working
         set that lives and dies with it.

         Only the typed session is touched here. A voice session open at the same time keeps
         its own, which is the property that makes the two conversations independent rather
         than merely ordered. */
      onSessionChange(nextSessionId) {
        const next = nextSessionId == null ? null : String(nextSessionId);
        if (typedSessionId && typedSessionId !== next) closeSession(typedSessionId);
        typedSessionId = next;
        if (typedSessionId) openSession(typedSessionId);
      },
      onTrace: (stage, detail) => trace?.record(stage, detail)
    })
    : null;

  const HearthIntelligence = Object.freeze({
    consentVersion: CONVERSATION_CONSENT_VERSION,
    isConfigured: () => !!intelligenceEndpoint(),
    /* The address, so the settings row can offer it back for correction. Not a credential:
       the key lives on the endpoint, never here, which is the whole reason for the split. */
    getEndpoint: intelligenceEndpoint,
    needsConsent: () => !!intelligenceEndpoint() && !conversationConsent(),
    isAvailable: () => !!conversation && conversationReady(),
    calendarWritesEnabled,

    /* Where the credential lives, and the promise that goes with it. Hearth talks to an
       endpoint the deployer runs; that endpoint holds the OpenAI key and forwards to the
       Responses API. A key in a shipped client is a published key.

       The address must be `acceptableEndpoint`. An empty one lets go of the address set on this
       device, and a development build goes back to the one it came with.

       `accessCode` is the proxy's, not OpenAI's: printable, no spaces, and let go of whenever
       the address changes so it can never be sent to an address it was not made for. */
    configure({ endpoint = undefined, model = undefined, accessCode: code = undefined, speechModel: voiceModel = undefined, speechVoice: voiceName = undefined } = {}) {
      const givenCode = code === undefined ? undefined : String(code || '').trim();
      if (givenCode && !acceptableAccessCode(givenCode)) return { ok: false, reason: 'invalid_access_code' };
      if (endpoint !== undefined) {
        /* An address pasted after a scheme already typed — "https://https://…" — is the same
           address, and is taken as it. What is left must be a host, not something that merely
           begins with "https://". */
        const value = String(endpoint || '').trim().replace(/^(?:https?:\/\/)+(https?:\/\/)/i, '$1');
        if (value && !acceptableEndpoint(value)) return { ok: false, reason: 'insecure_endpoint' };
        if (value !== intelligenceEndpoint()) writeKey(INTELLIGENCE_ACCESS_KEY, '');
        writeKey(INTELLIGENCE_ENDPOINT_KEY, value);
      }
      if (givenCode !== undefined) writeKey(INTELLIGENCE_ACCESS_KEY, intelligenceEndpoint() ? givenCode : '');
      if (model !== undefined) writeKey(INTELLIGENCE_MODEL_KEY, String(model || '').trim());
      if (voiceModel !== undefined) writeKey(SPEECH_MODEL_KEY, String(voiceModel || '').trim().slice(0, 60));
      if (voiceName !== undefined) writeKey(SPEECH_VOICE_KEY, String(voiceName || '').trim().slice(0, 40));
      return { ok: true, configured: !!intelligenceEndpoint(), addressFrom: addressFrom(), accessCode: !!accessCode(), available: HearthIntelligence.isAvailable() };
    },
    hasAccessCode: () => !!accessCode(),
    grantConsent() {
      writeKey(CONVERSATION_CONSENT_KEY, JSON.stringify({ granted: true, version: CONVERSATION_CONSENT_VERSION, grantedAt: Date.now() }));
      return HearthIntelligence.isAvailable();
    },
    revokeConsent() {
      writeKey(CONVERSATION_CONSENT_KEY, '');
      conversation?.end();
      return false;
    },

    async send(text) {
      if (!conversation) return { ok: false, status: 'unavailable', message: 'Hearth’s intelligence is not part of this build.' };
      if (!intelligenceEndpoint()) return { ok: false, status: 'not_configured', message: 'Hearth has no intelligence endpoint configured yet.' };
      if (!conversationConsent()) return { ok: false, status: 'consent_required', message: 'Hearth needs your agreement before it can send anything.' };
      /* Traced after the turn rather than during it, so a turn that failed is recorded with
         the status that explains why. The three refusals above are deliberately not traced:
         nothing ran, and a trace of a turn that never reached the model would only dilute
         the record with configuration state that `describePolicy` already reports. */
      const turnBeganAt = Date.now();
      /* What the user just said, and what a question still open is holding from before — the
         two things a clue or an answer can be grounded in. Taken before the turn, because the
         turn itself may settle the question that was carrying the earlier words. */
      const carried = openQuestions(typedSessionId).map(question => question.request).filter(Boolean).pop() || null;
      if (typedSessionId) answeredQuestions.delete(String(typedSessionId));
      typedTurn = { serial: typedTurn.serial + 1, text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1000), carried: carried ? carried.slice() : null };
      const result = await conversation.send(text);
      const failedCall = !result?.ok && lastModelFailure && lastModelFailure.at >= turnBeganAt ? lastModelFailure : null;
      lastTurn = Object.freeze({
        ok: !!result?.ok,
        status: result?.ok ? 'answered' : String(result?.status || 'unknown'),
        httpStatus: failedCall ? failedCall.httpStatus : null,
        reason: failedCall ? failedCall.reason : null,
        saved: !!result?.saved,
        at: Date.now()
      });
      if (result?.ok) letGoOfUnansweredQuestions(typedSessionId, turnBeganAt);
      /* A turn that failed showed the user an error, not its questions. Holding them would let the
         next sentence — perhaps the same one, sent again — be read as an answer to something the
         user never saw asked. */
      else if (typedSessionId) replaceQuestions(typedSessionId, openQuestions(typedSessionId).filter(question => question.askedInTurn !== typedTurn.serial || !!result?.saved));
      keepOutcome(result);
      recordDevTrace(text, result);
      return result;
    },
    /* Answering a held action. The token comes from the runtime's own record — the model has
       never seen one — so this is a person approving, which is the only kind that counts. */
    approve: actionId => conversation
      ? conversation.resolvePending(actionId, 'approve', kernel.confirmations)
      : Promise.resolve({ ok: false, status: 'unavailable' }),
    reject: actionId => conversation
      ? conversation.resolvePending(actionId, 'reject', kernel.confirmations)
      : Promise.resolve({ ok: false, status: 'unavailable' }),

    begin: () => { turnOutcomes.clear(); return conversation?.begin() || null; },
    end: () => { turnOutcomes.clear(); return conversation?.end() || false; },
    /* What one turn kept, waited on, and could not save — from its receipts. The conversation
       sheet draws it under that turn's reply. */
    getTurnOutcome: turnId => turnOutcomes.get(String(turnId)) || null,
    getStatus: () => Object.freeze({
      configured: !!intelligenceEndpoint(),
      consented: !!conversationConsent(),
      available: HearthIntelligence.isAvailable(),
      calendarWrites: calendarWritesEnabled(),
      accessCode: !!accessCode(),
      model: intelligenceModel(),
      ...(conversation ? conversation.getStatus() : { sessionId: null, busy: false, turns: 0, pending: [], actions: [] })
    }),
    getPendingActions: () => conversation?.getPendingActions() || [],
    getTranscript: () => conversation?.getTranscript() || [],
    getAvailableToolNames: () => conversation?.getAvailableToolNames() || [],

    /* A reply said aloud in a natural voice — through the same address, access code and consent
       as the conversation, and only while all three are in place. Handed the words
       `spoken-replies.js` chose, it returns audio and nothing else: it cannot see a turn, a
       store or a tool. */
    speech: Object.freeze({
      isReady: () => naturalVoiceSetUp() && !serviceJustUnreachable(),
      whyNotReady: () => (!naturalVoiceSetUp() ? 'natural_voice_not_set_up' : serviceJustUnreachable() ? 'service_just_unreachable' : null),
      synthesize(text, options) {
        if (!naturalVoiceSetUp()) {
          return Promise.reject(Object.assign(new Error('The natural voice is not set up.'), { status: 'speech_not_configured' }));
        }
        return speechAdapter.synthesize(text, options);
      }
    }),

    /* How this Hearth is set up to think and to speak, for the development panel and the
       inspector. Whether each thing is set, and the host it talks to — never the access code,
       never a full address. */
    describeSetup: () => Object.freeze({
      thinking: Object.freeze({
        interpreter: openAIResponses ? 'openai-responses' : 'none',
        address: addressHost(intelligenceEndpoint()),
        addressFrom: addressFrom(),
        model: intelligenceModel(),
        accessCode: accessCode() ? 'set' : 'not set',
        consented: !!conversationConsent(),
        available: HearthIntelligence.isAvailable(),
        lastTurn
      }),
      voice: Object.freeze({
        natural: !speechAdapter ? 'not in this build'
          : !naturalVoiceSetUp() ? 'not set up'
            : serviceJustUnreachable() ? 'resting — the service just didn’t answer' : 'ready',
        model: speechModel(),
        voice: speechVoice()
      })
    })
  });

  globalObject.HearthIntelligence = HearthIntelligence;

  /* A development window onto why the agent did what it did. Read-only, held in memory
     only, and not wired to any user-facing surface — internal reasons are for whoever is
     fixing Hearth, never for the person using it. */
  globalObject.HearthAgentInspector = Object.freeze({
    turns: () => trace?.list() || [],
    lastTurn: () => trace?.last() || null,
    describeTurn: turnId => trace?.describe(turnId) || '',
    /* Which interpreter and voice this Hearth is using, whether each is set up, how the last turn
       ended, and which voice said the last reply — the first thing to read when a device test
       does something unexpected. */
    setup: () => ({
      ...HearthIntelligence.describeSetup(),
      lastSpokenReply: typeof globalObject.hearthLastVoiceReport === 'function' ? globalObject.hearthLastVoiceReport() : null
    }),
    /* The durable trace and its switch. `policy()` is first on purpose: enabling this has a
       privacy cost, and what the store is currently holding — and under which promises —
       should be readable before anything is believed about it. */
    devTrace: Object.freeze({
      policy: () => devTrace?.describePolicy() || null,
      records: () => devTrace?.all() || [],
      /* One turn as a few readable lines. The whole point of Phase 4: what it retrieved, what
         it spent, how long it took and why, without expanding four nested objects by hand. */
      describe: turnId => devTrace?.describeTurn(turnId) || '',
      /* Which rates are loaded, if any. First question to ask of any cost figure. */
      pricing: () => pricing?.describe() || null,
      clear: () => devTrace?.clear() || false,
      /* `retainText` keeps the sentence that caused a misclassification, which is sometimes
         the only way to diagnose one. Separate, explicit, and stamped onto every record it
         touches, so a store holding text can never be mistaken for one that does not. */
      enable: ({ retainText = false } = {}) => {
        writeKey(DEV_TRACE_ENABLED_KEY, JSON.stringify({ enabled: true, retainText: retainText === true }));
        return buildDevTrace()?.describePolicy() || null;
      },
      disable: () => {
        writeKey(DEV_TRACE_ENABLED_KEY, '');
        return buildDevTrace()?.describePolicy() || null;
      }
    }),
    /* Session-scoped working state, per conversation rather than as one heap. `owner` is the
       question a reader actually has — a session belonging to neither transport is one that
       reached a tool without announcing itself, which is worth being able to see. */
    sessions: () => [...workingSets].map(([sessionId, set]) => ({
      sessionId,
      owner: sessionId === typedSessionId ? 'typed' : sessionId === voiceSessionId ? 'voice' : 'unattributed',
      executing: sessionId === executingSessionId,
      ...(set.describe() || {})
    })),
    typedSessionId: () => typedSessionId,
    voiceSessionId: () => voiceSessionId,
    notes: personId => (personId == null ? (lifeContextStore?.active() || []) : (lifeContextStore?.forPerson(personId) || [])),
    interactions: personId => occurrenceStore()?.interactions(personId) || [],
    commitments: personId => (personId == null ? (commitmentStore?.all() || []) : (commitmentStore?.forPerson(personId) || [])),
    aliases: personId => identityStore?.listAliases(personId) || [],
    /* Everything one conversational moment wrote, across every store, keyed by the id that
       makes it undoable as one. The question a developer actually asks after a bad turn is
       "what did that sentence do", and answering it used to mean reading four stores. */
    moment: mutationId => ({
      mutationId: String(mutationId),
      notes: lifeContextStore?.byMutationId(mutationId) || [],
      interactions: occurrenceStore()?.byMutationId(mutationId) || [],
      commitments: commitmentStore?.byMutationId(mutationId) || [],
      memories: globalObject.HearthMemories?.byMutationId?.(mutationId) || []
    }),
    /* One noticing run, as the surface would see it: which canonical records were considered,
       what each became, and why anything went quiet. Built here rather than read off Tending
       so it can be asked for from a console without a screen being open, and structural only —
       ids, dates and decisions, never the sentence a candidate came from. */
    noticing: () => noticing()?.describe() || null,
    planLinks: () => (occurrenceStore()?.all() || []).map(occurrence => ({
      occurrenceId: occurrence.id,
      legacyPlanId: occurrence.legacyPlanId,
      lifecycleStatus: occurrence.lifecycleStatus,
      occurredAt: occurrence.occurredAt,
      link: globalObject.HearthCalendarStack?.links?.forOccurrence(occurrence.id) || null
    }))
  });

  /* Adopt whatever was already true at install: a transport declared before this file
     ran, and the consent the user gave on an earlier launch. Neither is enough on its
     own — `configuredTransport()` still requires both — so this restores the session
     without weakening the gate. */
  remoteConfiguration = {
    transport: globalObject.HearthRealtimeTransport || null,
    consent: storedConsent()
  };

  void kernel.context.refresh({ reason: 'bridge-ready', force: true });
})(typeof window !== 'undefined' ? window : globalThis, typeof document !== 'undefined' ? document : null);
