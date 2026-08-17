# Hearth Architecture Overview

> **Future-native planning only:** This document does not describe or govern the current HTML/CSS/JavaScript implementation.

> **Read `life-model.md` first, 2026-08-16.** Conceptual architecture — the Life Model, the six layers, context on demand, the deterministic tool boundary, provenance, temporal state, and agency tiers — is owned by `life-model.md` and applies to both tracks. This document describes a proposed *native implementation* and is subordinate to it on those questions. Two sections were written before Hearth had an agent and now carry corrections in place: **§9** and **§34**.

**Status:** Proposed foundation  
**Authority:** Architecture source of truth for the proposed native implementation; `life-model.md` owns conceptual architecture  
**Applies to:** SwiftUI implementation, module boundaries, data ownership, persistence, integrations, AI, navigation, testing, migration, and release planning  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-08-16

---

> Named modules, repositories, and structures are illustrative proposals unless explicitly approved in an ADR.

## 1. Purpose of this document

This document defines the high-level architecture for Hearth.

It establishes:

- system boundaries
- module responsibilities
- data ownership
- feature composition
- integration seams
- AI placement
- persistence boundaries
- navigation responsibilities
- testing boundaries
- migration expectations
- rules against overengineering
- rules against copying legacy structure

This document does not finalize every technology choice.

It defines the architecture principles and decisions that those choices must satisfy.

---

## 2. Architecture goal

Hearth should use the smallest durable architecture that supports:

- reliable relationship data
- Individual Memory Books
- Tales
- Tending
- Hearth Gathering
- My Folks
- groups
- Contacts
- Calendar
- Photos and video
- notifications
- AI-supported behavior
- privacy and user control
- accessibility
- future migration and recovery

The architecture should be understandable by a small team.

It should not be designed primarily for hypothetical scale.

---

## 3. Legacy reference standard

The legacy Hearth prototype is not an architecture blueprint.

Its HTML, CSS, JavaScript, local storage, screen structure, and one-file organization are implementation evidence only.

The rebuild must not reproduce:

- one-file architecture
- global mutable state
- duplicated feature logic
- CSS override accumulation
- UI-owned business logic
- implicit persistence
- unclear navigation state
- direct integration calls from views
- scattered constants
- hidden coupling

Validated product behavior should be preserved or improved.

Legacy technical structure should be replaced when a cleaner solution exists.

---

# Part I — Architectural principles

## 4. Product boundaries before technical boundaries

Modules should reflect stable product responsibilities.

The current product responsibilities include:

- Hearth
- Tending
- My Folks
- Tales
- You
- onboarding
- Hearth Gathering
- groups
- memory
- integrations
- AI
- notifications
- data and privacy

Do not organize the app primarily around visual screens if the underlying behavior spans several screens.

---

## 5. One authoritative source of truth

Each domain concept must have one authoritative owner.

Examples:

- people
- memories
- plans
- groups
- Shared Chapters
- permissions
- integration state
- AI-generated artifacts

Views may display derived state.

They must not create independent competing copies.

Collectively, these owners are the Life Model — Hearth's structured representation of the user's world (`life-model.md`). A person's profile, timeline, memories, dates, plans, and context are projections of it, not separate systems that happen to concern the same human.

---

## 6. Domain logic outside views

SwiftUI views should not own:

- recommendation rules
- memory association rules
- duplicate detection
- plan-state transitions
- permission policy
- AI prompt construction
- persistence rules
- deletion consequences
- migration logic

Views should render state and emit user intent.

---

## 7. Explicit dependencies

Dependencies should be visible and injected.

Avoid:

- hidden singletons
- global mutable stores
- direct framework access from arbitrary views
- feature modules reaching into each other’s internals
- service location without clear ownership

---

## 8. Protocols with purpose

Use protocols when they create real value for:

- testability
- platform boundaries
- integration replacement
- dependency inversion
- local versus remote implementations

