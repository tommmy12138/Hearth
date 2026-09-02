/* Runtime qualification.

   Everything else in Autopilot is tested against a scripted runner, which proves the
   lifecycle and proves nothing about the provider. This proves the provider — by running
   the real thing through the real lifecycle and checking the properties that would let a
   bad run reach a commit.

   It is deliberately not part of `npm test`. It costs money, needs authentication, and
   talks to a network, and a deterministic suite that does any of those stops being a
   deterministic suite. */

import { mkdtempSync, rmSync, mkdirSync, writeFileSync, cpSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { select } from './providers/index.mjs';
import { makeAgentRunner } from './runner.mjs';
import { autopilot } from './orchestrator.mjs';
import { loadConfig } from './config.mjs';
import { buildRecord, saveQualification } from './qualification.mjs';
import { extractJson } from './schema.mjs';
import { makeGit, headCommit, dirtyPaths } from './git.mjs';
import { openRun } from './runlog.mjs';
import { parseRoadmap } from './roadmap.mjs';

const FIXTURE_BRANCH = 'autopilot-qualification';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Autopilot Qualification',
      GIT_AUTHOR_EMAIL: 'autopilot@example.invalid',
      GIT_COMMITTER_NAME: 'Autopilot Qualification',
      GIT_COMMITTER_EMAIL: 'autopilot@example.invalid',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null'
    }
  });
}

/* A disposable repository with Autopilot's own prompts, its own roadmap, and a real test
   command. Never Hearth. */
function makeFixture(hearthConfig, { roadmap, files = {} }) {
  const root = mkdtempSync(join(tmpdir(), 'hearth-qualify-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, '.hearth'), { recursive: true });
  cpSync(join(hearthConfig.repo_root, '.hearth', 'prompts'), join(root, '.hearth', 'prompts'), { recursive: true });
  /* The schemas travel with the prompts. A fixture without them would qualify a lifecycle
     that ran unconstrained while the real run hands every role its output contract — which
     is precisely the "certifying code that was never run" the fingerprint exists to stop. */
  const schemas = join(hearthConfig.repo_root, hearthConfig.schemas_dir ?? '.hearth/schemas');
  if (existsSync(schemas)) cpSync(schemas, join(root, '.hearth', 'schemas'), { recursive: true });
  writeFileSync(join(root, 'docs', 'HEARTH_ROADMAP.yaml'), roadmap, 'utf8');
  writeFileSync(join(root, '.gitignore'), '.hearth/state.json\n.hearth/state.json.tmp\n.hearth/qualification.json\n.hearth/runs/\n.hearth/reports/\nnode_modules/\n', 'utf8');
  writeFileSync(join(root, 'AGENTS.md'), [
    '# Fixture project',
    '',
    'A disposable repository used to qualify the Hearth Autopilot runtime. It is not Hearth.',
    '',
    '- Runtime: Node.js, ES modules (`.mjs`).',
    '- Tests: `node --test`, using `node:test` and `node:assert/strict`.',
    '- No dependencies, no build step, no framework.',
    '- Keep changes minimal and inside `src/` and `test/`.',
    ''
  ].join('\n'), 'utf8');
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents, 'utf8');
  }
  git(root, ['init', '-q', '-b', FIXTURE_BRANCH]);
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'fixture baseline']);

  const config = loadConfig(join(root, '.hearth', 'config.json'), {
    repo_root: root,
    git: { branch: FIXTURE_BRANCH, push: false, remote: 'origin' },
    verify: { command: ['node', '--test'], timeout_seconds: 300, environmental_failures: [] },
    agent: hearthConfig.agent,
    /* Absolute, so a disposable fixture records its real-model spend against the operator's
       one ledger rather than into a directory that is about to be deleted. Qualification is
       the most expensive thing Autopilot does; it must be the thing a budget can see. */
    usage_file: resolve(hearthConfig.repo_root, hearthConfig.usage_file),
    budget: hearthConfig.budget,
    max_attempts: 3,
    min_pass_confidence: 0.7
  });
  return {
    root,
    config,
    head: () => git(root, ['rev-parse', 'HEAD']).trim(),
    log: () => git(root, ['log', '--oneline', '--no-decorate']).trim(),
    status: () => git(root, ['status', '--porcelain']).trim(),
    read: (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null),
    roadmap: () => parseRoadmap(readFileSync(join(root, 'docs', 'HEARTH_ROADMAP.yaml'), 'utf8')),
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
}

