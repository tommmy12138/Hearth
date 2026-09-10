# Phase 14 — Core loop dogfooding record

Eight realistic situations, driven through the running app in Chrome and followed all the way
across the loop rather than examined screen by screen:

```
life input → understanding → memory/context → person & time → resurfacing → action → outcome understood
```

**What this document is for.** It separates two sentences that look identical from the outside:

> *Hearth is broken.*  ≠  *Hearth does not support this yet.*

Each scenario is classified **correct**, **repaired defect**, or **deferred capability**. A
repaired defect names its underlying cause. A deferred capability is a thing Hearth was never
built to do, recorded so nobody mistakes it for a regression.

## How the scenarios were run

Every write entered through the typed tool boundary in `js/integrations/hearth-agent-bridge.js`,
addressed exactly as the realtime and typed transports address it — one session id, the live
context revision, no privileged path. That is the layer a spoken sentence actually reaches, and
under Hearth's doctrine it is the layer that holds what is true; a language model chooses which
of those tools to call and never becomes the record itself.

No Hearth store was stubbed. Surfaces were read as rendered text and screenshots from the real
DOM, and every scenario was re-run after its repair.

**Not exercised:** the model itself. No intelligence endpoint is configured in this build, so
`HearthIntelligence.send` is unavailable and no scenario tests the model's *choice* of tool.
Everything below is the deterministic layer beneath that choice. Tool selection is covered
separately by `tests/intelligence-evals.mjs` against scripted providers.

## Scenario results

| # | Scenario | Result |
|---|---|---|
| 1 | Promise to a person | **Repaired defect** — the promise closed only from one of its two paths |
| 2 | Direct relationship plan | Correct |
| 3 | External email-derived plan | Correct |
| 4 | Meaningful memory | Correct |
| 5 | Vague intention | **Repaired defect** — an undated intention was given a date and then called late |
| 6 | Completion / closing the loop | **Repaired defect** — same cause as 1 |
| 7 | One person, many record types | **Repaired defect** — an evening that went by read as "Coming up" |
| 8 | Persistence and revisit | Correct |

---

### Scenario 1 — Promise to a person
> "I told Mom I'd call her Sunday."

**Observed.** Mom resolved to nobody on an empty Hearth and was not invented — `resolve_person`
returned `no_match` and `search_identities` said plainly that Hearth cannot see the user's
contacts rather than claiming she is not in them. Held as one person, the promise as one
commitment owed to her, due Sunday. Tending stayed quiet for a promise three days out and said
so warmly ("Nothing needs you right now… Hearth is still holding everything you told it"),
raising it only inside the 12-hour lead. The person page carried it under Intentions with its
date. All correct.

The failure was at the end of the arc — see Scenario 6, which is the same defect.

**Classification.** Repaired defect (jointly with 6).

---

### Scenario 2 — Direct relationship plan
> "Carly and I are getting dinner Wednesday at 6."

**Observed.** One person, one occurrence, no `PLANS` row manufactured so a read could see it.
The same evening appeared as "THIS WEEK · Dinner with Carly" in Tending, on its own day in Plan
with the honest note "Kept by Hearth only", and in Carly's context with the canonical
`occurrenceId` and a null plan id — the correct shape for a plan nothing in Tending owns.
Survived reload unchanged.

Future → past was verified through Scenario 7, where the transition was wrong; the repair is
recorded there.

**Classification.** Correct.

---

### Scenario 3 — External email-derived plan
> "Lunch Thursday at noon works for me."

**Observed.** Two fixture messages: one from an address Hearth holds for Nadia, one from an
unknown sender.

- Before confirmation: **0 occurrences, 0 `PLANS` rows.** Nothing existed.
- The known sender resolved by address. The unknown sender resolved to nobody and its proposal
  was refused as `ambiguous_interpretation` rather than guessed at.
- Acceptance wrote exactly one occurrence and no `PLANS` row.
- It appeared in Plan, in `get_scheduled_occurrences`, and in Nadia's context — once, with a
  null plan id.
