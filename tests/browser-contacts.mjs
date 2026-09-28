/* Telling Hearth about someone you met — in the real app.

   The dogfood scenarios for the interpreter, Apple Contacts and the relationship history, run
   against the real page: the real index.html, the conversation sheet reached the way a person
   reaches it (Settings → Write to Hearth → type → Send), the real kernel, stores, identity stack
   and adapter, My Folks and the person page read as they are drawn, and a real reload standing
   for a relaunch.

     Grant  Contacts are allowed through the You sheet, and the index is built
     A      "Add Daniel Chen to Startup Network."            found in Contacts, brought in, grouped
     B      "I met Daniel tonight at a tech meetup."          the meeting is on Daniel's page
     C      "Daniel is a software engineer and works at Adobe."   the facts are on Daniel's page
     D      "I told Daniel I'd send him the Hearth pitch Friday."  a promise, owed to Daniel
     E      the full Kevin Wu sentence                         every part of it, on one Kevin
     F      two Alexes: "I met Alex tonight…", then "The one at Fathom."   asked, then finished
     G      nobody in Contacts: asked, then made Hearth-native on "yes"
     Relaunch, person pages, a refused save, and Contacts turned off

   Two things are not real, and both are said plainly. The model is a script standing where a
   language model would: it reads only what the page sent — the sentence, the situation, the
   receipts — and chooses the tool calls a competent model would, including one that tries to
   pick a contact on the user's behalf. And Contacts is a stand-in for the Capacitor plugin, in
   the plugin's own shapes, because a desktop browser has no address book. What this proves is
   every deterministic step around both. Apple's own Contacts framework is exercised in the iOS
   simulator by tests/tools/ios-contacts-validation.mjs; a real model by
   tests/live-intelligence-evals.mjs. */
import fs from 'node:fs';
import { acquireBrowserLock } from './support/browser-lock.mjs';
import { SCRIPTED_MODEL } from './support/contact-dogfood.mjs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_CONTACTS_SCREENSHOT || '/private/tmp/hearth-contacts.png';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const releaseBrowserLock = await acquireBrowserLock('browser-contacts');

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
async function ready(what = 'window.HearthIntelligence && window.HearthGroups && window.HearthIdentity && window.HearthCalendarStack', patience = 12000) {
  const until = Date.now() + patience;
  for (;;) {
    if (await evaluate(`!!(${what})`)) return true;
    if (Date.now() > until) throw new Error(`The app never became ready: ${what}`);
    await sleep(200);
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

/* ── Where Apple Contacts would be ──────────────────────────────────────────────────
   The Capacitor Contacts plugin's four calls, answering in its own shapes. Permission lives in
   sessionStorage so the app's own `localStorage.clear()` cannot reset it, and a reload keeps it
   — which is what a relaunch does to a real grant. One card carries a photo and a birthday, so
   what comes across on promotion can be seen. */
const PHOTO = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';
const FAKE_CONTACTS = `(() => {
  const people = [
    { contactId: 'c-daniel', name: { display: 'Daniel Chen', given: 'Daniel', family: 'Chen' }, organization: { company: '', jobTitle: '' }, phones: [{ type: 'mobile', number: '+1 555 0100' }], emails: [{ type: 'home', address: 'daniel@example.com' }], birthday: { year: 1995, month: 3, day: 14 }, image: { base64String: '${PHOTO}' } },
    { contactId: 'c-kevin', name: { display: 'Kevin Wu', given: 'Kevin', family: 'Wu' }, organization: { company: 'BYU', jobTitle: 'Student' }, phones: [{ type: 'mobile', number: '555-0120' }], emails: [] },
    { contactId: 'c-alex-n', name: { display: 'Alex Chen', given: 'Alex', family: 'Chen' }, organization: { company: 'Northwind' }, phones: [{ type: 'mobile', number: '555-0102' }], emails: [] },
    { contactId: 'c-alex-f', name: { display: 'Alex Chen', given: 'Alex', family: 'Chen' }, organization: { company: 'Fathom' }, phones: [{ type: 'mobile', number: '555-0103' }], emails: [] },
    { contactId: 'c-wong', name: { display: 'Dr. Wong', given: 'Dr.', family: 'Wong' }, organization: { company: 'Bright Dental' }, phones: [{ type: 'work', number: '555-0104' }], emails: [] }
  ];
  const state = () => sessionStorage.getItem('__contactsPermission') || 'prompt';
  const project = (contact, projection = {}) => {
    const out = { contactId: contact.contactId };
    for (const key of Object.keys(projection)) if (projection[key] && contact[key] !== undefined) out[key] = JSON.parse(JSON.stringify(contact[key]));
    return out;
  };
  window.__contactsCalls = [];
  window.Capacitor = { Plugins: { Contacts: {
    async checkPermissions() { window.__contactsCalls.push('check'); return { contacts: state() }; },
    async requestPermissions() {
      window.__contactsCalls.push('request');
      if (state() === 'prompt') sessionStorage.setItem('__contactsPermission', sessionStorage.getItem('__contactsAnswer') || 'granted');
      return { contacts: state() };
    },
    async getContacts({ projection } = {}) {
      window.__contactsCalls.push('list');
      if (state() !== 'granted' && state() !== 'limited') throw new Error('Contacts access denied');
      return { contacts: people.map(contact => project(contact, projection)) };
    },
    async getContact({ contactId, projection } = {}) {
      window.__contactsCalls.push('card:' + contactId);
      const contact = people.find(entry => entry.contactId === contactId);
      return contact ? { contact: project(contact, projection) } : { contact: null };
    }
  } } };
})();`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_CONTACTS });

