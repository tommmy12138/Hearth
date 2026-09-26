/* Hearth's proxy: the one place an OpenAI key lives.

   The iPhone app never holds an OpenAI key. A key inside an app is a key anyone with the app can
   read, so the app holds two harmless things instead — this proxy's address, and an access code
   that only unlocks this proxy — and the proxy holds the key, adds it to each request, and passes
   the request on to OpenAI.

     Hearth on the iPhone  ──(address + access code)──▶  this proxy  ──(OpenAI key)──▶  OpenAI

   One file, no dependencies, standard web APIs only, so the same code runs in two places:

     a Cloudflare Worker   paste this whole file into the Worker's editor; secrets are set in
                           the Worker's settings. See docs/INSTALL-ON-IPHONE.md.
     this Mac              `node proxy/serve.mjs`, for the simulator or behind a tunnel.

   ## What the app may ask for

     GET  <address>          a health check you can open in Safari. Says whether the key and the
                             access code are set — never what they are.
     POST <address>          thinking: forwarded to OpenAI's Responses API (/v1/responses)
     POST <address>/speech   Hearth's reply, said aloud: forwarded to OpenAI's speech endpoint
                             (/v1/audio/speech), and the audio comes back

   Every POST carries the access code in `X-Hearth-Access`. The app never sends `Authorization`,
   and nothing the app sends is passed upstream except the request body.

   ## What it refuses, and why each rule is here

   - **No access code, or the wrong one.** A deployed proxy is reachable by anyone who learns its
     address, and without this it would spend the key for them. A deployment with no code set
     refuses everything rather than running open. The code is compared without regard to letter
     case, because the iPhone capitalises the first letter of a typed code.
   - **A thinking request that does not carry `store: false`.** Hearth keeps its own thread and does
     not want a conversation about someone's family retained upstream; a proxy that quietly
     allowed it would undo that with nothing downstream noticing.
   - **Anything Hearth itself never asks for**: a model it was not told to allow, a tool that is not
     one of Hearth's own functions (OpenAI's hosted tools are charged separately), a priority
     tier, a background or provider-kept conversation, streaming, and more input or output than
     the caps. A leaked access code can then buy only what Hearth buys. There is no rate limit
     here, so the budget set on the OpenAI project is the real ceiling.
   - **A page from any origin but Hearth's own.** On the Worker that is the iOS app alone; the
     proxy on a Mac also answers the app opened from a file or served from that Mac. A native
     caller sends no origin and is judged by the code alone.

   The key is read from the environment and goes nowhere but the `Authorization` header of the
   upstream request: never into a response, a log line, or an error. OpenAI's own error text can
   quote a masked fragment of a key it rejected, so error bodies are scrubbed of anything
   key-shaped before they are returned. */

const DEFAULTS = Object.freeze({
  upstreamBase: 'https://api.openai.com',
  /* What Hearth sends today: `openai-responses.js` › DEFAULT_MODEL and
     `openai-speech.js` › DEFAULT_SPEECH_MODEL. Widened per deployment with
     HEARTH_ALLOWED_MODELS / HEARTH_ALLOWED_SPEECH_MODELS (comma-separated). */
  allowedModels: Object.freeze(['gpt-5.6-terra']),
  allowedSpeechModels: Object.freeze(['gpt-4o-mini-tts']),
  maxOutputTokens: 16000,
  /* The largest thinking request Hearth makes is its instruction, its tools, a bounded transcript
     and one turn's lookups: well under a tenth of this. */
  maxBodyChars: 400000,
  maxSpeechChars: 4096,
  maxSpeechInstructionChars: 2000,
  minAccessCodeChars: 16
});

/* The pages allowed to read this proxy's answers. The iOS app's own scheme, always. On a Mac,
   also the app opened from a file (whose origin a browser reports as "null") and a page served
   from that Mac — never on the Worker, where any sandboxed frame on any website says "null". */
const APP_ORIGINS = Object.freeze([
  /^hearth:\/\/localhost$/,
  /^capacitor:\/\/localhost$/
]);
const DEVELOPMENT_ORIGINS = Object.freeze([
  ...APP_ORIGINS,
  /^null$/,
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/
]);

const SPEECH_FORMATS = Object.freeze(['mp3', 'aac', 'wav', 'opus', 'flac', 'pcm']);
const ACCESS_HEADER = 'X-Hearth-Access';

