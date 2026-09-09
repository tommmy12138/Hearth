# Hearth V1 Scope

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation  
**Authority:** Source of truth for the **V1 boundary** — what is in scope, conditional, deferred, or excluded. It is not evidence that anything here is built. Built state is recorded in `docs/FEATURE-MAP.md` and verified code.
**Applies to:** Product planning, feature approval, architecture, implementation, QA, design, and release readiness  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-27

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

This document defines the product boundary for Hearth V1.

Its purpose is to prevent:

- scope drift
- speculative expansion
- architecture built for unproven needs
- AI-first complexity
- unnecessary integrations
- duplicate product surfaces
- incomplete core behavior hidden behind broad feature count
- legacy prototype behavior being rebuilt without validation

V1 is not the smallest possible demo.

V1 is the smallest complete product that can deliver Hearth’s core promise:

> Carry the mental load surrounding the people the user loves, so they have more room to show up.

---

## 2. V1 release objective

V1 should prove that Hearth can take custody of what surrounds a small number of important relationships, and return it at a moment the user can act on.

The objective is scoped by the five stages of the core loop — **Notice → Hold → Surface → Show Up → Remember** — defined in `docs/PRODUCT.md` and specified in `core-loop.md`. A successful V1 should allow a user to complete each of them:

### Notice

1. Capture a signal — something someone said, a date approaching, a promise made — by voice or by typing, from anywhere in the product, before it disappears.
2. Decide explicitly whether it is kept, and to whom it belongs.

### Hold

3. Add a small number of people who matter, and save enough context for Hearth to be useful.
4. Return later and find their people, plans, memories, and captured details intact, without having rehearsed any of it in the meantime.

### Surface

5. Receive, once a week, a small number of people and opportunities, each with an honest and visible reason.
6. Choose someone manually rather than waiting to be offered them.

### Show Up

7. Decide whether to act now, make time together, or say “not this week” — with passing costing nothing.
8. Create and manage a lightweight plan, receive an optional reminder, and reschedule or cancel it.

### Remember

9. Mark that the plan happened, and optionally save a reflection, memory, promise, or follow-up.
10. Build an enduring memory system through Individual Memory Books and the broader Tales library.

### Across all five

11. Use Hearth’s planned Contacts, Calendar, Photos, AI, and group capabilities while retaining control over permissions and data access.

V1 succeeds if this loop feels trustworthy, emotionally safe, useful, and repeatable — and if the user carries less in their head at the end of a week than at the start.

Each stage must have one obvious home in the interface. See `docs/DECISIONS.md` (2026-07-27, interface arranged around the loop) and `docs/FEATURE-MAP.md`.

---

## 3. V1 scope principles

V1 must prioritize:

- complete core-loop behavior
- emotional safety
- clarity
- user agency
- privacy
- accessibility
- persistence reliability
- maintainable architecture
- quality over breadth
- deterministic safeguards beneath AI-supported behavior
- a small number of coherent product areas
- faithful preservation of validated Hearth capabilities while allowing substantial redesign and improvement
- complete integration of Contacts, Calendar, Photos, AI, groups, and memory systems

V1 must not prioritize:

- feature count
- speculative scale
- advanced social features
- broad automation
- engagement loops
- growth mechanics
- extensive customization
- complex analytics
- large-network management
- platform breadth
- technical novelty

---

## 4. Scope classification

Every proposed V1 item must be classified as one of:

### Required

The V1 promise cannot be delivered credibly without it.

### Conditional

May be included only when needed to make a required feature complete, safe, understandable, accessible, or technically viable.

### Deferred

Potentially valuable, but not needed to prove the V1 core loop.

### Excluded

Conflicts with V1 purpose, principles, risk tolerance, or product identity.

### Unresolved

Requires an explicit product decision before implementation.

No item may move from Deferred or Unresolved into Required without an approved scope decision.

---

# Part I — Required V1 product areas

## 5. Primary product areas

V1 must provide the following core product areas and capabilities:

1. **Hearth**
2. **Tending**
3. **My Folks**
4. **Tales**
5. **You**

The exact bottom-navigation arrangement, hierarchy, and presentation remain subject to the approved navigation specification. A capability may live within another area rather than require its own permanent tab, but none of these product responsibilities may be silently removed from V1.

