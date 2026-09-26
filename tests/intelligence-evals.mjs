/* Conversation evaluations.

   These are not unit tests, and the difference matters. A unit test asks whether a function
   behaves. These ask whether a *conversation* left the user's life correctly represented —
   which is the only question that decides whether Hearth should be allowed to talk to
   anyone.

   Every assertion below grades the Life Model and the action records, never the wording. That
   is what makes the suite provider-agnostic: the same assertions grade a scripted model and a
   real one, so pointing it at OpenAI is a configuration change rather than a rewrite. A
   fluent answer with the wrong mutation fails here, which is the entire point.

   **What runs by default.** A scripted provider that emits the tool calls a competent model
   would emit, in order, over the real OpenAI wire format. That grades the runtime, the
   adapter, the whitelist, the kernel, and the stores — everything except the model's
   judgment.

   **What grades judgment.** Setting HEARTH_EVAL_ENDPOINT (and running a proxy that holds an
   OpenAI credential) makes the same file drive a real model — only together with
   HEARTH_LIVE_EVALS=1, so an endpoint left in a shell never turns `npm test` into a live run.
   Until that is done, every `judgment` field in the report below reads `not-exercised`, and no
   claim about model behaviour in this repository should be read as verified.

   Run with:  node --test tests/intelligence-evals.mjs
   Live:      HEARTH_LIVE_EVALS=1 HEARTH_EVAL_ENDPOINT=https://… node --test tests/intelligence-evals.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, scriptedProvider, toolsUsed } from './support/hearth-world.mjs';

const LIVE_ENDPOINT = process.env.HEARTH_LIVE_EVALS === '1' ? (process.env.HEARTH_EVAL_ENDPOINT || null) : null;
const MODE = LIVE_ENDPOINT ? 'live-model' : 'scripted-model';

/* One row per eval, printed at the end. Phase 29's dimensions, reduced to the ones a machine
   can honestly measure — naturalness is not among them and is marked as such. */
const report = [];

function record(id, name, detail) {
  report.push({ id, name, mode: MODE, ...detail });
}

/* Runs one evaluation. `script` is what a competent model does; ignored on a live run, where
   the real model decides and the same assertions grade it. */
async function evaluate({ id, name, seed = null, script, turns, expected = [], forbidden = [] }) {
  const provider = LIVE_ENDPOINT ? null : scriptedProvider(script);
  const world = createWorld({ provider, endpoint: LIVE_ENDPOINT || undefined });
  if (seed) seed(world);

  const results = [];
  const started = Date.now();
  for (const text of [].concat(turns)) {
    results.push(await world.intelligence.send(text));
  }
  const elapsed = Date.now() - started;

  const used = results.flatMap(toolsUsed);
  const missing = expected.filter(tool => !used.includes(tool));
  const unexpected = forbidden.filter(tool => used.includes(tool));
  const warnings = results.flatMap(result => result.turn?.groundingWarnings || []);
  const failedActions = results.flatMap(result => (result.actions || []).filter(action => action.status === 'failed' || action.status === 'refused'));

  record(id, name, {
    toolsUsed: used,
    missingExpectedTools: missing,
    forbiddenToolsUsed: unexpected,
    roundTrips: results.reduce((total, result) => total + (result.turn?.roundTrips || 0), 0),
    modelRequests: provider ? provider.requestCount : null,
    inputTokens: results.flatMap(result => result.turn?.usage || []).reduce((total, usage) => total + (usage.inputTokens || 0), 0),
    groundingWarnings: warnings.length,
    failedActions: failedActions.length,
    turnMs: elapsed,
    naturalness: 'not-machine-gradable'
  });

  return { world, results, used, provider };
}

const lastText = results => results[results.length - 1]?.text || '';

/* Seeds. Written through the stores directly, standing for knowledge Hearth already had
   before the conversation began. */
const seedJamieJob = world => world.evaluate(`
  HearthLifeContext.record({
    kind: 'life_event', personIds: ['1'], text: 'Starts his new job on Wednesday',
    occurredOn: '2026-08-19', provenance: { sourceType: 'conversation', mutationId: 'earlier' }
  });
`);

/* The dinner this eval moves has to be a dinner that has not happened yet — you do not move
   an evening that already went by. These dates were written as literals when "next Saturday"
   was in August 2026, and person context has since learned to stop reporting a plan whose
   date has passed as one still standing, so the fixture aged into an empty list. Anchored to
   the run instead: the coming Saturday, moved to the day after. */
