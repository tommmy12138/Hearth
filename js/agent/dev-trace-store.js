/* "Hearth behaved incorrectly yesterday."

   `turn-trace.js` answers that question for the last twenty-five turns and then forgets, which
   is the right default and the wrong tool for diagnosing something a day old. This is the
   durable half: a bounded, development-only record of how turns went, designed so that the
   thing it makes possible — reconstructing a decision — does not also make possible the thing
   it must not: reconstructing a conversation.

   That distinction is the whole design, so it is worth being exact about.

   **What is kept.** The operational skeleton of a turn. When it happened, which session and
   turn, which model and configuration, which tools were called in which order, what the kernel
   said about each, how long each took, which canonical records came out, and how it failed if
   it failed. This is enough to answer "it filed that under the wrong person" or "it never
   looked" or "it claimed success on a failed write", which is every question worth asking.

   **What is not kept.** What the user said. What the model replied. The model's reasoning —
   never, in any mode: it is the provider's opaque intermediate state, it is not evidence of
   anything Hearth did, and storing it would be collecting the least accountable and most
   sensitive artifact in the system. Free-text tool arguments are not kept either, and that is
   the subtle one: `remember_life_context` carries the sentence about someone's marriage, so a
   trace that logged arguments wholesale would be a transcript wearing a different hat. Only
   structural argument values survive — ids, kinds, dates, confidence — under an allowlist, and
   everything else is reduced to its shape.

   **Off unless switched on, and bounded when it is.** Disabled by default, capped by count and
   by age, cleared in one call, and never enabled in a shipped build. `retainText` exists for
   the case where a developer genuinely needs the sentence that caused a misclassification; it
   is a separate, explicit, additionally-bounded opt-in that stamps every record it touches, so
   a store holding text can never be mistaken for one that does not.

   Storage is injected. In a browser that is localStorage; in the eval harness it is a file
   under the scratch directory. Neither is a backup target and neither leaves the device. */
