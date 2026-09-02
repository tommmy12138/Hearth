/* Codex CLI.

   Verified against codex-cli 0.146.0-alpha.9.2 on 2026-08-31 by reading `codex exec --help`
   rather than from memory. The three things that matter:

   - `-s, --sandbox <read-only|workspace-write|danger-full-access>` is an OS-level sandbox,
     so READ_ONLY is enforced by the operating system rather than by asking the model
     nicely. `danger-full-access` is never emitted by this file.
   - `-o, --output-last-message <FILE>` writes the agent's final message to a file, which is
     a far more reliable place to find structured output than the end of an event stream.
   - `--ephemeral` runs without persisting session files, which is how role isolation is
     enforced at the provider: there is no session left behind for a later role to resume. */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { READ_ONLY, WORKSPACE_WRITE } from '../capabilities.mjs';

export const name = 'codex';

/* This CLI takes a JSON Schema for its final response, and needs one for large answers. */
export const acceptsOutputSchema = true;

const SANDBOX = Object.freeze({
  [READ_ONLY]: 'read-only',
  [WORKSPACE_WRITE]: 'workspace-write'
});

export function supports(capability) {
  return Object.hasOwn(SANDBOX, capability);
}

export function versionArgv(settings) {
  return [settings.executable, '--version'];
}

export function parseVersion(stdout) {
  return stdout.trim().split('\n')[0] || null;
}

export function buildArgv({ settings, capability, cwd, prompt, lastMessagePath, schemaPath = null }) {
  const sandbox = SANDBOX[capability];
  if (!sandbox) throw new Error(`codex cannot enforce ${capability}`);
  const argv = [settings.executable, 'exec', '--json'];
  argv.push('-C', cwd);
  argv.push('-s', sandbox);
  if (settings.model) argv.push('-m', settings.model);
  if (settings.ephemeral !== false) argv.push('--ephemeral');
  argv.push('-o', lastMessagePath);
  /* The finalization contract. Asked for a large answer as prose containing a fenced JSON
     block, this CLI performed its investigation correctly and then never emitted a final
     message at all — twice against Hearth, once burning a full hour and once twenty-five
     minutes, and reproduced in isolation. Given the same work with `--output-schema`, it
     returned a 15KB object on the first attempt. So the shape is not a formatting
     preference here; it is what makes the role terminate. */
  if (schemaPath) argv.push('--output-schema', schemaPath);
  argv.push(...settings.extra_args);
  /* The prompt is the final positional argument and is never interpolated into a shell. */
  argv.push(prompt);
  return argv;
}

/* Codex writes its answer to the file named by `-o`. The JSONL event stream on stdout is
   kept as the raw log, and read only as a fallback if the file is missing. */
export function extractOutput({ stdout, lastMessagePath }) {
  if (existsSync(lastMessagePath)) {
    const text = readFileSync(lastMessagePath, 'utf8');
    if (text.trim() !== '') return { text, source: 'output-last-message' };
  }
  const messages = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed[0] !== '{') continue;
    try {
      const event = JSON.parse(trimmed);
      const item = event.item ?? event.msg ?? event;
      if (typeof item?.text === 'string') messages.push(item.text);
      else if (typeof item?.message === 'string') messages.push(item.message);
      else if (typeof item?.last_agent_message === 'string') messages.push(item.last_agent_message);
    } catch { /* a non-JSON line in the stream is not an error */ }
  }
  return { text: messages.at(-1) ?? '', source: messages.length > 0 ? 'event-stream' : 'empty' };
}

export function metadataFrom({ stdout }) {
  let events = 0;
  let usage = null;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed[0] !== '{') continue;
    events += 1;
    try {
      const event = JSON.parse(trimmed);
      const found = event.usage ?? event.item?.usage ?? event.msg?.usage;
      if (found) usage = found;
    } catch { /* ignore */ }
  }
  return { events, usage };
}

/* Codex reports token counts on its event stream and no price at all — driven through a
   subscription there is no per-call dollar figure to report. Returning a null cost is the
   truthful answer, and the usage ledger records the call as unmeasured rather than free. */
export function usageFrom({ stdout }) {
  const { events, usage } = metadataFrom({ stdout });
  return {
    costUsd: null,
    costBasis: null,
    tokens: usage ? { ...usage, events } : { events }
  };
}

export function artifactName(role, attemptLabel) {
  return `${attemptLabel}.codex-events.jsonl`;
}

export function lastMessageName(attemptLabel) {
  return `${attemptLabel}.codex-last-message.txt`;
}

export function describe(settings) {
  return `codex exec (sandbox-enforced) — ${settings.executable}`;
}

export function defaultSettings() {
  return {
    executable: 'codex',
    model: null,
    ephemeral: true,
    extra_args: []
  };
}

export function resolvePaths(runDir, attemptLabel) {
  return {
    lastMessagePath: join(runDir, lastMessageName(attemptLabel)),
    eventsName: `${attemptLabel}.codex-events.jsonl`
  };
}
