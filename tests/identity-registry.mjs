/* The line between an identity and a relationship, tested from both sides.

   Every case here is one of two failures. Either Hearth stops recognising people it should
   recognise — the user says a name and gets "you haven't told me about them" for someone sitting
   in their address book — or Hearth starts holding people it was never asked to hold, which is
   what the old whole-address-book import did four hundred times at once.

   The bar for crossing is a stated reason, and the bar for not crossing is that everything else
   stays exactly where it was: the address book untouched, the Hearth Person untouched, the
   memories untouched. Those are the assertions that matter most, because both directions of that
   failure are silent and neither is easy to notice afterwards.

   These were the contact-directory tests. They are now identity tests, and the difference is the
   point: Apple Contacts is one provider registered with a registry, so the cases below reach it
   through the same interface a second source would use. Where a test names Apple Contacts
   specifically it is because that behaviour genuinely is Apple's — the permission, the cache. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, SEED_CONTACTS } from './support/hearth-world.mjs';

const registryOf = world => world.globalObject.HearthIdentity.registry;
const peopleOf = world => world.globalObject.HearthIdentity.people;
const appleOf = world => world.globalObject.HearthIdentity.appleContacts;
/* Values crossing out of the `vm` carry that realm's prototypes, so `deepEqual` on an array
   built in there fails against an identical one built out here. Comparing through JSON is the
   same assertion without the realm in it. */
const plain = value => JSON.parse(JSON.stringify(value));

/* One conversational tool call, through the real kernel with its real policy tiers. */
async function runTool(world, name, args) {
  await new Promise(resolve => setImmediate(resolve));
  const revision = world.globalObject.HearthAgent.getContext().revision;
  return world.globalObject.HearthAgentKernelInstance.tools.execute(
    { id: `identity-${name}-${Math.random().toString(36).slice(2)}`, name, arguments: args, contextRevision: revision },
    { sessionId: 'identity-test' });
}

test('granting contact access does not create a single Hearth Person', t => {
  const world = createWorld();
  const before = world.roster().length;
  const state = world.directory();

  assert.equal(state.authorization, 'granted');
  assert.equal(state.indexed, SEED_CONTACTS().length, 'every contact is recognisable');
  assert.equal(world.roster().length, before, 'and none of them joined the Hearth');
  // The specific regression: an address book larger than the roster must not become it.
  assert.ok(state.indexed > world.roster().length);
  assert.equal(world.roster().some(person => person.name === 'Daniel Chen'), false);
  assert.equal(world.roster().some(person => person.name === 'Dr. Wong'), false);
});

test('Apple Contacts answers through the provider interface, not as the identity system', t => {
  const world = createWorld();
  const registry = registryOf(world);

  // The registry knows it only as one registered source with an id.
  const described = plain(registry.describe());
  assert.deepEqual(described.providers.map(provider => provider.provider), ['apple_contacts']);
  assert.equal(described.readable, 1);

  /* And a search result names the source it came from rather than assuming one. This is the
     assertion that a second provider would not require person resolution to change. */
  const found = plain(registry.search('Daniel Chen'));
  assert.equal(found.status, 'resolved');
  assert.equal(found.provider, 'apple_contacts');
  assert.equal(found.key, 'apple_contacts:c-daniel', 'identities are addressed by provider and id together');
});

test('existing Hearth People survive, keeping their identity and their links', t => {
  const seeded = [
    { id: 1, name: 'Bulk Imported', cat: 'friends', why: 'Imported from Contacts.', contactId: 'c-old', contactsImportedAt: 1, details: ['Something the user wrote'] },
    { id: 2, name: 'Hand Added', cat: 'family', details: [] }
  ];
  const world = createWorld({ people: seeded });
  const roster = world.roster();

  assert.equal(roster.length, 2, 'nobody is dropped because the architecture changed');
  assert.equal(roster.find(person => person.name === 'Bulk Imported').contactId, 'c-old');
  const kept = world.state().people.find(person => person.name === 'Bulk Imported');
  assert.deepEqual(plain(kept.details), ['Something the user wrote'], 'and what was written about them stays');
});

