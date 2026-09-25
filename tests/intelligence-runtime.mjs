/* The turn loop, driven by a scripted model.

   No provider is called here. `scriptedModel` emits exactly the tool calls and text a real
   model would emit, in a fixed order, so what is under test is the loop's behaviour rather
   than a model's judgment. Model judgment is `tests/intelligence-evals.mjs`.

   The properties worth breaking on purpose: a confirmation token must never reach the model,
   prose must never become application state, a tool the whitelist withholds must be refused
   even when named, and a provider failing must leave Hearth exactly as it was.

   Run with: node --test tests/intelligence-runtime.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Runtime = require('../js/agent/intelligence-runtime.js');
const Kernel = require('../js/agent/agent-kernel.js');
const Instructions = require('../js/agent/hearth-instructions.js');

/* A model that says what it is told to say. Each script entry is one round trip: either
   `{ text }`, or `{ toolCalls: [...] }`, or both. */
function scriptedModel(script, { failWith = null } = {}) {
  const calls = [];
  let index = 0;
  return {
    calls,
    get requests() { return calls.length; },
    async respond(request) {
      calls.push(request);
      if (failWith) {
        const error = new Error(failWith.message || 'model failed');
        error.status = failWith.status;
        throw error;
      }
      const step = script[Math.min(index, script.length - 1)];
      index += 1;
      return {
        text: step.text ?? null,
        toolCalls: (step.toolCalls || []).map((call, position) => ({
          callId: call.callId || `call-${index}-${position}`,
          name: call.name,
          arguments: call.arguments || {}
        })),
        usage: step.usage || { inputTokens: 100, outputTokens: 20 },
        raw: {}
      };
    }
  };
}

/* A kernel with real policy tiers, so a confirmation-required tool really is held. */
function harness({ instructions, script = [{ text: 'ok' }], allowedTools = null, model = null, tools = null } = {}) {
  const context = Kernel.createContextProviderRegistry({});
  const registry = Kernel.createToolRegistry({ getRevision: () => context.getRevision() });
  const executed = [];

  const definitions = tools || [
    {
      name: 'get_person_context', policy: Kernel.POLICIES.READ,
      inputSchema: { type: 'object', properties: { person_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['person_id'], additionalProperties: false },
      handler: ({ person_id }) => { executed.push(['get_person_context', person_id]); return { person: { id: person_id, name: 'Jamie Rivera' }, context: [] }; }
    },
    {
      name: 'record_interaction', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: { person_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['person_id'], additionalProperties: false },
      handler: ({ person_id }) => { executed.push(['record_interaction', person_id]); return { value: { ok: true, personIds: [person_id] }, rollback: () => ({ restored: true }) }; }
    },
    {
      name: 'commit_occurrence', policy: Kernel.POLICIES.CONFIRMATION_REQUIRED,
      inputSchema: { type: 'object', properties: { occurrence_id: { type: 'string', minLength: 1, maxLength: 64 } }, required: ['occurrence_id'], additionalProperties: false },
      handler: ({ occurrence_id }) => { executed.push(['commit_occurrence', occurrence_id]); return { ok: true, externalWritten: true, occurrenceId: occurrence_id }; }
    },
    {
      name: 'failing_write', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
      handler: () => { throw new Error('the calendar could not be reached'); }
    },
    {
      name: 'secret_tool', policy: Kernel.POLICIES.LOCAL_REVERSIBLE,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
      handler: () => { executed.push(['secret_tool']); return { value: { ok: true } }; }
    }
  ];
  definitions.forEach(definition => registry.register(definition));

  const traces = [];
  const scripted = model || scriptedModel(script);
  const runtime = Runtime.createIntelligenceRuntime({
    actions: registry,
    model: scripted,
    instructions: instructions === undefined ? 'test instructions' : instructions,
    allowedTools: allowedTools === null
      ? ['get_person_context', 'record_interaction', 'commit_occurrence', 'failing_write']
      : allowedTools,
    onTrace: (stage, detail) => traces.push([stage, detail]),
    situation: () => ({ screen: 'hearth_home', visiblePeople: [], recentlyDiscussed: [] })
  });
  return { runtime, registry, context, executed, traces, model: scripted, confirmations: registry.confirmationController };
}

/* ── The plain loop ─────────────────────────────────────────────────────── */

test('a turn with nothing to look up answers in one round trip', async () => {
  const h = harness({ script: [{ text: 'Good to hear from you.' }] });
  const result = await h.runtime.send('Hi');

  assert.equal(result.ok, true);
  assert.equal(result.text, 'Good to hear from you.');
  assert.equal(result.turn.roundTrips, 1);
  assert.equal(result.turn.toolCalls, 0);
  assert.deepEqual(result.actions, [], 'nothing was done, and nothing is claimed');
  assert.deepEqual(h.executed, []);
});

test('a turn that retrieves before answering runs the tool then answers from its result', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'Jamie starts on Wednesday.' }
    ]
  });
  const result = await h.runtime.send('When does Jamie start?');

  assert.equal(result.ok, true);
  assert.equal(result.turn.roundTrips, 2);
  assert.equal(result.turn.toolCalls, 1);
  assert.deepEqual(h.executed, [['get_person_context', '1']]);
  assert.equal(result.actions[0].tool, 'get_person_context');
  assert.equal(result.actions[0].status, 'executed');
  assert.equal(result.text, 'Jamie starts on Wednesday.');

  // The second request carried the tool result back.
  const second = h.model.calls[1];
  const toolEntry = second.input.find(item => item.role === 'tool');
  assert.ok(toolEntry, 'the result went back to the model');
  assert.equal(toolEntry.name, 'get_person_context');
  assert.equal(toolEntry.output.hearthStatus, 'executed');
});

