/* The Autopilot lifecycle, driven end to end against a disposable Git repository and a
   scripted agent runner. No network, no credential, no paid CLI call.

   These tests exist because Autopilot commits and pushes on its own. The properties below
   are the ones that make that acceptable: it never commits before an independent PASS, it
   never reads damaged output as approval, it never runs past a stop, and it never spends
   more attempts than it was given. Each is worth more than the feature it constrains. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import { loadState, saveState } from '../.hearth/lib/state.mjs';
import { parseRoadmap } from '../.hearth/lib/roadmap.mjs';
import {
  makeSandbox, scriptedRunner, roadmapOf, phase, json,
  PLAN_OK, REPORT_OK, AUDIT_PASS, AUDIT_RETRY, AUDIT_BLOCKED
} from './support/autopilot-sandbox.mjs';

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

const IMPLEMENTED = { ...REPORT_OK, writes: { 'src/thing.js': 'export const thing = true;\n' } };
const REPAIRED = { ...REPORT_OK, summary: 'Closed the finding.', writes: { 'src/thing.js': 'export const thing = "whole";\n' } };

function stateOf(sandbox) {
  return loadState(join(sandbox.root, sandbox.config.state_file));
}

test('a passing phase is planned, implemented, verified, audited, then committed once', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS]
    }, sandbox);

    const result = await autopilot(sandbox.config, { once: true, runAgent });

    assert.equal(result.outcome, 'completed');
    assert.deepEqual(runAgent.rolesCalled(), ['planner', 'implementer', 'auditor'],
      'no repairer runs when the first audit passes');

    assert.equal(sandbox.log().split('\n').length, 2, 'exactly one new commit');
    assert.notEqual(sandbox.head(), before);
    assert.match(sandbox.log().split('\n')[0], /feat: complete Phase phase-01/);
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '', 'the tree is left clean');

    const roadmap = parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8'));
    assert.equal(roadmap.phases[0].status, 'completed');
    assert.ok(roadmap.phases[0].completed_at, 'completion is dated');
    assert.match(sandbox.git(['show', '--stat', 'HEAD']), /HEARTH_ROADMAP\.yaml/,
      'the roadmap status rides in the same commit as the work it describes');

    const state = stateOf(sandbox);
    assert.equal(state.status, 'idle');
    assert.equal(state.current_phase, null);
    assert.equal(state.last_verified_commit, sandbox.head());

    const report = JSON.parse(readFileSync(join(sandbox.root, '.hearth/reports/phase-01.json'), 'utf8'));
    assert.equal(report.commit, sandbox.head());
    assert.equal(report.audit.verdict, 'PASS');
    assert.equal(report.attempts, 1);
  });
});

test('every agent exchange is written to the run directory before it is acted on', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    await autopilot(sandbox.config, {
      once: true,
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] }, sandbox)
    });
    const runs = readdirSync(join(sandbox.root, '.hearth/runs'));
    assert.equal(runs.length, 1);
    assert.match(runs[0], /phase-01$/);
    const files = readdirSync(join(sandbox.root, '.hearth/runs', runs[0]));
    for (const expected of ['planner.json', 'execution-spec.md', 'implementer-01.json', 'tests-01.log', 'audit-01.json', 'auditor.prompt.md'.replace('auditor', 'audit-01')]) {
      assert.ok(files.includes(expected), `${expected} is missing from the run directory (${files.join(', ')})`);
    }
  });
});

test('RETRY runs a repairer inside the same phase and passes on the next audit', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], repairer: [REPAIRED], auditor: [AUDIT_RETRY, AUDIT_PASS]
    }, sandbox);

    const result = await autopilot(sandbox.config, { once: true, runAgent });

    assert.equal(result.outcome, 'completed');
    assert.deepEqual(runAgent.rolesCalled(), ['planner', 'implementer', 'auditor', 'repairer', 'auditor']);
    assert.equal(runAgent.calls.filter((call) => call.role === 'planner').length, 1,
      'the phase is planned once; the repairer works from the same specification');
    assert.equal(sandbox.log().split('\n').length, 2, 'a repaired phase is still one commit');
    assert.equal(readFileSync(join(sandbox.root, 'src/thing.js'), 'utf8').trim(), 'export const thing = "whole";');
    assert.equal(JSON.parse(readFileSync(join(sandbox.root, '.hearth/reports/phase-01.json'), 'utf8')).attempts, 2);
  });
});

test('the repairer is told what the auditor found and what was already built', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], repairer: [REPAIRED], auditor: [AUDIT_RETRY, AUDIT_PASS]
    }, sandbox);
    await autopilot(sandbox.config, { once: true, runAgent });
    const repairPrompt = runAgent.calls.find((call) => call.role === 'repairer').prompt;
    assert.match(repairPrompt, /The thing is half a thing\./, 'the finding is carried across');
    assert.match(repairPrompt, /Did the thing\./, 'so is the previous report');
    assert.match(repairPrompt, /attempt 2 of 3/);
    assert.match(repairPrompt, /Do not commit/);
  });
});

test('the retry budget is finite: the phase is blocked, uncommitted, and later phases do not start', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK],
      implementer: [IMPLEMENTED],
      repairer: [REPAIRED, REPAIRED],
      auditor: [AUDIT_RETRY, AUDIT_RETRY, AUDIT_RETRY]
    }, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /retry budget of 3 attempts was exhausted/);
    assert.equal(runAgent.calls.filter((call) => call.role === 'auditor').length, 3, 'no fourth audit');
    assert.equal(sandbox.head(), before, 'nothing was committed');
    assert.equal(stateOf(sandbox).status, 'blocked');
    assert.equal(parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8')).phases[1].status, 'pending',
      'phase-02 was never started');
    assert.ok(existsSync(join(sandbox.root, '.hearth/reports/phase-01.json')), 'the failed attempt still leaves a report');
  });
});

test('the retry budget is configurable', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), configOverrides: { max_attempts: 1 } }, async (sandbox) => {
    const runAgent = scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_RETRY] }, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.equal(runAgent.calls.filter((call) => call.role === 'repairer').length, 0, 'no repair on a budget of one');
  });
});

test('a BLOCKED verdict stops immediately, without a repair attempt or a commit', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_BLOCKED] }, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /needs a product decision/);
    assert.equal(runAgent.calls.filter((call) => call.role === 'repairer').length, 0);
    assert.equal(sandbox.head(), before);
    assert.equal(stateOf(sandbox).blocked_reason, result.reason);
  });
});

test('a PASS the auditor is not confident in is a decision for a person, not a commit', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const result = await autopilot(sandbox.config, {
      runAgent: scriptedRunner({
        planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [{ ...AUDIT_PASS, confidence: 0.4 }]
      }, sandbox)
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /confidence 0\.4, below the configured minimum of 0\.7/);
    assert.equal(sandbox.head(), before);
  });
});

test('malformed auditor output is never read as approval', async () => {
  const damaged = [
    ['prose with no JSON at all', 'Looks good to me, ship it.'],
    ['an unknown verdict', json({ verdict: 'LGTM', issues: [], confidence: 1, summary: 'fine' })],
    ['a lowercase verdict', json({ verdict: 'pass', issues: [], confidence: 1, summary: 'fine' })],
    ['a missing confidence', json({ verdict: 'PASS', issues: [], summary: 'fine' })],
    ['a confidence out of range', json({ verdict: 'PASS', issues: [], confidence: 12, summary: 'fine' })],
    ['truncated JSON', '```json\n{"verdict": "PASS", "confi']
  ];
  for (const [what, output] of damaged) {
    await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
      const before = sandbox.head();
      const result = await autopilot(sandbox.config, {
        runAgent: scriptedRunner({
          planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [output, output]
        }, sandbox)
      });
      assert.equal(result.outcome, 'blocked', `${what} should have stopped Autopilot`);
      assert.equal(sandbox.head(), before, `${what} must not produce a commit`);
    });
  }
});

test('malformed output gets exactly one controlled second chance, and no more', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: ['no json here', AUDIT_PASS]
    }, sandbox);
    const result = await autopilot(sandbox.config, { once: true, runAgent });
    assert.equal(result.outcome, 'completed', 'a recoverable reparse does not waste the phase');
    const second = runAgent.calls.filter((call) => call.role === 'auditor')[1].prompt;
    assert.match(second, /could not be parsed/);
    assert.match(second, /Do not change any files/);
  });
});

test('a planner that stops on a product decision stops the phase', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [{ blocked: true, blocked_reason: 'Two materially different UX directions are possible and neither is established.' }]
    }, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /the planner stopped: Two materially different UX directions/);
    assert.equal(runAgent.calls.filter((call) => call.role === 'implementer').length, 0);
  });
});

test('an implementer that stops is not audited and not committed', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK],
      implementer: [{ status: 'blocked', blocked_reason: 'This needs a credential Autopilot does not have.' }]
    }, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /needs a credential/);
    assert.equal(runAgent.calls.filter((call) => call.role === 'auditor').length, 0);
    assert.equal(sandbox.head(), before);
  });
});

test('an agent session that fails to run stops the phase and says so', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const result = await autopilot(sandbox.config, {
      runAgent: scriptedRunner({ planner: [{ error: 'could not start claude: ENOENT' }] }, sandbox)
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /could not start claude/);
  });
});

/* This test used to assert the opposite: "a failing verification does not stop the run by
   itself — the auditor judges it". That was the design, and on 2026-09-03 it is what let a
   red suite reach a commit and a push — the auditor judged, judged wrong, and Autopilot
   committed on the verdict. A failing required gate is now repaired or blocked without an
   auditor ever being asked, because there is nothing for an opinion to add to an exit code.
   See tests/autopilot-commit-gate.mjs for the full invariant. */
