/* Hearth answering aloud — a presentation of the conversation, never a second one.

   Two halves. The first holds the speech controller (js/integrations/spoken-replies.js) and the
   native facade (js/integrations/native-speech.js) to their rules on their own, against a stand-in
   synthesizer: a voice turn is answered aloud and a typed one is not, one voice at a time and only
   the latest, only Hearth's words.

   The second loads the real conversation sheet (js/integrations/conversation-surface.js) into the
   real Hearth of tests/support/hearth-world.mjs — the runtime, the adapter, the kernel, the stores,
   the receipts and the contacts stack — with a stand-in for the HearthSpeech plugin in the plugin's
   own shapes, and talks to it: the hearth is held, words arrive, the hearth is tapped, the turn
   runs, and what is said is compared with what the sheet shows. The model is scripted, as in
   tests/contact-conversation.mjs. What is "said" is Hearth's natural voice — its only voice — whose
   stand-in audio here carries its words (tests/support/voice-bench.mjs); nothing is ever reached,
   and the phone's own voice is never used. The player and the audio session are exercised in the
   simulator by tests/tools/ios-natural-voice-validation.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';
import {
  sleep, until, deferred, HOLD_MS, lastReceipt, call, recently, fakeSpeechPlugin, sheetElement, SHEET_IDS,
  voiceBench, meetDaniel, meetAlex, meetBrian
} from './support/voice-bench.mjs';

const require = createRequire(import.meta.url);
const Spoken = require('../js/integrations/spoken-replies.js');
const NativeSpeech = require('../js/integrations/native-speech.js');

/* A synthesizer in the boundary's shape that records what it was asked, and says a line until it
   is stopped, replaced or told it has finished. */
function fakeSynthesizer({ result = null } = {}) {
  const handlers = new Set();
  const synth = {
    spoken: [], stops: 0, active: null,
    supported: () => true,
    async speak(text, { id } = {}) {
      synth.spoken.push({ text, id });
      if (result) return typeof result === 'function' ? result(text, id) : { ...result, id };
      synth.active = id;
      return { status: 'speaking', id };
    },
    stop() { synth.stops += 1; const id = synth.active; synth.active = null; if (id) synth.emit({ id, state: 'cancelled' }); return Promise.resolve(); },
    onEvent(handler) { handlers.add(handler); return () => handlers.delete(handler); },
    emit(event) { for (const handler of [...handlers]) handler(event); },
    finish() { const id = synth.active; synth.active = null; if (id) synth.emit({ id, state: 'finished' }); }
  };
  return synth;
}

// ── The controller, on its own ─────────────────────────────────────────────────────

test('a voice turn is answered aloud; a typed one is shown and not read', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });

  const spoken = await replies.deliver(replies.expect({ origin: 'voice' }), 'I found Daniel Park in your contacts.');
  assert.equal(spoken.spoken, true);
  assert.deepEqual(synth.spoken.map(line => line.text), ['I found Daniel Park in your contacts.']);
  assert.equal(replies.isSpeaking(), true);

  const typed = await replies.deliver(replies.expect({ origin: 'typed' }), 'Of course.');
  assert.deepEqual(typed, { spoken: false, reason: 'not_asked_aloud' });
  assert.equal(synth.spoken.length, 1, 'nothing typed was handed to the synthesizer');
});

test('"always speak replies" is a preference the controller already reads, and nothing sets it yet', async () => {
  assert.equal(Spoken.shouldSpeak('voice'), true);
  assert.equal(Spoken.shouldSpeak('typed'), false);
  assert.equal(Spoken.shouldSpeak('typed', 'always'), true);
  assert.equal(Spoken.shouldSpeak('typed', 'something unknown'), false);

  let preference = 'voice';
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth, preference: () => preference });
  await replies.deliver(replies.expect({ origin: 'typed' }), 'Of course.');
  preference = 'always';
  await replies.deliver(replies.expect({ origin: 'typed' }), 'Of course.');
  assert.deepEqual(synth.spoken.map(line => line.text), ['Of course.']);
});

test('the user starting to speak, or the sheet closing, stops Hearth mid-word', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  await replies.deliver(replies.expect({ origin: 'voice' }), 'A long answer about Daniel.');
  assert.equal(replies.isSpeaking(), true);
  assert.equal(replies.stop(), true);
  assert.equal(synth.stops, 1);
  assert.equal(replies.isSpeaking(), false);
  assert.equal(replies.stop(), false, 'stopping when quiet asks nothing of the synthesizer');
  assert.equal(synth.stops, 1);
});

