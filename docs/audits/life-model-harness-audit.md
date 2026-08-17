# Life Model & AI Harness Readiness Audit

**Date:** 2026-08-16
**Scope:** The implemented substrate — Life Model, tools, commands, retrieval, entity resolution, provenance, actions, permissions.
**Method:** Implementation inspection, then deterministic simulation. `tests/life-intelligence-harness.mjs` is the executable half of this document.
**Verification:** 195 tests pass (`node --test tests/*.mjs`, excluding the browser smoke test). 42 of them are new and were written for this audit.

**Gate: READY WITH KNOWN LIMITATIONS.** Constraints in §12.

> **Superseded in part, 2026-08-16.** The P0 and all four P1s in §12 were implemented the same day. `docs/audits/substrate-completion.md` records what was built, the corrected scores, and the current gate. This document is preserved unedited as the finding that motivated it — the scores in §11 and the plan in §13 are history, not current state.

---

## 1. The finding in one paragraph

The safety substrate is real and better than its documentation claimed. Policy tiers are kernel-enforced, confirmation tokens cannot be replayed or crossed between sessions, entity resolution returns a question rather than a guess, corrections supersede rather than append, and every one of those held under adversarial simulation. **What is not ready is not safety — it is knowledge.** Hearth cannot deterministically answer "when did I last see Ryan," cannot tell a promise from a reminder, and holds two disconnected representations of a plan, only one of which any screen renders. An excellent model connected today would be safe, and would feel like it had not been listening.

---

## 2. Architecture map, as implemented

Six layers exist in code. Three are clean, three are not.

```
SOURCES        Contacts import · EventKit · user typing · conversation
                            │
STORES         js/domain/          ⟵ clean, versioned, injected storage, tested
               ├── occurrence.js       plans: 6 lifecycle states, participants, intention
               ├── calendar-link.js    10 sync states, external identity, conflict baseline
               └── life-context.js     facts/preferences/life events + provenance + supersession

               js/app.js           ⟵ legacy arrays, no schema module, cascade-dependent
               ├── PEOPLE          fireside_people      · id, name, cat, meta, details[], dates[]
               ├── PLANS           fireside_plans       · 7 states, whenTimestamp, calendarWrite
               ├── COMMITMENTS     fireside_commitments · text, status, outcome, no due date
               ├── EVENTS          fireside_events
               ├── GROUPS          hearth_groups_v1     · membership with addedAt/removedAt ✓
               └── HearthMemories  fireside_memories_v1 · versioned, idempotent, verified writes ✓
                            │
COMMANDS       js/commands/hearth-commands.js   ⟵ one gate, external writes fail closed
                            │
KERNEL         js/agent/agent-kernel.js         ⟵ schema validation, 4 policy tiers, tokens
               js/agent/entity-resolver.js      ⟵ 5-rung ladder, ties → question
               js/agent/life-context-mutation.js⟵ one moment, one transaction
               js/agent/session-working-set.js  ⟵ per-session cache, invalidated by person
                            │
TOOLS          js/integrations/hearth-agent-bridge.js  ⟵ 27 typed tools, screen allowlist
                            │
SURFACES       Tending · Gathering · My Folks · Tales · You
```

**The break is between STORES and SURFACES.** `js/domain/` is the architecture the vision needs. `js/app.js` is the architecture the product actually runs on. They are joined at exactly one point — the agent's tools — and that join is partial.

### The state transition, traced end to end

| Step | Conversation path | Tap path |
|---|---|---|
| Intent | model chooses a tool | user presses a control |
| Validation | kernel: JSON schema, allowlist, revision | HTML form validation |
| Policy | kernel tier; external held for approval | the sheet *is* the approval |
| Command | `HearthCommands` | **bypassed for calendar** (§4) |
| Persist | store with verified read-back | `hearthSafeSet` + read-back ✓ |
| Project | `HearthStateSync.refresh` | direct render calls |
| External | `sync-coordinator` → EventKit | `hearthCalendar.createEvent` direct |