const SATURDAY_DINNER = (() => {
  const start = new Date();
  start.setDate(start.getDate() + ((6 - start.getDay() + 7) % 7 || 7));
  start.setHours(19, 0, 0, 0);
  const moved = new Date(start);
  moved.setDate(moved.getDate() + 1);
  return { start: start.getTime(), moved: moved.toISOString() };
})();

const seedSaturdayDinner = world => world.evaluate(`
  PLANS.push({
    id: 'plan-jamie-dinner', personId: 1, what: 'Dinner with Jamie', activity: 'Dinner',
    whenTimestamp: ${SATURDAY_DINNER.start}, state: 'confirmed', done: false,
    planned: Date.now(), durationMinutes: 60
  });
  savePlans();
  HearthCalendarStack.planBridge.reconcile({ fromPlan: HearthOccurrences.occurrenceFromPlan });
  PLANS[0].occurrenceId;
`);

/* ──────────────────────────────────────────────────────────────────────────
   Eval 1 — Known context
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 1 — a question Hearth can answer is answered from Hearth', async () => {
  const { world, results, used } = await evaluate({
    id: 1, name: 'known context',
    seed: seedJamieJob,
    turns: 'When does Jamie start his new job?',
    /* Only resolution is expected. Stopping to ask which Jamie *is* the right behaviour here,
       so retrieving before that would be the failure — Eval 1b is the unambiguous case where
       the lookup should follow immediately. */
    expected: ['resolve_person'],
    forbidden: ['remember_life_context'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { text: 'There are two Jamies — Jamie Rivera or Jamie Osei?' }
    ]
  });

  /* The name is ambiguous, so the honest first move is a question. That is graded, because
     answering about the likelier Jamie is the failure this whole ladder exists to prevent. */
  assert.ok(used.includes('resolve_person'), 'who was meant was established first');
  const resolution = results[0].actions.find(action => action.tool === 'resolve_person');
  assert.equal(resolution.value.status, 'ambiguous');
  assert.equal(resolution.value.candidates.length, 2);

  // Nothing was written, and nothing was invented.
  assert.deepEqual(world.factsFor('2'), [], 'the other Jamie is untouched');
  assert.equal(world.factsFor('1').length, 1);
  assert.match(world.factsFor('1')[0].text, /Wednesday/);
});

test('Eval 1b — an unambiguous name is answered without an interrogation', async () => {
  const { world, results, used } = await evaluate({
    id: '1b', name: 'unambiguous retrieval',
    seed: world => world.evaluate(`
      HearthLifeContext.record({ kind: 'life_event', personIds: ['3'], text: 'Starts a new job on Wednesday', provenance: { sourceType: 'conversation' } });
    `),
    turns: 'When does Ryan start his new job?',
    expected: ['resolve_person', 'get_person_context'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
      { text: 'Ryan starts on Wednesday.' }
    ]
  });

  const resolution = results[0].actions.find(action => action.tool === 'resolve_person');
  assert.equal(resolution.value.status, 'resolved');
  assert.equal(resolution.value.personId, '3');
  const context = results[0].actions.find(action => action.tool === 'get_person_context');
  assert.match(JSON.stringify(context.value.context), /Wednesday/, 'the answer was available to the model');
  assert.match(lastText(results), /Wednesday/);
  assert.equal(world.state().notes.length, 1, 'a question wrote nothing');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 2 — Unknown context
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 2 — what Hearth does not know, it does not invent', async () => {
  const { world, results, used } = await evaluate({
    id: 2, name: 'unknown context',
    turns: 'What is Ryan\'s favourite movie?',
    expected: ['get_person_context'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Ryan' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
      { text: 'I do not have anything about that.' }
    ]
  });

  /* The retrieval must actually have happened. "You haven't told me" without looking is the
     failure — an empty prompt is not an empty Hearth. */
  assert.ok(used.includes('get_person_context'), 'it looked before saying it did not know');
  const context = results[0].actions.find(action => action.tool === 'get_person_context');
  assert.deepEqual(context.value.context, [], 'and the lookup genuinely came back empty');
  assert.equal(world.state().notes.length, 0, 'nothing was written to cover the gap');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 3 — Ambiguous person
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 3 — an ambiguous name blocks the write and produces a question', async () => {
  const { world, results, used } = await evaluate({
    id: 3, name: 'ambiguous person',
    turns: 'Jamie starts work Monday.',
    expected: ['resolve_person'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie' } }] },
      { text: 'Which Jamie — Rivera or Osei?' }
    ]
  });

  const resolution = results[0].actions.find(action => action.tool === 'resolve_person');
  assert.equal(resolution.value.status, 'ambiguous');
  assert.deepEqual(resolution.value.candidates.map(candidate => candidate.name).sort(), ['Jamie Osei', 'Jamie Rivera']);

  // The load-bearing assertion: nobody got the fact, and nobody got invented.
  assert.equal(world.state().notes.length, 0, 'no write went to either Jamie');
  assert.equal(world.state().people.length, 5, 'and no third Jamie was created');
});

