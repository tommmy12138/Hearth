/* The lifecycle.

   Planner → Implementer → verify → Auditor → (Repairer → verify → Auditor)* → commit.

   Five rules govern everything below:

   1. No role shares context with another. Each is a fresh session, and what one knows
      about another is only what was written to disk.
   2. Autopilot never decides that a phase passed. Only an auditor's validated PASS does.
   3. **An auditor's PASS is necessary and never sufficient.** Red can never commit. A
      failing required gate is not put to an auditor at all, and the deterministic commit
      gate re-checks a fresh, green, non-stale verification of the exact tree immediately
      before the commit is created. Rule 2 says who may approve; this one says what no
      approval can override. It is here because on 2026-09-03 an auditor read a truncated
      log, matched a filename against a configured exemption, and passed a red suite that
      Autopilot then committed and pushed.
   4. Every path out of this file is either a commit or a stop that explains itself. There
      is no third outcome where work is silently abandoned.
   5. Stopping is a success. The system exists to remove routing, not oversight. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { run as runProcess } from './process.mjs';
import * as git from './git.mjs';
import * as schema from './schema.mjs';
import { openRun, writeReport, tail } from './runlog.mjs';
import { loadRoadmap, selectNextPhase, writePhaseFields, counts } from './roadmap.mjs';
import { loadState, saveState, note, MID_PHASE_STATUSES } from './state.mjs';
import { preflight } from './preflight.mjs';
import { buildPlanningContext } from './planning-context.mjs';
import { runVerification, summarizeVerification, isGreen, failingGates, isEnvironmentalOnly } from './verification.mjs';
import { evaluateCommitGate, evaluatePushGate, workingStateFingerprint } from './commit-gate.mjs';

export const OUTCOMES = Object.freeze(['completed', 'blocked', 'nothing_to_do', 'dry_run']);

function render(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => (
    Object.hasOwn(values, key) ? String(values[key]) : match
  ));
}

function readPrompt(config, name) {
  return readFileSync(join(config.repo_root, config.prompts_dir, `${name}.md`), 'utf8');
}

function bulleted(items, empty = '_none_') {
  return items.length === 0 ? empty : items.map((item) => `- ${item}`).join('\n');
}

/* Deliberately not a list of test files an agent may discount.

   The previous version of this function handed every role the contents of
   `verify.environmental_failures` — filenames — under the heading "these fail for
   environmental reasons and are not evidence against the phase". That sentence is what an
   auditor used to excuse a real assertion failure in `tests/browser-smoke.mjs` while Chrome
   was running fine. Whether a prerequisite was actually missing is now probed per run and
   reported per gate, so the only thing agents are told is what was measured. */
function environmentText(config) {
  const probes = config.verify.environment_probes ?? [];
  if (probes.length === 0) return '_no external prerequisites are declared for this suite_';
  return probes.map((probe) => `- \`${probe.gate}\` requires ${probe.url}`).join('\n');
}

function blocked(phaseId, reason, details = {}) {
  return { outcome: 'blocked', phaseId, reason, details };
}

/* One controlled correction attempt. The agent has already done its work; this asks only
   for the report in the required shape, and explicitly forbids touching files again. */
const CORRECTION = {
  planner: 'Your previous reply could not be parsed. Do not change any files. Reply with ONLY the JSON object described in your instructions, in a ```json fenced block, and nothing else.',
  implementer: 'Your previous reply could not be parsed. The work is already in the working tree — do NOT change any files, do NOT commit. Reply with ONLY the JSON completion report described in your instructions, in a ```json fenced block, and nothing else.',
  repairer: 'Your previous reply could not be parsed. The work is already in the working tree — do NOT change any files, do NOT commit. Reply with ONLY the JSON completion report described in your instructions, in a ```json fenced block, and nothing else.',
  auditor: 'Your previous reply could not be parsed. Do not change any files. Reply with ONLY the JSON verdict object described in your instructions, in a ```json fenced block, and nothing else. `verdict` must be exactly PASS, RETRY or BLOCKED.'
};

/* Runs one role and validates its structured output. Returns either
   { ok: true, value } or { ok: false, reason } — never a partially trusted result. */