Do not create a protocol for every type by default.

---

## 9. Deterministic core beneath AI

AI may assist with:

- extraction
- organization
- recommendations
- resurfacing
- preparation
- reflection

The core system must still define:

- data models
- permissions
- state transitions
- validation
- persistence
- source traceability
- fallback
- user correction
- irreversible actions

AI output should enter the system through explicit, reviewable boundaries.

**2026-08-16.** This is the right division and it is now stated as doctrine rather than as a caution: semantic interpretation may be probabilistic, persistence behavior may not. Never rely on prompting a model to maintain data integrity — a prompt is a request, not a constraint. `life-model.md` §11 holds the full table of what the model decides and what deterministic software decides.

---

## 10. Privacy by architecture

Privacy must be represented in:

- module boundaries
- data-flow documentation
- integration adapters
- AI-processing boundaries
- storage decisions
- logging policy
- deletion
- export
- retention

Do not rely on copy alone to make an invasive design safe.

---

# Part II — Recommended application structure

## 11. App shell

The app shell owns:

- app lifecycle
- dependency composition
- root navigation
- deep-link routing
- appearance
- session or account state
- migration coordination
- global error presentation where truly global

The app shell must not own feature business logic.

---

## 12. Feature modules

Recommended feature modules:

- `Onboarding`
- `HearthHome`
- `Tending`
- `MyFolks`
- `PersonProfile`
- `MemoryBook`
- `Tales`
- `HearthGathering`
- `Groups`
- `You`
- `Search`

A feature module may contain:

- views
- feature state
- presentation logic
- navigation destinations
- feature-specific composition
- feature tests

A feature module should not own shared domain truth.

---

## 13. Domain modules

Recommended domain modules:

- `PeopleDomain`
- `MemoryDomain`
- `PlanningDomain`
- `GroupDomain`
- `ChapterDomain`
- `RecommendationDomain`
- `IntegrationDomain`
- `NotificationDomain`
- `AIIntelligenceDomain`
- `PrivacyDomain`

Domain modules own:

- entities
- value types
- business rules
- state transitions
- validation
- domain services
- domain tests

---

## 14. Infrastructure modules

Recommended infrastructure responsibilities:

- persistence
- file and media storage
- networking
- AI provider
- Contacts adapter
- Calendar adapter
- notification adapter
- analytics and diagnostics
- backup and export
- authentication if approved

Infrastructure should conform to domain-facing contracts.

The domain should not depend directly on implementation frameworks where avoidable.

---

## 15. Shared UI

A shared UI layer may own:

- design tokens
- reusable components
- accessibility helpers
- shared formatting
- image loading wrappers
- motion tokens

It must not become a dumping ground for feature logic.

---

# Part III — State and data flow

## 16. State categories

Differentiate:

### Domain state

Persisted or authoritative product state.

Examples:

- Person
- Memory
- Plan
- Group
- Shared Chapter

### Feature state

Temporary UI or flow state.

Examples:

- selected person
- current Gathering stage
- active sheet
- search query
- draft form state

### Integration state

External capability status.

Examples:

- Calendar authorization
- Contacts authorization
- notification permission
- Photos permission
- AI provider availability

### Derived state

Calculated from authoritative state.

Examples:

- upcoming plans
- memories for a person
- suggestion explanation
- group member count

Derived state should not normally be persisted unless performance or offline needs justify it.

---

## 17. Unidirectional flow

Recommended direction:

1. View emits intent.
2. Feature layer interprets intent.
3. Domain service validates and changes state.
4. Repository persists authoritative state.
5. Updated state flows back to feature.
6. View renders result.

External integrations should enter through adapters, not directly into views.

---

## 18. Draft state

Drafts may exist for:

- memory creation
- plan creation
- Shared Chapter creation
- group editing
- onboarding
- AI-assisted text

Draft behavior must define:

- owner
- persistence
- expiration
- recovery
- cancellation
- merge with saved state

