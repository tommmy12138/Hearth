/* Run artifacts. Everything an agent was asked and everything it answered is written to
   disk before it is acted on, so a run that stops in the middle can be understood by
   reading a directory rather than by rerunning it. */

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function runIdFor(phaseId, now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace(/Z$/, '');
  return `${stamp}-${phaseId}`;
}

export function openRun(config, phaseId, { runId = null, now = new Date() } = {}) {
  const id = runId ?? runIdFor(phaseId, now);
  const dir = join(config.repo_root, config.runs_dir, id);
  mkdirSync(dir, { recursive: true });
  return {
    id,
    dir,
    write(name, contents) {
      const path = join(dir, name);
      writeFileSync(path, typeof contents === 'string' ? contents : `${JSON.stringify(contents, null, 2)}\n`, 'utf8');
      return path;
    },
    read(name) {
      const path = join(dir, name);
      return existsSync(path) ? readFileSync(path, 'utf8') : null;
    },
    path(name) { return join(dir, name); }
  };
}

export function writeReport(config, phaseId, report) {
  const dir = join(config.repo_root, config.reports_dir);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${phaseId}.json`);
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return path;
}

/* Logs are handed to agents as prompt material, so they are trimmed from the end — the
   summary a test runner prints last is the part that matters. */
export function tail(text, maxCharacters = 12000) {
  if (typeof text !== 'string') return '';
  if (text.length <= maxCharacters) return text;
  return `…(${text.length - maxCharacters} earlier characters omitted)…\n${text.slice(-maxCharacters)}`;
}
