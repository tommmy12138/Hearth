/* The agent boundary.

   Everything provider-shaped stops here. Above this file the orchestrator sees one
   normalized result and one vocabulary — role, capability, ok, output, metadata — and has
   no idea whether a sandbox flag or a tool allowlist produced it.

   Every invocation is a fresh session. No provider session, thread or conversation id is
   ever carried from one role to the next; Codex is run `--ephemeral` and Claude is given no
   `--session-id`, so there is nothing for a later role to resume even by accident. What one
   role knows about another was written to a file first. */

import { join, resolve } from 'node:path';
import { writeFileSync, existsSync } from 'node:fs';
import { run } from './process.mjs';
import { capabilityFor, outputSchemaFor, CapabilityError } from './capabilities.mjs';
import { select } from './providers/index.mjs';
import { loadLedger, checkBudget, usageEntry, record } from './usage.mjs';

/* A normalized failure. The orchestrator treats every one of these as a stop — never as a
   verdict, and never as a reason to retry a role that may have half-finished its work. */
function failed(role, provider, error, extra = {}) {
  return { ok: false, provider, role, error, output: '', metadata: {}, ...extra };
}

/* How long this role may run. A read-only role that is still exploring after twenty minutes
   is not converging on an answer, and the four Hearth planner runs that produced nothing
   include two that burned a full hour before being stopped. A shorter bound on the bounded
   roles is both a faster failure and a cheaper one. */
/* Where a required output shape lives on disk, or null when there is no schema file for it.
   Null is a working state, not a failure: a provider that cannot take a schema is given
   none, and one that can is simply not constrained.

   The shape belongs to the *prompt's* output contract, not to the role by itself. The role
   is the right default because in the lifecycle each role asks one question — but a caller
   that reuses a role to ask something else must be able to say so, and qualification's smoke
   test is exactly that caller. Binding this to the role alone made codex nest a correct
   answer inside `specification_markdown` and fail its own smoke check. */
export function schemaPathFor(config, role, override = undefined) {
  const name = override === undefined ? outputSchemaFor(role) : override;
  if (!name) return null;
  const path = resolve(config.repo_root, config.schemas_dir ?? '.hearth/schemas', `${name}.json`);
  return existsSync(path) ? path : null;
}

/* Kept as the role-defaulted form the lifecycle uses. */
export function schemaPathForRole(config, role) {
  return schemaPathFor(config, role);
}

export function timeoutForRole(config, role) {
  const perRole = config.agent.role_timeout_seconds ?? {};
  const configured = perRole[role];
  return Number.isInteger(configured) && configured > 0 ? configured : config.agent.timeout_seconds;
}

