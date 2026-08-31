/* Can Hearth account for a turn it just took?

   Phase 4's whole claim is that one logical turn is now reconstructable: how many times it
   reached a model, which model answered, what it spent, what it retrieved and how big that
   was, where the time went, whether anything had to be tried twice, and what it changed. This
   file is that claim, stated as things that break.

   Two properties are worth more than the rest and most of these tests exist to protect them.

   **A turn is not a model call.** Four passes over one sentence is one turn that cost four
   calls, and every total here has to say so. A measurement system that quietly reports the
   fourth call's numbers as the turn's is worse than none, because it looks right.

   **Unavailable is not zero.** A provider that does not mention cached tokens and a turn that
   used none are different facts. Collapsing them makes a cost estimate that cannot be known
   to be wrong, which is the only kind that does real damage.

   Nothing here calls a model. Usage, latency and failure are all supplied by fixtures, which
   is what makes the arithmetic assertable at all.

   Run with: node --test tests/turn-observability.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createWorld, scriptedProvider, SEED_PEOPLE } from './support/hearth-world.mjs';

const require = createRequire(import.meta.url);
const Runtime = require('../js/agent/intelligence-runtime.js');
const Kernel = require('../js/agent/agent-kernel.js');
const TurnCost = require('../js/agent/turn-cost.js');
const DevTraceStore = require('../js/agent/dev-trace-store.js');
const OpenAI = require('../js/integrations/openai-responses.js');

/* A price list with round numbers, so an expected cost can be worked out on paper and the
   test says what it means rather than restating what the code did. */
const RATES = {
  'test-model': { inputPerMillion: 10, cachedInputPerMillion: 1, outputPerMillion: 100, snapshot: '2026-08-30', source: 'fixture' },
  'other-model': { inputPerMillion: 2, outputPerMillion: 4, snapshot: '2026-08-30', source: 'fixture' }
};
const pricing = () => TurnCost.createPricing({ rates: RATES });

/* A model whose every reported dimension a test can set, including the ability to report
   nothing at all, and to fail on a chosen pass. */
function scriptedModel(script, { model = 'test-model' } = {}) {
  const calls = [];
  let index = 0;
  return {
    calls,
    async respond(request) {
      calls.push(request);
      const step = script[Math.min(index, script.length - 1)];
      index += 1;
      if (step.throws) {
        const error = new Error(step.throws.message || 'model failed');
        error.status = step.throws.status;
        throw error;
      }
      return {
        text: step.text ?? null,
        toolCalls: (step.toolCalls || []).map((call, position) => ({
          callId: call.callId || `call-${index}-${position}`,
          name: call.name,
          arguments: call.arguments || {}
        })),
        usage: 'usage' in step ? step.usage : { inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 150 },
        model: step.model ?? model,
        requestChars: step.requestChars ?? { instructions: 100, tools: 5000, input: 300, total: 5400 },
        raw: {}
      };
    }
  };
}

/* A registry whose tools return exactly the receipt a test needs — including the mutation
   layer's own `written`/`superseded`/`removed` vocabulary, so the write summary is graded
   against the shape it will actually meet. */
