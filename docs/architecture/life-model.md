# The Life Model and the Intelligence Layers

**Status:** Approved architectural direction
**Authority:** Source of truth for Hearth's conceptual architecture — the Life Model, the layer separation, the tool boundary, provenance, temporal state, and agency tiers.
**Applies to:** Both tracks. Unlike the rest of `docs/architecture/`, this document is not future-native-only: it governs the direction of the current browser implementation as well as any later native rebuild.
**Does not decide:** what is built. That is `docs/FEATURE-MAP.md` and the code.
**Last reviewed:** 2026-08-25

---

## What this document is for

`docs/VISION.md` says Hearth is a persistent personal life intelligence. This document says what that requires of the architecture, and — just as important — what it does not yet mean.

Every claim below is marked:

- **CURRENT** — true today, in this repository, verified
- **DIRECTION** — not built; new work must be compatible with it
- **FUTURE** — intended, not designed, not committed

Do not treat a DIRECTION heading as a specification, and do not build a class because it is named here. `docs/VISION.md` §"Three registers" explains why this discipline matters more than the vision it serves.

---

# Part I — The Life Model

## 1. Definition

The Life Model is Hearth's structured, evolving representation of the parts of the user's life that Hearth legitimately knows.

It is the application's source of truth. It is **not** an AI memory store, and the distinction is load-bearing:

| The Life Model | Not the Life Model |
|---|---|
| Structured records Hearth owns | Prompt history |
| Deterministic identity and state | Conversation transcripts |
| Queryable, correctable, exportable | Opaque embeddings |
| Survives the model being unavailable | Model summaries |

A language model may interpret input, retrieve from the Life Model, reason over it, and propose changes to it. **The model never becomes it.** If Hearth can represent something deterministically, it must not exist only inside a model's context.

The test: unplug the intelligence entirely. Everything the user told Hearth should still be there, still correct, still readable on a person's page, still exportable in a backup.

## 2. What it represents

**DIRECTION.** These are the concepts the model should eventually be capable of holding. Several already exist in some form; several do not exist at all. The distinction is in §3.

| Concept | What it answers |
|---|---|
| **People** | Who is in the user's life — identity, aliases, relationship, groups, dates, contact linkage |
| **Relationships** | The state between the user and a person — recent contact, shared history, open threads, what changed |
| **Events** | Things that happened, are happening, may happen, were scheduled, were cancelled |
| **Plans** | Intentions for the future, distinguishable from events that occurred |
| **Commitments** | Things the user said they would do — "I'll call Dad tomorrow" |
| **Memories** | Meaningful historical experience, human-readable |
| **Facts and context** | Durable small truths — "Kelly is moving next month", "Ryan likes climbing" |
| **Preferences** | How the user likes to spend time, communicate, plan, be interrupted |
| **Goals** | A possible future domain: what the user is trying to become or maintain |

Two rules about the boundaries between these:

**Memories are not a dumping ground.** A memory is a meaningful experience worth rereading. A fact is a small durable truth. A commitment is a thing owed. Collapsing them into "memory" because it is the store that exists is how a life model becomes a text field.

**A plan is not an event.** An intention and an occurrence are different objects with different lifetimes and different failure modes. Hearth already gets this right (`js/domain/occurrence.js`); it must keep getting it right.

## 3. What exists today

**CURRENT.** There is no single unified Life Model in the code. There are several stores of markedly different quality. Stating this precisely is more useful than a diagram of what we wish were true.

| Concept | Where it lives now | Shape |
|---|---|---|
| People | `fireside_people` in `js/app.js` | Array of objects; `details` is an array of plain strings; `aliases` written through `js/domain/person-identity.js` |
| Memories | `fireside_memories_v1` › `window.HearthMemories` | Canonical, versioned, verified writes, one record |
| Plans and interactions | `hearth_occurrences_v1` › `js/domain/occurrence.js` | Canonical, versioned, injected storage; every `PLANS` row joined to one |
| Plan ↔ occurrence join | `js/domain/plan-bridge.js` | Not a store — the reconciliation that keeps the two in step |
| Calendar link | `hearth_calendar_links_v1` › `js/domain/calendar-link.js` | Own record, identity on external event id, ten sync states |
| Facts, preferences, observations, context | `hearth_life_context_v1` › `js/domain/life-context.js` | Five kinds, provenance, validity window, confidence, correction trail |
| Groups | `hearth_groups_v1` › `js/domain/person-groups.js` | Versioned, explicit membership with history; a name is one group, matched on a key derived at every load; reachable in conversation since 2026-09-22 |
| Commitments / follow-ups | `fireside_commitments` › `js/domain/commitment.js` | The same array Tending renders, with kind, `completionEffect`, `owedToPersonId`, `dueAt`, provenance |
| Events | `fireside_events` | Legacy array, read by look-back, memories, and backup |
| The user themselves | `hearth_self_v1` › `js/domain/self-model.js` | A name they chose and sentences they said about themselves, with source and time. Deliberately not a mirror of the person schema: no occupation field, no goals list, no inferred interests |
| The Hearth they named | `hearth_persona_v1` › `js/agent/hearth-persona.js` | Name, manner as an instruction sentence, voice |
| Identities Hearth can recognise | `hearth_contact_directory_v1` › `js/integrations/apple-contacts-provider.js` | A searchable index, not a roster. Nobody in it is a Hearth Person. Permission re-checked at every launch; promotion reads only the one card being brought in |
| Where the first meeting reached | `hearth_onboarding_v2` › `js/onboarding/onboarding-state.js` | Nine flags; the phase is derived from them rather than stored beside them |

One line above needs correcting rather than leaving: this table used to say the Life Model had never held the user, and `js/domain/self-model.js` says the same in its own header as the reason it exists. Since 2026-08-18 it does hold them — the smallest thing that can be true about a person, not a profile — because a note requires at least one person id and “I'm at BYU studying strategy” had nowhere else to go.

The modules under `js/domain/` are the shape the rest should move toward: one record, versioned, injected storage, testable without a browser, with a header explaining why it exists. The remaining legacy arrays in `js/app.js` are not that.

**Do not "fix" this by writing a `LifeModel` class over the top of it.** A facade over eight inconsistent stores is a ninth store.

### The plan / occurrence / calendar relationship

