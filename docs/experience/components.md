# Hearth Components

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Reusable-component source of truth  
**Applies to:** SwiftUI implementation, prototypes, feature specifications, accessibility, visual review, QA, and design-system governance  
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

This document defines Hearth’s reusable UI components.

It exists to prevent:

- duplicated interaction patterns
- inconsistent states
- one-off cards and controls
- accessibility regressions
- visual drift
- unclear ownership between feature code and shared UI
- components that look similar but behave differently

Each component definition should include:

- purpose
- anatomy
- variants
- states
- behavior
- accessibility
- content rules
- data requirements
- allowed usage
- prohibited usage
- testing expectations

This document does not replace feature specifications.

A feature spec determines when and why a component is used.

This document determines how the component behaves consistently.

---

## 2. Component principles

Components must be:

- semantically clear
- reusable without becoming generic
- accessible by default
- compatible with Dynamic Type
- compatible with Light and Dark Mode
- resilient to missing data
- explicit about loading, error, and disabled states
- consistent with Hearth language
- small enough to test independently

A component should not own product logic it cannot understand.

A component may expose events and state.

The feature or domain layer should own business decisions.

---

## 3. Component classification

### Primitive

Low-level visual or interaction building blocks.

Examples:

- text style
- icon button
- divider
- avatar
- badge

### Composite

Reusable combinations of primitives.

Examples:

- person row
- memory card
- plan card
- integration row

### Pattern

Larger reusable interaction structures.

Examples:

- focused-person card stack
- bottom sheet
- full-screen affirmation
- empty-state panel

Patterns may contain feature-specific content while preserving shared behavior.

---


## Components are not legacy class replacements

The component inventory in this document identifies reusable product needs.

It does not require one-to-one recreation of legacy cards, rows, sheets, or navigation.

During feature design, components may be:

- combined
- simplified
- removed
- replaced with native controls
- split when semantics differ
- redesigned when hierarchy improves

The required outcome is behavioral consistency and accessibility, not visual similarity to the prototype.

---

# Part I — Foundations

## 4. Hearth screen container

### Purpose

Provides the standard screen structure.

### Anatomy

- background
- safe-area handling
- optional navigation header
- scroll or fixed content region
- bottom-navigation clearance
- optional floating action or overlay

### Variants

- scrolling
- fixed
- editorial
- focused
- modal
- full-screen flow

### Required behavior

- respects safe areas
- handles keyboard avoidance
- handles Dynamic Type
- avoids bottom-navigation overlap
- supports restoration of scroll or focus where required

### Prohibited use

Do not create feature-specific root containers that recreate this behavior.

---

## 5. Hearth section

### Purpose

Groups related content with consistent rhythm.

### Anatomy

- optional eyebrow
- title
- optional subtitle
- optional trailing action
- content
- optional footer

### Variants

- standard
- compact
- editorial
- inset

### Rules

- one clear heading
- trailing action must be secondary
- avoid nesting sections visually without need
- section spacing must come from tokens

---

## 6. Divider

### Purpose

Separates related rows or sections.

### Variants

- full width
- inset
- subtle
- emphasized

### Rules

Use spacing before adding a divider.

Do not place dividers between every element automatically.

---

## 7. Badge

### Purpose

Shows compact status or category context.

### Variants

- neutral
- accent
- informational
- warning
- destructive
- category

### Rules

- badges must not communicate relationship worth
- badges must remain readable at larger text sizes
- avoid more than two badges in one compact region
- color must not be the only cue

---

# Part II — Typography and action primitives

## 8. Primary button

### Purpose

Represents the main action in a decision area.

### Anatomy

- label
- optional leading icon
- loading indicator
- optional accessibility hint

### States

- default
- pressed
- loading
- disabled
- focused

### Rules

- one high-emphasis primary button per decision region
- label must describe the action
- loading must prevent duplicate submission
- disabled state should explain why when not obvious

### Examples