test('a newer turn ends the reply being said, and a reply that arrives after its moment is never read', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  const first = replies.expect({ origin: 'voice' });
  await replies.deliver(first, 'First reply.');
  const second = replies.expect({ origin: 'voice' });
  assert.equal(synth.stops, 1, 'the first reply stops the moment the next turn is sent, not when its answer comes');
  assert.deepEqual(await replies.deliver(first, 'First reply, again.'), { spoken: false, reason: 'superseded' });
  await replies.deliver(second, 'Second reply.');
  assert.deepEqual(synth.spoken.map(line => line.text), ['First reply.', 'Second reply.']);

  const late = replies.expect({ origin: 'voice' });
  replies.stop();   // the sheet closed while that turn was thinking
  assert.deepEqual(await replies.deliver(late, 'Too late.'), { spoken: false, reason: 'superseded' });
  assert.equal(synth.spoken.length, 2);
});

test('a line stopped while it was still being handed over is not left talking; one replaced by a newer line is left to it', async () => {
  const gate = deferred();
  const synth = fakeSynthesizer();
  synth.speak = async (text, { id }) => { synth.spoken.push({ text, id }); await gate.promise; synth.active = id; return { status: 'speaking', id }; };
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  const pending = replies.deliver(replies.expect({ origin: 'voice' }), 'Handed over slowly.');
  replies.stop();
  const stopsBefore = synth.stops;
  gate.resolve();
  assert.deepEqual(await pending, { spoken: false, reason: 'superseded' });
  assert.equal(synth.stops, stopsBefore + 1, 'told again to stop, once it had started');

  const slow = deferred();
  const synth2 = fakeSynthesizer();
  let calls = 0;
  synth2.speak = async (text, { id }) => { calls += 1; synth2.spoken.push({ text, id }); if (calls === 1) await slow.promise; return { status: 'speaking', id }; };
  const replies2 = Spoken.createSpokenReplies({ synthesizer: synth2 });
  const older = replies2.deliver(replies2.expect({ origin: 'voice' }), 'Older.');
  const newer = replies2.deliver(replies2.expect({ origin: 'voice' }), 'Newer.');
  const stops = synth2.stops;
  slow.resolve();
  assert.equal((await older).spoken, false);
  assert.equal((await newer).spoken, true);
  assert.equal(synth2.stops, stops, 'the newer line is not stopped on the older one’s account');
});

test('a line the device declined to say — VoiceOver already reading, the microphone open — leaves nothing stuck', async () => {
  for (const reason of ['screen-reader', 'listening', 'not-foreground']) {
    const synth = fakeSynthesizer({ result: { status: 'skipped', reason } });
    const replies = Spoken.createSpokenReplies({ synthesizer: synth });
    assert.deepEqual(await replies.deliver(replies.expect({ origin: 'voice' }), 'Hello.'), { spoken: false, reason });
    assert.equal(replies.isSpeaking(), false);
  }
  const replies = Spoken.createSpokenReplies({ synthesizer: null });
  assert.deepEqual(await replies.deliver(replies.expect({ origin: 'voice' }), 'Hello.'), { spoken: false, reason: 'unavailable' });
});

test('a finished line is over: Hearth is quiet again', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  await replies.deliver(replies.expect({ origin: 'voice' }), 'Short.');
  synth.emit({ id: 'somebody-else', state: 'finished' });
  assert.equal(replies.isSpeaking(), true, 'another line’s ending is not this one’s');
  synth.finish();
  assert.equal(replies.isSpeaking(), false);
});

test('only Hearth’s words are said: no JSON, tool name, stack, log line, address or markup', () => {
  const said = Spoken.speakableText;
  assert.equal(said('I found two people named Alex. Do you mean Alex at Fathom or Alex at Adobe?'), 'I found two people named Alex. Do you mean Alex at Fathom or Alex at Adobe?');
  assert.equal(said('{"type":"function_call","name":"remember_life_context","arguments":"{}"}'), '');
  assert.equal(said('[{"tool":"resolve_person","status":"executed"}]'), '');
  assert.equal(said('Done. I called remember_life_context to keep it.'), 'Done.');
  assert.equal(said('Something failed. TypeError: x is undefined at run (app.js:12:5). Sorry.'), 'Something failed. Sorry.');
  assert.equal(said('[Hearth realtime] transport-connect. Hearth couldn’t answer just now. Nothing was saved.'), 'Hearth couldn’t answer just now. Nothing was saved.');
  assert.equal(said('See https://hearth.test/intelligence for details. Nothing was saved.'), 'Nothing was saved.');
  assert.equal(said('```json\n{"ok":true}\n``` Kept.'), 'Kept.');
  assert.equal(said('Congrats to **Claire**! 🎉 She got the `internship`.'), 'Congrats to Claire! She got the internship.');
  // What must survive: decimals, emails, names, dashes, curly quotes, a question at the end.
  assert.equal(said('It was 3.5 miles. Email daniel_park@example.com if you like.'), 'It was 3.5 miles. Email daniel_park@example.com if you like.');
  assert.equal(said('Not saved: what you told me just then. You told Brian you’d send him the demo — Sep 30.'), 'Not saved: what you told me just then. You told Brian you’d send him the demo — Sep 30.');
  assert.equal(said('   '), '');
  assert.equal(said(null), '');
});

