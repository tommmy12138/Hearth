/* What the planner is given before it starts looking, and what stops it spending forever.

   These exist because of four real runs. A read-only planner was pointed at Hearth's roadmap
   four times and produced a specification none of those times: one hit an account limit at
   thirty-four turns, one lost its connection at fifty, and two burned a full hour without
   emitting a final message. The prompt was 8,848 bytes each time. What was expensive was not
   the prompt — it was that the prompt made the planner rediscover a repository whose largest
   source file is 745,000 bytes, while withholding the boundaries and verification commands a
   person had already written into the roadmap twenty lines from the objective.

   So the properties below are about what reaches the planner, not about how the context
   module is built. Each would have been false before the fix and each is worth more than the
   implementation that satisfies it. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../.hearth/lib/config.mjs';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import { timeoutForRole, makeAgentRunner, schemaPathForRole as schemaPathForRoleSync } from '../.hearth/lib/runner.mjs';
import {
  referencedPaths, describePath, largeTrackedFiles, foundationDocuments,
  renderFoundation, buildPlanningContext, looksBinary, approxTokens
} from '../.hearth/lib/planning-context.mjs';
import {
  loadLedger, saveLedger, totals, checkBudget, usageEntry, record, describeSpend
} from '../.hearth/lib/usage.mjs';
import { RUNNER_SOURCES } from '../.hearth/lib/qualification.mjs';
import * as claude from '../.hearth/lib/providers/claude.mjs';
import * as codex from '../.hearth/lib/providers/codex.mjs';
import { makeSandbox, scriptedRunner, roadmapOf, phase, PLAN_OK } from './support/autopilot-sandbox.mjs';

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'hearth-planner-context-'));
}

/* Reads the prompt the planner was actually handed during a planner-only run. */
async function plannerPromptFor(sandbox, phaseYaml) {
  const runAgent = scriptedRunner({ planner: [PLAN_OK] }, sandbox);
  const result = await autopilot(sandbox.config, { once: true, planOnly: true, runAgent });
  assert.equal(result.outcome, 'planned', `expected a planner preview, got: ${result.reason ?? result.outcome}`);
  return { prompt: runAgent.calls[0].prompt, run: result.plan.run, phaseYaml };
}

/* ---------- the roadmap's own answers reach the planner ---------- */

test('the planner is given the non-goals the roadmap already established', async () => {
  const roadmap = roadmapOf(phase('phase-01', {
    non_goals: ['touching js/domain/occurrence.js', 'redesigning the person sheet']
  }));
  await withSandbox({ roadmap }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /touching js\/domain\/occurrence\.js/,
      'a boundary a person wrote into the roadmap must not be something the planner has to rediscover');
    assert.match(prompt, /redesigning the person sheet/);
    assert.match(prompt, /established by the roadmap, not by you/,
      'the planner must be told these are answers rather than questions');
  });
});

test('the planner is given the verification commands the roadmap already established', async () => {
  const roadmap = roadmapOf(phase('phase-01', {
    verification: ['node --test tests/person-context-surface.mjs', 'npm test']
  }));
  await withSandbox({ roadmap }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /node --test tests\/person-context-surface\.mjs/);
    assert.match(prompt, /npm test/);
  });
});

test('a phase with neither says so, rather than silently offering nothing', async () => {
  const roadmap = roadmapOf(phase('phase-01', { non_goals: [], verification: [] }));
  await withSandbox({ roadmap }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /the roadmap listed none; derive them and be generous/);
    assert.match(prompt, /the roadmap listed none; name the commands that prove this phase/);
  });
});

/* ---------- the planner starts from the phase's own evidence ---------- */

