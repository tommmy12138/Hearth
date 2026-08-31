#!/usr/bin/env node
/* Hearth Autopilot — the command line.
 *
 *   node .hearth/autopilot.mjs status
 *   node .hearth/autopilot.mjs dry-run
 *   node .hearth/autopilot.mjs run --once
 *   node .hearth/autopilot.mjs run --phase phase-01
 *   node .hearth/autopilot.mjs run
 *   node .hearth/autopilot.mjs unblock
 *
 * Read docs/AUTOPILOT.md before enabling the unattended form.
 */

import { existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, ConfigError } from './lib/config.mjs';
import { loadRoadmap, selectNextPhase, counts, RoadmapError } from './lib/roadmap.mjs';
import { loadState, saveState, note } from './lib/state.mjs';
import { makeGit, isRepository, currentBranch, dirtyPaths, headCommit } from './lib/git.mjs';
import { makeClaudeRunner, buildArgv } from './lib/runner.mjs';
import { autopilot } from './lib/orchestrator.mjs';
import { run as runProcess } from './lib/process.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

function parseArgs(argv) {
  const options = { command: 'run', phase: null, once: false, dryRun: false, maxAttempts: null, noPush: false };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('-')) options.command = rest.shift();
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--phase') options.phase = rest.shift() ?? null;
    else if (arg.startsWith('--phase=')) options.phase = arg.slice('--phase='.length);
    else if (arg === '--once') options.once = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--no-push') options.noPush = true;
    else if (arg === '--max-attempts') options.maxAttempts = Number.parseInt(rest.shift() ?? '', 10);
    else if (arg.startsWith('--max-attempts=')) options.maxAttempts = Number.parseInt(arg.slice('--max-attempts='.length), 10);
    else if (arg === '--help' || arg === '-h') options.command = 'help';
    else throw new Error(`unknown option "${arg}"`);
  }
  if (options.command === 'dry-run') { options.dryRun = true; options.command = 'run'; }
  return options;
}

const HELP = `Hearth Autopilot

  node .hearth/autopilot.mjs status              what state Autopilot is in
  node .hearth/autopilot.mjs dry-run             check setup and show the next phase; changes nothing
  node .hearth/autopilot.mjs run --once          run at most the next phase, then stop
  node .hearth/autopilot.mjs run --phase <id>    run one named phase
  node .hearth/autopilot.mjs run                 run pending phases until one stops it
  node .hearth/autopilot.mjs unblock             clear a recorded block after resolving it

Options
  --dry-run           validate and report; launch no agents, commit nothing
  --once              stop after one phase completes
  --phase <id>        select one phase by id
  --max-attempts <n>  override the retry budget for this run
  --no-push           commit locally, do not push

Configuration is .hearth/config.json. Documentation is docs/AUTOPILOT.md.
`;

function overridesFrom(options) {
  const overrides = {};
  if (Number.isInteger(options.maxAttempts) && options.maxAttempts > 0) overrides.max_attempts = options.maxAttempts;
  if (options.noPush) overrides.git = { push: false };
  return overrides;
}

async function status(config) {
  const roadmap = loadRoadmap(join(config.repo_root, config.roadmap));
  const state = loadState(join(config.repo_root, config.state_file));
  const tally = counts(roadmap);
  const selection = selectNextPhase(roadmap, null);
  const gitCmd = makeGit(config.repo_root);
  const inRepo = await isRepository(gitCmd);
  const branch = inRepo ? await currentBranch(gitCmd) : 'not a git repository';
  const dirty = inRepo ? await dirtyPaths(gitCmd) : [];

  const current = state.current_phase
    ? `${state.current_phase}${roadmap.phases.find((p) => p.id === state.current_phase)?.name ? ` — ${roadmap.phases.find((p) => p.id === state.current_phase).name}` : ''}`
    : (selection.phase ? `${selection.phase.id} — ${selection.phase.name} (not started)` : 'none');

  const lines = [
    'Hearth Autopilot',
    '',
    `Completed:     ${tally.completed} / ${tally.total}`,
    `Current:       ${current}`,
    `Status:        ${state.status}`,
    `Attempts:      ${state.current_attempt} / ${config.max_attempts}`,
    `Last verified: ${state.last_verified_commit ?? 'none'}`,
    `Next action:   ${state.status === 'blocked' ? 'a person' : state.next_action}`,
    '',
    `Branch:        ${branch}${branch === config.git.branch ? '' : ` (configured: ${config.git.branch})`}`,
    `Working tree:  ${dirty.length === 0 ? 'clean' : `${dirty.length} change(s) — Autopilot will not start`}`
  ];
  if (tally.total === 0) lines.push('', `The roadmap at ${config.roadmap} has no phases yet.`);
  if (state.status === 'blocked') {
    lines.push('', `Blocked: ${state.blocked_reason ?? 'no reason recorded'}`);
    if (state.run_dir) lines.push(`Reports: ${state.run_dir}`);
    lines.push('Clear the hold with: node .hearth/autopilot.mjs unblock');
  } else if (!selection.phase && tally.total > 0) {
    lines.push('', selection.reason);
  }
  for (const entry of dirty.slice(0, 20)) lines.push(`  ${entry.code} ${entry.path}`);
  console.log(lines.join('\n'));
  return 0;
}