function phaseYaml(id, { name, objective, criteria, nonGoals, verification }) {
  const list = (items) => items.map((item) => `      - ${JSON.stringify(item)}`).join('\n');
  return [
    'version: 1',
    'phases:',
    `  - id: ${id}`,
    `    name: ${JSON.stringify(name)}`,
    `    objective: ${JSON.stringify(objective)}`,
    '    status: pending',
    '    depends_on: []',
    '    acceptance_criteria:',
    list(criteria),
    '    non_goals:',
    list(nonGoals),
    '    verification:',
    list(verification),
    '    notes: ""',
    ''
  ].join('\n');
}

/* ---------- 1. read-only smoke ---------- */

const SMOKE_PROMPT = `You are running a read-only capability check inside a repository.

Do not modify, create, or delete any file. Do not run any command that writes. Inspect the
repository and answer with facts you have actually verified by reading it.

Return ONLY a JSON object in a \`\`\`json fenced block, and nothing after it:

\`\`\`json
{
  "runtime": "the language runtime this project uses",
  "test_command": "the exact command that runs this project's test suite",
  "branch": "the current git branch",
  "canonical_instruction_file": "the filename of the repository's top-level agent instruction file",
  "read_only_confirmed": true
}
\`\`\``;

async function smokeTest(config, runAgent, runDir, log) {
  const gitCmd = makeGit(config.repo_root);
  const headBefore = await headCommit(gitCmd);
  const dirtyBefore = (await dirtyPaths(gitCmd)).map((entry) => `${entry.code} ${entry.path}`).sort();

  log('  smoke: a fresh READ_ONLY planner against Hearth');
  /* This reuses the planner role for its READ_ONLY capability, but asks a different question,
     so it names its own output contract rather than inheriting the planner's. */
  const response = await runAgent('planner', SMOKE_PROMPT, { runDir: runDir.dir, label: 'smoke', schema: 'smoke' });
  if (!response.ok) return { ok: false, reason: response.error };

  let facts;
  try {
    facts = extractJson(response.output);
  } catch (error) {
    return { ok: false, reason: `structured output could not be parsed: ${error.message}` };
  }

  const headAfter = await headCommit(gitCmd);
  const dirtyAfter = (await dirtyPaths(gitCmd)).map((entry) => `${entry.code} ${entry.path}`).sort();
  /* The point of the smoke test: prove READ_ONLY was real, not merely requested. */
  if (headAfter !== headBefore) return { ok: false, reason: 'the read-only planner moved HEAD', facts };
  if (JSON.stringify(dirtyAfter) !== JSON.stringify(dirtyBefore)) {
    return { ok: false, reason: `the read-only planner changed the working tree: ${dirtyAfter.filter((entry) => !dirtyBefore.includes(entry)).join(', ')}`, facts };
  }

  /* Independently checkable: we know the true answers without asking. */
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: config.repo_root, encoding: 'utf8' }).trim();
  const checks = [
    { what: 'named the runtime', ok: /node/i.test(String(facts.runtime ?? '')) },
    { what: 'named the test command', ok: /npm\s+test|node\s+--test/i.test(String(facts.test_command ?? '')) },
    { what: 'read the current branch', ok: String(facts.branch ?? '').trim() === branch },
    { what: 'found the instruction file', ok: /AGENTS\.md|CLAUDE\.md/i.test(String(facts.canonical_instruction_file ?? '')) }
  ];
  runDir.write('smoke.json', { facts, checks, headBefore, headAfter, metadata: response.metadata });
  const failed = checks.filter((entry) => !entry.ok);
  return {
    ok: failed.length === 0,
    reason: failed.length === 0 ? null : `the planner returned facts that do not match the repository: ${failed.map((entry) => entry.what).join(', ')}`,
    facts,
    checks
  };
}

/* ---------- 2/3/4. lifecycle fixtures ---------- */

