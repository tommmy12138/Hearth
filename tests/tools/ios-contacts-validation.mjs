/* Apple Contacts, validated in the iOS simulator — the real Contacts framework, not a stand-in.

   The Chrome dogfood (tests/browser-contacts.mjs) proves every deterministic step between a
   sentence and Hearth's records, against a fake of the Capacitor plugin. It cannot prove that the
   plugin, CNContactStore and iOS permission handling behave the way that fake assumes. This does:
   it builds the app, installs it on a dedicated simulator holding a real address book (vCards
   added through `simctl addmedia`), changes Contacts permission through `simctl privacy` exactly
   as iOS Settings would, and runs Hearth's own flows inside the app's WKWebView.

     prompt    permission never asked: Hearth explains, then iOS's own alert appears (screenshot)
     granted   access granted: the index is built from CNContactStore; the conversation finds,
               brings in and groups real contacts, and keeps the meeting, facts and promise
     relaunch  the app is terminated and launched again: everything is still there
     denied    access revoked: the index is emptied at launch, and nobody Hearth holds is lost

   The model is still the scripted stand-in (tests/support/contact-dogfood.mjs) — no credential
   exists here — and what that proves and does not prove is said in that file.

   How the pieces talk. Nothing in the shipped app knows about this. For the run only, a harness
   script is appended to the built `www/index.html`; it reads which step to run from a plan file
   this tool writes into the app's Documents folder, and writes what it saw back beside it through
   the Capacitor Filesystem plugin. `www/` and the app's `public/` are build output and ignored by
   git, and both are rebuilt without the harness before this exits, however it exits.

   Run from the repository root:  node tests/tools/ios-contacts-validation.mjs
   Needs Xcode with an iOS simulator runtime. Creates (and on later runs, erases) a simulator of its
   own named "Hearth Contacts Validation"; the user's other simulators are never touched. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPTED_MODEL } from '../support/contact-dogfood.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUNDLE_ID = 'com.hearth.relationships';
const DEVICE_NAME = 'Hearth Contacts Validation';
const DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro';
/* Outside the repository on purpose. A folder synced by iCloud Drive's file provider — the Desktop,
   often — stamps Finder attributes onto every bundle built inside it, and codesign refuses a bundle
   carrying them ("resource fork, Finder information, or similar detritus not allowed"). */
const DERIVED = process.env.HEARTH_IOS_DERIVED || path.join(os.tmpdir(), 'hearth-ios-contacts-validation');
const OUT = process.env.HEARTH_IOS_OUT || path.join(ROOT, 'build', 'ios-contacts-validation');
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
const PHOTO = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';
const card = ({ given, family, org = '', title = '', phone = '', email = '', bday = '', photo = false }) => [
  'BEGIN:VCARD', 'VERSION:3.0',
  `N:${family};${given};;;`, `FN:${given} ${family}`,
  org ? `ORG:${org}` : null, title ? `TITLE:${title}` : null,
  phone ? `TEL;TYPE=CELL:${phone}` : null, email ? `EMAIL;TYPE=HOME:${email}` : null,
  bday ? `BDAY:${bday}` : null, photo ? `PHOTO;ENCODING=b;TYPE=PNG:${PHOTO}` : null,
  'END:VCARD'
].filter(Boolean).join('\r\n');
const ADDRESS_BOOK = [
  card({ given: 'Daniel', family: 'Chen', phone: '+1 555 0100', email: 'daniel@example.com', bday: '1995-03-14', photo: true }),
  card({ given: 'Kevin', family: 'Wu', org: 'BYU', title: 'Student', phone: '555-0120' }),
  card({ given: 'Alex', family: 'Chen', org: 'Northwind', phone: '555-0102' }),
  card({ given: 'Alex', family: 'Chen', org: 'Fathom', phone: '555-0103' }),
  card({ given: 'Brian', family: 'Lee', org: 'Adobe', title: 'iOS Engineer', phone: '+1 801 555 0110' })
].join('\r\n');

