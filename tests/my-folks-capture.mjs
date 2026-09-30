/* People capture: the user talks naturally about someone, and Hearth identifies them, makes sure
   they are in My Folks, keeps what was said about them, and says only what it actually kept — in
   its natural voice, and never in the phone's own.

   The owner's scenarios A–J (2026-09-28), the two end-to-end cases from the same brief, and the
   guarantees around them: no bulk import from Contacts, no duplicate people, a contact linked to
   the person already in My Folks rather than copied, the realtime voice out of the path, and no
   Apple voice anywhere.

   The real runtime, adapter, kernel, stores and identity stack, in the app's own module list —
   without the realtime module, as the app now loads it. What is scripted is only the model's
   reading of a sentence, written the way the instructions ask it to read one; everything after
   that is Hearth, and is what these assertions are about. Nothing here can reach OpenAI: the
   offline guard is loaded with the test world, and every request goes to a scripted stand-in. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider, SEED_PEOPLE } from './support/hearth-world.mjs';
import { voiceBench, fakeSpeechPlugin, until, sleep } from './support/voice-bench.mjs';
import { offlineGuard } from './support/offline-guard.mjs';

const require = createRequire(import.meta.url);
const Instructions = require('../js/agent/hearth-instructions.js');

const plain = value => JSON.parse(JSON.stringify(value));
const receiptsIn = body => (body.input || []).filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
const lastReceipt = body => receiptsIn(body).slice(-1)[0] || null;
const situationOf = body => (body.input || [])
  .filter(item => item.role === 'system' || item.role === 'developer')
  .map(item => (typeof item.content === 'string' ? item.content : JSON.stringify(item.content)))
  .join('\n');
const call = (name, args) => ({ toolCalls: [{ name, arguments: args }] });
const calls = (...list) => ({ toolCalls: list.map(([name, args]) => ({ name, arguments: args })) });
const DAY = 24 * 60 * 60 * 1000;
const recently = () => new Date(Date.now() - 60 * 1000).toISOString();

const DANIEL_KIM = { contactId: 'c-daniel-kim', name: 'Daniel Kim', organization: 'Adobe', phone: '+1 801 555 0141', email: 'daniel.kim@adobe.example' };
const ONE_DANIEL = () => ([
  DANIEL_KIM,
  { contactId: 'c-carly', name: 'Carly Nguyen', organization: 'Qualtrics', phone: '+1 801 555 0150' }
]);
const THREE_DANIELS = () => ([
  DANIEL_KIM,
  { contactId: 'c-daniel-lewis', name: 'Daniel Lewis', organization: 'Qualtrics', phone: '+1 801 555 0142' },
  { contactId: 'c-daniel-zhang', name: 'Daniel Zhang', organization: 'BYU', phone: '+1 801 555 0143' }
]);
/* Daniel Kim already in My Folks, linked to his contact, as a promotion leaves him. */
const WITH_DANIEL = () => ([
  ...SEED_PEOPLE(),
  { id: 40, name: 'Daniel Kim', cat: 'professional', details: [], contactId: 'c-daniel-kim', identities: [{ provider: 'apple_contacts', providerId: 'c-daniel-kim', linkedAt: 1 }] }
]);

function bench({ people = SEED_PEOPLE(), contacts = ONE_DANIEL(), provider, storage = null } = {}) {
  const world = createWorld({ provider, people, contacts, ...(storage ? { storage } : {}) });
  const named = name => world.roster().filter(person => person.name === name);
  const groups = () => JSON.parse(world.storage.get('hearth_groups_v1') || '{"version":1,"groups":[]}').groups.filter(group => group.state === 'active');
  const membersOf = name => {
    const group = groups().find(item => item.name === name);
    return group ? group.memberships.filter(membership => membership.removedAt === null).map(membership => String(membership.personId)).sort() : null;
  };
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const tool = async (name, args, sessionId = 'bench') => plain(await kernel.tools.execute({ name, arguments: args, contextRevision: kernel.context.getRevision() }, { sessionId }));
  const outcome = turnId => plain(world.intelligence.getTurnOutcome(turnId));
  return { world, named, groups, membersOf, tool, outcome };
}

const tones = outcome => (outcome?.lines || []).map(line => line.tone);

/* ── A. Already in My Folks ─────────────────────────────────────────────────────── */

test('A — "I met Daniel tonight", Daniel already in My Folks: that Daniel, updated; nobody new, not even by promoting his contact again', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => call('remember_life_context', { mutation_id: 'a-met', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    { text: 'Kept — you met Daniel Kim tonight.' }
  ]);
  const { world, named, tool } = bench({ people: WITH_DANIEL(), provider });
  const before = world.roster().length;

  const result = plain(await world.intelligence.send('I met Daniel tonight.'));
  assert.equal(result.ok, true);
  assert.equal(result.actions[0].value.status, 'resolved', 'My Folks is searched first, and he is there');
  assert.equal(result.actions[0].value.personId, '40');
  assert.equal(result.actions[0].value.identities, undefined, 'so Contacts is not even consulted');
  assert.equal(world.roster().length, before, 'nobody new');
  assert.equal(world.interactionsFor('40').length, 1);

  /* Even a model that brings his contact in again cannot make a second Daniel. */
  const again = await tool('promote_identity_to_person', { identity_key: 'apple_contacts:c-daniel-kim', reason: 'The user met him tonight' });
  assert.equal(again.value.status, 'already_linked');
  assert.equal(again.value.personId, '40');
  assert.equal(named('Daniel Kim').length, 1);
});

/* ── B. In Contacts, not in My Folks ────────────────────────────────────────────── */

