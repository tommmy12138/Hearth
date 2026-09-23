/* The groups store, graded without a browser.

   What these protect is mostly quiet when it breaks. A second "Startup Network" beside the
   first looks like an ordinary list to anyone scanning it, and the user only finds out when a
   person they added last week is missing from the one they opened. A membership written twice
   inflates a count nobody checks. A write that failed and was reported as saved is a person
   the user believes is somewhere they are not. So most of the assertions below are about what
   did *not* happen: no second group, no second membership, no person touched by a group being
   deleted, nothing left behind by a write that did not land. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Groups = require('../js/domain/person-groups.js');

const PEOPLE = () => ([
  { id: 1, name: 'Daniel Chen' },
  { id: 2, name: 'Sarah Park' },
  { id: 3, name: 'Alex Chen' },
  { id: 4, name: 'Alex Rivera' },
  { id: 5, name: 'Jamie Osei', archived: true }
]);

/* A store over a storage map, built the way js/app.js builds it: a live array, and a persist
   that writes the whole array and proves the write landed. `relaunch()` reads the map back
   through the same normalizer app.js uses at boot. */
function harness({ people = PEOPLE(), storage = new Map(), failWrites = false, start = 1000 } = {}) {
  let clock = start;
  const state = {
    groups: Groups.normalizeStore(JSON.parse(storage.get(Groups.STORAGE_KEY) || '{"version":1,"groups":[]}')).groups,
    people,
    writes: 0,
    failWrites
  };
  let sequence = 0;
  const store = Groups.createPersonGroupStore({
    list: () => state.groups,
    persist: () => {
      if (state.failWrites) return false;
      state.writes += 1;
      storage.set(Groups.STORAGE_KEY, JSON.stringify({ version: 1, groups: state.groups }));
      return true;
    },
    getPeople: () => state.people,
    now: () => (clock += 10),
    createId: () => `group-test-${++sequence}`
  });
  return { store, state, storage, relaunch: () => harness({ people: state.people, storage, start: clock + 1000 }) };
}

const names = summaries => summaries.map(group => group.name);

/* ── Creating ─────────────────────────────────────────────────────────────── */

test('a group needs only a name — empty and one-person groups are real groups', () => {
  const { store } = harness();
  const empty = store.create('BYU Strategy People');
  assert.equal(empty.ok, true);
  assert.equal(empty.created, true);
  assert.equal(empty.group.name, 'BYU Strategy People');
  assert.equal(empty.group.normalizedName, 'byu strategy people');
  assert.deepEqual(empty.group.memberships, []);
  assert.ok(Number.isFinite(empty.group.createdAt) && Number.isFinite(empty.group.updatedAt));
  assert.match(empty.group.id, /^group-/);

  const solo = store.create('AI Founders', [1]);
  assert.equal(solo.ok, true);
  assert.deepEqual(store.memberIds(solo.group.id), ['1']);
  assert.deepEqual(names(store.summaries()), ['AI Founders', 'BYU Strategy People']);
});

test('a name with no letters is still a name, and a blank one is refused', () => {
  const { store } = harness();
  assert.equal(store.create('   ').reason, 'name_required');
  const emoji = store.create('🏀');
  assert.equal(emoji.ok, true);
  assert.equal(store.find('🏀').status, 'found');
  assert.equal(store.find('⚽').status, 'not_found', 'two wordless names are not the same name');
});

/* ── One name, one group ──────────────────────────────────────────────────── */

test('Startup Network and startup network are one group, however it is spelled', () => {
  const { store, state } = harness();
  const first = store.create('Startup Network');
  assert.equal(first.ok, true);

  for (const spelling of ['startup network', '  Startup   Network ', 'STARTUP NETWORK', 'my Startup Network', 'Startup Networks', 'startup-network']) {
    const found = store.find(spelling);
    assert.equal(found.status, 'found', `"${spelling}" reaches the group that exists`);
    assert.equal(found.group.id, first.group.id);
    const again = store.create(spelling);
    assert.equal(again.ok, false, `"${spelling}" does not start a second group`);
    assert.equal(again.reason, 'duplicate');
    assert.equal(again.duplicateId, first.group.id);
  }
  assert.equal(state.groups.length, 1);
  assert.equal(store.find(first.group.id).group.name, 'Startup Network', 'an id is a reference too');
});

