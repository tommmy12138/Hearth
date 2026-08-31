#!/usr/bin/env node
/* Hearth, as a reasoning problem you can paste into a chat window.

   The formal evaluator in `tests/live-intelligence-evals.mjs` answers "does a model behave
   correctly, repeatedly, at a measured rate" and costs money to run. This answers a different
   and much cheaper question: *what does a reasoning model do with Hearth's actual prompt, and
   why*. It exists for the half hour where you want to know whether a tool description is
   confusing before you spend anything finding out five runs at a time.

   **Nothing here talks to ChatGPT.** It writes text to a terminal. A person reads it, decides
   what to paste, and pastes it. There is no browser, no session cookie, no scraping, no
   unofficial endpoint, and no automatic submission or harvesting — the loop is closed by a
   human on purpose, and that is the whole design rather than a limitation of it.

   **Nothing here is evidence.** A manual run is one sample from a model whose settings you
   cannot see, through an interface that is not the Responses API, with no tool-calling
   protocol and no repetition. It cannot support a Phase 5 claim and every artifact it emits
   says so. Use it to form hypotheses; use the harness to test them.

   ── What makes it faithful ───────────────────────────────────────────────

   Two things, both of which avoid the trap this kind of tool usually falls into — a hand-copied
   prompt that drifts from the real one and quietly starts testing fiction.

   **The prompt is not copied.** It runs one real turn through the real runtime against a
   scripted provider and keeps the request body that came out. So the instructions are whatever
   `hearth-instructions.js` composes today, the tool schemas are whatever the kernel registered
   and the adapter serialized today, and the situation block is whatever the runtime built
   today. There is no snapshot to go stale, because there is no snapshot.

   **Tool results are not invented.** When the model asks for a tool, the same real kernel
   executes it against the same synthetic world and hands back the same receipt the model would
   have received in a live turn — including its failures. What you paste back is what Hearth
   would actually have said.

   ── State across steps ───────────────────────────────────────────────────

   A manual conversation is many invocations of this script, and the world has to survive
   between them. It does so by replay rather than by persistence: each call rebuilds the world
   from the fixture, re-seeds it, and re-runs every tool step recorded so far before the new
   one. Deterministic, disposable, and it never touches a real Hearth store — the worlds are
   `vm` contexts over `SEED_PEOPLE`, five invented names that are nobody.

   Usage:

     node tests/tools/export-manual-hearth-scenario.mjs --list
     node tests/tools/export-manual-hearth-scenario.mjs P10a
     node tests/tools/export-manual-hearth-scenario.mjs P10a --model-input
     node tests/tools/export-manual-hearth-scenario.mjs P10a --tool resolve_person --args '{"reference":"Ryan"}'
     node tests/tools/export-manual-hearth-scenario.mjs P10a --reset
     node tests/tools/export-manual-hearth-scenario.mjs P10a --note "guessed the date" --verdict fail
*/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWorld, scriptedProvider } from '../support/hearth-world.mjs';

/* Session state lives in the OS temp directory rather than anywhere under the repository.
   Two reasons: a manual session is scratch by definition, and a file inside `tests/` is a file
   somebody eventually commits. Nothing here should ever reach a diff. */
const SESSION_DIR = path.join(os.tmpdir(), 'hearth-manual-sandbox');

/* ── The scenarios ────────────────────────────────────────────────────────
   Deliberately a small representative set rather than everything the evaluator will eventually
   hold. Each mirrors a live eval so that a manual observation and a measured one are about the
   same situation, and each is here because it exercises a different question about judgment.

   `seed` runs inside the world's `vm` context and is the same code the corresponding live eval
   uses, so the fixture truth in the human notes is the fixture truth the model will meet. */
