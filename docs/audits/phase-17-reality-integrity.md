# Phase 17 — Reality and history integrity record

Phase 16 made an answer outlast its calendar event. This phase was asked to make the life model
keep its historical record whenever an external source changes underneath it. This record covers
what was reproduced, what changed, and how it was exercised. The durable rules are in
`docs/DECISIONS.md` › *Phase 17*.

## The failures, reproduced first

Driven against the unmodified `0237f18` build in Chrome, through the app's own calendar observer,
over the real stores, with a stand-in calendar plugin that lists its calendars and can lose one the
way EventKit does — by leaving its events out of every read, not by failing one.

| | Before | After |
|---|---|---|
| **A plan card ahead, its event deleted in Apple Calendar** | the occurrence was removed, but the plan row stayed open: the card was still on Tending, its reminder still queued, and `get_person_context` still returned it as a confirmed upcoming plan — beside a toast saying Hearth had let it go | the plan is released in the same moment; card, reminder and every read that looks ahead let it go, and the toast is true |
| **A plan card ahead, its event moved** | the occurrence moved; the card and its reminder kept the old time until something else saved a plan | the same plan, the same record, the new time on its card and in its reminder |
| **The calendar leaves the device, then returns** | a clean sweep read as deletion: the unanswered supper was removed, the answered dinner unlinked, "a plan was deleted in Apple Calendar" was said, and on return the events were intact and the plan gone | nothing removed, unlinked, rewritten or said; on return each plan is linked to the same event again, nothing created twice |
| **Reconciling again after a deletion** | the second pass built the released plan a fresh, cancelled occurrence — "never rebuilt" broken, and a write on a pass that should have written nothing | nothing written, at any pass after |

The last row was not in the reproduction script. It was exposed by the new idempotency stories the
first time they ran.

Four things were checked and found already sound, so nothing was changed for them:
`lastInteraction`, interaction history, shared history and people-query are derived from
occurrences on every read and stored nowhere a reconciliation could leave stale; an answered plan's
deletion or move was already unlinked rather than followed (Phase 16); an unanswered plan's move was
already projected onto its plan row *when reconciliation ran*; and the plan-card release
(`calendar_deleted`) already kept the plan in the person's history.

## What changed, in one line each

- **`verifyExists` needs the calendar to be there.** Where the link knows which calendar held the
  event, a clean sweep proves a deletion only while that calendar is listed; otherwise it returns
  `calendarUnavailable`, and an unreadable calendar list is its own failure. Neither is evidence.
- **Every successful read records the event's calendar** on the link, so a link from an older build
  learns it and an event moved to another calendar is followed.
- **The plan row follows the calendar at once.** `installPlanReconciliation` also runs on
  `calendar:occurrence-updated` (from the calendar) and `calendar:external-deleted`.
- **A plan released with its event is never rebuilt.** `ensureOccurrence` recognises the release by
  what `releaseDeleted` writes.
- **Plan draws a kept plan whose event did not come back.** A linked occurrence is left to the
  calendar's read only when its event is actually in that read, so a plan kept through an outage is
  still on Plan's day.

No store, key or record field was added.

## How it was exercised

**Domain stories** — eight in `tests/outcome-integrity.mjs`, over the stand-in calendar Phase 16's
file already used, made faithful: events keep their calendar, calendars can be listed, lost and
regained, and a listing can fail. The fixture change alone moves every pre-existing deletion story
in that file through the new check, and all of them still pass.

