# Hearth Product Decisions

> **Future-native planning reference:** This imported decision set does not override accepted decisions in `docs/DECISIONS.md` or verified current behavior.

**Status:** Foundation  
**Authority:** Approved product-decision register  
**Applies to:** Product strategy, feature specifications, UX, language, architecture, implementation, QA, and agent coordination  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-17

---

## Legacy reference standard

The existing Hearth prototype and prior approved designs are evidence of product learning, not a design ceiling.

For every legacy pattern, the responsible agent must determine whether to:

- preserve it because it remains the best solution
- improve it while preserving the validated user outcome
- merge it into a clearer system
- replace it with a better native iOS pattern
- defer it with explicit approval
- reject it with a documented reason
- classify it as an obsolete duplicate

Legacy behavior must not be followed rigidly when a better solution improves:

- product clarity
- emotional safety
- accessibility
- native iOS behavior
- maintainability
- privacy
- performance
- information architecture
- visual coherence
- long-term product quality

At the same time, no validated product capability may disappear silently.

The requirement is to preserve validated value, not legacy implementation or appearance.

---

## 1. Purpose of this document

This document records approved Hearth product decisions.

It exists to prevent:

- repeated debates over settled questions
- accidental reintroduction of rejected language
- agents silently choosing different interpretations
- legacy behavior being treated as current product truth
- contradictory feature specifications
- architecture or UI decisions drifting away from approved product intent

A decision recorded here remains in force until it is explicitly superseded.

---

## 2. Decision status

Every decision must use one of these statuses:

### Approved

Current source of truth.

### Approved with conditions

Current source of truth, subject to stated constraints.

### Experimental

May be tested, but is not yet foundational.

### Superseded

No longer current. The replacing decision must be named.

### Rejected

Explicitly not approved.

### Unresolved

Requires a future explicit decision.

Agents must not treat Experimental or Unresolved decisions as Approved.

---

## 3. Decision record format

Each decision should include:

- identifier
- title
- status
- decision
- rationale
- affected areas
- constraints
- supersedes
- superseded by
- evidence or source
- date

---

# Product identity

## PD-001 — Core product promise

**Status:** Superseded 2026-07-27 — see `docs/DECISIONS.md`, "Hearth is positioned around mental load, not relationship drift"

**Decision**

Hearth carries the mental load that the world throws at you, so you have more room to show up.

`docs/PRODUCT.md` is the single source of truth for positioning; this entry records the decision, not the wording.

**Superseded wording**

> Hearth helps people show up for the people they love, at the right time.

**Rationale**

The product exists to close the gap between caring and having the room to act. The earlier promise named the symptom — drift — rather than the cause, and implied the gap was a failure of attention rather than a limit of capacity.

**Affected areas**

- product strategy
- onboarding
- marketing-adjacent product copy
- feature prioritization
- AI behavior
- success metrics

**Constraints**

Do not expand the promise into guarantees about relationship quality, emotional outcomes, or reconciliation.

**Date**

2026-07-17

---

## PD-002 — Product category

**Status:** Amended 2026-08-16 — see `docs/DECISIONS.md`, "Hearth is a persistent personal life intelligence"

**Decision**

Hearth is a persistent personal life intelligence, built iOS-first. Relationship care is its first and best-developed domain.

It is not a CRM, task manager, social network, dating app, therapy replacement, or surveillance system. It is also not a relationship reminder app, a notification engine, a relationship tracker, a calendar wrapper, or a chatbot.

**Amended wording**

> Hearth is an iOS-first relationship-care product.

The category was too small. Every exclusion above still holds; the amendment widens what Hearth is, not what it is allowed to become. See `docs/VISION.md`.

**Rationale**

These categories introduce the wrong incentives, language, and UI patterns.

**Affected areas**

- product positioning
- architecture
- UI
- feature approval
- analytics
- notifications

**Date**

2026-07-17

---

## PD-003 — Depth over breadth

**Status:** Approved

**Decision**

Hearth is designed around a small number of meaningful relationships.

**Rationale**

The product’s value depends on depth, memory, and context rather than network size.

**Affected areas**

- onboarding
- Contacts
- recommendation logic
- My Folks
- pricing
- AI context
- data model

**Constraints**

The exact number of people supported in V1 remains unresolved.

**Date**

2026-07-17

---

# Core product areas

## PD-004 — Core product areas

**Status:** Approved with conditions

**Decision**

Hearth’s product responsibilities include:

- Hearth
- Tending
- My Folks
- Tales
- You

**Rationale**

These areas represent distinct user needs: reflection, action, people, memory, and control.

**Affected areas**

- navigation
- information architecture
- feature specs
- design system
- state restoration

**Conditions**

The exact bottom-navigation arrangement may change, but none of these responsibilities may be silently removed. It did change on 2026-09-09: see `docs/DECISIONS.md` › "Hearth's four primary places are Tending, My Folks, Tales and Plan". You is no longer a tab; everything it carried is preserved in a Settings presentation.

**Date**

2026-07-17

---

## PD-005 — My Folks

**Status:** Approved

**Decision**

Use **My Folks** as the people-centered product area.

**Rationale**

The term is warmer and less mechanical than Contacts, Circle, or People database.

**Affected areas**

- navigation
- people list
- onboarding
- person profiles
- product language

**Rejected alternatives**

- Circle
- Contacts
- Relationship list
- Network

**Date**

2026-07-17

---

## PD-006 — Tales

**Status:** Approved

**Decision**

Use **Tales** as the broader living-memory library.

Tales includes or supports:

- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- search
- rediscovery
- resurfaced memories

**Rationale**

Tales is broader than an archive and more human than a generic library.

**Affected areas**

- navigation
- memory architecture
- search
- resurfacing
- product language

**Constraints**

Tales must use the same authoritative memory system as person profiles and Memory Books.

**Date**

2026-07-17

---

# Memory system

## PD-007 — Individual Memory Books

**Status:** Approved

**Decision**

Every intentionally added person should have an Individual Memory Book.

**Rationale**

Hearth’s durable value comes from accumulated relational memory and context.

**Affected areas**

- My Folks
- person profiles
- memory data model
- Tales
- AI memory processing
- search
- backup and export

**Constraints**

Memory Books must not become surveillance dossiers or exhaustive interaction logs.

**Date**

2026-07-17

---

## PD-008 — Group Memory terminology

**Status:** Approved

**Decision**

Use **Group Memory**.

**Supersedes**

- Circle Book

**Rationale**

Group Memory is clearer and better aligned with how the feature is used.

**Affected areas**

- Tales
- memory creation
- group features
- search
- product language

**Date**

2026-07-17

---

## PD-009 — Shared Chapters

**Status:** Approved with conditions

**Decision**

Use **Shared Chapter** for a meaningful continuity structure connecting memories across people, time, or a shared experience.

**Rationale**

The feature supports richer narrative continuity than a folder or tag.

**Affected areas**

- Tales
- memory model
- groups
- search
- AI organization
- person profiles

**Conditions**

The exact model, creation flow, and AI role require a dedicated feature specification.

**Date**

2026-07-17

---

## PD-010 — Photos and video

**Status:** Approved with conditions

**Decision**

Photos and video are planned memory capabilities.

**Rationale**

Relational memory is not text-only.

**Affected areas**

- Individual Memory Books
- Tales
- Group Memories
- Shared Chapters
- permissions
- persistence
- storage
- accessibility

**Conditions**

The first-release limits, storage, compression, and video behavior remain to be specified.

Hearth stores an **app-owned durable copy** of any photo or video added to a memory. The source `PHAsset` identifier is retained only as a supplementary "view original" link and is never load-bearing for the memory itself. Whether the durable copy preserves original bytes as-is or creates a compressed/transcoded derivative, and exact size/format/duration limits, remain **PD-U07**, still Unresolved. The full storage pipeline (staged/atomic import, integrity verification, thumbnails, quotas, orphan cleanup, deletion) is defined in a media storage pipeline design specification, not yet an ADR.

**Date**

2026-07-17 (amended 2026-07-17)

---

# Core interaction

## PD-011 — Focused-person planning

**Status:** Approved

**Decision**

The primary weekly planning interaction uses one focused person card at a time.

**Rationale**

This reduces cognitive load and prevents Hearth from feeling like a relationship dashboard.

**Affected areas**

- Tending
- Hearth Gathering
- accessibility
- recommendation UI
- navigation

**Date**

2026-07-17

---

## PD-012 — Swipe right

**Status:** Approved

**Decision**

Swipe right means the user wants to make a plan.

**Affected areas**

- focused card
- gesture behavior
- accessibility labels
- animation
- QA

**Constraints**

An accessible button alternative is required.

**Date**

2026-07-17

---

## PD-013 — Swipe left

**Status:** Approved

**Decision**

Swipe left means **Not this week**.

