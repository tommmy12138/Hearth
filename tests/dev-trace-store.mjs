/* The development trace, graded on what it refuses to keep.

   A diagnostic log is the easiest place in a personal-life product to accidentally build the
   most invasive artifact in it. `dev-trace-store.js` exists to make yesterday's misbehaviour
   diagnosable; these tests exist to make sure that is all it does. Every assertion below is
   about a boundary rather than a feature, because the feature failing is visible and the
   boundary failing is not. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './support/hearth-world.mjs';

const store = (options = {}) => {
  const world = createWorld();
  const module = world.globalObject.HearthDevTraceStore;
  const written = new Map();
  const storage = {
    read: key => (written.has(key) ? written.get(key) : null),
    write: (key, value) => { written.set(key, value); return true; }
  };
  return { module, written, store: module.createDevTraceStore({ storage, enabled: true, ...options }) };
};

const turnFixture = (overrides = {}) => ({
  turnId: 'turn-1', sessionId: 'conv-1', model: 'gpt-5.6-terra',
  userText: 'Ryan told me his marriage is struggling and he starts a new job Wednesday.',
  replyText: 'That is a lot at once. I will remember the job.',
  turn: { status: 'completed', roundTrips: 2, toolCalls: 2, durationMs: 1800, usage: [{ inputTokens: 900, outputTokens: 40 }], groundingWarnings: [], toolsOffered: 21 },
  actions: [{
    actionId: 'act-1', tool: 'remember_life_context', status: 'executed', kernelStatus: 'ok',
    durationMs: 12, externalWritten: false, error: null,
    arguments: {
      mutation_id: 'm-1',
      notes: [{ person_id: '3', kind: 'life_event', text: 'His marriage is struggling', confidence: 'stated' }]
    },
    value: { ok: true, notes: [{ id: 'note-77', kind: 'life_event' }] }
  }],
  ...overrides
});

/* ── Off by default ─────────────────────────────────────────────────────── */

test('the store keeps nothing until it is deliberately switched on', () => {
  const { module } = store();
  const off = module.createDevTraceStore({ enabled: false });
  assert.equal(off.recordTurn(turnFixture()), false);
  assert.equal(off.all().length, 0, 'a disabled store is not a quiet store, it is an empty one');
});

/* ── What is never kept ─────────────────────────────────────────────────── */

test('free-text tool arguments are reduced to their shape, never their content', () => {
  const { store: trace } = store();
  trace.recordTurn(turnFixture());
  const serialized = JSON.stringify(trace.all());

  /* The sentence about someone's marriage is the exact thing a trace must not become a copy
     of. Its length may survive; its words may not. */
  assert.ok(!serialized.includes('marriage is struggling'), 'the note text was not written');
  const note = trace.all()[0].actions[0].arguments.notes[0];
  assert.equal(note.text, 'text(26)', 'kept as a shape, which still distinguishes empty from verbose');
  assert.equal(note.kind, 'life_event', 'but the classification survives, because that is the diagnosis');
  assert.equal(note.person_id, '3', 'and so does who it was filed under');
});

test('anything that could be acted with is withheld even when handed over', () => {
  const { store: trace } = store();
  trace.recordTurn(turnFixture({
    actions: [{
      actionId: 'act-2', tool: 'commit_occurrence', status: 'pending_confirmation',
      arguments: { occurrence_id: 'occ-1', confirmationToken: 'tok-secret-abc', rollbackToken: 'roll-secret' },
      value: { ok: true }
    }]
  }));

  const serialized = JSON.stringify(trace.all());
  assert.ok(!serialized.includes('tok-secret-abc'), 'a confirmation token never reaches disk');
  assert.ok(!serialized.includes('roll-secret'), 'nor a rollback token');
  assert.equal(trace.all()[0].actions[0].arguments.confirmationToken, '[withheld]',
    'and its absence is recorded rather than silent');
  assert.equal(trace.all()[0].actions[0].arguments.occurrence_id, 'occ-1', 'the structural id is still there');
});

test('model reasoning is never stored, in any mode', () => {
  const { store: trace } = store({ retainText: true });
  trace.recordTurn(turnFixture({
    actions: [{
      actionId: 'act-3', tool: 'resolve_person', status: 'executed',
      arguments: { reference: 'Ryan', encrypted_content: 'opaque-reasoning-blob' },
      value: { ok: true, personId: '3' }
    }]
  }));

  /* Even with text retention explicitly on. Reasoning is the provider's opaque intermediate
     state — it is not evidence of anything Hearth did, and it is the least accountable thing
     in the system. */
  assert.ok(!JSON.stringify(trace.all()).includes('opaque-reasoning-blob'));
});

test('user text and replies are absent unless retention is explicitly requested', () => {
  const { store: quiet } = store();
  quiet.recordTurn(turnFixture());
  const record = quiet.all()[0];

  assert.equal(record.textRetained, undefined);
  assert.equal(record.userText, undefined, 'what the user said is not operational data');
  assert.equal(record.replyText, undefined);
  assert.ok(!JSON.stringify(record).includes('marriage'));
});

