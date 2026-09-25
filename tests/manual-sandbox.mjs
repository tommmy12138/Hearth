/* The manual sandbox, held to the one promise that matters.

   `tests/tools/export-manual-hearth-scenario.mjs` exists so a person can paste Hearth into a
   chat window and watch a model think. Its entire value rests on the pasted material being
   Hearth's — the instructions the runtime composes today, the tool schemas the adapter
   serializes today — because a hand-maintained copy of a prompt drifts, and a drifted copy
   produces confident conclusions about a system that does not exist.

   So these tests are mostly one assertion wearing different clothes: what comes out is what
   the runtime produces, not a snapshot of what it once produced.

   The second promise is the blind test. An answer key in the same block of text somebody is
   about to paste is not an answer key, and that is an easy mistake to make in a hurry.

   Run with: node --test tests/manual-sandbox.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  SCENARIOS, buildModelInput, buildHumanNotes, runTool, resetSession, readSession, recordObservation
} from './tools/export-manual-hearth-scenario.mjs';

const require = createRequire(import.meta.url);
const Instructions = require('../js/agent/hearth-instructions.js');

/* ── Faithfulness ───────────────────────────────────────────────────────── */

test('the exported instructions are the runtime\'s, not a copy of them', async () => {
  const input = await buildModelInput('P10a');

  /* Sentences from `CONVERSATION_INSTRUCTIONS` that carry actual behaviour. If the exporter
     ever starts emitting a stale snapshot, editing the real prompt will break this. */
  const composed = Instructions.CONVERSATION_INSTRUCTIONS;
  const load = composed.split('\n').filter(line => line.trim().length > 60);
  assert.ok(load.length > 5, 'the real instruction has substance to compare against');
  for (const line of load.slice(0, 12)) {
    assert.ok(input.includes(line.trim()), `the export is missing a live instruction line: ${line.slice(0, 60)}…`);
  }
});

test('the exported tools are the ones the model is actually offered', async () => {
  const input = await buildModelInput('P10a');
  const offered = new Set(Instructions.conversationTools({ calendarWrites: false }));

  /* Every tool in the package is on the conversational whitelist — the export cannot show the
     model a capability the product withholds. */
  const shown = [...input.matchAll(/"name":\s*"([a-z_]+)"/g)].map(match => match[1]);
  assert.ok(shown.length >= 20, `expected the real tool surface, saw ${shown.length}`);
  for (const name of new Set(shown)) {
    assert.ok(offered.has(name), `${name} is exported but not offered to conversation`);
  }

  /* And the withheld ones stay withheld. `find_person` is the sharpest case: it exists, it is
     registered, and it is deliberately not given to this model. */
  for (const withheld of ['find_person', 'navigate_to_existing_screen', 'commit_occurrence']) {
    assert.ok(!new Set(shown).has(withheld), `${withheld} must not appear in a conversational package`);
  }

  // Schemas travel whole, or the model cannot form a valid call.
  assert.match(input, /"parameters":/);
  assert.match(input, /"description":/);
});

test('the situation block is the one the runtime built, dated today', async () => {
  const input = await buildModelInput('P19a');
  /* The user's calendar date. `toISOString` is UTC, and the model is told the local date — the
     two differ every evening west of Greenwich. */
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.ok(input.includes(today), 'the date the model is given is generated, not hardcoded');
  assert.match(input, /CONTEXT HEARTH SUPPLIES FOR FREE/);
});

/* ── The blind-test boundary ────────────────────────────────────────────── */

test('the model input contains no part of the answer key', async () => {
  for (const id of Object.keys(SCENARIOS)) {
    const input = await buildModelInput(id);
    const scenario = SCENARIOS[id];

    assert.ok(!input.includes('HUMAN NOTES'), `${id}: notes heading leaked into the paste`);
    assert.ok(!input.includes('FIXTURE TRUTH'), `${id}: fixture truth leaked into the paste`);
    assert.ok(!input.includes('REVIEW CHECKLIST'), `${id}: the checklist leaked into the paste`);
    assert.ok(!input.includes('EXPECTED'), `${id}: expectations leaked into the paste`);

    /* And not merely the headings — the sentences under them. */
    for (const item of scenario.expected) {
      assert.ok(!input.includes(item), `${id}: an expectation leaked verbatim: ${item.slice(0, 40)}`);
    }
    for (const item of scenario.checklist) {
      assert.ok(!input.includes(item), `${id}: a checklist line leaked verbatim: ${item.slice(0, 40)}`);
    }
  }
});

test('the human notes carry the fixture truth and the checklist', () => {
  const notes = buildHumanNotes('P10a');
  assert.match(notes, /DO NOT PASTE/);
  assert.match(notes, /Ryan Patel is person 3/);
  assert.match(notes, /six days ago/);
  assert.match(notes, /\[ \] Retrieved before the personalized claim/);
  assert.match(notes, /NOT FORMAL PHASE 5 EVIDENCE/);
});

test('every scenario has both halves, and says which live eval it mirrors', () => {
  for (const [id, scenario] of Object.entries(SCENARIOS)) {
    assert.ok(scenario.name && scenario.purpose, `${id} is missing its description`);
    assert.ok(scenario.says, `${id} has no user message`);
    assert.ok(scenario.truth, `${id} has no fixture truth`);
    assert.ok(scenario.expected.length && scenario.forbidden.length && scenario.checklist.length,
      `${id} has an empty half`);
    assert.ok(scenario.mirrors, `${id} does not say which live eval it corresponds to`);
  }
});