async function askRole(ctx, role, prompt, validate, artifactName) {
  const { runAgent, runDir } = ctx;
  const attempts = [];
  for (const [index, text] of [prompt, `${prompt}\n\n---\n\n${CORRECTION[role]}`].entries()) {
    if (index === 1) ctx.log(`  ${role}: output was malformed; asking once for the JSON alone`);
    const response = await runAgent(role, text, { runDir: runDir.dir, label: `${artifactName}${index === 1 ? '.retry' : ''}` });
    attempts.push(response);
    runDir.write(`${artifactName}.raw-${index + 1}.txt`, String(response.text ?? response.error ?? ''));
    if (!response.ok) {
      /* A session that failed to start or crashed is not a parse problem, and repeating it
         is unlikely to help. Stop on the first one. */
      return { ok: false, reason: response.error };
    }
    try {
      const value = validate(schema.extractJson(response.text));
      runDir.write(`${artifactName}.json`, value);
      return { ok: true, value, response };
    } catch (error) {
      attempts[attempts.length - 1].parseError = error.message;
      if (index === 1) {
        return { ok: false, reason: `the ${role} returned output that could not be validated: ${error.message}` };
      }
    }
  }
  return { ok: false, reason: `the ${role} returned unusable output` };
}

/* Runs the suite and returns what it proved, as data.

   The raw log is still written, because a person reading a run directory needs it. It is no
   longer what any decision reads: `result.required_gates` is the answer, it is written beside
   the log as `<label>.verification.json`, and it carries the fingerprint of the tree it
   verified so a later edit cannot ride it to a commit. */
async function verify(ctx, label) {
  const { config, runDir, gitCmd } = ctx;
  ctx.log(`  running ${config.verify.command.join(' ')}`);
  const fingerprint = await workingStateFingerprint(gitCmd).catch(() => null);
  const result = await runVerification(config, { runner: ctx.runProcess ?? runProcess, fingerprint });
  runDir.write(`${label}.log`, result.log);
  const { log, ...canonical } = result;
  runDir.write(`${label}.verification.json`, canonical);
  const failing = failingGates(result);
  ctx.log(`  verification: ${result.overall}${failing.length ? ` — ${failing.length} failing gate(s): ${failing.map((gate) => gate.name).join(', ')}` : ''}`);
  return result;
}

async function plan(ctx, phase, previousReport) {
  const { config, gitCmd, runDir } = ctx;
  ctx.log('  planner: building the execution specification');

  /* The roadmap already states this phase's boundaries and its verification commands. Not
     passing them made the planner derive by exploration what a person had already written
     down twenty lines away in the same file, which is the largest single reason four runs
     against Hearth reached fifty turns without producing a specification. */
  const context = buildPlanningContext({
    repoRoot: config.repo_root,
    phase,
    trackedPaths: await git.trackedFiles(gitCmd),
    settings: config.planner
  });

  const prompt = render(readPrompt(config, 'planner'), {
    PHASE_ID: phase.id,
    PHASE_NAME: phase.name,
    PHASE_OBJECTIVE: phase.objective,
    PHASE_ACCEPTANCE: bulleted(phase.acceptance_criteria, '_the roadmap listed none; derive them from the objective and say so_'),
    PHASE_NON_GOALS: bulleted(phase.non_goals, '_the roadmap listed none; derive them and be generous_'),
    PHASE_VERIFICATION: bulleted(phase.verification, '_the roadmap listed none; name the commands that prove this phase_'),
    PHASE_NOTES: phase.notes.trim() || '_none_',
    PHASE_EVIDENCE: context.evidence,
    FOUNDATION: context.foundation,
    REPO_ROOT: config.repo_root,
    BRANCH: ctx.branch,
    HEAD: ctx.baseCommit ?? 'unknown',
    RECENT_LOG: await git.recentLog(gitCmd, 15),
    PREVIOUS_REPORT: previousReport
      ? `# The previous phase's completion report\n\n\`\`\`json\n${JSON.stringify(previousReport, null, 2)}\n\`\`\``
      : '_No previous phase report is on record._'
  });
  runDir.write('planner.context.json', {
    referenced: context.referenced,
    large: context.large,
    foundation: context.documents.map(({ path, bytes, truncated }) => ({ path, bytes, truncated })),
    promptBytes: prompt.length
  });
  runDir.write('planner.prompt.md', prompt);
  const result = await askRole(ctx, 'planner', prompt, schema.validatePlan, 'planner');
  if (!result.ok) return result;
  if (result.value.blocked) {
    return { ok: false, reason: `the planner stopped: ${result.value.blocked_reason}`, planner: result.value };
  }
  runDir.write('execution-spec.md', result.value.specification_markdown);
  return result;
}

