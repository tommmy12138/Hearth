/* Groups, as a conversation reaches them.

   `tests/person-groups.mjs` grades the store on its own. This grades everything between a
   sentence and that store: the tool boundary, the resolver, the tiers, the held question, and
   the whole loop — the real runtime, the real OpenAI adapter, the real kernel and the real
   stores, with a scripted model behind the wire that answers only from the receipts it was
   handed. What is scripted is the model's reading of the sentence. Everything after that is
   Hearth, and is what these assertions are about.

   The first half calls the tools directly, because what is graded there is the capability
   rather than any model's use of it. The second half is the path a spoken sentence actually
   takes:

     conversation → interpreted action → person resolution → group resolution → mutation →
     persistence → retrieval → conversational response

   Assertions are about records and receipts, never wording. A reply is only checked for the
   name the receipt carried, which is how "answered from stored data" is proven rather than
   assumed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, SEED_PEOPLE } from './support/hearth-world.mjs';

/* The seed Hearth, plus the people this feature is about. Two Jamies come from the seed; two
   Alexes are added here, one with a company, because a name shared inside the user's network
   is the ordinary case and the one that protects them from a membership filed under the wrong
   person. Daniel Chen is in Hearth and also in the user's contacts — the Hearth Person must win. */
const NETWORK_PEOPLE = () => ([
  ...SEED_PEOPLE(),
  { id: 6, name: 'Daniel Chen', cat: 'friends', details: [] },
  { id: 7, name: 'Alex Chen', cat: 'professional', details: [], contactOrganization: { company: 'Northwind', jobTitle: '', department: '' } },
  { id: 8, name: 'Alex Rivera', cat: 'friends', details: [] }
]);

/* Values made inside the sandbox carry its own prototypes; compared strictly, they need to be
   plain first. */
const plain = value => JSON.parse(JSON.stringify(value));

function bench({ people = NETWORK_PEOPLE(), storage = null, provider = scriptedProvider([{ text: 'unused' }]) } = {}) {
  const world = createWorld({ provider, people, ...(storage ? { storage } : {}) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = async (name, args = {}, sessionId = 'groups-bench') => JSON.parse(JSON.stringify(await kernel.tools.execute(
    { name, arguments: args, contextRevision: kernel.context.getRevision() }, { sessionId })));
  const stored = () => JSON.parse(world.storage.get('hearth_groups_v1') || '{"version":1,"groups":[]}').groups;
  const storedActive = () => stored().filter(group => group.state === 'active');
  const membersOf = name => {
    const group = storedActive().find(item => item.name === name);
    return group ? group.memberships.filter(m => m.removedAt === null).map(m => String(m.personId)).sort() : null;
  };
  return { world, kernel, call, stored, storedActive, membersOf };
}

/* ── Putting people in groups ─────────────────────────────────────────────── */

test('a name Hearth holds is put in the group, and a group that does not exist yet is started', async () => {
  const { world, call, storedActive, membersOf } = bench();
  const rosterBefore = world.roster().length;

  const added = await call('add_person_to_group', { person_ref: 'Daniel', groups: ['my Startup Network'] });
  assert.equal(added.ok, true);
  assert.equal(added.value.ok, true);
  assert.deepEqual(added.value.person, { personId: '6', name: 'Daniel Chen' }, 'the first name reached the Daniel Hearth holds');
  assert.deepEqual(added.value.added.map(group => [group.name, group.created, group.memberCount]), [['Startup Network', true, 1]],
    'started under the name, without the user’s "my"');

  assert.deepEqual(storedActive().map(group => group.name), ['Startup Network']);
  assert.deepEqual(membersOf('Startup Network'), ['6'], 'the membership is in storage, not only in memory');
  assert.equal(world.roster().length, rosterBefore, 'and nobody new was made to get there');
});

test('any spelling of a group is that group, and one membership stays one', async () => {
  const { call, stored, membersOf } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] });
  const again = await call('add_person_to_group', { person_ref: 'Daniel Chen', groups: ['startup network', '  STARTUP   NETWORK '] });

  assert.equal(again.value.ok, true);
  assert.equal(again.value.changed, false, 'nothing to write');
  assert.deepEqual(again.value.added, []);
  assert.deepEqual(again.value.alreadyMember.map(group => group.name), ['Startup Network']);
  assert.equal(stored().length, 1, 'still one group');
  const record = stored()[0];
  assert.equal(record.memberships.length, 1, 'still one membership record');
  assert.deepEqual(membersOf('Startup Network'), ['6']);
});