> **Settled for the current product on 2026-09-09.** `docs/DECISIONS.md` › "Hearth's four primary places are Tending, My Folks, Tales and Plan" fixes the arrangement as Tending · My Folks · Tales · Plan, with the central hearth as a control rather than a destination and **You** retired as a tab in favour of a Settings presentation reached from the header. Every responsibility listed for You above is preserved there. This paragraph still governs anything V1 adds beyond that.

### Hearth

Purpose:

- reflection
- meaningful context
- recent memories
- Hearth Gathering
- important moments
- continuity across time

### Tending

Purpose:

- recommendations
- choosing who to focus on
- current plans
- reminders
- immediate action
- plan status

### My Folks

Purpose:

- the user’s intentionally chosen people
- person profiles
- Individual Memory Books
- relationship context
- important dates
- plans, promises, and memories associated with each person
- adding people manually or through Contacts

### Tales

Purpose:

- the broader living-memory library
- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- search and rediscovery
- moments worth finding again

### You

Purpose:

- user preferences
- permissions
- integrations
- appearance
- privacy controls
- AI controls
- notification rhythm
- account or data controls
- backup, import, export, and recovery controls where approved

Do not create, remove, or merge a core product area without explicit approval and an updated navigation decision.

---

## 6. People

### Required behavior

The user must be able to:

- add a person manually
- select a person from Contacts when permission is granted
- add only the people they choose
- view a person
- edit basic information
- remove a person
- preserve relevant data consistently
- prevent or resolve obvious duplicates
- use Hearth without importing all contacts

### Minimum person information

Required:

- stable identifier
- name
- user-defined relationship relevance or inclusion
- created date
- editable basic context

Optional:

- photo
- birthday
- contact method
- category or relationship label
- notes
- important dates

### Required states

- no people
- one person
- multiple people
- duplicate candidate
- missing photo
- contacts denied
- contacts unavailable
- person removed
- person with related plans or memories

### Explicit boundary

V1 is not a complete address book.

Do not rebuild full contact-management functionality.

---

## 7. Person profile

### Required behavior

A person profile must provide a coherent place to:

- view essential context
- make a plan
- reach out now where supported
- add a reminder or follow-up
- save a note or memory
- review relevant history
- edit person information
- control whether the person appears in recommendations
- remove the person

### Required design rule

The profile should support relationship continuity without becoming a dossier or CRM record.

### Required states

- no history
- existing plans
- completed plans
- memories
- upcoming date
- muted from recommendations
- removed or archived state
- unavailable contact action

---

## 8. Individual Memory Books

### Required role

Every intentionally added person must have an Individual Memory Book within My Folks.

The Individual Memory Book is the durable, person-centered record of the relationship. It is not a generic activity log.

### Required behavior

The user must be able to:

- open a person’s Memory Book
- view memories associated with that person
- view relevant promises, plans, reflections, dates, and shared moments
- add text memories
- add approved photo or video media
- edit and delete memories
- search or navigate the person’s history where practical
- move from a resurfaced memory back to the person
- preserve authorship and original meaning
- understand what is private and where it is stored

### Required content types

The architecture must support:

- user-authored memories
- reflections
- photos
- videos
- promises
- follow-ups
- important dates
- meaningful details
- shared chapters or multi-person associations
- AI-organized context that remains traceable to its source

### Required boundaries

The Memory Book must not become:

- a surveillance dossier
- an exhaustive interaction ledger
- a relationship score
- an AI-authored fictional history
- a stream of automatically scraped private communication

---

## 9. Tales memory library

### Required role

Tales is Hearth’s broader living-memory library.

It complements Individual Memory Books rather than duplicating or replacing them.

### Required sections

V1 must account for:

- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- search and rediscovery
- featured or resurfaced memories

The exact section names and layout will be finalized in the Tales feature specification and product-language decisions.

### Required behavior

The user must be able to:

- browse across memories
- open a person’s Memory Book
- find recent memories
- find group-associated memories
- find memories shared across people or chapters
- search by relevant people, memory text, or chapter where supported
- open the originating person, people, or memory
- add, edit, and delete supported memory types
- receive clear empty, loading, and failure states

### Data rule

Tales must use the same authoritative memory system as person profiles.

It must not maintain a duplicate store of memories.

---

## 10. Group relationships, planning, and memories

### Required role

Groups are a planned Hearth capability, not an optional future category.

V1 must support the product and data foundations for:

- meaningful user-defined groups
- group activities
- group plans
- Group Memories
- Shared Chapters
- associations between a group memory and its people

### Required behavior

The user must be able to:

- create or identify a meaningful group
- choose included people
- create a group plan
- avoid accidental duplicate individual plans
- record a Group Memory
- associate the memory with the relevant people
- edit group membership and content safely
- understand how deletion affects linked memories and people

### Required boundary

Group functionality must not replace person-centered care.

Groups and individuals must share coherent models, navigation, and history behavior.

---

## 11. Recommendation and selection

### Required behavior

The user must be able to:

- receive a limited set of understandable recommendations
- see why a recommendation appeared
- choose a person manually
- plan
- reach out now
- choose “not this week”
- defer where supported
- undo an accidental choice where practical
- correct or dismiss irrelevant context

### Required recommendation sources

V1 recommendation logic may use:

- explicit reminders
- explicit promises
- upcoming important dates
- unfinished plans
- user-selected people
- recent user-authored context
- simple time-based signals
- previous dismissal or deferral

### Required logic boundary

V1 must not depend on advanced predictive AI to generate useful recommendations.

A deterministic baseline must work independently.

### Recommendation volume

The product should surface a small, focused set.

Do not create a large ranked feed.

---

## 12. Focused-person planning interaction

### Required behavior

The weekly or focused planning experience should:

- show one primary person card at a time
- explain why the person was surfaced
- support swipe right for planning
- support swipe left for “not this week”
- provide accessible button alternatives
- avoid dating-app rejection framing
- preserve clear undo behavior where practical
- move the user into a lightweight planning flow

### Required emotional behavior

“Not this week” must not:

- lower a score
- create a warning
- imply rejection
- remove the person permanently
- trigger guilt-heavy language

---

## 13. Tending plans

### Required behavior

The user must be able to:

- create a plan
- select the relevant person
- describe the intended action
- choose timing
- choose whether to create a reminder
- save without calendar integration
- edit a plan
- reschedule a plan
- mark a plan complete
- cancel or delete a plan
- correct accidental completion
- view active plans
- view relevant completed-plan history

### Minimum plan data

- stable identifier
- person identifier
- action
- status
- created date
- optional intended time
- optional reminder
- optional reason
- optional note

### Required plan statuses

- draft, when drafts are supported
- active
- completed
- rescheduled
- canceled

A technical failure status must remain distinct from user behavior.

### Required failure behavior

- reminder failure does not delete the plan
- calendar failure does not delete the plan
- duplicate taps do not create duplicate plans
- relaunch preserves saved plans
- partial edits are handled explicitly

---

## 14. Reach out now

### Required behavior

Where a contact method exists, the user may initiate:

- call
- message
- another approved platform-native action

### Required safety

Hearth must not:

- send meaningful communication without explicit user approval
- hide the destination
- impersonate the user
- claim that opening an external app means contact occurred

### Completion behavior

The user may later confirm whether the action occurred.

External launch alone should not automatically mark a plan complete.

---

## 15. Reminders and notifications

### Required behavior

The user must be able to:

- choose whether to receive a reminder
- understand why notification permission is requested
- deny permission without losing the plan
- schedule a reminder
- edit it
- cancel it
- receive specific, nonjudgmental copy
- open the relevant plan from the notification where supported

### Required notification categories

V1 may include:

- plan reminder
- promise or follow-up reminder
- gathering reminder
- important-date reminder when explicitly enabled

### Required boundaries

- no engagement-only notifications
- no guilt-heavy reminders
- no excessive frequency
- no notification permission during onboarding without immediate value
- no hidden notification creation

---

## 16. Completion and reflection

### Required behavior

After a plan, the user must be able to:

- mark complete
- reschedule
- cancel
- indicate it did not happen
- skip reflection
- save a short reflection
- save a memory
- save a promise or follow-up
- attach a photo where supported

### Required completion experience

Completion may show a calm full-screen affirmation.

The affirmation must be:

- grounded in the user’s action
- brief
- dismissible
- non-gamified
- compatible with Reduce Motion
- followed by a clear destination

### Explicit boundary

Reflection is optional.

The user should never be forced to document an interaction.

---

## 17. Memory creation and media

### Required behavior

The user must be able to:

- create a memory
- associate it with a person
- add text
- optionally add a photo
- view memories
- edit a memory
- delete a memory
- understand storage behavior
- preserve written content if media handling fails