**CURRENT**, as of the substrate pass of 2026-08-16. There used to be two planning universes: `PLANS`, which every screen renders, and `hearth_occurrences_v1`, which the command layer and the agent operate on. Nothing joined them, so a plan exported to Apple Calendar through the export sheet held its event id on the plan with no link record — and a later commit of the same dinner wrote a **second** calendar event.

There is now one canonical record for a planned life activity, and the division of ownership is explicit:

| Object | Owns | Does not own |
|---|---|---|
| **Occurrence** | When it is, where, who is coming, whether it happened (`occurredAt`), how (`channel`), which calendar event it is | The Tending workflow |
| **`PLANS` row** | The workflow Tending owns — reach out, awaiting a reply, elapsed, reflected, released — and the outreach draft | The schedule, once a calendar event exists |
| **CalendarLink** | The external identity and its sync state | Anything Hearth means by the plan |
| **Apple Calendar event** | Schedule facts, once linked | Meaning, participants, intention |

`js/domain/plan-bridge.js` keeps them in step. It is idempotent by `legacyPlanId`, writes nothing when nothing differs, and runs at boot, on every `state:plans` event, and the moment the sync coordinator reports that Apple Calendar moved an occurrence or confirmed its deletion. Its three rules:

- While a plan has no calendar event, the plan is where the user edits and the occurrence follows it.
- Once it has one, the calendar owns schedule facts, so the occurrence's time is projected onto the plan rather than overwritten by it.
- The workflow state always follows the plan, because Tending is where the user says what happened.

Two consequences worth stating plainly. A plan whose occurrence has been removed is **never rebuilt**, at the next reconciliation or any after it — occurrences are cancelled rather than removed, and the single exception is the sync coordinator confirming an event was deleted in Apple Calendar, which is the user letting the plan go. And `plan.occurrenceId` now means "has a canonical record", not "is on the calendar"; the second question is `links.forOccurrence(id).externalEventIdentifier`.

**The calendar's authority ends at an answer.** It owns when a plan is meant to be — start, end, all-day, place, which event. Hearth owns whether it happened — `occurredAt`, `outcome` — and everything that follows from that. Once the user has said a plan happened or didn't (`isAnswered`), its time is history: the store refuses to move it, whoever asks, and an external move or deletion of its event unlinks the event and leaves the record exactly as it was. The deletion exception above therefore applies only to plans nobody has answered for. Hearth never reads a moved event as a second attempt; a new evening is a new plan. See DECISIONS, Phase 16.

**What a source says is evidence; what happened is history.** Hearth weighs what it holds in one order: established history first (an answered plan, recorded contact), then what the user did in Hearth (a plan or link let go, a released plan, an edit made while the calendar also changed), then what an external source currently shows. A source may move or let go of a plan nobody has answered for; it may not erase or rewrite history, or silently undo what the user did. And absence is evidence only where the source is present: a calendar that has left the device hides every event in it without a read failing, so a deletion is confirmed only while the calendar that held the event is still listed. While it is away, every plan, answer and link waits for it. See DECISIONS, Phase 17, which also records the one known gap: a time edited in Hearth whose push to the calendar failed is not yet remembered as unsynced.

### Interaction

**CURRENT.** A completed interaction is an Occurrence that actually happened, not a separate entity. `occurredAt !== null` is the whole definition, and it is what "when did I last see Ryan" is answered from.

- An interaction requires no prior Plan. "I ran into Ryan after church" is created directly, with no `startDate`, so it is invisible to `linkable()` and can never reach a calendar. No fake plan is invented to satisfy a schema.
- `channel` is `in_person` · `phone` · `video` · `text` · `other` · **null**. Null is a real and common answer meaning contact happened and Hearth does not know how. A channel-specific question excludes unknown channels; a general one includes them. Hearth never promotes unknown contact to "saw".
- A plan closed as "didn't happen" reads as cancelled, never completed, so Tending's honest answer never becomes evidence that two people met — and it carries `outcome: 'did_not_happen'`, so it is never mistaken for a plan that was let go.
- A plan whose time has passed with no answer is neither. It is *outcome unknown*, derived on every read and never written, and Tending asks about it; the clock alone never settles one. "It happened" is `occurredAt`, set to when it was held, and no second interaction record is made. See DECISIONS, Phase 15.
- `occurredAt` is when the evening was held — the plan's start, on every path and however late the answer — never when somebody tapped. An all-day plan's is the start of its day, read as a date. Only a plan that never had a time falls back to when it was answered. An answer can be corrected, from the person's shared history, by one command that moves the one record between the two answers; every read above follows it, and the outreach clock is put back only where that evening's own recorded move still holds it. See DECISIONS, Phase 16.

`person.lastTended` is **not** interaction history and must never be read as it. It is an outreach clock, set from eleven places that mean slightly different things — tapping Call before any call happens, saying you are waiting to hear back, closing a follow-up, confirming a Gathering. As a cadence input that conflation is harmless. As evidence that two people saw each other it would report an unanswered text as a meeting.

### Commitment

**CURRENT.** `fireside_commitments` was kept and extended rather than replaced: the same array, the same records, the same Tending surface, plus `kind`, `completionEffect`, `owedToPersonId`, `dueAt`, and provenance.

`kind` is a small typed field rather than a `promised` boolean, because the domain has several origins and booleans accumulate:

| Kind | Meaning | Hearth may say |
|---|---|---|
| `promise` | The user told someone they would do it | "you told your dad you'd call" |
| `intention` | The user's own resolve, told to no one | "you meant to call your dad" |
| `reminder` | The user asked to be reminded | "you asked me to remind you" |
| `follow_up` | Hearth's bookkeeping after an outreach the user began | nothing about obligation |

Only `promise` carries an owed party, and only `promise` may be described back as something owed to another person. Saying it about the other three manufactures an obligation the user never made, which the product forbids.

`completionEffect` is a second typed field, and it answers a different question: not where the commitment came from but what doing it would be — `interaction`, `non_interaction`, or `unknown`. `kind` cannot stand in for it, because "I told Dad I'd call him" and "I told Mom I'd order her flowers" are both promises and only one of them is a conversation once it is done. It is decided when the commitment is created, while the sentence is still in view, and read deterministically at completion; the commitment text is never re-read for keywords.