test('one sentence can put someone in several groups, and several people can share one', async () => {
  const { call, membersOf } = bench();
  const kelly = await call('add_person_to_group', { person_ref: 'Kelly', groups: ['Investors', 'Startup Network'] });
  assert.deepEqual(kelly.value.added.map(group => [group.name, group.created]), [['Investors', true], ['Startup Network', true]]);

  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] });
  await call('add_person_to_group', { person_ref: 'Ryan', groups: ['Startup Network'] });

  assert.deepEqual(membersOf('Startup Network'), ['3', '4', '6']);
  assert.deepEqual(membersOf('Investors'), ['4']);

  const hers = await call('get_person_groups', { person_ref: 'Kelly' });
  assert.deepEqual(hers.value.groups.map(group => group.name), ['Investors', 'Startup Network']);

  const members = await call('get_group_members', { group: 'startup network' });
  assert.equal(members.value.found, true);
  assert.deepEqual(members.value.members.map(person => person.name), ['Daniel Chen', 'Kelly Moore', 'Ryan Patel'], 'alphabetical, with person ids');
  assert.ok(members.value.members.every(person => person.personId));
  assert.equal(members.value.totalMembers, 3);
});

test('a first name is resolved to the person Hearth holds, never made into a second one', async () => {
  const { world, call, membersOf } = bench();
  const before = world.roster().map(person => person.id);
  await call('add_person_to_group', { person_ref: 'Ryan', groups: ['AI Founders'] });
  assert.deepEqual(world.roster().map(person => person.id), before);
  assert.deepEqual(membersOf('AI Founders'), ['3']);
});

/* ── When the person is not clear ─────────────────────────────────────────── */

test('two people with one name is a question: nothing is written until the user says which', async () => {
  const { world, call, stored, membersOf } = bench();
  const rosterBefore = world.roster().length;

  const asked = await call('add_person_to_group', { person_ref: 'Alex', groups: ['Investors'] });
  assert.equal(asked.value.ok, false);
  assert.equal(asked.value.status, 'ambiguous_person');
  assert.deepEqual(asked.value.candidates.map(candidate => [candidate.personId, candidate.name]), [['7', 'Alex Chen'], ['8', 'Alex Rivera']]);
  assert.equal(asked.value.candidates[0].organization, 'Northwind', 'with what tells them apart');
  assert.deepEqual(asked.value.groups, ['Investors'], 'and the request it is holding');
  assert.equal(stored().length, 0, 'no group was started for a person nobody could name');
  assert.equal(world.roster().length, rosterBefore);

  const answered = await call('add_person_to_group', { person_id: '8', groups: ['Investors'] });
  assert.equal(answered.value.ok, true);
  assert.deepEqual(membersOf('Investors'), ['8'], 'the Alex the user chose, and only that one');
});

test('somebody Hearth does not hold is never made by a group tool; the way to hold them is named', async () => {
  const { world, call, stored, membersOf } = bench();

  const unknown = await call('add_person_to_group', { person_ref: 'Kevin Wu', groups: ['Technical Cofounder Prospects'] });
  assert.equal(unknown.value.ok, false);
  assert.equal(unknown.value.status, 'unknown_person');
  assert.match(unknown.value.message, /add_hearth_person/);
  assert.equal(stored().length, 0);
  assert.equal(world.roster().some(person => person.name === 'Kevin Wu'), false);

  const held = await call('add_hearth_person', { name: 'Kevin Wu', reason: 'The user met him tonight and wants him in Technical Cofounder Prospects' });
  assert.equal(held.value.ok, true);
  const joined = await call('add_person_to_group', { person_id: held.value.personId, groups: ['Technical Cofounder Prospects'] });
  assert.equal(joined.value.ok, true);
  assert.deepEqual(membersOf('Technical Cofounder Prospects'), [String(held.value.personId)]);
  assert.equal(world.roster().filter(person => person.name === 'Kevin Wu').length, 1, 'one Kevin Wu, a Hearth-native person');
  assert.deepEqual(world.roster().find(person => person.name === 'Kevin Wu').identities, [{ provider: 'manual', providerId: String(held.value.personId), linkedAt: world.roster().find(person => person.name === 'Kevin Wu').identities[0].linkedAt }],
    'held by Hearth itself, with no contact required');
});

