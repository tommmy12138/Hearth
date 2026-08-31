/* The provider registry: what is installed, and which one Autopilot will use.

   Selection is deterministic and is never a fallback. `auto` picks the first *available*
   provider in a documented priority order; an explicitly named provider that is missing is
   a stop, because silently running a different model than the operator configured is
   exactly the kind of surprise this system exists to avoid. */

import * as codex from './codex.mjs';
import * as claude from './claude.mjs';
import { run } from '../process.mjs';

export const PROVIDERS = Object.freeze({ codex, claude });

/* Codex is preferred because its `--sandbox read-only` is enforced by the operating system,
   where Claude's read-only posture is a tool allowlist the model is asked to respect. When
   both are installed, the one with the stronger guarantee wins. */
export const AUTO_PRIORITY = Object.freeze(['codex', 'claude']);

export const PROVIDER_NAMES = Object.freeze(['auto', ...AUTO_PRIORITY]);

export class ProviderError extends Error {
  constructor(message, details = {}) { super(message); this.name = 'ProviderError'; this.details = details; }
}

export function providerModule(name) {
  const module = PROVIDERS[name];
  if (!module) throw new ProviderError(`unknown provider "${name}"; known providers are ${AUTO_PRIORITY.join(', ')}`);
  return module;
}

export function settingsFor(config, name) {
  const module = providerModule(name);
  return { ...module.defaultSettings(), ...(config.agent[name] ?? {}) };
}

/* Probes each provider by running its version command. Cheap, harmless, and the only
   honest way to answer "is this installed" for a binary that may live inside an app
   bundle rather than on PATH. */
export async function detect(config, { cwd = config.repo_root, only = null } = {}) {
  const names = only ? [only] : AUTO_PRIORITY;
  const found = [];
  for (const name of names) {
    const module = providerModule(name);
    const settings = settingsFor(config, name);
    const result = await run(module.versionArgv(settings), { cwd, timeoutSeconds: 60 });
    if (result.spawnError) {
      found.push({ name, executable: settings.executable, available: false, version: null, detail: result.spawnError });
    } else if (result.timedOut) {
      found.push({ name, executable: settings.executable, available: false, version: null, detail: 'the version check timed out' });
    } else if (result.code !== 0) {
      found.push({ name, executable: settings.executable, available: false, version: null, detail: `--version exited ${result.code}` });
    } else {
      found.push({
        name,
        executable: settings.executable,
        available: true,
        version: module.parseVersion(result.stdout),
        detail: module.describe(settings)
      });
    }
  }
  return found;
}

export async function select(config, { cwd = config.repo_root, detection = null } = {}) {
  const configured = config.agent.provider;
  if (!PROVIDER_NAMES.includes(configured)) {
    throw new ProviderError(`agent.provider must be one of ${PROVIDER_NAMES.join(', ')}, not "${configured}"`);
  }

  if (configured === 'auto') {
    const found = detection ?? await detect(config, { cwd });
    const chosen = AUTO_PRIORITY.map((name) => found.find((entry) => entry.name === name)).find((entry) => entry?.available);
    if (!chosen) {
      throw new ProviderError(
        `agent.provider is "auto" and no supported provider is installed. Tried, in priority order: `
        + found.map((entry) => `${entry.name} (${entry.detail})`).join('; '),
        { detection: found }
      );
    }
    return { ...chosen, module: providerModule(chosen.name), settings: settingsFor(config, chosen.name), selectedBy: 'auto' };
  }

  const found = detection ?? await detect(config, { cwd, only: configured });
  const entry = found.find((candidate) => candidate.name === configured);
  if (!entry?.available) {
    /* Deliberately not a fallback. */
    throw new ProviderError(
      `agent.provider is explicitly "${configured}" and it is not available: ${entry?.detail ?? 'not detected'}. `
      + 'Autopilot will not substitute a different provider.',
      { detection: found }
    );
  }
  return { ...entry, module: providerModule(configured), settings: settingsFor(config, configured), selectedBy: 'configured' };
}