test('a legacy contactId becomes an identity link, and filling it twice changes nothing', t => {
  const world = createWorld({
    people: [{ id: 1, name: 'Bulk Imported', cat: 'friends', contactId: 'c-old', details: [] }]
  });
  const people = peopleOf(world);

  // Before the backfill the link is already answerable, derived from what the person carried.
  assert.deepEqual(plain(people.identitiesOf(1)).map(link => `${link.provider}:${link.providerId}`),
    ['apple_contacts:c-old']);

  assert.equal(people.backfillIdentities(), 1, 'written down once');
  assert.equal(people.backfillIdentities(), 0, 'and never again — migration is idempotent');

  const record = world.state().people.find(person => person.id === 1);
  assert.equal(record.identities.length, 1);
  assert.equal(record.identities[0].provider, 'apple_contacts');
  assert.equal(record.identities[0].providerId, 'c-old');
  assert.equal(record.contactId, 'c-old', 'and the field the rest of the app reads still works');
});

test('a Hearth Person always wins over an identity of the same name', t => {
  const world = createWorld();
  const jamieInHearth = world.roster().find(person => person.name === 'Jamie Rivera');
  assert.ok(jamieInHearth, 'seeded in both the Hearth and the directory');

  const resolved = JSON.parse(world.evaluate(`JSON.stringify(
    HearthEntityResolver.createEntityResolver({ getPeople: () => PEOPLE }).resolve('Jamie Rivera'))`));
  assert.equal(resolved.status, 'resolved');
  assert.equal(String(resolved.personId), String(jamieInHearth.id));

  // And the registry is not consulted at all once a Hearth Person answers.
  const found = registryOf(world).search('Jamie Rivera');
  assert.equal(found.status, 'resolved', 'the identity does exist');
  assert.notEqual(found.providerId, undefined);
});

test('the registry resolves someone Hearth is not holding', t => {
  const world = createWorld();
  const found = registryOf(world).search('Daniel Chen');
  assert.equal(found.status, 'resolved');
  assert.equal(found.providerId, 'c-daniel');
  assert.equal(world.roster().some(person => person.name === 'Daniel Chen'), false,
    'resolving is not holding');
});

test('a phone number and an email resolve as well as a name', t => {
  const world = createWorld();
  // The same number written the way a person would actually say or paste it.
  assert.equal(registryOf(world).search('+1 (555) 0100').providerId, 'c-daniel');
  assert.equal(registryOf(world).search('daniel@example.com').providerId, 'c-daniel');
});

test('a surname on its own finds the people who share it', t => {
  const world = createWorld();
  const found = registryOf(world).search('Chen');

  // Three Chens in the seed, so this is a question rather than an answer — and asking it
  // requires having found them at all, which a two-word-minimum match never did.
  assert.equal(found.status, 'ambiguous');
  assert.deepEqual(plain(found.candidates).map(candidate => candidate.displayName).sort(),
    ['Alex Chen', 'Alex Chen', 'Daniel Chen']);
});

test('a first name is a stronger claim than a shared surname', t => {
  const world = createWorld();
  const found = registryOf(world).search('Daniel');
  assert.equal(found.status, 'resolved', 'one Daniel, even though three people are Chens');
  assert.equal(found.via, 'first_name');
  assert.equal(found.providerId, 'c-daniel');
});

test('a real reason promotes an identity, and links them to the Apple contact', t => {
  const world = createWorld();
  const identity = appleOf(world).get('c-eric');
  const result = peopleOf(world).promoteIdentity(identity, { reason: 'Has not seen Eric since high school and wants to reach out.' });

  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  const eric = world.roster().find(person => person.name === 'Eric Zhang');
  assert.ok(eric, 'Eric is now someone Hearth holds');
  assert.equal(eric.contactId, 'c-eric', 'and stays tied to the contact he came from');
  assert.deepEqual(plain(eric.identities).map(link => link.provider), ['apple_contacts']);

  const record = world.state().people.find(person => person.name === 'Eric Zhang');
  assert.match(record.promotionReason, /high school/, 'the reason is kept with the person');
  assert.equal(record.archived, undefined);
});

