/* The pipeline, and what happens to Hearth when somebody says yes.

   The two files beside this one grade the pieces: what a message normalizes into and how the
   proposal store behaves, and what the reading rules will and will not claim. This one grades
   the join — a fixture email going in one end and a canonical record coming out the other —
   and the three things that have to be true once it does:

   - **It lands in a store Hearth already had.** A plan is an Occurrence, an obligation is a
     Commitment in Tending, a fact is a life-context note, a lived event is a Journal entry.
     Nothing new holds anything, so nothing new has to be retrieved.
   - **It is found by the reads that already existed.** The second half of this file runs the
     real agent tools over a real Hearth built by tests/support/hearth-world.mjs, because a
     record that no retrieval reaches has not arrived anywhere the user can see. There is
     deliberately no tool for searching email, and a test says so.
   - **It never passes for something the user said.** Every record carries external
     provenance naming the message, and a user-written record and an email-derived one stay
     distinguishable at a glance.

   The clock is fixed at the message's own date throughout, so nothing here depends on the day
   it is run. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld } from './support/hearth-world.mjs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const External = require('../js/domain/external-context.js');
const Email = require('../js/integrations/email-source.js');
const Ingestion = require('../js/integrations/external-context-ingestion.js');
const LifeContext = require('../js/domain/life-context.js');
const Journal = require('../js/domain/journal.js');
const Commitments = require('../js/domain/commitment.js');
const Occurrences = require('../js/domain/occurrence.js');

const SENT = new Date(2026, 8, 1, 9, 0, 0).getTime();
const at = (year, month, date, hour = 0, minute = 0) => new Date(year, month - 1, date, hour, minute, 0, 0).getTime();

function memoryStorage() {
  const map = new Map();
  return { map, read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } };
}

const PEOPLE = () => ([
  { id: 1, name: 'Sarah Chen', cat: 'friends', email: 'sarah.chen@example.com', details: [] },
  { id: 2, name: 'Alex Rivera', cat: 'friends', email: 'alex.rivera@example.com', details: [] },
  { id: 3, name: 'Alex Chen', cat: 'friends', details: [] }
]);

const FROM_SARAH = {
  messageId: 'sarah-1',
  threadId: 'thread-1',
  from: 'Sarah Chen <sarah.chen@example.com>',
  to: 'me@example.com',
  date: SENT,
  subject: 'Dinner next week',
  body: [
    'We are meeting September 10 at 6 PM.',
    'Can you send the photos by Friday?',
    "I'm starting a new job at Fathom.",
    'It was so good seeing you on Saturday.'
  ].join('\n')
};

const NEWSLETTER = {
  messageId: 'shop-1',
  from: 'Deals <deals@shop.example>',
  to: 'me@example.com',
  date: SENT,
  subject: 'Our biggest sale ends Friday',
  body: 'Our biggest sale of the year ends Friday. Shop now and save.'
};

/* A whole external-context pipeline over real canonical stores, with nothing mocked but the
   mailbox. The stores are the same implementations `js/app.js` wires, so what this writes is
   what the product would write. */
function harness({ people = PEOPLE(), messages = [FROM_SARAH], userAddresses = ['me@example.com'], storage = memoryStorage() } = {}) {
  const roster = people;
  const commitmentList = [];
  const stores = {
    proposals: External.createExternalContextStore({ storage }),
    lifeContext: LifeContext.createLifeContextStore({ storage: memoryStorage() }),
    journal: Journal.createJournalStore({ storage: memoryStorage() }),
    occurrences: Occurrences.createOccurrenceStore({ storage: memoryStorage() }),
    commitments: Commitments.createCommitmentStore({ list: () => commitmentList, persist: () => true })
  };
  const provider = Email.createFixtureEmailProvider({ id: 'email', messages, userAddresses });
  const runtime = Ingestion.createExternalContextIngestion({
    store: stores.proposals,
    providers: [provider],
    getPeople: () => roster,
    lifeContext: stores.lifeContext,
    journalEntries: stores.journal,
    commitments: stores.commitments,
    occurrences: stores.occurrences
  });
  return { runtime, provider, stores, roster, commitmentList, storage };
}

