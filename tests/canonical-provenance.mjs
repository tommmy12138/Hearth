/* On what basis a claim is allowed to be true in Hearth.

   `sourceType` answers *through which door did this arrive* — a conversation, somebody typing,
   a calendar, a migration. It has never answered *and how does Hearth know it*. The obvious
   next move is to add a second field saying `user_stated` or `model_inferred`, so that a later
   Journal cannot quietly turn a guess into a memory.

   That field is not built, and this file is the argument for why, kept as tests rather than as
   a paragraph somebody can disagree with later.

   **Nothing Hearth writes deterministically is an inference.** The origins that actually reach a
   canonical store are a sentence the user said, a person typing into a form, a derivation from
   another canonical record, or a migration. No code path anywhere derives a belief about the
   user and files it.

   **Prose is not a claim.** The assistant can say "Ryan probably enjoyed that" and it changes
   nothing: a claim enters canonical state only through a typed tool call, and the sentence the
   model speaks is never one.

   **And the field could not be trusted if it existed.** Whether a note is something the user
   said or something the model concluded is a fact about the meaning of a sentence — which is
   exactly the thing the model owns and Hearth does not see. The coordinator receives structured
   text, never the user's own words, so Hearth could not stamp such a field itself; the model
   would have to. A model that will write an inference as a fact will write `user_stated` beside
   it, and Hearth would then be holding a field that looks like a guarantee and is only a claim
   about the model's own honesty. Worse than absent: absent is legible.

   What Hearth enforces instead is narrower and real, and it is what these tests hold: the model
   chooses the words, and Hearth alone decides the channel, the session, the moment and the time.

   If a later phase gives Hearth a second reader that genuinely needs the distinction — Journal
   synthesis being the obvious one — this file is where the reasoning to overturn lives. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
const LifeContext = require('../js/domain/life-context.js');

/* ── Prose is not a claim ──────────────────────────────────────────────────────── */

test('an inference the assistant says out loud does not become anything Hearth holds', async () => {
  const provider = scriptedProvider([
    { text: 'Ryan probably enjoyed that dinner, and he seems happier lately.' }
  ]);
  const world = createWorld({ provider });

  const result = await world.intelligence.send('I had dinner with Ryan');

  assert.equal(result.ok, true, 'the turn answered');
  assert.match(result.text, /probably/, 'and the answer really was an inference');
  assert.equal(result.actions.length, 0, 'nothing was called');

  const state = world.state();
  assert.equal(state.current.length, 0, 'no life context');
  assert.equal(state.occurrences.length, 0, 'no occurrence');
  assert.equal(world.globalObject.HearthMemories.all().length, 0, 'no memory');
  assert.equal(world.openCommitments().length, 0, 'no commitment');
});

test('what the assistant said is kept only where it is marked as a diagnostic, never as truth', () => {
  const app = readFileSync('js/app.js', 'utf8');
  const inventory = app.slice(app.indexOf('fireside_memories_v1'), app.indexOf('fireside_memories_v1') + 8000);

  assert.match(
    inventory, /hearth_dev_trace_v1',\s*disposition:'diagnostic'/,
    'the one store that can hold a reply is a diagnostic, off by default'
  );
  for (const canonical of ['fireside_memories_v1', 'hearth_life_context_v1']) {
    assert.match(inventory, new RegExp(`${canonical}',\\s+disposition:'canonical'`), `${canonical} is canonical`);
  }
});

/* ── Hearth stamps the channel; the model never does ───────────────────────────── */

test('no tool lets the model say where a claim came from', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const offered = new Set(world.globalObject.HearthIntelligence.getAvailableToolNames());
  const tools = JSON.parse(JSON.stringify(world.globalObject.HearthAgentKernelInstance.tools.listTools()))
    .filter(tool => offered.has(tool.name));

  const claimsOrigin = [];
  const walk = (schema, path) => {
    if (!schema || typeof schema !== 'object') return;
    for (const [key, child] of Object.entries(schema.properties || {})) {
      if (/^(provenance|source_?type|origin|source)$/i.test(key)) claimsOrigin.push(`${path}.${key}`);
      walk(child, `${path}.${key}`);
    }
    if (schema.items) walk(schema.items, `${path}[]`);
  };
  for (const tool of tools) walk(tool.inputSchema, tool.name);

  assert.deepEqual(
    claimsOrigin, [],
    'a model that could name its own source could launder an inference into a user statement'
  );
});