**Completing a commitment does not by itself prove interpersonal contact.** Hearth records an occurrence only when the completed action represents an actual interaction and the user confirms it occurred. `unknown` is the default, is what every record written before the field existed reads as, and writes nothing — Hearth would rather under-record, which the user can correct by saying "I talked to Dad", than fabricate a conversation, which they will never know is there. When the action *was* contact, completion writes one canonical occurrence and moves the outreach clock together, so the two can never disagree; when it was not, neither moves.

### Life context semantics

**CURRENT.** One store, one record shape, five kinds — not five stores and not one text blob.

| Kind | Example | Ages out? |
|---|---|---|
| `fact` | "Jamie works at Fathom" | Only on `validUntil` or correction |
| `preference` | "Jamie loves Korean food" | Only on `validUntil` or correction |
| `life_event` | "Jamie started a new job on Monday" | Only on `validUntil` or correction |
| `observation` | "Jamie seemed nervous today" | Yes — three weeks, automatically |
| `context` | "Kelly has a lot going on right now" | Only on `validUntil` or correction |

Two additional fields, both nullable and both optional for a writer:

- **`validUntil`** — a date-only string for when a claim stops being true, distinct from `occurredOn`, which is when the thing happened. Without it "moving in August" stays present-tense forever and only an explicit correction can retire it — and users do not narrate the passage of time.
- **`confidence`** — `stated` or `uncertain`. Two values, not a number: a numeric score would invite arithmetic on someone's life and imply a precision no one stated. Restating a hedged claim without the hedge raises certainty; walking it back is a correction, which supersedes.

`active()` is the structural question — has this been corrected. `current()` is the retrieval question, and it is what every read path uses: it additionally drops expired claims and stale observations. An expiry is time passing; a supersession is the user saying it was wrong. Only the first can be reached with `includeExpired`.

### Aliases

**CURRENT.** `js/domain/person-identity.js` is the writer the resolver's `alias` rung always lacked. Three rules, each load-bearing:

- **No alias creates a person.** Every write names an existing person by canonical id. An alias path that could create people would be a back door around the doctrine that no person is created from conversation.
- **An ambiguous alias is refused and names the collision.** Two people the user calls "Alex" gives Hearth a coin to flip on every durable write. "You already call someone else Alex" is something the user can act on.
- **Aliases are added deliberately, not harvested.** Nothing reads a transcript. A caller passes one alias for one person because the user said so plainly.

Taking an alias back also clears the conversation's own memory of it, or the session would go on resolving a word the user just said is not theirs.

## 4. One person, one truth

**DIRECTION.** A person's profile, timeline, memories, important dates, plans, interactions, and context are different **projections** of one underlying representation. They are not separate systems that happen to be about the same human.

The question the architecture must be able to answer:

> "What does Hearth know about Jamie that matters to this request?"

It must be answerable without understanding how any individual screen stores anything. A retrieval layer that has to know about `#sheet`, `renderMemoryBook`, and the Tending render path in order to answer is not a retrieval layer.

The failure to avoid: a new screen needing information in a different arrangement, and getting its own copy of the data rather than a new view over the same records. Copies drift, and the user finds out when Hearth tells them something they already corrected.

## 5. Provenance, confidence, and correction

**CURRENT for life context; DIRECTION everywhere else.**

Hearth will be wrong. Designing as though it will not is the single most expensive mistake available here. So every durable belief should eventually carry:

- **where it came from** — the user said it, Contacts supplied it, a calendar event implied it, Hearth inferred it
- **when** — and whether that has gone stale
- **how sure** — and whether "sure" is even the right frame for it
- **what it replaced, and what replaced it**

The rules that already hold, and must keep holding:

- **Correction supersedes; it does not erase.** A correction that deletes its own mistake explains nothing, and the disagreement between two claims is often the useful part. `hearth_life_context_v1` implements this.
- **Inference is never presented as something the user said.** A note kept from conversation is the model's wording, not a transcript, and it is shown back marked as such.
- **A string cannot be corrected.** This is why life context is not `person.details`. Any future store of things Hearth believes needs the same shape, for the same reason.
- **Nothing is written about a person Hearth could not identify.** Ambiguity is a question, never a coin toss. `js/agent/entity-resolver.js` enforces it; no person is created or merged from conversation.
- **Two records are one only when provenance says they came from the same action.** Occurrences carry a `sourceId` naming what in the user's life they are a record of — `commitment:<id>` for the doing of a commitment — and a derived `mutationId` for "has this exact write already been made". Time proximity is never evidence: two conversations with the same person in one afternoon are two conversations. False duplication is visible and correctable; falsely deleting something the user did is neither.

## 6. Temporal state is first-class

**DIRECTION.** Hearth exists inside a continuously changing life. The model must distinguish: past, present, future, planned, tentative, scheduled, completed, cancelled, overdue, recurring, unresolved.

These questions are the acceptance criteria for the temporal model:

> "When did I last see Ryan?" · "Who haven't I seen recently?" · "What am I doing with Jamie next?" · "What did I say I'd do?" · "What changed recently?"

**CURRENT:** occurrences carry a six-state plan model, a time-derived before/after, and `occurredAt` for what actually happened; the calendar link carries ten sync states and `lastKnownExternalModificationDate` for conflict detection; life-context notes carry `occurredOn` for when something happened and `validUntil` for when a claim stops being true; commitments carry `dueAt`. Four of the five acceptance questions above are now answerable deterministically — see §3. The one that is not is "what changed recently" across the whole model, which has no cross-domain answer and is deliberately unbuilt.

One standing constraint from `docs/PRODUCT.md` and `docs/COPY.md`: elapsed time is an **input, never an output**. Hearth may reason about six weeks. Hearth may not say "six weeks."

---

# Part II — The layers

**DIRECTION.** These six layers should remain conceptually separable. They are not a package structure and should not become one without a reason.

```
Sources → Life Model → Retrieval → Intelligence → Tools → Surfaces
```

## 7. Layer 1 — Sources

Where information originates: conversation with Hearth, manual entry, Hearth interactions themselves, Contacts, Calendar, and future authorized integrations.

The architecture must separate **source data** from **Hearth's interpretation of it**. "Jamie's birthday is April 12" is a different object depending on whether it came from Contacts, from the user saying it, from a recurring calendar event, or from an inference — and the user is entitled to know which.