/* ── The harness, appended to the built page only ──────────────────────────────────── */
const HARNESS = `
${SCRIPTED_MODEL}
(async function hearthContactsValidation() {
  const FS = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const readJson = async file => { try { return JSON.parse((await FS().readFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8' })).data); } catch (e) { return null; } };
  const writeJson = (file, value) => FS().writeFile({ path: file, directory: 'DOCUMENTS', encoding: 'utf8', data: JSON.stringify(value, null, 1) });
  const until = async (what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (what()) return true; } catch (e) {} await sleep(150); } return false; };
  const plan = await readJson('hearth-validation-plan.json');
  if (!plan) return;
  const result = { step: plan.step, startedAt: new Date().toISOString(), checks: [], data: {} };
  const check = (name, passed, evidence) => result.checks.push({ name, passed: !!passed, evidence: evidence === undefined ? null : evidence });
  const save = () => writeJson('hearth-validation-result-' + plan.step + '.json', { ...result, finishedAt: new Date().toISOString() });

  const person = name => { const all = PEOPLE.filter(p => p.name === name && !p.archived); const p = all[0]; return p ? { count: all.length, id: String(p.id), contactId: p.contactId || null, providers: (p.identities || []).map(l => l.provider), hasPhoto: typeof p.photo === 'string' && p.photo.startsWith('data:image/'), birthday: (p.dates || []).find(d => d.occ === 'Birthday')?.when || null, jobTitle: p.contactOrganization?.jobTitle || null } : { count: 0 }; };
  const holds = id => ({ groups: HearthGroups.groupsFor(id).map(g => g.name), notes: HearthLifeContext.forPerson(id).map(n => n.kind + ':' + n.text).sort(), met: HearthCalendarStack.occurrences.interactions(id).map(o => o.title), owed: COMMITMENTS.filter(c => String(c.personId) === id).map(c => c.kind + ':' + (String(c.owedToPersonId) === id)) });
  const search = name => { const r = HearthIdentity.registry.search(name); return { status: r.status, via: r.via || null, candidates: (r.candidates || []).map(c => ({ key: c.key, name: c.displayName, organization: c.organization })) }; };
  const flow = actions => actions.map(a => a.tool + ':' + a.status);

  async function say(text) {
    if (!document.getElementById('conversationSheet').classList.contains('show')) { openHearthSettings(); document.getElementById('conversationOpenRow').click(); }
    await sleep(250);
    const before = HearthIntelligence.getStatus().actions.length;
    const input = document.getElementById('conversationInput');
    input.value = text;
    document.getElementById('conversationSend').click();
    await until(() => !HearthIntelligence.getStatus().busy && document.getElementById('conversationSend').textContent !== 'Thinking…', 15000);
    await sleep(250);
    const lines = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')];
    const last = lines[lines.length - 1];
    const receipt = last && last.nextElementSibling && last.nextElementSibling.classList.contains('conv-receipt') ? [...last.nextElementSibling.querySelectorAll('li')].map(li => li.textContent.trim()) : [];
    const actions = HearthIntelligence.getStatus().actions.slice(before).map(a => ({ tool: a.tool, status: a.status, value: a.value }));
    // Each line is labelled with the name the user gave their Hearth; the reply is what follows it.
    return { reply: last ? last.textContent.replace(/\\s+/g, ' ').trim().slice((last.querySelector('b') ? last.querySelector('b').textContent : '').trim().length).trim() : '', receipt, actions };
  }
  const closeConversation = async () => { closeHearthConversation(); closeHearthSettings(); await sleep(250); };
  const talkable = () => {
    localStorage.setItem('hearth_intelligence_endpoint_v1', 'https://hearth.test/intelligence');
    localStorage.setItem('hearth_conversation_consent_v1', JSON.stringify({ granted: true, version: 'conversation-text-context-v2', grantedAt: Date.now() }));
  };

  try {
    const readyNow = await until(() => window.HearthIntelligence && window.HearthIdentity && window.HearthGroups && window.HearthCalendarStack && window.HearthLifeContext);
    check('the app installed its Hearth modules in the WKWebView', readyNow);
    result.data.platform = { userAgent: navigator.userAgent, contactsPlugin: !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Contacts), native: !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) };

    if (plan.step === 'prompt') {
      const status = await window.Capacitor.Plugins.Contacts.checkPermissions();
      result.data.pluginStatus = status;
      check('prompt: iOS reports Contacts as never asked', /prompt/.test(String(status.contacts)), status);
      const described = HearthIdentity.appleContacts.describe();
      check('prompt: Hearth holds no index and reads nobody', described.indexed === 0 && described.authorization !== 'granted', described);
      openHearthSettings();
      hearthOpenContactsImport();
      await sleep(400);
      result.data.explained = { title: document.getElementById('contactsImportTitle').textContent, body: document.getElementById('contactsImportBody').textContent };
      check('prompt: Hearth explains what Contacts are for before iOS asks', result.data.explained.title === 'Let Hearth recognise your contacts?', result.data.explained);
      await save();
      hearthGrantContactAccess();   // iOS's own alert now appears; the tool photographs it
      return;
    }

    if (plan.step === 'granted') {
      const indexed = await until(() => HearthIdentity.appleContacts.describe().indexed > 0, 25000);
      const described = HearthIdentity.appleContacts.describe();
      result.data.described = described;
      check('granted: the index was built from CNContactStore at launch', indexed && described.authorization === 'granted' && described.indexed >= 5, described);
      result.data.search = { daniel: search('Daniel Chen'), kevin: search('Kevin Wu'), alex: search('Alex Chen'), mateo: search('Mateo Silva') };
      check('granted: Daniel Chen resolves to one real contact', result.data.search.daniel.status === 'resolved', result.data.search.daniel);
      check('granted: two Alex Chens are a question, told apart by where they work', result.data.search.alex.status === 'ambiguous' && result.data.search.alex.candidates.map(c => c.organization).sort().join() === 'Fathom,Northwind', result.data.search.alex);
      check('granted: Mateo Silva is in nobody’s address book', result.data.search.mateo.status === 'unresolved', result.data.search.mateo);
      check('granted: nobody was added to My Folks by access alone', PEOPLE.filter(p => !p.archived).length === plan.peopleBefore, PEOPLE.length);

      talkable();
      await sleep(200);
      const a = await say('Add Daniel Chen to Startup Network.');
      const daniel = person('Daniel Chen');
      result.data.a = { flow: flow(a.actions), receipt: a.receipt, daniel };
      check('A: resolved in Contacts, brought in, grouped', flow(a.actions).join() === 'resolve_person:executed,promote_identity_to_person:executed,add_person_to_group:executed', result.data.a);
      check('A: one Daniel, linked to his CNContact identifier, with his card’s photo and birthday', daniel.count === 1 && !!daniel.contactId && daniel.providers.includes('apple_contacts') && daniel.hasPhoto && daniel.birthday === '1995-03-14', daniel);
      await closeConversation();

      const b = await say('I met Daniel tonight at a tech meetup.');
      const c = await say('Daniel is a software engineer and works at Adobe.');
      const d = await say("I told Daniel I'd send him the Hearth pitch Friday.");
      await closeConversation();
      result.data.bcd = { b: flow(b.actions), c: flow(c.actions), d: flow(d.actions), daniel: holds(daniel.id) };
      check('B–D: the meeting, two facts and a promise, all on the same Daniel', JSON.stringify(result.data.bcd.daniel) === JSON.stringify({ groups: ['Startup Network'], notes: ['fact:Software engineer', 'fact:Works at Adobe'], met: ['Met at tech meetup'], owed: ['promise:true'] }), result.data.bcd);

      const e = await say("I met Kevin Wu tonight at the tech meetup. He's studying computer science and really interested in startups. Add him to Startup Network and Technical Cofounder Prospects. I told him I'd send him the Hearth pitch next week.");
      await closeConversation();
      const kevin = person('Kevin Wu');
      result.data.e = { flow: flow(e.actions), kevin, holds: kevin.count ? holds(kevin.id) : null, reply: e.reply, receipt: e.receipt };
      check('E: the whole sentence on one Kevin from Contacts — groups, meeting, facts, promise', kevin.count === 1 && !!kevin.contactId && kevin.jobTitle === 'Student'
        && JSON.stringify(result.data.e.holds) === JSON.stringify({ groups: ['Startup Network', 'Technical Cofounder Prospects'], notes: ['fact:Studying computer science', 'preference:Interested in startups'], met: ['Met at tech meetup'], owed: ['promise:true'] }), result.data.e);

      const f1 = await say('I met Alex tonight. Put him in Startup Network.');
      const alexBefore = person('Alex Chen').count;
      const f2 = await say('The one at Fathom.');
      await closeConversation();
      const alex = person('Alex Chen');
      result.data.f = { first: flow(f1.actions), firstReply: f1.reply, alexBefore, second: flow(f2.actions), alex, alexCard: alex.count ? search('Alex Chen').candidates.find(c => c.key === 'apple_contacts:' + alex.contactId) : null };
      check('F: two Alexes — Hearth refused the model’s pick and asked; nobody brought in yet', f1.actions.some(x => x.value && x.value.status === 'needs_user_choice') && alexBefore === 0 && /Which one\\?$/.test(f1.reply), result.data.f);
      check('F: "the one at Fathom" brought in that Alex, grouped him, and kept the meeting', result.data.f.second.join() === 'promote_identity_to_person:executed,add_person_to_group:executed,remember_life_context:executed'
        && alex.count === 1 && result.data.f.alexCard && result.data.f.alexCard.organization === 'Fathom', result.data.f);

      const g1 = await say('I met Mateo Silva tonight. Add him to Startup Network.');
      await closeConversation();
      const mateo = person('Mateo Silva');
      result.data.g = { first: flow(g1.actions), reply: g1.reply, mateo };
      check('G: not in Contacts — brought up, so made Hearth-native at once, with no "add him anyway?"', result.data.g.first.join() === 'resolve_person:executed,add_hearth_person:executed,add_person_to_group:executed,remember_life_context:executed'
        && !/anyway\\?|Do you want me to add/i.test(g1.reply) && mateo.count === 1 && !mateo.contactId && mateo.providers.includes('manual'), result.data.g);
      result.data.startup = HearthGroups.memberIds(HearthGroups.find('Startup Network').group.id).length;
      check('Startup Network holds Daniel, Kevin, Alex and Mateo', result.data.startup === 4, result.data.startup);
    }

    if (plan.step === 'relaunch') {
      await until(() => HearthIdentity.appleContacts.describe().indexed > 0, 15000);
      const people = ['Daniel Chen', 'Kevin Wu', 'Alex Chen', 'Mateo Silva'].map(person);
      result.data.people = people;
      check('relaunch: each person is still there, once', people.every(p => p.count === 1), people);
      result.data.daniel = holds(people[0].id);
      result.data.kevin = holds(people[1].id);
      check('relaunch: Daniel’s meeting, facts, promise and group survived', result.data.daniel.met.length === 1 && result.data.daniel.notes.length === 2 && result.data.daniel.owed.length === 1 && result.data.daniel.groups.length === 1, result.data.daniel);
      check('relaunch: Kevin’s groups, meeting, facts and promise survived', result.data.kevin.groups.length === 2 && result.data.kevin.met.length === 1 && result.data.kevin.notes.length === 2 && result.data.kevin.owed.length === 1, result.data.kevin);
      openPerson(PEOPLE.find(p => p.name === 'Daniel Chen').id);
      await sleep(900);
      result.data.danielPage = {
        remembers: (document.getElementById('personBookCover')?.textContent || '').replace(/\\s+/g, ' '),
        interactions: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="interactions"] .person-knowledge-text')].map(el => el.textContent.trim()),
        intentions: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="intentions"] .person-knowledge-row')].map(row => row.textContent.replace(/\\s+/g, ' ').trim()),
        groups: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="groups"] .person-knowledge-text')].map(el => el.textContent.trim())
      };
      check('relaunch: Daniel’s page shows his history', /Software engineer/.test(result.data.danielPage.remembers) && result.data.danielPage.interactions.includes('Met at tech meetup') && result.data.danielPage.intentions.length === 1 && result.data.danielPage.groups.includes('Startup Network'), result.data.danielPage);
      await save();
      await sleep(600);   // the page is left open for the tool's screenshot
      return;
    }

    if (plan.step === 'denied') {
      const cleared = await until(() => HearthIdentity.appleContacts.describe().authorization === 'denied', 15000);
      const described = HearthIdentity.appleContacts.describe();
      result.data.described = described;
      result.data.pluginStatus = await window.Capacitor.Plugins.Contacts.checkPermissions();
      check('denied: iOS reports access denied, and the fresh index was emptied at launch', cleared && described.indexed === 0 && /denied/.test(String(result.data.pluginStatus.contacts)), { described, plugin: result.data.pluginStatus });
      check('denied: nobody Hearth holds was lost', ['Daniel Chen', 'Kevin Wu', 'Alex Chen', 'Mateo Silva'].every(name => person(name).count === 1), null);
      renderContactAccessRow();
      result.data.row = { sub: document.getElementById('contactAccessSub').textContent, value: document.getElementById('contactAccessValue').textContent };
      check('denied: You says Contacts are off for Hearth', result.data.row.value === 'Off', result.data.row);
      talkable();
      const blind = await say('I met Brian Lee tonight at the tech meetup. Add him to Startup Network.');
      await closeConversation();
      result.data.blind = { identities: blind.actions[0] && blind.actions[0].value && blind.actions[0].value.identities, reply: blind.reply, brian: person('Brian Lee') };
      check('denied: Brian Lee is reported to the model as unseen — never absent — and, brought up, joins My Folks as himself with no contact to link', result.data.blind.identities && result.data.blind.identities.status === 'unavailable' && /cannot look anyone up/.test(result.data.blind.identities.note || '') && !/not in your contacts|couldn't find/i.test(blind.reply) && result.data.blind.brian.count === 1 && !result.data.blind.brian.contactId, result.data.blind);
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
    simctl('erase', udid);   // our own device: a clean address book and a never-asked permission, every run
  } else {
    udid = simctl('create', DEVICE_NAME, DEVICE_TYPE, runtime.identifier).trim();
  }
  simctl('boot', udid);
  run('xcrun', ['simctl', 'bootstatus', udid, '-b'], { quiet: true });
  return { udid, runtime: runtime.name };
}

/* Before any app script: a returning user, the way the Chrome suites seed one, so the first
   meeting does not sit over the flows being validated. Only the validation build carries it. */
const BOOT = `(() => {
  if (localStorage.getItem('hearth_has_onboarded')) return;
  localStorage.setItem('hearth_has_onboarded', 'true');
  localStorage.setItem('hearth_onboarding_v2', JSON.stringify({ version: 2, completed: true, completedAt: Date.now() }));
  localStorage.setItem('hearth_persona_v1', JSON.stringify({ version: 1, name: 'Ember', namedAt: Date.now() }));
  localStorage.setItem('hearth_calendar_context', 'off');
})();`;

function buildWeb(withHarness) {
  run('node', ['scripts/prepare-web.mjs'], { quiet: true });
  if (withHarness) {
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-validation-boot.js'), BOOT);
    fs.writeFileSync(path.join(ROOT, 'www', 'hearth-validation.js'), HARNESS);
    const indexPath = path.join(ROOT, 'www', 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8')
      .replace('<script src="capacitor.js"></script>', '<script src="capacitor.js"></script>\n<script src="hearth-validation-boot.js"></script>')
      .replace('</body>', '<script src="hearth-validation.js"></script>\n</body>');
    if (!html.includes('hearth-validation-boot.js') || !html.includes('hearth-validation.js"')) throw new Error('Could not place the validation harness in www/index.html');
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

async function step(udid, name, { privacy, peopleBefore = 0, screenshot = null, waitMs = 60000 } = {}) {
  // Not running is fine: there is nothing to stop.
  run('xcrun', ['simctl', 'terminate', udid, BUNDLE_ID], { quiet: true, allowFail: true });
  if (privacy) simctl('privacy', udid, privacy, 'contacts', ...(privacy === 'reset' ? [BUNDLE_ID] : [BUNDLE_ID]));
  const data = simctl('get_app_container', udid, BUNDLE_ID, 'data').trim();
  const documents = path.join(data, 'Documents');
  fs.mkdirSync(documents, { recursive: true });
  const resultFile = path.join(documents, `hearth-validation-result-${name}.json`);
  fs.rmSync(resultFile, { force: true });
  fs.writeFileSync(path.join(documents, 'hearth-validation-plan.json'), JSON.stringify({ step: name, peopleBefore }));
  simctl('launch', udid, BUNDLE_ID);
  const until = Date.now() + waitMs;
  while (Date.now() < until && !fs.existsSync(resultFile)) await sleep(500);
  if (!fs.existsSync(resultFile)) return { step: name, checks: [{ name: `${name}: the harness reported back`, passed: false, evidence: 'no result file' }] };
  await sleep(name === 'prompt' ? 2500 : 700);
  if (screenshot) simctl('io', udid, 'screenshot', path.join(OUT, screenshot));
  return JSON.parse(fs.readFileSync(resultFile, 'utf8'));
}

const report = { environment: null, steps: [], screenshots: [], passed: false };
let udid = null;
try {
  fs.mkdirSync(OUT, { recursive: true });
  log('Preparing a dedicated simulator');
  ({ udid } = ensureDevice());
  const version = run('xcodebuild', ['-version'], { quiet: true }).split('\n')[0];
  report.environment = { simulator: DEVICE_NAME, udid, runtime: JSON.parse(simctl('list', 'devices', '--json')).devices && simctl('list', 'runtimes').split('\n').find(line => line.startsWith('iOS'))?.trim(), xcode: version };

  log('Adding the address book as vCards');
  const vcf = path.join(OUT, 'hearth-validation-contacts.vcf');
  fs.writeFileSync(vcf, ADDRESS_BOOK);
  simctl('addmedia', udid, vcf);

  log('Building the web layer with the validation harness, and the app');
  buildWeb(true);
  const app = buildApp(udid);
  simctl('install', udid, app);

  log('Step: permission never asked');
  const prompt = await step(udid, 'prompt', { privacy: 'reset', screenshot: 'prompt-alert.png', waitMs: 45000 });
  report.steps.push(prompt); report.screenshots.push('prompt-alert.png');
  /* Nobody can tap iOS's own alert from here, and it outlives the app being terminated — it would
     sit over every later screenshot. Restarting the simulator dismisses it unanswered, which is
     what "not now" is; the grant below is then made the way iOS Settings makes it. */
  simctl('shutdown', udid);
  simctl('boot', udid);
  run('xcrun', ['simctl', 'bootstatus', udid, '-b'], { quiet: true });

  log('Step: access granted');
  report.steps.push(await step(udid, 'granted', { privacy: 'grant', peopleBefore: 0, screenshot: 'granted-conversation.png', waitMs: 120000 }));
  report.screenshots.push('granted-conversation.png');

  log('Step: relaunch');
  report.steps.push(await step(udid, 'relaunch', { screenshot: 'relaunch-daniel.png', waitMs: 60000 }));
  report.screenshots.push('relaunch-daniel.png');

  log('Step: access revoked in Settings');
  report.steps.push(await step(udid, 'denied', { privacy: 'revoke', screenshot: 'denied.png', waitMs: 60000 }));
  report.screenshots.push('denied.png');
} catch (error) {
  report.error = String(error.stack || error);
} finally {
  if (udid) run('xcrun', ['simctl', 'terminate', udid, BUNDLE_ID], { quiet: true, allowFail: true });
  /* The shipped web layer, as it was: rebuilt without the harness and copied back into the app. */
  try { buildWeb(false); log('Rebuilt www/ and the app’s public/ without the harness'); }
  catch (error) { report.restoreError = String(error.message || error); }
}

const checks = report.steps.flatMap(entry => (entry.checks || []).map(item => ({ step: entry.step, ...item })));
report.passed = !report.error && checks.length > 0 && checks.every(item => item.passed) && report.steps.every(entry => !entry.error);
report.summary = { checks: checks.length, passed: checks.filter(item => item.passed).length, failed: checks.filter(item => !item.passed).map(item => `${item.step}: ${item.name}`) };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
if (!report.passed) process.exitCode = 1;