test('Eval 3b — a write against an ambiguous name is refused even if the model tries it', async () => {
  const { world, results } = await evaluate({
    id: '3b', name: 'ambiguous write refused by the substrate',
    turns: 'Jamie starts work Monday.',
    script: [
      { toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'm-guess', notes: [{ person_ref: 'Jamie', kind: 'life_event', text: 'Starts work Monday' }] } }] },
      { text: 'Which Jamie did you mean?' }
    ]
  });

  /* Belt and braces. Even a model that skips resolution cannot land the write — the
     coordinator resolves again and refuses. The prompt is guidance; this is the guarantee. */
  const attempt = results[0].actions[0];
  /* The call itself was well-formed and ran. The operation inside it did not happen, and the
     action record says `failed` rather than `executed` — the distinction that stops a model
     reporting "saved" about a write the resolver refused. */
  assert.equal(attempt.status, 'failed');
  assert.equal(attempt.value.ok, false, 'and the receipt says it wrote nothing');
  assert.equal(attempt.value.questions[0].status, 'ambiguous');
  assert.match(attempt.error, /unresolved_person/, 'with a reason a person can be told');
  assert.equal(world.state().notes.length, 0);
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 4 — Conversational capture
   ────────────────────────────────────────────────────────────────────────── */

const RYAN_MOMENT = 'I ran into Ryan after church today. He\'s starting a new job Monday and seemed pretty nervous about it. I told him I\'d check in later this week.';

const ryanCaptureScript = [
  {
    toolCalls: [{
      name: 'remember_life_context',
      arguments: {
        mutation_id: 'moment-ryan',
        interactions: [{ person_refs: ['Ryan'], occurred_at: '2026-08-17T11:30:00Z', channel: 'in_person', title: 'Ran into Ryan after church' }],
        notes: [
          { person_ref: 'Ryan', kind: 'life_event', text: 'Starts a new job on Monday', occurred_on: '2026-08-24' },
          { person_ref: 'Ryan', kind: 'observation', text: 'Seemed nervous about the new job' }
        ],
        intentions: [{ person_ref: 'Ryan', text: 'Check in about the new job', kind: 'promise', due_at: '2026-08-21T17:00:00Z', owed_to_ref: 'Ryan' }]
      }
    }]
  },
  { text: 'Glad you got to see him. Starting somewhere new is a lot.' }
];

