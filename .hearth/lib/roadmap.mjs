/* The roadmap is the list of established requirements Autopilot is allowed to act on, and
   it is a file a human edits. Everything here exists to make a malformed or half-written
   roadmap fail loudly at load rather than quietly at 3am, mid-phase. */

import { readFileSync, writeFileSync } from 'node:fs';
import { parseYaml } from './yaml.mjs';

export const STATUSES = Object.freeze(['pending', 'in_progress', 'completed', 'blocked']);

const REQUIRED = ['id', 'name', 'objective', 'status'];
const KNOWN = Object.freeze([
  ...REQUIRED, 'depends_on', 'acceptance_criteria', 'non_goals', 'verification',
  'notes', 'completed_at', 'blocked_reason'
]);

export class RoadmapError extends Error {
  constructor(message) { super(message); this.name = 'RoadmapError'; }
}

function asList(value, field, phaseId) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new RoadmapError(`${phaseId}: "${field}" must be a list`);
  return value.map((entry) => {
    if (typeof entry !== 'string') throw new RoadmapError(`${phaseId}: "${field}" must contain only text`);
    return entry.trim();
  });
}

/* Depth-first search returning the first cycle found, as a readable path. */
function findCycle(phases) {
  const byId = new Map(phases.map((phase) => [phase.id, phase]));
  const state = new Map();
  const stack = [];
  let found = null;

  const visit = (id) => {
    if (found) return;
    const mark = state.get(id);
    if (mark === 'done') return;
    if (mark === 'open') {
      found = [...stack.slice(stack.indexOf(id)), id];
      return;
    }
    state.set(id, 'open');
    stack.push(id);
    for (const next of byId.get(id)?.depends_on ?? []) visit(next);
    stack.pop();
    state.set(id, 'done');
  };

  for (const phase of phases) visit(phase.id);
  return found;
}

export function parseRoadmap(source) {
  const doc = parseYaml(source);
  if (doc === null) throw new RoadmapError('the roadmap file is empty');
  if (typeof doc !== 'object' || Array.isArray(doc)) throw new RoadmapError('the roadmap must be a mapping');
  if (doc.phases === null || doc.phases === undefined) {
    return { version: doc.version ?? 1, phases: [] };
  }
  if (!Array.isArray(doc.phases)) throw new RoadmapError('"phases" must be a list');

  const seen = new Set();
  const phases = doc.phases.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new RoadmapError(`phase #${index + 1} is not a mapping`);
    }
    for (const field of REQUIRED) {
      if (raw[field] === null || raw[field] === undefined || String(raw[field]).trim() === '') {
        throw new RoadmapError(`phase #${index + 1} is missing "${field}"`);
      }
    }
    const id = String(raw.id).trim();
    /* The id becomes a directory name under .hearth/runs/, so it may not contain a path. */
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
      throw new RoadmapError(`phase id "${id}" must be letters, digits, dot, dash or underscore`);
    }
    if (seen.has(id)) throw new RoadmapError(`duplicate phase id "${id}"`);
    seen.add(id);
    const status = String(raw.status).trim();
    if (!STATUSES.includes(status)) {
      throw new RoadmapError(`${id}: status "${status}" is not one of ${STATUSES.join(', ')}`);
    }
    for (const key of Object.keys(raw)) {
      if (!KNOWN.includes(key)) throw new RoadmapError(`${id}: unknown field "${key}"`);
    }
    return {
      id,
      name: String(raw.name).trim(),
      objective: String(raw.objective).trim(),
      status,
      depends_on: asList(raw.depends_on, 'depends_on', id),
      acceptance_criteria: asList(raw.acceptance_criteria, 'acceptance_criteria', id),
      non_goals: asList(raw.non_goals, 'non_goals', id),
      verification: asList(raw.verification, 'verification', id),
      notes: raw.notes === null || raw.notes === undefined ? '' : String(raw.notes),
      completed_at: raw.completed_at ? String(raw.completed_at) : null,
      blocked_reason: raw.blocked_reason ? String(raw.blocked_reason) : null
    };
  });

  for (const phase of phases) {
    for (const dependency of phase.depends_on) {
      if (!seen.has(dependency)) throw new RoadmapError(`${phase.id}: depends on unknown phase "${dependency}"`);
      if (dependency === phase.id) throw new RoadmapError(`${phase.id}: depends on itself`);
    }
  }
  const cycle = findCycle(phases);
  if (cycle) {
    /* A cycle is not merely unschedulable — selectNextPhase would skip the whole group
       forever and report "waiting on a dependency", which reads like patience rather than
       a broken roadmap. Refuse it at load. */
    throw new RoadmapError(`dependency cycle: ${cycle.join(' -> ')}`);
  }
  return { version: doc.version ?? 1, phases };
}

