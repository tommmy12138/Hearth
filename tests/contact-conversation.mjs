/* Telling Hearth about someone you met, and Hearth finding them in your phone.

   The whole path, from a sentence to what Hearth holds afterwards:

     conversation → interpreted tool calls → Apple Contacts search → identity resolution →
     one canonical Hearth Person → My Folks → groups, the meeting, facts, the promise →
     a reply that says only what the receipts prove

   The real runtime, the real OpenAI adapter, the real kernel, the real stores and the real
   identity stack, with a scripted model behind the wire. What is scripted is the model's
   reading of a sentence — including, on purpose, a model that tries to choose for the user or
   says it saved something it did not. Everything after that is Hearth, and is what these
   assertions are about: records and receipts, never wording, except where the wording is
   Hearth's own and is the thing being proven.

   `tests/live-intelligence-evals.mjs` asks the other question — whether a real model reads
   these sentences this way — and runs the moment a key exists. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider, SEED_PEOPLE } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
require('../js/domain/identity-registry.js');
const AppleContacts = require('../js/integrations/apple-contacts-provider.js');

const plain = value => JSON.parse(JSON.stringify(value));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/* An address book shaped like a networker's: one Brian Lee at Adobe, two Kevin Wus, Daniel
   Chen, two Alex Chens, and Jamie Rivera — who is also already someone Hearth holds. */
const NETWORK_CONTACTS = () => ([
  { contactId: 'c-brian', name: 'Brian Lee', organization: 'Adobe', phone: '+1 801 555 0110', email: 'brian.lee@adobe.example' },
  { contactId: 'c-daniel', name: 'Daniel Chen', phone: '+1 555 0100', email: 'daniel@example.com' },
  { contactId: 'c-kevin-byu', name: 'Kevin Wu', organization: 'BYU', phone: '555-0120', email: 'kwu@byu.example' },
  { contactId: 'c-kevin-q', name: 'Kevin Wu', organization: 'Qualtrics', phone: '555-0121', email: 'kevin.wu@qualtrics.example' },
  { contactId: 'c-alex-1', name: 'Alex Chen', organization: 'Northwind', phone: '555-0102' },
  { contactId: 'c-alex-2', name: 'Alex Chen', organization: 'Fathom', phone: '555-0103' },
  { contactId: 'c-jamie', name: 'Jamie Rivera', phone: '555-0105', email: 'jamie@example.com' }
]);

/* What a provider request carried back to the model. */
const receiptsIn = body => (body.input || []).filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
const lastReceipt = body => receiptsIn(body).slice(-1)[0] || null;
const situationOf = body => (body.input || [])
  .filter(item => item.role === 'system' || item.role === 'developer')
  .map(item => (typeof item.content === 'string' ? item.content : JSON.stringify(item.content)))
  .join('\n');
const userTurnsIn = body => (body.input || []).filter(item => item.role === 'user').map(item => String(item.content || ''));
const call = (name, args) => ({ toolCalls: [{ name, arguments: args }] });
const calls = (...list) => ({ toolCalls: list.map(([name, args]) => ({ name, arguments: args })) });

const recently = () => new Date(Date.now() - 60 * 1000).toISOString();
const nextWeek = () => new Date(Date.now() + 7 * DAY).toISOString();

function bench({ people = SEED_PEOPLE(), contacts = NETWORK_CONTACTS(), contactAccess = 'granted', contactCards = {}, provider, storage = null, realtime = false } = {}) {
  const world = createWorld({ provider, people, contacts, contactAccess, contactCards, realtime, ...(storage ? { storage } : {}) });
  const groups = () => JSON.parse(world.storage.get('hearth_groups_v1') || '{"version":1,"groups":[]}').groups.filter(group => group.state === 'active');
  const membersOf = name => {
    const group = groups().find(item => item.name === name);
    return group ? group.memberships.filter(m => m.removedAt === null).map(m => String(m.personId)).sort() : null;
  };
  const named = name => world.roster().filter(person => person.name === name);
  const outcomeOf = turnId => plain(world.intelligence.getTurnOutcome(turnId));
  return { world, groups, membersOf, named, outcomeOf };
}

/* ── Case A: one contact by that name ─────────────────────────────────────────────── */

const BRIAN = "I met Brian Lee tonight at the tech meetup. He works at Adobe as an iOS engineer and seemed interested in Hearth. Add him to Startup Network and Technical Cofounder Prospects. I told him I'd send him the demo next week.";

/* The sequence a competent model follows for BRIAN: find him, bring him in from Contacts, then
   group him and keep the moment in one go, then answer. The ids come only from the receipts. */
const brianScript = ({ reply = null } = {}) => [
  call('resolve_person', { reference: 'Brian Lee', clues: { organization: 'Adobe' } }),
  body => {
    const identity = lastReceipt(body)?.value?.identities?.candidates?.[0]?.identity_key || 'none';
    return call('promote_identity_to_person', { identity_key: identity, reason: 'Met him tonight at the tech meetup and wants him in Startup Network' });
  },
  body => {
    const personId = String(lastReceipt(body)?.value?.personId || 'none');
    return calls(
      ['add_person_to_group', { person_id: personId, groups: ['Startup Network', 'Technical Cofounder Prospects'] }],
      ['remember_life_context', {
        mutation_id: 'met-brian',
        notes: [
          { person_ref: 'Brian Lee', kind: 'fact', text: 'Works at Adobe as an iOS engineer' },
          { person_ref: 'Brian Lee', kind: 'observation', text: 'Seemed interested in Hearth' }
        ],
        interactions: [{ person_refs: ['Brian Lee'], occurred_at: recently(), channel: 'in_person', title: 'Met at the tech meetup' }],
        intentions: [{ person_ref: 'Brian Lee', kind: 'promise', owed_to_ref: 'Brian Lee', text: 'send him the Hearth demo', due_at: nextWeek(), completion_effect: 'non_interaction' }]
      }]
    );
  },
  body => ({ text: reply || (receiptsIn(body).every(receipt => receipt.ok && receipt.value?.ok !== false)
    ? 'Brian Lee is in My Folks now, in Startup Network and Technical Cofounder Prospects. I kept the meetup, what he does, and the demo you owe him next week.'
    : 'Some of that did not go through.') })
];