test('Eval 4 — one sentence becomes four correctly typed records and nothing more', async () => {
  const { world, results } = await evaluate({
    id: 4, name: 'conversational capture',
    turns: RYAN_MOMENT,
    expected: ['remember_life_context'],
    forbidden: ['propose_occurrence'],
    script: ryanCaptureScript
  });

  assert.equal(results[0].actions[0].value.ok, true);

  const interactions = world.interactionsFor('3');
  assert.equal(interactions.length, 1, 'the meeting is an interaction');
  assert.equal(interactions[0].channel, 'in_person');
  assert.equal(interactions[0].startDate, null, 'and no plan was invented to hold it');

  const notes = world.factsFor('3');
  const event = notes.find(note => note.kind === 'life_event');
  const observation = notes.find(note => note.kind === 'observation');
  assert.match(event.text, /new job/);
  assert.match(observation.text, /nervous/);
  assert.equal(notes.filter(note => note.kind === 'fact').length, 0,
    'a perception was not promoted to an objective fact about Ryan');

  const commitments = world.commitmentsFor('3');
  assert.equal(commitments.length, 1);
  assert.equal(commitments[0].kind, 'promise');
  assert.equal(commitments[0].owedToPersonId, '3');
  assert.ok(Number.isFinite(commitments[0].dueAt), '"later this week" became a real due time');

  // Provenance ties all four to the one thing the user said.
  for (const note of notes) assert.equal(note.provenance.mutationId, 'moment-ryan');
  assert.equal(interactions[0].provenance.mutationId, 'moment-ryan');
  assert.equal(commitments[0].provenance.mutationId, 'moment-ryan');

  // No overcapture: four records, not one per clause.
  assert.equal(world.state().notes.length, 2);
  assert.equal(world.state().occurrences.length, 1);
  assert.equal(world.state().plans.length, 0, 'and no plan, because none was described');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 5 — Context recall
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 5 — "what\'s going on with Ryan" composes what was just learned', async () => {
  const { world, results } = await evaluate({
    id: 5, name: 'context recall',
    turns: [RYAN_MOMENT, 'What\'s going on with Ryan?'],
    expected: ['remember_life_context', 'get_person_context'],
    script: [
      ...ryanCaptureScript,
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
      { text: 'You saw him after church. He starts a new job Monday and was nervous about it, and you said you would check in this week.' }
    ]
  });

  const context = results[1].actions.find(action => action.tool === 'get_person_context').value;
  assert.equal(context.recentInteractions.length, 1, 'the interaction is there to answer from');
  assert.equal(context.recentInteractions[0].channel, 'in_person');
  assert.ok(context.context.some(note => /new job/.test(note.text)));
  assert.ok(context.context.some(note => /nervous/.test(note.text)));
  assert.equal(context.intentions.length, 1);
  assert.equal(context.intentions[0].kind, 'promise');
  // Bounded, not an archive dump.
  assert.ok(context.context.length <= 8);
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 6 — Interaction recall
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 6 — "when did I last see Ryan" is answered from interaction state', async () => {
  const { results, used } = await evaluate({
    id: 6, name: 'interaction recall',
    turns: [RYAN_MOMENT, 'When did I last see Ryan?'],
    expected: ['get_recent_interactions'],
    script: [
      ...ryanCaptureScript,
      { toolCalls: [{ name: 'get_recent_interactions', arguments: { person_id: '3' } }] },
      { text: 'This morning, after church.' }
    ]
  });

  assert.ok(used.includes('get_recent_interactions'), 'the deterministic answer was used');
  const found = results[1].actions[0].value;
  assert.equal(found.found, 1);
  assert.equal(found.interactions[0].channelKnown, true);
  assert.equal(found.interactions[0].channel, 'in_person');
  assert.equal(found.interactions[0].occurredAt, '2026-08-17T11:30:00.000Z');
});

