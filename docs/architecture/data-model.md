# Hearth Data Model

> **Future-native planning only:** This document does not replace the current implementation's verified storage behavior until its architecture is approved and migrated.

> **This is the Life Model's first slice, 2026-08-16.** The entity set below was drawn for a relationship-care product and describes the **future-native** track. Hearth is a persistent personal life intelligence, and `life-model.md` names the concepts the model holds. Three of the four this document did not model have since been implemented in the current browser track, and a native rebuild inherits their shape rather than the gap:
>
> - **Interaction** — not a separate entity. A completed interaction is an Occurrence with `occurredAt` set and an optional `channel`, and it requires no prior Plan.
> - **Commitment** — the existing follow-up record, extended with `kind` (promise · intention · reminder · follow-up), `owedToPersonId`, `dueAt`, and provenance.
> - **Facts and preferences** — one life-context record with five kinds (fact, preference, life_event, observation, context), a `validUntil`, and a two-valued `confidence`.
> - **Goals** — still not modelled, deliberately. See `life-model.md` §15.
>
> `life-model.md` §3 is authoritative for all four and for the plan / occurrence / calendar-link ownership split. Nothing below is invalidated; it is incomplete, and now says where to read the rest.

**Status:** Proposed foundation  
**Authority:** Domain-model source of truth for the entities it defines; `life-model.md` owns the conceptual scope  
**Applies to:** Persistence, APIs, AI, feature specifications, migration, search, privacy, analytics, and implementation  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-17

---

> Named modules, repositories, and structures are illustrative proposals unless explicitly approved in an ADR.

## 1. Purpose of this document

This document defines Hearth’s conceptual data model.

It establishes:

- core entities
- entity ownership
- identifiers
- relationships
- lifecycle states
- provenance
- deletion behavior
- derived data
- AI-generated artifacts
- integration references
- media references
- migration expectations
- validation rules

This is a domain model, not a final database schema.

The persistence layer may represent these concepts differently if it preserves their meaning and constraints.

---

## 2. Data-model goals

The model must support:

- intentionally selected people
- person profiles
- Individual Memory Books
- Tales
- memories
- Group Memories
- Shared Chapters
- plans
- reminders
- Hearth Gathering
- recommendations
- Contacts
- Calendar
- Photos and video
- notifications
- AI-supported behavior
- privacy controls
- backup and export
- deletion and recovery
- migration

The model should remain understandable without requiring the UI to explain technical structure.

---

## 3. Legacy reference standard

Legacy prototype objects and local-storage structures are evidence only.

Do not preserve:

- arbitrary field names
- duplicated arrays
- implicit relationships
- UI-specific booleans
- overloaded status fields
- stringly typed categories
- mixed domain and presentation state
- generated IDs without stable guarantees
- legacy warmth scoring

The rebuild should preserve validated user meaning while improving the model substantially.

---


## V1 entity boundary

### Approved V1 core concepts

- Person
- Contact Linkage
- Important Date
- Relationship Context Item
- Memory
- Memory-Person Association
- Media Asset
- Group
- Group Membership
- Shared Chapter
- Chapter-Memory Association
- Plan
- Reminder Intention
- Recommendation
- Integration Authorization State
- User Settings

### Conditional or future concepts

The following require explicit approval before implementation:

- memorialized-person lifecycle
- independent Memory Book entity
- audio memories beyond voice transcription
- location
- deletion-request entity
- export-package entity
- stored AI task history beyond minimum provenance
- embedding-based search
- account and synchronization entities

Their presence in this document does not place them in V1.

### Concepts the Life Model needs that are not modeled here

Named so their absence is visible rather than implied. Each is open for the harness audit; none is approved for implementation.

- **Commitment** — a thing the user said they would do, with a subject, an owed party, and a resolution state. Currently a follow-up in Tending with no store of its own.
- **Fact and preference** — small durable truths about a person or about the user. In the current implementation these live in `hearth_life_context_v1` with provenance and supersession, which is closer to right than anything in this document.
- **Interaction** — a record that contact happened, distinct from a plan being completed. "When did I last see Ryan" has no answer without it.
- **Goal** — a possible future domain; not designed.

