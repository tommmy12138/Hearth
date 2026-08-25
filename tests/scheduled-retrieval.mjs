/* "What have I got on this week?" — the plainest question, and the last one Hearth could not answer.

   Every other route into a plan wanted an identifier first. `get_occurrence` takes an occurrence
   id, `get_plan` takes a plan id, `get_person_context` takes a person. Each is the right shape
   for the question it answers and all three are useless to someone asking about a period, because
   naming the thing is exactly what they cannot do. Hearth held the dinner, dated, canonical, and
   there was no way in.

   Two properties are load-bearing and everything below tests one or the other.

   **The window is the model's; what is current is not.** The model decides what "this week"
   means — it is told today's date and the local time every turn. The store decides what is
   cancelled, what has already happened and what is still standing. Letting a sentence choose the
   second would make every state rule advisory.

   **Ranging over Occurrences is what makes one dinner one row.** `plan-bridge.js` makes the
   Occurrence canonical for the activity itself, and a `PLANS` row is a workflow attached to one.
   Range over the canonical record and duplication is impossible by construction rather than
   filtered out afterwards — which is the difference between a guarantee and a habit. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, toolsUsed } from './support/hearth-world.mjs';

const TOOL = 'get_scheduled_occurrences';
const HOUR = 3600000;
const DAY = 86400000;

const iso = ms => new Date(ms).toISOString();
const at = (days, hour = 19) => {
  const when = new Date();
  when.setDate(when.getDate() + days);
  when.setHours(hour, 0, 0, 0);
  return when.getTime();
};

/* Creates the canonical occurrence and, where a plan is asked for, the `PLANS` row that Tending
   would own — joined the way the bridge joins them, so the dedupe test is exercising the real
   relationship rather than a convenient one. */
function schedule(world, { title, startsAt, people = ['1'], state = 'confirmed', withPlan = false, occurred = false }) {
  return world.evaluate(`(() => {
    const made = HearthCalendarStack.occurrences.create({
      title: ${JSON.stringify(title)}, startDate: ${startsAt},
      participantIds: ${JSON.stringify(people)}, lifecycleStatus: ${JSON.stringify(state)}
    });
    ${occurred ? `HearthCalendarStack.occurrences.update(made.occurrence.id, { occurredAt: ${startsAt}, lifecycleStatus: 'completed' });` : ''}
    ${withPlan ? `PLANS.push({ id: 'plan-' + made.occurrence.id, personId: ${JSON.stringify(people[0])}, personIds: ${JSON.stringify(people)},
        activity: ${JSON.stringify(title)}, what: ${JSON.stringify(title)}, when: 'soon', whenTimestamp: ${startsAt},
        occurrenceId: made.occurrence.id, planned: 1, done: false, state: ${JSON.stringify(state)} });
      savePlans();
      HearthCalendarStack.occurrences.update(made.occurrence.id, { legacyPlanId: 'plan-' + made.occurrence.id });` : ''}
    return made.occurrence.id;
  })()`);
}

/* One turn through the real runtime, asking for a window. */
async function askFor(question, { startAt, endAt, limit }, seed) {
  const args = { start_at: iso(startAt), end_at: iso(endAt), ...(limit ? { limit } : {}) };
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: TOOL, arguments: args }] },
      { text: 'Here is your week.' }
    ])
  });
  if (seed) seed(world);
  const before = JSON.stringify(world.state());
  const started = Date.now();
  const result = await world.intelligence.send(question);
  const action = result.actions.find(item => item.tool === TOOL);
  return { world, result, action, value: action?.value || null, before, elapsed: Date.now() - started };
}

/* The fixture the brief asks for: two things this week, one next month, one already done. */
function thisWeek(world) {
  schedule(world, { title: 'Dinner with Jamie', startsAt: at(2), people: ['1'], withPlan: true });
  schedule(world, { title: 'Study session', startsAt: at(4, 10), people: ['3'] });
  schedule(world, { title: 'Hiking', startsAt: at(35), people: ['4'] });
  schedule(world, { title: 'Old dinner', startsAt: at(-20), people: ['1'], occurred: true });
}

/* ── Test 1 — week discovery ─────────────────────────────────────────────────────── */

