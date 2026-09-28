/* Hearth answering aloud, validated in the iOS simulator — Apple's synthesizer, not a stand-in.

   The Node suite (tests/spoken-replies.mjs) and the Chrome dogfood (tests/browser-voice.mjs) prove
   every step between a spoken sentence and what is said back, against a stand-in for the
   HearthSpeech plugin. They cannot prove that the Swift plugin, AVSpeechSynthesizer and the audio
   session behave the way that stand-in assumes. This does: it builds the app, installs it on a
   dedicated simulator holding a real address book, and runs the spoken conversation inside the
   app's WKWebView with the real plugin speaking — reading back the synthesizer's own delegate
   events (started, finished, cancelled) as evidence that a line was actually said, cut off, or
   never begun.

     A        "I met Daniel Park tonight."                   kept, and said to the end (a full name
              here: the simulator's own sample contacts hold a Daniel Higgins Jr.)
     B        "I met Alex tonight." → "The one at Fathom."   the question said, then the answer
     C        "I met Brian at the tech meetup. He is an iOS engineer."
     D        the hearth pressed mid-reply: the synthesizer reports the line cancelled at once, and
              the next reply is said normally afterwards; and the plugin's own startListening
              silences a reply with nothing in JavaScript stopping it first
     E        a meeting that cannot be saved: "Not saved" is what the synthesizer says
     close    closing the sheet mid-reply cancels the line
     away     sending the app to the background mid-reply cancels it; nothing resumes on return
     typed    a typed turn reaches the synthesizer not at all

   What is not real, said plainly. The model is the script in tests/support/contact-dogfood.mjs.
   And the recognizer: a simulator cannot be spoken to, and iOS offers no way to grant speech
   recognition to it from outside, so the words the user "says" are handed to the page at the
   plugin's own `transcript` boundary. The native `startListening` is still called each time — it
   is where the plugin silences Hearth before the microphone opens — and what it answered is
   recorded. Everything after the words arrive is the app.

   How the pieces talk, as in tests/tools/ios-contacts-validation.mjs: for the run only, a boot
   script and a harness are added to the built `www/index.html`; the harness reads which step to run
   from a plan file in the app's Documents folder and writes what it saw back beside it. `www/` and
   the app's `public/` are rebuilt without them before this exits, however it exits.

   Run from the repository root:  node tests/tools/ios-voice-validation.mjs
   Needs Xcode with an iOS simulator runtime. Creates (and on later runs, erases) a simulator of its
   own named "Hearth Voice Validation"; the user's other simulators are never touched. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPTED_MODEL } from '../support/contact-dogfood.mjs';

/* Retired, 2026-09-28. Everything described above is Apple's synthesizer answering Hearth, and
   there is none left to validate: HearthSpeechPlugin has no `speak`, and Hearth's replies are said
   in its natural voice or not at all — the owner's rule, recorded in docs/DECISIONS.md. The player
   and the audio session are validated by tests/tools/ios-natural-voice-validation.mjs. The file is
   kept only until the owner decides whether to delete it; it is not to be revived by giving the
   plugin a synthesizer back. */
