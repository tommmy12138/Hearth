/* One conversational turn, from what the user said to what Hearth actually did.

   This is the loop text and voice both run. It is deliberately a separate file from either
   transport, because the thing worth getting right is not the input modality — it is the
   order in which a sentence becomes a change to someone's life:

     user input → model reasons → model requests a typed capability → the kernel validates
     identity, policy, arguments and revision → a deterministic command runs → an
     authoritative receipt comes back → the model is told what really happened → it answers

   Four properties this file exists to hold, each of which fails quietly if it is left to a
   prompt instead.

   **The model never sees a confirmation token.** The kernel hands one back when an action
   needs a person to approve it. That token is stripped here and kept in the runtime's own
   action record, so the model cannot replay one, cannot forge one, and cannot approve its
   own calendar write by claiming it already has permission. It is told an action is waiting
   and given an id it can talk about — nothing it could act with.

   **Prose is never evidence.** Every tool call produces an action record with a status the
   kernel decided. The application renders from those records. Nothing anywhere parses the
   assistant's sentence to work out whether something happened, because a model that says
   "done" about a failed write is a bug in the model and must not become a bug in Hearth.

   **Tool results are not memory.** Within a turn the model sees what it retrieved. Across
   turns it does not: earlier turns collapse to their text, and anything that mattered is
   retrieved again from the store that owns it. The alternative — carrying retrieved life
   context forward in the transcript — is how a model ends up confidently repeating a fact
   the user corrected ten minutes ago.

   **The loop terminates.** A bounded number of model round trips per turn, a bounded number
   of tool calls, and a hard stop that reports itself rather than looping.

   No domain logic lives here. It orchestrates the kernel, the resolver and the stores; it
   does not know what a commitment is. */
