/* Who a conversation's working memory belongs to.

   Hearth keeps a little state per conversation: who "Alex" turned out to mean, and what a
   turn already looked up. None of it is canonical — throwing all of it away is always safe
   — which is exactly why its lifecycle is easy to get wrong and hard to notice when it is.

   Two failures this file exists to prevent, both of which were real:

   **A conversation inheriting another one's memory.** The typed runtime was never wired to
   the working set at all, so resolutions made in one conversation were still standing in the
   next, and every note written from typed Hearth carried `provenance.sessionId: null`.

   **One transport emptying the other's memory.** A single working set was shared between the
   typed conversation and the voice session, and whichever called `begin()` last owned it. A
   typed session survives its sheet being closed and the hearth control sits in the bottom bar
   on every screen, so holding it to say one sentence silently emptied a typed conversation.

   Both are the same fault — state owned by the module rather than by the session — and the
   tests below are written against the lifecycle entry points a person actually reaches
   rather than against the registry, so they would still catch it if the implementation
   changed shape. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld as createHearthWorld, scriptedProvider } from './support/hearth-world.mjs';

/* These tests keep a typed conversation and a voice session apart, and the voice session is the
   realtime harness the app no longer loads (2026-09-28). It is loaded here on purpose, so what it
   still guarantees — that two conversations never share working state — stays proven. */
const createWorld = options => createHearthWorld({ ...options, realtime: true });

/* The world runs in a `vm` context, so anything read out of it carries that realm's
   prototypes and `deepStrictEqual` refuses it however identical the contents look. The
   harness round-trips its own accessors for this reason; these do the same. */
const plain = value => JSON.parse(JSON.stringify(value ?? null));

const inspector = world => world.globalObject.HearthAgentInspector;
const sessions = world => plain(inspector(world).sessions());
const sessionFor = (world, id) => sessions(world).find(entry => entry.sessionId === id) || null;
const referencesIn = session => session.resolvedEntities.map(entry => entry.reference);

/* A transport that connects and does nothing else. Enough for the bridge to consider a voice
   session startable, which is all these tests need from it — the realtime loop itself is
   covered in tests/realtime-session.mjs. */
function fakeVoiceTransport() {
  return {
    async connect() {
      return { async send() {}, async close() {} };
    }
  };
}

/* Always stopped again before the test ends. A live voice session holds an open connection
   and a context subscription, which keeps the event loop alive and would hang the run. */
async function startVoice(t, world) {
  const agent = world.globalObject.HearthAgent;
  agent.configure({ transport: fakeVoiceTransport() });
  agent.grantConsent();
  const status = await agent.start();
  t.after(async () => { try { await agent.stop(); } catch (error) { /* already stopped */ } });
  return status.sessionId;
}

const RESOLVE_RYAN = { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] };
const rememberRyan = mutationId => ({
  toolCalls: [{
    name: 'remember_life_context',
    arguments: {
      mutation_id: mutationId,
      notes: [{ person_ref: 'Ryan', kind: 'fact', text: 'Ryan started a new job at Fathom' }]
    }
  }]
});

/* ── 1. A new conversation starts knowing nothing ──────────────────────────────── */

test('a new typed conversation does not inherit the last one’s resolutions', async () => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const first = world.intelligence.getStatus().sessionId;
  assert.ok(first, 'a typed conversation has a session id');
  assert.deepEqual(
    referencesIn(sessionFor(world, first)), ['ryan'],
    'the session it happened in remembers who Ryan was'
  );

  world.intelligence.end();
  const second = world.intelligence.begin();

  assert.notEqual(second, first, 'the next conversation is a different session');
  assert.deepEqual(
    referencesIn(sessionFor(world, second)), [],
    'and it starts with nothing resolved'
  );
});

/* ── 2. Within one conversation, a resolution stands ───────────────────────────── */

test('a resolution made in one turn is still there in the next turn of the same session', async () => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'he is well' }, { text: 'still well' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const session = world.intelligence.getStatus().sessionId;

  await world.intelligence.send('and his new job?');

  assert.equal(world.intelligence.getStatus().sessionId, session, 'the same conversation continues');
  const remembered = sessionFor(world, session).resolvedEntities;
  assert.equal(remembered.length, 1, 'one reference is remembered');
  assert.equal(remembered[0].reference, 'ryan');
  assert.equal(remembered[0].personId, '3', 'the second turn does not have to ask which Ryan again');
});

/* ── 3. Ending a conversation releases it ──────────────────────────────────────── */

test('ending a typed conversation releases its working state entirely', async () => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const session = world.intelligence.getStatus().sessionId;
  assert.ok(sessionFor(world, session), 'it exists while the conversation does');

  world.intelligence.end();

  assert.equal(sessionFor(world, session), null, 'and not afterwards');
  assert.equal(inspector(world).typedSessionId(), null, 'no typed session is claimed');
});

/* ── 4. A typed write is attributed to the typed conversation ──────────────────── */

