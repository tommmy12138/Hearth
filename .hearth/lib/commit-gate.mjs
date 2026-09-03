/* The last thing that stands between a red suite and the remote.

   Autopilot's design has always been "the auditor is separate from the implementer, and
   Autopilot commits on the verdict". On 2026-09-03 that sentence turned out to contain the
   whole bug: the verdict *was* the gate, so an auditor that got the evidence wrong could put
   a failing suite on a branch, and did.

   The correction is not a better auditor. It is that an auditor's verdict is no longer
   sufficient for anything. A commit now requires a fresh, green, structured verification of
   the exact tree being committed, and the audit is one more precondition beside it rather
   than the thing that overrules it. An auditor can still stop a commit; it can no longer
   cause one.

   Every reason is collected rather than returned at the first failure, because an operator
   fixing one blocked commit should not discover the next by trying again. */

import { createHash } from 'node:crypto';
import * as git from './git.mjs';
import { GATE_PASS, isGreen, failingGates } from './verification.mjs';

/* What the tree being committed actually is. HEAD alone is not enough — the whole point is
   uncommitted work — so this folds in the porcelain status and the working diff. Any edit
   after a verification changes this, which is exactly how a stale green run is caught. */
export async function workingStateFingerprint(gitCmd) {
  const head = await git.headCommit(gitCmd).catch(() => 'unknown');
  const status = await gitCmd(['status', '--porcelain']).then((r) => r.stdout, () => '');
  const diff = await git.workingDiff(gitCmd).catch(() => '');
  return createHash('sha256').update(`${head}\n${status}\n${diff}`).digest('hex');
}

/* Deterministic, synchronous, and total. Given what is known, may a commit be created?

   `audit` is optional so the recovery path — which has no implementation report — can use the
   same gate. When it is present it must be a PASS at or above the configured confidence. */
export function evaluateCommitGate({
  verification = null,
  currentFingerprint = null,
  audit = null,
  minPassConfidence = 0.7,
  requireAudit = true
} = {}) {
  const reasons = [];

  if (!verification) {
    reasons.push('no verification has been run for this phase');
  } else {
    if (!Array.isArray(verification.required_gates) || verification.required_gates.length === 0) {
      reasons.push('the verification result names no required gates, so nothing was actually proved');
    }
    if (!isGreen(verification)) {
      const failing = failingGates(verification);
      const named = failing.length
        ? failing.map((gate) => `\`${gate.name}\` (${gate.failure_type ?? 'unknown'}${gate.environmental ? ', environmental' : ''})`).join(', ')
        : `overall ${verification.overall}`;
      reasons.push(`verification is not green: ${named}`);
    }

    /* Staleness. A verification that describes a different tree than the one about to be
       committed is not evidence about this commit, however green it was. */
    if (!verification.tree_fingerprint) {
      reasons.push('the verification result does not record which working tree it verified');
    } else if (currentFingerprint && verification.tree_fingerprint !== currentFingerprint) {
      reasons.push('the working tree changed after the last verification, so that result is stale — verify again');
    }
    if (!currentFingerprint) {
      reasons.push('the current working tree could not be fingerprinted, so staleness cannot be ruled out');
    }
  }

  if (requireAudit) {
    if (!audit) {
      reasons.push('no audit verdict is available');
    } else if (audit.verdict !== 'PASS') {
      reasons.push(`the audit verdict is ${audit.verdict}, not PASS`);
    } else if (!(Number(audit.confidence) >= minPassConfidence)) {
      reasons.push(`the audit passed with confidence ${audit.confidence}, below the configured minimum of ${minPassConfidence}`);
    }
    const blocking = (audit?.issues ?? []).filter((issue) => issue && issue.severity === 'blocking');
    if (blocking.length) {
      reasons.push(`${blocking.length} blocking audit issue(s) remain unresolved`);
    }
  }

  return { allowed: reasons.length === 0, reasons };
}

/* Push inherits every commit precondition and adds nothing that could relax them: it is only
   ever reached with a commit that the gate above already allowed. */
export function evaluatePushGate({ commitAllowed, committed }) {
  const reasons = [];
  if (!commitAllowed) reasons.push('the commit gate did not allow this commit');
  if (!committed) reasons.push('nothing was committed, so there is nothing to push');
  return { allowed: reasons.length === 0, reasons };
}

export { GATE_PASS };
