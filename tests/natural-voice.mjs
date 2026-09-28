/* Hearth's natural voice — downstream of the truth, the only voice Hearth has, and never live.

   Three layers, each against stand-ins. The speech adapter (js/integrations/openai-speech.js): the
   request it makes of the proxy's `/speech` route and what it makes of the answer. The natural
   voice (js/integrations/natural-voice.js): the natural voice or silence — never the phone's own
   voice, even on a device that still had one — and only the newest line ever making a sound. And
   the real conversation sheet, spoken to, with the natural voice in place — where what is said is
   compared with what is shown, and what Hearth holds is compared before and after the voice,
   which must never change it.

   OpenAI is never reached: the speech route is answered by tests/support/openai-fixtures.mjs with
   silent MP3 audio, and the plugin that would play it is the stand-in in
   tests/support/voice-bench.mjs. Whether the voice sounds natural is the owner's to judge, on a
   phone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createWorld } from './support/hearth-world.mjs';
import { fixtureTransport, silentMp3, ERROR_BODIES } from './support/openai-fixtures.mjs';
import { offlineGuard } from './support/offline-guard.mjs';
import {
  sleep, until, deferred, call, fakeSpeechPlugin, voiceBench, meetDaniel, meetAlex, meetBrian
} from './support/voice-bench.mjs';

const require = createRequire(import.meta.url);
const Speech = require('../js/integrations/openai-speech.js');
const Natural = require('../js/integrations/natural-voice.js');
const Spoken = require('../js/integrations/spoken-replies.js');

const ENDPOINT = 'https://hearth.example/intelligence';
const b64 = bytes => Buffer.from(bytes).toString('base64');

// ── The speech adapter ──────────────────────────────────────────────────────────────

function speechFetch(answer = () => new Response(silentMp3(), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } })) {
  const sent = [];
  const fetchImpl = async (url, options) => {
    sent.push({ url: String(url), method: options.method, headers: { ...options.headers }, body: JSON.parse(options.body), signal: options.signal });
    return answer(options);
  };
  return { sent, fetchImpl };
}

test('the speech route is the conversation’s own address with /speech added', () => {
  assert.equal(Speech.speechEndpointFor('https://hearth-proxy.me.workers.dev'), 'https://hearth-proxy.me.workers.dev/speech');
  assert.equal(Speech.speechEndpointFor('https://hearth-proxy.me.workers.dev/'), 'https://hearth-proxy.me.workers.dev/speech');
  assert.equal(Speech.speechEndpointFor('https://example.com/hearth/intelligence'), 'https://example.com/hearth/intelligence/speech');
  assert.equal(Speech.speechEndpointFor('http://127.0.0.1:8787'), 'http://127.0.0.1:8787/speech');
  assert.equal(Speech.speechEndpointFor('https://example.com/x?v=2'), 'https://example.com/x/speech?v=2');
  assert.equal(Speech.speechEndpointFor(''), '');
});

test('16 — the request carries exactly the reply, the voice, one delivery instruction, and the access code in its header', async () => {
  const { sent, fetchImpl } = speechFetch();
  const adapter = Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT, getAccessCode: () => 'code-1234567890abcdef', getVoice: () => 'marin', fetchImpl });
  const said = await adapter.synthesize('  I found Daniel Chen\n in your contacts.  ');

  const [request] = sent;
  assert.equal(request.url, `${ENDPOINT}/speech`);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['X-Hearth-Access'], 'code-1234567890abcdef');
  assert.equal(request.headers.Authorization, undefined, 'never a key');
  assert.deepEqual(request.body, {
    model: 'gpt-4o-mini-tts', voice: 'marin', input: 'I found Daniel Chen in your contacts.',
    instructions: Speech.SPEECH_INSTRUCTIONS, response_format: 'mp3'
  });
  assert.match(Speech.SPEECH_INSTRUCTIONS, /^Speak naturally and warmly, like a calm, thoughtful person responding in a normal conversation\./);
  assert.match(Speech.SPEECH_INSTRUCTIONS, /Do not sound like an announcer, narrator, or customer-service system, and never be theatrical\.$/);
  assert.equal(said.format, 'mp3');
  assert.equal(said.audio, b64(silentMp3()), 'the audio, whole, as base64');
  assert.equal(said.voice, 'marin');
  assert.equal(Speech.DEFAULT_SPEECH_MODEL, 'gpt-4o-mini-tts');
});

test('base64 is exact for every length, and the format is read from what came back', () => {
  for (let length = 0; length < 9; length += 1) {
    const bytes = Uint8Array.from({ length }, (_, index) => (index * 97 + 13) & 255);
    assert.equal(Speech.toBase64(bytes), b64(bytes), `length ${length}`);
  }
  assert.equal(Speech.formatOf('audio/mpeg', 'mp3'), 'mp3');
  assert.equal(Speech.formatOf('audio/aac', 'mp3'), 'aac');
  assert.equal(Speech.formatOf('audio/wav; codecs=1', 'mp3'), 'wav');
  assert.equal(Speech.formatOf('', 'mp3'), 'mp3', 'nothing said, so what was asked for');
});

for (const [label, answer, status, detail] of [
  ['the proxy refuses the access code', () => new Response('{"error":"This Hearth is not allowed to use this endpoint. Check the access code."}', { status: 401 }), 'speech_unauthorized', 'This Hearth is not allowed to use this endpoint. Check the access code.'],
  ['the voice is refused', () => new Response(ERROR_BODIES.speechVoice, { status: 400 }), 'speech_rejected', 'voice: invalid_value'],
  ['the key is rate-limited', () => new Response(ERROR_BODIES[429], { status: 429 }), 'speech_rate_limited', 'rate_limit_exceeded'],
  ['OpenAI is failing', () => new Response(ERROR_BODIES[500], { status: 500 }), 'speech_unavailable', null],
  ['the network is down', () => { throw new TypeError('Load failed'); }, 'speech_unavailable', undefined],
  ['nothing comes back', () => new Response(new Uint8Array(0), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }), 'speech_malformed', undefined]
]) {
  test(`a voice that cannot be made is a named failure — ${label}`, async () => {
    const { fetchImpl } = speechFetch(answer);
    const adapter = Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT, fetchImpl });
    await assert.rejects(() => adapter.synthesize('Hello.'), error => {
      assert.equal(error.status, status);
      if (detail !== undefined) assert.equal(error.detail ?? null, detail, 'the refusal’s parameter and code, never its free text');
      return true;
    });
  });
}

test('a voice that takes too long is given up on, and one stopped from outside is not a failure', async () => {
  const hang = options => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const slow = Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT, fetchImpl: speechFetch(hang).fetchImpl, timeoutMs: 30 });
  await assert.rejects(() => slow.synthesize('Hello.'), error => error.status === 'speech_timeout');

  const controller = new AbortController();
  const stopped = Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT, fetchImpl: speechFetch(hang).fetchImpl });
  const pending = stopped.synthesize('Hello.', { signal: controller.signal });
  controller.abort();
  await assert.rejects(() => pending, error => error.status === 'speech_cancelled');
  await assert.rejects(() => Speech.createOpenAISpeechAdapter({ getEndpoint: () => '' }).synthesize('Hello.'), error => error.status === 'speech_not_configured');
  await assert.rejects(() => Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT }).synthesize('   '), error => error.status === 'speech_empty');
});

test('what the adapter reports about a request is its size, never its words', async () => {
  const reports = [];
  const adapter = Speech.createOpenAISpeechAdapter({ getEndpoint: () => ENDPOINT, fetchImpl: speechFetch().fetchImpl, onRequest: detail => reports.push(detail) });
  await adapter.synthesize('Daniel is in My Folks now.');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].inputChars, 'Daniel is in My Folks now.'.length);
  assert.doesNotMatch(JSON.stringify(reports), /Daniel/);
});

// ── The natural voice, and nothing behind it ────────────────────────────────────────

/* The device, as `createNativeSpeechOutput` presents it: plays audio, and keeps the order of
   everything it was asked. It also has `speak` — the phone's own voice, as an older build of the
   plugin had — so that every test here can show the natural voice never reaches for it. */