- Make a plan
- Save memory
- Add someone
- Review the week

---

## 9. Secondary button

### Purpose

Supports a lower-priority action.

### Variants

- bordered
- tonal
- text
- compact

### Examples

- Remind me later
- Keep editing
- Choose someone else

### Rules

Do not style a destructive action as a standard secondary action.

---

## 10. Destructive button

### Purpose

Performs deletion or meaningful irreversible loss.

### Rules

- uses explicit object label
- requires confirmation when consequence is not easily reversible
- must not be placed adjacent to the primary action without separation
- must support VoiceOver consequence hint

### Examples

- Delete memory
- Remove person
- Delete Group Memory

---

## 11. Icon button

### Purpose

Provides a compact action where the icon is conventional and space is limited.

### Requirements

- minimum touch target
- accessibility label
- visible pressed state
- optional tooltip only for prototype or pointer environments
- no reliance on hover

### Prohibited use

Do not use an icon-only control when the action is unfamiliar or emotionally consequential.

---

## 12. Link action

### Purpose

Navigates or reveals additional information without competing with the primary action.

### Examples

- View Memory Book
- Why am I seeing this?
- Manage in You

### Rules

Links must not masquerade as buttons when they trigger state-changing actions.

---

# Part III — Identity and people

## 13. Person avatar

### Purpose

Represents a person visually.

### Inputs

- photo
- initials
- fallback accent
- accessibility name

### States

- photo loaded
- loading
- initials fallback
- failed image
- unavailable person
- editable

### Rules

- no relationship-status ring
- no warmth score
- no color-only identity
- photo crop must be consistent
- initials must remain readable

---

## 14. Person row

### Purpose

Displays a person in My Folks or selection contexts.

### Anatomy

- avatar
- name
- optional relationship label
- optional relevant context
- optional trailing action or disclosure

### Variants

- standard
- selection
- compact
- muted
- unavailable

### States

- default
- selected
- pressed
- loading
- disabled
- duplicate candidate

### Rules

Do not show unnecessary metrics.

---

## 15. Person header

### Purpose

Anchors a person profile or Memory Book.

### Anatomy

- avatar
- name
- optional relationship label
- optional primary action
- optional context summary

### Rules

- person identity is dominant
- actions must not overwhelm the header
- sensitive context should not appear by default

---

## 16. Person picker

### Purpose

Lets the user choose one or more people.

### Variants

- single select
- multi-select
- Contacts-assisted
- group membership
- memory association

### Required behavior

- search when needed
- selected-state clarity
- duplicate prevention
- manual-add path
- permission-denied path
- limited Contacts path

---

# Part IV — Focus and recommendation

## 17. Focused-person card

### Purpose

Presents one person and one primary weekly decision.

### Anatomy

- avatar or media
- person name
- recommendation reason
- optional relevant detail
- primary planning action
- Not this week action
- Reach out now action where supported
- Why explanation
- accessible alternatives to swipe

### Gestures

- swipe right: Make a plan
- swipe left: Not this week

### States

- ready
- dragging
- accepted
- not this week
- loading next
- exhausted
- error
- undo available

### Rules

- never use rejection visuals
- no red left-swipe treatment
- no score
- no ranking number
- accidental choices should be reversible
- only one card should be primary

---

## 18. Recommendation reason

### Purpose

Explains why Hearth surfaced something.

### Anatomy

- reason text
- source label where needed
- optional confidence or uncertainty language
- optional explanation link

### Variants

- explicit reminder
- promise
- important date
- calendar context
- memory context
- AI-assisted inference
- user-selected

### Rules

- fact, inference, and suggestion must remain distinct
- AI reason must be grounded
- source must remain traceable

---

## 19. Recommendation feedback sheet

### Purpose

Lets the user correct or refine a suggestion.

### Options may include

- Not relevant
- Wrong information
- Remind me later
- Do not use this reason again
- Stop suggesting this person
- Choose someone else

