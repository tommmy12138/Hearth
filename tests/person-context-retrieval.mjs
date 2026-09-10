/* Asking about a person, and getting their present situation in one call.

   `get_person_context` already composed almost everything: what Hearth was told, when contact
   happened, upcoming plans, what is still owed, recent memories. What it did not carry was the
   one thing Hearth had worked out for itself — that a date among those facts has come close
   enough to matter.

   The workaround was worse than an extra round trip, and that is what these tests exist to pin
   down. `get_current_opportunities` fills its cap with whoever's date is soonest across everyone,
   so a model compensating for the missing field could ask about Josh and be handed three other
   people. The person actually being asked about fell out of the answer. Narrowing to the person
   before capping is the whole fix.

   Most of what follows is about what must *not* appear: the other people's lives, a claim the
   user corrected, a promise already kept, a candidate Hearth is deliberately holding quietly.
   Composed retrieval is judged by its exclusions — a read that returns everything it can reach
   is not context, it is a dump. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, toolsUsed } from './support/hearth-world.mjs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const { ATTENTION } = require('../js/domain/opportunity.js');

/* Ryan Patel is seed person 3 and unambiguous. Jamie Rivera (1) and Kelly Moore (4) are the
   isolation controls — each given current context of their own that must never appear. */
const RYAN = '3';

function dateIn(days) {
  const at = new Date();
  at.setDate(at.getDate() + days);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}

const record = (world, note) => world.evaluate(`HearthLifeContext.record(${JSON.stringify(note)})`);
const note = (personId, text, extra = {}) => ({
  kind: 'fact', personIds: [personId], text, confidence: 'stated',
  provenance: { sourceType: 'conversation' }, ...extra
});

/* Ryan across every domain the read touches, with one of each thing that must be filtered out:
   a corrected claim, a kept promise, and — on the controls — a candidate too far off to raise. */
function seedRyan(world, { dinnerTonight = false } = {}) {
  record(world, note(RYAN, 'Moving to Seattle', { kind: 'life_event', occurredOn: dateIn(6) }));
  record(world, note(RYAN, 'Loves Korean food', { kind: 'preference' }));
  world.evaluate(`(() => { const r = HearthLifeContext.record(${JSON.stringify(note(RYAN, 'Works at Fathom'))});
    HearthLifeContext.supersede(r.note.id); return 1; })()`);
  world.evaluate(`HearthCalendarStack.occurrences.recordInteraction({
    participantIds: ['${RYAN}'], occurredAt: ${Date.now() - 3 * 86400000}, channel: 'phone', title: 'Called Ryan' })`);
  world.evaluate(`COMMITMENTS.push(
      { id:'c-open', personId:3, personName:'Ryan Patel', text:'send him the climbing photos', kind:'promise', owedToPersonId:'3', status:'open', dueAt:${Date.now() + 20 * 86400000}, made:${Date.now()} },
      { id:'c-kept', personId:3, personName:'Ryan Patel', text:'return his book', kind:'promise', status:'closed', made:${Date.now() - 9 * 86400000} });
    localStorage.setItem('fireside_commitments', JSON.stringify(COMMITMENTS));`);
  if (dinnerTonight) {
    world.evaluate(`(() => { const o = HearthCalendarStack.occurrences.create({
        title:'Dinner', startDate:${Date.now() + 6 * 3600000}, participantIds:['${RYAN}'], lifecycleStatus:'confirmed' });
      PLANS.push({ id:'plan-dinner', personId:3, personIds:['3'], activity:'Dinner', what:'Dinner', when:'tonight',
        whenTimestamp:${Date.now() + 6 * 3600000}, occurrenceId:o.occurrence.id, planned:1, done:false, state:'confirmed' });
      savePlans(); return 1; })()`);
  }
  // The controls. Kelly's surgery is far enough off to be background.
  record(world, note('1', 'Jamie bought a canoe'));
  record(world, note('4', 'Kelly took up pottery'));
  record(world, note('4', 'Kelly is having surgery', { kind: 'life_event', occurredOn: dateIn(50) }));
}

/* One turn, through the real runtime: the model resolves and then asks for person context. */
async function askAboutRyan(seed = seedRyan, options = {}) {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: RYAN } }] },
      { text: 'Here is where things stand.' }
    ])
  });
  seed(world, options);
  const before = JSON.stringify(world.state());
  const result = await world.intelligence.send("What's going on with Josh?");
  const action = result.actions.find(item => item.tool === 'get_person_context');
  return { world, result, context: action.value, action, before };
}