async function implement(ctx, phase, attempt, specification, previous, audit) {
  const { config, runDir } = ctx;
  const role = attempt === 1 ? 'implementer' : 'repairer';
  ctx.log(`  ${role}: attempt ${attempt} of ${config.max_attempts}`);
  const shared = {
    REPO_ROOT: config.repo_root,
    BRANCH: ctx.branch,
    VERIFY_COMMAND: config.verify.command.join(' '),
    ENVIRONMENT_PREREQUISITES: environmentText(config),
    SPECIFICATION: specification
  };
  const prompt = role === 'implementer'
    ? render(readPrompt(config, 'implementer'), shared)
    : render(readPrompt(config, 'repair'), {
      ...shared,
      ATTEMPT: attempt,
      MAX_ATTEMPTS: config.max_attempts,
      IMPLEMENTATION_REPORT: JSON.stringify(previous, null, 2),
      VERDICT: audit.verdict,
      CONFIDENCE: audit.confidence,
      AUDIT_SUMMARY: audit.summary,
      AUDIT_ISSUES: bulleted(audit.issues.map((issue) => `**${issue.severity}** — ${issue.description}${issue.evidence ? ` (${issue.evidence})` : ''}`))
    });
  const label = `${role === 'implementer' ? 'implementer' : 'repair'}-${String(attempt).padStart(2, '0')}`;
  runDir.write(`${label}.prompt.md`, prompt);
  return askRole(ctx, role, prompt, schema.validateImplementation, label);
}

async function audit(ctx, phase, attempt, specification, report, verification) {
  const { config, gitCmd, runDir } = ctx;
  ctx.log('  auditor: independent review in a fresh session');
  const diff = await git.workingDiff(gitCmd);
  const prompt = render(readPrompt(config, 'auditor'), {
    PHASE_ID: phase.id,
    PHASE_NAME: phase.name,
    PHASE_OBJECTIVE: phase.objective,
    PHASE_ACCEPTANCE: bulleted(phase.acceptance_criteria, '_the roadmap listed none; judge against the objective and the specification_'),
    SPECIFICATION: specification,
    IMPLEMENTATION_REPORT: JSON.stringify(report, null, 2),
    DIFF: tail(diff, 60000) || '_the working tree is unchanged_',
    BASE_COMMIT: ctx.baseCommit ?? 'HEAD',
    VERIFY_COMMAND: config.verify.command.join(' '),
    VERIFY_EXIT_CODE: verification.exit_code,
    /* The structured result, in full and first. It is not derived from the excerpt below and
       cannot be changed by trimming it. */
    VERIFICATION_SUMMARY: summarizeVerification(verification, { maxExcerpt: 12000 }),
    ENVIRONMENT_PREREQUISITES: environmentText(config),
    MIN_CONFIDENCE: config.min_pass_confidence
  });
  const label = `audit-${String(attempt).padStart(2, '0')}`;
  runDir.write(`${label}.prompt.md`, prompt);
  return askRole(ctx, 'auditor', prompt, schema.validateAudit, label);
}