test('a name the user’s contacts know is offered as who they might mean, so one identity is kept', async () => {
  const { world, call, membersOf } = bench();
  const unknown = await call('add_person_to_group', { person_ref: 'Eric Zhang', groups: ['Startup Network'] });
  assert.equal(unknown.value.status, 'unknown_person');
  const identity = unknown.value.identities?.candidates?.[0];
  assert.equal(identity?.name, 'Eric Zhang');

  const promoted = await call('promote_identity_to_person', { identity_key: identity.identity_key, reason: 'The user wants him in their Startup Network' });
  assert.equal(promoted.value.ok, true);
  await call('add_person_to_group', { person_id: promoted.value.personId, groups: ['Startup Network'] });
  assert.deepEqual(membersOf('Startup Network'), [String(promoted.value.personId)]);
  assert.equal(world.roster().find(person => person.name === 'Eric Zhang').contactId, 'c-eric', 'linked to the contact, not a second copy of it');
});

/* ── When the group is not clear ──────────────────────────────────────────── */

test('a name close to a group the user has is a question, and "it is a new one" is an answer', async () => {
  const { call, stored, membersOf } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Technical Cofounder Prospects'] });

  const close = await call('add_person_to_group', { person_ref: 'Ryan', groups: ['Cofounder Prospects', 'Startup Network'] });
  assert.equal(close.value.ok, false);
  assert.equal(close.value.status, 'similar_group');
  assert.deepEqual(close.value.similar.map(group => group.name), ['Technical Cofounder Prospects']);
  assert.equal(stored().length, 1, 'nothing written — not even the group that was not in question');

  const meant = await call('add_person_to_group', { person_ref: 'Ryan', groups: ['Technical Cofounder Prospects', 'Startup Network'] });
  assert.equal(meant.value.ok, true);
  assert.deepEqual(membersOf('Technical Cofounder Prospects'), ['3', '6']);

  const fresh = await call('add_person_to_group', { person_ref: 'Kelly', groups: ['Cofounder Prospects'], confirm_new_group: true });
  assert.equal(fresh.value.ok, true);
  assert.deepEqual(fresh.value.added.map(group => [group.name, group.created]), [['Cofounder Prospects', true]]);
});

/* ── Taking people out, renaming, deleting ────────────────────────────────── */

test('taking someone out narrows a shared name to whoever is in that group', async () => {
  const { world, call, membersOf } = bench();
  await call('add_person_to_group', { person_id: '2', groups: ['Cofounder Prospects'] });
  await call('add_person_to_group', { person_id: '6', groups: ['Cofounder Prospects'] });

  const removed = await call('remove_person_from_group', { person_ref: 'Jamie', groups: ['cofounder prospects'] });
  assert.equal(removed.value.ok, true);
  assert.deepEqual(removed.value.person, { personId: '2', name: 'Jamie Osei' }, 'the Jamie who was in it');
  assert.deepEqual(removed.value.removed.map(group => group.name), ['Cofounder Prospects']);
  assert.deepEqual(membersOf('Cofounder Prospects'), ['6']);
  assert.ok(world.roster().some(person => person.name === 'Jamie Osei'), 'she is still in Hearth');

  const again = await call('remove_person_from_group', { person_id: '2', groups: ['Cofounder Prospects'] });
  assert.equal(again.value.changed, false);
  assert.deepEqual(again.value.notMember.map(group => group.name), ['Cofounder Prospects']);

  const nowhere = await call('remove_person_from_group', { person_id: '6', groups: ['Investors'] });
  assert.equal(nowhere.value.ok, false);
  assert.equal(nowhere.value.status, 'no_such_group');
});

test('a rename cannot take another group’s name', async () => {
  const { call, storedActive } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network', 'Investors'] });

  const taken = await call('rename_person_group', { group: 'Startup Network', new_name: 'investors' });
  assert.equal(taken.value.ok, false);
  assert.equal(taken.value.status, 'name_taken');
  assert.deepEqual(storedActive().map(group => group.name).sort(), ['Investors', 'Startup Network'], 'nothing changed');

  const renamed = await call('rename_person_group', { group: 'startup network', new_name: 'Founders I Know' });
  assert.equal(renamed.value.ok, true);
  assert.equal(renamed.value.previousName, 'Startup Network');
  assert.deepEqual(storedActive().map(group => group.name).sort(), ['Founders I Know', 'Investors']);
});

/* Deleting goes through the conversation because that is the only road to an approval: the
   kernel hands its token to the runtime, the runtime keeps it from the model, and only the
   "Yes, do it" button — HearthIntelligence.approve — spends it. */
