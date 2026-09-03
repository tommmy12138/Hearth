/* Red can never commit.

   On 2026-09-03 Autopilot committed and pushed phase-06 while `npm test` was failing. Nothing
   crashed and no rule was skipped; the rules simply allowed it. Verification handed the
   auditor one raw log trimmed from the front, which removed `tests/browser-smoke.mjs`'s
   per-check JSON report — the only record of *which* assertion failed. What survived said a
   file had failed. That filename was configured as an "environmental failure", so the auditor
   called it environmental and returned PASS, and the commit gate at the time was the auditor's
   verdict. Chrome had been running the whole time.

   These tests hold the repaired invariant in place. They exercise the orchestrator and the
   gate as code, against a disposable repository and a scripted agent runner — no network, no
   credential, no paid session — so every one of them can run in `npm test` forever.

   The six cases are the six ways the old system could have been talked into a bad commit. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';

import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import {
  runVerification, isGreen, isEnvironmentalOnly, summarizeVerification, failingTestFiles, excerptLog
} from '../.hearth/lib/verification.mjs';
import { evaluateCommitGate, evaluatePushGate } from '../.hearth/lib/commit-gate.mjs';
import {
  makeSandbox, phase, roadmapOf, scriptedRunner, PLAN_OK, REPORT_OK, AUDIT_PASS
} from './support/autopilot-sandbox.mjs';

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

const IMPLEMENTED = { ...REPORT_OK, writes: { 'src/thing.js': 'export const thing = true;\n' } };
const REPAIRED = { ...REPORT_OK, summary: 'Closed it.', writes: { 'src/thing.js': 'export const thing = "whole";\n' } };

/* An auditor that would wave anything through. Every test that uses it is asking the same
   question: with the most generous possible reviewer, can a red suite still reach a commit? */
const AUDIT_FALSE_PASS = { verdict: 'PASS', issues: [], confidence: 0.99, summary: 'Looks fine to me.' };

function config(overrides = {}) {
  return {
    repo_root: process.cwd(),
    verify: { command: ['node', '-e', ''], timeout_seconds: 30, environment_probes: [], ...overrides.verify },
    ...overrides
  };
}

/* A stand-in for the verify subprocess, so a test can state exactly what the runner saw
   without needing a real failing suite on disk. */
function fakeRunner({ code = 0, stdout = '', stderr = '' }) {
  return async () => ({ argv: [], code, signal: null, stdout, stderr, timedOut: false, spawnError: null, durationMs: 1 });
}

const BROWSER_SMOKE_FAILED = `
{
  "passed": false,
  "checks": [
    { "name": "A restore does not graft history", "passed": false, "evidence": { "strangerNotes": 0 } }
  ]
}
✖ tests/browser-smoke.mjs (79909.692458ms)
  'test failed'
ℹ tests 934
ℹ pass 909
ℹ fail 1
`;

const CDP_UNREACHABLE = `
TypeError: fetch failed
    at node:internal/deps/undici
✖ tests/browser-smoke.mjs (120.5ms)
  'test failed'
ℹ fail 1
`;

// ── CASE 1 — a genuine browser assertion failure is never environmental ──────

test('CASE 1: browser-smoke fails its own assertion while CDP is up — a real failure, not an environmental one', async () => {
  const probeUp = async () => ({ ok: true, status: 200 });
  const result = await runVerification(
    config({ verify: { command: ['npm', 'test'], timeout_seconds: 30, environment_probes: [{ gate: 'tests/browser-smoke.mjs', url: 'http://127.0.0.1:9223/json/version' }] } }),
    { runner: fakeRunner({ code: 1, stdout: BROWSER_SMOKE_FAILED }), fetchImpl: probeUp, fingerprint: 'tree-a' }
  );

  assert.equal(result.overall, 'FAIL');
  assert.equal(isGreen(result), false);

  const gate = result.required_gates.find((entry) => entry.name === 'tests/browser-smoke.mjs');
  assert.ok(gate, 'the failing file must appear as its own required gate');
  assert.equal(gate.environmental, false, 'a filename must never make a failure environmental');
  assert.equal(gate.environment_ready, true, 'the probe was reachable, and that is recorded');
  assert.equal(gate.executed, true);
  assert.equal(gate.failure_type, 'assertion');
  assert.equal(gate.failed_checks, 1, 'the per-check evidence is counted rather than discarded');
  assert.equal(isEnvironmentalOnly(result), false);
});

