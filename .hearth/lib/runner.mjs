/* The agent boundary.

   Everything provider-shaped stops here. Above this file the orchestrator sees one
   normalized result and one vocabulary — role, capability, ok, output, metadata — and has
   no idea whether a sandbox flag or a tool allowlist produced it.

   Every invocation is a fresh session. No provider session, thread or conversation id is
   ever carried from one role to the next; Codex is run `--ephemeral` and Claude is given no
   `--session-id`, so there is nothing for a later role to resume even by accident. What one
   role knows about another was written to a file first. */

import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { run } from './process.mjs';
import { capabilityFor, CapabilityError } from './capabilities.mjs';
import { select } from './providers/index.mjs';

/* A normalized failure. The orchestrator treats every one of these as a stop — never as a
   verdict, and never as a reason to retry a role that may have half-finished its work. */
function failed(role, provider, error, extra = {}) {
  return { ok: false, provider, role, error, output: '', metadata: {}, ...extra };
}

export function makeAgentRunner(config, selection) {
  const { module, settings, name: provider } = selection;

  return async function runAgent(role, prompt, { runDir = null, label = null } = {}) {
    const capability = capabilityFor(role);
    if (!module.supports(capability)) {
      /* Never widen. A provider that cannot enforce what the role requires is a stop. */
      throw new CapabilityError(
        `the ${provider} provider cannot enforce ${capability}, which the ${role} role requires. `
        + 'Autopilot will not run the role with broader permissions.'
      );
    }

    const artifactLabel = label ?? role;
    const paths = module.resolvePaths ? module.resolvePaths(runDir ?? config.repo_root, artifactLabel) : {};
    const lastMessagePath = paths.lastMessagePath ?? join(runDir ?? config.repo_root, `${artifactLabel}.last-message.txt`);
    if (module.resolvePaths) writeFileSync(lastMessagePath, '', 'utf8');

    const argv = module.buildArgv({ settings, capability, cwd: config.repo_root, prompt, lastMessagePath });
    const timeoutSeconds = config.agent.timeout_seconds;

    const result = await run(argv, { cwd: config.repo_root, timeoutSeconds });

    /* Raw provider output is persisted before anything is read out of it. */
    let artifactPath = null;
    if (runDir) {
      artifactPath = join(runDir, `${artifactLabel}.${provider}-stdout.log`);
      writeFileSync(artifactPath, result.stdout ?? '', 'utf8');
      writeFileSync(join(runDir, `${artifactLabel}.${provider}-stderr.log`), result.stderr ?? '', 'utf8');
      writeFileSync(join(runDir, `${artifactLabel}.${provider}-argv.json`), `${JSON.stringify({ argv: argv.slice(0, -1), promptBytes: prompt.length, capability, timeoutSeconds }, null, 2)}\n`, 'utf8');
    }

    if (result.spawnError) {
      return failed(role, provider, `could not start ${settings.executable}: ${result.spawnError}`, { argv, artifactPath });
    }
    if (result.timedOut) {
      return failed(role, provider, `the ${role} session exceeded ${timeoutSeconds}s and was stopped`, { argv, artifactPath });
    }
    if (result.code !== 0) {
      const detail = (result.stderr || result.stdout || '').trim().slice(0, 2000);
      return failed(role, provider, `the ${role} session exited ${result.code}: ${detail}`, { argv, artifactPath });
    }

    const providerFailure = module.failureFrom?.({ stdout: result.stdout }) ?? null;
    if (providerFailure) {
      return failed(role, provider, `the ${role} session failed: ${providerFailure}`, { argv, artifactPath });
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