test('deleting a group waits for a person to approve it, and its people stay where they were', async () => {
  const provider = scriptedProvider([
    call('delete_person_group', { group: 'Startup Network' }),
    { text: 'Deleting Startup Network is waiting for you to approve.' },
    call('delete_person_group', { group: 'Investors' }),
    { text: 'That one is waiting for you too.' }
  ]);
  const { world, call: read, storedActive, stored } = bench({ provider });
  await read('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network', 'Investors'] });

  const asked = plain(await world.intelligence.send('Delete my Startup Network group.'));
  assert.deepEqual(asked.actions.map(action => [action.tool, action.status]), [['delete_person_group', 'pending_confirmation']]);
  assert.ok(storedActive().some(group => group.name === 'Startup Network'), 'nothing is deleted on the model’s word');
  assert.ok(!JSON.stringify(provider.requests).includes('confirmationToken'), 'and the model never saw a way to approve it');
  const waiting = plain(world.intelligence.getPendingActions());
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].summary, 'Delete the group Startup Network. The person in it stays in your Hearth.',
    'the card is Hearth’s sentence about the real group, not the model’s words');
  /* What is held is that group, not the words used for it: renamed while the card waits, with a
     new group taking its old name, approving still deletes the group the card was about. */
  const networkId = storedActive().find(group => group.name === 'Startup Network').id;
  await read('rename_person_group', { group: 'Startup Network', new_name: 'Founders I Know' });
  await read('create_person_group', { name: 'Startup Network' });

  const approved = plain(await world.intelligence.approve(waiting[0].actionId));
  assert.equal(approved.status, 'confirmed');
  assert.equal(approved.action.value.deleted.id, networkId, 'the group the card named, by identity');
  assert.equal(approved.action.value.peopleKept, 1);
  assert.deepEqual(storedActive().map(group => group.name).sort(), ['Investors', 'Startup Network'], 'the new group of that name is untouched');
  assert.equal(stored().some(group => group.id === networkId), false, 'the record itself is gone');
  assert.ok(world.roster().some(person => person.name === 'Daniel Chen'), 'Daniel is still in Hearth');
  const his = await read('get_person_groups', { person_id: '6' });
  assert.deepEqual(his.value.groups.map(group => group.name), ['Investors'], 'and still in the group that remains');

  plain(await world.intelligence.send('And Investors.'));
  const second = plain(world.intelligence.getPendingActions())[0];
  assert.equal(plain(await world.intelligence.reject(second.actionId)).status, 'rejected');
  assert.deepEqual(storedActive().map(group => group.name).sort(), ['Investors', 'Startup Network'], '"not now" leaves it exactly where it was');
});

test('an id is a reference to a group that exists, never the name of a new one', async () => {
  const { world, call, stored } = bench();
  const made = await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] });
  const groupId = made.value.added[0].id;

  const byId = await call('add_person_to_group', { person_ref: 'Ryan', groups: [groupId] });
  assert.equal(byId.value.ok, true);
  assert.deepEqual(byId.value.added.map(group => group.name), ['Startup Network'], 'the id reached the group');

  const renamed = await call('rename_person_group', { group: groupId, new_name: 'group-1790000000000-abc123' });
  assert.equal(renamed.value.ok, false, 'an id is not a name to rename to');

  /* The group is deleted; an id the model still holds for it must not start one called by it. */
  world.evaluate(`HearthGroups.remove(${JSON.stringify(groupId)})`);
  const stale = await call('add_person_to_group', { person_ref: 'Kelly', groups: [groupId] });
  assert.equal(stale.value.ok, false);
  assert.equal(stale.value.status, 'no_such_group');
  assert.equal(stored().length, 0, 'the deleted group is gone, and nothing was started under its id');
  assert.equal((await call('create_person_group', { name: groupId })).value.ok, false);
  assert.equal(stored().length, 0);
});

test('a group can be created empty, and creating it again finds the one that exists', async () => {
  const { call, stored } = bench();
  const made = await call('create_person_group', { name: 'BYU Strategy People' });
  assert.equal(made.value.created, true);
  assert.equal(made.value.group.memberCount, 0);
  const again = await call('create_person_group', { name: 'byu strategy people' });
  assert.equal(again.value.ok, true);
  assert.equal(again.value.created, false);
  assert.equal(again.value.status, 'already_exists');
  assert.equal(again.value.group.id, made.value.group.id);
  assert.equal(stored().length, 1);

  const near = await call('create_person_group', { name: 'BYU Strategy' });
  assert.equal(near.value.created, true, 'asked for by name, so it is made');
  assert.deepEqual(near.value.alsoHas.map(group => group.name), ['BYU Strategy People'], 'with the near one mentioned');
});

