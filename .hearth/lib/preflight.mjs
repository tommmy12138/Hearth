/* The gate in front of a real implementation run.

   Every condition here is one that, if false, makes an autonomous phase unsafe rather than
   merely inconvenient. They are checked together and reported together, because an operator
   fixing one at a time learns about the next only after another failed launch.

   Planner-only preview uses the same checks minus the ones that only matter once something
   can be written: it still requires a repository, a safe branch, a valid roadmap and an
   available provider, but not qualification — since qualification is partly what a preview
   exists to help establish. */

import { makeGit, isRepository, currentBranch, dirtyPaths, headCommit } from './git.mjs';
import { loadRoadmap } from './roadmap.mjs';
import { lintFile } from './lint.mjs';
import { loadState } from './state.mjs';
import { select } from './providers/index.mjs';
import { checkQualification } from './qualification.mjs';
import { capabilityFor } from './capabilities.mjs';
import { join } from 'node:path';

function check(name, ok, detail) {
  return { name, ok, detail };
}

export async function preflight(config, { requireQualification = true, requireCleanTree = true } = {}) {
  const checks = [];
  const git = makeGit(config.repo_root);
  let selection = null;

  const inRepo = await isRepository(git);
  checks.push(check('git repository', inRepo, inRepo ? config.repo_root : `${config.repo_root} is not a Git repository`));
  if (!inRepo) return { ok: false, checks, selection };

  const branch = await currentBranch(git);
  const branchOk = branch === config.git.branch && !config.git.protected_branches.includes(branch);
  checks.push(check('branch', branchOk, branchOk
    ? branch
    : (config.git.protected_branches.includes(branch)
      ? `"${branch}" is protected; Autopilot will not run on it`
      : `on "${branch}" but configured for "${config.git.branch}"`)));

  const dirty = await dirtyPaths(git);
  const treeOk = !requireCleanTree || dirty.length === 0;
  checks.push(check('working tree', treeOk, dirty.length === 0
    ? 'clean'
    : `${dirty.length} uncommitted change(s)${requireCleanTree ? ' — Autopilot will not start over work it did not make' : ' (allowed for this command)'}`));

  let roadmapOk = false;
  let executablePhases = 0;
  try {
    const roadmap = loadRoadmap(join(config.repo_root, config.roadmap));
    const lint = lintFile(join(config.repo_root, config.roadmap));
    roadmapOk = lint.ok;
    executablePhases = roadmap.phases.filter((phase) => phase.status === 'pending' || phase.status === 'in_progress').length;
    checks.push(check('roadmap', roadmapOk, roadmapOk
      ? `${roadmap.phases.length} phase(s), ${executablePhases} executable`
      : `lint reports ${lint.errors} error(s) — run: npm run autopilot -- roadmap lint`));
  } catch (error) {
    checks.push(check('roadmap', false, error.message));
  }

  try {
    selection = await select(config);
    checks.push(check('provider', true, `${selection.name} ${selection.version ?? ''} (${selection.selectedBy})`.trim()));
    /* A provider that cannot enforce what every role needs must never reach a run. */
    const unsupported = ['planner', 'auditor', 'implementer', 'repairer']
      .filter((role) => !selection.module.supports(capabilityFor(role)));
    checks.push(check('capabilities', unsupported.length === 0, unsupported.length === 0
      ? 'READ_ONLY and WORKSPACE_WRITE both enforceable'
      : `${selection.name} cannot enforce the capability required by: ${unsupported.join(', ')}`));
  } catch (error) {
    checks.push(check('provider', false, error.message));
    checks.push(check('capabilities', false, 'not evaluated — no provider selected'));
  }

  if (selection) {
    const qualification = checkQualification(config, selection);
    checks.push(check('qualification', !requireQualification || qualification.qualified,
      qualification.qualified
        ? `${selection.name} ${selection.version} qualified ${String(qualification.record.qualified_at).slice(0, 10)}`
        : `${qualification.reason}${requireQualification ? '' : ' (not required for this command)'}`));
  } else if (requireQualification) {
    checks.push(check('qualification', false, 'not evaluated — no provider selected'));
  }

  const state = loadState(join(config.repo_root, config.state_file));
  const blocked = state.status === 'blocked';
  const interrupted = state.status === 'interrupted';
  checks.push(check('autopilot state', !blocked && !interrupted, blocked
    ? `holding at a block: ${state.blocked_reason ?? 'no reason recorded'} — clear with: unblock`
    : (interrupted
      ? `an interrupted run is awaiting a decision on ${state.current_phase} — see: recover`
      : state.status)));

  return {
    ok: checks.every((entry) => entry.ok),
    checks,
    selection,
    branch,
    head: await headCommit(git),
    dirty,
    executablePhases
  };
}