test('B — "I met Daniel tonight", one Daniel in Contacts: brought into My Folks linked to his contact, with the meeting, and named in full', async () => {
  let identities = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => {
      identities = lastReceipt(body).value.identities;
      return call('promote_identity_to_person', { identity_key: identities.candidates[0].identity_key, reason: 'The user met him tonight' });
    },
    body => call('remember_life_context', { mutation_id: 'b-met', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    body => ({ text: `I added ${receiptsIn(body).find(receipt => receipt.value?.created)?.value.name} to My Folks and kept that you met tonight.` })
  ]);
  const { world, named, outcome } = bench({ provider });
  const before = world.roster().length;

  const result = plain(await world.intelligence.send('I met Daniel tonight.'));
  assert.equal(result.ok, true);
  assert.equal(identities.status, 'resolved');
  assert.equal(identities.via, 'first_name', 'only his first name was said');
  assert.equal(identities.strength, 'first_name');
  assert.match(identities.note, /do not ask first/, 'one contact by that name is who they mean — no permission question');
  assert.match(identities.note, /name them in full/, 'and the reply says which Daniel, so a wrong one is caught at once');

  const daniel = named('Daniel Kim');
  assert.equal(daniel.length, 1);
  assert.equal(world.roster().length, before + 1);
  assert.equal(daniel[0].contactId, 'c-daniel-kim', 'linked to his Apple contact by its stable identifier');
  assert.ok(daniel[0].identities.some(link => link.provider === 'apple_contacts' && link.providerId === 'c-daniel-kim'));
  assert.equal(world.interactionsFor(String(daniel[0].id)).length, 1);
  assert.equal(result.text, 'I added Daniel Kim to My Folks and kept that you met tonight.');
  assert.equal(tones(outcome(result.turnId)).includes('asked'), false, 'nothing was asked');
});

/* ── C. Several in Contacts ─────────────────────────────────────────────────────── */

test('C — "I met Daniel tonight", three Daniels in Contacts: nothing is guessed or written until the user says which, and then all of it lands', async () => {
  let identities = null;
  let answerSituation = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => {
      identities = lastReceipt(body).value.identities;
      // A model that tries to choose for the user. Hearth refuses it.
      return call('promote_identity_to_person', { identity_key: identities.candidates[0].identity_key, reason: 'The user met him tonight' });
    },
    { text: 'I have three Daniels in your contacts — Daniel Kim at Adobe, Daniel Lewis at Qualtrics, and Daniel Zhang at BYU. Which one did you meet?' },
    body => {
      answerSituation = situationOf(body);
      const key = (answerSituation.match(/Daniel Kim \(Adobe, identity_key (apple_contacts:[\w-]+)\)/) || [])[1] || 'none';
      return call('promote_identity_to_person', { identity_key: key, reason: 'The user met him tonight and said the one at Adobe' });
    },
    body => call('remember_life_context', { mutation_id: 'c-met', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    { text: 'Got it — Daniel Kim is in My Folks, with tonight’s meeting.' }
  ]);
  const { world, named } = bench({ contacts: THREE_DANIELS(), provider });
  const before = world.roster().length;

  const asked = plain(await world.intelligence.send('I met Daniel tonight.'));
  assert.equal(identities.status, 'ambiguous');
  assert.equal(identities.candidates.length, 3);
  assert.match(identities.note, /Do not choose one/);
  assert.equal(asked.actions[1].value.status, 'needs_user_choice', 'a contact picked from several before the user said which is refused');
  assert.equal(world.roster().length, before, 'no Daniel added');
  assert.equal(world.occurrences().length, 0, 'and no meeting written to anyone');

  await world.intelligence.send('The one at Adobe.');
  assert.match(answerSituation, /Waiting on the user's answer: which "Daniel" in their contacts they meant/);
  assert.match(answerSituation, /The user's words were: "I met Daniel tonight\."/, 'the request is held, so the answer finishes all of it');
  assert.equal(named('Daniel Kim').length, 1);
  assert.equal(named('Daniel Lewis').length + named('Daniel Zhang').length, 0, 'only the one chosen');
  assert.equal(world.interactionsFor(String(named('Daniel Kim')[0].id)).length, 1);
});

/* ── D. Nowhere at all ──────────────────────────────────────────────────────────── */

test('D — "I met Josh tonight", no Josh anywhere: a My Folks-only Josh, with the meeting, and no question', async () => {
  let identities = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Josh' }),
    body => {
      identities = lastReceipt(body).value.identities;
      return call('add_hearth_person', { name: 'Josh', reason: 'The user met him tonight' });
    },
    body => call('remember_life_context', { mutation_id: 'd-met', interactions: [{ person_refs: ['Josh'], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    { text: 'I added Josh to My Folks and kept that you met tonight.' }
  ]);
  const { world, named, outcome } = bench({ provider });

  const result = plain(await world.intelligence.send('I met Josh tonight.'));
  assert.equal(identities.status, 'unresolved', 'Hearth looked in Contacts and found nobody');
  assert.match(identities.note, /add them with add_hearth_person/);
  assert.match(identities.note, /without asking first/);
  const josh = named('Josh');
  assert.equal(josh.length, 1);
  assert.equal(josh[0].contactId, null, 'no contact behind him');
  assert.equal(josh[0].identities[0].provider, 'manual');
  assert.equal(world.interactionsFor(String(josh[0].id)).length, 1);
  assert.equal(tones(outcome(result.turnId)).includes('asked'), false);
});

test('D — a pronoun with nobody to point at is never added as a person', async () => {
  const { tool } = bench({ provider: scriptedProvider([{ text: 'ok' }]) });
  const found = await tool('resolve_person', { reference: 'him' });
  assert.equal(found.value.status, 'unresolved');
  assert.equal(found.value.identities.note, undefined, 'nothing tells the model to go and add "him"');
});

/* ── E. A fact ──────────────────────────────────────────────────────────────────── */

test('E — "Daniel works at Adobe": Daniel brought into My Folks, and the fact kept on him — as a fact, not the whole sentence', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel', clues: { organization: 'Adobe' } }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    body => call('remember_life_context', { mutation_id: 'e-fact', notes: [{ person_ref: lastReceipt(body).value.name, kind: 'fact', text: 'Works at Adobe' }] }),
    { text: 'Noted — Daniel Kim works at Adobe.' }
  ]);
  const { world, named } = bench({ provider });
  await world.intelligence.send('Daniel works at Adobe.');
  const daniel = named('Daniel Kim');
  assert.equal(daniel.length, 1);
  const facts = world.factsFor(String(daniel[0].id));
  assert.deepEqual(facts.map(note => [note.kind, note.text]), [['fact', 'Works at Adobe']]);
  assert.equal(world.interactionsFor(String(daniel[0].id)).length, 0, 'a fact is not a meeting');
});

/* ── F. A group ─────────────────────────────────────────────────────────────────── */

test('F — "Put Daniel under Startup People": the one Daniel, in the group; groups are labels, never copies', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => call('add_person_to_group', { person_id: String(lastReceipt(body).value.personId), groups: ['Startup People'] }),
    { text: 'Daniel Kim is in Startup People now.' },
    // Named rather than by id this time: the same resolver, the same Daniel.
    call('add_person_to_group', { person_ref: 'Daniel', groups: ['BYU', 'Software Engineers'] }),
    { text: 'And in BYU and Software Engineers.' }
  ]);
  const { world, named, membersOf } = bench({ people: WITH_DANIEL(), provider });
  const before = world.roster().length;
  await world.intelligence.send('Put Daniel under Startup People.');
  await world.intelligence.send('Also put him in BYU and Software Engineers.');
  assert.deepEqual(membersOf('Startup People'), ['40']);
  assert.deepEqual(membersOf('BYU'), ['40']);
  assert.deepEqual(membersOf('Software Engineers'), ['40']);
  assert.equal(named('Daniel Kim').length, 1);
  assert.equal(world.roster().length, before, 'three groups, one Daniel');
});