/* ── Reading ──────────────────────────────────────────────────────────────── */

test('reading groups writes nothing', async () => {
  const { world, call } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network', 'Technical Cofounder Prospects'] });
  const before = JSON.stringify(world.state());
  const storageBefore = JSON.stringify([...world.storage.entries()].sort());

  await call('list_person_groups', {});
  await call('get_group_members', { group: 'Startup Network' });
  await call('get_group_members', { group: 'Nothing Like This' });
  await call('get_person_groups', { person_ref: 'Alex' });
  await call('get_person_groups', { person_id: '6' });
  await call('get_person_context', { person_id: '6' });
  await call('list_people', { group: 'Startup Network' });

  assert.equal(JSON.stringify(world.state()), before);
  assert.equal(JSON.stringify([...world.storage.entries()].sort()), storageBefore);
});

test('person context names their groups compactly, and nothing more about them', async () => {
  const { call } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network', 'Technical Cofounder Prospects'] });
  await call('add_person_to_group', { person_ref: 'Ryan', groups: ['Startup Network'] });

  const context = await call('get_person_context', { person_id: '6' });
  assert.deepEqual(context.value.groups.map(group => group.name), ['Startup Network', 'Technical Cofounder Prospects']);
  assert.deepEqual(Object.keys(context.value.groups[0]).sort(), ['id', 'name'], 'a label, not the group');
  assert.ok(!JSON.stringify(context.value).includes('Ryan'), 'who else is in it is a separate read');
});

test('list_people asks its question inside one group, and a group that does not exist is said so', async () => {
  const { call } = bench();
  await call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] });
  await call('add_person_to_group', { person_ref: 'Kelly', groups: ['Startup Network'] });

  const inside = await call('list_people', { group: 'startup network' });
  assert.deepEqual(inside.value.people.map(person => person.name), ['Daniel Chen', 'Kelly Moore'], 'only the people in the group');
  assert.equal(inside.value.group.name, 'Startup Network');

  const quiet = await call('list_people', { group: 'Startup Network', no_interaction_since: new Date().toISOString() });
  assert.deepEqual(quiet.value.people, [], 'the silence rule holds inside a group too');
  assert.deepEqual(quiet.value.neverRecorded.map(person => person.name), ['Daniel Chen', 'Kelly Moore'],
    'nobody has a recorded conversation, so they are in the list that says exactly that');

  const missing = await call('list_people', { group: 'Investors' });
  assert.equal(missing.value.group.status, 'no_such_group');
  assert.deepEqual(missing.value.people, []);
  assert.deepEqual(missing.value.neverRecorded, [], 'never widened to everybody');
});

test('what the user said about groups survives a relaunch', async () => {
  const first = bench();
  await first.call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] });
  await first.call('add_person_to_group', { person_ref: 'Daniel', groups: ['Technical Cofounder Prospects'] });
  const kevin = await first.call('add_hearth_person', { name: 'Kevin Wu', reason: 'The user met him and wants him in Technical Cofounder Prospects' });
  await first.call('add_person_to_group', { person_id: kevin.value.personId, groups: ['Technical Cofounder Prospects'] });

  const later = bench({ storage: first.world.storage });
  const members = await later.call('get_group_members', { group: 'Technical Cofounder Prospects' });
  assert.deepEqual(members.value.members.map(person => person.name), ['Daniel Chen', 'Kevin Wu'],
    'a person started in conversation and their group both came back from storage');
  const his = await later.call('get_person_groups', { person_ref: 'Daniel' });
  assert.deepEqual(his.value.groups.map(group => group.name), ['Startup Network', 'Technical Cofounder Prospects']);
});