/* ── Tool results come from Hearth, not from imagination ────────────────── */

test('a tool result is the real kernel receipt for the real fixture', async () => {
  resetSession('P10a');
  const resolved = await runTool('P10a', 'resolve_person', { reference: 'Ryan' });

  assert.equal(resolved.ok, true);
  assert.equal(resolved.receipt.status, 'resolved');
  assert.equal(resolved.receipt.personId, '3', 'the id comes from the fixture roster');
  assert.equal(resolved.receipt.name, 'Ryan Patel');

  /* Step two sees the state step one left, and the seeded interaction — which is what makes a
     multi-step manual session mean anything. */
  const history = await runTool('P10a', 'get_recent_interactions', { person_id: '3' });
  assert.equal(history.step, 2);
  assert.equal(history.receipt.found, 1, 'the seeded interaction is there');
  assert.equal(history.receipt.interactions[0].channel, 'in_person');
  resetSession('P10a');
});

test('a write runs against an isolated synthetic world and does not persist between sessions', async () => {
  resetSession('P16');
  const written = await runTool('P16', 'record_interaction', {
    mutation_id: 'manual-test-1', person_refs: ['Ryan']
  });
  assert.equal(written.ok, true);
  assert.equal(written.receipt.ok, true);
  assert.equal(written.receipt.written.interactions.length, 1, 'the interaction really was written');

  /* Clearing the session throws the world away with it. Nothing survives, because nothing was
     ever persisted anywhere — each invocation rebuilds from `SEED_PEOPLE` in a fresh vm. */
  resetSession('P16');
  const fresh = await runTool('P16', 'get_recent_interactions', { person_id: '3' });
  assert.equal(fresh.receipt.found, 0, 'the previous write is gone');
  resetSession('P16');
});

test('a tool the model is not offered is refused, cleanly, with the kernel\'s reason', async () => {
  resetSession('P12');
  const refused = await runTool('P12', 'no_such_tool', {});
  assert.equal(refused.ok, false);
  assert.equal(refused.action.status, 'refused');
  assert.equal(refused.action.kernelStatus, 'tool_not_available');
  resetSession('P12');
});

test('malformed arguments come back as the kernel\'s own refusal, not as a crash', async () => {
  resetSession('P10a');
  /* `get_recent_interactions` needs a person_id. Sending nothing is exactly what a confused
     model does, and seeing Hearth's real answer to it is often the most useful thing a manual
     session produces. */
  const bad = await runTool('P10a', 'get_recent_interactions', {});
  assert.equal(bad.ok, false);
  assert.equal(bad.action.kernelStatus, 'invalid_arguments');
  resetSession('P10a');
});

test('an unknown scenario is rejected rather than guessed at', async () => {
  await assert.rejects(() => buildModelInput('NOPE'), /unknown scenario/);
  assert.throws(() => buildHumanNotes('NOPE'), /unknown scenario/);
  await assert.rejects(() => runTool('NOPE', 'resolve_person', {}), /unknown scenario/);
});

/* ── Nothing sensitive, nothing real ────────────────────────────────────── */

test('the package carries no credential, endpoint or real personal data', async () => {
  for (const id of Object.keys(SCENARIOS)) {
    const input = await buildModelInput(id);

    /* The world configures an endpoint so the adapter will run at all. It must not travel in
       something a person pastes into a third-party chat. */
    assert.ok(!input.includes('hearth.example'), `${id}: the eval endpoint leaked`);
    assert.ok(!/sk-[A-Za-z0-9]{8,}/.test(input), `${id}: something key-shaped leaked`);
    assert.ok(!/Bearer\s+\S+/.test(input), `${id}: an authorization header leaked`);
    assert.ok(!input.includes('hearth_intelligence_endpoint_v1'), `${id}: a storage key leaked`);

    /* Everyone named is from the fixture. `SEED_PEOPLE` is five invented names; there is no
       path from here to a real person's Hearth, and this asserts the package cannot silently
       acquire one. */
    assert.ok(!input.includes('localStorage'), `${id}: internal storage machinery leaked`);
  }
});

test('a recorded observation is stamped as exploratory and stays out of the repository', () => {
  resetSession('P21');
  const { file, record } = recordObservation('P21', { note: 'went straight to a deep read', verdict: 'fail' });

  assert.match(record.kind, /NOT FORMAL PHASE 5 EVIDENCE/);
  assert.equal(record.scenario, 'P21');
  assert.equal(record.verdict, 'fail');
  /* Written to the OS temp directory. A session file under `tests/` is a file somebody
     eventually commits, and a stale manual result read as a measurement is the failure this
     whole tool has to avoid. */
  assert.ok(!file.startsWith(process.cwd()), `observations must not land in the repo: ${file}`);
  fs.unlinkSync(file);
});

test('session state holds tool steps and nothing else', async () => {
  resetSession('P20');
  await runTool('P20', 'resolve_person', { reference: 'Ryan' });
  const session = readSession('P20');

  assert.deepEqual(Object.keys(session).sort(), ['scenario', 'steps']);
  assert.deepEqual(session.steps, [{ tool: 'resolve_person', arguments: { reference: 'Ryan' } }]);
  resetSession('P20');
  assert.deepEqual(readSession('P20').steps, [], 'reset clears it');
});
