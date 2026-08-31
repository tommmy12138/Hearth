/* Roadmap lint.

   `parseRoadmap` answers "is this a well-formed roadmap". Lint answers a harder and more
   important question: **is this roadmap safe to hand to an autonomous engineer?**

   The distinction matters because the dangerous roadmap phase is not the malformed one —
   that fails loudly at load. It is the well-formed phase whose acceptance criteria are so
   vague that an auditor can honestly return PASS while the intended behaviour remains
   broken. Autopilot commits on a PASS, so a criterion an agent cannot fail is a criterion
   that will eventually launder a bad implementation into main-line history.

   Lint launches no agent, reads no network, and costs nothing. */

import { readFileSync } from 'node:fs';
import { parseRoadmap, RoadmapError } from './roadmap.mjs';

/* Phrases that look like a criterion and cannot be checked. Each is here because it is a
   plausible thing to type while planning, not because it is absurd. */
const PLACEHOLDER_PATTERNS = [
  { pattern: /^\s*(tbd|todo|tba|n\/?a|\.\.\.|-+|\?+)\s*$/i, why: 'is a placeholder' },
  { pattern: /^\s*criteri(on|a)\s*(one|two|three|\d+)?\s*$/i, why: 'is the schema example, not a criterion' },
  { pattern: /^\s*(something|anything|stuff|etc\.?)\b/i, why: 'does not name a behaviour' },
  { pattern: /\b(works?|behaves?|functions?)\s+(well|correctly|properly|as expected|fine)\b/i, why: 'cannot be failed — "works correctly" is not observable' },
  { pattern: /\blooks?\s+(good|correct|right|fine)\b/i, why: 'asks an agent for an opinion, not a check' },
  { pattern: /\bis\s+(good|nice|clean|better|improved)\b/i, why: 'is a judgement, not a check' },
  { pattern: /\bno\s+(bugs|issues|problems)\b/i, why: 'cannot be demonstrated' },
  { pattern: /\bshould\s+(work|be\s+good|be\s+fine)\b/i, why: 'cannot be failed' }
];

/* Objectives that describe an intention rather than an outcome. These produce phases an
   agent can satisfy in almost any way, which is the same as no phase at all. */
const VAGUE_OBJECTIVE_PATTERNS = [
  { pattern: /^\s*(improve|enhance|better|polish|clean\s*up|tidy|refactor|finish|complete|fix)\b[^.]{0,40}$/i, why: 'names an activity, not an outcome' },
  { pattern: /^\s*(improve|fix|finish)\s+(the\s+)?(ai|ui|ux|code|architecture|notifications?|tests?)\s*\.?\s*$/i, why: 'is too broad to audit' }
];

/* An objective phrased as a question is a product decision wearing a phase's clothes.
   Autopilot's planner would block on it; better to catch it before it is ever scheduled. */
const DECISION_PATTERNS = [
  { pattern: /\?\s*$/, why: 'is phrased as a question — Autopilot implements established requirements and stops on open decisions' },
  { pattern: /\b(decide|choose|determine|figure\s+out|work\s+out)\s+(whether|if|which|what)\b/i, why: 'asks for a decision rather than an implementation' },
  { pattern: /\b(should|ought)\s+(hearth|we|it|the\s+\w+)\s+\w+/i, why: 'asks what Hearth should do, which is a product decision' }
];

const MIN_CRITERION_LENGTH = 15;
const MIN_OBJECTIVE_LENGTH = 25;

function issue(severity, message) {
  return { severity, message };
}

/* Only phases that could still be executed are held to the quality bar. A completed phase
   is history, and rewriting history to satisfy a linter would be worse than the warning. */