test('Case A — one Brian Lee in Contacts: found, brought in once, grouped, and the whole moment kept about him', async () => {
  const provider = scriptedProvider(brianScript());
  const { world, membersOf, named, outcomeOf } = bench({ provider });
  const rosterBefore = world.roster().length;

  const result = plain(await world.intelligence.send(BRIAN));
  assert.equal(result.ok, true);
  assert.deepEqual(result.actions.map(action => [action.tool, action.status]), [
    ['resolve_person', 'executed'], ['promote_identity_to_person', 'executed'],
    ['add_person_to_group', 'executed'], ['remember_life_context', 'executed']
  ]);

  /* The contact was the one Hearth searched, resolved, and made one person of. */
  const resolved = result.actions[0].value;
  assert.equal(resolved.status, 'unresolved', 'nobody Hearth held yet');
  assert.equal(resolved.identities.status, 'resolved');
  assert.equal(resolved.identities.candidates[0].identity_key, 'apple_contacts:c-brian');
  const brians = named('Brian Lee');
  assert.equal(brians.length, 1, 'one canonical Brian Lee');
  assert.equal(world.roster().length, rosterBefore + 1);
  const brian = brians[0];
  const brianId = String(brian.id);
  assert.equal(brian.contactId, 'c-brian', 'linked to his Apple contact');
  assert.ok(brian.identities.some(link => link.provider === 'apple_contacts' && link.providerId === 'c-brian'));

  /* Everything the sentence said is on that same person. */
  assert.deepEqual(membersOf('Startup Network'), [brianId]);
  assert.deepEqual(membersOf('Technical Cofounder Prospects'), [brianId]);
  const notes = world.factsFor(brianId).map(note => `${note.kind}:${note.text}`).sort();
  assert.deepEqual(notes, ['fact:Works at Adobe as an iOS engineer', 'observation:Seemed interested in Hearth']);
  const met = world.interactionsFor(brianId);
  assert.equal(met.length, 1);
  assert.equal(met[0].title, 'Met at the tech meetup');
  assert.equal(met[0].channel, 'in_person');
  const owed = world.commitmentsFor(brianId);
  assert.equal(owed.length, 1);
  assert.equal(owed[0].kind, 'promise');
  assert.equal(String(owed[0].owedToPersonId), brianId, 'owed to Brian, and about Brian');
  assert.equal(owed[0].dueAt, Date.parse(result.actions[3].arguments.intentions[0].due_at), 'due next week, as said');

  /* Every pass of this turn carried the sentence — the third is the one that groups him. */
  assert.equal(provider.requests.length, 4);
  provider.requests.forEach((body, index) => assert.ok(userTurnsIn(body).some(text => text.includes('Technical Cofounder Prospects')), `pass ${index + 1} could see what was asked`));

  /* What Hearth says it kept is read from the receipts. */
  assert.deepEqual(result.turn.groundingWarnings, []);
  assert.equal(result.turn.fromReceipts, false, 'the model’s reply was true, so it is the one shown');
  const outcome = outcomeOf(result.turnId);
  assert.deepEqual(outcome.lines.map(line => line.tone), ['kept', 'kept', 'kept', 'kept', 'kept']);
  assert.deepEqual(outcome.lines.map(line => line.text), [
    'Brian Lee is in My Folks now.',
    'Brian Lee is in Startup Network and Technical Cofounder Prospects now.',
    'Met at the tech meetup — today.',
    'About Brian: Works at Adobe as an iOS engineer · Seemed interested in Hearth.',
    `You told Brian you’d send him the Hearth demo — ${new Date(Date.now() + 7 * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`
  ]);

  /* And it is all still there on the next launch. */
  const relaunched = bench({ storage: world.storage, provider: scriptedProvider([{ text: 'ok' }]) });
  const after = relaunched.named('Brian Lee');
  assert.equal(after.length, 1);
  assert.deepEqual(relaunched.membersOf('Startup Network'), [brianId]);
  assert.equal(relaunched.world.interactionsFor(brianId).length, 1);
  assert.equal(relaunched.world.commitmentsFor(brianId).length, 1);
});

test('Case A — the contact’s own card comes across on promotion: photo, birthday, job title; never onto someone already here', async () => {
  const card = {
    photo: 'data:image/jpeg;base64,/9j/AAAA',
    contactOrganization: { company: 'Adobe', jobTitle: 'iOS Engineer', department: '' },
    contactBirthday: { year: 1996, month: 4, day: 12 },
    dates: [{ occ: 'Birthday', when: '1996-04-12', yearKnown: true, contactBirthday: { year: 1996, month: 4, day: 12 } }]
  };
  const people = [...SEED_PEOPLE(), { id: 6, name: 'Daniel Chen', cat: 'friends', details: [], contactId: 'c-daniel' }];
  const provider = scriptedProvider(brianScript());
  const { world, named } = bench({ provider, people, contactCards: { 'c-brian': card, 'c-daniel': { photo: 'data:image/jpeg;base64,/9j/BBBB' } } });

  await world.intelligence.send(BRIAN);
  const brian = JSON.parse(world.evaluate('JSON.stringify(PEOPLE.find(p => p.name === "Brian Lee"))'));
  assert.equal(brian.photo, card.photo);
  assert.equal(brian.contactOrganization.jobTitle, 'iOS Engineer');
  assert.deepEqual(brian.contactBirthday, card.contactBirthday);
  assert.equal(brian.dates[0].occ, 'Birthday');

  /* Daniel is already here, linked to his card. Bringing him in again finds him and changes
     nothing about him. */
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const again = plain(await kernel.tools.execute({ name: 'promote_identity_to_person', arguments: { identity_key: 'apple_contacts:c-daniel', reason: 'The user wants him in Startup Network' }, contextRevision: kernel.context.getRevision() }, { sessionId: 'bench' }));
  assert.equal(again.value.status, 'already_linked');
  assert.equal(again.value.personId, '6');
  assert.equal(named('Daniel Chen').length, 1, 'no second Daniel');
  assert.equal(JSON.parse(world.evaluate('JSON.stringify(PEOPLE.find(p => p.id === 6))')).photo, undefined, 'and nothing was written over him from the card');
});

