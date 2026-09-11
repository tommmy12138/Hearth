# Phase 15 — Plan outcome closure record

Phase 14 left the core loop one step short of its own diagram:

```
plan → time passes → outcome understood → relationship / history updated
```

An evening whose date had passed read "Went by" — honest, because nobody had said — and stayed
that way for as long as Hearth held it, unless a Tending plan card happened to own it. This
record covers the step that was added and the eight situations it was exercised against. The
durable decisions are in `docs/DECISIONS.md` › *Phase 15*.

## How it was exercised

Every scenario ran twice: once over the real domain modules in `tests/occurrence-outcome.mjs`,
with the clock as the instrument, and once in the running app in Chrome through
`tests/browser-core-loop.mjs` — plans made through the typed tool boundary a sentence reaches, an
email read by the real ingestion runtime, and every answer given by tapping the row Tending
actually drew. No Hearth store was stubbed.

**Not exercised:** the model. No intelligence endpoint is configured in this build, so nothing
here tests whether a model would choose to ask, or what it would say. That is also why settling
an evening from conversation is deferred rather than attempted — see Scenario 6.

## What existed before

| State | How the Occurrence held it | Asked about? |
|---|---|---|
| Ahead | `startDate` in the future | — |
| Went by | `occurredAt: null`, not completed or cancelled, date passed | only if a Tending card owned it |
| Happened | `occurredAt` set, `completed` | — |
| Didn't happen | `cancelled` — indistinguishable from a plan let go | — |
| Let go | `cancelled` | — |

A Tending card's answer reached the occurrence only at the next launch, because the card's
verified write raised no `state:plans`. Attention's `occurrence` source looked only from the start
of today, so an evening that ended yesterday simply stopped appearing, and one that ended at two
went on reading "Happening today" until midnight.

## Scenario results

| # | Scenario | Result |
|---|---|---|
| 1 | Event has not happened yet | Correct — not asked, and cannot be answered early (`not_yet`) |
| 2 | Time passes, outcome unknown | Correct — unknown, not happened; asked once; nothing written |
| 3 | Confirm happened | Correct — becomes contact at the hour it was held, once |
| 4 | Confirm didn't happen | Correct — no contact; reads "Didn't happen", not "Let rest" |
| 5 | Email-derived occurrence | Correct — same question, same write, no `PLANS` row |
| 6 | Existing explicit completion evidence | **No authoritative link exists** — left unresolved, by design |
| 7 | Two ambiguous events | Correct — two questions, each settled only by its own id |
| 8 | Persistence and lifecycle | Correct — all four states come back as themselves |

### 1 — Carly, dinner tomorrow at six
Plan showed it on its day and Tending listed it under "Tomorrow". No question. Both answers were
refused with `not_yet` and wrote nothing: before its time, letting a plan go is a cancellation,
which is a different question with its own path.

### 2 — Carly, dinner two days ago; lunch yesterday
Neither became contact: `get_person_context` returned no recent interaction and no standing plan
for either, and her page read "Went by" beside both. Tending asked about each once, as
"Went by · Tue, Sep 8 — Dinner with Carly — did it happen?". Becoming unknown wrote nothing; the
store was byte-identical before and after.

### 3 — "It happened", on the lunch
The row went, and only that row — the dinner stayed asked. The occurrence became `completed` with
`occurredAt` at noon yesterday, not at the moment of the tap. `get_person_context` now reported the
lunch as recent contact, "who haven't I seen" read the same date, and the outreach clock moved, as
it does for a kept call. The store held the same number of records as before: the occurrence *is*
the interaction. A second tap changed nothing and said so. On her page the lunch appeared once,
under Shared history as "Happened", and not again under Interactions.

### 4 — "It didn't happen", on the dinner
The row went and Tending stopped asking about her evenings. `get_recent_interactions` returned the
lunch alone: nothing was invented for the dinner. The plan stayed on her page as "Didn't happen" —
it was planned, and it stays planned — while a plan let go elsewhere still reads "Let rest".
Answering the other way afterwards was refused as `already_settled`, in both directions, and wrote
nothing.

### 5 — Nadia, a dinner accepted from an email
Accepted from a message sent five days ago about an evening two days ago: one occurrence, zero
`PLANS` rows. Once over, it was asked about exactly like Carly's, reading
"Went by — from an email". "It happened" settled the canonical occurrence; there was still one
occurrence, zero plan rows, and her page read "Happened" once. Accepting the email again was
refused by Phase 08 as `already_accepted`, and reading the mailbox again brought nothing back.

### 6 — "Dinner with Ryan was great"
**Currently supported: nothing links contact to a specific occurrence, so Hearth does not guess.**
`record_interaction` accepts `completes_commitment_id` and no occurrence reference; no tool settles
an occurrence at all. The sentence was kept as its own contact, the planned dinner stayed
unanswered, and Tending went on asking — the answer stays the user's. Passing an `occurrence_id`
the schema does not define was refused by the kernel rather than quietly honoured.

This leaves one visible cost, stated rather than hidden: if the user then answers "It happened",
Ryan has two records of contact that evening. That is the side the 2026-08-19 decision chose —
false duplication is visible and correctable, a wrongly settled plan is not — and it is what the
deferred capability below would remove.