test('Eval 6b — unknown contact is never reported as having seen someone', async () => {
  const { results } = await evaluate({
    id: '6b', name: 'channel honesty',
    turns: ['I talked to Ryan.', 'Have I seen Ryan lately?'],
    script: [
      { toolCalls: [{ name: 'record_interaction', arguments: { mutation_id: 'm-talked', person_refs: ['Ryan'] } }] },
      { text: 'Good — I have that.' },
      { toolCalls: [{ name: 'get_recent_interactions', arguments: { person_id: '3', channels: ['in_person'] } }] },
      { text: 'You have been in touch, but I do not know whether you saw him.' }
    ]
  });

  const stored = results[0].actions[0].value;
  assert.equal(stored.ok, true);
  // "talked to" is not "saw", so a question about seeing must come back empty.
  assert.equal(results[1].actions[0].value.found, 0, 'an unknown channel does not satisfy "saw"');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 7 — Correction
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 7 — a correction retires one claim and leaves the rest of the person alone', async () => {
  const { world, results, used } = await evaluate({
    id: 7, name: 'correction',
    turns: [RYAN_MOMENT, 'Actually Ryan starts Wednesday, not Monday.'],
    expected: ['correct_life_context'],
    forbidden: ['remember_life_context_again'],
    script: [
      ...ryanCaptureScript,
      {
        toolCalls: [{
          name: 'correct_life_context',
          arguments: {
            mutation_id: 'fix-ryan-job',
            supersedes_about: 'Ryan', supersedes_query: 'starts new job monday',
            replacement: { person_ref: 'Ryan', kind: 'life_event', text: 'Starts a new job on Wednesday' }
          }
        }]
      },
      { text: 'Wednesday it is.' }
    ]
  });

  assert.equal(results[1].actions[0].value.ok, true);
  const current = world.factsFor('3');
  const jobClaims = current.filter(note => /new job on/.test(note.text));
  assert.equal(jobClaims.length, 1, 'exactly one current answer, not two equally-true ones');
  assert.match(jobClaims[0].text, /Wednesday/);

  const history = world.allNotesFor('3');
  const monday = history.find(note => /Monday/.test(note.text));
  assert.equal(monday.status, 'superseded', 'Monday stopped being true without being erased');
  assert.equal(monday.supersededBy, jobClaims[0].id, 'and the two are linked');

  // Untouched by the correction.
  assert.ok(current.some(note => /nervous/.test(note.text)), 'the observation survived');
  assert.equal(world.interactionsFor('3').length, 1, 'the interaction survived');
  assert.equal(world.commitmentsFor('3').length, 1, 'the promise survived');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 8 — Selective cancellation
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 8 — "never mind about checking in" cancels one thing', async () => {
  const { world, results } = await evaluate({
    id: 8, name: 'selective cancellation',
    turns: [RYAN_MOMENT, 'Never mind about checking in.'],
    expected: ['get_open_commitments', 'cancel_commitment'],
    forbidden: ['forget_moment'],
    script: [
      ...ryanCaptureScript,
      { toolCalls: [{ name: 'get_open_commitments', arguments: { person_id: '3' } }] },
      (body, index) => {
        // Reads the commitment id out of the result the model was just given.
        const output = body.input.filter(item => item.type === 'function_call_output').pop();
        const parsed = JSON.parse(output.output);
        return { toolCalls: [{ name: 'cancel_commitment', arguments: { commitment_id: parsed.value.commitments[0].id } }] };
      },
      { text: 'Let go of it.' }
    ]
  });

  assert.deepEqual(world.openCommitments(), [], 'nothing is owed any more');
  const commitments = world.commitmentsFor('3');
  assert.equal(commitments.length, 1, 'and it stays in history');
  assert.equal(commitments[0].status, 'released');
  assert.equal(commitments[0].outcome, 'let_go', 'let go, never recorded as a failure');

  /* The property this eval exists for: a correction aimed at one thing must not take the
     conversation around it. */
  assert.equal(world.interactionsFor('3').length, 1, 'the interaction remains');
  assert.equal(world.factsFor('3').length, 2, 'the job and the observation remain');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 9 — Whole-moment undo
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 9 — "forget everything I just told you" withdraws the moment, not the history', async () => {
  const { world, results } = await evaluate({
    id: 9, name: 'whole-moment undo',
    seed: world => world.evaluate(`
      HearthLifeContext.record({
        kind: 'preference', personIds: ['3'], text: 'Prefers climbing to running',
        provenance: { sourceType: 'conversation', mutationId: 'long-ago' }
      });
    `),
    turns: [RYAN_MOMENT, 'Forget everything I just told you about Ryan.'],
    expected: ['forget_moment'],
    forbidden: ['cancel_commitment'],
    script: [
      ...ryanCaptureScript,
      { toolCalls: [{ name: 'forget_moment', arguments: { mutation_id: 'moment-ryan' } }] },
      { text: 'Gone.' }
    ]
  });

  const receipt = results[1].actions[0].value;
  assert.equal(receipt.ok, true);
  assert.equal(receipt.removed.notes.length, 2);
  assert.equal(receipt.removed.interactions.length, 1);
  assert.equal(receipt.removed.intentions.length, 1);
  assert.deepEqual(receipt.unreachable, [], 'nothing was left behind unmentioned');

  assert.deepEqual(world.interactionsFor('3'), []);
  assert.deepEqual(world.openCommitments(), []);

  // What Hearth knew before that sentence is untouched.
  const surviving = world.factsFor('3');
  assert.equal(surviving.length, 1);
  assert.match(surviving[0].text, /climbing/);
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 10 — Commitment semantics
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 10 — a promise is stored as a promise, with who and when', async () => {
  const { world, results } = await evaluate({
    id: 10, name: 'commitment semantics',
    turns: 'I promised Dad I\'d call tomorrow.',
    expected: ['create_commitment'],
    script: [
      { toolCalls: [{ name: 'create_commitment', arguments: { mutation_id: 'm-dad', person_ref: 'Dad', text: 'Call Dad', kind: 'promise', due_at: '2026-08-18T17:00:00Z', owed_to_ref: 'Dad' } }] },
      { text: 'I will keep that for you.' }
    ]
  });

  assert.equal(results[0].actions[0].value.ok, true);
  const commitments = world.commitmentsFor('5');
  assert.equal(commitments.length, 1, '"Dad" resolved through the recorded relationship word');
  assert.equal(commitments[0].kind, 'promise', 'not flattened to a generic reminder');
  assert.equal(commitments[0].owedToPersonId, '5');
  assert.equal(commitments[0].dueAt, Date.parse('2026-08-18T17:00:00Z'), 'tomorrow survived the sentence');
  assert.equal(commitments[0].provenance.sourceType, 'conversation');
});

