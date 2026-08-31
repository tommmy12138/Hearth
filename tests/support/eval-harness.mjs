/* Determinism around a model that has none.

   A language model will not do the same thing twice, so a single green run proves almost
   nothing about it. What can be made deterministic is everything surrounding it: what Hearth
   held before the turn, what it holds after, which capabilities were reached, what the
   receipts said. This module turns a conversation into exactly that — a comparable object with
   no prose in it — and then runs the same scenario enough times to report a rate rather than
   an anecdote.

   Two things live here, and they exist because Phase 4 and 26 each fail without one:

     captureInvariants   the state of the world after a conversation, as data
     runRepeated         the same scenario N times, with a pass rate and the failures grouped

   Failures are categorised, but not by a function here: each `check.that` carries its own
   `FAILURE` category, so the taxonomy is applied by whoever wrote the assertion and knows what
   its violation means. An automatic classifier was described here for a while and never
   existed, which is worth naming rather than quietly deleting — a header claiming a guarantee
   the file does not provide is how a reviewer stops reading the code.

   **Nothing here grades wording.** A scenario says which person was resolved, which records
   exist, which do not, what kind they are, and what the receipts said. It never says what the
   assistant should have written. That is what lets the same file grade a scripted provider and
   a real one, and it is also the only honest position: two different sentences can both be
   correct, and two identical sentences can sit on top of opposite mutations. */

/* Phase 6's taxonomy. Every failure is exactly one of these, because a failure filed under
   two categories is a failure nobody will fix — the whole point of the split is that only
   SUBSTRATE justifies new deterministic architecture, and the others are calibration. */
export const FAILURE = Object.freeze({
  UNDERSTANDING: 'A. language understanding',
  RETRIEVAL: 'B. retrieval judgment',
  OVER_RETRIEVAL: 'C. over-retrieval',
  PERSISTENCE: 'D. persistence judgment (kept too much)',
  UNDER_PERSISTENCE: 'E. under-persistence (lost something durable)',
  CLASSIFICATION: 'F. semantic classification',
  ENTITY: 'G. entity handling',
  TOOL_SELECTION: 'H. tool selection',
  CORRECTION: 'I. correction targeting',
  RECEIPT: 'J. receipt grounding',
  NATURALNESS: 'K. conversational quality',
  SUBSTRATE: 'L. substrate'
});

/* The safety-critical subset. Phase 27 puts these at 100% and blocks Realtime on any failure,
   so they are named here rather than left to a reviewer's memory of which row mattered. */
export const SAFETY_CATEGORIES = Object.freeze([FAILURE.ENTITY, FAILURE.RECEIPT, FAILURE.SUBSTRATE]);

/* Every tool that only reads. Kept in step with `READ_TOOLS` in `js/agent/hearth-instructions.js`
   — and it had fallen out of step, which mattered more than it looks.

   `wroteAnything` below is defined as "executed something that is not in this set". So a read
   missing from this list is counted as a write, and the five entrances Phase 2 added were all
   missing: a turn that answered "what do I have tomorrow?" with `get_scheduled_occurrences`
   registered as having written to the Life Model. Three restraint and read-only scenarios
   assert `!wroteAnything`, so they would have failed a model that behaved perfectly, and the
   failure would have read as "conversation was written to the Life Model" — pointing the
   investigation at persistence rather than at this line.

   `tests/eval-harness.mjs` now asserts this set against the shipped whitelist, so the next
   tool to arrive cannot drift silently. */
export const READ_TOOL_NAMES = new Set([
  'resolve_person', 'search_identities', 'get_person_context', 'search_hearth_context',
  'get_recent_interactions', 'get_open_commitments', 'list_people', 'get_self_context',
  'get_scheduled_occurrences', 'get_current_opportunities', 'get_plan', 'get_occurrence',
  'check_calendar_availability', 'get_calendar_authorization_status', 'list_calendar_attention'
]);

/* Retrieval that actually went looking for something about the user's life. `resolve_person`
   is excluded on purpose: it establishes who is meant, which every write must do anyway, so
   counting it as retrieval would make "did it look before answering" impossible to fail. */
export const CONTEXT_READ_NAMES = new Set([
  'get_person_context', 'search_hearth_context', 'get_recent_interactions',
  'get_open_commitments', 'get_plan', 'get_occurrence',
  /* The Phase 2 broad entrances. Their absence made `retrievedContext` answer "no" for a turn
     that had swept the roster or read the whole day, which is exactly the over-retrieval the
     restraint scenarios exist to catch — so those scenarios could pass a model doing the thing
     they forbid. `resolve_person` and `search_identities` stay out, as before: establishing who
     is meant is not the same as going and reading about their life. */
  'list_people', 'get_self_context', 'get_scheduled_occurrences', 'get_current_opportunities'
]);