### Rules

Feedback must explain what will change.

---

# Part V — Planning and Tending

## 20. Plan card

### Purpose

Displays a current or past Tending plan.

### Anatomy

- person or group
- action
- timing
- status
- reminder state
- optional reason
- primary next action
- overflow actions

### Variants

- active
- upcoming
- due today
- completed
- rescheduled
- canceled
- group

### Rules

- no overdue guilt treatment
- status must be explicit
- external action launch does not equal completion

---

## 21. Plan editor

### Purpose

Creates or edits a plan.

### Fields

- person or group
- action
- timing
- reminder
- optional note
- optional Calendar behavior

### Required behavior

- short form
- preserved input
- inline validation
- permission explanation
- calendar failure fallback
- duplicate prevention
- edit and cancel

---

## 22. Timing picker

### Purpose

Lets the user choose realistic timing.

### Variants

- no date
- today
- tomorrow
- this week
- custom date and time
- Calendar-assisted suggestion

### Rules

- exact time must not be required
- natural-time options may be used
- Calendar context must not create hidden event writes

---

## 23. Reminder control

### Purpose

Creates or edits a reminder.

### States

- off
- permission not requested
- permission denied
- on
- scheduled
- failed
- revoked

### Rules

- no reminder without explicit user choice
- failure does not delete the plan
- copy must reflect the user’s intention

---

## 24. Reach-out action sheet

### Purpose

Lets the user choose how to act now.

### Options

- call
- message
- voice note preparation
- approved external action
- remind me later

### Rules

- destination must be clear
- no automatic sending
- unavailable channels must be handled
- external launch must not auto-complete the plan

---

# Part VI — Memory

## 25. Memory card

### Purpose

Displays a memory across person profiles, Memory Books, Tales, groups, or chapters.

### Anatomy

- date or time context
- text
- optional media
- associated people
- optional chapter or group
- source or author
- actions

### Variants

- text
- photo
- video
- reflection
- promise
- resurfaced
- group
- chapter-linked

### States

- loading
- ready
- partial media
- failed media
- editing
- deleted
- unavailable source

### Rules

- one authoritative memory
- edits propagate across views
- AI summaries must not replace original content

---

## 26. Memory composer

### Purpose

Creates a memory.

### Inputs

- text
- photo
- video
- associated people
- group
- Shared Chapter
- date
- promise or follow-up extraction
- optional AI organization

### Required behavior

- text survives media failure
- source is preserved
- user controls association
- privacy is clear
- cancellation behavior is explicit
- drafts are handled where approved

---

## 27. Individual Memory Book header

### Purpose

Anchors a person’s Memory Book.

### Anatomy

- person identity
- book title
- optional summary
- add-memory action
- search or filter action
- relevant chapter entry points

### Rules

The experience should feel personal, not like a database header.

---

## 28. Tales hero

### Purpose

Provides a calm entry into the broader memory library.

### May include

- featured or resurfaced memory
- recent-memory context
- search
- entry to People’s Books
- Group Memories
- Shared Chapters

### Rules

- no infinite-feed framing
- hero content must be meaningful
- resurfacing reason should be understandable where relevant

---

## 29. Memory search result

### Purpose

Shows a searchable memory result.

### Anatomy

- memory excerpt
- people
- date
- result type
- source destination
- optional media thumbnail

### Rules

Opening must preserve source context.

---

## 30. Group Memory card

### Purpose

Displays a memory associated with multiple people or a group.

### Requirements

- clearly shows associated people
- distinguishes association from access
- supports edit and delete consequences
- links to relevant people and chapter where applicable

---

## 31. Shared Chapter card

### Purpose

Represents a meaningful sequence or collection of memories.

### Anatomy

- chapter title
- people
- date range or context
- cover memory or media
- memory count where useful
- optional AI-suggested label

### Rules

- user-approved meaning
- original memories remain accessible
- no forced narrative

---

# Part VII — Hearth Gathering

