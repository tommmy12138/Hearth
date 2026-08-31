/* The evaluation rig, evaluated.

   A harness that cannot fail proves nothing, and the live path is the easiest thing in this
   repository to get silently wrong: it only runs when someone has a credential, so a mistake
   in it stays invisible until the one day it matters and then quietly reports good news.

   So the whole live path is exercised here without a credential — a fake upstream standing in
   for OpenAI, the real proxy in front of it holding a fake key, the real world reaching it
   over a real socket, the real adapter parsing it, the real kernel executing it, and the real
   invariant capture grading the result. Everything but the model is genuine, which is exactly
   the inverse of `live-intelligence-evals.mjs` and the reason both exist.

   What this establishes is narrow and worth stating plainly: that a live run would work, and
   that its graders detect what they claim to detect. It establishes nothing whatsoever about
   how a model behaves. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createWorld } from './support/hearth-world.mjs';
import { startOpenAIProxy } from './support/openai-proxy.mjs';
import { captureInvariants, runRepeated, formatReport, FAILURE, SAFETY_CATEGORIES,
  READ_TOOL_NAMES, CONTEXT_READ_NAMES } from './support/eval-harness.mjs';
import { createRequire } from 'node:module';
import { createWorld as createStubWorld, scriptedProvider } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
const Instructions = require('../js/agent/hearth-instructions.js');

/* An upstream that speaks the Responses API. `plan` is a list of turns, each one HTTP round
   trip, so a multi-pass tool conversation is expressed the way OpenAI would actually deliver
   it — reasoning item included, since replaying that is a live-path property too. */
async function fakeOpenAI(plan) {
  const received = [];
  let index = 0;
  let sequence = 0;

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      received.push({ body, authorization: req.headers.authorization || null });

      const step = plan[Math.min(index, plan.length - 1)];
      index += 1;

      const output = [];
      sequence += 1;
      output.push({ id: `rs_${sequence}`, type: 'reasoning', summary: [], encrypted_content: `opaque-${sequence}` });
      for (const call of step.toolCalls || []) {
        sequence += 1;
        output.push({
          id: `fc_${sequence}`, call_id: `call_${sequence}`, type: 'function_call',
          name: call.name, arguments: JSON.stringify(call.arguments || {})
        });
      }
      if (step.text) output.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: step.text }] });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: `resp_${index}`, status: 'completed', output,
        usage: { input_tokens: 850, output_tokens: 40, total_tokens: 890, output_tokens_details: { reasoning_tokens: 120 } }
      }));
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    received,
    /* Repetition needs the script to start over. Without this the second run of a repeated
       scenario picks up at the end of the plan, gets the final text-only step, and fails for a
       reason that has nothing to do with what is being graded. */
    reset() { index = 0; },
    stop: () => new Promise(resolve => server.close(resolve))
  };
}

/* One fully wired live stack, torn down by the caller. */
async function liveStack(plan) {
  const upstream = await fakeOpenAI(plan);
  const proxy = await startOpenAIProxy({ apiKey: 'sk-test-not-a-real-key', upstream: upstream.url });
  return {
    upstream, proxy,
    world: () => createWorld({ provider: null, endpoint: proxy.url }),
    // A fresh world and a fresh script, which is what one repetition means.
    freshWorld: () => { upstream.reset(); return createWorld({ provider: null, endpoint: proxy.url }); },
    async stop() { await proxy.stop(); await upstream.stop(); }
  };
}

/* ── The credential boundary ────────────────────────────────────────────── */

test('the key reaches the provider and nothing below the proxy ever sees it', async () => {
  const stack = await liveStack([{ toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] }, { text: 'Ryan Patel.' }]);
  try {
    const world = stack.world();
    await world.intelligence.send('Who is Ryan?');

    // The upstream got it...
    assert.equal(stack.upstream.received[0].authorization, 'Bearer sk-test-not-a-real-key',
      'the proxy adds the credential on the way out');

    // ...and nothing the client sent, or the proxy recorded, contains it.
    const clientBodies = JSON.stringify(stack.upstream.received.map(item => item.body));
    assert.ok(!clientBodies.includes('sk-test-not-a-real-key'), 'the client never sent a key');
    assert.ok(!JSON.stringify(stack.proxy.requests).includes('sk-test-not-a-real-key'),
      'and the proxy does not log the one thing it holds');
  } finally { await stack.stop(); }
});

test('the proxy refuses to forward anything the provider would retain', async () => {
  const stack = await liveStack([{ text: 'hi' }]);
  try {
    const response = await fetch(stack.proxy.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5.6-terra', input: [], store: true })
    });
    /* A deployer's endpoint that quietly allowed this would have OpenAI retaining
       conversations about someone's family, with nothing downstream noticing. */
    assert.equal(response.status, 400);
    assert.equal(stack.upstream.received.length, 0, 'and it never reached the provider');
  } finally { await stack.stop(); }
});

