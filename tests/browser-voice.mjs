/* Talking to Hearth, and hearing it answer — in the real app.

   The spoken-conversation scenarios, run against the real page: the real index.html, the
   conversation sheet reached the way a person reaches it (Settings → Write to Hearth), the hearth
   beside the field held and tapped with a real pointer, the real kernel, stores, identity stack,
   runtime and receipts, and the reply compared with what the sheet shows.

     A   "I met Daniel tonight."                     found in Contacts, kept, and said as shown
     B   "I met Alex tonight." → "The one at Fathom."  asked aloud, then finished aloud
     C   "I met Brian at the tech meetup. He is an iOS engineer."   kept and said
     D   reaching for the hearth while Hearth speaks  it stops at once; listening begins
     E   a meeting that cannot be saved              said as not saved, never as done
     and: a typed turn is not read; closing the sheet silences Hearth; a browser with no
     recognizer draws no hearth; nothing breaks around it.

   Three things are not real, and each is said plainly. The model is the script in
   tests/support/contact-dogfood.mjs. Contacts is the stand-in the contacts dogfood uses. And the
   HearthSpeech plugin — the on-device recognizer and Apple's synthesizer — is a stand-in in the
   plugin's own shapes that records what it is asked to say, because a desktop browser has neither.
   What this proves is every step around them. The native plugin itself runs in the iOS simulator
   under tests/tools/ios-voice-validation.mjs. */
import fs from 'node:fs';
import { acquireBrowserLock } from './support/browser-lock.mjs';
import { SCRIPTED_MODEL } from './support/contact-dogfood.mjs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_VOICE_SCREENSHOT || '/private/tmp/hearth-voice.png';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const releaseBrowserLock = await acquireBrowserLock('browser-voice');

let ownTab = null;
try {
  const made = await fetch(`${chromeEndpoint}/json/new?about:blank`, { method: 'PUT' }).then(r => r.ok ? r.json() : null);
  if (made && made.webSocketDebuggerUrl) ownTab = made;
} catch (e) { /* fall back to whatever page is open */ }
const tab = ownTab || (await fetch(`${chromeEndpoint}/json/list`).then(r => r.json())).find(c => c.type === 'page');
if (!tab) throw new Error('No Chrome debugging page is available.');

const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });

let nextID = 0;
const pending = new Map();
const runtimeEvents = [];
socket.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(message.error) : resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown' || message.method === 'Log.entryAdded') runtimeEvents.push(message);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextID;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(what, patience = 12000) {
  const until = Date.now() + patience;
  for (;;) {
    if (await evaluate(`!!(${what})`)) return true;
    if (Date.now() > until) throw new Error(`Never became true: ${what}`);
    await sleep(100);
  }
}
const shot = suffix => send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath.replace(/\.png$/, `-${suffix}.png`), Buffer.from(result.data, 'base64')))
  .catch(() => {});

const checks = [];
const scenarios = [];
let SCENARIO = 'Setup';
const scenario = name => { scenarios.push(name); SCENARIO = name; return name; };
const check = (name, passed, evidence) => checks.push({ scenario: SCENARIO, name, passed: Boolean(passed), evidence });

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });

/* ── Where the phone would be ───────────────────────────────────────────────────────
   Contacts, in the Contacts plugin's shapes; and HearthSpeech, in its own — `playAudio` plays
   Hearth's natural voice, replaces what is playing and refuses while the microphone is open, and
   starting to listen silences Hearth, exactly as the Swift does. The voice's "audio" here is its
   words (tests/support/contact-dogfood.mjs answers `/speech` with them), so `spoken` is exactly
   what Hearth said aloud. `speak` is a trap standing for the phone's own voice, which the real
   plugin no longer has: anything that reached for it would land in `appleVoice`. `window.__speech`
   is the ledger the checks read. A session flag leaves the speech plugin out, standing for a
   browser with no recognizer. */
