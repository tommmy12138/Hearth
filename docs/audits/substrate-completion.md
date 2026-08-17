# Life Intelligence Substrate — Completion Record

**Date:** 2026-08-16
**Scope:** The bounded implementation pass that closes the P0 and P1 findings of `life-model-harness-audit.md`.
**Method:** Re-verify before changing, extend rather than replace, prove with deterministic scenarios, then re-score.
**Verification:** 244 tests pass (`node --test tests/*.mjs`, excluding the browser smoke test), up from 195. The browser smoke test passes in real Chrome against the real app.

**Gate: READY WITH KNOWN LIMITATIONS.** Constraints in §10.

---

## 1. The finding in one paragraph

The previous audit's summary was that Hearth was safe and did not know anything. The safety machinery has not been touched — every policy tier, confirmation token, provenance trail, supersession link, idempotency layer, and rollback path is where it was, and all of them still hold under adversarial simulation. What changed is the knowledge. Hearth can now answer when it last saw someone, tell a promise from a note to self, keep one plan rather than two, and be told it was wrong about one thing without losing the conversation around it. The score moves from 6 to **8**, and the two points still missing are not knowledge either — they are durability of explanation and the judgment layer above retrieval, both of which are deliberately later work.

---

## 2. Phase 1 — what was actually there, re-verified before anything changed

| Question | Answer as found |
|---|---|
| Which object represents intent to do something? | `PLANS` row for every plan the user can see; an Occurrence for anything the command layer made |
| Which object represents an instance of something occurring? | Nothing. A completed `PLANS` row implied it; no record stated it |
| Which is canonical? | Contested. That was the P0 |
| Which are projections? | Tending and the Gathering derive from `PLANS`; nothing derived from Occurrence |
| How do external Calendar events relate? | Two unrelated ways: `plan.calendarWrite.eventId` (no sync state) and `CalendarLink` (full sync state, unreachable in practice) |

