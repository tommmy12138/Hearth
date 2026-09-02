#!/usr/bin/env node
/* Hearth Autopilot — the command line.
 *
 *   node .hearth/autopilot.mjs status
 *   node .hearth/autopilot.mjs doctor
 *   node .hearth/autopilot.mjs roadmap lint
 *   node .hearth/autopilot.mjs dry-run
 *   node .hearth/autopilot.mjs plan --phase <id>
 *   node .hearth/autopilot.mjs qualify
 *   node .hearth/autopilot.mjs run --once | --phase <id> | (all pending)
 *   node .hearth/autopilot.mjs recover --audit | --abandon
 *   node .hearth/autopilot.mjs unblock
 *
 * Read docs/AUTOPILOT.md before enabling the unattended form.
 */

import { existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, ConfigError } from './lib/config.mjs';
import { loadRoadmap, selectNextPhase, counts, RoadmapError } from './lib/roadmap.mjs';
import { lintFile, formatLint } from './lib/lint.mjs';
import { loadState, saveState, note } from './lib/state.mjs';
import { makeGit, isRepository, currentBranch, dirtyPaths, headCommit } from './lib/git.mjs';
import { makeAgentRunner } from './lib/runner.mjs';
import { detect, select, ProviderError } from './lib/providers/index.mjs';
import { checkQualification, runnerFingerprint } from './lib/qualification.mjs';
import { preflight } from './lib/preflight.mjs';
import { loadLedger, describeSpend, totals } from './lib/usage.mjs';
import { autopilot } from './lib/orchestrator.mjs';
import { run as runProcess } from './lib/process.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

function parseArgs(argv) {
  const options = {
    command: 'run', sub: null, phase: null, once: false, dryRun: false,
    planOnly: false, noPush: false, maxAttempts: null, recoverMode: null, provider: null
  };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('-')) options.command = rest.shift();
  if (options.command === 'roadmap' && rest[0] && !rest[0].startsWith('-')) options.sub = rest.shift();
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--phase') options.phase = rest.shift() ?? null;
    else if (arg.startsWith('--phase=')) options.phase = arg.slice('--phase='.length);
    else if (arg === '--once') options.once = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--plan-only') options.planOnly = true;
    else if (arg === '--no-push') options.noPush = true;
    else if (arg === '--audit') options.recoverMode = 'audit';
    else if (arg === '--abandon') options.recoverMode = 'abandon';
    else if (arg === '--provider') options.provider = rest.shift() ?? null;
    else if (arg.startsWith('--provider=')) options.provider = arg.slice('--provider='.length);
    else if (arg === '--max-attempts') options.maxAttempts = Number.parseInt(rest.shift() ?? '', 10);
    else if (arg.startsWith('--max-attempts=')) options.maxAttempts = Number.parseInt(arg.slice('--max-attempts='.length), 10);
    else if (arg === '--help' || arg === '-h') options.command = 'help';
    else throw new Error(`unknown option "${arg}"`);
  }
  if (options.command === 'dry-run') { options.dryRun = true; options.command = 'run'; }
  if (options.command === 'plan') { options.planOnly = true; options.command = 'run'; }
  return options;
}

const HELP = `Hearth Autopilot

  status                     where things stand
  doctor                     repository, roadmap, provider and qualification health
  roadmap lint               validate the roadmap; launches no agent
  dry-run                    check setup and show the next phase; changes nothing
  plan --phase <id>          run ONLY a fresh read-only planner and save the spec
  qualify                    prove the real provider through the whole lifecycle
  run --once                 run at most the next phase, then stop
  run --phase <id>           run one named phase
  run                        run pending phases until one stops it
  recover --audit            verify interrupted work and put it to a fresh auditor
  recover --abandon          clear an interrupted run you have reverted yourself
  unblock                    clear a recorded block after resolving it

Options
  --dry-run  --once  --phase <id>  --provider <auto|codex|claude>
  --max-attempts <n>  --no-push

Configuration is .hearth/config.json (machine paths: .hearth/config.local.json).
Documentation is docs/AUTOPILOT.md.
`;