## 32. Gathering stage container

### Purpose

Provides the shell for each Hearth Gathering stage.

### Anatomy

- stage title
- optional supporting text
- primary content
- primary action
- secondary exit
- optional progress context

### Rules

- avoid rigid wizard feel
- user may exit
- state must survive interruption where practical

---

## 33. Look-back card

### Purpose

Lets the user review a prior intention without judgment.

### Actions

- completed
- carry forward
- reschedule
- dismiss
- add reflection

### Rules

- no failure language
- no red overdue state
- technical failure and user choice remain distinct

---

## 34. Week review

### Purpose

Summarizes upcoming plans before completion.

### Anatomy

- people or groups
- action
- timing
- reminders
- Calendar status
- edit action

### Rules

- concise
- editable
- no performance score
- incomplete detail must remain understandable

---

## 35. Full-screen affirmation

### Purpose

Acknowledges the user’s intentional commitment.

### Anatomy

- Hearth spark or approved visual
- short affirmation
- close or continue action
- clear destination

### States

- entering
- visible
- dismissing
- Reduce Motion

### Rules

- brief
- grounded
- no confetti
- no points
- no exaggerated praise
- no blocking delay

---

# Part VIII — Navigation and chrome

## 36. Bottom navigation

### Purpose

Provides stable access to core product areas.

### Requirements

- clear selected state
- safe-area support
- accessible labels
- Dynamic Type-safe labels
- no content overlap
- optional signature Hearth action only if navigation remains understandable

### Rules

- no hover dependency
- selected state must not rely only on color
- exact tab configuration follows navigation architecture

---

## 37. Navigation header

### Variants

- standard
- large title
- person
- memory
- modal
- transparent-over-media

### Requirements

- clear back or close behavior
- accessible actions
- safe-area support
- title scaling and truncation rules

---

## 38. Bottom sheet

### Purpose

Presents a temporary focused decision.

### Required behavior

- clear dismissal
- drag indicator where appropriate
- keyboard support
- safe-area support
- detent behavior
- VoiceOver focus management
- background scrim

### Rules

Avoid stacking sheets.

---

## 39. Modal confirmation

### Purpose

Confirms destructive or externally meaningful actions.

### Rules

- name the object
- explain the consequence
- primary and cancel actions are explicit
- destructive styling only when appropriate

---

## 40. Toast or transient banner

### Purpose

Provides low-risk confirmation.

### Allowed

- Memory saved
- Reminder created
- Changes updated

### Not allowed for

- critical errors
- destructive consequences
- permission denial requiring action
- data-loss warnings

---

# Part IX — Settings and integrations

## 41. Settings row

### Purpose

Displays a configurable preference or navigation destination.

### Anatomy

- label
- optional description
- current value or control
- optional disclosure

### Variants

- toggle
- value
- disclosure
- status
- destructive

### Rules

- value must match actual state
- description should explain user benefit
- avoid dense technical language

---

## 42. Integration row

### Purpose

Represents Contacts, Calendar, Photos and video, notifications, AI, or data services.

### States

- not requested
- connected
- denied
- limited
- revoked
- unavailable
- error
- reconnecting

### Rules

- do not reduce all states to on/off
- explain what connecting enables
- manage from You
- preserve manual fallback where practical

---

## 43. Permission explainer

### Purpose

Appears before the system permission request.

### Anatomy

- capability
- value
- exact access
- optionality
- continue action
- not now action

### Rules

- no manipulative language
- no generic “best experience”
- denial path must be clear

---

## 44. Appearance selector

### Purpose

Lets the user choose approved appearance behavior.

### Options may include

- System
- Light
- Dark

### Rules

Only show options approved in the final design system.

---

## 45. AI explanation panel

### Purpose

Explains where AI was used.

### Anatomy

- task performed
- data source
- uncertainty
- correction action
- settings link

### Rules

- concise by default
- deeper detail available
- no technical overload
- no false certainty

