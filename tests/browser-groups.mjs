/* Groups, said to Hearth and seen in the app.

   The dogfood scenarios for conversational groups, run against the real page: the real
   index.html, the real conversation sheet reached the way a person reaches it (Settings →
   Write to Hearth → type → Send), the real kernel, stores and adapter, My Folks and the group
   sheet read as they are drawn, and a real reload standing for a relaunch.

     A  "Add Daniel to my Startup Network."            Daniel appears under Startup Network
     B  "Add Daniel to Technical Cofounder Prospects too."   and is in both groups
     C  relaunch                                        the memberships are still there
     D  "Who is in my Startup Network?"                 answered from what was stored
     E  two Alexes, "Add Alex to Investors."            asked which, then finished from the answer
     F  "I met Kevin Wu tonight…"                      a Hearth-native Kevin Wu, in the group

   What is not real is the model. No credential exists in this repository, so the endpoint is
   answered by the script below, which stands where a language model would: it reads only what
   the page sent — the sentence, the situation, the receipts — and chooses tool calls a
   competent model would choose. Everything it asks for is carried out by Hearth, and every
   reply it gives is built from the receipt it was handed, so a failed write can never be
   reported here as done. What this proves is the whole deterministic path around the model;
   what it cannot prove is that a real model reads these sentences this way. That is
   `tests/live-intelligence-evals.mjs`, which runs the moment a key exists. */
import fs from 'node:fs';
import { acquireBrowserLock } from './support/browser-lock.mjs';

