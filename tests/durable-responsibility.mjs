/* Where a responsibility with nobody in it currently stops, and why it stops there.

   "I promised Mom I'd call her tomorrow" is a commitment and works: a kind, someone it is owed
   to, a date, and a place in Tending under her.

   "I need to return the library book tomorrow" is also something the user said they would do —
   `js/domain/commitment.js` even has the word for it, `intention`, defined as the user's own
   resolve told to no one. It cannot be stored. This file holds that boundary in place, because
   the boundary is a decision and it should fail loudly rather than be loosened by somebody who
   thinks it is an oversight.

   The block is not one check. It is three, at every layer:

     · the tool schema requires `person_ref`;
     · the mutation coordinator resolves it or rejects the whole write;
     · the store refuses `personId: null` unless `groupActivity` is set.

   That last one is the interesting one, because it means personless commitments already exist:
   a group activity writes `personId: null` today and is filed happily (`js/app.js`, where a
   Gathering group plan becomes a commitment). So the store is not the obstacle, and "make the
   person optional" is a one-line change.

   It is the wrong one-line change, and that is the finding. Every surface that shows a
   commitment is person-scoped — Tending's follow-ups filter on `personId === person.id`, and the
   notification queue drops any commitment whose person it cannot find. A personless intention
   would be written, would be returned by `get_open_commitments`, and would appear nowhere the
   user ever looks. Hearth would say it had kept it and then never mention it again, which is
   worse than declining.

   Giving it somewhere to live means deciding whether Tending — "what currently deserves
   attention", built around people — holds errands that are about nobody. `AGENTS.md` says
   Hearth is not a task manager and that relationships are not tasks; `docs/architecture/retrieval-contract.md`
   §6 says the same gap blocks whole-life assistance. Those pull in opposite directions, and
   which wins is the owner's call, not a capture-pipeline fix.

   So: deferred, deliberately, with the shape of it written down. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
const Commitment = require('../js/domain/commitment.js');

const DAY = 86400000;

function agent() {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const kernel = world.globalObject.HearthAgentKernelInstance;
  const call = (name, args) => kernel.tools.execute({
    name, arguments: args, contextRevision: kernel.context.getRevision()
  }, { sessionId: 'responsibility' });
  return { world, call };
}

/* ── What works ────────────────────────────────────────────────────────────────── */

test('a promise made to somebody is kept, owed to them, and due when they were told', async () => {
  const { world, call } = agent();

  const result = await call('create_commitment', {
    mutation_id: 'resp-1',
    person_ref: 'Arthur',
    text: 'Call him tomorrow',
    kind: 'promise',
    completion_effect: 'interaction',
    due_at: new Date(Date.now() + DAY).toISOString(),
    owed_to_ref: 'Arthur'
  });

  assert.equal(result.ok, true);
  assert.equal(result.value.ok, true, JSON.stringify(result.value));

  const [kept] = world.openCommitments();
  assert.equal(kept.kind, 'promise');
  assert.equal(String(kept.personId), '5');
  assert.equal(String(kept.owedToPersonId), '5', 'a promise carries who it was made to');
});

/* ── Where the errand stops ────────────────────────────────────────────────────── */

test('a responsibility with nobody in it is refused at the tool boundary', async () => {
  const { call } = agent();

  const missing = await call('create_commitment', {
    mutation_id: 'resp-2', text: 'Return the library book', kind: 'intention'
  });
  assert.equal(missing.status, 'invalid_arguments');
  assert.ok(missing.errors.some(error => /person_ref is required/.test(error)));

  const empty = await call('create_commitment', {
    mutation_id: 'resp-3', person_ref: '', text: 'Return the library book', kind: 'intention'
  });
  assert.equal(empty.status, 'invalid_arguments', 'and an empty reference is not a way around it');
});

test('naming the user themselves does not work either, and does not invent a person', async () => {
  const { world, call } = agent();
  const before = world.roster().length;

  const result = await call('create_commitment', {
    mutation_id: 'resp-4', person_ref: 'myself', text: 'Return the library book', kind: 'intention'
  });

  assert.equal(result.value.ok, false);
  assert.equal(result.value.rejected[0].reason, 'unresolved_person');
  assert.equal(world.roster().length, before, 'no "myself" was created to satisfy the field');
  assert.equal(world.openCommitments().length, 0, 'and nothing was half-written');
});

test('a note is not a way round it either, so there is no back door', async () => {
  const { call } = agent();

  const result = await call('remember_life_context', {
    mutation_id: 'resp-5',
    notes: [{ person_ref: '', kind: 'context', text: 'Return the library book tomorrow' }]
  });

  assert.equal(result.status, 'invalid_arguments', 'life context is about somebody, by construction');
});

/* ── The store is not the obstacle ─────────────────────────────────────────────── */

test('the store already keeps a commitment with no person, when something says it is not about one', () => {
  const store = Commitment.createCommitmentStore({
    list: () => held,
    persist: () => true
  });
  const held = [];

  const group = store.create({
    personId: null, personName: 'Family', groupActivity: true,
    text: 'Bring something to the family dinner', kind: 'intention'
  });
  assert.ok(group.id || group.ok !== false, `a group commitment is filed: ${JSON.stringify(group)}`);

  const errand = store.create({
    personId: null, personName: null,
    text: 'Return the library book', kind: 'intention'
  });
  assert.equal(errand.ok, false);
  assert.equal(
    errand.reason, 'unresolved_person',
    'so the block is a decision about what a commitment is for, not a limit of the store'
  );
});

/* ── Why loosening it is not the fix ───────────────────────────────────────────── */

test('every surface that shows a commitment is person-scoped, so a personless one would be invisible', async () => {
  const { call } = agent();

  await call('create_commitment', {
    mutation_id: 'resp-6', person_ref: 'Arthur', text: 'Call him tomorrow', kind: 'promise'
  });

  /* The agent can see it without naming anybody — retrieval is not the gap. */
  const open = await call('get_open_commitments', {});
  assert.equal(open.value.found, 1, 'retrieval reaches commitments without a person filter');

  /* But everything the user looks at asks a person for theirs. Read from source, because the
     claim being pinned is about the surfaces themselves rather than about this fixture. */
  const source = readFileSync('js/app.js', 'utf8');
  assert.match(
    source, /function relevantFollowups\(p\)\{return commitments\(\)\.filter\(c=>String\(c\.personId\)===String\(p\.id\)/,
    'Tending asks a person for their follow-ups'
  );
  assert.match(
    source, /commitmentsList\(\)\.filter\(c=>c\.status==='open'\)\.forEach\(c=>\{\s*const p=personForId\(c\.personId\); if\(!p \|\| p\.archived\) return;/,
    'and the notification queue drops any commitment whose person it cannot find'
  );
});