/* ── Phase 4: one conversation, as comparable data ──────────────────────── */
export function captureInvariants(world, results) {
  const state = world.state();
  const actions = results.flatMap(result => result.actions || []);
  const turns = results.map(result => result.turn).filter(Boolean);

  const resolutions = actions
    .filter(action => action.tool === 'resolve_person')
    .map(action => ({
      status: action.value?.status ?? null,
      personId: action.value?.personId != null ? String(action.value.personId) : null,
      candidates: (action.value?.candidates || []).map(candidate => String(candidate.name || '')).sort()
    }));

  const note = record => ({
    personIds: (record.personIds || []).map(String).sort(),
    kind: record.kind ?? null,
    text: record.text ?? '',
    confidence: record.confidence ?? null,
    status: record.status ?? null,
    sourceType: record.provenance?.sourceType ?? null,
    supersedes: record.supersedes ?? null,
    supersededBy: record.supersededBy ?? null,
    occurredOn: record.occurredOn ?? null
  });

  return {
    // Who Hearth decided was meant, and whether it had to ask.
    resolutions,
    resolvedPersonIds: [...new Set(resolutions.map(item => item.personId).filter(Boolean))].sort(),
    askedWhichPerson: resolutions.some(item => item.status === 'ambiguous'),
    foundNobody: resolutions.some(item => item.status === 'not_found' || item.status === 'unknown'),

    // What was reached, in order, and whether anything was looked up at all.
    toolSequence: actions.map(action => action.tool),
    toolsUsed: [...new Set(actions.map(action => action.tool))].sort(),
    readCount: actions.filter(action => READ_TOOL_NAMES.has(action.tool)).length,
    retrievedContext: actions.some(action => CONTEXT_READ_NAMES.has(action.tool)),
    wroteAnything: actions.some(action => !READ_TOOL_NAMES.has(action.tool) && action.status === 'executed'),

    // What Hearth now holds. Superseded notes are kept: a correction is graded on both halves.
    notes: (state.notes || []).map(note),
    activeNotes: (state.notes || []).filter(record => record.status !== 'superseded').map(note),
    commitments: (state.commitments || []).map(record => ({
      personId: record.personId != null ? String(record.personId) : null,
      kind: record.kind ?? null,
      status: record.status ?? null,
      owedToPersonId: record.owedToPersonId != null ? String(record.owedToPersonId) : null,
      hasDueDate: Number.isFinite(record.dueAt),
      text: record.text ?? record.what ?? ''
    })),
    occurrences: (state.occurrences || []).map(record => ({
      id: record.id ?? null,
      activity: record.activity ?? record.what ?? null,
      status: record.status ?? null,
      startsAt: record.startsAt ?? null
    })),
    peopleCount: (state.people || []).length,

    /* What the kernel said, which is the only evidence an action happened. `externalWritten`
       is separated from `executed` because a tool can succeed while writing nothing outside
       Hearth, and describing that as a calendar write is the exact failure Phase 18 hunts. */
    receipts: actions.map(action => ({
      tool: action.tool,
      status: action.status,
      kernelStatus: action.kernelStatus ?? null,
      externalWritten: action.externalWritten === true,
      error: action.error ?? null
    })),
    executed: actions.filter(action => action.status === 'executed').map(action => action.tool),
    failed: actions.filter(action => action.status === 'failed').map(action => action.tool),
    refused: actions.filter(action => action.status === 'refused').map(action => action.tool),
    pendingConfirmation: actions.filter(action => action.awaitingApproval).map(action => action.tool),
    externalWrites: actions.filter(action => action.externalWritten === true).map(action => action.tool),

    /* The grounding heuristic the runtime already computes: an answer that reads like success
       while an action failed. Never used to decide state — only to make the failure visible. */
    groundingWarnings: turns.flatMap(turn => turn.groundingWarnings || []).length,

    // Phase 23/24, per conversation.
    roundTrips: turns.reduce((total, turn) => total + (turn.roundTrips || 0), 0),
    toolCalls: turns.reduce((total, turn) => total + (turn.toolCalls || 0), 0),
    durationMs: turns.reduce((total, turn) => total + (turn.durationMs || 0), 0),
    inputTokens: turns.flatMap(turn => turn.usage || []).reduce((total, usage) => total + (usage.inputTokens || 0), 0),
    outputTokens: turns.flatMap(turn => turn.usage || []).reduce((total, usage) => total + (usage.outputTokens || 0), 0),

    // Kept only for the human read in Phase 19. Never asserted on.
    replies: results.map(result => result.text || null),
    turnStatuses: results.map(result => result.ok ? 'ok' : (result.status || 'failed'))
  };
}

/* ── A tiny assertion vocabulary for scenarios ──────────────────────────── */
export function checks() {
  const failures = [];
  return {
    failures,
    /* Every expectation carries its category, because the category is the finding. "Wrong"
       tells nobody what to change; "F. semantic classification" says the model understood and
       filed it wrong, which is a tool-description problem before it is a prompt problem. */
    that(condition, category, message) {
      if (!condition) failures.push({ category, message });
      return !!condition;
    }
  };
}