test('the week is discoverable without naming a person or an id', async () => {
  const { result, value } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, thisWeek);

  assert.deepEqual([...toolsUsed(result)], [TOOL], 'one read, no identifier known in advance');
  assert.equal(value.found, 2);
  assert.deepEqual([...value.occurrences].map(item => item.title), ['Dinner with Jamie', 'Study session']);
  assert.equal(value.occurrences[0].people[0].name, 'Jamie Rivera', 'and who it is with');
  assert.ok(value.occurrences[0].startsAt < value.occurrences[1].startsAt, 'chronological');
});

test('what is outside the window, cancelled, or already done stays out', async () => {
  const { value } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, world => {
      thisWeek(world);
      schedule(world, { title: 'Cancelled coffee', startsAt: at(3), people: ['1'], state: 'cancelled' });
    });

  const encoded = JSON.stringify(value);
  assert.equal(encoded.includes('Hiking'), false, 'next month is not this week');
  assert.equal(encoded.includes('Old dinner'), false, 'what already happened is history, not schedule');
  assert.equal(encoded.includes('Cancelled coffee'), false, 'letting a plan go means letting it go');
  assert.equal(value.found, 2);
});

/* ── Test 2 — today ──────────────────────────────────────────────────────────────── */

test('today is the same read with a narrower window', async () => {
  const { result, value } = await askFor("What's going on today?",
    { startAt: at(0, 0), endAt: at(0, 23) }, world => {
      schedule(world, { title: 'Lunch with Ryan', startsAt: at(0, 12), people: ['3'] });
      schedule(world, { title: 'Dinner with Jamie', startsAt: at(1), people: ['1'] });
    });

  assert.deepEqual([...toolsUsed(result)], [TOOL], 'no phrase-specific path');
  assert.equal(value.found, 1);
  assert.equal(value.occurrences[0].title, 'Lunch with Ryan');
});

/* ── Test 3 — next three days ────────────────────────────────────────────────────── */

test('an arbitrary period works the same way', async () => {
  const { value } = await askFor('What do I have over the next three days?',
    { startAt: Date.now(), endAt: at(3, 23) }, world => {
      schedule(world, { title: 'Tomorrow', startsAt: at(1), people: ['1'] });
      schedule(world, { title: 'Day after', startsAt: at(2), people: ['3'] });
      schedule(world, { title: 'Next week', startsAt: at(9), people: ['4'] });
    });

  assert.equal(value.found, 2);
  assert.deepEqual([...value.occurrences].map(item => item.title), ['Tomorrow', 'Day after']);
});

/* ── Test 4 — empty ──────────────────────────────────────────────────────────────── */

test('an empty period is answered as empty, not filled from nearby', async () => {
  const { value } = await askFor('Anything on this weekend?',
    { startAt: at(5, 0), endAt: at(6, 23) }, world => {
      schedule(world, { title: 'Before the window', startsAt: at(4), people: ['1'] });
      schedule(world, { title: 'After the window', startsAt: at(8), people: ['1'] });
    });

  assert.equal(value.found, 0);
  assert.equal(value.occurrences.length, 0);
  assert.ok(value.window.startAt, 'and it says which period it looked at');
  assert.equal(JSON.stringify(value).includes('window'), true);
});

/* ── Test 5 — range isolation ────────────────────────────────────────────────────── */

test('before, inside, after — only inside comes back', async () => {
  const start = at(3, 0);
  const end = at(3, 23);
  const { value } = await askFor('What about Thursday?', { startAt: start, endAt: end }, world => {
    schedule(world, { title: 'One minute before', startsAt: start - 60000, people: ['1'] });
    schedule(world, { title: 'Exactly at the start', startsAt: start, people: ['1'] });
    schedule(world, { title: 'In the middle', startsAt: start + 6 * HOUR, people: ['1'] });
    schedule(world, { title: 'Exactly at the end', startsAt: end, people: ['1'] });
    schedule(world, { title: 'One minute after', startsAt: end + 60000, people: ['1'] });
  });

  assert.deepEqual([...value.occurrences].map(item => item.title),
    ['Exactly at the start', 'In the middle', 'Exactly at the end'], 'the window is inclusive at both ends');
  assert.equal(JSON.stringify(value).includes('before'), false);
  assert.equal(JSON.stringify(value).includes('after'), false);
});