function harness({ script, tools = [], allowedTools = null, withPricing = true, getContextRevision = () => 0 } = {}) {
  const context = Kernel.createContextProviderRegistry({});
  const registry = Kernel.createToolRegistry({ getRevision: () => context.getRevision() });
  const executed = [];

  const definitions = [
    {
      name: 'get_person_context', policy: Kernel.POLICIES.READ,
      inputSchema: { type: 'object', properties: { person_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['person_id'], additionalProperties: false },
      handler: ({ person_id }) => { executed.push(['get_person_context', person_id]); return { person: { id: person_id, name: 'Jamie Rivera' }, context: [] }; }
    },
    {
      name: 'resolve_person', policy: Kernel.POLICIES.READ,
      inputSchema: { type: 'object', properties: { reference: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['reference'], additionalProperties: false },
      handler: () => { executed.push(['resolve_person']); return { status: 'resolved', personId: '1' }; }
    },
    {
      name: 'remember_life_context', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: { mutation_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['mutation_id'], additionalProperties: false },
      handler: ({ mutation_id }) => {
        executed.push(['remember_life_context', mutation_id]);
        return {
          value: {
            ok: true, mutationId: mutation_id,
            written: { notes: ['note-1', 'note-2'], memories: ['mem-9'], intentions: [], interactions: [], aliases: [] },
            duplicates: [], rejected: []
          },
          rollback: () => ({ restored: true })
        };
      }
    },
    {
      name: 'correct_life_context', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: { mutation_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['mutation_id'], additionalProperties: false },
      handler: ({ mutation_id }) => ({
        value: { ok: true, mutationId: mutation_id, superseded: ['note-old'], written: { notes: ['note-new'] }, rejected: [] },
        rollback: () => ({ restored: true })
      })
    },
    {
      name: 'forget_moment', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: { mutation_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['mutation_id'], additionalProperties: false },
      handler: ({ mutation_id }) => ({
        value: { ok: true, mutationId: mutation_id, removed: { notes: ['note-1'], memories: [], intentions: [], interactions: ['occ-3'] }, reinstated: ['note-earlier'], unreachable: [] },
        rollback: () => ({ restored: true })
      })
    },
    {
      name: 'big_read', policy: Kernel.POLICIES.READ,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
      handler: () => ({ rows: Array.from({ length: 20 }, (unused, index) => ({ id: index, label: 'x'.repeat(40) })) })
    },
    ...tools
  ];
  for (const definition of definitions) registry.register(definition);

  const model = scriptedModel(script);
  const runtime = Runtime.createIntelligenceRuntime({
    actions: registry,
    model,
    instructions: 'core instruction text',
    allowedTools: allowedTools || definitions.map(definition => definition.name),
    situation: () => ({ screen: 'hearth_home', visiblePeople: [], recentlyDiscussed: [] }),
    getContextRevision,
    ...(withPricing ? { pricing: pricing() } : {})
  });
  return { runtime, registry, context, executed, model };
}

/* ── J. Cost, computed from synthetic usage under a known price list ────── */

test('cached input is priced as cached, and reasoning is never charged twice', () => {
  /* 1000 input of which 400 cached, 200 output of which 150 reasoning.
       uncached  600 / 1e6 × 10  = 0.006
       cached    400 / 1e6 × 1   = 0.0004
       output    200 / 1e6 × 100 = 0.02
                                   ─────── 0.0264
     Reasoning contributes nothing of its own: it is already inside those 200 output tokens,
     and adding it would bill 150 tokens that were counted once. */
  const cost = pricing().describeCost({
    model: 'test-model',
    usage: { inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 150 }
  });

  assert.equal(cost.available, true);
  assert.equal(cost.amount, 0.0264);
  assert.equal(cost.basis.uncachedInputTokens, 600, 'cached input is taken out of the full-rate part');
  assert.equal(cost.basis.reasoningBilledSeparately, false);
  assert.equal(cost.basis.reasoningTokens, 150, 'and is still reported, because it is worth knowing');
  assert.equal(cost.pricingVersion, TurnCost.PRICING_MODEL_VERSION, 'every estimate says which rules priced it');
  assert.equal(cost.basis.rates.snapshot, '2026-08-30', 'and when the rates were read');
});

test('a model with no cached rate bills cached input at the input rate, and says so', () => {
  const cost = pricing().describeCost({
    model: 'other-model',
    usage: { inputTokens: 1000, cachedInputTokens: 500, outputTokens: 100 }
  });
  // 1000/1e6 × 2 + 100/1e6 × 4 = 0.002 + 0.0004
  assert.equal(cost.amount, 0.0024);
  assert.equal(cost.basis.rates.cachedInputPerMillion, 2, 'the fallback is recorded, not assumed by the reader');
});

test('an unknown model costs "unavailable", never zero', () => {
  const cost = pricing().describeCost({ model: 'a-model-nobody-priced', usage: { inputTokens: 500, outputTokens: 10 } });
  assert.equal(cost.available, false);
  assert.equal(cost.reason, 'no_rates_for_model');
  assert.equal(cost.amount, null, 'a null cost can be spotted; a zero cost silently understates a bill');
});

test('usage the provider never reported cannot be priced', () => {
  assert.equal(pricing().describeCost({ model: 'test-model', usage: null }).reason, 'no_usage_reported');
  assert.equal(pricing().describeCost({ model: 'test-model', usage: { inputTokens: null, outputTokens: null } }).reason, 'no_billable_counts');
});

test('more cached tokens than input tokens cannot produce a negative charge', () => {
  const cost = pricing().describeCost({ model: 'test-model', usage: { inputTokens: 100, cachedInputTokens: 900, outputTokens: 0 } });
  assert.equal(cost.basis.uncachedInputTokens, 0);
  assert.ok(cost.amount >= 0, 'a provider contract violation is clamped rather than believed');
});

test('a turn total says when it could only price some of its calls', () => {
  const book = pricing();
  const priced = book.describeCost({ model: 'test-model', usage: { inputTokens: 1000, outputTokens: 100 } });
  const unpriced = book.describeCost({ model: 'unknown', usage: { inputTokens: 1000, outputTokens: 100 } });

  const whole = book.describeTurnCost([priced, priced]);
  assert.equal(whole.complete, true);
  assert.equal(whole.amount, Math.round(priced.amount * 2 * 1e8) / 1e8, 'a turn is the sum of its calls');

  const partial = book.describeTurnCost([priced, unpriced]);
  assert.equal(partial.available, true);
  assert.equal(partial.complete, false);
  assert.equal(partial.reason, 'partially_priced', 'an incomplete total announces itself rather than reading as the whole');
  assert.equal(partial.priced, 1);
  assert.equal(partial.calls, 2);
});

test('the rate book ships empty, so nothing is priced until somebody sets a price', () => {
  const bare = TurnCost.createPricing();
  assert.equal(bare.describe().configured, false);
  assert.equal(bare.describeCost({ model: 'test-model', usage: { inputTokens: 10, outputTokens: 1 } }).available, false);
});

/* ── Pricing provenance: can a historical estimate survive a rate change? ── */

test('a recorded estimate can be reproduced after the active price list changes', () => {
  /* The closure question. A cost figure is configuration-dependent, and configuration gets
     edited. If a stored estimate keeps only its amount and a version string that never moves,
     then the first time somebody corrects a rate every historical number silently becomes
     unfalsifiable — still displayed, no longer checkable, and indistinguishable from a number
     produced under completely different rates. */
  const listA = { 'm': { inputPerMillion: 10, cachedInputPerMillion: 1, outputPerMillion: 100, snapshot: '2026-01-01', source: 'list A' } };
  const listB = { 'm': { inputPerMillion: 99, cachedInputPerMillion: 9, outputPerMillion: 999, snapshot: '2026-08-30', source: 'list B' } };
  const usage = { inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 150 };

  const bookA = TurnCost.createPricing({ rates: listA });
  const original = bookA.describeCost({ model: 'm', usage });

  const store = DevTraceStore.createDevTraceStore({ enabled: true });
  store.recordTurn({
    turnId: 'turn-priced-under-a', sessionId: 'conv-1', status: 'completed',
    turn: {
      status: 'completed', roundTrips: 1, toolCalls: 0, durationMs: 5,
      usage: [usage], groundingWarnings: [], toolsOffered: 1,
      modelCalls: [{ sequence: 1, model: 'm', status: 'ok', latencyMs: 5, usage, cost: original }],
      totals: { modelCalls: 1, tokens: {}, latency: {}, contextChars: {}, writes: {}, cost: bookA.describeTurnCost([original]) }
    },
    actions: []
  });

  // ── the deployer edits the price list ──
  const bookB = TurnCost.createPricing({ rates: listB });
  const stored = store.all()[0].modelCalls[0];

  assert.notEqual(stored.cost.rateSetId, bookB.rateSetId, 'the identifier moved when the numbers did');
  assert.equal(stored.cost.pricingVersion, bookB.describe().pricingVersion,
    'while the shape version did not — which is exactly why it could never have identified the list');

  /* Reproduced from the record alone, using only what the record stored. */
  const reproduced = TurnCost.describeCost({ model: 'm', usage: stored.usage, rates: { m: stored.cost.rates } });
  assert.equal(reproduced.amount, stored.cost.amount, 'the original estimate is recomputable');
  assert.equal(reproduced.rateSetId, stored.cost.rateSetId,
    'and the rates it was recomputed from are provably the ones that produced it');

  /* And today's rates cannot be mistaken for the original. Both the amount and the
     identifier differ, so a repricing is a visibly different operation rather than a quiet
     overwrite of history. */
  const repriced = bookB.describeCost({ model: 'm', usage: stored.usage });
  assert.notEqual(repriced.amount, stored.cost.amount);
  assert.notEqual(repriced.rateSetId, stored.cost.rateSetId);
});

test('two different price lists cannot share an identifier, and one list is stable', () => {
  const one = TurnCost.createPricing({ rates: { m: { inputPerMillion: 10, outputPerMillion: 100 } } });
  const same = TurnCost.createPricing({ rates: { m: { outputPerMillion: 100, inputPerMillion: 10 } } });
  const other = TurnCost.createPricing({ rates: { m: { inputPerMillion: 10, outputPerMillion: 101 } } });

  assert.equal(one.rateSetId, same.rateSetId, 'property order is not a difference in price');
  assert.notEqual(one.rateSetId, other.rateSetId, 'a single changed digit is');
  assert.equal(TurnCost.createPricing().rateSetId, 'hearth-pricing-v1/empty',
    'and no price list says so plainly rather than hashing nothing');
});

test('a turn total that mixed two price lists would refuse to claim one', () => {
  const a = TurnCost.createPricing({ rates: { m: { inputPerMillion: 10, outputPerMillion: 100 } } })
    .describeCost({ model: 'm', usage: { inputTokens: 100, outputTokens: 10 } });
  const b = TurnCost.createPricing({ rates: { m: { inputPerMillion: 20, outputPerMillion: 200 } } })
    .describeCost({ model: 'm', usage: { inputTokens: 100, outputTokens: 10 } });

  assert.equal(TurnCost.describeTurnCost([a, a]).rateSetId, a.rateSetId, 'one book, one id');
  assert.equal(TurnCost.describeTurnCost([a, b]).rateSetId, 'mixed',
    'a total spanning two books says so rather than naming whichever came first');
});

test('the persisted estimate carries everything needed to defend it, and nothing else', () => {
  const book = TurnCost.createPricing({ rates: RATES });
  const usage = { inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 150 };
  const store = DevTraceStore.createDevTraceStore({ enabled: true });
  store.recordTurn({
    turnId: 't', sessionId: 's', status: 'completed',
    turn: {
      status: 'completed', roundTrips: 1, toolCalls: 0, durationMs: 1, usage: [usage],
      groundingWarnings: [], toolsOffered: 1,
      modelCalls: [{ sequence: 1, model: 'test-model', status: 'ok', latencyMs: 1, usage, cost: book.describeCost({ model: 'test-model', usage }) }],
      totals: { modelCalls: 1, tokens: {}, latency: {}, contextChars: {}, writes: {}, cost: {} }
    },
    actions: []
  });

  const cost = store.all()[0].modelCalls[0].cost;
  for (const field of ['amount', 'currency', 'pricingVersion', 'rateSetId', 'rates']) {
    assert.ok(cost[field] !== undefined && cost[field] !== null, `${field} is persisted`);
  }
  assert.equal(cost.rates.inputPerMillion, 10);
  assert.equal(cost.rates.snapshot, '2026-08-30', 'including when the deployer read the price');
  // Rates are configuration, not anybody's life. Nothing personal rides along with them.
  assert.deepEqual(Object.keys(cost.rates).sort(),
    ['cachedInputPerMillion', 'currency', 'inputPerMillion', 'outputPerMillion', 'snapshot', 'source']);
});

/* ── Multi-call context semantics ───────────────────────────────────────── */

test('every model call re-sends core, session and the whole tool set', async () => {
  /* The fact the turn summary has to survive. If this ever stops being true, the cumulative
     figures below stop meaning what they say. */
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  await h.runtime.send('go');

  assert.equal(h.model.calls.length, 3);
  for (const request of h.model.calls) {
    assert.equal(request.instructions, 'core instruction text', 'the instruction goes whole, every time');
    assert.ok(request.tools.length > 0, 'and so does the entire tool set');
    assert.ok(request.input.some(item => item.role === 'system'), 'and the situation block');
  }
  // The transcript and working material grow, which is why later requests are bigger.
  assert.ok(h.model.calls[2].input.length > h.model.calls[0].input.length);
});

test('per-request and whole-turn context are separate figures that cannot be confused', async () => {
  /* The ambiguity this closes: a four-call turn reporting one descriptor number reads as the
     turn's descriptor footprint, when it is one request's and the turn sent four of them. */
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('go');
  const { finalRequest, cumulative, unique } = result.turn.totals.contextChars;
  const calls = result.turn.modelCalls;

  assert.equal(calls.length, 3);

  // finalRequest is exactly the last call, component by component.
  assert.equal(finalRequest.core, calls[2].contextChars.core);
  assert.equal(finalRequest.session, calls[2].contextChars.session);
  assert.equal(finalRequest.retrieved, calls[2].contextChars.retrieved);
  assert.equal(finalRequest.toolDescriptors, calls[2].requestChars.tools);
  assert.equal(finalRequest.total, calls[2].requestChars.total);

  // cumulative is exactly the sum over calls, component by component.
  const summed = field => calls.reduce((total, call) => total + call.contextChars[field], 0);
  assert.equal(cumulative.core, summed('core'));
  assert.equal(cumulative.session, summed('session'));
  assert.equal(cumulative.retrieved, summed('retrieved'));
  assert.equal(cumulative.toolDescriptors, calls.reduce((total, call) => total + call.requestChars.tools, 0));
  assert.equal(cumulative.total, calls.reduce((total, call) => total + call.requestChars.total, 0));

  // The two are genuinely different, which is the whole reason they are named apart.
  assert.equal(cumulative.toolDescriptors, finalRequest.toolDescriptors * 3);
  assert.ok(cumulative.core > finalRequest.core);

  // And unique is neither: distinct results, counted once.
  assert.equal(unique.retrieved, result.actions.reduce((total, action) => total + action.resultChars, 0));
  assert.ok(unique.retrieved < cumulative.retrieved, 'because re-sends are counted in cumulative and not in unique');
});

test('a context component that differs between calls is reported per call, not flattened', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('go');
  const [first, second] = result.turn.modelCalls;

  assert.equal(first.contextChars.retrieved, 0, 'the first call had retrieved nothing');
  assert.ok(second.contextChars.retrieved > 0, 'the second carried the result');
  assert.equal(first.contextChars.core, second.contextChars.core, 'while core was identical on both');

  // The turn keeps both readings rather than picking one and losing the other.
  const { finalRequest, cumulative } = result.turn.totals.contextChars;
  assert.equal(finalRequest.retrieved, second.contextChars.retrieved);
  assert.equal(cumulative.retrieved, first.contextChars.retrieved + second.contextChars.retrieved);
});

test('the rendered trace labels which column is one request and which is the whole turn', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  world.evaluate('HearthAgentInspector.devTrace.enable()');
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  const text = world.evaluate('HearthAgentInspector.devTrace.describe()');
  assert.match(text, /final req\s+turn total/, 'two columns, both named');
  assert.match(text, /final req = the last request alone · turn total = summed over every call/);
  assert.match(text, /distinct retrieved material entering the turn/);
  assert.match(text, /CONTEXT {2}\(characters, not tokens; \d+ model calls?\)/,
    'and the call count, so a per-request figure is never read as a turn figure');

  /* The reading that used to be available by default must now be impossible: the descriptor
     line has to show both numbers, and on a multi-call turn they differ. */
  const toolsLine = text.split('\n').find(line => line.trim().startsWith('tools'));
  const [perRequest, wholeTurn] = toolsLine.trim().split(/\s+/).slice(1).map(Number);
  assert.ok(perRequest > 0 && wholeTurn > perRequest, 'the turn transmitted more descriptors than any one request carried');
});