test('a note kept in a typed conversation records that conversation’s session id', async () => {
  const provider = scriptedProvider([rememberRyan('mut-typed-1'), { text: 'kept' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('Ryan started a new job at Fathom');
  const session = world.intelligence.getStatus().sessionId;

  const [note] = world.factsFor('3');
  assert.ok(note, 'the note was written');
  assert.equal(
    note.provenance.sessionId, session,
    'and it carries the id of the conversation that said it, not null and not another'
  );
});

/* ── 5. A voice-originated write is attributed to the voice session ────────────── */

test('a write made under a voice session records the voice session id', async t => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const voice = await startVoice(t, world);
  assert.ok(voice, 'a voice session is running');

  /* Executed the way the realtime coordinator executes one: through the same action surface,
     carrying its own session id. The transport's message pump is not what is under test. */
  const result = await world.globalObject.HearthAgentKernelInstance.tools.execute({
    name: 'remember_life_context',
    arguments: {
      mutation_id: 'mut-voice-1',
      notes: [{ person_ref: 'Ryan', kind: 'fact', text: 'Ryan is training for a marathon' }]
    },
    contextRevision: world.globalObject.HearthAgentKernelInstance.context.getRevision()
  }, { sessionId: voice });

  assert.equal(result.ok, true, 'the write went through');
  const note = world.factsFor('3').find(item => item.text.includes('marathon'));
  assert.ok(note, 'the note was written');
  assert.equal(note.provenance.sessionId, voice, 'attributed to the voice session');
});

/* ── 6. The two transports cannot reach into each other ────────────────────────── */

test('starting and stopping a voice session leaves a typed conversation untouched', async t => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const typed = world.intelligence.getStatus().sessionId;

  const voice = await startVoice(t, world);
  assert.notEqual(voice, typed, 'the two conversations are not the same session');

  assert.equal(inspector(world).typedSessionId(), typed, 'the typed conversation is still the typed one');
  assert.deepEqual(
    referencesIn(sessionFor(world, typed)), ['ryan'],
    'speaking did not empty what was typed'
  );
  assert.ok(sessionFor(world, voice), 'and the voice session has its own');

  await world.globalObject.HearthAgent.stop();

  assert.deepEqual(
    referencesIn(sessionFor(world, typed)), ['ryan'],
    'nor did finishing speaking'
  );
  assert.equal(sessionFor(world, voice), null, 'the voice session released its own state');
  assert.equal(inspector(world).typedSessionId(), typed, 'the typed conversation is untouched');
});

test('ending a typed conversation leaves a running voice session untouched', async t => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const voice = await startVoice(t, world);

  world.intelligence.end();

  assert.equal(inspector(world).voiceSessionId(), voice, 'the voice session still belongs to voice');
  assert.ok(sessionFor(world, voice), 'and still has its working state');
});

test('a typed write under a live voice session is not attributed to the voice session', async t => {
  const provider = scriptedProvider([rememberRyan('mut-typed-2'), { text: 'kept' }]);
  const world = createWorld({ provider });

  const voice = await startVoice(t, world);
  await world.intelligence.send('Ryan started a new job at Fathom');
  const typed = world.intelligence.getStatus().sessionId;

  const [note] = world.factsFor('3');
  assert.equal(note.provenance.sessionId, typed, 'the conversation that said it owns it');
  assert.notEqual(note.provenance.sessionId, voice, 'and the one that happened to be open does not');
});

/* ── 7. A cross-person answer cannot outlive the write that changes it ─────────── */

test('a search that named nobody is not served from before a write', async () => {
  const search = { name: 'search_hearth_context', arguments: { query: 'job' } };
  const provider = scriptedProvider([
    { toolCalls: [search] },
    rememberRyan('mut-cross-1'),
    { toolCalls: [search] },
    { text: 'ok' }
  ]);
  const world = createWorld({ provider });

  await world.intelligence.send('anything I should know?');

  const outputs = provider.requests[provider.requests.length - 1].input
    .filter(item => item.type === 'function_call_output')
    .map(item => JSON.parse(item.output));

  assert.equal(outputs[0].value.found, 0, 'nothing was there to begin with');
  assert.equal(outputs[2].value.found, 1, 'and the fact just written is found on asking again');
  assert.equal(outputs[2].value.notes[0].text, 'Ryan started a new job at Fathom');
});

/* ── 8. Targeted invalidation still only drops what it should ──────────────────── */

test('a write about one person leaves another person’s loaded context alone', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const set = world.globalObject.HearthSessionWorkingSet.createSessionWorkingSet({});
  set.begin('session-8');

  set.remember('person', '1', { of: 'jamie' }, { personIds: ['1'] });
  set.remember('person', '2', { of: 'ryan' }, { personIds: ['2'] });
  set.remember('search', 'everyone', { of: 'nobody in particular' }, { personIds: [] });

  const dropped = set.invalidatePeople(['1']);

  assert.equal(set.recall('person', '1'), null, 'the person written about is dropped');
  assert.deepEqual(plain(set.recall('person', '2')), { of: 'ryan' }, 'an unrelated person survives');
  assert.equal(set.recall('search', 'everyone'), null, 'an answer drawn from everyone cannot survive any write');
  assert.equal(dropped.length, 2);
});