const byKind = runtime => Object.fromEntries(runtime.pending({ limit: 50 }).map(one => [one.kind, one]));
const acceptAll = runtime => runtime.pending({ limit: 50 })
  .filter(one => one.acceptable)
  .map(one => runtime.accept(one.id));

// ── The pipeline ─────────────────────────────────────────────────────────────

test('a fixture email goes in and structured proposals come out', () => {
  const { runtime } = harness();
  const run = runtime.ingest();
  assert.equal(run.ok, true);
  assert.equal(run.status, 'read');
  assert.equal(run.items, 1);
  const held = byKind(runtime);
  assert.equal(held.plan.mutation.startDate, at(2026, 9, 10, 18, 0));
  assert.equal(held.commitment.mutation.dueAt, at(2026, 9, 5) - 1);
  assert.equal(held.person_context.mutation.kind, 'life_event');
  assert.equal(held.journal.mutation.day, '2026-08-29');
  for (const proposal of Object.values(held)) assert.equal(proposal.personId, '1');
});

test('no provider is a different answer from a provider holding nothing', () => {
  const { runtime } = harness({ messages: [] });
  assert.equal(runtime.ingest().status, 'empty');
  const bare = Ingestion.createExternalContextIngestion({ store: External.createExternalContextStore({ storage: memoryStorage() }) });
  assert.equal(bare.ingest().status, 'unavailable');
  assert.equal(bare.ingest().reason, 'no_provider');
});

test('a provider that cannot be read reports unavailable rather than an empty mailbox', () => {
  const { runtime, provider } = harness();
  provider.setAvailable(false);
  const run = runtime.ingest();
  assert.equal(run.status, 'unavailable');
  assert.equal(run.reason, 'not_readable');
});

// ── Person resolution ────────────────────────────────────────────────────────

test('a sender Hearth already holds resolves by address', () => {
  const { runtime } = harness();
  assert.deepEqual(runtime.resolveSender({ address: 'Sarah.Chen@Example.com' }), { personId: '1', name: 'Sarah Chen', via: 'email' });
});

test('an unknown sender is left unknown, and no person is created for them', () => {
  const { runtime, roster } = harness({ messages: [NEWSLETTER, { ...FROM_SARAH, from: 'Someone New <new@elsewhere.example>' }] });
  const before = roster.length;
  runtime.ingest();
  assert.equal(roster.length, before, 'ingestion must never add anybody to the roster');
  assert.equal(runtime.resolveSender({ address: 'new@elsewhere.example', name: 'Someone New' }), null);
  for (const proposal of runtime.pending({ limit: 50 })) {
    if (proposal.kind === External.PROPOSAL_KIND.JOURNAL) continue;
    assert.equal(proposal.personId, null);
    assert.equal(proposal.acceptable, false);
  }
});

test('a first name is not enough evidence when the message came from a stranger', () => {
  const { runtime } = harness();
  // Two people called Alex. Neither is picked, and neither would be if there were only one.
  assert.equal(runtime.resolveSender({ name: 'Alex' }), null);
  assert.equal(runtime.resolveSender({ name: 'Sarah' }), null);
  assert.deepEqual(runtime.resolveSender({ name: 'Alex Rivera' }), { personId: '2', name: 'Alex Rivera', via: 'exact_name' });
});

test('two people sharing an address resolve to neither', () => {
  const people = PEOPLE();
  people[1].email = 'sarah.chen@example.com';
  const { runtime } = harness({ people });
  assert.equal(runtime.resolveSender({ address: 'sarah.chen@example.com' }), null);
});

test('accepting is refused when the person has gone since the proposal was made', () => {
  const { runtime, roster } = harness();
  runtime.ingest();
  const plan = byKind(runtime).plan;
  roster.splice(0, 1);
  assert.equal(runtime.accept(plan.id).reason, 'unresolved_person');
});

// ── Acceptance into the canonical stores ─────────────────────────────────────

test('accepting a plan creates one draft Occurrence and nothing that reaches a calendar', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  const accepted = runtime.accept(byKind(runtime).plan.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.store, 'occurrences');
  const [occurrence] = stores.occurrences.all();
  assert.equal(occurrence.title, 'Dinner next week');
  assert.equal(occurrence.startDate, at(2026, 9, 10, 18, 0));
  assert.deepEqual(occurrence.participantIds, ['1']);
  /* Draft, so it is invisible to linkable() and can never be written to Apple Calendar
     without the user confirming it in Tending, exactly like a plan the agent proposes. */
  assert.equal(occurrence.lifecycleStatus, 'draft');
  assert.equal(stores.occurrences.linkable().length, 0);
});