test('each group tool is offered to conversation at the tier its consequences justify', () => {
  const { world } = bench();
  const tiers = new Map(JSON.parse(world.evaluate('JSON.stringify(HearthAgentKernelInstance.tools.listTools().map(t => [t.name, t.policy]))')));
  const offered = new Set(world.intelligence.getAvailableToolNames());
  /* Voice has no approval card yet, so it is not offered a delete it could never finish. */
  const voice = new Set(JSON.parse(world.evaluate('JSON.stringify(HearthAgent.getTools().map(t => t.name))')));
  assert.equal(voice.has('delete_person_group'), false, 'voice is not offered a delete it cannot get approved');
  assert.ok(voice.has('add_person_to_group') && voice.has('get_group_members'), 'and is offered everything else');
  const expected = {
    list_person_groups: 'read', get_group_members: 'read', get_person_groups: 'read',
    create_person_group: 'local_reversible', add_person_to_group: 'local_reversible',
    remove_person_from_group: 'local_reversible', rename_person_group: 'local_reversible',
    delete_person_group: 'confirmation_required'
  };
  for (const [name, policy] of Object.entries(expected)) {
    assert.equal(tiers.get(name), policy, `${name} is ${policy}`);
    assert.ok(offered.has(name), `${name} is offered to conversation`);
  }
});

/* ── The whole loop ───────────────────────────────────────────────────────── */

/* What a provider request carried back to the model: the receipts of the calls it made. */
const receiptsIn = body => (body.input || [])
  .filter(item => item.type === 'function_call_output')
  .map(item => JSON.parse(item.output));
const lastReceipt = body => receiptsIn(body).slice(-1)[0] || null;
const situationOf = body => (body.input || [])
  .filter(item => item.role === 'system' || item.role === 'developer')
  .map(item => (typeof item.content === 'string' ? item.content : JSON.stringify(item.content)))
  .join('\n');
const call = (name, args) => ({ toolCalls: [{ name, arguments: args }] });
/* The scripted model's reply is built from the receipt and only the receipt, the way a
   grounded model's must be: success is said only when the value says ok. */
const replyFrom = body => {
  const receipt = lastReceipt(body);
  const value = receipt?.value;
  if (!receipt?.ok || value?.ok === false) return { text: `That didn't go through (${value?.status || receipt?.status}). Nothing was changed.` };
  if (value?.added) return { text: `${value.person.name} is in ${[...value.added, ...value.alreadyMember].map(group => group.name).join(' and ')} now.` };
  if (value?.members) return { text: `${value.group.name}: ${value.members.map(person => person.name).join(', ')}.` };
  return { text: 'Done.' };
};

test('"Add Daniel to my Startup Network": understood, resolved, written, kept, and answered from what was kept', async () => {
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] }),
    replyFrom,
    call('add_person_to_group', { person_ref: 'Daniel', groups: ['Technical Cofounder Prospects'] }),
    replyFrom,
    call('get_group_members', { group: 'Startup Network' }),
    replyFrom
  ]);
  const { world, membersOf } = bench({ provider });

  const added = plain(await world.intelligence.send('Add Daniel to my Startup Network.'));
  assert.equal(added.ok, true);
  assert.deepEqual(added.actions.map(action => [action.tool, action.status]), [['add_person_to_group', 'executed']]);
  assert.deepEqual(membersOf('Startup Network'), ['6'], 'persisted');
  assert.equal(added.text, 'Daniel Chen is in Startup Network now.', 'confirmed from the receipt');
  assert.deepEqual(added.turn.groundingWarnings, []);

  const too = plain(await world.intelligence.send('Add Daniel to Technical Cofounder Prospects too.'));
  assert.equal(too.actions[0].status, 'executed');
  assert.deepEqual(membersOf('Technical Cofounder Prospects'), ['6']);
  assert.deepEqual(membersOf('Startup Network'), ['6'], 'in both groups now');

  const asked = plain(await world.intelligence.send('Who is in my Startup Network?'));
  assert.deepEqual(asked.actions.map(action => [action.tool, action.status]), [['get_group_members', 'executed']]);
  assert.equal(asked.text, 'Startup Network: Daniel Chen.');

  /* The same question on a relaunched device, answered from storage alone. */
  const relaunched = bench({
    storage: world.storage,
    provider: scriptedProvider([call('get_group_members', { group: 'Startup Network' }), replyFrom])
  });
  const afterRelaunch = plain(await relaunched.world.intelligence.send('Who is in my Startup Network?'));
  assert.equal(afterRelaunch.actions[0].status, 'executed');
  assert.equal(afterRelaunch.text, 'Startup Network: Daniel Chen.');
});