test('CASE 1: no auditor verdict, however confident, can turn that run into a commit', () => {
  const verification = { overall: 'FAIL', tree_fingerprint: 'tree-a', required_gates: [
    { name: 'npm test', status: 'FAIL', failure_type: 'assertion', environmental: false },
    { name: 'tests/browser-smoke.mjs', status: 'FAIL', failure_type: 'assertion', environmental: false }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-a', audit: AUDIT_FALSE_PASS, minPassConfidence: 0.7 });

  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /not green/);
  assert.equal(evaluatePushGate({ commitAllowed: gate.allowed, committed: false }).allowed, false);
});

test('CASE 1 end to end: a failing suite is never put to an auditor, and nothing is committed', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), verifyExit: 1 }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK],
      implementer: [IMPLEMENTED],
      repairer: [REPAIRED, REPAIRED],
      /* Queued deliberately. If the lifecycle ever consults an auditor about a red suite,
         it will get a PASS — and this test will fail, which is the entire point. */
      auditor: [AUDIT_FALSE_PASS, AUDIT_FALSE_PASS, AUDIT_FALSE_PASS]
    }, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.equal(runAgent.rolesCalled().includes('auditor'), false, 'a red gate must never reach an auditor');
    assert.equal(sandbox.head(), before, 'HEAD must not move');
    assert.match(result.reason, /verification did not pass/);
  });
});

test('CASE 1: recovered work with a red suite is not audited and not committed either', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    /* Leave a phase mid-flight with work in the tree and a suite that fails, exactly as an
       interrupted run does, then ask Autopilot to recover it. */
    const runAgent = scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_FALSE_PASS] }, sandbox);
    sandbox.writeFile('src/thing.js', 'export const thing = "half-done";\n');
    sandbox.setVerifyExit(1);
    const before = sandbox.head();

    const result = await autopilot(sandbox.config, { runAgent, recover: 'audit' });

    assert.equal(result.outcome, 'blocked');
    assert.equal(sandbox.head(), before, 'recovery must not commit over a failing suite');
    assert.equal(runAgent.rolesCalled().includes('auditor'), false);
  });
});

// ── CASE 2 — a real environmental failure is named, and still refuses a commit ──

test('CASE 2: an unreachable prerequisite is classified environmental on real probe evidence', async () => {
  const probeDown = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9223'); };
  const result = await runVerification(
    config({ verify: { command: ['npm', 'test'], timeout_seconds: 30, environment_probes: [{ gate: 'tests/browser-smoke.mjs', url: 'http://127.0.0.1:9223/json/version' }] } }),
    { runner: fakeRunner({ code: 1, stdout: CDP_UNREACHABLE }), fetchImpl: probeDown, fingerprint: 'tree-a' }
  );

  const gate = result.required_gates.find((entry) => entry.name === 'tests/browser-smoke.mjs');
  assert.equal(gate.environmental, true);
  assert.equal(gate.environment_ready, false);
  assert.equal(gate.failure_type, 'environment');
  assert.match(gate.environment_probe.detail, /ECONNREFUSED/);
});