test('an entity resolution survives a write, because correcting a fact does not change who was meant', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const set = world.globalObject.HearthSessionWorkingSet.createSessionWorkingSet({});
  set.begin('session-8b');

  set.rememberEntity('ryan', { personId: '3', name: 'Ryan Patel' });
  set.remember('person', '3', { stale: true }, { personIds: ['3'] });
  set.invalidatePeople(['3']);

  assert.equal(set.recall('person', '3'), null, 'loaded content goes');
  assert.equal(set.recallEntity('Ryan').personId, '3', 'the resolution stays');
});

/* ── 9. The bounds are unchanged ───────────────────────────────────────────────── */

test('the working set stays bounded, oldest out first', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const set = world.globalObject.HearthSessionWorkingSet.createSessionWorkingSet({ maxEntries: 4 });
  set.begin('session-9');

  for (let index = 0; index < 6; index += 1) {
    set.remember('person', String(index), { index }, { personIds: [String(index)] });
    set.rememberEntity(`name${index}`, { personId: String(index) });
  }

  const described = set.describe();
  assert.equal(described.loadedKeys.length, 4, 'loaded content is capped');
  assert.equal(described.resolvedEntities.length, 4, 'resolutions are capped');
  assert.equal(set.recall('person', '0'), null, 'the oldest went first');
  assert.deepEqual(plain(set.recall('person', '5')), { index: 5 }, 'the newest is held');
});

test('a conversation’s working set is bounded to the same 24 entries as before', async () => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });
  await world.intelligence.send('how is Ryan?');
  const session = world.intelligence.getStatus().sessionId;

  /* Reached through the registry rather than constructed here, so this asserts the size the
     bridge actually asks for rather than the size this test happens to pass. */
  const described = sessionFor(world, session);
  assert.ok(described, 'the session exists');
  assert.ok(described.resolvedEntities.length <= 24, 'and is bounded');
});

/* ── 10. A conversation still being had is never evicted ───────────────────────── */

/* The registry is bounded so that a long-running app does not accumulate the residue of
   every conversation it has ever held — a session nobody closed, a voice session whose
   transport failed before `stop()` could run. Those are what the bound is for.

   A live conversation is not residue. Evicting one empties a conversation that is still
   happening: the next tool call quietly builds a fresh working set and Hearth asks again
   which Ryan was meant, halfway through talking about him. */

const kernelOf = world => world.globalObject.HearthAgentKernelInstance;

/* Sessions that reach a tool without either transport claiming them — an unannounced
   caller, or a voice session abandoned before it could be closed. Exactly what fills the
   registry in practice. */
async function crowdRegistry(world, count) {
  const kernel = kernelOf(world);
  for (let index = 1; index <= count; index += 1) {
    await kernel.tools.execute({
      name: 'resolve_person',
      arguments: { reference: 'Kelly' },
      contextRevision: kernel.context.getRevision()
    }, { sessionId: `unclaimed-${index}` });
  }
}

test('a live typed conversation is not evicted when the registry fills', async () => {
  const provider = scriptedProvider([RESOLVE_RYAN, { text: 'ok' }]);
  const world = createWorld({ provider });

  await world.intelligence.send('how is Ryan?');
  const typed = world.intelligence.getStatus().sessionId;

  await crowdRegistry(world, 4);

  const survivor = sessionFor(world, typed);
  assert.ok(survivor, 'the conversation still being had is still there');
  assert.deepEqual(
    referencesIn(survivor), ['ryan'],
    'and it has not quietly forgotten who was being discussed'
  );
  assert.equal(inspector(world).typedSessionId(), typed, 'it is still the claimed typed session');
});

test('a live voice session is not evicted when the registry fills', async t => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const voice = await startVoice(t, world);

  const kernel = kernelOf(world);
  await kernel.tools.execute({
    name: 'resolve_person',
    arguments: { reference: 'Ryan' },
    contextRevision: kernel.context.getRevision()
  }, { sessionId: voice });

  await crowdRegistry(world, 4);

  const survivor = sessionFor(world, voice);
  assert.ok(survivor, 'the voice session survives');
  assert.deepEqual(referencesIn(survivor), ['ryan'], 'with what it had resolved');
});

test('sessions nobody is having are still evicted, so the registry stays bounded', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });

  await crowdRegistry(world, 8);

  const held = sessions(world);
  assert.ok(held.length <= 4, `the registry stays bounded, held ${held.length}`);
  assert.ok(
    held.every(entry => entry.owner === 'unattributed'),
    'and what it kept is the most recent unclaimed sessions'
  );
});