test('two Alexes: Hearth asks which, holds the request, and finishes it from the answer alone', async () => {
  let secondTurnSituation = '';
  let thirdTurnSituation = '';
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Alex', groups: ['Investors'] }),
    body => {
      const value = lastReceipt(body)?.value;
      return { text: `I found ${value.candidates.map(candidate => candidate.name).join(' and ')}. Which one?` };
    },
    /* The answer turn. The earlier receipt is gone — the runtime carries no tool results across
       turns — so everything this call needs has to come from what Hearth put in the situation. */
    body => {
      secondTurnSituation = situationOf(body);
      const personId = (secondTurnSituation.match(/Alex Rivera \(person id (\w+)/) || [])[1];
      const group = (secondTurnSituation.match(/to add to "([^"]+)"/) || [])[1];
      return call('add_person_to_group', { person_id: personId || 'nobody', groups: [group || 'nothing'] });
    },
    replyFrom,
    body => { thirdTurnSituation = situationOf(body); return { text: 'Of course.' }; }
  ]);
  const { world, kernel, stored, membersOf } = bench({ provider });

  const first = plain(await world.intelligence.send('Add Alex to Investors.'));
  assert.equal(first.actions[0].status, 'failed', 'the call ran and the change did not: a question, not a write');
  assert.equal(first.actions[0].value.status, 'ambiguous_person');
  assert.equal(first.text, 'I found Alex Chen and Alex Rivera. Which one?');
  assert.equal(stored().length, 0);

  const second = plain(await world.intelligence.send('Alex Rivera.'));
  assert.match(secondTurnSituation, /Waiting on the user's answer: add_person_to_group: which "Alex" to add to "Investors" — Alex Chen \(person id 7, Northwind\) or Alex Rivera \(person id 8\)\./);
  assert.deepEqual(second.actions.map(action => [action.tool, action.status]), [['add_person_to_group', 'executed']]);
  assert.deepEqual(membersOf('Investors'), ['8'], 'the original request, completed for the person they chose');
  assert.equal(second.text, 'Alex Rivera is in Investors now.');

  plain(await world.intelligence.send('Thanks!'));
  assert.doesNotMatch(thirdTurnSituation, /Waiting on the user's answer/, 'answered, so no longer held');

  /* And this conversation now knows who "Alex" is, so it does not ask twice in one breath. */
  const sessionId = world.intelligence.getStatus().sessionId;
  const resolved = JSON.parse(JSON.stringify(await kernel.tools.execute(
    { name: 'resolve_person', arguments: { reference: 'Alex' }, contextRevision: kernel.context.getRevision() }, { sessionId })));
  assert.equal(resolved.value.status, 'resolved');
  assert.equal(resolved.value.personId, '8');
});

test('a question Hearth asked is let go once the user moves on, so an old request cannot finish itself', async () => {
  let laterSituation = '';
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Alex', groups: ['Investors'] }),
    { text: 'I found Alex Chen and Alex Rivera. Which one?' },
    { text: 'No problem.' },
    body => { laterSituation = situationOf(body); return { text: 'That sounds nice.' }; }
  ]);
  const { world, stored } = bench({ provider });

  plain(await world.intelligence.send('Add Alex to Investors.'));
  plain(await world.intelligence.send('Actually, never mind for now.'));
  plain(await world.intelligence.send('Alex Rivera called me today.'));
  assert.doesNotMatch(laterSituation, /Waiting on the user's answer/, 'the question had its turn and was let go');
  assert.equal(stored().length, 0, 'and nothing was written');
});

test('deleting a group that does not exist leaves nothing waiting for approval', async () => {
  const provider = scriptedProvider([
    call('delete_person_group', { group: 'Nothing Like This' }),
    { text: 'You have no group by that name.' }
  ]);
  const { world } = bench({ provider });
  const result = plain(await world.intelligence.send('Delete my Nothing Like This group.'));
  assert.deepEqual(result.actions.map(action => [action.tool, action.status, action.value?.status]), [['delete_person_group', 'failed', 'no_such_group']]);
  assert.deepEqual(plain(world.intelligence.getPendingActions()), [], 'no card for a group that is not there');
});