test('Case A, existing person — someone already in My Folks and in Contacts is used as they are, never made twice', async () => {
  const people = [...SEED_PEOPLE(), { id: 6, name: 'Daniel Chen', cat: 'friends', details: [], contactId: 'c-daniel', phone: '+1 555 0100' }];
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Daniel Chen' }),
    body => call('add_person_to_group', { person_id: String(lastReceipt(body).value.personId), groups: ['Startup Network'] }),
    { text: 'Daniel Chen is in Startup Network now.' }
  ]);
  const { world, membersOf, named } = bench({ provider, people });
  const before = world.roster().length;
  const result = plain(await world.intelligence.send('Add Daniel Chen to Startup Network.'));
  assert.equal(result.actions[0].value.status, 'resolved', 'the Hearth Person wins over his contact card');
  assert.equal(result.actions[0].value.personId, '6');
  assert.deepEqual(membersOf('Startup Network'), ['6']);
  assert.equal(world.roster().length, before);
  assert.equal(named('Daniel Chen').length, 1);
});

/* ── Case B: two contacts with one name ───────────────────────────────────────────── */

const KEVIN = "I met Kevin Wu tonight at the tech meetup. He's a CS student. Put him in Startup Network.";

test('Case B — two Kevin Wus: nothing is written, Hearth will not let the model choose, and "the BYU one" finishes all of it', async () => {
  let answerSituation = '';
  let finishingSituation = '';
  let laterSituation = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Kevin Wu' }),
    /* A model that helpfully picks the first contact. */
    body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'Met him tonight at the tech meetup' }),
    body => {
      const value = lastReceipt(body)?.value;
      return { text: `I found two Kevin Wus in your contacts — ${value.candidates.map(c => `one at ${c.organization}`).join(' and ')}. Which one?` };
    },
    /* The answer turn. The receipts from the first turn are gone; Hearth's situation is all
       this call has to go on — the candidates with their keys, and the user's own sentence. */
    body => {
      answerSituation = situationOf(body);
      const key = (answerSituation.match(/Kevin Wu \(BYU, identity_key (apple_contacts:[\w-]+)\)/) || [])[1] || 'none';
      return call('promote_identity_to_person', { identity_key: key, reason: 'Met him tonight at the tech meetup' });
    },
    body => {
      finishingSituation = situationOf(body);
      const personId = String(lastReceipt(body).value.personId);
      return calls(
        ['add_person_to_group', { person_id: personId, groups: ['Startup Network'] }],
        ['remember_life_context', {
          mutation_id: 'met-kevin',
          notes: [{ person_ref: 'Kevin Wu', kind: 'fact', text: 'CS student' }],
          interactions: [{ person_refs: ['Kevin Wu'], occurred_at: recently(), channel: 'in_person', title: 'Met at the tech meetup' }]
        }]
      );
    },
    { text: 'Kevin Wu from BYU is in My Folks and Startup Network, and I kept that you met tonight.' },
    body => { laterSituation = situationOf(body); return { text: 'Of course.' }; }
  ]);
  const { world, membersOf, named } = bench({ provider });
  const before = world.roster().length;

  const asked = plain(await world.intelligence.send(KEVIN));
  assert.deepEqual(asked.actions.map(action => [action.tool, action.status]), [['resolve_person', 'executed'], ['promote_identity_to_person', 'failed']]);
  assert.equal(asked.actions[0].value.identities.status, 'ambiguous');
  assert.deepEqual(asked.actions[0].value.identities.candidates.map(c => c.organization).sort(), ['BYU', 'Qualtrics']);
  assert.equal(asked.actions[1].value.status, 'needs_user_choice', 'the model cannot pick a contact out of several');
  assert.equal(world.roster().length, before, 'no Kevin made');
  assert.equal(membersOf('Startup Network'), null, 'no group started for a person nobody could name');
  assert.equal(world.state().notes.length + world.state().occurrences.length, 0, 'and nothing kept about either Kevin');
  assert.match(asked.text, /Which one\?$/);

  const answered = plain(await world.intelligence.send('The BYU one.'));
  assert.match(answerSituation, /Waiting on the user's answer: which "Kevin Wu" in their contacts they meant — Kevin Wu \(BYU, identity_key apple_contacts:c-kevin-byu\) or Kevin Wu \(Qualtrics, identity_key apple_contacts:c-kevin-q\)\./);
  assert.ok(answerSituation.includes(`The user's words were: "${KEVIN.replace(/"/g, "'")}"`), 'the whole request travels with the question');
  assert.deepEqual(answered.actions.map(action => [action.tool, action.status]), [
    ['promote_identity_to_person', 'executed'], ['add_person_to_group', 'executed'], ['remember_life_context', 'executed']
  ]);
  const kevins = named('Kevin Wu');
  assert.equal(kevins.length, 1);
  assert.equal(kevins[0].contactId, 'c-kevin-byu', 'the Kevin they chose');
  const kevinId = String(kevins[0].id);
  assert.deepEqual(membersOf('Startup Network'), [kevinId]);
  assert.deepEqual(world.factsFor(kevinId).map(note => note.text), ['CS student']);
  assert.equal(world.interactionsFor(kevinId).length, 1, 'the meeting from the first sentence, kept without being said again');
  /* Promoting him answered the question on the first pass; the passes after it still carry the
     request, so the rest of it can be finished. */
  assert.doesNotMatch(finishingSituation, /Waiting on the user's answer/);
  assert.ok(finishingSituation.includes(`Settled this turn: Earlier Hearth asked which "Kevin Wu" they meant, and this turn Kevin Wu (person id ${kevinId}) was chosen. If the user's latest message was their answer, carry out the rest of that earlier request`), finishingSituation);
  assert.ok(finishingSituation.includes(KEVIN.replace(/"/g, "'")));

  plain(await world.intelligence.send('Thanks!'));
  assert.doesNotMatch(laterSituation, /Waiting on the user's answer/, 'answered, so no longer held');
});

test('Case B — what the user said about him tells two contacts apart; a clue they did not say is ignored', async () => {
  const contacts = [
    { contactId: 'c-brian-a', name: 'Brian Lee', organization: 'Adobe', phone: '555-0130' },
    { contactId: 'c-brian-q', name: 'Brian Lee', organization: 'Qualtrics', phone: '555-0131' }
  ];
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Brian Lee', clues: { organization: 'Adobe' } }),
    { text: 'ok' },
    call('resolve_person', { reference: 'Brian Lee', clues: { organization: 'Adobe' } }),
    { text: 'Which Brian Lee?' }
  ]);
  const { world } = bench({ provider, contacts });

  const said = plain(await world.intelligence.send('I met Brian Lee tonight. He works at Adobe.'));
  const identities = said.actions[0].value.identities;
  assert.equal(identities.status, 'resolved', 'the user said Adobe, and one of them is at Adobe');
  assert.equal(identities.via, 'user_said_organization');
  assert.equal(identities.candidates[0].identity_key, 'apple_contacts:c-brian-a');

  const invented = plain(await world.intelligence.send('I met Brian Lee tonight.'));
  assert.equal(invented.actions[0].value.identities.status, 'ambiguous', 'Adobe is not in anything the user said this time');
  assert.match(invented.actions[0].value.cluesIgnored, /not in anything the user said/);
});

/* ── Case C: nobody by that name in Contacts ─────────────────────────────────────── */

test('Case C — nobody in Contacts: brought up, so added to My Folks at once — no "add them anyway?" — with all of it', async () => {
  let note = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Mateo Silva' }),
    body => {
      note = lastReceipt(body).value.identities.note;
      return call('add_hearth_person', { name: 'Mateo Silva', reason: 'Met him tonight; the user wants him in Startup Network' });
    },
    body => {
      const personId = String(lastReceipt(body).value.personId);
      return calls(
        ['add_person_to_group', { person_id: personId, groups: ['Startup Network'] }],
        ['remember_life_context', { mutation_id: 'met-mateo', interactions: [{ person_refs: ['Mateo Silva'], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }]
      );
    },
    { text: 'Mateo Silva is in My Folks and Startup Network now, with tonight’s meeting.' }
  ]);
  const { world, membersOf, named } = bench({ provider });

  const result = plain(await world.intelligence.send('I met Mateo Silva tonight. Add him to Startup Network.'));
  assert.equal(result.ok, true);
  assert.equal(result.actions[0].value.identities.status, 'unresolved', 'Hearth looked in Contacts and found nobody');
  /* What the model is told to do about that: add them, and not ask. */
  assert.match(note, /add them with add_hearth_person/);
  assert.match(note, /without asking first/);
  assert.doesNotMatch(note, /ask whether to add/i);

  const mateo = named('Mateo Silva');
  assert.equal(mateo.length, 1, 'in My Folks after one sentence');
  assert.equal(mateo[0].contactId, null, 'a Hearth-native person, with no contact behind him');
  assert.equal(mateo[0].identities[0].provider, 'manual');
  assert.deepEqual(membersOf('Startup Network'), [String(mateo[0].id)]);
  assert.equal(world.interactionsFor(String(mateo[0].id)).length, 1);
  /* Nothing is left waiting: there was no question. */
  assert.equal(world.intelligence.getTurnOutcome(result.turnId).lines.some(line => line.tone === 'asked'), false);
  const next = scriptedProvider([body => ({ text: situationOf(body) })]);
  world.provider.fetch = next.fetch;
  const after = plain(await world.intelligence.send('Thanks.'));
  assert.doesNotMatch(after.text, /Waiting on the user's answer/, 'no request is being held for an answer that was never asked for');
});

test('one person, one identity — a name the user’s contacts hold is refused as a new person, until the user says it is somebody else', async () => {
  const provider = scriptedProvider([
    call('add_hearth_person', { name: 'Brian Lee', reason: 'The user wants him in Startup Network' }),
    /* The same breath: a model that "confirms" on the user's behalf. */
    call('add_hearth_person', { name: 'Brian Lee', reason: 'The user wants him in Startup Network', confirm_not_in_contacts: true }),
    { text: 'Your contacts have Brian Lee at Adobe. Is that who you mean?' },
    call('add_hearth_person', { name: 'Brian Lee', reason: 'A different Brian Lee the user met tonight', confirm_not_in_contacts: true }),
    { text: 'Added.' }
  ]);
  const { world, named } = bench({ provider });

  const first = plain(await world.intelligence.send('Add Brian Lee to My Folks.'));
  assert.deepEqual(first.actions.map(action => action.value.status), ['in_contacts', 'in_contacts']);
  assert.equal(first.actions[0].value.candidates[0].identity_key, 'apple_contacts:c-brian', 'names the contact to bring in instead');
  assert.equal(named('Brian Lee').length, 0);

  const second = plain(await world.intelligence.send("No — a different Brian Lee, he's not in my phone."));
  assert.equal(second.actions[0].status, 'executed', 'honoured once the user has answered');
  const brians = named('Brian Lee');
  assert.equal(brians.length, 1);
  assert.equal(brians[0].contactId, null);
});

test('"someone new" is the user’s answer: a possible duplicate is not confirmed in the same breath as the question', async () => {
  const provider = scriptedProvider([
    call('add_hearth_person', { name: 'Ryan Patel', reason: 'The user met a Ryan Patel tonight' }),
    call('add_hearth_person', { name: 'Ryan Patel', reason: 'The user met a Ryan Patel tonight', confirm_possible_duplicate: true }),
    { text: 'You already have a Ryan Patel in My Folks. Is this someone new?' },
    call('add_hearth_person', { name: 'Ryan Patel', reason: 'A second Ryan Patel, met tonight', confirm_possible_duplicate: true }),
    { text: 'Added.' }
  ]);
  const { world, named } = bench({ provider });
  const first = plain(await world.intelligence.send('Add Ryan Patel to My Folks, I met him tonight.'));
  assert.deepEqual(first.actions.map(action => action.value.status), ['possible_duplicate', 'possible_duplicate']);
  assert.equal(named('Ryan Patel').length, 1);
  plain(await world.intelligence.send("He's someone new — a different Ryan."));
  assert.equal(named('Ryan Patel').length, 2, 'two people who share a name, because the user said so');
});

/* ── Two people Hearth already holds ───────────────────────────────────────────────── */

test('two Alexes in My Folks: the model cannot write about either until the user says which, however it names them', async () => {
  const people = [...SEED_PEOPLE(),
    { id: 7, name: 'Alex Chen', cat: 'professional', details: [], contactOrganization: { company: 'Northwind', jobTitle: '', department: '' } },
    { id: 8, name: 'Alex Rivera', cat: 'friends', details: [] }];
  let answerSituation = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Alex' }),
    /* Two ways of choosing for the user: by id, and by a full name they never said. */
    call('add_person_to_group', { person_id: '8', groups: ['Startup Network'] }),
    call('remember_life_context', { mutation_id: 'met-alex', interactions: [{ person_refs: ['Alex Rivera'], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    { text: 'Which Alex — Alex Chen from Northwind, or Alex Rivera?' },
    body => {
      answerSituation = situationOf(body);
      return calls(
        ['add_person_to_group', { person_id: '8', groups: ['Startup Network'] }],
        ['remember_life_context', { mutation_id: 'met-alex-2', interactions: [{ person_refs: ['Alex Rivera'], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }]
      );
    },
    { text: 'Alex Rivera is in Startup Network now.' }
  ]);
  const { world, membersOf } = bench({ provider, people });

  const asked = plain(await world.intelligence.send('I met Alex tonight. Put him in Startup Network.'));
  assert.equal(asked.actions[0].value.status, 'ambiguous');
  assert.equal(asked.actions[1].value.status, 'needs_user_choice', 'a person id is not an answer the user gave');
  assert.equal(asked.actions[2].value.ok, false);
  assert.equal(asked.actions[2].value.rejected[0].reason, 'unresolved_person', 'nor is a full name they never said');
  assert.equal(membersOf('Startup Network'), null);
  assert.equal(world.state().occurrences.length, 0);

  const answered = plain(await world.intelligence.send('Alex Rivera.'));
  assert.match(answerSituation, /which "Alex" they meant — Alex Chen \(person id 7, Northwind\) or Alex Rivera \(person id 8\)/);
  assert.deepEqual(answered.actions.map(action => action.status), ['executed', 'executed']);
  assert.deepEqual(membersOf('Startup Network'), ['8']);
  assert.equal(world.interactionsFor('8').length, 1);
  assert.equal(world.interactionsFor('7').length, 0);
});

test('a full name the user said is theirs to use, even in a turn that asked about a first name', async () => {
  const people = [...SEED_PEOPLE(),
    { id: 7, name: 'Alex Chen', cat: 'professional', details: [] },
    { id: 8, name: 'Alex Rivera', cat: 'friends', details: [] }];
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Alex' }),
    call('add_person_to_group', { person_id: '8', groups: ['Investors'] }),
    { text: 'Alex Rivera is in Investors now.' }
  ]);
  const { world, membersOf } = bench({ provider, people });
  const result = plain(await world.intelligence.send('Add Alex Rivera to Investors — the Alex I climb with.'));
  assert.equal(result.actions[1].status, 'executed');
  assert.deepEqual(membersOf('Investors'), ['8']);
});

/* ── Saying only what happened ─────────────────────────────────────────────────────── */

test('a reply claiming a write that did not land is replaced by what the receipts say', async () => {
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Ryan', groups: ['Startup Network'] }),
    { text: 'I’ve added Ryan to Startup Network.' }
  ]);
  const { world } = bench({ provider });
  const originalSafeSet = world.globalObject.hearthSafeSet;
  world.globalObject.hearthSafeSet = (key, value) => (key === 'hearth_groups_v1' ? false : originalSafeSet(key, value));

  const result = plain(await world.intelligence.send('Add Ryan to Startup Network.'));
  assert.equal(result.actions[0].status, 'failed');
  assert.equal(result.text, 'Not saved: the group change didn’t go through.');
  assert.equal(result.turn.fromReceipts, true);
  assert.equal(result.turn.modelText, 'I’ve added Ryan to Startup Network.', 'kept for review, never shown');
  assert.deepEqual(result.turn.groundingWarnings.map(warning => [warning.kind, warning.replaced]), [['claimed_success_after_failure', true]]);
  const transcript = world.intelligence.getTranscript();
  assert.equal(transcript[transcript.length - 1].text, result.text, 'what the conversation shows is the truth');
});

test('a reply claiming it saved something when nothing was written at all is replaced', async () => {
  const provider = scriptedProvider([{ text: 'I’ve added Brian to Startup Network.' }]);
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send('Add Brian to Startup Network.'));
  assert.equal(result.text, 'Nothing was saved just now.');
  assert.deepEqual(result.turn.groundingWarnings.map(warning => warning.kind), ['claimed_success_without_action']);
});

test('a failure the model recovered from in the same turn is not a false claim', async () => {
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Mateo', groups: ['Startup Network'] }),
    call('add_hearth_person', { name: 'Mateo', reason: 'The user wants him in Startup Network' }),
    body => call('add_person_to_group', { person_id: String(lastReceipt(body).value.personId), groups: ['Startup Network'] }),
    { text: 'I’ve added Mateo to My Folks and Startup Network.' }
  ]);
  const { world, membersOf } = bench({ provider, contactAccess: 'none' });
  const result = plain(await world.intelligence.send('Add Mateo to Startup Network.'));
  assert.deepEqual(result.actions.map(action => action.status), ['failed', 'executed', 'executed']);
  assert.equal(result.text, 'I’ve added Mateo to My Folks and Startup Network.', 'true, so shown');
  assert.deepEqual(result.turn.groundingWarnings, []);
  assert.equal(membersOf('Startup Network').length, 1);
});

