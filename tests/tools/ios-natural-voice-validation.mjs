/* Hearth's natural voice, validated in the iOS simulator — the real app and the real Swift player,
   with a fake interpreter and a fake speech provider. Never OpenAI, and never Apple's voice: the
   plugin has no synthesizer any more (2026-09-28), and a voice that cannot be had is silence.

   tests/natural-voice.mjs proves every step between a spoken sentence and the audio played back,
   against a stand-in plugin. It cannot prove that the Swift half — `playAudio` handing audio to
   AVAudioPlayer, the audio session, the stops, the `speechOutput` events — behaves the way that
   stand-in assumes. This does, inside the app's WKWebView on a simulator holding a real address
   book, reading back the player's own events (started, finished, cancelled) as the evidence.

     A      "I met Daniel Park tonight."              kept; the reply said by the natural voice to
                                                      the end, word for word as shown
     B      "I met Alex tonight." → "The one at Fathom."   the question, then the answer, each voiced
     Brian  "I met Brian tonight. He's an iOS engineer."    the meeting and the fact, on Brian
     C      the voice still on its way when the hearth is touched: it never plays, listening begins
     C2     the voice playing when the hearth is touched: the player reports it cut off at once
     D      the interpreter unreachable: nothing Hearth holds changes, the words come back to the
            field, the notice is on the screen, and nothing is said — no voice is asked of the
            service that just failed, and the phone's own voice does not stand in
     E      the speech provider failing: the reply stays, what was kept stays kept, nothing reads
            it, and the sheet says quietly that Hearth's voice did not come through
     close  the voice on its way when the sheet closes: it never plays
     away   the app sent to the background mid-reply: the player is cut off, nothing resumes

   What is not real, said plainly. The interpreter is the script in tests/support/contact-dogfood.mjs
   and the speech provider is a function in the page that answers the proxy's /speech route with
   silent MP3 audio. The recognizer is scripted as in tests/tools/ios-voice-validation.mjs: a
   simulator cannot be spoken to. Nothing here says whether OpenAI's voice sounds natural; that is
   for the owner, on a phone. Every request the page makes is answered in the page: anything
   addressed to openai.com is refused there and recorded, and the run fails if one was ever tried.

   Run from the repository root:  node tests/tools/ios-natural-voice-validation.mjs
   Needs Xcode with an iOS simulator runtime. Creates (and on later runs, erases) a simulator of its
   own named "Hearth Natural Voice Validation"; the user's other simulators are never touched. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPTED_MODEL } from '../support/contact-dogfood.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUNDLE_ID = 'com.hearth.relationships';
const DEVICE_NAME = 'Hearth Natural Voice Validation';
const DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro';
const DERIVED = process.env.HEARTH_IOS_DERIVED || path.join(os.tmpdir(), 'hearth-ios-natural-voice-validation');
const OUT = process.env.HEARTH_IOS_OUT || path.join(ROOT, 'build', 'ios-natural-voice-validation');
const ACCESS = 'simulator-access-code-0001';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const run = (command, args, { quiet = false, allowFail = false, env = null } = {}) => {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...(env ? { env: { ...process.env, ...env } } : {}) });
  if (result.status !== 0 && !allowFail) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status}):\n${(result.stderr || result.stdout || '').slice(-3000)}`);
  }
  if (!quiet && result.stdout?.trim()) process.stderr.write(result.stdout.slice(-400));
  return result.stdout || '';
};
const simctl = (...args) => run('xcrun', ['simctl', ...args], { quiet: true });
const log = message => process.stderr.write(`• ${message}\n`);

/* ── The address book ────────────────────────────────────────────────────────────── */
const card = ({ given, family, org = '', title = '', phone = '' }) => [
  'BEGIN:VCARD', 'VERSION:3.0', `N:${family};${given};;;`, `FN:${given} ${family}`,
  org ? `ORG:${org}` : null, title ? `TITLE:${title}` : null, phone ? `TEL;TYPE=CELL:${phone}` : null,
  'END:VCARD'
].filter(Boolean).join('\r\n');
const ADDRESS_BOOK = [
  card({ given: 'Daniel', family: 'Park', org: 'Fathom', phone: '+1 555 0100' }),
  card({ given: 'Alex', family: 'Chen', org: 'Fathom', phone: '555-0102' }),
  card({ given: 'Alex', family: 'Chen', org: 'Adobe', phone: '555-0103' }),
  card({ given: 'Brian', family: 'Lee', org: 'Adobe', title: 'iOS Engineer', phone: '+1 801 555 0110' })
].join('\r\n');

