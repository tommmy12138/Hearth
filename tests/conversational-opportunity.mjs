/* The agent seeing what Hearth noticed — through the real kernel, not around it.

   Tending could already show an opportunity and the conversation could not. That is a small gap
   with a large name: it meant two Hearths, one of which knew that seeing Josh before he moves
   was worth raising, and one of which did not. `get_current_opportunities` closes it by giving
   the model the *same* projection the screen reads, and the tests below are mostly about the
   word "same".

   The other half is what the model deliberately cannot reach. Attention sorts candidates into
   discard, background and tending; only tending crosses the tool boundary. Background is Hearth
   choosing to stay quiet about a date that is still far off, and a model that could read it
   could talk about it — which would make the silence a suggestion rather than a decision. So
   the important assertions here are the ones proving a background candidate exists, is
   correctly derived, and never appears in a single field the model is handed.

   Dates are computed relative to the real clock on purpose. The tool takes no `now`, so the
   only way to sit a fact inside or outside the relevance window is to place it relative to the
   time the application itself will use — which also proves that is the clock in play. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, toolsUsed } from './support/hearth-world.mjs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const { ATTENTION } = require('../js/domain/opportunity.js');

const TOOL = 'get_current_opportunities';

/* A local date-only string n days from now, in the same shape the store writes and the
   projection compares. Inside 21 days is the relevance window; beyond it is background. */
function daysFromNow(days) {
  const at = new Date();
  at.setDate(at.getDate() + days);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}

const seedNote = (world, { personId = '3', text, days, confidence = 'stated', kind = 'life_event' }) =>
  world.evaluate(`HearthLifeContext.record(${JSON.stringify({
    kind, personIds: [personId], text, occurredOn: daysFromNow(days), confidence,
    provenance: { sourceType: 'conversation', mutationId: `moment-${text.replace(/\W+/g, '-')}` }
  })})`);

/* Asks for opportunities through the whole stack: model requests the tool, kernel validates and
   applies policy, handler runs, receipt comes back, runtime tells the model what really
   happened. Returns the world and the turn so both can be asserted on. */
async function ask(seed, { toolArgs = {}, question = 'What should I do this week?' } = {}) {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: TOOL, arguments: toolArgs }] },
      { text: 'Here is what stood out.' }
    ])
  });
  if (seed) seed(world);
  const result = await world.intelligence.send(question);
  const action = (result.actions || []).find(item => item.tool === TOOL);
  return { world, result, action, value: action?.value || null };
}

/* ── The tool exists on the terms the architecture requires ──────────────────────── */

test('it is a registered read, offered to conversation wherever the user stands', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });

  assert.ok(world.intelligence.getAvailableToolNames().includes(TOOL), 'conversation may reach it');
  const descriptor = JSON.parse(world.evaluate(`JSON.stringify(HearthAgent.getTools().find(t => t.name === '${TOOL}'))`));
  assert.ok(descriptor, 'the kernel knows it');
  assert.equal(descriptor.policy, 'read', 'the kernel classifies it read-only');
  assert.equal(descriptor.inputSchema.additionalProperties, false);
  assert.deepEqual(Object.keys(descriptor.inputSchema.properties), ['limit'], 'no clock argument, and nothing else');
});

test('there is no way to ask it what deserves attention on another day', async () => {
  const { action } = await ask(world => seedNote(world, { text: 'Moving to Seattle', days: 6 }), {
    toolArgs: { now: Date.now() + 40 * 86400000 }
  });
  assert.equal(action.status, 'refused', 'the schema has no now, so the call never runs');
  assert.equal(action.kernelStatus, 'invalid_arguments');
});

/* ── What crosses the boundary, and what does not ────────────────────────────────── */