const chromeEndpoint = process.env.HEARTH_CDP || 'http://127.0.0.1:9223';
const appURL = process.env.HEARTH_URL || new URL('../index.html', import.meta.url).href;
const screenshotPath = process.env.HEARTH_GROUPS_SCREENSHOT || '/private/tmp/hearth-groups.png';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const releaseBrowserLock = await acquireBrowserLock('browser-groups');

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
async function ready(what = 'window.HearthIntelligence && window.HearthGroups && window.HearthCalendarStack', patience = 12000) {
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

/* ── Where the model would be ───────────────────────────────────────────────────────
   Installed before any page script on every load, so it survives the relaunch in C. It answers
   only requests to the configured endpoint, from the request body alone. `window.__turns`
   keeps each body so the checks can see what the page actually sent. */
const SCRIPTED_MODEL = `(() => {
  const realFetch = window.fetch.bind(window);
  window.__turns = [];
  let sequence = 0;
  const call = (name, args) => ({ id: 'fc_' + (++sequence), call_id: 'call_' + sequence, type: 'function_call', name, arguments: JSON.stringify(args) });
  const say = text => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
  const respond = output => ({ ok: true, status: 200, json: async () => ({ id: 'resp_' + sequence, status: 'completed', output, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } }) });

  /* This turn only: everything after the last thing the user said. */
  function thisTurn(input) {
    let last = -1;
    input.forEach((item, index) => { if (item.role === 'user') last = index; });
    return { said: last >= 0 ? String(input[last].content || '') : '', after: input.slice(last + 1) };
  }
  const receipts = items => items.filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
  const calls = items => items.filter(item => item.type === 'function_call').map(item => item.name);
  const situation = input => input.filter(item => item.role === 'system').map(item => String(item.content || '')).join('\\n');
  const names = list => list.map(group => group.name).join(' and ');

  /* Built from the receipt, never from the request: success is said only when the value says ok. */
  function answer(receipt) {
    const value = receipt && receipt.value;
    if (receipt && receipt.hearthStatus === 'pending_confirmation') return 'That is waiting for you to approve in Hearth.';
    if (!receipt || !receipt.ok || !value) return "That didn't go through. Nothing was changed.";
    if (value.ok === false) {
      if (value.status === 'ambiguous_person') return 'I found ' + value.candidates.map(c => c.name).join(' and ') + '. Which one?';
      if (value.status === 'similar_group') return 'Do you mean ' + names(value.similar) + '?';
      return "That didn't go through (" + value.status + '). Nothing was changed.';
    }
    if (value.added) return value.person.name + ' is in ' + names(value.added.concat(value.alreadyMember)) + ' now.';
    if (value.members) return value.group.name + ': ' + value.members.map(p => p.name).join(', ') + '.';
    if (value.groups && value.person) return value.person.name + ' is in ' + (value.groups.length ? names(value.groups) : 'no groups') + '.';
    if (value.found === false) return 'You have no group called that.';
    return 'Done.';
  }

  function decide(body) {
    const input = body.input || [];
    const { said, after } = thisTurn(input);
    const made = calls(after);
    const got = receipts(after);
    const last = got[got.length - 1];

    /* Meeting someone: find them, start holding them if Hearth does not, then group them and
       keep what was said, in that order. */
    const met = said.match(/^I met (.+?) tonight\\. (?:He|She|They)(?:'s|’s| is| are) (.+?)\\. Add (?:him|her|them) to (.+?)\\.?$/i);
    if (met) {
      const [, person, about, group] = met;
      if (!made.length) return [call('resolve_person', { reference: person })];
      if (made.length === 1 && last.value.status === 'unresolved') return [call('add_hearth_person', { name: person, reason: 'The user met them tonight and wants them in ' + group })];
      if (!made.includes('add_person_to_group')) {
        const personId = String(last.value.personId);
        return [
          call('add_person_to_group', { person_id: personId, groups: [group] }),
          call('remember_life_context', { mutation_id: 'met-' + personId, notes: [{ person_ref: person, kind: 'fact', text: about.charAt(0).toUpperCase() + about.slice(1) }], interactions: [{ person_refs: [person], channel: 'in_person', title: 'Met ' + person.split(' ')[0] + ' tonight' }] })
        ];
      }
      const grouped = got.find(receipt => receipt.value && receipt.value.added);
      return [say(answer(grouped) + " I'll remember they're " + about + '.')];
    }

    if (made.length) return [say(answer(last))];

    /* An answer to a question Hearth is still holding: the situation carries the request and
       the choices, and the user's words pick one. */
    const held = situation(input).match(/Waiting on the user's answer: (add_person_to_group|remove_person_from_group): which "([^"]+)" to (?:add to|take out of) (.+?) — (.+)\\./);
    if (held) {
      const [, tool, , groupText, choiceText] = held;
      const choices = [...choiceText.matchAll(/([^()]+?) \\(person id (\\w+)/g)].map(m => ({ name: m[1].replace(/^ ?or /, '').trim(), id: m[2] }));
      const chosen = choices.find(choice => said.toLowerCase().includes(choice.name.toLowerCase()));
      if (chosen) return [call(tool, { person_id: chosen.id, groups: [...groupText.matchAll(/"([^"]+)"/g)].map(m => m[1]) })];
    }

    let match;
    if ((match = said.match(/^(?:Add|Put) (.+?) (?:to|in|into) (?:my )?(.+?)(?: too)?[.!]?$/i))) {
      return [call('add_person_to_group', { person_ref: match[1], groups: match[2].split(/ and /i) })];
    }
    if ((match = said.match(/^Who(?:'s| is) in (?:my )?(.+?)\\??$/i))) return [call('get_group_members', { group: match[1] })];
    if ((match = said.match(/^What groups is (.+?) in\\??$/i))) return [call('get_person_groups', { person_ref: match[1] })];
    if ((match = said.match(/^Remove (.+?) from (?:my )?(.+?)[.!]?$/i))) return [call('remove_person_from_group', { person_ref: match[1], groups: [match[2]] })];
    if ((match = said.match(/^Delete (?:my )?(.+?) group[.!]?$/i))) return [call('delete_person_group', { group: match[1] })];
    return [say('I heard you.')];
  }

  window.fetch = async (url, options) => {
    if (!String(url).startsWith('https://hearth.test/')) return realFetch(url, options);
    const body = JSON.parse(options.body);
    window.__turns.push(body);
    return respond(decide(body));
  };
})();`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: SCRIPTED_MODEL });