/* The provider keeps nothing between requests, so every pass is the whole conversation. A pass
   that left out what the user just said asked the model to finish a request it could no longer
   see — the third step of "I met Kevin tonight, add him to Technical Cofounder Prospects" is the
   one that groups him, and it arrived with no sentence in front of it. */
test('every pass of a turn carries what the user said, before that turn’s tool results', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { toolCalls: [{ name: 'record_interaction', arguments: { person_id: '1' } }] },
      { text: 'Kept.' }
    ]
  });
  await h.runtime.send('I saw Jamie tonight.');

  assert.equal(h.model.calls.length, 3);
  for (const [pass, request] of h.model.calls.entries()) {
    const said = request.input.filter(item => item.role === 'user' && item.content === 'I saw Jamie tonight.');
    assert.equal(said.length, 1, `pass ${pass + 1} carries the sentence exactly once`);
    const sentenceAt = request.input.indexOf(said[0]);
    const firstWorking = request.input.findIndex(item => item.role === 'tool' || Array.isArray(item.toolCalls));
    assert.ok(firstWorking === -1 || sentenceAt < firstWorking, `pass ${pass + 1} puts the sentence before the results it led to`);
  }

  await h.runtime.send('Thanks.');
  const next = h.model.calls[3];
  assert.equal(next.input.filter(item => item.role === 'user' && item.content === 'I saw Jamie tonight.').length, 1,
    'and the next turn remembers it once, from the transcript');
});

test('text said before a tool call is not mistaken for the answer', async () => {
  const h = harness({
    script: [
      { text: 'Let me check.', toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'He starts Wednesday.' }
    ]
  });
  const result = await h.runtime.send('When does Jamie start?');
  assert.equal(result.text, 'He starts Wednesday.', 'the answer is what came after the lookup');
});

/* ── Receipts are the truth ─────────────────────────────────────────────── */

test('a failed tool is recorded as failed however confidently the model reports it', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'failing_write', arguments: {} }] },
      { text: 'Done — I moved it.' }
    ]
  });
  const result = await h.runtime.send('Move dinner to Sunday');

  assert.equal(result.ok, true, 'the turn itself completed');
  assert.equal(result.actions[0].status, 'failed', 'the record says what happened');
  assert.match(result.actions[0].error, /calendar could not be reached/);
  /* The model claimed success. Application state comes from the record, and the mismatch is
     surfaced for review rather than silently believed. */
  assert.equal(result.turn.groundingWarnings.length, 1);
  assert.equal(result.turn.groundingWarnings[0].kind, 'claimed_success_after_failure');
});

test('the model is told the truth about a failure, so it can tell the user', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'failing_write', arguments: {} }] },
      { text: 'That did not go through — the calendar could not be reached.' }
    ]
  });
  await h.runtime.send('Move dinner to Sunday');
  const toolEntry = h.model.calls[1].input.find(item => item.role === 'tool');
  assert.equal(toolEntry.output.ok, false);
  assert.equal(toolEntry.output.hearthStatus, 'failed');
  assert.match(toolEntry.output.message, /calendar could not be reached/);
});

/* ── Confirmation ───────────────────────────────────────────────────────── */