/* A comma-separated setting, or the default when it is unset. `null` means "any". */
function allowList(value, fallback) {
  if (value === null) return null;
  if (Array.isArray(value)) return value.map(String).map(item => item.trim()).filter(Boolean);
  const text = String(value ?? '').trim();
  if (!text) return fallback ? [...fallback] : null;
  return text.split(',').map(item => item.trim()).filter(Boolean);
}

/* Compared in time that does not depend on how much of the code was right, and without regard
   to letter case — see the header. */
function sameSecret(given, expected) {
  const a = String(given ?? '').toLowerCase();
  const b = String(expected ?? '').toLowerCase();
  if (!b) return false;
  let difference = a.length ^ b.length;
  for (let index = 0; index < b.length; index += 1) {
    difference |= (a.length ? a.charCodeAt(index % a.length) : 0) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

/* Anything shaped like an OpenAI key, masked or not, taken out of text before it is returned. */
const redactKeys = text => String(text ?? '').replace(/\bsk-[A-Za-z0-9_*.-]{3,}/g, 'sk-[redacted]');

function createHearthProxy({
  apiKey = '',
  accessCode = '',
  requireAccessCode = true,
  upstreamBase = DEFAULTS.upstreamBase,
  allowedModels = DEFAULTS.allowedModels,
  allowedSpeechModels = DEFAULTS.allowedSpeechModels,
  maxOutputTokens = DEFAULTS.maxOutputTokens,
  origins = DEVELOPMENT_ORIGINS,
  fetchImpl = null,
  now = () => Date.now(),
  /* Told once per forwarded request, with a summary and never a body or a header: model, route,
     status, latency, token counts, the names of the tools the model asked for. */
  onForward = null
} = {}) {
  const key = String(apiKey || '').trim();
  const code = String(accessCode || '').trim();
  const base = String(upstreamBase || DEFAULTS.upstreamBase).replace(/\/+$/, '');
  const models = allowList(allowedModels, DEFAULTS.allowedModels);
  const speechModels = allowList(allowedSpeechModels, DEFAULTS.allowedSpeechModels);
  const outputCap = maxOutputTokens === null ? null : Number(maxOutputTokens) || DEFAULTS.maxOutputTokens;
  const upstreamFetch = () => fetchImpl || globalThis.fetch;

  const codeProblem = () => {
    if (code && code.length < DEFAULTS.minAccessCodeChars) return `HEARTH_ACCESS_CODE must be at least ${DEFAULTS.minAccessCodeChars} characters.`;
    if (!code && requireAccessCode) return 'HEARTH_ACCESS_CODE is not set, so this proxy refuses everything rather than spending its key for anyone who finds it.';
    return null;
  };
  const ready = () => !!key && !codeProblem();

  function corsHeaders(origin) {
    if (!origin || !origins.some(pattern => pattern.test(origin))) return {};
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }

  function json(status, body, origin) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) }
    });
  }

  function report(detail) {
    if (typeof onForward !== 'function') return;
    try { onForward(Object.freeze(detail)); } catch (error) { /* a log line never breaks a request */ }
  }

  function describe() {
    return {
      service: 'hearth-proxy',
      ready: ready(),
      openaiKey: key ? 'set' : 'missing',
      accessCode: code ? (codeProblem() ? 'too short' : 'set') : (requireAccessCode ? 'missing' : 'not required'),
      ...(ready() ? {} : { problem: !key ? 'OPENAI_API_KEY is not set.' : codeProblem() }),
      thinking: { route: 'POST /', models: models || 'any' },
      speech: { route: 'POST /speech', models: speechModels || 'any' }
    };
  }

  /* One summary per thinking request — what the development proxy's metrics are built from. */
  function summariseResponses(body, payload, startedAt, status) {
    const usage = payload?.usage || null;
    return {
      route: 'responses',
      at: new Date(now()).toISOString(),
      httpStatus: status,
      model: body?.model || null,
      toolsOffered: Array.isArray(body?.tools) ? body.tools.length : 0,
      inputItems: Array.isArray(body?.input) ? body.input.length : 0,
      store: body?.store === true,
      reasoningEffort: body?.reasoning?.effort || null,
      latencyMs: now() - startedAt,
      inputTokens: usage?.input_tokens ?? null,
      cachedInputTokens: usage?.input_tokens_details?.cached_tokens ?? null,
      outputTokens: usage?.output_tokens ?? null,
      reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? null,
      outputItems: Array.isArray(payload?.output) ? payload.output.length : 0,
      functionCalls: Array.isArray(payload?.output)
        ? payload.output.filter(item => item?.type === 'function_call').map(item => item.name)
        : []
    };
  }

  async function forward(path, body) {
    return upstreamFetch()(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // The one line that is the entire reason this proxy exists.
        Authorization: `Bearer ${key}`
      },
      body
    });
  }

  async function thinking(text, origin) {
    let body;
    try { body = JSON.parse(text); }
    catch (error) { return json(400, { error: 'Hearth sent a body this endpoint could not read.' }, origin); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'Hearth sent a body this endpoint could not read.' }, origin);

    /* `store` is Hearth's decision and the proxy does not get to change it. */
    if (body.store !== false) return json(400, { error: 'Refusing to forward a request that would be stored upstream.' }, origin);
    if (models && !models.includes(String(body.model || ''))) {
      return json(400, { error: `This proxy does not allow the model "${String(body.model || '').slice(0, 60)}". Allowed: ${models.join(', ')}.` }, origin);
    }
    if (outputCap !== null) {
      const asked = Number(body.max_output_tokens);
      if (!Number.isFinite(asked) || asked <= 0 || asked > outputCap) {
        return json(400, { error: `max_output_tokens must be set, and at most ${outputCap}.` }, origin);
      }
    }
    /* What Hearth never asks for, and a leaked code might: hosted tools charged on top, a priority
       tier, work kept or continued on the provider's side, and a stream held open. */
    if (body.tools !== undefined && (!Array.isArray(body.tools) || body.tools.some(tool => tool?.type !== 'function'))) {
      return json(400, { error: 'Only Hearth’s own function tools are forwarded.' }, origin);
    }
    if (body.service_tier !== undefined && body.service_tier !== null && !['auto', 'default'].includes(String(body.service_tier))) {
      return json(400, { error: 'This proxy does not forward a service tier.' }, origin);
    }
    for (const field of ['background', 'conversation', 'previous_response_id', 'stream']) {
      if (body[field] !== undefined && body[field] !== null && body[field] !== false) {
        return json(400, { error: `This proxy does not forward "${field}".` }, origin);
      }
    }

    const startedAt = now();
    let upstream;
    try { upstream = await forward('/v1/responses', text); }
    catch (error) {
      /* Deliberately not `error.message`: a fetch failure can carry the request it was making,
         and the request carries the key. */
      report({ route: 'responses', at: new Date(now()).toISOString(), httpStatus: 502, model: body.model || null, latencyMs: now() - startedAt, upstreamUnreachable: true });
      return json(502, { error: 'The intelligence endpoint could not reach the provider.' }, origin);
    }
    const answer = await upstream.text();
    /* Read back only when someone is listening for a summary: a Worker's CPU is metered. */
    if (typeof onForward === 'function') {
      let payload = null;
      try { payload = JSON.parse(answer); } catch (error) { payload = null; }
      report(summariseResponses(body, payload, startedAt, upstream.status));
    }

    // Returned unchanged when it succeeded; a failure is scrubbed and otherwise left for the app to read.
    return new Response(upstream.ok ? answer : redactKeys(answer), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) }
    });
  }

  async function speech(text, origin) {
    let body;
    try { body = JSON.parse(text); }
    catch (error) { return json(400, { error: 'Hearth sent a body this endpoint could not read.' }, origin); }
    const model = String(body?.model || '');
    const voice = String(body?.voice || '');
    const input = typeof body?.input === 'string' ? body.input : '';
    const instructions = body?.instructions == null ? '' : String(body.instructions);
    const format = body?.response_format == null ? '' : String(body.response_format);

    if (speechModels && !speechModels.includes(model)) {
      return json(400, { error: `This proxy does not allow the speech model "${model.slice(0, 60)}". Allowed: ${speechModels.join(', ')}.` }, origin);
    }
    if (!/^[a-z0-9_-]{1,40}$/i.test(voice)) return json(400, { error: 'A voice is required.' }, origin);
    if (!input.trim() || input.length > DEFAULTS.maxSpeechChars) return json(400, { error: `The text to say must be 1 to ${DEFAULTS.maxSpeechChars} characters.` }, origin);
    if (instructions.length > DEFAULTS.maxSpeechInstructionChars) return json(400, { error: 'The delivery instruction is too long.' }, origin);
    if (format && !SPEECH_FORMATS.includes(format)) return json(400, { error: 'That audio format is not offered.' }, origin);

    /* Rebuilt rather than passed through: only these fields reach OpenAI. */
    const outgoing = JSON.stringify({
      model, voice, input,
      ...(instructions ? { instructions } : {}),
      ...(format ? { response_format: format } : {})
    });
    const startedAt = now();
    let upstream;
    try { upstream = await forward('/v1/audio/speech', outgoing); }
    catch (error) {
      report({ route: 'speech', at: new Date(now()).toISOString(), httpStatus: 502, model, voice, latencyMs: now() - startedAt, upstreamUnreachable: true });
      return json(502, { error: 'The speech endpoint could not reach the provider.' }, origin);
    }
    if (!upstream.ok) {
      const detail = redactKeys((await upstream.text()).slice(0, 1000));
      report({ route: 'speech', at: new Date(now()).toISOString(), httpStatus: upstream.status, model, voice, latencyMs: now() - startedAt });
      return new Response(detail || JSON.stringify({ error: 'The speech provider refused the request.' }), {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) }
      });
    }
    const audio = await upstream.arrayBuffer();
    report({ route: 'speech', at: new Date(now()).toISOString(), httpStatus: upstream.status, model, voice, latencyMs: now() - startedAt, audioBytes: audio.byteLength, inputChars: input.length });
    return new Response(audio, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg',
        'Cache-Control': 'no-store',
        ...corsHeaders(origin)
      }
    });
  }

  async function handle(request) {
    const origin = request.headers.get('origin');
    const method = String(request.method || 'GET').toUpperCase();

    if (method === 'GET') return json(200, describe(), origin);

    /* A page from anywhere else is refused before anything is read. Withholding the CORS header
       alone would only stop that page reading the answer: a plain-text POST needs no preflight,
       so it would still reach OpenAI and still spend the key. */
    if (origin && !Object.keys(corsHeaders(origin)).length) {
      return json(403, { error: 'This endpoint answers Hearth only.' }, null);
    }
    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(origin),
          'Access-Control-Allow-Methods': 'GET, POST',
          'Access-Control-Allow-Headers': `Content-Type, ${ACCESS_HEADER}`,
          'Access-Control-Max-Age': '600'
        }
      });
    }
    if (method !== 'POST') return json(405, { error: 'This endpoint accepts POST only.' }, origin);

    if (!key) return json(503, { error: 'This proxy has no OPENAI_API_KEY set.' }, origin);
    const problem = codeProblem();
    if (problem) return json(503, { error: problem }, origin);
    /* `code` tells the app this refusal apart from OpenAI refusing the key, which also arrives
       as a 401 — the one question worth answering first on a device. */
    if (code && !sameSecret(request.headers.get(ACCESS_HEADER), code)) {
      return json(401, { error: 'This Hearth is not allowed to use this endpoint. Check the access code.', code: 'access_code_refused' }, origin);
    }

    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > DEFAULTS.maxBodyChars * 4) return json(413, { error: 'That request is too large.' }, origin);
    const text = await request.text();
    if (text.length > DEFAULTS.maxBodyChars) return json(413, { error: 'That request is too large.' }, origin);

    let path = '/';
    try { path = new URL(request.url).pathname.replace(/\/+$/, ''); } catch (error) { path = ''; }
    return /\/speech$/.test(path) ? speech(text, origin) : thinking(text, origin);
  }

  return Object.freeze({ handle, describe, ready });
}

/* The Cloudflare Worker. Secrets are set in the Worker's settings, never in this file:
     OPENAI_API_KEY        your OpenAI key
     HEARTH_ACCESS_CODE    a long code you make up; the same code is entered in Hearth
   Optional: HEARTH_ALLOWED_MODELS, HEARTH_ALLOWED_SPEECH_MODELS (comma-separated).
   The access code is required here: a Worker is on the public internet. */
export default {
  async fetch(request, env) {
    return createHearthProxy({
      apiKey: env?.OPENAI_API_KEY,
      accessCode: env?.HEARTH_ACCESS_CODE,
      requireAccessCode: true,
      origins: APP_ORIGINS,
      allowedModels: env?.HEARTH_ALLOWED_MODELS,
      allowedSpeechModels: env?.HEARTH_ALLOWED_SPEECH_MODELS
    }).handle(request);
  },
  /* For `proxy/serve.mjs` and the tests. On the default export rather than as named exports, so
     the file stays a plain Worker module with one entry point. */
  createHearthProxy,
  DEFAULTS,
  ACCESS_HEADER,
  APP_ORIGINS,
  DEVELOPMENT_ORIGINS
};