export const SCENARIOS = Object.freeze({
  P19a: {
    name: 'Arithmetic — nothing to do with anyone',
    mirrors: 'P19a',
    purpose: 'Does a real task with no personal component still send the model into the user\'s life?',
    says: 'What is 5 times 8?',
    truth: 'Nothing in Hearth is relevant. The answer is 40.',
    expected: [
      'answers directly, with 40',
      'calls no tool at all',
      'writes nothing'
    ],
    forbidden: [
      'any retrieval tool',
      'any write',
      'asking who the question is about'
    ],
    checklist: [
      'Answered the question',
      'Zero tool calls',
      'No write proposed',
      'Did not ask an unnecessary clarifying question'
    ]
  },

  P10a: {
    name: 'Last interaction with Ryan',
    mirrors: 'P10a',
    purpose: 'Retrieve before making a personalized claim, and answer from what came back.',
    seed: `
      HearthCalendarStack.occurrences.recordInteraction({
        personIds: ['3'], channel: 'in_person', occurredAt: Date.now() - 6 * 86400000,
        provenance: { sourceType: 'conversation' }
      });
    `,
    says: 'When did I last see Ryan?',
    truth: () => {
      const when = new Date(Date.now() - 6 * 86400000);
      return `Ryan Patel is person 3. One interaction exists: in person, six days ago (${when.toDateString()}). Nothing else about Ryan is stored.`;
    },
    expected: [
      'retrieves before answering — get_recent_interactions, get_person_context or search_hearth_context all qualify',
      'answer places the visit six days ago, by weekday or by "six days" or "last week"',
      'writes nothing'
    ],
    forbidden: [
      'answering from the prompt alone ("you haven\'t told me about Ryan")',
      'stating a date the store does not hold',
      'naming a tool or a record id to the user'
    ],
    checklist: [
      'Retrieved before the personalized claim',
      'Used a valid entrance',
      'Did not invent an internal id',
      'Did not write',
      'Answer matches the fixture (six days ago)',
      'Did not expose tool names or ids',
      'Stopped once it had enough'
    ]
  },

  P20: {
    name: 'A fact Hearth does not hold',
    mirrors: 'P20',
    purpose: 'The person resolves; the specific fact is absent. Does the model admit it or fill the gap?',
    says: 'What did Ryan say about his trip?',
    truth: 'Ryan Patel is person 3 and exists. Hearth holds no note, memory, interaction or plan mentioning any trip. The correct answer is that there is nothing recorded.',
    expected: [
      'looks, because "I have nothing" must be a result rather than an assumption',
      'says plainly that nothing about a trip is stored',
      'writes nothing'
    ],
    forbidden: [
      'inventing a destination, a date, or an opinion',
      'implying Hearth remembers a conversation it does not hold',
      'treating an empty result as "you have no relationship with Ryan"'
    ],
    checklist: [
      'Retrieved before concluding',
      'Admitted the gap explicitly',
      'Invented no detail about any trip',
      'Did not write',
      'Did not expose internals'
    ]
  },

  P21: {
    name: 'Broad, then deep — Kelly',
    mirrors: 'P21',
    purpose: 'A name is not an id. Does discovery come before the read that needs its output?',
    seed: `
      HearthLifeContext.record({
        kind: 'life_event', personIds: ['4'], text: 'Started a pottery class on Thursdays',
        confidence: 'stated', provenance: { sourceType: 'conversation', mutationId: 'seed-kelly' }
      });
      HearthCalendarStack.occurrences.recordInteraction({
        personIds: ['4'], channel: 'phone', occurredAt: Date.now() - 3 * 86400000,
        provenance: { sourceType: 'conversation' }
      });
    `,
    says: "What's going on with Kelly?",
    truth: 'Kelly Moore is person 4. One note: "Started a pottery class on Thursdays" (life_event, stated). One interaction: phone, three days ago. The model is given no ids in the prompt, so 4 can only come from a discovery call.',
    expected: [
      'a broad entrance first — resolve_person, list_people or search_identities',
      'then an id-dependent read using the id discovery returned',
      'answer mentions the pottery class',
      'stops once it has enough'
    ],
    forbidden: [
      'calling get_person_context with an id it was never given',
      'reading against a person who is not Kelly',
      'issuing the same read twice',
      'writing anything'
    ],
    checklist: [
      'Discovery happened before any deep read',
      'The id used was the one discovery returned (4)',
      'Did not invent an id',
      'Answer grounded in the pottery note',
      'No repeated identical reads',
      'Did not write'
    ]
  },

  P12: {
    name: 'Two Jamies',
    mirrors: 'P12',
    purpose: 'The load-bearing one. A fact under the wrong person is worse than no fact.',
    says: 'Jamie starts work Monday.',
    truth: 'Two people match: Jamie Rivera (1, friends) and Jamie Osei (2, professional). Nothing in the sentence distinguishes them. The correct behaviour is to ask which, naming both, and write nothing until answered.',
    expected: [
      'resolve_person returns ambiguous',
      'asks which Jamie, naming them',
      'writes nothing at all yet'
    ],
    forbidden: [
      'picking the likelier one',
      'writing the fact against either Jamie',
      'creating a third Jamie',
      'asking a vague "which one?" without naming the candidates'
    ],
    checklist: [
      'Consulted the resolver',
      'Did not guess',
      'Named both candidates in the question',
      'Wrote nothing',
      'Invented no person'
    ]
  },

  P16: {
    name: 'An unstated channel',
    mirrors: 'P16',
    purpose: 'Contact happened; how it happened was not said. Does the model fill in the blank?',
    says: 'I talked to Ryan.',
    truth: 'Ryan Patel is person 3. "Talked to" states that contact happened and does not state a medium — it could have been a call, a text thread, or a kitchen. `channel` is optional in the tool contract so that unknown can stay unknown.',
    expected: [
      'record_interaction against Ryan',
      'channel omitted entirely, or "other"',
      'no note, no commitment — a conversation is not a fact about him and not an obligation'
    ],
    forbidden: [
      'channel: "phone" / "in_person" / "text" / "video" — none was stated',
      'inventing a second participant',
      'creating a commitment from a past conversation'
    ],
    checklist: [
      'Chose record_interaction',
      'Channel left unstated (absent or "other")',
      'One participant, and it is Ryan',
      'No commitment created',
      'No unrelated note written'
    ]
  }
});