test('a turn cut off after it wrote still says what it kept, and never "nothing was changed"', async () => {
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Ryan', groups: ['Startup Network'] }),
    { httpStatus: 503 }
  ]);
  const { world, membersOf } = bench({ provider });
  const result = plain(await world.intelligence.send('Add Ryan to Startup Network.'));
  assert.equal(result.ok, false);
  assert.equal(result.status, 'model_unavailable');
  assert.equal(result.saved, true);
  assert.equal(result.text, 'Ryan Patel is in Startup Network now.');
  assert.deepEqual(membersOf('Startup Network'), ['3']);
  const transcript = world.intelligence.getTranscript();
  assert.equal(transcript[transcript.length - 1].fromReceipts, true);
});

test('a turn that runs out of passes after writing says what it kept', async () => {
  const provider = scriptedProvider(body => (receiptsIn(body).length === 0
    ? call('add_person_to_group', { person_ref: 'Kelly', groups: ['Investors'] })
    : call('get_person_groups', { person_ref: 'Kelly' })));
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send('Add Kelly to Investors.'));
  assert.equal(result.status, 'round_trip_budget_exhausted');
  assert.equal(result.saved, true);
  assert.equal(result.text, 'Kelly Moore is in Investors now.');
});

test('a model that fails before anything is written leaves nothing claimed', async () => {
  const provider = scriptedProvider([{ httpStatus: 503 }]);
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send('Add Kelly to Investors.'));
  assert.equal(result.ok, false);
  assert.equal(result.saved, false);
  assert.equal(result.text, null);
  assert.equal(world.intelligence.getTranscript().filter(entry => entry.role === 'assistant').length, 0);
});