It does not mean rejection.

**Rationale**

Hearth must preserve emotional safety and avoid dating-app semantics.

**Affected areas**

- focused card
- copy
- animation
- recommendation feedback
- accessibility

**Constraints**

The action must not lower a score, create guilt, or permanently remove the person.

**Rejected alternatives**

- Reject
- Skip person
- Not important

**Date**

2026-07-17

---

## PD-014 — Reach out now

**Status:** Approved

**Decision**

Use **Reach out now** for immediate user-initiated action.

**Affected areas**

- Tending
- person profile
- recommendation card
- external communication actions
- product language

**Constraints**

Hearth must not send meaningful communication without explicit user approval.

**Date**

2026-07-17

---

# Hearth Gathering

## PD-015 — Hearth Gathering name

**Status:** Approved

**Decision**

Use **Hearth Gathering**.

**Supersedes**

- Hearth Evening

**Rationale**

The experience is not limited to evening and should feel intentional without being rigid.

**Affected areas**

- Hearth
- notifications
- settings
- onboarding
- feature specs
- product language

**Date**

2026-07-17

---

## PD-016 — Weekly ritual language

**Status:** Approved

**Decision**

Avoid calling Hearth Gathering a **weekly ritual** unless explicitly requested for a specific context.

**Rationale**

The phrase can feel forced, overly ceremonial, or demanding.

**Affected areas**

- product language
- onboarding
- notifications
- feature descriptions

**Preferred language**

- weekly look-back and plan-forward
- weekly time to reflect and plan
- Hearth Gathering

**Date**

2026-07-17

---

## PD-017 — Hearth Gathering sequence

**Status:** Approved with conditions

**Decision**

The conceptual sequence is:

1. Arrive
2. Look back
3. Notice
4. Choose
5. Plan forward
6. Review
7. Finish

**Affected areas**

- user flow
- navigation
- motion
- state model
- QA

**Conditions**

The visible UI must not become a rigid numbered wizard unless the final design requires it.

**Date**

2026-07-17

---

## PD-018 — Completion affirmation

**Status:** Approved with conditions

**Decision**

Completion may show a warm full-screen affirmation.

**Rationale**

The user has made an intentional commitment to show up.

**Affected areas**

- Hearth Gathering
- motion
- accessibility
- Tending transition

**Conditions**

The affirmation must be:

- grounded
- brief
- dismissible
- non-gamified
- compatible with Reduce Motion
- followed by a clear destination

**Date**

2026-07-17

---

# Integrations and intelligence

## PD-019 — Capability versus permission

**Status:** Approved

**Decision**

Contacts, Calendar, Photos, video, notifications, AI, and groups are planned Hearth capabilities.

Each user’s permission to connect or enable them remains optional.

**Rationale**

Optional permission must not be misread as optional product intent.

**Affected areas**

- V1 scope
- architecture
- onboarding
- You
- permissions
- privacy
- fallback behavior

**Date**

2026-07-17

---

## PD-020 — Contacts behavior

**Status:** Approved with conditions

**Decision**

Hearth should let the user choose specific people from Contacts.

It must not import everyone automatically.

**Affected areas**

- onboarding
- My Folks
- duplicate handling
- permissions
- privacy

**Conditions**

Manual person creation remains available.

**Date**

2026-07-17

---

## PD-021 — Calendar role

**Status:** Approved with conditions

**Decision**

Calendar should help Hearth understand the week ahead and support realistic planning.

**Affected areas**

- Hearth Gathering
- Tending
- You
- recommendation logic
- permissions

**Conditions**

The exact read/write boundary remains unresolved.

No event may be created or modified without explicit approval.

**Date**

2026-07-17

---

## PD-022 — Calendar management location

**Status:** Approved

**Decision**

Calendar connection is managed from **You** after initial activation.

**Rationale**

The weekly planning flow should not repeatedly ask the user to connect Calendar.

**Affected areas**

- You
- Hearth Gathering
- onboarding
- settings
- permissions

**Date**

2026-07-17

---

## PD-023 — AI role

**Status:** Approved with conditions; amended 2026-08-16 — see `docs/DECISIONS.md`, "Hearth is a persistent personal life intelligence"

**2026-08-16 amendment.** The task list below is still a valid description of things the intelligence does. It is no longer a description of the intelligence's *role*. Hearth's direction is one conversational intelligence that interprets what the user says, retrieves the context it needs on demand, reasons, and chooses among deterministic tools — with tasks like these among them. Every condition below survives the amendment unchanged, and the requirement for deterministic safeguards is strengthened by it, not relaxed. **PD-U05** still gates any processing of real user data through a real remote provider. See `docs/VISION.md` and `docs/architecture/life-model.md`.