See `life-model.md` §2.

---

# Part I — Modeling principles

## 4. Stable identifiers

Every persisted entity must have a stable internal identifier.

Use identifiers that:

- survive edits
- do not depend on display names
- do not expose sensitive meaning
- support migration
- support local and possible remote persistence
- avoid accidental collision

External identifiers must remain separate from Hearth identifiers.

Examples:

- Contacts identifier
- Calendar event identifier
- notification request identifier
- media-library asset identifier
- remote provider identifier

---

## 5. One entity, one meaning

Do not use one entity to represent multiple concepts.

Examples:

- a Plan is not a Reminder
- a Person is not a system Contact
- a Memory is not a Shared Chapter
- a Group is not a permission-sharing account
- an AI suggestion is not user-authored truth
- an external Calendar event is not automatically a Hearth Plan

---

## 6. Authoritative versus derived data

Persist authoritative data when it represents user-owned or system-required truth.

Examples:

- person
- memory
- plan
- group
- chapter
- user settings
- accepted AI artifact

Calculate derived data where practical.

Examples:

- upcoming-plan list
- memory count
- recommendation ranking
- display summary
- group-member count
- “this week” grouping

Derived values must not silently become competing truth.

---

## 7. Provenance

Sensitive or interpreted data should record where it came from.

Possible sources:

- user entry
- Contacts
- Calendar
- Photos
- voice transcription
- AI extraction
- AI generation
- migration
- system-created metadata

Provenance supports:

- trust
- correction
- deletion
- AI explanation
- conflict resolution
- migration

---

## 8. Explicit optionality

Optional data must be modeled as optional.

Do not use empty strings, zero dates, or fake values to represent absence.

Examples:

- unknown birthday
- no photo
- no reminder
- approximate timing
- no contact method
- no group
- no chapter

---

## 9. Lifecycle state

Entities with meaningful lifecycle behavior should use explicit state.

Avoid unrelated boolean combinations such as:

- `isDone`
- `isCanceled`
- `isArchived`
- `isDeleted`

when only one state may be valid.

Use a clear state model.

---

# Part II — Person and relationship context

## 10. Person

Represents one person intentionally included in Hearth.

### Required fields

- `id`
- `displayName`
- `createdAt`
- `updatedAt`
- `lifecycleState`
- `recommendationPreference`

### Optional fields

- preferred name
- relationship label
- pronouns
- birthday
- other important dates
- profile photo reference
- contact linkage
- primary contact methods
- user-authored context
- notes
- category or relational intention
- archived date
- memorial state
- sort preference

### Lifecycle states

- active
- archived
- memorialized
- removed or pending deletion where recovery exists

### Rules

- a person is created only through user intent
- Contacts access does not create people automatically
- removal consequences must be explicit
- display name is editable and not an identifier
- recommendation preference does not imply relationship worth

---

## 11. Contact linkage

Represents the optional relationship between a Hearth Person and a system Contact.

### Fields

- `personID`
- external contact identifier
- linked at
- last synchronized at
- imported field policy
- linkage state
- field-level source metadata where needed

### Linkage states

- linked
- stale
- missing external contact
- unlinked
- permission unavailable

### Rules

- Hearth context remains independent
- unlinking must not delete Hearth memories
- external changes must not overwrite user-authored context silently
- duplicate detection must use more than display name alone where possible

---

## 12. Important date

Represents a meaningful date associated with a person, group, or chapter.

### Fields

- `id`
- owner reference
- date components
- recurrence rule where relevant
- title
- source
- confidence where inferred
- user confirmation state

### Examples

- birthday
- anniversary
- mission return date
- meaningful remembrance date
- recurring tradition

### Rules