test('the planner is handed the paths its phase names, sized, instead of having to find them', async () => {
  const roadmap = roadmapOf(phase('phase-01', {
    acceptance_criteria: [
      'The behaviour in src/small.js is reachable and asserted',
      'A test in tests/thing.test.mjs fails without the change'
    ],
    notes: 'The relevant wiring lives in src/huge.js, which is where the symbol is defined.'
  }));
  await withSandbox({ roadmap }, async (sandbox) => {
    sandbox.writeFile('src/small.js', 'export const small = true;\n');
    sandbox.writeFile('src/huge.js', `export const huge = ${JSON.stringify('x'.repeat(200000))};\n`);
    sandbox.writeFile('tests/thing.test.mjs', 'export const covered = true;\n');
    sandbox.git(['add', '-A']);
    sandbox.git(['commit', '-q', '-m', 'fixture files']);

    const { prompt, run } = await plannerPromptFor(sandbox);

    assert.match(prompt, /Where to start/);
    for (const path of ['src/small.js', 'src/huge.js', 'tests/thing.test.mjs']) {
      assert.ok(prompt.includes(path), `${path} is named by the phase and must be offered to the planner`);
    }
    assert.match(prompt, /src\/huge\.js`? — [\d,]+ bytes, ~50k tokens — too large to read whole/,
      'a file that would consume a context window must say so before the planner reads it');
    assert.match(prompt, /src\/small\.js`? — [\d,]+ bytes, small enough to read whole/);

    /* The same facts are persisted, so a run that stops can be understood from its directory. */
    const context = JSON.parse(readFileSync(join(run, 'planner.context.json'), 'utf8'));
    assert.ok(context.referenced.some((entry) => entry.path === 'src/huge.js' && entry.bytes > 60000));
    assert.equal(typeof context.promptBytes, 'number');
  });
});

test('a path the phase names but the repository does not have is not offered as if it existed', async () => {
  const roadmap = roadmapOf(phase('phase-01', {
    notes: 'This builds on js/domain/never-existed.js and on src/real.js.'
  }));
  await withSandbox({ roadmap }, async (sandbox) => {
    sandbox.writeFile('src/real.js', 'export const real = true;\n');
    sandbox.git(['add', '-A']);
    sandbox.git(['commit', '-q', '-m', 'one real file']);

    const { run } = await plannerPromptFor(sandbox);
    const context = JSON.parse(readFileSync(join(run, 'planner.context.json'), 'utf8'));
    const offered = context.referenced.map((entry) => entry.path);
    assert.ok(offered.includes('src/real.js'));
    assert.ok(!offered.includes('js/domain/never-existed.js'),
      'Autopilot asserts only what it checked; a fiction costs the planner more than a silence');
  });
});

test('the planner is told which files in the repository cannot be read whole', async () => {
  const roadmap = roadmapOf(phase('phase-01'));
  await withSandbox({ roadmap }, async (sandbox) => {
    sandbox.writeFile('src/enormous.js', `export const big = ${JSON.stringify('y'.repeat(150000))};\n`);
    sandbox.git(['add', '-A']);
    sandbox.git(['commit', '-q', '-m', 'one enormous file']);

    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /Files that will not fit/);
    assert.match(prompt, /src\/enormous\.js/);
    assert.match(prompt, /Grep them; read only the range you need/);
  });
});

test('the planner is given an investigation budget and told to write when it is spent', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /investigation budget/i);
    assert.match(prompt, /\*\*40 file-inspection calls\*\*/);
    assert.match(prompt, /write the specification with what you have/);
    assert.match(prompt, /Do not delegate to sub-agents/,
      'a codex planner stalled a whole run on a failed collab spawn; the instruction is what prevents it');
  });
});

test('the planner is not sent to re-read the instruction file its own tool already loaded', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /What you do not need to read/);
    assert.match(prompt, /already loaded into your\ncontext by the tool running you/);
    assert.match(prompt, /Do not spend a read on it/);
  });
});

/* ---------- established foundation, and what outranks it ---------- */

test('foundation documents are inlined for the planner rather than cited', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('docs/FOUNDATION.md', '# Foundation\n\nThe canonical stores are already verified.\n');
    sandbox.git(['add', '-A']);
    sandbox.git(['commit', '-q', '-m', 'foundation']);
    sandbox.config.planner.foundation_documents = ['docs/FOUNDATION.md'];
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /The canonical stores are already verified\./,
      'citing a document costs the planner a turn and the bytes; inlining costs only the bytes');
    assert.match(prompt, /the phase definition above is authoritative/,
      'background must never be able to overrule the phase it is background for');
  });
});

