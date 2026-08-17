/* The provider boundary, tested at the wire.

   `openai-responses.js` is the only Hearth file that knows OpenAI exists, which makes it the
   only place where a provider contract can be got wrong quietly. These tests grade the
   translation in both directions against the shapes the Responses API actually uses.

   The reasoning-replay cases are the ones with teeth. Getting them wrong throws no error and
   fails no assertion anywhere else in the suite — the model simply arrives at each pass of a
   multi-tool turn having forgotten why it called the last one, and the only visible symptom is
   worse judgment, which is indistinguishable from the model being worse. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const adapterModule = () => {
  const world = createWorld();
  return world.globalObject.HearthOpenAIResponses;
};

/* ── Model identity ─────────────────────────────────────────────────────── */

test('the default model is a real model id, not a family name', () => {
  const { DEFAULT_MODEL } = adapterModule();
  /* `gpt-5.6` was configured here and is a 400 on every request: the 5.6 family ships only as
     -sol, -terra and -luna. The suffix is the assertion. */
  assert.match(DEFAULT_MODEL, /^gpt-5\.6-(sol|terra|luna)$/,
    'the configured model must be a released model id');
});

/* ── Tools out ──────────────────────────────────────────────────────────── */

test('a schema qualifies for strict mode only when every property is required', () => {
  const { toProviderTools } = adapterModule();
  const [strict, loose] = toProviderTools([
    {
      name: 'tight', description: 'all required',
      inputSchema: { type: 'object', additionalProperties: false, properties: { a: { type: 'string' } }, required: ['a'] }
    },
    {
      name: 'loose', description: 'genuinely optional',
      inputSchema: { type: 'object', additionalProperties: false, properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['a'] }
    }
  ]);

  assert.equal(strict.type, 'function');
  assert.equal(strict.strict, true);
  /* The provider rejects a strict schema with an unlisted optional, so claiming strict here
     would turn every call to that tool into a provider-side error. */
  assert.equal(loose.strict, false, 'a schema with a real optional must not claim strict');
});

/* ── Reasoning continuity ───────────────────────────────────────────────── */

test('a reasoning item is carried out of the response for replay', () => {
  const { fromProviderOutput } = adapterModule();
  const mapped = fromProviderOutput({
    id: 'resp_1', status: 'completed',
    output: [
      { id: 'rs_1', type: 'reasoning', summary: [], encrypted_content: 'opaque' },
      { id: 'fc_1', call_id: 'call_1', type: 'function_call', name: 'resolve_person', arguments: '{"reference":"Ryan"}' }
    ]
  });

  assert.equal(mapped.toolCalls.length, 1, 'a reasoning item is not mistaken for a call');
  assert.equal(mapped.toolCalls[0].name, 'resolve_person');
  // Array.from, because the sandbox's arrays carry its own prototype and would fail strict deep-equality on identical content.
  assert.deepEqual(Array.from(mapped.raw.replayItems, item => item.type), ['reasoning', 'function_call'],
    'both items are kept, in the order the model produced them');
});

test('replayed items go back to the provider byte-identical', () => {
  const { toProviderInput } = adapterModule();
  const reasoning = { id: 'rs_1', type: 'reasoning', summary: [], encrypted_content: 'opaque' };
  const call = { id: 'fc_1', call_id: 'call_1', type: 'function_call', name: 'resolve_person', arguments: '{"reference":"Ryan"}' };

  const items = toProviderInput([
    { role: 'user', content: 'When does Ryan start?' },
    { role: 'assistant', toolCalls: [reasoning, call], content: '' },
    { role: 'tool', callId: 'call_1', output: { ok: true } }
  ]);

  /* Identity, not equivalence. `encrypted_content` is only meaningful to the model that wrote
     it, so a reconstructed item is a corrupted one. */
  assert.equal(items[1], reasoning, 'the reasoning item is the same object, unmodified');
  assert.equal(items[2], call, 'and so is the call it led to');
  assert.equal(items[3].type, 'function_call_output');
  assert.equal(items[3].call_id, 'call_1', 'the result is matched to the call the model issued');
});