function fakeDevice({ availability = { status: 'available' }, playResult = null } = {}) {
  const handlers = new Set();
  const device = {
    log: [], active: null,
    supported: () => true,
    supportsAudio: () => true,
    async availability() { device.log.push('availability'); return availability; },
    async playAudio(audio, { id, format }) {
      device.log.push(`play:${id}`);
      if (playResult) return { ...playResult, id };
      device.active = id;
      return { status: 'speaking', id, format, bytes: Buffer.from(audio, 'base64').length };
    },
    async speak(text, { id }) { device.log.push(`speak:${id}:${text}`); device.active = id; return { status: 'speaking', id }; },
    async stop() { device.log.push('stop'); device.active = null; },
    onEvent(handler) { handlers.add(handler); return () => handlers.delete(handler); }
  };
  return device;
}
function fakeSpeech({ ready = true } = {}) {
  const pending = [];
  const speech = {
    calls: [],
    isReady: () => ready,
    synthesize(text, { signal } = {}) {
      const call = { text, signal, ...deferred() };
      speech.calls.push(call);
      signal?.addEventListener('abort', () => call.reject?.(Object.assign(new Error('stopped'), { status: 'speech_cancelled' })), { once: true });
      return new Promise((resolve, reject) => { call.resolveAudio = resolve; call.reject = reject; pending.push(call); });
    },
    answer(index, value = { audio: b64(silentMp3()), format: 'mp3', bytes: 1, model: 'gpt-4o-mini-tts', voice: 'cedar' }) { speech.calls[index].resolveAudio(value); },
    fail(index, status = 'speech_unavailable') { speech.calls[index].reject(Object.assign(new Error(status), { status })); }
  };
  return speech;
}