/* A returning user with a small network: Daniel, two Alexes — one at Northwind — Sarah and
   Jake. The conversation is switched on the way the deployer and the user switch it on: an
   address, and the user's agreement. */
await send('Page.navigate', { url: appURL });
await sleep(900);
await evaluate(`(() => {
  localStorage.clear();
  const person = (id, name, cat, extra = {}) => ({ id, name, cat, meta: cat === 'professional' ? 'Professional' : 'Friends', intent: 'maintain', details: [], dates: [], createdAt: new Date().toISOString(), ...extra });
  localStorage.setItem('fireside_people', JSON.stringify([
    person(1, 'Daniel Chen', 'friends'),
    person(2, 'Alex Chen', 'professional', { contactOrganization: { company: 'Northwind', jobTitle: '', department: '' } }),
    person(3, 'Alex Rivera', 'friends'),
    person(4, 'Sarah Park', 'professional'),
    person(5, 'Jake Wong', 'friends')
  ]));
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
await sleep(900);
await ready();

/* Saying something to Hearth, as a person does it: open Settings, open Write to Hearth, type,
   press Send, and wait for the turn to finish. Returns what the sheet shows and what the
   runtime recorded — the record, not the sentence, is what the checks trust. */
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
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    const done = await evaluate(`(() => { const s = HearthIntelligence.getStatus(); return !s.busy && document.getElementById('conversationSend').textContent !== 'Thinking…'; })()`);
    if (done) break;
    await sleep(100);
  }
  await sleep(200);
  /* Read as text, not as rendered: the speaker label is uppercased by CSS, which innerText
     would report. Only this turn's actions — the session's list runs from its first turn. */
  return evaluate(`(() => {
    const status = HearthIntelligence.getStatus();
    // Each line is labelled with the name the user gave their Hearth; the reply is what follows it.
    const replies = [...document.querySelectorAll('#conversationLog .conv-line.conv-assistant')].map(line => line.textContent.replace(/\\s+/g, ' ').trim().slice((line.querySelector('b')?.textContent || '').trim().length).trim());
    return {
      reply: replies.slice(-1)[0] || '',
      actions: status.actions.slice(${actionsBefore}).map(action => ({ tool: action.tool, status: action.status, value: action.value })),
      requests: window.__turns.length - ${before},
      firstRequest: window.__turns[${before}] || null
    };
  })()`);
}
const closeConversation = async () => { await evaluate(`(() => { closeHearthConversation(); closeHearthSettings(); return true; })()`); await sleep(300); };

/* My Folks and the group sheet, read the way they are drawn. */
const shelf = async () => {
  await evaluate(`go('circle')`); await sleep(500);
  return evaluate(`[...document.querySelectorAll('#screen-circle .hearth-group-card')].map(card => ({
    id: card.dataset.hearthGroupId,
    name: card.querySelector('.hearth-group-card-name')?.textContent || '',
    count: Number(card.querySelector('.hearth-group-card-count')?.textContent || 'NaN'),
    members: card.querySelector('.hearth-group-card-members')?.textContent || ''
  }))`);
};
const openGroupCard = async name => {
  await shelf();
  await evaluate(`[...document.querySelectorAll('#screen-circle .hearth-group-card')].find(card => card.querySelector('.hearth-group-card-name').textContent === ${JSON.stringify(name)}).click()`);
  await sleep(500);
  return evaluate(`({
    open: document.getElementById('hearthGroupEditor').classList.contains('show'),
    mode: document.getElementById('hearthGroupEditor').dataset.mode,
    title: document.getElementById('hearthGroupEditorTitle').textContent,
    copy: document.getElementById('hearthGroupEditorCopy').textContent,
    members: [...document.querySelectorAll('#hearthGroupViewMembers .hearth-group-view-person-name')].map(el => el.textContent)
  })`);
};
const personGroupsOnPage = async name => {
  await evaluate(`openPerson(PEOPLE.find(p => p.name === ${JSON.stringify(name)}).id)`);
  await sleep(900);
  const rows = await evaluate(`[...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="groups"] [data-person-group-id]')].map(row => row.textContent.replace(/\\s+/g, ' ').trim())`);
  return rows;
};
const stored = () => evaluate(`JSON.parse(localStorage.getItem('hearth_groups_v1') || '{"groups":[]}').groups.filter(g => g.state === 'active').map(g => ({ name: g.name, members: g.memberships.filter(m => m.removedAt === null).map(m => String(m.personId)).sort() }))`);