test('a near name is reported as similar, never matched', () => {
  const { store } = harness();
  store.create('Technical Cofounder Prospects');
  store.create('Potential Investors');
  store.create('AI Founders');

  const shorter = store.find('Cofounder Prospects');
  assert.equal(shorter.status, 'not_found');
  assert.deepEqual(shorter.similar.map(group => group.name), ['Technical Cofounder Prospects']);

  assert.deepEqual(store.find('Investors').similar.map(group => group.name), ['Potential Investors']);
  assert.deepEqual(store.find('AI Funders').similar.map(group => group.name), ['AI Founders'], 'a typo is close');
  assert.deepEqual(store.find('Book Club').similar, [], 'and something unrelated is simply new');
  assert.equal(Groups.similarKeys('startup network', 'startup network'), false, 'identical is not merely similar');
});

test('two groups that already share a name are a question, never merged', () => {
  const legacy = {
    version: 1,
    groups: [
      { id: 'g-a', name: 'Book club', state: 'active', createdAt: 1, updatedAt: 1, memberships: [{ personId: '1', addedAt: 1, removedAt: null }] },
      { id: 'g-b', name: 'book club', state: 'active', createdAt: 2, updatedAt: 2, memberships: [{ personId: '2', addedAt: 2, removedAt: null }] }
    ]
  };
  const storage = new Map([[Groups.STORAGE_KEY, JSON.stringify(legacy)]]);
  const { store } = harness({ storage });

  const found = store.find('Book Club');
  assert.equal(found.status, 'ambiguous');
  assert.deepEqual(found.candidates.map(group => group.id).sort(), ['g-a', 'g-b']);
  assert.equal(store.addPersonToGroups(3, [{ name: 'Book Club' }]).reason, 'ambiguous_group');

  /* Editing one of them keeps working: keeping its own name is not colliding with the other. */
  const edited = store.update('g-a', 'Book club', ['1', '3']);
  assert.equal(edited.ok, true);
  assert.deepEqual(store.memberIds('g-a').sort(), ['1', '3']);
  assert.deepEqual(store.memberIds('g-b'), ['2'], 'the other group is untouched');
});

/* ── Membership ───────────────────────────────────────────────────────────── */

test('adding a person persists once, and adding them again writes nothing', () => {
  const { store, state } = harness();
  const group = store.create('Startup Network').group;
  const writesAfterCreate = state.writes;

  const added = store.addPersonToGroups(1, [{ groupId: group.id }]);
  assert.equal(added.ok, true);
  assert.equal(added.changed, true);
  assert.deepEqual(added.added.map(entry => [entry.name, entry.created, entry.memberCount]), [['Startup Network', false, 1]]);
  assert.equal(state.writes, writesAfterCreate + 1);

  const again = store.addPersonToGroups(1, [{ name: 'startup network' }]);
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.deepEqual(again.added, []);
  assert.deepEqual(again.alreadyMember.map(entry => entry.name), ['Startup Network']);
  assert.equal(state.writes, writesAfterCreate + 1, 'a duplicate membership is not a write');

  const record = store.get(group.id);
  assert.equal(record.memberships.filter(m => String(m.personId) === '1' && m.removedAt === null).length, 1);
});

test('one person can be in many groups, and one request can put them in several at once', () => {
  const { store, state } = harness();
  store.create('Investors');
  const result = store.addPersonToGroups(2, [{ name: 'Investors' }, { name: 'Startup Network' }, { name: 'startup network' }]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.added.map(entry => [entry.name, entry.created]), [['Investors', false], ['Startup Network', true]],
    'an existing group is joined, a new one is started, and the same group named twice is one join');
  assert.equal(state.writes, 2, 'the create, then one write for the whole request');
  assert.deepEqual(names(store.groupsFor(2)), ['Investors', 'Startup Network']);
  assert.deepEqual(names(store.groupsFor('2')), ['Investors', 'Startup Network'], 'a person id reads the same as text or a number');
});

test('one group holds many people, counted only while Hearth holds them', () => {
  const { store, state } = harness();
  const group = store.create('Startup Network', [1, 2, 3]).group;
  assert.equal(store.summary(group.id).memberCount, 3);
  assert.deepEqual(store.memberIds(group.id).sort(), ['1', '2', '3']);

  state.people.find(person => person.id === 3).archived = true;
  assert.equal(store.summary(group.id).memberCount, 2, 'someone let go is not drawn or counted');
  assert.equal(store.get(group.id).memberships.filter(m => m.removedAt === null).length, 3, 'and still has their membership to come back to');
});