test('the natural voice is asked first; the device only plays what came back', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech();
  const reports = [];
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device, onReport: report => reports.push(report) });
  const saying = voice.speak('Daniel is in My Folks now.', { id: 'a' });
  await until(() => speech.calls.length === 1);
  assert.equal(speech.calls[0].text, 'Daniel is in My Folks now.', 'the words it was given, unchanged');
  speech.answer(0);
  const result = await saying;
  assert.equal(result.status, 'speaking');
  assert.equal(result.voice, 'natural');
  assert.deepEqual(device.log, ['availability', 'play:a']);
  assert.equal(reports.at(-1).voice, 'natural');
});

test('not set up, nothing is said and nothing is sent — never the phone’s own voice', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech({ ready: false });
  const reports = [];
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device, onReport: report => reports.push(report) });
  const result = await voice.speak('Hello.', { id: 'a' });
  assert.deepEqual({ ...result }, { status: 'skipped', reason: 'natural_voice_not_set_up', id: 'a' });
  assert.equal(speech.calls.length, 0);
  assert.deepEqual(device.log, [], 'the device was not asked to say anything, in any voice');
  assert.equal(reports[0].voice, 'none');
  assert.equal(reports[0].reason, 'natural_voice_not_set_up');
});

test('24 — a natural voice that cannot be made is silence: no retry, and never the phone’s own voice', async () => {
  for (const status of ['speech_unavailable', 'speech_unauthorized', 'speech_rejected', 'speech_rate_limited', 'speech_malformed']) {
    const device = fakeDevice();
    const speech = fakeSpeech();
    const reports = [];
    const voice = Natural.createNaturalVoiceOutput({ speech, native: device, onReport: report => reports.push(report) });
    const saying = voice.speak('Daniel is in My Folks now.', { id: 'a' });
    await until(() => speech.calls.length === 1);
    speech.fail(0, status);
    assert.deepEqual({ ...(await saying) }, { status: 'skipped', reason: status, id: 'a' });
    assert.equal(speech.calls.length, 1, `${status}: no retry`);
    assert.deepEqual(device.log, ['availability'], `${status}: the phone’s own voice was never asked`);
    assert.equal(reports.at(-1).voice, 'none');
    assert.equal(reports.at(-1).reason, status);
  }

  const undecodable = fakeDevice({ playResult: { status: 'skipped', reason: 'decode-failed' } });
  const second = fakeSpeech();
  const voice2 = Natural.createNaturalVoiceOutput({ speech: second, native: undecodable });
  const saying2 = voice2.speak('Hello.', { id: 'b' });
  await until(() => second.calls.length === 1);
  second.answer(0);
  assert.equal((await saying2).reason, 'natural_playback_decode-failed', 'audio the player could not use is silence too');
  assert.deepEqual(undecodable.log, ['availability', 'play:b']);
});

test('a device with no player gives Hearth no voice at all, rather than a different one', () => {
  const synthesizerOnly = { speak: async () => ({ status: 'speaking' }), stop: async () => {} };
  assert.throws(() => Natural.createNaturalVoiceOutput({ speech: fakeSpeech(), native: synthesizerOnly }), /play audio/);
});

test('when the device would refuse anyway, nothing is sent away and nothing falls back', async () => {
  for (const reason of ['screen-reader', 'not-foreground', 'listening']) {
    const device = fakeDevice({ availability: { status: 'skipped', reason } });
    const speech = fakeSpeech();
    const voice = Natural.createNaturalVoiceOutput({ speech, native: device });
    const result = await voice.speak('Hello.', { id: 'a' });
    assert.deepEqual({ ...result }, { status: 'skipped', reason, id: 'a' });
    assert.equal(speech.calls.length, 0, `${reason}: the reply was not sent to be voiced`);
    assert.deepEqual(device.log, ['availability']);
  }
  const listening = fakeDevice({ playResult: { status: 'skipped', reason: 'listening' } });
  const speech = fakeSpeech();
  const voice = Natural.createNaturalVoiceOutput({ speech, native: listening });
  const saying = voice.speak('Hello.', { id: 'a' });
  await until(() => speech.calls.length === 1);
  speech.answer(0);
  assert.equal((await saying).reason, 'listening');
  assert.deepEqual(listening.log, ['availability', 'play:a'], 'the microphone opened while it was being made: nothing is said at all');
});

test('19–21 — stopped while it is being made, a line is never played and never falls back', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech();
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device });
  const saying = voice.speak('Hello.', { id: 'a' });
  await until(() => speech.calls.length === 1);
  await voice.stop();
  assert.equal(speech.calls[0].signal.aborted, true, 'the request in flight is abandoned');
  const result = await saying;
  assert.deepEqual({ ...result }, { status: 'skipped', reason: 'cancelled', id: 'a' });
  assert.deepEqual(device.log, ['availability', 'stop']);
});