/* ── Before any app script ─────────────────────────────────────────────────────────
   A returning user who has set up the address, its access code, and agreed to the current
   promise; the HearthSpeech plugin wrapped so the recognizer half is scripted and everything that
   makes a sound — `playAudio`, `outputAvailability`, `stopSpeaking` — is the real one. `speak` is a
   trap: the real plugin has none, and anything that reached for the phone's own voice would be
   caught in `appleVoice`. */
const BOOT = `(() => {
  if (!localStorage.getItem('hearth_has_onboarded')) {
    localStorage.setItem('hearth_has_onboarded', 'true');
    localStorage.setItem('hearth_onboarding_v2', JSON.stringify({ version: 2, completed: true, completedAt: Date.now() }));
    localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: Date.now() }));
    localStorage.setItem('hearth_calendar_context', 'off');
  }
  localStorage.setItem('hearth_intelligence_endpoint_v1', 'https://hearth.test/intelligence');
  localStorage.setItem('hearth_intelligence_access_v1', ${JSON.stringify(ACCESS)});
  localStorage.setItem('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v2', grantedAt: Date.now() }));

  const notifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
  if (notifications) {
    notifications.checkPermissions = async () => ({ display: 'denied' });
    notifications.requestPermissions = async () => ({ display: 'denied' });
  }

  const real = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.HearthSpeech;
  const ledger = window.__voice = { wrapped: !!real, calls: [], lines: [], events: [], results: [], nativeStarts: [], heard: '', listening: false, blocked: [], urls: [], appleVoice: [] };
  if (!real) return;
  const scripted = {};
  window.__voiceEmit = (name, data) => (scripted[name] || []).forEach(fn => fn(data));
  window.Capacitor.Plugins.HearthSpeech = {
    addListener(name, fn) {
      if (name === 'speechOutput') {
        return real.addListener(name, event => { ledger.events.push({ id: event.id, state: event.state, at: Date.now() }); fn(event); });
      }
      (scripted[name] = scripted[name] || []).push(fn);
      return Promise.resolve({ remove: async () => {} });
    },
    async permissionStatus() { ledger.calls.push('permissionStatus'); return { status: 'authorized' }; },
    async requestPermissions() { ledger.calls.push('requestPermissions'); return { status: 'authorized' }; },
    async startListening(options) {
      ledger.calls.push('startListening');
      ledger.listening = true;
      try { await real.startListening(options); ledger.nativeStarts.push('listening'); await real.cancelListening(); }
      catch (error) { ledger.nativeStarts.push(String((error && (error.code || error.message)) || error)); }
      return { status: 'listening' };
    },
    async stopListening() { ledger.calls.push('stopListening'); ledger.listening = false; return { text: ledger.heard }; },
    async cancelListening() { ledger.calls.push('cancelListening'); ledger.listening = false; },
    outputAvailability() { ledger.calls.push('outputAvailability'); return real.outputAvailability(); },
    async speak(options) {
      ledger.calls.push('speak');
      ledger.appleVoice.push(options && options.text);
      return { status: 'skipped', reason: 'no-synthesizer', id: options && options.id };
    },
    playAudio(options) {
      ledger.calls.push('playAudio');
      ledger.lines.push({ id: options.id, voice: 'natural', format: options.format, bytes: Math.floor(String(options.audio || '').length * 3 / 4), at: Date.now() });
      const answered = real.playAudio(options);
      answered.then(result => ledger.results.push({ via: 'playAudio', ...result }), error => ledger.results.push({ via: 'playAudio', status: 'error', reason: String(error && error.message || error) }));
      return answered;
    },
    stopSpeaking() { ledger.calls.push('stopSpeaking'); return real.stopSpeaking(); }
  };
  window.__voiceReal = real;
})();`;