test('accepting an obligation creates a Commitment in the store Tending already reads', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  assert.equal(runtime.accept(byKind(runtime).commitment.id).store, 'commitments');
  const [commitment] = stores.commitments.unresolved();
  assert.equal(commitment.kind, 'follow_up');
  assert.equal(commitment.owedToPersonId, null);
  assert.equal(commitment.dueAt, at(2026, 9, 5) - 1);
  assert.equal(commitment.personId, '1');
  assert.equal(commitment.personName, 'Sarah Chen');
});

test('accepting relationship context writes one life-context note about that person', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  assert.equal(runtime.accept(byKind(runtime).person_context.id).store, 'life_context');
  const notes = stores.lifeContext.forPerson('1');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, 'life_event');
  assert.match(notes[0].text, /Fathom/);
});

test('accepting a lived event writes one Journal entry, in Hearth’s voice rather than the user’s', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  assert.equal(runtime.accept(byKind(runtime).journal.id).store, 'journal');
  const [entry] = stores.journal.forDay('2026-08-29');
  /* `composed` is what Tales labels "Hearth put this together". A record Hearth assembled must
     never read back as the user's own words on a day they did not write about. */
  assert.equal(entry.provenance.source, 'composed');
  assert.match(entry.text, /^Sarah Chen wrote: /);
});

test('an ambiguous proposal cannot be accepted, however it is asked', () => {
  const { runtime, stores } = harness({
    messages: [{ ...FROM_SARAH, messageId: 'loose-1', body: 'Maybe we should hang out sometime.' }]
  });
  runtime.ingest();
  const [proposal] = runtime.pending();
  assert.equal(proposal.acceptable, false);
  assert.equal(runtime.accept(proposal.id).reason, 'ambiguous_interpretation');
  assert.equal(stores.occurrences.all().length, 0);
});

test('a canonical store that will not write leaves the proposal pending and says so', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  const plan = byKind(runtime).plan;
  const refusing = Ingestion.createExternalContextIngestion({
    store: stores.proposals,
    getPeople: () => PEOPLE(),
    occurrences: { create: () => ({ ok: false, reason: 'persistence_failed' }), bySourceId: () => [] }
  });
  const result = refusing.accept(plan.id);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'persistence_failed');
  assert.equal(stores.proposals.find(plan.id).status, External.PROPOSAL_STATUS.PENDING);
});

// ── Idempotency, end to end ──────────────────────────────────────────────────

test('the same email ingested twice yields one of everything', () => {
  const { runtime, stores, commitmentList } = harness();
  runtime.ingest();
  acceptAll(runtime);
  const after = () => ({
    occurrences: stores.occurrences.all().length,
    commitments: commitmentList.length,
    notes: stores.lifeContext.all().length,
    journal: stores.journal.all().length,
    proposals: stores.proposals.all().length
  });
  const once = after();
  runtime.ingest();
  runtime.ingest();
  assert.deepEqual(after(), once);
  assert.deepEqual(once, { occurrences: 1, commitments: 1, notes: 1, journal: 1, proposals: 4 });
});

test('a rejection is not asked again when the same unchanged email is reprocessed', () => {
  const { runtime } = harness();
  runtime.ingest();
  const plan = byKind(runtime).plan;
  assert.equal(runtime.reject(plan.id).ok, true);
  runtime.ingest();
  assert.equal(byKind(runtime).plan, undefined);
  assert.equal(runtime.find(plan.id).status, External.PROPOSAL_STATUS.REJECTED);
});

test('accepting the same proposal twice writes one record, not two', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  const plan = byKind(runtime).plan;
  assert.equal(runtime.accept(plan.id).ok, true);
  assert.equal(runtime.accept(plan.id).reason, 'already_accepted');
  assert.equal(stores.occurrences.all().length, 1);
});

