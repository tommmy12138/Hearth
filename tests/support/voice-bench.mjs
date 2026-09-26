/* The conversation sheet, spoken to — a bench shared by the tests that talk to it.

   Loads the real sheet (js/integrations/conversation-surface.js), the real speech controller and
   the real voices into the real Hearth of tests/support/hearth-world.mjs, with a stand-in for the
   HearthSpeech plugin in the plugin's own shapes, and drives it as a person would: hold the hearth,
   words arrive, tap to finish, the turn runs. Used by tests/spoken-replies.mjs (the phone's own
   voice) and tests/natural-voice.mjs (Hearth's natural voice, with the phone's behind it).

   Not a test file: it lives under tests/support/ so `node --test tests/*.mjs` does not collect it. */
import fs from 'node:fs';
import vm from 'node:vm';
import { createWorld } from './hearth-world.mjs';

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function until(predicate, { timeout = 3000, what = 'the condition' } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    if (predicate()) return true;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(5);
  }
}
export function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

export const HOLD_MS = 350;
export const VOICE_CONTACTS = () => ([
  { contactId: 'c-daniel', name: 'Daniel Park', organization: 'Fathom', phone: '+1 555 0100' },
  { contactId: 'c-alex-f', name: 'Alex Chen', organization: 'Fathom', phone: '555-0102' },
  { contactId: 'c-alex-a', name: 'Alex Chen', organization: 'Adobe', phone: '555-0103' },
  { contactId: 'c-brian', name: 'Brian Lee', organization: 'Adobe', phone: '+1 801 555 0110' }
]);

export const receiptsIn = body => (body.input || []).filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
export const lastReceipt = body => receiptsIn(body).slice(-1)[0] || null;
export const situationOf = body => (body.input || [])
  .filter(item => item.role === 'system' || item.role === 'developer')
  .map(item => (typeof item.content === 'string' ? item.content : JSON.stringify(item.content)))
  .join('\n');
export const call = (name, args) => ({ toolCalls: [{ name, arguments: args }] });
export const recently = () => new Date(Date.now() - 60 * 1000).toISOString();

/* The plugin, in its own shapes, doing what the Swift does: `speak` replaces whatever is being
   said and refuses while the microphone is open; starting to listen silences Hearth. It also
   keeps the ledger the assertions read.

   `natural: true` gives it what the natural voice needs as well — `playAudio`, which plays the
   audio it is handed and refuses for the same reasons `speak` does, and `outputAvailability`.
   `voiceOver` and `background` stand for the two other refusals the Swift makes. Without
   `natural`, it is the plugin the phone's-own-voice tests were written against, unchanged. */
export function fakeSpeechPlugin({ permission = 'authorized', grantOnRequest = true, natural = false, playResult = null } = {}) {
  const listeners = new Map();
  const refusal = () => (plugin.background ? 'not-foreground' : plugin.voiceOver ? 'screen-reader' : plugin.listening ? 'listening' : null);
  const plugin = {
    permission, grantOnRequest,
    calls: [], spoken: [], played: [], active: null, listening: false, heard: '', spokeWhileListening: 0,
    voiceOver: false, background: false,
    addListener(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
      return Promise.resolve({ remove() {} });
    },
    emit(name, data) { for (const handler of listeners.get(name) || []) handler(data); },
    silence(state = 'cancelled') { const id = plugin.active; plugin.active = null; if (id) plugin.emit('speechOutput', { id, state }); },
    // The recognizer ending on its own, as `finish(reason:)` does natively: the microphone closes, then it says why.
    endByItself(text, reason) { plugin.listening = false; plugin.emit('speechEnded', { text, reason }); },
    async permissionStatus() { plugin.calls.push('permissionStatus'); return { status: plugin.permission }; },
    async requestPermissions() {
      plugin.calls.push('requestPermissions');
      plugin.permission = plugin.grantOnRequest ? 'authorized' : 'denied';
      return { status: plugin.permission };
    },
    async startListening() { plugin.calls.push('startListening'); plugin.silence(); plugin.listening = true; return { status: 'listening' }; },
    async stopListening() { plugin.calls.push('stopListening'); plugin.listening = false; return { text: plugin.heard }; },
    async cancelListening() { plugin.calls.push('cancelListening'); plugin.listening = false; },
    async speak({ text, id }) {
      plugin.calls.push('speak');
      if (plugin.listening) { plugin.spokeWhileListening += 1; return { status: 'skipped', reason: 'listening', id }; }
      if (refusal()) return { status: 'skipped', reason: refusal(), id };
      plugin.silence();
      plugin.spoken.push(text);
      plugin.active = id;
      return { status: 'speaking', id };
    },
    async stopSpeaking() { plugin.calls.push('stopSpeaking'); plugin.silence(); }
  };
  if (natural) {
    plugin.outputAvailability = async () => {
      plugin.calls.push('outputAvailability');
      return refusal() ? { status: 'skipped', reason: refusal() } : { status: 'available' };
    };
    plugin.playAudio = async ({ audio, format, id }) => {
      plugin.calls.push('playAudio');
      if (plugin.listening) { plugin.spokeWhileListening += 1; return { status: 'skipped', reason: 'listening', id }; }
      if (refusal()) return { status: 'skipped', reason: refusal(), id };
      if (playResult) return { ...playResult, id };
      plugin.silence();
      plugin.played.push({ id, format, audio });
      plugin.active = id;
      return { status: 'speaking', id };
    };
  }
  return plugin;
}