### Minimum memory types

V1 should support:

- person memory
- short reflection
- meaningful note
- promise or future follow-up

### Required media and association behavior

V1 memory creation must support the approved memory system across:

- Individual Memory Books
- Tales
- Group Memories
- Shared Chapters

Photos and videos are planned parts of this system.

Media support must preserve written content when media handling fails, clearly define storage and deletion, and avoid duplicate memory records across surfaces.

---

## 18. Hearth Gathering

### Required role

Hearth Gathering is the structured weekly look-back and plan-forward experience.

### Required behavior

The user should be able to:

- enter voluntarily
- review last week without judgment
- see unfinished intentions
- reschedule, dismiss, or carry plans forward
- choose people for the coming week
- make individual plans
- review the coming week
- finish without planning for everyone
- exit at any stage

### Required sequence

The approved conceptual sequence is:

1. Arrive
2. Look back
3. Notice
4. Choose
5. Plan forward
6. Review
7. Finish

### Required terminology

Use:

- Hearth Gathering

Avoid:

- Hearth Evening
- weekly ritual, unless explicitly approved

### Conditional behavior

Group planning may be included if it does not weaken the primary individual planning flow.

Calendar-assisted planning may be included if optional and stable.

---

## 19. Basic history

### Required behavior

The user should be able to understand relevant continuity over time.

V1 history may include:

- active plans
- completed plans
- reflections
- memories
- promises
- important dates

### Required boundary

V1 does not require:

- advanced filtering
- full-text search across all data
- analytics
- relationship timelines with complex visualization
- automated interpretation of history

History should support context, not reporting.

---


## Rebuild scope does not require visual or structural fidelity

An item is in scope because its user value is approved, not because its current implementation must survive.

For every required capability, the rebuild may improve:

- navigation
- layout
- interaction model
- terminology
- data structure
- AI behavior
- accessibility
- visual treatment
- platform integration

“Rebuild” does not mean “port.”

The accepted result must satisfy the current documentation and approved user outcome, not pixel-match the legacy prototype.

---

# Part II — Required platform and quality behavior

## 17. Persistence

V1 must reliably preserve:

- people
- person context
- plans
- plan statuses
- reminders or reminder intent
- memories
- reflections
- important dates
- recommendation feedback
- user preferences
- integration settings

### Required persistence behavior

- app relaunch preserves saved data
- partial writes do not silently corrupt data
- deletion behaves consistently
- duplicate writes are prevented where practical
- schema changes have a defined migration path
- development fixtures do not replace real data
- technical failure is visible
- user-entered information is preserved during recoverable failures

Silent data loss is release-blocking.

---

## 18. Navigation

V1 navigation must:

- provide stable access to Hearth, Tending, and You
- preserve bottom navigation where appropriate
- support clear modal dismissal
- prevent navigation traps
- define completion destinations
- handle invalid or stale routes
- restore sensible state after relaunch where relevant
- keep important content clear of safe areas and bottom navigation

Exact navigation architecture belongs in `docs/architecture/navigation.md`.

---

## 19. Accessibility

Every required V1 feature must support:

- Dynamic Type
- VoiceOver
- appropriate touch targets
- non-color communication
- meaningful labels
- logical reading order
- accessible alternatives to swipe gestures
- Reduce Motion
- clear error announcement
- content that does not clip or overlap at supported sizes
- safe-area behavior

A core flow that cannot be completed accessibly is not V1 complete.

---

## 20. Appearance and layout

V1 must support:

- Light Mode
- Dark Mode
- iPhone safe areas
- supported mobile widths
- persistent navigation spacing
- stable layout during text growth
- established design tokens
- consistent components
- no hover-dependent interactions

V1 does not require iPad-specific optimization unless explicitly approved.

---

## 21. Privacy and permissions

V1 must define behavior for:

- contacts
- calendar
- notifications
- photos
- AI processing, if included
- deletion
- local versus remote data
- denied permission
- limited permission
- revoked permission

### Required principles

- permissions are requested at the moment of value
- integrations remain optional where practical
- denial does not break unrelated core behavior
- users understand what access enables
- users can change access later
- sensitive data is not sent externally without explicit documented behavior

Unresolved privacy behavior is release-blocking.

---

## 22. Error and recovery behavior

Every required V1 feature must define:

- technical failure state
- retry behavior
- cancel behavior
- data-preservation behavior
- offline or unavailable-service behavior where relevant
- user-facing explanation
- recovery destination

Generic “Something went wrong” behavior is insufficient when a specific recovery can be provided.

---

## 23. Testing

V1 requires:

- unit tests for business logic
- persistence tests
- migration tests where schemas changed
- recommendation-logic tests
- duplicate-prevention tests
- navigation tests for critical paths
- permission-denial tests
- failure and retry tests
- accessibility verification
- UI tests for the core loop where practical
- regression tests for confirmed defects

A feature without required test evidence is not complete.

---

# Part III — Required connected and intelligent capabilities

## 27. Contacts integration

Contacts integration is a Required V1 capability.

The user’s decision to grant Contacts permission remains optional.

V1 must:

- support manual person creation without Contacts
- let the user choose specific people
- avoid importing everyone automatically
- detect or resolve duplicates
- explain the value before requesting access
- survive denial, limitation, and revocation
- preserve user-authored Hearth context separately from the system contact
- define update and unlink behavior

---

## 28. Calendar integration

Calendar integration is a Required V1 capability.

The user’s decision to connect Calendar remains optional.

V1 must support the approved product intent to learn from where life already happens, including:

- read-only awareness of the week ahead
- availability or timing context for planning
- relevant calendar-assisted suggestions
- Hearth Gathering planning context
- optional user-approved event creation when included in the final specification
- settings and permission control from You

Calendar behavior must:

- never create or modify events without clear approval
- avoid storing unnecessary event details
- preserve Hearth plans when calendar operations fail
- define read, write, import, and export boundaries explicitly
- survive denial, limitation, revocation, and unavailable services

The current prototype’s read-only week-ahead summary is evidence to evaluate, not the final architecture.

---

## 29. Photos and video

Photos and video are Required V1 memory capabilities.

V1 must support approved media use for:

- person photos
- Individual Memory Books
- Tales
- Group Memories
- Shared Chapters

Media behavior must:

- request access at the moment of value
- prefer limited selection where supported
- preserve text when media handling fails
- define local or remote storage
- support viewing, editing metadata where applicable, replacement, and deletion
- handle unavailable, moved, corrupted, or failed media
- define size, compression, and performance behavior
- provide accessible descriptions or labeling behavior where relevant

The exact first-release video capture and playback boundary must be defined in the memory feature specification, but video is not categorically deferred.

---

## 30. AI and relationship intelligence

AI is a Required Hearth capability.

V1 must use AI where it creates meaningful value in memory, context, recommendations, preparation, or reflection.

AI must be built on explicit safeguards and usable fallback behavior.

Required AI product responsibilities include:

- extracting or organizing user-provided context
- assisting memory organization
- helping surface relevant moments
- generating editable suggestions
- supporting conversation or action preparation
- learning from user correction and feedback
- explaining why a suggestion appeared
- distinguishing facts, inferences, and suggestions

V1 must define:

- AI inputs
- permitted outputs
- provider and processing boundary
- local versus remote behavior
- consent
- retention
- correction
- fallback
- cost and availability behavior
- evaluation and safety tests

AI must not fabricate relationship history, rank human worth, or make relational decisions for the user.

A deterministic foundation is required for safety and failure recovery; it is not a substitute for the intended AI capability.

---

## 31. Group planning and shared memory

Group planning and shared memory are Required V1 capabilities.

V1 must include:

- group definition or selection
- group plans
- member association
- Group Memories
- Shared Chapters
- coherent completion and history behavior
- duplicate prevention
- deletion and membership-change behavior
- privacy rules

The exact UI may be staged during implementation, but the architecture and approved release scope must not treat groups as an optional afterthought.

---

## 32. Data portability, backup, and recovery

Because Hearth stores irreplaceable relationship memories, V1 must define:

- backup behavior
- restore behavior
- import behavior
- export behavior
- deletion behavior
- migration from prototype or test data where applicable
- corruption and recovery behavior
- user ownership of memories and media

The exact account or cloud model remains an architecture decision, but data recovery cannot be ignored.

---

## 33. Account and synchronization model

The presence and form of an account system remain Unresolved until architecture and release requirements are approved.

However, the decision must support the Required capabilities above, including AI, data recovery, and possible synchronization.

