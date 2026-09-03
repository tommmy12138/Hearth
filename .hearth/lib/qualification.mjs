/* Provider qualification.

   A qualification record says: *this provider, at this version, driven by this Autopilot
   code, has been observed completing the real lifecycle.* Every clause matters, and the
   third is the one that is easy to get wrong — if the record survived changes to the runner
   it would certify code that was never run.

   So qualification is bound to a fingerprint of the files that decide how an agent is
   launched and how its answer is believed. Touch any of them and the record lapses. Fail
   closed: an unreadable, mismatched, or absent record all mean NOT QUALIFIED. */

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

/* Changing any of these changes how a role is launched, constrained, or believed.

   `lib/usage.mjs` is on the list because the spend ceiling can refuse to launch a role at
   all, which makes it a constraint on launching rather than bookkeeping beside it.
   `lib/planning-context.mjs` is deliberately *not*: it assembles what the planner is told,
   and prompt content — `prompts/*.md` — has always been outside the fingerprint. A
   qualification says the machinery was observed working, not that the wording was. */
export const RUNNER_SOURCES = Object.freeze([
  'lib/runner.mjs',
  'lib/capabilities.mjs',
  'lib/providers/index.mjs',
  'lib/providers/codex.mjs',
  'lib/providers/claude.mjs',
  'lib/orchestrator.mjs',
  'lib/schema.mjs',
  'lib/usage.mjs',
  /* The gate. `verification.mjs` decides what the suite proved and whether a failure was
     environmental; `commit-gate.mjs` decides whether that proof may become a commit. Code
     that can turn red into a commit belongs inside the fingerprint by definition. */
  'lib/verification.mjs',
  'lib/commit-gate.mjs'
]);

export function runnerFingerprint(repoRoot, hearthDir = '.hearth') {
  const hash = createHash('sha256');
  for (const relative of RUNNER_SOURCES) {
    const path = join(repoRoot, hearthDir, relative);
    hash.update(relative);
    hash.update('\0');
    hash.update(existsSync(path) ? readFileSync(path) : Buffer.from('<missing>'));
    hash.update('\0');
  }
  return `sha256:${hash.digest('hex').slice(0, 32)}`;
}

export function loadQualification(path) {
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) ? parsed : null;
  } catch {
    /* Unreadable is not qualified. */
    return null;
  }
}

export function saveQualification(path, record) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  renameSync(temporary, path);
  return record;
}

/* `selection` is what the provider registry chose right now. The record must agree with it
   on every identifying detail, or the thing that was qualified is not the thing about to
   run. */
export function checkQualification(config, selection, { fingerprint = null } = {}) {
  const path = join(config.repo_root, config.qualification_file);
  const record = loadQualification(path);
  const current = fingerprint ?? runnerFingerprint(config.repo_root);

  if (!record) return { qualified: false, reason: 'no qualification record exists — run: npm run autopilot -- qualify', record: null, current };
  if (record.qualified !== true) return { qualified: false, reason: `the qualification record says qualified: ${JSON.stringify(record.qualified)}`, record, current };
  if (record.provider !== selection.name) {
    return { qualified: false, reason: `the record qualifies "${record.provider}" but the selected provider is "${selection.name}"`, record, current };
  }
  if (record.provider_version !== selection.version) {
    return { qualified: false, reason: `the record qualifies ${record.provider} ${record.provider_version} but the installed version is ${selection.version}`, record, current };
  }
  if (record.executable !== selection.executable) {
    return { qualified: false, reason: `the record qualifies the executable "${record.executable}" but the configured one is "${selection.executable}"`, record, current };
  }
  if (record.runner_fingerprint !== current) {
    return {
      qualified: false,
      reason: 'Autopilot\'s runner has changed since qualification. Re-run: npm run autopilot -- qualify',
      record,
      current
    };
  }
  return { qualified: true, reason: null, record, current };
}

export function buildRecord({ selection, config, autopilotCommit, evidence }) {
  return {
    provider: selection.name,
    provider_version: selection.version,
    executable: selection.executable,
    qualified: true,
    qualified_at: new Date().toISOString(),
    autopilot_commit: autopilotCommit,
    runner_fingerprint: runnerFingerprint(config.repo_root),
    runner_sources: RUNNER_SOURCES,
    evidence
  };
}