function overridesFrom(options) {
  const overrides = {};
  if (Number.isInteger(options.maxAttempts) && options.maxAttempts > 0) overrides.max_attempts = options.maxAttempts;
  if (options.noPush) overrides.git = { push: false };
  /* Naming a provider for one invocation, without editing config to do it. This cannot widen
     anything: an explicitly named provider that is missing is still a stop rather than a
     substitution, and qualification is recorded per provider, so `run --provider <other>`
     fails its preflight until that provider has been qualified in its own right. */
  if (options.provider) overrides.agent = { provider: options.provider };
  return overrides;
}

const pad = (label) => `${label} ${'.'.repeat(Math.max(2, 24 - label.length))}`;

async function status(config) {
  const roadmap = loadRoadmap(join(config.repo_root, config.roadmap));
  const state = loadState(join(config.repo_root, config.state_file));
  const tally = counts(roadmap);
  const selection = selectNextPhase(roadmap, null);
  const gitCmd = makeGit(config.repo_root);
  const inRepo = await isRepository(gitCmd);
  const branch = inRepo ? await currentBranch(gitCmd) : 'not a git repository';
  const dirty = inRepo ? await dirtyPaths(gitCmd) : [];

  const named = roadmap.phases.find((phase) => phase.id === state.current_phase);
  const current = state.current_phase
    ? `${state.current_phase}${named ? ` — ${named.name}` : ''}`
    : (selection.phase ? `${selection.phase.id} — ${selection.phase.name} (not started)` : 'none');

  const lines = [
    'Hearth Autopilot', '',
    `Completed:     ${tally.completed} / ${tally.total}`,
    `Current:       ${current}`,
    `Status:        ${state.status}`,
    `Attempts:      ${state.current_attempt} / ${config.max_attempts}`,
    `Last verified: ${state.last_verified_commit ?? 'none'}`,
    `Next action:   ${['blocked', 'interrupted'].includes(state.status) ? 'a person' : state.next_action}`,
    '',
    `Branch:        ${branch}${branch === config.git.branch ? '' : ` (configured: ${config.git.branch})`}`,
    `Working tree:  ${dirty.length === 0 ? 'clean' : `${dirty.length} change(s) — Autopilot will not start`}`,
    `Model spend:   ${describeSpend(loadLedger(join(config.repo_root, config.usage_file)), { ceilingUsd: config.budget.testing_usd, enforce: config.budget.enforce })}`
  ];
  if (tally.total === 0) lines.push('', `The roadmap at ${config.roadmap} has no phases yet.`);
  if (state.status === 'blocked') {
    lines.push('', `Blocked: ${state.blocked_reason ?? 'no reason recorded'}`);
    if (state.run_dir) lines.push(`Reports: ${state.run_dir}`);
    lines.push('Clear the hold with: node .hearth/autopilot.mjs unblock');
  } else if (state.status === 'interrupted') {
    lines.push('', `Interrupted: ${state.blocked_reason ?? 'a run stopped mid-phase'}`);
    lines.push('Choose: node .hearth/autopilot.mjs recover --audit   or   recover --abandon');
  } else if (!selection.phase && tally.total > 0) {
    lines.push('', selection.reason);
  }
  for (const entry of dirty.slice(0, 20)) lines.push(`  ${entry.code} ${entry.path}`);
  console.log(lines.join('\n'));
  return 0;
}

