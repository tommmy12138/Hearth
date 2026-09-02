/* The runtime layer: which agent gets launched, what it is allowed to do, and what happens
   when it fails.

   These tests never launch a real provider. Availability is probed by running an
   executable's version command, so a real binary that is definitely present (`node`) and a
   name that definitely is not stand in for installed and missing providers. That keeps the
   whole file deterministic, offline, and free. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, chmodSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../.hearth/lib/config.mjs';
import { detect, select, ProviderError, AUTO_PRIORITY } from '../.hearth/lib/providers/index.mjs';
import { makeAgentRunner } from '../.hearth/lib/runner.mjs';
import { READ_ONLY, WORKSPACE_WRITE, CapabilityError } from '../.hearth/lib/capabilities.mjs';
import { runnerFingerprint, checkQualification, saveQualification, buildRecord } from '../.hearth/lib/qualification.mjs';
import { preflight } from '../.hearth/lib/preflight.mjs';
import { lintFile, lintPhase, lintRoadmap } from '../.hearth/lib/lint.mjs';
import { parseRoadmap } from '../.hearth/lib/roadmap.mjs';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import { loadState, saveState } from '../.hearth/lib/state.mjs';
import {
  makeSandbox, scriptedRunner, roadmapOf, phase, PLAN_OK, REPORT_OK, AUDIT_PASS
} from './support/autopilot-sandbox.mjs';

const PRESENT = 'node';                       /* real, on PATH, answers --version */
const ABSENT = 'definitely-not-installed-xyz';

function configWith(agent, extra = {}) {
  return loadConfig('/nonexistent.json', { repo_root: process.cwd(), agent, ...extra });
}

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

/* ---------- provider detection and selection ---------- */

test('detection reports what is installed, by running it rather than guessing', async () => {
  const found = await detect(configWith({ codex: { executable: PRESENT }, claude: { executable: ABSENT } }));
  const codex = found.find((entry) => entry.name === 'codex');
  const claude = found.find((entry) => entry.name === 'claude');
  assert.equal(codex.available, true);
  assert.ok(codex.version, 'an available provider reports its version');
  assert.equal(claude.available, false);
  assert.match(claude.detail, /ENOENT|not found|spawn/i);
});

test('auto selection follows a documented priority when several are installed', async () => {
  assert.deepEqual(AUTO_PRIORITY, ['codex', 'claude'], 'codex first: its read-only mode is an OS sandbox, not an allowlist');
  const selection = await select(configWith({ codex: { executable: PRESENT }, claude: { executable: PRESENT } }));
  assert.equal(selection.name, 'codex');
  assert.equal(selection.selectedBy, 'auto');
});

test('auto selection uses the next provider when the preferred one is missing', async () => {
  const selection = await select(configWith({ codex: { executable: ABSENT }, claude: { executable: PRESENT } }));
  assert.equal(selection.name, 'claude');
});

test('auto selection with nothing installed stops, and names what it tried', async () => {
  await assert.rejects(
    () => select(configWith({ codex: { executable: ABSENT }, claude: { executable: ABSENT } })),
    (error) => error instanceof ProviderError && /no supported provider is installed/.test(error.message)
      && /codex/.test(error.message) && /claude/.test(error.message)
  );
});

test('an explicitly configured provider is never silently replaced by another', async () => {
  /* claude is installed and would work. Autopilot must still refuse, because running a
     different model than the operator named is exactly the surprise this prevents. */
  await assert.rejects(
    () => select(configWith({ provider: 'codex', codex: { executable: ABSENT }, claude: { executable: PRESENT } })),
    /explicitly "codex" and it is not available[\s\S]*will not substitute/
  );
  await assert.rejects(
    () => select(configWith({ provider: 'claude', codex: { executable: PRESENT }, claude: { executable: ABSENT } })),
    /explicitly "claude"/
  );
});

test('an explicitly configured provider that is present is selected as configured', async () => {
  const selection = await select(configWith({ provider: 'claude', claude: { executable: PRESENT } }));
  assert.equal(selection.name, 'claude');
  assert.equal(selection.selectedBy, 'configured');
});

/* ---------- capability enforcement ---------- */