/* ── One call, the whole present picture ─────────────────────────────────────────── */

test('one lookup carries every domain, including what Hearth noticed by itself', async () => {
  const { result, context } = await askAboutRyan();

  assert.deepEqual([...toolsUsed(result)], ['resolve_person', 'get_person_context'], 'no third lookup needed');
  assert.equal(result.turn.roundTrips, 3);

  assert.equal(context.person.name, 'Ryan Patel');
  assert.equal(context.context.length, 2, 'what Hearth was told');
  assert.equal(context.recentInteractions.length, 1, 'when contact actually happened');
  assert.equal(context.intentions.length, 1, 'what is still owed');
  assert.equal(context.opportunities.length, 1, 'and what Hearth worked out on its own');
  assert.equal(context.opportunities[0].text, 'Moving to Seattle');
  assert.equal(context.opportunities[0].date, dateIn(6));
  assert.ok(context.opportunities[0].daysAway >= 5 && context.opportunities[0].daysAway <= 7);
});

test('the domains stay distinct, because they mean different things', async () => {
  const { context } = await askAboutRyan();
  /* "He is moving" is a thing he said. "Send him the photos" is a thing the user owes. "This is
     close enough to matter" is Hearth's judgment. Collapsing them into one list of sentences
     would lose exactly the distinctions the user relies on. */
  assert.equal(context.context.find(item => /Moving/.test(item.text)).kind, 'life_event');
  assert.equal(context.context.find(item => /Korean/.test(item.text)).kind, 'preference');
  assert.equal(context.intentions[0].kind, 'promise');
  assert.equal(context.recentInteractions[0].channel, 'phone');
  assert.ok(context.opportunities[0].noteIds.length, 'and the judgment names the claim it rests on');
});

/* ── The reliability hole the old workaround had ─────────────────────────────────── */

test('the person asked about cannot fall out of a global cap', async () => {
  /* Three people with sooner dates than Ryan. The global list, capped at three, is entirely
     other people — which is what a model compensating for a missing field used to be handed. */
  const seed = world => {
    record(world, note('1', 'Jamie is moving', { kind: 'life_event', occurredOn: dateIn(2) }));
    record(world, note('2', 'Jamie O has a recital', { kind: 'life_event', occurredOn: dateIn(3) }));
    record(world, note('4', 'Kelly is having surgery', { kind: 'life_event', occurredOn: dateIn(4) }));
    record(world, note(RYAN, 'Moving to Seattle', { kind: 'life_event', occurredOn: dateIn(18) }));
  };
  const { world, context } = await askAboutRyan(seed);

  const global = world.noticing().surfaced({ limit: 3 }).map(item => item.subject.name);
  assert.equal(global.includes('Ryan Patel'), false, 'the global list genuinely omits him');

  assert.equal(context.opportunities.length, 1, 'person context does not');
  assert.equal(context.opportunities[0].text, 'Moving to Seattle');
});

/* ── Isolation ───────────────────────────────────────────────────────────────────── */

test('nobody else’s life appears in one person’s context', async () => {
  const { context } = await askAboutRyan();
  const encoded = JSON.stringify(context);

  for (const foreign of ['canoe', 'pottery', 'surgery', 'Jamie', 'Kelly']) {
    assert.equal(encoded.includes(foreign), false, `${foreign} belongs to someone else`);
  }
  for (const item of context.context) assert.deepEqual([...item.personIds || [RYAN]], [RYAN]);
});

/* ── Current-state semantics ─────────────────────────────────────────────────────── */

test('a claim the user corrected is not returned as though it still stood', async () => {
  const { context } = await askAboutRyan();
  assert.equal(JSON.stringify(context).includes('Fathom'), false, 'superseded is not current');
});

test('a promise already kept is not returned as still owed', async () => {
  const { context } = await askAboutRyan();
  assert.equal(context.intentions.length, 1);
  assert.equal(JSON.stringify(context).includes('his book'), false);
});