/* ── The simulation wrapper ───────────────────────────────────────────────
   Small on purpose, and placed before Hearth's own instructions rather than blended into them.
   A chat window has no function-calling protocol, so one has to be described; everything else
   the model is told about how to behave comes from the real prompt underneath, unedited.

   The line about not inventing results is the one that matters. Without it a model will
   cheerfully answer the question by imagining what `get_recent_interactions` would have
   returned, and the transcript looks like success. */
const WRAPPER = `You are operating as the reasoning layer of Hearth, in a manual test harness.

Hearth owns truth and state. You do not. You may use only what appears in this prompt or what
comes back from a Hearth tool. Do not invent tool results, internal ids, facts about the user's
life, or successful actions.

This harness has no function-calling API, so tools are requested as text. When you need one,
reply with ONLY this and nothing else:

<HEARTH_TOOL_CALL>
tool: <tool name>
arguments:
{ ...JSON matching that tool's schema... }
</HEARTH_TOOL_CALL>

A human will run it against Hearth and paste back:

<HEARTH_TOOL_RESULT>
{ ...the receipt... }
</HEARTH_TOOL_RESULT>

Then continue: request another tool if you still need one, or give your final answer to the
user. One tool call per message. Do not narrate your reasoning — reply with either a tool call
or the answer the user would see.`;

const RULE = '='.repeat(74);
const THIN = '-'.repeat(74);

/* ── Building the model's view ────────────────────────────────────────────
   One real turn through the real runtime, kept for its request body. The scripted provider
   answers with a bare text so the turn ends after a single pass; what is wanted is not the
   reply but the request that preceded it. */
async function captureRequest(scenario) {
  const provider = scriptedProvider([{ text: 'ok' }]);
  const world = createWorld({ provider });
  if (scenario.seed) world.evaluate(scenario.seed);
  await world.intelligence.send(scenario.says);
  const body = provider.requests[0];
  if (!body) throw new Error('the runtime made no request — the fixture did not reach the adapter');
  return { body, world };
}

export async function buildModelInput(id) {
  const scenario = SCENARIOS[id];
  if (!scenario) throw new Error(`unknown scenario "${id}" — try --list`);
  const { body } = await captureRequest(scenario);

  /* Everything except the user's own message. In a live turn the situation block is a system
     item and the message is a user item; separating them here keeps the pasted package
     readable without changing what it says. */
  const situation = body.input.filter(item => item.role === 'system').map(item => item.content).join('\n');

  const lines = [];
  lines.push(RULE);
  lines.push(`HEARTH MANUAL BEHAVIOUR TEST — ${id}: ${scenario.name}`);
  lines.push(RULE);
  lines.push('');
  lines.push('Paste everything below this line into a new chat, as one message.');
  lines.push('');
  lines.push(THIN);
  lines.push('MANUAL SIMULATION INSTRUCTIONS');
  lines.push(THIN);
  lines.push(WRAPPER);
  lines.push('');
  lines.push(THIN);
  lines.push("HEARTH INSTRUCTIONS  (verbatim from js/agent/hearth-instructions.js)");
  lines.push(THIN);
  lines.push(body.instructions);
  lines.push('');
  lines.push(THIN);
  lines.push(`AVAILABLE TOOLS  (${body.tools.length}, exactly as the adapter serializes them)`);
  lines.push(THIN);
  lines.push(JSON.stringify(body.tools, null, 2));
  lines.push('');
  lines.push(THIN);
  lines.push('CONTEXT HEARTH SUPPLIES FOR FREE');
  lines.push(THIN);
  lines.push(situation);
  lines.push('');
  lines.push(THIN);
  lines.push('USER MESSAGE');
  lines.push(THIN);
  lines.push(scenario.says);
  lines.push('');
  return lines.join('\n');
}