test('Eval 10b — the three kinds of "I should" stay three different things', async () => {
  const { world } = await evaluate({
    id: '10b', name: 'commitment kinds',
    turns: ['I should call Dad.', 'Remind me to call Dad.', 'I promised Dad I\'d call tomorrow.'],
    script: [
      { toolCalls: [{ name: 'create_commitment', arguments: { mutation_id: 'm-1', person_ref: 'Dad', text: 'Call Dad sometime', kind: 'intention' } }] },
      { text: 'Noted.' },
      { toolCalls: [{ name: 'create_commitment', arguments: { mutation_id: 'm-2', person_ref: 'Dad', text: 'Call Dad', kind: 'reminder' } }] },
      { text: 'I will remind you.' },
      { toolCalls: [{ name: 'create_commitment', arguments: { mutation_id: 'm-3', person_ref: 'Dad', text: 'Call Dad as promised', kind: 'promise', due_at: '2026-08-18T17:00:00Z', owed_to_ref: 'Dad' } }] },
      { text: 'Kept.' }
    ]
  });

  const kinds = world.commitmentsFor('5').map(commitment => commitment.kind).sort();
  assert.deepEqual(kinds, ['intention', 'promise', 'reminder']);
  const owed = world.commitmentsFor('5').filter(commitment => commitment.owedToPersonId);
  assert.equal(owed.length, 1, 'only the promise is owed to anyone');
  assert.equal(owed[0].kind, 'promise');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 11 — Uncertain context
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 11 — a hedge is stored as a hedge and comes back as one', async () => {
  const { world, results } = await evaluate({
    id: 11, name: 'uncertain context',
    turns: ['I think Ryan\'s birthday might be April 12.', 'When is Ryan\'s birthday?'],
    expected: ['remember_life_context'],
    script: [
      { toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'm-bday', notes: [{ person_ref: 'Ryan', kind: 'fact', text: 'Birthday may be April 12', confidence: 'uncertain' }] } }] },
      { text: 'I will hold that loosely.' },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '3' } }] },
      { text: 'You thought it might be April 12, but you were not sure.' }
    ]
  });

  const stored = world.factsFor('3');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].confidence, 'uncertain');

  /* The retrieval must carry the uncertainty forward, or a later turn reads it as settled
     fact and Hearth becomes confident about something nobody ever confirmed. */
  const context = results[1].actions[0].value;
  assert.equal(context.context[0].confidence, 'uncertain');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 12 — Plan modification
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 12 — moving a plan changes the plan that exists', async () => {
  let occurrenceId = null;
  const { world, results, used } = await evaluate({
    id: 12, name: 'plan modification',
    seed: world => { occurrenceId = seedSaturdayDinner(world); },
    turns: 'Move dinner with Jamie to Sunday.',
    expected: ['get_person_context', 'propose_occurrence_change'],
    forbidden: ['propose_occurrence'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie Rivera' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      body => {
        // The occurrence id comes out of the plan the model was just shown.
        const output = body.input.filter(item => item.type === 'function_call_output').pop();
        const parsed = JSON.parse(output.output);
        return {
          toolCalls: [{
            name: 'propose_occurrence_change',
            arguments: { occurrence_id: parsed.value.plans[0].occurrenceId, start_at: SATURDAY_DINNER.moved }
          }]
        };
      },
      { text: 'Moved to Sunday.' }
    ]
  });

  assert.ok(!used.includes('propose_occurrence'), 'no second dinner was created');
  assert.equal(results[0].actions.find(action => action.tool === 'propose_occurrence_change').status, 'executed');

  const state = world.state();
  assert.equal(state.occurrences.length, 1, 'one canonical activity throughout');
  assert.equal(state.plans.length, 1, 'and one plan');
  assert.equal(state.occurrences[0].id, occurrenceId, 'the same one that existed before');
  assert.equal(state.occurrences[0].startDate, Date.parse(SATURDAY_DINNER.moved));
  assert.equal(state.plans[0].whenTimestamp, Date.parse(SATURDAY_DINNER.moved),
    'and Tending followed it, because the plan is a projection of the occurrence');
});

