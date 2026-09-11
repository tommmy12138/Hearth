# Phase 16 — Outcome integrity record

Phase 15 closed the loop and left one seam open: the answer and the calendar event were still
one thing. This record covers what was reproduced, what changed, and how it was exercised. The
durable rules are in `docs/DECISIONS.md` › *Phase 16*.

## The two failures, reproduced first

Both were driven against the unmodified `90adccb` build, over the real stores, sync coordinator
and command layer, with a stand-in calendar plugin.

| | Before | After |
|---|---|---|
| **Happened, event deleted** | `pullOccurrence` swept the year, confirmed the event gone, and removed the occurrence. `lastInteraction` went from the dinner to `null`; her page lost the row; a plan-backed one was released as `calendar_deleted` | the link is unlinked, the record is byte-for-byte unchanged, `lastInteraction` is still the dinner |
| **Didn't happen, event moved** | `pullOccurrence` wrote the new start onto the occurrence: next week's date, still `outcome: 'did_not_happen'`, still linked and syncing, reading "Didn't happen" on a future day | the link is unlinked, the day it was meant for stays, and it is not an upcoming plan |

The same two failures are now the first stories in `tests/outcome-integrity.mjs`; run against a
`git archive` of `90adccb`, 26 of that file's 31 tests fail, and the five that pass are the
behaviours Phase 16 deliberately preserves.

## What changed, in one line each

- **`isAnswered`** — happened or didn't. A plan let go is not answered, and its event still takes
  it, exactly as 2026-08-05 says.
- **The store refuses to move an answered plan** (`update` → `reason: 'answered'`), so every
  writer inherits the rule rather than remembering it.
- **The sync coordinator detaches** on an answered plan's external move, long move, or confirmed
  deletion, before conflict classification; `pullAll` reports `detached`, and nothing is said to
  the user because nothing in Hearth changed.
- **`cancelOccurrence` never cancels an answered plan**; only its event can be unlinked or deleted.
- **`occurredAt` is the plan's start on every path.** The plan card's `happenedAt` is now only the
  fallback for a plan that never had a time. The person page prints a date, not an hour, for an
  all-day evening.
- **`correctOutcome` / `correct_occurrence_outcome`** — the one write that moves between the two
  answers, reached from Change → the other answer on the person's shared history.
- **The outreach clock** moves to the evening rather than the tap, and records the move it made so
  a correction can take back that move and no other.

## How it was exercised

Thirty-one domain stories in `tests/outcome-integrity.mjs` and one new browser scenario in
`tests/browser-core-loop.mjs`, which drives the whole arc in Chrome against a stand-in Apple
Calendar installed before the app loads — so the sync runs through the app's own observer refresh
path — including: a dinner answered the morning after, its event deleted; a lunch answered
"didn't happen", its event dragged to next week; both answers corrected from her page in two
presses; a reload; and the answer controls measured at 320, 390 and 430px.

**Not exercised:** a real EventKit calendar, and a real device. The plugin surface is faked, the
rules under test are Hearth's.

## Review

An architecture review and an experience review ran independently over the finished change.
Neither found anything blocking. The architecture review confirmed the ownership split, that no
new store or field was added, that `correct_occurrence_outcome` is genuinely absent from the tool
surface, and that `lastTendedByOutcome` survives normalization, backup and the cross-store
rollback snapshot. Of what it raised, all six were repaired:

- **A link let go came back.** `plan.calendarWrite` outlives an unlink, so the next reconciliation
  re-adopted a detached event — the link oscillating at every launch, and the year-wide deletion
  sweep running again each time. The bridge now adopts a legacy calendar write only for a plan
  that has never had a link record. Latent before this phase (a user's own unlink had the same
  fault); Phase 16 would have made it routine.
- **The outreach clock could stop short.** An answer that found the clock already ahead moves
  nothing and so recorded nothing, and Tending asks newest-first — so correcting the newer evening
  walked back past an older one that still happened. The restore now floors at the newest evening
  the person still says happened, read from the records, and can only hold the clock up.
- **Three store routes bypassed the guard** — `markOccurred`, `cancel`, and a patch carrying an
  explicit `undefined` — each now refused.
- **`correctOutcome` had no `not_yet`**, so a record left in the future by the very defect this
  phase fixes could be corrected into contact next week.
- **`forget_moment` could withdraw an answered evening** accepted from an email, while the same
  evening answered "didn't happen" was kept. A dated record is now a plan however it was answered.
- **A title-only edit of an answered event could be refused as a move**, because the sheet always
  re-sent minute-precision times. It now sends a time only when the time changed.

The calendar permission copy, which promised that deleting an event lets go of the plan, now says
the exception; `docs/COPY.md` and `docs/STATUS.md` say it too.

The experience review found no guilt, blame or overclaiming, confirmed the 44pt targets and AA
contrast in both themes, and raised one accessibility defect that was repaired: opening Change
put focus on the button that writes, so two presses of Enter — or a repeated VoiceOver double tap
— changed the answer, and the question itself was never read aloud. Focus now lands on the
question, which is the group's label. Its copy suggestions were taken: the refusals name what is
still there and what to do instead, the receipts read "Now kept as time together" rather than
"Changed", and the calendar-sheet delete says the evening stays in shared history. Three polish
items were left: the answered row is ~15px taller than an unanswered one (the alternative
reintroduced an overlap), "Never mind" wraps to its own line at 320px, and at 200% text the
status chip squeezes a long plan name — the last is pre-existing and belongs to the row, not to
this change.

## Verification

Full suite **1392 tests: 1368 pass / 0 fail / 24 skipped** (baseline 1355 / 1331; +37 tests).
Browser navigation **42/42**, browser smoke **185/185**, browser core loop **75/75** (was 50/50).
Zero console errors in all three; no horizontal overflow at 430, 390 or 320px.

Four existing assertions changed, each because it pinned the moment of the tap as the time
something happened, or a path Phase 16 closed: two in `tests/life-intelligence-harness.mjs`, one
in `tests/occurrence-outcome.mjs` for `occurredAt`, and one there for the contradictory record
`cancel()` used to make — now built through `update`, with `cancel()`'s refusal asserted beside it.

**The environment.** With the whole suite running at once, the core-loop file failed twice on the
app not having finished assembling itself within the fixed sleep after a reload — a harness
assumption, not a Hearth failure; it passed standalone every time. The waits now poll for the
kernel and the calendar stack rather than assuming an interval, and the full suite passes.

## Deferred

- **Correcting a plan card's answer.** It wrote a factual memory to Tales; what becomes of that
  memory is its own decision (2026-08-25: a correction may never leave the user with less).
- **Correcting to "unknown"**, and any history of earlier answers.
- **Settling or correcting from conversation**, unchanged from Phase 15.
- **The plan card's outreach clock.** Tending's question now moves the clock to the evening; a
  plan card's "It happened" still moves it to the moment of the tap, through `tend()`. One user
  statement, two rules — raised by the architecture review, and left because changing the card's
  behaviour belongs with correcting the card's answer.
- **Shared history at 200% text.** The status chip squeezes a long plan name to a few characters.
  Pre-existing, on the row rather than on the new control, and it belongs to the row's layout.