test('a turn with tool calls replays its reasoning on the next pass', async () => {
  /* End to end through the real runtime and the real adapter: the failure this guards against
     is the runtime forwarding only the calls, which no unit test above would catch. */
  const provider = scriptedProvider([
    { reasoning: true, toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
    { reasoning: true, toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
    { text: 'Ryan starts on Wednesday.' }
  ]);
  const world = createWorld({ provider });
  await world.intelligence.send('When does Ryan start his new job?');

  const secondRequest = provider.requests[1];
  const thirdRequest = provider.requests[2];

  const reasoningIn = body => body.input.filter(item => item?.type === 'reasoning');
  assert.equal(reasoningIn(secondRequest).length, 1,
    'the second pass carries the reasoning from the first');
  assert.equal(reasoningIn(secondRequest)[0].encrypted_content, 'opaque-1',
    'and carries it intact rather than rebuilt');
  assert.equal(reasoningIn(thirdRequest).length, 2,
    'the third pass carries both earlier reasoning items');

  // The ordering the provider requires: reasoning, then its call, then that call's result.
  const types = thirdRequest.input.map(item => item?.type || item?.role);
  const firstReasoning = types.indexOf('reasoning');
  const firstCall = types.indexOf('function_call');
  const firstOutput = types.indexOf('function_call_output');
  assert.ok(firstReasoning < firstCall && firstCall < firstOutput,
    'items are replayed in the order the provider expects');
});

test('a turn that never calls a tool sends no replay items', async () => {
  const provider = scriptedProvider([{ reasoning: true, text: 'Hello.' }]);
  const world = createWorld({ provider });
  await world.intelligence.send('Hey.');

  assert.equal(provider.requestCount, 1, 'no second pass was needed');
});

/* ── Request shape ──────────────────────────────────────────────────────── */

test('every request forbids provider-side retention', async () => {
  const provider = scriptedProvider([{ toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] }, { text: 'ok' }]);
  const world = createWorld({ provider });
  await world.intelligence.send('Who is Ryan?');

  for (const body of provider.requests) {
    /* Not a preference. Hearth holds its own thread precisely so a conversation about
       someone's family is not retained on a server, and one request missing this undoes it. */
    assert.equal(body.store, false, 'store: false on every request, including tool round trips');
  }
});

test('reasoning effort is absent unless configured, and exact when it is', () => {
  const { createOpenAIResponsesAdapter } = adapterModule();
  const sent = [];
  const fetchImpl = async (url, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, status: 200, async json() { return { id: 'r', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hi' }] }] }; } };
  };

  const plain = createOpenAIResponsesAdapter({ getEndpoint: () => 'https://x.test', fetchImpl });
  const tuned = createOpenAIResponsesAdapter({ getEndpoint: () => 'https://x.test', fetchImpl, getReasoningEffort: () => 'low' });

  return plain.respond({ input: [{ role: 'user', content: 'hi' }] })
    .then(() => tuned.respond({ input: [{ role: 'user', content: 'hi' }] }))
    .then(() => {
      assert.equal(sent[0].reasoning, undefined, 'unset means the provider default applies');
      assert.deepEqual(sent[1].reasoning, { effort: 'low' });
    });
});

/* ── Failures ───────────────────────────────────────────────────────────── */

test('provider failures arrive as named reasons rather than raw status codes', () => {
  const { describeFailure } = adapterModule();
  assert.equal(describeFailure(401).status, 'model_unauthorized');
  assert.equal(describeFailure(429).status, 'model_rate_limited');
  assert.equal(describeFailure(400, 'bad model').status, 'model_rejected_request');
  assert.equal(describeFailure(503).status, 'model_unavailable');
});

test('a response with neither text nor a call is treated as malformed', async () => {
  const provider = scriptedProvider([{}]);
  const world = createWorld({ provider });
  const result = await world.intelligence.send('Hello?');

  /* Otherwise the turn ends silently and the user watches Hearth say nothing at all. */
  assert.equal(result.ok, false);
  assert.equal(result.status, 'model_malformed_response');
});