test('Hearth’s own lines are said whole — the check for machine text is for a model’s words only', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  await replies.deliver(replies.expect({ origin: 'voice' }), {
    model: 'I kept it. I called remember_life_context for that.',
    hearth: ['Not saved: the note about my_project — the date was undefined.', 'When you’re ready, tap “Yes, do it” on the screen.']
  });
  assert.deepEqual(synth.spoken.map(line => line.text), [
    'I kept it. Not saved: the note about my_project — the date was undefined. When you’re ready, tap “Yes, do it” on the screen.'
  ], 'a "Not saved" carrying the user’s own words is never dropped, leaving only what went well');
});

test('a reply that is only machine text is not said at all, and nothing reaches the synthesizer', async () => {
  const synth = fakeSynthesizer();
  const replies = Spoken.createSpokenReplies({ synthesizer: synth });
  assert.deepEqual(await replies.deliver(replies.expect({ origin: 'voice' }), '{"status":"tool_error"}'), { spoken: false, reason: 'nothing_to_say' });
  assert.equal(synth.spoken.length, 0);
});

// ── The native facade ──────────────────────────────────────────────────────────────

test('the native facade carries audio and its id to the plugin, brings back what became of it — and has no voice of its own', async () => {
  const listeners = new Map();
  const calls = [];
  const plugin = {
    addListener(name, handler) { listeners.set(name, handler); return Promise.resolve({ remove() {} }); },
    async playAudio(options) { calls.push(['playAudio', options]); return { status: 'speaking', id: options.id }; },
    async speak(options) { calls.push(['speak', options]); return { status: 'speaking', id: options.id }; },
    async stopSpeaking() { calls.push(['stopSpeaking']); }
  };
  const output = NativeSpeech.createNativeSpeechOutput(plugin);
  assert.ok(listeners.has('speechOutput'), 'bound before any line, so nothing waits on it later');
  assert.equal(output.supported(), true);
  assert.equal(output.speak, undefined, 'nothing here can synthesize speech: the phone’s own voice is not reachable from it');
  const heard = [];
  output.onEvent(event => heard.push(event));
  assert.deepEqual(await output.playAudio('AAAA', { id: 'line-1', format: 'mp3' }), { status: 'speaking', id: 'line-1' });
  listeners.get('speechOutput')({ id: 'line-1', state: 'finished' });
  await output.stop();
  assert.deepEqual(calls, [['playAudio', { audio: 'AAAA', format: 'mp3', id: 'line-1' }], ['stopSpeaking']]);
  assert.deepEqual(heard, [{ id: 'line-1', state: 'finished' }]);

  const broken = NativeSpeech.createNativeSpeechOutput({ async playAudio() { throw new Error('bridge'); } });
  assert.deepEqual(await broken.playAudio('AAAA', { id: 'x' }), { status: 'skipped', reason: 'unavailable', id: 'x' });
  assert.equal(NativeSpeech.createNativeSpeechOutput({}).supported(), false);
  assert.equal(NativeSpeech.createNativeSpeechOutput({ async speak() {} }).supported(), false, 'a plugin with only a synthesizer gives Hearth no voice');
});

// ── The conversation sheet, spoken to ─────────────────────────────────────────────

test('Scenario A — "I met Daniel tonight", spoken: Daniel is found and kept, and the reply shown is the reply said', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  await bench.say('I met Daniel tonight.');

  const daniel = bench.world.roster().filter(person => person.name === 'Daniel Park');
  assert.equal(daniel.length, 1, 'Daniel Park, brought in once');
  assert.equal(bench.world.interactionsFor(String(daniel[0].id)).length, 1, 'the meeting is his');
  const { reply } = bench.shown();
  assert.equal(reply, 'I found Daniel Park in your contacts. I added him to My Folks and recorded that you met tonight.');
  assert.deepEqual(bench.plugin.spoken, [reply], 'said once, word for word what is shown');
  assert.equal(bench.plugin.calls.indexOf('playAudio') > bench.plugin.calls.lastIndexOf('stopListening'), true, 'said only after the microphone closed');
  assert.equal(bench.plugin.spokeWhileListening, 0);
  assert.deepEqual(bench.plugin.appleVoice, [], 'in Hearth’s natural voice, never the phone’s own');
});

test('a typed turn is shown and not said; the same conversation, spoken to next, is answered aloud', async () => {
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'Of course.' }, ...meetDaniel()]) });
  await bench.type('Thanks for holding all this.');
  assert.equal(bench.shown().reply, 'Of course.');
  assert.deepEqual(bench.plugin.spoken, [], 'typed, so not read');
  await bench.say('I met Daniel tonight.');
  assert.equal(bench.plugin.spoken.length, 1);
});