- inferred dates require confirmation before treated as fact
- partial dates must be supported
- time zone must be defined where time matters

---

## 13. Relationship context item

Represents a meaningful detail that may help Hearth support the user.

### Examples

- preference
- interest
- life event
- concern
- conversation topic
- important detail

### Fields

- `id`
- `personID`
- content
- context type
- source
- created at
- updated at
- confidence where inferred
- user-confirmed state
- sensitivity classification
- archived state

### Rules

- must not become a psychological dossier
- AI-derived context remains distinguishable
- sensitive items require careful processing and deletion

---

# Part III — Memory system

## 14. Memory

Represents one authoritative memory or meaningful recorded moment.

### Required fields

- `id`
- `createdAt`
- `updatedAt`
- `occurredAt` or date precision
- `memoryType`
- `authorship`
- `source`
- `lifecycleState`

### Optional fields

- title
- body text
- media references
- person associations
- group association
- chapter associations
- location if explicitly approved
- reflection
- promise reference
- plan reference
- external source reference
- AI metadata
- privacy classification

### Memory types

- text memory
- reflection
- photo memory
- video memory
- voice-derived memory
- Group Memory
- resurfaced presentation state
- imported memory where approved

“Resurfaced” should usually be a presentation context rather than a separate duplicate memory.

---

## 15. Memory authorship

Authorship must distinguish:

- user-authored
- transcribed user speech
- imported user-owned content
- AI-assisted edit
- AI-generated suggestion
- migrated legacy content

AI-assisted or generated text must not be represented as fully user-authored without confirmation.

---

## 16. Memory-person association

Represents the association between one Memory and one Person.

### Fields

- memory ID
- person ID
- association role
- created at
- source

### Possible roles

- primary subject
- participant
- mentioned
- shared-within-memory
- user-approved AI association

A many-to-many relationship is required.

---

## 17. Individual Memory Book

An Individual Memory Book is a domain view over:

- one Person
- associated Memories
- relevant Plans
- promises
- important dates
- Shared Chapters
- relationship context

It should not require a duplicate persisted “book” entity unless future product behavior gives the book independent attributes.

A book-specific entity may be introduced only when needed for:

- cover
- custom title
- ordering
- privacy settings
- export configuration
- book-level metadata

Until then, the Memory Book should be treated as an authoritative query and presentation over existing entities.

---

## 18. Media asset

Represents media associated with a Memory or Person.

### Required fields

- `id`
- media type
- storage type
- created at
- availability state
- source

### Optional fields

- local file reference
- external library identifier
- remote identifier
- thumbnail reference
- width
- height
- duration
- file size
- MIME or uniform type
- caption
- accessibility description
- checksum
- encryption metadata
- original filename

### Media types

- image
- video
- audio where approved

### Availability states

- available
- processing
- unavailable
- missing external asset
- failed
- deleted

### Rules

- memory text must survive media failure
- media deletion consequences must be explicit
- external references must handle invalidation
- video must not be assumed permanent in the Photo Library

---

## 19. Group Memory

A Group Memory is a Memory with:

- multiple person associations
- optional Group association
- memory type or semantic flag indicating group context

It should not be stored in a separate competing memory table unless required by persistence constraints.

---

# Part IV — Groups and Shared Chapters

## 20. Group

Represents a user-defined set of meaningful people.

### Required fields

- `id`
- name
- created at
- updated at
- lifecycle state

### Optional fields

- description
- cover media
- color or visual identity
- group type
- archived date

### Lifecycle states

- active
- archived
- deleted or pending deletion

### Rules

- membership does not grant access
- group deletion must define effects on memories, plans, and chapters
- a group is not a shared account

---

## 21. Group membership

Represents one Person’s membership in a Group.

### Fields

- group ID
- person ID
- joined or added at
- removed at where history is retained
- role if future behavior requires it

### Rules

- duplicate membership is invalid
- removal must not silently erase historical associations
- current membership and historical participation may differ

---