async function doctor(config) {
  const lines = ['Hearth Autopilot Doctor', ''];
  const gitCmd = makeGit(config.repo_root);
  const inRepo = await isRepository(gitCmd);
  const branch = inRepo ? await currentBranch(gitCmd) : '—';
  const dirty = inRepo ? await dirtyPaths(gitCmd) : [];

  lines.push('Repository');
  lines.push(`  ${pad('git repository')} ${inRepo ? 'PASS' : 'FAIL'}`);
  lines.push(`  ${pad('branch')} ${branch}${inRepo && branch !== config.git.branch ? `  (configured: ${config.git.branch})` : ''}`);
  lines.push(`  ${pad('working tree')} ${dirty.length === 0 ? 'clean' : `${dirty.length} change(s)`}`);

  lines.push('', 'Roadmap');
  const lint = lintFile(join(config.repo_root, config.roadmap));
  lines.push(`  ${pad('parse')} ${lint.parseError ? 'FAIL' : 'PASS'}`);
  if (lint.parseError) lines.push(`  ${pad('error')} ${lint.parseError}`);
  lines.push(`  ${pad('lint')} ${lint.ok ? 'PASS' : `FAIL (${lint.errors} error(s))`}`);
  const executable = lint.roadmap?.phases.filter((phase) => phase.status === 'pending' || phase.status === 'in_progress').length ?? 0;
  lines.push(`  ${pad('executable phases')} ${executable}`);

  lines.push('', 'Providers');
  const detection = await detect(config);
  for (const entry of detection) {
    lines.push(`  ${pad(entry.name)} ${entry.available ? `AVAILABLE  ${entry.version ?? ''}` : 'UNAVAILABLE'}`);
    if (!entry.available) lines.push(`  ${pad('')} ${entry.detail}`);
  }

  lines.push('', 'Configured');
  lines.push(`  ${pad('provider')} ${config.agent.provider}`);
  let selection = null;
  let selectionError = null;
  try {
    selection = await select(config, { detection });
    lines.push(`  ${pad('selected')} ${selection.name} ${selection.version ?? ''} (${selection.selectedBy})`);
    lines.push(`  ${pad('executable')} ${selection.executable}`);
    lines.push(`  ${pad('capabilities')} READ_ONLY + WORKSPACE_WRITE enforceable`);
  } catch (error) {
    selectionError = error.message;
    lines.push(`  ${pad('selected')} none`);
    lines.push(`  ${pad('reason')} ${error.message}`);
  }

  lines.push('', 'Qualification');
  const fingerprint = runnerFingerprint(config.repo_root);
  if (selection) {
    const qualification = checkQualification(config, selection, { fingerprint });
    lines.push(`  ${pad('provider')} ${selection.name}`);
    lines.push(`  ${pad('status')} ${qualification.qualified ? 'QUALIFIED' : 'NOT QUALIFIED'}`);
    if (qualification.qualified) {
      lines.push(`  ${pad('qualified at')} ${qualification.record.qualified_at}`);
      lines.push(`  ${pad('autopilot commit')} ${String(qualification.record.autopilot_commit ?? 'unknown').slice(0, 12)}`);
    } else {
      lines.push(`  ${pad('reason')} ${qualification.reason}`);
    }
  } else {
    lines.push(`  ${pad('status')} NOT QUALIFIED`);
    lines.push(`  ${pad('reason')} no provider selected`);
  }
  lines.push(`  ${pad('runner fingerprint')} ${fingerprint}`);

  lines.push('', 'Autopilot');
  lines.push(`  ${pad('config')} PASS`);
  const prompts = ['planner', 'implementer', 'auditor', 'repair']
    .filter((nm) => !existsSync(join(config.repo_root, config.prompts_dir, `${nm}.md`)));
  lines.push(`  ${pad('prompts')} ${prompts.length === 0 ? 'PASS' : `FAIL (missing ${prompts.join(', ')})`}`);
  let stateOk = true;
  let state = null;
  try { state = loadState(join(config.repo_root, config.state_file)); } catch { stateOk = false; }
  lines.push(`  ${pad('state')} ${stateOk ? `PASS (${state.status})` : 'FAIL (unreadable)'}`);

  lines.push('', 'Model spend');
  const ledger = loadLedger(join(config.repo_root, config.usage_file));
  const spend = totals(ledger);
  lines.push(`  ${pad('measured')} $${spend.measuredUsd.toFixed(2)} across ${spend.measuredCalls} call(s)`);
  lines.push(`  ${pad('unpriced calls')} ${spend.unmeasuredCalls} (the provider reports no cost for these)`);
  lines.push(`  ${pad('testing ceiling')} ${config.budget.enforce ? `$${config.budget.testing_usd.toFixed(2)} — enforced before each role` : 'not enforced'}`);

  const gate = await preflight(config);
  const ready = gate.ok && executable > 0;
  lines.push('', `${pad('Ready for Hearth run')} ${ready ? 'YES' : 'NO'}`);
  if (!ready) {
    const failing = gate.checks.filter((entry) => !entry.ok).map((entry) => `${entry.name} — ${entry.detail}`);
    if (executable === 0) failing.push('roadmap — no executable phase (this is expected until the roadmap is written)');
    lines.push(`Reason: ${failing.join('; ')}`);
  }
  console.log(lines.join('\n'));
  return ready ? 0 : 1;
}