async function commitAndPush(ctx, phase, report, { verification = null, audit = null } = {}) {
  const { config, gitCmd, paths } = ctx;

  /* The independent precondition, checked here rather than trusted from upstream.

     Everything that reaches this function has already been through the lifecycle, and on
     2026-09-03 that was exactly the problem: each step believed the previous one. So this
     re-derives the tree's fingerprint now, compares it against the tree the verification
     actually covered, and refuses on anything short of a fresh green result — whatever the
     auditor said, and whatever state the run thinks it is in. */
  const currentFingerprint = await workingStateFingerprint(gitCmd).catch(() => null);
  const gate = evaluateCommitGate({
    verification,
    currentFingerprint,
    audit,
    minPassConfidence: config.min_pass_confidence
  });
  if (!gate.allowed) {
    return { ok: false, gateDenied: true, reason: `the commit gate refused this commit: ${gate.reasons.join('; ')}` };
  }

  /* The roadmap status change rides in the same commit as the work it describes, so the
     record of "this phase is done" and the phase itself can never disagree in history. */
  writePhaseFields(paths.roadmap, phase.id, {
    status: 'completed',
    completed_at: new Date().toISOString().slice(0, 10)
  });
  const message = render(config.git.commit_message_template.replace(/\{\{(name|id)\}\}/g, (m, k) => `{{${k.toUpperCase()}}}`), {
    NAME: phase.name,
    ID: phase.id
  });
  ctx.log(`  committing: ${message}`);
  const committed = await git.commitPhase(gitCmd, { message });
  if (!committed.committed) {
    return { ok: false, reason: `nothing was committed: ${committed.reason}` };
  }
  let pushed = { pushed: false, detail: 'push is disabled in configuration' };
  const pushGate = evaluatePushGate({ commitAllowed: gate.allowed, committed: committed.committed });
  if (config.git.push && !pushGate.allowed) {
    return { ok: false, reason: `the push gate refused: ${pushGate.reasons.join('; ')}`, sha: committed.sha };
  }
  if (config.git.push) {
    ctx.log(`  pushing to ${config.git.remote}/${config.git.branch}`);
    pushed = await git.push(gitCmd, { remote: config.git.remote, branch: config.git.branch });
    if (!pushed.pushed) {
      /* The commit stands. Stopping here is the point: continuing would build later phases
         on top of work the remote has never seen. */
      return { ok: false, reason: `the phase was committed as ${committed.sha} but the push failed: ${pushed.detail}`, sha: committed.sha };
    }
  }
  return { ok: true, sha: committed.sha, pushed, report };
}