(function installDevTraceStore(root, factory) {
  const api = factory();
  if (root) root.HearthDevTraceStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function devTraceStoreFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_dev_trace_v1';
  const DEFAULT_MAX_RECORDS = 500;
  const DEFAULT_MAX_AGE_MS = 7 * 86400000;   // a week: long enough for "yesterday", short enough to be a scratch pad
  const MAX_TEXT = 300;

  /* Argument keys whose values are structural rather than personal: they identify or classify,
     they do not describe. A value under one of these names cannot contain a sentence about
     someone's life, which is the property that makes it safe to keep.

     Deliberately an allowlist. A denylist of sensitive keys would need updating every time a
     tool gains a field, and the failure mode of forgetting is that private text starts being
     written to disk silently. */
  const STRUCTURAL_ARGUMENT_KEYS = Object.freeze(new Set([
    'person_id', 'person_ids', 'personId', 'mutation_id', 'occurrence_id', 'commitment_id',
    'note_id', 'plan_id', 'memory_id', 'action_id', 'kind', 'kinds', 'confidence', 'channel',
    'status', 'due_at', 'dueAt', 'occurred_on', 'occurredOn', 'starts_at', 'startsAt',
    'ends_at', 'duration_minutes', 'limit', 'within_days', 'source_type', 'reason'
  ]));

  /* Anything that could be acted with. Never written, whatever mode the store is in — a
     confirmation token in a log is a confirmation token that outlived its confirmation. */
  const FORBIDDEN_KEYS = Object.freeze(new Set([
    'confirmationToken', 'confirmation_token', 'rollbackToken', 'rollback_token',
    'authorization', 'apiKey', 'api_key', 'token', 'secret', 'encrypted_content'
  ]));

  const isScalar = value => value === null || ['string', 'number', 'boolean'].includes(typeof value);

  /* A value's shape when its content may not be kept. `text(58)` is genuinely useful in
     diagnosis — it distinguishes "the model sent an empty note" from "the model sent a
     paragraph" — and it reveals nothing about what the paragraph said. */
  function shapeOf(value) {
    if (value === null || value === undefined) return null;
    if (Array.isArray(value)) return `array(${value.length})`;
    if (typeof value === 'string') return `text(${value.length})`;
    if (typeof value === 'object') return `object(${Object.keys(value).length})`;
    return typeof value;
  }

  /* Structural values kept, everything else reduced to shape, recursively and with a depth
     stop. Arrays of objects are walked because `remember_life_context` sends `notes: [{…}]`
     and the `kind` of each note is exactly the field a classification failure turns on. */
  function safeArguments(value, depth = 0) {
    if (depth > 3 || value === null || value === undefined) return null;
    if (Array.isArray(value)) return value.slice(0, 8).map(item => safeArguments(item, depth + 1));
    if (typeof value !== 'object') return isScalar(value) ? value : shapeOf(value);

    const kept = {};
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) { kept[key] = '[withheld]'; continue; }
      if (STRUCTURAL_ARGUMENT_KEYS.has(key) && isScalar(item)) { kept[key] = item; continue; }
      if (STRUCTURAL_ARGUMENT_KEYS.has(key) && Array.isArray(item) && item.every(isScalar)) { kept[key] = item.slice(0, 12); continue; }
      if (item && typeof item === 'object') { kept[key] = safeArguments(item, depth + 1); continue; }
      kept[key] = shapeOf(item);
    }
    return kept;
  }

  /* Why a turn failed, in a small closed vocabulary. Free-text error strings do not group, and
     a taxonomy that cannot be counted cannot show that one failure is now the top one. */
  function classifyError(status) {
    const value = String(status || '');
    if (!value || value === 'completed') return null;
    if (/^model_(unavailable|timeout|rate_limited)$/.test(value)) return 'provider_transport';
    if (/^model_(unauthorized|not_configured)$/.test(value)) return 'provider_configuration';
    if (/^model_(rejected_request|malformed_response)$/.test(value)) return 'provider_contract';
    if (/^(turn_timeout|round_trip_budget_exhausted|tool_budget_exhausted)$/.test(value)) return 'loop_budget';
    if (/^(stale_context|invalid_session)$/.test(value)) return 'context_staleness';
    if (/^(forbidden|unavailable_in_current_context|unknown_tool|invalid_arguments)$/.test(value)) return 'policy_refusal';
    return 'other';
  }

  function createDevTraceStore({
    storage = null,                 // {read(key), write(key, value)}
    enabled = false,                // development only, and off until asked
    retainText = false,             // additionally explicit; stamps every record it touches
    maxRecords = DEFAULT_MAX_RECORDS,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    now = Date.now,
    evalId = null
  } = {}) {
    const cap = Math.max(1, Math.min(5000, Number(maxRecords) || DEFAULT_MAX_RECORDS));
    const horizon = Math.max(60000, Number(maxAgeMs) || DEFAULT_MAX_AGE_MS);
    let memory = [];

    const canPersist = !!storage && typeof storage.read === 'function' && typeof storage.write === 'function';

    function load() {
      if (!canPersist) return memory;
      try {
        const raw = storage.read(STORAGE_KEY);
        return raw ? (JSON.parse(raw) || []) : [];
      } catch (e) { return []; }
    }

    /* Age and count trimmed on every write rather than on a timer, so a store left alone for a
       month is already within its bounds the moment anything touches it. */
    function persist(records) {
      const cutoff = now() - horizon;
      const trimmed = records.filter(record => (record.at || 0) >= cutoff).slice(0, cap);
      if (!canPersist) { memory = trimmed; return trimmed; }
      try { storage.write(STORAGE_KEY, JSON.stringify(trimmed)); } catch (e) {}
      return trimmed;
    }

    /* One turn, after it finished. Takes the runtime's own public turn and action records, so
       what is traced is what actually happened rather than a parallel account of it. */
    function recordTurn({
      turnId, sessionId, model = null, reasoningEffort = null,
      turn = null, actions = [], userText = null, replyText = null, status = null
    } = {}) {
      if (!enabled) return false;

      const record = {
        at: now(),
        turnId: turnId == null ? null : String(turnId),
        sessionId: sessionId == null ? null : String(sessionId),
        evalId: evalId == null ? null : String(evalId),
        model, reasoningEffort,
        status: status || turn?.status || null,
        errorClass: classifyError(status || turn?.status),
        roundTrips: turn?.roundTrips ?? null,
        toolCalls: turn?.toolCalls ?? null,
        latencyMs: turn?.durationMs ?? null,
        modelLatencyMs: Array.isArray(turn?.modelLatencyMs) ? turn.modelLatencyMs.slice(0, 8) : [],
        inputTokens: (turn?.usage || []).reduce((total, usage) => total + (usage.inputTokens || 0), 0),
        outputTokens: (turn?.usage || []).reduce((total, usage) => total + (usage.outputTokens || 0), 0),
        toolsOffered: turn?.toolsOffered ?? null,
        groundingWarnings: (turn?.groundingWarnings || []).map(warning => warning.kind),

        /* The runtime's own totals, taken whole rather than recomputed.

           The two lines above were the entire durable account of what a turn spent, and they
           were lossy in a way that mattered: cached input was measured by the adapter and
           dropped here, reasoning tokens were never measured at all, and both are the numbers
           that decide whether a turn was expensive for a good reason. Recomputing them here
           would also mean two files summing the same records by two rules, so this copies the
           runtime's arithmetic instead of repeating it. `null` survives as `null` — a
           provider that did not report caching must not read back as a turn that used none. */
        totals: turn?.totals ? {
          modelCalls: turn.totals.modelCalls ?? null,
          modelCallsFailed: turn.totals.modelCallsFailed ?? null,
          toolRetries: turn.totals.toolRetries ?? null,
          tokens: { ...(turn.totals.tokens || {}) },
          latency: { ...(turn.totals.latency || {}) },
          /* Copied group by group rather than spread, because a shallow spread would store
             three shared references and a reader would have no way to tell which of the three
             kinds of figure they were holding. The group name is the semantics here — see
             `turnTotals` in the runtime — so losing the grouping would lose the meaning. */
          contextChars: {
            finalRequest: { ...(turn.totals.contextChars?.finalRequest || {}) },
            cumulative: { ...(turn.totals.contextChars?.cumulative || {}) },
            unique: { ...(turn.totals.contextChars?.unique || {}) }
          },
          writes: {
            created: (turn.totals.writes?.created || []).slice(0, 12),
            corrected: (turn.totals.writes?.corrected || []).slice(0, 12),
            reverted: (turn.totals.writes?.reverted || []).slice(0, 12),
            failedActions: turn.totals.writes?.failedActions ?? 0
          },
          cost: { ...(turn.totals.cost || {}) }   // carries rateSetId; the per-call rates are below
        } : null,

        /* Per provider invocation, so a turn's total can be broken back down into the calls
           that produced it. Which model answered is recorded per call rather than read off
           configuration after the fact, because configuration says what is set now and this
           has to say what answered then. No context or reply travels with it — sizes and
           counts only. */
        modelCalls: (Array.isArray(turn?.modelCalls) ? turn.modelCalls : []).slice(0, 8).map(call => ({
          sequence: call.sequence ?? null,
          model: call.model ?? null,
          status: call.status ?? null,
          latencyMs: call.latencyMs ?? null,
          usage: call.usage ? { ...call.usage } : null,
          contextChars: call.contextChars ? {
            core: call.contextChars.core ?? null,
            session: call.contextChars.session ?? null,
            retrieved: call.contextChars.retrieved ?? null
          } : null,
          requestChars: call.requestChars ? { ...call.requestChars } : null,
          toolsOffered: call.toolsOffered ?? null,
          /* The amount, and enough beside it to defend the amount.

             The usage above and the rates here are the two halves of that. A stored cost with
             neither is a number nobody can check: rates are configuration and configuration
             changes, so an estimate recorded in March is meaningless in June unless the March
             rates travelled with it. `pricingVersion` cannot stand in for them — it names the
             *shape* of a rate and is identical across two completely different price lists.
             `rateSetId` fingerprints the actual numbers, so a reader can see at a glance that
             the book has moved since; `rates` is what lets them recompute the old figure
             anyway rather than merely knowing it is unverifiable.

             Five numbers and two short strings per model call. Cheap, and the alternative is
             a cost history that quietly becomes fiction the first time somebody edits a
             config value. */
          cost: call.cost ? {
            available: call.cost.available === true,
            amount: call.cost.amount ?? null,
            currency: call.cost.currency ?? null,
            pricingVersion: call.cost.pricingVersion ?? null,
            rateSetId: call.cost.rateSetId ?? null,
            reason: call.cost.reason ?? null,
            rates: call.cost.basis?.rates ? { ...call.cost.basis.rates } : null
          } : null
        })),

        /* The heart of it: what was asked for, what the kernel said, and what came out. The
           `records` field is what makes a trace answer "and where did it end up". */
        actions: (Array.isArray(actions) ? actions : []).slice(0, 24).map(action => ({
          actionId: action.actionId ?? null,
          tool: action.tool ?? null,
          status: action.status ?? null,
          kernelStatus: action.kernelStatus ?? null,
          externalWritten: action.externalWritten === true,
          durationMs: action.durationMs ?? null,
          error: action.error ? String(action.error).slice(0, 120) : null,
          arguments: safeArguments(action.arguments ?? null),
          records: canonicalIdsIn(action.value),
          /* Where in the turn this ran, how big what came back was, and whether it took more
             than one go. `resultChars` is a size and never the payload: it separates "the
             retrieval returned nothing" from "the retrieval returned the user's whole life",
             which read identically in a trace that records only that a tool succeeded. */
          sequence: action.sequence ?? null,
          resultChars: action.resultChars ?? null,
          attempts: action.attempts ?? null,
          retries: (Array.isArray(action.retries) ? action.retries : []).slice(0, 4).map(retry => ({
            attempt: retry.attempt ?? null,
            reason: retry.reason ?? null,
            latencyMs: retry.latencyMs ?? null,
            recovered: retry.recovered === true
          }))
        })),

        // Which families of context this turn actually went and read.
        retrieval: [...new Set((Array.isArray(actions) ? actions : [])
          .map(action => String(action.tool || ''))
          .filter(name => /^(get_|search_|list_|check_|resolve_)/.test(name)))]
      };

      if (retainText) {
        /* Explicit, bounded, and stamped. The stamp is not decoration: a store where some
           records carry text and some do not is one nobody can reason about, so every record
           written in this mode says so. */
        record.textRetained = true;
        record.userText = userText == null ? null : String(userText).slice(0, MAX_TEXT);
        record.replyText = replyText == null ? null : String(replyText).slice(0, MAX_TEXT);
      }

      const next = [record, ...load()];
      memory = persist(next);
      return true;
    }

    /* Canonical ids a receipt produced, so a trace can be joined to the record it created.
       Ids only — never the values beside them. */
    function canonicalIdsIn(value, found = [], depth = 0) {
      if (depth > 4 || !value || typeof value !== 'object' || found.length >= 12) return found;
      if (Array.isArray(value)) { value.forEach(item => canonicalIdsIn(item, found, depth + 1)); return found; }
      for (const [key, item] of Object.entries(value)) {
        if (/^(id|noteId|commitmentId|occurrenceId|planId|memoryId|mutationId)$/.test(key) && isScalar(item) && item != null) {
          const entry = `${key}:${item}`;
          if (!found.includes(entry) && found.length < 12) found.push(entry);
        } else if (item && typeof item === 'object') canonicalIdsIn(item, found, depth + 1);
      }
      return found;
    }

    const all = () => load();
    const clear = () => { memory = []; if (canPersist) { try { storage.write(STORAGE_KEY, '[]'); } catch (e) {} } return true; };

    /* One turn, readable in a console.

       Not a dashboard and not on the way to being one. The question this answers — *what did
       that turn retrieve, what did it spend, where did the time go, and why* — currently
       takes reading four nested objects in a devtools inspector, and the answer is usually
       one line long. Everything printed here is already in the record; the only thing added
       is a shape a person can read without expanding anything.

       Renders only metadata, because that is all the record holds. A store in `retainText`
       mode has text in it and this still will not print it — a formatter is exactly the place
       where a sentence about someone's marriage ends up pasted into a bug report. */
    function describeTurn(turnId = null) {
      const records = load();
      const record = turnId ? records.find(item => item.turnId === String(turnId)) : records[0];
      if (!record) return '';

      const totals = record.totals || {};
      const tokens = totals.tokens || {};
      const latency = totals.latency || {};
      const context = totals.contextChars || {};
      const writes = totals.writes || {};
      const cost = totals.cost || {};
      const show = value => (value === null || value === undefined ? '—' : String(value));
      const ms = value => (Number.isFinite(value) ? `${value}ms` : '—');
      const lines = [];

      lines.push('HEARTH TURN TRACE');
      lines.push('─'.repeat(56));
      lines.push(`turn      ${show(record.turnId)}`);
      lines.push(`session   ${show(record.sessionId)}`);
      lines.push(`status    ${show(record.status)}${record.errorClass ? ` (${record.errorClass})` : ''}`);
      lines.push(`duration  ${ms(record.latencyMs)}   model ${ms(latency.modelMs)} · tools ${ms(latency.toolMs)} · other ${ms(latency.otherMs)}`);

      const models = [...new Set((record.modelCalls || []).map(call => call.model).filter(Boolean))];
      lines.push('');
      lines.push('MODEL');
      lines.push(`  calls     ${show(totals.modelCalls ?? record.roundTrips)}${totals.modelCallsFailed ? ` (${totals.modelCallsFailed} failed)` : ''}`);
      lines.push(`  model(s)  ${models.length ? models.join(', ') : show(record.model)}`);
      lines.push(`  input     ${show(tokens.input)}   cached ${show(tokens.cachedInput)}`);
      lines.push(`  output    ${show(tokens.output)}   reasoning ${show(tokens.reasoning)} (inside output)`);
      /* `rateSetId` rather than `pricingVersion`, because the version names the shape of a
         rate and is identical across two completely different price lists — printing it beside
         an amount would suggest the amount had been identified when it had not. The id carries
         the version as its prefix, so nothing is lost. */
      lines.push(`  cost      ${cost.available ? `${cost.amount} ${cost.currency || ''} · ${cost.rateSetId || cost.pricingVersion || ''}` : `unavailable (${show(cost.reason)})`}`);

      /* Two columns, because one column was the ambiguity. A single list of context numbers
         under a heading reads as "this turn's context" no matter what the values mean, and
         three of them were one request's while one was the turn's. Printing the per-request
         and whole-turn figures side by side makes the re-send visible: on a four-call turn
         the descriptor column is four times as wide as the request that carried it. */
      const calls = record.modelCalls || [];
      const final = context.finalRequest || {};
      const cumulative = context.cumulative || {};
      const unique = context.unique || {};
      const row = (label, a, b) => `  ${label.padEnd(10)}${show(a).padStart(9)} ${show(b).padStart(11)}`;
      lines.push('');
      lines.push(`CONTEXT  (characters, not tokens; ${calls.length || '?'} model call${calls.length === 1 ? '' : 's'})`);
      lines.push(`  ${''.padEnd(10)}${'final req'.padStart(9)} ${'turn total'.padStart(11)}`);
      lines.push(row('core', final.core, cumulative.core));
      lines.push(row('session', final.session, cumulative.session));
      lines.push(row('retrieved', final.retrieved, cumulative.retrieved));
      lines.push(row('tools', final.toolDescriptors, cumulative.toolDescriptors));
      lines.push(row('request', final.total, cumulative.total));
      lines.push(`  distinct retrieved material entering the turn: ${show(unique.retrieved)}`);
      lines.push('  final req = the last request alone · turn total = summed over every call');

      lines.push('');
      lines.push('TOOLS / RETRIEVAL');
      if (!(record.actions || []).length) lines.push('  (none)');
      for (const action of record.actions || []) {
        const retried = action.attempts > 1 ? ` ×${action.attempts}` : '';
        lines.push(`  ${show(action.sequence)}. ${show(action.tool)}${retried}  ${ms(action.durationMs)}  ${show(action.status)}  ${show(action.resultChars)} chars`);
      }

      lines.push('');
      lines.push('WRITES');
      lines.push(`  created   ${(writes.created || []).length}${(writes.created || []).length ? ` · ${writes.created.join(', ')}` : ''}`);
      lines.push(`  corrected ${(writes.corrected || []).length}${(writes.corrected || []).length ? ` · ${writes.corrected.join(', ')}` : ''}`);
      lines.push(`  reverted  ${(writes.reverted || []).length}${(writes.reverted || []).length ? ` · ${writes.reverted.join(', ')}` : ''}`);

      const retries = (record.actions || []).flatMap(action => (action.retries || []).map(retry => ({ tool: action.tool, ...retry })));
      if (retries.length) {
        lines.push('');
        lines.push('RETRIES');
        for (const retry of retries) {
          lines.push(`  ${show(retry.tool)} attempt ${show(retry.attempt)} · ${show(retry.reason)} · ${ms(retry.latencyMs)} · ${retry.recovered ? 'recovered' : 'still failing'}`);
        }
      }

      const failures = (record.actions || []).filter(action => action.error);
      if (failures.length || record.errorClass) {
        lines.push('');
        lines.push('FAILURES');
        if (record.errorClass) lines.push(`  turn · ${record.errorClass} · ${show(record.status)}`);
        for (const action of failures) lines.push(`  ${show(action.tool)} · ${show(action.error)}`);
      }

      return lines.join('\n');
    }

    /* What this store is currently holding and under which promises — the thing to print
       before believing anything about a privacy boundary. */
    const describePolicy = () => Object.freeze({
      enabled, retainText, maxRecords: cap, maxAgeMs: horizon,
      persisted: canPersist, storageKey: canPersist ? STORAGE_KEY : null,
      records: load().length,
      keeps: 'timestamps, session and turn ids, model and configuration, per-model-call usage and latency, tool names and structural arguments, kernel receipt status, canonical record ids, context and result sizes in characters, retry attempts, cost and its pricing version, error classification',
      neverKeeps: 'model reasoning, confirmation or rollback tokens, credentials, free-text tool arguments, retrieved context bodies, tool result bodies, request or reply payloads'
        + (retainText ? '' : ', user text, model replies')
    });

    return Object.freeze({ recordTurn, all, clear, describeTurn, describePolicy, classifyError, safeArguments });
  }

  return Object.freeze({
    createDevTraceStore, classifyError, STORAGE_KEY,
    DEFAULT_MAX_RECORDS, DEFAULT_MAX_AGE_MS, STRUCTURAL_ARGUMENT_KEYS, FORBIDDEN_KEYS
  });
});