const FAKE_PHONE = `(() => {
  const people = [
    { contactId: 'c-daniel', name: { display: 'Daniel Park', given: 'Daniel', family: 'Park' }, organization: { company: 'Fathom', jobTitle: '' }, phones: [{ type: 'mobile', number: '+1 555 0100' }], emails: [] },
    { contactId: 'c-alex-f', name: { display: 'Alex Chen', given: 'Alex', family: 'Chen' }, organization: { company: 'Fathom' }, phones: [{ type: 'mobile', number: '555-0102' }], emails: [] },
    { contactId: 'c-alex-a', name: { display: 'Alex Chen', given: 'Alex', family: 'Chen' }, organization: { company: 'Adobe' }, phones: [{ type: 'mobile', number: '555-0103' }], emails: [] },
    { contactId: 'c-brian', name: { display: 'Brian Lee', given: 'Brian', family: 'Lee' }, organization: { company: 'Adobe', jobTitle: 'iOS Engineer' }, phones: [{ type: 'mobile', number: '+1 801 555 0110' }], emails: [] }
  ];
  const project = (contact, projection = {}) => {
    const out = { contactId: contact.contactId };
    for (const key of Object.keys(projection)) if (projection[key] && contact[key] !== undefined) out[key] = JSON.parse(JSON.stringify(contact[key]));
    return out;
  };
  const Contacts = {
    async checkPermissions() { return { contacts: 'granted' }; },
    async requestPermissions() { return { contacts: 'granted' }; },
    async getContacts({ projection } = {}) { return { contacts: people.map(contact => project(contact, projection)) }; },
    async getContact({ contactId, projection } = {}) { const c = people.find(e => e.contactId === contactId); return { contact: c ? project(c, projection) : null }; }
  };

  const listeners = {};
  const ledger = window.__speech = { calls: [], spoken: [], appleVoice: [], active: null, listening: false, heard: '', spokeWhileListening: 0 };
  const wordsIn = audio => { try { const text = new TextDecoder().decode(Uint8Array.from(atob(audio), c => c.charCodeAt(0))); return text.startsWith('hearth-voice:') ? text.slice(13) : null; } catch (e) { return null; } };
  const emit = (name, data) => (listeners[name] || []).forEach(fn => fn(data));
  const silence = state => { const id = ledger.active; ledger.active = null; if (id) emit('speechOutput', { id, state: state || 'cancelled' }); };
  window.__speechEmit = emit;
  window.__speechFinish = () => silence('finished');
  const HearthSpeech = {
    addListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); return Promise.resolve({ remove: async () => {} }); },
    async permissionStatus() { ledger.calls.push('permissionStatus'); return { status: 'authorized', microphone: 'authorized', speechRecognition: 'authorized' }; },
    async requestPermissions() { ledger.calls.push('requestPermissions'); return { status: 'authorized' }; },
    async startListening() { ledger.calls.push('startListening'); silence(); ledger.listening = true; return { status: 'listening' }; },
    async stopListening() { ledger.calls.push('stopListening'); ledger.listening = false; return { text: ledger.heard }; },
    async cancelListening() { ledger.calls.push('cancelListening'); ledger.listening = false; },
    async outputAvailability() { ledger.calls.push('outputAvailability'); return ledger.listening ? { status: 'skipped', reason: 'listening' } : { status: 'available' }; },
    async playAudio({ audio, id }) {
      ledger.calls.push('playAudio');
      if (ledger.listening) { ledger.spokeWhileListening += 1; return { status: 'skipped', reason: 'listening', id }; }
      silence();
      const words = wordsIn(audio);
      if (words !== null) ledger.spoken.push(words);
      ledger.active = id;
      emit('speechOutput', { id, state: 'started' });
      return { status: 'speaking', id };
    },
    async speak({ text, id }) { ledger.calls.push('speak'); ledger.appleVoice.push(text); return { status: 'speaking', id }; },
    async stopSpeaking() { ledger.calls.push('stopSpeaking'); silence(); }
  };
  window.Capacitor = { Plugins: sessionStorage.getItem('__noSpeech') ? { Contacts } : { Contacts, HearthSpeech } };
})();`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_PHONE });
await send('Page.addScriptToEvaluateOnNewDocument', { source: SCRIPTED_MODEL });