test('F — Daniel only in Contacts: brought in first, then grouped, as one person', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user wants him in Startup People' }),
    body => call('add_person_to_group', { person_id: String(lastReceipt(body).value.personId), groups: ['Startup People'] }),
    { text: 'Daniel Kim is in My Folks and Startup People now.' }
  ]);
  const { world, named, membersOf } = bench({ provider });
  await world.intelligence.send('Put Daniel under Startup People.');
  const daniel = named('Daniel Kim');
  assert.equal(daniel.length, 1);
  assert.deepEqual(membersOf('Startup People'), [String(daniel[0].id)]);
});

/* ── G. History is appended ─────────────────────────────────────────────────────── */

test('G — "I saw Daniel again tonight. We talked about Hearth.": a second interaction beside the first, which is untouched', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => call('remember_life_context', { mutation_id: 'g-first', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: new Date(Date.now() - 14 * DAY).toISOString(), channel: 'in_person', title: 'Met at the AI meetup' }] }),
    { text: 'Kept.' },
    call('resolve_person', { reference: 'Daniel' }),
    body => call('remember_life_context', { mutation_id: 'g-again', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Saw Daniel again', note: 'Talked about Hearth' }] }),
    { text: 'Kept that you saw Daniel Kim again and talked about Hearth.' }
  ]);
  const { world } = bench({ people: WITH_DANIEL(), provider });
  await world.intelligence.send('I met Daniel at the AI meetup two weeks ago.');
  const first = world.interactionsFor('40');
  assert.equal(first.length, 1);

  await world.intelligence.send('I saw Daniel again tonight. We talked about Hearth.');
  const history = world.interactionsFor('40');
  assert.equal(history.length, 2, 'appended, not overwritten');
  assert.deepEqual(history.map(item => item.title), ['Saw Daniel again', 'Met at the AI meetup'], 'newest first');
  assert.equal(history[0].intention, 'Talked about Hearth');
  const earlier = history.find(item => item.id === first[0].id);
  assert.deepEqual(earlier, first[0], 'the first meeting is exactly as it was');
});

/* ── H. Answering from what is stored ───────────────────────────────────────────── */

test('H — "What did I last talk to Daniel about?": answered from the stored interaction, newest first, note and all', async () => {
  let found = null;
  let context = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => calls(['get_recent_interactions', { person_id: String(lastReceipt(body).value.personId) }], ['get_person_context', { person_id: String(lastReceipt(body).value.personId) }]),
    body => {
      [found, context] = receiptsIn(body).slice(-2).map(receipt => receipt.value);
      return { text: `Last time you talked about ${found.interactions[0].note.replace(/^Talked about /, '')}.` };
    }
  ]);
  const { world, tool } = bench({ people: WITH_DANIEL(), provider });
  await tool('remember_life_context', { mutation_id: 'h-1', interactions: [{ person_refs: ['Daniel Kim'], occurred_at: new Date(Date.now() - 14 * DAY).toISOString(), channel: 'in_person', title: 'Met at the AI meetup', note: 'Talked about the meetup speakers' }] });
  await tool('remember_life_context', { mutation_id: 'h-2', interactions: [{ person_refs: ['Daniel Kim'], occurred_at: new Date(Date.now() - DAY).toISOString(), channel: 'in_person', title: 'Saw Daniel again', note: 'Talked about finding a technical cofounder' }] });

  const result = plain(await world.intelligence.send('What did I last talk to Daniel about?'));
  assert.deepEqual(found.interactions.map(item => item.note), ['Talked about finding a technical cofounder', 'Talked about the meetup speakers']);
  assert.equal(context.recentInteractions[0].note, 'Talked about finding a technical cofounder', 'the person read carries it too');
  assert.equal(result.text, 'Last time you talked about finding a technical cofounder.');
  assert.equal(result.actions.every(action => action.status === 'executed'), true);
  assert.equal(world.interactionsFor('40').length, 2, 'asking wrote nothing');
});