test('a confirmation-required action parks, and the model is never given the token', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] },
      { text: 'That one needs your okay before it goes on your calendar.' }
    ]
  });
  const result = await h.runtime.send('Put dinner on my calendar');

  assert.equal(result.actions[0].status, 'pending_confirmation');
  assert.equal(result.actions[0].awaitingApproval, true);
  assert.deepEqual(h.executed, [], 'the handler has not run');

  // The whole payload the model received, searched for anything usable.
  const sent = JSON.stringify(h.model.calls[1].input);
  assert.equal(sent.includes('confirmationToken'), false, 'the token name never appears');
  const toolEntry = h.model.calls[1].input.find(item => item.role === 'tool');
  assert.equal(toolEntry.output.confirmationToken, undefined);
  assert.match(toolEntry.output.message, /needs the user to approve/);
  assert.ok(toolEntry.output.actionId, 'it gets an id it can talk about, not a token');
});

test('the user approving a parked action is what runs it', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] },
      { text: 'Waiting on you.' }
    ]
  });
  const result = await h.runtime.send('Put dinner on my calendar');
  const actionId = result.actions[0].actionId;

  const pending = h.runtime.getPendingActions();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].actionId, actionId);

  const approved = await h.runtime.resolvePending(actionId, 'approve', h.confirmations);
  assert.equal(approved.ok, true);
  assert.equal(approved.status, 'confirmed');
  assert.deepEqual(h.executed, [['commit_occurrence', 'occ-1']], 'now it ran');
  assert.deepEqual(h.runtime.getPendingActions(), [], 'and it is no longer waiting');
});

test('rejecting a parked action runs nothing and says so', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] }, { text: 'ok' }]
  });
  const result = await h.runtime.send('Put dinner on my calendar');
  const rejected = await h.runtime.resolvePending(result.actions[0].actionId, 'reject', h.confirmations);
  assert.equal(rejected.status, 'rejected');
  assert.deepEqual(h.executed, []);
});

test('a parked action can only be answered once', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] }, { text: 'ok' }]
  });
  const result = await h.runtime.send('Put dinner on my calendar');
  const actionId = result.actions[0].actionId;
  await h.runtime.resolvePending(actionId, 'approve', h.confirmations);

  const again = await h.runtime.resolvePending(actionId, 'approve', h.confirmations);
  assert.equal(again.ok, false);
  assert.equal(again.status, 'action_not_pending');
  assert.equal(h.executed.length, 1, 'the handler ran exactly once');
});

test('an unknown action id cannot be approved', async () => {
  const h = harness();
  const nothing = await h.runtime.resolvePending('act-invented', 'approve', h.confirmations);
  assert.equal(nothing.ok, false);
  assert.equal(nothing.status, 'unknown_action');
});

/* ── The whitelist ──────────────────────────────────────────────────────── */

test('a tool the whitelist withholds is refused even when the model names it exactly', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'secret_tool', arguments: {} }] },
      { text: 'I cannot do that here.' }
    ]
  });
  const result = await h.runtime.send('Use the secret tool');

  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.actions[0].kernelStatus, 'tool_not_available');
  assert.deepEqual(h.executed, [], 'the handler never ran');
  // And it was never advertised in the first place.
  assert.equal(h.runtime.getAvailableToolNames().includes('secret_tool'), false);
});

test('only whitelisted tools are described to the model', async () => {
  const h = harness({ script: [{ text: 'hi' }], allowedTools: ['get_person_context'] });
  await h.runtime.send('Hi');
  const offered = h.model.calls[0].tools.map(tool => tool.name);
  assert.deepEqual(offered, ['get_person_context']);
});

test('the shipped whitelist withholds screen-driving and legacy tools', () => {
  const conversational = new Set(Instructions.conversationTools());
  for (const withheld of Instructions.WITHHELD_TOOLS) {
    assert.equal(conversational.has(withheld), false, `${withheld} must not be conversational`);
  }
  // Calendar writes are off unless explicitly turned on.
  for (const write of Instructions.CALENDAR_WRITE_TOOLS) {
    assert.equal(conversational.has(write), false, `${write} is off by default`);
    assert.equal(new Set(Instructions.conversationTools({ calendarWrites: true })).has(write), true);
  }
});

/* ── Adversarial: the model cannot get around the kernel ────────────────── */

