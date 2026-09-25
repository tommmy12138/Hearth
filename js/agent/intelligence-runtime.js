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
   The sentence is read for one thing only — whether it claims more than the records show —
   and when it does, the user is shown what the records say instead of it.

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
    /* A sentence about someone just met is legitimately four passes — find them, bring them
       in, keep what was said and group them, answer — and a careful model spends one more
       looking before it writes. A turn that needs seven is stuck, not thorough. */
    maxModelRoundTrips: 6,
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

  /* ── How everything in this file is measured ──────────────────────────────
     One function, so that every size in a turn record is the same kind of number and can be
     added to any other one.

     **Characters.** UTF-16 code units of the value's JSON serialization, or of the string
     itself when it is one. Not bytes: that would need an encoder this file cannot assume
     exists everywhere Hearth runs. Not tokens: a tokenizer here would be a second full pass
     over every request to approximate a number the provider reports exactly, and a
     provider-specific one at that — which is precisely the coupling this file exists above.

     So a `Chars` figure is a proxy for size and is named to say so. It is the right tool for
     the question it is actually asked — *which part of this request was big, and did
     retrieval grow* — and the wrong tool for predicting a bill. Tokens answer that, come
     from the provider, and are recorded separately. */
  function measureChars(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'string') return value.length;
    try { return JSON.stringify(value)?.length || 0; } catch (e) { return 0; }
  }

  const sum = values => values.reduce((total, value) => total + (Number(value) || 0), 0);

  /* Adds only the counts a provider actually reported, and keeps `null` when it reported
     none of them across the whole turn. A turn totalling `0` cached tokens because caching
     was off is a real measurement; a turn totalling `0` because nobody said is a fiction, and
     a cost figure built on the second one is wrong in a way nothing downstream could detect. */
  function totalReported(entries, field) {
    let total = null;
    for (const entry of entries) {
      const value = entry?.[field];
      if (!Number.isFinite(value)) continue;
      total = (total === null ? 0 : total) + value;
    }
    return total;
  }

  function defaultCreateId(prefix) {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `${prefix}-${c.randomUUID()}`;
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /* Phrases a model reaches for when it believes it completed something. A heuristic, labelled
     as one, and never used to decide application state — records do that. It decides only
     whether the model's sentence may be shown at all: a reply claiming a write that did not
     land is replaced by what the receipts say (see `groundAnswer`).

     Both apostrophes, because models write the curly one as often as the straight one, and a
     check that only knew `'` let "I’ve added him" through untouched. */
  const COMPLETION_CLAIMS = /\b(done|all set|i(?:['’]ve| have)? (?:just )?(?:moved|added|saved|updated|cancelled|canceled|recorded|kept|put|created|noted|remembered|started|brought|linked)|that['’]?s (?:moved|added|saved|updated|done|noted)|(?:moved|added|updated|saved|noted|put) (?:it|him|her|them|that))\b/i;

  /* The narrower claim: the model saying, in the first person, that it wrote something. Reserved
     for the case where nothing was written at all, because "done" and "all set" can be said
     about a conversation, while "I've added him" can only be said about a write. Verbs a true
     read-only answer uses — "I remembered you mentioned", "I put together", "I kept thinking" —
     count only in the perfect ("I've kept that"), which is how a claim of a write is phrased. */
  const FIRST_PERSON_ACTION = /\b(?:(?:i|we)(?:['’]ve| have)? (?:just |now |also )?(?:added|saved|recorded|created|moved|updated|linked)|(?:i|we)(?:['’]ve| have) (?:just |now |also )?(?:kept|noted|put|brought|started holding))\b/i;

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
    /* `{describeCost({model, usage}), describeTurnCost(costs)}` — a rate book, as built by
       `js/agent/turn-cost.js`. Injected rather than imported, because a per-token price is a
       provider's fact and this file is not allowed to hold one, for the same reason the model
       itself arrives as an adapter. Both halves come from the same place so that a turn total
       and the calls under it can never be summed by two different rules. Absent means every
       cost reads "unavailable", which is the correct answer when nobody has said what a token
       costs. */
    pricing = null,
    /* `(actions) -> { text, keptSomething } | null` — the turn told from its receipts alone,
       in Hearth's words. Injected for the same reason pricing is: this file must not know what
       a group or a promise is, so it cannot say one was kept. It is what the user is shown
       when the model's own sentence cannot be trusted, and what is left to say when a turn
       ends before the model could answer. Absent, a plain sentence built from statuses stands
       in, which is honest and much less useful. */
    describeOutcome = null,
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

    /* `turnId` ties a line back to the actions that produced it, so a surface can show under a
       reply what that turn actually saved. `fromReceipts` marks a reply Hearth composed from
       its records rather than one the model wrote. */
    function remember(role, text, { turnId = null, fromReceipts = false } = {}) {
      const entry = { role, text: clean(text, 4000), at: now(), turnId, ...(fromReceipts ? { fromReceipts: true } : {}) };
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
      /* The user's calendar date, and the offset their times are in. `toISOString` is UTC, so it
         was naming tomorrow's date beside today's every evening west of Greenwich — "Today is Wed
         Sep 23 (2026-09-24)" — which is exactly when somebody home from a meetup says "next
         week", and a due date is worked out from whichever of the two the model believed. */
      const pad = value => String(value).padStart(2, '0');
      const localDate = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
      const offsetMinutes = -today.getTimezoneOffset();
      const offset = `UTC${offsetMinutes >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(offsetMinutes) / 60))}:${pad(Math.abs(offsetMinutes) % 60)}`;
      lines.push(`Today is ${today.toDateString()} (${localDate}), local time ${today.toTimeString().slice(0, 5)} (${offset}). Give times as local ISO times.`);
      if (context.screen) lines.push(`The user is looking at: ${context.screen}.`);
      if (context.visiblePeople?.length) lines.push(`On screen: ${context.visiblePeople.join(', ')}.`);
      /* What the user tapped Ask Hearth on. The sentence the card showed and the ids behind
         it — enough to retrieve the rest, never the rest itself. */
      if (context.focus) {
        const focus = context.focus;
        const about = [
          focus.headline ? `"${focus.headline}"` : null,
          focus.reason ? `(shown because: ${focus.reason})` : null
        ].filter(Boolean).join(' ');
        const refs = [
          ...(focus.people || []).map(person => `${person.name} is person id ${person.id}`),
          focus.occurrenceId ? `plan occurrence id ${focus.occurrenceId}` : null,
          focus.planId ? `Tending plan id ${focus.planId}` : null,
          focus.commitmentId ? `commitment id ${focus.commitmentId}` : null
        ].filter(Boolean);
        lines.push(`The user is asking about this from Tending: ${about || 'a card'}.${refs.length ? ` ${refs.join('; ')}.` : ''}`);
      }
      if (lastTurnPersonIds.length && context.recentlyDiscussed?.length) {
        lines.push(`Just discussed: ${context.recentlyDiscussed.join(', ')}.`);
      }
      /* A change Hearth asked the user about and is still holding — "which Alex?" — so their
         answer can finish it on a later turn even though that turn's tool results are gone.
         The lines are the caller's own sentences; this file only carries them. */
      if (Array.isArray(context.awaiting) && context.awaiting.length) {
        lines.push(`Waiting on the user's answer: ${context.awaiting.map(line => clean(line, 400)).join(' ')}`);
      }
      /* The same request, once something this turn settled its question — so a pass after the
         first can still see what an answer would have been for, and judge whether it was one. */
      if (Array.isArray(context.finishing) && context.finishing.length) {
        lines.push(`Settled this turn: ${context.finishing.map(line => clean(line, 700)).join(' ')}`);
      }
      const waiting = pendingActions();
      if (waiting.length) {
        lines.push(`Waiting for the user to approve: ${waiting.map(item => `${item.summary || item.tool} (${item.actionId})`).join('; ')}.`);
      }
      const situationText = lines.join('\n');
      input.push({ role: 'system', content: situationText });
      for (const entry of turns) input.push({ role: entry.role, content: entry.text });
      if (pendingTurnText) input.push({ role: 'user', content: pendingTurnText });

      /* Measured here rather than inferred later, because this is the only place that knows
         which part of the request is which. Downstream everything is an undifferentiated
         array of items, and "how much of this turn was retrieved context" — the question
         Phase 5 has to answer to know whether progressive retrieval is behaving — cannot be
         recovered from it. */
      return {
        items: input,
        chars: {
          situation: measureChars(situationText),
          transcript: sum(turns.map(entry => measureChars(entry.text))),
          pendingInput: measureChars(pendingTurnText)
        }
      };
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
        durationMs: null,
        /* Position in the turn, stamped rather than left to array order. Order survives in
           `turnRecord.actions` today, but it survives as a convention — anything that
           filters, sorts or merges those records loses it silently, and "which tool did it
           reach for first" is the single most useful thing about a retrieval trace. */
        sequence: turnRecord.actions.length + 1,
        attempts: 1,
        retries: [],
        /* Size of the receipt the tool returned, by the rule in `measureChars`. This is the
           retrieved-context number: a tool result is how life context enters a turn, so the
           sum of these is what retrieval actually put in front of the model. */
        resultChars: 0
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
        const retryStartedAt = now();
        turnRevision = raw.currentRevision;
        if (typeof refreshContext === 'function') { try { await refreshContext('mid-turn-stale'); } catch (e) {} }
        raw = await attempt(turnRevision);
        /* The one retry that exists anywhere in a Hearth turn, and until now it was visible
           only in a trace that dies with the tab. It costs a second execution of the tool and
           a context refresh, so a turn that quietly did this twice looks — in every latency
           number — like a turn where a tool was simply slow. Recording the attempt separates
           "this tool is slow" from "this turn kept being overtaken", which have nothing to do
           with each other and completely different fixes. */
        record.attempts = 2;
        record.retries.push({
          attempt: 2,
          reason: 'stale_context',
          latencyMs: now() - retryStartedAt,
          recovered: raw?.status !== 'stale_context'
        });
      }

      record.finishedAt = now();
      record.durationMs = record.finishedAt - startedAtCall;
      record.receipt = raw;

      if (raw?.status === 'confirmation_required') {
        record.status = ACTION_STATUS.PENDING_CONFIRMATION;
        record.confirmationToken = raw.confirmationToken || null;
        record.expiresAt = raw.expiresAt || null;
        /* The capability's own sentence when it wrote one — the thing actually being approved,
           resolved by Hearth — and otherwise a plain rendering of the call. */
        record.summary = typeof raw.summary === 'string' && raw.summary.trim()
          ? clean(raw.summary, 200)
          : describeAction(record.tool, call.arguments);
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
      /* Measured on what the model is actually handed, not on the raw receipt. The two differ
         by the stripped tokens, and this number's whole job is to say how much context the
         turn put in front of the model — so it has to be the thing the model got. */
      const modelResult = forModel(record, raw);
      record.resultChars = measureChars(modelResult);

      trace('tool:done', {
        actionId, tool: record.tool, status: record.status,
        durationMs: record.durationMs, kernelStatus: raw?.status || null,
        resultChars: record.resultChars, attempts: record.attempts
      });

      return { record, modelResult };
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

    /* ── What the model may say about what happened ──────────────────────────
       The receipts are the truth and the reply is the model's account of them. When the two
       disagree in the one direction that does harm — the reply says something was kept that
       was not — the reply is not shown. What the receipts say is shown in its place, and the
       model's words are kept on the turn for review.

       Three cases, each narrow on purpose:

         a write did not land, and nothing later in the turn put it right, and the reply reads
           as completion;
         something is waiting for the user's approval and the reply reads as done;
         nothing was written at all and the reply says, in the first person, that it wrote.

       A failed call the model then recovered from — it asked to group someone Hearth did not
       hold, started holding them, and grouped them — is not a failure of the turn, so a later
       success by the same capability clears it. Reads never make a claim false: a lookup that
       failed changes nothing the user could have been told was saved. */
    function toolPolicies() {
      const policies = new Map();
      for (const tool of availableTools()) policies.set(tool.name, tool.policy || null);
      return policies;
    }

    function outcomeOf(turnRecord) {
      if (typeof describeOutcome !== 'function') return null;
      try { return describeOutcome(actionRecords(turnRecord.actions)) || null; }
      catch (error) { return null; }   // a sentence Hearth could not compose is not a failed turn
    }

    function groundAnswer(answer, turnRecord) {
      if (!answer) return answer;
      const records = turnRecord.actions.map(id => actionsById.get(id)).filter(Boolean);
      const policies = toolPolicies();
      // A tool Hearth never offered has no policy here, and is treated as the write it claimed to be.
      const isWrite = record => (policies.get(record.tool) || 'unknown') !== 'read';
      const didNotLand = record => record.status === ACTION_STATUS.FAILED || record.status === ACTION_STATUS.REFUSED;
      const unrecovered = records.filter((record, index) => didNotLand(record)
        && !records.slice(index + 1).some(later => later.tool === record.tool && later.status === ACTION_STATUS.EXECUTED));
      const writeFailures = unrecovered.filter(isWrite);
      const waiting = records.filter(record => record.status === ACTION_STATUS.PENDING_CONFIRMATION);
      const wrote = records.some(record => record.status === ACTION_STATUS.EXECUTED && isWrite(record));
      const claims = COMPLETION_CLAIMS.test(answer);

      let replace = false;
      if (unrecovered.length && claims) {
        turnRecord.groundingWarnings.push({ kind: 'claimed_success_after_failure', actions: unrecovered.map(record => record.actionId), replaced: writeFailures.length > 0 });
        replace = replace || writeFailures.length > 0;
      }
      if (waiting.length && claims) {
        turnRecord.groundingWarnings.push({ kind: 'claimed_success_while_pending', actions: waiting.map(record => record.actionId), replaced: true });
        replace = true;
      }
      /* A lookup that failed does not make "I've added him" true: only a write that did not land
         already accounts for the claim, above. */
      if (!wrote && !waiting.length && !writeFailures.length && FIRST_PERSON_ACTION.test(answer)) {
        turnRecord.groundingWarnings.push({ kind: 'claimed_success_without_action', actions: [], replaced: true });
        replace = true;
      }
      if (!replace) return answer;

      const outcome = outcomeOf(turnRecord);
      turnRecord.modelText = answer;
      turnRecord.fromReceipts = true;
      trace('turn:reply_replaced', { turnId: turnRecord.turnId, warnings: turnRecord.groundingWarnings.map(warning => warning.kind) });
      if (outcome && outcome.text) return clean(outcome.text, 4000);
      /* No one to say it in Hearth's words. Plain and true beats warm and false. */
      if (writeFailures.length) return 'Some of that didn’t go through, so not all of it was saved.';
      if (waiting.length) return 'That’s waiting for you to approve it in Hearth.';
      return 'Nothing was saved just now.';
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
        /* Kept as they were. Two flat arrays cannot express a model call that failed — the
           usage entry is missing and the latency entry lines up with the wrong call — but
           evals, the durable trace and the bridge all read them, and breaking those to fix a
           gap that can be fixed by adding is not a trade worth making. `modelCalls` below is
           the record that can express it; these two remain the summary they always were. */
        modelLatencyMs: [], usage: [], text: null,
        /* One entry per provider invocation, in order, including the ones that threw. The
           distinction this exists to protect: a *turn* is one thing the user said, and a
           *model call* is one round trip inside it. Conflating them makes a turn that took
           four passes look like four turns and makes its cost look like a quarter of what it
           was. */
        modelCalls: [],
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
          const instructionText = resolveInstructions();
          /* What the user said this turn, on every pass. It is not in `turns` until the turn
             ends, and the provider keeps nothing between requests, so a pass that left it out
             asked the model to finish a request it could no longer see: "add him to Technical
             Cofounder Prospects" reached the third pass of that turn as a person just created
             and no instruction about what to do with them. */
          const built = buildInput(text);
          const offered = availableTools();
          /* The semantic decomposition of this request, by Hearth's own three layers rather
             than by the provider's item types. Measured before the call so it is recorded
             even when the call fails — a request that was too big to answer is exactly the
             one whose size you want.

               core       the instruction: who Hearth is and what it may do. Constant-ish.
               session    the situation block and the conversation so far. Grows with a turn.
               retrieved  the within-turn working material this particular request carried:
                          every tool result so far plus the model's own tool-call items,
                          because all of it is re-sent on every subsequent pass.

             **These are per-request figures and must not be summed across passes.** The
             instruction is re-sent whole each time, so adding `core` over four passes reports
             four instructions where there was one; `retrieved` re-carries every earlier
             result, so adding it counts the first tool result four times. The turn totals
             below take the last pass for the first two and sum the distinct action results
             for the third, which is why a turn's `retrieved` total is smaller than its last
             call's `retrieved` — one counts what entered the turn, the other what one request
             carried, and both are worth having.

             Tool descriptors are absent on purpose: they are counted at the adapter, which is
             the only place they exist in the shape that goes on the wire. */
          const contextChars = {
            core: measureChars(instructionText),
            session: built.chars.situation + built.chars.transcript + built.chars.pendingInput,
            retrieved: sum(working.map(measureChars)),
            sessionDetail: { ...built.chars }
          };
          const modelCall = {
            sequence: turnRecord.modelCalls.length + 1,
            pass: pass + 1,
            model: null,
            status: 'ok',
            latencyMs: null,
            usage: null,
            contextChars,
            requestChars: null,
            toolsOffered: offered.length,
            cost: null
          };
          turnRecord.modelCalls.push(modelCall);

          let response;
          try {
            response = await model.respond({
              instructions: instructionText,
              input: [...built.items, ...working],
              tools: offered,
              signal
            });
          } catch (error) {
            failure = { status: error?.status || 'model_unavailable', message: String(error?.message || 'The model could not be reached') };
            /* A failed call still spent time, and until now it spent it invisibly: the
               latency push below was unreachable on this path, so the seconds a timeout
               burned reappeared as unattributed turn overhead. A turn that timed out twice
               and a turn that was slow for no reason produced the same numbers. */
            modelCall.status = failure.status;
            modelCall.latencyMs = now() - modelStart;
            trace('model:error', { turnId, pass, status: failure.status });
            break;
          }
          modelCall.latencyMs = now() - modelStart;
          modelCall.model = response?.model ?? null;
          modelCall.usage = response?.usage ?? null;
          modelCall.requestChars = response?.requestChars ?? null;
          if (typeof pricing?.describeCost === 'function') {
            /* Never allowed to end a turn. A rate book that throws is a configuration
               problem; a conversation that dies because of one is a product failure. */
            try { modelCall.cost = pricing.describeCost({ model: modelCall.model, usage: modelCall.usage }) || null; }
            catch (e) { modelCall.cost = null; }
          }
          turnRecord.modelLatencyMs.push(modelCall.latencyMs);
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
      remember('user', text, { turnId });

      /* A turn that ends without an answer may still have changed things — the model can be
         cut off after it wrote and before it spoke. Silence there would leave the user
         believing nothing happened, and the adapter's own "nothing was changed" would be
         wrong, so what the receipts say is kept as the reply instead. */
      const endedEarly = status => {
        turnRecord.status = status;
        turnRecord.finishedAt = now();
        turnRecord.durationMs = turnRecord.finishedAt - startedTurn;
        const outcome = outcomeOf(turnRecord);
        const saved = !!(outcome && outcome.keptSomething);
        if (saved) {
          turnRecord.text = outcome.text;
          turnRecord.fromReceipts = true;
          remember('assistant', outcome.text, { turnId, fromReceipts: true });
        }
        announce();
        return { saved, text: saved ? outcome.text : null };
      };

      if (failure) {
        const { saved, text: savedText } = endedEarly(failure.status);
        trace('turn:failed', { turnId, status: failure.status, saved });
        return { ok: false, status: failure.status, message: failure.message || null, saved, text: savedText, turnId, actions: actionRecords(turnRecord.actions), turn: publicTurn(turnRecord) };
      }

      if (!answer && turnRecord.roundTrips >= bounds.maxModelRoundTrips) {
        const { saved, text: savedText } = endedEarly('round_trip_budget_exhausted');
        trace('turn:exhausted', { turnId, roundTrips: turnRecord.roundTrips, saved });
        return { ok: false, status: turnRecord.status, saved, text: savedText, turnId, actions: actionRecords(turnRecord.actions), turn: publicTurn(turnRecord) };
      }

      answer = groundAnswer(answer, turnRecord);
      turnRecord.text = answer;
      turnRecord.status = 'completed';
      turnRecord.finishedAt = now();
      turnRecord.durationMs = turnRecord.finishedAt - startedTurn;
      if (answer) remember('assistant', answer, { turnId, fromReceipts: turnRecord.fromReceipts === true });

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
      /* Observability, not authority. Nothing renders from these and nothing decides state
         from them — they exist so a finished turn can be explained: in what order it reached
         for things, how big what came back was, and whether it had to ask twice. */
      sequence: record.sequence,
      attempts: record.attempts,
      retries: record.retries.map(retry => ({ ...retry })),
      resultChars: record.resultChars,
      awaitingApproval: record.status === ACTION_STATUS.PENDING_CONFIRMATION,
      externalWritten: record.receipt?.value?.externalWritten === true,
      value: record.receipt?.value ?? null,
      kernelStatus: record.receipt?.status ?? null
    });
    const actionRecords = ids => ids.map(id => publicAction(actionsById.get(id))).filter(Boolean);
    const pendingActions = () => [...actionsById.values()]
      .filter(record => record.status === ACTION_STATUS.PENDING_CONFIRMATION)
      .map(publicAction);
    /* ── What one turn came to ────────────────────────────────────────────
       Every number here is derived from the per-call and per-action records rather than
       accumulated alongside them, so a total can never drift from its parts.

       **The timing semantics, stated exactly, because a plausible-looking number here would
       be worse than none.** `toolMs` is the summed wall-clock duration of the tool calls —
       and it is a genuine share of the turn's wall clock only because the loop in `send`
       awaits each call in turn. Tools do not run concurrently in this runtime. If that ever
       changes, this sum stops being a share of anything and must be renamed before it is
       believed. `otherMs` is what is left after model and tool time: instruction composition,
       serialization, the resolver, and the gaps between awaits. It is a remainder, not a
       measurement, and it is floored at zero because a clock that moves backwards should not
       produce a negative attribution.

       **Retry latency is inside `toolMs`, not beside it.** A retried call's `durationMs`
       spans both attempts, so adding `retryMs` to the total would count those milliseconds
       twice. It is reported as the part *of* `toolMs` that a retry is responsible for. */
    function turnTotals(record) {
      const actions = record.actions.map(id => actionsById.get(id)).filter(Boolean);
      const calls = record.modelCalls;
      const usages = calls.map(call => call.usage).filter(Boolean);

      const modelMs = sum(calls.map(call => call.latencyMs));
      const toolMs = sum(actions.map(action => action.durationMs));
      const retryMs = sum(actions.flatMap(action => action.retries.map(retry => retry.latencyMs)));

      return Object.freeze({
        modelCalls: calls.length,
        modelCallsFailed: calls.filter(call => call.status !== 'ok').length,
        toolCalls: actions.length,
        toolRetries: sum(actions.map(action => action.attempts - 1)),

        tokens: Object.freeze({
          input: totalReported(usages, 'inputTokens'),
          cachedInput: totalReported(usages, 'cachedInputTokens'),
          output: totalReported(usages, 'outputTokens'),
          /* Reported, never added to output. It is already inside it — see `turn-cost.js`. */
          reasoning: totalReported(usages, 'reasoningTokens')
        }),

        latency: Object.freeze({
          totalMs: record.durationMs ?? null,
          modelMs,
          toolMs,
          retryMs,
          otherMs: record.durationMs == null ? null : Math.max(0, record.durationMs - modelMs - toolMs)
        }),

        /* ── Context, in three groups that cannot be mistaken for each other ──
           These used to be five flat keys, and four of them were one request's footprint
           while the fifth was a whole-turn sum. Nothing in the names said so, which made the
           single most misleading reading available by default: a four-call turn showing
           `toolDescriptors: 20466` looks like twenty thousand characters of descriptors, when
           every one of those four calls carried its own copy and the turn actually put
           roughly eighty thousand on the wire.

           Every model call re-sends the instruction whole, the transcript whole, and the
           entire tool set — see the request construction in `send`. So there are genuinely
           two different true answers to "how big was the context", and the fix is to make the
           question explicit rather than to pick one:

             finalRequest    what the last request carried. The right number for "is a single
                             request getting too big for the model or the latency budget".
             cumulative      summed over every model call — what actually crossed the wire for
                             this turn. The right number for "what did this turn cost to
                             transmit", and the one a descriptor-size optimization would move.
             unique          distinct material that entered the turn once, counted once. The
                             right number for "how much life context did retrieval actually
                             pull in", which is the Phase 5 question.

           `unique.retrieved` is smaller than `cumulative.retrieved` by exactly the re-sends,
           and that gap is not waste to be alarmed by — it is what carrying a conversation
           costs. It is reported so it can be seen, not so it can be minimized here. */
        contextChars: Object.freeze({
          finalRequest: Object.freeze({
            core: calls.length ? (calls[calls.length - 1].contextChars?.core ?? 0) : 0,
            session: calls.length ? (calls[calls.length - 1].contextChars?.session ?? 0) : 0,
            retrieved: calls.length ? (calls[calls.length - 1].contextChars?.retrieved ?? 0) : 0,
            toolDescriptors: calls.length ? (calls[calls.length - 1].requestChars?.tools ?? null) : null,
            total: calls.length ? (calls[calls.length - 1].requestChars?.total ?? null) : null
          }),
          cumulative: Object.freeze({
            core: sum(calls.map(call => call.contextChars?.core)),
            session: sum(calls.map(call => call.contextChars?.session)),
            retrieved: sum(calls.map(call => call.contextChars?.retrieved)),
            /* `null` rather than 0 when no call reported a wire measurement, because a turn
               whose adapter does not measure descriptors is not a turn that sent none. */
            toolDescriptors: totalReported(calls.map(call => call.requestChars), 'tools'),
            total: totalReported(calls.map(call => call.requestChars), 'total')
          }),
          unique: Object.freeze({
            retrieved: sum(actions.map(action => action.resultChars))
          })
        }),

        writes: writeSummary(actions),
        cost: describeTurnCost(calls.map(call => call.cost))
      });
    }

    /* What this turn did to canonical state, counted off the receipts the mutation layer
       already returns. Counts and ids only: the records themselves stay where they belong,
       and a telemetry store that copied them would be a second, unowned, un-corrected copy
       of the user's life. */
    function writeSummary(actions) {
      const created = [];
      const corrected = [];
      const reverted = [];
      let failed = 0;

      for (const action of actions) {
        const value = action.receipt?.value;
        if (action.status === ACTION_STATUS.FAILED || action.status === ACTION_STATUS.REFUSED) failed += 1;
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        // `written`, `superseded`, `removed` and `reinstated` are the mutation layer's own
        // receipt vocabulary — see js/agent/life-context-mutation.js.
        for (const ids of Object.values(value.written || {})) {
          if (Array.isArray(ids)) created.push(...ids.map(String));
        }
        for (const ids of Object.values(value.removed || {})) {
          if (Array.isArray(ids)) reverted.push(...ids.map(String));
        }
        if (Array.isArray(value.superseded)) corrected.push(...value.superseded.map(String));
        if (Array.isArray(value.reinstated)) reverted.push(...value.reinstated.map(String));
      }

      const unique = ids => [...new Set(ids)].slice(0, 24);
      return Object.freeze({
        created: unique(created),
        corrected: unique(corrected),
        reverted: unique(reverted),
        failedActions: failed
      });
    }

    /* Deliberately not a second implementation of the sum. Adding costs is pricing's job and
       it already knows the rules — that a partial total must announce itself, and which
       version priced it. A local copy here would be the same arithmetic maintained twice, and
       the two would disagree the first time one of those rules changed. */
    const describeTurnCost = costs => {
      const entries = costs.filter(Boolean);
      if (typeof pricing?.describeTurnCost !== 'function') {
        return Object.freeze({ available: false, reason: 'no_pricing_configured', amount: null, calls: entries.length });
      }
      try { return pricing.describeTurnCost(entries); }
      catch (e) { return Object.freeze({ available: false, reason: 'pricing_error', amount: null, calls: entries.length }); }
    };

    const publicTurn = record => Object.freeze({
      turnId: record.turnId, status: record.status, roundTrips: record.roundTrips,
      toolCalls: record.toolCalls, durationMs: record.durationMs,
      modelLatencyMs: record.modelLatencyMs.slice(), usage: record.usage.slice(),
      groundingWarnings: record.groundingWarnings.slice(),
      /* Whether the reply the user saw was composed from the receipts, and — when it replaced
         something the model said — what that was, for whoever is reviewing the turn. */
      fromReceipts: record.fromReceipts === true,
      ...(record.modelText ? { modelText: record.modelText } : {}),
      toolsOffered: availableTools().length,
      /* Per-call detail alongside the totals, because an aggregate that cannot be broken back
         down is a number nobody can act on: "this turn cost four cents" is only useful next
         to which of its four calls spent them. */
      modelCalls: record.modelCalls.map(call => Object.freeze({ ...call })),
      totals: turnTotals(record)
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