test('a provider that cannot enforce a role’s capability stops the run rather than widening it', async () => {
  const config = configWith({ claude: { executable: PRESENT } }, { usage_file: null });
  const stub = {
    supports: (capability) => capability === READ_ONLY,   /* cannot do WORKSPACE_WRITE */
    buildArgv: () => [PRESENT, '--version'],
    extractOutput: () => ({ text: '{}', source: 'stub' }),
    defaultSettings: () => ({ executable: PRESENT, extra_args: [] })
  };
  const runAgent = makeAgentRunner(config, { module: stub, settings: stub.defaultSettings(), name: 'stub' });
  await assert.doesNotReject(() => runAgent('planner', 'x'));
  await assert.rejects(() => runAgent('implementer', 'x'), CapabilityError);
  await assert.rejects(() => runAgent('implementer', 'x'), /cannot enforce WORKSPACE_WRITE[\s\S]*will not run the role with broader permissions/);
});

/* ---------- provider failure handling ---------- */

function fakeProviderDir() {
  const dir = mkdtempSync(join(tmpdir(), 'hearth-fake-provider-'));
  const write = (name, body) => {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`, 'utf8');
    chmodSync(path, 0o755);
    return path;
  };
  return {
    dir,
    crash: write('crash', 'echo "boom" >&2\nexit 3'),
    /* `exec` so the sleeping process IS the one we kill; otherwise SIGKILL reaps the
       shell and leaves an orphan holding the stdio pipes open. */
    hang: write('hang', 'exec sleep 30'),
    silent: write('silent', 'exit 0'),
    garbage: write('garbage', 'echo "I am not JSON at all"'),
    errorEnvelope: write('error-envelope', 'echo \'{"is_error":true,"subtype":"authentication_error"}\''),
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  };
}

async function runFake(executable, { timeoutSeconds = 60, runDir = null } = {}) {
  /* usage_file: null keeps the suite out of the operator's real spend ledger. The ledger
     itself is covered in tests/autopilot-planner-context.mjs against a temporary path. */
  const config = configWith({ provider: 'claude', claude: { executable } }, { usage_file: null });
  config.agent.timeout_seconds = timeoutSeconds;
  config.agent.role_timeout_seconds = { planner: null, auditor: null, implementer: null, repairer: null };
  const claudeModule = await import('../.hearth/lib/providers/claude.mjs');
  const runAgent = makeAgentRunner(config, { module: claudeModule, settings: { executable, model: null, extra_args: [] }, name: 'claude' });
  return runAgent('planner', 'prompt', runDir ? { runDir, label: 'planner' } : {});
}

test('a provider that cannot start is a stop, never a verdict', async () => {
  const result = await runFake(ABSENT);
  assert.equal(result.ok, false);
  assert.match(result.error, /could not start/);
  assert.equal(result.output, '');
});

test('a provider that exits non-zero is a stop, and its stderr is reported', async () => {
  const fake = fakeProviderDir();
  try {
    const result = await runFake(fake.crash);
    assert.equal(result.ok, false);
    assert.match(result.error, /exited 3/);
    assert.match(result.error, /boom/);
  } finally { fake.cleanup(); }
});

test('a provider that hangs is killed at the timeout and reported as a stop', async () => {
  const fake = fakeProviderDir();
  try {
    const started = Date.now();
    const result = await runFake(fake.hang, { timeoutSeconds: 1 });
    assert.equal(result.ok, false);
    assert.match(result.error, /exceeded 1s and was stopped/);
    assert.ok(Date.now() - started < 20000, 'the timeout actually fired rather than waiting out the process');
  } finally { fake.cleanup(); }
});

test('a session that ends without a final message is unknown, and unknown is a stop', async () => {
  const fake = fakeProviderDir();
  try {
    const result = await runFake(fake.silent);
    assert.equal(result.ok, false);
    assert.match(result.error, /produced no final message/);
  } finally { fake.cleanup(); }
});

test('a provider reporting its own error is a stop even though it exited zero', async () => {
  const fake = fakeProviderDir();
  try {
    const result = await runFake(fake.errorEnvelope);
    assert.equal(result.ok, false);
    assert.match(result.error, /authentication_error/);
  } finally { fake.cleanup(); }
});

test('output that is merely unparseable reaches the schema layer rather than being guessed at', async () => {
  const fake = fakeProviderDir();
  try {
    const result = await runFake(fake.garbage);
    assert.equal(result.ok, true, 'the session itself succeeded');
    assert.equal(result.output, 'I am not JSON at all');
    /* The schema layer refuses it; that path is covered in autopilot-orchestrator.mjs. */
  } finally { fake.cleanup(); }
});

test('raw provider output is persisted before anything is read out of it', async () => {
  const fake = fakeProviderDir();
  const runDir = mkdtempSync(join(tmpdir(), 'hearth-rundir-'));
  try {
    await runFake(fake.garbage, { runDir });
    assert.ok(existsSync(join(runDir, 'planner.claude-stdout.log')));
    assert.ok(existsSync(join(runDir, 'planner.claude-stderr.log')));
    const argv = JSON.parse(readFileSync(join(runDir, 'planner.claude-argv.json'), 'utf8'));
    assert.equal(argv.capability, READ_ONLY);
    assert.equal(argv.argv.includes('prompt'), false, 'the prompt itself is not written into the argv record');
  } finally { fake.cleanup(); rmSync(runDir, { recursive: true, force: true }); }
});

/* ---------- roadmap lint ---------- */

function lintOne(overrides) {
  const source = roadmapOf(phase('phase-01', overrides));
  return lintPhase(parseRoadmap(source).phases[0]);
}

test('lint passes a phase that an auditor could actually fail', () => {
  const issues = lintOne({
    objective: 'Provide a deterministic notification decision pipeline over canonical opportunities.',
    acceptance_criteria: [
      'A suppressed opportunity produces no notification record',
      'Two identical opportunities within one hour produce exactly one notification'
    ],
    non_goals: ['redesigning onboarding'],
    verification: ['npm test']
  });
  assert.deepEqual(issues, []);
});

test('lint fails acceptance criteria an agent cannot fail', () => {
  const cases = [
    ['TBD', /placeholder/],
    ['...', /placeholder/],
    ['Criterion one', /schema example/],
    ['Voice should work well', /cannot be failed/],
    ['The screen looks correct', /opinion/],
    ['The code is better', /judgement/],
    ['There are no bugs', /cannot be demonstrated/],
    ['ok', /too short/]
  ];
  for (const [criterion, pattern] of cases) {
    const issues = lintOne({ acceptance_criteria: [criterion, 'A second, genuinely checkable outcome exists'] });
    assert.ok(issues.some((issue) => issue.severity === 'error' && pattern.test(issue.message)),
      `"${criterion}" should have failed lint: ${JSON.stringify(issues)}`);
  }
});

test('lint fails an empty or missing acceptance criteria list', () => {
  const issues = lintOne({ acceptance_criteria: [] });
  assert.ok(issues.some((issue) => issue.severity === 'error' && /acceptance_criteria is empty/.test(issue.message)));
  assert.ok(issues.some((issue) => /nothing to check/.test(issue.message)));
});

test('lint fails an objective that names an activity rather than an outcome', () => {
  for (const objective of ['Improve AI', 'Fix UI', 'Finish notifications', 'Clean up the code']) {
    const issues = lintOne({ objective });
    assert.ok(issues.some((issue) => issue.severity === 'error'), `"${objective}" should have failed lint`);
  }
});

test('lint fails an objective that is a product decision in disguise', () => {
  for (const objective of [
    'Should Hearth notify the user proactively, or wait to be asked?',
    'Decide whether deleting a record destroys it or archives it for recovery.'
  ]) {
    const issues = lintOne({ objective });
    assert.ok(issues.some((issue) => /question|decision/.test(issue.message)),
      `"${objective}" should have been caught as a product decision`);
  }
});

test('lint warns when a phase states no boundaries and names no verification', () => {
  const issues = lintOne({
    objective: 'Provide a deterministic notification decision pipeline over canonical opportunities.',
    acceptance_criteria: ['A suppressed opportunity produces no notification record', 'A duplicate within an hour is collapsed'],
    non_goals: [],
    verification: []
  });
  assert.ok(issues.some((issue) => issue.severity === 'warning' && /non_goals/.test(issue.message)));
  assert.ok(issues.some((issue) => issue.severity === 'warning' && /verification/.test(issue.message)));
  assert.equal(issues.filter((issue) => issue.severity === 'error').length, 0, 'warnings alone do not fail lint');
});

test('lint reports a structural roadmap failure as a lint failure, not a crash', () => {
  const root = mkdtempSync(join(tmpdir(), 'hearth-lint-'));
  try {
    const cases = [
      ['duplicate: a\nduplicate: b\n', /duplicate key/],
      ['version: 1\nphases:\n  - id: a\n    name: A\n    objective: O\n    status: pending\n    depends_on:\n      - ghost\n', /unknown phase/],
      ['version: 1\nphases:\n  - id: a\n    name: A\n    objective: O\n    status: pending\n    depends_on:\n      - a\n', /depends on itself/],
      ['version: 1\nphases:\n  - id: a\n    name: A\n    objective: O\n    status: pending\n    depends_on:\n      - b\n  - id: b\n    name: B\n    objective: O\n    status: pending\n    depends_on:\n      - a\n', /dependency cycle/],
      ['version: 1\nphases:\n  - id: a\n    name: A\n    objective: O\n    status: almost\n', /not one of/],
      ['version: 1\nphases:\n  - id: a\n    name: A\n    status: pending\n', /missing "objective"/]
    ];
    for (const [source, pattern] of cases) {
      const path = join(root, 'roadmap.yaml');
      writeFileSync(path, source, 'utf8');
      const result = lintFile(path);
      assert.equal(result.ok, false, `${source.slice(0, 30)} should have failed lint`);
      assert.match(result.parseError, pattern);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('lint holds only executable phases to the quality bar', () => {
  const source = roadmapOf(
    phase('done-01', { status: 'completed', acceptance_criteria: ['TBD'] }),
    phase('next-01', { acceptance_criteria: ['TBD'] })
  );
  const result = lintRoadmap(parseRoadmap(source));
  const completed = result.phases.find((entry) => entry.id === 'done-01');
  const pending = result.phases.find((entry) => entry.id === 'next-01');
  assert.ok(pending.issues.some((issue) => issue.severity === 'error'));
  assert.equal(completed.issues.some((issue) => /nothing to check/.test(issue.message)), false,
    'history is not rewritten to satisfy a linter');
});

test('the roadmap shipped with the repository passes lint', () => {
  const result = lintFile('docs/HEARTH_ROADMAP.yaml');
  assert.equal(result.ok, true, JSON.stringify(result));
});

/* ---------- qualification ---------- */

function fakeRunnerTree() {
  const root = mkdtempSync(join(tmpdir(), 'hearth-fingerprint-'));
  mkdirSync(join(root, '.hearth', 'lib', 'providers'), { recursive: true });
  for (const relative of ['lib/runner.mjs', 'lib/capabilities.mjs', 'lib/providers/index.mjs',
    'lib/providers/codex.mjs', 'lib/providers/claude.mjs', 'lib/orchestrator.mjs', 'lib/schema.mjs']) {
    writeFileSync(join(root, '.hearth', relative), `// ${relative}\n`, 'utf8');
  }
  return root;
}