Traced and confirmed before writing anything: `linkedOccurrenceId` at [`js/app.js:11514`](../../js/app.js#L11514) was permanently null; `occurrences.migrateFromPlans` had no caller; the live calendar write at [`js/app.js:4090`](../../js/app.js#L4090) bypassed the command layer entirely; `person.lastTended` had eleven writers via `tend()`.

---

## 3. What was built

### The P0 — one canonical plan

`js/domain/plan-bridge.js`. The Occurrence owns the activity; the `PLANS` row owns the Tending workflow and is a projection for everything else. The bridge is idempotent by `legacyPlanId`, writes nothing when nothing differs, and runs at boot and on every `state:plans` event.

The duplicate-event hazard is closed at its root: an event id already on a plan is a fact Apple Calendar returned, so it is adopted as a real `CalendarLink` rather than guessed at. Its modification-date baseline is left **null**, because Hearth never saw one — the first successful pull records the real one. Uncertainty is represented, not invented.

The export sheet's submit handler now ensures the occurrence, applies the reviewed fields, and either commits or updates through `HearthCommands`.

Two rules that emerged from the scenarios and are worth naming:

- A plan whose occurrence has been removed is **never rebuilt**. Occurrences are cancelled rather than removed; the single exception is the sync coordinator confirming an event was deleted in Apple Calendar, which is the user letting the plan go. Reconciliation would otherwise resurrect a cancelled dinner.
- `plan.occurrenceId` means "has a canonical record", not "is on the calendar". Two UI guards read it the old way; one had begun refusing to let the user drop the time from an ordinary plan. Both were corrected against `links.forOccurrence(id).externalEventIdentifier`.

### Interaction

Two fields on Occurrence — `occurredAt` and `channel` — and no new entity. `occurredAt !== null` is the definition. An interaction needs no prior plan, carries no `startDate`, and can therefore never reach a calendar. A plan closed as "didn't happen" reads as cancelled, so Tending's honest answer never becomes evidence that two people met.

`channel` is five values **and null**. Null means contact happened and Hearth does not know how; a channel-specific question excludes it, a general one includes it. Hearth never promotes unknown contact to "saw".

### Commitment

The existing `fireside_commitments` array, with discipline over it (`js/domain/commitment.js`) and four additions: `kind`, `owedToPersonId`, `dueAt`, `provenance`. `kind` is typed rather than a `promised` boolean because the domain has four real origins and booleans accumulate. Only `promise` carries an owed party and only `promise` may be described back as something owed to another person.

### Life context

Two kinds — `observation` and `context` — and two fields: `validUntil` and a two-valued `confidence`. `active()` remains the structural question; `current()` is the retrieval question and additionally drops expired claims and observations older than three weeks. An expiry is time passing; a supersession is the user saying it was wrong; only the first is reachable with `includeExpired`.

### Aliases

`js/domain/person-identity.js` — the writer the resolver's `alias` rung always lacked. No alias creates a person. An alias that would be ambiguous is refused and names the collision, because "you already call someone else Alex" is something the user can act on and a coin flip is not. Removing an alias also clears the session's memory of it.

### Whole-moment undo

`revertMoment(mutationId)` reverses every record one conversational moment wrote — notes, memories, interactions, commitments — and reinstates any claim that moment retired. It removes rather than supersedes, because the user is saying the thing was never true. It refuses what it cannot reach and says so: a memory the user typed themselves has no mutation id and is out of reach by construction, and a plan that is on a calendar is not a sentence to unsay.

### Confirmation, refined twice and weakened neither time

A command that will not reach Apple Calendar no longer asks about it — a question with no subject is one the user learns to dismiss unread. `commit_occurrence` is unconditional. And a Hearth surface that has already put the sentence in front of the user may hand that answer down through `HearthCalendarStack.reviewed`, a single-use ticket in the calendar surface's closure that the tool layer cannot reach. The kernel's `confirmation_required` tier is upstream and untouched.

### One thing the scenarios caught

Correction-by-description was retiring the top three matches by word overlap. "His job starts Wednesday, not Monday" matched both the job claim and "seemed nervous about the new job", so a user correcting one claim would silently have lost two. It now retires only the single best match. Naming ids explicitly still retires several — that is the caller being certain, which is a different situation from Hearth searching.

---

## 4. What `lastTended` means now

An **outreach clock**: how long since Hearth last helped the user turn toward this person. It is set from eleven call sites that mean slightly different things — tapping Call before any call happens, saying you are waiting to hear back, closing a follow-up, confirming a Gathering — and for a cadence input that conflation is harmless and arguably right, because each is a moment the user turned toward someone.

It is **not** interaction history and is no longer read as such anywhere. Interaction history is `occurrences.interactions(personId)`. Reading `lastTended` there would report an unanswered text as a meeting.

---

## 5. The end-to-end scenario, deterministic

> "I ran into Ryan after church today. He's starting a new job Monday and seemed pretty nervous about it. I told him I'd check in later this week."

No model runs. The structured writes are hand-written in the order a capable model would plausibly choose. One `mutationId` produces:

| Record | Store | Carrying |
|---|---|---|
| Interaction | `hearth_occurrences_v1` | Ryan, Sunday, `in_person`, no `startDate`, provenance |
| Life event | `hearth_life_context_v1` | "Starts a new job on Monday", `occurredOn`, provenance |
| Observation | `hearth_life_context_v1` | "Seemed pretty nervous", ages out on its own, provenance |
| Promise | `fireside_commitments` | Ryan, `dueAt` later this week, `owedToPersonId`, provenance |

Then, answered by query rather than by inference:

- **"When did I last see Ryan?"** → the interaction, with its channel.
- **"What did I say I'd do?"** → the unresolved promise, and nothing already settled.
- **"What's going on with Ryan?"** → current context, recent interactions, unresolved commitments, from three reads keyed by person.
- **"Actually his job doesn't start until Wednesday."** → Wednesday current, Monday superseded with links both ways, the interaction and the observation and the promise all untouched.
- **"Never mind about checking in."** → the promise released as `let_go`, history intact, and everything else in the moment still there.
- **"Forget everything I just told you."** → all four records withdrawn, an unrelated moment untouched.

And the calendar half, likewise deterministic: a plan with Jamie made by tap, exported, moved through the command path, edited back through the UI, the command retried, the event deleted externally, and the plan let go — one Hearth record and one calendar event at every step, no orphan links at the end.

---

## 6. Test evidence

| | Before | After |
|---|---|---|
| Node tests | 195 | **244** |
| `tests/life-intelligence-harness.mjs` | 42 | **83** |
| `tests/hearth-agent-bridge.mjs` | 19 | **27** |
| Failures | 0 | **0** |

No test was removed or weakened. Nine `GAP:` tests were rewritten to assert the closed behavior; each now fails if the gap reopens. Three tests changed their wiring to load new modules, which is not the same as relaxing them.

**Regressions found and corrected during the pass**, all by tests rather than by inspection:

1. Every plan gaining an `occurrenceId` made the edit sheet refuse to remove a time from any plan ("This plan is linked to Calendar"). Caught by the browser smoke test.
2. The same change routed plan cancellation through a command that stays silent when nothing external happens, so a plan could cancel with no question asked. Corrected: Hearth asks its own question first, always.
3. Modal focus return captured a card element before a re-render could replace it, landing focus on the document body. Corrected by resolving the target inside the frame that uses it.
4. Correction-by-description over-reach (§3).
5. Migration lost a plan's original `createdAt` because `create()` forced `now()`.

**Tested:** everything above, in Node against fakes and in a real Chrome against the real app across a page reload.
**Statically inspected:** nothing load-bearing — every claim here corresponds to a named test.
**Not verified:** anything requiring real EventKit or a physical device. No model has driven any of this.

---

## 7. Preserved, and re-verified

Every property the previous audit verified still holds and is still tested: kernel-enforced policy tiers, confirmation tokens that cannot be replayed or crossed between sessions, argument-tampering protection, ambiguous resolution returning candidates rather than a guess, provenance, supersession with bidirectional links, three layers of idempotency, partial-failure rollback with honest receipts, six-valued uncached permission semantics, revision checking, and no person created from conversation.

The doctrine that spoken assent is not approval is unchanged. `reviewed` is a button, pressed by a person, in Hearth.

---

## 8. Re-scored readiness

| Area | Was | Now | Basis |
|---|---|---|---|
| Life Model completeness | 5 | **8** | Interactions and commitments exist as records; goals deliberately absent |
| Person / identity | 4 | **7** | Aliases writable, collision-checked, removable; relationship-to-user still not a record |
| Relationship model | 2 | **3** | Still a display category; aliases removed its main practical burden |
| Temporal semantics | 4 | **8** | `occurredAt`, `dueAt`, `validUntil`, observation decay; no cross-domain "what changed" |
| Interaction support | 2 | **8** | Deterministic, unplanned-capable, honest about unknown channel |
| Commitment support | 3 | **8** | Kind, owed party, due date, full lifecycle, provenance |
| Facts / context | 8 | **9** | Five kinds, validity window, confidence, all on the existing store |
| Preferences | 6 | **8** | Now expire and carry confidence like everything else |
| Event / plan lifecycle | 5 | **8** | One canonical record; the wiring that was broken is the wiring that was fixed |
| Context retrieval | 6 | **8** | Current-only, bounded, composed from typed reads; no ranking |
| Cross-domain retrieval | 3 | **5** | `search_hearth_context` reaches everyone; still no relevance model |
| Entity resolution | 7 | **8** | The alias rung is reachable at last |
| Tool clarity | 7 | **7** | Life-domain and typed; three ways to change a plan remain |
| Tool coverage | 5 | **8** | Interaction, commitment lifecycle, alias, moment-undo, unscoped search |
| Mutation safety | 8 | **9** | The live bypass is closed; every path is the command layer |
| Policy enforcement | 9 | **9** | Untouched, re-verified |
| Provenance | 6 | **8** | Now on occurrences and commitments as well as notes |
| Supersession | 8 | **9** | Correct semantics, and no longer over-reaching |
| Revision safety | 6 | **6** | Still screen-scoped, not record-scoped |
| Idempotency | 8 | **9** | Now four stores deep, verified on a replayed moment |
| Reversibility | 5 | **8** | Turn-scoped undo exists and reports what it could not reach |
| Partial failure recovery | 7 | **8** | Journal now covers occurrences and people too |
| Calendar integration | 5 | **8** | The excellent stack is reachable from every path that creates an event |
| Permission semantics | 9 | **9** | Untouched |
| Proactive readiness | 4 | **5** | Commitments now carry a real due time; still no judgment step |
| Observability | 5 | **6** | Moment inspection across stores; still dies with the tab |
| Automated testing | 8 | **9** | 244 tests including the full life moment and its failure paths |

# Hearth Intelligence Substrate Readiness: 8/10

**What prevents a 9 or 10**, stated so it is not mistaken for something this pass missed. Observability still dies with the tab, so "the model said something wrong yesterday" has no answer — right for privacy, insufficient for support. Revision is screen-scoped rather than record-scoped, so staleness is covered by session memory rather than by a kernel guarantee. Retrieval is deterministic but unranked, so a broad question returns what matches rather than what matters. And nothing here has been driven by a language model, which is the one form of evidence a harness cannot produce.

---

## 9. What was deliberately not built

Named so a later reader can tell a decision from an oversight. All are recorded in `life-model.md` §15.

Goals · relationship as a record · cross-domain "what changed recently" · ranking of who deserves attention · record-scoped revisions · durable observability · proactive evaluation · any model, transport, speech, or provider integration · any new UI screen.

---

## 10. AI integration gate

# READY WITH KNOWN LIMITATIONS

The conversational AI may now be connected. The substrate answers the questions the vision names as acceptance criteria without the model compensating for a structural gap, and every write it can make is typed, resolved, provenanced, bounded, and reversible.

**Tool families that may be enabled:**

- **Context reads** — `resolve_person`, `get_person_context`, `search_hearth_context`, `get_recent_interactions`, `get_open_commitments`, `get_plan`, `get_occurrence`, `get_calendar_authorization_status`, `check_calendar_availability`, `list_calendar_attention`
- **Keeping and correcting** — `remember_life_context`, `correct_life_context`, `record_interaction`, `create_commitment`, `complete_commitment`, `cancel_commitment`, `update_person_alias`, `forget_moment`
- **Planning proposals** — `propose_occurrence`, `propose_occurrence_change`
- **External calendar writes** — `commit_occurrence`, `update_calendar_event`, `cancel_occurrence`, `unlink_calendar_event`, `resolve_calendar_conflict`, held by the kernel until a person answers

**Capabilities that must remain disabled, and why:**

1. **Anything proactive.** No tool may raise a notification, compose a Gathering, or decide that something deserves the user's attention. Proactivity is still condition → queue → cap with no judgment step, and connecting a model to that would produce a confident scheduler rather than restraint.
2. **Autonomous action between turns.** Every tool call in this design happens inside a session a person started by holding the hearth. There is no background agent and nothing should create one.
3. **Any external communication.** No tool sends a message, adds an attendee, or issues an invitation, and none should be added. `draft_outreach_message` holds a draft for inspection and is `read` for that reason.
4. **Conversation with no screen.** The allowlist assumes a screen exists. `confirmation_required` actions are held correctly with no screen, but nothing renders the question, so a calendar write started off-screen would park forever. Either keep conversation screen-anchored or build the off-screen confirmation surface first — this is a product decision, not a bug.
5. **Trusting a receipt the model paraphrases.** Receipts travel back unedited, including failures, and the instructions require the model never to claim an action succeeded until its result says so. That is a prompt, which is a request rather than a constraint; the deterministic guarantee is that the receipt is honest, not that the model repeats it faithfully. Watch this specifically in the first real sessions.

**Before the first real session,** two things that are not substrate work: attach a transport and observe whether the model's *judgment* — what it decides is durable, which person it thinks was meant, whether it keeps filler — matches what the harness assumes. None of that is verifiable here, and it is the only remaining unknown that matters.