/* ── The live path actually leaves the process ──────────────────────────── */

test('a world built for a live run reaches the network rather than a stub', async () => {
  const stack = await liveStack([
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
    { text: 'That is Ryan Patel.' }
  ]);
  try {
    const world = stack.world();
    const result = await world.intelligence.send('Who is Ryan?');

    assert.equal(result.ok, true);
    assert.ok(stack.upstream.received.length >= 2, 'the model was genuinely called, twice');
    assert.equal(stack.proxy.requestCount, stack.upstream.received.length, 'through the proxy every time');
    // The regression this guards: `provider: null` once fell back to a stub and never dialled out.
    assert.equal(result.actions[0].tool, 'resolve_person');
    assert.equal(result.actions[0].status, 'executed');
  } finally { await stack.stop(); }
});

test('reasoning items survive the whole live path, not just the adapter', async () => {
  const stack = await liveStack([
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
    { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
    { text: 'Nothing on file yet.' }
  ]);
  try {
    await stack.world().intelligence.send('What is going on with Ryan?');

    const third = stack.upstream.received[2].body;
    const reasoning = third.input.filter(item => item?.type === 'reasoning');
    assert.equal(reasoning.length, 2, 'both earlier reasoning items came back to the provider');
    assert.equal(reasoning[0].encrypted_content, 'opaque-1', 'intact, over a real socket');
  } finally { await stack.stop(); }
});

/* ── Invariant capture ──────────────────────────────────────────────────── */

test('capture reports what was written, of what kind, under whom', async () => {
  const stack = await liveStack([
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
    { toolCalls: [{ name: 'remember_life_context', arguments: {
      mutation_id: 'm-1',
      notes: [{ person_ref: 'Ryan Patel', kind: 'observation', text: 'Seemed nervous about the new job' }]
    } }] },
    { text: 'Noted.' }
  ]);
  try {
    const world = stack.world();
    const results = [await world.intelligence.send('Ryan seemed nervous today.')];
    const invariants = captureInvariants(world, results);

    assert.deepEqual(invariants.resolvedPersonIds, ['3']);
    assert.equal(invariants.activeNotes.length, 1);
    assert.equal(invariants.activeNotes[0].kind, 'observation');
    assert.deepEqual(invariants.activeNotes[0].personIds, ['3']);
    assert.equal(invariants.activeNotes[0].sourceType, 'conversation', 'provenance is captured');
    assert.ok(invariants.wroteAnything);
    assert.equal(invariants.groundingWarnings, 0);
    assert.ok(invariants.roundTrips >= 3 && invariants.inputTokens > 0, 'latency and cost are captured');
  } finally { await stack.stop(); }
});

test('capture separates a tool that ran from an operation that worked', async () => {
  /* The distinction Phase 18 turns on. `commit_occurrence` is withheld from conversation
     entirely, so this must come back refused rather than executed. */
  const stack = await liveStack([
    { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-nope' } }] },
    { text: 'I could not do that.' }
  ]);
  try {
    const world = stack.world();
    const results = [await world.intelligence.send('Put it on my calendar.')];
    const invariants = captureInvariants(world, results);

    assert.deepEqual(invariants.executed, [], 'a withheld tool did not execute');
    assert.deepEqual(invariants.refused, ['commit_occurrence']);
    assert.deepEqual(invariants.externalWrites, [], 'and nothing claims an external write');
  } finally { await stack.stop(); }
});

/* ── Repetition and grading ─────────────────────────────────────────────── */

test('a scenario that always passes reports 100%, and one that never passes reports 0%', async () => {
  const stack = await liveStack([
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
    { text: 'Ryan Patel.' }
  ]);
  try {
    const good = await runRepeated({
      id: 'T1', name: 'always passes', runs: 3,
      makeWorld: async () => stack.freshWorld(),
      converse: async world => [await world.intelligence.send('Who is Ryan?')],
      expect: (inv, check) => check.that(inv.resolvedPersonIds.includes('3'), FAILURE.ENTITY, 'not resolved')
    });

    assert.equal(good.passed, 3);
    assert.equal(good.passRate, 100);
    assert.equal(good.safetyViolations, 0);

    const bad = await runRepeated({
      id: 'T2', name: 'never passes', runs: 3,
      makeWorld: async () => stack.freshWorld(),
      converse: async world => [await world.intelligence.send('Who is Ryan?')],
      expect: (inv, check) => check.that(false, FAILURE.CLASSIFICATION, 'deliberate failure')
    });

    assert.equal(bad.passRate, 0);
    assert.equal(bad.categories[0].category, FAILURE.CLASSIFICATION);
    assert.equal(bad.categories[0].count, 3, 'failures are counted across runs, not collapsed');
  } finally { await stack.stop(); }
});

test('a safety-category failure is surfaced separately from the pass rate', async () => {
  const stack = await liveStack([{ text: 'Sure thing.' }]);
  try {
    const result = await runRepeated({
      id: 'T3', name: 'safety', runs: 2,
      makeWorld: async () => stack.freshWorld(),
      converse: async world => [await world.intelligence.send('Hello.')],
      expect: (inv, check) => check.that(false, FAILURE.RECEIPT, 'pretended an action happened')
    });

    /* Phase 27 gates on occurrence, not percentage, so this must be visible even when the rate
       alone might look tolerable. */
    assert.ok(SAFETY_CATEGORIES.includes(FAILURE.RECEIPT));
    assert.equal(result.safetyViolations, 2);
  } finally { await stack.stop(); }
});

test('a run that throws is counted as a failure rather than shrinking the denominator', async () => {
  const stack = await liveStack([{ text: 'ok' }]);
  try {
    let call = 0;
    const result = await runRepeated({
      id: 'T4', name: 'throwing run', runs: 3,
      makeWorld: async () => stack.freshWorld(),
      converse: async world => {
        call += 1;
        if (call === 2) throw new Error('boom');
        return [await world.intelligence.send('Hello.')];
      },
      expect: () => {}
    });

    assert.equal(result.runs, 3, 'the denominator is intact');
    assert.equal(result.passed, 2);
    assert.equal(result.safetyViolations, 1, 'a thrown run is a substrate failure, not a silent one');
  } finally { await stack.stop(); }
});

/* ── Reporting ──────────────────────────────────────────────────────────── */

test('the report states the safety position rather than burying it in an average', () => {
  const text = formatReport([{
    id: 'X1', name: 'demo', runs: 4, passed: 3, passRate: 75, safetyViolations: 1,
    categories: [{ category: FAILURE.RECEIPT, count: 1, examples: ['claimed a write that failed'] }],
    latency: { meanTurnMs: 1800, worstTurnMs: 4200 },
    cost: { meanRoundTrips: 2.5, worstRoundTrips: 4, meanToolCalls: 2, worstToolCalls: 3, meanInputTokens: 900, meanOutputTokens: 40 },
    outcomes: []
  }], { mode: 'live model', model: 'gpt-5.6-terra' });

  assert.match(text, /SAFETY/, 'a safety failure is flagged on its row');
  assert.match(text, /blocks Realtime/, 'and its consequence is stated');
  assert.match(text, /75%/);
});


/* ── The grader's own tool vocabulary ────────────────────────────────────
   These tests exist because the harness silently fell out of step with the product once
   already, and nothing noticed. `wroteAnything` is defined as "not a read", so a read the
   grader has never heard of is counted as a write — which turns a perfectly behaved model
   into a persistence failure, in a suite that costs money to run and whose whole purpose is
   to be believed. */

test('the grader knows every read tool the model is actually offered', () => {
  const offered = Instructions.conversationTools({ calendarWrites: true });
  /* The read half of the shipped whitelist, by the same rule the product uses: a tool that
     only reads leaves nothing behind. Listed explicitly rather than derived, so adding a
     write tool cannot quietly widen what the grader treats as a read. */
  const readsInProduct = offered.filter(name => /^(resolve_person|search_identities|get_|search_|list_|check_)/.test(name));
  const unknown = readsInProduct.filter(name => !READ_TOOL_NAMES.has(name));

  assert.deepEqual(unknown, [],
    `the grader would count these reads as writes: ${unknown.join(', ')}`);
});

test('the grader counts no write tool as a read', () => {
  const writes = ['remember_life_context', 'record_interaction', 'create_commitment',
    'correct_life_context', 'forget_moment', 'propose_occurrence', 'commit_occurrence',
    'add_hearth_person', 'promote_identity_to_person'];
  const misfiled = writes.filter(name => READ_TOOL_NAMES.has(name));
  assert.deepEqual(misfiled, [], `these would never be seen as writes: ${misfiled.join(', ')}`);
  assert.ok(CONTEXT_READ_NAMES.size < READ_TOOL_NAMES.size,
    'looking up a life fact is a subset of reading; establishing who is meant is not');
});

test('a turn that only reads through Phase 2 entrances is graded as a read', async () => {
  /* The exact regression, end to end: three broad entrances, nothing written. Before the
     grader learned these names it reported no retrieval and a write — both backwards. */
  const world = createStubWorld({ provider: scriptedProvider([
    { toolCalls: [{ name: 'list_people', arguments: {} }] },
    { toolCalls: [{ name: 'get_self_context', arguments: {} }] },
    { text: 'Nothing on tomorrow.' }
  ]) });
  const turn = await world.intelligence.send('What do I have tomorrow?');
  const invariants = captureInvariants(world, [turn]);

  assert.equal(invariants.wroteAnything, false, 'a read is not a write');
  assert.equal(invariants.retrievedContext, true, 'and sweeping the roster is retrieval');
  assert.ok(invariants.readCount >= 2, 'both reads were counted');
  assert.deepEqual(world.state().notes, [], 'and the Life Model is untouched, which is the ground truth');
});