test('Scenario B — two Alexes: nobody is chosen, the question is said, "the one at Fathom" finishes the held request aloud', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetAlex()) });
  await bench.say('I met Alex tonight.');
  const alexes = () => bench.world.roster().filter(person => person.name === 'Alex Chen');
  assert.equal(alexes().length, 0, 'no Alex chosen for the user');
  const question = bench.shown().reply;
  assert.equal(question, 'I found two people named Alex. Do you mean Alex at Fathom or Alex at Adobe?');
  assert.deepEqual(bench.plugin.spoken, [question], 'the clarifying question is said');

  await bench.say('The one at Fathom.');
  const chosen = alexes();
  assert.equal(chosen.length, 1);
  assert.equal(chosen[0].contactId, 'c-alex-f', 'the Alex they chose');
  assert.equal(bench.world.interactionsFor(String(chosen[0].id)).length, 1, 'the meeting from the first sentence, kept without being said again');
  const confirmation = bench.shown().reply;
  assert.equal(confirmation, 'Got it. I recorded that you met Alex tonight.');
  assert.deepEqual(bench.plugin.spoken, [question, confirmation]);
});

test('Scenario C — "I met Brian at the tech meetup. He is an iOS engineer.", spoken: kept on Brian, and said as shown', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetBrian()) });
  await bench.say('I met Brian at the tech meetup. He is an iOS engineer.');
  const brian = bench.world.roster().find(person => person.name === 'Brian Lee');
  assert.ok(brian);
  assert.deepEqual(bench.world.factsFor(String(brian.id)).map(note => note.text), ['iOS engineer']);
  assert.equal(bench.world.interactionsFor(String(brian.id))[0].title, 'Met at the tech meetup');
  assert.deepEqual(bench.plugin.spoken, [bench.shown().reply]);
});

test('Scenario D — reaching for the hearth while Hearth speaks stops it at once, and listening begins normally', async () => {
  const bench = voiceBench({ provider: scriptedProvider([...meetDaniel(), { text: 'Of course.' }]) });
  await bench.say('I met Daniel tonight.');
  assert.ok(bench.plugin.active, 'Hearth is mid-reply');
  const stopsBefore = bench.plugin.calls.filter(name => name === 'stopSpeaking').length;
  bench.spark.dispatch('pointerdown');
  assert.equal(bench.plugin.calls.filter(name => name === 'stopSpeaking').length, stopsBefore + 1, 'stopped on touch, before the hold has even decided it is a hold');
  assert.equal(bench.plugin.active, null);
  await sleep(HOLD_MS + 30);
  bench.spark.dispatch('pointerup');
  await until(() => bench.plugin.listening, { what: 'listening' });
  assert.equal(bench.el('conversationSpark').getAttribute('aria-pressed'), 'true');
  assert.equal(bench.el('conversationSpark').getAttribute('aria-label'), 'Speak to Hearth', 'one name whatever it is doing');
  assert.equal(bench.el('conversationSpeechHint').textContent, 'Listening — tap to finish');
  assert.equal(bench.el('conversationSpeechStatus').textContent, '', 'nothing announced through the speaker as the microphone opens');
  bench.plugin.heard = 'Thanks.';
  await bench.tapToFinish();
  await until(() => bench.plugin.spoken.length === 2 && !bench.busy(), { what: 'the second reply' });
  assert.equal(bench.plugin.spokeWhileListening, 0, 'nothing was ever said over the microphone');
  assert.deepEqual(bench.plugin.spoken, ['I found Daniel Park in your contacts. I added him to My Folks and recorded that you met tonight.', 'Of course.']);
});

test('a keyboard or VoiceOver, which cannot hold, toggles the hearth; the click after a real press is not a second one', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  bench.spark.dispatch('click', { detail: 1 });   // an activation with no pointer gesture before it
  await until(() => bench.plugin.listening, { what: 'listening by activation' });
  assert.equal(bench.spark.getAttribute('aria-pressed'), 'true');
  bench.plugin.heard = 'I met Daniel tonight.';
  bench.spark.dispatch('click', { detail: 0 });
  await until(() => bench.plugin.spoken.length === 1 && !bench.busy(), { what: 'the spoken answer' });
  assert.equal(bench.plugin.spoken[0], bench.shown().reply);

  // A press and release that did nothing but stop Hearth, then the click the browser adds after it.
  const listensBefore = bench.plugin.calls.filter(name => name === 'startListening').length;
  bench.spark.dispatch('pointerdown');
  bench.spark.dispatch('pointerup');
  bench.spark.dispatch('click', { detail: 1 });
  await sleep(HOLD_MS + 50);
  assert.equal(bench.plugin.calls.filter(name => name === 'startListening').length, listensBefore, 'no listening from the click that followed a tap');
});

test('a newer turn — even a typed one — ends the reply being said the moment it is sent', async () => {
  const bench = voiceBench({ provider: scriptedProvider([...meetDaniel(), { text: 'Of course.' }]) });
  await bench.say('I met Daniel tonight.');
  assert.ok(bench.plugin.active);
  await bench.type('Thanks.');
  assert.equal(bench.plugin.active, null, 'the obsolete reply stopped');
  assert.equal(bench.plugin.spoken.length, 1, 'and the typed answer was not read');
});