/* ── The harness, appended to the built page only ──────────────────────────────────── */
const HARNESS = `
${SCRIPTED_MODEL}
/* Outermost, so it sees every request first. The proxy's /speech route is answered here with
   silent MP3 audio — made in the page, MPEG-1 Layer III frames with no sound in them — or held, or
   failed, as a step asks. Anything addressed to openai.com is refused and recorded. */
(() => {
  const inner = window.fetch;
  const silentMp3 = seconds => {
    const frames = Math.max(1, Math.round(seconds * 44100 / 1152));
    const bytes = new Uint8Array(frames * 417);
    for (let frame = 0; frame < frames; frame += 1) bytes.set([0xFF, 0xFB, 0x90, 0xC4], frame * 417);
    return bytes;
  };
  const speech = window.__speech = { mode: 'ok', seconds: 1.5, requests: [], aborted: [], held: null, release() { if (speech.held) { const resolve = speech.held; speech.held = null; resolve(); } } };
  window.__modelDown = false;
  window.fetch = async (url, options = {}) => {
    const href = String(url);
    window.__voice.urls.push(href);
    if (/(^|\\.)openai\\.com/i.test(new URL(href, location.href).hostname)) {
      window.__voice.blocked.push(href);
      throw new TypeError('This validation never reaches OpenAI.');
    }
    if (href === 'https://hearth.test/intelligence/speech') {
      const request = { seq: speech.requests.length + 1, body: JSON.parse(options.body), access: (options.headers || {})['X-Hearth-Access'] || null, at: Date.now() };
      speech.requests.push(request);
      if (speech.mode === 'fail') return new Response(JSON.stringify({ error: 'The speech endpoint could not reach the provider.' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
      if (speech.mode === 'hold') {
        await new Promise((resolve, reject) => {
          speech.held = resolve;
          if (options.signal) options.signal.addEventListener('abort', () => { speech.aborted.push(request.seq); reject(new DOMException('The operation was aborted.', 'AbortError')); }, { once: true });
        });
      }
      return new Response(silentMp3(speech.seconds), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    }
    if (href.startsWith('https://hearth.test/') && window.__modelDown) {
      return new Response(JSON.stringify({ error: { message: 'The server had an error while processing your request.', type: 'server_error' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    return inner(url, options);
  };
})();
(async function hearthNaturalVoiceValidation() {
  const FS = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const readJson = async file => { try { return JSON.parse((await FS().readFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8' })).data); } catch (e) { return null; } };
  const writeJson = (file, value) => FS().writeFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8', data: JSON.stringify(value, null, 1) });
  const until = async (what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (what()) return true; } catch (e) {} await sleep(100); } return false; };
  const plan = await readJson('hearth-natural-plan.json');
  if (!plan) return;
  const result = { step: plan.step, startedAt: new Date().toISOString(), checks: [], data: {} };
  const check = (name, passed, evidence) => result.checks.push({ name, passed: !!passed, evidence: evidence === undefined ? null : evidence });
  const save = () => writeJson('hearth-natural-result-' + plan.step + '.json', { ...result, finishedAt: new Date().toISOString() });
  const mark = name => writeJson('hearth-natural-mark-' + name + '.json', { at: Date.now() });

  const V = () => window.__voice;
  const S = () => window.__speech;
  const el = id => document.getElementById(id);
  const spark = () => el('conversationSpark');
  const pointer = type => spark().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', button: 0, isPrimary: true }));
  const eventsFor = id => V().events.filter(e => e.id === id).map(e => e.state);
  const timeline = id => { const events = V().events.filter(e => e.id === id); const t0 = events.length ? events[0].at : 0; return events.map(e => e.state + '@' + (e.at - t0)); };
  const lineAfter = async count => {
    await until(() => V().lines.length > count, 15000);
    const line = V().lines[count] || null;
    if (line) await until(() => eventsFor(line.id).length > 0 || V().results.some(r => r.id === line.id && r.status !== 'speaking'), 8000);
    return line;
  };
  const finished = async id => until(() => eventsFor(id).some(state => state === 'finished' || state === 'cancelled'), 60000);
  const shown = () => {
    const assistant = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')].pop();
    const receipt = assistant && assistant.nextElementSibling && assistant.nextElementSibling.classList.contains('conv-receipt') ? assistant.nextElementSibling : null;
    const unfinished = receipt ? [...receipt.querySelectorAll('li.conv-receipt-not_saved, li.conv-receipt-waiting')].map(li => li.textContent.trim()) : [];
    // Each line is labelled with the name the user gave their Hearth; the reply is what follows it.
    return [assistant ? assistant.textContent.replace(/\\s+/g, ' ').trim().slice((assistant.querySelector('b') ? assistant.querySelector('b').textContent : '').trim().length).trim() : '', ...unfinished].join(' ');
  };
  const person = name => { const p = PEOPLE.find(x => x.name === name && !x.archived); return p ? { count: PEOPLE.filter(x => x.name === name && !x.archived).length, contactId: p.contactId || null, met: HearthCalendarStack.occurrences.interactions(String(p.id)).map(o => o.title), notes: HearthLifeContext.forPerson(String(p.id)).map(n => n.text) } : { count: 0 }; };
  const canonical = () => JSON.stringify(['fireside_people', 'hearth_life_context_v1', 'hearth_occurrences_v1', 'fireside_commitments', 'hearth_groups_v1', 'fireside_plans'].map(key => localStorage.getItem(key)));
  const setupPanel = () => (el('conversationSetup') ? el('conversationSetup').textContent : '');

  async function openConversation() {
    if (!el('conversationSheet').classList.contains('show')) { openHearthSettings(); el('conversationOpenRow').click(); }
    await sleep(400);
  }
  /* Hold the hearth, "say" a sentence, tap to finish, and wait for the turn to be answered — then,
     unless told not to, for its reply to reach the device, in whichever voice. */
  async function speak(sentence, { wait = 'line' } = {}) {
    const turns = HearthIntelligence.getStatus().turns;
    const lines = V().lines.length;
    const requests = S().requests.length;
    const reportedBefore = (hearthLastVoiceReport() || {}).at || 0;
    pointer('pointerdown');
    await sleep(450);
    pointer('pointerup');
    await until(() => V().listening, 4000);
    window.__voiceEmit('transcript', { text: sentence.split(' ').slice(0, 3).join(' '), isFinal: false });
    V().heard = sentence;
    pointer('pointerdown');
    pointer('pointerup');
    await until(() => HearthIntelligence.getStatus().turns > turns && !HearthIntelligence.getStatus().busy, 15000);
    if (wait === 'request') {
      await until(() => S().requests.length > requests, 8000);
      return { shown: shown(), request: S().requests[S().requests.length - 1] || null };
    }
    /* A turn whose voice is expected not to come: wait for the voice's own report, not a line. */
    if (wait === 'report') {
      await until(() => ((hearthLastVoiceReport() || {}).at || 0) > reportedBefore, 15000);
      return { shown: shown(), report: hearthLastVoiceReport(), request: S().requests.length > requests ? S().requests[S().requests.length - 1] : null, lines: V().lines.slice(lines) };
    }
    const line = await lineAfter(lines);
    const request = S().requests.length > requests ? S().requests[S().requests.length - 1] : null;
    return { shown: shown(), id: line ? line.id : null, voice: line ? line.voice : null, said: line ? (line.voice === 'natural' ? (request && request.body.input) : line.text) : '', request };
  }
  /* The hearth touched and released without a word: listening begins and ends with nothing sent. */
  async function listenAndLetGo() {
    await sleep(450);
    pointer('pointerup');
    const began = await until(() => V().listening, 4000);
    V().heard = '';
    pointer('pointerdown');
    pointer('pointerup');
    await until(() => !V().listening, 4000);
    return began;
  }

  try {
    const readyNow = await until(() => window.HearthIntelligence && window.HearthIdentity && window.HearthNaturalVoice && window.HearthOpenAISpeech && window.HearthCalendarStack && window.HearthLifeContext);
    check('the app installed its Hearth modules, the natural voice among them, in the WKWebView', readyNow);
    result.data.platform = { native: !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()), wrapped: V().wrapped };
    result.data.platform.nativeSpeak = typeof window.__voiceReal.speak;
    check('the HearthSpeech plugin is present, everything that makes a sound is the real one, and it has no synthesizer', V().wrapped && typeof window.__voiceReal.playAudio === 'function' && typeof window.__voiceReal.outputAvailability === 'function' && typeof window.__voiceReal.speak !== 'function', result.data.platform);
    const indexed = await until(() => HearthIdentity.appleContacts.describe().indexed >= 4, 25000);
    check('the index was built from CNContactStore at launch', indexed, HearthIdentity.appleContacts.describe());
    await openConversation();
    result.data.setup = HearthAgentInspector.setup();
    check('the development panel says the interpreter and the natural voice are set up, and never shows the code', result.data.setup.thinking.interpreter === 'openai-responses' && result.data.setup.thinking.accessCode === 'set' && result.data.setup.voice.natural === 'ready' && !setupPanel().includes(${JSON.stringify(ACCESS)}), result.data.setup);

    if (plan.step === 'natural') {
      /* A */
      const a = await speak('I met Daniel Park tonight.');
      const aDone = await finished(a.id);
      result.data.a = { ...a, events: eventsFor(a.id), timeline: timeline(a.id), daniel: person('Daniel Park'), panel: setupPanel() };
      check('A: Daniel Park from Contacts, with the meeting', result.data.a.daniel.count === 1 && !!result.data.a.daniel.contactId && result.data.a.daniel.met.length === 1, result.data.a.daniel);
      check('A: the natural voice was asked for exactly the reply shown, through the proxy route, with the access code', a.voice === 'natural' && a.said === a.shown && a.request && a.request.body.model === 'gpt-4o-mini-tts' && a.request.body.voice === 'cedar' && a.request.body.response_format === 'mp3' && /^Speak naturally and warmly/.test(a.request.body.instructions) && a.request.access === ${JSON.stringify(ACCESS)}, result.data.a);
      check('A: AVAudioPlayer played the audio to the end — started, then finished', aDone && eventsFor(a.id).join() === 'started,finished', result.data.a.timeline);
      check('A: the development panel says the natural voice said it', /Last reply said aloud: natural voice \\(cedar\\)/.test(result.data.a.panel), result.data.a.panel);
      result.data.thinkingRequests = (window.__turns || []).map(body => ({ model: body.model, store: body.store, include: body.include, maxOutput: body.max_output_tokens, reasoningReplayed: (body.input || []).filter(item => item.type === 'reasoning').length }));
      check('A: every thinking request was the production one — gpt-5.6-terra, store: false, reasoning asked back encrypted', result.data.thinkingRequests.length >= 4 && result.data.thinkingRequests.every(r => r.model === 'gpt-5.6-terra' && r.store === false && Array.isArray(r.include) && r.include[0] === 'reasoning.encrypted_content' && r.maxOutput === 8000), result.data.thinkingRequests);
      await mark('a');

      /* B */
      const b1 = await speak('I met Alex tonight.');
      const b1Done = await finished(b1.id);
      result.data.b1 = { ...b1, events: eventsFor(b1.id), alex: person('Alex Chen') };
      check('B: nobody was chosen, and the question was voiced to the end, as shown', result.data.b1.alex.count === 0 && /Which one\\?$/.test(b1.shown) && b1.voice === 'natural' && b1.said === b1.shown && b1Done && eventsFor(b1.id).join() === 'started,finished', result.data.b1);
      const b2 = await speak('The one at Fathom.');
      const b2Done = await finished(b2.id);
      result.data.b2 = { ...b2, events: eventsFor(b2.id), alex: person('Alex Chen') };
      check('B: "the one at Fathom" finished the held request, and the answer was voiced to the end', result.data.b2.alex.count === 1 && result.data.b2.alex.met.length === 1 && b2.voice === 'natural' && b2.said === b2.shown && b2Done && eventsFor(b2.id).join() === 'started,finished', result.data.b2);

      /* Brian */
      const br = await speak("I met Brian tonight. He's an iOS engineer.");
      const brDone = await finished(br.id);
      result.data.brian = { ...br, events: eventsFor(br.id), brian: person('Brian Lee') };
      check('Brian: the meeting and what he does, on Brian Lee, and the reply voiced to the end as shown', result.data.brian.brian.count === 1 && result.data.brian.brian.met.length === 1 && result.data.brian.brian.notes.some(t => /iOS engineer/i.test(t)) && br.voice === 'natural' && br.said === br.shown && brDone, result.data.brian);

      /* C: the voice still on its way when the hearth is touched */
      S().mode = 'hold';
      const linesBeforeC = V().lines.length;
      const c = await speak('What should I remember about tonight?', { wait: 'request' });
      await sleep(300);
      pointer('pointerdown');
      const abandoned = await until(() => c.request && S().aborted.includes(c.request.seq), 3000);
      const listened = await listenAndLetGo();
      S().release();
      S().mode = 'ok';
      await sleep(2500);
      result.data.c = { request: c.request && c.request.seq, aborted: S().aborted.slice(), lines: V().lines.slice(linesBeforeC), report: hearthLastVoiceReport() };
      check('C: touching the hearth abandoned the voice on its way; it never played, nothing fell back, and listening began', abandoned && listened && result.data.c.lines.length === 0 && result.data.c.report && result.data.c.report.reason === 'cancelled', result.data.c);

      /* C2: the voice playing when the hearth is touched */
      S().seconds = 8;
      const c2 = await speak('Tell me again, slowly.');
      await sleep(1200);
      const pressedAt = Date.now();
      pointer('pointerdown');
      const cut = await until(() => eventsFor(c2.id).includes('cancelled'), 3000);
      const cutAfter = (V().events.find(e => e.id === c2.id && e.state === 'cancelled') || {}).at - pressedAt;
      await listenAndLetGo();
      S().seconds = 1.5;
      result.data.c2 = { voice: c2.voice, events: eventsFor(c2.id), timeline: timeline(c2.id), cutAfterMs: cutAfter };
      check('C2: the player reports the natural voice cut off within a moment of the hearth being touched', c2.voice === 'natural' && cut && !eventsFor(c2.id).includes('finished') && cutAfter < 1000, result.data.c2);
      await mark('c2');

      /* D: the interpreter unreachable */
      const before = canonical();
      const requestsBeforeD = S().requests.length;
      window.__modelDown = true;
      const d = await speak('I met Jamie tonight.', { wait: 'report' });
      window.__modelDown = false;
      result.data.d = { ...d, notice: el('conversationNotice').textContent, field: el('conversationInput').value, speechRequests: S().requests.length - requestsBeforeD, unchanged: canonical() === before, panel: setupPanel() };
      check('D: nothing Hearth holds changed', result.data.d.unchanged, result.data.d);
      check('D: the notice is on the screen, and nothing was said — no voice asked of the unreachable service, and not the phone’s own', /Nothing was saved\\. Your words are still in the box, so you can send them again\\.$/.test(result.data.d.notice) && result.data.d.speechRequests === 0 && d.lines.length === 0 && d.report && d.report.voice === 'none' && d.report.reason === 'service_just_unreachable' && V().appleVoice.length === 0, result.data.d);
      check('D: the sentence is back in the field, and the panel names the failure', result.data.d.field === 'I met Jamie tonight.' && /Last turn: model_unavailable \\(HTTP 503/.test(result.data.d.panel), result.data.d);
      el('conversationInput').value = '';

      /* E: the speech provider failing */
      S().mode = 'fail';
      const e = await speak('I met Daniel Park tonight at the bookstore.', { wait: 'report' });
      S().mode = 'ok';
      result.data.e = { ...e, daniel: person('Daniel Park'), panel: setupPanel(), hint: el('conversationSpeechHint').textContent };
      check('E: the reply stayed and the meeting was kept, and nothing read it — never the phone’s own voice', !!e.shown && result.data.e.daniel.met.length === 2 && e.lines.length === 0 && e.report && e.report.voice === 'none' && V().appleVoice.length === 0, result.data.e);
      check('E: the panel says why nothing was said, and the sheet says quietly that the voice did not come through', /Last reply said aloud: nothing — the speech service couldn’t be reached/.test(result.data.e.panel) && result.data.e.hint === 'Hearth’s voice didn’t come through this time. The reply is above.', result.data.e);

      /* Closing while the voice is on its way */
      S().mode = 'hold';
      const linesBeforeClose = V().lines.length;
      const f = await speak('And one more thing.', { wait: 'request' });
      await sleep(300);
      closeHearthConversation();
      const closedAbandoned = await until(() => f.request && S().aborted.includes(f.request.seq), 3000);
      S().release();
      S().mode = 'ok';
      await sleep(2000);
      result.data.close = { aborted: closedAbandoned, lines: V().lines.slice(linesBeforeClose) };
      check('Close: closing the sheet abandoned the voice on its way; it never played', closedAbandoned && result.data.close.lines.length === 0, result.data.close);

      result.data.urls = [...new Set(V().urls)];
      check('Nothing tried to reach OpenAI, and every request went to the test address', V().blocked.length === 0 && V().urls.every(url => url.startsWith('https://hearth.test/')), { blocked: V().blocked, urls: result.data.urls });
      result.data.refused = V().results.filter(r => r.status !== 'speaking');
      check('No line the app meant to play was refused by the device', result.data.refused.length === 0, result.data.refused);
      check('Across the whole conversation, nothing reached for the phone’s own voice', V().appleVoice.length === 0 && !V().calls.includes('speak'), V().appleVoice);
      await save();
      return;
    }

    if (plan.step === 'away') {
      S().seconds = 20;
      const g = await speak('What should I remember about tonight?');
      await sleep(600);
      result.data.away = { id: g.id, voice: g.voice };
      await mark('speaking');
      const left = await until(() => document.visibilityState === 'hidden' || eventsFor(g.id).includes('cancelled'), 30000);
      await until(() => document.visibilityState === 'visible', 60000);
      await sleep(2500);
      result.data.away.events = eventsFor(g.id);
      result.data.away.timeline = timeline(g.id);
      result.data.away.startedAfterReturn = V().events.filter(e => e.at > Date.now() - 2000 && e.state === 'started').length;
      check('Away: the natural voice was cut off when the app left, and was not finished or resumed on return', g.voice === 'natural' && left && eventsFor(g.id).includes('cancelled') && !eventsFor(g.id).includes('finished') && result.data.away.startedAfterReturn === 0, result.data.away);
      check('Away: nothing tried to reach OpenAI', V().blocked.length === 0, V().blocked);
    }
  } catch (error) {
    result.error = String((error && error.stack) || error);
  }
  await save();
})();
`;