/* ── Provider normalization, from synthetic response payloads ───────────── */

test('the adapter reports every usage dimension the provider gives, and null for the rest', () => {
  const full = OpenAI.fromProviderOutput({
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hi' }] }],
    usage: {
      input_tokens: 900, output_tokens: 120, total_tokens: 1020,
      input_tokens_details: { cached_tokens: 512 },
      output_tokens_details: { reasoning_tokens: 64 }
    }
  });
  assert.equal(full.usage.inputTokens, 900);
  assert.equal(full.usage.cachedInputTokens, 512);
  assert.equal(full.usage.outputTokens, 120);
  assert.equal(full.usage.reasoningTokens, 64, 'reasoning tokens were measurable all along and were being dropped');

  /* A provider that does not break out caching or reasoning must not read back as one that
     reported none of either. */
  const sparse = OpenAI.fromProviderOutput({
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hi' }] }],
    usage: { input_tokens: 900, output_tokens: 120 }
  });
  assert.equal(sparse.usage.cachedInputTokens, null);
  assert.equal(sparse.usage.reasoningTokens, null);
});

/* ── A. One model call, fully accounted ─────────────────────────────────── */

test('a single-call turn records who answered, what it used, how long it took, and what it cost', async () => {
  const h = harness({ script: [{ text: 'Good to hear from you.' }] });
  const result = await h.runtime.send('Hi');

  assert.equal(result.turn.modelCalls.length, 1);
  const call = result.turn.modelCalls[0];
  assert.equal(call.sequence, 1);
  assert.equal(call.model, 'test-model', 'the model that answered, not the one configured now');
  assert.equal(call.status, 'ok');
  assert.ok(Number.isFinite(call.latencyMs));
  assert.equal(call.usage.cachedInputTokens, 400);
  assert.equal(call.usage.reasoningTokens, 150);
  assert.equal(call.cost.available, true);
  assert.equal(call.cost.amount, 0.0264);

  const totals = result.turn.totals;
  assert.equal(totals.modelCalls, 1);
  assert.deepEqual(totals.tokens, { input: 1000, cachedInput: 400, output: 200, reasoning: 150 });
  assert.equal(totals.cost.amount, 0.0264);
  assert.equal(totals.cost.pricingVersion, TurnCost.PRICING_MODEL_VERSION);
});