**Decision**

AI is a required intelligence layer within Hearth.

It may support:

- memory organization
- context extraction
- relevant resurfacing
- recommendation assistance
- editable action ideas
- conversation preparation
- reflection organization
- learning from correction

**Affected areas**

- memory system
- recommendations
- privacy
- architecture
- evaluation
- user controls

**Conditions**

AI must not:

- fabricate relationship history
- rank human worth
- claim emotional certainty
- make irreversible relational decisions
- send meaningful communication without review

Deterministic safeguards and fallback behavior are required.

AI tasks must be named, minimal-input, and structured (e.g., extract-important-date, extract-promise, suggest-memory-title, suggest-chapter, summarize-context, generate-outreach-idea), with validated structured output, provenance, and user correction. A task's fallback on failure or low confidence may legitimately be "no suggestion" or a manual workflow — it does not need to fabricate an alternative output. Feature work may be built and tested now against mock/deterministic fixtures. No processing of real user data through a real remote provider may proceed until **PD-U05** (provider, local/remote split, consent, retention, region, deletion, cost, evaluation) is separately approved.

**Date**

2026-07-17 (amended 2026-07-17)

---

## PD-024 — Group capability

**Status:** Approved with conditions

**Decision**

Hearth includes group planning, Group Memories, and Shared Chapters.

**Affected areas**

- groups
- Tending
- Tales
- person associations
- persistence
- navigation

**Conditions**

Group behavior must not replace person-centered care or create duplicate records.

**Date**

2026-07-17

---

# Navigation and visual direction

## PD-025 — iOS-first

**Status:** Approved

**Decision**

Hearth is iOS-first.

**Affected areas**

- interaction patterns
- accessibility
- architecture
- navigation
- design system
- platform scope

**Date**

2026-07-17

---

## PD-026 — No hover-dependent interaction

**Status:** Approved

**Decision**

Do not design hover-dependent interactions.

**Rationale**

Hearth is iOS-first.

**Affected areas**

- UI
- prototypes
- accessibility
- web-based design references

**Date**

2026-07-17

---

## PD-027 — Persistent bottom navigation

**Status:** Approved with conditions

**Decision**

Bottom navigation should remain persistent where appropriate.

**Affected areas**

- navigation
- safe areas
- full-screen flows
- modals
- layout

**Conditions**

Full-screen focused experiences may temporarily alter visibility when justified by the navigation specification.

**Date**

2026-07-17

---

## PD-028 — Visual character

**Status:** Approved

**Decision**

Hearth should feel:

- warm
- editorial
- spacious
- calm
- emotionally intimate
- native to iOS

**Avoid**

- bright corporate dashboards
- neon colors
- heavy shadows
- dense layouts
- excessive gradients
- overly rounded bubble interfaces
- Android-specific patterns
- desktop hover patterns

**Affected areas**

- design system
- components
- motion
- layout
- branding

**Date**

2026-07-17

---

## PD-029 — Hearth spark

**Status:** Approved

**Decision**

Use the established Hearth spark visual rather than generic circles, stars, or yellow placeholder shapes.

**Affected areas**

- branding
- iconography
- affirmations
- decorative moments
- empty states

**Date**

2026-07-17

---

## PD-030 — Motion

**Status:** Approved

**Decision**

Transitions should feel smooth and deliberate, never abrupt.

**Affected areas**

- sheets
- full-screen flows
- Hearth Gathering
- affirmations
- navigation
- Reduce Motion

**Constraints**

Motion must not delay action or become decorative noise.

**Date**

2026-07-17

---

# Notifications and reminders

## PD-031 — Reminder categories

**Status:** Approved with conditions

**Decision**

Hearth may support:

- plan reminders
- promise or follow-up reminders
- Hearth Gathering reminders
- important-date reminders

**Affected areas**

- notifications
- You
- Tending
- scheduling
- permissions

**Conditions**

Copy must be specific, useful, and nonjudgmental.

**Date**

2026-07-17

---

## PD-032 — Gentle reminders

**Status:** Approved

**Decision**

Use gentle, intention-based reminder framing.

**Avoid**

- overdue
- falling behind
- neglected
- last chance
- relationship warning

**Affected areas**

- notifications
- in-app reminders
- product language
- settings