Do not add an account merely by convention, and do not choose a local-only model that makes required data safety or AI behavior impossible.

---

# Part IV — Deferred from V1

## 30. Deferred product features

Unless explicitly promoted through a scope decision, the following are Deferred:

- Android app
- web consumer app
- iPad-first experience
- Apple Watch app
- macOS app
- shared household accounts
- shared relationship records
- recipient-facing profiles
- social feed
- public profiles
- friend discovery
- direct messaging inside Hearth
- group chat
- automatic message sending
- automatic calling
- relationship health scores
- compatibility analysis
- sentiment scoring
- predictive emotional state
- passive communication scraping
- email ingestion
- full message-history ingestion
- social-media ingestion
- location tracking
- continuous background monitoring
- advanced contact-frequency analytics
- relationship dashboards
- streaks
- points
- badges
- leaderboards
- gamified achievements
- broad automation rules
- advanced custom workflows
- large-network segmentation
- professional networking mode
- sales mode
- team CRM mode
- marketplace
- public content
- creator features
- extensive themes
- plugin ecosystem
- third-party developer API
- export-heavy reporting
- advanced search
- AI-generated relationship summaries presented as truth

Deferred does not mean rejected forever.

It means not required to validate V1.

---

# Part V — Explicit exclusions

## 31. Excluded from Hearth

The following are excluded because they conflict with Hearth’s product identity or safety principles:

- relationship scoring
- ranking people by worth
- guilt-based engagement
- streak punishment
- automatic outreach without explicit approval
- impersonation
- hidden surveillance
- collecting sensitive data for unrelated advertising
- manipulative notifications
- claims that AI understands another person’s feelings
- relationship diagnosis
- moral judgments about contact frequency
- pressure to restore unsafe relationships
- public comparison
- competitive care metrics
- treating people as a pipeline
- infinite-feed engagement mechanics
- dark patterns around permission or deletion
- hiding external data transmission
- selling or exposing intimate relationship data

These items require a change to Hearth’s foundational vision, not a normal feature decision.

---

# Part VI — Unresolved V1 decisions

## 32. Decisions requiring explicit approval

The following should remain Unresolved until documented:

### Platform implementation

- whether the rebuild begins directly in SwiftUI
- whether any web prototype remains part of the active product repository
- minimum supported iOS version

### Persistence

- SwiftData, Core Data, another local store, or approved alternative
- cloud synchronization in V1
- account requirement
- encryption requirements beyond platform defaults

### AI implementation

AI is confirmed for V1. The unresolved decisions are:

- local versus remote processing
- provider
- exact permitted data
- consent and control model
- retention
- cost and fallback
- evaluation framework
- which V1 experiences use AI

### Communication actions

- exact call and messaging integrations
- whether message drafting ships in V1
- whether communication completion is user-confirmed

### Memory implementation

Individual Memory Books, Tales, photos, video, Group Memories, and Shared Chapters are confirmed product intentions. The unresolved decisions are:

- exact first-release media limits
- media storage and compression
- search behavior
- Shared Chapter model
- backup and export format
- migration from legacy prototype data

### Calendar implementation

Calendar integration and Hearth Gathering support are confirmed. The unresolved decisions are:

- read scope
- write scope
- event import
- free-time assistance logic
- event-detail retention
- exact Hearth Gathering behavior

### Recommendation logic

- maximum recommendations shown
- initial deterministic rules
- frequency-gap thresholds
- user-defined relationship importance
- manual versus automated recommendation balance

### Release model

- private prototype
- TestFlight beta
- App Store V1
- internal-only build
- data migration from legacy prototype

No agent should silently choose among these.

---

# Part VII — V1 feature acceptance boundary

## 33. Required feature-spec sections

Every V1 feature specification must define:

- user problem
- desired outcome
- confirmed requirements
- assumptions
- in scope
- out of scope
- user flow
- states
- data read
- data written
- state owner
- persistence behavior
- permission behavior
- privacy behavior
- accessibility behavior
- failure and recovery
- product language
- acceptance criteria
- required tests
- migration implications
- unresolved decisions

A feature is not implementation-ready without these sections or an explicit reason they do not apply.

---

## 34. Validated prototype feature inventory

Before the V1 scope is considered final, the Hearth Lead must produce a complete inventory of the latest approved prototype and prior product decisions.

Each discovered capability must be classified as:

- preserve
- rebuild with revision
- merge into another feature
- defer with explicit approval
- reject with explicit reason
- obsolete duplicate

The inventory must include at minimum:

- onboarding
- Tell the Hearth and voice input
- manual and Contacts-based person creation
- My Folks
- person profiles
- Individual Memory Books
- Tales
- Recent Memories
- Group Memories
- Shared Chapters
- Tending
- focused-card planning
- individual and group planning
- Reach out now
- reminders and notifications
- Hearth Gathering
- Calendar context
- Photos and video
- AI suggestions and memory processing
- You settings
- permission controls
- privacy and data controls
- backup, import, export, and recovery
- appearance
- accessibility
- every validated empty, loading, success, failure, and interrupted state

No feature may disappear from the rebuild merely because it was omitted from an early documentation draft.

---

## 35. Definition of V1 complete

V1 is complete only when:

### Product

- the core loop works end to end
- users can add people manually and through Contacts
- users can use My Folks and person profiles
- every person has a coherent Individual Memory Book
- users can browse and search the Tales memory library
- Group Memories and Shared Chapters work as specified
- users can choose who to tend
- users can create and manage individual and group plans
- reminders and notifications work
- users can complete, reschedule, or cancel
- reflection, photos, video, and memory creation work
- Hearth Gathering works
- Calendar integration works while remaining optional to connect
- AI-supported memory, context, and recommendation behavior works with safeguards
- You provides integration, permission, privacy, and data controls
- backup and recovery behavior is defined and verified
- user-facing language matches approved terminology

### Experience

- primary navigation is coherent
- key actions are clear
- empty, loading, error, and interrupted states exist
- Light and Dark Mode work
- Dynamic Type works
- VoiceOver supports core flows
- Reduce Motion is respected
- layouts do not break at supported sizes

### Logic

- duplicate actions are controlled
- state transitions are valid
- persistence survives relaunch
- failed writes are handled
- reminders behave correctly
- permissions can be denied or revoked
- stale state is handled
- technical failure is not confused with user choice

### Privacy

- data use is documented
- permission timing is appropriate
- optional access remains optional
- deletion behavior is defined
- external processing is explicit
- unresolved privacy risks are closed

### Engineering

- architecture is documented
- state ownership is clear
- required tests pass
- migration behavior is verified
- no blocking warnings or runtime errors remain
- no unrelated regressions are known
- source-of-truth documentation is current
- independent specialist reviews are complete

### Release

- all Required scope items are complete
- Conditional items included in the build meet their full requirements
- Deferred items do not create hidden dependencies
- known Important issues have owners and milestones
- no Blocking issue remains

---

## 36. Scope-change process

To add an item to V1:

1. Identify the user problem.
2. Explain why existing Required scope is insufficient.
3. Identify which core-loop stage is affected.
4. Estimate product, design, architecture, privacy, testing, and migration impact.
5. Identify what will be deferred or delayed in exchange.
6. Define acceptance criteria.
7. Obtain Hearth Lead recommendation.
8. Obtain explicit user approval.
9. Update this document.
10. Update affected feature and architecture documents.

No item enters V1 through implementation momentum alone.

---

## 37. Scope-cut process

To remove an item from V1:

1. Identify the original user value.
2. Determine whether the core promise still works.
3. Define the fallback.
4. Identify data or architecture already dependent on it.
5. Update acceptance criteria.
6. Update documentation.
7. Obtain explicit approval.

Do not leave half-implemented feature remnants.

---

## 38. V1 prioritization test

When choosing between two features, prefer the one that better improves:

1. core-loop completion
2. user trust
3. user agency
4. recommendation relevance
5. planning follow-through
6. persistence reliability
7. accessibility
8. failure recovery
9. product clarity
10. maintainability

Prefer these over:

- novelty
- demo spectacle
- broad automation
- feature count
- speculative growth
- advanced personalization
- platform expansion

---

## 39. Final V1 boundary

> Hearth V1 is a private, trustworthy, accessible relationship-care product for a small number of important people.

It helps the user notice, choose, plan, show up, and remember through an integrated system of people, Individual Memory Books, Tales, Tending, Hearth Gathering, Contacts, Calendar, Photos, video, AI, groups, and user-controlled settings.

These capabilities must be built coherently rather than treated as disconnected extras. Scope discipline means implementing them with clear boundaries and sequencing—not removing the product the owner intends to build.
