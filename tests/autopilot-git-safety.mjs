/* Git safety is the part of Autopilot that has to be right on the day everything else is
   wrong. It commits and pushes unattended, so the tests below are all about the boundary:
   what it refuses to touch, what it refuses to start on, and what it does when a push does
   not land. Losing a user's uncommitted work once would be enough to make the whole system
   not worth having. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import { makeGit, assertSafeToStart, dirtyPaths, GitSafetyError } from '../.hearth/lib/git.mjs';
import { loadConfig, ConfigError } from '../.hearth/lib/config.mjs';
import { loadState } from '../.hearth/lib/state.mjs';
import { parseRoadmap } from '../.hearth/lib/roadmap.mjs';
import {
  makeSandbox, scriptedRunner, roadmapOf, phase, BRANCH,
  PLAN_OK, REPORT_OK, AUDIT_PASS
} from './support/autopilot-sandbox.mjs';

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

const IMPLEMENTED = { ...REPORT_OK, writes: { 'src/thing.js': 'export const thing = true;\n' } };
const PASSING = { planner: [PLAN_OK], implementer: [IMPLEMENTED], auditor: [AUDIT_PASS] };

test('Autopilot refuses to start when the working tree holds changes it did not make', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('README.md', '# edited by a person\n');
    sandbox.writeFile('notes.txt', 'half-finished thought\n');
    const runAgent = scriptedRunner({}, sandbox);

    const result = await autopilot(sandbox.config, { runAgent });

    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /changes Autopilot did not make/);
    assert.match(result.reason, /will not stash, reset or discard/);
    assert.equal(runAgent.calls.length, 0, 'no agent is launched over the user’s work');

    /* The work is still there, untouched. This is the assertion that matters most. */
    assert.equal(readFileSync(join(sandbox.root, 'README.md'), 'utf8'), '# edited by a person\n');
    assert.equal(readFileSync(join(sandbox.root, 'notes.txt'), 'utf8'), 'half-finished thought\n');
    assert.deepEqual(result.details.dirty.map((entry) => entry.slice(3)).sort(), ['README.md', 'notes.txt']);
  });
});

test('an untracked file alone is enough to stop a run', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('scratch/idea.md', 'later\n');
    const result = await autopilot(sandbox.config, { runAgent: scriptedRunner({}, sandbox) });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /changes Autopilot did not make/);
  });
});

test('Autopilot refuses to run on a protected branch whatever the configuration says', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.git(['checkout', '-q', '-b', 'main']);
    const config = { ...sandbox.config, git: { ...sandbox.config.git, branch: 'main' } };
    const git = makeGit(sandbox.root);
    await assert.rejects(() => assertSafeToStart(git, config), /protected branch "main"/);
  });
});

test('configuring the branch as main is refused before anything runs', () => {
  assert.throws(
    () => loadConfig('/nonexistent.json', { git: { branch: 'main' } }),
    ConfigError
  );
  assert.throws(
    () => loadConfig('/nonexistent.json', { git: { branch: 'main' } }),
    /is a protected branch/
  );
});

test('Autopilot refuses to run on a branch other than the one it was configured for', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.git(['checkout', '-q', '-b', 'somewhere-else']);
    const result = await autopilot(sandbox.config, { runAgent: scriptedRunner({}, sandbox) });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /configured for branch "autopilot-test" but the repository is on "somewhere-else"/);
    assert.match(result.reason, /Switch branches yourself/);
  });
});

test('the git wrapper refuses destructive commands outright', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const git = makeGit(sandbox.root);
    for (const args of [['reset', '--hard'], ['clean', '-fd'], ['rebase', 'main'], ['merge', 'main'], ['cherry-pick', 'abc']]) {
      await assert.rejects(() => git(args), GitSafetyError, `git ${args[0]} should be refused`);
    }
    await assert.rejects(() => git(['push', 'origin', 'HEAD', '--force']), /forced git operation/);
    await assert.rejects(() => git(['push', 'origin', 'HEAD', '--force-with-lease']), /forced git operation/);
  });
});