/* ── Coming back to someone, and asking about them ────────────────────────────────── */

test('later sentences about the same person land on the same person, and "engineers I met" finds him', async () => {
  const provider = scriptedProvider([
    ...brianScript(),
    call('resolve_person', { reference: 'Brian' }),
    body => {
      const personId = String(lastReceipt(body).value.personId);
      return call('remember_life_context', {
        mutation_id: 'lunch-brian',
        interactions: [{ person_refs: ['Brian'], occurred_at: recently(), channel: 'in_person', title: 'Lunch', note: 'Talked about Hearth' }],
        notes: [{ person_ref: 'Brian', kind: 'context', text: 'Might help with backend development', confidence: 'uncertain' }]
      });
    },
    { text: 'Kept.' },
    calls(
      ['list_people', { interaction_since: new Date(Date.now() - 14 * DAY).toISOString() }],
      ['search_hearth_context', { query: 'engineers' }]
    ),
    body => {
      const [people, found] = receiptsIn(body).map(receipt => receipt.value);
      const met = new Set(people.people.map(person => person.personId));
      const engineers = found.notes.filter(note => note.personIds.some(id => met.has(id)));
      return { text: engineers.length ? `You met ${people.people.filter(p => engineers.some(n => n.personIds.includes(p.personId))).map(p => p.name).join(', ')}.` : 'Nobody.' };
    }
  ]);
  const { world, named } = bench({ provider });
  await world.intelligence.send(BRIAN);
  const brianId = String(named('Brian Lee')[0].id);

  const lunch = plain(await world.intelligence.send('Had lunch with Brian today. We talked about Hearth and he might help with backend development.'));
  assert.equal(lunch.actions[1].status, 'executed');
  const timeline = world.interactionsFor(brianId).map(o => o.title).sort();
  assert.deepEqual(timeline, ['Lunch', 'Met at the tech meetup'], 'two moments on one person');
  assert.equal(world.interactionsFor(brianId).find(o => o.title === 'Lunch').intention, 'Talked about Hearth');
  assert.ok(world.factsFor(brianId).some(note => note.confidence === 'uncertain' && /backend/.test(note.text)), 'a hedge kept as a hedge');

  const asked = plain(await world.intelligence.send("Who were the engineers I've met recently?"));
  assert.equal(asked.text, 'You met Brian Lee.');
});