**Do not implement speculative integrations.** The requirement here is only that nothing assumes manual entry is the sole source of context.

## 8. Layer 2 — The Life Model

Part I. Deterministic, owned by Hearth, correct without the intelligence.

## 9. Layer 3 — Retrieval, or context on demand

**This is the layer most likely to be built wrong, so it gets the most words.**

The model must not receive the user's whole life on every turn. It should work the way a well-designed coding agent works: it does not get the repository, it gets tools that fetch the right part when it needs it.

> request → judge which domains and entities are likely relevant → retrieve that → reason → retrieve deeper if needed → act

Reasons this is not merely an optimization:

- **Privacy.** What leaves the device should be what the task needed, not what was convenient to send. `docs/AI.md` already requires this.
- **Correctness.** A model given everything will find something to connect. Bounded context is a factual constraint, not a token budget.
- **Honesty.** The consent copy says a compact summary of the current screen leaves the device. Widening that silently would break a promise the user was asked to agree to.

**CURRENT:** the agent receives a compact summary of the current screen, not the archive, and calls typed read tools for anything more (`get_person_context`, `search_hearth_context`, `get_relevant_hearth_context`, `resolve_person`). Context carries a revision, and a call made against context the user has moved past is refused and answered with the current context. A per-conversation working set (`js/agent/session-working-set.js`) caches resolutions durably and content only until the underlying record changes.

**Not built:** any relevance model, any ranking of what to retrieve, any retrieval across the whole model rather than per-entity.

## 10. Layer 4 — Intelligence

Language understanding, ambiguous intent, reasoning, relevance judgment, conversational response, synthesis.

**CURRENT.** The harness is closed and now has a loop above it. `js/agent/agent-kernel.js` validates tool schemas, enforces a policy per tool, checks context revisions, and holds confirmation-required calls. `js/agent/intelligence-runtime.js` orchestrates a conversational turn over it — the same loop text and, later, voice both run. `js/integrations/openai-responses.js` is the only file that knows a provider's thinking API exists, and `js/integrations/openai-speech.js` its speech API; the speech layer is downstream of a turn and never touches the Life Model.

The intelligence is **disabled without both a configured endpoint and a current-version consent**, and that resting state is intended, not a gap. The credential lives on an endpoint the deployer runs; a key in a shipped client is a published key.

**No language model has ever driven it in this repository.** The runtime, the adapter, the tool whitelist and a fifteen-case evaluation suite are built and passing; the suite runs against a scripted model that emits the tool sequences a competent one would, over the real provider wire format. Whether a real model proposes good notes, resolves the right person, and declines to keep filler is **entirely unverified**, and the same suite grades it the moment an endpoint exists — the assertions are about the Life Model, not the wording, which is what makes them provider-agnostic.

Two properties the runtime adds above the kernel, both stronger than the prompt that asks for the same thing:

- **The model never receives a confirmation token.** It is stripped and held in the runtime's action record, so a model cannot replay, forge, or self-approve. "Spoken assent is not approval" becomes a property of the wiring.
- **Prose is never evidence.** Every call produces an action record carrying the kernel's own status, and the application renders from those. A tool call succeeding while the operation inside it fails is recorded as a failure, because that is the case where "saved" gets said about nothing.
- **A reply may not claim more than the receipts show** (2026-09-23). When it does — a write that did not land, something still awaiting approval, an "I've added…" with nothing written — the user is shown what the receipts say instead, composed by `js/agent/turn-receipt.js`. The check is an English-phrase gate on claims of success, not an understanding of the reply, and it covers only that direction; the "Kept" list drawn under every reply is what makes the rest visible.

## 11. Layer 5 — Tools

The deterministic capabilities through which the intelligence observes and acts.

### The division of labour

This is the central engineering doctrine of Hearth, and it predates this document:

| The model decides | Deterministic software decides |
|---|---|
| What a sentence means | Whether the people are resolved |
| Which part of it is durable | Whether the record already exists |
| Whether a night out was a memory | Whether a write is permitted here |
| Whether "I should check on her" was a commitment | Dates, identity, validation, transactions |
| Which tool fits the request | Whether a confirmation was answered by a person |
| How to say the answer | What the receipt reports actually happened |

**Semantic interpretation may be probabilistic. Persistence behavior may not.**

Never rely on prompting a model to maintain data integrity. A prompt is not a constraint; it is a request.

### Tools speak life, not storage

A tool is not a thin wrapper over a table, and its vocabulary is part of its design. The intelligence should think in **person, relationship context, upcoming plan, recent interaction, commitment, memory, availability, important fact** — never in storage keys, joins, or UI state objects. Implementation lives below the tool boundary and stays there.

The practical consequence: a tool whose name or arguments would have to change if the storage changed is at the wrong altitude.

### Tool families

**DIRECTION**, as concepts rather than a specification. The harness audit determines what Hearth actually needs; these names are illustrative and several already exist under different ones.

- **Context** — resolve an entity; retrieve person, relationship, memory, interaction, plan, commitment, calendar, and preference context
- **Capture** — record an interaction; save a fact; create a memory; record a commitment; update relationship context
- **Planning** — create, modify, cancel a plan; associate people; inspect availability; create or update a calendar event
- **Completion and correction** — complete a plan; confirm something happened; correct a belief; remove one; undo a recent action
- **Proactive surface** (FUTURE) — raise something in Tending; prepare a Gathering item; schedule a reminder; hold a follow-up

**CURRENT:** 53 typed tools are registered in `js/integrations/hearth-agent-bridge.js` (counted 2026-09-22) across reads, remembering, groups, proposals, and external writes. Every one has a JSON schema the kernel validates and a policy the kernel enforces.

The life-domain tools added in the substrate pass — `record_interaction`, `get_recent_interactions`, `create_commitment`, `complete_commitment`, `cancel_commitment`, `get_open_commitments`, `update_person_alias`, `forget_moment` — sit beside `remember_life_context` and are deliberately **not** screen-scoped, for the reason §13 gives: none of them is about the screen, none writes outside the device, and all are reversible. `search_hearth_context` no longer requires `person_ids`, so a question that names nobody has an entry point.

