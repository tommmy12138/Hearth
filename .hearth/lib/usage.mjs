/* What the model actually cost, and the ceiling that stops the next call.

   This is deliberately not a billing system. It records what each provider reports about its
   own usage, keeps the reported and the unreported strictly apart, and refuses to launch
   another role once the *measured* spend reaches a configured ceiling.

   The distinction that matters:

   - **Measured** — the provider returned a number for this session. The Claude CLI does:
     `total_cost_usd`, computed from the token counts it also reports. On an API-billed
     account that is money. On a subscription account it is the list-price valuation of
     tokens that were consumed against a session allowance rather than a card. Either way the
     token counts underneath it are real, which is why it is the strongest truthful figure
     available — and why it is always shown with its basis attached.
   - **Unmeasured** — the provider reported nothing to price. Codex, driven through a
     subscription, is this. An unmeasured call is counted and named. It is never recorded as
     zero, because a ledger that quietly treats unknown as free is worse than no ledger.

   The guard is post-hoc by construction: it can refuse the next role, never interrupt the
   one running. A session that overruns its ceiling is therefore possible and is reported as
   such. This is a spend *ceiling*, not a spend *limit*, and saying otherwise would be the
   kind of false assurance the rest of Autopilot exists to avoid.

   It is a separate control from `max_attempts`. That budget bounds how many times a phase
   may be repaired; this one bounds what the operator is willing to spend proving it. */

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

export const LEDGER_VERSION = 1;

function emptyLedger() {
  return { version: LEDGER_VERSION, entries: [] };
}

export function loadLedger(path) {
  if (!existsSync(path)) return emptyLedger();
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) return emptyLedger();
    return { version: parsed.version ?? LEDGER_VERSION, entries: parsed.entries };
  } catch {
    /* An unreadable ledger is an empty one rather than a crash, but it is never a licence to
       spend: the totals it reports simply start from what can be read. */
    return emptyLedger();
  }
}

export function saveLedger(path, ledger) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  renameSync(temporary, path);
  return ledger;
}

/* Reported and unreported are summed separately and never mixed. */
export function totals(ledger) {
  let measuredUsd = 0;
  let measuredCalls = 0;
  let unmeasuredCalls = 0;
  for (const entry of ledger.entries) {
    if (entry?.measured === true && typeof entry.cost_usd === 'number' && Number.isFinite(entry.cost_usd)) {
      measuredUsd += entry.cost_usd;
      measuredCalls += 1;
    } else {
      unmeasuredCalls += 1;
    }
  }
  return {
    measuredUsd: Math.round(measuredUsd * 1e6) / 1e6,
    measuredCalls,
    unmeasuredCalls,
    calls: ledger.entries.length
  };
}

/* Normalizes whatever the provider said into one shape. A provider that exposes no usage
   reporting at all is unmeasured rather than free. */
export function usageEntry({ role, label, provider, durationMs, reported }) {
  const usage = reported ?? {};
  const costUsd = typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd) ? usage.costUsd : null;
  return {
    at: new Date().toISOString(),
    role,
    label: label ?? role,
    provider,
    measured: costUsd !== null,
    cost_usd: costUsd,
    cost_basis: costUsd === null ? null : (usage.costBasis ?? 'reported by the provider without a stated basis'),
    tokens: usage.tokens ?? null,
    duration_ms: durationMs ?? null
  };
}

export function record(path, entry) {
  const ledger = loadLedger(path);
  ledger.entries.push(entry);
  saveLedger(path, ledger);
  return ledger;
}

/* Answers one question: may another role be launched? Only measured spend can refuse,
   because only measured spend is known. */
export function checkBudget(ledger, { ceilingUsd, enforce }) {
  const summary = totals(ledger);
  if (!enforce || typeof ceilingUsd !== 'number' || !Number.isFinite(ceilingUsd) || ceilingUsd <= 0) {
    return { ok: true, reason: null, ...summary, ceilingUsd: ceilingUsd ?? null, enforced: false };
  }
  if (summary.measuredUsd >= ceilingUsd) {
    return {
      ok: false,
      reason: `the measured model spend recorded for this repository is $${summary.measuredUsd.toFixed(2)}, `
        + `which has reached the configured testing ceiling of $${ceilingUsd.toFixed(2)}. `
        + `${summary.unmeasuredCalls} further call(s) are on record whose cost the provider does not report and which are not counted. `
        + 'Raise budget.testing_usd, set budget.enforce to false, or clear the ledger, and run again.',
      ...summary,
      ceilingUsd,
      enforced: true
    };
  }
  return { ok: true, reason: null, ...summary, ceilingUsd, enforced: true };
}

/* One line an operator can read without opening the file. */
export function describeSpend(ledger, { ceilingUsd, enforce } = {}) {
  const summary = totals(ledger);
  if (summary.calls === 0) return 'no model calls recorded';
  const measured = `$${summary.measuredUsd.toFixed(2)} measured across ${summary.measuredCalls} call(s)`;
  const unmeasured = summary.unmeasuredCalls > 0
    ? `; ${summary.unmeasuredCalls} call(s) the provider does not price`
    : '';
  const ceiling = enforce && typeof ceilingUsd === 'number' && ceilingUsd > 0
    ? ` — ceiling $${ceilingUsd.toFixed(2)}`
    : ' — no ceiling enforced';
  return `${measured}${unmeasured}${ceiling}`;
}
