/* Configuration, with every value that could be wrong in a way Autopilot cannot detect
   made overridable. The Claude Code CLI flag names live here rather than in the runner
   because a CLI that renames a flag should cost a config edit, not a code change. */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const DEFAULTS = Object.freeze({
  repo_root: '.',
  roadmap: 'docs/HEARTH_ROADMAP.yaml',
  runs_dir: '.hearth/runs',
  reports_dir: '.hearth/reports',
  state_file: '.hearth/state.json',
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

  claude: {
    executable: 'claude',
    model: 'claude-opus-5',
    output_format: 'json',
    timeout_seconds: 3600,
    /* Set any flag to null to omit it entirely. */
    flags: {
      print: '-p',
      model: '--model',
      max_turns: '--max-turns',
      output_format: '--output-format',
      allowed_tools: '--allowed-tools',
      permission_mode: '--permission-mode'
    },
    extra_args: []
  },

  roles: {
    planner: {
      max_turns: 40,
      permission_mode: 'plan',
      allowed_tools: ['Read', 'Grep', 'Glob', 'Bash']
    },
    implementer: {
      max_turns: 200,
      permission_mode: 'acceptEdits',
      allowed_tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash']
    },
    auditor: {
      max_turns: 60,
      permission_mode: 'plan',
      allowed_tools: ['Read', 'Grep', 'Glob', 'Bash']
    },
    repairer: {
      max_turns: 150,
      permission_mode: 'acceptEdits',
      allowed_tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash']
    }
  },

  max_attempts: 3,
  /* A PASS the auditor is not confident in is a human's decision, not Autopilot's. */
  min_pass_confidence: 0.7
});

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
  if (!config.claude.executable) fail('claude.executable must be set');
  for (const [role, settings] of Object.entries(config.roles)) {
    if (!Number.isInteger(settings.max_turns) || settings.max_turns < 1) {
      fail(`roles.${role}.max_turns must be a whole number of at least 1`);
    }
    if (!Array.isArray(settings.allowed_tools)) fail(`roles.${role}.allowed_tools must be a list`);
  }
  /* The one flag Autopilot must never be configured into. */
  const args = [...config.claude.extra_args].join(' ');
  if (/--dangerously-skip-permissions|--permission-prompt-tool/.test(args)) {
    fail('claude.extra_args may not disable the permission system');
  }
  return config;
}

export function loadConfig(path = '.hearth/config.json', overrides = {}) {
  let onDisk = {};
  if (existsSync(path)) {
    try {
      onDisk = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw new ConfigError(`could not read ${path}: ${error.message}`);
    }
  }
  const config = validate(merge(merge(DEFAULTS, onDisk), overrides));
  config.repo_root = resolve(config.repo_root);
  return config;
}