async function checkDependencies(config) {
  const findings = [];
  const detection = await detect(config);
  for (const entry of detection) {
    findings.push({ ok: entry.available, what: `provider ${entry.name}`, detail: entry.available ? (entry.version ?? 'available') : entry.detail });
  }
  try {
    const selection = await select(config, { detection });
    findings.push({ ok: true, what: 'selected provider', detail: `${selection.name} (${selection.selectedBy})` });
  } catch (error) {
    findings.push({ ok: false, what: 'selected provider', detail: error.message });
  }
  const verifier = await runProcess([config.verify.command[0], '--version'], { cwd: config.repo_root, timeoutSeconds: 30 });
  findings.push(verifier.spawnError
    ? { ok: false, what: config.verify.command[0], detail: `not runnable: ${verifier.spawnError}` }
    : { ok: true, what: config.verify.command[0], detail: verifier.stdout.trim().split('\n')[0] });
  const gitCheck = await runProcess(['git', '--version'], { cwd: config.repo_root, timeoutSeconds: 30 });
  findings.push(gitCheck.spawnError
    ? { ok: false, what: 'git', detail: `not runnable: ${gitCheck.spawnError}` }
    : { ok: true, what: 'git', detail: gitCheck.stdout.trim() });
  for (const nm of ['planner', 'implementer', 'auditor', 'repair']) {
    const path = join(config.repo_root, config.prompts_dir, `${nm}.md`);
    findings.push({ ok: existsSync(path), what: `prompt ${nm}.md`, detail: existsSync(path) ? 'present' : `missing at ${path}` });
  }
  for (const path of [config.state_file, config.qualification_file, config.usage_file, `${config.runs_dir}/`, `${config.reports_dir}/`]) {
    const ignored = await runProcess(['git', 'check-ignore', '-q', path], { cwd: config.repo_root, timeoutSeconds: 30 });
    findings.push(ignored.code === 0
      ? { ok: true, what: `${path} is git-ignored`, detail: 'yes' }
      : { ok: false, what: `${path} is git-ignored`, detail: 'no — add it to .gitignore, or Autopilot will block itself on a dirty tree' });
  }
  return findings;
}