test('a canonical record already written is found rather than written again', () => {
  /* What a restore, or a second device, actually looks like: the proposal store has lost the
     acceptance but the canonical store has not lost the record. Every store's own idempotency
     has to catch it, which is why acceptance writes through their create paths. */
  const shared = memoryStorage();
  const first = harness({ storage: shared });
  first.runtime.ingest();
  acceptAll(first.runtime);

  const second = Ingestion.createExternalContextIngestion({
    store: External.createExternalContextStore({ storage: memoryStorage() }),
    providers: [first.provider],
    getPeople: () => first.roster,
    lifeContext: first.stores.lifeContext,
    journalEntries: first.stores.journal,
    commitments: first.stores.commitments,
    occurrences: first.stores.occurrences
  });
  second.ingest();
  const results = acceptAll(second);
  assert.equal(results.length, 4);
  assert.ok(results.every(one => one.ok), JSON.stringify(results));
  assert.deepEqual({
    occurrences: first.stores.occurrences.all().length,
    commitments: first.commitmentList.length,
    notes: first.stores.lifeContext.all().length,
    journal: first.stores.journal.all().length
  }, { occurrences: 1, commitments: 1, notes: 1, journal: 1 });
});

// ── Provenance ───────────────────────────────────────────────────────────────

test('every externally derived record names the message it came from', () => {
  const { runtime, stores, commitmentList } = harness();
  runtime.ingest();
  acceptAll(runtime);
  const provenances = [
    stores.occurrences.all()[0].provenance,
    commitmentList[0].provenance,
    stores.lifeContext.all()[0].provenance
  ];
  for (const provenance of provenances) {
    assert.equal(provenance.sourceType, External.SOURCE_TYPE);
    assert.match(provenance.sourceId, /^email:sarah-1#/);
    assert.match(provenance.mutationId, /^external:/);
  }
  assert.match(stores.journal.all()[0].provenance.sourceId, /^email:sarah-1#/);
});

test('a record the user made and one Hearth read stay distinguishable', () => {
  const { runtime, stores } = harness();
  runtime.ingest();
  acceptAll(runtime);
  stores.lifeContext.record({ kind: 'fact', personIds: ['1'], text: 'Sarah runs the north gym climbing night.' });
  stores.journal.record({ day: '2026-08-29', text: 'A long walk, then the rain.', provenance: { source: 'written' } });

  const notes = stores.lifeContext.forPerson('1');
  assert.equal(notes.filter(one => one.provenance.sourceType === External.SOURCE_TYPE).length, 1);
  assert.equal(notes.filter(one => one.provenance.sourceType === 'manual').length, 1);
  const entries = stores.journal.forDay('2026-08-29');
  assert.equal(entries.filter(one => one.provenance.source === 'composed').length, 1);
  assert.equal(entries.filter(one => one.provenance.source === 'written').length, 1);
  // Only the externally derived ones carry a source; the user's own words came from nowhere else.
  assert.equal(entries.find(one => one.provenance.source === 'written').provenance.sourceId, null);
});

test('the person sheet says an emailed note came from an email rather than from the user', () => {
  const app = fs.readFileSync('js/app.js', 'utf8');
  const source = app.match(/function noteSource\(note\)\{[\s\S]*?\n  \}/);
  assert.ok(source, 'noteSource is missing from js/app.js');
  /* It has to read the field the store actually writes. Reading `source` alone made every
     note fall through to "you told Hearth", which was harmless while the user was the only
     writer and a false claim the moment an outside source could reach this store. */
  assert.match(source[0], /provenance\?\.sourceType/);
  assert.match(source[0], /how==='external'/);
  assert.equal(/return 'you told Hearth';\s*\}\s*$/.test(source[0].replace(/\r/g, '')), true);
});

// ── Retrieval, through the reads that already existed ────────────────────────

/* A real Hearth with the real bridge, so these assertions run the actual agent tools rather
   than a re-implementation of them. The runtime is built inside the same context, over the
   same stores the tools read. */
function world() {
  const built = createWorld({ people: PEOPLE(), provider: undefined });
  for (const file of [
    '../js/domain/external-context.js',
    '../js/integrations/email-source.js',
    '../js/integrations/external-context-interpreter.js',
    '../js/integrations/external-context-ingestion.js'
  ]) built.evaluate(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));

  built.evaluate(`
    HearthExternalProposals = HearthExternalContextStore.createExternalContextStore({ storage: __storage });
    __external = HearthExternalContextIngestion.createExternalContextIngestion({
      store: HearthExternalProposals,
      providers: [HearthEmailSource.createFixtureEmailProvider({
        id: 'email',
        userAddresses: ['me@example.com'],
        messages: ${JSON.stringify([FROM_SARAH])}
      })],
      getPeople: () => PEOPLE,
      lifeContext: HearthLifeContext,
      journalEntries: HearthJournal,
      commitments: HearthCommitments.createCommitmentStore({ list: () => COMMITMENTS, persist: () => true }),
      occurrences: HearthCalendarStack.occurrences
    });
    __external.ingest();
    __external.pending({ limit: 50 }).filter(p => p.acceptable).map(p => __external.accept(p.id));
  `);
  return built;
}