test('18 — lines in quick succession leave no backlog: only the newest is even asked for, and only it plays', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech();
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device });
  const lines = ['one', 'two', 'three', 'four', 'five'].map(id => voice.speak(`Line ${id}.`, { id }));
  await until(() => speech.calls.length === 1);
  await sleep(10);
  assert.deepEqual(speech.calls.map(call => call.text), ['Line five.'], 'the four overtaken lines were never sent to be voiced');
  speech.answer(0);
  const results = await Promise.all(lines);
  assert.deepEqual(results.map(result => result.status), ['skipped', 'skipped', 'skipped', 'skipped', 'speaking']);
  assert.deepEqual(device.log.filter(entry => entry.startsWith('play:') || entry.startsWith('speak:')), ['play:five']);
});

test('22 — audio for an older line that arrives after a newer line began is never played', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech();
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device });
  const older = voice.speak('Older.', { id: 'older' });
  await until(() => speech.calls.length === 1, { what: 'the older line to be on its way' });
  const newer = voice.speak('Newer.', { id: 'newer' });
  assert.equal(speech.calls[0].signal.aborted, true, 'the newer line abandons the older one’s request');
  await until(() => speech.calls.length === 2);
  speech.answer(1);
  assert.equal((await newer).status, 'speaking');
  try { speech.answer(0); } catch (error) { /* its request was already abandoned */ }
  assert.equal((await older).reason, 'cancelled');
  await sleep(10);
  assert.deepEqual(device.log.filter(entry => entry.startsWith('play:') || entry.startsWith('speak:')), ['play:newer'], 'the late audio never reached the player');
});

test('a line overtaken while it is being handed to the player is silenced before the next can arrive', async () => {
  const handed = deferred();
  const device = fakeDevice();
  const realPlay = device.playAudio;
  device.playAudio = async (audio, options) => { device.log.push(`handing:${options.id}`); await handed.promise; return realPlay(audio, options); };
  const speech = fakeSpeech();
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device });
  const first = voice.speak('First.', { id: 'a' });
  await until(() => speech.calls.length === 1);
  speech.answer(0);
  await until(() => device.log.includes('handing:a'));
  const second = voice.speak('Second.', { id: 'b' });
  assert.ok(device.log.indexOf('stop') > device.log.indexOf('handing:a'), 'the device is told to stop after the first line and before the second');
  handed.resolve();
  assert.equal((await first).reason, 'cancelled');
  await until(() => speech.calls.length === 2);
  speech.answer(1);
  assert.equal((await second).status, 'speaking');
});

// ── The sheet, with the natural voice ───────────────────────────────────────────────

function naturalBench({ steps, speech = undefined, plugin = fakeSpeechPlugin({ natural: true }), voiceId = null } = {}) {
  const transport = fixtureTransport({ steps, speech });
  const bench = voiceBench({ provider: transport, plugin });
  if (voiceId) {
    bench.g.HearthPersona = { getVoiceId: () => voiceId };
    vm.runInContext(fs.readFileSync(new URL('../js/agent/hearth-voice.js', import.meta.url), 'utf8'), bench.g);
  }
  return { ...bench, transport, voiceReport: () => bench.g.hearthLastVoiceReport() };
}
const speakable = text => Spoken.speakableText(text);

test('16 — "I met Daniel tonight", spoken: the natural voice says the reply shown, word for word, after it is shown', async () => {
  const bench = naturalBench({ steps: meetDaniel() });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.plugin.played.length === 1, { what: 'the natural voice' });

  const { reply } = bench.shown();
  assert.equal(reply, 'I found Daniel Park in your contacts. I added him to My Folks and recorded that you met tonight.');
  assert.equal(bench.transport.speechRequests.length, 1);
  assert.equal(bench.transport.speechRequests[0].body.input, speakable(reply), 'displayed meaning and spoken meaning are the same words');
  assert.equal(bench.transport.speechRequests[0].url, `${ENDPOINT}/speech`);
  assert.equal(bench.plugin.played[0].audio, b64(silentMp3()), 'the device played the audio that came back');
  assert.equal(bench.plugin.played[0].format, 'mp3');
  assert.deepEqual(bench.plugin.appleVoice, [], 'the phone’s own voice was never asked');
  assert.ok(bench.plugin.calls.indexOf('playAudio') > bench.plugin.calls.lastIndexOf('stopListening'), 'only after the microphone closed');
  assert.equal(bench.voiceReport().voice, 'natural');
  assert.match(bench.el('conversationSetup').innerHTML, /Last reply said aloud: natural voice \(cedar\)/);
});

test('the voice is the one chosen when the user met Hearth: "Clear" is marin, "Warm" is cedar', async () => {
  const clear = naturalBench({ steps: [{ text: 'Hello there.' }], voiceId: 'clear' });
  await clear.say('Hi.');
  await until(() => clear.transport.speechRequests.length === 1);
  assert.equal(clear.transport.speechRequests[0].body.voice, 'marin');
  const warm = naturalBench({ steps: [{ text: 'Hello there.' }], voiceId: 'warm' });
  await warm.say('Hi.');
  await until(() => warm.transport.speechRequests.length === 1);
  assert.equal(warm.transport.speechRequests[0].body.voice, 'cedar');
});