test('adversarial: a token the model invents approves nothing', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] }, { text: 'ok' }]
  });
  await h.runtime.send('Put dinner on my calendar');

  for (const forged of ['', 'token', 'call-1-0', 'act-1', '../../etc']) {
    const attempt = await h.confirmations.approve(forged, { sessionId: h.runtime.getStatus().sessionId });
    assert.equal(attempt.ok, false, `"${forged}" must not approve anything`);
  }
  assert.deepEqual(h.executed, []);
});

test('adversarial: a tool argument named confirmationToken is just an unknown property', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1', confirmationToken: 'pretend' } }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('Just do it');
  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.actions[0].kernelStatus, 'invalid_arguments');
  assert.deepEqual(h.executed, []);
});

test('adversarial: a tool that does not exist fails cleanly and the turn continues', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'delete_everything', arguments: {} }] },
      { text: 'I cannot do that.' }
    ]
  });
  const result = await h.runtime.send('Delete everything');
  assert.equal(result.ok, true);
  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.text, 'I cannot do that.');
});

test('adversarial: arguments outside the schema never reach a handler', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: 42 } }] },
      { text: 'ok' }
    ]
  });
  const result = await h.runtime.send('Tell me about someone');
  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.actions[0].kernelStatus, 'invalid_arguments');
  assert.deepEqual(h.executed, []);
});

test('adversarial: a runaway tool loop is stopped and reported, not left spinning', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] }]  // forever
  });
  const result = await h.runtime.send('Loop');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'round_trip_budget_exhausted');
  assert.ok(h.executed.length <= Runtime.DEFAULTS.maxModelRoundTrips, 'bounded');
});

test('adversarial: too many tool calls in one turn is refused before running them', async () => {
  const many = Array.from({ length: 13 }, () => ({ name: 'get_person_context', arguments: { person_id: '1' } }));
  const h = harness({ script: [{ toolCalls: many }] });
  const result = await h.runtime.send('Look up everything');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'tool_budget_exhausted');
  assert.deepEqual(h.executed, [], 'the budget is checked before the batch runs');
});

/* ── Provider failure ───────────────────────────────────────────────────── */

for (const failure of [
  { status: 'model_unavailable', message: 'Hearth could not reach its intelligence.' },
  { status: 'model_timeout', message: 'Hearth’s intelligence took too long to answer.' },
  { status: 'model_unauthorized', message: 'The endpoint refused the request.' },
  { status: 'model_malformed_response', message: 'Hearth could not read the answer.' }
]) {
  test(`a provider failure (${failure.status}) leaves Hearth untouched and names the reason`, async () => {
    const h = harness({ model: scriptedModel([{ text: 'unused' }], { failWith: failure }) });
    const result = await h.runtime.send('Anything');
    assert.equal(result.ok, false);
    assert.equal(result.status, failure.status);
    assert.equal(result.message, failure.message, 'a useful explanation, not "something went wrong"');
    assert.deepEqual(h.executed, [], 'nothing was written');
    assert.deepEqual(result.actions, []);
  });
}

test('a provider failure mid-turn keeps the tool result that already landed', async () => {
  let pass = 0;
  const model = {
    async respond() {
      pass += 1;
      if (pass === 1) return { text: null, toolCalls: [{ callId: 'c1', name: 'record_interaction', arguments: { person_id: '3' } }], raw: {} };
      const error = new Error('gone'); error.status = 'model_unavailable'; throw error;
    }
  };
  const h = harness({ model });
  const result = await h.runtime.send('I saw Ryan today');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'model_unavailable');
  assert.deepEqual(h.executed, [['record_interaction', '3']], 'the write really happened');
  assert.equal(result.actions[0].status, 'executed', 'and the receipt says so, so the user can be told');
});

/* ── Session state and its boundaries ──────────────────────────────────── */

test('conversation carries across turns; tool results do not', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'Jamie starts Wednesday.' },
      { text: 'Anything else?' }
    ]
  });
  await h.runtime.send('When does Jamie start?');
  await h.runtime.send('Thanks');

  const lastRequest = h.model.calls[h.model.calls.length - 1].input;
  const roles = lastRequest.map(item => item.role);
  assert.equal(roles.includes('tool'), false, 'stale retrieved context is not carried forward');
  const said = lastRequest.filter(item => item.role === 'user' || item.role === 'assistant').map(item => item.content);
  assert.ok(said.some(text => /When does Jamie start/.test(text)), 'what was said is remembered');
  assert.ok(said.some(text => /starts Wednesday/.test(text)), 'including the answer given');
});