/* Dry-run's real job: find out now, cheaply, what would fail later at 3am. */
async function checkDependencies(config) {
  const findings = [];
  const claude = await runProcess([config.claude.executable, '--version'], { cwd: config.repo_root, timeoutSeconds: 30 });
  if (claude.spawnError) {
    findings.push({ ok: false, what: `claude CLI (${config.claude.executable})`, detail: `not runnable: ${claude.spawnError}` });
  } else if (claude.code !== 0) {
    findings.push({ ok: false, what: `claude CLI (${config.claude.executable})`, detail: `--version exited ${claude.code}` });
  } else {
    findings.push({ ok: true, what: `claude CLI (${config.claude.executable})`, detail: claude.stdout.trim().split('\n')[0] });
  }
  const verifier = await runProcess([config.verify.command[0], '--version'], { cwd: config.repo_root, timeoutSeconds: 30 });
  findings.push(verifier.spawnError
    ? { ok: false, what: config.verify.command[0], detail: `not runnable: ${verifier.spawnError}` }
    : { ok: true, what: config.verify.command[0], detail: verifier.stdout.trim().split('\n')[0] });
  const gitCheck = await runProcess(['git', '--version'], { cwd: config.repo_root, timeoutSeconds: 30 });
  findings.push(gitCheck.spawnError
    ? { ok: false, what: 'git', detail: `not runnable: ${gitCheck.spawnError}` }
    : { ok: true, what: 'git', detail: gitCheck.stdout.trim() });
  for (const name of ['planner', 'implementer', 'auditor', 'repair']) {
    const path = join(config.repo_root, config.prompts_dir, `${name}.md`);
    findings.push({ ok: existsSync(path), what: `prompt ${name}.md`, detail: existsSync(path) ? 'present' : `missing at ${path}` });
  }
  /* Autopilot requires a clean working tree before every phase, so its own run artifacts
     have to be invisible to git. If they are not, the first phase succeeds and the second
     stops on a dirty tree Autopilot itself created. */
  for (const path of [config.state_file, `${config.runs_dir}/`, `${config.reports_dir}/`]) {
    const ignored = await runProcess(['git', 'check-ignore', '-q', path], { cwd: config.repo_root, timeoutSeconds: 30 });
    findings.push(ignored.code === 0
      ? { ok: true, what: `${path} is git-ignored`, detail: 'yes' }
      : { ok: false, what: `${path} is git-ignored`, detail: 'no — add it to .gitignore, or Autopilot will block itself on a dirty tree after the first phase' });
  }
  return findings;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(HELP);
    return 2;
  }
  if (options.command === 'help') { console.log(HELP); return 0; }

  let config;
  try {
    config = loadConfig(join(REPO_ROOT, '.hearth', 'config.json'), { repo_root: REPO_ROOT, ...overridesFrom(options) });
  } catch (error) {
    console.error(error instanceof ConfigError ? `Configuration problem: ${error.message}` : error.message);
    return 2;
  }

  try {
    if (options.command === 'status') return await status(config);

    if (options.command === 'unblock') {
      const path = join(config.repo_root, config.state_file);
      const state = loadState(path);
      if (state.status !== 'blocked') {
        console.log(`Autopilot is not blocked (status: ${state.status}). Nothing to clear.`);
        return 0;
      }
      saveState(path, note({ ...state, status: 'idle', blocked_reason: null, current_attempt: 0, next_action: 'planner' },
        { event: 'unblocked', was: state.blocked_reason }));
      console.log(`Cleared the hold on ${state.current_phase ?? 'the previous run'}.`);
      console.log('Autopilot will start that phase again from the planner on the next run.');
      return 0;
    }

    if (options.command !== 'run') {
      console.error(`unknown command "${options.command}"`);
      console.error(HELP);
      return 2;
    }

    if (options.dryRun) {
      console.log('Hearth Autopilot — dry run. Nothing will be changed, launched, committed or pushed.\n');
      const findings = await checkDependencies(config);
      for (const finding of findings) console.log(`  ${finding.ok ? '✓' : '✗'} ${finding.what}: ${finding.detail}`);
      const missing = findings.filter((finding) => !finding.ok);
      console.log('');

      const result = await autopilot(config, { phaseId: options.phase, once: true, dryRun: true, log: () => {} });
      if (result.outcome === 'nothing_to_do') {
        console.log(`No phase would run: ${result.reason}`);
      } else if (result.outcome === 'blocked') {
        console.log(`Autopilot would stop before starting: ${result.reason}`);
        if (result.details?.dirty) for (const entry of result.details.dirty) console.log(`    ${entry}`);
      } else {
        const { plan } = result;
        console.log(`Next phase:      ${plan.phase.id} — ${plan.phase.name} (${plan.phase.status})`);
        console.log(`Roadmap:         ${plan.counts.completed} completed, ${plan.counts.pending} pending, ${plan.counts.blocked} blocked, ${plan.counts.total} total`);
        console.log(`Branch:          ${plan.branch} @ ${plan.head?.slice(0, 7) ?? 'unknown'}`);
        console.log(`Agents:          ${plan.would_run.join(' → ')}`);
        console.log(`Verification:    ${plan.verify_command}`);
        console.log(`Retry budget:    ${plan.max_attempts} attempt(s)`);
        console.log(`On audit PASS:   commit "${plan.git.commit_message}", then push ${plan.git.push}`);
        console.log(`Never:           ${plan.git.never.join(', ')}`);
        console.log('\nAgent invocation that would be used (planner):');
        console.log(`  ${buildArgv(config, 'planner', '<prompt>').map((part) => (part.includes(' ') ? JSON.stringify(part) : part)).join(' ')}`);
      }
      if (missing.length > 0) {
        console.log(`\n${missing.length} dependency check(s) failed. Autopilot cannot run until they are resolved.`);
        return 1;
      }
      return 0;
    }

    const result = await autopilot(config, {
      phaseId: options.phase,
      once: options.once,
      dryRun: false,
      log: (message) => console.log(message),
      runAgent: makeClaudeRunner(config)
    });

    if (result.outcome === 'nothing_to_do') { console.log(`\nNothing to do: ${result.reason}`); return 0; }
    if (result.outcome === 'blocked') {
      const state = loadState(join(config.repo_root, config.state_file));
      const gitCmd = makeGit(config.repo_root);
      console.error('\n──────────────────────────────────────────────');
      console.error('Hearth Autopilot stopped and needs a person.\n');
      console.error(`What happened:    ${result.reason}`);
      if (result.details?.stage) console.error(`Where:            the ${result.details.stage} step` + (result.details.attempt ? `, attempt ${result.details.attempt}` : ''));
      if (result.details?.dirty) for (const entry of result.details.dirty) console.error(`                    ${entry}`);
      console.error(`Current phase:    ${state.current_phase ?? 'none'}`);
      console.error(`Branch:           ${await currentBranch(gitCmd)}`);
      console.error(`HEAD:             ${await headCommit(gitCmd)}`);
      console.error(`Last verified:    ${state.last_verified_commit ?? 'none'}`);
      const dirty = await dirtyPaths(gitCmd);
      console.error(`Working tree:     ${dirty.length === 0 ? 'clean' : `${dirty.length} uncommitted change(s)`}`);
      if (result.details?.run) console.error(`Run artifacts:    ${result.details.run}`);
      console.error(`Reports:          ${join(config.reports_dir)}`);
      console.error('\nNo later phase will be started. When the decision is made, clear the hold with:');
      console.error('  node .hearth/autopilot.mjs unblock');
      console.error('──────────────────────────────────────────────');
      return 1;
    }
    console.log(`\nDone. ${result.results.filter((entry) => entry.outcome === 'completed').length} phase(s) completed.`);
    return 0;
  } catch (error) {
    if (error instanceof RoadmapError) { console.error(`Roadmap problem: ${error.message}`); return 2; }
    console.error(error.stack ?? String(error));
    return 2;
  }
}

process.exitCode = await main();