`forget_moment` and `cancel_commitment` are different acts and must stay so. Cancelling resolves one record; forgetting withdraws every record stamped with one `mutationId` and reinstates any claim that moment retired. Confusing them either leaves a promise standing or erases a conversation the user meant to keep.

### The command layer is not optional

**CURRENT.** Every mutation — a tap in Tending, a time chosen in a Gathering, the calendar export sheet, a sentence said to the agent, a notification action — passes through `js/commands/hearth-commands.js`. The agent gets no shortcut around the app. There is no tool that writes to a calendar directly, and the command layer refuses outright when no confirmer is wired, so a missing gate fails closed rather than becoming a silent permission.

The one remaining bypass — `js/app.js` calling `hearthCalendar.createEvent` straight from the export sheet's submit handler — was closed in the substrate pass. That path now ensures the occurrence, applies the reviewed fields, and either creates or updates through the command layer, so every event the product creates has a link, a conflict baseline, and external-deletion tracking.

**Confirmation is owed where something leaves the device.** Two refinements, neither a weakening:

- A command that will not reach Apple Calendar does not ask about it. Moving a plan with no linked event writes nothing outward, and asking "may I change your calendar?" about it is a question with no subject — one the user learns to dismiss unread, which is how a confirmation stops being one. `commit_occurrence` is unconditional, because it always creates.
- A Hearth surface that has already put the sentence in front of the user may hand that answer down, through `HearthCalendarStack.reviewed(reason, task)`. The ticket is single-use, cleared however the task settles, and lives in the calendar surface's closure — the agent's tools reach `stack.commands` and never this. The kernel's own `confirmation_required` tier is upstream and untouched: a model asking for a calendar write is still parked until a person answers.

**Spoken assent is still not approval.** `reviewed` is a button, pressed by a person, in Hearth.

A receipt reports what happened, not what was attempted. If Hearth's record saved and the calendar write failed, the receipt says exactly that.

Any future intelligence reaches Hearth through this layer or it does not reach Hearth.

## 12. Layer 6 — Surfaces

Conversation, voice, Tending, the Gathering, notifications, the calendar, person views, the Memory Book, and the rest of the app.

Surfaces render and collect. They do not own truth, and they are not where a capability lives. The rule from `docs/VISION.md`: a capability that exists only as a screen is a capability the user has to remember to go and use.

---

# Part III — Agency and proactivity

## 13. Consequence tiers

**CURRENT.** Different actions carry different consequences, and one confirmation model for all of them is either too heavy to use or too light to trust. Hearth already tiers them, and the tiers are enforced by the kernel rather than requested in a prompt:

| Tier | Policy | Examples | Where offered |
|---|---|---|---|
| Low | `read` | Retrieve context, resolve a person, check availability | Wherever the user is |
| Local, reversible | `local_reversible` | Keep a fact, correct a belief, draft a plan, open a memory for review | Remembering: anywhere. Proposals: where planning is what the screen is for |
| External consequence | `confirmation_required` | Commit, move, cancel, unlink, resolve a conflict on a real calendar event; send a reply the user has approved | Only where the object is in front of the user |

Sending an email is the first external consequence that is not a calendar write, and it
carries a second gate rather than a wider tier. The kernel parks it like any other
`confirmation_required` action; `js/domain/email-reply.js` then refuses it unless a person
has approved the exact words currently in the draft, bound to that version by a content
fingerprint. Editing makes the earlier approval stale by construction. Answering a
confirmation prompt is not reading a message, so the two gates are not interchangeable and
neither substitutes for the other.

Two rules that do not bend:

- **Spoken assent is not approval.** A `confirmation_required` action is held until a person answers it in Hearth. The model cannot approve its own action, and the approval path is deliberately not reachable from the conversation.
- **The user must be able to see what they are approving**, which is why external writes are screen-scoped and remembering is not. The allowlist's subject is *action*: remembering changes nothing in front of the user, writes nothing off the device, and is reversible. Scoping it to the screen would only mean Hearth forgets what it was told while the user was standing somewhere else.

Trust is earned progressively. New capabilities enter at the tier their consequences justify, and a tier is never widened as a convenience.

## 14. Proactivity

The old shape — context, rule, notification — is not wrong, but it is too small to be the whole intelligence.

> Life Model → interpretation → noticing what may matter → reasoning → deciding whether anything should happen → choosing the moment and the channel

Available outputs include **saying nothing**, holding it until the user next talks to Hearth, updating context quietly, surfacing in Tending, including it in the Gathering, sending a notification, asking a question, or preparing a plan.

The standard: surface something when the expected value of the interruption exceeds its cost. Weighed against importance, recency, urgency, confidence, relationship significance, existing plans, whether the user already knows, whether there is anything useful to do, and how much Hearth has asked of them lately.

**Do not build architecture that assumes a detected condition becomes a notification.** A notification is one channel.

### 14a. What is built — explicit-state noticing

**CURRENT**, as of 2026-08-24. The first slice of the loop above exists, deliberately narrow:

> canonical life context → `notice()` → OpportunityCandidate → `evaluate()` → Tending

`js/domain/opportunity.js` holds both halves and nothing else does. Its properties are the point:

| Property | How it is held |
|---|---|
| **Read-only** | An opportunity is a projection, not a record. There is no opportunity store, nothing to migrate, and nothing to keep in step. Running noticing cannot change canonical state. |
| **Derived identity** | A candidate's id is a hash of its kind, its people, and its evidence ids. The same evidence is the same opportunity, so repeated scans deduplicate with no bookkeeping. |
| **Explicit dates only** | Only `occurredOn` — the structured date the agent already recorded — is read. No text is parsed for dates and no deadline is manufactured from a vague sentence. |
| **Stated confidence only** | A note recorded as `uncertain` never becomes a date. A hedge stays a hedge. |
| **Expiry by construction** | Noticing reads `current()`, so corrected, superseded and expired notes produce nothing. A passed date produces nothing. There are no stale opportunity records because there are no opportunity records. |
| **Resolution** | A plan already made with that person before the date, or something already owed to them, discards the candidate — and the candidate says which, so silence is explainable. |
| **Tending is the ceiling** | `ATTENTION` is a frozen object with exactly three values: `discard`, `background`, `tending`. There is no notification value to pass, which is the enforcement rather than a convention. |