---

# Part IV — Core domain ownership

## 19. People domain

Owns:

- person identity
- user-defined relationship context
- contact linkage
- important dates
- recommendation eligibility
- archive or remove state
- duplicate resolution

Does not own:

- Contacts framework objects
- UI layout
- memory storage
- plan persistence

---

## 20. Memory domain

Owns:

- Memory
- memory type
- source
- authorship
- text
- media association
- people association
- group association
- chapter association
- edit and deletion rules
- provenance
- resurfacing eligibility

This is the authoritative system behind:

- person profiles
- Individual Memory Books
- Tales
- Group Memories
- Shared Chapters
- Hearth resurfacing

---

## 21. Planning domain

Owns:

- Plan
- action
- timing
- reminder intention
- status
- completion
- reschedule
- cancel
- person or group association
- external-action launch state

Opening Messages or Phone must not automatically transition a plan to completed.

---

## 22. Group domain

Owns:

- Group
- membership
- membership changes
- group plan association
- Group Memory association
- deletion consequences

Association with a group does not imply data access by group members.

---

## 23. Shared Chapter domain

Owns:

- chapter identity
- title
- associated people
- associated groups
- memory membership
- ordering
- source
- user-approved meaning
- AI-suggestion status

AI may suggest chapter organization.

The user must approve narrative meaning.

---

## 24. Recommendation domain

Owns:

- candidate generation
- deterministic rules
- AI-assisted ranking or explanation
- eligibility
- user feedback
- mute and not-this-week behavior
- reason traceability
- fallback

It must not own human-worth scoring.

---

# Part V — Repositories and persistence

## 25. Repository pattern

Domain modules should access persistence through repositories.

Recommended repositories:

- PeopleRepository
- MemoryRepository
- PlanRepository
- GroupRepository
- ChapterRepository
- SettingsRepository
- IntegrationStateRepository

Repositories should expose domain-oriented operations.

Avoid repositories that simply mirror database tables without meaning.

---

## 26. Unit of consistency

Operations spanning multiple entities must preserve consistency.

Examples:

- deleting a person with related memories
- removing a person from a group
- deleting a Group Memory
- moving a memory between chapters
- completing a plan and creating a reflection
- unlinking a Contact

Use transactions or equivalent consistency boundaries where needed.

---

## 27. Persistence choice

The exact persistence technology remains unresolved.

The selected system must support:

- relational associations
- migrations
- offline use
- media references
- query performance
- testing
- deletion
- export
- backup
- corruption recovery

Do not choose persistence solely because it is fashionable or familiar.

---

# Part VI — Integrations

## 28. Integration adapter rule

Each external capability must have a dedicated adapter or service boundary.

Examples:

- ContactsService
- CalendarService
- PhotoLibraryService
- NotificationService
- AIService
- MediaStorageService

Views should not call platform APIs directly.

---

## 29. Contacts

Contacts integration should map system contacts into Hearth-selected people.

Architecture must distinguish:

- external contact identifier
- Hearth person identifier
- imported fields
- user-authored Hearth context
- linkage state
- unlink behavior
- duplicate handling

Hearth must remain functional without Contacts access.

---

## 30. Calendar

Calendar integration must distinguish:

- authorization
- read behavior
- write behavior
- summarized context
- event references
- retained data
- stale event handling

The current prototype’s week-ahead summary is evidence, not final architecture.

---

## 31. Photos and video

Media architecture must define:

- local asset references
- copied media versus external references
- thumbnails
- compression
- metadata
- deletion
- unavailable assets
- backup
- export
- privacy

Do not assume Photo Library references remain valid forever.

---

## 32. Notifications

Notification architecture must distinguish:

- user intention
- scheduled request
- system authorization
- delivered notification
- canceled request
- stale or invalid plan
- deep-link destination

Notification scheduling failure must not delete the underlying plan.

---

# Part VII — AI architecture

## 33. AI boundary

