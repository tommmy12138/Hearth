/* Phase 18 — asking Hearth about the card in front of you.

   "Why are you showing me this?" and "when did I last see her?" are only answerable if the
   conversation knows what "this" and "her" are. On Tending nothing said so: no sheet is open,
   no person is selected, and the situation block the model receives named nobody. So a card
   hands the conversation its own sentence and the ids of the records behind it, and the model
   retrieves everything else through the same tools as any other turn.

   These run the real kernel, the real runtime, the real tool handlers and the real adapter
   against a scripted provider. Nothing asserts on a sentence the model says — only on what it
   was given, what it could retrieve with that, and what the kernel did with what it asked for. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, SEED_PEOPLE } from './support/hearth-world.mjs';

const RYAN = '3';
const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };

async function run(world, name, args) {
  const call = JSON.stringify({ name, arguments: args });
  return world.evaluate(`HearthAgentKernelInstance.tools.execute(
    Object.assign(${call}, { contextRevision: HearthAgentKernelInstance.context.getRevision(), id: 'seed-' + Math.random() }),
    { sessionId: 'seed' })`);
}

/* Ryan has dinner tonight and a promise due today — the two things a Tending card about him
   would show — and a coffee last week, which only a retrieval can find. */
async function ryansDay(world) {
  const plan = await run(world, 'propose_occurrence', {
    title: 'Dinner at Lucia’s', start_at: at(0, 19).toISOString(), duration_minutes: 120, person_ids: [RYAN]
  });
  const promise = await run(world, 'create_commitment', {
    mutation_id: 'seed-promise', person_ref: 'Ryan Patel', text: 'send him the photos', kind: 'promise',
    due_at: at(0, 17).toISOString(), owed_to_ref: 'Ryan Patel'
  });
  await run(world, 'record_interaction', {
    mutation_id: 'seed-coffee', person_refs: ['Ryan Patel'], channel: 'in_person', title: 'Coffee with Ryan', occurred_at: at(-6, 9).toISOString()
  });
  return {
    occurrenceId: plan?.value?.value?.occurrenceId,
    commitmentId: promise?.value?.written?.intentions?.[0]
  };
}

const situationOf = body => (body.input || [])
  .filter(item => item.role === 'system' || item.role === 'developer')
  .map(item => (typeof item.content === 'string' ? item.content : JSON.stringify(item.content)))
  .join('\n');

test('Story E: a question asked from a Tending card reaches the model with that card’s person and plan, and retrieval answers it', async () => {
  let asked = null;
  const provider = scriptedProvider([
    body => {
      const situation = situationOf(body);
      const person = (situation.match(/Ryan Patel is person id (\w+)/) || [])[1] || 'nobody';
      return { toolCalls: [{ name: 'get_person_context', arguments: { person_id: person } }] };
    },
    body => { asked = body; return { text: 'answered' }; }
  ]);
  const world = createWorld({ provider });
  const { occurrenceId, commitmentId } = await ryansDay(world);
  assert.ok(occurrenceId && commitmentId, 'the day was seeded through the tool boundary');

  const focus = world.evaluate(`hearthSetConversationFocus(${JSON.stringify({
    kind: 'commitment', headline: 'You told Ryan you’d send him the photos', reason: 'Due today',
    personIds: [RYAN], commitmentId, occurrenceId: null, attentionId: `commitment:${commitmentId}`
  })})`);
  assert.equal(focus.commitmentId, commitmentId);

  const result = await world.intelligence.send('Why are you showing me this?');
  const situation = situationOf(provider.requests[0]);
  assert.match(situation, /The user is asking about this from Tending: "You told Ryan you’d send him the photos" \(shown because: Due today\)/);
  assert.match(situation, /Ryan Patel is person id 3/);
  assert.ok(situation.includes(`commitment id ${commitmentId}`));

  const retrieval = (result.actions || []).find(action => action.tool === 'get_person_context');
  assert.equal(retrieval?.status, 'executed', 'the id the card handed over is one the tool accepts');
  const returned = JSON.stringify(asked.input);
  assert.ok(returned.includes('send him the photos'), 'what is owed him came back from the store');
  assert.ok(returned.includes('Dinner at Lucia’s'), 'and so did tonight’s plan');
  assert.ok(returned.includes('Coffee with Ryan'), 'and when they last actually saw each other');
});