export function loadRoadmap(path) {
  let source;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    throw new RoadmapError(`could not read the roadmap at ${path}: ${error.message}`);
  }
  return parseRoadmap(source);
}

/* An unmet dependency is a reason to skip a phase, not a reason to fail: a later phase may
   still be runnable, and a blocked dependency must never be treated as satisfied. */
export function dependenciesMet(phase, roadmap) {
  const byId = new Map(roadmap.phases.map((entry) => [entry.id, entry]));
  return phase.depends_on.every((id) => byId.get(id)?.status === 'completed');
}

export function selectNextPhase(roadmap, requestedId = null) {
  if (requestedId) {
    const phase = roadmap.phases.find((entry) => entry.id === requestedId);
    if (!phase) return { phase: null, reason: `no phase with id "${requestedId}"` };
    if (phase.status === 'completed') return { phase: null, reason: `${requestedId} is already completed` };
    if (!dependenciesMet(phase, roadmap)) {
      const unmet = phase.depends_on.filter((id) => roadmap.phases.find((e) => e.id === id)?.status !== 'completed');
      return { phase: null, reason: `${requestedId} depends on incomplete phases: ${unmet.join(', ')}` };
    }
    return { phase, reason: null };
  }
  /* Resume before starting: a phase left in_progress is the one we owe work to. */
  const resumable = roadmap.phases.find((entry) => entry.status === 'in_progress');
  if (resumable) return { phase: resumable, reason: null };
  for (const phase of roadmap.phases) {
    if (phase.status !== 'pending') continue;
    if (dependenciesMet(phase, roadmap)) return { phase, reason: null };
  }
  const pending = roadmap.phases.filter((entry) => entry.status === 'pending');
  if (pending.length > 0) {
    return { phase: null, reason: 'every pending phase is waiting on a dependency that is not completed' };
  }
  const blocked = roadmap.phases.filter((entry) => entry.status === 'blocked');
  if (blocked.length > 0) {
    return { phase: null, reason: `no pending phases; blocked: ${blocked.map((e) => e.id).join(', ')}` };
  }
  return { phase: null, reason: roadmap.phases.length === 0 ? 'the roadmap has no phases yet' : 'every phase is completed' };
}

export function counts(roadmap) {
  const tally = { pending: 0, in_progress: 0, completed: 0, blocked: 0 };
  for (const phase of roadmap.phases) tally[phase.status] += 1;
  return { ...tally, total: roadmap.phases.length };
}

/* Written back rather than regenerated: the roadmap carries prose a human wrote, and
   re-emitting the whole document from a parsed model would quietly reformat it. Only the
   fields Autopilot owns are rewritten, in place, by line. */
export function updatePhaseFields(source, phaseId, fields) {
  const lines = source.split('\n');
  let start = -1;
  let indent = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)-\s+id:\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/);
    if (!match) continue;
    const id = match[2] ?? match[3] ?? match[4];
    if (id !== phaseId) continue;
    start = i;
    indent = match[1].length + 2;
    break;
  }
  if (start === -1) throw new RoadmapError(`could not locate phase "${phaseId}" in the roadmap to update it`);

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '') continue;
    const lineIndent = lines[i].length - lines[i].trimStart().length;
    if (lineIndent < indent) { end = i; break; }
  }

  const pad = ' '.repeat(indent);
  const body = lines.slice(start + 1, end);
  for (const [key, value] of Object.entries(fields)) {
    const rendered = `${pad}${key}: ${JSON.stringify(value === null ? '' : String(value))}`;
    const at = body.findIndex((line) => {
      const lineIndent = line.length - line.trimStart().length;
      return lineIndent === indent && line.trimStart().startsWith(`${key}:`);
    });
    if (at === -1) body.push(rendered);
    else body[at] = rendered;
  }
  return [...lines.slice(0, start + 1), ...body, ...lines.slice(end)].join('\n');
}

export function writePhaseFields(path, phaseId, fields) {
  const source = readFileSync(path, 'utf8');
  writeFileSync(path, updatePhaseFields(source, phaseId, fields), 'utf8');
}
