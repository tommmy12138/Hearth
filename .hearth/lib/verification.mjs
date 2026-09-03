/* What the verification command actually proved, as a structure rather than as a wall of text.

   The defect this file exists to prevent, observed on 2026-09-03 and recorded in
   `docs/AUTOPILOT.md`: verification was handed to the auditor as one raw log, trimmed from
   the front to fit a prompt. `tests/browser-smoke.mjs` prints its per-check JSON report near
   the beginning of its output, so the trimming removed the only record of *which* assertion
   failed and left the `node --test` summary saying a file failed. The auditor read that
   summary, matched the filename against a configured list of "environmental failures", and
   returned PASS. Autopilot committed and pushed a red suite.

   Two separate mistakes, and this module refuses both:

   - **A gate result is not prose.** The canonical answer is computed here from the exit code
     and the runner's own output, written to disk beside the raw log, and carried to every
     later decision as data. Truncating the log for a prompt cannot change it, because the
     decision never reads the log.

   - **A test file is not environmental. A cause is.** Nothing here may excuse a failure
     because of the file it came from. A gate is environmental only when a declared external
     prerequisite was probed and found unavailable *before* the suite ran. If the prerequisite
     was there and an assertion still failed, that is the product being wrong, which is the
     entire thing verification is for. */

import { createHash } from 'node:crypto';
import { run as runProcess } from './process.mjs';

export const GATE_PASS = 'PASS';
export const GATE_FAIL = 'FAIL';

export const FAILURE_ASSERTION = 'assertion';
export const FAILURE_ENVIRONMENT = 'environment';
export const FAILURE_NOT_RUN = 'not_run';
export const FAILURE_TIMEOUT = 'timeout';

/* Where a declared prerequisite is reachable, and how we know. Probing before the suite runs
   is what makes the answer evidence rather than an inference from the failure text: a run
   that failed with the browser up is a different fact from one that failed without it, and
   after the fact those two look identical in a log. */
async function probeEnvironment(probes, { fetchImpl = globalThis.fetch } = {}) {
  const results = [];
  for (const probe of probes) {
    if (!probe || typeof probe.url !== 'string') continue;
    let ready = false;
    let detail = '';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const response = await fetchImpl(probe.url, { signal: controller.signal });
      clearTimeout(timer);
      ready = Boolean(response && response.ok);
      detail = response ? `HTTP ${response.status}` : 'no response';
    } catch (error) {
      ready = false;
      detail = String(error?.message || error);
    }
    results.push({ gate: String(probe.gate), url: probe.url, ready, detail });
  }
  return results;
}

/* The test files `node --test` reports as failing. Read from its own summary rather than
   guessed from the text, so a file named in passing prose is never mistaken for a failure. */
export function failingTestFiles(output) {
  const found = new Set();
  const text = typeof output === 'string' ? output : '';
  for (const match of text.matchAll(/^✖\s+(\S+\.mjs)\s/gm)) found.add(match[1]);
  for (const match of text.matchAll(/^test at (\S+\.mjs):/gm)) found.add(match[1]);
  return [...found];
}

/* Did this file's assertions actually get evaluated? `tests/browser-smoke.mjs` prints a JSON
   report with a `checks` array once it has driven the browser; seeing it is positive evidence
   that the browser was there and the failure is about Hearth, not about the machine. */
function executedEvidence(output, file) {
  if (!/browser-smoke/.test(file)) return { executed: true, failedChecks: null };
  const text = typeof output === 'string' ? output : '';
  const checksAt = text.search(/"checks"\s*:/);
  if (checksAt === -1) return { executed: false, failedChecks: null };
  /* Counted only from `"checks"` onward. The report carries its own top-level `"passed"`
     summarising the whole run, and including that would report one more failing check than
     there are — an off-by-one in the direction of overstating a failure, which is the safer
     direction but still not the truth. */
  const failedChecks = [...text.slice(checksAt).matchAll(/"passed":\s*false/g)].length;
  return { executed: true, failedChecks: failedChecks > 0 ? failedChecks : null };
}

function gateFor(file, { output, probesByGate }) {
  const probe = probesByGate.get(file) ?? null;
  const { executed, failedChecks } = executedEvidence(output, file);
  const environmentReady = probe ? probe.ready : true;

  /* The only route to "environmental", and it needs the prerequisite to have been declared,
     probed, and found missing. A probe that succeeded closes this door for good. */
  const environmental = Boolean(probe) && !probe.ready;
  return {
    name: file,
    status: GATE_FAIL,
    executed: environmental ? executed : true,
    environment_ready: environmentReady,
    environment_probe: probe ? { url: probe.url, ready: probe.ready, detail: probe.detail } : null,
    failure_type: environmental ? FAILURE_ENVIRONMENT : FAILURE_ASSERTION,
    environmental,
    failed_checks: failedChecks,
    reason: environmental
      ? `a declared prerequisite was unavailable before the suite ran (${probe.detail})`
      : `${file} ran and reported failing assertions${failedChecks ? ` (${failedChecks} failing check(s))` : ''}`
  };
}

/* The whole command as one gate. It is required, it is never environmental, and a non-zero
   exit is a failure whatever any individual file reported — a suite can fail for reasons no
   per-file line names, and inferring PASS from the absence of a parsed failure would be the
   same mistake in a new place. */