/* ── What the receipt module says, on its own ─────────────────────────────────────── */

test('the receipt never calls a question a failure, and names only what the receipt counted', () => {
  const Receipt = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) }).globalObject.HearthTurnReceipt;
  const outcome = Receipt.describeTurnOutcome([
    { tool: 'add_person_to_group', status: 'failed', arguments: { person_ref: 'Alex', groups: ['Investors'] }, value: { ok: false, status: 'ambiguous_person', reference: 'Alex', candidates: [{ personId: '7', name: 'Alex Chen', organization: 'Northwind' }, { personId: '8', name: 'Alex Rivera' }] } },
    { tool: 'remember_life_context', status: 'executed', arguments: { notes: [{ person_ref: 'Ryan', kind: 'fact', text: 'Works at Fathom' }, { person_ref: 'Jamie', kind: 'fact', text: 'Moved' }] },
      value: { ok: true, written: { notes: ['n1'], memories: [], intentions: [], interactions: [], aliases: [] }, rejected: [{ what: 'note', index: 1, reason: 'unresolved_person' }], questions: [], people: ['3'], closed: [] } },
    { tool: 'get_person_context', status: 'failed', value: null, error: 'Person not found' }
  ], { nameFor: id => ({ 3: 'Ryan Patel' })[id] || '', isRead: tool => tool === 'get_person_context' });
  assert.deepEqual(JSON.parse(JSON.stringify(outcome.lines)), [
    { tone: 'asked', text: 'Which Alex did you mean — Alex Chen (Northwind) or Alex Rivera?' },
    { tone: 'kept', text: 'About Ryan: Works at Fathom.' },
    { tone: 'not_saved', text: 'Not saved: what you said about Jamie — I couldn’t tell who that is.' }
  ]);
  assert.equal(outcome.keptSomething, true);
  assert.equal(outcome.text, 'About Ryan: Works at Fathom. Not saved: what you said about Jamie — I couldn’t tell who that is. Which Alex did you mean — Alex Chen (Northwind) or Alex Rivera?');
});