What is surfaced is the user's own sentence with its date — "Ryan — Moving to Seattle", "Coming up · Next week". Hearth does not say what to do about it. Deciding that someone moving away is an occasion to visit would be interpreting what Hearth did not hear, and the row is deliberately the fact handed back rather than a recommendation.

**The model has no part in deciding.** Noticing and attention are wholly deterministic. A model may phrase a candidate; promotion between attention levels is application policy and stays that way.

**V1 resolution semantics, and they are provisional.** A candidate is treated as resolved when an active plan with that person falls before the date, or something is already owed to them by then. That is a useful first approximation and not a permanent claim: an unrelated appointment that happens to involve Josh does not really mean "see Josh before he moves" has been taken care of. Richer semantic resolution is future work and is deliberately not attempted here.

## 9b. Composed person retrieval

**CURRENT**, as of 2026-08-25. §9 says retrieval should be targeted, bounded and progressive. For questions about one person that is now one call rather than five.

`get_person_context` composes seven canonical domains and returns roughly a kilobyte:

| Domain | Included when | Excluded when | Bound |
|---|---|---|---|
| Person | always | archived / not found (throws) | one record |
| Life context | `current()` for that person | corrected, past `validUntil`, aged-out observation | 8 |
| Interactions | contact actually happened | — (newest first) | 3 |
| Plans | not done, that person | completed | 4 |
| Commitments | unresolved | kept or let go | 4 |
| Memories | that person | — | 4 |
| **Opportunities** | **`tending`, that person** | **`background`, `discard`, resolved, expired** | **3** |

The last row is what was added, and the reason it was added is not the round trip it saves. `get_current_opportunities` fills its cap with whoever's date is soonest **across everyone**, so a model compensating for the missing field could ask about Josh and be handed three other people — the person actually being asked about falling out of the answer. `surfaced({ personId })` narrows before capping. Proven in `tests/person-context-retrieval.mjs`.

Three properties hold across the whole composition:

- **The domains stay distinct.** "He said he is moving", "you owe him photos", "you have dinner tonight" and "Hearth thinks this is timely now" are four different kinds of claim. Flattening them into one list of sentences would lose exactly what the user relies on.
- **Current means current.** Every domain uses its own store's notion of still-true. A correction propagates to the composed read and to the opportunity derived from it, and the superseded version appears nowhere.
- **Attention is not bypassed.** A `background` candidate stays invisible here as everywhere. The underlying fact remains legitimate context — it is something the user said — but Hearth's judgment that it is *timely* is withheld, because it has decided it is not.

**Person is the first slice, not the root.** The composition lives in one tool handler over canonical stores; nothing about it assumes all useful context begins with a person. Time-, event- and situation-scoped retrieval can be added beside it without replacing it.

**Not built:** there is no way to enumerate plans without an id. `get_plan` and `get_occurrence` take identifiers, and `get_person_context` takes a person — so a question about the week ahead can reach commitments and opportunities but not the user's own plans. See §9c.

## 9c. The ways in

**CURRENT**, as of 2026-08-26. Bounded reads, one canonical life model. They are entrances, not intelligences — each one composes or ranges over the same stores every surface reads.

| Question | Read | Scoped by |
|---|---|---|
| **Who?** | `get_person_context` | one resolved person |
| **When?** | `get_scheduled_occurrences` | a requested time window |
| **Which person?** | `list_people` | filters over canonical records — see §15 |
| **What deserves attention?** | `get_current_opportunities` | deterministic attention policy |
| **What do I owe?** | `get_open_commitments` | unresolved obligations, optionally by due date |
| **What about me?** | `get_self_context` | the self model — the user is not a Person in Hearth |
| A specific known thing | `get_plan`, `get_occurrence`, `get_recent_interactions` | an identifier, optionally a period |

The row that was missing longest is **which person?**, and its absence had the same shape as the missing **when?** row before it: every read needed an identifier, and naming one is exactly what somebody asking "who haven't I seen in a while" cannot do. It was forbidden by §15 until the owner reversed that on 2026-08-26; the reversal and the boundary that replaced it are recorded there.

`docs/architecture/retrieval-contract.md` holds the full contract — the hierarchy, every question class, the rules every read obeys, and the known gaps. It is written to be read during live-model tool-selection work, so that a wrong tool choice can be told apart from a missing tool.

Until 2026-08-25 the second row did not exist, and its absence had a precise shape: every route into a plan required an occurrence id, a plan id, or a person — and naming one of those is exactly what somebody asking "what have I got on this week" cannot do. Hearth held the dinner, dated and canonical, with no way in.

`get_scheduled_occurrences` ranges over **Occurrences, not `PLANS`**. §"The plan / occurrence relationship" makes the Occurrence canonical for the activity itself, so ranging over it means a dinner and its Tending workflow can never be returned as two evenings. That is a property of what is being queried rather than a filter applied afterwards.

The store owns the state rules, and `js/domain/occurrence.js` › `scheduled()` is the exact complement of `interactions()`: one filters `occurredAt === null` and answers *what is standing*, the other filters `occurredAt !== null` and answers *what happened*. Between them they partition the store, so no caller has to decide which of two answers to believe. Cancelled is excluded — letting a plan go is the user saying it is not happening. An occurrence with no `startDate` is an intention without a time and is reachable through its person instead.

**The window is the model's; what is current is not.** The model works the period out from today's date and the local time it is given each turn. Whether something is cancelled, past or still standing stays with the store. There is no `now` argument, here or in any other read.

Bounds: a window of at most two months, at most 25 results, default 10. "What have I got this year" is refused, because it is not a question with a usefully bounded answer.

**Broad questions compose these reads rather than needing a new one.** "What should I focus on this week?" is answered by asking for the week's occurrences, the open commitments and the current opportunities **in a single model round** — three deterministic local reads, one model → tools → model boundary. Verified in `tests/scheduled-retrieval.mjs`. No focus engine exists and none is needed: the domains stay semantically distinct and the model reasons over them.

**Not built.** Person + time in one call ("what do I have with Jamie this week") requires two reads today. Left as composition rather than a widened API, because person retrieval is already strong and the entrances should stay orthogonal.

---

### 14c.---

### 14c. What is built — the same opportunities, reachable in conversation

