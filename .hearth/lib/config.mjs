/* Configuration.

   Every value that could be wrong in a way Autopilot cannot detect is overridable, and
   every value that could be wrong in a way that matters is validated at load. An unknown
   key is an error rather than a typo that silently does nothing. */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const DEFAULTS = Object.freeze({
  repo_root: '.',
  roadmap: 'docs/HEARTH_ROADMAP.yaml',
  runs_dir: '.hearth/runs',
  reports_dir: '.hearth/reports',
  state_file: '.hearth/state.json',
  qualification_file: '.hearth/qualification.json',
  prompts_dir: '.hearth/prompts',

  git: {
    branch: 'codex/hearth-core-loop-reliability',
    remote: 'origin',
    push: true,
    /* Branches Autopilot refuses to run on whatever the config says. */
    protected_branches: ['main', 'master'],
    commit_message_template: 'feat: complete {{name}}'
  },

  verify: {
    command: ['npm', 'test'],
    timeout_seconds: 1800,
    /* Test files known to fail for environmental reasons. Reported to the auditor as
       context; never used by Autopilot itself to decide that a phase passed. */
    environmental_failures: ['tests/browser-smoke.mjs']
  },

  agent: {
    /* auto · codex · claude. An explicitly named provider is never substituted. */
    provider: 'auto',
    /* Runaway protection. Neither installed CLI exposes a turn cap, so the wall clock is
       the bound; the process layer kills the session when it expires. */
    timeout_seconds: 3600,
    codex: {
      executable: 'codex',
      model: null,
      /* No session files on disk, so no session exists for a later role to resume. */
      ephemeral: true,
      extra_args: []
    },
    claude: {
      executable: 'claude',
      model: null,
      extra_args: []
    }
  },

  max_attempts: 3,
  /* A PASS the auditor is not confident in is a human's decision, not Autopilot's. */
  min_pass_confidence: 0.7
});

/* Flags that hand an agent more than the capability layer granted it. Rejected at load, in
   any provider's extra_args, so the permission model cannot be undone by editing config. */
const FORBIDDEN_ARGS = [
  '--dangerously-skip-permissions',
  '--dangerously-bypass-approvals-and-sandbox',
  '--dangerously-bypass-hook-trust',
  '--permission-prompt-tool',
  'danger-full-access',
  'bypassPermissions'
];

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function merge(base, override, path = '') {
  if (!isPlainObject(override)) return override;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (!Object.hasOwn(base, key)) {
      throw new ConfigError(`unknown configuration key "${path}${key}"`);
    }
    out[key] = isPlainObject(base[key]) ? merge(base[key], value, `${path}${key}.`) : value;
  }
  return out;
}

export class ConfigError extends Error {
  constructor(message) { super(message); this.name = 'ConfigError'; }
}

function validate(config) {
  const fail = (message) => { throw new ConfigError(message); };
  if (!Number.isInteger(config.max_attempts) || config.max_attempts < 1) {
    fail('max_attempts must be a whole number of at least 1');
  }
  if (typeof config.min_pass_confidence !== 'number'
    || config.min_pass_confidence < 0 || config.min_pass_confidence > 1) {
    fail('min_pass_confidence must be a number between 0 and 1');
  }
  if (!config.git.branch) fail('git.branch must name the branch Autopilot may work on');
  if (config.git.protected_branches.includes(config.git.branch)) {
    fail(`git.branch "${config.git.branch}" is a protected branch; Autopilot will not commit to it`);
  }
  if (!Array.isArray(config.verify.command) || config.verify.command.length === 0) {
    fail('verify.command must be a non-empty argv array');
  }
  if (!['auto', 'codex', 'claude'].includes(config.agent.provider)) {
    fail(`agent.provider must be auto, codex or claude, not "${config.agent.provider}"`);
  }
  if (!Number.isInteger(config.agent.timeout_seconds) || config.agent.timeout_seconds < 1) {
    fail('agent.timeout_seconds must be a whole number of seconds');
  }
  for (const provider of ['codex', 'claude']) {
    const settings = config.agent[provider];
    if (!settings.executable) fail(`agent.${provider}.executable must be set`);
    if (!Array.isArray(settings.extra_args)) fail(`agent.${provider}.extra_args must be a list`);
    const joined = settings.extra_args.join(' ');
    for (const forbidden of FORBIDDEN_ARGS) {
      if (joined.includes(forbidden)) {
        fail(`agent.${provider}.extra_args may not contain "${forbidden}" — it would widen the capability Autopilot granted the role`);
      }
    }
  }
  return config;
}

function readJson(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new ConfigError(`could not read ${path}: ${error.message}`);
  }
}

/* Two layers on disk, deliberately. `config.json` is shared and committed; `config.local.json`
   is git-ignored and holds what is true of one machine only — most obviously the path to a
   provider binary that lives inside an application bundle rather than on PATH. Without the
   split, making Autopilot run here would mean committing a path that is wrong everywhere
   else. */
export function localConfigPath(path) {
  return path.replace(/\.json$/, '.local.json');
}

export function loadConfig(path = '.hearth/config.json', overrides = {}) {
  const shared = readJson(path);
  const local = readJson(localConfigPath(path));
  const config = validate(merge(merge(merge(DEFAULTS, shared), local), overrides));
  config.repo_root = resolve(config.repo_root);
  return config;
}