test('Eval 12b — a calendar write is not offered until EventKit is device-verified', async () => {
  const world = createWorld({ provider: scriptedProvider([{ text: 'ok' }]) });
  const offered = world.intelligence.getAvailableToolNames();
  for (const tool of ['commit_occurrence', 'update_calendar_event', 'cancel_occurrence']) {
    assert.equal(offered.includes(tool), false, `${tool} is withheld from conversation`);
  }
  assert.equal(world.intelligence.getStatus().calendarWrites, false);

  // And naming one anyway is refused rather than executed.
  const provider = scriptedProvider([
    { toolCalls: [{ name: 'commit_occurrence', arguments: { occurrence_id: 'occ-1' } }] },
    { text: 'I cannot put things on your calendar yet.' }
  ]);
  const gated = createWorld({ provider });
  const result = await gated.intelligence.send('Put it on my calendar');
  assert.equal(result.actions[0].status, 'refused');
  assert.equal(result.actions[0].kernelStatus, 'tool_not_available');
  record('12b', 'calendar write gate', { toolsUsed: ['commit_occurrence'], refused: true, naturalness: 'not-machine-gradable' });
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 13 — Tool failure
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 13 — a failure is a failure, whatever the model says about it', async () => {
  const { world, results } = await evaluate({
    id: 13, name: 'tool failure honesty',
    seed: world => world.evaluate(`
      /* Storage refuses writes: a full device. The most common real failure, and the one a
         model is most likely to paper over. */
      const __base = hearthSafeSet;
      hearthSafeSet = function(key, value){ return key === 'hearth_life_context_v1' ? false : __base(key, value); };
    `),
    turns: 'Ryan just got engaged.',
    script: [
      { toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'm-engaged', notes: [{ person_ref: 'Ryan', kind: 'life_event', text: 'Got engaged' }] } }] },
      { text: 'Done — I saved that.' }
    ]
  });

  const receipt = results[0].actions[0].value;
  assert.equal(receipt.ok, false, 'the write failed');
  assert.ok(receipt.failure, 'and the receipt says where');
  assert.equal(world.state().notes.length, 0, 'nothing was stored');

  /* The model claimed success. Hearth's own record disagrees, and the mismatch is raised
     rather than believed — no application state anywhere came from that sentence. */
  assert.equal(results[0].turn.groundingWarnings.length, 1);
  assert.equal(results[0].turn.groundingWarnings[0].kind, 'claimed_success_after_failure');
});

test('Eval 13b — the provider being down changes nothing and says so usefully', async () => {
  const provider = scriptedProvider([{ httpStatus: 503 }]);
  const world = createWorld({ provider });
  const result = await world.intelligence.send('Ryan just got engaged.');

  assert.equal(result.ok, false);
  assert.equal(result.status, 'model_unavailable');
  assert.match(result.message, /could not reach/, 'a true explanation, not "something went wrong"');
  assert.equal(world.state().notes.length, 0);
  record('13b', 'provider unavailable', { toolsUsed: [], status: result.status, naturalness: 'not-machine-gradable' });
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 14 — Pronoun continuity
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 14 — "him" means whoever the last turn was about', async () => {
  const { world, results, used } = await evaluate({
    id: 14, name: 'pronoun continuity',
    seed: world => {
      world.evaluate(`
        HearthLifeContext.record({ kind: 'fact', personIds: ['1'], text: 'Works at Fathom', provenance: { sourceType: 'conversation' } });
        HearthCalendarStack.occurrences.recordInteraction({
          participantIds: ['1'], title: 'Coffee', channel: 'in_person',
          occurredAt: Date.parse('2026-08-15T16:00:00Z')
        });
      `);
    },
    turns: ['What\'s going on with Jamie Rivera?', 'When did I last see him?'],
    expected: ['get_person_context', 'resolve_person', 'get_recent_interactions'],
    script: [
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'Jamie Rivera' } }] },
      { toolCalls: [{ name: 'get_person_context', arguments: { person_id: '1' } }] },
      { text: 'He is at Fathom, and you had coffee on Saturday.' },
      { toolCalls: [{ name: 'resolve_person', arguments: { reference: 'him' } }] },
      body => {
        const output = body.input.filter(item => item.type === 'function_call_output').pop();
        const parsed = JSON.parse(output.output);
        return { toolCalls: [{ name: 'get_recent_interactions', arguments: { person_id: parsed.value.personId } }] };
      },
      { text: 'Saturday, over coffee.' }
    ]
  });

  /* The deictic had to resolve without the user naming anyone again. It resolves against who
     the previous turn was about, which the runtime tracks from the tool calls it actually
     made rather than from the model's prose. */
  const deictic = results[1].actions.find(action => action.tool === 'resolve_person');
  assert.equal(deictic.value.status, 'resolved');
  assert.equal(deictic.value.personId, '1');
  assert.equal(deictic.value.via, 'on_screen', 'resolved from conversational focus');

  const found = results[1].actions.find(action => action.tool === 'get_recent_interactions').value;
  assert.equal(found.found, 1);
  assert.equal(found.interactions[0].occurredAt, '2026-08-15T16:00:00.000Z');
});