test('a plan card hands over the plan itself, so "help me plan something with him" starts from the real evening', async () => {
  const provider = scriptedProvider([{ text: 'ok' }]);
  const world = createWorld({ provider });
  const { occurrenceId } = await ryansDay(world);
  assert.ok(occurrenceId);
  world.evaluate(`hearthSetConversationFocus(${JSON.stringify({
    kind: 'plan', headline: 'Dinner at Lucia’s with Ryan Patel', reason: 'Happening today', personIds: [RYAN], planId: 'plan-1', occurrenceId
  })})`);
  await world.intelligence.send('Help me plan something with him');
  const situation = situationOf(provider.requests[0]);
  assert.ok(situation.includes(`plan occurrence id ${occurrenceId}`));
  assert.match(situation, /Ryan Patel is person id 3/);
  const screen = JSON.parse(world.evaluate('JSON.stringify(HearthAgentKernelInstance.context.getSnapshot())'));
  assert.deepEqual(screen.providers?.screen?.selected?.personIds ?? screen.screen?.selected?.personIds ?? screen.selected?.personIds, [RYAN],
    'the person is selected for the realtime session too, which reads the same context');
});

test('going somewhere else is no longer asking about the card', async () => {
  const provider = scriptedProvider([{ text: 'one' }, { text: 'two' }]);
  const world = createWorld({ provider });
  world.evaluate(`hearthSetConversationFocus({ kind: 'commitment', headline: 'You told Ryan you’d call', reason: 'Due today', personIds: ['3'] })`);
  await world.intelligence.send('What is this?');
  assert.match(situationOf(provider.requests[0]), /asking about this from Tending/);
  world.evaluate(`go('circle')`);
  await world.intelligence.send('Anything else?');
  assert.doesNotMatch(situationOf(provider.requests[1]), /asking about this from Tending/);
  assert.equal(world.evaluate('hearthConversationFocus()'), null);
});

test('a focus names only what it was given, and nothing about a person is composed into it', () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const focus = world.evaluate(`hearthSetConversationFocus({ headline: 'x'.repeat(5000), personIds: ['3', '3', '4', '5', '1', '2'], secret: 'dropped' })`);
  assert.equal(focus.headline.length, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(focus.personIds)), ['3', '4', '5', '1']);
  assert.equal('secret' in focus, false);
  assert.equal(world.evaluate('hearthSetConversationFocus(null)'), null);
});

test('asking from a card does not widen what may be done: a calendar write is still held for the person to answer', async () => {
  const storage = new Map([
    ['hearth_calendar_context', 'off'],
    ['fireside_people', JSON.stringify(SEED_PEOPLE())],
    ['fireside_plans', '[]'],
    ['fireside_commitments', '[]'],
    ['hearth_calendar_device_verified_v1', 'device-verified']
  ]);
  let occurrence = null;
  const provider = scriptedProvider([
    () => ({ toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: occurrence } }] }),
    { text: 'Waiting for you.' }
  ]);
  const world = createWorld({ provider, storage });
  ({ occurrenceId: occurrence } = await ryansDay(world));
  assert.ok(occurrence);
  world.evaluate(`hearthSetConversationFocus(${JSON.stringify({ kind: 'plan', headline: 'Dinner at Lucia’s with Ryan Patel', reason: 'Happening today', personIds: [RYAN], occurrenceId: occurrence })})`);
  const result = await world.intelligence.send('Put it on my calendar');
  const commit = (result.actions || []).find(action => action.tool === 'commit_occurrence');
  assert.equal(commit?.status, 'pending_confirmation');
  assert.equal(world.intelligence.getPendingActions().length, 1, 'and it waits for a person in Hearth to answer');
  const link = JSON.parse(world.evaluate(`JSON.stringify(HearthCalendarStack.links.forOccurrence(${JSON.stringify(occurrence)}) || null)`));
  assert.equal(link?.externalEventIdentifier ?? null, null, 'nothing reached a calendar');
});
