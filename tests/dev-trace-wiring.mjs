/* The durable trace, as the application actually wires it.

   `tests/dev-trace-store.mjs` grades the store in isolation: what it keeps, what it refuses,
   how it bounds itself. This file grades the thing that store was useless without — whether a
   real turn, through the real bridge, actually reaches it, and whether the promises the store
   makes survive contact with the bridge that feeds it.

   The distinction is not academic. The store was complete, tested, and connected to nothing
   for its entire existence before this file. A component with no caller passes every test it
   has and does nothing, and no unit test of the store could ever have noticed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const inspector = world => ({
  policy: () => JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.policy())')),
  records: () => JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.records())')),
  enable: (options = {}) => world.evaluate(`HearthAgentInspector.devTrace.enable(${JSON.stringify(options)})`),
  disable: () => world.evaluate('HearthAgentInspector.devTrace.disable()'),
  clear: () => world.evaluate('HearthAgentInspector.devTrace.clear()')
});

/* One remembered fact about Ryan. Chosen because it exercises the field that matters most in
   a trace — the `kind` a classification turned on — while carrying a sentence about someone's
   life that must not be written anywhere unless text retention was explicitly asked for. */
const REMEMBER_TURN = [
  { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
  {
    toolCalls: [{
      name: 'remember_life_context',
      arguments: {
        mutation_id: 'moment-ryan-seattle',
        notes: [{ person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle next month', confidence: 'stated' }]
      }
    }]
  },
  { text: 'Kept — Ryan is moving to Seattle next month.' }
];

test('the trace is off until someone asks for it, and a turn leaves nothing behind', async () => {
  const world = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  const trace = inspector(world);

  assert.equal(trace.policy().enabled, false, 'disabled is the resting state');
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  assert.deepEqual(trace.records(), [], 'a turn ran and was not recorded');
  assert.equal(world.storage.get('hearth_dev_trace_v1'), undefined, 'nothing was written to disk');
});

test('once enabled, a real turn arrives with the skeleton needed to diagnose it', async () => {
  const world = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  const trace = inspector(world);
  trace.enable();

  const result = await world.intelligence.send('Ryan is moving to Seattle next month.');
  const records = trace.records();

  assert.equal(records.length, 1, 'one turn, one record');
  const record = records[0];

  // Joined to the turn the runtime reported, rather than to a parallel account of it.
  assert.equal(record.turnId, result.turnId);
  assert.ok(record.sessionId, 'the session is identified');
  assert.equal(record.status, 'completed');
  assert.equal(record.errorClass, null);

  // What it went and read, and what it did.
  assert.deepEqual(record.retrieval, ['resolve_person'], 'the retrieval families are visible');
  assert.deepEqual(record.actions.map(action => action.tool), ['resolve_person', 'remember_life_context']);
  assert.ok(record.actions.every(action => action.status === 'executed'), 'each action carries the kernel’s verdict');

  /* The field a misclassification turns on survives; the sentence beside it does not. This is
     the whole design of the store, verified through the bridge rather than in isolation. */
  const remembered = record.actions.find(action => action.tool === 'remember_life_context');
  assert.equal(remembered.arguments.mutation_id, 'moment-ryan-seattle', 'the moment is identified');
  assert.equal(remembered.arguments.notes[0].kind, 'life_event');
  assert.equal(remembered.arguments.notes[0].confidence, 'stated');
  assert.equal(remembered.arguments.notes[0].text, 'text(28)', 'the sentence is reduced to its shape');
  assert.equal(remembered.arguments.notes[0].person_ref, 'text(4)', 'and so is the name it was filed under');

  // And where it ended up, so a trace can be joined to the record it created.
  assert.ok(remembered.records.some(entry => /^(id|noteId|mutationId):/.test(entry)), 'canonical ids came back');
});

test('what the user said is absent unless text retention was separately asked for', async () => {
  const world = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  const trace = inspector(world);

  trace.enable();
  await world.intelligence.send('Ryan is moving to Seattle next month.');
  const quiet = trace.records()[0];
  assert.equal(quiet.userText, undefined, 'the sentence is not kept');
  assert.equal(quiet.replyText, undefined, 'nor the reply');
  assert.equal(quiet.textRetained, undefined, 'and the record does not claim to hold text');
  assert.match(trace.policy().neverKeeps, /user text/);

  /* The opt-in, and the stamp that goes with it. A store where some records carry text and
     some do not is one nobody can reason about, so every record written in this mode says so. */
  trace.clear();
  trace.enable({ retainText: true });
  await world.intelligence.send('Ryan is moving to Seattle next month.');
  const loud = trace.records()[0];
  assert.equal(loud.textRetained, true);
  assert.match(loud.userText, /Seattle/);
  assert.equal(trace.policy().retainText, true);
});

test('an enabled trace survives the tab, which is the only reason it exists', async () => {
  const world = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  inspector(world).enable();
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  /* A second Hearth over the same storage stands for tomorrow's launch. `turn-trace.js` would
     have nothing here; that is the gap this wiring closes. */
  const tomorrow = createWorld({ provider: scriptedProvider(REMEMBER_TURN), storage: world.storage });
  const carried = inspector(tomorrow);
  assert.equal(carried.policy().enabled, true, 'the switch was remembered');
  assert.equal(carried.records().length, 1, 'yesterday’s turn is still readable');
  assert.equal(carried.records()[0].actions.length, 2);
});

test('a refused action is recorded as refused, with the kernel’s reason', async () => {
  /* A model sending malformed arguments is the single most common real failure, and the one
     a transcript hides completely: the assistant apologises fluently and nothing was written.
     The trace has to carry the kernel's own verdict, not the apology. */
  const world = createWorld({
    provider: scriptedProvider([
      {
        toolCalls: [{
          name: 'remember_life_context',
          // `person_id` is not the field. The schema requires `person_ref`.
          arguments: { notes: [{ kind: 'life_event', person_id: '3', text: 'Moving to Seattle' }] }
        }]
      },
      { text: 'Sorry — I could not keep that.' }
    ])
  });
  const trace = inspector(world);
  trace.enable();

  await world.intelligence.send('Ryan is moving to Seattle next month.');
  const record = trace.records()[0];
  const refused = record.actions[0];

  assert.equal(refused.status, 'refused', 'the action did not happen');
  assert.equal(refused.kernelStatus, 'invalid_arguments', 'and the kernel said why');
  assert.deepEqual(refused.records, [], 'nothing was written anywhere');
  assert.deepEqual(world.factsFor('3'), [], 'the Life Model agrees');

  // The operational numbers a diagnosis starts from.
  assert.equal(typeof record.latencyMs, 'number');
  assert.equal(typeof record.inputTokens, 'number');
  assert.equal(typeof record.toolsOffered, 'number');
});

test('turning it off stops the recording and says so', async () => {
  const world = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  const trace = inspector(world);

  trace.enable();
  await world.intelligence.send('Ryan is moving to Seattle next month.');
  assert.equal(trace.records().length, 1);

  const policy = JSON.parse(JSON.stringify(trace.disable()));
  assert.equal(policy.enabled, false);
  await world.intelligence.send('Ryan is moving to Seattle next month.');
  assert.equal(trace.records().length, 1, 'the second turn was not recorded');
});

test('nothing that could be acted with is ever written', async () => {
  /* A confirmation-required tool. The kernel hands back a token, the runtime holds it
     privately, and the trace must not undo either of them by writing it to disk. */
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: 'get_open_commitments', arguments: {} }] },
      { text: 'Nothing owed.' }
    ])
  });
  const trace = inspector(world);
  trace.enable({ retainText: true });
  await world.intelligence.send('Anything I owe anyone?');

  const written = world.storage.get('hearth_dev_trace_v1') || '';
  assert.ok(written.length, 'something was written');
  for (const forbidden of ['confirmationToken', 'rollbackToken', 'authorization', 'apiKey']) {
    assert.equal(written.includes(forbidden), false, `${forbidden} never reaches the store`);
  }
});