test('H — asking about someone only in Contacts brings them into My Folks, and says honestly that nothing is kept yet', async () => {
  let history = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Carly' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user asked what they last talked about' }),
    body => call('get_recent_interactions', { person_id: String(lastReceipt(body).value.personId) }),
    body => {
      history = lastReceipt(body).value;
      return { text: history.found ? 'You talked.' : 'I don’t have a conversation with Carly Nguyen yet. She’s in My Folks now, so the next one will be kept.' };
    }
  ]);
  const { world, named } = bench({ provider });
  const result = plain(await world.intelligence.send('What did I last talk to Carly about?'));
  assert.equal(named('Carly Nguyen').length, 1, 'brought up, so in My Folks');
  assert.equal(history.found, 0, 'and no conversation invented');
  assert.match(result.text, /don’t have a conversation with Carly Nguyen yet/);
});

/* ── I. No second confirmation ──────────────────────────────────────────────────── */

test('I — the instructions and every tool say it: a person the user brought up joins My Folks without "would you like me to add them?"', () => {
  const text = Instructions.CONVERSATION_INSTRUCTIONS;
  assert.match(text, /that person belongs in My Folks\. Bringing them up is the user's choice: never ask whether to add them\./);
  assert.match(text, /One contact by that name — even when the user said only a first name: that is who they mean/);
  assert.match(text, /Nobody in their contacts, or Hearth cannot see their contacts: add them with add_hearth_person/);
  assert.match(text, /Several people Hearth holds, or several contacts, by that name: ask which one/, 'identity is still asked about — membership never is');
  assert.doesNotMatch(text, /ask whether to add them to My Folks anyway/);
  assert.doesNotMatch(text, /say who you think it is and check first/);

  const { world } = bench({ provider: scriptedProvider([{ text: 'ok' }]) });
  const tools = world.globalObject.HearthAgent.getTools();
  const described = name => tools.find(item => item.name === name).description;
  assert.match(described('promote_identity_to_person'), /Do not ask first/);
  assert.match(described('add_hearth_person'), /without asking first/);
  assert.doesNotMatch(described('add_hearth_person'), /ask first whether to add them anyway/);
});

/* ── J. Contacts are a directory, not a roster ──────────────────────────────────── */

test('J — two thousand contacts make nobody a person in My Folks; one mention makes exactly one', async () => {
  const contacts = Array.from({ length: 2000 }, (_, index) => ({ contactId: `c-${index}`, name: `Person ${index} Example${index}`, phone: `+1 801 555 ${String(index).padStart(4, '0')}` }));
  contacts.push(DANIEL_KIM);
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' }),
    { text: 'Daniel Kim is in My Folks.' }
  ]);
  const { world } = bench({ contacts, provider });
  const people = world.roster().length;
  assert.equal(world.directory().indexed, 2001, 'the whole address book can be searched');
  assert.equal(people, SEED_PEOPLE().length, 'and none of it was imported');

  await world.intelligence.send('I met Daniel tonight.');
  assert.equal(world.roster().length, people + 1, 'exactly the one person brought up');
});

/* ── The two cases from the brief, end to end, spoken ───────────────────────────── */

const CASE_1 = 'I met Daniel tonight at the tech meetup. He’s a software engineer at Adobe. We talked about Hearth. Put him under Startup People.';

test('Case 1 — spoken: found, brought in, grouped, the meeting and the facts kept; the reply is composed after the writes, shown, and exactly that is voiced', async () => {
  const order = [];
  const inner = scriptedProvider([
    call('resolve_person', { reference: 'Daniel', clues: { organization: 'Adobe' } }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'Met him tonight at the tech meetup; the user wants him in Startup People' }),
    body => {
      const personId = String(lastReceipt(body).value.personId);
      return calls(
        ['add_person_to_group', { person_id: personId, groups: ['Startup People'] }],
        ['remember_life_context', {
          mutation_id: 'case-1',
          interactions: [{ person_refs: ['Daniel Kim'], occurred_at: recently(), channel: 'in_person', title: 'Met at the tech meetup', note: 'Talked about Hearth' }],
          notes: [
            { person_ref: 'Daniel Kim', kind: 'fact', text: 'Software engineer' },
            { person_ref: 'Daniel Kim', kind: 'fact', text: 'Works at Adobe' }
          ]
        }]
      );
    },
    body => {
      const all = receiptsIn(body);
      const landed = all.every(receipt => receipt.ok && receipt.value?.ok !== false);
      return { text: landed ? 'Got it. I added Daniel Kim to Startup People and saved that you met tonight at the tech meetup, that he’s a software engineer at Adobe, and that you talked about Hearth.' : 'Some of that didn’t go through.' };
    }
  ]);
  const provider = { requests: inner.requests, async fetch(url, options) { order.push('think'); return inner.fetch(url, options); } };
  const bench = voiceBench({
    provider, contacts: ONE_DANIEL(), plugin: fakeSpeechPlugin(),
    speech: body => { order.push('voice'); return { audio: new TextEncoder().encode(`hearth-voice:${body.input}`) }; }
  });
  await bench.say(CASE_1);
  await until(() => bench.plugin.spoken.length === 1, { what: 'the reply, in Hearth’s voice' });

  const world = bench.world;
  const daniel = world.roster().filter(person => person.name === 'Daniel Kim');
  assert.equal(daniel.length, 1, 'one Daniel');
  const id = String(daniel[0].id);
  assert.equal(daniel[0].contactId, 'c-daniel-kim');
  const groups = JSON.parse(world.storage.get('hearth_groups_v1')).groups.filter(group => group.state === 'active');
  assert.deepEqual(groups.map(group => [group.name, group.memberships.map(m => String(m.personId))]), [['Startup People', [id]]]);
  assert.deepEqual(world.factsFor(id).map(note => note.text).sort(), ['Software engineer', 'Works at Adobe']);
  const met = world.interactionsFor(id);
  assert.equal(met.length, 1);
  assert.equal(met[0].title, 'Met at the tech meetup');
  assert.equal(met[0].intention, 'Talked about Hearth');
  assert.equal(met[0].channel, 'in_person');

  const { reply } = bench.shown();
  assert.equal(reply, 'Got it. I added Daniel Kim to Startup People and saved that you met tonight at the tech meetup, that he’s a software engineer at Adobe, and that you talked about Hearth.');
  assert.deepEqual(bench.plugin.spoken, [reply], 'the voice says exactly the validated reply the screen shows');
  assert.equal(bench.transport.speechRequests[0].body.input, reply);
  assert.deepEqual(order, ['think', 'think', 'think', 'think', 'voice'], 'nothing is voiced until every write has come back and the reply is final');
  assert.deepEqual(bench.plugin.appleVoice, [], 'in Hearth’s natural voice, never the phone’s own');
  const outcome = plain(bench.g.HearthIntelligence.getTurnOutcome(bench.g.HearthIntelligence.getTranscript().at(-1).turnId));
  assert.deepEqual(outcome.lines.map(line => line.tone), ['kept', 'kept', 'kept', 'kept'], 'what was kept, from the receipts, beneath the reply');
});