function reportStop(result, config, extra = {}) {
  console.error('\n──────────────────────────────────────────────');
  console.error('Hearth Autopilot stopped and needs a person.\n');
  console.error(`What happened:    ${result.reason}`);
  if (result.details?.stage) console.error(`Where:            the ${result.details.stage} step${result.details.attempt ? `, attempt ${result.details.attempt}` : ''}`);
  for (const entry of result.details?.dirty ?? []) console.error(`                    ${entry}`);
  for (const [key, value] of Object.entries(extra)) console.error(`${key.padEnd(18)}${value}`);
  if (result.details?.run) console.error(`Run artifacts:    ${result.details.run}`);
  console.error(`Reports:          ${config.reports_dir}`);
  console.error('──────────────────────────────────────────────');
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
    if (options.command === 'doctor') return await doctor(config);

    if (options.command === 'roadmap') {
      if (options.sub !== 'lint') {
        console.error(`unknown roadmap subcommand "${options.sub ?? ''}"; the only one is: roadmap lint`);
        return 2;
      }
      const path = join(config.repo_root, config.roadmap);
      const result = lintFile(path);
      console.log(formatLint(result, config.roadmap));
      return result.ok ? 0 : 1;
    }

    if (options.command === 'qualify') {
      const { qualify } = await import('./lib/qualify.mjs');
      return await qualify(config, { log: (message) => console.log(message) });
    }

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

    if (options.command === 'recover') {
      const path = join(config.repo_root, config.state_file);
      const state = loadState(path);
      if (state.status !== 'interrupted') {
        console.log(`Autopilot has no interrupted run to recover (status: ${state.status}).`);
        return 0;
      }
      const gitCmd = makeGit(config.repo_root);
      const dirty = await dirtyPaths(gitCmd);
      if (!options.recoverMode) {
        console.log(`An interrupted run of ${state.current_phase} left ${dirty.length} change(s) in the working tree:\n`);
        for (const entry of dirty) console.log(`  ${entry.code} ${entry.path}`);
        console.log('\nInspect them with: git diff');
        console.log('\nThen choose one:');
        console.log('  recover --audit     verify this work and put it to a fresh, independent auditor');
        console.log('  recover --abandon   after you have reverted it yourself; clears the interrupted state');
        console.log('\nAutopilot will not revert or discard anything on your behalf.');
        return 0;
      }
      if (options.recoverMode === 'abandon') {
        if (dirty.length > 0) {
          console.error(`The working tree still holds ${dirty.length} change(s). Revert them yourself first, then run recover --abandon.`);
          for (const entry of dirty.slice(0, 20)) console.error(`  ${entry.code} ${entry.path}`);
          return 1;
        }
        saveState(path, note({ ...state, status: 'idle', blocked_reason: null, current_attempt: 0, next_action: 'planner' },
          { event: 'recovery-abandoned', phase: state.current_phase }));
        console.log(`Cleared the interrupted run of ${state.current_phase}. The working tree is clean.`);
        return 0;
      }
      /* recover --audit falls through into the run path below with recover: true. */
    }

    if (options.command !== 'run' && options.command !== 'recover') {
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
      const gate = await preflight(config);
      console.log('Preflight');
      for (const entry of gate.checks) console.log(`  ${entry.ok ? '✓' : '✗'} ${entry.name}: ${entry.detail}`);
      console.log('');

      const result = await autopilot(config, { phaseId: options.phase, once: true, dryRun: true, log: () => {} });
      if (result.outcome === 'nothing_to_do') {
        console.log(`No phase would run: ${result.reason}`);
      } else if (result.outcome === 'blocked') {
        console.log(`Autopilot would stop before starting: ${result.reason}`);
        for (const entry of result.details?.dirty ?? []) console.log(`    ${entry}`);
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
      }
      const blockers = missing.length + gate.checks.filter((entry) => !entry.ok).length;
      if (blockers > 0) {
        console.log(`\n${blockers} check(s) failed. Autopilot cannot run until they are resolved.`);
        return 1;
      }
      return 0;
    }

    /* Everything past here launches real agents. */
    let selection;
    try {
      selection = await select(config);
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      console.error(`No agent provider is available: ${error.message}`);
      return 1;
    }

    /* Planner-only preview is deliberately gated more lightly: it writes nothing, spends no
       attempt, and is one of the ways an operator establishes qualification in the first
       place. It still requires a repository, a safe branch, a valid roadmap and a provider
       that can enforce READ_ONLY. */
    const gate = await preflight(config, {
      requireQualification: !options.planOnly,
      requireCleanTree: !options.planOnly && options.command !== 'recover'
    });
    if (!gate.ok) {
      console.error('Preflight failed. Autopilot will not launch an agent.\n');
      for (const entry of gate.checks) console.error(`  ${entry.ok ? '✓' : '✗'} ${entry.name}: ${entry.detail}`);
      return 1;
    }

    const result = await autopilot(config, {
      phaseId: options.phase,
      once: options.once,
      planOnly: options.planOnly,
      recover: options.command === 'recover',
      preflightResult: gate,
      log: (message) => console.log(message),
      runAgent: makeAgentRunner(config, selection)
    });

    if (result.outcome === 'nothing_to_do') { console.log(`\nNothing to do: ${result.reason}`); return 0; }
    if (result.outcome === 'planned') {
      console.log('\nPlanner preview complete. Nothing was implemented, committed or marked in progress.');
      console.log(`  execution specification: ${result.plan.specPath}`);
      console.log(`  planner output:          ${result.plan.plannerPath}`);
      console.log(`  run artifacts:           ${result.plan.run}`);
      console.log('\nRead the specification. If it is vague or wrong, improve the roadmap phase and run this again.');
      return 0;
    }
    if (result.outcome === 'blocked') {
      const state = loadState(join(config.repo_root, config.state_file));
      const gitCmd = makeGit(config.repo_root);
      const dirty = await dirtyPaths(gitCmd);
      reportStop(result, config, {
        'Current phase:': state.current_phase ?? 'none',
        'Branch:': await currentBranch(gitCmd),
        'HEAD:': await headCommit(gitCmd),
        'Last verified:': state.last_verified_commit ?? 'none',
        'Working tree:': dirty.length === 0 ? 'clean' : `${dirty.length} uncommitted change(s)`
      });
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