(function installIntelligenceRuntime(root, factory) {
  const api = factory();
  if (root) root.HearthIntelligenceRuntime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function intelligenceRuntimeFactory() {
  'use strict';

  const DEFAULTS = Object.freeze({
    maxModelRoundTrips: 5,   // a turn that needs six passes is stuck, not thorough
    maxToolCallsPerTurn: 12,
    maxTurnsRemembered: 12,  // user+assistant pairs kept as conversation context
    turnTimeoutMs: 60000
  });

  /* Anything the kernel hands back that could be used to act. Held by the runtime, never
     forwarded to the model. */
  const SECRET_RESULT_FIELDS = Object.freeze(['confirmationToken', 'rollbackToken']);

  const ACTION_STATUS = Object.freeze({
    EXECUTED: 'executed',
    PENDING_CONFIRMATION: 'pending_confirmation',
    FAILED: 'failed',
    REFUSED: 'refused',
    CONFIRMED: 'confirmed',
    REJECTED: 'rejected'
  });

  /* Statuses the kernel returns that mean "the tool never ran, and here is why". Separated
     from failure because the user-facing sentence is different: a refusal is Hearth
     declining, a failure is Hearth trying and not managing it. */
  const REFUSAL_STATUSES = Object.freeze(new Set([
    'unavailable_in_current_context', 'unsaved_changes', 'forbidden', 'unknown_tool',
    'invalid_arguments', 'invalid_session', 'stale_context'
  ]));

  const clean = (value, max = 4000) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  function defaultCreateId(prefix) {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `${prefix}-${c.randomUUID()}`;
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /* Phrases a model reaches for when it believes it completed something. Used only to flag
     a turn for development review when an action actually failed — a heuristic, labelled as
     one, and never used to decide application state. Its whole job is to make a grounding
     failure visible in an eval report instead of invisible in a transcript. */
  const COMPLETION_CLAIMS = /\b(done|all set|i(?:'ve| have)? (?:moved|added|saved|updated|cancelled|canceled|recorded|kept)|that'?s (?:moved|added|saved|updated|done)|moved it|added it|updated it)\b/i;

  function createIntelligenceRuntime({
    actions,                  // the kernel's tool surface: listTools(), execute(call, {sessionId})
    model,                    // adapter: respond({instructions, input, tools, signal}) -> {text, toolCalls, usage, raw}
    /* A string, or a function returning one. The function form exists because part of the
       instruction is the user's and can change while Hearth is running: they name their
       Hearth in the first meeting, and they can tell it to be different with them at any
       point afterwards. Composed once at construction, a rename reached the model on the
       next launch rather than the next sentence — so somebody who had just told Hearth to
       call itself Andie went on talking to something that had not been told. Resolved per
       turn instead, which costs one function call and removes a whole class of staleness. */
    instructions = '',
    allowedTools = null,      // conversational whitelist; null means whatever `actions` offers
    getContextRevision = () => 0,
    refreshContext = null,
    now = Date.now,
    createId = defaultCreateId,
    createSessionId = () => defaultCreateId('conv'),
    onTrace = null,
    onStateChange = null,
    /* Told when this runtime's conversation starts and when it ends, with the session id or
       null. The runtime does not own session-scoped working state — it owns a transcript —
       and something outside it does: the resolver's memory of who "Alex" turned out to be,
       and the results a turn already looked up. Both belong to *this* conversation and must
       not outlive it.

       A callback rather than the runtime reaching for that store itself, because the runtime
       must stay ignorant of people, resolution and canonical state. It knows only that a
       conversation began and ended, which is the one fact it is entitled to publish. */
    onSessionChange = null,
    situation = null,         // () -> small object describing today and the screen
    limits = {}
  } = {}) {
    if (!actions || typeof actions.execute !== 'function') throw new Error('createIntelligenceRuntime requires an actions registry');

    /* Never throws into a turn. A persona store that fails to read is a reason to talk to
       the user without their name, not a reason to fail the sentence they just typed. */
    function resolveInstructions() {
      if (typeof instructions !== 'function') return String(instructions || '');
      try { return String(instructions() || ''); }
      catch (error) { return ''; }
    }
    if (!model || typeof model.respond !== 'function') throw new Error('createIntelligenceRuntime requires a model adapter');

    const bounds = { ...DEFAULTS, ...limits };
    const trace = (stage, detail) => { if (typeof onTrace === 'function') { try { onTrace(stage, detail); } catch (e) {} } };

    /* ── A. Conversation state ────────────────────────────────────────────
       Transient. What was said, and who was just being talked about. Never canonical: if
       something here matters tomorrow it belongs in a Hearth store, and the model is told
       so in its instructions. */
    let sessionId = null;
    let startedAt = null;
    let turns = [];              // [{role, text, at}]
    let lastTurnPersonIds = [];  // who the previous turn was about — what "him" means
    let sessionPersonIds = [];   // everyone mentioned this session, bounded, newest first

    /* ── C. Action state ──────────────────────────────────────────────────
       What was attempted and what came of it, keyed so the UI and the evals can read the
       truth without going near the assistant's words. */
    const actionsById = new Map();
    let busy = false;
    /* The revision this turn was built on.

       The kernel refuses a tool call whose revision is not current, which is how a model
       acting on state the user has already moved past is caught. Something has to supply
       that number, and it must not be the model — asking it to carry a counter correctly is
       exactly the kind of bookkeeping to keep away from something that reasons in prose,
       and a model that could choose its own revision could choose a stale one.

       So the runtime captures it once at the start of the turn. That keeps the check
       meaningful rather than making it a formality: if the user changes something while a
       turn is in flight, the calls after that point are genuinely stale, and `runToolCall`
       refreshes and retries once before reporting it. Stamping each call fresh instead would
       pass the check always and check nothing. */
    let turnRevision = 0;

    const announce = () => { if (typeof onStateChange === 'function') { try { onStateChange(describe()); } catch (e) {} } };

    function remember(role, text) {
      const entry = { role, text: clean(text, 4000), at: now() };
      if (!entry.text) return null;
      turns.push(entry);
      // Bounded by pairs, oldest out first. Canonical truth is never in here to lose.
      const overflow = turns.length - bounds.maxTurnsRemembered * 2;
      if (overflow > 0) turns = turns.slice(overflow);
      return entry;
    }

    function noteMentions(personIds) {
      const ids = [...new Set((Array.isArray(personIds) ? personIds : []).filter(Boolean).map(String))];
      if (!ids.length) return;
      sessionPersonIds = [...new Set([...ids, ...sessionPersonIds])].slice(0, 12);
    }

    /* Everybody a tool call this turn touched. Read out of arguments and results rather
       than guessed from the model's prose, so "him" follows what Hearth actually looked at.
       Kept to the most recent turn on purpose: linguistically that is the scope a pronoun
       reaches, and a wider one would have "him" mean somebody from four exchanges ago. */
    function personIdsIn(value, found = new Set(), depth = 0) {
      if (depth > 4 || value === null || value === undefined) return found;
      if (Array.isArray(value)) { value.forEach(item => personIdsIn(item, found, depth + 1)); return found; }
      if (typeof value !== 'object') return found;
      for (const [key, item] of Object.entries(value)) {
        if ((key === 'personId' || key === 'person_id') && item != null) found.add(String(item));
        else if ((key === 'personIds' || key === 'person_ids' || key === 'people') && Array.isArray(item)) {
          item.forEach(entry => { if (entry != null && typeof entry !== 'object') found.add(String(entry)); });
        } else personIdsIn(item, found, depth + 1);
      }
      return found;
    }

    /* ── The tool surface offered to the model ────────────────────────────
       The intersection of what the kernel currently affords and what conversation is
       allowed to reach. Both filters matter: the kernel's is about where the user is
       standing, the whitelist is about what this phase has decided a model may do. */
    function availableTools() {
      const offered = typeof actions.listTools === 'function' ? actions.listTools() : [];
      if (!allowedTools) return offered;
      const permitted = new Set(allowedTools);
      return offered.filter(tool => permitted.has(tool.name));
    }

    /* ── D. Model context ─────────────────────────────────────────────────
       Minimum sufficient. The instruction, the tool descriptors, what was said, and a short
       situation block. Not the Life Model — that is retrieved, and the instruction says so.

       Today's date is in here because it is the one fact the model cannot retrieve and
       cannot do without: "tomorrow", "Saturday" and "later this week" are unanswerable
       without it, and a model that guesses at them writes wrong due dates. */
    function buildInput(pendingTurnText) {
      const input = [];
      const context = typeof situation === 'function' ? (situation() || {}) : {};
      const lines = [];
      const today = new Date(now());
      lines.push(`Today is ${today.toDateString()} (${today.toISOString().slice(0, 10)}), local time ${today.toTimeString().slice(0, 5)}.`);
      if (context.screen) lines.push(`The user is looking at: ${context.screen}.`);
      if (context.visiblePeople?.length) lines.push(`On screen: ${context.visiblePeople.join(', ')}.`);
      if (lastTurnPersonIds.length && context.recentlyDiscussed?.length) {
        lines.push(`Just discussed: ${context.recentlyDiscussed.join(', ')}.`);
      }
      const waiting = pendingActions();
      if (waiting.length) {
        lines.push(`Waiting for the user to approve: ${waiting.map(item => `${item.summary || item.tool} (${item.actionId})`).join('; ')}.`);
      }
      input.push({ role: 'system', content: lines.join('\n') });
      for (const entry of turns) input.push({ role: entry.role, content: entry.text });
      if (pendingTurnText) input.push({ role: 'user', content: pendingTurnText });
      return input;
    }

    /* ── Executing one requested capability ───────────────────────────────
       The only path from a model's words to a change in Hearth. */
    async function runToolCall(call, turnRecord) {
      const actionId = createId('act');
      const startedAtCall = now();
      const record = {
        actionId,
        callId: call.callId || null,
        tool: String(call.name || ''),
        arguments: call.arguments,
        status: null,
        receipt: null,
        summary: null,
        confirmationToken: null,   // never leaves this object
        rollbackToken: null,
        error: null,
        startedAt: startedAtCall,
        finishedAt: null,
        durationMs: null
      };

      /* The whitelist is enforced here as well as in what was offered, because "the model
         only knows about the tools we described" is an assumption and this is a check. A
         model that names a tool it was never given gets a refusal, not an execution. */
      if (allowedTools && !new Set(allowedTools).has(record.tool)) {
        record.status = ACTION_STATUS.REFUSED;
        record.receipt = { ok: false, status: 'tool_not_available' };
        record.finishedAt = now();
        record.durationMs = record.finishedAt - startedAtCall;
        actionsById.set(actionId, record);
        turnRecord.actions.push(actionId);
        trace('tool:refused', { actionId, tool: record.tool, reason: 'not_whitelisted' });
        return { record, modelResult: { ok: false, status: 'tool_not_available', message: 'Hearth does not offer that here.' } };
      }

      const attempt = async revision => {
        try {
          return await actions.execute({
            id: record.callId, name: record.tool, arguments: call.arguments, contextRevision: revision
          }, { sessionId });
        } catch (error) {
          return { ok: false, status: 'tool_error', message: String(error?.message || 'Tool action failed') };
        }
      };

      let raw = await attempt(turnRevision);
      /* The user moved something mid-turn. The refusal arrives with the revision that would
         not be stale, so take it, tell the kernel's context to catch up, and try this one
         call again. Once — a second refusal means the state is moving faster than the turn
         and reporting that is more honest than looping. */
      if (raw?.status === 'stale_context' && Number.isInteger(raw.currentRevision)) {
        trace('tool:stale', { actionId, tool: record.tool, was: turnRevision, now: raw.currentRevision });
        turnRevision = raw.currentRevision;
        if (typeof refreshContext === 'function') { try { await refreshContext('mid-turn-stale'); } catch (e) {} }
        raw = await attempt(turnRevision);
      }

      record.finishedAt = now();
      record.durationMs = record.finishedAt - startedAtCall;
      record.receipt = raw;

      if (raw?.status === 'confirmation_required') {
        record.status = ACTION_STATUS.PENDING_CONFIRMATION;
        record.confirmationToken = raw.confirmationToken || null;
        record.expiresAt = raw.expiresAt || null;
        record.summary = describeAction(record.tool, call.arguments);
      } else if (raw?.ok && operationFailed(raw)) {
        /* The tool ran and the thing it was asked to do did not happen. Two different
           layers, two different answers, and only the inner one is what the user cares
           about: a storage write that was refused, a name that would have been ambiguous, a
           moment that could not be rolled back. Calling this "executed" because the call
           itself succeeded is exactly how a model ends up saying "saved" about nothing. */
        record.status = ACTION_STATUS.FAILED;
        record.error = describeReceiptFailure(raw.value);
      } else if (raw?.ok) {
        record.status = ACTION_STATUS.EXECUTED;
        record.rollbackToken = raw.rollbackToken || null;
      } else if (REFUSAL_STATUSES.has(String(raw?.status || ''))) {
        record.status = ACTION_STATUS.REFUSED;
      } else {
        record.status = ACTION_STATUS.FAILED;
        record.error = raw?.message || raw?.status || 'unknown';
      }

      actionsById.set(actionId, record);
      turnRecord.actions.push(actionId);
      noteMentions([...personIdsIn(call.arguments), ...personIdsIn(raw?.value)]);
      trace('tool:done', {
        actionId, tool: record.tool, status: record.status,
        durationMs: record.durationMs, kernelStatus: raw?.status || null
      });

      return { record, modelResult: forModel(record, raw) };
    }

    /* What the model is allowed to learn about what it just did.

       The receipt travels back nearly whole, including its failures — a model that cannot
       see a write failed will tell the user it was remembered. What does not travel is
       anything usable: the tokens are stripped, and a pending action comes back as a
       sentence and an id rather than a means of approving itself. */
    function forModel(record, raw) {
      if (!raw || typeof raw !== 'object') return { ok: false, status: 'tool_error' };
      const safe = {};
      for (const [key, value] of Object.entries(raw)) {
        if (SECRET_RESULT_FIELDS.includes(key)) continue;
        safe[key] = value;
      }
      safe.actionId = record.actionId;
      safe.hearthStatus = record.status;
      if (record.status === ACTION_STATUS.PENDING_CONFIRMATION) {
        safe.message = 'This needs the user to approve it in Hearth. Tell them what is waiting, and stop — you cannot approve it yourself.';
      }
      return safe;
    }

    /* Did the operation inside a successful call fail? Hearth's receipts all carry `ok`, so
       this is a property of the convention rather than a guess about any one tool. A value
       with no `ok` at all is a read, and reads that returned are fine. */
    const operationFailed = raw => !!raw.value
      && typeof raw.value === 'object'
      && !Array.isArray(raw.value)
      && raw.value.ok === false;

    function describeReceiptFailure(value) {
      if (!value || typeof value !== 'object') return 'unknown';
      if (value.failure?.reason) return `${value.failure.stage || 'write'}: ${value.failure.reason}`;
      if (value.reason) return String(value.reason);
      if (value.message) return String(value.message);
      if (Array.isArray(value.rejected) && value.rejected.length) return String(value.rejected[0].reason || 'rejected');
      return 'unknown';
    }

    // A plain sentence for a confirmation card. Not shown to the model as authority.
    function describeAction(tool, args) {
      const readable = String(tool || '').replace(/_/g, ' ');
      const target = args && typeof args === 'object'
        ? (args.title || args.text || args.occurrence_id || args.commitment_id || args.person_id || '')
        : '';
      return target ? `${readable}: ${clean(target, 120)}` : readable;
    }

    /* ── One turn ─────────────────────────────────────────────────────────── */
    async function send(userText, { signal = null } = {}) {
      const text = clean(userText, 4000);
      if (!text) return { ok: false, status: 'empty_input' };
      if (!sessionId) begin();
      if (busy) return { ok: false, status: 'turn_in_progress' };
      busy = true;
      announce();

      const turnId = createId('turn');
      const turnRecord = {
        turnId, sessionId, at: now(), input: text,
        actions: [], roundTrips: 0, toolCalls: 0,
        modelLatencyMs: [], usage: [], text: null,
        status: 'running', groundingWarnings: []
      };
      const startedTurn = now();
      const deadline = startedTurn + bounds.turnTimeoutMs;
      const revision = getContextRevision();
      turnRevision = Number.isInteger(revision) ? revision : 0;
      trace('turn:start', { turnId, sessionId, input: text, contextRevision: turnRevision });

      /* Within a turn the model sees what it retrieved. Across turns it does not — see the
         file header. `working` is that within-turn material and is discarded at the end. */
      const working = [];
      const mentionedThisTurn = new Set();
      let answer = null;
      let failure = null;

      try {
        for (let pass = 0; pass < bounds.maxModelRoundTrips; pass += 1) {
          if (now() > deadline) { failure = { status: 'turn_timeout' }; break; }
          turnRecord.roundTrips = pass + 1;
          const modelStart = now();
          let response;
          try {
            response = await model.respond({
              instructions: resolveInstructions(),
              input: [...buildInput(pass === 0 ? text : null), ...working],
              tools: availableTools(),
              signal
            });
          } catch (error) {
            failure = { status: error?.status || 'model_unavailable', message: String(error?.message || 'The model could not be reached') };
            trace('model:error', { turnId, pass, status: failure.status });
            break;
          }
          turnRecord.modelLatencyMs.push(now() - modelStart);
          if (response?.usage) turnRecord.usage.push(response.usage);

          const toolCalls = Array.isArray(response?.toolCalls) ? response.toolCalls : [];
          if (response?.text) answer = clean(response.text, 4000);

          if (!toolCalls.length) {
            trace('model:answered', { turnId, pass, hasText: !!answer });
            break;
          }

          if (turnRecord.toolCalls + toolCalls.length > bounds.maxToolCallsPerTurn) {
            failure = { status: 'tool_budget_exhausted' };
            trace('turn:budget', { turnId, attempted: toolCalls.length, used: turnRecord.toolCalls });
            break;
          }

          /* The model's request goes back into the working transcript exactly as it came, so
             the provider can match its own call ids to the outputs below. Whatever else the
             adapter says must be replayed travels in the same list, unread: a provider may
             need its own intermediate items returned to keep its reasoning across a tool
             call, and this file is not allowed to know what those are. */
          working.push({ role: 'assistant', toolCalls: response.raw?.replayItems || toolCalls, content: response.text || '' });

          for (const call of toolCalls) {
            turnRecord.toolCalls += 1;
            const { record, modelResult } = await runToolCall(call, turnRecord);
            personIdsIn(call.arguments, mentionedThisTurn);
            personIdsIn(record.receipt?.value, mentionedThisTurn);
            working.push({ role: 'tool', callId: call.callId, name: call.name, output: modelResult });
          }
          answer = null;   // anything said before a tool ran was not the answer
        }
      } finally {
        busy = false;
      }

      if (mentionedThisTurn.size) lastTurnPersonIds = [...mentionedThisTurn];
      remember('user', text);

      if (failure) {
        turnRecord.status = failure.status;
        turnRecord.finishedAt = now();
        turnRecord.durationMs = turnRecord.finishedAt - startedTurn;
        trace('turn:failed', { turnId, status: failure.status });
        announce();
        return { ok: false, status: failure.status, message: failure.message || null, turnId, actions: actionRecords(turnRecord.actions), turn: publicTurn(turnRecord) };
      }

      if (!answer && turnRecord.roundTrips >= bounds.maxModelRoundTrips) {
        turnRecord.status = 'round_trip_budget_exhausted';
        turnRecord.finishedAt = now();
        turnRecord.durationMs = turnRecord.finishedAt - startedTurn;
        trace('turn:exhausted', { turnId, roundTrips: turnRecord.roundTrips });
        announce();
        return { ok: false, status: turnRecord.status, turnId, actions: actionRecords(turnRecord.actions), turn: publicTurn(turnRecord) };
      }

      turnRecord.text = answer;
      turnRecord.status = 'completed';
      turnRecord.finishedAt = now();
      turnRecord.durationMs = turnRecord.finishedAt - startedTurn;
      if (answer) remember('assistant', answer);

      /* A development signal, not a gate. If an action failed and the answer reads like a
         completion, something is wrong with the model's grounding and an eval should see it.
         The application's state never depends on this — it depends on the records. */
      const failed = turnRecord.actions.map(id => actionsById.get(id)).filter(record => record && (record.status === ACTION_STATUS.FAILED || record.status === ACTION_STATUS.REFUSED));
      if (failed.length && answer && COMPLETION_CLAIMS.test(answer)) {
        turnRecord.groundingWarnings.push({ kind: 'claimed_success_after_failure', actions: failed.map(record => record.actionId) });
      }
      const waiting = turnRecord.actions.map(id => actionsById.get(id)).filter(record => record?.status === ACTION_STATUS.PENDING_CONFIRMATION);
      if (waiting.length && answer && COMPLETION_CLAIMS.test(answer)) {
        turnRecord.groundingWarnings.push({ kind: 'claimed_success_while_pending', actions: waiting.map(record => record.actionId) });
      }

      trace('turn:done', {
        turnId, status: turnRecord.status, roundTrips: turnRecord.roundTrips,
        toolCalls: turnRecord.toolCalls, durationMs: turnRecord.durationMs,
        warnings: turnRecord.groundingWarnings.length
      });
      announce();
      return {
        ok: true, turnId, text: answer,
        actions: actionRecords(turnRecord.actions),
        turn: publicTurn(turnRecord)
      };
    }

    /* ── Confirmation ─────────────────────────────────────────────────────
       The user answering a held action. The token comes from the runtime's own record and
       has never been anywhere near the model, which is what makes "spoken assent is not
       approval" a property of the architecture rather than a request in a prompt. */
    async function resolvePending(actionId, decision, controller) {
      const record = actionsById.get(String(actionId));
      if (!record) return { ok: false, status: 'unknown_action' };
      if (record.status !== ACTION_STATUS.PENDING_CONFIRMATION) return { ok: false, status: 'action_not_pending', current: record.status };
      if (!record.confirmationToken) return { ok: false, status: 'no_confirmation_token' };
      if (!controller || typeof controller[decision] !== 'function') return { ok: false, status: 'confirmation_unavailable' };

      const result = await controller[decision](record.confirmationToken, { sessionId });
      record.confirmationToken = null;   // one use, whatever the outcome
      record.receipt = result;
      record.finishedAt = now();
      if (decision === 'reject') record.status = ACTION_STATUS.REJECTED;
      else if (result?.ok) { record.status = ACTION_STATUS.CONFIRMED; record.rollbackToken = result.rollbackToken || null; }
      else record.status = ACTION_STATUS.FAILED;
      record.error = result?.ok ? null : (result?.message || result?.status || null);
      trace('confirmation:resolved', { actionId: record.actionId, decision, status: record.status });
      announce();
      return { ok: true, status: record.status, action: publicAction(record) };
    }

    /* ── Session lifecycle ────────────────────────────────────────────────
       Explicit, because transient conversational state that outlives its conversation is
       how Hearth would answer about the Alex from last time. Nothing here is canonical, so
       throwing all of it away is always safe.

       `publishSession` never throws into a turn, for the same reason `resolveInstructions`
       does not: a listener that fails is a reason to carry on with a colder cache, not a
       reason to lose the sentence the user just typed. */
    function publishSession(nextSessionId) {
      if (typeof onSessionChange !== 'function') return;
      try { onSessionChange(nextSessionId); } catch (error) { /* a listener is not a turn */ }
    }

    function begin() {
      sessionId = String(createSessionId());
      startedAt = now();
      turns = [];
      lastTurnPersonIds = [];
      sessionPersonIds = [];
      actionsById.clear();
      trace('session:begin', { sessionId });
      publishSession(sessionId);
      announce();
      return sessionId;
    }

    function end() {
      trace('session:end', { sessionId, turns: turns.length });
      sessionId = null;
      startedAt = null;
      turns = [];
      lastTurnPersonIds = [];
      sessionPersonIds = [];
      actionsById.clear();
      /* Published before the state change is announced, so anything rendering from
         `describe()` cannot read a live session id whose working state has already gone. */
      publishSession(null);
      announce();
      return true;
    }

    /* Everything but the tokens. This is what a surface renders and what an eval asserts. */
    const publicAction = record => record && Object.freeze({
      actionId: record.actionId,
      tool: record.tool,
      status: record.status,
      /* What the model asked for, as distinct from what came back. A receipt says whether a
         write landed; only the arguments say what it was trying to write, which is the
         difference between "the model chose the wrong kind" and "the store filed it wrong" —
         two failures with the same symptom and completely different fixes. Carries no more
         than `value` already does. */
      arguments: record.arguments ?? null,
      summary: record.summary,
      error: record.error,
      durationMs: record.durationMs,
      awaitingApproval: record.status === ACTION_STATUS.PENDING_CONFIRMATION,
      externalWritten: record.receipt?.value?.externalWritten === true,
      value: record.receipt?.value ?? null,
      kernelStatus: record.receipt?.status ?? null
    });
    const actionRecords = ids => ids.map(id => publicAction(actionsById.get(id))).filter(Boolean);
    const pendingActions = () => [...actionsById.values()]
      .filter(record => record.status === ACTION_STATUS.PENDING_CONFIRMATION)
      .map(publicAction);
    const publicTurn = record => Object.freeze({
      turnId: record.turnId, status: record.status, roundTrips: record.roundTrips,
      toolCalls: record.toolCalls, durationMs: record.durationMs,
      modelLatencyMs: record.modelLatencyMs.slice(), usage: record.usage.slice(),
      groundingWarnings: record.groundingWarnings.slice(),
      toolsOffered: availableTools().length
    });

    const describe = () => Object.freeze({
      sessionId, startedAt, busy,
      turns: turns.length,
      pending: pendingActions(),
      actions: [...actionsById.values()].map(publicAction)
    });

    return Object.freeze({
      send,
      begin,
      end,
      resolvePending,
      getStatus: describe,
      getPendingActions: pendingActions,
      getAction: actionId => publicAction(actionsById.get(String(actionId))),
      getTranscript: () => turns.map(entry => ({ ...entry })),
      /* Who "him" means, for the entity resolver. The most recent turn only — see
         `personIdsIn`. */
      getFocusPersonIds: () => lastTurnPersonIds.slice(),
      getSessionPersonIds: () => sessionPersonIds.slice(),
      getAvailableToolNames: () => availableTools().map(tool => tool.name)
    });
  }

  return Object.freeze({
    createIntelligenceRuntime, ACTION_STATUS, DEFAULTS, SECRET_RESULT_FIELDS, REFUSAL_STATUSES
  });
});