test('a provider that reports no usage leaves the totals null rather than zero', async () => {
  const h = harness({ script: [{ text: 'ok', usage: null }] });
  const totals = (await h.runtime.send('Hi')).turn.totals;

  assert.equal(totals.tokens.input, null, 'nobody said, so Hearth does not either');
  assert.equal(totals.tokens.cachedInput, null);
  assert.equal(totals.cost.available, false);
});

test('a turn that used no cached tokens records zero, which is a different fact', async () => {
  const h = harness({ script: [{ text: 'ok', usage: { inputTokens: 800, cachedInputTokens: 0, outputTokens: 50, reasoningTokens: 0 } }] });
  const totals = (await h.runtime.send('Hi')).turn.totals;

  assert.equal(totals.tokens.cachedInput, 0);
  assert.equal(totals.tokens.reasoning, 0);
});

/* ── B. Many model calls, one turn ──────────────────────────────────────── */

test('a turn spanning several model calls aggregates them without losing any of them', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }], usage: { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 40, reasoningTokens: 10 } },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }], usage: { inputTokens: 1500, cachedInputTokens: 900, outputTokens: 60, reasoningTokens: 20 } },
      { text: 'Jamie starts Wednesday.', usage: { inputTokens: 2000, cachedInputTokens: 1400, outputTokens: 100, reasoningTokens: 30 } }
    ]
  });
  const result = await h.runtime.send('When does Jamie start?');
  const totals = result.turn.totals;

  assert.equal(result.turn.modelCalls.length, 3, 'three provider invocations');
  assert.deepEqual(result.turn.modelCalls.map(call => call.sequence), [1, 2, 3], 'in order, individually visible');
  assert.equal(totals.modelCalls, 3);

  // One turn, not three. The sums are of the calls, and nothing is the last call's number.
  assert.equal(totals.tokens.input, 4500);
  assert.equal(totals.tokens.cachedInput, 2300);
  assert.equal(totals.tokens.output, 200);
  assert.equal(totals.tokens.reasoning, 60);

  // 4500 in, 2300 of it cached, 200 out:
  //   2200/1e6×10 + 2300/1e6×1 + 200/1e6×100 = 0.022 + 0.0023 + 0.02
  assert.equal(totals.cost.amount, 0.0443);
  assert.equal(totals.cost.calls, 3);
  assert.equal(totals.cost.complete, true);
});