/* ── The run ──────────────────────────────────────────────────────────────────────── */
function ensureDevice() {
  const listed = JSON.parse(simctl('list', 'devices', '--json'));
  const existing = Object.values(listed.devices).flat().find(device => device.name === DEVICE_NAME && device.isAvailable);
  const runtime = JSON.parse(simctl('list', 'runtimes', '--json')).runtimes.filter(entry => entry.isAvailable && entry.platform === 'iOS').pop();
  if (!runtime) throw new Error('No iOS simulator runtime is installed.');
  let udid = existing?.udid;
  if (udid) {
    if (existing.state !== 'Shutdown') simctl('shutdown', udid);
    simctl('erase', udid);
  } else {
    udid = simctl('create', DEVICE_NAME, DEVICE_TYPE, runtime.identifier).trim();
  }
  simctl('boot', udid);
  run('xcrun', ['simctl', 'bootstatus', udid, '-b'], { quiet: true });
  return { udid };
}

/* `CI=1`: the Capacitor CLI then never asks about, or sends, usage statistics. */
function buildWeb(withHarness) {
  run('node', ['scripts/prepare-web.mjs'], { quiet: true });
  if (withHarness) {
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-natural-boot.js'), BOOT);
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-natural-validation.js'), HARNESS);
    const indexPath = path.join(ROOT, 'www', 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8')
      .replace('<script src="capacitor.js"></script>', '<script src="capacitor.js"></script>\n<script src="hearth-natural-boot.js"></script>')
      .replace('</body>', '<script src="hearth-natural-validation.js"></script>\n</body>');
    if (!html.includes('hearth-natural-boot.js') || !html.includes('hearth-natural-validation.js"')) throw new Error('Could not place the validation harness in www/index.html');
    fs.writeFileSync(indexPath, html);
  }
  run('npx', ['cap', 'copy', 'ios'], { quiet: true, env: { CI: '1' } });
}

function buildApp(udid) {
  run('xcodebuild', [
    '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug',
    '-destination', `id=${udid}`, '-derivedDataPath', DERIVED, 'build'
  ], { quiet: true });
  const app = path.join(DERIVED, 'Build', 'Products', 'Debug-iphonesimulator', 'App.app');
  if (!fs.existsSync(app)) throw new Error(`No app was built at ${app}`);
  return app;
}

const documentsOf = udid => {
  const documents = path.join(simctl('get_app_container', udid, BUNDLE_ID, 'data').trim(), 'Documents');
  fs.mkdirSync(documents, { recursive: true });
  return documents;
};
async function waitForFile(file, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until && !fs.existsSync(file)) await sleep(400);
  return fs.existsSync(file);
}