test('the runner fingerprint changes when any file that decides how an agent runs changes', () => {
  const root = fakeRunnerTree();
  try {
    const before = runnerFingerprint(root);
    writeFileSync(join(root, '.hearth', 'lib', 'providers', 'codex.mjs'), '// changed\n', 'utf8');
    const after = runnerFingerprint(root);
    assert.notEqual(before, after);
    assert.match(before, /^sha256:[0-9a-f]{32}$/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('qualification is bound to the provider, its version, its executable, and the runner', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const config = sandbox.config;
    const selection = { name: 'codex', version: '1.2.3', executable: '/bin/codex' };
    const path = join(config.repo_root, config.qualification_file);
    const fingerprint = 'sha256:aaaa';

    assert.equal(checkQualification(config, selection, { fingerprint }).qualified, false, 'absent record');
    assert.match(checkQualification(config, selection, { fingerprint }).reason, /no qualification record exists/);

    saveQualification(path, {
      provider: 'codex', provider_version: '1.2.3', executable: '/bin/codex',
      qualified: true, runner_fingerprint: fingerprint, qualified_at: '2026-08-31T00:00:00Z'
    });
    assert.equal(checkQualification(config, selection, { fingerprint }).qualified, true);

    /* Each identifying detail, changed one at a time. */
    assert.match(checkQualification(config, { ...selection, name: 'claude' }, { fingerprint }).reason, /qualifies "codex" but the selected provider is "claude"/);
    assert.match(checkQualification(config, { ...selection, version: '1.2.4' }, { fingerprint }).reason, /installed version is 1\.2\.4/);
    assert.match(checkQualification(config, { ...selection, executable: '/other/codex' }, { fingerprint }).reason, /executable/);
    assert.match(checkQualification(config, selection, { fingerprint: 'sha256:bbbb' }).reason, /runner has changed since qualification/);
  });
});

test('an unreadable or negative qualification record is not qualified', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const path = join(sandbox.root, sandbox.config.qualification_file);
    const selection = { name: 'codex', version: '1', executable: 'c' };
    writeFileSync(path, '{ not json', 'utf8');
    assert.equal(checkQualification(sandbox.config, selection).qualified, false);
    saveQualification(path, { provider: 'codex', provider_version: '1', executable: 'c', qualified: false, runner_fingerprint: 'x' });
    assert.equal(checkQualification(sandbox.config, selection).qualified, false);
  });
});