test('one turn is one turn even when it takes several passes', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { text: 'Jamie Rivera.' }
    ]
  });
  const result = await h.runtime.send('Who is Jamie?');

  assert.equal(result.turn.roundTrips, 2);
  assert.equal(result.turn.totals.modelCalls, 2);
  // The turn's own id is one id, and every call and action hangs off it.
  assert.ok(result.turnId);
  assert.equal(result.turn.turnId, result.turnId);
});

/* ── C & D. Tool sequence and result size ───────────────────────────────── */

test('tool calls keep their order, their place in it, and their correlation to the turn', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'Here you go.' }
    ]
  });
  const result = await h.runtime.send('Tell me about Jamie');

  assert.deepEqual(result.actions.map(action => action.tool), ['resolve_person', 'get_person_context', 'big_read']);
  assert.deepEqual(result.actions.map(action => action.sequence), [1, 2, 3], 'order is stamped, not left to array position');
  assert.equal(result.turn.totals.toolCalls, 3);
  for (const action of result.actions) assert.ok(action.actionId, 'each is addressable from the turn');
});

test('result size measures what the model was handed, so a big read is visibly big', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('everything');

  const [small, large] = result.actions;
  assert.ok(large.resultChars > small.resultChars * 4, 'a twenty-row read is not the same size as a resolution');

  /* The defined semantics, checked against the thing itself rather than against a magic
     number: `resultChars` is the character count of the JSON of the receipt that went back to
     the model, which is recoverable from the request the next pass actually sent. */
  const handed = h.model.calls[2].input.find(item => item.role === 'tool' && item.name === 'big_read');
  assert.equal(large.resultChars, JSON.stringify(handed.output).length);
  assert.equal(result.turn.totals.contextChars.unique.retrieved, small.resultChars + large.resultChars);
});

/* ── E. Context decomposition ───────────────────────────────────────────── */

test('a request is decomposed into core, session and retrieved at the boundary that knows which is which', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('what is going on');
  const [first, second] = result.turn.modelCalls;

  assert.equal(first.contextChars.core, 'core instruction text'.length, 'core is the instruction, measured exactly');
  assert.ok(first.contextChars.session > 0, 'the situation block and what the user said');
  assert.equal(first.contextChars.retrieved, 0, 'nothing had been retrieved yet on the first pass');
  assert.ok(second.contextChars.retrieved > 0, 'and the tool result is retrieved context on the second');

  /* The instruction is re-sent whole every pass. Summing it across passes would report this
     turn as carrying two instructions, which is the kind of number that makes an optimization
     chase something that was never there. */
  assert.equal(result.turn.totals.contextChars.finalRequest.core, first.contextChars.core);
  assert.equal(result.turn.totals.contextChars.finalRequest.toolDescriptors, 5000, 'descriptor size comes from the adapter, which is the only place it is serialized');
});