/* ── A ─────────────────────────────────────────────────────────────────────────────── */
scenario('A — "Add Daniel to my Startup Network."');
const a = await say('Add Daniel to my Startup Network.');
check('A: Hearth understood it as one group change and made it', a.actions.length === 1 && a.actions[0].tool === 'add_person_to_group' && a.actions[0].status === 'executed', a.actions);
check('A: Daniel was resolved to the Daniel Hearth holds, and the group was started', a.actions[0]?.value?.person?.name === 'Daniel Chen'
  && a.actions[0]?.value?.added?.[0]?.name === 'Startup Network' && a.actions[0]?.value?.added?.[0]?.created === true, a.actions[0]?.value);
check('A: Hearth said so, from the receipt', a.reply === 'Daniel Chen is in Startup Network now.', a.reply);
check('A: the membership is in storage', JSON.stringify(await stored()) === JSON.stringify([{ name: 'Startup Network', members: ['1'] }]), await stored());
await shot('conversation');
await closeConversation();
const shelfA = await shelf();
check('A: My Folks shows Startup Network, with Daniel in it', shelfA.length === 1 && shelfA[0].name === 'Startup Network' && shelfA[0].count === 1 && shelfA[0].members === 'Daniel Chen', shelfA);
const viewA = await openGroupCard('Startup Network');
check('A: opening Startup Network shows Daniel', viewA.open && viewA.mode === 'view' && viewA.title === 'Startup Network' && JSON.stringify(viewA.members) === '["Daniel Chen"]', viewA);
await shot('group');
await evaluate('closeHearthGroupEditor()'); await sleep(300);

/* ── B ─────────────────────────────────────────────────────────────────────────────── */
scenario('B — "Add Daniel to Technical Cofounder Prospects too."');
const b = await say('Add Daniel to Technical Cofounder Prospects too.');
check('B: the second group is started and Daniel joins it', b.actions[0]?.status === 'executed' && b.actions[0]?.value?.added?.[0]?.name === 'Technical Cofounder Prospects', b.actions);
await closeConversation();
const danielGroups = await personGroupsOnPage('Daniel Chen');
check('B: Daniel’s page shows both groups', danielGroups.length === 2 && /Startup Network/.test(danielGroups.join('|')) && /Technical Cofounder Prospects/.test(danielGroups.join('|')), danielGroups);
await shot('person');
await evaluate('closeSheet()'); await sleep(300);

/* ── C ─────────────────────────────────────────────────────────────────────────────── */
scenario('C — relaunch');
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const shelfC = await shelf();
check('C: after a relaunch both groups are still on My Folks with Daniel in each',
  shelfC.length === 2 && shelfC.every(card => card.members === 'Daniel Chen' && card.count === 1)
  && shelfC.map(card => card.name).join('|') === 'Startup Network|Technical Cofounder Prospects', shelfC);
check('C: and the store behind it reads the same', JSON.stringify(await evaluate(`HearthGroups.groupsFor(1).map(g => g.name)`)) === '["Startup Network","Technical Cofounder Prospects"]', await evaluate(`HearthGroups.groupsFor(1)`));