export function lintPhase(phase) {
  const issues = [];
  const executable = phase.status === 'pending' || phase.status === 'in_progress';

  if (phase.objective.length < MIN_OBJECTIVE_LENGTH) {
    issues.push(issue('error', `objective is ${phase.objective.length} characters; too short to specify a phase`));
  }
  for (const { pattern, why } of VAGUE_OBJECTIVE_PATTERNS) {
    if (pattern.test(phase.objective)) issues.push(issue('error', `objective ${why}`));
  }
  for (const { pattern, why } of DECISION_PATTERNS) {
    if (pattern.test(phase.objective)) issues.push(issue('error', `objective ${why}`));
  }

  if (phase.acceptance_criteria.length === 0) {
    issues.push(issue('error', executable
      ? 'acceptance_criteria is empty — an auditor would have nothing to check and could only pass on impression'
      : 'acceptance_criteria is empty'));
  }
  phase.acceptance_criteria.forEach((criterion, index) => {
    const where = `acceptance_criteria[${index}]`;
    if (criterion.trim() === '') {
      issues.push(issue('error', `${where} is blank`));
      return;
    }
    if (criterion.trim().length < MIN_CRITERION_LENGTH) {
      issues.push(issue('error', `${where} is ${criterion.trim().length} characters; too short to be auditable — "${criterion.trim()}"`));
    }
    for (const { pattern, why } of PLACEHOLDER_PATTERNS) {
      if (pattern.test(criterion)) {
        issues.push(issue('error', `${where} ${why} — "${criterion.trim()}"`));
        break;
      }
    }
  });

  if (executable) {
    if (phase.non_goals.length === 0) {
      issues.push(issue('warning', 'non_goals is empty — without stated boundaries an implementer decides its own scope'));
    }
    if (phase.verification.length === 0) {
      issues.push(issue('warning', 'verification is empty — no command is named that would prove the phase'));
    }
    if (phase.acceptance_criteria.length === 1) {
      issues.push(issue('warning', 'only one acceptance criterion; a phase worth doing usually has more than one observable outcome'));
    }
  }

  return issues;
}

export function lintRoadmap(roadmap) {
  const phases = roadmap.phases.map((phase) => ({
    id: phase.id,
    status: phase.status,
    issues: lintPhase(phase)
  }));
  const errors = phases.reduce((total, entry) => total + entry.issues.filter((i) => i.severity === 'error').length, 0);
  const warnings = phases.reduce((total, entry) => total + entry.issues.filter((i) => i.severity === 'warning').length, 0);
  return { ok: errors === 0, phases, errors, warnings, total: phases.length };
}

/* Reads the file itself so that a parse failure — malformed syntax, duplicate ids, unknown
   or self dependencies, a cycle, an unsupported status, a missing objective — is reported
   as a lint failure rather than as a crash. */
export function lintFile(path) {
  let roadmap;
  try {
    roadmap = parseRoadmap(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error instanceof RoadmapError || error.name === 'YamlError') {
      return { ok: false, parseError: error.message, phases: [], errors: 1, warnings: 0, total: 0 };
    }
    return { ok: false, parseError: `could not read ${path}: ${error.message}`, phases: [], errors: 1, warnings: 0, total: 0 };
  }
  return { ...lintRoadmap(roadmap), parseError: null, roadmap };
}

export function formatLint(result, path) {
  const lines = ['Hearth Roadmap Lint', ''];
  if (result.parseError) {
    lines.push(`${path} ✗`, `  - ${result.parseError}`, '', 'RESULT: FAIL');
    return lines.join('\n');
  }
  if (result.total === 0) {
    lines.push('The roadmap has no phases. That is a valid state — phases are written by a person.', '', 'RESULT: PASS');
    return lines.join('\n');
  }
  for (const phase of result.phases) {
    if (phase.issues.length === 0) {
      lines.push(`${phase.id} ✓`);
      continue;
    }
    const failing = phase.issues.some((entry) => entry.severity === 'error');
    lines.push(`${phase.id} ${failing ? '✗' : '⚠'}`);
    for (const entry of phase.issues) lines.push(`  - ${entry.severity === 'warning' ? '(warning) ' : ''}${entry.message}`);
    lines.push('');
  }
  lines.push('', `${result.errors} error(s), ${result.warnings} warning(s) across ${result.total} phase(s)`);
  lines.push(`RESULT: ${result.ok ? 'PASS' : 'FAIL'}`);
  return lines.join('\n');
}