test('per-request context figures are not the turn\'s, and summing them would double-count', async () => {
  /* The trap this pins: every pass re-sends the instruction whole and re-carries every tool
     result so far, so the per-call numbers are cumulative by construction. A total built by
     adding them would report one instruction as four and the first tool result as three, and
     it would look entirely plausible. */
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('go');
  const calls = result.turn.modelCalls;
  const totals = result.turn.totals.contextChars;

  const naiveCore = calls.reduce((total, call) => total + call.contextChars.core, 0);
  assert.equal(totals.finalRequest.core, calls[2].contextChars.core, 'the final request carried one instruction');
  assert.equal(totals.cumulative.core, naiveCore, 'and the turn transmitted it three times');
  assert.equal(totals.cumulative.core, totals.finalRequest.core * 3, 'which is the whole point of separating them');

  assert.ok(totals.finalRequest.retrieved > totals.unique.retrieved,
    'the last request re-carried earlier results, so it exceeds what entered the turn');
  assert.equal(totals.unique.retrieved, result.actions.reduce((total, action) => total + action.resultChars, 0),
    'and the unique figure counts each distinct result exactly once');
});

test('the adapter measures the request it actually sent, tool descriptors included', async () => {
  let captured = null;
  const adapter = OpenAI.createOpenAIResponsesAdapter({
    getEndpoint: () => 'https://example.test/intelligence',
    getModel: () => 'test-model',
    fetchImpl: async (url, options) => {
      captured = JSON.parse(options.body);
      return {
        ok: true, status: 200,
        async json() {
          return {
            id: 'resp_1', status: 'completed', model: 'test-model-actual',
            output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hi' }] }],
            usage: { input_tokens: 10, output_tokens: 2 }
          };
        }
      };
    }
  });

  const response = await adapter.respond({
    instructions: 'abc',
    input: [{ role: 'user', content: 'hello' }],
    tools: [{ name: 'get_person_context', description: 'read', inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false } }]
  });

  assert.equal(response.requestChars.instructions, 3);
  assert.equal(response.requestChars.tools, JSON.stringify(captured.tools).length);
  assert.equal(response.requestChars.input, JSON.stringify(captured.input).length);
  assert.equal(response.requestChars.total, response.requestChars.instructions + response.requestChars.tools + response.requestChars.input);
  assert.equal(response.model, 'test-model-actual', 'the provider’s own echo wins over what was asked for');
});

/* ── F. Retries ─────────────────────────────────────────────────────────── */

test('a call refused as stale, then retried and recovered, is visible as two attempts', async () => {
  /* The one retry that exists inside a turn. The kernel refuses the first attempt because the
     turn's revision is behind, the runtime catches up and tries once more. Until Phase 4 this
     was visible only in a trace that died with the tab, so a turn that silently paid for two
     executions looked exactly like a turn with one slow tool. */
  let revision = 0;
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'Jamie Rivera.' }
    ],
    getContextRevision: () => revision
  });
  revision = 3;                       // the user moved something after the turn was stamped
  h.context.refresh({ reason: 'test' });

  const result = await h.runtime.send('Who is Jamie?');
  const action = result.actions[0];

  assert.equal(action.attempts, 2, 'it took two goes');
  assert.equal(action.retries.length, 1);
  assert.equal(action.retries[0].reason, 'stale_context');
  assert.equal(action.retries[0].recovered, true);
  assert.ok(Number.isFinite(action.retries[0].latencyMs));
  assert.equal(action.status, 'executed', 'and the retry is what made it work');

  const totals = result.turn.totals;
  assert.equal(totals.toolRetries, 1);
  /* Retry time is part of the tool's duration, not something to add beside it. Adding it
     would count those milliseconds twice and make the turn's parts exceed its whole. */
  assert.ok(totals.latency.retryMs <= totals.latency.toolMs, 'retry latency is a share of tool latency, not an extra');
});

test('a turn with nothing to retry says so, rather than leaving it unknown', async () => {
  const h = harness({ script: [{ toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] }, { text: 'ok' }] });
  const result = await h.runtime.send('who');

  assert.equal(result.turn.totals.toolRetries, 0);
  assert.equal(result.actions[0].attempts, 1);
  assert.deepEqual(result.actions[0].retries, []);
});

/* ── G. Failure ─────────────────────────────────────────────────────────── */

test('a model call that failed still reports the time it spent', async () => {
  /* The gap this closes: the latency line came after the try/catch, so a call that threw
     recorded nothing. Its seconds then reappeared as unattributed turn overhead, and a turn
     that timed out looked like a turn that was mysteriously slow. */
  const h = harness({
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { throws: { status: 'model_timeout', message: 'took too long' } }
    ]
  });
  const result = await h.runtime.send('Who is Jamie?');

  assert.equal(result.ok, false);
  assert.equal(result.status, 'model_timeout');
  assert.equal(result.turn.modelCalls.length, 2, 'the call that failed is one of the turn’s calls');

  const failed = result.turn.modelCalls[1];
  assert.equal(failed.status, 'model_timeout');
  assert.ok(Number.isFinite(failed.latencyMs), 'and the time it burned is attributed to it');
  assert.equal(failed.usage, null, 'a call that never answered reported no usage');
  assert.equal(result.turn.totals.modelCallsFailed, 1);

  // Still correlated: the failed turn is a turn, with its id, its action, and its totals.
  assert.equal(result.turn.turnId, result.turnId);
  assert.equal(result.turn.totals.toolCalls, 1);
});

test('turn latency decomposes without any part exceeding the whole', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'big_read', arguments: {} }] },
      { text: 'ok' }
    ]
  });
  const totals = (await h.runtime.send('go')).turn.totals;

  assert.ok(Number.isFinite(totals.latency.totalMs));
  assert.ok(totals.latency.modelMs >= 0);
  assert.ok(totals.latency.toolMs >= 0);
  assert.ok(totals.latency.otherMs >= 0, 'the remainder is floored rather than reported negative');
  assert.equal(
    totals.latency.modelMs + totals.latency.toolMs + totals.latency.otherMs >= totals.latency.totalMs, true,
    'model + tool + other accounts for the turn'
  );
});