**CURRENT**, as of 2026-08-25. Tending knowing something the conversation did not know was two Hearths, so the agent reads the *same projection* through one typed tool:

```text
              js/domain/opportunity.js
             notice() → evaluate() → tending
                        │
            ┌───────────┴───────────┐
            ▼                       ▼
      Tending rows           get_current_opportunities
   (js/app.js)               (read; js/integrations/hearth-agent-bridge.js)
```

One interpretation, one attention judgment, two consumers. Neither contains any deriving logic of its own, and `tests/conversational-opportunity.mjs` asserts the two sets are identical by id and order rather than merely similar.

Three boundaries make this safe to expose:

- **Only `tending` crosses the tool boundary.** `background` is Hearth deciding *not yet*, and a model that could read it could talk about it — which would turn a deliberate silence into a suggestion. The filter is applied before the model sees anything, and there is no argument that widens it.
- **No clock argument.** Relevance is computed against the application's own time. A `now` parameter would let a model ask what deserves attention on a date of its choosing, which is the same bypass in a different shape.
- **Read only.** No tool promotes, dismisses, resolves, snoozes or schedules an opportunity, and none exists to be added by accident. The model may use what it is handed when answering; it cannot change what Hearth thinks.

The model receives who, what it was told, the date, how far off it is, and the canonical note ids — so it can correct the fact if the user says the plan changed. It does not receive fingerprints, mutation ids, internal hashes, or the attention tier. Developer tracing knows more; the model does not need to.

### 14d. What is built — one attention model over six sources

**CURRENT**, as of 2026-09-09; the sixth source added 2026-09-11 (Phase 15). Noticing (§14a) answered "has a dated fact become timely". It could not answer the question Tending actually asks, because other things also deserved a place on that screen and each had its own idea of what mattered:

> commitments · upcoming occurrences · plans that went by unanswered · opportunities · pending external proposals · an unwritten day
> → `js/domain/attention.js` → one ordered list → Tending · morning brief · notification seam

A plan that went by is the same occurrence as an upcoming one, asked a different question after its end — never both at once. It is never banded by its date, so it cannot become "overdue"; it is asked for a fortnight, two at a time, and never notified.

`opportunity.js` is unchanged and is now one of five candidate generators. Attention calls its `surfaced()` rather than re-deciding relevance, so the row on Tending and the projection behind it cannot disagree about the same fact — and the attention horizon deliberately does not apply to it, because that layer already applied its own.

| Property | How it is held |
|---|---|
| **Derived, like noticing** | An attention item is a projection. Identity is `source:sourceId`, so recomputation is idempotent by construction and repeated launches produce no second prompt. |
| **One persisted thing** | `hearth_attention_v1` holds a dismissal, a delivery and a viewing — the three facts about the conversation between the user and Hearth that cannot be recomputed from their life. Nothing derived is written beside them. |
| **Arithmetic, not judgment** | A frozen base-per-source table plus a frozen band-per-nearness table, one bonus for the user's own word, one penalty for having been seen. No model is asked whether to interrupt somebody. |
| **Resolution is an absence** | A completed commitment, a cancelled occurrence, an answered "did it happen?" and an answered proposal simply stop generating a candidate. There is no resolve transition to forget to call. |
| **Dismissal is versioned** | A dismissal is keyed to the item *and* to a fingerprint of what makes it that version, so an unchanged thing stays dismissed and a rescheduled one is genuinely a new question. |
| **Delivery is the narrower permission** | `NOTIFIABLE` is a frozen set — commitment, proposal, Journal invitation — smaller than the set that may reach Tending. Opportunities are absent on principle; occurrences because the gentle-reminder queue has warned before a confirmed plan since long before this; outcome questions because nothing about last week's dinner is worth waking anybody for. |

The morning brief is `surfaced()` with a floor and a cap, not a second engine, which is why it cannot disagree with the rows beneath it. A quiet day is allowed to be quiet.

The delivery seam feeds the existing gentle-reminder queue in `js/app.js` rather than replacing it, so quiet hours, pacing and the weekly limit still apply on top. Two restraints in series, and the one in `attention.js` is the stricter.

### 14b. What is not built, and is not authorized by 14a

**FUTURE.** Named so a later reader can tell a decision from an omission:

- **Proactive notification *of an opportunity*.** Still not built, and the enforcement is unchanged: `ATTENTION` is frozen with no notification value, so there is nothing to pass. Phase 09 built a delivery seam for other sources (§14d) and deliberately left this one out — something Hearth merely noticed is not asking for anything, and waking somebody for it would be Hearth deciding a fact it was told once outranks whatever they were doing.
- **Background opportunities in conversation.** Deliberately unreachable, see §14c. A question about one particular person that happens to touch a fact Hearth is holding quietly should eventually be answered through broader cross-domain retrieval — the future Life Index — and never by letting the opportunity API step around attention.
- **A background scheduler.** Noticing runs when something asks it to. Nothing runs it while the app is closed, which is sufficient while Tending and conversation are the only consumers and becomes the blocker the moment they are not.
- **Snooze.** Dismissal exists as of Phase 09 (§14d) and carries the persistent state this bullet anticipated. Snooze does not: "remind me on Thursday" is a scheduled thing, and nothing runs while the app is closed, so it would be a promise Hearth could not keep.
- **Learned relationship behaviour.** No cadence, no expected contact frequency, no per-person importance, no "overdue". A stated fact becoming timely is not an invented expectation, and that boundary is enforced in `tests/opportunity.mjs`, which fails if those concepts appear in the source at all.
- **Behavioural or external opportunity generation.** Calendar contents, location, patterns of use, and social context generate nothing. The candidate shape carries `evidence` and `provenance` so other evidence classes can be added later without a new intelligence architecture — that is a shape, not a licence.
- **Adaptive timing.** The relevance lead is one fixed window for every kind of event. Choosing a different lead per event kind would mean deciding what each kind of life event deserves, which is the inference this layer will not make.

`docs/FEATURE-MAP.md` records four `blocked` rows constituting the unbuilt "Learn" direction. They remain blocked. The 2026-08-24 ruling that permitted 14a turned on a distinction that leaves them untouched: Hearth may reason from high-confidence explicit canonical state, and may not infer relationship behaviour.

---

# Part IV — Working rules

## 15. What this document does not authorize