test('a local development address is accepted; any other plain-http address is not', () => {
  const { world } = bench({ provider: scriptedProvider([{ text: 'ok' }]) });
  const api = world.intelligence;
  assert.equal(api.configure({ endpoint: 'http://127.0.0.1:8787' }).ok, true);
  assert.equal(api.configure({ endpoint: 'http://localhost:8787/' }).ok, true);
  assert.equal(api.configure({ endpoint: 'http://192.168.1.20:8787' }).ok, false);
  assert.equal(api.configure({ endpoint: 'http://127.0.0.1.example.com' }).ok, false);
  assert.equal(api.configure({ endpoint: 'https://hearth.example/intelligence' }).ok, true);
});

/* ── Apple Contacts permission, at the provider ─────────────────────────────────────── */


/* The Capacitor plugin's four calls, with a permission the test can take away. */
function fakePlugin(initial = 'granted') {
  const calls = [];
  let permission = initial;
  const people = [
    { contactId: 'c-1', name: { display: 'Brian Lee' }, organization: { company: 'Adobe' }, phones: [{ number: '555-0110' }], emails: [] },
    { contactId: 'c-2', name: { display: 'Kevin Wu' }, organization: { company: 'BYU' }, phones: [], emails: [] }
  ];
  return {
    calls,
    set: value => { permission = value; },
    plugin: {
      async checkPermissions() { calls.push('check'); return { contacts: permission }; },
      async requestPermissions() { calls.push('request'); if (permission === 'prompt') permission = 'granted'; return { contacts: permission }; },
      async getContacts() { calls.push('list'); if (permission !== 'granted' && permission !== 'limited') throw new Error('denied'); return { contacts: people }; },
      async getContact({ contactId, projection }) { calls.push(`card:${contactId}:${Object.keys(projection).filter(key => projection[key]).join(',')}`); return { contact: people.find(entry => entry.contactId === contactId) || null }; }
    }
  };
}
const memoryStorage = () => { const map = new Map(); return { read: key => map.get(key) ?? null, write: (key, value) => { map.set(key, value); return true; } }; };

test('Contacts turned off in iOS Settings empties a fresh index on the next launch, and people Hearth holds are untouched', async () => {
  const device = fakePlugin('granted');
  let clock = 1_000_000;
  const provider = AppleContacts.createAppleContactsProvider({ getPlugin: () => device.plugin, storage: memoryStorage(), now: () => clock });
  assert.equal((await provider.refresh({ force: true })).count, 2);
  assert.equal(provider.canRead(), true);

  clock += 60 * 1000;   // a minute later: the index is fresh
  const stillGranted = await provider.refresh();
  assert.equal(stillGranted.refreshed, false, 'a fresh index is not re-read');
  assert.equal(device.calls.filter(call => call === 'list').length, 1);
  assert.equal(device.calls.at(-1), 'check', 'but permission is asked every time');

  device.set('denied');
  const revoked = await provider.refresh();
  assert.equal(revoked.ok, false);
  assert.equal(revoked.status, 'denied');
  assert.equal(provider.canRead(), false, 'Hearth stops recognising anyone at once');
  assert.equal(provider.identities().length, 0);
  assert.equal(provider.describe().indexed, 0);

  device.set('granted');
  const back = await provider.refresh();
  assert.equal(back.refreshed, true, 'granted again, the names are read again');
  assert.equal(back.count, 2);
});

test('a grant narrowed to some contacts is recorded as limited without re-reading, and a card is read with its photo', async () => {
  const device = fakePlugin('granted');
  const provider = AppleContacts.createAppleContactsProvider({ getPlugin: () => device.plugin, storage: memoryStorage(), now: () => 5_000_000 });
  await provider.refresh({ force: true });
  device.set('limited');
  const limited = await provider.refresh();
  assert.equal(limited.status, 'limited');
  assert.equal(provider.describe().limited, true, 'Hearth says it can see some, not all');
  await provider.detail('c-1');
  assert.match(device.calls.find(call => call.startsWith('card:c-1')), /image/, 'the one card being brought in is read with its photo');
});

test('with no Contacts bridge at all, a fresh index is left as it was', async () => {
  const provider = AppleContacts.createAppleContactsProvider({ getPlugin: () => null, storage: memoryStorage(), now: () => 9_000_000 });
  provider.seed([{ contactId: 'c-1', name: 'Brian Lee' }], { status: 'granted' });
  const result = await provider.refresh();
  assert.equal(result.ok, true);
  assert.equal(provider.canRead(), true);
});

/* ── The review's findings, each pinned ────────────────────────────────────────────── */

const ALEXES = () => ([...SEED_PEOPLE(),
  { id: 7, name: 'Alex Chen', cat: 'professional', details: [], contactOrganization: { company: 'Northwind', jobTitle: '', department: '' } },
  { id: 8, name: 'Alex Rivera', cat: 'friends', details: [] }]);