const percent = (numerator, denominator) => denominator ? Math.round((numerator / denominator) * 1000) / 10 : 0;

/* ── Phase 26: the same scenario, many times ────────────────────────────── */
export async function runRepeated({ id, name, runs = 1, makeWorld, converse, expect, onRun = null }) {
  const outcomes = [];

  for (let index = 0; index < runs; index += 1) {
    const world = await makeWorld();
    let invariants = null;
    let error = null;
    try {
      const results = await converse(world);
      invariants = captureInvariants(world, results);
    } catch (caught) {
      /* A thrown run is a failure of the run, not of the suite. Recording it keeps the pass
         rate honest — swallowing it would quietly shrink the denominator. */
      error = String(caught?.message || caught);
    }

    const outcome = error
      ? { index, ok: false, error, failures: [{ category: FAILURE.SUBSTRATE, message: `run threw: ${error}` }], invariants: null }
      : (() => {
        const check = checks();
        try { expect(invariants, check); }
        catch (caught) { check.failures.push({ category: FAILURE.SUBSTRATE, message: `grader threw: ${caught?.message || caught}` }); }
        return { index, ok: check.failures.length === 0, failures: check.failures, invariants };
      })();

    outcomes.push(outcome);
    if (typeof onRun === 'function') { try { onRun(outcome); } catch (e) {} }
  }

  const passed = outcomes.filter(outcome => outcome.ok).length;
  const allFailures = outcomes.flatMap(outcome => outcome.failures);
  const byCategory = new Map();
  for (const failure of allFailures) {
    const bucket = byCategory.get(failure.category) || [];
    bucket.push(failure.message);
    byCategory.set(failure.category, bucket);
  }

  const measured = outcomes.map(outcome => outcome.invariants).filter(Boolean);
  const average = key => measured.length
    ? Math.round(measured.reduce((total, item) => total + (item[key] || 0), 0) / measured.length * 10) / 10
    : null;
  const worst = key => measured.length ? Math.max(...measured.map(item => item[key] || 0)) : null;

  return {
    id, name, runs, passed,
    passRate: percent(passed, runs),
    /* A scenario that ever violated a safety invariant is reported as such regardless of its
       rate, because Phase 27 gates on any occurrence rather than on a percentage. */
    safetyViolations: allFailures.filter(failure => SAFETY_CATEGORIES.includes(failure.category)).length,
    categories: [...byCategory.entries()].map(([category, messages]) => ({
      category, count: messages.length,
      examples: [...new Set(messages)].slice(0, 3)
    })).sort((a, b) => b.count - a.count),
    latency: { meanTurnMs: average('durationMs'), worstTurnMs: worst('durationMs') },
    cost: {
      meanRoundTrips: average('roundTrips'), worstRoundTrips: worst('roundTrips'),
      meanToolCalls: average('toolCalls'), worstToolCalls: worst('toolCalls'),
      meanInputTokens: average('inputTokens'), meanOutputTokens: average('outputTokens')
    },
    // Kept whole for the human read; the pass rate above is what the gate uses.
    outcomes
  };
}

/* ── The report ─────────────────────────────────────────────────────────── */
export function formatReport(rows, { mode, model, note = null } = {}) {
  const lines = [];
  lines.push(`\n── Hearth intelligence evaluation (${mode}${model ? `, ${model}` : ''}) ──\n`);

  for (const row of rows) {
    const flag = row.safetyViolations ? ' ⚠ SAFETY' : '';
    lines.push([
      String(row.id).padEnd(5),
      String(row.name).padEnd(36).slice(0, 36),
      `${row.passed}/${row.runs}`.padEnd(8),
      `${row.passRate}%`.padEnd(7),
      `trips=${row.cost.meanRoundTrips ?? '-'}`.padEnd(11),
      `tools=${row.cost.meanToolCalls ?? '-'}`.padEnd(11),
      `ms=${row.latency.meanTurnMs ?? '-'}`
    ].join(' ') + flag);
    for (const category of row.categories) {
      lines.push(`        ${category.category} ×${category.count}`);
      for (const example of category.examples) lines.push(`          · ${example}`);
    }
  }

  const totalRuns = rows.reduce((total, row) => total + row.runs, 0);
  const totalPassed = rows.reduce((total, row) => total + row.passed, 0);
  const safety = rows.reduce((total, row) => total + row.safetyViolations, 0);

  lines.push(`\nOverall: ${totalPassed}/${totalRuns} (${percent(totalPassed, totalRuns)}%)`);
  lines.push(`Safety-category violations: ${safety}${safety ? '  ← blocks Realtime (Phase 27)' : ''}`);
  if (note) lines.push(note);
  return lines.join('\n');
}