console.error('ios-voice-validation is retired: HearthSpeechPlugin has no synthesizer. Run tests/tools/ios-natural-voice-validation.mjs instead.');
process.exit(2);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUNDLE_ID = 'com.hearth.relationships';
const DEVICE_NAME = 'Hearth Voice Validation';
const DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro';
// Outside the repository, for the reason given in ios-contacts-validation.mjs.
const DERIVED = process.env.HEARTH_IOS_DERIVED || path.join(os.tmpdir(), 'hearth-ios-voice-validation');
const OUT = process.env.HEARTH_IOS_OUT || path.join(ROOT, 'build', 'ios-voice-validation');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const run = (command, args, { quiet = false, allowFail = false } = {}) => {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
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
   A returning user who has agreed to write to Hearth, and the HearthSpeech plugin wrapped so the
   recognizer half is scripted and the synthesizer half is the real one. Every call and every
   synthesizer event is kept in `window.__voice` for the harness to read. */
const BOOT = `(() => {
  if (!localStorage.getItem('hearth_has_onboarded')) {
    localStorage.setItem('hearth_has_onboarded', 'true');
    localStorage.setItem('hearth_onboarding_v2', JSON.stringify({ version: 2, completed: true, completedAt: Date.now() }));
    localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: Date.now() }));
    localStorage.setItem('hearth_calendar_context', 'off');
  }
  localStorage.setItem('hearth_intelligence_endpoint_v1', 'https://hearth.test/intelligence');
  localStorage.setItem('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v2', grantedAt: Date.now() }));

  /* Hearth asks iOS about notifications at launch. On a fresh simulator that alert sits over the
     app, iOS counts the app as inactive, and the plugin — rightly — neither listens nor speaks.
     Answered here, for the run only, so the conversation is what is being tested. */
  const notifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
  if (notifications) {
    notifications.checkPermissions = async () => ({ display: 'denied' });
    notifications.requestPermissions = async () => ({ display: 'denied' });
  }

  const real = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.HearthSpeech;
  const ledger = window.__voice = { wrapped: !!real, calls: [], lines: [], events: [], results: [], nativeStarts: [], heard: '', listening: false };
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
      /* The real call, for what it does first: silence Hearth before the microphone opens. What it
         answered afterwards — in a simulator, that speech recognition was never granted — is kept. */
      try { await real.startListening(options); ledger.nativeStarts.push('listening'); await real.cancelListening(); }
      catch (error) { ledger.nativeStarts.push(String((error && (error.code || error.message)) || error)); }
      return { status: 'listening' };
    },
    async stopListening() { ledger.calls.push('stopListening'); ledger.listening = false; return { text: ledger.heard }; },
    async cancelListening() { ledger.calls.push('cancelListening'); ledger.listening = false; },
    speak(options) {
      ledger.calls.push('speak:' + options.text);
      ledger.lines.push({ id: options.id, text: options.text });
      const answered = real.speak(options);
      answered.then(result => ledger.results.push(result), error => ledger.results.push({ status: 'error', reason: String(error && error.message || error) }));
      return answered;
    },
    stopSpeaking() { ledger.calls.push('stopSpeaking'); return real.stopSpeaking(); }
  };
  window.__voiceReal = real;
})();`;

/* ── The harness, appended to the built page only ──────────────────────────────────── */
const HARNESS = `
${SCRIPTED_MODEL}
/* The next reply, made long enough to be interrupted: a plain answer in the Responses API's own
   shape, in place of the script's, for one request. */
(() => {
  const scripted = window.fetch;
  window.fetch = async (url, options) => {
    if (!String(url).startsWith('https://hearth.test/') || !window.__longReply) return scripted(url, options);
    const text = window.__longReply;
    window.__longReply = null;
    return { ok: true, status: 200, json: async () => ({ id: 'resp_long', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }], usage: { input_tokens: 10, output_tokens: 40, total_tokens: 50 } }) };
  };
})();
const LONG_REPLY = 'Daniel Park is in My Folks now, and I kept that you met tonight. When you see him next, you might ask how the launch at Fathom went, since that was on his mind. There is nothing you need to do about any of it today. I will keep hold of it, and you can tell me more whenever you like.';
(async function hearthVoiceValidation() {
  const FS = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const readJson = async file => { try { return JSON.parse((await FS().readFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8' })).data); } catch (e) { return null; } };
  const writeJson = (file, value) => FS().writeFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8', data: JSON.stringify(value, null, 1) });
  const until = async (what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (what()) return true; } catch (e) {} await sleep(100); } return false; };
  const plan = await readJson('hearth-voice-plan.json');
  if (!plan) return;
  const result = { step: plan.step, startedAt: new Date().toISOString(), checks: [], data: {} };
  const check = (name, passed, evidence) => result.checks.push({ name, passed: !!passed, evidence: evidence === undefined ? null : evidence });
  const save = () => writeJson('hearth-voice-result-' + plan.step + '.json', { ...result, finishedAt: new Date().toISOString() });
  const mark = name => writeJson('hearth-voice-mark-' + name + '.json', { at: Date.now() });

  const V = () => window.__voice;
  const el = id => document.getElementById(id);
  const spark = () => el('conversationSpark');
  const pointer = type => spark().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', button: 0, isPrimary: true }));
  const lines = () => V().lines.length;
  const eventsFor = id => V().events.filter(e => e.id === id).map(e => e.state);
  /* How a line went, in milliseconds from its start: a twenty-second reply that ends at +1,600 was
     cut off, whatever iOS called it. */
  const timeline = id => { const events = V().events.filter(e => e.id === id); const t0 = events.length ? events[0].at : 0; return events.map(e => e.state + '@' + (e.at - t0)); };
  /* The line handed to the synthesizer after the first "count" lines — by the id the app gave it,
     never by whichever line happened to start last. */
  const lineAfter = async count => {
    await until(() => lines() > count, 15000);
    const line = V().lines[count] || null;
    if (line) await until(() => eventsFor(line.id).length > 0, 8000);
    return line;
  };
  const shown = () => {
    const assistant = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')].pop();
    const receipt = assistant && assistant.nextElementSibling && assistant.nextElementSibling.classList.contains('conv-receipt') ? assistant.nextElementSibling : null;
    const unfinished = receipt ? [...receipt.querySelectorAll('li.conv-receipt-not_saved, li.conv-receipt-waiting')].map(li => li.textContent.trim()) : [];
    return [assistant ? assistant.textContent.replace(/\\s+/g, ' ').trim().replace(/^Hearth\\s*/, '') : '', ...unfinished].join(' ');
  };
  const person = name => { const p = PEOPLE.find(x => x.name === name && !x.archived); return p ? { count: PEOPLE.filter(x => x.name === name && !x.archived).length, contactId: p.contactId || null, met: HearthCalendarStack.occurrences.interactions(String(p.id)).map(o => o.title), notes: HearthLifeContext.forPerson(String(p.id)).map(n => n.text) } : { count: 0 }; };

  async function openConversation() {
    if (!el('conversationSheet').classList.contains('show')) { openHearthSettings(); el('conversationOpenRow').click(); }
    await sleep(400);
  }
  /* Hold the hearth, "say" a sentence, tap to finish, and wait for the reply to reach the synthesizer. */
  async function speak(sentence) {
    const turns = HearthIntelligence.getStatus().turns;
    const before = lines();
    pointer('pointerdown');
    await sleep(450);
    pointer('pointerup');
    await until(() => V().listening, 4000);
    window.__voiceEmit('transcript', { text: sentence.split(' ').slice(0, 3).join(' '), isFinal: false });
    V().heard = sentence;
    pointer('pointerdown');
    pointer('pointerup');
    await until(() => HearthIntelligence.getStatus().turns > turns && !HearthIntelligence.getStatus().busy, 15000);
    const line = await lineAfter(before);
    return { shown: shown(), said: line ? line.text : '', id: line ? line.id : null };
  }
  const finished = async id => until(() => eventsFor(id).some(state => state === 'finished' || state === 'cancelled'), 60000);

  try {
    const readyNow = await until(() => window.HearthIntelligence && window.HearthIdentity && window.HearthSpokenReplies && window.HearthCalendarStack && window.HearthLifeContext);
    check('the app installed its Hearth modules in the WKWebView', readyNow);
    result.data.platform = { native: !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()), wrapped: V().wrapped };
    check('the HearthSpeech plugin is present in the app, and its synthesizer half is the real one', V().wrapped, result.data.platform);
    result.data.permissions = await window.__voiceReal.permissionStatus();
    const indexed = await until(() => HearthIdentity.appleContacts.describe().indexed >= 4, 25000);
    check('the index was built from CNContactStore at launch', indexed, HearthIdentity.appleContacts.describe());

    await openConversation();
    const drawn = { hidden: spark().hidden, width: spark().getBoundingClientRect().width, flame: !!spark().querySelector('svg'), label: spark().getAttribute('aria-label') };
    check('the hearth is drawn beside the field in the app', !drawn.hidden && drawn.width > 40 && drawn.flame && drawn.label === 'Speak to Hearth', drawn);

    if (plan.step === 'conversation') {
      /* A. "Daniel Park", not "Daniel": this simulator's own sample contacts include a Daniel
         Higgins Jr., so the first name alone is genuinely two people here, and Hearth asks. The
         one-Daniel sentence itself runs in tests/spoken-replies.mjs and tests/browser-voice.mjs. */
      const a = await speak('I met Daniel Park tonight.');
      const aDone = await finished(a.id);
      result.data.a = { ...a, events: eventsFor(a.id), timeline: timeline(a.id), daniel: person('Daniel Park') };
      check('A: Daniel Park from Contacts, with the meeting', result.data.a.daniel.count === 1 && !!result.data.a.daniel.contactId && result.data.a.daniel.met.length === 1, result.data.a.daniel);
      check('A: the synthesizer was given exactly the reply shown, and said it to the end', a.said === a.shown && aDone && eventsFor(a.id).join() === 'started,finished', result.data.a);
      await mark('a');

      /* Typed */
      const typedBefore = lines();
      const typedTurns = HearthIntelligence.getStatus().turns;
      el('conversationInput').value = 'Thanks for keeping all this.';
      el('conversationSend').click();
      await until(() => HearthIntelligence.getStatus().turns > typedTurns && !HearthIntelligence.getStatus().busy, 15000);
      await sleep(600);
      check('Typed: a typed turn never reached the synthesizer', lines() === typedBefore, V().calls.slice(-4));

      /* B */
      const b1 = await speak('I met Alex tonight.');
      const b1Done = await finished(b1.id);
      result.data.b1 = { ...b1, events: eventsFor(b1.id), alex: person('Alex Chen') };
      check('B: nobody was chosen, and the question was said to the end, as shown', result.data.b1.alex.count === 0 && /Which one\\?$/.test(b1.shown) && b1.said === b1.shown && b1Done && eventsFor(b1.id).join() === 'started,finished', result.data.b1);
      const b2 = await speak('The one at Fathom.');
      const b2Done = await finished(b2.id);
      result.data.b2 = { ...b2, events: eventsFor(b2.id), alex: person('Alex Chen') };
      check('B: "the one at Fathom" finished the held request, and the answer was said to the end', result.data.b2.alex.count === 1 && result.data.b2.alex.met.length === 1 && b2.said === b2.shown && b2Done && eventsFor(b2.id).join() === 'started,finished', result.data.b2);

      /* C */
      const c = await speak('I met Brian at the tech meetup. He is an iOS engineer.');
      const cDone = await finished(c.id);
      result.data.c = { ...c, events: eventsFor(c.id), brian: person('Brian Lee') };
      check('C: Brian Lee from Contacts, with the meeting and what he does, and the reply said to the end as shown', result.data.c.brian.count === 1 && result.data.c.brian.met.length === 1 && result.data.c.brian.notes.some(t => /iOS engineer/i.test(t)) && c.said === c.shown && cDone && eventsFor(c.id).join() === 'started,finished', result.data.c);

      /* D: the hearth touched while a long reply is being said */
      window.__longReply = LONG_REPLY;
      const d = await speak('What should I remember about tonight?');
      await sleep(1500);
      const pressedAt = Date.now();
      pointer('pointerdown');
      const cut = await until(() => eventsFor(d.id).includes('cancelled'), 3000);
      const cutAfter = (V().events.find(e => e.id === d.id && e.state === 'cancelled') || {}).at - pressedAt;
      result.data.d = { said: d.said, events: eventsFor(d.id), timeline: timeline(d.id), cutAfterMs: cutAfter };
      check('D: the synthesizer reports the long reply cut off within a moment of the hearth being touched', cut && !eventsFor(d.id).includes('finished') && cutAfter < 1000, result.data.d);
      await sleep(450);
      pointer('pointerup');
      await until(() => V().listening, 4000);
      result.data.d.nativeStart = V().nativeStarts.slice(-1)[0] || null;
      await mark('d-listening');
      await sleep(1200);   // the tool photographs the sheet listening
      V().heard = 'Thanks, that is all.';
      const dTurns = HearthIntelligence.getStatus().turns;
      const dLines = lines();
      pointer('pointerdown');
      pointer('pointerup');
      await until(() => HearthIntelligence.getStatus().turns > dTurns && !HearthIntelligence.getStatus().busy, 15000);
      const dNext = (await lineAfter(dLines))?.id || null;
      const dNextDone = await finished(dNext);
      result.data.d.next = { id: dNext, events: eventsFor(dNext) };
      check('D: after the microphone was reached for, the next reply is said normally to the end', dNext && dNext !== d.id && dNextDone && eventsFor(dNext).join() === 'started,finished', result.data.d);

      /* D, natively: the plugin's own guarantee, with nothing in JavaScript stopping the line first */
      window.__longReply = LONG_REPLY;
      const n = await speak('Tell me again, slowly.');
      await sleep(1200);
      let nativeAnswer = 'listening';
      try { await window.__voiceReal.startListening({ owner: 'validation' }); await window.__voiceReal.cancelListening(); }
      catch (error) { nativeAnswer = String((error && (error.code || error.message)) || error); }
      const nCut = await until(() => eventsFor(n.id).includes('cancelled'), 3000);
      result.data.dNative = { events: eventsFor(n.id), timeline: timeline(n.id), startListening: nativeAnswer };
      check('D (native): startListening itself silences the reply before the microphone could open', nCut && !eventsFor(n.id).includes('finished'), result.data.dNative);

      /* E */
      const realSet = window.hearthSafeSet;
      window.hearthSafeSet = (key, value) => key === 'hearth_occurrences_v1' ? false : realSet(key, value);
      const e = await speak('I met Daniel Park tonight at the bookstore.');
      window.hearthSafeSet = realSet;
      const eDone = await finished(e.id);
      result.data.e = { ...e, events: eventsFor(e.id), daniel: person('Daniel Park') };
      check('E: the meeting was not saved, and "Not saved" is what the synthesizer said, as shown, to the end', result.data.e.daniel.met.length === 1 && /Not saved/.test(e.said) && e.said === e.shown && eDone && eventsFor(e.id).join() === 'started,finished', result.data.e);

      /* Closing mid-reply */
      window.__longReply = LONG_REPLY;
      const f = await speak('And one more thing.');
      await sleep(1500);
      closeHearthConversation();
      const fCut = await until(() => eventsFor(f.id).includes('cancelled'), 3000);
      result.data.close = { events: eventsFor(f.id), timeline: timeline(f.id) };
      check('Close: closing the sheet mid-reply cut the line off', fCut && !eventsFor(f.id).includes('finished'), result.data.close);
      result.data.skipped = V().results.filter(r => r.status !== 'speaking');
      check('No line the app meant to say was refused by the device', result.data.skipped.length === 0, result.data.skipped);
      await save();
      return;
    }

    if (plan.step === 'away') {
      /* The app sent to the background mid-reply. The tool does the sending, once this says it is speaking. */
      window.__longReply = LONG_REPLY;
      const g = await speak('What should I remember about tonight?');
      await sleep(600);
      result.data.away = { id: g.id };
      await mark('speaking');
      const left = await until(() => document.visibilityState === 'hidden' || eventsFor(g.id).includes('cancelled'), 30000);
      await until(() => document.visibilityState === 'visible', 60000);
      await sleep(2500);
      result.data.away.events = eventsFor(g.id);
      result.data.away.timeline = timeline(g.id);
      result.data.away.speakingAfterReturn = HearthSpokenReplies && V().events.filter(e => e.at > Date.now() - 2000 && e.state === 'started').length;
      check('Away: the line was cut off when the app left, and was not finished or resumed on return', left && eventsFor(g.id).includes('cancelled') && !eventsFor(g.id).includes('finished'), result.data.away);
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
  return { udid, runtime: runtime.name };
}

function buildWeb(withHarness) {
  run('node', ['scripts/prepare-web.mjs'], { quiet: true });
  if (withHarness) {
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-voice-boot.js'), BOOT);
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-voice-validation.js'), HARNESS);
    const indexPath = path.join(ROOT, 'www', 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8')
      .replace('<script src="capacitor.js"></script>', '<script src="capacitor.js"></script>\n<script src="hearth-voice-boot.js"></script>')
      .replace('</body>', '<script src="hearth-voice-validation.js"></script>\n</body>');
    if (!html.includes('hearth-voice-boot.js') || !html.includes('hearth-voice-validation.js"')) throw new Error('Could not place the validation harness in www/index.html');
    fs.writeFileSync(indexPath, html);
  }
  run('npx', ['cap', 'copy', 'ios'], { quiet: true });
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
  for (const file of fs.readdirSync(documents)) if (file.startsWith('hearth-voice-result-') || file.startsWith('hearth-voice-mark-')) fs.rmSync(path.join(documents, file), { force: true });
  const resultFile = path.join(documents, `hearth-voice-result-${name}.json`);
  fs.writeFileSync(path.join(documents, 'hearth-voice-plan.json'), JSON.stringify({ step: name }));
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
  const vcf = path.join(OUT, 'hearth-voice-contacts.vcf');
  fs.writeFileSync(vcf, ADDRESS_BOOK);
  /* A freshly erased simulator can report itself booted before the service that takes media is
     up, and refuses with a launchd error. A few seconds later it takes it. */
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

  log('Step: the spoken conversation (the synthesizer is heard through this Mac’s output)');
  report.steps.push(await step(udid, 'conversation', {
    waitMs: 420000,
    async during(documents) {
      if (await waitForFile(path.join(documents, 'hearth-voice-mark-a.json'), 180000)) {
        await sleep(300);
        simctl('io', udid, 'screenshot', path.join(OUT, 'a-spoken.png'));
        report.screenshots.push('a-spoken.png');
      }
      if (await waitForFile(path.join(documents, 'hearth-voice-mark-d-listening.json'), 180000)) {
        await sleep(300);
        simctl('io', udid, 'screenshot', path.join(OUT, 'd-listening.png'));
        report.screenshots.push('d-listening.png');
      }
    }
  }));

  log('Step: the app sent away mid-reply');
  report.steps.push(await step(udid, 'away', {
    waitMs: 120000,
    async during(documents) {
      if (!await waitForFile(path.join(documents, 'hearth-voice-mark-speaking.json'), 90000)) return;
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