test('only people Hearth holds can be put in a group', () => {
  const { store, state } = harness();
  assert.equal(store.addPersonToGroups(99, [{ name: 'Investors' }]).reason, 'person_not_found');
  assert.equal(store.addPersonToGroups(5, [{ name: 'Investors' }]).reason, 'person_not_found', 'someone let go does not come back through a group');
  assert.equal(state.groups.length, 0, 'and no group was started for them');
  assert.deepEqual(store.create('Mixed', [1, 99, 5]).group.memberships.map(m => m.personId), ['1']);
});

test('removing someone closes their membership and keeps the record of it', () => {
  const { store } = harness();
  const group = store.create('Cofounder Prospects', [1, 2]).group;

  const removed = store.removePersonFromGroups(1, [group.id]);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.removed.map(entry => [entry.name, entry.memberCount]), [['Cofounder Prospects', 1]]);
  assert.deepEqual(store.memberIds(group.id), ['2']);
  const closed = store.get(group.id).memberships.find(m => String(m.personId) === '1');
  assert.ok(Number.isFinite(closed.removedAt), 'the membership is closed, not erased');

  const again = store.removePersonFromGroups(1, [group.id]);
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.deepEqual(again.notMember.map(entry => entry.name), ['Cofounder Prospects']);

  const back = store.addPersonToGroups(1, [{ groupId: group.id }]);
  assert.equal(back.changed, true, 'coming back is a new membership');
  assert.equal(store.get(group.id).memberships.filter(m => String(m.personId) === '1').length, 2);
});

/* ── Renaming and deleting ────────────────────────────────────────────────── */

test('a rename cannot land on another group’s name, and may change only its case', () => {
  const { store } = harness();
  const network = store.create('startup network').group;
  store.create('Investors');

  const cased = store.rename(network.id, 'Startup Network');
  assert.equal(cased.ok, true);
  assert.equal(cased.previousName, 'startup network');
  assert.equal(store.get(network.id).name, 'Startup Network');

  const taken = store.rename(network.id, 'investors');
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'duplicate');
  assert.equal(store.get(network.id).name, 'Startup Network', 'nothing changed');

  const renamed = store.rename(network.id, 'Founders I Know');
  assert.equal(renamed.ok, true);
  assert.equal(store.find('founders i know').group.id, network.id);
  assert.equal(store.find('Startup Network').status, 'not_found', 'the old name no longer reaches it');
});

test('deleting a group leaves every person exactly where they were, and frees the name', () => {
  const { store, state, storage } = harness();
  const group = store.create('Startup Network', [1, 2]).group;
  store.create('Investors', [2]);
  const peopleBefore = JSON.stringify(state.people);

  const deleted = store.remove(group.id);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.peopleKept, 2);
  assert.equal(deleted.group.name, 'Startup Network', 'the receipt says what was deleted');
  assert.equal(JSON.stringify(state.people), peopleBefore, 'no person record was touched');
  assert.equal(store.find('Startup Network').status, 'not_found');
  assert.deepEqual(names(store.summaries()), ['Investors']);
  assert.deepEqual(names(store.groupsFor(2)), ['Investors'], 'Sarah is still in the group that remains');
  assert.equal(store.get(group.id), null, 'the record itself is gone');
  assert.ok(!storage.get(Groups.STORAGE_KEY).includes('Startup Network'), 'and so is its name, from storage');
  assert.equal(store.remove(group.id).reason, 'not_found', 'deleting it again finds nothing');

  const fresh = store.create('Startup Network');
  assert.equal(fresh.ok, true, 'the name can be used again');
  assert.notEqual(fresh.group.id, group.id);
});

test('a group archived before deletion existed stays hidden and untouched', () => {
  const older = { version: 1, groups: [{ id: 'old', name: 'Old friends', state: 'archived', createdAt: 1, updatedAt: 2, memberships: [{ personId: '1', addedAt: 1, removedAt: null }] }] };
  const storage = new Map([[Groups.STORAGE_KEY, JSON.stringify(older)]]);
  const { store } = harness({ storage });
  assert.equal(store.find('Old friends').status, 'not_found');
  assert.deepEqual(store.summaries(), []);
  assert.deepEqual(store.groupsFor(1), []);
  assert.equal(store.remove('old').reason, 'not_found', 'deleting reaches only current groups');
  assert.equal(store.get('old').state, 'archived');
  assert.equal(store.create('Old friends').ok, true, 'its name is free');
});

