/* Durable run state. Autopilot must survive being killed between a commit and the roadmap
   write, or between an audit and a repair, so nothing about where a run has got to is
   allowed to live only in memory. Written atomically, because a half-written state file is
   worse than none. */

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

export const EMPTY = Object.freeze({
  current_phase: null,
  current_attempt: 0,
  last_verified_commit: null,
  status: 'idle',
  next_action: 'planner',
  run_id: null,
  run_dir: null,
  blocked_reason: null,
  updated_at: null,
  history: []
});

export const STATUSES = Object.freeze([
  'idle', 'planning', 'implementing', 'verifying', 'auditing', 'repairing', 'committing',
  'blocked', 'interrupted'
]);

/* Statuses that mean a phase was underway when the process last wrote state. If one of
   these is found on a later run, the previous run did not finish — it was killed. */
export const MID_PHASE_STATUSES = Object.freeze([
  'planning', 'implementing', 'verifying', 'auditing', 'repairing', 'committing'
]);

export function loadState(path) {
  if (!existsSync(path)) return { ...EMPTY, history: [] };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    /* Refusing here is deliberate: an unreadable state file means Autopilot does not know
       whether a phase is half-applied, and guessing is how uncommitted work gets lost. */
    throw new Error(`the Autopilot state file at ${path} is unreadable (${error.message}). Inspect it by hand before running again.`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`the Autopilot state file at ${path} is not an object. Inspect it by hand before running again.`);
  }
  return { ...EMPTY, ...parsed, history: Array.isArray(parsed.history) ? parsed.history : [] };
}

export function saveState(path, state) {
  const next = { ...state, updated_at: new Date().toISOString() };
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  renameSync(temporary, path);
  return next;
}

export function note(state, event) {
  const history = [...state.history, { at: new Date().toISOString(), ...event }];
  /* Bounded so an unattended run cannot grow the file without limit. */
  return { ...state, history: history.slice(-200) };
}