test('a fact inside its window is returned, in the user’s own words', async () => {
  const { value } = await ask(world => seedNote(world, { text: 'Moving to Seattle', days: 6 }));

  assert.equal(value.found, 1);
  const [opportunity] = value.opportunities;
  assert.equal(opportunity.name, 'Ryan Patel');
  assert.equal(opportunity.personId, '3');
  assert.equal(opportunity.text, 'Moving to Seattle', 'not a summary, and not Hearth’s reading of it');
  assert.equal(opportunity.date, daysFromNow(6));
  assert.ok(opportunity.daysAway >= 5 && opportunity.daysAway <= 7);
  assert.equal(opportunity.noteIds.length, 1, 'linked back to the canonical record');
});

test('a background opportunity is derived, and is invisible to the model', async () => {
  const { world, value } = await ask(w => seedNote(w, { text: 'Moving to Seattle', days: 45 }));

  // Hearth has noticed it. This is not "there is nothing there".
  const derived = world.noticing().notice();
  assert.equal(derived.length, 1, 'the candidate exists');
  assert.equal(world.noticing().evaluate(derived[0]), ATTENTION.BACKGROUND, 'and is deliberately being held');

  assert.equal(value.found, 0, 'and none of it reached the model');
  assert.equal(value.opportunities.length, 0);
  assert.equal(JSON.stringify(value).includes('Seattle'), false, 'not in any field, by any name');
  assert.equal(JSON.stringify(value).includes(derived[0].id), false);
});