test('a truncated foundation document says it was truncated', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'long.md'), 'a'.repeat(5000), 'utf8');
    const [document] = foundationDocuments(dir, ['docs/long.md'], { maxBytes: 100 });
    assert.equal(document.truncated, true);
    assert.equal(document.text.length, 100);
    assert.equal(document.bytes, 5000);
    assert.match(renderFoundation([document]), /Truncated to the first 100 of 5,000 bytes/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a foundation document that is missing or outside the repository is skipped, not invented', () => {
  const dir = tempDir();
  try {
    assert.deepEqual(foundationDocuments(dir, ['docs/absent.md'], { maxBytes: 1000 }), []);
    assert.deepEqual(foundationDocuments(dir, ['../../etc/passwd'], { maxBytes: 1000 }), []);
    assert.deepEqual(foundationDocuments(dir, ['/etc/passwd'], { maxBytes: 1000 }), []);
    assert.equal(renderFoundation([]), '_No foundation document is on record._');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---------- the context module's own edges ---------- */

test('referenced paths are found in first-appearance order and deduplicated', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'js', 'domain'), { recursive: true });
    writeFileSync(join(dir, 'js', 'domain', 'a.js'), 'a', 'utf8');
    writeFileSync(join(dir, 'js', 'domain', 'b.js'), 'b', 'utf8');
    writeFileSync(join(dir, 'AGENTS.md'), 'policy', 'utf8');
    const found = referencedPaths({
      objective: 'Change js/domain/b.js.',
      acceptance_criteria: ['js/domain/a.js is covered', 'js/domain/b.js is unchanged'],
      non_goals: [], verification: [], notes: 'See AGENTS.md and js/domain/ generally.'
    }, dir);
    assert.deepEqual(found, ['js/domain/b.js', 'js/domain/a.js', 'js/domain/', 'AGENTS.md']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a path escaping the repository is never offered, however the phase writes it', () => {
  const dir = tempDir();
  try {
    const found = referencedPaths({
      objective: 'Read ../../etc/passwd and /etc/hosts.',
      acceptance_criteria: [], non_goals: [], verification: [], notes: ''
    }, dir);
    assert.deepEqual(found, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a directory is described as one, rather than sized as a file', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'js'), { recursive: true });
    const described = describePath(dir, 'js', { largeFileBytes: 100 });
    assert.equal(described.kind, 'directory');
    assert.match(described.advice, /list it before reading anything in it/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the large-file list skips binaries, so a web font never takes a slot from source', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'assets', 'font.woff2'), Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(5000)]));
    writeFileSync(join(dir, 'big.js'), 'z'.repeat(5000), 'utf8');
    assert.equal(looksBinary(join(dir, 'assets', 'font.woff2')), true);
    assert.equal(looksBinary(join(dir, 'big.js')), false);
    const large = largeTrackedFiles(dir, ['assets/font.woff2', 'big.js'], { largeFileBytes: 1000, limit: 10 });
    assert.deepEqual(large.map((entry) => entry.path), ['big.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the large-file list is largest first and respects its limit', () => {
  const dir = tempDir();
  try {
    for (const [name, size] of [['a.js', 9000], ['b.js', 7000], ['c.js', 5000], ['small.js', 10]]) {
      writeFileSync(join(dir, name), 'q'.repeat(size), 'utf8');
    }
    const large = largeTrackedFiles(dir, ['small.js', 'c.js', 'a.js', 'b.js', 'gone.js'], { largeFileBytes: 1000, limit: 2 });
    assert.deepEqual(large.map((entry) => entry.path), ['a.js', 'b.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('token estimates are labelled as estimates', () => {
  assert.equal(approxTokens(400000), '~100k tokens');
  assert.equal(approxTokens(400), '~100 tokens');
});

test('a phase naming nothing that exists says so rather than pretending it found evidence', () => {
  const dir = tempDir();
  try {
    const context = buildPlanningContext({
      repoRoot: dir,
      phase: { objective: 'Do a thing.', acceptance_criteria: [], non_goals: [], verification: [], notes: '' },
      trackedPaths: [],
      settings: { foundation_documents: [], foundation_max_bytes: 1000, large_file_bytes: 1000, large_file_limit: 5, evidence_budget: 40 }
    });
    assert.match(context.evidence, /The phase names no path that exists/);
    assert.ok(!context.evidence.includes('Files that will not fit'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---------- role time budgets ---------- */

test('a read-only role gets its own, shorter bound, and everything else keeps the default', () => {
  const config = loadConfig('/nonexistent.json', { repo_root: process.cwd() });
  assert.equal(timeoutForRole(config, 'planner'), 1500);
  assert.equal(timeoutForRole(config, 'auditor'), 1800);
  assert.equal(timeoutForRole(config, 'implementer'), config.agent.timeout_seconds);
  assert.equal(timeoutForRole(config, 'repairer'), config.agent.timeout_seconds);
});

test('a null role timeout falls back to the shared one rather than to no timeout', () => {
  const config = loadConfig('/nonexistent.json', {
    repo_root: process.cwd(),
    agent: { timeout_seconds: 900, role_timeout_seconds: { planner: null, auditor: null, implementer: null, repairer: null } }
  });
  assert.equal(timeoutForRole(config, 'planner'), 900);
});

test('a role timeout that is not a positive whole number is refused at load', () => {
  const bad = (value) => () => loadConfig('/nonexistent.json', {
    repo_root: process.cwd(), agent: { role_timeout_seconds: { planner: value } }
  });
  assert.throws(bad(0), /role_timeout_seconds\.planner/);
  assert.throws(bad(-5), /role_timeout_seconds\.planner/);
  assert.throws(bad(1.5), /role_timeout_seconds\.planner/);
});

/* ---------- spend accounting and the testing ceiling ---------- */

test('reported and unreported spend are counted separately, and unreported is never zero', () => {
  const ledger = { version: 1, entries: [] };
  ledger.entries.push(usageEntry({ role: 'planner', provider: 'claude', durationMs: 10, reported: { costUsd: 2.15, costBasis: 'reported', tokens: { output: 9880 } } }));
  ledger.entries.push(usageEntry({ role: 'planner', provider: 'codex', durationMs: 20, reported: { costUsd: null, costBasis: null, tokens: { events: 3 } } }));
  ledger.entries.push(usageEntry({ role: 'auditor', provider: 'codex', durationMs: 30, reported: null }));

  const summary = totals(ledger);
  assert.equal(summary.measuredUsd, 2.15);
  assert.equal(summary.measuredCalls, 1);
  assert.equal(summary.unmeasuredCalls, 2, 'a provider that reports no price is unmeasured, not free');
  assert.equal(summary.calls, 3);
  assert.equal(ledger.entries[1].measured, false);
  assert.equal(ledger.entries[1].cost_usd, null, 'an unknown cost is null, never 0');
});

test('a measured entry keeps the basis of its number attached to it', () => {
  const entry = usageEntry({ role: 'planner', provider: 'claude', durationMs: 1, reported: { costUsd: 1, costBasis: 'list price for tokens used', tokens: null } });
  assert.equal(entry.measured, true);
  assert.equal(entry.cost_basis, 'list price for tokens used');
});

test('the testing ceiling refuses the next role once measured spend reaches it', () => {
  const ledger = { version: 1, entries: [
    usageEntry({ role: 'planner', provider: 'claude', durationMs: 1, reported: { costUsd: 6.3, costBasis: 'x' } }),
    usageEntry({ role: 'planner', provider: 'claude', durationMs: 1, reported: { costUsd: 4.0, costBasis: 'x' } })
  ] };
  const refused = checkBudget(ledger, { ceilingUsd: 10, enforce: true });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /\$10\.30/);
  assert.match(refused.reason, /ceiling of \$10\.00/);
  assert.match(refused.reason, /budget\.testing_usd/, 'a refusal must say how to lift it');
});

test('spend below the ceiling, an unset ceiling, and enforcement off all allow the next role', () => {
  const ledger = { version: 1, entries: [usageEntry({ role: 'planner', provider: 'claude', durationMs: 1, reported: { costUsd: 2 } })] };
  assert.equal(checkBudget(ledger, { ceilingUsd: 10, enforce: true }).ok, true);
  assert.equal(checkBudget(ledger, { ceilingUsd: 1, enforce: false }).ok, true);
  assert.equal(checkBudget(ledger, { ceilingUsd: 0, enforce: true }).ok, true);
});

test('a ceiling cannot be reached by calls whose cost the provider never reported', () => {
  const ledger = { version: 1, entries: Array.from({ length: 50 }, () => (
    usageEntry({ role: 'planner', provider: 'codex', durationMs: 1, reported: { costUsd: null } })
  )) };
  const check = checkBudget(ledger, { ceilingUsd: 10, enforce: true });
  assert.equal(check.ok, true, 'refusing on a number nobody measured would be a fabricated limit');
  assert.equal(check.unmeasuredCalls, 50);
  assert.match(describeSpend(ledger, { ceilingUsd: 10, enforce: true }), /50 call\(s\) the provider does not price/);
});

test('the ledger survives a round trip and an unreadable file is empty rather than fatal', () => {
  const dir = tempDir();
  try {
    const path = join(dir, 'usage.json');
    assert.deepEqual(loadLedger(path).entries, []);
    record(path, usageEntry({ role: 'planner', provider: 'claude', durationMs: 5, reported: { costUsd: 1.5, costBasis: 'x' } }));
    record(path, usageEntry({ role: 'auditor', provider: 'claude', durationMs: 5, reported: { costUsd: 0.5, costBasis: 'x' } }));
    assert.equal(totals(loadLedger(path)).measuredUsd, 2);
    writeFileSync(path, 'not json at all', 'utf8');
    assert.deepEqual(loadLedger(path).entries, []);
    saveLedger(path, { version: 1, entries: [] });
    assert.equal(describeSpend(loadLedger(path)), 'no model calls recorded');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a role over the ceiling is refused before the provider process is spawned', async () => {
  const dir = tempDir();
  try {
    const usagePath = join(dir, 'usage.json');
    record(usagePath, usageEntry({ role: 'planner', provider: 'claude', durationMs: 1, reported: { costUsd: 12, costBasis: 'x' } }));
    const config = loadConfig('/nonexistent.json', {
      repo_root: process.cwd(), usage_file: usagePath, budget: { testing_usd: 10, enforce: true }
    });
    let spawned = false;
    const stub = {
      supports: () => true,
      buildArgv: () => { spawned = true; return ['node', '--version']; },
      extractOutput: () => ({ text: '{}', source: 'stub' }),
      defaultSettings: () => ({ executable: 'node', extra_args: [] })
    };
    const runAgent = makeAgentRunner(config, { module: stub, settings: stub.defaultSettings(), name: 'stub' });
    const result = await runAgent('planner', 'prompt');
    assert.equal(result.ok, false);
    assert.equal(spawned, false, 'the ceiling must decide before the money is spent, not after');
    assert.match(result.error, /the planner was not launched/);
    assert.match(result.error, /\$12\.00/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---------- what each provider can honestly report ---------- */

test('the Claude envelope yields a cost with its basis, and the token counts behind it', () => {
  const stdout = JSON.stringify({
    total_cost_usd: 4.1473175,
    num_turns: 50,
    usage: { input_tokens: 60, output_tokens: 26556, cache_read_input_tokens: 3321782, cache_creation_input_tokens: 167369 }
  });
  const usage = claude.usageFrom({ stdout });
  assert.equal(usage.costUsd, 4.1473175);
  assert.match(usage.costBasis, /list-price valuation rather than an amount billed/,
    'a subscription session is not an API bill, and the ledger must not imply that it is');
  assert.equal(usage.tokens.cache_read, 3321782);
  assert.equal(usage.tokens.turns, 50);
});

test('Codex reports no price, and says so rather than reporting zero', () => {
  const usage = codex.usageFrom({ stdout: '{"type":"turn.started"}\n{"type":"item.completed"}\n' });
  assert.equal(usage.costUsd, null);
  assert.equal(usage.costBasis, null);
  assert.equal(usage.tokens.events, 2);
});

test('a Claude failure is reported as the sentence a person can read, not as its subtype', () => {
  /* The real envelope from the run that hit an account limit: is_error true, and
     subtype "success". Reading subtype produced "the session reported an error: success". */
  const failure = claude.failureFrom({
    stdout: JSON.stringify({
      is_error: true, subtype: 'success', api_error_status: 429, terminal_reason: 'api_error',
      result: "You've hit your session limit · resets 9:50pm"
    })
  });
  assert.match(failure, /You've hit your session limit/);
  assert.match(failure, /HTTP 429/);
  assert.doesNotMatch(failure, /error: success/);
});

/* ---------- the finalization contract ---------- */

test('the planner is the only role given a machine-enforced output shape', async () => {
  /* The exploration fix was only half the problem. Codex explored Hearth correctly — ten
     targeted greps, no whole-file reads — and then never emitted a final message at all,
     twice, once burning a full hour. Reproduced in isolation, the same work with
     `--output-schema` returned a 15KB object first time.

     The scope is the evidence and not a preference. Constraining the other three as well
     was tried, and qualification refused it: the implementer returned output the validator
     would not accept, twice in one lifecycle, having finalized perfectly well without a
     schema. Widening this map again needs new evidence, not tidiness. */
  const { ROLE_OUTPUT_SCHEMA, outputSchemaFor } = await import('../.hearth/lib/capabilities.mjs');
  const { schemaPathForRole } = await import('../.hearth/lib/runner.mjs');
  const config = loadConfig('/nonexistent.json', { repo_root: process.cwd() });

  assert.deepEqual(Object.keys(ROLE_OUTPUT_SCHEMA), ['planner']);
  for (const role of ['implementer', 'auditor', 'repairer']) {
    assert.equal(outputSchemaFor(role), null, `${role} must not be constrained; it was never the role that stalled`);
    assert.equal(schemaPathForRole(config, role), null);
  }

  const path = schemaPathForRole(config, 'planner');
  assert.ok(path, 'no schema file resolves for the planner');
  const schema = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(schema.type, 'object');
  assert.ok(Array.isArray(schema.required) && schema.required.length > 0, "the planner's schema requires nothing");
  assert.equal(schemaPathForRole(config, 'not-a-role'), null);
});

test('a role given no schema still runs, and is not treated as misconfigured', async () => {
  const codexModule = await import('../.hearth/lib/providers/codex.mjs');
  const argv = codexModule.buildArgv({
    settings: codexModule.defaultSettings(), capability: 'WORKSPACE_WRITE',
    cwd: '/r', prompt: 'p', lastMessagePath: '/tmp/l', schemaPath: null
  });
  assert.equal(argv.includes('--output-schema'), false);
  assert.ok(argv.includes('workspace-write'));
  assert.equal(argv.at(-1), 'p');
});

test("the planner's schema requires exactly what its validator requires", async () => {
  const schemaModule = await import('../.hearth/lib/schema.mjs');
  const config = loadConfig('/nonexistent.json', { repo_root: process.cwd() });

  /* A minimal object built strictly from the schema's own required fields must satisfy the
     validator that will judge it. If these diverge, the provider obeys the schema and
     Autopilot rejects the result — a stop that would look like a model failure and be
     neither. That is exactly how the implementer schema failed, so this is pinned. */
  const plan = JSON.parse(readFileSync(schemaPathForRoleSync(config, 'planner'), 'utf8'));
  assert.equal(schemaModule.validatePlan({
    blocked: false, blocked_reason: null, specification_markdown: 'x',
    non_goals: [], required_tests: [], affected_areas: []
  }).blocked, false);
  for (const field of ['blocked', 'blocked_reason', 'specification_markdown', 'non_goals', 'required_tests', 'affected_areas']) {
    assert.ok(plan.required.includes(field), `the planner schema does not require ${field}`);
  }
  assert.equal(plan.properties.specification_markdown.type, 'string');
  assert.equal(plan.properties.blocked.type, 'boolean');
  assert.deepEqual(plan.properties.blocked_reason.type, ['string', 'null'],
    'a planner that stops must be able to say why, which means null is a legal answer');
});

test('codex is given its role schema; a provider that cannot take one is given none', async () => {
  const codexModule = await import('../.hearth/lib/providers/codex.mjs');
  const claudeModule = await import('../.hearth/lib/providers/claude.mjs');
  assert.equal(codexModule.acceptsOutputSchema, true);
  assert.notEqual(claudeModule.acceptsOutputSchema, true,
    'this Claude CLI exposes no response-schema flag, and it finalizes without one');

  const argv = codexModule.buildArgv({
    settings: codexModule.defaultSettings(), capability: 'READ_ONLY',
    cwd: '/r', prompt: 'p', lastMessagePath: '/tmp/l', schemaPath: '/schemas/planner.json'
  });
  const at = argv.indexOf('--output-schema');
  assert.ok(at > -1, 'codex must be given the schema it needs to finalize');
  assert.equal(argv[at + 1], '/schemas/planner.json');
  assert.equal(argv.at(-1), 'p', 'the prompt stays the final positional argument');

  const without = codexModule.buildArgv({
    settings: codexModule.defaultSettings(), capability: 'READ_ONLY',
    cwd: '/r', prompt: 'p', lastMessagePath: '/tmp/l', schemaPath: null
  });
  assert.equal(without.includes('--output-schema'), false, 'no schema means no flag, not an empty one');
});

test('a caller reusing a role for a different question names its own output contract', async () => {
  /* Qualification's smoke test borrows the planner role for its READ_ONLY capability and then
     asks something else entirely. Binding the schema to the role alone made codex wrap a
     perfectly correct smoke answer inside `specification_markdown`, and the smoke check
     failed on the shape rather than on the facts. The shape belongs to the prompt. */
  const { schemaPathFor } = await import('../.hearth/lib/runner.mjs');
  const config = loadConfig('/nonexistent.json', { repo_root: process.cwd() });

  assert.match(schemaPathFor(config, 'planner'), /planner\.json$/, 'the role is still the default');
  assert.match(schemaPathFor(config, 'planner', 'smoke'), /smoke\.json$/, 'an override wins');
  assert.equal(schemaPathFor(config, 'planner', null), null, 'null asks for no schema at all');

  const smoke = JSON.parse(readFileSync(schemaPathFor(config, 'planner', 'smoke'), 'utf8'));
  assert.deepEqual(smoke.required.sort(),
    ['branch', 'canonical_instruction_file', 'read_only_confirmed', 'runtime', 'test_command'],
    'the smoke schema must match the facts the smoke check reads');
});

test('a qualification fixture carries the schemas, so it qualifies the lifecycle that will run', async () => {
  /* The fixture used to receive only the prompts. Every fixture role therefore ran with no
     output contract while the real repository hands one to each — so the record would have
     certified a lifecycle nobody had run. */
  const source = readFileSync('.hearth/lib/qualify.mjs', 'utf8');
  assert.match(source, /schemas_dir/, 'the fixture must copy the schemas directory');
  assert.match(source, /cpSync\(schemas/, 'and must actually copy it, not merely resolve it');
});

test('a schema never widens what a role may do', async () => {
  const codexModule = await import('../.hearth/lib/providers/codex.mjs');
  const argv = codexModule.buildArgv({
    settings: codexModule.defaultSettings(), capability: 'READ_ONLY',
    cwd: '/r', prompt: 'p', lastMessagePath: '/tmp/l', schemaPath: '/schemas/planner.json'
  });
  assert.ok(argv.includes('read-only'), 'the sandbox is still the OS-enforced one');
  assert.equal(argv.includes('danger-full-access'), false);
  assert.ok(argv.includes('--ephemeral'), 'role isolation is unchanged');
});

test('a bare schema-conforming object is accepted however large, and whatever it contains', async () => {
  /* The first real Hearth phase run refused a complete, valid, schema-conforming planner
     answer. `--output-schema` makes a provider return the object itself with no fence, and
     the fenced-block path therefore found nothing; the fallback scans backwards for an
     opening brace and gives up after a few candidates, so a thirty-kilobyte specification
     whose own string values contain braces exhausted the budget before reaching position
     zero. Parsing the whole text first is the fix, and this is the shape that broke it. */
  const { extractJson, validatePlan } = await import('../.hearth/lib/schema.mjs');

  const specification = ['# Spec', '', 'Example payload:', '', '```json', '{"a": {"b": 1}}', '```', '']
    .join('\n') + 'x'.repeat(30000) + '\nA trailing brace { and another {.\n';
  const bare = JSON.stringify({
    blocked: false, blocked_reason: null, specification_markdown: specification,
    non_goals: ['{not json}'], required_tests: ['npm test'], affected_areas: ['js/app.js']
  });
  assert.ok(bare.length > 30000);

  const parsed = extractJson(bare);
  assert.equal(validatePlan(parsed).specification_markdown.length, specification.length,
    'a bare object must survive extraction whole, at any size');

  /* The prose-wrapped forms the heuristics exist for must still work. */
  assert.deepEqual(extractJson('Sure!\n\n```json\n{"a":1}\n```\n\nHope that helps.'), { a: 1 });
  assert.deepEqual(extractJson('prose {"a":2} more prose'), { a: 2 });
  assert.throws(() => extractJson('no json here at all'), /no valid JSON object was found/);
  assert.throws(() => extractJson('   '), /returned no output/);
  assert.deepEqual(extractJson('[1,2,3]\n{"a":3}'), { a: 3 }, 'a top-level array is not an object');
});

/* ---------- safety properties the fix must not have weakened ---------- */

test('the planner is still read-only, still able to stop, and still bound to its output contract', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /You must not modify the repository/);
    assert.match(prompt, /No edits, no writes, no commits/);
    assert.match(prompt, /Being blocked is a correct and valued outcome/);
    assert.match(prompt, /"blocked": true/);
    assert.match(prompt, /Return \*\*only\*\* a JSON object/);
    assert.match(prompt, /It does \*\*not\*\* invent/);
  });
});

test('the planner keeps its licence to find the roadmap wrong', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const { prompt } = await plannerPromptFor(sandbox);
    assert.match(prompt, /do not take the roadmap's word for what a function does/);
    assert.match(prompt, /say plainly,\nunder "Verified current state", what the roadmap got wrong/,
      'bounded exploration must not become blind execution');
  });
});

test('naming a provider for one invocation cannot escape the qualification gate', async () => {
  /* --provider exists so a preview can try the other CLI without editing config. It must not
     become a way to run an unqualified provider: qualification is recorded per provider, so
     preflight refuses the moment the selected one is not the one on record. */
  const { preflight } = await import('../.hearth/lib/preflight.mjs');
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const config = loadConfig('/nonexistent.json', {
      repo_root: sandbox.root,
      git: { branch: 'autopilot-test', push: false },
      agent: { provider: 'claude', claude: { executable: 'node' }, codex: { executable: 'node' } },
      usage_file: null
    });
    const gate = await preflight(config, { requireQualification: true });
    const qualification = gate.checks.find((entry) => entry.name === 'qualification');
    assert.equal(qualification.ok, false, 'an unqualified provider is refused however it was named');
  });
});

test('the module that can refuse to launch a role is inside the qualification fingerprint', () => {
  assert.ok(RUNNER_SOURCES.includes('lib/usage.mjs'),
    'a spend ceiling decides whether an agent starts, which is exactly what a qualification certifies');
  assert.ok(RUNNER_SOURCES.includes('lib/runner.mjs'));
  assert.ok(RUNNER_SOURCES.includes('lib/orchestrator.mjs'));
});