- Shared history contained it once, not twice.
- After reload: still one occurrence, still zero plan rows, still hers, and the accepted
  proposal did not return to the pending list.

Phase 13's behaviour is intact.

**Classification.** Correct.

---

### Scenario 4 — Meaningful memory
> "Had an amazing conversation with Dad tonight about his childhood."

**Observed.** Kept as a memory and an interaction. It did **not** become a commitment or an
occurrence — open commitments stayed 0 and scheduled occurrences stayed 0. Dad was associated
correctly. Tales showed it as "The last thing you kept" and on Dad's shelf; the person page
showed it under "Latest page" and in the book.

On the repeated presentation deferred from Phase 12, see *Deferred* below — re-examined against
a several-memory state and left unrepaired for a stated reason.

**Classification.** Correct.

---

### Scenario 5 — Vague intention
> "I should catch up with Jake sometime."

**Observed — the part that was right.** The domain already distinguishes intention from
commitment from occurrence, and holds the line well. `kind: 'intention'` with no due date and no
`owedToPersonId`. It never became a calendar event. `get_open_commitments({overdue: true})`
correctly returned nothing. Tending said *"You wanted to catch up with him. Nothing is owed.
This is only here because you said it mattered."* — no manufactured obligation to somebody who
was never told.

**Observed — the defect.** The row was labelled **"YOU MEANT TO · TODAY"**, and by the next
morning the same record was **overdue**, at the highest band bonus there is. The user never gave
a date; Hearth invented one and then held them to it.

**Expected.** An undated intention is held, may be raised, and is never late.

**Underlying cause.** Both attention projections — `js/domain/attention.js` and Tending's own
row in `js/app.js` — fell back from `dueAt` to `made` (when the record was written down) and
handed that to the band and the label. The fallback is legitimate for ripeness and ordering; it
is not a deadline. The commitment store, the canonical source, disagreed the whole time.

**Repair.** Ripeness and ordering keep the fallback. The band and the printed label read the
real `dueAt`, so an undated intention is `BAND.OPEN` (priority +0) for as long as it lives.

**Classification.** Repaired defect.

---

### Scenario 6 — Completion / closing the loop
> Open: "Call Mom Sunday." Later: "I called Mom."

**Observed.** Two paths exist and only one worked.

| Path | Interaction recorded | Commitment | Tending |
|---|---|---|---|
| `complete_commitment` | yes | closed | quiet ✅ |
| `record_interaction(completes_commitment_id)` | yes | **still open** | **still asking** ❌ |

The second path is the one a sentence like "I called Mom" most naturally reaches — the user is
reporting the call, not filing a completion. The occurrence was stamped
`sourceId: commitment:<id>` — *this call was the doing of that promise* — and the commitment
store went on holding the promise open. Two stores, one question, opposite answers, and Tending
kept asking the user to do the thing they had just said they did.

**Expected.** Saying the call happened is saying the promise was kept.

**Underlying cause.** `completesCommitmentId` was used only for de-duplication. It was never
acted on, and `intentionsPort` — the coordinator's window onto the commitment store — did not
expose `complete` at all.

**Repair.** `settleCommitment` in `js/agent/life-context-mutation.js`, at the point where the
claim has already been validated against the people the contact was with. Nothing extra is
written: the occurrence already carries the identity `findCompletionOccurrence` looks for, so
one call stays one record from either direction, verified in both orders. `already_resolved` is
silence, not a failure.

**Classification.** Repaired defect. The loop `promise → resurfacing → action → outcome
understood` is now complete from both directions.

---

### Scenario 7 — One person, many record types

State for Dad: an upcoming lunch, a dinner five days past, two memories, two interactions, a
life-context fact, one open promise, one kept promise.

**Observed — the defect.** The dinner from five days ago was returned by `get_person_context`
as a **standing plan**, listed *first* because the list is soonest-first — and the person page
printed **"Coming up"** beside it, under a heading reading *Shared history*.

**Expected.** An evening that has gone by is behind the user.