---

## 3. Answers to the vision migration's §G

| # | Question | Verdict | Evidence |
|---|---|---|---|
| 1 | Is the person model sufficient? | **Insufficient** | No relationship to user; `aliases` is read by the resolver and written by nothing (§5) |
| 2 | One source of truth or eight stores? | **Insufficient** | Eight. Two hold plans, and they never meet (§4) |
| 3 | Plans/events/commitments distinct? | **Insufficient** | Occurrences model plans well but are disconnected; commitments lack due date and owed-party |
| 4 | Memories/facts boundary holding? | **Sufficient** | Genuinely clean. Facts went to life context, memories stayed experience |
| 5 | Is interaction history a record? | **Insufficient** | No. Only completed occurrences and a lossy `lastTended` scalar (§5) |
| 6 | Do goals and preferences have a home? | **Preferences yes, goals not needed** | `preference` is a note kind. Goals: see §8 |
| 7 | Can retrieval avoid UI storage? | **Sufficient with improvement** | Life-context tools are clean; `get_relevant_hearth_context` reads DOM state |
| 8 | Are tools at the right level? | **Sufficient with improvement** | 21 of 27 speak life concepts; 6 speak screens |
| 9 | Is screen context the right primitive? | **Requires product decision** | The allowlist assumes a screen. With no screen, planning tools are unreachable |
| 10 | Working set across long conversations? | **Sufficient** | Bounded at 24, invalidated per person, entity resolutions deliberately survive |
| 11 | Can actions be undone? | **Insufficient** | Per-call rollback only, 2-minute TTL. No turn-scoped undo |
| 12 | Provenance outside life context? | **Insufficient** | Memories carry `sourceContext`; occurrences, people, commitments carry none |
| 13 | Temporal state modeled correctly? | **Insufficient** | Occurrences yes. Elsewhere one timestamp does several jobs (§6) |
| 14 | Resolution beyond names? | **Sufficient with improvement** | Deictics and relationship words work; both depend on prose the user happened to type |
| 15 | Calendar sync under conversational load? | **Insufficient** | The stack is sound; the live write path does not use it (§4) |
| 16 | Confirmation with no screen? | **Requires product decision** | Kernel holds the action correctly; nothing renders the question off-screen |
| 17 | Is a turn explainable next day? | **Insufficient** | Trace is memory-only and dies with the tab (correct for privacy, insufficient for support) |
| 18 | Evaluation harness for a live model? | **Now exists** | `tests/life-intelligence-harness.mjs` |

---

## 4. P0 — Two plan universes

This is the most important finding in the audit, and it is a single root cause with three faces.