## 22. Shared Chapter

Represents a user-approved continuity structure connecting memories across people, groups, time, or an experience.

### Required fields

- `id`
- title
- created at
- updated at
- lifecycle state
- authorship or source

### Optional fields

- summary
- cover media
- start date
- end date
- person associations
- group associations
- memory ordering
- AI suggestion metadata
- user-confirmed meaning
- export metadata

### Lifecycle states

- draft
- active
- archived
- deleted

### Rules

- AI may suggest a chapter
- user approves chapter meaning
- deleting a chapter must not delete source memories by default
- one memory may belong to multiple chapters if explicitly supported

---

## 23. Chapter-memory association

### Fields

- chapter ID
- memory ID
- order
- association source
- added at

### Rules

- no duplicate association
- original Memory remains authoritative
- ordering behavior must be explicit

---

# Part V — Planning

## 24. Plan

Represents an intention to show up for a person or group.

### Required fields

- `id`
- target
- action description
- created at
- updated at
- status

### Optional fields

- timing
- reminder intention
- Calendar linkage
- recommendation source
- note
- completion time
- cancellation reason
- reschedule history
- linked memory or reflection

### Target

Exactly one of:

- person
- group

Future support for multiple direct people without a Group requires an explicit decision.

---

## 25. Plan status

Recommended statuses:

- draft
- active
- completed
- rescheduled or superseded
- canceled
- archived

A reschedule may create:

- a status change with history
- or a new Plan linked to the previous Plan

The final persistence approach must preserve history and avoid duplicate active intentions.

---

## 26. Plan timing

Timing must support:

- no exact date
- date only
- approximate time window
- exact date and time
- time zone
- user-facing natural timing
- Calendar-assisted suggestion

Do not force exact time when the user selected “this week.”

---

## 27. Plan event history

Meaningful plan transitions should be auditable.

Possible event types:

- created
- edited
- reminder added
- reminder removed
- external action launched
- completed
- rescheduled
- canceled
- reopened

Event history should not become a guilt ledger.

It exists for consistency, debugging, and user correction.

---

## 28. Reminder intention

Represents the user’s desired reminder independently from the scheduled system notification.

### Fields

- `id`
- plan ID or other supported owner
- requested time
- recurrence where approved
- channel
- state
- created at
- updated at

### States

- requested
- scheduled
- delivered where known
- canceled
- failed
- permission denied
- stale

The reminder intention must remain understandable even if the platform notification fails.

---

## 29. Notification request reference

Stores the relationship between a Reminder Intention and the platform’s scheduled notification request.

Do not use the external notification identifier as the domain Reminder ID.

---

# Part VI — Hearth Gathering

## 30. Gathering session

Represents one Hearth Gathering session when persistence is needed.

### Fields

- `id`
- started at
- completed at
- current stage
- status
- selected people
- reviewed plans
- created plans
- carry-forward decisions
- interruption metadata

### Statuses

- in progress
- completed
- abandoned
- expired

### Rules

- session data should not duplicate authoritative Plans or Memories
- completed actions should link to resulting entities
- draft session recovery must be defined

---

## 31. Gathering decision

Represents a meaningful user choice inside a session.

Examples:

- complete prior plan
- carry forward
- not this week
- choose person
- create group plan

This may be persisted as session state or event history depending on recovery requirements.

---

# Part VII — Recommendations

## 32. Recommendation

Represents a generated opportunity shown to the user.

### Required fields

- `id`
- target person or group
- recommendation type
- generated at
- reason
- source
- status

### Optional fields

- expiration
- deterministic factors
- AI task reference
- confidence
- source entity references
- user feedback
- related date
- related memory
- related plan

### Statuses

- available
- accepted
- not this week
- dismissed
- expired
- invalidated

Recommendations are not permanent relationship judgments.

---

## 33. Recommendation reason

Reason should distinguish:

- explicit fact
- deterministic inference
- AI-assisted inference
- user-authored intention
- Calendar context
- important date
- promise
- time-based reconnect context