test('a plan with no time is not something you have on at an hour', async () => {
  /* An intention without a time is real and reachable through the person it belongs to. It has
     no `startDate`, so it cannot be placed in anyone's week. */
  const { value } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, world => {
      world.evaluate(`HearthCalendarStack.occurrences.create({ title: 'Someday, coffee', participantIds: ['1'], lifecycleStatus: 'draft' })`);
      schedule(world, { title: 'Dinner with Jamie', startsAt: at(2), people: ['1'] });
    });
  assert.equal(value.found, 1);
  assert.equal(value.occurrences[0].title, 'Dinner with Jamie');
});

/* ── Test 6 — the dedupe that must hold ──────────────────────────────────────────── */

test('one dinner is one row, however Hearth happens to store it', async () => {
  /* The failure this guards is specific and has happened before in this repository: a plan and
     its occurrence describing the same evening, returned as two. */
  const { world, value } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, world => {
      schedule(world, { title: 'Dinner with Jamie', startsAt: at(2), people: ['1'], withPlan: true });
    });

  const state = world.state();
  assert.equal(state.plans.length, 1, 'a PLANS row exists');
  assert.equal(state.occurrences.length, 1, 'joined to one occurrence');

  assert.equal(value.found, 1, 'and the user is having dinner once');
  assert.equal(value.occurrences[0].planId, state.plans[0].id, 'with the plan named, so it can be worked on');
  assert.equal(value.occurrences[0].id, state.occurrences[0].id, 'and the canonical id, so a change reaches the right record');
});

/* ── Test 7 — bounds ─────────────────────────────────────────────────────────────── */

test('the period and the result count are both bounded', async () => {
  const wide = await askFor('What do I have this year?', { startAt: at(0, 0), endAt: at(200, 0) }, thisWeek);
  assert.equal(wide.action.status, 'failed', 'a year is not a schedule question');
  assert.match(wide.action.error, /two months/);

  const backwards = await askFor('Anything?', { startAt: at(7, 0), endAt: at(0, 0) }, thisWeek);
  assert.equal(backwards.action.status, 'failed');

  const many = await askFor('What is on?', { startAt: at(0, 0), endAt: at(30, 23), limit: 2 }, world => {
    for (let index = 0; index < 8; index += 1) schedule(world, { title: `Thing ${index}`, startsAt: at(index + 1), people: ['1'] });
  });
  assert.equal(many.value.found, 2, 'the limit is honoured');

  const tooMany = await askFor('What is on?', { startAt: at(0, 0), endAt: at(7, 23), limit: 500 }, thisWeek);
  assert.equal(tooMany.action.status, 'refused', 'the ceiling belongs to the schema');
  assert.equal(tooMany.action.kernelStatus, 'invalid_arguments');
});

test('an unexpected argument is refused by the kernel, not interpreted', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      { toolCalls: [{ name: TOOL, arguments: { start_at: iso(at(0, 0)), end_at: iso(at(7, 23)), now: iso(at(400)) } }] },
      { text: '…' }
    ])
  });
  thisWeek(world);
  const result = await world.intelligence.send('What do I have going on this week?');
  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.actions[0].kernelStatus, 'invalid_arguments', 'there is no clock to supply');
});

/* ── Test 8 — read only ──────────────────────────────────────────────────────────── */

test('discovering a week changes nothing about it', async () => {
  const { world, before, result } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, thisWeek);

  assert.equal(JSON.stringify(world.state()), before,
    'people, plans, occurrences, notes, commitments and links all untouched');
  assert.ok(result.actions.every(action => action.externalWritten === false), 'and no calendar was written');
});

/* ── Test 9 — through the real harness, and nothing raw ──────────────────────────── */

test('it is a read, offered everywhere, and reaches the store only through the kernel', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  assert.ok(world.intelligence.getAvailableToolNames().includes(TOOL));

  const descriptor = JSON.parse(world.evaluate(`JSON.stringify(HearthAgent.getTools().find(t => t.name === '${TOOL}'))`));
  assert.equal(descriptor.policy, 'read');
  assert.deepEqual([...descriptor.inputSchema.required], ['start_at', 'end_at']);
  assert.deepEqual(Object.keys(descriptor.inputSchema.properties).sort(), ['end_at', 'limit', 'start_at']);
  assert.equal(descriptor.inputSchema.additionalProperties, false);
});