**`linkedOccurrenceId(plan)` is permanently null.** [`js/app.js:11514`](../../js/app.js#L11514) reads `plan.occurrenceId`, `plan.calendarOccurrenceId`, and `plan.schedule.occurrenceId`. No code in the repository writes any of the three. `occurrences.migrateFromPlans` — the bridge built for exactly this — is never called.

Consequences, each verified:

1. **The UI's command-layer calendar path is dead code.** [`js/app.js:11697`](../../js/app.js#L11697) and [`:11731`](../../js/app.js#L11731) guard on `occurrenceId && commands`. The condition can never be true, so plan edits and cancellations always fall to the legacy branch.

2. **The live calendar write bypasses the command layer entirely.** [`js/app.js:4090`](../../js/app.js#L4090) calls `window.hearthCalendar.createEvent(...)` directly from a form submit handler. It creates no `CalendarLink`, so this event has no sync state, no conflict baseline, no external-deletion detection, and no dedup relationship with anything the agent creates.

3. **Agent-created plans are invisible.** `propose_occurrence` writes an Occurrence. Tending renders `PLANS`. A plan made by voice appears on no screen.

**The duplicate-external-action hazard:** a plan exported through the UI holds `plan.calendarWrite.eventId`. If the agent later commits an occurrence for the same dinner, `sync-coordinator` checks `links.forOccurrence()`, finds nothing, and writes a **second calendar event**. Neither stack can see the other's. The user gets two dinners and must find and delete one by hand.

Harness evidence: `GAP: the agent-facing plan stack and the plan the UI shows are different records`.

---

## 5. Life Model completeness

### Person — insufficient

Identity is `nextId++`, a monotonic integer in `fireside_people`. Names, categories, free-text `details[]`, and `dates[]` exist.

- **Aliases:** [`entity-resolver.js:65`](../../js/agent/entity-resolver.js#L65) reads `person.aliases`. Nothing writes it. The rung is correct and permanently unreachable.
- **Relationship to user:** not modeled. "Mom" resolves only because a detail string contains the word "mom" — `RELATIONSHIP_WORDS` is matched against `person.meta + person.why + details`. "My sister" fails unless the user typed it. Verified in the harness.
- **Merge/duplicate:** no merge operation exists; correctly, both are the user's to do in My Folks.

### Relationship — not modeled

`person.cat` is a display category (`family`, `friends`, `mentors`, `professional`, `special`). It is a label on a person, not a relationship record: it has no direction, no start, no change history, and no distinction between "my mother" and "someone in the family bucket." Groups (`hearth_groups_v1`) are the one genuinely relational structure, and they are well built — membership carries `addedAt` and `removedAt`, so history survives an edit.

### Interaction — absent, and the substitute is actively misleading

There is no interaction record. Two things stand in for one:

**`person.lastTended`** — a single scalar, overwritten in place, set from eleven call sites that mean different things: tapping "Call" ([`:909`](../../js/app.js#L909) — an *attempt*, before any call happens), marking "waiting for a reply" ([`:1079`](../../js/app.js#L1079)), completing a plan ([`:4902`](../../js/app.js#L4902)), and confirming a Gathering happened ([`:10252`](../../js/app.js#L10252)). It keeps no history and no channel. `daysSinceContact` reads it and honestly returns `null` when unknown — the honesty is good; the signal is not.

**Completed occurrences** — real interaction evidence, but only for time Hearth planned. Coffee that wasn't planned, a phone call, or bumping into someone leaves nothing. The record systematically under-counts exactly the contact that happens most.

So "When did I last see Ryan?" has no deterministic answer. A model would either read memory prose and infer, or read `lastTended` and confidently report an outreach attempt as a meeting.

### Commitment — exists as a reminder, not as a promise

`COMMITMENTS` records `personId`, `text`, `status`, `outcome`, `completedAt`. It persists, completes, and survives correctly. What is missing is everything that makes a promise different from a note:

| Question | Answerable? |
|---|---|
| Who is it to? | Only as "the person it mentions" — no owed-party |
| What is due? | Free text |
| When? | **No.** `logCommitment` sets no due date. "Tomorrow" is lost in the sentence |
| Completed? | Yes ✓ |
| Can it expire? | No |
| Why does it exist? | No provenance |
| Promise or reminder? | Indistinguishable |

Harness evidence: `GAP: "I told Dad I would call him tomorrow" becomes an undated follow-up with no promise semantics`.

### Fact — the strongest part of the system

`js/domain/life-context.js` is the best-designed store in the repository. Three kinds (fact / preference / life\_event), full provenance (`sourceType`, `sessionId`, `turnId`, `mutationId`, `createdAt`), supersession with bidirectional links, correction as a first-class operation, semantic fingerprinting against duplicates, and verified read-back on every write.

Two gaps: **no validity window** (`occurredOn` records when something happened, nothing records when a claim stops being true — "Moving in August" stays present-tense forever) and **no confidence** ("I think Jamie's birthday might be April 12" and "Jamie's birthday is April 12" are stored identically).

### Preference — correctly placed, no change needed

The three senses the audit asks to keep apart are already apart: **person preference** is a note `kind`; **user preference** is the notification settings and consent records; **AI-inferred pattern** has no store, which is correct — Hearth does not infer, and building the shelf invites filling it.

### Event / Plan — good model, wrong wiring

Occurrence has six lifecycle states and correctly refuses to write to a calendar before `confirmed`. The intent → tentative → scheduled → completed progression is modeled well. The information genuinely lost in transition is that "we should get dinner sometime" has nowhere to live at all — `occurrenceFromPlan` deliberately refuses to invent a Thursday from the word "Thursday" (correct), leaving vague intent unrepresented.

### Memory — not overloaded

Memories are meaningful experience with participants, media, scope, and `sourceContext`. Facts went to life context rather than being dumped here. This boundary is holding.

---

## 6. Temporal semantics

| Meaning | Where it exists | Where it does not |
|---|---|---|
| `createdAt` | occurrences, links, notes, memories, commitments | — |
| `updatedAt` | occurrences, links | notes, commitments |
| `happenedAt` | `occurredOn` (notes), `ts` (memories) | **interactions — no such record** |
| `startsAt` / `endsAt` | occurrences ✓ with timezone | plans use `whenTimestamp` + free-text `when` |
| `dueAt` | — | **commitments — the central gap** |
| `completedAt` | plans, commitments | — |
| `cancelledAt` | plans | occurrences (status only) |
| `learnedAt` | `provenance.createdAt` ✓ | memories, occurrences, people |
| `validFrom` / `validUntil` | — | **all facts** |

The pattern: **occurrences and life-context notes have honest temporal semantics; everything in `js/app.js` uses one timestamp for several meanings.** `lastTended` is the worst case — one number standing for "reached out," "saw," "was waiting for," and "confirmed a meeting."

---

## 7. Canonical source of truth

| Concept | Canonical | Projections | External |
|---|---|---|---|
| Person | `fireside_people` | every surface | Contacts (import only, one way) |
| Relationship | *none* | `cat` label | — |
| Plan | **contested — `PLANS` and `hearth_occurrences_v1`** | Tending, Gathering | — |
| Calendar event | EventKit | — | **two link paths (§4)** |
| Memory | `fireside_memories_v1` ✓ | Tales, Memory Book | — |
| Follow-up | `fireside_commitments` ✓ | Tending | — |
| Commitment | same store, no distinct semantics | Tending | — |
| Context/fact | `hearth_life_context_v1` ✓ | person page, agent | — |
| Tending item | *derived* ✓ | — | — |
| Gathering result | `hearth_evening` + writes into `PLANS` | — | — |

**Calendar authority is correctly specified and half-implemented.** The sync coordinator's rules are right: the calendar owns schedule facts, Hearth owns meaning, external deletion deletes the plan here, and deletion requires a clean year-wide sweep — a failed read never deletes. All verified in the harness. But this governs only occurrence-linked events, and the events the product actually creates are not occurrence-linked.

**Tending is a genuine projection** — `tendingOpenPlans()` derives from `PLANS` and holds no state of its own. Good. **Gathering writes into `PLANS`** and keeps its own progress keys; its outputs become canonical plan state, which is correct, though the agent would have to operate on plans rather than on "the Gathering."

---

## 8. The four migration gaps — formal decisions

### Interaction — **ADD, by extending Occurrence. Implement before AI integration.**

*Capabilities requiring it:* "When did I last see Ryan?" · "Who haven't I seen recently?" · "Have I spent time with Jamie?" · any proactivity that is not a timer.

*Existing representation:* `lastTended` (lossy, conflated, no history) and completed occurrences (planned time only).

*Options considered:* (a) keep as-is — fails the acceptance question outright; (b) new `Interaction` entity — duplicates participants, time, and lifecycle that Occurrence already models correctly, and creates a second thing to keep in sync with plans; (c) **extend Occurrence** — a completed interaction *is* an occurrence that reached `completed`; an unplanned one is an occurrence created directly in that state.

*Decision:* **(c).** Add two fields — `channel` (`in_person` | `call` | `text` | `video` | `other`) and `occurredAt` (null until the user confirms it happened). `occurredAt !== null` becomes the deterministic answer to "did this happen," and "when did I last see Ryan" becomes `max(occurredAt)` over occurrences where Ryan is a participant and channel is `in_person`. This distinguishes planned / attempted / completed / inferred without a new entity.

*Implications:* migration is additive (existing records get `channel: null`, `occurredAt` derived from `completed` status); one new tool, `record_interaction`; retrieval gains `getRecentInteractions(personId)`. **Blocked behind the plan-store unification** — writing interactions into a store no surface reads would deepen the split rather than close it.

### Commitment — **KEEP the store, ADD the semantics. Implement before AI integration.**

*Capabilities requiring it:* "I told Dad I'd call him tomorrow" · "What did I promise to do?" · "Push that to Thursday."

*Existing representation:* `fireside_commitments`, which already persists, completes, projects into Tending, and is reachable by both tap and tool.

*Options considered:* (a) a new `Commitment` entity — would abandon a working store and a working surface for fields that can be added; (b) generalize into an Assertion model — over-general, and a promise's lifecycle (due, kept, missed, released) is not an assertion's; (c) **extend the existing record.**

*Decision:* **(c).** Add `dueAt`, `owedTo` (person the promise was made *to*, distinct from who it concerns), `promised` (boolean — a promise made to someone, versus a reminder the user set themselves), and `provenance`. The distinction that matters most is `promised`: Hearth may say "you told your dad you'd call" only about the first kind, and saying it about the second would be a manufactured obligation, which the product forbids.

*Implications:* additive migration (existing rows are `promised: false`, `dueAt: null`); tools `create_commitment` / `complete_commitment` / `reschedule_commitment` replace the narrower `create_tending_intention`; notification generation gains a real due time instead of `followupDueTime` heuristics.

### Fact / Preference — **NO NEW MODEL. Two additive fields.**

*Existing representation:* `js/domain/life-context.js`, already the strongest store in the repository.

*Decision:* keep it. Add `validUntil` (nullable — when a claim stops being true, so "moving in August" can expire without a correction) and `confidence` (`stated` | `uncertain` — two values, not a number; "I think" and "definitely" are different claims and a numeric score would invite arithmetic on someone's life). Preferences need nothing: `kind: 'preference'` already works, and person / user / inferred are already correctly separated.

*Implications:* additive migration; `remember_life_context` gains two optional properties; retrieval filters expired claims.

### Goal — **UNNECESSARY NOW. Do not build.**

"I want to spend more time with my family" is a statement about the user, not about a person, and every near-term use is served by existing primitives: it is either a preference the model reads back, or a series of plans. Building a Goal entity before any real conversation exists would create a store with no writer and no reader — precisely what `docs/architecture/life-model.md` §15 forbids. **Classification: future only.** Revisit when proactive intelligence ships and needs something to weigh candidates against.

---

## 9. Tool surface

27 registered tools: 12 READ, 9 LOCAL\_REVERSIBLE, 5 CONFIRMATION\_REQUIRED, 0 FORBIDDEN.

**Well-shaped (speak life concepts):** `resolve_person`, `get_person_context`, `search_hearth_context`, `remember_life_context`, `correct_life_context`, `propose_occurrence`, `commit_occurrence`, `cancel_occurrence`, `check_calendar_availability`.

**UI-shaped (would leak storage/screen topology to a model):** `navigate_to_existing_screen`, `open_memory_draft`, `update_plan_draft`, `enrich_completed_memory`, `get_relevant_hearth_context`, `get_current_screen_context`. Defensible while conversation is screen-anchored; each becomes a liability the moment it is not.

**Overlap a model would have to guess through:** `find_person` vs `resolve_person` (the second is strictly better and the first invites a name-substring guess); `get_person_context` vs `get_relevant_hearth_context` vs `search_hearth_context`; `propose_occurrence_change` vs `update_plan_draft` vs `update_calendar_event` — three ways to change a plan, operating on two different stores.

**Missing:** `record_interaction`, commitment lifecycle tools, any cross-person retrieval.

### Capability coverage

| Intent | Answerable today |
|---|---|
| "What's going on with Jamie?" | ✅ (complete as of this audit's fix) |
| "When is Jamie's birthday?" | ✅ narrow — `person.dates` |
| "When did I last see Ryan?" | ❌ **no deterministic answer** |
| "Who am I seeing this week?" | ⚠️ occurrences only — misses every UI-made plan |
| "Jamie starts his new job Monday" | ✅ |
| "Kelly likes that restaurant" | ✅ |
| "I saw Ryan today" | ⚠️ stored as prose, not as an interaction |
| "Let's get dinner with Jamie Saturday" | ⚠️ creates an occurrence no screen shows |
| "Actually make that Sunday" | ⚠️ same |
| "I promised Dad I'd call tomorrow" | ⚠️ undated follow-up |
| "Push that to Thursday" | ❌ no due date to push |
| "Who haven't I seen recently?" | ❌ |
| "That's not Jamie's birthday" | ⚠️ corrects a *note*; cannot correct `person.dates` |
| "Kelly isn't moving anymore" | ✅ |
| "Forget that" | ⚠️ only the immediately preceding call, 2-minute window |
| "Who's in my mission group?" | ⚠️ groups exist; no tool reaches them |
| "What deserves my attention?" | ❌ |

---

## 10. Safety properties — all verified under simulation

These held against adversarial input and are the reason the gate is not NOT READY:

- **Policy tiers are kernel-enforced**, not prompt-requested. Forbidden is unreachable; confirmation-required parks and cannot self-approve.
- **Confirmation tokens** cannot be replayed, used from another session, or approved after their arguments change.
- **Spoken assent is not approval** — `approve`/`reject` live on `HearthAgent`, deliberately outside the tool surface, and are called by the app in response to a person.
- **Schema validation** rejects wrong types, over-length strings, and unknown properties before any handler runs.
- **Stale context** is refused with the current revision so a retry can succeed.
- **Idempotency** holds at three levels: mutation id, semantic fingerprint, and calendar link check. Repeating "schedule dinner with Jamie Sunday" produces one note, one memory, one intention, one event.
- **Partial failure** rolls back: a compound moment whose second write fails leaves nothing behind, and the receipt says so.
- **External writes fail closed** — a command with no confirmer wired is refused rather than allowed.
- **No person is created from conversation**; ambiguity returns candidates, never a guess; a weaker signal never breaks a stronger tie.
- **Permission states are six-valued and uncached** — `unavailable` / `notRequested` / `granted` / `writeOnly` / `denied` / `restricted`, with read and write capability separated. `denied` can never read as "nothing exists."

### Where safety is thin

- **Revision is screen-scoped, not record-scoped.** Verified: mutating a person's context does not move the context revision. The session working set covers this correctly in practice, but as session memory rather than a kernel guarantee.
- **Reversibility is per-call.** `mutationId` is stamped on every record written by a turn — the information needed for turn-scoped undo exists — but no operation consumes it. "Forget what I just said" reaches only the last tool call, for two minutes.
- **Observability dies with the tab.** Right for privacy, insufficient for "the model said something wrong yesterday." No record of which command ran, which records changed, or what was rolled back.
- **Proactivity is rule → queue → cap.** `buildGentleNotificationQueue` turns every open commitment and every plan into a scheduled notification; the only restraint is `withinWeeklyLimit(paceQueue(q))`. Silence is implemented as rate-limiting, not as evaluation. The doctrine "elapsed time is an input, never the output" is honored in copy and not yet in structure.

---

## 11. Readiness scores

| Area | Score | Basis |
|---|---|---|
| Life Model completeness | 5 | People, plans, memories, context exist; interactions and promises do not |
| Person / identity | 4 | `aliases` unreachable; no relationship to user |
| Relationship model | 2 | A display category, not a record |
| Temporal semantics | 4 | Excellent in `js/domain/`, conflated everywhere else |
| Interaction support | 2 | No record; `lastTended` conflates four meanings |
| Commitment support | 3 | Persists and completes; no due date, no owed-party |
| Facts / context | 8 | Provenance, supersession, correction, idempotency all real |
| Preferences | 6 | Correctly separated; no expiry |
| Event / plan lifecycle | 5 | Model is good; wiring is broken |
| Context retrieval | 6 | Bounded, typed, revision-checked; person context now complete |
| Cross-domain retrieval | 3 | N+1 with no ranking or composition |
| Entity resolution | 7 | Genuinely excellent ladder; limited to names and prose |
| Tool clarity | 7 | Mostly life-domain; three ways to change a plan |
| Tool coverage | 5 | No interaction, commitment, or cross-person tools |
| Mutation safety | 8 | One command layer — with one live bypass |
| Policy enforcement | 9 | Kernel-enforced, fails closed, survived adversarial tests |
| Provenance | 6 | Excellent in life context, absent elsewhere |
| Supersession | 8 | Correct semantics; only in one store |
| Revision safety | 6 | Enforced on screen state, not record state |
| Idempotency | 8 | Three independent layers, all verified |
| Reversibility | 5 | Per-call only; no turn-scoped undo |
| Partial failure recovery | 7 | Journal restore verified; receipts honest |
| Calendar integration | 5 | Excellent stack, largely unreachable |
| Permission semantics | 9 | Six states, uncached, read/write separated |
| Proactive readiness | 4 | Condition → queue → cap; no evaluation step |
| Observability | 5 | Trace exists, dies with the tab |
| Automated testing | 8 | 195 tests including failure and adversarial paths |

# Hearth Intelligence Substrate Readiness: 6/10

**What prevents a 10:** not safety — the safety machinery is 8–9 and earned it under simulation. Three things hold it at 6. Hearth cannot answer *when did I last see someone* (2/10 on the capability the vision names as an acceptance question). It holds two disconnected plan stores, so a plan made by voice is invisible and a plan made by tap is unreachable. And a promise is stored as an undated note, so Hearth can know that something was said and never that it is owed or due.

---

## 12. Gap map

**Status of every row below: see `substrate-completion.md`.** Items 1–8 are closed. Items 9–14 remain open, 12–14 deliberately.

### P0 — before AI integration

1. **Two plan universes** (§4). Duplicate calendar events, invisible agent plans, dead command path. — **CLOSED** by `js/domain/plan-bridge.js`.
2. **Calendar writes bypass the command layer** — `js/app.js:4090`. No link record, no conflict detection, no external-deletion tracking for every event the product actually creates. — **CLOSED**; the export submit handler goes through `HearthCommands`.

### P1 — before AI integration

3. **No interaction record.** The named acceptance question has no answer. — **CLOSED** by `occurredAt` and `channel` on Occurrence.
4. **Commitments have no due date or owed-party.** Promises are indistinguishable from notes. — **CLOSED** by `kind`, `owedToPersonId`, `dueAt`, provenance.
5. **`aliases` and relationship-to-user unwritable.** Resolution depends on prose the user happened to type. — **Aliases CLOSED** by `js/domain/person-identity.js`. Relationship-to-user remains unmodelled, deliberately: aliases removed its practical burden and it has no second reader.
6. **No cross-person retrieval.** Broad questions have no entry point; `search_hearth_context` requires `person_ids`. — **CLOSED**; `person_ids` is optional. No ranking, and that stays out of scope.

### P2 — during AI integration

7. Facts have no `validUntil` or `confidence`. — **CLOSED**; both added, confidence as two states rather than a number.
8. No turn-scoped undo (`mutationId` is stamped but unused). — **CLOSED** by `revertMoment`.
9. Tool overlap — three ways to change a plan. — **OPEN.** Still `propose_occurrence_change`, `update_plan_draft`, and `update_calendar_event`; they now operate on one store rather than two, which was the harmful half.
10. Revision is screen-scoped, not record-scoped. — **OPEN.**
11. Observability dies with the tab. — **OPEN**; moment-wide inspection across stores was added, but it is still in-memory.

### P3 — future

12. Proactive evaluation (signal → *judgment* → channel, not signal → queue → cap).
13. Group and event-participation entity resolution.
14. Goal.

---

## 13. Implementation plan

Ordered by root cause. Items 1–2 need owner approval before they are written — they are architecture changes, and `AGENTS.md` reserves those.

**Stage 1 — Unify the plan stores (P0).** Make `Occurrence` the single plan record; project `PLANS` from it. Either call `migrateFromPlans` at boot and write `plan.occurrenceId` back, or move Tending's read to `occurrences`. Route `js/app.js:4090` through `HearthCommands.commit_occurrence` so every calendar write gets a link, a conflict baseline, and deletion tracking. *Regression risk: high — Tending, Gathering, notifications, and profile history all read `PLANS`. Acceptance: one dinner produces exactly one calendar event however it was made; a plan made by voice appears in Tending; an event deleted in Apple Calendar removes the plan.*

**Stage 2 — Interaction (P1).** Add `channel` and `occurredAt` to Occurrence. Add `record_interaction`. *Depends on Stage 1. Acceptance: "I saw Ryan today" then "when did I last see Ryan" returns a date deterministically, without reading prose.*

**Stage 3 — Commitment semantics (P1).** Add `dueAt`, `owedTo`, `promised`, `provenance`. Replace `create_tending_intention` with the three-tool lifecycle. *Acceptance: "I promised Dad I'd call tomorrow" then "push that to Thursday" works; a self-reminder is never described as a promise.*

**Stage 4 — Identity (P1).** Add a writable `aliases` array and `relationshipToUser`, surfaced in the person editor. *Acceptance: "my sister" resolves without the user having typed the word in a detail.*

**Stage 5 — Retrieval breadth (P1).** Make `person_ids` optional on `search_hearth_context` with a bounded, recency-ranked result. *Acceptance: "what deserves my attention?" returns something without naming everyone first.*

---

## 14. Changes made in this audit

**`tests/life-intelligence-harness.mjs`** — new. 42 deterministic scenarios covering all ten required cases plus 12 adversarial ones. Gaps are asserted as current behavior and named `GAP:`, so closing one flips a test.

**`js/integrations/hearth-agent-bridge.js`** — `get_person_context` now returns a `context` array of active life-context notes with kind, text, `occurredOn`, `savedAt`, provenance, and stable ids. It previously returned plans, follow-ups, and memories while silently omitting everything the user had told Hearth in conversation — a model would have answered "I don't have anything about that" about something it had been told. Superseded notes are excluded. Purely additive; those records were already reachable through `search_hearth_context` at the same READ tier, so no new exposure.

**`tests/hearth-agent-bridge.mjs`** — regression test for the above, including that a corrected claim stops appearing.

### Not done, deliberately

No production model, no Realtime integration, no UI changes. **The P0 plan-store unification is not implemented** — it touches every surface that renders a plan and is an architecture change requiring owner approval under `AGENTS.md`. Interaction and Commitment are specified but not built, because both should land on the unified store; building them now would deepen the split.

> **Resolved the same day.** The owner approved the substrate pass; the unification, Interaction, and Commitment were implemented, and this paragraph's caution about sequencing turned out to be right — the plan-store join had to land first, and it did. See `substrate-completion.md`.

### Verification

- **Tested:** `node --test tests/*.mjs` (excluding `browser-smoke.mjs`, which needs a Chrome on `HEARTH_CDP`). 195 pass, 0 fail. Every claim marked "verified" above corresponds to a named test.
- **Statically inspected:** the dead `linkedOccurrenceId` path and the direct `hearthCalendar.createEvent` call — traced by reading every reference in `js/` and `index.html`; no execution evidence on a device.
- **Not verified:** anything requiring a real EventKit or a real iOS build. Calendar sync is verified against a fake adapter only.
