/* OpenAI, as Hearth would meet it — without ever meeting it.

   Realistic Responses API payloads (the whole object, reasoning items with opaque
   `encrypted_content`, function calls with their own ids, usage with its details), realistic error
   bodies, and audio in the shape the speech endpoint returns. Everything is answered by a transport
   the tests hand to Hearth in place of `fetch`, so every request is read, and answered, before it
   could leave the process — and the offline guard stands behind that in case one ever tried.

   Not a test file: it lives under `tests/support/` so `node --test tests/*.mjs` does not collect it. */
import './offline-guard.mjs';

let sequence = 0;
const next = () => (sequence += 1);
const hex = (seed, length) => {
  let out = '';
  let value = (seed * 2654435761) >>> 0;
  while (out.length < length) {
    value = (value * 1103515245 + 12345) >>> 0;
    out += value.toString(16).padStart(8, '0');
  }
  return out.slice(0, length);
};

export const reasoningItem = () => {
  const n = next();
  return { id: `rs_${hex(n, 48)}`, type: 'reasoning', summary: [], encrypted_content: `gAAAAABo${hex(n + 7, 120)}` };
};

export const functionCallItem = (name, args) => {
  const n = next();
  return {
    id: `fc_${hex(n, 48)}`,
    type: 'function_call',
    status: 'completed',
    arguments: typeof args === 'string' ? args : JSON.stringify(args ?? {}),
    call_id: `call_${hex(n + 3, 24)}`,
    name
  };
};

export const messageItem = text => ({
  id: `msg_${hex(next(), 48)}`,
  type: 'message',
  status: 'completed',
  role: 'assistant',
  content: [{ type: 'output_text', annotations: [], logprobs: [], text }]
});

/* The whole response object, as `POST /v1/responses` returns it with `store: false`. */
export function responsePayload({ output = [], model = 'gpt-5.6-terra', status = 'completed', incomplete = null, usage = undefined } = {}) {
  return {
    id: `resp_${hex(next(), 48)}`,
    object: 'response',
    created_at: 1790000000 + sequence,
    status,
    background: false,
    error: null,
    incomplete_details: incomplete,
    instructions: null,
    max_output_tokens: 8000,
    max_tool_calls: null,
    model,
    output,
    parallel_tool_calls: true,
    previous_response_id: null,
    reasoning: { effort: 'medium', summary: null },
    service_tier: 'default',
    store: false,
    temperature: 1,
    text: { format: { type: 'text' }, verbosity: 'medium' },
    tool_choice: 'auto',
    tools: [],
    top_logprobs: 0,
    top_p: 1,
    truncation: 'disabled',
    usage: usage === undefined ? {
      input_tokens: 5120,
      input_tokens_details: { cached_tokens: 3840 },
      output_tokens: 212,
      output_tokens_details: { reasoning_tokens: 160 },
      total_tokens: 5332
    } : usage,
    user: null,
    metadata: {}
  };
}

/* One step of a turn, from a compact description: tool calls, a sentence, or both. */
export function stepPayload(step = {}) {
  const output = [];
  if (step.reasoning !== false) output.push(reasoningItem());
  for (const call of step.toolCalls || []) output.push(functionCallItem(call.name, call.arguments));
  if (step.text) output.push(messageItem(step.text));
  return responsePayload({ output, ...(step.model ? { model: step.model } : {}) });
}

/* What OpenAI answers when it refuses — shaped exactly like the real thing, including the masked
   key fragment a rejected key is quoted with. Obviously not a key: the middle is asterisks. */