test('retained text is bounded and stamps every record that carries it', () => {
  const { store: loud } = store({ retainText: true });
  loud.recordTurn(turnFixture({ userText: 'x'.repeat(900) }));
  const record = loud.all()[0];

  /* The stamp matters more than the bound: a store where some records carry text and some do
     not is one nobody can reason about later. */
  assert.equal(record.textRetained, true, 'the record says what mode wrote it');
  assert.equal(record.userText.length, 300, 'and retention is bounded even when requested');
});

/* ── What is kept, because it is the diagnosis ──────────────────────────── */

test('a turn keeps the skeleton needed to explain it', () => {
  const { store: trace } = store();
  trace.recordTurn(turnFixture());
  const record = trace.all()[0];

  assert.equal(record.turnId, 'turn-1');
  assert.equal(record.sessionId, 'conv-1');
  assert.equal(record.model, 'gpt-5.6-terra');
  assert.equal(record.roundTrips, 2);
  assert.equal(record.latencyMs, 1800);
  assert.equal(record.inputTokens, 900);
  assert.equal(record.actions[0].tool, 'remember_life_context');
  assert.equal(record.actions[0].kernelStatus, 'ok');
  // The join back to canonical state: which record did this turn actually produce?
  assert.ok(record.actions[0].records.includes('id:note-77'), 'the record it created is identifiable');
});

test('retrieval is recorded as which families were read', () => {
  const { store: trace } = store();
  trace.recordTurn(turnFixture({
    actions: [
      { actionId: 'a', tool: 'resolve_person', status: 'executed', arguments: {}, value: {} },
      { actionId: 'b', tool: 'get_recent_interactions', status: 'executed', arguments: {}, value: {} },
      { actionId: 'c', tool: 'remember_life_context', status: 'executed', arguments: {}, value: {} }
    ]
  }));

  const record = trace.all()[0];
  assert.ok(record.retrieval.includes('get_recent_interactions'));
  assert.ok(!record.retrieval.includes('remember_life_context'), 'a write is not a retrieval');
});

test('failures are classified into a countable vocabulary', () => {
  const { module } = store();
  assert.equal(module.classifyError('model_timeout'), 'provider_transport');
  assert.equal(module.classifyError('model_unauthorized'), 'provider_configuration');
  assert.equal(module.classifyError('tool_budget_exhausted'), 'loop_budget');
  assert.equal(module.classifyError('stale_context'), 'context_staleness');
  assert.equal(module.classifyError('forbidden'), 'policy_refusal');
  // A completed turn is not an error, and must not inflate the counts.
  assert.equal(module.classifyError('completed'), null);
});

/* ── Bounds ─────────────────────────────────────────────────────────────── */

test('the store is bounded by count, newest kept', () => {
  const { store: trace } = store({ maxRecords: 3 });
  for (let index = 0; index < 8; index += 1) trace.recordTurn(turnFixture({ turnId: `turn-${index}` }));

  const all = trace.all();
  assert.equal(all.length, 3);
  assert.equal(all[0].turnId, 'turn-7', 'newest first');
});

test('the store is bounded by age', () => {
  let clock = 1_000_000_000;
  const { module } = store();
  const written = new Map();
  const storage = { read: key => written.get(key) ?? null, write: (key, value) => { written.set(key, value); return true; } };
  const trace = module.createDevTraceStore({ storage, enabled: true, maxAgeMs: 86400000, now: () => clock });

  trace.recordTurn(turnFixture({ turnId: 'old' }));
  clock += 3 * 86400000;
  trace.recordTurn(turnFixture({ turnId: 'fresh' }));

  const all = trace.all();
  assert.equal(all.length, 1, 'the three-day-old record aged out');
  assert.equal(all[0].turnId, 'fresh');
});

test('clearing is one call and actually empties the backing store', () => {
  const { store: trace, written } = store();
  trace.recordTurn(turnFixture());
  assert.equal(trace.all().length, 1);

  trace.clear();
  assert.equal(trace.all().length, 0);
  assert.equal(JSON.parse(written.get('hearth_dev_trace_v1')).length, 0, 'and not merely forgotten in memory');
});

/* ── The stated boundary ────────────────────────────────────────────────── */

test('the store can state its own policy, and the statement tracks the mode', () => {
  const { store: quiet } = store();
  const quietPolicy = quiet.describePolicy();
  assert.equal(quietPolicy.enabled, true);
  assert.equal(quietPolicy.retainText, false);
  assert.match(quietPolicy.neverKeeps, /user text/, 'a store without text retention says so');
  assert.match(quietPolicy.neverKeeps, /reasoning/);
  assert.match(quietPolicy.neverKeeps, /tokens/);

  const { store: loud } = store({ retainText: true });
  assert.ok(!/user text/.test(loud.describePolicy().neverKeeps),
    'and a store with it does not claim otherwise');
});