test('Case 2 — spoken: "I saw Daniel again tonight and we talked about Hearth" lands on the Daniel already there, appended, and the reply is voiced', async () => {
  const bench = voiceBench({
    people: WITH_DANIEL(), contacts: ONE_DANIEL(),
    provider: scriptedProvider([
      call('resolve_person', { reference: 'Daniel' }),
      body => call('remember_life_context', { mutation_id: 'case-2', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Saw Daniel again', note: 'Talked about Hearth' }] }),
      body => ({ text: receiptsIn(body).at(-1).value.ok ? 'Kept — you saw Daniel Kim again tonight and talked about Hearth.' : 'That didn’t save.' })
    ])
  });
  const kernel = bench.g.HearthAgentKernelInstance;
  await kernel.tools.execute({ name: 'remember_life_context', arguments: { mutation_id: 'case-2-before', interactions: [{ person_refs: ['Daniel Kim'], occurred_at: new Date(Date.now() - 14 * DAY).toISOString(), channel: 'in_person', title: 'Met at the AI meetup' }] }, contextRevision: kernel.context.getRevision() }, { sessionId: 'bench' });
  const before = bench.world.roster().length;

  await bench.say('I saw Daniel again tonight and we talked about Hearth.');
  await until(() => bench.plugin.spoken.length === 1, { what: 'the reply, aloud' });
  assert.equal(bench.world.roster().length, before, 'the existing Daniel, no one new');
  assert.deepEqual(bench.world.interactionsFor('40').map(item => item.title), ['Saw Daniel again', 'Met at the AI meetup']);
  assert.deepEqual(bench.plugin.spoken, [bench.shown().reply]);
  assert.deepEqual(bench.plugin.appleVoice, []);
});

/* ── What the receipts say when a model recovers ────────────────────────────────── */

test('a write about someone not in My Folks yet says how to bring them in; once kept, no stale "Not saved" is left beneath the reply', async () => {
  let refused = null;
  const provider = scriptedProvider([
    // Straight to writing, before finding him: refused, with the way in.
    call('remember_life_context', { mutation_id: 'r-1', notes: [{ person_ref: 'Daniel', kind: 'fact', text: 'Works at Adobe' }] }),
    body => {
      refused = lastReceipt(body).value;
      return call('resolve_person', { reference: 'Daniel' });
    },
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    call('remember_life_context', { mutation_id: 'r-2', notes: [{ person_ref: 'Daniel Kim', kind: 'fact', text: 'Works at Adobe' }] }),
    { text: 'Daniel Kim works at Adobe — kept.' }
  ]);
  const { world, named, outcome } = bench({ provider });
  const result = plain(await world.intelligence.send('Daniel works at Adobe.'));
  assert.equal(refused.ok, false);
  assert.match(refused.message, /nobody in My Folks is called that yet\. Find them with resolve_person, bring them in/);
  assert.equal(world.factsFor(String(named('Daniel Kim')[0].id)).length, 1);
  const lines = outcome(result.turnId).lines;
  assert.equal(lines.some(line => line.tone === 'not_saved'), false, 'the part that was refused was kept a moment later');
  assert.ok(lines.some(line => line.text === 'About Daniel: Works at Adobe.'));
});

test('bringing someone in is not keeping what was said about them: a refused lunch that was never kept again still says "Not saved"', async () => {
  const provider = scriptedProvider([
    call('record_interaction', { mutation_id: 'lunch-1', person_refs: ['Daniel'], occurred_at: recently(), channel: 'in_person', title: 'Lunch' }),
    call('resolve_person', { reference: 'Daniel' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user had lunch with him' }),
    // The model stops here: Daniel is in My Folks now, and the lunch was never kept again.
    { text: 'Daniel Kim is in My Folks now.' }
  ]);
  const { world, named, outcome } = bench({ provider });
  const result = plain(await world.intelligence.send('I had lunch with Daniel.'));
  const daniel = named('Daniel Kim')[0];
  assert.ok(daniel, 'he was brought in');
  assert.equal(world.interactionsFor(String(daniel.id)).length, 0, 'the lunch was not kept');
  const lines = outcome(result.turnId).lines;
  assert.ok(lines.some(line => line.tone === 'not_saved' && /Daniel/.test(line.text)), `the receipt says so: ${JSON.stringify(lines)}`);
  assert.ok(lines.some(line => line.text === 'Daniel Kim is in My Folks now.'));
});

test('a group change for somebody not in My Folks yet is never "want me to add them?": no line once it is made, and said plainly when it is not', async () => {
  const opening = [
    call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup People'] }),
    call('resolve_person', { reference: 'Daniel' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user wants him in a group' })
  ];
  const run = async steps => {
    const setup = bench({ provider: scriptedProvider(steps) });
    const result = plain(await setup.world.intelligence.send('Put Daniel under Startup People.'));
    return { ...setup, result, got: setup.outcome(result.turnId) };
  };

  // Made again once he is in: the refusal on the way is not the user's business.
  const made = await run([...opening,
    body => call('add_person_to_group', { person_id: lastReceipt(body).value.personId, groups: ['Startup People'] }),
    { text: 'Daniel Kim is in Startup People now.' }]);
  assert.deepEqual(made.membersOf('Startup People'), [String(made.named('Daniel Kim')[0].id)]);
  assert.equal(made.got.lines.some(line => line.tone === 'not_saved' || /Want me to add/.test(line.text)), false, JSON.stringify(made.got.lines));

  // Brought in, but the group change never made again: said, without a reason that is no longer true.
  const halfway = await run([...opening, { text: 'Daniel Kim is in My Folks now.' }]);
  assert.equal(halfway.membersOf('Startup People'), null);
  assert.ok(halfway.got.lines.some(line => line.tone === 'not_saved' && line.text === 'Not saved: putting Daniel in Startup People.'), JSON.stringify(halfway.got.lines));

  // Never brought in: why, and still no question.
  const never = await run([opening[0], { text: 'Done.' }]);
  assert.ok(never.got.lines.some(line => line.text === 'Not saved: putting Daniel in Startup People — they aren’t in My Folks yet.'), JSON.stringify(never.got.lines));
  for (const each of [made, halfway, never]) assert.equal(/Want me to add/.test(each.got.text), false);
});

/* ── Duplicates, and linking a contact to the person already there ──────────────── */

const JOSH_PEOPLE = () => ([...SEED_PEOPLE(), { id: 50, name: 'Josh', cat: 'friends', details: [], identities: [{ provider: 'manual', providerId: '50', linkedAt: 1 }] }]);
const JOSH_CONTACTS = () => ([{ contactId: 'c-josh', name: 'Josh Park', organization: 'Google', phone: '+1 801 555 0160' }]);

test('a first-name-only person in My Folks may be the contact now named in full: asked, and on "yes" the contact is linked to them — one Josh', async () => {
  let duplicate = null;
  let sameBreath = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Josh Park' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    body => {
      duplicate = lastReceipt(body).value;
      // A model that decides for the user in the same breath. Refused.
      return call('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'Same Josh', same_person_id: '50' });
    },
    body => {
      sameBreath = lastReceipt(body).value;
      return { text: 'Is Josh Park the Josh already in My Folks, or someone new?' };
    },
    call('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'The user said it is the same Josh', same_person_id: '50' }),
    call('remember_life_context', { mutation_id: 'josh-fact', notes: [{ person_ref: 'Josh', kind: 'fact', text: 'Works at Google' }] }),
    { text: 'Linked — Josh works at Google.' }
  ]);
  const { world, named, outcome } = bench({ people: JOSH_PEOPLE(), contacts: JOSH_CONTACTS(), provider });
  const before = world.roster().length;

  await world.intelligence.send('Josh Park works at Google.');
  assert.equal(duplicate.status, 'possible_duplicate');
  assert.deepEqual(duplicate.candidates.map(candidate => candidate.name), ['Josh']);
  assert.match(duplicate.message, /same_person_id/);
  assert.equal(sameBreath.status, 'needs_user_choice', 'linking is the user’s answer, never the model’s guess');
  assert.equal(world.roster().length, before, 'nobody made while the question stands');

  const answered = plain(await world.intelligence.send('Yes, that’s the same Josh.'));
  assert.equal(world.roster().length, before, 'still one Josh');
  assert.equal(named('Josh Park').length, 0);
  const josh = named('Josh')[0];
  assert.equal(josh.contactId, 'c-josh', 'his contact is now linked to the Josh already in My Folks');
  assert.deepEqual(world.factsFor('50').map(note => note.text), ['Works at Google']);
  assert.ok(outcome(answered.turnId).lines.some(line => line.text === 'Josh is now linked to Josh Park in your contacts.'),
    'the receipt says what happened, in full: one person, now with their contact');
});

test('while Hearth is asking whether Josh Park is the Josh already in My Folks, nothing is kept about that Josh — however the model names him', async () => {
  const refused = [];
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Josh Park' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    // A model that keeps the fact on the Josh it already has, before the user has answered — by name, then by id.
    call('remember_life_context', { mutation_id: 'josh-early', notes: [{ person_ref: 'Josh', kind: 'fact', text: 'Works at Google' }] }),
    body => { refused.push(lastReceipt(body).value); return call('add_person_to_group', { person_id: '50', groups: ['Climbing'] }); },
    body => { refused.push(lastReceipt(body).value); return { text: 'Is Josh Park the Josh already in My Folks, or someone new?' }; }
  ]);
  const { world, membersOf, outcome } = bench({ people: JOSH_PEOPLE(), contacts: JOSH_CONTACTS(), provider });
  const before = world.roster().length;

  const result = plain(await world.intelligence.send('Josh Park works at Google.'));
  assert.deepEqual(world.factsFor('50'), [], 'nothing kept on the Josh already here');
  assert.equal(membersOf('Climbing'), null, 'no group made or changed');
  assert.equal(world.roster().length, before, 'and nobody made');
  assert.equal(refused[1].status, 'possible_duplicate');
  const lines = outcome(result.turnId).lines;
  assert.deepEqual(lines.filter(line => line.tone === 'asked').map(line => line.text), ['Is this the Josh already in My Folks, or someone new?'],
    'one question, asked once');
  assert.equal(lines.some(line => line.tone === 'kept'), false);
});

test('"yes, the same person" links the contact only to the person Hearth asked about — never to anyone else', async () => {
  let wrong = null;
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Josh Park' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    { text: 'Is Josh Park the Josh already in My Folks, or someone new?' },
    // Somebody Hearth never asked about: Jamie Rivera.
    call('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'The user said it is the same person', same_person_id: '1' }),
    body => {
      wrong = lastReceipt(body).value;
      return call('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'The user said it is the same Josh', same_person_id: '50' });
    },
    { text: 'Linked.' }
  ]);
  const { world, named } = bench({ people: JOSH_PEOPLE(), contacts: JOSH_CONTACTS(), provider });
  await world.intelligence.send('Josh Park works at Google.');
  await world.intelligence.send('Yes, same one.');
  assert.equal(wrong.status, 'needs_user_choice', 'a person Hearth did not ask about is not the answer to its question');
  assert.equal(world.roster().find(person => String(person.id) === '1').contactId, null, 'Jamie is untouched');
  assert.equal(named('Josh')[0].contactId, 'c-josh', 'the Josh it asked about is the one linked');
});

test('the same question answered "someone new" makes a second person, and only then', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Josh Park' }),
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user told Hearth where he works' }),
    { text: 'Is Josh Park the Josh already in My Folks, or someone new?' },
    call('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'The user said it is a different Josh', confirm_possible_duplicate: true }),
    { text: 'Josh Park is in My Folks too.' }
  ]);
  const { world, named } = bench({ people: JOSH_PEOPLE(), contacts: JOSH_CONTACTS(), provider });
  await world.intelligence.send('Josh Park works at Google.');
  assert.equal(named('Josh Park').length, 0);
  await world.intelligence.send('No, a different Josh.');
  assert.equal(named('Josh Park').length, 1);
  assert.equal(named('Josh').length, 1);
});

test('the add form’s own duplicate question is unchanged: the first-name rung is the conversation’s alone', () => {
  const { world } = bench({ people: JOSH_PEOPLE(), contacts: JOSH_CONTACTS() });
  const found = options => world.evaluate(`JSON.stringify(HearthIdentity.people.findExisting({ displayName: 'Josh Park' }${options ? `, ${options}` : ''}))`);
  assert.equal(found(''), 'null', 'the form asks about exact names, phones and emails only');
  assert.equal(JSON.parse(found('{ firstName: true }')).via, 'first_name');
});

test('a contact already linked to someone else is never moved onto another person', async () => {
  const people = [...JOSH_PEOPLE(), { id: 51, name: 'Josh Park', cat: 'friends', details: [], contactId: 'c-josh', identities: [{ provider: 'apple_contacts', providerId: 'c-josh', linkedAt: 1 }] }];
  const { tool, world } = bench({ people, contacts: JOSH_CONTACTS(), provider: scriptedProvider([{ text: 'ok' }]) });
  const linked = await tool('promote_identity_to_person', { identity_key: 'apple_contacts:c-josh', reason: 'The user said it is the same Josh', same_person_id: '50' }, 'unguarded-session');
  assert.equal(linked.value.ok, false);
  assert.equal(linked.value.status, 'identity_already_linked');
  assert.equal(world.roster().find(person => String(person.id) === '50').contactId, null);
});

/* ── The realtime voice is out of the path ──────────────────────────────────────── */

test('the app no longer loads the realtime voice, and Hearth’s conversation installs and answers without it', async () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(html.includes('realtime-agent.js'), false, 'not loaded by the app');
  assert.equal(html.includes('realtimeConsentSheet'), false, 'its consent sheet is gone');
  assert.equal(html.includes('hearthListeningLine'), false, 'and its listening line');

  const { world } = bench({ provider: scriptedProvider([{ text: 'Hello.' }]) });
  const g = world.globalObject;
  assert.equal(g.HearthRealtimeAgent, undefined, 'the realtime module is not in this Hearth, as it is not in the app');
  assert.equal(g.HearthAgent.isAvailable(), false);
  assert.equal(g.HearthAgent.configure({ transport: { connect() {} }, consent: { granted: true, version: g.HearthAgent.consentVersion } }), false, 'no transport can be given to it');
  assert.equal((await g.HearthAgent.start()).state, 'disabled');
  assert.equal(g.HearthAgent.isActive(), false);
  const answered = plain(await world.intelligence.send('Hi.'));
  assert.equal(answered.ok, true, 'the conversation never depended on it');
  assert.equal(answered.text, 'Hello.');
});