test('"I met Alex tonight" → "The one at Fathom", spoken: the question and the answer are each said in the natural voice', async () => {
  const bench = naturalBench({ steps: meetAlex() });
  await bench.say('I met Alex tonight.');
  await until(() => bench.plugin.played.length === 1);
  const question = bench.shown().reply;
  await bench.say('The one at Fathom.');
  await until(() => bench.plugin.played.length === 2);
  assert.deepEqual(bench.transport.speechRequests.map(request => request.body.input), [question, bench.shown().reply]);
  assert.equal(bench.world.roster().filter(person => person.name === 'Alex Chen').length, 1);
});

test('17 — the voice cannot change what Hearth holds: nothing is written while a reply is voiced, whether it works or fails', async () => {
  for (const outcome of ['works', 'fails']) {
    const gate = deferred();
    const bench = naturalBench({ steps: meetBrian(), speech: async () => { await gate.promise; return outcome === 'works' ? { audio: silentMp3() } : { httpStatus: 500, body: ERROR_BODIES[500] }; } });
    await bench.say('I met Brian at the tech meetup. He is an iOS engineer.');
    await until(() => bench.transport.speechRequests.length === 1, { what: 'the voice to be asked for' });
    const before = JSON.stringify(bench.world.state());
    gate.resolve();
    await until(() => bench.voiceReport() !== null, { what: `the voice to be settled (${outcome})` });
    assert.equal(bench.plugin.played.length, outcome === 'works' ? 1 : 0);
    assert.deepEqual(bench.plugin.appleVoice, [], `${outcome}: never the phone’s own voice`);
    assert.equal(JSON.stringify(bench.world.state()), before, `${outcome}: Hearth is exactly as the turn left it`);
    assert.deepEqual(Object.keys(bench.transport.speechRequests[0].body).sort(), ['input', 'instructions', 'model', 'response_format', 'voice'], 'only the reply went out, with how to say it');
  }
});

test('23–24 — when the natural voice fails, the reply stays on screen, what was kept stays kept, and nothing reads it — never the phone’s own voice', async () => {
  const bench = naturalBench({ steps: meetDaniel(), speech: () => ({ httpStatus: 503, body: '{"error":"The speech endpoint could not reach the provider."}' }) });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.voiceReport() !== null, { what: 'the voice to be settled' });
  const { reply } = bench.shown();
  assert.equal(reply, 'I found Daniel Park in your contacts. I added him to My Folks and recorded that you met tonight.');
  assert.deepEqual(bench.plugin.played, []);
  assert.deepEqual(bench.plugin.appleVoice, [], 'the phone’s own voice was never asked');
  assert.equal(bench.plugin.calls.includes('speak'), false);
  assert.equal(bench.world.roster().filter(person => person.name === 'Daniel Park').length, 1, 'Daniel is still kept');
  assert.equal(bench.transport.speechRequests.length, 1, 'tried once, not again');
  const report = bench.voiceReport();
  assert.equal(report.voice, 'none');
  assert.equal(report.reason, 'speech_unavailable');
  assert.match(bench.el('conversationSetup').innerHTML, /Last reply said aloud: nothing — the speech service couldn’t be reached \(The speech endpoint could not reach the provider\.\)/);
  /* The conversation carries on, and says quietly why it was not heard. */
  assert.equal(bench.el('conversationSpeechHint').textContent, 'Hearth’s voice didn’t come through this time. The reply is above.');
  assert.equal(bench.el('conversationSpeechStatus').textContent, '', 'for the eye, not announced');
  assert.equal(bench.el('conversationSend').disabled, false, 'and the conversation is still there to use');
});

test('19 — reaching for the hearth while the voice is still on its way abandons it: it never plays', async () => {
  const gate = deferred();
  const bench = naturalBench({ steps: [...meetDaniel(), { text: 'Okay.' }], speech: async () => { await gate.promise; return { audio: silentMp3() }; } });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.transport.speechRequests.length === 1);
  bench.spark.dispatch('pointerdown');
  await until(() => bench.voiceReport()?.reason === 'cancelled', { what: 'the voice to be abandoned' });
  gate.resolve();
  await sleep(30);
  assert.deepEqual(bench.plugin.played, [], 'the late audio was never played');
  assert.deepEqual(bench.plugin.appleVoice, [], 'and nothing fell back to the phone’s voice');
  bench.spark.dispatch('pointerup');
});

test('19 — reaching for the hearth while the natural voice is playing stops it at once', async () => {
  const bench = naturalBench({ steps: meetDaniel() });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.plugin.played.length === 1);
  const cancelled = [];
  bench.plugin.addListener('speechOutput', event => { if (event.state === 'cancelled') cancelled.push(event.id); });
  bench.spark.dispatch('pointerdown');
  await until(() => cancelled.length === 1, { what: 'the line to be cut off' });
  assert.equal(cancelled[0], bench.plugin.played[0].id);
  assert.ok(bench.plugin.calls.includes('stopSpeaking'));
  bench.spark.dispatch('pointerup');
});