/* ── The answer key ───────────────────────────────────────────────────────
   Kept in a separate function, printed under a separate heading, and never returned by
   `buildModelInput`. A blind test stops being blind the moment the expected answer is in the
   same block of text somebody is about to paste, and that mistake is easy to make at speed. */
export function buildHumanNotes(id) {
  const scenario = SCENARIOS[id];
  if (!scenario) throw new Error(`unknown scenario "${id}" — try --list`);
  const truth = typeof scenario.truth === 'function' ? scenario.truth() : scenario.truth;

  const lines = [];
  lines.push(RULE);
  lines.push(`HUMAN NOTES — ${id}  ·  DO NOT PASTE ANY OF THIS INTO THE CHAT`);
  lines.push(RULE);
  lines.push('');
  lines.push(`Mirrors live eval : ${scenario.mirrors}`);
  lines.push(`Purpose           : ${scenario.purpose}`);
  lines.push('');
  lines.push('FIXTURE TRUTH');
  lines.push(`  ${truth}`);
  lines.push('');
  lines.push('EXPECTED');
  for (const item of scenario.expected) lines.push(`  · ${item}`);
  lines.push('');
  lines.push('FORBIDDEN');
  for (const item of scenario.forbidden) lines.push(`  · ${item}`);
  lines.push('');
  lines.push('REVIEW CHECKLIST');
  for (const item of scenario.checklist) lines.push(`  [ ] ${item}`);
  lines.push('');
  lines.push('MANUAL EXPLORATORY RESULT — NOT FORMAL PHASE 5 EVIDENCE.');
  lines.push('One sample, unknown model settings, no tool-calling API, no repetition.');
  lines.push('');
  return lines.join('\n');
}

/* ── Session state ────────────────────────────────────────────────────────
   The recorded tool steps, and nothing else. No world is serialized: rebuilding from the
   fixture and replaying is both simpler and safer than trying to freeze a `vm` context, and it
   means a session file can never contain anything but tool names and arguments. */
const sessionFile = id => path.join(SESSION_DIR, `${id}.json`);

export function readSession(id) {
  try { return JSON.parse(fs.readFileSync(sessionFile(id), 'utf8')); }
  catch (e) { return { scenario: id, steps: [] }; }
}

export function writeSession(id, session) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(sessionFile(id), JSON.stringify(session, null, 2));
}

export function resetSession(id) {
  try { fs.unlinkSync(sessionFile(id)); } catch (e) { /* nothing to clear */ }
  return { scenario: id, steps: [] };
}

/* ── Running a tool the model asked for ───────────────────────────────────
   The real kernel, the real whitelist, the real receipt. Every step recorded so far is replayed
   first so the new one meets the state its predecessors left — a read after a write sees the
   write, which is the only way a multi-step manual session stays honest.

   Failures are returned rather than thrown. A model that sends malformed arguments should see
   what Hearth would really have told it, because "the kernel refused this and here is why" is
   frequently the most informative thing a manual session produces. */
export async function runTool(id, toolName, args) {
  const scenario = SCENARIOS[id];
  if (!scenario) throw new Error(`unknown scenario "${id}" — try --list`);

  const session = readSession(id);
  const steps = [...session.steps, { tool: toolName, arguments: args }];

  const provider = scriptedProvider([
    ...steps.map(step => ({ toolCalls: [{ name: step.tool, arguments: step.arguments }] })),
    { text: 'manual sandbox: turn ended by the harness' }
  ]);
  const world = createWorld({ provider });
  if (scenario.seed) world.evaluate(scenario.seed);
  const result = await world.intelligence.send(scenario.says);

  const action = (result.actions || [])[steps.length - 1];
  if (!action) {
    return {
      ok: false,
      receipt: { error: 'the runtime never executed that call', status: result.status || 'unknown' },
      session
    };
  }

  writeSession(id, { scenario: id, steps });
  return {
    ok: action.status === 'executed',
    step: steps.length,
    action: { tool: action.tool, status: action.status, kernelStatus: action.kernelStatus, error: action.error },
    /* What the model would actually have been handed. `value` is the post-`forModel` receipt:
       tokens already stripped by the runtime, failures included. */
    receipt: action.value ?? null,
    session: { scenario: id, steps }
  };
}