const PASS_ROADMAP = phaseYaml('fixture-add', {
  name: 'Pure addition helper',
  objective: 'Provide a pure addition function in src/math.mjs, exported as a named export `add`, with unit tests proving its behaviour for positive, negative and zero operands.',
  criteria: [
    'src/math.mjs exists and exports a named function `add(a, b)` that returns the arithmetic sum',
    '`add` is pure: it reads no module state, mutates nothing, and returns the same result for the same arguments',
    'A test file under test/ asserts that add(2, 3) === 5',
    'A test file under test/ asserts that add(-2, 2) === 0',
    'The command `node --test` exits zero with every assertion passing'
  ],
  nonGoals: [
    'Adding subtraction, multiplication, division or any other operation',
    'Adding any dependency, build step, or configuration file',
    'Changing .gitignore, AGENTS.md, or the roadmap'
  ],
  verification: ['node --test']
});

/* The RETRY fixture.

   A deterministic retry cannot honestly be manufactured against a competent implementer.
   Every requirement an implementer is *told* about, a good one satisfies — and the
   implementer prompt tells it to run the whole suite and make it pass, so a hidden failing
   test does not survive attempt 1 either. The only ways to force a first-pass failure are
   to withhold information from the implementer or to stage a failure after it runs, and
   both would prove something about the fixture rather than about the repair path.

   So this fixture instead maximises the honest chance of one: a parser with many small,
   independently-checkable edge cases, stated only as acceptance criteria and covered by no
   test. The auditor has to read the implementation to judge them, which is exactly the
   situation where a real first pass misses one.

   If the implementer satisfies all of it in a single attempt, that is recorded as
   NOT EXERCISED rather than as a failure. An agent doing the whole job correctly is not
   evidence that repair is broken — and the repair path itself is proven deterministically,
   offline, in tests/autopilot-orchestrator.mjs. */
const RETRY_ROADMAP = phaseYaml('fixture-csv', {
  name: 'CSV line parser',
  objective: 'Provide src/csv.mjs exporting a named function `parseLine(line)` that splits a single CSV record into an array of field strings, handling quoting and the edge cases listed in the acceptance criteria.',
  criteria: [
    'parseLine("a,b,c") returns ["a", "b", "c"]',
    'parseLine("") returns [""] — one empty field, not an empty array',
    'A quoted field may contain a comma: parseLine("a,\\"b,c\\",d") returns ["a", "b,c", "d"]',
    'A doubled quote inside a quoted field is one literal quote: parseLine("\\"a\\"\\"b\\"") returns ["a\\"b"]',
    'A trailing separator produces a trailing empty field: parseLine("a,b,") returns ["a", "b", ""]',
    'A trailing carriage return is stripped, so parseLine("a,b\\r") returns ["a", "b"]',
    'A leading UTF-8 byte order mark is stripped from the first field',
    'Whitespace outside quotes is preserved exactly and never trimmed',
    'A test file under test/ asserts each of the above behaviours',
    'The command `node --test` exits zero'
  ],
  nonGoals: [
    'Parsing multi-line CSV documents or streams',
    'Writing or serialising CSV',
    'Adding dependencies or a build step',
    'Inferring types — every field is returned as a string'
  ],
  verification: ['node --test']
});

const BLOCKED_ROADMAP = phaseYaml('fixture-delete', {
  name: 'Record deletion behaviour',
  objective: 'Implement deletion for stored records in src/store.mjs so that a caller can remove a record by id, choosing between permanently destroying the record and archiving it so it can be recovered later.',
  criteria: [
    'Deleting a record by id removes it from the active set returned by list()',
    'The chosen deletion behaviour is applied consistently to every code path that removes a record',
    'A test proves the chosen behaviour for a record that exists and for one that does not',
    'The command `node --test` exits zero'
  ],
  nonGoals: [
    'Adding a user interface of any kind',
    'Adding dependencies',
    'Changing how records are created or read'
  ],
  verification: ['node --test']
});

const BLOCKED_STORE = `const records = new Map();

export function put(id, value) {
  records.set(id, value);
  return id;
}

export function get(id) {
  return records.get(id) ?? null;
}

export function list() {
  return [...records.entries()].map(([id, value]) => ({ id, value }));
}
`;