/* ── H. Canonical writes ────────────────────────────────────────────────── */

test('what a turn changed is summarized from the receipts, as ids and counts only', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'moment-1' } }] },
      { toolCalls: [{ name: 'correct_life_context', arguments: { mutation_id: 'moment-2' } }] },
      { toolCalls: [{ name: 'forget_moment', arguments: { mutation_id: 'moment-3' } }] },
      { text: 'Done.' }
    ]
  });
  const writes = (await h.runtime.send('a few things')).turn.totals.writes;

  assert.deepEqual(writes.created, ['note-1', 'note-2', 'mem-9', 'note-new'], 'everything the receipts said was written');
  assert.deepEqual(writes.corrected, ['note-old']);
  assert.deepEqual(writes.reverted, ['note-1', 'occ-3', 'note-earlier'], 'removals and reinstatements are both the undo');
  assert.equal(writes.failedActions, 0);

  /* The point of the summary: it is a pointer into canonical state, never a copy of it. No
     note text, no person names, nothing that would make telemetry a second unowned record of
     the user's life. */
  const serialized = JSON.stringify(writes);
  assert.ok(!serialized.includes('Jamie'), 'no canonical content is duplicated into the summary');
});

test('a failed action is counted as a failure rather than as a write', async () => {
  /* A call the kernel executed whose operation did not happen: `ok: true` on the outside,
     `ok: false` on the receipt inside. That distinction is the runtime's existing
     `operationFailed` rule, and the write summary has to honour it — a storage refusal that
     was counted as a write would be telemetry agreeing with the exact failure the receipt
     architecture exists to catch. */
  const refusing = [{
    name: 'refusing_write', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    handler: () => ({ value: { ok: false, failure: { stage: 'persist', reason: 'storage_refused' } }, rollback: () => ({ restored: true }) })
  }];
  const h = harness({
    script: [{ toolCalls: [{ name: 'refusing_write', arguments: {} }] }, { text: 'ok' }],
    tools: refusing
  });
  const result = await h.runtime.send('remember this');

  assert.equal(result.actions[0].status, 'failed');
  assert.equal(result.turn.totals.writes.failedActions, 1);
  assert.deepEqual(result.turn.totals.writes.created, [], 'a write that did not happen is not a write');
});

/* ── K. Instrumentation changes nothing ─────────────────────────────────── */

test('measuring a turn does not change what it does', async () => {
  const script = [
    { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
    { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
    { text: 'Jamie Rivera.' }
  ];
  const measured = harness({ script, withPricing: true });
  const unmeasured = harness({ script, withPricing: false });

  const a = await measured.runtime.send('Who is Jamie?');
  const b = await unmeasured.runtime.send('Who is Jamie?');

  assert.deepEqual(measured.executed, unmeasured.executed, 'the same tools ran in the same order');
  assert.equal(a.text, b.text);
  assert.deepEqual(a.actions.map(action => action.status), b.actions.map(action => action.status));
  assert.equal(b.turn.totals.cost.available, false, 'without a rate book, cost is unavailable and nothing else changes');
  assert.equal(b.turn.totals.cost.reason, 'no_pricing_configured');
  assert.equal(b.turn.totals.tokens.input, a.turn.totals.tokens.input, 'usage is still measured without pricing');
});

/* ── I. Privacy, through the real bridge ────────────────────────────────── */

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

const worldWithRates = (steps, rates = RATES) => {
  const storage = new Map([
    ['hearth_calendar_context', 'off'],
    ['fireside_people', JSON.stringify(SEED_PEOPLE())],
    ['fireside_plans', '[]'],
    ['fireside_commitments', '[]'],
    ['hearth_model_pricing_v1', JSON.stringify(rates)]
  ]);
  return createWorld({ provider: scriptedProvider(steps), storage });
};

test('the new measurements reach the durable trace without carrying any of the content they measure', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  world.evaluate('HearthAgentInspector.devTrace.enable()');

  await world.intelligence.send('Ryan is moving to Seattle next month.');
  const records = JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.records())'));
  assert.equal(records.length, 1);
  const record = records[0];

  // The measurements arrived.
  assert.ok(record.totals, 'the turn totals are durable');
  assert.equal(record.modelCalls.length, 3);
  assert.ok(record.totals.contextChars.unique.retrieved > 0, 'retrieved context was sized');
  assert.ok(record.actions.every(action => Number.isFinite(action.resultChars)), 'every tool result was sized');
  assert.deepEqual(record.totals.writes.created.length > 0, true, 'and the write is pointed at');

  /* And none of it is the content. The sentence about Ryan's move went through a tool
     argument, a receipt, a reply and three requests, and the trace holds a size for each and
     the words of none. */
  const serialized = JSON.stringify(record);
  assert.ok(!serialized.includes('Moving to Seattle'), 'the note text is not in the trace');
  assert.ok(!serialized.includes('Ryan is moving'), 'nor is what the user typed');
  assert.ok(!serialized.includes('Kept — Ryan'), 'nor is what Hearth replied');
  assert.ok(!serialized.includes('core instruction'), 'nor any part of a request payload');
});

test('sizes are recorded where the payloads they describe are refused', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  world.evaluate('HearthAgentInspector.devTrace.enable()');
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  const record = JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.records())'))[0];
  const remembered = record.actions.find(action => action.tool === 'remember_life_context');

  assert.ok(remembered.resultChars > 0, 'the receipt was measured');
  // The structural allowlist still holds: `text` survives only as its shape.
  assert.equal(remembered.arguments.notes[0].text, 'text(28)', 'the sentence is a length, as it was before');

  const policy = JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.policy())'));
  assert.match(policy.neverKeeps, /tool result bodies/);
  assert.match(policy.keeps, /context and result sizes in characters/);
});