test('an edit can only take out people it showed as members', () => {
  const { store } = harness();
  const group = store.create('Startup Network', [1]).group;
  const openedWith = store.memberIds(group.id);                   // the editor opens on Daniel
  store.addPersonToGroups(2, [{ groupId: group.id }]);            // Sarah is added in conversation meanwhile
  const saved = store.update(group.id, 'Startup Network', ['1', '3'], openedWith);   // the editor adds Alex
  assert.equal(saved.ok, true);
  assert.deepEqual(store.memberIds(group.id).sort(), ['1', '2', '3'], 'Sarah stays: the save never saw her');

  assert.equal(store.update(group.id, 'Startup Network', ['2'], store.memberIds(group.id)).ok, true);
  assert.deepEqual(store.memberIds(group.id), ['2'], 'unchecking people it did show still takes them out');
});

test('someone removed from Hearth leaves their groups, and the groups stay', () => {
  const { store } = harness();
  const group = store.create('Startup Network', [1, 2]).group;
  assert.equal(store.deactivatePerson(1).changed, true);
  assert.deepEqual(store.memberIds(group.id), ['2']);
  assert.equal(store.find('Startup Network').status, 'found');
  assert.equal(store.deactivatePerson(1).changed, false);
});

/* ── Persistence ──────────────────────────────────────────────────────────── */

test('what was saved is what a relaunch reads', () => {
  const first = harness();
  const network = first.store.create('Startup Network').group;
  first.store.addPersonToGroups(1, [{ groupId: network.id }, { name: 'Technical Cofounder Prospects' }]);
  first.store.addPersonToGroups(2, [{ name: 'startup network' }]);

  const later = first.relaunch();
  assert.deepEqual(names(later.store.summaries()), ['Startup Network', 'Technical Cofounder Prospects']);
  assert.deepEqual(names(later.store.groupsFor(1)), ['Startup Network', 'Technical Cofounder Prospects']);
  assert.deepEqual(later.store.memberIds(later.store.find('Startup Network').group.id).sort(), ['1', '2']);
});

test('a write that does not land changes nothing', () => {
  const { store, state } = harness();
  const group = store.create('Startup Network', [1]).group;
  const before = JSON.stringify(state.groups);
  state.failWrites = true;

  for (const attempt of [
    () => store.create('Investors'),
    () => store.addPersonToGroups(2, [{ groupId: group.id }, { name: 'Investors' }]),
    () => store.removePersonFromGroups(1, [group.id]),
    () => store.rename(group.id, 'Founders'),
    () => store.update(group.id, 'Founders', [2]),
    () => store.remove(group.id),
    () => store.deactivatePerson(1)
  ]) {
    const result = attempt();
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'persistence_failed');
    assert.equal(JSON.stringify(state.groups), before, 'the live array is exactly what it was');
  }
});

test('a store saved before these rules loads unchanged, with its match key added', () => {
  /* Written by the editor as it was on 2026-08-03: no normalizedName, members as strings, one
     archived group, one closed membership. */
  const older = {
    version: 1,
    groups: [
      { id: 'group-1', name: 'Book club', state: 'active', createdAt: 100, updatedAt: 200,
        memberships: [{ personId: '1', addedAt: 100, removedAt: null }, { personId: '2', addedAt: 100, removedAt: 150 }] },
      { id: 'group-2', name: 'Old friends', state: 'archived', createdAt: 50, updatedAt: 60, memberships: [] }
    ]
  };
  const loose = Groups.normalizeStore(older);
  const strict = Groups.normalizeStore(older, true);
  assert.deepEqual(strict, loose, 'a restore of an older file is accepted, not refused');
  assert.deepEqual(loose.groups.map(group => group.normalizedName), ['book club', 'old friend']);
  for (const [index, group] of loose.groups.entries()) {
    const { normalizedName, ...rest } = group;
    assert.deepEqual(rest, older.groups[index], 'every field that existed is exactly as it was');
  }
  /* Nothing about people lives in the group store, so there is nothing about people to
     migrate: the membership points at a person id and the person record is never read or
     written by a load. */
  assert.equal(Groups.normalizeStore({ version: 2, groups: [] }, true), null, 'a version this build does not know is refused on restore');
});

test('a stored match key is never believed over the name', () => {
  const tampered = { version: 1, groups: [{ id: 'g', name: 'Startup Network', normalizedName: 'investors', state: 'active', createdAt: 1, updatedAt: 1, memberships: [] }] };
  const storage = new Map([[Groups.STORAGE_KEY, JSON.stringify(tampered)]]);
  const { store } = harness({ storage });
  assert.equal(store.find('Startup Network').status, 'found');
  assert.equal(store.find('Investors').status, 'not_found');
  assert.equal(store.get('g').normalizedName, 'startup network');
});