/* A returning user, Contacts allowed, an address to think at, and their agreement. */
await send('Page.navigate', { url: appURL });
await sleep(900);
await evaluate(`(() => {
  localStorage.clear();
  sessionStorage.removeItem('__noSpeech');
  const person = (id, name, cat) => ({ id, name, cat, meta: 'Friends', intent: 'maintain', details: [], dates: [], createdAt: new Date().toISOString() });
  localStorage.setItem('fireside_people', JSON.stringify([person(1, 'Sarah Park', 'friends')]));
  localStorage.setItem('fireside_plans', '[]');
  localStorage.setItem('fireside_commitments', '[]');
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('hearth_onboarding_v2', JSON.stringify({ version: 2, completed: true, completedAt: Date.now() }));
  localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: Date.now() }));
  localStorage.setItem('hearth_calendar_context', 'off');
  localStorage.setItem('fireside_theme', 'night');
  localStorage.setItem('hearth_intelligence_endpoint_v1', 'https://hearth.test/intelligence');
  localStorage.setItem('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v2', grantedAt: Date.now() }));
  return true;
})()`);
await send('Page.navigate', { url: appURL });
await sleep(1000);
await waitFor('window.HearthIntelligence && window.HearthIdentity && window.HearthSpokenReplies');
await waitFor('HearthIdentity.appleContacts.describe().indexed === 4');

const openConversation = async () => {
  await evaluate(`(() => {
    if (!document.getElementById('conversationSheet').classList.contains('show')) {
      openHearthSettings();
      document.getElementById('conversationOpenRow').click();
    }
    return true;
  })()`);
  await sleep(400);
};
const closeConversation = async () => { await evaluate(`(() => { closeHearthConversation(); closeHearthSettings(); return true; })()`); await sleep(300); };