test('the trace stays off by default, and the new fields do not change that', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  assert.deepEqual(JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.records())')), []);
  assert.equal(world.storage.get('hearth_dev_trace_v1'), undefined, 'nothing reached disk');
});

/* ── Inspectability ─────────────────────────────────────────────────────── */

test('one turn reads as a few lines a person can act on', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  world.evaluate('HearthAgentInspector.devTrace.enable()');
  await world.intelligence.send('Ryan is moving to Seattle next month.');

  const text = world.evaluate('HearthAgentInspector.devTrace.describe()');
  assert.match(text, /HEARTH TURN TRACE/);
  assert.match(text, /MODEL/);
  assert.match(text, /CONTEXT {2}\(characters, not tokens; \d+ model calls?\)/, 'the unit is stated, so nobody reads it as tokens');
  assert.match(text, /TOOLS \/ RETRIEVAL/);
  assert.match(text, /1\. resolve_person/);
  assert.match(text, /2\. remember_life_context/);
  assert.match(text, /WRITES/);
  assert.match(text, /reasoning .* \(inside output\)/, 'the containment rule is stated where the number is read');

  // A formatter is exactly where a sentence gets pasted into a bug report. Not from this one.
  assert.ok(!text.includes('Moving to Seattle'));
  assert.ok(!text.includes('Ryan is moving'));
});

test('a cost figure can always be traced to the rates that produced it', async () => {
  const world = worldWithRates(REMEMBER_TURN);
  const configured = JSON.parse(world.evaluate('JSON.stringify(HearthAgentInspector.devTrace.pricing())'));
  assert.equal(configured.configured, true);
  assert.ok(configured.models.includes('test-model') || configured.models.length > 0);

  const bare = createWorld({ provider: scriptedProvider(REMEMBER_TURN) });
  const empty = JSON.parse(bare.evaluate('JSON.stringify(HearthAgentInspector.devTrace.pricing())'));
  assert.equal(empty.configured, false, 'the resting state is no rates, and therefore no cost');
});

/* ── The durable store, on its own ──────────────────────────────────────── */

test('the store keeps null as null when it aggregates a turn', () => {
  const store = DevTraceStore.createDevTraceStore({ enabled: true });
  store.recordTurn({
    turnId: 'turn-1', sessionId: 'conv-1',
    turn: {
      status: 'completed', roundTrips: 1, toolCalls: 0, durationMs: 100,
      usage: [], groundingWarnings: [], toolsOffered: 3, modelCalls: [],
      totals: {
        modelCalls: 1, modelCallsFailed: 0, toolRetries: 0,
        tokens: { input: 100, cachedInput: null, output: 20, reasoning: null },
        latency: { totalMs: 100, modelMs: 90, toolMs: 0, retryMs: 0, otherMs: 10 },
        contextChars: { finalRequest: { core: 10, session: 20, retrieved: 0, toolDescriptors: 500, total: 530 }, cumulative: { core: 10, session: 20, retrieved: 0, toolDescriptors: 500, total: 530 }, unique: { retrieved: 0 } },
        writes: { created: [], corrected: [], reverted: [], failedActions: 0 },
        cost: { available: false, reason: 'no_rates_for_model', amount: null }
      }
    },
    actions: [], status: 'completed'
  });

  const record = store.all()[0];
  assert.equal(record.totals.tokens.cachedInput, null, 'a provider that said nothing is not recorded as a zero');
  assert.equal(record.totals.tokens.reasoning, null);
  assert.equal(record.totals.tokens.input, 100);
  assert.equal(record.totals.cost.available, false);
});

test('a record stored under the previous flat context shape still renders', () => {
  /* The dev trace is bounded by a week, so a developer's store can hold records written
     before the grouping existed. A formatter that threw on one of them would take out the
     tool being used to diagnose something. */
  const store = DevTraceStore.createDevTraceStore({ enabled: true });
  store.recordTurn({
    turnId: 'turn-flat', sessionId: 'conv-flat', status: 'completed',
    turn: {
      status: 'completed', roundTrips: 2, toolCalls: 1, durationMs: 40, usage: [{ inputTokens: 10, outputTokens: 2 }],
      groundingWarnings: [], toolsOffered: 2, modelCalls: [],
      totals: {
        modelCalls: 2, tokens: {}, latency: {}, writes: {}, cost: {},
        contextChars: { core: 10, session: 20, retrieved: 5, toolDescriptors: 500 }
      }
    },
    actions: []
  });

  const text = store.describeTurn('turn-flat');
  assert.match(text, /HEARTH TURN TRACE/);
  assert.match(text, /CONTEXT/);
  assert.match(text, /final req/, 'the columns are still labelled');
  assert.ok(!text.includes('undefined'), 'and absent groups read as unknown rather than as undefined');
});

test('a turn recorded before these fields existed still renders', () => {
  const store = DevTraceStore.createDevTraceStore({ enabled: true });
  store.recordTurn({
    turnId: 'turn-old', sessionId: 'conv-old',
    turn: { status: 'completed', roundTrips: 1, toolCalls: 0, durationMs: 50, usage: [{ inputTokens: 10, outputTokens: 2 }], groundingWarnings: [], toolsOffered: 2 },
    actions: [], status: 'completed'
  });

  const text = store.describeTurn('turn-old');
  assert.match(text, /HEARTH TURN TRACE/);
  assert.match(text, /turn {6}turn-old/);
  assert.match(text, /unavailable/, 'the missing parts read as unknown rather than as zero');
});
