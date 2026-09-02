/* Structured output, validated before it is believed.

   Autopilot never reads an agent's prose to decide what happened. Each role returns one
   JSON object with a declared shape, and anything that does not validate is a stop, not a
   guess. The auditor's verdict is the sharpest case: an unrecognised verdict can only ever
   mean "do not proceed", because inferring PASS from damaged output is exactly the failure
   an independent audit exists to prevent. */

export class SchemaError extends Error {
  constructor(message) { super(message); this.name = 'SchemaError'; }
}

/* Agents wrap JSON in prose and fences more often than not — but a provider handed an output
   schema returns the object itself, bare, and that case must be tried first.

   It is not merely an optimisation. The backward scan below is a heuristic for finding JSON
   buried in prose: it walks from the end looking for an opening brace and gives up after a
   handful of candidates. A thirty-kilobyte specification contains braces inside its own
   string values, so the scan exhausts its budget on those and never reaches the object's
   opening brace at position zero. A complete, valid, schema-conforming answer was refused
   exactly that way on the first real Hearth phase run. Parsing the whole text is both the
   cheapest thing to try and the correct answer whenever the provider was given a schema. */
export function extractJson(text) {
  if (typeof text !== 'string' || text.trim() === '') throw new SchemaError('the agent returned no output');
  const whole = text.trim();
  if (whole[0] === '{' && whole.at(-1) === '}') {
    try {
      const parsed = JSON.parse(whole);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed;
    } catch { /* not a bare object; fall through to the prose heuristics */ }
  }
  const fenced = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)].map((match) => match[1]);
  const candidates = [...fenced.reverse()];

  for (let start = text.length - 1; start >= 0; start -= 1) {
    if (text[start] !== '{') continue;
    let depth = 0;
    let quote = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (quote) {
        if (ch === '\\') i += 1;
        else if (ch === '"') quote = false;
        continue;
      }
      if (ch === '"') { quote = true; continue; }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { candidates.push(text.slice(start, i + 1)); break; }
      }
    }
    if (candidates.length > fenced.length + 4) break;
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed;
    } catch { /* try the next candidate */ }
  }
  throw new SchemaError('no valid JSON object was found in the agent output');
}

function requireString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') throw new SchemaError(`"${field}" must be non-empty text`);
  return value;
}

function optionalString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function stringList(value, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new SchemaError(`"${field}" must be a list`);
  return value.map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry)));
}

export function validatePlan(raw) {
  if (raw.blocked === true) {
    return {
      blocked: true,
      blocked_reason: requireString(raw.blocked_reason, 'blocked_reason'),
      specification_markdown: optionalString(raw.specification_markdown),
      non_goals: stringList(raw.non_goals, 'non_goals'),
      required_tests: stringList(raw.required_tests, 'required_tests'),
      affected_areas: stringList(raw.affected_areas, 'affected_areas')
    };
  }
  return {
    blocked: false,
    blocked_reason: null,
    specification_markdown: requireString(raw.specification_markdown, 'specification_markdown'),
    non_goals: stringList(raw.non_goals, 'non_goals'),
    required_tests: stringList(raw.required_tests, 'required_tests'),
    affected_areas: stringList(raw.affected_areas, 'affected_areas')
  };
}

export function validateImplementation(raw) {
  const status = raw.status;
  if (status !== 'implemented' && status !== 'blocked') {
    throw new SchemaError(`"status" must be "implemented" or "blocked", not ${JSON.stringify(status)}`);
  }
  if (status === 'blocked') {
    return {
      status,
      blocked_reason: requireString(raw.blocked_reason, 'blocked_reason'),
      summary: optionalString(raw.summary),
      files_changed: [],
      tests_run: [],
      new_failures: stringList(raw.new_failures, 'new_failures'),
      pre_existing_failures: stringList(raw.pre_existing_failures, 'pre_existing_failures'),
      acceptance_criteria: [],
      notes: optionalString(raw.notes)
    };
  }
  const files = Array.isArray(raw.files_changed) ? raw.files_changed : [];
  const tests = Array.isArray(raw.tests_run) ? raw.tests_run : [];
  const criteria = Array.isArray(raw.acceptance_criteria) ? raw.acceptance_criteria : [];
  return {
    status,
    blocked_reason: null,
    summary: requireString(raw.summary, 'summary'),
    files_changed: files.map((entry) => ({
      path: requireString(entry?.path, 'files_changed[].path'),
      why: optionalString(entry?.why)
    })),
    tests_run: tests.map((entry) => ({
      command: requireString(entry?.command, 'tests_run[].command'),
      result: ['pass', 'fail', 'skipped'].includes(entry?.result) ? entry.result : 'fail',
      details: optionalString(entry?.details)
    })),
    new_failures: stringList(raw.new_failures, 'new_failures'),
    pre_existing_failures: stringList(raw.pre_existing_failures, 'pre_existing_failures'),
    acceptance_criteria: criteria.map((entry) => ({
      criterion: requireString(entry?.criterion, 'acceptance_criteria[].criterion'),
      met: entry?.met === true,
      evidence: optionalString(entry?.evidence)
    })),
    notes: optionalString(raw.notes)
  };
}

export const VERDICTS = Object.freeze(['PASS', 'RETRY', 'BLOCKED']);

export function validateAudit(raw) {
  const verdict = raw.verdict;
  if (typeof verdict !== 'string' || !VERDICTS.includes(verdict)) {
    throw new SchemaError(`"verdict" must be one of ${VERDICTS.join(', ')}, not ${JSON.stringify(verdict)}`);
  }
  const confidence = raw.confidence;
  if (typeof confidence !== 'number' || Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
    throw new SchemaError('"confidence" must be a number between 0 and 1');
  }
  const issues = Array.isArray(raw.issues) ? raw.issues : [];
  return {
    verdict,
    confidence,
    summary: requireString(raw.summary, 'summary'),
    issues: issues.map((entry) => {
      if (typeof entry === 'string') return { severity: 'blocking', description: entry, evidence: '' };
      return {
        severity: ['blocking', 'important', 'polish'].includes(entry?.severity) ? entry.severity : 'blocking',
        description: requireString(entry?.description, 'issues[].description'),
        evidence: optionalString(entry?.evidence)
      };
    })
  };
}
