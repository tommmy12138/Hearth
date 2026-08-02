import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  POLICIES,
  createAgentKernel,
  createContextProviderRegistry,
  createToolRegistry
} = require('../js/agent/agent-kernel.js');

const objectSchema = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});

test('context providers publish compact snapshots with monotonic revisions only when state changes', async () => {
  let screen = 'hearth_home';
  let providerChanged;
  const observed = [];
  const registry = createContextProviderRegistry();
  registry.register('screen', {
    getContext: () => ({ screen }),
    subscribe(listener) { providerChanged = listener; return () => { providerChanged = null; }; }
  });
  registry.subscribe(snapshot => observed.push(snapshot));

  assert.deepEqual(await registry.refresh(), {
    revision: 1,
    providers: { screen: { screen: 'hearth_home' } }
  });
  assert.equal((await registry.refresh()).revision, 1);

  screen = 'person_profile';
  providerChanged();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(registry.getRevision(), 2);
  assert.equal(registry.getSnapshot().providers.screen.screen, 'person_profile');
  assert.deepEqual(observed.map(item => item.revision), [1, 2]);
});

test('tool schemas reject unsupported definitions and unknown or mistyped arguments', async () => {
  const registry = createToolRegistry({ getRevision: () => 4 });
  assert.throws(() => registry.register({
    name: 'BadTool',
    policy: POLICIES.READ,
    inputSchema: { type: 'object', oneOf: [] },
    handler() {}
  }), /not supported/);

  registry.register({
    name: 'FindPerson',
    policy: POLICIES.READ,
    inputSchema: objectSchema({ query: { type: 'string', minLength: 1 } }),
    handler: ({ query }) => ({ query })
  });
  assert.equal((await registry.execute({
    name: 'FindPerson', arguments: { query: 42 }, contextRevision: 4
  }, { sessionId: 'session-1' })).status, 'invalid_arguments');
  assert.equal((await registry.execute({
    name: 'FindPerson', arguments: { query: 'Maya', hidden: true }, contextRevision: 4
  }, { sessionId: 'session-1' })).status, 'invalid_arguments');
});

test('tool execution is serialized, checks context revision, and enforces policy classes', async () => {
  let revision = 8;
  let releaseFirst;
  const calls = [];
  const registry = createToolRegistry({ getRevision: () => revision });
  registry.register({
    name: 'ReadContext', policy: POLICIES.READ, inputSchema: objectSchema({ id: { type: 'string' } }),
    async handler({ id }) {
      calls.push(`start:${id}`);
      if (id === 'first') await new Promise(resolve => { releaseFirst = resolve; });
      calls.push(`end:${id}`);
      return id;
    }
  });
  registry.register({
    name: 'DeleteMemory', policy: POLICIES.FORBIDDEN, inputSchema: objectSchema({ id: { type: 'string' } })
  });

  const first = registry.execute({ name: 'ReadContext', arguments: { id: 'first' }, contextRevision: 8 }, { sessionId: 's' });
  const second = registry.execute({ name: 'ReadContext', arguments: { id: 'second' }, contextRevision: 8 }, { sessionId: 's' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['start:first']);
  releaseFirst();
  assert.equal((await first).status, 'completed');
  assert.equal((await second).status, 'completed');
  assert.deepEqual(calls, ['start:first', 'end:first', 'start:second', 'end:second']);

  revision = 9;
  assert.equal((await registry.execute({ name: 'ReadContext', arguments: { id: 'old' }, contextRevision: 8 }, { sessionId: 's' })).status, 'stale_context');
  assert.equal((await registry.execute({ name: 'DeleteMemory', arguments: { id: 'm1' }, contextRevision: 9 }, { sessionId: 's' })).status, 'forbidden');
});

test('confirmation tokens are app-controlled, expiring, single-use, and bound to session and revision', async () => {
  let time = 1000;
  let revision = 3;
  let sends = 0;
  let tokenNumber = 0;
  const registry = createToolRegistry({
    getRevision: () => revision,
    now: () => time,
    createToken: () => `token-${++tokenNumber}`,
    confirmationTtlMs: 100
  });
  registry.register({
    name: 'SendMessage',
    policy: POLICIES.CONFIRMATION_REQUIRED,
    inputSchema: objectSchema({ text: { type: 'string' } }),
    handler: ({ text }) => { sends += 1; return { sent: text }; }
  });

  const pending = await registry.execute({
    id: 'call-1', name: 'SendMessage', arguments: { text: 'Thinking of you' }, contextRevision: 3
  }, { sessionId: 'session-a' });
  assert.equal(pending.status, 'confirmation_required');
  assert.equal(sends, 0);
  assert.equal(registry.approve, undefined);
  assert.equal((await registry.confirmationController.approve(pending.confirmationToken, { sessionId: 'session-b' })).status, 'confirmation_session_mismatch');
  assert.equal((await registry.confirmationController.approve(pending.confirmationToken, { sessionId: 'session-a' })).status, 'completed');
  assert.equal(sends, 1);
  assert.equal((await registry.confirmationController.approve(pending.confirmationToken, { sessionId: 'session-a' })).status, 'confirmation_replayed');

  const stale = await registry.execute({ name: 'SendMessage', arguments: { text: 'Hello' }, contextRevision: 3 }, { sessionId: 'session-a' });
  revision = 4;
  assert.equal((await registry.confirmationController.approve(stale.confirmationToken, { sessionId: 'session-a' })).status, 'stale_context');
  assert.equal(sends, 1);

  const expiring = await registry.execute({ name: 'SendMessage', arguments: { text: 'Later' }, contextRevision: 4 }, { sessionId: 'session-a' });
  time += 101;
  assert.equal((await registry.confirmationController.approve(expiring.confirmationToken, { sessionId: 'session-a' })).status, 'confirmation_invalid_or_expired');
  assert.equal(sends, 1);
});

test('local reversible actions expose a one-use rollback hook', async () => {
  let value = 'Sunday';
  const kernel = createAgentKernel({
    toolOptions: { createToken: () => 'rollback-1' }
  });
  kernel.tools.register({
    name: 'ProposeTime',
    policy: POLICIES.LOCAL_REVERSIBLE,
    inputSchema: objectSchema({ day: { type: 'string' } }),
    handler({ day }) {
      const previous = value;
      value = day;
      return { value: { day }, rollback: () => { value = previous; return { day: value }; } };
    }
  });

  const changed = await kernel.tools.execute({ name: 'ProposeTime', arguments: { day: 'Thursday' }, contextRevision: 0 }, { sessionId: 's' });
  assert.equal(value, 'Thursday');
  assert.equal(changed.rollbackToken, 'rollback-1');
  assert.equal((await kernel.tools.rollback(changed.rollbackToken, { sessionId: 's', contextRevision: 0 })).status, 'rolled_back');
  assert.equal(value, 'Sunday');
  assert.equal((await kernel.tools.rollback(changed.rollbackToken, { sessionId: 's', contextRevision: 0 })).status, 'rollback_invalid_or_expired');
});