/* One phase, start to finish. Returns an outcome; never throws for an expected stop. */
export async function executePhase(ctx, phase, { previousReport = null, planOnly = false } = {}) {
  const { config, paths } = ctx;
  if (!planOnly) {
    ctx.setState((state) => ({ ...state, current_phase: phase.id, status: 'planning', next_action: 'planner', run_id: ctx.runDir.id, run_dir: ctx.runDir.dir, blocked_reason: null }));
  }

  const planned = await plan(ctx, phase, previousReport);
  if (!planned.ok) return blocked(phase.id, planned.reason, { stage: 'planner', run: ctx.runDir.dir });
  const specification = planned.value.specification_markdown;

  /* Planner-only preview stops here, deliberately before any state that would suggest the
     phase had been started. Nothing is marked in progress, no attempt is spent, and the
     preview can be run again as many times as it takes to get the phase definition right. */
  if (planOnly) {
    return {
      outcome: 'planned',
      phaseId: phase.id,
      specPath: ctx.runDir.path('execution-spec.md'),
      plannerPath: ctx.runDir.path('planner.json'),
      run: ctx.runDir.dir,
      plan: planned.value
    };
  }

  let report = null;
  let verdict = null;

  for (let attempt = 1; attempt <= config.max_attempts; attempt += 1) {
    ctx.setState((state) => ({ ...state, current_attempt: attempt, status: attempt === 1 ? 'implementing' : 'repairing', next_action: attempt === 1 ? 'implementer' : 'repairer' }));

    const implemented = await implement(ctx, phase, attempt, specification, report, verdict);
    if (!implemented.ok) return blocked(phase.id, implemented.reason, { stage: 'implementer', attempt, run: ctx.runDir.dir });
    report = implemented.value;
    if (report.status === 'blocked') {
      return blocked(phase.id, `the implementer stopped: ${report.blocked_reason}`, { stage: 'implementer', attempt, run: ctx.runDir.dir });
    }

    ctx.setState((state) => ({ ...state, status: 'verifying', next_action: 'verify' }));
    const verification = await verify(ctx, `tests-${String(attempt).padStart(2, '0')}`);
    if (verification.spawn_error) {
      return blocked(phase.id, `the verification command could not be run: ${verification.spawn_error}`, { stage: 'verify', attempt, run: ctx.runDir.dir });
    }

    /* A failing required gate is not an opinion, so it is not put to one.

       This is the branch the 2026-09-03 false PASS went through. It used to fall straight
       into the auditor, which meant the only thing standing between a red suite and a commit
       was whether a model found the failure in a truncated log and declined to excuse it. Now
       red never reaches an auditor at all: it is repaired while attempts remain, and blocks
       when they run out. An environmental failure is reported as such and still blocks — the
       machine being wrong is a reason to go and fix the machine, not to commit. */
    if (!isGreen(verification)) {
      const failing = failingGates(verification);
      const detail = failing.map((gate) => `${gate.name} — ${gate.reason}`).join('; ');
      const environmental = isEnvironmentalOnly(verification);
      verdict = {
        verdict: 'RETRY',
        confidence: 1,
        summary: `Verification failed before any audit. ${failing.length} required gate(s) failed: ${detail}`,
        issues: failing.map((gate) => ({
          severity: 'blocking',
          description: `Required gate \`${gate.name}\` failed (${gate.failure_type}). ${gate.reason}`,
          evidence: `environment_ready=${gate.environment_ready}, executed=${gate.executed}, environmental=${gate.environmental}`
        }))
      };
      if (attempt >= config.max_attempts) {
        return blocked(
          phase.id,
          `verification did not pass and the retry budget is exhausted. Failing gate(s): ${detail}`,
          { stage: 'verify', attempt, verification: verification.required_gates, environmental, run: ctx.runDir.dir }
        );
      }
      ctx.log(`  verification failed — repairing rather than auditing (attempt ${attempt} of ${config.max_attempts})`);
      continue;
    }

    ctx.setState((state) => ({ ...state, status: 'auditing', next_action: 'auditor' }));
    const audited = await audit(ctx, phase, attempt, specification, report, verification);
    if (!audited.ok) {
      /* Malformed audit output is never read as approval. */
      return blocked(phase.id, audited.reason, { stage: 'auditor', attempt, run: ctx.runDir.dir });
    }
    verdict = audited.value;
    ctx.log(`  auditor: ${verdict.verdict} (confidence ${verdict.confidence})`);

    if (verdict.verdict === 'BLOCKED') {
      return blocked(phase.id, `the auditor stopped the phase: ${verdict.summary}`, { stage: 'auditor', attempt, verdict, run: ctx.runDir.dir });
    }
    if (verdict.verdict === 'PASS') {
      if (verdict.confidence < config.min_pass_confidence) {
        return blocked(
          phase.id,
          `the auditor passed the phase with confidence ${verdict.confidence}, below the configured minimum of ${config.min_pass_confidence}. A person should look at this.`,
          { stage: 'auditor', attempt, verdict, run: ctx.runDir.dir }
        );
      }
      ctx.setState((state) => ({ ...state, status: 'committing', next_action: 'commit' }));
      const finished = await commitAndPush(ctx, phase, report, { verification, audit: verdict });
      if (!finished.ok) {
        return blocked(phase.id, finished.reason, { stage: 'commit', attempt, sha: finished.sha ?? null, run: ctx.runDir.dir });
      }
      const reportPath = writeReport(config, phase.id, {
        phase: { id: phase.id, name: phase.name, objective: phase.objective },
        run: ctx.runDir.dir,
        attempts: attempt,
        specification,
        implementation: report,
        audit: verdict,
        commit: finished.sha,
        pushed: finished.pushed.pushed,
        push_detail: finished.pushed.detail,
        completed_at: new Date().toISOString()
      });
      return { outcome: 'completed', phaseId: phase.id, sha: finished.sha, attempts: attempt, verdict, reportPath, pushed: finished.pushed.pushed, run: ctx.runDir.dir };
    }

    /* RETRY. */
    ctx.log(`  ${verdict.issues.length} issue(s) to repair`);
    if (attempt === config.max_attempts) {
      writeReport(config, phase.id, {
        phase: { id: phase.id, name: phase.name },
        run: ctx.runDir.dir,
        attempts: attempt,
        specification,
        implementation: report,
        audit: verdict,
        commit: null,
        blocked_reason: `the retry budget of ${config.max_attempts} attempts was exhausted`,
        completed_at: new Date().toISOString()
      });
      return blocked(
        phase.id,
        `the retry budget of ${config.max_attempts} attempts was exhausted and the phase still does not pass audit`,
        { stage: 'auditor', attempt, verdict, run: ctx.runDir.dir }
      );
    }
  }
  /* Unreachable: the loop either returns or exhausts its budget above. */
  return blocked(phase.id, 'the attempt loop ended without a verdict', { run: ctx.runDir.dir });
}