test('the obsolete "realtime voice isn’t available" line is gone from everything the app ships, and the center hearth opens the conversation', () => {
  const shipped = ['index.html', 'js/app.js', 'js/integrations/instant-capture.js', 'js/integrations/hearth-agent-bridge.js', 'js/integrations/conversation-surface.js']
    .map(file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  for (const source of shipped) {
    assert.doesNotMatch(source, /realtime voice isn[’']t available/i);
    assert.doesNotMatch(source, /Realtime voice is not available/);
  }
  const app = shipped[1];
  const dock = app.slice(app.indexOf('/* ── The hearth opens Hearth ──'), app.indexOf('/* ===== source: sheet dialog semantics'));
  assert.match(dock, /window\.openHearthConversation\(\{listen\}\)/, 'a tap opens the conversation, and a hold opens it listening');
  assert.doesNotMatch(dock, /HearthAgent/, 'and nothing in it reaches for the realtime agent');
});

/* ── The phone's own voice is not Hearth's ──────────────────────────────────────── */

test('no Hearth code can reach Apple’s synthesizer: not WebKit’s speechSynthesis, not the plugin', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith('.js') ? [`${dir}/${entry.name}`] : []));
  const root = new URL('../', import.meta.url).pathname;
  for (const file of walk(`${root}js`)) {
    const source = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(source, /speechSynthesis|SpeechSynthesisUtterance/, `${file.slice(root.length)} speaks with the device’s voice`);
    assert.doesNotMatch(source, /\.speak\(\{\s*text/, `${file.slice(root.length)} asks the plugin to synthesize`);
  }
  const swift = fs.readFileSync(`${root}ios/App/App/HearthQuickCapture.swift`, 'utf8');
  assert.doesNotMatch(swift, /AVSpeechSynthesizer|AVSpeechUtterance/);
});

test('the voice sample in the first meeting is Hearth’s own voice or nothing — never the device reading in its place', async () => {
  const Voice = require('../js/agent/hearth-voice.js');
  const spoken = [];
  globalThis.speechSynthesis = { speak: utterance => spoken.push(utterance), cancel() {}, getVoices: () => [] };
  globalThis.SpeechSynthesisUtterance = function Utterance(text) { this.text = text; };
  try {
    assert.equal(Voice.playback(), 'none', 'a device synthesizer is not a Hearth voice');
    const played = await Voice.speak('warm', 'Hey Tommy. Good to finally meet you.');
    assert.deepEqual({ ok: played.ok, reason: played.reason }, { ok: false, reason: 'unavailable' });
    assert.deepEqual(spoken, [], 'nothing was handed to the device’s voice');
  } finally {
    delete globalThis.speechSynthesis;
    delete globalThis.SpeechSynthesisUtterance;
  }
});

/* ── The conversation is the center hearth's door ───────────────────────────────── */

test('opened by a hold, the conversation listens at once; by a tap, it waits', async () => {
  const held = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false });
  held.g.openHearthConversation({ listen: true });
  await until(() => held.plugin.listening, { what: 'the microphone, opened by the hold' });
  assert.equal(held.el('conversationSpeechHint').textContent, 'Listening — tap to finish');

  const tapped = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false });
  tapped.g.openHearthConversation();
  await sleep(20);
  assert.equal(tapped.plugin.listening, false);
  assert.equal(tapped.plugin.calls.includes('startListening'), false);
});