/* Just enough of an element for the sheet: attributes, classes, listeners, and the properties
   the sheet reads and writes. */
export function sheetElement(id) {
  const attributes = new Map();
  const classes = new Set();
  const listeners = new Map();
  const node = {
    id, dataset: {}, value: '', hidden: false, disabled: false, readOnly: false, inert: false,
    textContent: '', innerHTML: '', placeholder: '', scrollTop: 0, scrollHeight: 0, children: [],
    classList: {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      contains: name => classes.has(name),
      toggle(name, force) { const on = force === undefined ? !classes.has(name) : !!force; on ? classes.add(name) : classes.delete(name); return on; }
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(handler); },
    dispatch(type, extra = {}) {
      const event = { type, target: node, button: 0, pointerType: 'touch', detail: 1, preventDefault() {}, ...extra };
      for (const handler of listeners.get(type) || []) handler(event);
    },
    focus() {},
    appendChild(child) { node.children.push(child); return child; },
    querySelector(selector) { return selector === 'svg' ? node.children.find(child => child.tag === 'svg') || null : null; }
  };
  return node;
}

export const SHEET_IDS = [
  'conversationSheet', 'conversationTitle', 'conversationNotice', 'conversationAbout', 'conversationLog',
  'conversationPending', 'conversationTrace', 'conversationMemory', 'conversationSetup', 'conversationInput', 'conversationSend',
  'conversationSpark', 'conversationSpeechHint', 'conversationSpeechStatus', 'overlay',
  // The Settings rows that set the conversation up, switch it on, and open it.
  'conversationSetupRow', 'conversationSetupTitle', 'conversationSetupSub', 'conversationSetupValue',
  'conversationRow', 'conversationToggle', 'conversationSub', 'conversationOpenRow'
];

/* What the app loads for the sheet, in its order (index.html). */
export const SHEET_FILES = Object.freeze(['native-speech.js', 'spoken-replies.js', 'natural-voice.js', 'conversation-surface.js']);

