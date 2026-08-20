# The Life Model and the Intelligence Layers

**Status:** Approved architectural direction
**Authority:** Source of truth for Hearth's conceptual architecture — the Life Model, the layer separation, the tool boundary, provenance, temporal state, and agency tiers.
**Applies to:** Both tracks. Unlike the rest of `docs/architecture/`, this document is not future-native-only: it governs the direction of the current browser implementation as well as any later native rebuild.
**Does not decide:** what is built. That is `docs/FEATURE-MAP.md` and the code.
**Last reviewed:** 2026-08-19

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
| Groups | `hearth_groups_v1` | Versioned, explicit membership |
| Commitments / follow-ups | `fireside_commitments` › `js/domain/commitment.js` | The same array Tending renders, with kind, `completionEffect`, `owedToPersonId`, `dueAt`, provenance |
| Events | `fireside_events` | Legacy array, read by look-back, memories, and backup |
| The user themselves | `hearth_self_v1` › `js/domain/self-model.js` | A name they chose and sentences they said about themselves, with source and time. Deliberately not a mirror of the person schema: no occupation field, no goals list, no inferred interests |
| The Hearth they named | `hearth_persona_v1` › `js/agent/hearth-persona.js` | Name, manner as an instruction sentence, voice |
| Identities Hearth can recognise | `hearth_contact_directory_v1` › `js/integrations/apple-contacts-provider.js` | A searchable index, not a roster. Nobody in it is a Hearth Person |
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

`js/domain/plan-bridge.js` keeps them in step. It is idempotent by `legacyPlanId`, writes nothing when nothing differs, and runs at boot and on every `state:plans` event. Its three rules:

- While a plan has no calendar event, the plan is where the user edits and the occurrence follows it.
- Once it has one, the calendar owns schedule facts, so the occurrence's time is projected onto the plan rather than overwritten by it.
- The workflow state always follows the plan, because Tending is where the user says what happened.

Two consequences worth stating plainly. A plan whose occurrence has been removed is **never rebuilt** — occurrences are cancelled rather than removed, and the single exception is the sync coordinator confirming an event was deleted in Apple Calendar, which is the user letting the plan go. And `plan.occurrenceId` now means "has a canonical record", not "is on the calendar"; the second question is `links.forOccurrence(id).externalEventIdentifier`.

### Interaction

**CURRENT.** A completed interaction is an Occurrence that actually happened, not a separate entity. `occurredAt !== null` is the whole definition, and it is what "when did I last see Ryan" is answered from.

- An interaction requires no prior Plan. "I ran into Ryan after church" is created directly, with no `startDate`, so it is invisible to `linkable()` and can never reach a calendar. No fake plan is invented to satisfy a schema.
- `channel` is `in_person` · `phone` · `video` · `text` · `other` · **null**. Null is a real and common answer meaning contact happened and Hearth does not know how. A channel-specific question excludes unknown channels; a general one includes them. Hearth never promotes unknown contact to "saw".
- A plan closed as "didn't happen" reads as cancelled, never completed, so Tending's honest answer never becomes evidence that two people met.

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

**CURRENT.** The harness is closed and now has a loop above it. `js/agent/agent-kernel.js` validates tool schemas, enforces a policy per tool, checks context revisions, and holds confirmation-required calls. `js/agent/intelligence-runtime.js` orchestrates a conversational turn over it — the same loop text and, later, voice both run. `js/integrations/openai-responses.js` is the only file that knows a provider exists.

The intelligence is **disabled without both a configured endpoint and a current-version consent**, and that resting state is intended, not a gap. The credential lives on an endpoint the deployer runs; a key in a shipped client is a published key.

**No language model has ever driven it in this repository.** The runtime, the adapter, the tool whitelist and a fifteen-case evaluation suite are built and passing; the suite runs against a scripted model that emits the tool sequences a competent one would, over the real provider wire format. Whether a real model proposes good notes, resolves the right person, and declines to keep filler is **entirely unverified**, and the same suite grades it the moment an endpoint exists — the assertions are about the Life Model, not the wording, which is what makes them provider-agnostic.

Two properties the runtime adds above the kernel, both stronger than the prompt that asks for the same thing:

- **The model never receives a confirmation token.** It is stripped and held in the runtime's action record, so a model cannot replay, forge, or self-approve. "Spoken assent is not approval" becomes a property of the wiring.
- **Prose is never evidence.** Every call produces an action record carrying the kernel's own status, and the application renders from those. A tool call succeeding while the operation inside it fails is recorded as a failure, because that is the case where "saved" gets said about nothing.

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

**CURRENT:** 37 typed tools are registered in `js/integrations/hearth-agent-bridge.js` across reads, remembering, proposals, and external writes. Every one has a JSON schema the kernel validates and a policy the kernel enforces.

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
| External consequence | `confirmation_required` | Commit, move, cancel, unlink, resolve a conflict on a real calendar event | Only where the object is in front of the user |

Two rules that do not bend:

- **Spoken assent is not approval.** A `confirmation_required` action is held until a person answers it in Hearth. The model cannot approve its own action, and the approval path is deliberately not reachable from the conversation.
- **The user must be able to see what they are approving**, which is why external writes are screen-scoped and remembering is not. The allowlist's subject is *action*: remembering changes nothing in front of the user, writes nothing off the device, and is reversible. Scoping it to the screen would only mean Hearth forgets what it was told while the user was standing somewhere else.

Trust is earned progressively. New capabilities enter at the tier their consequences justify, and a tier is never widened as a convenience.

## 14. Proactivity

**FUTURE.** The old shape — context, rule, notification — is not wrong, but it is too small to be the whole intelligence.

> Life Model → interpretation → noticing what may matter → reasoning → deciding whether anything should happen → choosing the moment and the channel

Available outputs include **saying nothing**, holding it until the user next talks to Hearth, updating context quietly, surfacing in Tending, including it in the Gathering, sending a notification, asking a question, or preparing a plan.

The standard: surface something when the expected value of the interruption exceeds its cost. Weighed against importance, recency, urgency, confidence, relationship significance, existing plans, whether the user already knows, whether there is anything useful to do, and how much Hearth has asked of them lately.

**Do not build architecture that assumes a detected condition becomes a notification.** A notification is one channel.

None of this is built. `docs/FEATURE-MAP.md` records four `blocked` rows constituting the unbuilt "Learn" direction; they remain blocked pending an owner decision on whether learned per-person state differs meaningfully from the relationship scores Hearth forbids.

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
- **Cross-domain "what changed recently".** Retrieval is per-person and per-kind. There is no ranking of who deserves attention, and there will not be one — see `docs/PRODUCT.md`.
- **Record-scoped revisions.** Revision is screen-scoped; the session working set covers staleness in practice, as session memory rather than a kernel guarantee.
- **Durable observability.** The turn trace is in-memory and dies with the tab, which is right for privacy and insufficient for supporting a bad answer from yesterday.
- **Proactive evaluation.** Notification generation remains condition → queue → cap, with no judgment step.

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