test('a correction propagates all the way to the model-visible context', async () => {
  /* The date-only correction proven by the previous milestone, read back through the composed
     path this time: the corrected date appears, and the superseded one is nowhere. */
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      {
        toolCalls: [{
          name: 'correct_life_context',
          arguments: {
            mutation_id: 'fix', supersedes_about: 'Ryan', supersedes_query: 'Moving to Seattle',
            replacement: { person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle', occurred_on: dateIn(4) }
          }
        }]
      },
      { text: 'Updated.' },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: RYAN } }] },
      { text: 'Here is where things stand.' }
    ])
  });
  record(world, note(RYAN, 'Moving to Seattle', { kind: 'life_event', occurredOn: dateIn(18) }));

  await world.intelligence.send('Actually he leaves in four days.');
  const answer = await world.intelligence.send("What's going on with Josh?");
  const context = answer.actions.find(item => item.tool === 'get_person_context').value;

  assert.equal(context.context.length, 1, 'one claim, not both versions');
  assert.equal(context.context[0].occurredOn, dateIn(4));
  assert.equal(context.opportunities.length, 1);
  assert.equal(context.opportunities[0].date, dateIn(4), 'the judgment follows the correction');
  assert.equal(JSON.stringify(context).includes(dateIn(18)), false, 'the old date is gone entirely');
});

/* ── The attention boundary, through this path too ───────────────────────────────── */

test('a background opportunity exists and cannot enter person context', async () => {
  const seed = world => {
    // Far enough off that Hearth is deliberately holding it quietly.
    record(world, note(RYAN, 'Moving to Seattle', { kind: 'life_event', occurredOn: dateIn(60) }));
    record(world, note(RYAN, 'Loves Korean food', { kind: 'preference' }));
  };
  const { world, context } = await askAboutRyan(seed);

  const derived = world.noticing().notice();
  assert.equal(derived.length, 1, 'Hearth has noticed it');
  assert.equal(world.noticing().evaluate(derived[0]), ATTENTION.BACKGROUND, 'and is choosing not to raise it');

  assert.equal(context.opportunities.length, 0, 'person context is not a way around that');
  assert.equal(JSON.stringify(context.opportunities).includes('Seattle'), false);
  /* The underlying fact is still legitimately there — it is a thing he said. What is withheld is
     Hearth's judgment that it is timely, which it has decided it is not. */
  assert.ok(context.context.some(item => /Seattle/.test(item.text)), 'the claim itself is still context');
});

test('an opportunity already being acted on is not raised again', async () => {
  const { world, context } = await askAboutRyan(seedRyan, { dinnerTonight: true });
  assert.equal(context.plans.length, 1, 'the dinner is there as a plan');
  assert.equal(context.plans[0].activity, 'Dinner');
  assert.equal(context.opportunities.length, 0, 'so raising it as an opportunity would be noise');
  assert.ok(world.noticing().notice().find(item => /Seattle/.test(item.text)).resolvedBy, 'and Hearth can say why');
});

/* ── Bounded, allowlisted, read-only ─────────────────────────────────────────────── */

test('every domain is bounded, and the whole payload stays small', async () => {
  const seed = world => {
    for (let index = 0; index < 12; index += 1) {
      record(world, note(RYAN, `Something Hearth was told number ${index}`));
      world.evaluate(`HearthCalendarStack.occurrences.recordInteraction({
        participantIds: ['${RYAN}'], occurredAt: ${Date.now() - (index + 1) * 86400000}, channel: 'text', title: 'Message ${index}' })`);
    }
    for (let index = 0; index < 6; index += 1) {
      record(world, note(RYAN, `Leaving on trip ${index}`, { kind: 'life_event', occurredOn: dateIn(index + 2) }));
    }
  };
  const { context } = await askAboutRyan(seed);

  assert.ok(context.context.length <= 8, 'life context capped');
  assert.ok(context.recentInteractions.length <= 3, 'interactions capped');
  assert.ok(context.opportunities.length <= 3, 'opportunities capped');
  assert.ok(context.plans.length <= 4);
  assert.ok(context.intentions.length <= 4);
  assert.ok(context.memories.length <= 4);
  assert.ok(JSON.stringify(context).length < 6000, 'a person is context, not a history dump');
});

test('the model gets life information and none of the machinery', async () => {
  const { context } = await askAboutRyan();
  assert.deepEqual(Object.keys(context.opportunities[0]).sort(), ['date', 'daysAway', 'id', 'noteIds', 'text']);
  const encoded = JSON.stringify(context);
  for (const internal of ['fingerprint', 'mutationId', 'relevantFrom', 'relevantUntil', 'resolvedBy', 'attention', 'hearth_life_context', 'schemaVersion']) {
    assert.equal(encoded.includes(internal), false, `${internal} is developer detail`);
  }
});