---

# Part X — Empty, loading, and error patterns

## 46. Empty-state panel

### Anatomy

- optional approved visual
- clear heading
- brief explanation
- primary next action
- optional secondary path

### Variants

- no people
- no plans
- no memories
- no search results
- no recommendations
- integration disconnected

### Rules

- no guilt
- no fake urgency
- action must fit the state

---

## 47. Skeleton loading

### Purpose

Preserves layout while content loads.

### Rules

- match the expected structure
- do not pulse excessively
- respect Reduce Motion
- avoid using skeletons for very short deterministic loads

---

## 48. Inline error

### Purpose

Shows a recoverable problem near the affected control.

### Anatomy

- message
- preserved input
- retry or correction action

---

## 49. Full-state error

### Purpose

Handles screen-level failure.

### Anatomy

- what failed
- what remains safe
- retry
- alternate path
- support or details where needed

---

# Part XI — Recording and voice

## 50. Tell the Hearth control

### Purpose

Captures user voice or text for reflection, memory, or context.

### States

- idle
- permission required
- listening
- processing
- transcription ready
- error
- canceled

### Rules

- recording state must be unmistakable
- no hidden recording
- clear stop action
- transcription is editable
- original user intent must be preserved
- AI processing must be explained

---

## 51. Recording indicator

### Requirements

- visible state label
- timer where useful
- stop control
- non-color cue
- Reduce Motion support
- background/interruption behavior

---

# Part XII — Component governance

## 52. New-component test

Create a new component only when:

- the pattern appears more than once
- behavior is meaningfully reusable
- accessibility can be standardized
- state logic is shared
- a current component cannot support it without becoming confusing

Do not create a component merely to shorten one file.

---

## 53. Variant test

Add a variant only when:

- the semantic role differs
- the state differs
- the layout requires a stable alternative
- the behavior is still fundamentally the same component

Do not add variants for one-off color or spacing changes.

---

## 54. Component ownership

Shared components should live in a dedicated design-system or shared-UI layer.

Feature modules own:

- feature composition
- domain logic
- data loading
- navigation decisions
- feature-specific copy

Shared components own:

- visual structure
- interaction mechanics
- accessibility defaults
- reusable state presentation

---

## 55. Component documentation

Each implemented shared component should document:

- public API
- required and optional inputs
- events
- state ownership
- accessibility behavior
- supported variants
- screenshots or previews
- test coverage
- known limitations

---

## 56. Component testing

Shared components require tests for:

- default state
- all meaningful variants
- disabled state
- loading
- error where applicable
- Dynamic Type
- VoiceOver labels
- Light Mode
- Dark Mode
- Reduce Motion where applicable
- missing content
- long content
- repeated interaction

---

## 57. Legacy migration

Before rebuilding a legacy UI element:

1. identify its purpose
2. identify duplicate versions
3. determine the approved semantics
4. map to an existing component
5. create a new component only if necessary
6. remove obsolete variants
7. preserve validated outcomes; improve the behavior when a better solution is available
8. add tests

Do not port CSS class structure directly into SwiftUI component architecture.

---

## 58. Open component decisions

The following remain unresolved:

- exact bottom-navigation composition
- exact focused-card visual treatment
- exact Tales hero behavior
- exact Shared Chapter card model
- exact media viewer
- exact Tell the Hearth recording interaction
- exact AI explanation depth
- exact sheet detents
- exact plan-status presentation

These require feature-specific design and approval.

---

## 59. Document relationships

This document depends on:

- `experience-principles.md`
- `design-system.md`
- `motion.md`
- `accessibility.md`
- product-language documentation
- feature specifications
- navigation architecture

When a feature requires behavior that conflicts with a component definition, the conflict must be resolved before implementation.

---

## 60. Final component rule

> Reusable components should make Hearth more coherent without making it feel generic.

Every shared component should preserve the product’s warmth, clarity, accessibility, and relational meaning.