test('a successful phase pushes to the configured remote branch and records the commit', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')), configOverrides: { git: { branch: BRANCH, push: true, remote: 'origin' } } }, async (sandbox) => {
    const remote = sandbox.addRemote();
    const result = await autopilot(sandbox.config, { once: true, runAgent: scriptedRunner(PASSING, sandbox) });

    assert.equal(result.outcome, 'completed');
    const pushed = execFileSync('git', ['-C', remote, 'rev-parse', `refs/heads/${BRANCH}`], { encoding: 'utf8' }).trim();
    assert.equal(pushed, sandbox.head(), 'the remote branch is at the phase commit');
    assert.equal(loadState(join(sandbox.root, sandbox.config.state_file)).last_verified_commit, sandbox.head());
    assert.equal(JSON.parse(readFileSync(join(sandbox.root, '.hearth/reports/phase-01.json'), 'utf8')).pushed, true);
  });
});

test('a failed push keeps the local commit and stops rather than starting the next phase', async () => {
  await withSandbox({
    roadmap: roadmapOf(phase('phase-01'), phase('phase-02')),
    configOverrides: { git: { branch: BRANCH, push: true, remote: 'origin' } }
  }, async (sandbox) => {
    sandbox.addBrokenRemote();
    const before = sandbox.head();

    const result = await autopilot(sandbox.config, { runAgent: scriptedRunner(PASSING, sandbox) });

    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /was committed as [0-9a-f]{7,} but the push failed/);
    assert.notEqual(sandbox.head(), before, 'the local commit is preserved');
    assert.equal(sandbox.log().split('\n').length, 2);
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '', 'the commit is complete, not half-applied');
    assert.equal(parseRoadmap(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8')).phases[1].status, 'pending',
      'phase-02 was not started on top of an unpushed commit');
  });
});

test('nothing is committed while an audit is still outstanding', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const seen = [];
    const runAgent = scriptedRunner({
      planner: [PLAN_OK],
      implementer: [IMPLEMENTED],
      auditor: [AUDIT_PASS]
    }, sandbox);
    const wrapped = async (role, prompt) => {
      seen.push({ role, head: sandbox.head() });
      return runAgent(role, prompt);
    };
    wrapped.calls = runAgent.calls;

    await autopilot(sandbox.config, { once: true, runAgent: wrapped });

    for (const entry of seen) {
      assert.equal(entry.head, before, `HEAD had already moved when the ${entry.role} ran`);
    }
    assert.notEqual(sandbox.head(), before, 'the commit happened after the audit');
  });
});

test('a phase producing no changes at all is reported rather than committed empty', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const before = sandbox.head();
    const result = await autopilot(sandbox.config, {
      runAgent: scriptedRunner({ planner: [PLAN_OK], implementer: [REPORT_OK], auditor: [AUDIT_PASS] }, sandbox)
    });
    /* Only the roadmap status changed, so there is a commit — but the point is that the
       decision is explicit rather than an empty commit slipping through. */
    assert.equal(result.outcome, 'completed');
    assert.notEqual(sandbox.head(), before);
    assert.match(sandbox.git(['show', '--stat', 'HEAD']), /HEARTH_ROADMAP\.yaml/);
  });
});

test('dirty paths are read without a filename being able to forge an entry', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('a file with spaces.txt', 'x\n');
    sandbox.writeFile('quoted"name.txt', 'x\n');
    const paths = (await dirtyPaths(makeGit(sandbox.root))).map((entry) => entry.path).sort();
    assert.deepEqual(paths, ['a file with spaces.txt', 'quoted"name.txt']);
  });
});

test('a rename is reported as one change, not two', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.git(['mv', 'README.md', 'READ.md']);
    const paths = await dirtyPaths(makeGit(sandbox.root));
    assert.equal(paths.length, 1);
    assert.equal(paths[0].path, 'READ.md');
  });
});

test('configuration cannot be used to widen an agent past its capability', () => {
  /* One per provider, because each has its own escape hatch and only one of them was ever
     named in the bootstrap. */
  for (const [provider, flag] of [
    ['claude', '--dangerously-skip-permissions'],
    ['codex', '--dangerously-bypass-approvals-and-sandbox'],
    ['codex', '--dangerously-bypass-hook-trust'],
    ['claude', '--permission-prompt-tool']
  ]) {
    assert.throws(
      () => loadConfig('/nonexistent.json', { agent: { [provider]: { extra_args: [flag] } } }),
      /may not contain/,
      `${provider} ${flag} should have been refused`
    );
  }
  /* And the sandbox mode that would turn READ_ONLY into full access. */
  assert.throws(
    () => loadConfig('/nonexistent.json', { agent: { codex: { extra_args: ['-s', 'danger-full-access'] } } }),
    /danger-full-access/
  );
});
