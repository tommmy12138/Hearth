/* The Claude Code boundary.

   Every role is a fresh non-interactive session: no shared conversation, no carried
   context. What one role knows about another is only what was written to disk — the
   execution specification, the reports, the diff, the test log. That is the whole point of
   the separation, so this module deliberately offers no way to continue a session.

   The CLI's flag names come from configuration rather than from this file, because the
   installed CLI is the authority on its own interface and Autopilot should not need a code
   change to track it. */

import { run } from './process.mjs';

export function buildArgv(config, role, prompt) {
  const settings = config.roles[role];
  if (!settings) throw new Error(`no configuration for role "${role}"`);
  const { flags } = config.claude;
  const argv = [config.claude.executable];

  if (flags.print) argv.push(flags.print);
  if (flags.output_format && config.claude.output_format) argv.push(flags.output_format, config.claude.output_format);
  if (flags.model && config.claude.model) argv.push(flags.model, config.claude.model);
  if (flags.max_turns) argv.push(flags.max_turns, String(settings.max_turns));
  if (flags.permission_mode && settings.permission_mode) argv.push(flags.permission_mode, settings.permission_mode);
  if (flags.allowed_tools && settings.allowed_tools.length > 0) argv.push(flags.allowed_tools, settings.allowed_tools.join(','));
  argv.push(...config.claude.extra_args);
  /* The prompt goes last and is passed as one argument, never through a shell. */
  argv.push(prompt);
  return argv;
}

/* The CLI's JSON envelope carries the assistant's answer in `result`. Anything else —
   a plain-text build, a future envelope shape — falls back to raw stdout, which the schema
   layer then either parses or refuses. */
export function unwrapOutput(stdout) {
  const trimmed = stdout.trim();
  if (trimmed === '') return { text: '', envelope: null };
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const text = typeof parsed.result === 'string' ? parsed.result : trimmed;
      return { text, envelope: parsed };
    }
  } catch { /* not an envelope */ }
  return { text: trimmed, envelope: null };
}

export function makeClaudeRunner(config) {
  return async function runAgent(role, prompt) {
    const argv = buildArgv(config, role, prompt);
    const result = await run(argv, {
      cwd: config.repo_root,
      timeoutSeconds: config.claude.timeout_seconds
    });
    if (result.spawnError) {
      return { ok: false, role, argv, error: `could not start ${config.claude.executable}: ${result.spawnError}`, raw: result };
    }
    if (result.timedOut) {
      return { ok: false, role, argv, error: `the ${role} session exceeded ${config.claude.timeout_seconds}s and was stopped`, raw: result };
    }
    const { text, envelope } = unwrapOutput(result.stdout);
    if (result.code !== 0) {
      return { ok: false, role, argv, error: `the ${role} session exited ${result.code}: ${result.stderr.trim().slice(0, 2000) || text.slice(0, 2000)}`, raw: result, text, envelope };
    }
    if (envelope && envelope.is_error === true) {
      return { ok: false, role, argv, error: `the ${role} session reported an error: ${String(envelope.subtype ?? envelope.result ?? 'unknown')}`, raw: result, text, envelope };
    }
    return { ok: true, role, argv, text, envelope, raw: result };
  };
}