/* ── D ─────────────────────────────────────────────────────────────────────────────── */
scenario('D — "Who is in my Startup Network?"');
const d = await say('Who is in my Startup Network?');
check('D: answered by reading the group, in a conversation that began after the relaunch',
  d.actions.length === 1 && d.actions[0].tool === 'get_group_members' && d.actions[0].status === 'executed'
  && JSON.stringify(d.actions[0].value.members.map(p => p.name)) === '["Daniel Chen"]', d.actions);
check('D: and the answer names Daniel from what was stored', d.reply === 'Startup Network: Daniel Chen.', d.reply);
await closeConversation();

/* ── E ─────────────────────────────────────────────────────────────────────────────── */
scenario('E — two Alexes, "Add Alex to Investors."');
const e1 = await say('Add Alex to Investors.');
check('E: Hearth asks which Alex, naming both, and changes nothing', e1.actions[0]?.value?.status === 'ambiguous_person'
  && e1.reply === 'I found Alex Chen and Alex Rivera. Which one?' && !(await stored()).some(group => group.name === 'Investors'), { actions: e1.actions, reply: e1.reply });
const e2 = await say('Alex Rivera.');
const heldLine = (e2.firstRequest?.input || []).filter(item => item.role === 'system').map(item => item.content).join('\n');
check('E: the next turn carries the request Hearth held, with both people and the group',
  /Waiting on the user's answer: add_person_to_group: which "Alex" to add to "Investors" — Alex Chen \(person id 2, Northwind\) or Alex Rivera \(person id 3\)\./.test(heldLine), heldLine);
check('E: the answer alone finishes the original request, for the Alex they chose', e2.actions[0]?.tool === 'add_person_to_group' && e2.actions[0]?.status === 'executed'
  && e2.actions[0]?.value?.person?.name === 'Alex Rivera' && e2.reply === 'Alex Rivera is in Investors now.', { actions: e2.actions, reply: e2.reply });
check('E: Investors holds Alex Rivera and not Alex Chen', JSON.stringify((await stored()).find(group => group.name === 'Investors')) === JSON.stringify({ name: 'Investors', members: ['3'] }), await stored());
await closeConversation();
const viewE = await openGroupCard('Investors');
check('E: opening Investors shows Alex Rivera', JSON.stringify(viewE.members) === '["Alex Rivera"]', viewE);
await evaluate('closeHearthGroupEditor()'); await sleep(300);

/* ── F ─────────────────────────────────────────────────────────────────────────────── */
scenario('F — "I met Kevin Wu tonight…"');
const peopleBefore = await evaluate('PEOPLE.length');
const f = await say('I met Kevin Wu tonight. He’s studying computer science. Add him to Technical Cofounder Prospects.');
check('F: found nobody, started holding Kevin, grouped him, and kept what was said',
  JSON.stringify(f.actions.map(action => [action.tool, action.status])) === JSON.stringify([
    ['resolve_person', 'executed'], ['add_hearth_person', 'executed'], ['add_person_to_group', 'executed'], ['remember_life_context', 'executed']
  ]), f.actions.map(action => [action.tool, action.status, action.value?.status]));
const kevin = await evaluate(`(() => { const all = PEOPLE.filter(p => p.name === 'Kevin Wu'); return { count: all.length, id: all[0]?.id ?? null, identities: all[0]?.identities || null, contactId: all[0]?.contactId || null }; })()`);
check('F: exactly one Kevin Wu, held by Hearth itself with no contact behind him',
  kevin.count === 1 && (await evaluate('PEOPLE.length')) === peopleBefore + 1 && !kevin.contactId && kevin.identities?.[0]?.provider === 'manual', kevin);
check('F: Kevin is in Technical Cofounder Prospects beside Daniel',
  JSON.stringify((await stored()).find(group => group.name === 'Technical Cofounder Prospects')?.members) === JSON.stringify(['1', String(kevin.id)].sort()), await stored());
const kevinContext = await evaluate(`HearthLifeContext.forPerson(${JSON.stringify(String(kevin.id))}).map(note => note.kind + ':' + note.text)`);
check('F: that he is studying computer science is kept as a fact about him', JSON.stringify(kevinContext) === '["fact:Studying computer science"]', kevinContext);
check('F: and meeting him is recorded as contact that happened', (await evaluate(`HearthCalendarStack.occurrences.interactions(${JSON.stringify(String(kevin.id))}).length`)) === 1, null);
check('F: Hearth said all of it back from the receipts', /^Kevin Wu is in Technical Cofounder Prospects now\./.test(f.reply), f.reply);
await closeConversation();
const viewF = await openGroupCard('Technical Cofounder Prospects');
check('F: the group sheet shows Daniel and Kevin', JSON.stringify(viewF.members) === '["Daniel Chen","Kevin Wu"]', viewF);
await evaluate('closeHearthGroupEditor()'); await sleep(300);
const kevinPage = await evaluate(`(() => { openPerson(PEOPLE.find(p => p.name === 'Kevin Wu').id); return true; })()`);
await sleep(900);
const kevinRows = await evaluate(`({
  groups: [...document.querySelectorAll('#personKnowledge [data-person-knowledge-domain="groups"] [data-person-group-id]')].map(row => row.textContent.replace(/\\s+/g, ' ').trim()),
  remembers: (document.getElementById('personBookCover')?.textContent || '').includes('Studying computer science')
})`);
check('F: Kevin’s page shows his group and what Hearth remembers about him', kevinPage && kevinRows.groups.length === 1 && /Technical Cofounder Prospects/.test(kevinRows.groups[0]) && kevinRows.remembers, kevinRows);
await evaluate('closeSheet()'); await sleep(300);

/* ── The other sentences, and the manual fallbacks ───────────────────────────────── */
scenario('Reading, removing and deleting');
const who = await say('What groups is Daniel in?');
check('"What groups is Daniel in?" is answered from his memberships', who.actions[0]?.tool === 'get_person_groups' && who.reply === 'Daniel Chen is in Startup Network and Technical Cofounder Prospects.', { reply: who.reply, actions: who.actions });
const removal = await say('Remove Daniel from Startup Network.');
check('"Remove Daniel from Startup Network" ends that membership and nothing else', removal.actions[0]?.status === 'executed'
  && JSON.stringify((await stored()).find(group => group.name === 'Startup Network')?.members) === '[]'
  && (await evaluate('PEOPLE.some(p => p.name === "Daniel Chen")')), { actions: removal.actions, stored: await stored() });
const deletion = await say('Delete my Investors group.');
check('Deleting a group through Hearth waits for approval, and says so', deletion.actions[0]?.status === 'pending_confirmation'
  && (await stored()).some(group => group.name === 'Investors'), deletion.actions);
const card = await evaluate(`(() => { const row = document.querySelector('#conversationPending .conv-approve'); return row ? { text: row.textContent.replace(/\\s+/g, ' ').trim(), approve: !!row.querySelector('[data-conv-approve]') } : null; })()`);
check('The approval card is Hearth’s own sentence about the real group', card && card.approve
  && card.text.startsWith('Delete the group Investors. The person in it stays in your Hearth.'), card);
await evaluate(`document.querySelector('#conversationPending [data-conv-approve]').click()`);
await sleep(500);
check('Approving it in Hearth deletes the group and leaves Alex Rivera in My Folks',
  !(await stored()).some(group => group.name === 'Investors') && (await evaluate('PEOPLE.some(p => p.name === "Alex Rivera" && !p.archived)')), await stored());
await closeConversation();

/* The editor, as the fallback for all of it. */
await openGroupCard('Technical Cofounder Prospects');
await evaluate(`document.getElementById('hearthGroupViewEdit').click()`); await sleep(300);
const editorOrder = await evaluate(`[...document.querySelectorAll('#hearthGroupEditorPeople .hearth-group-member-choice')].map(label => ({ name: label.textContent.trim(), checked: label.querySelector('input').checked }))`);
check('Edit starts on the people in the group, then everyone else', editorOrder.slice(0, 2).every(row => row.checked) && editorOrder.slice(2).every(row => !row.checked), editorOrder);
await evaluate(`(() => {
  const name = document.getElementById('hearthGroupEditorName');
  name.value = 'Technical Cofounders'; name.dispatchEvent(new Event('input', { bubbles: true }));
  [...document.querySelectorAll('#hearthGroupEditorPeople .hearth-group-member-choice')].find(label => label.textContent.trim() === 'Sarah Park').querySelector('input').click();
  document.getElementById('hearthGroupEditorSave').click();
  return true;
})()`);
await sleep(500);
const edited = await evaluate(`({ mode: document.getElementById('hearthGroupEditor').dataset.mode, title: document.getElementById('hearthGroupEditorTitle').textContent,
  members: [...document.querySelectorAll('#hearthGroupViewMembers .hearth-group-view-person-name')].map(el => el.textContent),
  saved: document.getElementById('hearthGroupEditorSaved').textContent, savedRole: document.getElementById('hearthGroupEditorSaved').getAttribute('role') })`);
check('Renaming and adding by hand lands, and the sheet shows the group as it is now, saying so inside it', edited.mode === 'view' && edited.title === 'Technical Cofounders'
  && JSON.stringify(edited.members) === '["Daniel Chen","Kevin Wu","Sarah Park"]' && edited.saved === 'Saved.' && edited.savedRole === 'status', edited);
await evaluate(`document.getElementById('hearthGroupViewEdit').click()`); await sleep(300);
await evaluate(`document.getElementById('hearthGroupEditorArchive').click()`); await sleep(300);
const deleteAsk = await evaluate(`({ question: document.getElementById('hearthGroupDeleteQuestion').textContent, focused: document.activeElement === document.getElementById('hearthGroupDeleteQuestion'), stillThere: HearthGroups.find('Technical Cofounders').status })`);
check('Deleting by hand asks once, naming the group, before anything goes', deleteAsk.question === 'Delete Technical Cofounders?' && deleteAsk.focused && deleteAsk.stillThere === 'found', deleteAsk);
await evaluate(`document.getElementById('hearthGroupDeleteYes').click()`); await sleep(500);
const afterDelete = await shelf();
check('Deleting by hand takes the group away entirely and keeps its people',
  !afterDelete.some(group => group.name === 'Technical Cofounders') && !(await evaluate(`localStorage.getItem('hearth_groups_v1').includes('Technical Cofounders')`))
  && (await evaluate('["Daniel Chen","Kevin Wu","Sarah Park"].every(name => PEOPLE.some(p => p.name === name && !p.archived))')), afterDelete);
await evaluate(`(() => { const btn = document.getElementById('myFolksCreateGroup'); btn.click(); return true; })()`); await sleep(300);
await evaluate(`(() => { const name = document.getElementById('hearthGroupEditorName'); name.value = 'BYU Strategy People'; name.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('hearthGroupEditorSave').click(); return true; })()`);
await sleep(500);
const empty = await shelf();
check('A group can be made by hand with only a name, and an empty one shows no zero', empty.some(group => group.name === 'BYU Strategy People'
  && !Number.isFinite(group.count) && group.members === 'No one in it yet'), empty);

/* ── Without the rules file, nothing is lost ─────────────────────────────────────────
   If js/domain/person-groups.js ever fails to install, the app must still open, and a write
   that passes through the groups — deleting a person closes their memberships — must put back
   what was stored rather than an empty list. The file is kept from installing by making the
   name it installs under unwritable before any page script runs. */
scenario('Without the rules file, nothing is lost');
await evaluate(`HearthGroups.addPersonToGroups(PEOPLE.find(p => p.name === 'Jake Wong').id, [{ name: 'Startup Network' }]); true`);
const beforeFallback = await stored();
const blockRules = await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `Object.defineProperty(window, 'HearthPersonGroups', { value: undefined, writable: false, configurable: false });`
});
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready('window.HearthIntelligence && window.HearthCalendarStack');
const fallback = await evaluate(`(() => {
  const rulesAbsent = window.HearthPersonGroups === undefined && window.HearthGroups === null;
  go('circle'); renderCircle();
  const cards = document.querySelectorAll('#screen-circle .hearth-group-card').length;
  const jake = PEOPLE.find(p => p.name === 'Jake Wong');
  const deleted = deletePersonCascade(jake.id);
  return { rulesAbsent, cards, deleted, jakeId: String(jake.id), stored: JSON.parse(localStorage.getItem('hearth_groups_v1') || '{"groups":[]}').groups };
})()`);
check('Without the rules file the app opens and still shows the groups as they were stored', fallback.rulesAbsent && fallback.cards === beforeFallback.length, fallback);
check('Deleting a person then closes only their memberships; the groups are written back, not emptied',
  fallback.deleted === true && fallback.stored.length === beforeFallback.length
  && fallback.stored.every(group => !group.memberships.some(m => m.removedAt === null && String(m.personId) === fallback.jakeId))
  && fallback.stored.some(group => group.name === 'Startup Network'), fallback.stored.map(group => group.name));
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: blockRules.identifier });
await send('Page.navigate', { url: appURL });
await sleep(1200);
await ready();
const recovered = await stored();
check('With the rules file back, every group is there, and Jake is in none of them',
  JSON.stringify(recovered.map(group => group.name).sort()) === JSON.stringify(beforeFallback.map(group => group.name).sort())
  && recovered.every(group => !group.members.includes(fallback.jakeId)), recovered);