test('a resolved opportunity is not offered as though it were open', async () => {
  const { world, value } = await ask(w => {
    seedNote(w, { text: 'Moving to Seattle', days: 6 });
    w.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Dinner before he goes', startDate: ${Date.now() + 3 * 86400000},
      participantIds: ['3'], lifecycleStatus: 'confirmed'
    })`);
  });
  assert.equal(value.found, 0, 'a plan already exists; saying it again would be noise');
  assert.ok(world.noticing().notice()[0].resolvedBy, 'and Hearth can say why it went quiet');
});

test('an expired fact is not offered', async () => {
  const { value } = await ask(world => seedNote(world, { text: 'Moving to Seattle', days: -3 }));
  assert.equal(value.found, 0);
});

test('a hedge is not offered', async () => {
  const { value } = await ask(world => seedNote(world, { text: 'Birthday might be soon', days: 6, confidence: 'uncertain' }));
  assert.equal(value.found, 0, 'uncertain never becomes a date, here or anywhere');
});

test('nobody outside the roster is offered', async () => {
  const { value } = await ask(world => {
    world.evaluate(`PEOPLE.find(p => String(p.id) === '3').archived = true; save();`);
    seedNote(world, { text: 'Moving to Seattle', days: 6 });
  });
  assert.equal(value.found, 0, 'an archived person does not return through the agent either');
});

/* ── Bounded ─────────────────────────────────────────────────────────────────────── */

test('results are bounded, by default and at the ceiling', async () => {
  const seed = world => {
    seedNote(world, { personId: '1', text: 'Moving to Seattle', days: 4 });
    seedNote(world, { personId: '2', text: 'Starting a new job', days: 5 });
    seedNote(world, { personId: '3', text: 'Having surgery', days: 6 });
    seedNote(world, { personId: '4', text: 'Leaving for Japan', days: 7 });
  };
  const byDefault = await ask(seed);
  assert.equal(byDefault.value.found, 3, 'three unless asked otherwise');

  const asked = await ask(seed, { toolArgs: { limit: 2 } });
  assert.equal(asked.value.found, 2);

  const tooMany = await ask(seed, { toolArgs: { limit: 50 } });
  assert.equal(tooMany.action.status, 'refused', 'the ceiling is the schema’s, not the model’s');
  assert.equal(tooMany.action.kernelStatus, 'invalid_arguments');
});

test('the model is given what it needs and none of the machinery', async () => {
  const { value } = await ask(world => seedNote(world, { text: 'Moving to Seattle', days: 6 }));
  const [opportunity] = value.opportunities;

  assert.deepEqual(Object.keys(opportunity).sort(),
    ['date', 'daysAway', 'name', 'noteIds', 'opportunityId', 'personId', 'text']);
  const encoded = JSON.stringify(value);
  for (const internal of ['fingerprint', 'mutationId', 'sourceType', 'relevantFrom', 'relevantUntil', 'resolvedBy', 'attention', 'hearth_life_context']) {
    assert.equal(encoded.includes(internal), false, `${internal} is developer detail, not model context`);
  }
});

/* ── One interpretation, two consumers ───────────────────────────────────────────── */

test('the agent and Tending read the same projection, not two implementations', async () => {
  const seed = world => {
    seedNote(world, { personId: '1', text: 'Moving to Seattle', days: 4 });
    seedNote(world, { personId: '3', text: 'Having surgery', days: 9 });
    seedNote(world, { personId: '4', text: 'Leaving for Japan', days: 40 });   // background
  };
  const { world, value } = await ask(seed, { toolArgs: { limit: 5 } });

  /* `world.noticing()` constructs the projection the way `js/app.js` does for Tending, over the
     same stores and the same clock. Identity of ids, in order — not merely the same count. */
  const tending = world.noticing().surfaced({ limit: 5 });
  assert.deepEqual([...value.opportunities].map(item => item.opportunityId), [...tending].map(item => item.id));
  assert.equal(value.found, 2, 'both agree the third is not ready');
  assert.equal(tending.length, 2);
});

/* ── The boundaries this must not move ───────────────────────────────────────────── */

test('asking what Hearth noticed changes nothing at all', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: TOOL, arguments: {} }] },
      { toolCalls: [{ name: TOOL, arguments: { limit: 5 } }] },
      { text: 'Nothing has changed.' }
    ])
  });
  seedNote(world, { text: 'Moving to Seattle', days: 6 });

  const before = JSON.stringify(world.state());
  const beforeNoticed = world.noticing().notice().map(item => item.id);

  const result = await world.intelligence.send('What should I do this week?');

  assert.equal(JSON.stringify(world.state()), before, 'people, plans, commitments, notes, occurrences — all untouched');
  assert.deepEqual(world.noticing().notice().map(item => item.id), beforeNoticed, 'and the projection is unmoved');
  assert.ok(result.actions.every(action => action.status === 'executed'));
  assert.ok(result.actions.every(action => action.externalWritten === false), 'nothing left the device');
});

test('reading an opportunity does not let the model act on it', async () => {
  /* The model is handed a note id. That is deliberate — the user may say "he is not moving any
     more" and correcting is the right next move. What it must not gain is authority over the
     opportunity itself: there is no tool to promote, dismiss, resolve or schedule one, and the
     surface it can reach is the same one it could reach before. */
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const offered = world.intelligence.getAvailableToolNames();
  for (const forbidden of ['promote_opportunity', 'dismiss_opportunity', 'resolve_opportunity', 'snooze_opportunity', 'notify', 'send_notification', 'schedule_notification']) {
    assert.equal(offered.includes(forbidden), false, `${forbidden} does not exist`);
  }
  assert.equal(offered.filter(name => /opportunit/i.test(name)).length, 1, 'exactly one opportunity tool, and it reads');
});

test('no policy tier was widened to make room for this', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const tiers = JSON.parse(world.evaluate('JSON.stringify(HearthAgentKernelInstance.tools.listTools().map(t => ({ name: t.name, policy: t.policy })))'));
  const mine = tiers.find(tool => tool.name === TOOL);
  assert.equal(mine.policy, 'read');

  /* The shape of the whole surface, asserted rather than eyeballed: conversation may reach
     reads and local reversible writes, and every confirmation-required tool stays withheld
     until the EventKit gate opens — with one named exception. Deleting a group is held by the
     kernel for a person to approve in Hearth, and is offered because Hearth can always carry
     out what it asks about; the EventKit gate exists for writes it might not be able to make.
     Adding a read must not have disturbed any of that, and nothing else may join the list. */
  const HELD_FOR_APPROVAL_IN_CONVERSATION = new Set(['delete_person_group']);
  const offered = new Set(world.intelligence.getAvailableToolNames());
  for (const tool of tiers) {
    if (tool.policy === 'confirmation_required') {
      assert.equal(offered.has(tool.name), HELD_FOR_APPROVAL_IN_CONVERSATION.has(tool.name),
        HELD_FOR_APPROVAL_IN_CONVERSATION.has(tool.name) ? `${tool.name} is offered, and held for approval` : `${tool.name} is still withheld`);
    }
  }
});

test('nothing about this path can reach a notification', async () => {
  const { value } = await ask(world => seedNote(world, { text: 'Moving to Seattle', days: 6 }));
  assert.equal(value.found, 1, 'there is something to surface');

  assert.deepEqual(Object.values(ATTENTION).sort(), ['background', 'discard', 'tending']);
  const bridge = require('node:fs').readFileSync(new URL('../js/integrations/hearth-agent-bridge.js', import.meta.url), 'utf8');
  const handler = bridge.slice(bridge.indexOf(`registerTool('${TOOL}'`));
  const body = handler.slice(0, handler.indexOf("registerTool('get_open_commitments'"));
  for (const term of ['Notification', 'notify', 'scheduleGentle', 'notificationQueue']) {
    assert.equal(body.includes(term), false, `the handler does not touch ${term}`);
  }
});

/* ── The whole arc, through the real harness ─────────────────────────────────────── */

test('told once, corrected later, noticed on its own, and understood when asked', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      // 1 — the user mentions it in passing.
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Josh' } }] },
      {
        toolCalls: [{
          name: 'remember_life_context',
          arguments: {
            mutation_id: 'moment-josh',
            notes: [{ person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle', occurred_on: daysFromNow(40), confidence: 'stated' }]
          }
        }]
      },
      { text: 'Kept.' },
      // 2 — and corrects the date, changing nothing else about the sentence.
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      {
        toolCalls: [{
          name: 'correct_life_context',
          arguments: {
            mutation_id: 'moment-josh-correction',
            supersedes_about: 'Ryan', supersedes_query: 'Moving to Seattle',
            replacement: { person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle', occurred_on: daysFromNow(6) }
          }
        }]
      },
      { text: 'Updated.' },
      // 3 — much later, an open question that names nobody.
      { toolCalls: [{ name: TOOL, arguments: {} }] },
      { text: 'Ryan is moving to Seattle in about a week — that might be worth a evening before he goes.' }
    ])
  });

  await world.intelligence.send('Josh is moving to Seattle next month.');
  const beforeCorrection = world.noticing().notice();
  assert.equal(world.noticing().evaluate(beforeCorrection[0]), ATTENTION.BACKGROUND, 'too far off to raise');

  await world.intelligence.send('Actually he leaves in about a week.');
  const facts = world.factsFor('3');
  assert.equal(facts.length, 1, 'the correction kept the fact');
  assert.equal(facts[0].occurredOn, daysFromNow(6));

  const stateBefore = JSON.stringify(world.state());
  const answer = await world.intelligence.send('What should I do this week?');

  assert.deepEqual([...toolsUsed(answer)], [TOOL], 'one read, chosen by the model');
  const returned = answer.actions[0].value;
  assert.equal(returned.found, 1);
  assert.equal(returned.opportunities[0].name, 'Ryan Patel');
  assert.equal(returned.opportunities[0].date, daysFromNow(6), 'the corrected date, not the one first given');
  assert.equal(returned.opportunities[0].noteIds[0], facts[0].id, 'linked to the record that survived the correction');

  assert.equal(JSON.stringify(world.state()), stateBefore, 'answering changed nothing');
  assert.equal(answer.actions[0].status, 'executed');
  assert.equal(answer.turn.groundingWarnings.length, 0);
});