**Date**

2026-07-17

---

# Onboarding

## PD-033 — Minimize onboarding friction

**Status:** Approved

**Decision**

Onboarding should ask only for what is needed to demonstrate value.

**Affected areas**

- onboarding
- permissions
- person creation
- product education

**Date**

2026-07-17

---

## PD-034 — Start with one person

**Status:** Approved

**Decision**

The user may start with one person who matters.

**Affected areas**

- onboarding
- My Folks
- empty states
- product language

**Date**

2026-07-17

---

## PD-035 — Add people later

**Status:** Approved

**Decision**

The user must have a clear path to continue onboarding and add people later.

**Affected areas**

- onboarding
- empty states
- navigation
- QA

**Date**

2026-07-17

---

## PD-036 — Permission timing

**Status:** Approved

**Decision**

Request permissions at the moment of clear value rather than front-loading every request.

**Affected areas**

- Contacts
- Calendar
- Photos
- video
- notifications
- onboarding
- privacy

**Date**

2026-07-17

---

# Product behavior

## PD-037 — Relationships are not tasks

**Status:** Approved

**Decision**

Do not frame people as overdue items, completed units, or backlog.

**Affected areas**

- UI
- notifications
- plans
- analytics
- product language
- AI

**Date**

2026-07-17

---

## PD-038 — Context, not scores

**Status:** Approved

**Decision**

Use relational data as context.

Do not present relationship health scores or rankings.

**Affected areas**

- recommendation logic
- AI
- analytics
- person profiles
- UI

**Date**

2026-07-17

---

## PD-039 — Reflection is optional

**Status:** Approved

**Decision**

The user is never required to record a reflection after an interaction.

**Affected areas**

- completion flow
- memories
- notifications
- QA

**Date**

2026-07-17

---

## PD-040 — External launch is not completion

**Status:** Approved

**Decision**

Opening Messages, Phone, or another external action does not automatically prove the user completed the relational action.

**Affected areas**

- reach out now
- completion
- analytics
- plan status
- QA

**Date**

2026-07-17

---

## PD-041 — Legacy prototype reference standard

**Status:** Approved

**Decision**

The existing prototype is evidence and a validated-product reference, not a required blueprint, visual target, navigation model, or implementation specification.

It is not automatic product, design, or technical authority.

**Affected areas**

- rebuild planning
- architecture
- feature inventory
- implementation
- migration

**Constraints**

No validated capability may disappear silently.

Each must be classified as:

- preserve as-is
- preserve the outcome but redesign the solution
- merge
- defer
- reject
- obsolete duplicate

Consistency with legacy UI is not a reason by itself to preserve a pattern.

**Date**

2026-07-17

---

# Data and ownership

## PD-042 — One authoritative memory system

**Status:** Approved

**Decision**

Person profiles, Individual Memory Books, Tales, Group Memories, and Shared Chapters must use one coherent authoritative memory system.

**Rationale**

Multiple stores would create contradictions, duplication, and data loss risk.

**Affected areas**

- architecture
- data model
- search
- persistence
- AI
- migration

**Date**

2026-07-17

---

## PD-043 — User ownership of memory

**Status:** Approved with conditions

**Decision**

The user must be able to access, correct, delete, back up, and recover meaningful Hearth data.

**Affected areas**

- persistence
- account model
- backup
- export
- deletion
- privacy
- media

**Conditions**

Exact export format and synchronization model remain unresolved.

No Hearth account and no continuous Hearth-run sync for the first beta (see **PD-U04**). Standard iOS device backup and user-initiated export are **not** equivalent to "data never leaves the device" — device backup includes the app's container unless explicitly excluded, and export is user-triggered but still leaves the device. A reviewed backup/recovery design (see the backup/export design specification, not yet an ADR) is required before production data is accepted, regardless of the no-account/no-sync direction.

**Date**

2026-07-17 (amended 2026-07-17)

---

## PD-044 — Person removal semantics

**Status:** Approved with conditions

**Decision**

Person lifecycle uses three states: **active**, **archived**, **deleted**.