AI should sit behind a dedicated domain-facing boundary.

Recommended responsibilities:

- prompt or task construction
- provider invocation
- structured output validation
- provenance
- confidence or uncertainty
- safety checks
- redaction
- fallback
- cost tracking
- retry policy

---

## 34. AI tasks

AI tasks should be explicit.

Examples:

- extract possible important dates
- identify a promise candidate
- suggest a memory title
- suggest a Shared Chapter
- summarize user-authored context
- generate editable outreach ideas
- rank recommendation candidates with bounded features

**Corrected 2026-08-16.** This section previously read: *"Avoid one generic 'AI assistant' endpoint controlling unrelated behavior."* The hazard it named — an unbounded endpoint that mutates state directly, with no tool boundary, no policy tier, and no deterministic validation — is still forbidden.

What it must not be read to forbid is a single conversational intelligence. That is Hearth's direction. The intelligence is one; the *capabilities* it reaches are many, typed, individually policied, and enforced by a kernel rather than requested in a prompt. Named tasks like those above remain valid as things the intelligence does. See `life-model.md` §§9–11.

---

## 35. Structured output

Where possible, AI output should use validated structured schemas.

Benefits:

- testability
- safer parsing
- source mapping
- confidence handling
- predictable fallback
- easier correction

Free-form output should be limited to clearly editable user-facing text.

---

## 36. Provenance

Every AI-derived artifact should record:

- source data
- task
- model or provider where required
- timestamp
- user edits
- acceptance or rejection
- confidence or uncertainty where relevant

The user must be able to distinguish original content from generated interpretation.

---

## 37. AI failure

AI failure must not corrupt authoritative state.

Required behavior:

- preserve user input
- provide deterministic fallback where useful
- allow retry
- avoid partial irreversible writes
- log technical failure without sensitive content
- communicate failure honestly

---

# Part VIII — Navigation architecture

## 38. Navigation ownership

Navigation should be owned by feature coordinators or an explicit routing layer.

Avoid:

- arbitrary view-to-view presentation
- hidden global navigation mutation
- navigation driven directly by repository callbacks
- feature modules constructing unrelated destinations

---

## 39. Deep links

Deep links may target:

- person
- plan
- memory
- Group Memory
- Shared Chapter
- Hearth Gathering
- settings or integration state

Deep-link handling must support:

- missing object
- stale object
- deleted object
- permission requirement
- authentication if applicable
- correct back path

---

## 40. State restoration

The app should restore meaningful state where appropriate:

- active draft
- current Gathering stage
- open plan
- selected person
- scroll position in long memory views
- pending permission explanation

Do not restore stale modals or dangerous confirmation states blindly.

---

# Part IX — Error handling and diagnostics

## 41. Error categories

Differentiate:

- validation
- permission
- unavailable service
- network
- persistence
- corruption
- AI provider
- media
- migration
- unknown

The UI should receive user-actionable error types, not raw infrastructure errors.

---

## 42. Logging

Logging must be:

- structured
- privacy-conscious
- useful for diagnosis
- free of unnecessary relationship content
- configurable by environment

Do not log:

- full memory text
- private notes
- contact details
- AI prompts containing sensitive context
- media content

unless explicitly required and protected.

---

## 43. Analytics

Analytics should measure product behavior without exposing intimate content.

Prefer event metadata such as:

- flow started
- flow completed
- permission accepted or declined
- plan created
- memory created
- error category

Avoid recording sensitive relational text or identities.

---

# Part X — Testing architecture

## 44. Unit tests

Unit tests should cover:

- domain rules
- state transitions
- duplicate prevention
- deletion consequences
- recommendation logic
- AI output validation
- permission policy
- migration transformations

---

## 45. Repository tests

Repository tests should cover:

- CRUD
- association integrity
- transactions
- migration
- corruption handling
- deletion
- export
- restore

---

## 46. Integration tests

Integration tests should cover:

- Contacts adapter
- Calendar adapter
- notification scheduling
- media references
- AI provider boundary
- permission changes
- deep-link handling

---

## 47. UI tests

UI tests should focus on critical flows:

- onboarding
- add person
- focused planning
- plan editing
- memory creation
- Tales search
- Hearth Gathering
- permissions
- error recovery
- accessibility

---

# Part XI — Concurrency and performance

## 48. Concurrency

Use structured concurrency.

Requirements:

- clear task ownership
- cancellation
- no detached work without reason
- main-thread UI updates
- safe persistence access
- stale-response prevention
- actor or isolation strategy where needed

---

## 49. Performance

Prioritize:

- fast startup
- responsive scrolling
- efficient memory queries
- media thumbnailing
- lazy loading
- cancellation
- limited background work
- low animation overhead

Do not precompute speculative AI or media work without user value.

---

# Part XII — Security and privacy

## 50. Sensitive data classification

Treat as sensitive:

- relationship context
- memory text
- contact linkage
- photos and video
- important dates
- promises
- AI prompts and outputs
- group associations
- Shared Chapters

Architecture must document storage and transfer for each.

---

## 51. Secrets

API keys and credentials must not live in:

- source control
- client code where avoidable
- documentation
- logs

Provider architecture must account for secure invocation.

---

## 52. Data deletion

Deletion must define:

- local data
- remote data
- media
- AI-derived artifacts
- backups
- references
- tombstones where needed
- confirmation
- recovery window if supported

---

# Part XIII — Migration and evolution

## 53. Schema migration

Every persisted schema change must define:

- old version
- new version
- transformation
- fallback
- failure handling
- tests
- data-loss risk

---

## 54. Prototype migration

Legacy prototype data migration remains unresolved.

If migration is approved:

- map legacy entities explicitly
- validate data
- prevent duplicates
- preserve provenance
- report unsupported fields
- allow rollback or safe failure

Do not build migration before the source data and release need are confirmed.

---

## 55. Architecture evolution

Architecture may evolve when evidence shows:

- current boundaries create coupling
- performance is insufficient
- privacy requires change
- AI tasks expand
- synchronization is approved
- testing is weak
- feature ownership becomes unclear

Changes should remain incremental and documented.

---

# Part XIV — Anti-patterns

## 56. Reject these patterns

Reject:

- massive shared AppState containing everything
- views directly mutating persistence
- global mutable arrays
- feature modules importing each other freely
- AI calls inside views
- permission prompts from arbitrary controls
- raw framework models used as domain entities
- duplicate memory stores
- UI state persisted as domain truth
- untyped dictionaries for core data
- hidden background scraping
- speculative microservices
- unnecessary abstraction layers
- one repository for every database table without domain meaning

---

# Part XV — Open architecture decisions

## 57. Decisions requiring approval

- SwiftUI app architecture pattern
- minimum iOS version
- persistence technology
- account model
- cloud synchronization
- media storage strategy
- AI provider and execution boundary
- backend requirement
- authentication
- analytics provider
- backup and restore model
- export format
- encryption beyond platform defaults
- dependency-injection approach
- exact module packaging

No agent should silently decide these.

---

## 58. Decision criteria

Evaluate architecture choices by:

1. product fit
2. privacy
3. reliability
4. maintainability
5. testability
6. accessibility support
7. migration support
8. performance
9. implementation complexity
10. cost
11. future flexibility

Do not optimize first for theoretical scale.

---

## 59. Document relationships

This document works with:

- `life-model.md` — conceptual architecture for both tracks; governs where this document is silent or superseded
- `data-model.md`
- `navigation.md`
- `persistence.md`
- `privacy.md`
- architecture decision records
- engineering standards
- feature specifications

---

## 60. Final architecture principle

> Hearth’s architecture should make the right product behavior easy and the wrong behavior difficult.

The system should protect user trust, preserve meaningful data, and remain understandable as Hearth grows.