export const ERROR_BODIES = Object.freeze({
  401: JSON.stringify({ error: { message: 'Incorrect API key provided: sk-proj-****************************WXYZ. You can find your API key at https://platform.openai.com/account/api-keys.', type: 'invalid_request_error', param: null, code: 'invalid_api_key' } }),
  429: JSON.stringify({ error: { message: 'Rate limit reached for gpt-5.6-terra in organization org-test on requests per min (RPM): Limit 500, Used 500, Requested 1.', type: 'requests', param: null, code: 'rate_limit_exceeded' } }),
  400: JSON.stringify({ error: { message: "Invalid value: 'gpt-5.6'. Supported values are listed in the documentation.", type: 'invalid_request_error', param: 'model', code: 'invalid_value' } }),
  500: JSON.stringify({ error: { message: 'The server had an error while processing your request. Sorry about that!', type: 'server_error', param: null, code: null } }),
  speechVoice: JSON.stringify({ error: { message: "Invalid value: 'cedar-typo'. Supported values are: 'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'nova', 'sage', 'shimmer', 'verse', 'marin', and 'cedar'.", type: 'invalid_request_error', param: 'voice', code: 'invalid_value' } })
});

/* Silence, as a valid MP3: MPEG-1 Layer III frames, 128 kbps, 44.1 kHz, mono, no CRC, and no
   audio data in them. Made here rather than kept as a binary file; decodes to `seconds` of quiet. */
export function silentMp3({ seconds = 1 } = {}) {
  const header = [0xFF, 0xFB, 0x90, 0xC4];
  const frameLength = 417;
  const frames = Math.max(1, Math.round(seconds * 44100 / 1152));
  const bytes = new Uint8Array(frames * frameLength);
  for (let frame = 0; frame < frames; frame += 1) bytes.set(header, frame * frameLength);
  return bytes;
}

const headersOf = headers => {
  const out = {};
  if (!headers) return out;
  const entries = typeof headers.entries === 'function' && !Array.isArray(headers) ? [...headers.entries()] : Object.entries(headers);
  for (const [name, value] of entries) out[String(name).toLowerCase()] = String(value);
  return out;
};

/* Hearth's `fetch`, answered here. Requests to the conversation's address are answered from
   `steps` (one per model round trip, each a compact step, a function of the request body, or
   `{ httpStatus, body }`, `{ networkError: true }`, `{ rawBody }`, `{ payload }`); requests to its
   `/speech` route go to `speech`, which returns `{ audio, contentType }`, `{ httpStatus, body }`,
   `{ networkError: true }`, or a promise of one — a test holds a promise to keep a voice pending.
   Anything else is refused: a test transport that forwarded would not be one. */
export function fixtureTransport({ steps = [], speech = null } = {}) {
  let index = 0;
  const transport = {
    seen: [],
    requests: [],
    speechRequests: [],
    get requestCount() { return transport.requests.length; },
    async fetch(url, options = {}) {
      const href = String(url);
      const headers = headersOf(options.headers);
      transport.seen.push({ url: href, method: options.method || 'GET', headers });
      if (options.signal?.aborted) throw Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

      if (/\/speech(?:[?#]|$)/.test(href)) {
        const body = JSON.parse(options.body);
        const record = { url: href, headers, body };
        transport.speechRequests.push(record);
        const answer = await new Promise((resolve, reject) => {
          if (options.signal) options.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })), { once: true });
          Promise.resolve(typeof speech === 'function' ? speech(body, record) : { audio: silentMp3() }).then(resolve, reject);
        });
        if (answer?.networkError) throw new TypeError('Load failed');
        if (answer?.httpStatus) return new Response(answer.body ?? '', { status: answer.httpStatus, headers: { 'Content-Type': 'application/json' } });
        return new Response(answer?.audio ?? silentMp3(), { status: 200, headers: { 'Content-Type': answer?.contentType || 'audio/mpeg' } });
      }

      const body = JSON.parse(options.body);
      transport.requests.push({ url: href, headers, body });
      const step = typeof steps === 'function' ? steps(body, transport.requests.length - 1) : steps[Math.min(index, steps.length - 1)];
      index += 1;
      const resolved = typeof step === 'function' ? step(body, transport.requests.length - 1) : step;
      if (resolved?.networkError) throw new TypeError('Load failed');
      if (resolved?.httpStatus) return new Response(resolved.body ?? ERROR_BODIES[resolved.httpStatus] ?? '', { status: resolved.httpStatus, headers: { 'Content-Type': 'application/json' } });
      if (resolved?.rawBody !== undefined) return new Response(resolved.rawBody, { status: 200, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify(resolved?.payload || stepPayload(resolved || {})), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
  };
  return transport;
}