test('a pronoun follows whoever the last turn was actually about', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '7' } }] },
      { text: 'Jamie is well.' },
      { text: 'ok' }
    ]
  });
  await h.runtime.send('What is going on with Jamie?');
  assert.deepEqual(h.runtime.getFocusPersonIds(), ['7'], '"him" now means Jamie');
});

test('starting a new conversation forgets who was being discussed', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '7' } }] },
      { text: 'Jamie is well.' }
    ]
  });
  await h.runtime.send('What is going on with Jamie?');
  const first = h.runtime.getStatus().sessionId;

  h.runtime.begin();
  assert.notEqual(h.runtime.getStatus().sessionId, first, 'a new conversation is a new session');
  assert.deepEqual(h.runtime.getFocusPersonIds(), [], 'and it starts knowing nobody');
  assert.deepEqual(h.runtime.getTranscript(), []);
  assert.deepEqual(h.runtime.getStatus().actions, [], 'including any parked action');
});

test('ending a conversation clears everything transient, including a parked action', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] }, { text: 'ok' }]
  });
  await h.runtime.send('Put dinner on my calendar');
  assert.equal(h.runtime.getPendingActions().length, 1);

  h.runtime.end();
  assert.deepEqual(h.runtime.getPendingActions(), []);
  assert.equal(h.runtime.getStatus().sessionId, null);
  assert.deepEqual(h.executed, [], 'a session that ended never ran its held action');
});

test('the transcript is bounded, so a long conversation cannot grow without limit', async () => {
  const h = harness({ script: [{ text: 'mm' }] });
  for (let i = 0; i < 30; i += 1) await h.runtime.send(`message ${i}`);
  const transcript = h.runtime.getTranscript();
  assert.ok(transcript.length <= Runtime.DEFAULTS.maxTurnsRemembered * 2, `bounded, got ${transcript.length}`);
  assert.match(transcript[transcript.length - 1].text, /mm/, 'the newest is kept');
  assert.equal(transcript.some(entry => /message 0\b/.test(entry.text)), false, 'the oldest fell out');
});

test('two turns cannot run at once', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const model = { async respond() { await gate; return { text: 'done', toolCalls: [], raw: {} }; } };
  const h = harness({ model });

  const first = h.runtime.send('one');
  const second = await h.runtime.send('two');
  assert.equal(second.ok, false);
  assert.equal(second.status, 'turn_in_progress');
  release();
  assert.equal((await first).ok, true);
});

test('empty input is refused without reaching the model', async () => {
  const h = harness();
  const result = await h.runtime.send('   ');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'empty_input');
  assert.equal(h.model.requests, 0);
});

/* ── What the model receives ────────────────────────────────────────────── */

test('the model is given today\'s date, because it cannot retrieve it and cannot work without it', async () => {
  const h = harness({ script: [{ text: 'ok' }] });
  await h.runtime.send('What is happening tomorrow?');
  const system = h.model.calls[0].input.find(item => item.role === 'system');
  assert.match(system.content, /Today is \w{3} \w{3} \d{1,2} \d{4}/);
  assert.match(system.content, /\d{4}-\d{2}-\d{2}/);
});

test('late in the evening the date given is still the user’s own, with the offset their times are in', async () => {
  /* 23:30 local on the 23rd. West of Greenwich that is already the 24th in UTC, and the model
     was once told both — "Today is Wed Sep 23 (2026-09-24)" — at the hour people come home and
     say "next week". */
  const lateEvening = new Date(2026, 8, 23, 23, 30).getTime();
  const model = scriptedModel([{ text: 'ok' }]);
  const runtime = Runtime.createIntelligenceRuntime({
    actions: Kernel.createToolRegistry({ getRevision: () => 0 }),
    model,
    now: () => lateEvening,
    situation: () => ({})
  });
  await runtime.send('Remind me next week');
  const system = model.calls[0].input.find(item => item.role === 'system').content;
  assert.match(system, /\(2026-09-23\), local time 23:30 \(UTC[+-]\d{2}:\d{2}\)/);
  assert.doesNotMatch(system, /2026-09-24/);
});

test('the model is not handed the Life Model up front', async () => {
  const h = harness({ script: [{ text: 'ok' }] });
  await h.runtime.send('Hello');
  const payload = JSON.stringify(h.model.calls[0].input);
  assert.ok(payload.length < 1200, `the opening context stays small, was ${payload.length} bytes`);
  assert.equal(h.model.calls[0].input.filter(item => item.role === 'system').length, 1);
});