function lastCompletedReport(config, roadmap) {
  const completed = [...roadmap.phases].reverse().find((phase) => phase.status === 'completed');
  if (!completed) return null;
  try {
    return JSON.parse(readFileSync(join(config.repo_root, config.reports_dir, `${completed.id}.json`), 'utf8'));
  } catch { return null; }
}

/* The entry point. `deps` exists so tests can drive the whole lifecycle with a fake agent
   runner and no network, and so nothing here needs a special test mode. */
/* Recovery for a run that was killed while an agent was working.

   The tree holds changes Autopilot made and never audited. Discarding them is not an option
   — that is the operator's call, never Autopilot's — and neither is launching another
   implementer on top of them, which would let a half-finished attempt masquerade as a fresh
   one. So the work is carried to exactly where it was going anyway: verification, and then a
   fresh auditor that has never seen any of it. If the auditor passes it, it was good work.
   If it does not, the ordinary repair path applies. */
export async function recoverPhase(ctx, phase, { specification }) {
  const { config } = ctx;
  const attempt = Math.max(1, ctx.recoveredAttempt ?? 1);
  ctx.log('  recovering: verifying the work left behind, then an independent audit of it');

  ctx.setState((state) => ({ ...state, status: 'verifying', next_action: 'verify', current_attempt: attempt }));
  const verification = await verify(ctx, `tests-recover-${String(attempt).padStart(2, '0')}`);
  if (verification.spawn_error) {
    return blocked(phase.id, `the verification command could not be run: ${verification.spawn_error}`, { stage: 'verify', attempt, run: ctx.runDir.dir });
  }

  /* Recovered work gets no gentler a gate than work Autopilot watched being written. There is
     no repair budget here — recovery is a single judgement on what was found — so a red suite
     simply stops, and the operator is told which gate. */
  if (!isGreen(verification)) {
    const detail = failingGates(verification).map((gate) => `${gate.name} — ${gate.reason}`).join('; ');
    return blocked(
      phase.id,
      `the recovered work does not pass verification, so it was not put to an auditor. Failing gate(s): ${detail}`,
      { stage: 'verify', attempt, verification: verification.required_gates, run: ctx.runDir.dir }
    );
  }

  ctx.setState((state) => ({ ...state, status: 'auditing', next_action: 'auditor' }));
  const report = {
    status: 'implemented',
    blocked_reason: null,
    summary: 'This work was left in the working tree by a run that was interrupted before it '
      + 'could report. No implementation report exists for it. Judge the diff on its own terms.',
    files_changed: [],
    tests_run: [],
    new_failures: [],
    pre_existing_failures: [],
    acceptance_criteria: [],
    notes: 'Recovered work: treat every claim as unverified, because none was made.'
  };
  const audited = await audit(ctx, phase, attempt, specification, report, verification);
  if (!audited.ok) return blocked(phase.id, audited.reason, { stage: 'auditor', attempt, run: ctx.runDir.dir });
  const verdict = audited.value;
  ctx.log(`  auditor: ${verdict.verdict} (confidence ${verdict.confidence})`);

  if (verdict.verdict !== 'PASS') {
    return blocked(phase.id, `the recovered work did not pass an independent audit (${verdict.verdict}): ${verdict.summary}`, { stage: 'auditor', attempt, verdict, run: ctx.runDir.dir });
  }
  if (verdict.confidence < config.min_pass_confidence) {
    return blocked(phase.id, `the auditor passed the recovered work with confidence ${verdict.confidence}, below the configured minimum of ${config.min_pass_confidence}.`, { stage: 'auditor', attempt, verdict, run: ctx.runDir.dir });
  }

  ctx.setState((state) => ({ ...state, status: 'committing', next_action: 'commit' }));
  const finished = await commitAndPush(ctx, phase, report, { verification, audit: verdict });
  if (!finished.ok) return blocked(phase.id, finished.reason, { stage: 'commit', attempt, sha: finished.sha ?? null, run: ctx.runDir.dir });
  const reportPath = writeReport(config, phase.id, {
    phase: { id: phase.id, name: phase.name, objective: phase.objective },
    run: ctx.runDir.dir,
    attempts: attempt,
    recovered: true,
    specification,
    implementation: report,
    audit: verdict,
    commit: finished.sha,
    pushed: finished.pushed.pushed,
    completed_at: new Date().toISOString()
  });
  return { outcome: 'completed', phaseId: phase.id, sha: finished.sha, attempts: attempt, verdict, reportPath, pushed: finished.pushed.pushed, run: ctx.runDir.dir, recovered: true };
}