test('a failing verification stops the run without consulting an auditor at all', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), verifyExit: 1 }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({
      planner: [PLAN_OK],
      implementer: [IMPLEMENTED],
      repairer: [IMPLEMENTED, IMPLEMENTED],
      auditor: [AUDIT_BLOCKED]
    }, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /verification did not pass/);
    assert.equal(runAgent.rolesCalled().includes('auditor'), false, 'a red gate is not an auditor question');
    assert.equal(sandbox.head(), before, 'and nothing is committed');
  });
});

test('a verification command that cannot be run at all stops the phase', async () => {
  await withSandbox({
    roadmap: roadmapOf(phase('phase-01')),
    configOverrides: { verify: { command: ['definitely-not-a-real-command-xyz'], timeout_seconds: 30, environment_probes: [] } }
  }, async (sandbox) => {
    const result = await autopilot(sandbox.config, {
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED] }, sandbox)
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /verification command could not be run/);
  });
});

test('phases run in order and each is its own commit, until one stops the run', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02'), phase('phase-03')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK, PLAN_OK, PLAN_OK],
      implementer: [IMPLEMENTED, { ...IMPLEMENTED, writes: { 'src/two.js': 'export const two = 2;\n' } }, IMPLEMENTED],
      auditor: [AUDIT_PASS, AUDIT_PASS, AUDIT_BLOCKED]
    }, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.equal(result.results.filter((entry) => entry.outcome === 'completed').length, 2);
    assert.equal(sandbox.log().split('\n').length, 3, 'one commit per completed phase, none for the blocked one');
    const roadmap = parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8'));
    assert.deepEqual(roadmap.phases.map((entry) => entry.status), ['completed', 'completed', 'pending']);
  });
});