test('promotion refuses without a reason, which is what keeps the dentist out', t => {
  const world = createWorld();
  const identity = appleOf(world).get('c-wong');
  const refused = peopleOf(world).promoteIdentity(identity, { reason: '' });

  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'reason_required');
  assert.equal(world.roster().some(person => person.name === 'Dr. Wong'), false);
  // The identity is still resolvable — an incidental mention can be understood without
  // anyone being added, which is the whole point of the two layers.
  assert.equal(registryOf(world).search('Dr. Wong').status, 'resolved');
});

test('promoting the same identity twice produces one person, not two', t => {
  const world = createWorld();
  const identity = appleOf(world).get('c-eric');
  const first = peopleOf(world).promoteIdentity(identity, { reason: 'Wants to reconnect with Eric.' });
  const second = peopleOf(world).promoteIdentity(identity, { reason: 'Mentioned Eric again this week.' });

  assert.equal(first.created, true);
  assert.equal(second.ok, true);
  assert.equal(second.created, false, 'the second call recognises him');
  assert.equal(second.status, 'already_linked');
  assert.equal(first.personId, second.personId);
  assert.equal(world.roster().filter(person => person.name === 'Eric Zhang').length, 1);
});

test('an identity matching an existing person by phone links rather than duplicates', t => {
  const world = createWorld({
    people: [{ id: 1, name: 'Danny', cat: 'friends', phone: '+1 555 0100', details: [] }]
  });
  const identity = appleOf(world).get('c-daniel');
  const result = peopleOf(world).promoteIdentity(identity, { reason: 'Wants to see Daniel this month.' });

  assert.equal(result.created, false, 'same number, same person, different name');
  assert.equal(result.via, 'phone');
  assert.equal(world.roster().length, 1);
  assert.equal(world.roster()[0].contactId, 'c-daniel', 'the link is recorded on the person they already had');
});

test('two identities with one name are a question, never a guess', t => {
  const world = createWorld();
  const found = registryOf(world).search('Alex Chen');

  assert.equal(found.status, 'ambiguous');
  assert.equal(found.candidates.length, 2);
  assert.equal(found.providerId, undefined, 'no winner is picked');
  // The distinguishing detail the user could be asked about comes back with them.
  assert.deepEqual(plain(found.candidates).map(candidate => candidate.organization).sort(), ['Fathom', 'Northwind']);
});

test('a name that matches an existing person is held back for confirmation', t => {
  const world = createWorld({ people: [{ id: 1, name: 'Eric Zhang', cat: 'friends', details: [] }] });
  const identity = appleOf(world).get('c-eric');
  const blocked = peopleOf(world).promoteIdentity(identity, { reason: 'Wants to reconnect with Eric.' });

  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'possible_duplicate');
  assert.equal(blocked.candidates[0].name, 'Eric Zhang');
  assert.equal(world.roster().length, 1, 'nothing was created while the question is open');

  // The user says it is genuinely someone else, and only then is a second person made.
  const confirmed = peopleOf(world).promoteIdentity(identity, { reason: 'A different Eric Zhang entirely.', allowNameMatch: true });
  assert.equal(confirmed.ok, true);
  assert.equal(world.roster().length, 2);
});

test('someone who is in no provider at all can still become a Hearth Person', t => {
  const world = createWorld();
  const result = peopleOf(world).addPerson({ name: 'Mateo', reason: 'Coming to dinner on Saturday.' });

  assert.equal(result.ok, true);
  const mateo = world.roster().find(person => person.name === 'Mateo');
  assert.ok(mateo);
  assert.equal(mateo.contactId, null, 'a contact was never a prerequisite for mattering');
  /* He is still an identity, just a manual one — so "has Hearth met this name" stays one
     question with one answer rather than two code paths that can disagree. */
  assert.deepEqual(plain(mateo.identities).map(link => link.provider), ['manual']);
});

