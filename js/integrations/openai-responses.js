/* The file that knows how Hearth thinks with OpenAI.

   Everything above it — the runtime, the kernel, the tools, the stores — speaks Hearth. This
   translates, in both directions, and does nothing else. That boundary is not tidiness: the
   Realtime transport will later drive the same runtime and the same tools over a completely
   different wire protocol, and it can only do that if no Hearth file above this one contains
   the word `function_call_output`. Its one sibling is `openai-speech.js`, which knows how a
   reply Hearth already decided on is turned into a voice; nothing else in `js/` knows OpenAI's
   wire formats.

   **API choice.** The Responses API (`POST /v1/responses`), which is OpenAI's current
   interface for tool-capable reasoning. The Assistants API is being retired, and Chat
   Completions carries a different tool shape and no first-class reasoning continuity. Tools
   are declared flat — `{type:'function', name, parameters, strict}` — the model returns
   `function_call` items carrying a `call_id`, and results go back as `function_call_output`
   items against that id.

   **Conversation state is Hearth's, not OpenAI's.** The API offers `previous_response_id`,
   which would have OpenAI hold the thread. Hearth sends its own input array every turn
   instead, and sets `store: false`. Two reasons, and the second is the real one: the runtime
   already owns a deliberate context strategy that drops stale tool results on purpose, and
   handing thread state to the provider would quietly undo it. And a conversation about
   someone's family should not be retained on a server because it was the default.

   **Holding the thread ourselves means carrying the model's reasoning ourselves.** With
   `store: false` the provider keeps nothing between round trips, so anything the model
   worked out before requesting a tool is gone unless Hearth sends it back. OpenAI's
   requirement is to replay every output item between the last user message and the tool
   result untouched — reasoning items included, which carry `encrypted_content` because every
   request asks for it (`include: ['reasoning.encrypted_content']`). Dropping them does not error; it just makes the model re-derive its
   plan from scratch on every pass, which is precisely how a turn that should have gone
   resolve → retrieve → answer instead re-resolves, wanders, or answers early. So
   `fromProviderOutput` collects the items to replay in order and `toProviderInput` sends
   them back verbatim. The runtime forwards them without inspecting them: it must not learn
   what a reasoning item is, or this file stops being the only one that knows OpenAI exists.

   **The key is never here.** This talks to an endpoint the deployer configures, which holds
   the credential and forwards to OpenAI. A long-lived key in a client is a key in a
   published app bundle. What this may send is the endpoint's own access code, in
   `X-Hearth-Access`: it unlocks that one proxy and nothing else, and it can be changed there
   without touching the key. `proxy/hearth-proxy.mjs` is the proxy; `docs/AI.md` records the
   contract. */