/* ---------- preflight ---------- */

test('preflight refuses a real run until the runtime is qualified', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), configOverrides: { agent: { provider: 'claude', claude: { executable: PRESENT }, codex: { executable: ABSENT }, timeout_seconds: 60 } } }, async (sandbox) => {
    const gate = await preflight(sandbox.config);
    const qualification = gate.checks.find((entry) => entry.name === 'qualification');
    assert.equal(qualification.ok, false);
    assert.equal(gate.ok, false);

    /* The same gate, with qualification not required, is what planner-only preview uses. */
    const preview = await preflight(sandbox.config, { requireQualification: false });
    assert.equal(preview.checks.find((entry) => entry.name === 'qualification').ok, true);
    assert.equal(preview.ok, true);
  });
});

test('preflight refuses when the provider is missing, and says which one', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), configOverrides: { agent: { provider: 'codex', codex: { executable: ABSENT }, claude: { executable: ABSENT }, timeout_seconds: 60 } } }, async (sandbox) => {
    const gate = await preflight(sandbox.config, { requireQualification: false });
    assert.equal(gate.ok, false);
    assert.match(gate.checks.find((entry) => entry.name === 'provider').detail, /codex/);
  });
});

test('a failing preflight stops the orchestrator before any agent is launched', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({}, sandbox);
    const result = await autopilot(sandbox.config, {
      runAgent,
      preflightResult: { ok: false, checks: [{ name: 'qualification', ok: false, detail: 'not qualified' }] }
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /preflight failed: qualification — not qualified/);
    assert.equal(runAgent.calls.length, 0);
    assert.equal(sandbox.log().split('\n').length, 1, 'no commit');
  });
});