- **Archive** is the default, reversible way to stop a person appearing in Tending/recommendations while preserving everything: memories, plans, chapter associations, contact linkage. Fully reversible.
- **Delete** requires a separate, explicitly-typed confirmation (not a swipe or single tap) and removes the Person identity and their Contact linkage. Associated Memories are **not** deleted: any Memory-Person association naming the deleted person is updated to reference a "removed person" placeholder (name preserved as it was at deletion time, no longer a live profile) so multi-person memories, Group Memories, and Shared Chapters remain intact. A Memory whose *only* association was the deleted person remains in Tales/that memory's original context but is no longer reachable from a Memory Book, since no Memory Book exists without a Person.
- There is no separate "memorialized" state in V1; memorialization from `data-model.md`'s conditional-concepts list remains out of scope until separately approved.

**Rationale**

This matches the "remove identity, preserve memories" option `data-model.md` §55 lists, avoiding cascade-deleting irreplaceable memories just because a Person record is removed (consistent with PD-042's one-authoritative-memory-system rule and the persistence spike's Policy B finding). Archive-first keeps the common case (someone no longer being actively tended to) fully reversible and low-stakes, matching PD-013's "not this week is not rejection" emotional-safety standard.

**Affected areas**

- `HearthDomain` Person lifecycle
- `HearthPersistence` deletion transactions
- My Folks, Tales, Memory Book

**Conditions**

Full cascade deletion of a person's exclusive memories may be offered later as an explicit, separately-approved "delete everything about this person" action; it is not the default and is not built in V1.

**Date**

2026-07-17

---

# Unresolved decisions

## PD-U01 — Exact primary navigation

**Status:** Approved with conditions

**Decision**

All five core product areas from PD-004 — Hearth, Tending, My Folks, Tales, You — appear as persistent bottom tabs. None is nested inside another for V1.

**Rationale**

PD-004 already names these five as distinct product responsibilities (reflection, action, people, memory, control). Nesting any of them risks silently demoting a responsibility PD-004 and the legacy rule both require stay discoverable. Five tabs is within standard iOS tab-bar conventions and matches the coordinator-per-persistent-root-area model already assumed by `navigation.md`.

**Affected areas**

- navigation
- app shell
- ADR-0004 (unblocks navigation coordinator topology)

**Conditions**

If a future area is added, it must not silently become a sixth tab without an explicit decision — nesting under an existing tab or a "More" surface should be considered first.

**Date**

2026-07-17

---

## PD-U02 — Minimum supported iOS version

**Status:** Approved with conditions

**Decision**

Deployment target is iOS 18.0, set now, independent of the release model.

**Rationale**

The deployment target is required before production feature implementation, not merely before distribution — lowering it later after code adopts newer APIs is expensive to reverse. If an eventual broad App Store release remains plausible at all, iOS 18.0 is the right floor to build against from day one, even if the first controlled beta cohort happens to run only newer devices. No API this proposal depends on requires anything past iOS 17.

**Affected areas**

- project settings
- supported-OS test matrix
- API availability assumptions

**Constraints**

PD-U11 (release model) shapes the beta cohort and supported release test matrix, not the deployment target itself. Testing obligation: the minimum supported runtime (18.0), the current runtime, and any relevant intermediate configuration — not simply "two OS versions."

**Evidence/source**

`Hearth.xcodeproj/project.pbxproj`, prior `IPHONEOS_DEPLOYMENT_TARGET = 26.5` (scaffold default, not a considered floor).

**Date**

2026-07-17

---

## PD-U03 — Persistence technology

**Status:** Approved with conditions

**Decision**

SwiftData, per `ADR-0005`.

**Rationale**

A time-boxed persistence spike (`docs/architecture/specifications/persistence-spike-results.md`) exercised all nine required structural-capability criteria against SwiftData; all passed. The spike surfaced a significant migration-authoring pitfall (differently-named entity types across schema versions silently drop data during migration, with no thrown error) which is now a mandatory guardrail in `ADR-0005`, not a reason to reject the framework.

**Affected areas**

- `HearthPersistence` target
- schema migrations
- repository test requirements

**Conditions**

Both guardrails in `ADR-0005` are required before any production migration is authored: same-name entity types across schema versions, and migration tests that assert on record counts/content rather than merely "no error thrown."

**Evidence/source**

`docs/architecture/specifications/persistence-spike-results.md`; `ADR-0005`.

**Date**

2026-07-17

---

## PD-U04 — Account and synchronization model

**Status:** Approved with conditions

**Decision**

No Hearth account and no continuous Hearth-run sync for the first beta.

**Rationale**

Avoids building identity, conflict resolution, and multi-device consistency before the core loop is validated, while preserving user data ownership through backup/export rather than sync.

**Affected areas**

- persistence
- privacy disclosures
- onboarding
- You settings

**Constraints**