/* A whole Hearth with the real sheet installed over it, spoken to through `plugin`. */
export function voiceBench({ provider, plugin = fakeSpeechPlugin(), confirmAnswer = true, contacts = VOICE_CONTACTS(), files = SHEET_FILES } = {}) {
  const world = createWorld({ provider, contacts });
  const g = world.globalObject;
  const elements = new Map(SHEET_IDS.map(id => [id, sheetElement(id)]));
  const navSpark = sheetElement('navSpark');
  navSpark.appendChild({ tag: 'svg', cloneNode: () => ({ tag: 'svg' }) });
  elements.set('navSpark', navSpark);
  const documentListeners = new Map();
  const original = g.document.getElementById.bind(g.document);
  g.document.getElementById = id => elements.get(id) || original(id);
  g.document.addEventListener = (type, handler) => { if (!documentListeners.has(type)) documentListeners.set(type, []); documentListeners.get(type).push(handler); };
  g.document.visibilityState = 'visible';
  g.document.contains = () => true;
  g.requestAnimationFrame = callback => setTimeout(callback, 0);
  const asked = [];
  g.confirm = message => { asked.push(message); return confirmAnswer; };
  g.prompt = () => null;
  const toasts = [];
  g.showToast = text => toasts.push(text);
  g.Capacitor = { Plugins: { HearthSpeech: plugin } };
  for (const file of files) {
    vm.runInContext(fs.readFileSync(new URL(`../../js/integrations/${file}`, import.meta.url), 'utf8'), g);
  }
  const el = id => elements.get(id);
  const spark = el('conversationSpark');

  const busy = () => g.HearthIntelligence.getStatus().busy || el('conversationSend').textContent === 'Thinking…';
  const turns = () => g.HearthIntelligence.getStatus().turns;
  /* What the sheet shows as Hearth's latest line, and beneath it. */
  const shown = () => {
    const assistant = g.HearthIntelligence.getTranscript().filter(line => line.role === 'assistant').pop() || null;
    return { reply: assistant?.text || '', notice: el('conversationNotice').textContent, log: el('conversationLog').innerHTML };
  };

  async function hold() {
    spark.dispatch('pointerdown');
    await sleep(HOLD_MS + 30);
    spark.dispatch('pointerup');
    await until(() => plugin.listening, { what: 'the microphone to open' });
  }
  async function tapToFinish() {
    spark.dispatch('pointerdown');
    spark.dispatch('pointerup');
  }
  /* Hold the hearth, say a sentence, tap to finish, and wait for the turn to be answered. */
  async function say(sentence) {
    const before = turns();
    await hold();
    plugin.emit('transcript', { text: sentence.split(' ').slice(0, 3).join(' '), isFinal: false });
    plugin.heard = sentence;
    await tapToFinish();
    await until(() => turns() > before && !busy(), { what: `the answer to "${sentence}"` });
    await sleep(5);
  }
  async function type(sentence) {
    const before = turns();
    el('conversationInput').value = sentence;
    await g.hearthConversationSend();
    await until(() => turns() > before && !busy(), { what: `the answer to "${sentence}"` });
    await sleep(5);
  }

  g.openHearthConversation();
  return {
    world, g, plugin, el, spark, asked, toasts, shown, say, type, hold, tapToFinish, busy,
    dispatchDocument: (type, event = {}) => { for (const handler of documentListeners.get(type) || []) handler({ type, ...event }); }
  };
}

/* The scripts a competent model would follow for each sentence, reading ids only from receipts. */
export const meetDaniel = () => [
  call('resolve_person', { reference: 'Daniel' }),
  body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' }),
  body => call('remember_life_context', { mutation_id: 'met-daniel', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
  { text: 'I found Daniel Park in your contacts. I added him to My Folks and recorded that you met tonight.' }
];
export const meetAlex = () => [
  call('resolve_person', { reference: 'Alex' }),
  // A model that helpfully picks the first contact, which Hearth refuses.
  body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' }),
  { text: 'I found two people named Alex. Do you mean Alex at Fathom or Alex at Adobe?' },
  body => {
    const key = (situationOf(body).match(/Alex Chen \(Fathom, identity_key (apple_contacts:[\w-]+)\)/) || [])[1] || 'none';
    return call('promote_identity_to_person', { identity_key: key, reason: 'The user met him tonight' });
  },
  body => call('remember_life_context', { mutation_id: 'met-alex', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
  { text: 'Got it. I recorded that you met Alex tonight.' }
];
export const meetBrian = () => [
  call('resolve_person', { reference: 'Brian' }),
  body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him at the tech meetup' }),
  body => call('remember_life_context', {
    mutation_id: 'met-brian',
    interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met at the tech meetup' }],
    notes: [{ person_ref: lastReceipt(body).value.name, kind: 'fact', text: 'iOS engineer' }]
  }),
  { text: 'I found Brian Lee in your contacts and added him to My Folks. I kept that you met at the tech meetup, and that he’s an iOS engineer.' }
];
