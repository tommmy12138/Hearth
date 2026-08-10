import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { STATES, createRealtimeSessionCoordinator } = require('../js/integrations/realtime-agent.js');

function fixture() {
  let revision = 1;
  let screen = 'hearth_home';
  const contextListeners = new Set();
  const sent = [];
  let connectOptions;
  let connects = 0;
  let closes = 0;
  const context = {
    async refresh() { return this.getSnapshot(); },
    getSnapshot() { return { revision, providers: { screen: { screen } } }; },
    subscribe(listener) { contextListeners.add(listener); return () => contextListeners.delete(listener); },
    change(nextScreen) {
      screen = nextScreen;
      revision += 1;
      for (const listener of contextListeners) listener(this.getSnapshot());
    }
  };
  const actions = {
    listTools() { return [{ name: 'RenameDraft', policy: 'local_reversible', inputSchema: { type: 'object' } }]; },
    async execute(call, session) {
      return { ok: true, status: 'completed', echoed: call, sessionId: session.sessionId };
    }
  };
  const transport = {
    async connect(options) {
      connects += 1;
      connectOptions = options;
      return {
        async send(message) { sent.push(message); },
        async close() { closes += 1; }
      };
    }
  };
  const coordinator = createRealtimeSessionCoordinator({
    context,
    actions,
    transport,
    instructions: 'Hearth carries attention; the user carries intention.',
    createSessionId: () => 'session-1'
  });
  return {
    coordinator, context, actions, sent,
    get connectOptions() { return connectOptions; },
    get connects() { return connects; },
    get closes() { return closes; }
  };
}

test('coordinator is explicitly disabled when no transport is available', async () => {
  const coordinator = createRealtimeSessionCoordinator();
  assert.deepEqual(coordinator.getStatus(), { state: STATES.DISABLED, sessionId: null, available: false });
  assert.equal((await coordinator.start()).state, STATES.DISABLED);
});

test('one session connects with compact current context, instructions, and typed tool descriptions', async () => {
  const setup = fixture();
  const [first, second] = await Promise.all([setup.coordinator.start(), setup.coordinator.start()]);
  assert.equal(first.state, STATES.LISTENING);
  assert.equal(second.state, STATES.LISTENING);
  assert.equal(setup.connects, 1);
  assert.equal(setup.connectOptions.sessionId, 'session-1');
  assert.equal(setup.connectOptions.context.revision, 1);
  assert.equal(setup.connectOptions.context.providers.screen.screen, 'hearth_home');
  assert.match(setup.connectOptions.instructions, /user carries intention/);
  assert.deepEqual(setup.connectOptions.tools.map(tool => tool.name), ['RenameDraft']);

  assert.equal((await setup.coordinator.stop()).state, STATES.IDLE);
  assert.equal(setup.closes, 1);
  assert.equal(setup.coordinator.getSessionId(), null);
});

test('context changes send one revision update and unchanged refreshes stay compact', async () => {
  const setup = fixture();
  await setup.coordinator.start();
  setup.context.change('person_profile');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.sent.length, 1);
  assert.equal(setup.sent[0].type, 'context.update');
  assert.equal(setup.sent[0].context.revision, 2);
  assert.equal(setup.sent[0].context.providers.screen.screen, 'person_profile');

  setup.context.change('calendar');
  setup.context.change('gathering_detail');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.sent.length, 2);
  assert.equal(setup.sent[1].context.revision, 4);
  assert.equal(setup.sent[1].context.providers.screen.screen, 'gathering_detail');
});

test('transport tool calls execute with session identity and return structured results', async () => {
  const setup = fixture();
  await setup.coordinator.start();
  await setup.connectOptions.onEvent({
    type: 'tool.call',
    callId: 'call-7',
    name: 'RenameDraft',
    arguments: '{"name":"Dinner"}',
    contextRevision: 1
  });
  await new Promise(resolve => setImmediate(resolve));
  const result = setup.sent.find(message => message.type === 'tool.result');
  assert.equal(result.callId, 'call-7');
  assert.equal(result.result.ok, true);
  assert.equal(result.result.sessionId, 'session-1');
  assert.deepEqual(result.result.echoed.arguments, { name: 'Dinner' });
});