test('asking about someone changes nothing about them', async () => {
  const { world, before, result } = await askAboutRyan();
  assert.equal(JSON.stringify(world.state()), before, 'people, notes, plans, commitments, occurrences all untouched');
  assert.ok(result.actions.every(action => action.status === 'executed'));
  assert.ok(result.actions.every(action => action.externalWritten === false));
});

test('it is still a read, and still needs a resolved person', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const descriptor = JSON.parse(world.evaluate("JSON.stringify(HearthAgent.getTools().find(t => t.name === 'get_person_context'))"));
  assert.equal(descriptor.policy, 'read');
  assert.deepEqual([...descriptor.inputSchema.required], ['person_id'], 'a name is never enough');
  assert.equal(descriptor.inputSchema.additionalProperties, false);
});

/* ── Situational, rather than an indiscriminate dump ─────────────────────────────── */

test('with dinner tonight, what comes back is about tonight', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: RYAN } }] },
      { text: 'Before you go…' }
    ])
  });
  seedRyan(world, { dinnerTonight: true });
  // History that is real but long past, and must not crowd out what is happening tonight.
  for (let index = 0; index < 10; index += 1) {
    world.evaluate(`HearthCalendarStack.occurrences.recordInteraction({
      participantIds: ['${RYAN}'], occurredAt: ${Date.now() - (60 + index * 30) * 86400000}, channel: 'text', title: 'Old message ${index}' })`);
  }

  const result = await world.intelligence.send('What should I know before dinner with Josh?');
  const context = result.actions.find(item => item.tool === 'get_person_context').value;

  assert.deepEqual([...toolsUsed(result)], ['resolve_person', 'get_person_context'], 'one lookup, not five');
  assert.equal(context.plans.length, 1, 'the dinner itself');
  assert.ok(context.plans[0].startsAt, 'with a time on it');
  assert.equal(context.intentions[0].text, 'send him the climbing photos', 'and what is still owed him');
  assert.ok(context.context.some(item => /Korean/.test(item.text)), 'and a preference that matters over dinner');

  // Bounded rather than exhaustive: three most recent contacts, not thirteen.
  assert.equal(context.recentInteractions.length, 3);
  assert.equal(JSON.stringify(context).match(/Old message/g)?.length ?? 0, 2, 'the deep past is cut off by the bound');
});

/* ── Person context is not a view of the plan table ──────────────────────────────── */

/* `plans` used to read `PLANS` and match `plan.personId`, which failed the same two ways the
   person page did. `PLANS` is the workflow store Tending owns; seven paths in Hearth write an
   Occurrence and one of them writes a plan row, so an evening accepted from an email was
   dated, canonical, had his id on it — and a tool named person context did not have it. And a
   group plan naming somebody else made him a participant rather than the plan's person, so he
   fell out of his own context. `js/domain/person-history.js` composes the two stores and
   deduplicates a plan against its own occurrence. */