| Story | Proves |
|---|---|
| a calendar that leaves the device is an outage, not a deletion | unanswered ahead, unanswered gone by, happened, didn't happen and a plan card, all in one calendar: nothing deleted, detached, changed or announced; records byte-identical; `lastInteraction` unchanged |
| when the calendar comes back, each plan finds its own event again | same event, same calendar, in step; no event or plan made twice; the next pass writes nothing |
| a calendar list that cannot be read is not evidence either | kept while unreadable; a deletion from a calendar that is there is still a deletion |
| a link from an older build learns its calendar | learned on first read, followed to another calendar, outage and deletion told apart there |
| a plan deleted before its evening | leaves `scheduled()`, attention and Tending; no contact invented; `lastInteraction` and people-query unchanged; history keeps the card once as "Let rest"; nothing released or rebuilt twice |
| a plan moved before its evening | same occurrence and plan row at the new time in the store, the card, ahead, attention and history; no write back to the calendar; the second read moves nothing |
| the same calendar, read again and again | deleted, moved, happened-and-deleted, didn't-happen-and-moved and unavailable plans in one world; three further passes leave records, plans, links, events and `lastInteraction` identical |
| the running app brings a plan into step | the two subscriptions exist, and are exactly the coordinator's two announcements |

**Browser** — scenario 7 in `tests/browser-core-loop.mjs`: two Tending plans and a dinner that
happened, committed to the stand-in calendar; the picnic's event deleted, the supper's moved, the
calendar taken away and brought back, each through the app's observer refresh; Tending, the reminder
queue, `get_scheduled_occurrences`, `get_person_context`, `get_recent_interactions`, Plan's day, the
person's shared history, and a reload.

**Against the old build.** Run against `git archive 0237f18` with only the new test files copied in:
7 of the 8 domain stories fail, and so do 8 of the first 11 browser checks. The domain story that
passes there is the move before an evening — the bridge already projected a moved time whenever
reconciliation ran, so what was broken was only that the running app did not run it; the wiring
story and the browser checks are what fail for that. The three browser checks that pass there are
the two setup preconditions and "the dinner that happened is still the last time they saw each
other", which Phase 16 already held. The three Plan checks were added after that run, once keeping a
plan through an outage showed that Plan hid it; run with every change here except the Plan one, the
one check that fails is "While the calendar is away, Plan still draws the supper".

**Not exercised:** a real EventKit calendar, a real account signing out, and a real device. The
plugin surface is faked; the rules under test are Hearth's.

## Existing assertions changed

One, in `tests/navigation-shell.mjs`: it pinned `hearthOwnedInRange(fromMs, toMs, externalReadOk)`
and the rule "hide every linked occurrence when the read succeeded". It now pins the stricter rule —
hide only an occurrence whose event came back from the read — and the call that passes the read.

## Verification

On the finished tree, 2026-09-14:

- **Full node suite: 1400 tests — 1376 pass, 0 fail, 24 skipped** (the live-model evaluations,
  which skip without a credential). Baseline at `0237f18`: 1392 / 1368 / 0 / 24. The eight new tests
  are the eight stories above.
- **Browser navigation 42/42, browser smoke 185/185, browser core loop 89/89** (was 75/75), each run
  on its own against real Chrome over CDP after the full suite, and each also passing inside it.
  Zero console errors in all three. Smoke's reply arcs — an edited draft refused until approved,
  one approval sending exactly one reply, a discarded reply sending nothing, a provider failure
  recording nothing and staying retryable — and navigation's Tending routes all pass unchanged.
- **Roadmap lint: 0 errors, 0 warnings** across 7 phases.

No independent specialist review was run on this change.

## Deferred

- **A Hearth edit whose push failed is not remembered as unsynced.** Reproduced: a plan moved in Hearth
  while its calendar is away is saved in Hearth, the push fails, and when the calendar returns the
  next pull puts the calendar's older time back. A failed write replaces `locallyModified` with its
  failure status, and a pull adopts the calendar's schedule whenever the two differ without a
  conflict. Pre-existing, and about a plan still ahead rather than about history. Fixing it is a
  decision about retrying or surfacing an already-confirmed external write.
- **A calendar deleted on purpose** reads as an outage; its plans stay in Hearth, still drawn on
  Tending and Plan, until let go by tap or their day passes.
- **Identifiers that change across a full re-sync.** EventKit can give a calendar or an event a new
  identifier when an account is removed and added back. Hearth then keeps the plan but its link
  cannot find the event again. Not reproducible without a device.