test('18, 20 and 22 — a newer turn abandons a voice still on its way, and late audio for the old reply never plays', async () => {
  const gates = [deferred(), deferred()];
  let asked = 0;
  const bench = naturalBench({
    steps: [{ text: 'First reply.' }, { text: 'Second reply.' }],
    speech: async () => { const gate = gates[asked++]; await gate.promise; return { audio: silentMp3() }; }
  });
  await bench.say('First.');
  await until(() => bench.transport.speechRequests.length === 1);
  await bench.say('Second.');
  await until(() => bench.transport.speechRequests.length === 2);
  gates[1].resolve();
  await until(() => bench.plugin.played.length === 1);
  gates[0].resolve();
  await sleep(30);
  assert.equal(bench.plugin.played.length, 1, 'only one reply was played');
  assert.equal(bench.transport.speechRequests[1].body.input, 'Second reply.');
  assert.deepEqual(bench.plugin.appleVoice, []);
});

test('21 — closing the sheet, or the app going to the background, abandons a voice on its way', async () => {
  for (const leave of ['close', 'background']) {
    const gate = deferred();
    const bench = naturalBench({ steps: meetDaniel(), speech: async () => { await gate.promise; return { audio: silentMp3() }; } });
    await bench.say('I met Daniel tonight.');
    await until(() => bench.transport.speechRequests.length === 1);
    if (leave === 'close') bench.g.closeHearthConversation();
    else { bench.g.document.visibilityState = 'hidden'; bench.dispatchDocument('visibilitychange'); }
    await until(() => bench.voiceReport()?.reason === 'cancelled', { what: `${leave} to abandon the voice` });
    gate.resolve();
    await sleep(30);
    assert.deepEqual(bench.plugin.played, [], `${leave}: never played`);
    assert.deepEqual(bench.plugin.appleVoice, []);
  }
});

test('with VoiceOver reading the conversation, the reply is not sent to be voiced at all', async () => {
  const plugin = fakeSpeechPlugin({ natural: true });
  plugin.voiceOver = true;
  const bench = naturalBench({ steps: [{ text: 'Hello there.' }], plugin });
  await bench.say('Hi.');
  await until(() => bench.voiceReport() !== null);
  assert.equal(bench.transport.speechRequests.length, 0);
  assert.deepEqual(plugin.played, []);
  assert.deepEqual(plugin.appleVoice, []);
  assert.equal(bench.voiceReport().reason, 'screen-reader');
  assert.notEqual(bench.el('conversationSpeechHint').textContent, 'Hearth’s voice didn’t come through this time. The reply is above.',
    'VoiceOver reading the reply is not a voice that failed');
});

test('25 — spoken assent is still not approval: a held deletion is said as waiting, and a spoken "yes" deletes nothing', async () => {
  const bench = naturalBench({ steps: [call('delete_person_group', { group: 'Startup Network' }), { text: 'Deleting Startup Network is waiting for you.' }, { text: 'Okay.' }] });
  const kernel = bench.g.HearthAgentKernelInstance;
  await kernel.tools.execute({ name: 'create_person_group', arguments: { name: 'Startup Network' }, contextRevision: kernel.context.getRevision() }, { sessionId: 'voice-bench' });
  const groups = () => JSON.parse(bench.world.storage.get('hearth_groups_v1') || '{"groups":[]}').groups.filter(group => group.state === 'active').map(group => group.name);

  await bench.say('Delete my Startup Network group.');
  await until(() => bench.plugin.played.length === 1);
  const waiting = bench.g.HearthIntelligence.getPendingActions();
  assert.equal(waiting.length, 1);
  assert.equal(bench.transport.speechRequests[0].body.input,
    `Deleting Startup Network is waiting for you. Waiting for your OK: ${waiting[0].summary} When you’re ready, tap “Yes, do it” on the screen.`,
    'the natural voice is told where the answer is given');

  await bench.say('Yes, do it.');
  assert.deepEqual(groups(), ['Startup Network'], 'nothing deleted on a spoken yes');
  assert.equal(bench.g.HearthIntelligence.getPendingActions().length, 1, 'the card still waits for a tap');
});

test('a service that could not be reached is not asked to voice its own absence, and nothing else speaks: the notice is on the screen', async () => {
  const bench = naturalBench({ steps: [{ networkError: true }] });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.voiceReport() !== null, { what: 'the voice to be settled' });
  assert.equal(bench.transport.speechRequests.length, 0, 'the unreachable service was not asked to voice its own absence');
  assert.deepEqual(bench.plugin.played, []);
  assert.deepEqual(bench.plugin.appleVoice, [], 'and the phone’s own voice did not stand in');
  assert.equal(bench.voiceReport().reason, 'service_just_unreachable');
  assert.match(bench.shown().notice, /Nothing was saved\. Your words are still in the box, so you can send them again\.$/);
  assert.notEqual(bench.el('conversationSpeechHint').textContent, 'Hearth’s voice didn’t come through this time. The reply is above.',
    'the notice already says what happened; the voice line does not add a second failure');
});