/* The hearth, pressed and released by a real pointer at its place on the screen. */
async function sparkPoint() {
  return evaluate(`(() => { const r = document.getElementById('conversationSpark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
}
const press = async point => send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
const release = async point => send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
async function hold() {
  const point = await sparkPoint();
  await press(point);
  await sleep(450);
  await release(point);
  await waitFor('window.__speech.listening', 4000);
}
async function tap() {
  const point = await sparkPoint();
  await press(point);
  await release(point);
}
const turnsNow = () => evaluate('HearthIntelligence.getStatus().turns');

/* What the sheet shows for the latest turn: the reply, and the not-saved and waiting lines beneath it. */
const shown = () => evaluate(`(() => {
  const lines = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')];
  const last = lines[lines.length - 1];
  const receipt = last && last.nextElementSibling && last.nextElementSibling.classList.contains('conv-receipt') ? last.nextElementSibling : null;
  const unfinished = receipt ? [...receipt.querySelectorAll('li.conv-receipt-not_saved, li.conv-receipt-waiting')].map(li => li.textContent.trim()) : [];
  return {
    // The line is labelled with the name the user gave their Hearth; the reply is what follows it.
    reply: last ? last.textContent.replace(/\\s+/g, ' ').trim().slice((last.querySelector('b')?.textContent || '').trim().length).trim() : '',
    label: last ? (last.querySelector('b')?.textContent || '').trim() : '',
    unfinished,
    notice: document.getElementById('conversationNotice').textContent
  };
})()`);
const ledger = () => evaluate('JSON.parse(JSON.stringify(window.__speech))');

/* Hold the hearth, speak, tap to finish, and wait for the answer. */
async function speak(sentence) {
  const before = await turnsNow();
  await hold();
  await evaluate(`(() => { window.__speechEmit('transcript', { text: ${JSON.stringify(sentence.split(' ').slice(0, 3).join(' '))}, isFinal: false }); window.__speech.heard = ${JSON.stringify(sentence)}; return true; })()`);
  const heardSoFar = await evaluate(`document.getElementById('conversationInput').value`);
  await tap();
  await waitFor(`HearthIntelligence.getStatus().turns > ${before} && !HearthIntelligence.getStatus().busy && document.getElementById('conversationSend').textContent !== 'Thinking…'`, 12000);
  await sleep(200);
  return { heardSoFar, shown: await shown(), ledger: await ledger() };
}
const person = name => evaluate(`(() => { const all = PEOPLE.filter(p => p.name === ${JSON.stringify(name)} && !p.archived); const p = all[0]; return p ? { count: all.length, id: String(p.id), contactId: p.contactId || null, met: HearthCalendarStack.occurrences.interactions(String(p.id)).map(o => o.title), notes: HearthLifeContext.forPerson(String(p.id)).map(n => n.text) } : { count: 0 }; })()`);
const said = (result, index = -1) => result.ledger.spoken.at(index) || '';
const asShown = result => [result.shown.reply, ...result.shown.unfinished].join(' ');

/* ── The hearth is there ────────────────────────────────────────────────────────── */
scenario('The hearth beside the field');
await openConversation();
const drawn = await evaluate(`(() => {
  const spark = document.getElementById('conversationSpark');
  const r = spark.getBoundingClientRect();
  const field = document.getElementById('conversationInput').getBoundingClientRect();
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { hidden: spark.hidden, visible: r.width > 40 && r.height > 40, flame: !!spark.querySelector('svg.spark-svg'), label: spark.getAttribute('aria-label'), onTop: at === spark || spark.contains(at), fieldWidth: Math.round(field.width), hint: document.getElementById('conversationSpeechHint').textContent, announced: document.getElementById('conversationSpeechStatus').textContent, dock: getComputedStyle(document.getElementById('hearthDock')).display, ownGradient: spark.querySelector('.spark-arch')?.getAttribute('stroke') === 'url(#sparkArchG-conversation)' && !!spark.querySelector('#sparkArchG-conversation'), idsOnce: document.querySelectorAll('#sparkArchG').length === 1, disc: getComputedStyle(spark).backgroundImage.startsWith('radial-gradient') };
})()`);
check('The hearth is drawn beside the field with the dock’s flame, reachable, named "Speak to Hearth", its line saying what it is for — and nothing announced',
  !drawn.hidden && drawn.visible && drawn.flame && drawn.onTop && drawn.label === 'Speak to Hearth' && drawn.fieldWidth > 200 && drawn.hint === 'Hold the hearth to speak, or type.' && drawn.announced === '', drawn);
check('One hearth on screen: the dock’s steps aside while this sheet shows its own', drawn.dock === 'none', drawn.dock);
check('Its flame is whole with the dock hidden — its own gradient, no id shared with the dock, on the dock’s dark disc', drawn.ownGradient && drawn.idsOnce && drawn.disc, drawn);
await shot('sheet');

/* ── A ──────────────────────────────────────────────────────────────────────────── */
scenario('A — "I met Daniel tonight."');
const a = await speak('I met Daniel tonight.');
const daniel = await person('Daniel Park');
check('A: what was heard appeared in the field while listening', a.heardSoFar === 'I met Daniel', a.heardSoFar);
check('A: Daniel Park was found in Contacts, brought in once, and the meeting kept on him', daniel.count === 1 && daniel.contactId === 'c-daniel' && daniel.met.length === 1, daniel);
check('A: the reply shown is the reply said, once, in Hearth’s natural voice, after the microphone closed',
  a.ledger.spoken.length === 1 && said(a) === asShown(a) && a.ledger.calls.lastIndexOf('playAudio') > a.ledger.calls.lastIndexOf('stopListening') && a.ledger.spokeWhileListening === 0 && a.ledger.appleVoice.length === 0,
  { said: a.ledger.spoken, shown: a.shown, calls: a.ledger.calls });
await shot('a');

/* ── A typed turn ───────────────────────────────────────────────────────────────── */
scenario('A typed turn');
const spokenBeforeTyping = (await ledger()).spoken.length;
const typedTurns = await turnsNow();
await evaluate(`(() => { document.getElementById('conversationInput').value = 'Thanks for keeping all this.'; document.getElementById('conversationSend').click(); return true; })()`);
await waitFor(`HearthIntelligence.getStatus().turns > ${typedTurns} && !HearthIntelligence.getStatus().busy`);
await sleep(200);
const typed = await ledger();
check('A typed turn is answered on screen and not read aloud — and it ended the spoken reply still playing',
  typed.spoken.length === spokenBeforeTyping && typed.active === null && typed.calls.includes('stopSpeaking'), { spoken: typed.spoken, active: typed.active });

/* ── B ──────────────────────────────────────────────────────────────────────────── */
scenario('B — two Alexes, asked and answered aloud');
const b1 = await speak('I met Alex tonight.');
const alexBefore = await person('Alex Chen');
check('B: nobody was chosen for the user', alexBefore.count === 0, alexBefore);
check('B: the clarifying question is shown and said, word for word', /Which one\?$/.test(b1.shown.reply) && said(b1) === asShown(b1), { said: said(b1), shown: b1.shown });
const b2 = await speak('The one at Fathom.');
const alex = await person('Alex Chen');
check('B: "the one at Fathom" brought in that Alex and kept the meeting from the first sentence',
  alex.count === 1 && alex.contactId === 'c-alex-f' && alex.met.length === 1, alex);
check('B: the finished request is said as shown', said(b2) === asShown(b2) && b2.ledger.spoken.length === b1.ledger.spoken.length + 1, { said: said(b2), shown: b2.shown });

/* ── C ──────────────────────────────────────────────────────────────────────────── */
scenario('C — "I met Brian at the tech meetup. He is an iOS engineer."');
const c = await speak('I met Brian at the tech meetup. He is an iOS engineer.');
const brian = await person('Brian Lee');
check('C: Brian Lee from Contacts, with the meeting and what he does', brian.count === 1 && brian.contactId === 'c-brian' && brian.met.includes('Met at tech meetup') && brian.notes.some(text => /iOS engineer/i.test(text)), brian);
check('C: said as shown', said(c) === asShown(c), { said: said(c), shown: c.shown });

/* ── D ──────────────────────────────────────────────────────────────────────────── */
scenario('D — reaching for the hearth while Hearth speaks');
const speakingNow = await ledger();
check('D: Hearth is mid-reply', !!speakingNow.active, speakingNow.active);
const point = await sparkPoint();
await press(point);
await sleep(60);
const touched = await ledger();
check('D: touching the hearth stopped Hearth at once, before the hold had decided anything',
  touched.active === null && touched.calls.length > speakingNow.calls.length && touched.calls.slice(speakingNow.calls.length).includes('stopSpeaking') && !touched.calls.slice(speakingNow.calls.length).includes('startListening'), touched.calls.slice(speakingNow.calls.length));
await sleep(420);
await release(point);
await waitFor('window.__speech.listening', 4000);
const listeningNow = await evaluate(`({ pressed: document.getElementById('conversationSpark').getAttribute('aria-pressed'), label: document.getElementById('conversationSpark').getAttribute('aria-label'), hint: document.getElementById('conversationSpeechHint').textContent, announced: document.getElementById('conversationSpeechStatus').textContent, readOnly: document.getElementById('conversationInput').readOnly })`);
check('D: listening began normally and shows it — pressed, the line says so, and nothing is announced through the speaker as the microphone opens',
  listeningNow.pressed === 'true' && listeningNow.label === 'Speak to Hearth' && listeningNow.hint === 'Listening — tap to finish' && listeningNow.announced === '' && listeningNow.readOnly === true, listeningNow);
await shot('d-listening');
const turnsBeforeD = await turnsNow();
await evaluate(`(() => { window.__speech.heard = 'Thanks, that is all.'; return true; })()`);
await tap();
await waitFor(`HearthIntelligence.getStatus().turns > ${turnsBeforeD} && !HearthIntelligence.getStatus().busy`, 12000);
await sleep(200);
const afterD = await ledger();
check('D: the next reply was said, and nothing was ever said over the microphone', afterD.spokeWhileListening === 0 && afterD.spoken.length === speakingNow.spoken.length + 1, { spoken: afterD.spoken.slice(-2), spokeWhileListening: afterD.spokeWhileListening });

/* ── E ──────────────────────────────────────────────────────────────────────────── */
scenario('E — a meeting that cannot be saved');
await evaluate(`(() => { window.__realSafeSet = window.hearthSafeSet; window.hearthSafeSet = (key, value) => key === 'hearth_occurrences_v1' ? false : window.__realSafeSet(key, value); return true; })()`);
const e = await speak('I met Daniel tonight at the bookstore.');
await evaluate(`(() => { window.hearthSafeSet = window.__realSafeSet; return true; })()`);
const danielAfter = await person('Daniel Park');
check('E: the meeting was not saved', danielAfter.met.length === 1, danielAfter);
check('E: the reply said is the one shown, and says it did not save — never that it did',
  said(e) === asShown(e) && /Not saved/.test(said(e)) && !/I've kept|is in My Folks now/.test(said(e)), { said: said(e), shown: e.shown });

/* ── Leaving ─────────────────────────────────────────────────────────────────────── */
scenario('Closing the conversation');
const beforeClose = await speak('I met Daniel tonight.');
check('Close: Hearth was speaking', !!beforeClose.ledger.active, beforeClose.ledger.active);
await closeConversation();
const closed = await ledger();
check('Close: closing the sheet stopped it', closed.active === null && closed.calls.at(-1) === 'stopSpeaking', closed.calls.slice(-3));
const dockBack = await evaluate(`getComputedStyle(document.getElementById('hearthDock')).display`);
check('Close: the dock’s hearth is back once the sheet has gone', dockBack !== 'none', dockBack);

/* ── The center hearth ───────────────────────────────────────────────────────────── */
scenario('The center hearth opens Hearth, over wherever the user is');
await evaluate(`(() => { go('circle'); return true; })()`);
await sleep(400);
const dockPoint = () => evaluate(`(() => { const r = document.getElementById('navSpark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const dockTap = await dockPoint();
await press(dockTap);
await release(dockTap);
await sleep(500);
const opened = await evaluate(`({
  open: document.getElementById('conversationSheet').classList.contains('show'),
  title: document.getElementById('conversationTitle').textContent,
  listening: window.__speech.listening,
  onMyFolks: getComputedStyle(document.getElementById('screen-circle')).display !== 'none',
  dockLabel: document.getElementById('navSpark').getAttribute('aria-label'),
  realtimeCopy: /realtime voice/i.test(document.body.innerText)
})`);
check('A tap on the center hearth opens the conversation over My Folks, named for the user’s Hearth, without opening the microphone — and nothing mentions a realtime voice',
  opened.open && opened.title === 'Ember' && opened.listening === false && opened.onMyFolks && opened.dockLabel === 'Talk to Hearth' && !opened.realtimeCopy, opened);
await shot('center-tap');
await evaluate(`(() => { closeSheet(); return true; })()`);
await sleep(400);
const back = await evaluate(`({ open: document.getElementById('conversationSheet').classList.contains('show'), onMyFolks: getComputedStyle(document.getElementById('screen-circle')).display !== 'none', dock: getComputedStyle(document.getElementById('hearthDock')).display })`);
check('Closing it returns to My Folks, exactly where the user was, with the center hearth back', !back.open && back.onMyFolks && back.dock !== 'none', back);

const dockHold = await dockPoint();
await press(dockHold);
await sleep(450);
await release(dockHold);
await waitFor('window.__speech.listening', 4000);
await sleep(700);   // the sheet slides up as it opens; its hearth is where it will be once that ends
const turnsBeforeHold = await turnsNow();
await evaluate(`(() => { window.__speech.heard = 'I met Daniel tonight.'; return true; })()`);
await tap();
await waitFor(`HearthIntelligence.getStatus().turns > ${turnsBeforeHold} && !HearthIntelligence.getStatus().busy`, 12000);
await sleep(300);
const heldTurn = await shown();
const heldLedger = await ledger();
check('A hold on the center hearth opens the conversation already listening; a tap on its hearth sends, and the reply is said as shown',
  said({ ledger: heldLedger }) === asShown({ shown: heldTurn }) && heldLedger.appleVoice.length === 0, { said: said({ ledger: heldLedger }), shown: heldTurn });
await closeConversation();

const sarah = await evaluate(`PEOPLE.find(p => p.name === 'Sarah Park').id`);
await evaluate(`(() => { openPerson(${JSON.stringify(sarah)}); return true; })()`);
await sleep(500);
const overPerson = await dockPoint();
await press(overPerson);
await release(overPerson);
await sleep(500);
const stacked = await evaluate(`({ conversation: document.getElementById('conversationSheet').classList.contains('show'), person: document.getElementById('sheet').classList.contains('show') })`);
await evaluate(`(() => { closeSheet(); return true; })()`);
await sleep(400);
const returned = await evaluate(`({ conversation: document.getElementById('conversationSheet').classList.contains('show'), person: document.getElementById('sheet').classList.contains('show'), scrim: document.getElementById('overlay').classList.contains('show') })`);
check('Opened over someone’s page, the conversation closes back onto that page, scrim and all', stacked.conversation && stacked.person && !returned.conversation && returned.person && returned.scrim, { stacked, returned });
await evaluate(`(() => { closeSheet(); go('home'); return true; })()`);
await sleep(300);

/* ── Without a recognizer ────────────────────────────────────────────────────────── */
scenario('A browser with no recognizer');
await evaluate(`(() => { sessionStorage.setItem('__noSpeech', '1'); return true; })()`);
await send('Page.navigate', { url: appURL });
await sleep(1000);
await waitFor('window.HearthIntelligence && window.HearthSpokenReplies');
await openConversation();
const plain = await evaluate(`(() => { const spark = document.getElementById('conversationSpark'); return { hidden: spark.hidden, display: getComputedStyle(spark).display, hint: getComputedStyle(document.getElementById('conversationSpeechHint')).display, dock: getComputedStyle(document.getElementById('hearthDock')).display, fieldWidth: Math.round(document.getElementById('conversationInput').getBoundingClientRect().width) }; })()`);
check('No recognizer: no hearth and no line for it, the field has the row to itself, and the dock is as it always was',
  plain.hidden && plain.display === 'none' && plain.hint === 'none' && plain.dock !== 'none' && plain.fieldWidth > drawn.fieldWidth, plain);
await closeConversation();
await evaluate(`(() => { sessionStorage.removeItem('__noSpeech'); return true; })()`);
await send('Page.navigate', { url: appURL });
await sleep(1000);
await waitFor('window.HearthIntelligence && window.HearthSpokenReplies');

/* ── The page still behaves like a page ─────────────────────────────────────────────── */
scenario('Nothing broke around it');
await openConversation();
const wide = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 })`);
check('No horizontal overflow at 390px with the hearth drawn', wide.wide === false, wide);
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true, screenWidth: 320, screenHeight: 568 });
await sleep(300);
const narrow = await evaluate(`(() => { const field = document.getElementById('conversationInput').getBoundingClientRect(); const spark = document.getElementById('conversationSpark').getBoundingClientRect(); return { wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, fieldWidth: Math.round(field.width), sparkInside: spark.right <= document.documentElement.clientWidth }; })()`);
check('No horizontal overflow at 320px; the field keeps a usable width beside the hearth', narrow.wide === false && narrow.fieldWidth > 150 && narrow.sparkInside, narrow);
await shot('narrow');
await evaluate(`(() => { localStorage.setItem('fireside_theme', 'day'); document.body.dataset.theme = 'day'; return true; })()`);
await sleep(200);
await shot('day');
await closeConversation();

scenario('Hearth’s voice is its own');
const voices = await ledger();
check('Across every scenario, nothing was ever said in the phone’s own voice', voices.appleVoice.length === 0 && !voices.calls.includes('speak'), voices.appleVoice);

const consoleTrouble = runtimeEvents
  .filter(event => event.method === 'Runtime.exceptionThrown' || (event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error'))
  .map(event => event.params?.exceptionDetails?.exception?.description || event.params?.entry?.text || JSON.stringify(event.params).slice(0, 300));
check('Nothing threw and nothing was logged as an error across every scenario', consoleTrouble.length === 0, consoleTrouble.slice(0, 10));

await evaluate(`(() => { localStorage.removeItem('hearth_intelligence_endpoint_v1'); localStorage.removeItem('hearth_conversation_consent_v1'); return true; })()`);
const report = { passed: checks.every(item => item.passed), scenarios, checks, screenshotPath, ownTab: !!ownTab };
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
