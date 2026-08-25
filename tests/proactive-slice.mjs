/* The whole arc, in one file: a sentence becomes a fact, time passes, and Hearth notices.

   Every other test in this repository grades one layer. This one deliberately grades the seam,
   because the seam is the new thing. The conversational harness already worked and the noticing
   projection is unit-tested next door; what had never been true before is that something the
   user mentioned once, in passing, could come back on its own — through canonical state, with
   no second prompting, and without anyone having built a reminder.

   The clock is the instrument. Each stage below moves it and re-runs noticing over the *same*
   untouched canonical record, which is what makes the point: nothing is scheduled, nothing is
   queued, nothing was written when the fact was learned. Relevance is computed from the fact
   and the date, every time it is asked for. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const { ATTENTION, OPPORTUNITY_KIND } = require('../js/domain/opportunity.js');

/* Ryan Patel is seed person 3 and is unambiguous, so resolution is not what this file is
   testing. The date is the one the model resolved from "next month" — Hearth stores the
   structured date, never the phrase, which is why noticing can be deterministic later. */
const MOVING_ON = '2026-09-25';
const day = (year, month, date, hour = 10) => new Date(year, month - 1, date, hour).getTime();

const JOSH_IS_MOVING = [
  { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Josh' } }] },
  {
    toolCalls: [{
      name: 'remember_life_context',
      arguments: {
        mutation_id: 'moment-josh-seattle',
        notes: [{ person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle', occurred_on: MOVING_ON, confidence: 'stated' }]
      }
    }]
  },
  { text: 'Kept — Ryan is moving to Seattle on the 25th.' }
];

/* Says the sentence through the real harness and returns the world it landed in. Nothing here
   reaches into a store directly: if the agent stops writing this correctly, this file fails,
   which is the coupling worth having. */
async function afterTheConversation() {
  const world = createWorld({ provider: scriptedProvider(JOSH_IS_MOVING) });
  const result = await world.intelligence.send('Josh is moving to Seattle next month.');
  return { world, result };
}

test('the sentence lands as one dated canonical fact, and nothing else', async () => {
  const { world, result } = await afterTheConversation();

  assert.equal(result.ok, true);
  assert.ok(result.actions.every(action => action.status === 'executed'), 'both tool calls landed');

  const notes = world.factsFor('3');
  assert.equal(notes.length, 1, 'one fact, not a reminder and a fact');
  assert.equal(notes[0].kind, 'life_event');
  assert.equal(notes[0].occurredOn, MOVING_ON, 'the structured date, resolved from "next month"');
  assert.equal(notes[0].confidence, 'stated');

  // Nothing was scheduled, promised, or planned on the user's behalf.
  assert.deepEqual(world.commitmentsFor('3'), [], 'no commitment was invented');
  assert.deepEqual(world.state().occurrences, [], 'no plan was invented');
});

test('the same untouched fact is silent, then timely, then gone — as the clock moves', async () => {
  const { world } = await afterTheConversation();
  const canonical = JSON.stringify(world.state().notes);

  /* Four weeks out. Hearth knows; Hearth says nothing. This is the stage that separates a
     noticing layer from a reminder: the fact is already there and is deliberately not shown. */
  const early = world.noticing({ now: () => day(2026, 8, 28) }).notice();
  assert.equal(early.length, 1, 'noticed');
  assert.equal(early[0].kind, OPPORTUNITY_KIND.APPROACHING_LIFE_EVENT);
  assert.equal(world.noticing({ now: () => day(2026, 8, 28) }).evaluate(early[0]), ATTENTION.BACKGROUND);
  assert.equal(world.noticing({ now: () => day(2026, 8, 28) }).surfaced().length, 0, 'and nothing surfaced');

  // Ten days out. Now it is worth seeing, without the user having said anything since.
  const near = world.noticing({ now: () => day(2026, 9, 15) });
  const surfaced = near.surfaced();
  assert.equal(surfaced.length, 1, 'the fact came back on its own');
  assert.equal(near.evaluate(surfaced[0]), ATTENTION.TENDING);
  assert.equal(surfaced[0].text, 'Moving to Seattle', 'in the user’s own words');
  assert.equal(surfaced[0].subject.name, 'Ryan Patel');

  // The day after. It stops, on its own, with nothing to clean up.
  const past = world.noticing({ now: () => day(2026, 9, 26) });
  assert.equal(past.notice().length, 0, 'expired');
  assert.equal(past.surfaced().length, 0);

  assert.equal(JSON.stringify(world.state().notes), canonical, 'and the record was never touched');
});

test('the opportunity names the exact record it came from', async () => {
  const { world } = await afterTheConversation();
  const [candidate] = world.noticing({ now: () => day(2026, 9, 15) }).surfaced();
  const [note] = world.factsFor('3');

  assert.equal(candidate.evidence.length, 1);
  assert.equal(candidate.evidence[0].type, 'life_context');
  assert.equal(candidate.evidence[0].id, note.id);
  assert.equal(candidate.evidence[0].sourceType, 'conversation', 'traced back to the turn that learned it');
  assert.equal(candidate.evidence[0].mutationId, 'moment-josh-seattle', 'and to the moment, so it is undoable as one');
  assert.deepEqual([...candidate.personIds], ['3']);
});

test('noticing again is the same opportunity, not another one', async () => {
  const { world } = await afterTheConversation();
  const monday = world.noticing({ now: () => day(2026, 9, 15) }).surfaced();
  const tuesday = world.noticing({ now: () => day(2026, 9, 16) }).surfaced();
  const wednesday = world.noticing({ now: () => day(2026, 9, 17) }).surfaced();

  assert.equal(monday.length, 1);
  assert.equal(new Set([monday[0].id, tuesday[0].id, wednesday[0].id]).size, 1, 'one opportunity, seen three times');
});

test('making a plan with him quietly ends it', async () => {
  const { world } = await afterTheConversation();
  const [person] = world.roster().filter(entry => String(entry.id) === '3');
  assert.ok(person);

  world.evaluate(`HearthCalendarStack.occurrences.create({
    title: 'Dinner before he goes',
    startDate: ${day(2026, 9, 20, 19)},
    participantIds: ['3'],
    lifecycleStatus: 'confirmed'
  })`);

  const near = world.noticing({ now: () => day(2026, 9, 15) });
  const [candidate] = near.notice();
  assert.ok(candidate.resolvedBy, 'noticing can say why it went quiet');
  assert.equal(candidate.resolvedBy.type, 'occurrence');
  assert.equal(near.evaluate(candidate), ATTENTION.DISCARD);
  assert.equal(near.surfaced().length, 0, 'Hearth does not say it twice');
});

test('correcting the fact through conversation moves the opportunity with it', async () => {
  /* The user says "actually he leaves the 10th". The correction supersedes the old claim, and
     the opportunity has to follow the truth rather than the record it first attached to. */
  const world = createWorld({
    provider: scriptedProvider([
      ...JOSH_IS_MOVING,
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      {
        toolCalls: [{
          name: 'correct_life_context',
          arguments: {
            mutation_id: 'moment-josh-correction',
            supersedes_about: 'Ryan',
            supersedes_query: 'Moving to Seattle',
            replacement: { person_ref: 'Ryan', kind: 'life_event', text: 'Leaving for Seattle on the 10th', occurred_on: '2026-09-10' }
          }
        }]
      },
      { text: 'Updated — the 10th.' }
    ])
  });

  await world.intelligence.send('Josh is moving to Seattle next month.');
  const before = world.noticing({ now: () => day(2026, 9, 15) }).notice()[0];
  assert.equal(before.date, MOVING_ON);

  await world.intelligence.send('Actually he leaves on the 10th.');

  const after = world.noticing({ now: () => day(2026, 9, 5) }).notice();
  assert.equal(after.length, 1, 'still one opportunity, not one per version of the fact');
  assert.equal(after[0].date, '2026-09-10', 'and it follows the corrected date');
  assert.notEqual(after[0].id, before.id, 'because it rests on different evidence');

  // And on the original date, the superseded claim does not come back to life.
  assert.equal(world.noticing({ now: () => day(2026, 9, 24) }).notice().length, 0);
});

/* The defect the first proactive slice found. Fixed 2026-08-25: `record()` now accepts the ids
   a write is deliberately replacing, so a correction's target cannot be the reason its own
   replacement is refused. Kept here as a regression through the real agent, because the unit
   coverage in `tests/correction-integrity.mjs` cannot see the tool schema the model actually
   fills in — and it was that path, not the store, where the fact used to disappear. */
test('a date-only correction moves the opportunity instead of erasing the fact', async () => {
  const world = createWorld({
    provider: scriptedProvider([
      ...JOSH_IS_MOVING,
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      {
        toolCalls: [{
          name: 'correct_life_context',
          arguments: {
            mutation_id: 'moment-josh-correction',
            supersedes_about: 'Ryan',
            supersedes_query: 'Moving to Seattle',
            // Same sentence, new date — the shape that used to lose the fact entirely.
            replacement: { person_ref: 'Ryan', kind: 'life_event', text: 'Moving to Seattle', occurred_on: '2026-09-10' }
          }
        }]
      },
      { text: 'Updated — the 10th.' }
    ])
  });

  await world.intelligence.send('Josh is moving to Seattle next month.');
  await world.intelligence.send('Actually he leaves on the 10th.');

  const current = world.factsFor('3');
  assert.equal(current.length, 1, 'the fact survives a correction to its date');
  assert.equal(current[0].occurredOn, '2026-09-10');
  assert.equal(current[0].text, 'Moving to Seattle');

  const noticed = world.noticing({ now: () => day(2026, 9, 5) }).notice();
  assert.equal(noticed.length, 1, 'one opportunity, not one per version of the fact');
  assert.equal(noticed[0].date, '2026-09-10', 'and it follows the corrected date');

  // The superseded date does not come back on its own.
  assert.equal(world.noticing({ now: () => day(2026, 9, 24) }).notice().length, 0);
});

test('nothing about this can become a notification', async () => {
  const { world } = await afterTheConversation();
  const near = world.noticing({ now: () => day(2026, 9, 15) });
  const [candidate] = near.surfaced();
  assert.ok(candidate, 'there is something to surface');

  /* Structural, in two places. The attention vocabulary has no delivery channel in it, and the
     projection is not reachable from the notification queue — `buildGentleNotificationQueue`
     lives in js/app.js and reads plans, the Gathering, and the user's own kept intentions. It
     has never heard of an opportunity, and this asserts that it still has not. */
  assert.deepEqual(Object.values(ATTENTION).sort(), ['background', 'discard', 'tending']);
  const appSource = require('node:fs').readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const queue = appSource.slice(appSource.indexOf('buildGentleNotificationQueue'));
  const queueBody = queue.slice(0, queue.indexOf('scheduleGentleNotifications'));
  for (const term of ['opportunity', 'Opportunity', 'HearthOpportunity']) {
    assert.equal(queueBody.includes(term), false, `the notification queue does not read ${term}`);
  }
});

test('noticing is a read, all the way down', async () => {
  const { world } = await afterTheConversation();
  const before = JSON.stringify(world.state());

  const near = world.noticing({ now: () => day(2026, 9, 15) });
  near.notice();
  near.surfaced();
  near.describe();

  assert.equal(JSON.stringify(world.state()), before, 'people, plans, commitments and notes all untouched');
});