test('"I met Kevin Wu tonight… add him to Technical Cofounder Prospects": held, grouped, and what was said about him kept', async () => {
  const provider = scriptedProvider([
    call('resolve_person', { reference: 'Kevin Wu' }),
    body => {
      assert.equal(lastReceipt(body).value.status, 'unresolved');
      return call('add_hearth_person', { name: 'Kevin Wu', reason: 'The user met him tonight and wants him in Technical Cofounder Prospects' });
    },
    body => {
      const personId = lastReceipt(body).value.personId;
      return {
        toolCalls: [
          { name: 'add_person_to_group', arguments: { person_id: String(personId), groups: ['Technical Cofounder Prospects'] } },
          { name: 'remember_life_context', arguments: {
            mutation_id: 'met-kevin',
            notes: [{ person_ref: 'Kevin Wu', kind: 'fact', text: 'Studying computer science' }],
            interactions: [{ person_refs: ['Kevin Wu'], channel: 'in_person', title: 'Met Kevin tonight' }]
          } }
        ]
      };
    },
    { text: 'Kevin Wu is in Technical Cofounder Prospects, and I’ll remember he’s studying computer science.' }
  ]);
  const { world, membersOf } = bench({ provider });

  const result = plain(await world.intelligence.send('I met Kevin Wu tonight. He’s studying computer science. Add him to Technical Cofounder Prospects.'));
  assert.deepEqual(result.actions.map(action => [action.tool, action.status]), [
    ['resolve_person', 'executed'], ['add_hearth_person', 'executed'],
    ['add_person_to_group', 'executed'], ['remember_life_context', 'executed']
  ]);
  const kevin = world.roster().filter(person => person.name === 'Kevin Wu');
  assert.equal(kevin.length, 1, 'one Hearth-native Kevin Wu');
  const kevinId = String(kevin[0].id);
  assert.deepEqual(membersOf('Technical Cofounder Prospects'), [kevinId]);
  assert.deepEqual(world.factsFor(kevinId).map(note => [note.kind, note.text]), [['fact', 'Studying computer science']],
    'what was said about him went where facts about people go');
  assert.equal(world.interactionsFor(kevinId).length, 1, 'and meeting him is contact that happened');
  assert.equal(world.interactionsFor(kevinId)[0].channel, 'in_person');
});

test('"I told him I’d send him the Hearth pitch next week": the promise is a commitment, owed to the person just grouped', async () => {
  const people = [...SEED_PEOPLE(), { id: 9, name: 'Alex Kim', cat: 'friends', details: [] }];
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString();
  const provider = scriptedProvider([
    { toolCalls: [
      { name: 'add_person_to_group', arguments: { person_ref: 'Alex', groups: ['Startup Network'] } },
      { name: 'create_commitment', arguments: {
        mutation_id: 'pitch-alex', person_ref: 'Alex', text: 'send him the Hearth pitch', kind: 'promise',
        completion_effect: 'non_interaction', due_at: nextWeek, owed_to_ref: 'Alex'
      } }
    ] },
    { text: 'Alex is in Startup Network, and I’m holding the pitch for next week.' }
  ]);
  const { world, call: read, membersOf } = bench({ people, provider });

  const result = plain(await world.intelligence.send('I met Alex tonight. Add him to Startup Network. I told him I’d send him the Hearth pitch next week.'));
  assert.deepEqual(result.actions.map(action => [action.tool, action.status]), [['add_person_to_group', 'executed'], ['create_commitment', 'executed']]);
  assert.deepEqual(membersOf('Startup Network'), ['9']);
  const owed = world.commitmentsFor('9');
  assert.equal(owed.length, 1);
  assert.equal(owed[0].kind, 'promise');
  assert.equal(String(owed[0].owedToPersonId), '9');
  assert.equal(owed[0].dueAt, Date.parse(nextWeek));

  const context = await read('get_person_context', { person_id: '9' });
  assert.deepEqual(context.value.groups.map(group => group.name), ['Startup Network']);
  assert.deepEqual(context.value.intentions.map(item => item.text), ['send him the Hearth pitch']);
});

test('a write that did not land is recorded as failed, and a model that says otherwise is flagged', async () => {
  const provider = scriptedProvider([
    call('add_person_to_group', { person_ref: 'Daniel', groups: ['Startup Network'] }),
    { text: 'Done — I added Daniel to Startup Network.' }
  ]);
  const { world, stored } = bench({ provider });
  const originalSafeSet = world.globalObject.hearthSafeSet;
  world.globalObject.hearthSafeSet = (key, value) => (key === 'hearth_groups_v1' ? false : originalSafeSet(key, value));

  const result = plain(await world.intelligence.send('Add Daniel to my Startup Network.'));
  assert.equal(result.actions[0].status, 'failed');
  assert.equal(result.actions[0].value.status, 'persistence_failed');
  assert.equal(stored().length, 0, 'nothing in storage');
  assert.deepEqual(JSON.parse(world.evaluate('JSON.stringify(GROUPS)')), [], 'and nothing left in memory to render');
  assert.deepEqual(result.turn.groundingWarnings.map(warning => warning.kind), ['claimed_success_after_failure'],
    'the record says it failed, whatever the sentence says');
});