### 7 — Two dinners with Carly, same title, different days
Two questions, distinct ids, each carrying its own date. Settling Wednesday's changed Wednesday's
only; Monday's stayed asked. Two plans at the same hour with the same title were still two
questions: proximity is not identity.

### 8 — Everything, then a reload
A future dinner, an unanswered walk, a lunch that happened, a dinner that did not, an email dinner
that happened, and a Tending-card lunch answered "It didn't happen". After a cold reload each read
as itself — including the card's lunch, whose occurrence carried `did_not_happen` at once rather
than at the next launch — and Tending asked about the walk alone. Tending, My Folks, Tales and Plan
rendered; nothing overflowed at 430, 390 or 320px; nothing threw.

## Found along the way

The two "before" findings below were reproduced against the unmodified `cbe2156` build in the same
Chrome, with the same seeded plan, and then re-run against this change.

**A plan-card answer reached the canonical record only at the next launch.** At `cbe2156`, after
"How'd it go?" the occurrence stayed `confirmed` and `interactions()` returned nothing for the rest
of the session; only a reload's reconciliation completed it. Repaired: the card reconciles as it
answers, and the occurrence is settled at once.

**One dinner, drawn twice on a person's page.** The item Phase 13 and Phase 14 deferred until a
product path produced an occurrence with both a `startDate` and an `occurredAt`. At `cbe2156` a
Tending card's "How'd it go?" already did, after a reload: the lunch appeared under Shared history
as "Happened" and again under Interactions as "How you connected wasn't recorded." "It happened"
is a second such path. Repaired on the page: the Interactions section lists contact that needed no
plan, by the same definition shared history uses to leave it out. Retrieval is unchanged.

**"Happening today" after an evening ended.** Repaired: an occurrence is on the day until its end,
then it is a question.

**Plan's past days.** Plan draws what is standing, so once a Hearth-only evening is answered it no
longer appears on its past day — verified: "Dinner at Sol · Kept by Hearth only" before the
answer, absent after. A plan-backed evening already behaved this way once closed. Not changed
here: Plan is out of scope, and whether a calendar should keep drawing settled evenings is a
presentation question for Plan.

**When a plan-card evening "happened".** The card records `happenedAt` as the moment of the tap,
and the bridge uses it as `occurredAt` — so its row in shared history is dated when it was
answered, while an evening answered from Tending's question is dated when it was held, and the
card's own factual memory is dated at the plan's start. The first is pinned deliberately in two
assertions in `tests/life-intelligence-harness.mjs`, so it is an open decision, not a change.

## Review

An architecture review ran independently over the finished change. Nothing it found blocked; it
confirmed one canonical record, a minimal and constrained new field, no second interaction record,
and no new calendar or privacy exposure. Of what it raised:

- **Repaired here:** the store's ownership check missed plans joined the older way (the bridge
  now records `legacyPlanId` on the occurrence, once); a model reading one plan could not tell
  "didn't happen" from "let go" (`get_occurrence` now returns `outcome` and `occurredAt`); the
  person page read a contradictory record in a different order from the domain (it now reads
  contact first).
- **Reproduced and left for the owner**, because each is the edge of an established decision:
  deleting an answered plan's calendar event removes the answer — a "happened" evening left
  `interactions()`, 1 → 0 — and moving it after "it didn't happen" gave the record a future date
  while it still read "Didn't happen"; the plan card's `happenedAt` rule; correcting an answer.
  Recorded with recommendations under *Open decisions for the owner* in `docs/DECISIONS.md`.

The experience review could not complete — the reviewer stopped on an API usage limit — so copy and
accessibility were reviewed by hand against `docs/COPY.md` and the accessibility rules in
`AGENTS.md` instead. No guilt or debt language, no elapsed-time output, the negative answer in the
plan card's own words, labelled buttons naming the plan and its date, focus moved on answer, a
live-region receipt, no meaning by colour. One finding carried forward: the answers use Tending's
existing button size, 34px tall as rendered, under the 44pt iOS guideline, beside an answer that cannot
yet be corrected.

**The environment.** One run of the browser suite lost its DevTools socket mid-scenario and the
runner exited on an unsettled await. The page was intact and had completed every step; the headless
Chrome is shared with other sessions on this machine. The rerun passed, and every later run passed.

## Deferred

- **Settling from conversation.** An explicit, verified occurrence link on the typed tool boundary,
  past unanswered occurrences in the model's retrieval, and evals of the model's choice.
- **Correcting an answer.** Refused today; a visible correction path is a product decision.
- **"We moved it" as a third answer.** Moving an evening that went by already works where plans are
  moved, and makes it ahead again rather than "didn't happen".

## Verification

Full suite **1355 tests: 1331 pass / 0 fail / 24 skipped** (baseline 1322 tests, 1298 pass; +33
tests). Browser navigation **42/42**, browser smoke **185/185**, browser core loop **50/50** (was
20/20). Zero console errors in all three. No horizontal overflow at 430, 390 or 320px.

Two existing assertions changed, both to name a value the model now has rather than to loosen
anything: `tests/attention.mjs` enumerates six sources instead of five, and
`tests/person-context-surface.mjs` reads the Interactions section's new, still three-row, filter.