test('a Hearth Person can hold identities from more than one source', t => {
  const world = createWorld();
  const people = peopleOf(world);
  const promoted = people.promoteIdentity(appleOf(world).get('c-daniel'), { reason: 'Wants to see Daniel this month.' });
  assert.equal(promoted.ok, true);

  /* A deliberately generic second provider. No integration exists and none is being built —
     this asserts only that the person model does not assume one source per human. */
  const linked = people.linkIdentity(promoted.personId, { provider: 'example_social', providerId: 'soc-991' });
  assert.equal(linked.ok, true);
  assert.equal(linked.changed, true);

  const links = plain(people.identitiesOf(promoted.personId));
  assert.deepEqual(links.map(link => link.provider).sort(), ['apple_contacts', 'example_social']);
  assert.equal(world.state().people.find(person => String(person.id) === String(promoted.personId)).contactId,
    'c-daniel', 'and the Apple link is untouched by gaining a second one');
});

test('one identity cannot be linked to two Hearth People', t => {
  const world = createWorld();
  const people = peopleOf(world);
  const daniel = people.promoteIdentity(appleOf(world).get('c-daniel'), { reason: 'Wants to see Daniel this month.' });
  const eric = people.promoteIdentity(appleOf(world).get('c-eric'), { reason: 'Wants to reconnect with Eric.' });

  const clash = people.linkIdentity(eric.personId, { provider: 'apple_contacts', providerId: 'c-daniel' });
  assert.equal(clash.ok, false);
  assert.equal(clash.reason, 'identity_already_linked');
  assert.equal(clash.personId, String(daniel.personId), 'and it names who already has it');
});

test('Hearth works with contact access denied, and people can still be added by hand', t => {
  const world = createWorld({ contactAccess: 'none' });

  assert.equal(world.directory().indexed, 0);
  assert.equal(registryOf(world).search('Daniel Chen').status, 'unavailable');
  assert.equal(world.roster().length, 5, 'the Hearth is untouched by having no directory');

  const added = peopleOf(world).addPerson({ name: 'Someone New', reason: 'The user asked Hearth to remember them.' });
  assert.equal(added.ok, true);
  assert.equal(world.roster().length, 6);
});

/* ── Granted-and-empty is not denied ────────────────────────────────────────────────
   These read the same from a distance and mean opposite things, and collapsing them told the
   model to ask for access the user had already given. */
test('an empty directory with access granted reports empty, not unavailable', t => {
  const world = createWorld({ contacts: [], contactAccess: 'granted' });

  assert.equal(world.directory().authorization, 'granted', 'permission really is granted');
  assert.equal(world.directory().indexed, 0, 'and there is genuinely nobody in it');
  assert.equal(registryOf(world).search('Daniel Chen').status, 'empty',
    'Hearth looked and found nobody — it was not refused');
});

/* One world per test on purpose. Each `createWorld` builds a fresh `vm` context loading the
   whole module set, and a single test standing up two of them was the heaviest thing in this
   file — see the flake noted against this suite. Two tests, one world each, assert the same
   pair of facts without ever holding both at once. */
test('an empty source reaches the model as empty, never as missing permission', async t => {
  const world = createWorld({ contacts: [], contactAccess: 'granted' });

  const result = await runTool(world, 'search_identities', { query: 'Daniel Chen' });
  assert.equal(result.ok, true);
  assert.equal(result.value.status, 'empty');
  assert.match(result.value.note, /already given/, 'the model is told not to re-ask for access');
  assert.equal(/no_contact_access|no_identity_sources/.test(JSON.stringify(result.value)), false,
    'and an empty address book is never reported as missing permission');
});

test('a source Hearth may not read reaches the model as unavailable', async t => {
  const world = createWorld({ contactAccess: 'none' });

  const result = await runTool(world, 'search_identities', { query: 'Daniel Chen' });
  assert.equal(result.value.status, 'unavailable');
  assert.match(result.value.note, /cannot look/, 'which is a different sentence from empty');
});

test('revoking access empties the index and keeps every Hearth Person', t => {
  const world = createWorld();
  const before = world.roster();
  const eric = peopleOf(world).promoteIdentity(appleOf(world).get('c-eric'), { reason: 'Wants to reconnect with Eric.' });
  assert.equal(eric.ok, true);

  appleOf(world).forget();

  assert.equal(world.directory().indexed, 0, 'Hearth stops holding a copy it may not read');
  assert.equal(registryOf(world).search('Daniel Chen').status, 'unavailable');
  const after = world.roster();
  assert.equal(after.length, before.length + 1, 'everyone stays, Eric included');
  assert.ok(after.find(person => person.name === 'Eric Zhang'), 'promotion outlives the directory');
});