export function makeAgentRunner(config, selection) {
  const { module, settings, name: provider } = selection;

  return async function runAgent(role, prompt, { runDir = null, label = null, schema = undefined } = {}) {
    const capability = capabilityFor(role);
    if (!module.supports(capability)) {
      /* Never widen. A provider that cannot enforce what the role requires is a stop. */
      throw new CapabilityError(
        `the ${provider} provider cannot enforce ${capability}, which the ${role} role requires. `
        + 'Autopilot will not run the role with broader permissions.'
      );
    }

    const artifactLabel = label ?? role;

    /* The spend ceiling is checked before the process is spawned, because that is the only
       moment at which it can decide anything: nothing here can interrupt a session already
       running, and pretending otherwise would be a false assurance.

       `resolve`, not `join`: an absolute usage_file wins over repo_root, which is how the
       qualification fixtures — disposable repositories that would otherwise each keep a
       ledger and then delete it — record their spend against the real one. A null usage_file
       turns accounting off, and with it the ceiling. */
    const ledgerPath = config.usage_file ? resolve(config.repo_root, config.usage_file) : null;
    if (ledgerPath) {
      const budget = checkBudget(loadLedger(ledgerPath), {
        ceilingUsd: config.budget?.testing_usd,
        enforce: config.budget?.enforce === true
      });
      if (!budget.ok) {
        return failed(role, provider, `the ${role} was not launched: ${budget.reason}`, { budget });
      }
    }

    const paths = module.resolvePaths ? module.resolvePaths(runDir ?? config.repo_root, artifactLabel) : {};
    const lastMessagePath = paths.lastMessagePath ?? join(runDir ?? config.repo_root, `${artifactLabel}.last-message.txt`);
    if (module.resolvePaths) writeFileSync(lastMessagePath, '', 'utf8');

    /* Handed to every provider; only one that declares it can use it takes any notice. */
    const schemaPath = module.acceptsOutputSchema === true ? schemaPathFor(config, role, schema) : null;
    const argv = module.buildArgv({ settings, capability, cwd: config.repo_root, prompt, lastMessagePath, schemaPath });
    const timeoutSeconds = timeoutForRole(config, role);

    const result = await run(argv, { cwd: config.repo_root, timeoutSeconds });

    /* Raw provider output is persisted before anything is read out of it. */
    let artifactPath = null;
    if (runDir) {
      artifactPath = join(runDir, `${artifactLabel}.${provider}-stdout.log`);
      writeFileSync(artifactPath, result.stdout ?? '', 'utf8');
      writeFileSync(join(runDir, `${artifactLabel}.${provider}-stderr.log`), result.stderr ?? '', 'utf8');
      writeFileSync(join(runDir, `${artifactLabel}.${provider}-argv.json`), `${JSON.stringify({ argv: argv.slice(0, -1), promptBytes: prompt.length, capability, timeoutSeconds, schemaPath }, null, 2)}\n`, 'utf8');
    }

    /* Recorded before any outcome is decided, and for failures as much as successes. A
       session that hit a rate limit after thirty-four turns still consumed everything those
       turns cost; a ledger that counted only the runs that worked would understate spend
       exactly when it matters most. */
    const reported = module.usageFrom?.({ stdout: result.stdout ?? '' }) ?? null;
    const entry = usageEntry({ role, label: artifactLabel, provider, durationMs: result.durationMs, reported });
    if (!result.spawnError && ledgerPath) {
      try {
        record(ledgerPath, entry);
        if (runDir) writeFileSync(join(runDir, `${artifactLabel}.usage.json`), `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
      } catch { /* an unwritable ledger must never stop a run that is otherwise fine */ }
    }

    if (result.spawnError) {
      return failed(role, provider, `could not start ${settings.executable}: ${result.spawnError}`, { argv, artifactPath });
    }
    if (result.timedOut) {
      return failed(role, provider, `the ${role} session exceeded ${timeoutSeconds}s and was stopped`, { argv, artifactPath, usage: entry });
    }
    if (result.code !== 0) {
      /* Prefer the provider's own account of what went wrong. Its failure envelope is a
         sentence a person can read; the raw stream is two thousand characters of JSON. */
      const explained = module.failureFrom?.({ stdout: result.stdout ?? '' }) ?? null;
      const detail = explained ?? (result.stderr || result.stdout || '').trim().slice(0, 2000);
      return failed(role, provider, `the ${role} session exited ${result.code}: ${detail}`, { argv, artifactPath, usage: entry });
    }

    const providerFailure = module.failureFrom?.({ stdout: result.stdout }) ?? null;
    if (providerFailure) {
      return failed(role, provider, `the ${role} session failed: ${providerFailure}`, { argv, artifactPath, usage: entry });
    }

    const extracted = module.extractOutput({ stdout: result.stdout, lastMessagePath });
    if (!extracted.text || extracted.text.trim() === '') {
      /* A session that ended without a final message is an unknown outcome, not an empty
         one. Unknown is always a stop. */
      return failed(role, provider, `the ${role} session produced no final message`, { argv, artifactPath });
    }

    return {
      ok: true,
      provider,
      role,
      capability,
      output: extracted.text,
      /* Kept for the orchestrator's existing call sites, which read `.text`. */
      text: extracted.text,
      metadata: { ...(module.metadataFrom?.({ stdout: result.stdout }) ?? {}), outputSource: extracted.source, durationMs: result.durationMs },
      usage: entry,
      argv,
      artifactPath
    };
  };
}

/* Convenience for callers that have a config but no selection yet. */
export async function makeRunnerFor(config) {
  const selection = await select(config);
  return { selection, runAgent: makeAgentRunner(config, selection) };
}