test('transport lifecycle events drive listening, thinking, speaking, and interrupted presentation states', async () => {
  const setup = fixture();
  const observed = [];
  setup.coordinator.subscribe(status => observed.push(status.state));
  await setup.coordinator.start();
  await setup.connectOptions.onEvent({ type: 'session.state', state: 'thinking' });
  await setup.connectOptions.onEvent({ type: 'speaking' });
  await setup.connectOptions.onEvent({ type: 'session_state', state: 'interrupted' });
  await setup.connectOptions.onEvent({ type: 'listening' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(observed, [
    STATES.CONNECTING,
    STATES.LISTENING,
    STATES.THINKING,
    STATES.SPEAKING,
    STATES.INTERRUPTED,
    STATES.LISTENING
  ]);
});

test('confirmation-required tool results enter awaiting confirmation without model approval methods', async () => {
  const setup = fixture();
  setup.actions.execute = async () => ({
    ok: false,
    status: 'confirmation_required',
    confirmationToken: 'app-bound-token'
  });
  assert.equal(setup.actions.approve, undefined);
  await setup.coordinator.start();
  await setup.connectOptions.onEvent({
    type: 'tool.call', callId: 'confirm-1', name: 'SendMessage', arguments: {}, contextRevision: 1
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.coordinator.getStatus().state, STATES.AWAITING_CONFIRMATION);
  assert.equal(setup.sent[0].result.confirmationToken, 'app-bound-token');
});

test('malformed tool arguments return an error without invoking an action', async () => {
  const setup = fixture();
  let calls = 0;
  setup.actions.execute = async () => { calls += 1; };
  await setup.coordinator.start();
  await setup.connectOptions.onEvent({ type: 'tool.call', callId: 'bad', name: 'RenameDraft', arguments: '{nope' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
  assert.equal(setup.sent[0].result.status, 'invalid_arguments');
});

test('audio and transcript payloads are neither retained nor republished by the coordinator', async () => {
  const setup = fixture();
  const lifecycle = [];
  setup.coordinator.subscribe((state, detail) => lifecycle.push({ state, detail }));
  await setup.coordinator.start();
  await setup.connectOptions.onEvent({ type: 'transcript.delta', text: 'private relationship details' });
  await setup.connectOptions.onEvent({ type: 'audio.delta', audio: 'base64-private-audio' });
  assert.deepEqual(setup.sent, []);
  assert.equal(JSON.stringify(setup.coordinator.getStatus()).includes('private'), false);
  assert.equal(JSON.stringify(lifecycle).includes('private'), false);
});

test('a transport error tears down the failed connection before a new session may start', async () => {
  const context = {
    async refresh() { return this.getSnapshot(); },
    getSnapshot() { return { revision: 1, providers: { screen: { screen: 'hearth_home' } } }; },
    subscribe() { return () => {}; }
  };
  const actions = { listTools() { return []; }, async execute() { return { ok: true, status: 'completed' }; } };
  const connections = [];
  const transport = {
    async connect(options) {
      const connection = {
        options,
        closed: false,
        async send() {},
        async close() { this.closed = true; }
      };
      connections.push(connection);
      return connection;
    }
  };
  const coordinator = createRealtimeSessionCoordinator({ context, actions, transport });
  await coordinator.start();
  await connections[0].options.onEvent({ type: 'error', code: 'network_lost' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(coordinator.getStatus().state, 'error');
  assert.equal(coordinator.getStatus().sessionId, null);
  assert.equal(connections[0].closed, true);
  await coordinator.start();
  assert.equal(coordinator.getStatus().state, 'listening');
  assert.equal(connections.length, 2);
});

test('a missing lazy transport disables the session without throwing', async () => {
  const coordinator = createRealtimeSessionCoordinator({ getTransport: async () => null });
  assert.equal(coordinator.getStatus().state, STATES.IDLE);
  assert.equal((await coordinator.start()).state, STATES.DISABLED);
});

/* A refusal the model cannot recover from is a stopped conversation. The kernel is right
   to reject a call made against a context the user has already moved past, but the
   correction has to travel with the refusal or the model simply repeats itself. */
test('a stale tool call is answered with the current context so the retry can succeed', async () => {
  const staleActions = {
    listTools() { return [{ name: 'RenameDraft', policy: 'local_reversible', inputSchema: { type: 'object' } }]; },
    async execute(call) {
      if (call.contextRevision !== 7) {
        return { ok: false, status: 'stale_context', requestedRevision: call.contextRevision ?? null, currentRevision: 7 };
      }
      return { ok: true, status: 'completed' };
    }
  };
  const sent = [];
  let onEvent;
  const transport = {
    async connect(options) {
      onEvent = options.onEvent;
      return { async send(message) { sent.push(message); }, async close() {} };
    }
  };
  const context = {
    async refresh() { return this.getSnapshot(); },
    getSnapshot() { return { revision: 7, providers: { screen: { screen: 'hearth_home' } } }; },
    subscribe() { return () => {}; }
  };
  const coordinator = createRealtimeSessionCoordinator({ context, actions: staleActions, transport });
  await coordinator.start();
  sent.length = 0;

  await onEvent({ type: 'tool.call', callId: 'a', name: 'RenameDraft', arguments: {}, contextRevision: 2 });
  await new Promise(resolve => setImmediate(resolve));

  const refusal = sent.find(message => message.type === 'tool.result');
  assert.equal(refusal.result.status, 'stale_context');
  const correction = sent.find(message => message.type === 'context.update');
  assert.ok(correction, 'the refusal must be followed by the context that would not be stale');
  assert.equal(correction.context.revision, 7);

  sent.length = 0;
  await onEvent({ type: 'tool.call', callId: 'b', name: 'RenameDraft', arguments: {}, contextRevision: correction.context.revision });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.find(message => message.type === 'tool.result').result.ok, true);
});

/* The user answering a held action has to reach the model, and has to release the session
   from awaiting_confirmation — a session still waiting on a question already answered has
   stopped listening to the person in front of it. */
test('reporting a confirmation answers the model and returns the session to listening', async () => {
  const { coordinator, sent } = fixture();
  await coordinator.start();
  await coordinator.sendToolResult('held', { ok: false, status: 'confirmation_required', confirmationToken: 'tok' });
  assert.equal(coordinator.getStatus().state, STATES.AWAITING_CONFIRMATION);

  sent.length = 0;
  await coordinator.reportConfirmation({ ok: true, status: 'completed', tool: 'RenameDraft', callId: 'held' });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(coordinator.getStatus().state, STATES.LISTENING);
  const answered = sent.filter(message => message.type === 'tool.result').pop();
  assert.equal(answered.callId, 'held');
  assert.equal(answered.result.status, 'completed');
  assert.ok(sent.some(message => message.type === 'context.update'),
    'an approved action may have changed the context the model is reasoning over');
});

test('a rejected confirmation also releases the session', async () => {
  const { coordinator } = fixture();
  await coordinator.start();
  await coordinator.sendToolResult('held', { ok: false, status: 'confirmation_required', confirmationToken: 'tok' });
  await coordinator.reportConfirmation({ ok: true, status: 'confirmation_rejected', tool: 'RenameDraft', callId: 'held' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(coordinator.getStatus().state, STATES.LISTENING);
});