test('--once stops after one phase even when the next one could run', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS]
    }, sandbox);
    const result = await autopilot(sandbox.config, { once: true, runAgent });
    assert.equal(result.outcome, 'completed');
    assert.equal(result.results.length, 1);
    assert.equal(sandbox.log().split('\n').length, 2);
  });
});

test('--phase runs exactly the phase named and nothing after it', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const result = await autopilot(sandbox.config, {
      phaseId: 'phase-02',
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] }, sandbox)
    });
    assert.equal(result.outcome, 'completed');
    const roadmap = parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8'));
    assert.deepEqual(roadmap.phases.map((entry) => entry.status), ['pending', 'completed']);
  });
});

test('an empty roadmap is reported, not filled in', async () => {
  await withSandbox({ roadmap: 'version: 1\nphases: []\n' }, async (sandbox) => {
    const runAgent = scriptedRunner({}, sandbox);
    const result = await autopilot(sandbox.config, { runAgent });
    assert.equal(result.outcome, 'nothing_to_do');
    assert.match(result.reason, /no phases yet/);
    assert.equal(runAgent.calls.length, 0, 'no agent is launched against an empty roadmap');
  });
});

test('state records where a run got to, and a recorded block holds the next run', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    await autopilot(sandbox.config, {
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_BLOCKED] }, sandbox)
    });
    assert.equal(stateOf(sandbox).status, 'blocked');

    const runAgent = scriptedRunner({}, sandbox);
    const held = await autopilot(sandbox.config, { runAgent });
    assert.equal(held.outcome, 'blocked');
    assert.match(held.reason, /holding at a block/);
    assert.equal(runAgent.calls.length, 0, 'a held Autopilot launches nothing');
  });
});

test('clearing the hold lets the same phase be attempted again from the planner', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const statePath = join(sandbox.root, sandbox.config.state_file);
    await autopilot(sandbox.config, {
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_BLOCKED] }, sandbox)
    });
    /* The tree still holds the blocked attempt's work; a person resolves that. Here they
       reverted it, which is the ordinary case. */
    sandbox.git(['checkout', '--', '.']);
    sandbox.git(['clean', '-qfd', 'src']);
    saveState(statePath, { ...loadState(statePath), status: 'idle', blocked_reason: null });

    const result = await autopilot(sandbox.config, {
      once: true,
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] }, sandbox)
    });
    assert.equal(result.outcome, 'completed');
  });
});

test('a run interrupted with a clean tree resumes the same phase from the planner', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    /* What a killed process leaves behind: state mid-phase, roadmap still pending. */
    saveState(join(sandbox.root, sandbox.config.state_file), {
      current_phase: 'phase-01', current_attempt: 1, last_verified_commit: null,
      status: 'implementing', next_action: 'implementer', run_id: 'old', run_dir: 'old',
      blocked_reason: null, history: []
    });
    const messages = [];
    const result = await autopilot(sandbox.config, {
      once: true,
      log: (message) => messages.push(message),
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] }, sandbox)
    });
    assert.equal(result.outcome, 'completed');
    assert.ok(messages.some((message) => /resuming after an interrupted run/.test(message)));
    assert.equal(stateOf(sandbox).status, 'idle');
  });
});

test('an unreadable state file stops Autopilot rather than starting from a guess', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('.hearth/state.json', '{ not json');
    await assert.rejects(
      () => autopilot(sandbox.config, { runAgent: scriptedRunner({}, sandbox) }),
      /state file .* is unreadable/
    );
  });
});