The UI must be able to explain why the recommendation appeared.

---

## 34. Recommendation feedback

### Fields

- recommendation ID
- feedback type
- created at
- optional correction
- resulting preference change

### Feedback types

- relevant
- not relevant
- wrong fact
- wrong person
- bad timing
- stop using reason
- mute person
- other

Feedback should improve future behavior without becoming hidden profiling.

---

# Part VIII — AI artifacts and provenance

## 35. AI task record

Represents one AI operation where auditability is required.

### Fields

- `id`
- task type
- created at
- completed at
- provider reference
- model reference where required
- input-source references
- status
- failure category
- retention classification

Sensitive raw prompts should not be stored by default.

---

## 36. AI artifact

Represents a structured or user-facing result.

### Fields

- `id`
- task ID
- artifact type
- structured output
- user-facing text where applicable
- provenance
- confidence or uncertainty
- status
- created at
- user action

### Statuses

- suggested
- accepted
- edited
- rejected
- expired
- invalidated

### Examples

- suggested important date
- extracted promise
- suggested chapter
- memory title
- recommendation explanation
- outreach idea

Accepted artifacts should either:

- become a domain entity with provenance
- or remain attached as an accepted suggestion

Do not blur the distinction.

---

## 37. User correction

Corrections to AI-derived content should preserve:

- original suggestion
- corrected value
- timestamp
- acceptance state
- affected source

This supports trust and evaluation.

---

# Part IX — Integrations

## 38. Calendar reference

Represents an optional link between a Hearth entity and an external Calendar event.

### Fields

- Hearth owner reference
- external event identifier
- calendar identifier if required
- linkage type
- created at
- last verified at
- stale state

### Linkage types

- context source
- user-approved created event
- imported reference

Do not persist unnecessary Calendar event content.

---

## 39. Integration authorization state

Represents app-understood state for:

- Contacts
- Calendar
- Photos
- notifications
- AI service
- future integrations

### States

- not requested
- authorized
- limited
- denied
- revoked
- unavailable
- error

System APIs remain authoritative for current permission state.

Persist only what is needed for UX and diagnostics.

---

## 40. Integration preference

Represents the user’s Hearth preference separately from system authorization.

Examples:

- Calendar context enabled
- Contacts linking enabled
- AI suggestions enabled
- Photos available for memories
- notification category enabled

A system permission and a user preference are not the same thing.

---

# Part X — Settings, privacy, and ownership

## 41. User settings

Possible settings domains:

- appearance
- notification rhythm
- quiet days
- Hearth Gathering schedule
- integration preferences
- AI preferences
- privacy
- data export
- recommendation preferences
- accessibility-related app preferences where needed

Use typed settings.

Avoid a generic string-key dictionary for core behavior.

---

## 42. Privacy classification

Data may use classifications such as:

- standard private
- sensitive relationship context
- highly sensitive
- external reference
- generated metadata
- diagnostic metadata

Classification should influence:

- storage
- logging
- AI eligibility
- export
- deletion
- retention

---

## 43. Deletion request

Where deletion is asynchronous or cross-system, represent a deletion request with:

- target
- requested at
- status
- affected stores
- completed at
- failure
- recovery window where supported

---

## 44. Export package

Export behavior may require an explicit model describing:

- export version
- generated at
- included entities
- included media
- encryption
- manifest
- completion
- failure

The final format remains unresolved.

---

# Part XI — Search and indexing

## 45. Search index

Search may cover:

- people
- memory text
- memory titles
- Shared Chapters
- groups
- important dates
- user-authored context

Search indexes are derived.

They must be:

- rebuildable
- deletable
- privacy-conscious
- consistent with source entities

AI embeddings require separate approval and privacy documentation.

---

## 46. Search result

Search results should reference the authoritative entity and include:

- entity type
- entity ID
- matched excerpt
- source context
- ranking metadata
- destination

