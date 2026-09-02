/* Phase-scoped evidence, assembled before the planner is launched.

   The planner used to be given a phase and an instruction to go and verify the current
   state, against a repository whose single largest source file is three quarters of a
   megabyte. It did exactly that: four runs against Hearth reached 34 and 50 turns and read
   between 1.5M and 3.3M tokens of context without producing a specification. The bottleneck
   was never the prompt — 8,848 bytes — it was that the prompt made the planner rediscover
   the repository from first principles every time.

   So Autopilot now does the cheap, deterministic half of that work itself and hands over the
   result. Three things come out of this file:

   1. The paths the phase already names. A roadmap phase written well enough to audit names
      the files it touches, so the planner should start from those rather than search for
      them. Only paths that actually exist are reported: a phase may name a file that was
      moved, and telling the planner a fiction is worse than telling it nothing.
   2. How big each one is. "Read js/app.js" is a 186,000-token instruction. The planner
      cannot know that before it reads, so it is told first, along with what to do instead.
   3. The foundation an earlier audit already established, inlined rather than cited, because
      a citation costs a turn *and* the file's bytes while an inlining costs only the bytes.

   None of this narrows what the planner may investigate. It changes where it starts, which
   is the difference between bounded exploration and blind execution. */

import { readFileSync, statSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { join, relative, isAbsolute, resolve } from 'node:path';

/* A token carrying a slash, or a bare filename with a source extension. Deliberately loose:
   every candidate is checked against the filesystem before it is reported, so a false match
   costs nothing and a missed one costs the planner a search. */
const WITH_SLASH = /[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)+\/?/g;
const BARE_FILE = /\b[A-Za-z0-9_.-]+\.(?:md|js|mjs|cjs|html|css|json|ya?ml)\b/g;

/* Text a phase carries, in the order a reader would meet it. */
export function phaseText(phase) {
  return [
    phase.objective ?? '',
    ...(phase.acceptance_criteria ?? []),
    ...(phase.non_goals ?? []),
    ...(phase.verification ?? []),
    phase.notes ?? ''
  ].join('\n');
}

function insideRepo(repoRoot, candidate) {
  if (isAbsolute(candidate) || candidate.includes('..')) return false;
  const full = resolve(repoRoot, candidate);
  const rel = relative(resolve(repoRoot), full);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/* Paths the phase names, deduplicated, in first-appearance order, filtered to what exists.
   Existence is the honesty filter: Autopilot asserts only what it checked. */
export function referencedPaths(phase, repoRoot) {
  const text = phaseText(phase);
  const seen = new Set();
  const found = [];
  for (const pattern of [WITH_SLASH, BARE_FILE]) {
    for (const match of text.matchAll(pattern)) {
      const candidate = match[0].replace(/[.,;:)]+$/, '');
      if (candidate === '' || seen.has(candidate)) continue;
      seen.add(candidate);
      if (!insideRepo(repoRoot, candidate)) continue;
      if (!existsSync(join(repoRoot, candidate))) continue;
      found.push(candidate);
    }
  }
  return found;
}

/* What a path costs to read whole. `advice` is the only judgement here, and it is a
   threshold rather than an opinion. */
export function describePath(repoRoot, path, { largeFileBytes }) {
  const full = join(repoRoot, path);
  let stats;
  try {
    stats = statSync(full);
  } catch {
    return { path, kind: 'missing', bytes: 0, advice: 'does not exist — the phase may name something that moved' };
  }
  if (stats.isDirectory()) {
    return { path, kind: 'directory', bytes: 0, advice: 'a directory — list it before reading anything in it' };
  }
  const bytes = stats.size;
  return {
    path,
    kind: 'file',
    bytes,
    advice: bytes > largeFileBytes
      ? `${approxTokens(bytes)} — too large to read whole; grep for the symbol and read the range around it`
      : 'small enough to read whole'
  };
}

/* Bytes to a rough token count. Four bytes per token is the usual English-and-code
   approximation; it is labelled approximate everywhere it is shown because it is. */
export function approxTokens(bytes) {
  const tokens = Math.round(bytes / 4);
  return tokens >= 1000 ? `~${Math.round(tokens / 1000)}k tokens` : `~${tokens} tokens`;
}

/* A null byte in the first few kilobytes means nobody is going to read this file, whatever
   its extension. Sniffing beats an extension list: the list would need maintaining, and the
   only question being asked is "could a planner usefully read this". */
export function looksBinary(path) {
  let handle;
  try {
    handle = openSync(path, 'r');
    const buffer = Buffer.alloc(4096);
    const read = readSync(handle, buffer, 0, 4096, 0);
    return buffer.subarray(0, read).includes(0);
  } catch {
    return true;
  } finally {
    if (handle !== undefined) { try { closeSync(handle); } catch { /* already closed */ } }
  }
}

/* The tracked files that would blow a context window if read whole, largest first. Scoped to
   tracked files so an untracked build artefact or a dependency tree never appears, and to
   readable ones so a web font never takes a slot from a source file. */
export function largeTrackedFiles(repoRoot, trackedPaths, { largeFileBytes, limit }) {
  const sized = [];
  for (const path of trackedPaths) {
    if (path === '') continue;
    const full = join(repoRoot, path);
    let bytes;
    try {
      const stats = statSync(full);
      if (!stats.isFile()) continue;
      bytes = stats.size;
    } catch { continue; }
    if (bytes <= largeFileBytes) continue;
    if (looksBinary(full)) continue;
    sized.push({ path, bytes });
  }
  sized.sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
  return sized.slice(0, limit);
}

/* Foundation documents, inlined. Truncation is announced rather than silent: a planner told
   it has the whole of a document it has only part of would stop reading at the wrong place. */
export function foundationDocuments(repoRoot, paths, { maxBytes }) {
  const documents = [];
  for (const path of paths) {
    if (!insideRepo(repoRoot, path)) continue;
    const full = join(repoRoot, path);
    if (!existsSync(full)) continue;
    let text;
    try { text = readFileSync(full, 'utf8'); } catch { continue; }
    const truncated = text.length > maxBytes;
    documents.push({
      path,
      text: truncated ? text.slice(0, maxBytes) : text,
      truncated,
      bytes: text.length
    });
  }
  return documents;
}

function bulletPaths(entries, empty) {
  if (entries.length === 0) return empty;
  return entries.map((entry) => (
    entry.kind === 'file'
      ? `- \`${entry.path}\` — ${entry.bytes.toLocaleString('en-US')} bytes, ${entry.advice}`
      : `- \`${entry.path}\` — ${entry.advice}`
  )).join('\n');
}

/* The evidence block the planner reads instead of searching for its own starting point. */
export function renderEvidenceBrief({ referenced, large, budget }) {
  const lines = [];
  lines.push('## Where to start');
  lines.push('');
  lines.push('These are the paths the phase above names, resolved against the repository and');
  lines.push('sized. They exist; Autopilot checked. Start here rather than searching for them.');
  lines.push('');
  lines.push(bulletPaths(referenced, '_The phase names no path that exists. Find your own starting point, and say in the specification that the phase named none._'));
  if (large.length > 0) {
    lines.push('');
    lines.push('## Files that will not fit');
    lines.push('');
    lines.push('The largest tracked files in this repository. Reading any of them whole would');
    lines.push('consume most of your context in one call. Grep them; read only the range you need.');
    lines.push('');
    for (const entry of large) {
      lines.push(`- \`${entry.path}\` — ${entry.bytes.toLocaleString('en-US')} bytes, ${approxTokens(entry.bytes)}`);
    }
  }
  lines.push('');
  lines.push('## Your investigation budget');
  lines.push('');
  lines.push(`You have roughly **${budget} file-inspection calls**. That is a working budget, not a`);
  lines.push('hard limit — nothing will stop you — but a planner that spends far more than it is');
  lines.push('not converging, and a session that runs out of wall clock produces no specification');
  lines.push('at all, which helps nobody. Spend it like this:');
  lines.push('');
  lines.push('1. Read the paths above that the phase names. They are the evidence the phase rests on.');
  lines.push('2. Grep for the specific symbols the phase names, and read the ranges around them.');
  lines.push('3. Widen only where the phase turns out to rest on something untrue.');
  lines.push('');
  lines.push('When the budget is spent, **write the specification with what you have** and record');
  lines.push('what you could not verify under "Verified current state". An honest gap in a delivered');
  lines.push('specification is worth more than a perfect one that never arrives.');
  lines.push('');
  lines.push('Do this work yourself, in this session. Do not delegate to sub-agents, fork the');
  lines.push('session, or spawn a collaborator: the planner runs without persisted session state, so');
  lines.push('a spawn fails and has stalled a whole run before.');
  return lines.join('\n');
}

/* Established context, inlined, with the precedence rule that keeps it from overruling the
   thing it is background for. */
export function renderFoundation(documents) {
  if (documents.length === 0) return '_No foundation document is on record._';
  const lines = [
    'An earlier audit already established the repository\'s global architectural state, so you',
    'do not need to re-derive it. It is reproduced here in full rather than cited, so that',
    'reading it costs you nothing.',
    '',
    '**Precedence:** the phase definition above is authoritative. Where anything below',
    'disagrees with it — including which id a phase carries — the phase definition wins, and',
    'you should say so in the specification. Where it disagrees with the code, the code wins.'
  ];
  for (const document of documents) {
    lines.push('', `### \`${document.path}\``, '');
    if (document.truncated) {
      lines.push(`_Truncated to the first ${document.text.length.toLocaleString('en-US')} of ${document.bytes.toLocaleString('en-US')} bytes._`, '');
    }
    lines.push(document.text.trim());
  }
  return lines.join('\n');
}

/* Everything the planner is given about the repository, assembled in one place so the
   orchestrator stays a lifecycle and this stays a context. */
export function buildPlanningContext({ repoRoot, phase, trackedPaths, settings }) {
  const referenced = referencedPaths(phase, repoRoot)
    .map((path) => describePath(repoRoot, path, { largeFileBytes: settings.large_file_bytes }));
  const large = largeTrackedFiles(repoRoot, trackedPaths, {
    largeFileBytes: settings.large_file_bytes,
    limit: settings.large_file_limit
  });
  const documents = foundationDocuments(repoRoot, settings.foundation_documents, {
    maxBytes: settings.foundation_max_bytes
  });
  return {
    referenced,
    large,
    documents,
    evidence: renderEvidenceBrief({ referenced, large, budget: settings.evidence_budget }),
    foundation: renderFoundation(documents)
  };
}