Does not take effect until the backup/export design specification and the media durability/pipeline specification (PD-010 amendment) are also approved — a working recovery mechanism is required before production data is accepted, regardless of this no-account/no-sync direction. Standard iOS device backup and user-initiated export are not equivalent to "data never leaves the device."

**Date**

2026-07-17

---

## PD-U05 — AI provider and processing boundary

**Status:** Approved with conditions

**Decision**

V1 ships with **on-device, local-only AI**: deterministic and lightweight-NL-framework heuristics (e.g., Apple's `NaturalLanguage`/`CreateML` on-device APIs) behind the existing `AIService` boundary (PD-023). No remote AI provider, no network call carrying user content, ships in V1.

**Rationale**

This satisfies PD-U04's no-account/no-sync posture and PD-023's privacy conditions with zero additional consent, retention, region, or gateway-security surface to build (the gateway architecture described in the ADR README's open question becomes unnecessary for V1). It keeps the AI boundary real and testable now, rather than gated indefinitely on a provider decision. A remote provider remains possible later as a distinct, separately-approved decision — this does not foreclose it, it just means V1 does not require it.

**Affected areas**

- `HearthAI` target
- PD-023 fallback behavior (unchanged: "no suggestion" remains legitimate)
- privacy disclosures (no data leaves device for AI processing in V1)

**Conditions**

If a remote provider is proposed later, it requires its own PD-U05 amendment plus the secure-gateway ADR described in the ADR README, before any real user content is sent off-device for AI processing.

**Date**

2026-07-17

---

## PD-U06 — Calendar read/write scope

**Status:** Approved with conditions

**Decision**

V1 Calendar integration is **read-only context**: Hearth reads free/busy and event summaries for the week ahead to inform Tending and Hearth Gathering. Hearth does not create, modify, or delete Calendar events in V1.

**Rationale**

Read-only satisfies PD-021's "no event may be created or modified without explicit approval" condition trivially, and avoids building an approval-and-undo UI for calendar writes before the core loop is validated. Retained data is limited to what `data-model.md` §38 (Calendar reference) allows: no unnecessary event content persisted.

**Affected areas**

- `HearthIntegrations` target (CalendarService)
- Tending, Hearth Gathering week-ahead context

**Conditions**

Calendar write support (e.g., creating a plan as an event) is a distinct future decision requiring its own explicit approval and an approval/undo UX, not assumed by this decision.

**Date**

2026-07-17

---

## PD-U07 — First-release media limits

**Status:** Approved with conditions

**Decision**

- **Images:** HEIC or JPEG. If the source asset is at or under 12 MB and its longest edge is at or under 3000px, the app-owned durable copy preserves original bytes as-is (checksum verified against source, per PD-010). Otherwise, the copy is a resized/re-encoded derivative (longest edge capped at 3000px), verified by decodability and expected dimensions, with a hash retained against the resulting managed asset only (not the source).
- **Video:** up to 2 minutes duration and 200 MB source size. Source video is transcoded to H.264 (or HEVC where efficient) MP4 at up to 1080p for the durable copy, verified by decodability/duration/dimensions with a hash retained against the resulting managed asset.
- Thumbnails are always regenerable/cache-only, never authoritative.

**Rationale**

Concrete numeric limits are required to implement the media pipeline design specification's staging/verification steps. These values balance storage cost against fidelity for a first release without requiring configurable tiers yet.

**Affected areas**

- media storage pipeline design specification
- `HearthPersistence`/media adapter implementation
- storage quotas

**Conditions**

These are V1 defaults, not a permanent ceiling — revising them is a specification change, not a new product decision, as long as the byte-identical-vs-derivative verification rule from PD-010 is preserved.

**Date**

2026-07-17

---

## PD-U08 — Shared Chapter model

**Status:** Approved with conditions

**Decision**

Shared Chapters are a **combination model**: user-created by default (explicit title, explicit memory selection), with AI-suggested chapters allowed as a distinct, clearly-marked candidate state that requires explicit user approval before the chapter becomes active. AI never activates a chapter's narrative meaning on its own.

**Rationale**

This matches `data-model.md` §22's existing rules ("AI may suggest a chapter, user approves chapter meaning") and PD-023's non-fabricating/reviewable-boundary conditions, so no new architecture is needed beyond what's already specified — this decision only confirms the model rather than choosing between mutually exclusive options.

**Affected areas**

- Shared Chapter domain and UI
- Tales
- AI suggestion pipeline

**Conditions**

Event-based or time-based automatic chapter generation (fully automatic, no suggestion-review step) is explicitly out of scope for V1.

**Date**

2026-07-17

---

## PD-U09 — Recommendation quantity and ranking

**Status:** Approved with conditions

**Decision**

V1 recommendation ranking is **fully deterministic**, no AI ranking. Factors, in priority order: (1) an explicit user-authored intention or promise due, (2) an upcoming important date, (3) time since last recorded interaction relative to the person's stated recommendation preference, (4) explicit "not this week" cool-down (a person swiped "not this week" does not reappear as the top card for a short deterministic window). The focused-card UI (PD-011) shows **one card at a time**, drawn from a bounded working set of up to 5 eligible candidates.

**Rationale**

Deterministic ranking is fully explainable (`recommendation reason`, `data-model.md` §33 requires this) and testable without model evaluation infrastructure, consistent with PD-U05 keeping V1 AI on-device and minimal. It also avoids building recommendation-ranking AI before the core loop and its deterministic factors are validated with real usage.

**Affected areas**

- Recommendation domain
- Tending
- Hearth Gathering "Notice" stage

**Conditions**

AI-assisted ranking or explanation remains possible later as a distinct, separately-approved enhancement; this decision does not foreclose it.

**Date**

2026-07-17

---

## PD-U10 — Prototype data migration

**Status:** Approved with conditions

**Decision**

No prototype user-data migration will be supported. Persistence work proceeds without importing any prototype data.

**Rationale**

The prototype feature-inventory and traceability-matrix audits remain `Pending repository audit` (incomplete). Rather than let an incomplete audit indefinitely block the new persistence architecture, this resolves the migration question directly: there is no prototype data to migrate into this rebuild.

**Affected areas**

- persistence
- data model
- migration tooling (none required)

**Constraints**

This does not diminish the value of completing the prototype feature-inventory and traceability-matrix audits for preserving validated *product* capabilities (terminology, UX outcomes, feature scope) — only *user data* migration is what this decision closes. If that changes, this decision must be explicitly superseded.

**Date**

2026-07-17

---

## PD-U11 — Release model

**Status:** Approved with conditions

**Decision**

Private internal build for now. TestFlight or App Store distribution is a later, separate decision.

**Rationale**

The core loop, persistence, and the decisions resolved above have not yet been used with real data. Distributing before that validation adds review, cohort, and support surface without corresponding value. This is the most conservative option and defers rather than forecloses TestFlight/App Store.

**Affected areas**

- supported-OS test matrix scope
- distribution/signing configuration

**Conditions**

Moving to TestFlight requires revisiting the supported release test matrix (per PD-U02) at that time.

**Date**

2026-07-17

---

## PD-U12 — Exact Tales taxonomy

**Status:** Approved with conditions

**Decision**

Tales is organized into four sections, matching PD-006's existing list: **People's Books** (per-person Individual Memory Books), **Group Memories**, **Shared Chapters**, and **Recent Memories** (a chronological cross-cutting view, not a separate memory store). Search and resurfacing are cross-cutting capabilities over all four, not a fifth section.

**Rationale**

PD-006 already named these as what Tales "includes or supports"; this decision only confirms them as the final V1 section labels/structure rather than introducing a new taxonomy, keeping Tales's information architecture aligned with the already-approved authoritative-memory-system constraint (PD-042).

**Affected areas**

- Tales navigation and layout
- search scope

**Conditions**

None of the four sections may be removed silently; new sections require an explicit decision.

**Date**

2026-07-17

---

# Decision maintenance

## 4. Adding a decision

To add a decision:

1. Define the problem.
2. Identify affected source-of-truth documents.
3. Record considered alternatives.
4. State the chosen decision.
5. State constraints.
6. Identify any superseded decisions.
7. Obtain explicit approval.
8. Update affected documentation.
9. Add the decision here.

---

## 5. Superseding a decision

Do not delete old decisions.

Mark the old decision **Superseded** and reference the replacing decision.

This preserves product history and prevents old language from returning without context.

---

## 6. Conflict rule

When another document conflicts with an Approved decision:

1. Identify the conflict.
2. Do not silently choose.
3. Treat this register as authoritative unless a higher-priority explicit user instruction supersedes it.
4. Update both documents after resolution.

---

## 7. Final decision rule

> Settled product decisions should remain settled until new evidence or an explicit owner decision changes them.

Implementation difficulty, agent preference, or legacy code is not enough to reopen an approved decision.