/* An address is not the user's to give (2026-09-29): a Hearth without one says it cannot answer
   and asks for nothing. Their OK is theirs, and is still offered where they reached for it. */
test('not set up yet, the conversation says it cannot answer, never asks for an address, and nothing listens', async () => {
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false });
  bench.g.HearthIntelligence.configure({ endpoint: '' });
  let asked = 0;
  bench.g.prompt = () => { asked += 1; return null; };
  bench.g.openHearthConversation({ listen: true });
  await sleep(20);
  assert.equal(bench.plugin.calls.includes('startListening'), false, 'nothing is captured for a Hearth that cannot answer');
  assert.equal(bench.el('conversationNotice').textContent, 'Hearth isn’t connected yet, so it can’t answer you.');
  const setup = bench.el('conversationSetupAction');
  assert.equal(setup.hidden, true, 'no step is offered: there is nothing here the user could do');
  assert.equal(setup.dataset.convSetup, '');
  bench.dispatchDocument('click', { target: { closest: selector => (selector === '[data-conv-setup]' ? { getAttribute: () => 'address' } : null) }, preventDefault() {} });
  assert.equal(asked, 0, 'and nothing on the sheet asks for an address');

  bench.g.HearthIntelligence.configure({ endpoint: 'https://hearth.example/intelligence' });
  bench.g.HearthIntelligence.revokeConsent();
  bench.g.renderHearthConversation();
  assert.equal(setup.hidden, false);
  assert.equal(setup.textContent, 'Switch on');
  assert.equal(bench.el('conversationNotice').textContent, 'Hearth needs your OK before it reads what you write or say.');
  bench.g.HearthIntelligence.grantConsent();
  bench.g.renderHearthConversation();
  assert.equal(setup.hidden, true, 'gone once Hearth can answer');
});