Reading this file is not approval to write any of the following, and each has been specifically named because it is the tempting move:

- an empty `LifeModel` or `LifeModelManager` with no caller
- a placeholder tool registry alongside the working one
- protocol or interface layers with a single implementation and no second use
- a fake AI service, mock intelligence, or stub provider
- a rewrite of any functioning feature because this document renamed the concept it implements

Align doctrine, then inspect the architecture, then decide what changes. In that order.

### Intentionally unimplemented after the substrate pass

Named so that a later reader can tell a decision from an oversight:

- **Goal.** "I want to spend more time with my family" is a statement about the user, not a person, and every near-term use is served by a preference or a series of plans. Building it now would create a store with no writer and no reader. Revisit when proactive intelligence needs something to weigh candidates against.
- **Relationship as a record.** `person.cat` is still a display category with no direction, start, or history. Aliases closed the resolution gap it was standing in for; the record itself has no second reader yet.
- ~~**Cross-domain "what changed recently".**~~ **Reversed by the owner, 2026-08-26.** This read "retrieval is per-person and per-kind; there is no ranking of who deserves attention, and there will not be one". It was written to protect a real thing and drawn one step too wide. The thing it protects is that Hearth must not hold an opinion about how often somebody should be seen and must not measure the user against it. What it also blocked was a *factual* question the user can plainly ask — "who haven't I seen since June", "who am I forgetting to get back to" — whose answer is a person, and which Hearth held every record needed to answer and had no entrance for.

  `js/domain/people-query.js` is that entrance, and the boundary now sits where the real risk is rather than one step short of it:

  - **Filters over canonical records, and no expectation anywhere.** Nothing knows a cadence, an expected frequency, a per-person importance or an "overdue" relationship. `least_recent_contact` orders by a date the user's own records contain and never compares it against a standard, because Hearth has none to compare it against. Guarded as source in `tests/people-query.mjs` the way `tests/opportunity.mjs` guards noticing.
  - **Silence is not evidence, and this is the load-bearing rule.** Somebody with no interaction record is not the person the user has neglected longest; they are somebody Hearth was never told about. They return in a separate `neverRecorded` list carrying no date and no day count, so nothing downstream can turn an absence of data into an accusation. Sorted into one list they would rank first, and Hearth would produce a fluent, confident sentence about a year of neglect built out of nothing.
  - **`needs_attention` is what is concretely pending, never what is quiet.** A person appears only when something dated is genuinely outstanding — an unresolved commitment, an occurrence still standing. Being quiet qualifies nobody. What Hearth *noticed* on its own remains `get_current_opportunities` and its attention policy; re-deriving that judgment in a filter would be the second attention engine §14c warns about.

  `docs/PRODUCT.md` still governs the surface: the product shows one person at a time and does not display people ranked against each other. This is a retrieval capability answering a question the user asked, not a leaderboard.

  See `docs/architecture/retrieval-contract.md` for the full contract.
- **Record-scoped revisions.** Revision is screen-scoped; the session working set covers staleness in practice, as session memory rather than a kernel guarantee.
- ~~**Durable observability.**~~ **Built, 2026-08-24. Completed, 2026-08-30.** `js/agent/dev-trace-store.js` keeps the operational skeleton of a turn past the tab — tools, kernel verdicts, canonical record ids, latency, tokens — and structurally refuses tokens, credentials and free-text arguments. Disabled by default, bounded by count and age, wired into `HearthIntelligence.send` and reachable at `HearthAgentInspector.devTrace`. `js/agent/turn-trace.js` remains the in-memory stage log for the current tab; the two are complementary rather than duplicates.

  A logical turn is now measurable end to end: per model call, which model answered and what it reported using (input, cached input, output, reasoning); per tool call, its place in the sequence, its duration, its outcome and the size of what it returned; per turn, the context decomposed into core, session, retrieved and tool descriptors, latency split into model, tool, retry and remainder, the canonical records created, corrected and reverted, and a cost traceable to a named pricing version. `js/agent/turn-cost.js` is the single home for a price and ships holding none. `HearthAgentInspector.devTrace.describe()` prints one turn.

  **A turn is not a model call.** Four passes over one sentence is one turn costing four calls, and every total says so — context sizes are reported as `finalRequest`, `cumulative` and `unique` rather than as one ambiguous figure, because each call re-sends the instruction, the transcript and the whole tool set. **Unavailable is not zero** — a provider that did not report caching is recorded as `null`, never as a turn that used none, because only the first can be known to be unpriceable. **A cost keeps its own evidence** — the usage, the exact rates, and a `rateSetId` fingerprinting the rate table, so an estimate stays reproducible after the active price list changes. Graded by `tests/turn-observability.mjs`.
- **Proactive evaluation.** ~~No judgment step.~~ **Partly built, 2026-08-24** — see §14a. Noticing and a deterministic attention policy exist for dated explicit life context, reaching Tending only. *Notification* generation is untouched and remains condition → queue → cap: nothing in the proactive path can reach it.

## 16. Questions for the harness audit

Answered in `docs/audits/life-model-harness-audit.md` and, for the substrate pass that followed it, in `docs/audits/substrate-completion.md`. The remaining open questions are §15's intentionally-unimplemented list.

## 16b. Where each store actually appears

`docs/architecture/surface-contract.md` records, for every canonical store, who writes it, who reads it, **which surface a user sees it on**, whether it is backed up, and how a correction works.

It exists because of a specific failure. Life context was built, tested, whitelisted for the agent, and documented in three places as visible on the person's page — and was rendered into an element carrying `display:none`. Every test passed. Nobody ever saw a note, so nobody could correct one. A store with no surface is a store the user cannot correct, and adding a row to that file is part of adding a store.

## 17. Relationship to the rest of `docs/architecture/`

`overview.md`, `data-model.md`, `persistence.md`, `navigation.md`, and the ADRs describe a **future-native SwiftUI rebuild** and remain Proposed. This document describes **conceptual architecture for both tracks** and is approved as direction.

Where they conflict, this document governs the concept and they govern the proposed native implementation of it. `docs/STATUS.md` records the authority order.

## 18. Final principle

> Deterministic software holds what is true. The intelligence decides what is worth saying about it.

Neither can do the other's job, and every architecture question in Hearth is easier once you decide which one you are looking at.