test('CASE 2: environmental is an explanation, never an excuse — the commit is still refused', () => {
  const verification = { overall: 'FAIL', tree_fingerprint: 'tree-a', required_gates: [
    { name: 'npm test', status: 'FAIL', failure_type: 'assertion', environmental: false },
    { name: 'tests/browser-smoke.mjs', status: 'FAIL', failure_type: 'environment', environmental: true }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-a', audit: AUDIT_PASS });
  assert.equal(gate.allowed, false, 'a machine that was not ready is a reason to fix the machine, not to commit');
});

// ── CASE 3 — truncation cannot change the answer ─────────────────────────────

test('CASE 3: the canonical result survives a log far past any prompt budget', async () => {
  const noise = 'x'.repeat(400000);
  const probeUp = async () => ({ ok: true, status: 200 });
  const result = await runVerification(
    config({ verify: { command: ['npm', 'test'], timeout_seconds: 30, environment_probes: [{ gate: 'tests/browser-smoke.mjs', url: 'http://127.0.0.1:9223/json/version' }] } }),
    /* The failure detail is at the very front, exactly where the 2026-09-03 truncation
       destroyed it, followed by a third of a megabyte of unrelated passing output. */
    { runner: fakeRunner({ code: 1, stdout: `${BROWSER_SMOKE_FAILED}\n${noise}` }), fetchImpl: probeUp, fingerprint: 'tree-a' }
  );

  assert.equal(result.overall, 'FAIL');
  const gate = result.required_gates.find((entry) => entry.name === 'tests/browser-smoke.mjs');
  assert.equal(gate.environmental, false);
  assert.equal(gate.failure_type, 'assertion');

  /* And what the auditor is actually handed still states it, in the structure, before any
     log excerpt begins. */
  const summary = summarizeVerification(result, { maxExcerpt: 2000 });
  assert.match(summary, /Overall: \*\*FAIL\*\*/);
  assert.match(summary, /tests\/browser-smoke\.mjs.*environmental false/s);
  assert.ok(summary.indexOf('Overall') < summary.indexOf('```'), 'the gate table must precede the log excerpt');
});

test('CASE 3: excerpting keeps the head as well as the tail', () => {
  const text = `${'HEAD-MARKER'}${'y'.repeat(50000)}TAIL-MARKER`;
  const excerpt = excerptLog(text, 2000);
  assert.match(excerpt, /HEAD-MARKER/, 'the front of the log is where browser-smoke prints its report');
  assert.match(excerpt, /TAIL-MARKER/, 'the summary a runner prints last still matters too');
  assert.match(excerpt, /omitted from the middle/);
});

test('CASE 3: failing files are read from the runner summary, not guessed from prose', () => {
  assert.deepEqual(failingTestFiles('✖ tests/browser-smoke.mjs (79909ms)\n'), ['tests/browser-smoke.mjs']);
  assert.deepEqual(failingTestFiles('✔ tests/all-good.mjs (12ms)\n'), []);
});

// ── CASE 4 — an auditor cannot promote a failure ─────────────────────────────

test('CASE 4: a high-confidence PASS over a failing gate is refused, and the reason names the gate', () => {
  const verification = { overall: 'FAIL', tree_fingerprint: 'tree-a', required_gates: [
    { name: 'tests/browser-smoke.mjs', status: 'FAIL', failure_type: 'assertion', environmental: false }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-a', audit: { verdict: 'PASS', confidence: 1, issues: [] } });
  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /browser-smoke/);
});

test('CASE 4: a verification naming no gates proves nothing and cannot pass', () => {
  const gate = evaluateCommitGate({
    verification: { overall: 'PASS', tree_fingerprint: 'tree-a', required_gates: [] },
    currentFingerprint: 'tree-a',
    audit: AUDIT_PASS
  });
  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /names no required gates/);
});

test('CASE 4: a missing verification is a refusal, not an unknown to be waved through', () => {
  const gate = evaluateCommitGate({ verification: null, currentFingerprint: 'tree-a', audit: AUDIT_PASS });
  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /no verification/);
});

// ── CASE 5 — a repair after a green run makes that run stale ─────────────────

test('CASE 5: a green verification of a different tree cannot be reused after a mutation', () => {
  const verification = { overall: 'PASS', tree_fingerprint: 'tree-before-repair', required_gates: [
    { name: 'npm test', status: 'PASS', failure_type: null, environmental: false }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-after-repair', audit: AUDIT_PASS });
  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /stale/);
});

test('CASE 5: a verification that records no tree at all is refused', () => {
  const verification = { overall: 'PASS', tree_fingerprint: null, required_gates: [
    { name: 'npm test', status: 'PASS', failure_type: null, environmental: false }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-a', audit: AUDIT_PASS });
  assert.equal(gate.allowed, false);
  assert.match(gate.reasons.join(' '), /does not record which working tree/);
});

// ── CASE 6 — the clean path still works ──────────────────────────────────────

test('CASE 6: a fresh green verification of this exact tree with a PASS is allowed', () => {
  const verification = { overall: 'PASS', tree_fingerprint: 'tree-a', required_gates: [
    { name: 'npm test', status: 'PASS', failure_type: null, environmental: false }
  ] };
  const gate = evaluateCommitGate({ verification, currentFingerprint: 'tree-a', audit: AUDIT_PASS });
  assert.deepEqual(gate.reasons, []);
  assert.equal(gate.allowed, true);
  assert.equal(evaluatePushGate({ commitAllowed: true, committed: true }).allowed, true);
});

test('CASE 6 end to end: green verification, PASS audit, one commit, and the gate evidence is on disk', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS]
    }, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'completed');
    assert.notEqual(sandbox.head(), before, 'the clean path must still commit');

    const phaseResult = result.results[0];
    const verificationFile = join(phaseResult.run, 'tests-01.verification.json');
    assert.ok(existsSync(verificationFile), 'the canonical result is written beside the raw log');
    const canonical = JSON.parse(readFileSync(verificationFile, 'utf8'));
    assert.equal(canonical.overall, 'PASS');
    assert.ok(canonical.tree_fingerprint, 'and it records the tree it verified');
  });
});

test('CASE 6: an auditor still sees the authoritative gate table rather than only a log tail', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS]
    }, sandbox);
    await autopilot(sandbox.config, { runAgent });

    const prompt = runAgent.calls.find((call) => call.role === 'auditor').prompt;
    assert.match(prompt, /Overall: \*\*PASS\*\*/);
    assert.match(prompt, /Required gates/);
    assert.doesNotMatch(prompt, /are not evidence against the\nphase/, 'the blanket exemption wording is gone');
  });
});