function suiteGate({ command, exitCode, timedOut, spawnError }) {
  const green = !timedOut && !spawnError && exitCode === 0;
  let failureType = null;
  if (spawnError) failureType = FAILURE_NOT_RUN;
  else if (timedOut) failureType = FAILURE_TIMEOUT;
  else if (!green) failureType = FAILURE_ASSERTION;
  return {
    name: command,
    status: green ? GATE_PASS : GATE_FAIL,
    executed: !spawnError,
    environment_ready: true,
    environment_probe: null,
    failure_type: failureType,
    environmental: false,
    failed_checks: null,
    reason: green
      ? 'the verification command exited 0'
      : spawnError
        ? `the verification command could not be run: ${spawnError}`
        : timedOut
          ? 'the verification command timed out'
          : `the verification command exited ${exitCode}`
  };
}

export function isGreen(result) {
  return Boolean(result)
    && result.overall === GATE_PASS
    && Array.isArray(result.required_gates)
    && result.required_gates.length > 0
    && result.required_gates.every((gate) => gate.status === GATE_PASS);
}

export function failingGates(result) {
  if (!result || !Array.isArray(result.required_gates)) return [];
  return result.required_gates.filter((gate) => gate.status !== GATE_PASS);
}

/* True only when every failing gate names a probed, missing prerequisite. Used to describe a
   run, never to excuse one: an environmental failure is still a failure and still refuses a
   commit. It changes what an operator should go and fix, not whether the gate is green. */
export function isEnvironmentalOnly(result) {
  const failing = failingGates(result);
  return failing.length > 0 && failing.every((gate) => gate.environmental === true);
}

export async function runVerification(config, { runner = runProcess, fetchImpl = globalThis.fetch, fingerprint = null } = {}) {
  const command = config.verify.command;
  const probes = await probeEnvironment(config.verify.environment_probes ?? [], { fetchImpl });
  const probesByGate = new Map(probes.map((probe) => [probe.gate, probe]));

  const started = new Date().toISOString();
  const result = await runner(command, {
    cwd: config.repo_root,
    timeoutSeconds: config.verify.timeout_seconds
  });

  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const log = `$ ${command.join(' ')}\n\n${result.stdout || ''}\n${result.stderr || ''}`;
  const exitCode = result.timedOut ? null : result.code;

  const gates = [suiteGate({
    command: command.join(' '),
    exitCode,
    timedOut: Boolean(result.timedOut),
    spawnError: result.spawnError ?? null
  })];
  for (const file of failingTestFiles(output)) {
    gates.push(gateFor(file, { output, probesByGate }));
  }

  const overall = gates.every((gate) => gate.status === GATE_PASS) ? GATE_PASS : GATE_FAIL;
  return {
    overall,
    command: command.join(' '),
    exit_code: result.timedOut ? 'timed out' : result.code,
    timed_out: Boolean(result.timedOut),
    spawn_error: result.spawnError ?? null,
    started_at: started,
    finished_at: new Date().toISOString(),
    /* What the working tree looked like when this ran. The commit gate compares it against
       the tree it is about to commit, so a repair after a green run cannot ride that run. */
    tree_fingerprint: fingerprint,
    environment_probes: probes,
    required_gates: gates,
    log_bytes: log.length,
    log
  };
}

/* What an agent is told. The structure comes first and in full, and the raw log is offered
   after it as excerpts — head as well as tail, because the failure detail that mattered on
   2026-09-03 was in the head and the old tail-only trim is what threw it away. */
export function summarizeVerification(result, { maxExcerpt = 6000 } = {}) {
  if (!result) return 'No verification has been run. Treat this as a failure.';
  const lines = [];
  lines.push(`Overall: **${result.overall}** — \`${result.command}\` exited ${result.exit_code}`);
  lines.push('');
  lines.push('Required gates (this is the authoritative result; the log below is only evidence):');
  lines.push('');
  for (const gate of result.required_gates) {
    const bits = [
      `status ${gate.status}`,
      `executed ${gate.executed}`,
      `environment_ready ${gate.environment_ready}`,
      `environmental ${gate.environmental}`
    ];
    if (gate.failure_type) bits.push(`failure_type ${gate.failure_type}`);
    if (gate.failed_checks) bits.push(`failed_checks ${gate.failed_checks}`);
    lines.push(`- \`${gate.name}\` — ${bits.join(', ')}. ${gate.reason}`);
  }
  if (result.environment_probes.length) {
    lines.push('');
    lines.push('Environment probes:');
    for (const probe of result.environment_probes) {
      lines.push(`- \`${probe.gate}\` → ${probe.url} — ${probe.ready ? 'READY' : 'UNAVAILABLE'} (${probe.detail})`);
    }
  }
  lines.push('');
  lines.push(excerptLog(result.log, maxExcerpt));
  return lines.join('\n');
}

/* Head and tail, both labelled. A failing report printed early and a summary printed late are
   both things a reader needs, and keeping only one end is how the head was lost. */
export function excerptLog(text, maxExcerpt = 6000) {
  const log = typeof text === 'string' ? text : '';
  if (log.length <= maxExcerpt) return ['```', log, '```'].join('\n');
  const half = Math.floor(maxExcerpt / 2);
  return [
    '```',
    log.slice(0, half),
    `\n…(${log.length - maxExcerpt} characters omitted from the middle of the log)…\n`,
    log.slice(-half),
    '```'
  ].join('\n');
}

export function verificationDigest(result) {
  return createHash('sha256').update(JSON.stringify({
    overall: result.overall,
    gates: result.required_gates.map((gate) => [gate.name, gate.status])
  })).digest('hex').slice(0, 16);
}