test('deleting the Apple contact invalidates the link and keeps the relationship', t => {
  const world = createWorld();
  const promoted = peopleOf(world).promoteIdentity(appleOf(world).get('c-eric'), { reason: 'Wants to reconnect with Eric.' });
  assert.equal(promoted.ok, true);

  // The user deletes Eric from Contacts; the next refresh rebuilds the index without him.
  appleOf(world).forget();
  appleOf(world).seed(SEED_CONTACTS().filter(contact => contact.contactId !== 'c-eric'), { status: 'granted' });
  const report = peopleOf(world).reconcile();

  assert.equal(report.missing, 1);
  const eric = world.state().people.find(person => person.name === 'Eric Zhang');
  assert.ok(eric, 'the person is not deleted with the contact');
  assert.ok(eric.contactLinkMissingSince, 'the link is marked rather than the person removed');
  assert.equal(eric.contactId, 'c-eric', 'the id is remembered, so restoring the contact restores the link');
});

test('unlinking an identity keeps the person, their history, and their memories', t => {
  const world = createWorld();
  const people = peopleOf(world);
  const promoted = people.promoteIdentity(appleOf(world).get('c-eric'), { reason: 'Wants to reconnect with Eric.' });
  world.evaluate(`(() => {
    const eric = PEOPLE.find(p => p.contactId === 'c-eric');
    eric.details = ['We were close in high school'];
    save();
  })()`);

  const unlinked = people.unlinkIdentity(promoted.personId, { provider: 'apple_contacts' });
  assert.equal(unlinked.ok, true);
  assert.equal(unlinked.changed, true);

  const eric = world.state().people.find(person => person.name === 'Eric Zhang');
  assert.ok(eric, 'the person outlives the link');
  assert.equal(eric.contactId, undefined, 'the link is gone');
  assert.equal(eric.formerContactId, 'c-eric', 'but remembered, so restoring it is not a stranger');
  assert.deepEqual(plain(eric.details), ['We were close in high school'], 'and nothing the user wrote was touched');
});

test('a changed contact updates identity fields and nothing the user wrote', t => {
  const world = createWorld();
  peopleOf(world).promoteIdentity(appleOf(world).get('c-daniel'), { reason: 'Wants to see Daniel this month.' });
  world.evaluate(`(() => {
    const daniel = PEOPLE.find(p => p.contactId === 'c-daniel');
    daniel.details = ['Met on the climbing trip'];
    daniel.cat = 'family';
    save();
  })()`);

  appleOf(world).forget();
  appleOf(world).seed([{ contactId: 'c-daniel', name: 'Daniel Chen', phone: '555-9999', email: 'new@example.com' }], { status: 'granted' });
  peopleOf(world).reconcile();

  const daniel = world.state().people.find(person => person.contactId === 'c-daniel');
  assert.equal(daniel.phone, '555-9999', 'a new number is real new information');
  assert.equal(daniel.email, 'new@example.com');
  assert.deepEqual(plain(daniel.details), ['Met on the climbing trip'], 'what the user wrote is Hearth-owned');
  assert.equal(daniel.cat, 'family', 'and so is where they put them');
});

test('letting someone go archives them here and touches no identity source', t => {
  const world = createWorld();
  peopleOf(world).promoteIdentity(appleOf(world).get('c-eric'), { reason: 'Wants to reconnect with Eric.' });
  const eric = world.roster().find(person => person.name === 'Eric Zhang');
  const contactsBefore = JSON.stringify(plain(appleOf(world).identities()));

  const result = peopleOf(world).demote(eric.id, { reason: 'No longer tending this one.' });

  assert.equal(result.ok, true);
  assert.equal(result.contactPreserved, true);
  assert.equal(result.historyPreserved, true);
  assert.equal(world.roster().some(person => person.name === 'Eric Zhang'), false, 'gone from the roster');
  const record = world.state().people.find(person => person.name === 'Eric Zhang');
  assert.ok(record, 'but not deleted — archived, and restorable');
  assert.equal(record.archived, true);
  assert.equal(record.archivedReason, 'No longer tending this one.', 'and why is kept');
  assert.equal(record.identities.length, 1, 'their identity links survive so restoring is the same person');
  assert.equal(JSON.stringify(plain(appleOf(world).identities())), contactsBefore, 'the address book is not Hearth\'s to edit');

  const back = peopleOf(world).restore(eric.id);
  assert.equal(back.ok, true);
  assert.equal(world.roster().some(person => person.name === 'Eric Zhang'), true, 'and one call brings them back');
});