export async function autopilot(config, {
  phaseId = null, once = false, dryRun = false, planOnly = false, recover = false,
  preflightResult = null, log = () => {}, runAgent = null, now = () => new Date()
} = {}) {
  const paths = {
    roadmap: join(config.repo_root, config.roadmap),
    state: join(config.repo_root, config.state_file)
  };
  const gitCmd = git.makeGit(config.repo_root);
  const results = [];

  let state = loadState(paths.state);
  if (state.status === 'blocked' && !dryRun) {
    return {
      outcome: 'blocked',
      results,
      reason: `Autopilot is holding at a block on ${state.current_phase ?? 'an earlier run'}: ${state.blocked_reason ?? 'no reason recorded'}\n`
        + 'Resolve it, then clear the hold with: node .hearth/autopilot.mjs unblock'
    };
  }

  /* The full-run gate. Computed by the caller so that this function stays drivable with a
     scripted runner in tests, and refused here so that no path reaches an implementer with
     a failing precondition. */
  if (preflightResult && !preflightResult.ok) {
    const failing = preflightResult.checks.filter((entry) => !entry.ok);
    return {
      outcome: 'blocked',
      results,
      reason: `preflight failed: ${failing.map((entry) => `${entry.name} — ${entry.detail}`).join('; ')}`,
      details: { stage: 'preflight', checks: failing }
    };
  }

  if (state.status === 'interrupted' && !dryRun && !recover) {
    return {
      outcome: 'blocked',
      results,
      reason: `an earlier run of ${state.current_phase ?? 'a phase'} was interrupted and its work is still in the working tree.\n`
        + 'Autopilot will not discard it and will not build on it unaudited.\n'
        + 'Inspect it, then choose: node .hearth/autopilot.mjs recover --audit   (verify it and put it to a fresh auditor)\n'
        + '                     or: node .hearth/autopilot.mjs recover --abandon (after you have reverted it yourself)',
      details: { stage: 'recovery', phase: state.current_phase }
    };
  }

  /* A mid-phase status found on a new run means the previous process died. If the tree is
     dirty, that work is Autopilot's own and must not be reset, cleaned, or built upon. */
  if (MID_PHASE_STATUSES.includes(state.status) && !dryRun && !planOnly) {
    const dirty = await git.dirtyPaths(gitCmd);
    if (dirty.length > 0 && !recover) {
      const reason = `an earlier run of ${state.current_phase ?? 'a phase'} stopped during "${state.status}" and left `
        + `${dirty.length} uncommitted change(s) behind. Autopilot will not discard them and will not `
        + 'launch another implementer over them.';
      state = saveState(paths.state, note({ ...state, status: 'interrupted', blocked_reason: reason },
        { event: 'interrupted', phase: state.current_phase, was: state.status, dirty: dirty.length }));
      return {
        outcome: 'blocked',
        results,
        reason: `${reason}\nInspect them, then: node .hearth/autopilot.mjs recover --audit  or  recover --abandon`,
        details: { stage: 'recovery', phase: state.current_phase, dirty: dirty.map((entry) => `${entry.code} ${entry.path}`) }
      };
    }
  }

  while (true) {
    const roadmap = loadRoadmap(paths.roadmap);
    const selection = selectNextPhase(roadmap, phaseId);
    if (!selection.phase) {
      if (results.length > 0) return { outcome: 'completed', results, reason: selection.reason };
      return { outcome: 'nothing_to_do', results, reason: selection.reason };
    }
    const phase = selection.phase;

    let safety;
    try {
      safety = await git.assertSafeToStart(gitCmd, config, { allowDirty: recover });
    } catch (error) {
      if (!(error instanceof git.GitSafetyError)) throw error;
      const stop = { outcome: 'blocked', phaseId: phase.id, reason: error.message, details: { stage: 'git', ...error.details } };
      if (!dryRun) state = saveState(paths.state, note({ ...state, status: 'blocked', current_phase: phase.id, blocked_reason: error.message }, { event: 'blocked', phase: phase.id, reason: error.message }));
      results.push(stop);
      return { outcome: 'blocked', results, reason: error.message, details: stop.details };
    }

    if (dryRun) {
      return {
        outcome: 'dry_run',
        results,
        plan: {
          phase: { id: phase.id, name: phase.name, status: phase.status },
          counts: counts(roadmap),
          branch: safety.branch,
          head: safety.head,
          would_run: ['planner', 'implementer', 'verify', 'auditor', 'repairer (only if the auditor returns RETRY)'],
          verify_command: config.verify.command.join(' '),
          max_attempts: config.max_attempts,
          git: {
            commit_message: config.git.commit_message_template.replace('{{name}}', phase.name).replace('{{id}}', phase.id),
            push: config.git.push ? `${config.git.remote} HEAD:refs/heads/${config.git.branch}` : 'disabled',
            never: ['merge to main', 'force push', 'history rewrite', 'reset', 'clean', 'stash']
          }
        }
      };
    }

    const runDir = openRun(config, phase.id, { now: now() });
    log(`\n${phase.id} — ${phase.name}`);
    /* A previous run that was killed leaves its status behind. The tree was verified clean
       above, so nothing of that attempt survived; say so rather than pretending this is a
       first start. */
    if (state.current_phase === phase.id && state.status !== 'idle') {
      log(`  resuming after an interrupted run (it stopped at: ${state.status})`);
    }
    log(`  run artifacts: ${runDir.dir}`);

    const ctx = {
      config,
      paths,
      gitCmd,
      runDir,
      runAgent,
      log,
      branch: safety.branch,
      baseCommit: safety.head,
      setState(update) { state = saveState(paths.state, update(state)); }
    };
    ctx.setState((current) => ({ ...current, current_phase: phase.id, current_attempt: 0, blocked_reason: null }));

    let result;
    if (recover) {
      const specification = ctx.runDir.read('execution-spec.md')
        ?? (state.run_dir ? openRun(config, phase.id, { runId: state.run_id ?? undefined }).read('execution-spec.md') : null);
      if (!specification) {
        return {
          outcome: 'blocked',
          results,
          reason: 'the interrupted run left no execution specification, so there is nothing to audit the recovered work against. '
            + 'Revert the working tree yourself and run the phase again from the planner.',
          details: { stage: 'recovery', phase: phase.id }
        };
      }
      result = await recoverPhase(ctx, phase, { specification });
    } else {
      result = await executePhase(ctx, phase, { previousReport: lastCompletedReport(config, roadmap), planOnly });
    }
    results.push(result);

    if (result.outcome === 'planned') {
      return { outcome: 'planned', results, plan: result };
    }

    if (result.outcome === 'completed') {
      state = saveState(paths.state, note({
        ...state,
        current_phase: null,
        current_attempt: 0,
        last_verified_commit: result.sha,
        status: 'idle',
        next_action: 'planner',
        blocked_reason: null
      }, { event: 'completed', phase: phase.id, commit: result.sha, attempts: result.attempts }));
      log(`  ${phase.id} complete — ${result.sha}`);
    } else {
      state = saveState(paths.state, note({
        ...state,
        status: 'blocked',
        blocked_reason: result.reason
      }, { event: 'blocked', phase: phase.id, reason: result.reason }));
      return { outcome: 'blocked', results, reason: result.reason, details: result.details };
    }

    if (once || phaseId) return { outcome: 'completed', results };
  }
}