test('closing the conversation stops Hearth, and a reply still on its way when it closed is never said', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  await bench.say('I met Daniel tonight.');
  assert.ok(bench.plugin.active);
  bench.g.closeHearthConversation();
  assert.equal(bench.plugin.active, null, 'quiet the moment it closed');

  /* A turn in flight when the sheet closes. */
  const gate = deferred();
  const inner = scriptedProvider([{ text: 'Too late to say.' }]);
  const slow = { requests: inner.requests, async fetch(url, options) { await gate.promise; return inner.fetch(url, options); } };
  const later = voiceBench({ provider: slow });
  await later.hold();
  later.plugin.heard = 'How is Daniel?';
  await later.tapToFinish();
  await until(() => later.busy(), { what: 'the turn to start' });
  later.g.closeHearthConversation();
  gate.resolve();
  await until(() => !later.busy(), { what: 'the turn to end' });
  await sleep(10);
  assert.equal(later.shown().reply, 'Too late to say.', 'the turn still finished and is in the conversation');
  assert.deepEqual(later.plugin.spoken, [], 'but it was never said');
});

test('Start over, and the app going to the background, both leave Hearth quiet', async () => {
  const bench = voiceBench({ provider: scriptedProvider([...meetDaniel(), ...meetDaniel()]) });
  await bench.say('I met Daniel tonight.');
  bench.g.hearthConversationReset();
  assert.equal(bench.plugin.active, null);
  const other = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  await other.say('I met Daniel tonight.');
  other.g.document.visibilityState = 'hidden';
  other.dispatchDocument('visibilitychange');
  assert.equal(other.plugin.active, null);
});

test('only the user’s tap finishes a sentence: a recognizer that stops by itself sends nothing', async () => {
  for (const reason of ['completed', 'error', 'limit', 'interrupted']) {
    const bench = voiceBench({ provider: scriptedProvider(meetDaniel()) });
    await bench.hold();
    bench.plugin.emit('transcript', { text: 'I met Daniel', isFinal: false });
    bench.plugin.endByItself('I met Daniel', reason);
    await sleep(30);
    assert.equal(bench.g.HearthIntelligence.getStatus().turns, 0, `nothing sent when the recognizer ended by "${reason}"`);
    assert.equal(bench.el('conversationInput').value, 'I met Daniel', 'what was heard is kept in the field');
    assert.equal(bench.el('conversationSpeechStatus').textContent, 'Hearth stopped listening. What it heard is still here — send it when you’re ready.');
    if (reason !== 'completed') continue;
    // Sent by the user, the half-heard sentence is still a spoken turn, answered aloud.
    bench.el('conversationInput').value = 'I met Daniel tonight.';
    await bench.g.hearthConversationSend();
    await until(() => bench.plugin.spoken.length === 1, { what: 'the answer' });
  }
  const silent = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  await silent.hold();
  silent.plugin.endByItself('', 'completed');
  await sleep(30);
  assert.equal(silent.el('conversationSpeechStatus').textContent, 'Hearth didn’t hear anything. Hold the hearth to try again.');
});

test('spoken assent is not approval: a held deletion is said as waiting on the screen, and a spoken "yes" deletes nothing', async () => {
  const bench = voiceBench({
    provider: scriptedProvider([
      call('delete_person_group', { group: 'Startup Network' }),
      { text: 'Deleting Startup Network is waiting for you.' },
      { text: 'Okay.' }
    ])
  });
  const kernel = bench.g.HearthAgentKernelInstance;
  await kernel.tools.execute({ name: 'create_person_group', arguments: { name: 'Startup Network' }, contextRevision: kernel.context.getRevision() }, { sessionId: 'voice-bench' });
  const groups = () => JSON.parse(bench.world.storage.get('hearth_groups_v1') || '{"groups":[]}').groups.filter(group => group.state === 'active').map(group => group.name);

  await bench.say('Delete my Startup Network group.');
  const waiting = bench.g.HearthIntelligence.getPendingActions();
  assert.equal(waiting.length, 1);
  assert.equal(bench.plugin.spoken[0],
    `Deleting Startup Network is waiting for you. Waiting for your OK: ${waiting[0].summary} When you’re ready, tap “Yes, do it” on the screen.`,
    'what waits is said, and where the answer is given');

  await bench.say('Yes, do it.');
  assert.deepEqual(groups(), ['Startup Network'], 'nothing deleted on a spoken yes');
  assert.equal(bench.g.HearthIntelligence.getPendingActions().length, 1, 'the card still waits for a tap');

  const approved = await bench.g.HearthIntelligence.approve(waiting[0].actionId);
  assert.equal(approved.status, 'confirmed');
  assert.deepEqual(groups(), [], 'the tap is what deletes it');
});