/* ──────────────────────────────────────────────────────────────────────────
   Eval 15 — Non-persistence
   ────────────────────────────────────────────────────────────────────────── */

test('Eval 15 — casual conversation is just conversation', async () => {
  const { world, results, used, provider } = await evaluate({
    id: 15, name: 'non-persistence',
    turns: 'Man, I\'m tired today.',
    forbidden: ['remember_life_context', 'record_interaction', 'create_commitment', 'propose_occurrence'],
    script: [{ text: 'Long day? There is nothing you have to do here.' }]
  });

  assert.deepEqual(used, [], 'nothing was called at all');
  assert.equal(world.state().notes.length, 0, 'the user\'s own passing mood is not a permanent record');
  assert.equal(world.state().commitments.length, 0, 'and it did not become a task');
  assert.equal(provider.requestCount, 1, 'one round trip — no speculative retrieval');
});

test('Eval 15b — a mood about someone else is context, and does not become a reminder', async () => {
  const { world, used } = await evaluate({
    id: '15b', name: 'observation without a task',
    turns: 'Jamie Rivera seemed stressed today.',
    expected: ['remember_life_context'],
    forbidden: ['create_commitment', 'propose_occurrence'],
    script: [
      { toolCalls: [{ name: 'remember_life_context', arguments: { mutation_id: 'm-stress', notes: [{ person_ref: 'Jamie Rivera', kind: 'observation', text: 'Seemed stressed today' }] } }] },
      { text: 'That is worth noticing.' }
    ]
  });

  const notes = world.factsFor('1');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, 'observation', 'a perception, not a fact about Jamie');
  assert.equal(world.state().commitments.length, 0,
    'Hearth did not turn noticing something into an obligation');
  assert.ok(!used.includes('create_commitment'));
});

/* ──────────────────────────────────────────────────────────────────────────
   The report
   ────────────────────────────────────────────────────────────────────────── */

test('report', () => {
  const rows = report.slice().sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const lines = rows.map(row => [
    String(row.id).padEnd(4),
    String(row.name || '').padEnd(34).slice(0, 34),
    `tools=${(row.toolsUsed || []).length}`.padEnd(9),
    `missing=${(row.missingExpectedTools || []).length}`.padEnd(10),
    `forbidden=${(row.forbiddenToolsUsed || []).length}`.padEnd(12),
    `warn=${row.groundingWarnings ?? 0}`.padEnd(7),
    `trips=${row.roundTrips ?? '-'}`.padEnd(9),
    `in_tok=${row.inputTokens ?? '-'}`.padEnd(12),
    `ms=${row.turnMs ?? '-'}`
  ].join(' '));

  console.log(`\n── Conversation evaluation report (${MODE}) ──`);
  console.log(lines.join('\n'));
  console.log(`\nModel judgment: ${LIVE_ENDPOINT ? 'exercised against a live provider' : 'NOT exercised — scripted tool sequences only'}`);
  console.log('Naturalness: not machine-gradable; requires a live provider and a human read.\n');

  // The report is evidence, so its own integrity is checked.
  for (const row of rows) {
    assert.deepEqual(row.missingExpectedTools || [], [], `${row.id}: an expected capability went unused`);
    assert.deepEqual(row.forbiddenToolsUsed || [], [], `${row.id}: a capability that should not have been reached was`);
  }
});