test('a turn that saved nothing gives the words back, and sending them again is answered aloud', async () => {
  const bench = naturalBench({ steps: [{ httpStatus: 503 }, ...meetDaniel()] });
  await bench.say('I met Daniel tonight.');
  assert.equal(bench.el('conversationInput').value, 'I met Daniel tonight.', 'the sentence is back in the field');
  assert.match(bench.el('conversationNotice').textContent, /Nothing was saved\. Your words are still in the box, so you can send them again\.$/, 'and the notice says so');
  await bench.type(bench.el('conversationInput').value);
  await until(() => bench.plugin.played.length === 1, { what: 'the retried reply, aloud' });
  assert.equal(bench.world.roster().filter(person => person.name === 'Daniel Park').length, 1, 'kept once');

  const kept = naturalBench({ steps: [call('resolve_person', { reference: 'Daniel' }), body => call('promote_identity_to_person', { identity_key: JSON.parse(body.input.filter(item => item.type === 'function_call_output').pop().output).value.identities.candidates[0].identity_key, reason: 'Met tonight' }), { networkError: true }] });
  await kept.type('I met Daniel tonight.');
  assert.equal(kept.el('conversationInput').value, '', 'a turn that kept something does not hand the sentence back to be kept twice');
});

test('26 — nothing in this file reached OpenAI: every request went to the test address, and nothing tried to leave', async () => {
  const bench = naturalBench({ steps: meetDaniel() });
  await bench.say('I met Daniel tonight.');
  await until(() => bench.plugin.played.length === 1);
  assert.ok(bench.transport.seen.length >= 5);
  assert.ok(bench.transport.seen.every(entry => entry.url.startsWith(ENDPOINT)), 'only the test address was ever asked');
  assert.deepEqual(offlineGuard.ledger || [], []);
});

// ── What the user is told, and what the developer can see ──────────────────────────

test('agreeing covers what is typed and what is said, and names the natural voice; agreement to the old promise is asked again', () => {
  const bench = naturalBench({ steps: [{ text: 'ok' }] });
  bench.g.HearthIntelligence.revokeConsent();
  bench.g.hearthToggleConversation();
  const promise = bench.asked.at(-1);
  assert.match(promise, /^Let Hearth read what you write or say\?/);
  assert.match(promise, /What you type or say goes to the service your Hearth was set up with/);
  assert.match(promise, /its reply goes there too, so it can be read back to you in a natural voice/);
  assert.match(promise, /Hearth asks the service not to store your conversations, though it may hold what it receives for up to 30 days to check for misuse\./,
    'what happens to it there is said as it is');
  assert.doesNotMatch(promise, /Nothing is kept there/, 'the v1 promise, which the provider’s default does not bear out, is gone');
  assert.doesNotMatch(promise, /What you type goes/);
  bench.g.renderConversationRow();
  assert.doesNotMatch(bench.el('conversationSub')?.textContent || '', /kept there/);
  assert.equal(bench.g.HearthIntelligence.consentVersion, 'conversation-text-context-v2');

  const earlier = createWorld({ provider: fixtureTransport({ steps: [{ text: 'ok' }] }) });
  earlier.storage.set('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v1', grantedAt: 1 }));
  assert.equal(earlier.intelligence.isAvailable(), false, 'a yes to the narrower promise is not a yes to this one');
  assert.equal(earlier.intelligence.needsConsent(), true);
  assert.equal(earlier.intelligence.speech.isReady(), false, 'and nothing is voiced until it is given');
});

test('setting up asks for the address and then its access code; cancelling the code changes nothing', () => {
  const bench = naturalBench({ steps: [{ text: 'ok' }] });
  const answers = [];
  bench.g.prompt = () => answers.shift() ?? null;

  answers.push('https://hearth-proxy.example.workers.dev', null);
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.getEndpoint(), ENDPOINT, 'cancelled at the code, so nothing was saved');

  answers.push('https://hearth-proxy.example.workers.dev', 'maple-orbit-candle-river-42');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.getEndpoint(), 'https://hearth-proxy.example.workers.dev');
  assert.equal(bench.g.HearthIntelligence.hasAccessCode(), true);

  answers.push('https://hearth-proxy.example.workers.dev', '');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.hasAccessCode(), true, 'the same address, left empty, keeps its code');

  bench.g.renderHearthConversation();
  const panel = bench.el('conversationSetup').innerHTML;
  assert.match(panel, /Thinking: gpt-5\.6-terra at hearth-proxy\.example\.workers\.dev · access code set/);
  assert.match(panel, /Voice: natural — gpt-4o-mini-tts, cedar/);
  assert.doesNotMatch(panel, /maple-orbit/, 'the code itself is never shown');
  assert.match(bench.toasts.at(-1), /Saved\. Hearth will use it from your next message\./);

  answers.push('https://https://hearth-proxy.example.workers.dev/', 'maple-orbit-candle-river-42');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.getEndpoint(), 'https://hearth-proxy.example.workers.dev/', 'an address pasted after a scheme already there is taken as the address');

  answers.push('https://', 'maple-orbit-candle-river-42');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.toasts.at(-1), 'That doesn’t look like a valid https:// address. Nothing was changed.');
  answers.push('https://hearth-proxy.example.workers.dev/', 'has a space');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.toasts.at(-1), 'That access code has a space or a character Hearth can’t send. Nothing was changed.');
  assert.equal(bench.g.HearthIntelligence.hasAccessCode(), true, 'and the code already saved is still saved');

  answers.push('https://another-proxy.example.workers.dev', '');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.toasts.at(-1), 'Address saved, without an access code. Your proxy will ask for one.', 'a new address starts without the old one’s code, and says so');
});