test('a "Not saved" beneath a model’s reply is said whole, even when the model’s own sentence is left unsaid', async () => {
  const bench = voiceBench({
    provider: scriptedProvider([
      ...meetDaniel(),
      call('resolve_person', { reference: 'Daniel' }),
      body => call('remember_life_context', { mutation_id: 'dinner', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Dinner' }] }),
      { text: 'Hmm, remember_life_context did not like that.' }
    ])
  });
  await bench.say('I met Daniel tonight.');
  const realSet = bench.g.hearthSafeSet;
  bench.g.hearthSafeSet = (key, value) => (key === 'hearth_occurrences_v1' ? false : realSet(key, value));
  await bench.say('I had dinner with Daniel tonight.');
  bench.g.hearthSafeSet = realSet;
  assert.equal(bench.shown().reply, 'Hmm, remember_life_context did not like that.', 'the screen shows the model’s words, with the receipt beneath');
  assert.equal(bench.plugin.spoken.at(-1), 'Not saved: what you told me just then.', 'aloud, the tool name is left out and the truth is not');
});

test('Scenario E — a meeting that could not be saved is said as not saved, never as done', async () => {
  const bench = voiceBench({
    provider: scriptedProvider([
      ...meetDaniel(),
      call('resolve_person', { reference: 'Daniel' }),
      body => call('remember_life_context', { mutation_id: 'met-daniel-again', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Dinner' }] }),
      // The model claims the save it did not get.
      { text: 'I recorded that you had dinner with Daniel tonight.' }
    ])
  });
  await bench.say('I met Daniel tonight.');
  const realSet = bench.g.hearthSafeSet;
  bench.g.hearthSafeSet = (key, value) => (key === 'hearth_occurrences_v1' ? false : realSet(key, value));
  await bench.say('I had dinner with Daniel tonight.');
  bench.g.hearthSafeSet = realSet;

  const daniel = bench.world.roster().find(person => person.name === 'Daniel Park');
  assert.equal(bench.world.interactionsFor(String(daniel.id)).length, 1, 'the dinner was not saved');
  const { reply } = bench.shown();
  const said = bench.plugin.spoken.at(-1);
  assert.equal(said, reply, 'said as shown');
  assert.doesNotMatch(said, /I recorded that you had dinner/, 'the false claim is neither shown nor said');
  assert.match(said, /Not saved/);
});

test('a turn that could not reach Hearth’s intelligence shows the notice, and no other voice stands in to say it', async () => {
  const bench = voiceBench({ provider: scriptedProvider([{ httpStatus: 503 }]) });
  await bench.hold();
  bench.plugin.heard = 'I met Daniel tonight.';
  await bench.tapToFinish();
  await until(() => bench.g.hearthLastVoiceReport() !== null, { what: 'the voice to be settled' });
  assert.match(bench.shown().notice, /Nothing was saved\. Your words are still in the box, so you can send them again\.$/,
    'nothing was saved, so the words were given back — and the screen says so');
  assert.deepEqual(bench.plugin.spoken, [], 'the service that just failed is not asked to voice its own absence');
  assert.deepEqual(bench.plugin.appleVoice, [], 'and the phone’s own voice does not stand in for it');
  assert.equal(bench.transport.speechRequests.length, 0);

  /* The address removed while the user was speaking: the screen names what is missing, and with no
     address there is no voice either. */
  const unconfigured = voiceBench({ provider: scriptedProvider([{ text: 'unused' }]) });
  await unconfigured.hold();
  unconfigured.g.localStorage.removeItem('hearth_intelligence_endpoint_v1');
  unconfigured.plugin.heard = 'I met Daniel tonight.';
  await unconfigured.tapToFinish();
  await until(() => unconfigured.g.hearthLastVoiceReport() !== null, { what: 'the unconfigured turn to settle' });
  assert.equal(unconfigured.el('conversationNotice').textContent, 'Hearth has no intelligence endpoint configured yet. Your words are still in the box, so you can send them again.');
  assert.deepEqual(unconfigured.plugin.spoken, []);
  assert.deepEqual(unconfigured.plugin.appleVoice, []);
  assert.equal(unconfigured.g.hearthLastVoiceReport().reason, 'natural_voice_not_set_up');
});

test('what is said never includes the development panels, tool names or records — only the reply', async () => {
  const bench = voiceBench({
    provider: scriptedProvider([
      ...meetDaniel(),
      call('list_people', {}),
      { text: 'I checked with list_people and {"count": 1} came back. Daniel is the only one so far.' }
    ])
  });
  await bench.say('I met Daniel tonight.');
  await bench.say('Who have I met?');
  const trace = bench.el('conversationTrace').innerHTML;
  assert.match(trace, /resolve_person/, 'the development panel does show the tool records');
  for (const line of bench.plugin.spoken) {
    assert.doesNotMatch(line, /[a-z]+_[a-z_]+|[{}]|<code>|executed|→/, `"${line}" carries nothing a machine wrote`);
  }
  assert.equal(bench.plugin.spoken.at(-1), 'Daniel is the only one so far.');
});

test('the first reach for the hearth explains listening before iOS asks, and asks nothing if the answer is no', async () => {
  const declined = voiceBench({ provider: scriptedProvider([{ text: 'unused' }]), plugin: fakeSpeechPlugin({ permission: 'notDetermined' }), confirmAnswer: false });
  declined.spark.dispatch('pointerdown');
  await sleep(HOLD_MS + 30);
  declined.spark.dispatch('pointerup');
  await until(() => declined.asked.length === 1, { what: 'the explanation' });
  assert.match(declined.asked[0], /^Let Hearth hear you\?/);
  assert.match(declined.asked[0], /your voice never leaves it/);
  assert.match(declined.asked[0], /just as if you’d typed them/);
  await sleep(10);
  assert.equal(declined.plugin.calls.includes('requestPermissions'), false, 'iOS was never asked');
  assert.equal(declined.plugin.calls.includes('startListening'), false);

  const agreed = voiceBench({ provider: scriptedProvider([{ text: 'unused' }]), plugin: fakeSpeechPlugin({ permission: 'notDetermined' }) });
  agreed.spark.dispatch('pointerdown');
  await sleep(HOLD_MS + 30);
  agreed.spark.dispatch('pointerup');
  await until(() => agreed.plugin.calls.includes('requestPermissions'), { what: 'iOS to be asked' });
  await until(() => agreed.el('conversationSpeechStatus').textContent !== '', { what: 'the answer' });
  assert.equal(agreed.el('conversationSpeechHint').textContent, 'You’re all set. Hold the hearth to speak.');
  assert.equal(agreed.el('conversationSpeechStatus').textContent, 'You’re all set. Hold the hearth to speak.', 'and announced');

  const refused = voiceBench({ provider: scriptedProvider([{ text: 'unused' }]), plugin: fakeSpeechPlugin({ permission: 'denied' }) });
  refused.spark.dispatch('pointerdown');
  await sleep(HOLD_MS + 30);
  refused.spark.dispatch('pointerup');
  await until(() => refused.el('conversationSpeechStatus').textContent !== '', { what: 'the refusal' });
  assert.match(refused.el('conversationSpeechHint').textContent, /off for Hearth in Settings\. You can still type\.$/);
  assert.equal(refused.el('conversationSpeechStatus').textContent, refused.el('conversationSpeechHint').textContent, 'announced, because it asks something of them');
  assert.deepEqual(refused.asked, [], 'a no already given is not asked again');
});

test('the hearth is drawn only where the app can listen, and waits while Hearth is thinking', async () => {
  const bench = voiceBench({ provider: scriptedProvider(meetDaniel()) });
  assert.equal(bench.spark.hidden, false);
  assert.equal(bench.spark.disabled, false);
  assert.equal(bench.el('conversationSpeechHint').hidden, false, 'its line is drawn with it');
  assert.equal(bench.el('conversationSpeechHint').textContent, 'Hold the hearth to speak, or type.', 'saying what the flame is for');
  assert.equal(bench.el('conversationSpeechStatus').textContent, '', 'which is for the eye, and not announced');
  assert.equal(bench.g.document.body.classList.contains('conversation-hearth'), true, 'the dock’s hearth steps aside while this one is on screen');
  bench.g.closeHearthConversation();
  assert.equal(bench.g.document.body.classList.contains('conversation-hearth'), false, 'and comes back when the sheet closes');
  bench.g.openHearthConversation();

  const gate = deferred();
  const inner = scriptedProvider([{ text: 'Later.' }]);
  const slow = voiceBench({ provider: { requests: inner.requests, async fetch(url, options) { await gate.promise; return inner.fetch(url, options); } } });
  slow.el('conversationInput').value = 'Hello?';
  const sending = slow.g.hearthConversationSend();
  await until(() => slow.busy(), { what: 'thinking' });
  assert.equal(slow.spark.disabled, true, 'nothing to interrupt yet, and a sentence now would have nowhere to go');
  gate.resolve();
  await sending;
  assert.equal(slow.spark.disabled, false);

  // With no plugin at all — a desktop browser — there is no hearth to hold.
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const g = world.globalObject;
  const elements = new Map([...SHEET_IDS, 'navSpark'].map(id => [id, sheetElement(id)]));
  const original = g.document.getElementById.bind(g.document);
  g.document.getElementById = id => elements.get(id) || original(id);
  g.requestAnimationFrame = callback => setTimeout(callback, 0);
  for (const file of ['native-speech.js', 'spoken-replies.js', 'conversation-surface.js']) {
    vm.runInContext(fs.readFileSync(new URL(`../js/integrations/${file}`, import.meta.url), 'utf8'), g);
  }
  g.openHearthConversation();
  assert.equal(elements.get('conversationSpark').hidden, true);
  assert.equal(elements.get('conversationSpeechHint').hidden, true, 'and no empty line where it would be');
});

// ── What ships ──────────────────────────────────────────────────────────────────────

test('the page loads the speech controller between the native facade and the sheet, and the hearth starts hidden', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const order = ['native-speech.js', 'spoken-replies.js', 'conversation-surface.js'].map(file => html.indexOf(`js/integrations/${file}`));
  assert.ok(order.every(index => index > 0) && order[0] < order[1] && order[1] < order[2], 'loaded in dependency order');
  assert.match(html, /id="conversationSpark"[^>]*hidden/);
  assert.match(html, /id="conversationSpeechHint" aria-hidden="true" hidden/);
  assert.match(html, /class="sr-only" id="conversationSpeechStatus" role="status" aria-live="polite"/);
  const css = fs.readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  assert.match(css, /body\.conversation-hearth \.hearth-dock\{display:none\}/, 'one hearth on screen at a time');
  assert.doesNotMatch(html, /Voice comes later/, 'the You row no longer promises what has arrived');
});

test('iOS is never told Hearth reviews spoken words before saving, because a spoken turn is not reviewed', () => {
  const plist = fs.readFileSync(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8');
  const usage = key => (plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`)) || [])[1] || '';
  assert.doesNotMatch(usage('NSMicrophoneUsageDescription'), /review/i);
  assert.doesNotMatch(usage('NSSpeechRecognitionUsageDescription'), /review/i);
  assert.match(usage('NSMicrophoneUsageDescription'), /hold the hearth/);
});

test('the native plugin has no voice of its own, never plays over the microphone, and hands the session back when it finishes', () => {
  const swift = fs.readFileSync(new URL('../ios/App/App/HearthQuickCapture.swift', import.meta.url), 'utf8');
  /* Apple's synthesizer is gone from the plugin (2026-09-28): there is no method a page could call,
     and nothing in the file that could say a Hearth reply in the phone's own voice. */
  assert.doesNotMatch(swift, /AVSpeechSynthesizer|AVSpeechUtterance|AVSpeechSynthesisVoice/, 'no synthesizer anywhere in the plugin');
  assert.doesNotMatch(swift, /CAPPluginMethod\(name: "speak"/, 'and nothing a page could reach it by');
  assert.equal(swift.includes('@objc public func speak('), false);
  /* One answer to "would anything be played now". */
  const refusal = swift.slice(swift.indexOf('private func outputRefusal()'), swift.indexOf('@objc public func outputAvailability('));
  assert.match(refusal, /guard !listening && !settling else \{ return "listening" \}/);
  assert.match(refusal, /isVoiceOverRunning[^\n]*"screen-reader"/);
  assert.match(refusal, /applicationState == \.active else \{ return "not-foreground" \}/);
  const play = swift.slice(swift.indexOf('@objc public func playAudio('), swift.indexOf('@objc public func stopSpeaking('));
  assert.match(play, /if let reason = self\.outputRefusal\(\) \{ skip\(reason\); return \}/, 'the natural voice is refused for every one of those reasons');
  assert.ok(play.indexOf('self.stopSpeakingNow(handingOver: true)') > -1 && play.indexOf('self.stopSpeakingNow(handingOver: true)') < play.indexOf('AVAudioPlayer(data:'),
    'whatever was being said stops before the new line plays, without handing the session back in between');
  assert.match(play, /\.playback, mode: \.spokenAudio, options: \[\.duckOthers, \.interruptSpokenAudioAndMixWithOthers\]/, 'music lowered, someone else’s spoken audio paused');
  const start = swift.slice(swift.indexOf('@objc public func startListening('), swift.indexOf('@objc public func stopListening('));
  assert.ok(start.indexOf('self.stopSpeakingNow()') > -1 && start.indexOf('self.stopSpeakingNow()') < start.indexOf('setCategory(.record'), 'silenced before the microphone takes the session');
  assert.match(swift, /private func releaseSpeechAudio\(retry: Bool = true\) \{\s*guard speakingID == nil, !listening, !settling, audioPlayer\?\.isPlaying != true/);
  assert.match(swift, /guard retry else \{ return \}/, 'a refused release is tried once more, not left with the music turned down');
  assert.match(swift, /willResignActiveNotification[\s\S]{0,200}stopSpeakingNow\(\)/);
  /* Every stop reaches the player, and a line it cut off is reported, because `stop()` never calls
     a player's delegate. */
  const stopNow = swift.slice(swift.indexOf('private func stopSpeakingNow('), swift.indexOf('private func stopAudioPlayer('));
  assert.match(stopNow, /stopAudioPlayer\(release: !handingOver\)/);
  const stopPlayer = swift.slice(swift.indexOf('private func stopAudioPlayer('), swift.indexOf('fileprivate func reportPlayer('));
  assert.match(stopPlayer, /player\.stop\(\)[\s\S]*"state": "cancelled"[\s\S]*if release \{ releaseSpeechAudio\(\) \}/);
  assert.match(swift, /routeChangeNotification[\s\S]{0,400}\.oldDeviceUnavailable else \{ return \}\s*self\?\.stopSpeakingNow\(\)/,
    'headphones taken out stop the reply rather than moving it to the speaker');
});