(function installOpenAIResponses(root, factory) {
  const api = factory();
  if (root) root.HearthOpenAIResponses = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function openAIResponsesFactory() {
  'use strict';

  /* The current agent-capable model at the time of writing. Configurable, because model
      names change faster than architecture and nothing above this line should care.

      `gpt-5.6` is not a model id — the 5.6 family ships as `-sol`, `-terra` and `-luna`, and
      a bare family name is a 400 on every request. Terra is the default because this loop
      trades reasoning against latency: the judgment being evaluated here needs a real
      reasoning model, and the same loop will later carry voice, where seconds are felt. */
  const DEFAULT_MODEL = 'gpt-5.6-terra';
  const DEFAULT_TIMEOUT_MS = 45000;
  /* A ceiling on one pass, and on a reasoning model it covers the reasoning as well as the
     sentence: `max_output_tokens` counts both. It was 1200, which a sentence never needs and a
     careful pass over "I met Brian tonight, he's an iOS engineer, add him to…" can spend on
     thinking alone — and a pass that runs out before it writes anything comes back with nothing
     to act on, which the user sees as Hearth failing. Nothing is charged for headroom that goes
     unused; the turn's round-trip budget and the timeout above still bound what one turn can
     spend. */
  const DEFAULT_MAX_OUTPUT_TOKENS = 8000;
  const ACCESS_HEADER = 'X-Hearth-Access';

  /* Hearth's tool descriptors into the shape the Responses API wants.

     `strict: true` is the point of this function. The kernel validates every argument again
     on arrival and refuses what does not fit, so a malformed call is already safe — but a
     refusal costs a whole round trip and reads to the user as Hearth being slow and stupid.
     Having the provider enforce the schema on the way out turns most of those into calls
     that simply work.

     Strict mode requires every property to be listed as required, with optionals expressed
     as nullable. Hearth's schemas are honestly optional, so rather than rewriting thirty-four
     of them to satisfy one provider's constraint, `strict` is set only where the schema
     already qualifies. Everything else goes out non-strict and is caught by the kernel. */
  function toProviderTools(tools) {
    return (Array.isArray(tools) ? tools : []).map(tool => {
      const parameters = tool.inputSchema || { type: 'object', properties: {}, required: [], additionalProperties: false };
      const properties = parameters.properties || {};
      const required = Array.isArray(parameters.required) ? parameters.required : [];
      const strictEligible = parameters.type === 'object'
        && parameters.additionalProperties === false
        && Object.keys(properties).length === required.length
        && Object.keys(properties).every(key => required.includes(key));
      return {
        type: 'function',
        name: tool.name,
        description: String(tool.description || ''),
        parameters,
        strict: strictEligible
      };
    });
  }

  /* Hearth's neutral turn transcript into Responses API input items.

     Three shapes arrive from the runtime: plain role messages, an assistant turn that
     requested tools, and a tool result. Only the last two are interesting. A tool result
     goes back as `function_call_output` against the `call_id` the model issued, and its
     payload is JSON-stringified because that field takes a string — the model reads the
     receipt, including its failures, exactly as the kernel wrote it. */
  function toProviderInput(input) {
    const items = [];
    for (const entry of Array.isArray(input) ? input : []) {
      if (!entry || typeof entry !== 'object') continue;

      if (entry.role === 'tool') {
        items.push({
          type: 'function_call_output',
          call_id: String(entry.callId ?? ''),
          output: JSON.stringify(entry.output ?? null)
        });
        continue;
      }

      if (entry.role === 'assistant' && Array.isArray(entry.toolCalls) && entry.toolCalls.length) {
        if (entry.content) items.push({ role: 'assistant', content: String(entry.content) });
        for (const call of entry.toolCalls) {
          /* Replayed verbatim when the provider's own item is available, because the model
             matching its call ids to the outputs below depends on them being identical, and
             because a reasoning item is only usable by the model that wrote it — its
             `encrypted_content` is opaque to us and must go back exactly as it came. */
          if (call && (call.type === 'function_call' || call.type === 'reasoning')) { items.push(call); continue; }
          items.push({
            type: 'function_call',
            call_id: String(call?.callId ?? call?.call_id ?? ''),
            name: String(call?.name ?? ''),
            arguments: typeof call?.arguments === 'string' ? call.arguments : JSON.stringify(call?.arguments ?? {})
          });
        }
        continue;
      }

      const role = entry.role === 'system' ? 'system' : entry.role === 'assistant' ? 'assistant' : 'user';
      items.push({ role, content: String(entry.content ?? '') });
    }
    return items;
  }

  /* The provider's output array into what the runtime understands: some text, and some
     requested capabilities. Unknown item types are ignored rather than guessed at, so a new
     output kind added by OpenAI cannot break a turn. */
  function fromProviderOutput(payload) {
    const output = Array.isArray(payload?.output) ? payload.output : [];
    const textParts = [];
    const toolCalls = [];
    /* Ordered, opaque, and replayed as-is on the next pass of this turn. Reasoning items sit
       here alongside the calls they led to, which is why order is preserved rather than the
       calls being collected on their own. */
    const replayItems = [];

    for (const item of output) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'reasoning') { replayItems.push(item); continue; }
      if (item.type === 'function_call') {
        let args = {};
        try { args = item.arguments ? JSON.parse(item.arguments) : {}; }
        catch (error) {
          /* A model that emitted invalid JSON is reported as a call with an argument error
             rather than dropped. Dropping it would leave the model waiting for a result it
             never gets, and the turn would spin until its budget ran out. */
          toolCalls.push({ callId: String(item.call_id || item.id || ''), name: String(item.name || ''), arguments: {}, parseError: true });
          replayItems.push(item);
          continue;
        }
        toolCalls.push({ callId: String(item.call_id || item.id || ''), name: String(item.name || ''), arguments: args });
        replayItems.push(item);
        continue;
      }
      if (item.type === 'message' || item.role === 'assistant') {
        const content = Array.isArray(item.content) ? item.content : [];
        for (const part of content) {
          if (part && (part.type === 'output_text' || part.type === 'text') && part.text) textParts.push(String(part.text));
        }
        if (typeof item.content === 'string') textParts.push(item.content);
      }
    }

    // `output_text` is the API's own convenience field; used only when nothing was parsed.
    const text = textParts.join('').trim() || (typeof payload?.output_text === 'string' ? payload.output_text.trim() : '');
    return {
      text: text || null,
      toolCalls,
      /* Every dimension the provider reports, and `null` for every one it does not.

         `null` rather than `0` throughout, because the two mean opposite things and the
         difference decides whether a cost figure can be trusted: a turn that used no cached
         input and a turn whose provider did not mention caching look identical once both are
         zero, and only one of them is priceable.

         Two containment rules travel with these numbers and are relied on by
         `turn-cost.js` — `cached_tokens` is a subset of `input_tokens`, and
         `reasoning_tokens` is a subset of `output_tokens`. Neither is additive, and treating
         either as a separate quantity double-counts it. */
      usage: payload?.usage ? {
        inputTokens: payload.usage.input_tokens ?? null,
        outputTokens: payload.usage.output_tokens ?? null,
        cachedInputTokens: payload.usage.input_tokens_details?.cached_tokens ?? null,
        /* Billed inside `output_tokens` and invisible without this line. Worth its own
           dimension anyway: it is the only measure of how much of a turn's spend went on
           thinking rather than on the sentence, which is the number that tells you whether a
           reasoning-effort setting was worth it. */
        reasoningTokens: payload.usage.output_tokens_details?.reasoning_tokens ?? null,
        totalTokens: payload.usage.total_tokens ?? null
      } : null,
      raw: { responseId: payload?.id || null, status: payload?.status || null, replayItems }
    };
  }

  /* Provider and network failures as named reasons rather than thrown strings, because the
     runtime has to tell the user something true and "something went wrong" is not it. */
  function describeFailure(status, body) {
    if (status === 401 || status === 403) return { status: 'model_unauthorized', message: 'Hearth’s intelligence endpoint refused the request. Check how it is configured.' };
    if (status === 429) return { status: 'model_rate_limited', message: 'Hearth’s intelligence is busy right now. Try again in a moment.' };
    if (status === 400) return { status: 'model_rejected_request', message: `The model rejected the request${body ? `: ${body}` : ''}.` };
    if (status >= 500) return { status: 'model_unavailable', message: 'Hearth could not reach its intelligence just now. Nothing was changed.' };
    return { status: 'model_error', message: `The model returned an unexpected response (${status}).` };
  }

  function refusalCode(text) {
    try {
      const parsed = JSON.parse(String(text || ''));
      const code = typeof parsed?.code === 'string' ? parsed.code : parsed?.error?.code;
      return typeof code === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(code) ? code : null;
    } catch (error) { return null; }
  }

  function createOpenAIResponsesAdapter({
    getEndpoint,
    getModel = () => DEFAULT_MODEL,
    /* The proxy's access code, when it has one. Read per request so a correction takes effect on
       the next sentence, and never put anywhere but the one header. */
    getAccessCode = () => '',
    fetchImpl = null,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS,
    now = Date.now,
    onRequest = null,
    /* Left unset so the provider's own default applies. It is a knob rather than a value
       because reasoning effort is the one model parameter that visibly trades the two things
       this loop cares about against each other — judgment and latency — and the honest way to
       pick it is to measure both, one change at a time, not to guess here. */
    getReasoningEffort = () => null
  } = {}) {
    if (typeof getEndpoint !== 'function') throw new Error('createOpenAIResponsesAdapter requires getEndpoint()');

    const fetcher = () => fetchImpl || (typeof globalThis !== 'undefined' ? globalThis.fetch : null);

    async function respond({ instructions = '', input = [], tools = [], signal = null } = {}) {
      const endpoint = getEndpoint();
      if (!endpoint) {
        const error = new Error('Hearth has no intelligence endpoint configured.');
        error.status = 'model_not_configured';
        throw error;
      }
      const doFetch = fetcher();
      if (typeof doFetch !== 'function') {
        const error = new Error('This build cannot make network requests.');
        error.status = 'model_unavailable';
        throw error;
      }

      const body = {
        model: getModel() || DEFAULT_MODEL,
        instructions: String(instructions || ''),
        input: toProviderInput(input),
        tools: toProviderTools(tools),
        // Hearth carries its own thread and does not want the provider retaining it.
        store: false,
        /* What makes the reasoning replay above possible at all. Under `store: false` a reasoning
           item comes back carrying its `encrypted_content` only when this is asked for; without
           it the item is an id the provider never kept, and sending it back on the next pass of a
           tool-using turn is refused as an item that cannot be found. Every turn that reached for
           a tool would fail on its second request. */
        include: ['reasoning.encrypted_content'],
        max_output_tokens: maxOutputTokens,
        parallel_tool_calls: true
      };
      if (!body.tools.length) delete body.tools;
      const effort = getReasoningEffort();
      if (effort) body.reasoning = { effort: String(effort) };

      /* What was actually put on the wire, measured after the body is final.

         The runtime measures the *meaning* of a request — which part came from the
         instruction, the transcript, or retrieval — and cannot measure this: it never sees a
         tool descriptor serialized, because turning Hearth's schemas into a provider's tool
         shape happens in this file and nowhere else. So the two measurements are deliberately
         different views of the same request, taken at the only boundary where each is true.

         Characters, not bytes and emphatically not tokens. `length` is UTF-16 code units of
         the serialized JSON; it needs no encoder, means the same thing in every runtime
         Hearth runs in, and is honest about being a proxy. A tokenizer here would cost a
         second full pass over every request to produce a number the provider is about to
         report anyway. */
      const requestChars = {
        instructions: body.instructions.length,
        tools: body.tools ? JSON.stringify(body.tools).length : 0,
        input: JSON.stringify(body.input).length
      };
      requestChars.total = requestChars.instructions + requestChars.tools + requestChars.input;

      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
      if (signal && controller) {
        if (signal.aborted) controller.abort();
        else if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', () => controller.abort(), { once: true });
      }

      const startedAt = now();
      const accessCode = String(getAccessCode() || '').trim();
      let response;
      try {
        response = await doFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(accessCode ? { [ACCESS_HEADER]: accessCode } : {}) },
          body: JSON.stringify(body),
          signal: controller ? controller.signal : undefined
        });
      } catch (error) {
        const aborted = error?.name === 'AbortError';
        const failure = new Error(aborted ? 'Hearth’s intelligence took too long to answer.' : 'Hearth could not reach its intelligence.');
        failure.status = aborted ? 'model_timeout' : 'model_unavailable';
        throw failure;
      } finally {
        if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
      }

      if (!response.ok) {
        let answer = '';
        try { answer = String(await response.text()).slice(0, 2000); } catch (e) { answer = ''; }
        const described = describeFailure(response.status, answer.slice(0, 300));
        const failure = new Error(described.message);
        failure.status = described.status;
        failure.httpStatus = response.status;
        /* Which refusal it was, in the answer's own structured terms and never its free text: the
           proxy's `access_code_refused`, or OpenAI's code — `invalid_api_key`, `model_not_found`.
           Two 401s that need different fixes are otherwise the same number. */
        const code = refusalCode(answer);
        if (code) failure.reason = code;
        throw failure;
      }

      let payload;
      try { payload = await response.json(); }
      catch (error) {
        const failure = new Error('Hearth could not read the model’s answer.');
        failure.status = 'model_malformed_response';
        throw failure;
      }

      const mapped = fromProviderOutput(payload);
      /* A response with neither text nor a tool call is malformed as far as a turn is
         concerned: the runtime would end the turn silently and the user would see nothing.
         One such response is not malformed at all — the model ran out of its output budget
         while still thinking — and is named apart, because the fix for it is the budget, not
         the provider. */
      if (!mapped.text && !mapped.toolCalls.length) {
        const ranOut = payload?.status === 'incomplete';
        const failure = new Error(ranOut ? 'Hearth’s intelligence ran out of room before it could answer.' : 'Hearth’s intelligence returned nothing usable.');
        failure.status = ranOut ? 'model_incomplete' : 'model_malformed_response';
        if (ranOut) failure.reason = String(payload?.incomplete_details?.reason || 'unknown');
        throw failure;
      }
      if (typeof onRequest === 'function') {
        try {
          onRequest({
            durationMs: now() - startedAt,
            model: body.model,
            toolsOffered: body.tools ? body.tools.length : 0,
            inputItems: body.input.length,
            usage: mapped.usage
          });
        } catch (e) { /* metrics must never break a turn */ }
      }
      /* Which model actually served this call, reported by the call itself.

         The bridge could read the configured model out of storage instead, and used to — but
         that answers "what is configured now", not "what answered then". The two differ
         across a mid-session model change and across every historical record, which is
         exactly when a cost or latency figure most needs to say which model it belongs to.
         The provider's own echo is preferred over the request when present. */
      mapped.model = payload?.model ? String(payload.model) : body.model;
      mapped.requestChars = requestChars;
      return mapped;
    }

    return Object.freeze({
      respond,
      // Whether each part is set, never what it is.
      describeRequestShape: () => ({ model: getModel() || DEFAULT_MODEL, endpoint: !!getEndpoint(), accessCode: !!String(getAccessCode() || '').trim() })
    });
  }

  return Object.freeze({
    DEFAULT_MODEL, DEFAULT_MAX_OUTPUT_TOKENS, ACCESS_HEADER, createOpenAIResponsesAdapter,
    toProviderTools, toProviderInput, fromProviderOutput, describeFailure
  });
});