async function step(udid, name, { waitMs = 240000, during = null } = {}) {
  run('xcrun', ['simctl', 'terminate', udid, BUNDLE_ID], { quiet: true, allowFail: true });
  const documents = documentsOf(udid);
  for (const file of fs.readdirSync(documents)) if (file.startsWith('hearth-natural-result-') || file.startsWith('hearth-natural-mark-')) fs.rmSync(path.join(documents, file), { force: true });
  const resultFile = path.join(documents, `hearth-natural-result-${name}.json`);
  fs.writeFileSync(path.join(documents, 'hearth-natural-plan.json'), JSON.stringify({ step: name }));
  simctl('launch', udid, BUNDLE_ID);
  if (during) await during(documents);
  if (!await waitForFile(resultFile, waitMs)) return { step: name, checks: [{ name: `${name}: the harness reported back`, passed: false, evidence: 'no result file' }] };
  return JSON.parse(fs.readFileSync(resultFile, 'utf8'));
}

const report = { environment: null, steps: [], screenshots: [], passed: false };
let udid = null;
try {
  fs.mkdirSync(OUT, { recursive: true });
  log('Preparing a dedicated simulator');
  ({ udid } = ensureDevice());
  const version = run('xcodebuild', ['-version'], { quiet: true }).split('\n')[0];
  report.environment = { simulator: DEVICE_NAME, udid, runtime: simctl('list', 'runtimes').split('\n').find(line => line.startsWith('iOS'))?.trim(), xcode: version };

  log('Adding the address book as vCards');
  const vcf = path.join(OUT, 'hearth-natural-contacts.vcf');
  fs.writeFileSync(vcf, ADDRESS_BOOK);
  for (let attempt = 1; ; attempt += 1) {
    try { simctl('addmedia', udid, vcf); break; }
    catch (error) { if (attempt >= 5) throw error; await sleep(4000); }
  }

  log('Building the web layer with the validation harness, and the app');
  buildWeb(true);
  const app = buildApp(udid);
  simctl('install', udid, app);
  simctl('privacy', udid, 'grant', 'contacts', BUNDLE_ID);
  simctl('privacy', udid, 'grant', 'microphone', BUNDLE_ID);

  log('Step: the spoken conversation, answered in the natural voice (silent audio) or not at all');
  report.steps.push(await step(udid, 'natural', {
    waitMs: 480000,
    async during(documents) {
      for (const [mark, shot] of [['a', 'a-natural.png'], ['c2', 'c2-cut-off.png']]) {
        if (await waitForFile(path.join(documents, `hearth-natural-mark-${mark}.json`), 240000)) {
          await sleep(300);
          simctl('io', udid, 'screenshot', path.join(OUT, shot));
          report.screenshots.push(shot);
        }
      }
    }
  }));

  log('Step: the app sent away mid-reply');
  report.steps.push(await step(udid, 'away', {
    waitMs: 120000,
    async during(documents) {
      if (!await waitForFile(path.join(documents, 'hearth-natural-mark-speaking.json'), 90000)) return;
      simctl('launch', udid, 'com.apple.Preferences');
      await sleep(3000);
      simctl('launch', udid, BUNDLE_ID);
    }
  }));
} catch (error) {
  report.error = String(error.stack || error);
} finally {
  if (udid) run('xcrun', ['simctl', 'terminate', udid, BUNDLE_ID], { quiet: true, allowFail: true });
  try { buildWeb(false); log('Rebuilt www/ and the app’s public/ without the harness'); }
  catch (error) { report.restoreError = String(error.message || error); }
}

const checks = report.steps.flatMap(entry => (entry.checks || []).map(item => ({ step: entry.step, ...item })));
report.passed = !report.error && checks.length > 0 && checks.every(item => item.passed) && report.steps.every(entry => !entry.error);
report.summary = { checks: checks.length, passed: checks.filter(item => item.passed).length, failed: checks.filter(item => !item.passed).map(item => `${item.step}: ${item.name}`) };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
if (!report.passed) process.exitCode = 1;