Do not persist search-result copies as domain truth.

---

# Part XII — Time and date modeling

## 47. Time standards

Persist absolute timestamps in a consistent standard.

Also preserve:

- originating time zone where meaningful
- date-only values separately
- partial dates
- approximate timing
- recurrence

Do not convert a date-only birthday into an arbitrary midnight timestamp without semantic protection.

---

## 48. Date precision

Support precision values such as:

- exact time
- exact date
- month and day
- month and year
- year
- approximate period

Memory and important-date behavior should respect precision.

---

# Part XIII — Validation and invariants

## 49. Person invariants

- stable ID
- nonempty display name
- no duplicate active Contact linkage
- valid lifecycle transition
- no automatic creation from bulk Contacts

---

## 50. Memory invariants

- stable ID
- at least meaningful text or available media
- valid authorship
- valid provenance
- associations reference existing entities
- no duplicate authoritative copies
- deletion propagates consistently to views

---

## 51. Plan invariants

- exactly one valid target
- nonempty action
- valid status transition
- timing semantics remain internally consistent
- completion is not inferred solely from external app launch
- canceled plan cannot remain active

---

## 52. Group invariants

- unique active membership
- group exists
- person exists
- historical association preserved where required

---

## 53. Chapter invariants

- title or approved generated identity exists
- memory association is valid
- user approval required for AI-suggested narrative activation
- deleting chapter does not delete memories by default

---

## 54. AI artifact invariants

- source traceability
- explicit status
- no irreversible domain write without validation
- accepted artifacts distinguish user edits
- rejected artifacts do not appear as truth

---

# Part XIV — Deletion behavior

## 55. Delete Person

Must define behavior for:

- memories
- plans
- groups
- chapters
- Contact linkage
- recommendations
- media

Possible product choices include:

- archive
- remove from active use
- delete person identity while preserving user-owned memories
- full deletion

The exact behavior requires explicit approval.

---

## 56. Delete Memory

Must remove or update:

- Memory Book views
- Tales
- Group Memory views
- Shared Chapters
- search index
- media references
- AI-derived artifacts dependent on it
- export state where relevant

---

## 57. Delete Group

Default expectation:

- group entity removed or archived
- member people remain
- memories remain but group association is updated according to approved behavior
- plans require explicit handling
- Shared Chapters remain unless explicitly deleted

---

## 58. Delete Shared Chapter

Default expectation:

- chapter removed
- source memories remain
- person associations remain
- group associations remain
- search index updates

---

# Part XV — Migration and versioning

## 59. Model version

Persisted data must have a schema or model version.

Migration must be explicit.

---

## 60. Migration rules

Each migration should define:

- source version
- destination version
- field mapping
- defaults
- dropped fields
- provenance
- validation
- rollback or failure behavior
- tests

---

## 61. Legacy data

Legacy Hearth data must not be imported until:

- source structures are audited
- feature meaning is mapped
- duplicates are understood
- unsupported data is identified
- privacy is reviewed
- rollback is possible

Legacy field names do not define the new model.

---

# Part XVI — Open data-model decisions

## 62. Decisions requiring approval

- persistence framework
- account and user entity
- cloud synchronization
- person-removal semantics
- memorialized-person behavior
- Memory Book independent metadata
- Shared Chapter multiplicity and ordering
- media copying versus external reference
- video limits
- audio-memory support
- location support
- AI prompt and artifact retention
- embedding-based search
- export format
- backup format
- deletion-recovery window
- group-plan target representation
- reschedule history representation

No agent should silently decide these.

---

## 63. Document relationships

This document works with:

- `overview.md`
- `persistence.md`
- `privacy.md`
- `navigation.md`
- feature specifications
- architecture decision records
- testing standards

---

## 64. Final data-model principle

> Hearth should store meaning clearly enough that the product can remain honest about where information came from, what it represents, and what happens when it changes.

The data model should protect memories and relationships from ambiguity, duplication, and accidental loss.
