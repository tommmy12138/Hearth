/* The proxy that holds the OpenAI key, tested without OpenAI.

   `proxy/hearth-proxy.mjs` is the one place a key lives. These tests hold it to what it promises —
   refuses without the access code, refuses what Hearth would never send, adds the key on the way
   out and nowhere else, scrubs key-shaped text from what comes back — against a stand-in for
   OpenAI: a recording function in place of `fetch`, or a fake upstream on 127.0.0.1 behind a real
   socket. The key is a fake one throughout; nothing here could spend anything.

   The last test is the whole path the iPhone will take, run on this machine: the real Hearth, the
   real adapters, the real proxy, a fake OpenAI — "I met Daniel tonight" thought about and said
   aloud, over real sockets, with the access code and the key each going only where they belong. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import hearthProxy from '../proxy/hearth-proxy.mjs';
import { startLocalProxy } from '../proxy/serve.mjs';
import { createWorld } from './support/hearth-world.mjs';
import { stepPayload, silentMp3, ERROR_BODIES } from './support/openai-fixtures.mjs';

const FAKE_KEY = 'sk-test-not-a-real-key';
const CODE = 'maple-orbit-candle-river-42';
const ORIGIN = 'hearth://localhost';

/* OpenAI, as a function: records what it was sent and answers from a queue. */
function upstreamStandIn(answers = []) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), method: options.method, headers: { ...options.headers }, body: options.body });
    const answer = answers.length ? answers.shift() : { json: stepPayload({ text: 'ok' }) };
    if (answer.throws) throw new TypeError(`connect ECONNREFUSED — request to ${url} with Authorization: Bearer ${FAKE_KEY}`);
    if (answer.audio) return new Response(answer.audio, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    return new Response(answer.text ?? JSON.stringify(answer.json), { status: answer.status || 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

const proxyWith = (upstream, options = {}) => hearthProxy.createHearthProxy({
  apiKey: FAKE_KEY, accessCode: CODE, upstreamBase: 'https://openai.stand-in', fetchImpl: upstream.fetchImpl, ...options
});

const post = (path, body, { code = CODE, origin = ORIGIN, raw = null } = {}) => new Request(`https://hearth-proxy.example${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(code ? { 'X-Hearth-Access': code } : {}), ...(origin ? { Origin: origin } : {}) },
  body: raw ?? JSON.stringify(body)
});

const thinkingBody = (overrides = {}) => ({
  model: 'gpt-5.6-terra', instructions: 'You are Hearth.', input: [{ role: 'user', content: 'I met Daniel tonight.' }],
  store: false, max_output_tokens: 8000, parallel_tool_calls: true, ...overrides
});

// ── Refusing ─────────────────────────────────────────────────────────────────────

test('the Worker refuses everything when its key or its access code is missing, and says which', async () => {
  const realFetch = globalThis.fetch;
  const reached = [];
  globalThis.fetch = async (...args) => { reached.push(args); throw new Error('must not be reached'); };
  try {
    const noKey = await hearthProxy.fetch(post('/', thinkingBody()), { HEARTH_ACCESS_CODE: CODE });
    assert.equal(noKey.status, 503);
    assert.match((await noKey.json()).error, /OPENAI_API_KEY/);

    /* A Worker is on the public internet: without a code it would spend the key for anyone. */
    const noCode = await hearthProxy.fetch(post('/', thinkingBody(), { code: null }), { OPENAI_API_KEY: FAKE_KEY });
    assert.equal(noCode.status, 503);
    assert.match((await noCode.json()).error, /HEARTH_ACCESS_CODE is not set/);

    const shortCode = await hearthProxy.fetch(post('/', thinkingBody(), { code: 'short' }), { OPENAI_API_KEY: FAKE_KEY, HEARTH_ACCESS_CODE: 'short' });
    assert.equal(shortCode.status, 503);
    assert.match((await shortCode.json()).error, /at least 16 characters/);

    const wrongCode = await hearthProxy.fetch(post('/', thinkingBody(), { code: 'not-the-right-code-at-all' }), { OPENAI_API_KEY: FAKE_KEY, HEARTH_ACCESS_CODE: CODE });
    assert.equal(wrongCode.status, 401);
    assert.equal((await wrongCode.json()).code, 'access_code_refused', 'told apart from OpenAI refusing the key, which is also a 401');
    const noCodeSent = await hearthProxy.fetch(post('/', thinkingBody(), { code: null }), { OPENAI_API_KEY: FAKE_KEY, HEARTH_ACCESS_CODE: CODE });
    assert.equal(noCodeSent.status, 401);
    assert.equal(reached.length, 0, 'nothing reached OpenAI');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('opened in Safari, the address says whether it is ready — and never what its secrets are', async () => {
  const ready = await (await hearthProxy.fetch(new Request('https://hearth-proxy.example/'), { OPENAI_API_KEY: FAKE_KEY, HEARTH_ACCESS_CODE: CODE })).json();
  assert.equal(ready.service, 'hearth-proxy');
  assert.equal(ready.ready, true);
  assert.equal(ready.openaiKey, 'set');
  assert.equal(ready.accessCode, 'set');
  assert.deepEqual(ready.thinking.models, ['gpt-5.6-terra']);
  assert.deepEqual(ready.speech.models, ['gpt-4o-mini-tts']);
  const notReady = await (await hearthProxy.fetch(new Request('https://hearth-proxy.example/'), {})).json();
  assert.equal(notReady.ready, false);
  assert.equal(notReady.openaiKey, 'missing');
  assert.match(notReady.problem, /OPENAI_API_KEY/);
  const text = JSON.stringify([ready, notReady]);
  assert.ok(!text.includes(FAKE_KEY) && !text.includes(CODE), 'neither secret appears');
});

test('a page from another origin is refused before anything is read, and Hearth’s own preflight is answered', async () => {
  const upstream = upstreamStandIn();
  const proxy = proxyWith(upstream);
  const foreign = await proxy.handle(post('/', thinkingBody(), { origin: 'https://evil.example' }));
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);

  const preflight = await proxy.handle(new Request('https://hearth-proxy.example/speech', {
    method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-hearth-access' }
  }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(preflight.headers.get('access-control-allow-headers'), /X-Hearth-Access/);
  assert.equal(upstream.calls.length, 0);
});

test('what Hearth would never send is refused before it reaches OpenAI', async () => {
  const upstream = upstreamStandIn();
  const proxy = proxyWith(upstream);
  const refused = async (request, status, pattern) => {
    const response = await proxy.handle(request);
    assert.equal(response.status, status);
    if (pattern) assert.match((await response.json()).error, pattern);
  };
  await refused(post('/', thinkingBody({ store: true })), 400, /stored upstream/);
  await refused(post('/', thinkingBody({ store: undefined })), 400, /stored upstream/);
  await refused(post('/', thinkingBody({ model: 'gpt-5.6-sol' })), 400, /does not allow the model/);
  await refused(post('/', thinkingBody({ max_output_tokens: 100000 })), 400, /max_output_tokens/);
  await refused(post('/', thinkingBody({ max_output_tokens: undefined })), 400, /max_output_tokens/);
  await refused(post('/', null, { raw: '{not json' }), 400, /could not read/);
  await refused(post('/', null, { raw: 'x'.repeat(400001) }), 413, /too large/);
  /* What a leaked code might ask for, and Hearth never does. */
  await refused(post('/', thinkingBody({ tools: [{ type: 'web_search' }] })), 400, /function tools/);
  await refused(post('/', thinkingBody({ tools: [{ type: 'function', name: 'x', parameters: {} }, { type: 'code_interpreter', container: { type: 'auto' } }] })), 400, /function tools/);
  await refused(post('/', thinkingBody({ service_tier: 'priority' })), 400, /service tier/);
  await refused(post('/', thinkingBody({ background: true })), 400, /"background"/);
  await refused(post('/', thinkingBody({ previous_response_id: 'resp_123' })), 400, /"previous_response_id"/);
  await refused(post('/', thinkingBody({ conversation: 'conv_123' })), 400, /"conversation"/);
  await refused(post('/', thinkingBody({ stream: true })), 400, /"stream"/);
  await refused(post('/speech', { model: 'tts-1-hd', voice: 'cedar', input: 'Hello.' }), 400, /speech model/);
  await refused(post('/speech', { model: 'gpt-4o-mini-tts', voice: 'cedar; drop', input: 'Hello.' }), 400, /voice/);
  await refused(post('/speech', { model: 'gpt-4o-mini-tts', voice: 'cedar', input: '' }), 400, /1 to 4096/);
  await refused(post('/speech', { model: 'gpt-4o-mini-tts', voice: 'cedar', input: 'x'.repeat(4097) }), 400, /1 to 4096/);
  await refused(post('/speech', { model: 'gpt-4o-mini-tts', voice: 'cedar', input: 'Hello.', response_format: 'midi' }), 400, /format/);
  assert.equal(upstream.calls.length, 0, 'none of it reached OpenAI');
});

// ── Forwarding ───────────────────────────────────────────────────────────────────

test('the code is the code whatever the letter case, because iOS capitalises the first letter of a typed one', async () => {
  const upstream = upstreamStandIn([{ json: stepPayload({ text: 'ok' }) }]);
  const proxy = proxyWith(upstream);
  const capitalised = await proxy.handle(post('/', thinkingBody({ include: ['reasoning.encrypted_content'], service_tier: 'auto' }), { code: 'Maple-orbit-candle-river-42' }));
  assert.equal(capitalised.status, 200, 'and what Hearth really sends — include, an automatic tier — is forwarded');
  const wrong = await proxy.handle(post('/', thinkingBody(), { code: 'maple-orbit-candle-river-43' }));
  assert.equal(wrong.status, 401);
  assert.equal(upstream.calls.length, 1);
});

test('the Worker answers the iOS app’s origin only; the Mac proxy also answers a page from a file or from the Mac', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('must not be reached'); };
  try {
    const env = { OPENAI_API_KEY: FAKE_KEY, HEARTH_ACCESS_CODE: CODE };
    const sandboxed = await hearthProxy.fetch(post('/', thinkingBody({ store: true }), { origin: 'null' }), env);
    assert.equal(sandboxed.status, 403, 'any sandboxed frame on any website says "null"');
    const app = await hearthProxy.fetch(post('/', thinkingBody({ store: true }), { origin: 'hearth://localhost' }), env);
    assert.equal(app.status, 400, 'the app gets past the origin check (and is then refused for store: true)');
    assert.equal(app.headers.get('access-control-allow-origin'), 'hearth://localhost');
  } finally { globalThis.fetch = realFetch; }
  const mac = proxyWith(upstreamStandIn());
  const fromFile = await mac.handle(post('/', thinkingBody({ store: true }), { origin: 'null' }));
  assert.equal(fromFile.status, 400, 'the Mac proxy answers the app opened from a file');
});

test('thinking is forwarded unchanged, with the key added and the access code left behind', async () => {
  const answer = stepPayload({ toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Daniel' } }] });
  const upstream = upstreamStandIn([{ json: answer }]);
  const forwarded = [];
  const proxy = proxyWith(upstream, { onForward: detail => forwarded.push(detail) });
  const sent = JSON.stringify(thinkingBody());
  const response = await proxy.handle(post('/', null, { raw: sent }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
  assert.deepEqual(await response.json(), answer, 'the answer comes back unchanged');
  const [call] = upstream.calls;
  assert.equal(call.url, 'https://openai.stand-in/v1/responses');
  assert.equal(call.headers.Authorization, `Bearer ${FAKE_KEY}`);
  assert.equal(call.body, sent, 'the body is byte-for-byte what Hearth sent');
  assert.ok(!JSON.stringify(call.headers).includes(CODE), 'the access code stops at the proxy');
  assert.deepEqual(Object.keys(call.headers).sort(), ['Authorization', 'Content-Type']);

  assert.equal(forwarded[0].route, 'responses');
  assert.equal(forwarded[0].model, 'gpt-5.6-terra');
  assert.deepEqual(forwarded[0].functionCalls, ['resolve_person']);
  const logged = JSON.stringify(forwarded);
  assert.ok(!logged.includes(FAKE_KEY) && !logged.includes(CODE) && !logged.includes('Daniel'), 'what it reports has no secret and no words');
});

test('speech is rebuilt from the fields it allows, and the audio comes back as it was made', async () => {
  const audio = silentMp3({ seconds: 0.5 });
  const upstream = upstreamStandIn([{ audio }]);
  const proxy = proxyWith(upstream);
  const response = await proxy.handle(post('/speech', {
    model: 'gpt-4o-mini-tts', voice: 'cedar', input: 'Daniel is in My Folks now.',
    instructions: 'Speak warmly.', response_format: 'mp3', smuggled: 'not forwarded', stream_format: 'sse'
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), audio);
  const [call] = upstream.calls;
  assert.equal(call.url, 'https://openai.stand-in/v1/audio/speech');
  assert.equal(call.headers.Authorization, `Bearer ${FAKE_KEY}`);
  assert.deepEqual(JSON.parse(call.body), { model: 'gpt-4o-mini-tts', voice: 'cedar', input: 'Daniel is in My Folks now.', instructions: 'Speak warmly.', response_format: 'mp3' });
});

test('OpenAI’s refusals come back with any key-shaped text scrubbed, and an unreachable OpenAI never echoes the request', async () => {
  const upstream = upstreamStandIn([
    { status: 401, text: ERROR_BODIES[401] },
    { status: 400, text: ERROR_BODIES.speechVoice },
    { throws: true }
  ]);
  const proxy = proxyWith(upstream);

  const refusedKey = await proxy.handle(post('/', thinkingBody()));
  assert.equal(refusedKey.status, 401);
  const refusedText = await refusedKey.text();
  assert.doesNotMatch(refusedText, /sk-proj-\*/, 'the masked fragment of the rejected key is gone');
  assert.match(refusedText, /sk-\[redacted\]/);
  assert.match(refusedText, /invalid_api_key/, 'and the rest is left for the app to read');

  const refusedVoice = await proxy.handle(post('/speech', { model: 'gpt-4o-mini-tts', voice: 'cedar', input: 'Hello.' }));
  assert.equal(refusedVoice.status, 400);
  assert.equal(JSON.parse(await refusedVoice.text()).error.param, 'voice');

  const unreachable = await proxy.handle(post('/', thinkingBody()));
  assert.equal(unreachable.status, 502);
  const said = await unreachable.text();
  assert.ok(!said.includes(FAKE_KEY) && !said.includes('Authorization'), 'the failure is not the fetch error, which carried the header');
});

test('on this Mac, the access code is required unless a loopback-only caller waives it', async () => {
  await assert.rejects(() => startLocalProxy({ apiKey: '' }), /OPENAI_API_KEY/);
  await assert.rejects(() => startLocalProxy({ apiKey: FAKE_KEY, host: '0.0.0.0', requireAccessCode: false, port: 0 }), /only be waived for a proxy that listens on loopback/);
  const local = await startLocalProxy({ apiKey: FAKE_KEY, port: 0, upstreamBase: 'http://127.0.0.1:9' });
  try {
    const response = await fetch(local.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(thinkingBody()) });
    assert.equal(response.status, 503, 'no code set, so it refuses: a tunnel would hand it the internet on loopback');
    assert.equal((await (await fetch(local.url)).json()).accessCode, 'missing');
  } finally { await local.stop(); }
});

test('the Worker file is plain web code that pastes into Cloudflare’s editor, and holds no secret', () => {
  const source = fs.readFileSync(new URL('../proxy/hearth-proxy.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m, 'no imports: it is one file');
  assert.doesNotMatch(source, /\brequire\(|\bprocess\.|\bBuffer\b|node:/, 'nothing that exists only in Node');
  assert.match(source, /^export default \{/m);
  assert.equal((source.match(/^export /gm) || []).length, 1, 'one entry point');
  assert.doesNotMatch(source, /sk-[A-Za-z0-9_-]{20,}/, 'no key literal');
});

// ── The whole path, on this machine ─────────────────────────────────────────────

/* OpenAI on 127.0.0.1: answers thinking from a script and speech with silence. */
async function fakeOpenAI(steps) {
  const received = [];
  let index = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      received.push({ path: req.url, authorization: req.headers.authorization || null, access: req.headers['x-hearth-access'] || null, body });
      if (req.url === '/v1/audio/speech') {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.end(Buffer.from(silentMp3({ seconds: 0.4 })));
        return;
      }
      const step = typeof steps[index] === 'function' ? steps[index](body) : steps[index];
      index = Math.min(index + 1, steps.length - 1);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(stepPayload(step)));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, received, stop: () => new Promise(resolve => server.close(resolve)) };
}

const lastReceipt = body => (body.input || []).filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output)).pop() || null;

test('the iPhone’s whole path, run here: Hearth → the proxy → a fake OpenAI, thinking and then speaking', async () => {
  const upstream = await fakeOpenAI([
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Daniel' } }] },
    body => ({ toolCalls: [{ name: 'promote_identity_to_person', arguments: { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' } }] }),
    body => ({ toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'met-daniel', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: new Date(Date.now() - 60000).toISOString(), channel: 'in_person', title: 'Met tonight' }] } }] }),
    { text: 'I found Daniel Chen in your contacts, added him to My Folks, and kept that you met tonight.' }
  ]);
  const proxy = await startLocalProxy({ apiKey: FAKE_KEY, accessCode: CODE, port: 0, upstreamBase: upstream.url });
  try {
    const world = createWorld({ provider: null, endpoint: proxy.url });
    assert.equal(world.intelligence.configure({ endpoint: proxy.url, accessCode: CODE }).ok, true);

    const result = await world.intelligence.send('I met Daniel tonight.');
    assert.equal(result.ok, true, JSON.stringify(result.turn?.modelCalls || result));
    assert.equal(result.text, 'I found Daniel Chen in your contacts, added him to My Folks, and kept that you met tonight.');
    const daniel = world.roster().find(person => person.name === 'Daniel Chen');
    assert.ok(daniel, 'Daniel is in My Folks');
    assert.equal(world.interactionsFor(String(daniel.id)).length, 1, 'and the meeting is kept');

    const voice = await world.intelligence.speech.synthesize(result.text);
    assert.equal(voice.format, 'mp3');
    assert.equal(Buffer.from(voice.audio, 'base64').length, silentMp3({ seconds: 0.4 }).length, 'the audio arrived whole');

    const thinking = upstream.received.filter(item => item.path === '/v1/responses');
    const speaking = upstream.received.filter(item => item.path === '/v1/audio/speech');
    assert.equal(thinking.length, 4);
    assert.equal(speaking.length, 1);
    assert.deepEqual(speaking[0].body.input, result.text, 'the voice said the reply shown, word for word');
    assert.ok(upstream.received.every(item => item.authorization === `Bearer ${FAKE_KEY}`), 'the key was added to every request');
    assert.ok(upstream.received.every(item => item.access === null), 'and the access code never went past the proxy');
    assert.ok(!JSON.stringify(upstream.received.map(item => item.body)).includes(CODE), 'nor into any body');
  } finally {
    await proxy.stop();
    await upstream.stop();
  }
});
