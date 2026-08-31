/* Claude Code CLI.

   Verified against Claude Code 2.1.220 on 2026-08-31 by reading `claude --help`. Two
   corrections to what the Autopilot bootstrap assumed, both found by looking rather than
   remembering:

   - There is no `--max-turns` flag in this version. Runaway protection is the per-role
     timeout in the process layer, not a turn cap.
   - `--permission-mode` accepts acceptEdits · auto · bypassPermissions · manual · dontAsk ·
     plan. READ_ONLY maps to `plan`, and the write tools are additionally named in
     `--disallowed-tools` so the constraint does not rest on one flag.

   Claude's constraint is an allowlist rather than an OS sandbox, which is why `codex` is
   preferred first in automatic selection. */

import { READ_ONLY, WORKSPACE_WRITE } from '../capabilities.mjs';

export const name = 'claude';

const WRITE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

const MODE = Object.freeze({
  [READ_ONLY]: { permission: 'plan', tools: ['Read', 'Grep', 'Glob', 'Bash'], disallow: WRITE_TOOLS },
  [WORKSPACE_WRITE]: { permission: 'acceptEdits', tools: ['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write'], disallow: [] }
});

export function supports(capability) {
  return Object.hasOwn(MODE, capability);
}

export function versionArgv(settings) {
  return [settings.executable, '--version'];
}

export function parseVersion(stdout) {
  return stdout.trim().split('\n')[0] || null;
}

export function buildArgv({ settings, capability, prompt }) {
  const mode = MODE[capability];
  if (!mode) throw new Error(`claude cannot enforce ${capability}`);
  const argv = [settings.executable, '-p', '--output-format', 'json'];
  if (settings.model) argv.push('--model', settings.model);
  argv.push('--permission-mode', mode.permission);
  argv.push('--allowed-tools', mode.tools.join(','));
  if (mode.disallow.length > 0) argv.push('--disallowed-tools', mode.disallow.join(','));
  argv.push(...settings.extra_args);
  argv.push(prompt);
  return argv;
}

/* `--output-format json` returns an envelope carrying the answer in `result`. Anything
   else falls through as raw text, which the schema layer then parses or refuses. */
export function extractOutput({ stdout }) {
  const trimmed = stdout.trim();
  if (trimmed === '') return { text: '', source: 'empty' };
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (typeof parsed.result === 'string') return { text: parsed.result, source: 'json-envelope', envelope: parsed };
      return { text: trimmed, source: 'json-other', envelope: parsed };
    }
  } catch { /* not an envelope */ }
  return { text: trimmed, source: 'raw' };
}

export function metadataFrom({ stdout }) {
  try {
    const parsed = JSON.parse(stdout.trim());
    if (parsed && typeof parsed === 'object') {
      return {
        is_error: parsed.is_error ?? null,
        subtype: parsed.subtype ?? null,
        session_id: parsed.session_id ?? null,
        usage: parsed.usage ?? null
      };
    }
  } catch { /* ignore */ }
  return {};
}

/* The provider reports its own failure signal; the runner decides what to do about it. */
export function failureFrom({ stdout }) {
  try {
    const parsed = JSON.parse(stdout.trim());
    if (parsed && parsed.is_error === true) {
      return `the session reported an error: ${String(parsed.subtype ?? parsed.result ?? 'unknown')}`;
    }
  } catch { /* ignore */ }
  return null;
}

export function describe(settings) {
  return `claude --print (tool allowlist) — ${settings.executable}`;
}

export function defaultSettings() {
  return {
    executable: 'claude',
    model: null,
    extra_args: []
  };
}