/* Straight through the kernel, the way every other retrieval test in this repository calls a
   tool: what is being graded is the capability, not a model's use of it. The revision is read
   for each call, because a tool that changed anything bumps it and the next call would
   otherwise be refused as stale — which is the kernel doing its job. */
const callTool = async (built, name, args = {}) => {
  const kernel = built.globalObject.HearthAgentKernelInstance;
  const result = await kernel.tools.execute(
    { id: `call-${name}`, name, arguments: args, contextRevision: built.globalObject.HearthAgent.getContext().revision },
    { sessionId: 'external-context' }
  );
  assert.equal(result.ok, true, `${name} did not answer: ${JSON.stringify(result)}`);
  return result.value;
};

test('an accepted plan surfaces through the existing scheduled-occurrence read', async () => {
  const built = world();
  const answer = await callTool(built, 'get_scheduled_occurrences', {
    start_at: new Date(at(2026, 9, 1)).toISOString(),
    end_at: new Date(at(2026, 9, 30)).toISOString()
  });
  const found = (answer.occurrences || []).find(one => /Dinner next week/.test(one.title || ''));
  assert.ok(found, `the accepted plan is not in ${JSON.stringify(answer)}`);
  assert.deepEqual(found.people, [{ personId: '1', name: 'Sarah Chen' }]);
});

test('an accepted obligation surfaces through the existing open-commitments read', async () => {
  const built = world();
  const answer = await callTool(built, 'get_open_commitments', {});
  const found = JSON.stringify(answer);
  assert.match(found, /send the photos/i, `the accepted obligation is not in ${found}`);
});

test('accepted relationship context surfaces on the existing person-knowledge path', async () => {
  const built = world();
  const said = JSON.stringify(await callTool(built, 'get_person_context', { person_id: '1' }));
  assert.match(said, /Fathom/);
  assert.match(said, /send the photos/i);
});

test('an accepted lived event surfaces through get_day', async () => {
  const built = world();
  const answer = JSON.stringify(await callTool(built, 'get_day', { date: '2026-08-29' }));
  assert.ok(answer.includes('Sarah Chen wrote'), `the accepted journal entry is not in ${answer}`);
});

