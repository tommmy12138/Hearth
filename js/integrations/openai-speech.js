/* Hearth's reply, turned into a voice.

   The sibling of `openai-responses.js`, and the only other file that knows OpenAI's wire formats.
   It is handed a sentence Hearth has already decided to say — shown on screen, grounded against
   the receipts, filtered for speech by `spoken-replies.js` — and asks the proxy's `/speech` route
   to say it in a natural voice. It never sees the conversation, a store, a tool or a person, and
   it cannot change what is said: the words that go out are the words it was given.

   **Downstream of the truth, and replaceable.** Nothing here decides whether anything was saved
   or what a reply says. A failure here costs only the voice: the reply is already on screen, the
   turn already happened, and the caller says nothing rather than reach for another voice.

   **The key is never here**, as in `openai-responses.js`. The address is the same proxy the
   conversation thinks through, with `/speech` added; the proxy holds the key. What may be sent
   is that proxy's access code.

   **One delivery instruction, and no personality system.** `gpt-4o-mini-tts` takes a short
   instruction about how to speak. There is exactly one, below; the voice itself is the one the
   user chose when they met Hearth (`hearth-voice.js`). */
(function installOpenAISpeech(root, factory) {
  const api = factory();
  if (root) root.HearthOpenAISpeech = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function openAISpeechFactory() {
  'use strict';

  const DEFAULT_SPEECH_MODEL = 'gpt-4o-mini-tts';
  /* The voice for "Warm", the default in `hearth-voice.js`. Used only when no choice can be read. */
  const DEFAULT_VOICE = 'cedar';
  /* MP3: what the endpoint returns by default, and what AVAudioPlayer decodes with no help. */
  const DEFAULT_FORMAT = 'mp3';
  /* A voice that has not arrived within this is a reply the user has already read. It is not
     said at all then — see natural-voice.js — rather than in another voice, out of nowhere. */
  const DEFAULT_TIMEOUT_MS = 10000;
  const MAX_INPUT_CHARS = 4096;          // the endpoint's own limit
  const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
  const ACCESS_HEADER = 'X-Hearth-Access';

  const SPEECH_INSTRUCTIONS = 'Speak naturally and warmly, like a calm, thoughtful person responding in a normal conversation. Use relaxed pacing and subtle expression, without dragging. Say names and dates clearly. Do not sound like an announcer, narrator, or customer-service system, and never be theatrical.';

  /* The proxy's speech route: the conversation's address with `/speech` added to its path. */
  function speechEndpointFor(endpoint) {
    const value = String(endpoint || '').trim();
    if (!value) return '';
    const match = value.match(/^([^?#]*?)\/*([?#].*)?$/);
    return `${match ? match[1] : value}/speech${match && match[2] ? match[2] : ''}`;
  }

  const FORMAT_BY_TYPE = Object.freeze([
    [/audio\/(?:mpeg|mp3|mpeg3)/i, 'mp3'],
    [/audio\/(?:aac|x-aac|aacp)/i, 'aac'],
    [/audio\/(?:wav|x-wav|wave|vnd\.wave)/i, 'wav'],
    [/audio\/(?:ogg|opus)/i, 'opus'],
    [/audio\/(?:flac|x-flac)/i, 'flac'],
    [/audio\/(?:pcm|l16)/i, 'pcm']
  ]);
  /* What came back, by what the response says it is — the request is only a request. */
  function formatOf(contentType, requested) {
    const type = String(contentType || '');
    const known = FORMAT_BY_TYPE.find(([pattern]) => pattern.test(type));
    return known ? known[1] : String(requested || DEFAULT_FORMAT);
  }

  /* Base64 without `btoa`, which is not in every place this runs. */
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toBase64(bytes) {
    let out = '';
    let index = 0;
    for (; index + 2 < bytes.length; index += 3) {
      const n = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
      out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
    }
    const left = bytes.length - index;
    if (left === 1) {
      const n = bytes[index] << 16;
      out += `${ALPHABET[(n >> 18) & 63]}${ALPHABET[(n >> 12) & 63]}==`;
    } else if (left === 2) {
      const n = (bytes[index] << 16) | (bytes[index + 1] << 8);
      out += `${ALPHABET[(n >> 18) & 63]}${ALPHABET[(n >> 12) & 63]}${ALPHABET[(n >> 6) & 63]}=`;
    }
    return out;
  }

  function failure(status, message, extra = {}) {
    const error = new Error(message);
    error.status = status;
    Object.assign(error, extra);
    return error;
  }

  /* HTTP failures as named reasons, for the diagnostics panel and the fallback decision. */
  function describeSpeechFailure(httpStatus) {
    if (httpStatus === 401 || httpStatus === 403) return { status: 'speech_unauthorized', message: 'The speech endpoint refused the request. Check the address and access code.' };
    if (httpStatus === 429) return { status: 'speech_rate_limited', message: 'The speech service is busy right now.' };
    if (httpStatus >= 400 && httpStatus < 500) return { status: 'speech_rejected', message: `The speech service turned the request down (${httpStatus}).` };
    if (httpStatus >= 500) return { status: 'speech_unavailable', message: 'The speech service could not be reached just now.' };
    return { status: 'speech_error', message: `The speech service answered unexpectedly (${httpStatus}).` };
  }

  /* What a refusal was about, in the provider's structured terms — the parameter and the code —
     never its free text, which can quote what it was sent. */
  function refusalDetail(text) {
    try {
      const parsed = JSON.parse(String(text || ''));
      if (typeof parsed?.error === 'string') return parsed.error.slice(0, 160);
      const param = parsed?.error?.param ? String(parsed.error.param).slice(0, 40) : '';
      const code = parsed?.error?.code ? String(parsed.error.code).slice(0, 60) : '';
      return [param, code].filter(Boolean).join(': ') || null;
    } catch (error) { return null; }
  }

  function createOpenAISpeechAdapter({
    getEndpoint,
    getAccessCode = () => '',
    getModel = () => DEFAULT_SPEECH_MODEL,
    getVoice = () => DEFAULT_VOICE,
    fetchImpl = null,
    format = DEFAULT_FORMAT,
    instructions = SPEECH_INSTRUCTIONS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = Date.now,
    /* Told once per request that came back, with sizes and never the words. */
    onRequest = null
  } = {}) {
    if (typeof getEndpoint !== 'function') throw new Error('createOpenAISpeechAdapter requires getEndpoint()');

    async function synthesize(text, { signal = null } = {}) {
      const endpoint = speechEndpointFor(getEndpoint());
      if (!endpoint) throw failure('speech_not_configured', 'Hearth has no address to speak through.');
      const input = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_INPUT_CHARS);
      if (!input) throw failure('speech_empty', 'There was nothing to say.');
      const doFetch = fetchImpl || (typeof globalThis !== 'undefined' ? globalThis.fetch : null);
      if (typeof doFetch !== 'function') throw failure('speech_unavailable', 'This build cannot make network requests.');

      const model = String(getModel() || DEFAULT_SPEECH_MODEL);
      const voice = String(getVoice() || DEFAULT_VOICE);
      const accessCode = String(getAccessCode() || '').trim();
      const body = { model, voice, input, instructions: String(instructions || ''), response_format: format };
      if (!body.instructions) delete body.instructions;

      /* Stopped from outside — a newer turn, the hearth touched, the sheet closed — is not a
         failure and must not be reported as one: nothing is said, and nothing falls back. */
      let cancelled = false;
      let timedOut = false;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller && typeof setTimeout === 'function'
        ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs)
        : null;
      if (signal && controller) {
        if (signal.aborted) { cancelled = true; controller.abort(); }
        else if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', () => { cancelled = true; controller.abort(); }, { once: true });
      }
      if (cancelled) throw failure('speech_cancelled', 'Stopped before it began.');

      const startedAt = now();
      let bytes;
      let contentType = '';
      try {
        let response;
        try {
          response = await doFetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(accessCode ? { [ACCESS_HEADER]: accessCode } : {}) },
            body: JSON.stringify(body),
            signal: controller ? controller.signal : undefined
          });
        } catch (error) {
          if (cancelled) throw failure('speech_cancelled', 'Stopped while it was being made.');
          if (timedOut || error?.name === 'AbortError') throw failure('speech_timeout', 'The voice took too long to arrive.');
          throw failure('speech_unavailable', 'The speech service could not be reached.');
        }
        if (!response.ok) {
          let detail = null;
          try { detail = refusalDetail(await response.text()); } catch (error) { detail = null; }
          const described = describeSpeechFailure(response.status);
          throw failure(described.status, described.message, { httpStatus: response.status, detail });
        }
        contentType = response.headers && typeof response.headers.get === 'function' ? String(response.headers.get('content-type') || '') : '';
        let buffer;
        try { buffer = await response.arrayBuffer(); }
        catch (error) {
          if (cancelled) throw failure('speech_cancelled', 'Stopped while it was arriving.');
          if (timedOut) throw failure('speech_timeout', 'The voice took too long to arrive.');
          throw failure('speech_malformed', 'The voice could not be read.');
        }
        bytes = new Uint8Array(buffer);
      } finally {
        if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
      }
      if (cancelled) throw failure('speech_cancelled', 'Stopped while it was arriving.');
      if (!bytes.length) throw failure('speech_malformed', 'The voice came back empty.');
      if (bytes.length > MAX_AUDIO_BYTES) throw failure('speech_malformed', 'The voice came back larger than any reply could be.');

      const result = Object.freeze({
        audio: toBase64(bytes),
        format: formatOf(contentType, format),
        mimeType: contentType || null,
        bytes: bytes.length,
        model,
        voice,
        durationMs: now() - startedAt
      });
      if (typeof onRequest === 'function') {
        try { onRequest({ durationMs: result.durationMs, model, voice, format: result.format, bytes: result.bytes, inputChars: input.length }); }
        catch (error) { /* metrics must never cost a reply its voice */ }
      }
      return result;
    }

    return Object.freeze({
      synthesize,
      // Whether each part is set, never what it is.
      describe: () => ({
        endpoint: !!getEndpoint(),
        accessCode: !!String(getAccessCode() || '').trim(),
        model: String(getModel() || DEFAULT_SPEECH_MODEL),
        voice: String(getVoice() || DEFAULT_VOICE),
        format
      })
    });
  }

  return Object.freeze({
    DEFAULT_SPEECH_MODEL, DEFAULT_VOICE, DEFAULT_FORMAT, SPEECH_INSTRUCTIONS, MAX_INPUT_CHARS, ACCESS_HEADER,
    speechEndpointFor, formatOf, toBase64, describeSpeechFailure, createOpenAISpeechAdapter
  });
});