/* ── The page still behaves like a page ─────────────────────────────────────────────── */
scenario('Nothing broke around it');
await evaluate(`localStorage.setItem('fireside_theme', 'day'); document.body.dataset.theme = 'day'; true`);
await shelf();
await shot('day');
const overflow = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 })`);
check('No horizontal overflow at 390px', overflow.wide === false, overflow);
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true, screenWidth: 320, screenHeight: 568 });
await sleep(400);
await openGroupCard('Startup Network');
const narrow = await evaluate(`({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 })`);
check('No horizontal overflow at 320px, with a group open', narrow.wide === false, narrow);
await shot('narrow');
await evaluate('closeHearthGroupEditor()');
await evaluate(`(() => { localStorage.removeItem('hearth_intelligence_endpoint_v1'); localStorage.removeItem('hearth_conversation_consent_v1'); return true; })()`);

const consoleTrouble = runtimeEvents
  .filter(event => event.method === 'Runtime.exceptionThrown'
    || (event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error'))
  .map(event => event.params?.exceptionDetails?.exception?.description || event.params?.entry?.text || JSON.stringify(event.params).slice(0, 300));
check('Nothing threw and nothing was logged as an error across every scenario', consoleTrouble.length === 0, consoleTrouble.slice(0, 10));

await send('Page.captureScreenshot', { format: 'png' })
  .then(result => fs.writeFileSync(screenshotPath, Buffer.from(result.data, 'base64')))
  .catch(() => {});
const report = { passed: checks.every(item => item.passed), scenarios, checks, screenshotPath, ownTab: !!ownTab };
console.log(JSON.stringify(report, null, 2));
socket.close();
if (ownTab) { try { await fetch(`${chromeEndpoint}/json/close/${ownTab.id}`); } catch (e) {} }
releaseBrowserLock();
if (!report.passed) process.exitCode = 1;