test('directory-only identities appear in neither My Folks nor Tales', t => {
  const world = createWorld();
  /* Both surfaces read the same roster: `renderCircle` filters PEOPLE, and Tales collects
     memories per person from it. Asserting on the roster is asserting on both, and is what
     those two screens would show. */
  const roster = world.roster().map(person => person.name);
  SEED_CONTACTS()
    .filter(contact => contact.name !== 'Jamie Rivera')   // already a Hearth Person on purpose
    .forEach(contact => assert.equal(roster.includes(contact.name), false, `${contact.name} is directory-only`));

  const memories = world.memoryRecords;
  assert.equal(memories.length, 0, 'and no memory was invented for any of them');
});

/* ── Resolution order ───────────────────────────────────────────────────────────────
   Hearth People first, always. Providers only once Hearth's own people come back empty. */
test('an ambiguous Hearth Person is never disambiguated by looking at providers', async t => {
  const world = createWorld();
  // Two Jamies in the Hearth, and a Jamie Rivera in Contacts as well.
  const result = await runTool(world, 'resolve_person', { reference: 'Jamie' });

  assert.equal(result.ok, true);
  assert.equal(result.value.status, 'ambiguous', 'the question stays a question');
  assert.equal(result.value.identities, undefined,
    'and the address book is not consulted to break a tie it cannot know the answer to');
});

test('providers are consulted only when Hearth people come back unresolved', async t => {
  const world = createWorld();
  const result = await runTool(world, 'resolve_person', { reference: 'Daniel Chen' });

  assert.equal(result.value.status, 'unresolved', 'not someone Hearth holds');
  assert.equal(result.value.identities.status, 'resolved', 'but someone Hearth can recognise');
  assert.equal(result.value.identities.candidates[0].identity_key, 'apple_contacts:c-daniel');
  assert.equal(result.value.identities.candidates[0].source, 'contacts');
  assert.equal(world.roster().some(person => person.name === 'Daniel Chen'), false,
    'and recognising him still did not add him');
});

test('the model is never handed the address book', async t => {
  const world = createWorld();
  await world.intelligence.send('Remind me who I have been meaning to call.');
  const sent = JSON.stringify(world.provider.requests);

  // Not one identity reaches the wire without the model having asked for it.
  SEED_CONTACTS().forEach(contact => {
    if (contact.name === 'Jamie Rivera') return;   // a Hearth Person, retrievable on request
    assert.equal(sent.includes(contact.name), false, `${contact.name} was not put in front of the model`);
  });
  assert.equal(sent.includes('c-daniel'), false, 'nor were identity keys');
});

test('the conversational toolset offers identity lookup and promotion, and no bulk import', t => {
  const world = createWorld();
  const names = world.intelligence.getAvailableToolNames();

  assert.ok(names.includes('search_identities'), 'lookup is available on demand');
  assert.ok(names.includes('promote_identity_to_person'));
  assert.ok(names.includes('add_hearth_person'));
  // Nothing that could pull a whole source across in one call.
  assert.equal(names.some(name => /import|list_contacts|all_contacts|list_identities/.test(name)), false);
});

test('promotion through the conversational tool creates exactly one person', async t => {
  const world = createWorld();
  const before = world.roster().length;
  const result = await runTool(world, 'promote_identity_to_person', {
    identity_key: 'apple_contacts:c-eric',
    reason: 'Has not seen Eric since high school and wants to reconnect.'
  });

  assert.equal(result.ok, true);
  assert.equal(result.value.ok, true);
  assert.equal(result.value.created, true);
  assert.equal(world.roster().length, before + 1);
  assert.ok(world.roster().find(person => person.name === 'Eric Zhang'));
});