test('Hearth stamps the channel, the conversation and the moment on what the model writes', async () => {
  const provider = scriptedProvider([
    { toolCalls: [{ name: 'remember_life_context', arguments: {
      mutation_id: 'mut-prov-1',
      notes: [{ person_ref: 'Ryan', kind: 'fact', text: 'Ryan works at Fathom' }]
    } }] },
    { text: 'kept' }
  ]);
  const world = createWorld({ provider });
  await world.intelligence.send('Ryan works at Fathom');

  const [note] = world.factsFor('3');
  assert.equal(note.provenance.sourceType, 'conversation', 'the channel is the one Hearth knows it used');
  assert.equal(note.provenance.sessionId, world.intelligence.getStatus().sessionId);
  assert.equal(note.provenance.mutationId, 'mut-prov-1');
  assert.ok(note.provenance.createdAt > 0, 'and when it was told');
});

/* ── The origins that actually exist ───────────────────────────────────────────── */

test('the channels a note may carry describe doors, not degrees of belief', () => {
  const store = LifeContext.createLifeContextStore({ storage: mapStorage() });
  const written = new Set();

  for (const sourceType of ['conversation', 'manual', 'calendar', 'system', 'imported']) {
    const result = store.record({
      kind: 'fact', personIds: ['1'], text: `a claim arriving by ${sourceType}`,
      provenance: { sourceType }
    });
    assert.equal(result.ok, true);
    written.add(result.note.provenance.sourceType);
  }

  assert.deepEqual(
    [...written].sort(),
    ['calendar', 'conversation', 'imported', 'manual', 'system'],
    'every one of these names a way in, and none of them names an inference'
  );
});

test('a channel Hearth does not recognise is not invented into existence', () => {
  const store = LifeContext.createLifeContextStore({ storage: mapStorage() });

  const result = store.record({
    kind: 'fact', personIds: ['1'], text: 'a claim of unknown origin',
    provenance: { sourceType: 'model_inferred' }
  });

  assert.equal(result.ok, true, 'the note is still kept');
  assert.equal(
    result.note.provenance.sourceType, 'manual',
    'but an unrecognised channel falls to the store default rather than becoming a new kind of truth'
  );
});

/* ── Confidence stays the user's hedge ─────────────────────────────────────────── */

test('confidence records that the user hedged, not that Hearth is unsure', async () => {
  const provider = scriptedProvider([
    { toolCalls: [{ name: 'remember_life_context', arguments: {
      mutation_id: 'mut-prov-2',
      notes: [
        { person_ref: 'Ryan', kind: 'fact', text: 'Ryan’s birthday is April the twelfth', confidence: 'uncertain' },
        { person_ref: 'Kelly', kind: 'fact', text: 'Kelly lives in Denver now' }
      ]
    } }] },
    { text: 'kept' }
  ]);
  const world = createWorld({ provider });
  await world.intelligence.send('I think Ryan’s birthday might be April 12. Kelly lives in Denver now.');

  const [hedged] = world.factsFor('3');
  const [stated] = world.factsFor('4');
  assert.equal(hedged.confidence, 'uncertain', 'a hedge is kept as a hedge');
  assert.equal(stated.confidence, 'stated', 'and an unhedged claim is stated');
});

test('confidence has two values, so nothing can score how true a claim about someone is', () => {
  const store = LifeContext.createLifeContextStore({ storage: mapStorage() });

  const scored = store.record({
    kind: 'fact', personIds: ['1'], text: 'a claim someone tried to score', confidence: 0.82
  });

  assert.equal(scored.note.confidence, 'stated', 'a number is not a confidence Hearth understands');
  assert.equal(typeof scored.note.confidence, 'string');
});

/* ── Legacy records ────────────────────────────────────────────────────────────── */

test('a note written before Hearth tracked provenance stays readable and claims no history', () => {
  const storage = mapStorage();
  storage.write('hearth_life_context_v1', JSON.stringify({
    version: 1,
    notes: [{ id: 'note-legacy', kind: 'fact', personIds: ['1'], text: 'Something kept long ago', createdAt: 1000 }]
  }));
  const store = LifeContext.createLifeContextStore({ storage });

  const [note] = store.all();
  assert.equal(note.text, 'Something kept long ago', 'it is still there');
  assert.equal(note.provenance.sessionId, null, 'and does not gain a conversation it never had');
  assert.equal(note.provenance.turnId, null);
  assert.equal(note.provenance.mutationId, null);
  assert.equal(note.confidence, 'stated', 'nor a hedge nobody made');
});

function mapStorage() {
  const held = new Map();
  return {
    read: key => (held.has(key) ? held.get(key) : null),
    write: (key, value) => { held.set(key, value); return true; }
  };
}