/* ---------- planner-only preview ---------- */

const IMPLEMENTED = { ...REPORT_OK, writes: { 'src/thing.js': 'export const thing = true;\n' } };

test('planner-only produces a specification and never launches an implementer', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({ planner: [PLAN_OK] }, sandbox);

    const result = await autopilot(sandbox.config, { planOnly: true, runAgent });

    assert.equal(result.outcome, 'planned');
    assert.deepEqual(runAgent.rolesCalled(), ['planner'], 'only the planner ran');
    assert.ok(existsSync(result.plan.specPath), 'the execution specification was written');
    assert.match(readFileSync(result.plan.specPath, 'utf8'), /Do the thing/);
    assert.equal(sandbox.head(), before, 'nothing was committed');
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '', 'no product file was touched');
  });
});

test('planner-only spends no attempt and marks nothing in progress, so it is safe to repeat', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    for (let i = 0; i < 3; i += 1) {
      const result = await autopilot(sandbox.config, {
        planOnly: true,
        runAgent: scriptedRunner({ planner: [PLAN_OK] }, sandbox)
      });
      assert.equal(result.outcome, 'planned', `preview ${i + 1} should still succeed`);
    }
    const state = loadState(join(sandbox.root, sandbox.config.state_file));
    assert.equal(state.current_attempt, 0, 'no attempt was ever spent');
    assert.notEqual(state.status, 'implementing');
    const roadmap = parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8'));
    assert.equal(roadmap.phases[0].status, 'pending', 'the phase was never marked in progress or completed');
  });
});

test('a planner that stops during preview reports it without touching anything', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const result = await autopilot(sandbox.config, {
      planOnly: true,
      runAgent: scriptedRunner({ planner: [{ blocked: true, blocked_reason: 'an unresolved product decision' }] }, sandbox)
    });
    assert.equal(result.outcome, 'blocked');
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '');
  });
});

/* ---------- interrupted-run recovery ---------- */

function interruptedState(phaseId, runId, runDir, status = 'implementing') {
  return {
    current_phase: phaseId, current_attempt: 1, last_verified_commit: null,
    status, next_action: 'implementer', run_id: runId, run_dir: runDir,
    blocked_reason: null, history: []
  };
}

