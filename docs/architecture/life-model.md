# The Life Model and the Intelligence Layers

**Status:** Approved architectural direction
**Authority:** Source of truth for Hearth's conceptual architecture — the Life Model, the layer separation, the tool boundary, provenance, temporal state, and agency tiers.
**Applies to:** Both tracks. Unlike the rest of `docs/architecture/`, this document is not future-native-only: it governs the direction of the current browser implementation as well as any later native rebuild.
**Does not decide:** what is built. That is `docs/FEATURE-MAP.md` and the code.
**Last reviewed:** 2026-08-16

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
| People | `fireside_people` in `js/app.js` | Array of objects; `details` is an array of plain strings |
| Memories | `fireside_memories_v1` › `window.HearthMemories` | Canonical, versioned, verified writes, one record |
| Plans | `hearth_occurrences_v1` › `js/domain/occurrence.js` | Canonical, versioned, injected storage, migrated from `PLANS` |
| Calendar link | `hearth_calendar_links_v1` › `js/domain/calendar-link.js` | Own record, identity on external event id, ten sync states |
| Facts, preferences, life events | `hearth_life_context_v1` › `js/domain/life-context.js` | Provenance, active/superseded, correction trail |
| Groups | `hearth_groups_v1` | Versioned, explicit membership |
| Commitments / follow-ups | `fireside_commitments` and Tending state in `js/app.js` | Legacy array |
| Events | `fireside_events` | Legacy array, read by look-back, memories, and backup |

The three modules under `js/domain/` are the shape the rest should move toward: one record, versioned, injected storage, testable without a browser, with a header explaining why it exists. The legacy arrays in `js/app.js` are not that.

**Do not "fix" this by writing a `LifeModel` class over the top of it.** A facade over eight inconsistent stores is a ninth store. Whether and how these consolidate is a question for the harness audit, not a doctrine decision.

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

## 6. Temporal state is first-class

**DIRECTION.** Hearth exists inside a continuously changing life. The model must distinguish: past, present, future, planned, tentative, scheduled, completed, cancelled, overdue, recurring, unresolved.

These questions are the acceptance criteria for the temporal model:

> "When did I last see Ryan?" · "Who haven't I seen recently?" · "What am I doing with Jamie next?" · "What did I say I'd do?" · "What changed recently?"

**CURRENT:** occurrences carry a seven-state plan model and a time-derived before/after; the calendar link carries ten sync states and `lastKnownExternalModificationDate` for conflict detection; life-context notes carry `occurredOn` for life events. There is no general answer to "what changed recently" across the whole model, and no interaction history as a first-class record.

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

**CURRENT:** the harness exists and is closed. `js/agent/agent-kernel.js` validates tool schemas, enforces a policy per tool, checks context revisions, and holds confirmation-required calls. **No language model has ever driven it.** No realtime transport is attached to a live provider in this repository, and the resting state of the agent — disabled without both a transport and a current-version consent — is intended, not a gap.

What that means for anyone reading a test result: the life-context lifecycle is verified by driving the tools directly. Whether a model proposes good notes, resolves the right person, and declines to keep filler is **entirely unverified**.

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

**CURRENT:** roughly two dozen typed tools are registered in `js/integrations/hearth-agent-bridge.js` across reads, remembering, proposals, and external writes. Every one has a JSON schema the kernel validates and a policy the kernel enforces.

### The command layer is not optional

**CURRENT.** Every mutation — a tap in Tending, a time chosen in a Gathering, a sentence said to the agent, a notification action — passes through `js/commands/hearth-commands.js`. The agent gets no shortcut around the app. There is no tool that writes to a calendar directly, and the command layer refuses outright when no confirmer is wired, so a missing gate fails closed rather than becoming a silent permission.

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
- a migration of working stores toward a unified model, in advance of the audit that decides whether to
- a rewrite of any functioning feature because this document renamed the concept it implements

Align doctrine, then inspect the architecture, then decide what changes. In that order.

## 16. Questions for the harness audit

Open, and deliberately not answered here. See `docs/audits/vision-migration-audit.md` §G for the full list with the reason each one matters.

## 17. Relationship to the rest of `docs/architecture/`

`overview.md`, `data-model.md`, `persistence.md`, `navigation.md`, and the ADRs describe a **future-native SwiftUI rebuild** and remain Proposed. This document describes **conceptual architecture for both tracks** and is approved as direction.

Where they conflict, this document governs the concept and they govern the proposed native implementation of it. `docs/STATUS.md` records the authority order.

## 18. Final principle

> Deterministic software holds what is true. The intelligence decides what is worth saying about it.

Neither can do the other's job, and every architecture question in Hearth is easier once you decide which one you are looking at.