test('the model gets the activity and none of the plumbing', async () => {
  const { value } = await askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, world => {
      schedule(world, { title: 'Dinner with Jamie', startsAt: at(2), people: ['1'], withPlan: true });
    });

  assert.deepEqual(Object.keys(value.occurrences[0]).sort(),
    ['allDay', 'endsAt', 'id', 'location', 'people', 'planId', 'startsAt', 'state', 'title']);
  const encoded = JSON.stringify(value);
  for (const internal of ['schemaVersion', 'provenance', 'mutationId', 'outreachStatus', 'confirmationStatus', 'preparationNotes', 'hearth_occurrences']) {
    assert.equal(encoded.includes(internal), false, `${internal} is not model context`);
  }
});

test('archiving someone does not remove them from an evening that exists', () => {
  /* Deliberately not a filter. Letting a relationship go in My Folks is a decision about who
     Hearth helps with, not a claim about who is coming to dinner — and a guest list that
     silently lost a name would be Hearth editing the user's plans. `get_person_context` follows
     the same rule. What does drop out is an id with nobody behind it, which has no name to give. */
  return askFor('What do I have going on this week?',
    { startAt: at(0, 0), endAt: at(7, 23) }, world => {
      schedule(world, { title: 'Dinner', startsAt: at(2), people: ['1', '4', '999'] });
      world.evaluate(`PEOPLE.find(p => String(p.id) === '4').archived = true; save();`);
    }).then(({ value }) => {
      assert.deepEqual([...value.occurrences[0].people].map(person => person.name),
        ['Jamie Rivera', 'Kelly Moore'], 'both real people, archived or not');
      assert.equal(value.occurrences[0].people.length, 2, 'and the unknown id has no name to give');
    });
});

/* ── Test 10 — the broader question, composed from existing reads ────────────────── */

test('a week question composes the three existing reads in one model round', async () => {
  /* Three semantically distinct domains, asked for together. What matters architecturally is
     the round count, not the tool count: the expensive boundary is model → tools → model, and
     one round means Hearth answered a broad question without a conversation with itself. */
  const world = createWorld({
    provider: scriptedProvider([
      {
        toolCalls: [
          { name: TOOL, arguments: { start_at: iso(at(0, 0)), end_at: iso(at(7, 23)) } },
          { name: 'get_open_commitments', arguments: {} },
          { name: 'get_current_opportunities', arguments: {} }
        ]
      },
      { text: 'Here is the shape of your week.' }
    ])
  });
  thisWeek(world);
  world.evaluate(`COMMITMENTS.push({ id: 'c1', personId: 3, personName: 'Ryan Patel', text: 'send him the photos',
    kind: 'promise', status: 'open', dueAt: ${at(3)}, made: ${Date.now()} });
    localStorage.setItem('fireside_commitments', JSON.stringify(COMMITMENTS));`);
  const soon = new Date(); soon.setDate(soon.getDate() + 6);
  world.evaluate(`HearthLifeContext.record(${JSON.stringify({
    kind: 'life_event', personIds: ['3'], text: 'Moving to Seattle', confidence: 'stated',
    provenance: { sourceType: 'conversation' }
  })}, )`);
  world.evaluate(`(() => { const notes = HearthLifeContext.current(); return notes.length; })()`);

  const before = JSON.stringify(world.state());
  const result = await world.intelligence.send('What should I focus on this week?');

  assert.equal(result.turn.roundTrips, 2, 'one round of tools, then the answer');
  assert.equal(result.turn.toolCalls, 3);
  assert.deepEqual([...toolsUsed(result)].sort(), ['get_current_opportunities', 'get_open_commitments', TOOL].sort());

  const scheduled = result.actions.find(item => item.tool === TOOL).value;
  const owed = result.actions.find(item => item.tool === 'get_open_commitments').value;
  assert.equal(scheduled.found, 2, 'what they have on');
  assert.equal(owed.commitments.length, 1, 'what they owe');
  assert.ok(result.actions.every(action => action.status === 'executed'));
  assert.equal(JSON.stringify(world.state()), before, 'and nothing changed');
});