test('Hearth retrieves life context and offers no way to search an email archive', () => {
  const bridge = fs.readFileSync('js/integrations/hearth-agent-bridge.js', 'utf8');
  const registered = [...bridge.matchAll(/registerTool\('([a-z_]+)'/g)].map(match => match[1]);
  const mail = registered.filter(name => /email|inbox|mailbox|external|message|mail/.test(name));
  /* Two, and both of them write. The boundary this test has always pinned is that external
     context reaches the model as life context and never as an archive it can go through, so
     what it forbids is a *read* over somebody's mail — `search_email_memory`,
     `get_external_items`, an inbox listing. Answering one message the user was already shown
     is a different act, and the two tools that do it are named here so a third cannot arrive
     without this assertion being reconsidered. */
  assert.deepEqual(mail.sort(), [
    'draft_email_reply',
    /* Older than any of this and outward in name only: it holds a message for the user to
       read and has never had a way to send one. */
    'draft_outreach_message',
    'send_email_reply'
  ]);
  const policyOf = name => new RegExp(`registerTool\\('${name}',[\\s\\S]{0,800}?POLICIES\\.([A-Z_]+)`).exec(bridge)?.[1];
  assert.equal(policyOf('draft_email_reply'), 'LOCAL_REVERSIBLE');
  assert.equal(policyOf('send_email_reply'), 'CONFIRMATION_REQUIRED');
  assert.ok(!registered.some(name => /^(get|list|search|find|read)_/.test(name) && /email|inbox|mailbox|external|mail/.test(name)),
    'external context must reach the model as life context, never as an archive it searches');
  /* And Phase 08 still adds no tool at all: accepting something from outside Hearth into
     somebody's canonical record is a decision a person makes, not one the model makes on
     their behalf. The reply tools reach the reply runtime and never the proposal store. */
  assert.equal(bridge.includes('HearthExternalContext'), false);
  assert.equal(bridge.includes('hearthExternalContext'), false);
});

// ── Storage ──────────────────────────────────────────────────────────────────

test('the proposal store is declared in the storage inventory, and travels with the user', () => {
  const app = fs.readFileSync('js/app.js', 'utf8');
  const literal = app.match(/const HEARTH_STORAGE_INVENTORY = Object\.freeze\(\[[\s\S]*?\n\]\);/);
  assert.ok(literal, 'HEARTH_STORAGE_INVENTORY is missing from js/app.js');
  // eslint-disable-next-line no-eval
  const entries = eval(literal[0].replace('const HEARTH_STORAGE_INVENTORY = ', '').replace(/;$/, ''));
  const entry = entries.find(one => one.key === External.STORAGE_KEY);
  assert.ok(entry, `${External.STORAGE_KEY} is not declared in HEARTH_STORAGE_INVENTORY`);
  // Backed up and mirrored, because a dismissal is the user's own answer and losing it means
  // the same rejected proposal comes back.
  assert.equal(entry.disposition, 'canonical');
  // Cleared before a restore applies an incoming file, because a proposal names a person by
  // integer id and a restored person #1 would otherwise inherit somebody else's mail.
  assert.equal(entry.personScoped, true);
});

test('backup, reset and restore all reach it, because all three are derived from the inventory', () => {
  const app = fs.readFileSync('js/app.js', 'utf8');
  assert.match(app, /const HEARTH_BACKED_UP = Object\.freeze\(HEARTH_STORAGE_INVENTORY[\s\S]*?disposition==='canonical'/);
  assert.match(app, /const HEARTH_RESET_KEYS = Object\.freeze\(HEARTH_STORAGE_INVENTORY[\s\S]*?disposition!=='dead'/);
  assert.match(app, /const HEARTH_PERSON_SCOPED_KEYS = Object\.freeze\(HEARTH_STORAGE_INVENTORY[\s\S]*?personScoped/);
});

test('the ingestion pipeline introduces exactly one persistent key', () => {
  const found = new Set();
  for (const file of [
    'js/domain/external-context.js',
    'js/integrations/email-source.js',
    'js/integrations/external-context-interpreter.js',
    'js/integrations/external-context-ingestion.js'
  ]) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/['"`]((?:hearth|fireside)_[a-z0-9_]+)['"`]/g)) found.add(match[1]);
  }
  // The commitment key is the store Tending already owns, reached rather than introduced.
  assert.deepEqual([...found].sort(), ['fireside_commitments', 'hearth_external_context_v1']);
});

test('the shipped app connects nothing to anybody’s mail until somebody connects it', () => {
  const wiring = fs.readFileSync('js/integrations/external-context-ingestion.js', 'utf8');
  const wired = wiring.match(/function wireExternalContext\(global\)[\s\S]*?\n  \}/);
  assert.ok(wired, 'wireExternalContext is missing');
  assert.equal(/createFixtureEmailProvider/.test(wired[0]), false,
    'a provider registered by default would report itself available with no account behind it');
  const built = createWorld({ people: PEOPLE(), provider: undefined });
  built.evaluate(fs.readFileSync(new URL('../js/domain/external-context.js', import.meta.url), 'utf8'));
  built.evaluate(fs.readFileSync(new URL('../js/integrations/email-source.js', import.meta.url), 'utf8'));
  built.evaluate(fs.readFileSync(new URL('../js/integrations/external-context-interpreter.js', import.meta.url), 'utf8'));
  built.evaluate(fs.readFileSync(new URL('../js/integrations/external-context-ingestion.js', import.meta.url), 'utf8'));
  const described = JSON.parse(built.evaluate('JSON.stringify(hearthExternalContext().describe())'));
  assert.deepEqual(described.providers, []);
  assert.equal(described.readable, 0);
  assert.equal(described.pending, 0);
});
