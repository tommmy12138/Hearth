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
  usage_file: '.hearth/usage.json',
  prompts_dir: '.hearth/prompts',
  schemas_dir: '.hearth/schemas',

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
    /* External prerequisites a test needs, and how to find out whether one is actually there.

       This replaces `environmental_failures`, which was a list of test filenames handed to
       agents as "these fail for environmental reasons". A filename cannot say why a run
       failed, and on 2026-09-03 an auditor used that list to excuse a real assertion failure
       in `tests/browser-smoke.mjs` while Chrome was running perfectly well.

       Each entry names a gate and a URL probed immediately before the suite runs. A gate may
       be called environmental only when its probe was declared, attempted, and came back
       unavailable. Probe reachable and the test still failed? That is Hearth being wrong, and
       it blocks. Nothing here can excuse a failure; it can only explain one. */
    environment_probes: [
      { gate: 'tests/browser-smoke.mjs', url: 'http://127.0.0.1:9223/json/version' }
    ]
  },

  /* What the planner is given before it starts looking, so that it starts from the phase's
     own evidence rather than from the whole repository. */
  planner: {
    /* Inlined into the planner prompt as already-established context. Citing a document
       costs the planner a turn and the document's bytes; inlining it costs only the bytes. */
    foundation_documents: ['docs/ROADMAP-FOUNDATION.md'],
    foundation_max_bytes: 24000,
    /* Above this, a file is named as too large to read whole and the planner is told to grep
       it instead. js/app.js is 745,000 bytes; one naive read is most of a context window. */
    large_file_bytes: 60000,
    large_file_limit: 12,
    /* A working budget of file-inspection calls, stated to the planner. Not enforceable by
       either CLI — neither exposes a turn cap — so it is guidance backed by the role timeout. */
    evidence_budget: 40
  },

  agent: {
    /* auto · codex · claude. An explicitly named provider is never substituted. */
    provider: 'auto',
    /* Runaway protection. Neither installed CLI exposes a turn cap, so the wall clock is
       the bound; the process layer kills the session when it expires. */
    timeout_seconds: 3600,
    /* Per-role override of that bound. A read-only role that is still exploring after twenty
       minutes is not converging, and stopping it early costs an hour and a bill less than
       letting it run. null means "use agent.timeout_seconds". */
    role_timeout_seconds: {
      planner: 1500,
      auditor: 1800,
      implementer: null,
      repairer: null
    },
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
  min_pass_confidence: 0.7,

  /* A spend ceiling on real-model testing, in US dollars, counted only from what a provider
     actually reports. A separate control from max_attempts: that one bounds repair attempts,
     this one bounds money. It refuses the next role rather than interrupting the running
     one, so it is a ceiling and not a hard limit. */
  budget: {
    testing_usd: 10,
    enforce: true
  }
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
  if (!Array.isArray(config.verify.environment_probes)) {
    fail('verify.environment_probes must be an array');
  }
  for (const probe of config.verify.environment_probes) {
    if (!probe || typeof probe.gate !== 'string' || !probe.gate) {
      fail('every verify.environment_probes entry needs a gate naming the test it is a prerequisite for');
    }
    if (typeof probe.url !== 'string' || !/^https?:\/\//.test(probe.url)) {
      fail(`verify.environment_probes entry "${probe.gate}" needs an http(s) url to probe`);
    }
  }
  if (!['auto', 'codex', 'claude'].includes(config.agent.provider)) {
    fail(`agent.provider must be auto, codex or claude, not "${config.agent.provider}"`);
  }
  if (!Number.isInteger(config.agent.timeout_seconds) || config.agent.timeout_seconds < 1) {
    fail('agent.timeout_seconds must be a whole number of seconds');
  }
  for (const [role, seconds] of Object.entries(config.agent.role_timeout_seconds)) {
    if (seconds === null) continue;
    if (!Number.isInteger(seconds) || seconds < 1) {
      fail(`agent.role_timeout_seconds.${role} must be a whole number of seconds, or null to use agent.timeout_seconds`);
    }
  }
  if (!Array.isArray(config.planner.foundation_documents)
    || config.planner.foundation_documents.some((entry) => typeof entry !== 'string')) {
    fail('planner.foundation_documents must be a list of repository-relative paths');
  }
  for (const key of ['foundation_max_bytes', 'large_file_bytes', 'large_file_limit', 'evidence_budget']) {
    if (!Number.isInteger(config.planner[key]) || config.planner[key] < 1) {
      fail(`planner.${key} must be a whole number of at least 1`);
    }
  }
  if (typeof config.budget.testing_usd !== 'number' || !Number.isFinite(config.budget.testing_usd) || config.budget.testing_usd < 0) {
    fail('budget.testing_usd must be a non-negative number of US dollars');
  }
  if (typeof config.budget.enforce !== 'boolean') {
    fail('budget.enforce must be true or false');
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