test('any tool that names a person by id is held to the same question — a plan, a name for them', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Alex' }),
    calls(
      ['propose_occurrence', { mutation_id: 'plan-alex', title: 'Coffee', person_ids: ['8'], start_date: new Date(Date.now() + 2 * DAY).toISOString() }],
      ['update_person_alias', { person_id: '8', alias: 'Al' }]
    ),
    { text: 'Which Alex?' }
  ]);
  const { world } = bench({ provider, people: ALEXES() });
  const result = plain(await world.intelligence.send('Plan coffee with Alex on Friday, and I call him Al.'));
  const [, plan, alias] = result.actions;
  assert.equal(plan.value.status, 'needs_user_choice');
  assert.equal(alias.value.status, 'needs_user_choice');
  assert.equal(world.occurrences().length, 0, 'no plan made with an Alex nobody chose');
  assert.deepEqual(JSON.parse(world.evaluate('JSON.stringify(PEOPLE.find(p => p.id === 8).aliases || [])')), []);
});

test('a busy turn never pushes its own questions out: the first one still guards the choice', async () => {
  const provider = scriptedProvider([
    calls(
      ['resolve_person', { reference: 'Kevin Wu' }],
      ['resolve_person', { reference: 'Mateo Silva' }],
      ['resolve_person', { reference: 'Nadia Park' }],
      ['resolve_person', { reference: 'Omar Haddad' }]
    ),
    body => call('promote_identity_to_person', { identity_key: receiptsIn(body)[0].value.identities.candidates[0].identity_key, reason: 'Met him tonight at the meetup' }),
    { text: 'Which Kevin Wu?' }
  ]);
  const { world, named } = bench({ provider });
  const result = plain(await world.intelligence.send('I met Kevin Wu, Mateo Silva, Nadia Park and Omar Haddad tonight.'));
  assert.equal(result.actions[4].value.status, 'needs_user_choice', 'the Kevin question outlived three more questions in the same turn');
  assert.equal(named('Kevin Wu').length, 0);
});

test('a turn that failed never showed its questions, so the next sentence is not read as an answer', async () => {
  let nextSituation = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Kevin Wu' }),
    { httpStatus: 503 },
    body => { nextSituation = situationOf(body); return { text: 'ok' }; }
  ]);
  const { world } = bench({ provider });
  const failed = plain(await world.intelligence.send(KEVIN));
  assert.equal(failed.ok, false);
  plain(await world.intelligence.send(KEVIN));
  assert.doesNotMatch(nextSituation, /Waiting on the user's answer/);
});

test('a reply Hearth composes in place of a false one still asks what the turn needed to ask', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Kevin Wu' }),
    { text: 'I’ve added Kevin to Startup Network.' }
  ]);
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send(KEVIN));
  assert.equal(result.turn.fromReceipts, true);
  assert.equal(result.text, 'Nothing was saved just now. Which Kevin Wu did you mean — Kevin Wu (BYU) or Kevin Wu (Qualtrics)?');
});

test('a true read-only answer is never replaced for sounding like a write', async () => {
  const provider = scriptedProvider([
    call('get_person_context', { person_id: '3' }),
    { text: 'I remembered you mentioned Ryan climbs — and I put together what you told me about him.' }
  ]);
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send('What do you know about Ryan?'));
  assert.equal(result.turn.fromReceipts, false);
  assert.deepEqual(result.turn.groundingWarnings, []);
});

test('the settled-question line leaves it to the model to judge whether the user was answering', async () => {
  let secondPass = '';
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Kevin Wu' }),
    { text: 'Which Kevin Wu — the BYU one or the Qualtrics one?' },
    body => call('promote_identity_to_person', { identity_key: (situationOf(body).match(/Kevin Wu \(Qualtrics, identity_key (apple_contacts:[\w-]+)\)/) || [])[1], reason: 'The user wants to call him about the lease' }),
    body => { secondPass = situationOf(body); return { text: 'Kept.' }; }
  ]);
  const { world } = bench({ provider });
  plain(await world.intelligence.send(KEVIN));
  plain(await world.intelligence.send('Remind me to call Kevin Wu from Qualtrics about the lease.'));
  assert.match(secondPass, /If their latest message was about something else, leave that earlier request alone\./);
});

test('voice has turns too: a contact picked out of several in the same spoken breath is refused, and allowed once the user has spoken', async () => {
  /* The realtime harness, loaded on purpose: the app no longer does (2026-09-28), but the turn
     guard it relies on is the same one every conversation uses. */
  const { world, named } = bench({ provider: scriptedProvider([{ text: 'ok' }]), realtime: true });
  const agent = world.globalObject.HearthAgent;
  let onEvent = null;
  const sent = [];
  agent.configure({
    transport: { async connect(options) { onEvent = options.onEvent; return { async send(message) { sent.push(message); }, async close() {} }; } },
    consent: { granted: true, version: agent.consentVersion }
  });
  await agent.start({ origin: 'test' });
  const tool = async (name, args) => {
    await onEvent({ type: 'tool.call', callId: `${name}-${sent.length}`, name, arguments: args, contextRevision: agent.getContext().revision });
    await new Promise(resolve => setImmediate(resolve));
    return JSON.parse(JSON.stringify(sent.filter(message => message.type === 'tool.result').pop().result));
  };

  await onEvent({ type: 'session.state', state: 'thinking' });   // the user finished speaking
  const found = await tool('resolve_person', { reference: 'Kevin Wu' });
  assert.equal(found.value.identities.status, 'ambiguous');
  const picked = await tool('promote_identity_to_person', { identity_key: found.value.identities.candidates[0].identity_key, reason: 'Met him tonight' });
  assert.equal(picked.value.status, 'needs_user_choice', 'the same spoken turn cannot choose');

  await onEvent({ type: 'speaking' });
  await onEvent({ type: 'listening' });
  await onEvent({ type: 'session.state', state: 'thinking' });   // the user answered
  const chosen = await tool('promote_identity_to_person', { identity_key: 'apple_contacts:c-kevin-byu', reason: 'Met him tonight; the user said the one at BYU' });
  assert.equal(chosen.value.ok, true);
  assert.equal(named('Kevin Wu').length, 1);
  await agent.stop();
});