test('an evening that never came from Tending is still in his context', async () => {
  const seed = world => {
    seedRyan(world);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Dinner at the Anchor', startDate: ${Date.now() + 4 * 86400000}, participantIds: ['${RYAN}'],
      lifecycleStatus: 'draft', provenance: { sourceType: 'external', sourceId: 'external:msg-1:key-1' } })`);
  };
  const { world, context } = await askAboutRyan(seed);

  assert.equal(world.state().plans.length, 0, 'no plan row was manufactured so a read could see it');
  const dinner = context.plans.find(plan => plan.activity === 'Dinner at the Anchor');
  assert.ok(dinner, 'and it is in his context anyway');
  assert.equal(dinner.id, null, 'with no plan id, because nothing in Tending owns it');
  assert.ok(dinner.occurrenceId, 'and the canonical id the model would need to change it');
  assert.ok(dinner.startsAt, 'dated, like any other evening on his week');
});

test('a plan he is a participant in, rather than the named person, is his too', async () => {
  const seed = world => {
    seedRyan(world);
    world.evaluate(`(() => { const o = HearthCalendarStack.occurrences.create({
        title: 'Climbing night', startDate: ${Date.now() + 2 * 86400000},
        participantIds: ['1', '${RYAN}'], lifecycleStatus: 'confirmed' });
      PLANS.push({ id: 'plan-group', personId: 1, personIds: ['1', '${RYAN}'], groupActivity: true,
        activity: 'Climbing night', what: 'Climbing night', whenTimestamp: ${Date.now() + 2 * 86400000},
        occurrenceId: o.occurrence.id, planned: 1, done: false, state: 'confirmed' });
      savePlans(); return 1; })()`);
  };
  const { context } = await askAboutRyan(seed);
  const climbing = context.plans.filter(plan => plan.activity === 'Climbing night');
  assert.equal(climbing.length, 1, 'once, not twice, and not never');
  assert.equal(climbing[0].id, 'plan-group', 'and Tending still owns it');
});

test('one evening held in both stores is returned once', async () => {
  const { context } = await askAboutRyan(seedRyan, { dinnerTonight: true });
  /* The fixture writes the occurrence and the plan that points at it — the ordinary state of
     every plan since the bridge landed. A read over both stores that did not join them would
     hand the model the same dinner twice and let it say so out loud. */
  assert.equal(context.plans.filter(plan => plan.activity === 'Dinner').length, 1);
  assert.equal(context.plans[0].id, 'plan-dinner');
  assert.ok(context.plans[0].occurrenceId);
});

test('an evening already behind him is not offered as something ahead', async () => {
  const seed = world => {
    seedRyan(world);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Last month\\u2019s supper', startDate: ${Date.now() - 30 * 86400000},
      occurredAt: ${Date.now() - 30 * 86400000}, participantIds: ['${RYAN}'], lifecycleStatus: 'completed' })`);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'A night they let go', startDate: ${Date.now() + 9 * 86400000},
      participantIds: ['${RYAN}'], lifecycleStatus: 'cancelled' })`);
  };
  const { context } = await askAboutRyan(seed);
  const encoded = JSON.stringify(context.plans);
  assert.equal(encoded.includes('supper'), false, 'what happened is `recentInteractions`, not a standing plan');
  assert.equal(encoded.includes('let go'), false, 'and a plan let go is not a plan');
});

/* ── An evening that has already gone by is not something coming up ─────────────────

   Nothing marks an ordinary plan as done when its evening passes: the occurrence keeps
   `lifecycleStatus: 'draft'` and `occurredAt: null` for as long as nobody closes it. Person
   context filtered on exactly that pair, so every plan Hearth ever held stayed in the answer
   to "what has he got coming up" — and, sorted soonest-first, an evening from last week came
   back at the top of the list, ahead of the one that has not happened yet.

   `js/domain/person-history.js` already decides the tense and its own comment names this
   failure: a dinner last Tuesday that nobody closed is past. This is a view over that
   answer, so it reads the tense rather than guessing at it again. The evening is not lost —
   it is his history, which is a different question and a different read. */

test('a plan whose evening has passed is not returned as still standing', async () => {
  const seed = world => {
    seedRyan(world);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Dinner last Tuesday', startDate: ${Date.now() - 5 * 86400000}, participantIds: ['${RYAN}'],
      lifecycleStatus: 'draft' })`);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Lunch on Saturday', startDate: ${Date.now() + 3 * 86400000}, participantIds: ['${RYAN}'],
      lifecycleStatus: 'draft' })`);
  };
  const { world, context } = await askAboutRyan(seed);

  assert.deepEqual(context.plans.map(plan => plan.activity), ['Lunch on Saturday'],
    'only what is actually ahead of him');

  /* And the evening itself is still held — it became history rather than disappearing. */
  const history = world.evaluate(`(() => {
    const compose = HearthPersonHistory.composePersonHistory;
    return compose({ personId: '${RYAN}', occurrences: HearthCalendarStack.occurrences.all(), plans: [] })
      .past.map(entry => entry.title);
  })()`);
  assert.ok(history.includes('Dinner last Tuesday'), 'last Tuesday is part of what they have shared');
});

test('a plan later today is still ahead of him', async () => {
  const seed = world => {
    seedRyan(world);
    world.evaluate(`HearthCalendarStack.occurrences.create({
      title: 'Drinks this evening', startDate: ${Date.now() + 3 * 3600000}, participantIds: ['${RYAN}'],
      lifecycleStatus: 'draft' })`);
  };
  const { context } = await askAboutRyan(seed);
  assert.ok(context.plans.some(plan => plan.activity === 'Drinks this evening'),
    'the correction must not swallow something a few hours away');
});