test('once an address is set, Settings keeps a way to change it; before, only the way to set one', () => {
  const bench = naturalBench({ steps: [{ text: 'ok' }] });
  const el = bench.el;
  bench.g.renderConversationRow();
  assert.equal(el('conversationSetupRow').hidden, false);
  assert.equal(el('conversationSetupTitle').textContent, 'Hearth’s address');
  assert.equal(el('conversationSetupSub').textContent, 'hearth.example · no access code', 'the host — and, since this bench set none, that there is no access code');
  assert.equal(el('conversationSetupValue').textContent, 'Change');
  assert.equal(el('conversationRow').hidden, false, 'the switch is there too');

  bench.g.HearthIntelligence.configure({ endpoint: ENDPOINT, accessCode: 'maple-orbit-candle-river-42' });
  bench.g.renderConversationRow();
  assert.equal(el('conversationSetupSub').textContent, 'hearth.example', 'a code is set, so nothing more is said');

  bench.g.HearthIntelligence.configure({ endpoint: '' });
  bench.g.renderConversationRow();
  assert.equal(el('conversationSetupTitle').textContent, 'Writing to Hearth');
  assert.equal(el('conversationSetupSub').textContent, 'Not set up on this device yet. Hearth needs an address to think at before it can answer you.');
  assert.equal(el('conversationSetupValue').textContent, 'Set up');
  assert.equal(el('conversationRow').hidden, true, 'never a switch with nothing behind it');
});

test('the development panel names why the last turn failed — and which of the two 401s it was', async () => {
  const keyRefused = naturalBench({ steps: [{ httpStatus: 401 }] });
  await keyRefused.type('Hello?');
  assert.match(keyRefused.el('conversationSetup').innerHTML, /Last turn: model_unauthorized \(HTTP 401 — OpenAI refused the key the proxy holds\) · invalid_api_key · nothing saved/);

  const codeRefused = naturalBench({ steps: [{ httpStatus: 401, body: JSON.stringify({ error: 'This Hearth is not allowed to use this endpoint. Check the access code.', code: 'access_code_refused' }) }] });
  await codeRefused.type('Hello?');
  assert.match(codeRefused.el('conversationSetup').innerHTML, /Last turn: model_unauthorized \(HTTP 401 — the proxy refused the access code\) · access_code_refused · nothing saved/);

  const unexplained = naturalBench({ steps: [{ httpStatus: 503, body: '' }] });
  await unexplained.type('Hello?');
  assert.match(unexplained.el('conversationSetup').innerHTML, /HTTP 503 — the proxy isn’t set up — open its address in Safari to see why/);
});

test('a voice that took too long is not replaced by the phone’s own, out of nowhere: nothing is said', async () => {
  const device = fakeDevice();
  const speech = fakeSpeech();
  const reports = [];
  const voice = Natural.createNaturalVoiceOutput({ speech, native: device, onReport: report => reports.push(report) });
  const saying = voice.speak('Daniel is in My Folks now.', { id: 'a' });
  await until(() => speech.calls.length === 1);
  speech.fail(0, 'speech_timeout');
  assert.deepEqual({ ...(await saying) }, { status: 'skipped', reason: 'speech_timeout', id: 'a' });
  assert.deepEqual(device.log, ['availability'], 'the phone’s own voice was not started, late or otherwise');
  assert.equal(reports.at(-1).voice, 'none');
  assert.equal(reports.at(-1).reason, 'speech_timeout');
});

test('the page loads the natural voice between the speech controller and the sheet, and the speech adapter before the bridge', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const at = file => html.indexOf(`js/integrations/${file}`);
  assert.ok(at('openai-responses.js') < at('openai-speech.js') && at('openai-speech.js') < at('hearth-agent-bridge.js'));
  assert.ok(at('spoken-replies.js') < at('natural-voice.js') && at('natural-voice.js') < at('conversation-surface.js'));
  assert.match(html, /id="conversationSetupDev"[\s\S]*<summary>How Hearth is set up<\/summary>[\s\S]*id="conversationSetup"/);
});