**Underlying cause.** Nothing closes an ordinary plan when its evening passes, so the occurrence
keeps `lifecycleStatus: 'draft'` and a null `occurredAt` forever. Both the retrieval and the
person page tested exactly that pair. `composePersonHistory` already computes the tense
correctly and its own comment names this case — the two callers were re-deriving it and getting
it wrong.

**Repair.** Both read `entry.tense`. The person page gained a fourth status word, **"Went by"**,
because the other three would each state something false — "Coming up" is untrue, and
"Happened" is a claim Hearth was never given.

**After.** Person context returns only the lunch; Shared history keeps the dinner, marked
"Went by"; Interactions and Intentions are unchanged and correctly placed. The page reads as one
coherent account.

**Classification.** Repaired defect.

---

### Scenario 8 — Persistence and revisit

**Observed.** The full five-person world from Scenarios 1–5 — a promise, a vague intention, two
direct plans, an email-derived plan, three memories, two interactions, a fact, and a kept
promise — was persisted and reloaded, then compared field by field: open commitments, scheduled
occurrences, the roster, and per-person plans, interactions, memories, intentions and notes.

**Identical across reload.** No lost identity links, no duplicated records, no stale Tending
state, no ordering change that altered meaning. Zero console errors.

**Classification.** Correct.

---

## Deferred — capability and presentation questions, not bugs

**A completed plan under both Interactions and Shared history** *(deferred from Phase 13, now
measured)*. Reproduced, and narrower than recorded: it requires an Occurrence carrying **both** a
`startDate` and an `occurredAt`, and **no product path exercised in dogfooding produces one.**
Completing a plan through `HearthPlanLifecycle.happened` leaves `occurredAt` null;
`record_interaction` and commitment completion write no `startDate`; external acceptance writes
no `occurredAt`. Only a record constructed directly against the store renders twice. Left
deferred with the exact condition written down, so it is recognisable if a future path begins
producing it. Repairing it means narrowing `interactions()` — which answers "when did we last
connect" — and that is a product decision, not a defect.

**One memory shown twice on a screen** *(deferred from Phase 12, re-examined)*. Checked against
a realistic several-memory state rather than the single-memory case that made it look worse than
it is. Both framings are honestly scoped differently, and the counts beside them are explicit and
correct ("2 saved moments"), so no user can conclude two things were kept. It creates no
ambiguity and no false meaning — the stated bar for repairing duplication — so it is not
repaired.

**Recognising that a promise was kept without being told which one.** Every repair above rests
on the model naming the commitment. Hearth cannot infer from "I called Mom" *which* open promise
that closed when several could match. Refusing to guess is correct — a wrongly closed promise is
not recoverable, because the user never learns it is gone. Genuinely absent capability.

**Nothing asks whether a plan happened once its evening passes.** "Went by" is honest, but it
stays "Went by" indefinitely. Tending has a reflection prompt for plans it holds; an occurrence
nothing in Tending owns — an email-derived evening, an agent-made plan — has no path to being
closed at all. Named as the recommended next problem; deliberately not built here.

**Contacts.** `search_identities` returned `unavailable` throughout: no contacts access in this
environment. Person resolution was exercised only against people Hearth already holds. Its
conservatism is unchanged and correct, but the promote-from-contacts rung was not dogfooded.

## Verification

Full suite **1297 pass / 0 fail / 24 skipped** (baseline 1285; +12 regression tests).
Browser navigation **42/42**. Browser smoke **185/185**. Browser core loop **20/20** (new).
Zero console errors. No horizontal overflow at 390px or 320px.

One existing assertion changed: `tests/hearth-agent-bridge.mjs` asserted that a reported call
left its promise open so a second tool call could close it. That encoded the Scenario 6 defect.
Its one-record invariant is unchanged and still asserted; only who closes the loop was
corrected. One fixture was re-anchored: `tests/intelligence-evals.mjs` seeded a dinner on a
hard-coded 2026-08-22, which has since become a past date, so the eval's own premise — moving an
evening that has not happened — no longer held. It is now relative to the run.