test('a run killed mid-phase with a dirty tree becomes interrupted, and launches nothing', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('src/half-done.js', 'export const half = true;\n');
    saveState(join(sandbox.root, sandbox.config.state_file), interruptedState('phase-01', 'old-run', 'old-dir'));
    const runAgent = scriptedRunner({}, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /stopped during "implementing"/);
    assert.match(result.reason, /will not discard them and will not launch another implementer/);
    assert.equal(runAgent.calls.length, 0);
    assert.equal(loadState(join(sandbox.root, sandbox.config.state_file)).status, 'interrupted');
    /* The half-finished work is still exactly where it was. */
    assert.equal(readFileSync(join(sandbox.root, 'src/half-done.js'), 'utf8'), 'export const half = true;\n');
  });
});

test('an interrupted run holds every later invocation until a person chooses', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    sandbox.writeFile('src/half-done.js', 'x\n');
    saveState(join(sandbox.root, sandbox.config.state_file), { ...interruptedState('phase-01', 'r', 'd'), status: 'interrupted', blocked_reason: 'killed' });
    const runAgent = scriptedRunner({}, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /recover --audit/);
    assert.match(result.reason, /recover --abandon/);
    assert.equal(runAgent.calls.length, 0, 'no later phase is started either');
  });
});

test('recovery carries the abandoned work to verification and a fresh auditor, never to an implementer', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    /* Stage a previous run directory holding its execution specification, and work in the
       tree that was never audited. */
    const runId = '2026-08-31T00-00-00-000-phase-01';
    mkdirSync(join(sandbox.root, '.hearth/runs', runId), { recursive: true });
    writeFileSync(join(sandbox.root, '.hearth/runs', runId, 'execution-spec.md'), '# Objective\nDo the thing.\n', 'utf8');
    sandbox.writeFile('src/thing.js', 'export const thing = true;\n');
    saveState(join(sandbox.root, sandbox.config.state_file), {
      ...interruptedState('phase-01', runId, join(sandbox.root, '.hearth/runs', runId)), status: 'interrupted'
    });

    const runAgent = scriptedRunner({ auditor: [AUDIT_PASS] }, sandbox);
    const result = await autopilot(sandbox.config, { recover: true, runAgent });

    assert.equal(result.outcome, 'completed');
    assert.deepEqual(runAgent.rolesCalled(), ['auditor'], 'no planner, no implementer, no repairer');
    assert.equal(sandbox.log().split('\n').length, 2, 'the recovered work was committed once');
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '');
    const auditPrompt = runAgent.calls[0].prompt;
    assert.match(auditPrompt, /interrupted before it could report/, 'the auditor is told the report is missing');
  });
});

test('recovered work that fails an independent audit is not committed', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runId = '2026-08-31T00-00-00-000-phase-01';
    mkdirSync(join(sandbox.root, '.hearth/runs', runId), { recursive: true });
    writeFileSync(join(sandbox.root, '.hearth/runs', runId, 'execution-spec.md'), '# Objective\n', 'utf8');
    sandbox.writeFile('src/thing.js', 'broken\n');
    saveState(join(sandbox.root, sandbox.config.state_file), {
      ...interruptedState('phase-01', runId, join(sandbox.root, '.hearth/runs', runId)), status: 'interrupted'
    });
    const before = sandbox.head();
    const result = await autopilot(sandbox.config, {
      recover: true,
      runAgent: scriptedRunner({ auditor: [{ verdict: 'RETRY', issues: [{ severity: 'blocking', description: 'incomplete', evidence: 'x' }], confidence: 0.9, summary: 'not finished' }] }, sandbox)
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /did not pass an independent audit \(RETRY\)/);
    assert.equal(sandbox.head(), before);
  });
});

test('recovery with no surviving specification refuses rather than auditing against nothing', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('src/thing.js', 'x\n');
    saveState(join(sandbox.root, sandbox.config.state_file), {
      ...interruptedState('phase-01', 'missing-run', join(sandbox.root, '.hearth/runs/missing-run')), status: 'interrupted'
    });
    const runAgent = scriptedRunner({}, sandbox);
    const result = await autopilot(sandbox.config, { recover: true, runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /no execution specification/);
    assert.equal(runAgent.calls.length, 0);
  });
});

test('a run killed mid-phase that left a clean tree simply starts that phase again', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    saveState(join(sandbox.root, sandbox.config.state_file), interruptedState('phase-01', 'old', 'old-dir'));
    const messages = [];
    const result = await autopilot(sandbox.config, {
      once: true,
      log: (message) => messages.push(message),
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] }, sandbox)
    });
    assert.equal(result.outcome, 'completed');
    assert.ok(messages.some((message) => /resuming after an interrupted run/.test(message)));
  });
});