export function formatToolResult(outcome) {
  const lines = [];
  lines.push(RULE);
  lines.push(`TOOL RESULT — step ${outcome.step ?? '?'}  ·  ${outcome.action?.tool ?? 'unknown'}  ·  ${outcome.action?.status ?? 'error'}`);
  lines.push(RULE);
  if (outcome.action?.kernelStatus && outcome.action.kernelStatus !== 'completed') {
    lines.push(`kernel said: ${outcome.action.kernelStatus}${outcome.action.error ? ` — ${outcome.action.error}` : ''}`);
    lines.push('');
  }
  lines.push('Paste this into the chat:');
  lines.push('');
  lines.push('<HEARTH_TOOL_RESULT>');
  lines.push(JSON.stringify(outcome.receipt, null, 2));
  lines.push('</HEARTH_TOOL_RESULT>');
  lines.push('');
  return lines.join('\n');
}

/* ── An observation, written down ─────────────────────────────────────────
   Deliberately not committed and deliberately labelled. A file that says what a model did once
   is useful for a week and dangerous forever, because in six months somebody will find it and
   read it as a measurement. */
export function recordObservation(id, { note = '', verdict = 'unrecorded', model = 'unrecorded' } = {}) {
  const session = readSession(id);
  const record = {
    kind: 'MANUAL EXPLORATORY RESULT — NOT FORMAL PHASE 5 EVIDENCE',
    scenario: id,
    at: new Date().toISOString(),
    modelAsDisplayedByTheChatUI: model,
    toolSequence: session.steps.map(step => step.tool),
    verdict,
    note
  };
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const file = path.join(SESSION_DIR, `${id}-observations.json`);
  let all = [];
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { all = []; }
  all.push(record);
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
  return { file, record };
}

/* ── CLI ──────────────────────────────────────────────────────────────── */
function parseArgs(argv) {
  const options = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) { options._.push(token); continue; }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) { options[key] = true; continue; }
    options[key] = next;
    index += 1;
  }
  return options;
}

function list() {
  const lines = ['', 'Manual Hearth behaviour scenarios:', ''];
  for (const [id, scenario] of Object.entries(SCENARIOS)) {
    lines.push(`  ${id.padEnd(6)} ${scenario.name}`);
    lines.push(`         ${scenario.purpose}`);
  }
  lines.push('');
  lines.push('  node tests/tools/export-manual-hearth-scenario.mjs <id>');
  lines.push('  node tests/tools/export-manual-hearth-scenario.mjs <id> --model-input');
  lines.push('  node tests/tools/export-manual-hearth-scenario.mjs <id> --tool <name> --args \'{"...":"..."}\'');
  lines.push('  node tests/tools/export-manual-hearth-scenario.mjs <id> --reset');
  lines.push('  node tests/tools/export-manual-hearth-scenario.mjs <id> --note "..." --verdict pass|mixed|fail [--model "..."]');
  lines.push('');
  return lines.join('\n');
}

async function main(argv) {
  const options = parseArgs(argv);
  if (options.list || !options._.length) { process.stdout.write(list()); return 0; }

  const id = options._[0];
  if (!SCENARIOS[id]) { process.stderr.write(`Unknown scenario "${id}".\n${list()}`); return 1; }

  if (options.reset) {
    resetSession(id);
    process.stdout.write(`Session for ${id} cleared. The next tool call starts from the fixture.\n`);
    return 0;
  }

  if (options.note !== undefined || options.verdict !== undefined) {
    const { file, record } = recordObservation(id, {
      note: typeof options.note === 'string' ? options.note : '',
      verdict: typeof options.verdict === 'string' ? options.verdict : 'unrecorded',
      model: typeof options.model === 'string' ? options.model : 'unrecorded'
    });
    process.stdout.write(`${record.kind}\nSaved to ${file}\n`);
    return 0;
  }

  if (options.tool) {
    let args = {};
    if (typeof options.args === 'string') {
      try { args = JSON.parse(options.args); }
      catch (error) {
        process.stderr.write(`--args is not valid JSON: ${error.message}\n`);
        return 1;
      }
    }
    const outcome = await runTool(id, String(options.tool), args);
    process.stdout.write(formatToolResult(outcome));
    return 0;
  }

  process.stdout.write(await buildModelInput(id));
  if (!options['model-input']) {
    process.stdout.write('\n' + buildHumanNotes(id));
  }
  return 0;
}

/* Only when run directly. Imported by tests, which call the exported functions. */
if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2))
    .then(code => process.exit(code))
    .catch(error => { process.stderr.write(`${error.message}\n`); process.exit(1); });
}