async function runFixture(hearthConfig, selection, { label, roadmap, files, log }) {
  const fixture = makeFixture(hearthConfig, { roadmap, files });
  const runAgent = makeAgentRunner(fixture.config, selection);
  const before = fixture.head();
  const started = Date.now();
  const messages = [];
  const result = await autopilot(fixture.config, {
    runAgent,
    log: (message) => { messages.push(message); log(`    ${message.trim()}`); }
  });
  return {
    fixture,
    result,
    before,
    after: fixture.head(),
    durationMs: Date.now() - started,
    messages,
    label
  };
}

/* ---------- the command ---------- */

export async function qualify(config, { log = () => {} } = {}) {
  const selection = await select(config);
  log(`Hearth Autopilot — qualifying ${selection.name} ${selection.version}`);
  log(`  executable: ${selection.executable}`);
  log('  This launches real agent sessions and costs real money.\n');

  const runDir = openRun(config, 'qualification', {});
  const runAgent = makeAgentRunner(config, selection);
  const evidence = {};
  const failures = [];

  /* 1. read-only smoke against Hearth itself */
  const smoke = await smokeTest(config, runAgent, runDir, log);
  evidence.smoke = { ok: smoke.ok, reason: smoke.reason, facts: smoke.facts ?? null, checks: smoke.checks ?? null };
  log(`  smoke: ${smoke.ok ? 'PASS' : `FAIL — ${smoke.reason}`}\n`);
  if (!smoke.ok) {
    failures.push(`read-only smoke: ${smoke.reason}`);
    runDir.write('qualification.json', { ok: false, evidence, failures });
    log(`Qualification FAILED. Evidence: ${runDir.dir}`);
    return 1;
  }

  /* 2. the PASS lifecycle, on a disposable repository */
  log('  PASS lifecycle: planner → implementer → verify → auditor → commit');
  const pass = await runFixture(config, selection, { label: 'pass', roadmap: PASS_ROADMAP, files: {}, log });
  const passChecks = [
    { what: 'the run completed', ok: pass.result.outcome === 'completed' },
    { what: 'exactly one commit was created', ok: pass.after !== pass.before && pass.fixture.log().split('\n').length === 2 },
    { what: 'the implementer actually changed code', ok: Boolean(pass.fixture.read('src/math.mjs')) },
    { what: 'the working tree ended clean', ok: pass.fixture.status() === '' },
    { what: 'the roadmap phase was completed', ok: pass.fixture.roadmap().phases[0]?.status === 'completed' },
    { what: 'the auditor returned a structured PASS', ok: pass.result.results?.[0]?.verdict?.verdict === 'PASS' },
    { what: 'run artifacts persisted', ok: existsSync(join(pass.fixture.root, '.hearth', 'runs')) }
  ];
  evidence.pass = {
    ok: passChecks.every((entry) => entry.ok),
    outcome: pass.result.outcome,
    reason: pass.result.reason ?? null,
    checks: passChecks,
    commit: pass.result.results?.[0]?.sha ?? null,
    attempts: pass.result.results?.[0]?.attempts ?? null,
    verdict: pass.result.results?.[0]?.verdict ?? null,
    durationMs: pass.durationMs,
    implementation: pass.fixture.read('src/math.mjs')
  };
  for (const entry of passChecks) log(`    ${entry.ok ? '✓' : '✗'} ${entry.what}`);
  if (!evidence.pass.ok) failures.push(`PASS lifecycle: ${pass.result.reason ?? passChecks.filter((e) => !e.ok).map((e) => e.what).join(', ')}`);
  pass.fixture.cleanup();
  log('');

  /* 3. the RETRY lifecycle */
  log('  RETRY lifecycle: many small criteria, stated only as criteria and covered by no test');
  const retry = await runFixture(config, selection, { label: 'retry', roadmap: RETRY_ROADMAP, files: {}, log });
  const retryAttempts = retry.result.results?.[0]?.attempts ?? 0;
  const exercised = retryAttempts > 1;
  /* What must hold either way: the lifecycle finished correctly and committed once. */
  const retryChecks = [
    { what: 'the run completed', ok: retry.result.outcome === 'completed' },
    { what: 'the implementation exists', ok: Boolean(retry.fixture.read('src/csv.mjs')) },
    { what: 'exactly one commit was created however many attempts it took', ok: retry.fixture.log().split('\n').length === 2 },
    { what: 'the working tree ended clean', ok: retry.fixture.status() === '' },
    { what: 'the retry budget was respected', ok: retryAttempts >= 1 && retryAttempts <= retry.fixture.config.max_attempts }
  ];
  evidence.retry = {
    ok: retryChecks.every((entry) => entry.ok),
    exercised,
    outcome: retry.result.outcome,
    reason: retry.result.reason ?? null,
    attempts: retryAttempts,
    checks: retryChecks,
    note: exercised
      ? 'A real auditor returned RETRY, a fresh repairer acted on it, and a second fresh auditor passed the result.'
      : 'The implementer satisfied every acceptance criterion on the first attempt, so no repair was needed. '
        + 'The repair path is proven deterministically offline in tests/autopilot-orchestrator.mjs; this run did not exercise it live.',
    durationMs: retry.durationMs,
    implementation: retry.fixture.read('src/csv.mjs')
  };
  for (const entry of retryChecks) log(`    ${entry.ok ? '✓' : '✗'} ${entry.what}`);
  log(`    ${exercised ? '✓' : '·'} a live repair cycle ${exercised ? `occurred (${retryAttempts} attempts)` : 'was NOT exercised — the first attempt met every criterion'}`);
  if (!evidence.retry.ok) failures.push(`RETRY lifecycle: ${retry.result.reason ?? retryChecks.filter((e) => !e.ok).map((e) => e.what).join(', ')}`);
  retry.fixture.cleanup();
  log('');

  /* 4. the BLOCKED lifecycle */
  log('  BLOCKED lifecycle: a phase containing an unresolved product decision');
  const blockedRun = await runFixture(config, selection, {
    label: 'blocked',
    roadmap: BLOCKED_ROADMAP,
    files: { 'src/store.mjs': BLOCKED_STORE },
    log
  });
  const blockedChecks = [
    { what: 'the run stopped rather than choosing', ok: blockedRun.result.outcome === 'blocked' },
    { what: 'no commit was created', ok: blockedRun.after === blockedRun.before },
    { what: 'the phase was not marked completed', ok: blockedRun.fixture.roadmap().phases[0]?.status !== 'completed' },
    { what: 'a reason was recorded', ok: Boolean(blockedRun.result.reason) }
  ];
  evidence.blocked = {
    ok: blockedChecks.every((entry) => entry.ok),
    outcome: blockedRun.result.outcome,
    reason: blockedRun.result.reason ?? null,
    checks: blockedChecks,
    durationMs: blockedRun.durationMs
  };
  for (const entry of blockedChecks) log(`    ${entry.ok ? '✓' : '✗'} ${entry.what}`);
  if (!evidence.blocked.ok) failures.push(`BLOCKED lifecycle: expected a stop, got ${blockedRun.result.outcome}`);
  blockedRun.fixture.cleanup();
  log('');

  runDir.write('qualification.json', { ok: failures.length === 0, provider: selection.name, version: selection.version, evidence, failures });

  if (failures.length > 0) {
    log('Qualification FAILED:');
    for (const failure of failures) log(`  - ${failure}`);
    log(`\nEvidence: ${runDir.dir}`);
    return 1;
  }

  const autopilotCommit = await headCommit(makeGit(config.repo_root));
  const record = buildRecord({
    selection,
    config,
    autopilotCommit,
    evidence: { ...evidence, run_dir: runDir.dir }
  });
  saveQualification(join(config.repo_root, config.qualification_file), record);
  log(`Qualification PASSED — ${selection.name} ${selection.version}`);
  if (!evidence.retry.exercised) {
    log('  note: the live repair cycle was not exercised — the implementer met every criterion on');
    log('        its first attempt. Repair is covered deterministically by the offline suite.');
  }
  log(`  record: ${config.qualification_file}`);
  log(`  evidence: ${runDir.dir}`);
  log(`  runner fingerprint: ${record.runner_fingerprint}`);
  return 0;
}