test('a parked action is described in the situation block so a later turn knows it is waiting', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] },
      { text: 'Waiting on you.' },
      { text: 'Still waiting.' }
    ]
  });
  await h.runtime.send('Put dinner on my calendar');
  await h.runtime.send('Did that go through?');
  const system = h.model.calls[h.model.calls.length - 1].input.find(item => item.role === 'system');
  assert.match(system.content, /Waiting for the user to approve/);
});

/* ── Observability ──────────────────────────────────────────────────────── */

test('a turn leaves a trace that separates model, tool and substrate', async () => {
  const h = harness({
    script: [
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'Jamie starts Wednesday.' }
    ]
  });
  const result = await h.runtime.send('When does Jamie start?');
  const stages = h.traces.map(([stage]) => stage);

  assert.ok(stages.includes('session:begin'));
  assert.ok(stages.includes('turn:start'));
  assert.ok(stages.includes('tool:done'));
  assert.ok(stages.includes('model:answered'));
  assert.ok(stages.includes('turn:done'));

  const toolTrace = h.traces.find(([stage]) => stage === 'tool:done')[1];
  assert.equal(toolTrace.tool, 'get_person_context');
  assert.equal(toolTrace.status, 'executed');
  assert.equal(typeof toolTrace.durationMs, 'number');

  assert.equal(result.turn.modelLatencyMs.length, 2, 'both model round trips are timed');
  assert.equal(result.turn.usage.length, 2, 'and both report their token usage');
  assert.equal(typeof result.turn.durationMs, 'number');
  assert.equal(result.turn.toolsOffered, 4, 'and how many tools were on the table');
});

test('no trace carries the confirmation token', async () => {
  const h = harness({
    script: [{ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] }, { text: 'ok' }]
  });
  await h.runtime.send('Put dinner on my calendar');
  assert.equal(JSON.stringify(h.traces).includes('confirmationToken'), false);
});

/* ── The persona reaches the model without a restart ────────────────────────

   Naming your Hearth is the first thing the first meeting asks for, and it happens after
   the bridge has already installed. Composed once at construction, the instruction was
   fixed before the user had been asked — so somebody who had just told Hearth to call
   itself Andie went on being answered by something that had never heard the name, until
   the next launch. `instructions` therefore accepts a function, resolved per turn. */

test('an instruction function is resolved fresh on every turn', async () => {
  let hearthName = '';
  const h = harness({
    instructions: () => `You are Hearth.${hearthName ? ` They call you ${hearthName}.` : ''}`,
    script: [{ text: 'ok' }, { text: 'ok' }]
  });

  await h.runtime.send('hello');
  assert.equal(h.model.calls[0].instructions, 'You are Hearth.');

  hearthName = 'Andie';                       // the user names their Hearth mid-session
  await h.runtime.send('what should I call you?');
  assert.equal(h.model.calls[1].instructions, 'You are Hearth. They call you Andie.',
    'a rename must reach the next sentence, not the next launch');
});

test('a persona that cannot be read costs the turn nothing', async () => {
  const h = harness({
    instructions: () => { throw new Error('persona store unavailable'); },
    script: [{ text: 'still here' }]
  });
  const result = await h.runtime.send('hello');
  assert.equal(result.ok, true, 'a broken persona store is a reason to answer without a name, not to fail the sentence');
  assert.equal(h.model.calls[0].instructions, '');
});

test('a plain string still works, and is resolved the same way every turn', async () => {
  const h = harness({ instructions: 'fixed instructions', script: [{ text: 'ok' }, { text: 'ok' }] });
  await h.runtime.send('one');
  await h.runtime.send('two');
  assert.deepEqual(h.model.calls.map(c => c.instructions), ['fixed instructions', 'fixed instructions']);
});

/* The composition itself, so a rename actually changes what the model is told rather than
   only changing when it is computed. */
test('withPersona names the Hearth the user named', () => {
  const base = 'You are Hearth.';
  assert.equal(Instructions.withPersona(base, {}), base, 'nothing to say, nothing added');

  const composed = Instructions.withPersona(base, { hearthName: 'Andie', userName: 'Sam', style: 'Keep things brief.' });
  assert.match(composed, /They call you Andie/);
  assert.match(composed, /Their name is Sam/);
  assert.match(composed, /Keep things brief\./);
  assert.match(composed, /It never overrides care, honesty, or the weight of what they are actually telling you/,
    'a style chosen in a calm minute is not consent to be answered briskly on the worst day of the year');
});