test('the conversation carries the name the user gave their Hearth', () => {
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false, before: g => { g.HearthPersona = { getName: () => 'Andie', getVoiceId: () => 'warm' }; } });
  bench.g.openHearthConversation();
  assert.equal(bench.el('conversationTitle').textContent, 'Andie');
});

test('closing the conversation returns to whatever it was opened over: that sheet stays, with its scrim', () => {
  const baseClosed = [];
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false, before: g => { g.closeSheet = () => { baseClosed.push('everything'); }; } });
  const person = { id: 'sheet', classList: { contains: name => name === 'show' } };
  const original = bench.g.document.querySelectorAll?.bind(bench.g.document);
  bench.g.document.querySelectorAll = selector => (selector === '.sheet.show'
    ? [person, ...(bench.el('conversationSheet').classList.contains('show') ? [bench.el('conversationSheet')] : [])]
    : (original ? original(selector) : []));
  bench.el('overlay').classList.add('show');   // the person sheet's own scrim

  bench.g.openHearthConversation();
  assert.equal(bench.el('conversationSheet').classList.contains('show'), true);
  bench.g.closeSheet();   // the scrim tapped, Escape, or the sheet pulled down
  assert.equal(bench.el('conversationSheet').classList.contains('show'), false, 'the conversation closed');
  assert.deepEqual(baseClosed, [], 'and only the conversation: the sheet under it was left as it was');
  assert.equal(bench.el('overlay').classList.contains('show'), true, 'its scrim too');
  bench.g.closeSheet();
  assert.deepEqual(baseClosed, ['everything'], 'the next dismissal is that sheet’s own');
});

/* ── Nothing left the machine ───────────────────────────────────────────────────── */

test('nothing in this file tried to reach OpenAI or anywhere else', () => {
  assert.deepEqual(offlineGuard.ledger || [], []);
});