await send('Page.addScriptToEvaluateOnNewDocument', { source: SCRIPTED_MODEL });

/* A returning user, with Contacts not yet asked for, an address to think at, and their
   agreement to write to Hearth. */
await send('Page.navigate', { url: appURL });
await sleep(900);
await evaluate(`(() => {
  localStorage.clear();
  sessionStorage.setItem('__contactsPermission', 'prompt');
  const person = (id, name, cat, extra = {}) => ({ id, name, cat, meta: cat === 'professional' ? 'Professional' : 'Friends', intent: 'maintain', details: [], dates: [], createdAt: new Date().toISOString(), ...extra });
  localStorage.setItem('fireside_people', JSON.stringify([person(1, 'Sarah Park', 'professional'), person(2, 'Jake Wong', 'friends')]));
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
await ready();

async function say(text) {
  await evaluate(`(() => {
    if (!document.getElementById('conversationSheet').classList.contains('show')) {
      openHearthSettings();
      document.getElementById('conversationOpenRow').click();
    }
    return true;
  })()`);
  await sleep(300);
  const before = await evaluate('window.__turns.length');
  const actionsBefore = await evaluate('HearthIntelligence.getStatus().actions.length');
  await evaluate(`(() => {
    const input = document.getElementById('conversationInput');
    input.value = ${JSON.stringify(text)};
    document.getElementById('conversationSend').click();
    return true;
  })()`);
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    const done = await evaluate(`(() => { const s = HearthIntelligence.getStatus(); return !s.busy && document.getElementById('conversationSend').textContent !== 'Thinking…'; })()`);
    if (done) break;
    await sleep(100);
  }
  await sleep(250);
  return evaluate(`(() => {
    const status = HearthIntelligence.getStatus();
    const lines = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')];
    const lastLine = lines[lines.length - 1];
    const receipt = lastLine && lastLine.nextElementSibling && lastLine.nextElementSibling.classList.contains('conv-receipt') ? lastLine.nextElementSibling : null;
    return {
      reply: lastLine ? lastLine.textContent.replace(/\\s+/g, ' ').trim().replace(/^Hearth\\s*/, '') : '',
      receipt: receipt ? [...receipt.querySelectorAll('li')].map(li => ({ tone: li.className.replace('conv-receipt-', ''), text: li.textContent.trim() })) : [],
      receiptLabel: receipt ? receipt.querySelector('.conv-receipt-label').textContent : null,
      notice: document.getElementById('conversationNotice').textContent,
      actions: status.actions.slice(${actionsBefore}).map(action => ({ tool: action.tool, status: action.status, value: action.value })),
      requests: window.__turns.length - ${before},
      firstRequest: window.__turns[${before}] || null
    };
  })()`);
}
const closeConversation = async () => { await evaluate(`(() => { closeHearthConversation(); closeHearthSettings(); return true; })()`); await sleep(300); };
const flow = result => result.actions.map(action => `${action.tool}:${action.status}`);
const stored = () => evaluate(`JSON.parse(localStorage.getItem('hearth_groups_v1') || '{"groups":[]}').groups.filter(g => g.state === 'active').map(g => ({ name: g.name, members: g.memberships.filter(m => m.removedAt === null).map(m => String(m.personId)).sort() }))`);
const personRecord = name => evaluate(`(() => { const all = PEOPLE.filter(p => p.name === ${JSON.stringify(name)} && !p.archived); const p = all[0]; return p ? { count: all.length, id: String(p.id), contactId: p.contactId || null, providers: (p.identities || []).map(l => l.provider), hasPhoto: typeof p.photo === 'string' && p.photo.startsWith('data:image/'), birthday: (p.dates || []).find(d => d.occ === 'Birthday')?.when || null } : { count: 0 }; })()`);

/* A person's page as it is drawn: what Hearth remembers, their meetings, what is owed, groups. */
async function personPage(name) {
  await evaluate(`openPerson(PEOPLE.find(p => p.name === ${JSON.stringify(name)} && !p.archived).id)`);
  await sleep(900);
  const page = await evaluate(`({
    remembers: (document.getElementById('personBookCover')?.textContent || '').replace(/\\s+/g, ' '),
    interactions: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="interactions"] .person-knowledge-row')].map(row => ({
      title: row.querySelector('.person-knowledge-text')?.textContent.trim() || '',
      note: row.querySelector('.person-knowledge-note')?.textContent.trim() || '',
      how: row.querySelector('.person-knowledge-kind')?.textContent.trim() || '',
      when: row.querySelector('.person-knowledge-date')?.textContent.trim() || ''
    })),
    intentions: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="intentions"] .person-knowledge-row')].map(row => row.textContent.replace(/\\s+/g, ' ').trim()),
    groups: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="groups"] [data-person-group-id]')].map(row => row.querySelector('.person-knowledge-text').textContent.trim())
  })`);
  return page;
}
const closePerson = async () => { await evaluate('closeSheet()'); await sleep(300); };

/* ── Grant ─────────────────────────────────────────────────────────────────────────── */
scenario('Grant — Contacts allowed through You, and nobody added by it');
const rowBefore = await evaluate(`(() => { renderContactAccessRow(); return { sub: document.getElementById('contactAccessSub').textContent, value: document.getElementById('contactAccessValue').textContent }; })()`);
check('Grant: before asking, the You row offers to allow Contacts and promises nobody is added', rowBefore.value === 'Allow' && /aren’t added to My Folks/.test(rowBefore.sub), rowBefore);
await evaluate(`(() => { openHearthSettings(); hearthOpenContactsImport(); return true; })()`);
await sleep(300);
const explain = await evaluate(`({ title: document.getElementById('contactsImportTitle').textContent, body: document.getElementById('contactsImportBody').textContent, asked: window.__contactsCalls.includes('request') })`);
check('Grant: Hearth explains what access is for before iOS is asked, and has not asked yet', explain.title === 'Let Hearth recognise your contacts?' && !explain.asked && /not added to My Folks/.test(explain.body), explain);
await shot('grant-explain');
await evaluate(`hearthGrantContactAccess()`);
await sleep(900);
const granted = await evaluate(`({ title: document.getElementById('contactsImportTitle').textContent, body: document.getElementById('contactsImportBody').textContent, calls: window.__contactsCalls.slice(), described: HearthIdentity.appleContacts.describe(), people: PEOPLE.length })`);
check('Grant: iOS was asked once, the index holds five names, and My Folks still holds two people',
  granted.calls.filter(c => c === 'request').length === 1 && granted.described.authorization === 'granted' && granted.described.indexed === 5 && granted.people === 2 && /^5 names/.test(granted.body), granted);
await evaluate(`hearthCloseContactsImport()`); await sleep(200);
await closeConversation();

/* ── A ─────────────────────────────────────────────────────────────────────────────── */
scenario('A — "Add Daniel Chen to Startup Network."');
const a = await say('Add Daniel Chen to Startup Network.');
check('A: resolved against Contacts, brought in, and grouped — in that order',
  JSON.stringify(flow(a)) === JSON.stringify(['resolve_person:executed', 'promote_identity_to_person:executed', 'add_person_to_group:executed']), flow(a));
check('A: the resolution was his Apple contact', a.actions[0]?.value?.identities?.candidates?.[0]?.identity_key === 'apple_contacts:c-daniel', a.actions[0]?.value);
const daniel = await personRecord('Daniel Chen');
check('A: exactly one Daniel Chen, linked to his contact, with the photo and birthday his card holds',
  daniel.count === 1 && daniel.contactId === 'c-daniel' && daniel.providers.includes('apple_contacts') && daniel.hasPhoto && daniel.birthday === '1995-03-14', daniel);
check('A: his full card was read once, at promotion', (await evaluate(`window.__contactsCalls.filter(c => c === 'card:c-daniel').length`)) === 1, await evaluate('window.__contactsCalls'));
check('A: Startup Network holds him, in storage', JSON.stringify(await stored()) === JSON.stringify([{ name: 'Startup Network', members: [daniel.id] }]), await stored());
check('A: beneath the reply, what was kept — from the receipts',
  a.receiptLabel === 'Kept' && JSON.stringify(a.receipt.map(line => line.text)) === JSON.stringify(['Daniel Chen is in My Folks now.', 'Daniel Chen is in Startup Network now.']), a.receipt);
await shot('a-conversation');
await closeConversation();
await evaluate(`go('circle')`); await sleep(500);
const folks = await evaluate(`({ text: document.getElementById('screen-circle').textContent.replace(/\\s+/g, ' '), groups: [...document.querySelectorAll('#screen-circle .hearth-group-card')].map(card => card.querySelector('.hearth-group-card-name').textContent + ':' + card.querySelector('.hearth-group-card-members').textContent) })`);
check('A: My Folks shows Daniel, and Startup Network with him in it', folks.text.includes('Daniel Chen') && JSON.stringify(folks.groups) === '["Startup Network:Daniel Chen"]', folks.groups);
await shot('a-my-folks');

/* ── B ─────────────────────────────────────────────────────────────────────────────── */
scenario('B — "I met Daniel tonight at a tech meetup."');
const b = await say('I met Daniel tonight at a tech meetup.');
check('B: the Daniel Hearth now holds, and the meeting kept on him', JSON.stringify(flow(b)) === JSON.stringify(['resolve_person:executed', 'remember_life_context:executed'])
  && b.actions[0].value.personId === daniel.id && b.actions[1].value.people.includes(daniel.id), flow(b));
check('B: nothing new was made', (await personRecord('Daniel Chen')).count === 1 && (await evaluate('PEOPLE.length')) === 3, null);
await closeConversation();

/* ── C ─────────────────────────────────────────────────────────────────────────────── */
scenario('C — "Daniel is a software engineer and works at Adobe."');
const c = await say('Daniel is a software engineer and works at Adobe.');
check('C: two facts, both on Daniel', c.actions[1]?.status === 'executed' && c.actions[1]?.value?.written?.notes?.length === 2
  && JSON.stringify(await evaluate(`HearthLifeContext.forPerson(${JSON.stringify(daniel.id)}).map(n => n.kind + ':' + n.text).sort()`)) === JSON.stringify(['fact:Software engineer', 'fact:Works at Adobe']), c.actions[1]?.value);
await closeConversation();

/* ── D ─────────────────────────────────────────────────────────────────────────────── */
scenario('D — "I told Daniel I’d send him the Hearth pitch Friday."');
const d = await say("I told Daniel I'd send him the Hearth pitch Friday.");
const owed = await evaluate(`COMMITMENTS.filter(c => String(c.personId) === ${JSON.stringify(daniel.id)}).map(c => ({ kind: c.kind, owedTo: String(c.owedToPersonId), text: c.text, day: new Date(c.dueAt).getDay() }))`);
check('D: one promise, about Daniel and owed to him, due on a Friday', d.actions[1]?.status === 'executed' && owed.length === 1 && owed[0].kind === 'promise' && owed[0].owedTo === daniel.id && owed[0].day === 5, owed);
check('D: the receipt says the promise as the user made it, with the day they gave', d.receipt.some(line => /^You told Daniel you’d send him the Hearth pitch — (?:today|tomorrow|[A-Z][a-z]{2} \d{1,2})\.$/.test(line.text)), d.receipt);
await closeConversation();
const danielPage = await personPage('Daniel Chen');
check('B–D: Daniel’s page shows the meeting, what he does, the promise, and his group',
  danielPage.interactions.length === 1 && danielPage.interactions[0].title === 'Met at tech meetup' && danielPage.interactions[0].how === 'In person'
  && /Software engineer/.test(danielPage.remembers) && /Works at Adobe/.test(danielPage.remembers)
  && danielPage.intentions.length === 1 && /You told Daniel/.test(danielPage.intentions[0]) && /Hearth pitch/.test(danielPage.intentions[0])
  && JSON.stringify(danielPage.groups) === '["Startup Network"]', danielPage);
await shot('daniel');
await closePerson();

/* ── E ─────────────────────────────────────────────────────────────────────────────── */
scenario('E — the whole Kevin Wu sentence');
const KEVIN = "I met Kevin Wu tonight at the tech meetup. He's studying computer science and really interested in startups. Add him to Startup Network and Technical Cofounder Prospects. I told him I'd send him the Hearth pitch next week.";
const e = await say(KEVIN);
check('E: Contacts searched, Kevin brought in, then grouped and kept in one go',
  JSON.stringify(flow(e)) === JSON.stringify(['resolve_person:executed', 'promote_identity_to_person:executed', 'add_person_to_group:executed', 'remember_life_context:executed']), flow(e));
const kevin = await personRecord('Kevin Wu');
check('E: one Kevin Wu, the one in Contacts', kevin.count === 1 && kevin.contactId === 'c-kevin', kevin);
const kevinHolds = await evaluate(`(() => {
  const id = ${JSON.stringify(kevin.id)};
  return {
    groups: HearthGroups.groupsFor(id).map(g => g.name),
    notes: HearthLifeContext.forPerson(id).map(n => n.text).sort(),
    met: HearthCalendarStack.occurrences.interactions(id).map(o => o.title),
    owed: COMMITMENTS.filter(c => String(c.personId) === id).map(c => c.kind + ':' + String(c.owedToPersonId) + ':' + (c.dueAt > Date.now() + 6 * 864e5))
  };
})()`);
check('E: both groups, the meeting, both things said about him, and the promise — all on the same Kevin',
  JSON.stringify(kevinHolds.groups) === '["Startup Network","Technical Cofounder Prospects"]'
  && JSON.stringify(kevinHolds.notes) === '["Interested in startups","Studying computer science"]'
  && JSON.stringify(kevinHolds.met) === '["Met at tech meetup"]'
  && JSON.stringify(kevinHolds.owed) === JSON.stringify([`promise:${kevin.id}:true`]), kevinHolds);
check('E: one reply, and beneath it everything that was kept', e.requests === 4 && /Kevin Wu is in My Folks now\./.test(e.reply)
  && e.receipt.length === 5 && e.receipt.every(line => line.tone === 'kept'), { reply: e.reply, receipt: e.receipt, requests: e.requests });
check('E: every pass of the turn could see the sentence', (await evaluate(`window.__turns.slice(-4).every(body => body.input.some(item => item.role === 'user' && String(item.content).includes('Technical Cofounder Prospects')))`)), null);
await closeConversation();

/* ── F ─────────────────────────────────────────────────────────────────────────────── */
scenario('F — two Alexes: "I met Alex tonight. Put him in Startup Network."');
const peopleBeforeF = await evaluate('PEOPLE.length');
const groupsBeforeF = await stored();
const f1 = await say('I met Alex tonight. Put him in Startup Network.');
check('F: Hearth refused the model’s own pick, and nothing was written', JSON.stringify(flow(f1)) === JSON.stringify(['resolve_person:executed', 'promote_identity_to_person:failed'])
  && f1.actions[1].value.status === 'needs_user_choice' && (await evaluate('PEOPLE.length')) === peopleBeforeF
  && JSON.stringify(await stored()) === JSON.stringify(groupsBeforeF), flow(f1));
check('F: it asks which Alex, naming where each works, with no receipt of anything kept', /Which one\?$/.test(f1.reply) && /Northwind/.test(f1.reply) && /Fathom/.test(f1.reply) && f1.receipt.length === 0, { reply: f1.reply, receipt: f1.receipt });
const f2 = await say('The one at Fathom.');
const heldF = (f2.firstRequest?.input || []).filter(item => item.role === 'system' || item.role === 'developer').map(item => item.content).join('\n');
check('F: the answer turn carried the question and the original sentence',
  /which "Alex" in their contacts they meant — Alex Chen \(Northwind, identity_key apple_contacts:c-alex-n\) or Alex Chen \(Fathom, identity_key apple_contacts:c-alex-f\)/.test(heldF)
  && heldF.includes('The user\'s words were: "I met Alex tonight. Put him in Startup Network."'), heldF);
const alex = await personRecord('Alex Chen');
check('F: the Alex at Fathom was brought in, grouped, and the meeting kept — without the sentence being said again',
  JSON.stringify(flow(f2)) === JSON.stringify(['promote_identity_to_person:executed', 'add_person_to_group:executed', 'remember_life_context:executed'])
  && alex.count === 1 && alex.contactId === 'c-alex-f'
  && (await stored()).find(group => group.name === 'Startup Network').members.includes(alex.id)
  && (await evaluate(`HearthCalendarStack.occurrences.interactions(${JSON.stringify(alex.id)}).length`)) === 1, { flow: flow(f2), alex });
await closeConversation();

/* ── G ─────────────────────────────────────────────────────────────────────────────── */
scenario('G — nobody in Contacts: "I met Mateo Silva tonight. Add him to Startup Network."');
const g1 = await say('I met Mateo Silva tonight. Add him to Startup Network.');
const mateo = await personRecord('Mateo Silva');
check('G: Hearth looked in Contacts, found nobody, and did not ask whether to add him — he was brought up, so he is in My Folks',
  g1.actions[0]?.value?.identities?.status === 'unresolved' && !/anyway\?|Do you want me to add/i.test(g1.reply), g1.reply);
check('G: one Hearth-native Mateo, in Startup Network, with the meeting — in the same turn', JSON.stringify(flow(g1)) === JSON.stringify(['resolve_person:executed', 'add_hearth_person:executed', 'add_person_to_group:executed', 'remember_life_context:executed'])
  && mateo.count === 1 && !mateo.contactId && mateo.providers.includes('manual')
  && (await stored()).find(group => group.name === 'Startup Network').members.includes(mateo.id), { flow: flow(g1), mateo });
await closeConversation();

/* ── Relaunch ──────────────────────────────────────────────────────────────────────── */
scenario('Relaunch');
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const afterRelaunch = await evaluate(`(() => {
  const byName = name => PEOPLE.filter(p => p.name === name && !p.archived);
  return {
    people: ['Daniel Chen', 'Kevin Wu', 'Alex Chen', 'Mateo Silva'].map(name => byName(name).length),
    startup: HearthGroups.memberIds(HearthGroups.find('Startup Network').group.id).length,
    kevinOwed: COMMITMENTS.filter(c => String(c.personId) === ${JSON.stringify(kevin.id)}).length,
    danielMet: HearthCalendarStack.occurrences.interactions(${JSON.stringify(daniel.id)}).length,
    contacts: HearthIdentity.appleContacts.describe()
  };
})()`);
check('Relaunch: everyone, every membership, every meeting and promise, and the Contacts index are still there',
  JSON.stringify(afterRelaunch.people) === '[1,1,1,1]' && afterRelaunch.startup === 4 && afterRelaunch.kevinOwed === 1 && afterRelaunch.danielMet === 1
  && afterRelaunch.contacts.authorization === 'granted' && afterRelaunch.contacts.indexed === 5, afterRelaunch);
const kevinPage = await personPage('Kevin Wu');
check('Relaunch: Kevin’s page shows the meeting, what Hearth remembers, the promise and both groups',
  kevinPage.interactions[0]?.title === 'Met at tech meetup' && /Studying computer science/.test(kevinPage.remembers)
  && /You told Kevin/.test(kevinPage.intentions[0] || '') && kevinPage.groups.length === 2, kevinPage);
await shot('kevin');
await closePerson();

/* ── A later sentence about the same person ──────────────────────────────────────── */
scenario('Relationship history grows on one person');
await evaluate(`(() => {
  const kernel = HearthAgentKernelInstance;
  return kernel.tools.execute({ name: 'remember_life_context', arguments: { mutation_id: 'lunch-daniel', interactions: [{ person_refs: ['Daniel Chen'], channel: 'in_person', title: 'Lunch', note: 'Talked about Hearth' }] }, contextRevision: kernel.context.getRevision() }, { sessionId: 'dogfood' }).then(r => r.ok);
})()`);
const danielLater = await personPage('Daniel Chen');
check('History: Daniel’s page now shows both times, and what the lunch was about under its title',
  danielLater.interactions.length === 2 && danielLater.interactions.some(row => row.title === 'Lunch' && row.note === 'Talked about Hearth'), danielLater.interactions);
await closePerson();

/* ── A save that does not land ─────────────────────────────────────────────────────── */
scenario('A refused save is never reported as done');
await evaluate(`(() => { window.__realSafeSet = window.hearthSafeSet; window.hearthSafeSet = (key, value) => key === 'hearth_groups_v1' ? false : window.__realSafeSet(key, value); return true; })()`);
const refused = await say('Add Jake Wong to Investors.');
await evaluate(`(() => { window.hearthSafeSet = window.__realSafeSet; return true; })()`);
check('Refused: the group change is recorded as not saved, and nothing claims otherwise',
  refused.actions.some(action => action.tool === 'add_person_to_group' && action.status === 'failed')
  && !/Jake Wong is in Investors/.test(refused.reply) && !(await stored()).some(group => group.name === 'Investors'), { reply: refused.reply, receipt: refused.receipt, flow: flow(refused) });
await closeConversation();

/* ── Contacts turned off ──────────────────────────────────────────────────────────── */
scenario('Contacts turned off in iOS Settings');
await evaluate(`(() => { sessionStorage.setItem('__contactsPermission', 'denied'); return true; })()`);
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const off = await evaluate(`(() => { renderContactAccessRow(); return { sub: document.getElementById('contactAccessSub').textContent, value: document.getElementById('contactAccessValue').textContent, described: HearthIdentity.appleContacts.describe(), kevinStill: PEOPLE.some(p => p.name === 'Kevin Wu' && !p.archived) }; })()`);
check('Off: the index is gone, the You row says Contacts are off, and everyone already held stays',
  off.described.authorization === 'denied' && off.described.indexed === 0 && off.value === 'Off' && /turned off for Hearth in iOS Settings/.test(off.sub) && off.kevinStill, off);
const blind = await say('I met Brian Lee tonight at the tech meetup. Add him to Startup Network.');
const blindBrian = await personRecord('Brian Lee');
check('Off: Hearth is told it cannot see Contacts — never that Brian is not in them — and, brought up, he joins My Folks as himself, with no contact to link',
  blind.actions[0]?.value?.identities?.status === 'unavailable' && /cannot look anyone up/.test(blind.actions[0]?.value?.identities?.note || '')
  && !/not in your contacts|couldn't find/i.test(blind.reply) && blindBrian.count === 1 && !blindBrian.contactId && blindBrian.providers.includes('manual'),
  { value: blind.actions[0]?.value, reply: blind.reply, brian: blindBrian });
await closeConversation();

/* ── The page still behaves like a page ─────────────────────────────────────────────── */
scenario('Nothing broke around it');
await evaluate(`go('circle')`); await sleep(400);
const overflow = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 })`);
check('No horizontal overflow at 390px', overflow.wide === false, overflow);
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true, screenWidth: 320, screenHeight: 568 });
await sleep(300);
await say('Add Jake Wong to Startup Network.');
const narrow = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 })`);
check('No horizontal overflow at 320px with a receipt showing', narrow.wide === false, narrow);
await shot('narrow');
await closeConversation();
await evaluate(`localStorage.setItem('fireside_theme', 'day'); document.body.dataset.theme = 'day'; true`);
await personPage('Daniel Chen');
await shot('day');
await closePerson();

const consoleTrouble = runtimeEvents
  .filter(event => event.method === 'Runtime.exceptionThrown' || (event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error'))
  .map(event => event.params?.exceptionDetails?.exception?.description || event.params?.entry?.text || JSON.stringify(event.params).slice(0, 300));
check('Nothing threw and nothing was logged as an error across every scenario', consoleTrouble.length === 0, consoleTrouble.slice(0, 10));

await evaluate(`(() => { localStorage.removeItem('hearth_intelligence_endpoint_v1'); localStorage.removeItem('hearth_conversation_consent_v1'); sessionStorage.removeItem('__contactsPermission'); return true; })()`);
await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath, Buffer.from(result.data, 'base64')))
  .catch(() => {});
const report = { passed: checks.every(item => item.passed), scenarios, checks, screenshotPath, ownTab: !!ownTab };
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
