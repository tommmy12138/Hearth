/* A disposable Git repository and a scripted agent runner, so the whole Autopilot
   lifecycle can be driven without a network, a credential, or a paid CLI call.

   Nothing here talks to Claude. `scriptedRunner` returns the exact strings a role would
   have returned, which is what makes PASS, RETRY, BLOCKED, malformed output and session
   failure all reachable as ordinary test cases. */

import { mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../../.hearth/lib/config.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const BRANCH = 'autopilot-test';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Autopilot Test',
      GIT_AUTHOR_EMAIL: 'autopilot@example.invalid',
      GIT_COMMITTER_NAME: 'Autopilot Test',
      GIT_COMMITTER_EMAIL: 'autopilot@example.invalid',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null'
    }
  });
}

/* The verification command the sandbox runs. `exitCode` lets a test make the suite fail
   without needing a real failing test. */
function writeVerifier(root, exitCode = 0, output = 'ok') {
  writeFileSync(join(root, 'verify.mjs'), `console.log(${JSON.stringify(output)});\nprocess.exit(${exitCode});\n`, 'utf8');
}

export function makeSandbox({ roadmap, configOverrides = {}, verifyExit = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'hearth-autopilot-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, '.hearth'), { recursive: true });
  cpSync(join(REPO_ROOT, '.hearth', 'prompts'), join(root, '.hearth', 'prompts'), { recursive: true });

  writeFileSync(join(root, 'docs', 'HEARTH_ROADMAP.yaml'), roadmap, 'utf8');
  writeFileSync(join(root, '.gitignore'), '.hearth/state.json\n.hearth/state.json.tmp\n.hearth/runs/\n.hearth/reports/\n', 'utf8');
  writeFileSync(join(root, 'README.md'), '# sandbox\n', 'utf8');
  writeVerifier(root, verifyExit);

  git(root, ['init', '-q', '-b', BRANCH]);
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'initial']);

  const config = loadConfig(join(root, '.hearth', 'config.json'), {
    repo_root: root,
    git: { branch: BRANCH, push: false, remote: 'origin' },
    verify: { command: ['node', 'verify.mjs'], timeout_seconds: 60, environmental_failures: [] },
    ...configOverrides
  });

  return {
    root,
    config,
    git: (args) => git(root, args),
    head: () => git(root, ['rev-parse', 'HEAD']).trim(),
    log: () => git(root, ['log', '--oneline', '--no-decorate']).trim(),
    writeFile: (relative, contents) => {
      mkdirSync(dirname(join(root, relative)), { recursive: true });
      writeFileSync(join(root, relative), contents, 'utf8');
    },
    setVerifyExit: (code, output = 'failed') => writeVerifier(root, code, output),
    /* A bare repository the sandbox can push to, for the push paths. */
    addRemote: () => {
      const remote = mkdtempSync(join(tmpdir(), 'hearth-autopilot-remote-'));
      execFileSync('git', ['init', '-q', '--bare', remote]);
      git(root, ['remote', 'add', 'origin', remote]);
      return remote;
    },
    addBrokenRemote: () => git(root, ['remote', 'add', 'origin', join(root, 'no-such-remote.git')]),
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
}

export function phase(id, overrides = {}) {
  /* These defaults are written to pass `roadmap lint`, because a fixture phase that could
     not be linted would make every preflight in the suite fail for the wrong reason. */
  const fields = {
    name: `Phase ${id}`,
    objective: 'Provide the established behaviour described by this fixture phase.',
    status: 'pending',
    depends_on: [],
    acceptance_criteria: [
      'The established behaviour exists and is reachable from the entry point',
      'A test asserts the behaviour and fails without it'
    ],
    non_goals: ['changing anything outside the fixture'],
    verification: ['node verify.mjs'],
    ...overrides
  };
  const lines = [`  - id: ${id}`];
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      if (value.length === 0) lines.push(`    ${key}: []`);
      else { lines.push(`    ${key}:`); for (const entry of value) lines.push(`      - ${JSON.stringify(entry)}`); }
    } else {
      lines.push(`    ${key}: ${JSON.stringify(String(value))}`);
    }
  }
  return lines.join('\n');
}

export function roadmapOf(...entries) {
  return `version: 1\nphases:\n${entries.join('\n')}\n`;
}

export const PLAN_OK = {
  blocked: false,
  blocked_reason: null,
  specification_markdown: '# Objective\nDo the thing.\n\n# Non-goals\nEverything else.',
  non_goals: ['everything else'],
  required_tests: ['node verify.mjs'],
  affected_areas: ['src/']
};

export const REPORT_OK = {
  status: 'implemented',
  blocked_reason: null,
  summary: 'Did the thing.',
  files_changed: [{ path: 'src/thing.js', why: 'the thing' }],
  tests_run: [{ command: 'node verify.mjs', result: 'pass', details: 'ok' }],
  new_failures: [],
  pre_existing_failures: [],
  acceptance_criteria: [{ criterion: 'It is done', met: true, evidence: 'src/thing.js' }],
  notes: ''
};

export const AUDIT_PASS = { verdict: 'PASS', issues: [], confidence: 0.95, summary: 'Checked it; it holds.' };
export const AUDIT_RETRY = {
  verdict: 'RETRY',
  issues: [{ severity: 'blocking', description: 'The thing is half a thing.', evidence: 'src/thing.js:1' }],
  confidence: 0.9,
  summary: 'Not yet.'
};
export const AUDIT_BLOCKED = { verdict: 'BLOCKED', issues: [], confidence: 0.9, summary: 'This needs a product decision.' };

export function json(value) {
  return `Here is my result.\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`;
}

/* Drives roles from a script. Each entry is either a value to serialise as the agent's
   answer, a raw string, or { error } for a session that failed to run. `writes` lets an
   implementer entry leave real files behind, the way a real one would. */
export function scriptedRunner(script, sandbox = null) {
  const queues = new Map(Object.entries(script).map(([role, entries]) => [role, [...entries]]));
  const calls = [];
  const runAgent = async (role, prompt) => {
    calls.push({ role, prompt });
    const queue = queues.get(role);
    if (!queue || queue.length === 0) throw new Error(`the test script has no more entries for role "${role}" (call ${calls.length})`);
    const entry = queue.shift();
    if (entry && typeof entry === 'object' && entry.error) return { ok: false, role, error: entry.error, text: '' };
    if (entry && typeof entry === 'object' && entry.writes && sandbox) {
      for (const [path, contents] of Object.entries(entry.writes)) sandbox.writeFile(path, contents);
    }
    const payload = entry && typeof entry === 'object' && Object.hasOwn(entry, 'text') ? entry.text : entry;
    return { ok: true, role, text: typeof payload === 'string' ? payload : json(payload), envelope: null };
  };
  runAgent.calls = calls;
  runAgent.rolesCalled = () => calls.map((call) => call.role);
  return runAgent;
}
