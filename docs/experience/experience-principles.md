# Hearth Experience Principles

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Experience source of truth  
**Applies to:** UI, UX, interaction design, navigation, layout, motion, accessibility, product language, feature specifications, and implementation review  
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

This document defines how Hearth should feel and behave as an experience.

It turns the product vision and principles into concrete UX and UI rules.

It governs:

- visual hierarchy
- interaction structure
- layout
- information density
- navigation
- motion
- accessibility
- feedback
- empty, loading, error, and interrupted states
- privacy communication
- emotional tone
- continuity across Hearth, Tending, My Folks, Tales, and You

These principles are not visual taste.

They are product behavior expressed through design.

---

## 2. Experience goal

Hearth should help the user move through emotionally meaningful decisions with clarity, calm, and confidence.

The experience should make it easier to:

- notice what matters
- understand why
- choose freely
- make a plan
- follow through
- remember
- return later without losing context

The interface should reduce friction without reducing meaning.

---

## 3. Experience character

Hearth should feel:

- warm
- calm
- grounded
- editorial
- spacious
- human
- private
- intimate without being invasive
- thoughtful
- native to iOS
- emotionally safe
- quietly intelligent

Hearth should not feel:

- clinical
- corporate
- transactional
- crowded
- gamified
- childish
- overly sentimental
- theatrical
- like a CRM
- like a dashboard
- like a dating app
- like a generic AI chat interface
- like a productivity system

---

## 4. Experience priority order

When design values conflict, use this order:

1. comprehension
2. accessibility
3. user agency
4. emotional safety
5. privacy and trust
6. task completion
7. product coherence
8. visual refinement
9. novelty
10. decorative delight

A beautiful screen that is confusing is not successful.

A fast flow that hides consequences is not successful.

A minimal screen that removes essential context is not successful.

---


## The experience may be substantially redesigned

The legacy interface is not the target experience.

Designers and agents are expected to improve:

- hierarchy
- navigation
- component choice
- density
- spacing
- interaction
- accessibility
- native behavior
- emotional pacing
- information architecture

The experience should preserve Hearth’s approved identity and capabilities, not its accidental layout decisions.

A new design should be judged against current principles and user outcomes, not resemblance to the prototype.

---

# Part I — Hierarchy and layout

## 5. One primary decision at a time

Every meaningful screen should make the primary user decision clear.

The user should be able to answer:

- What am I looking at?
- Why is it here?
- What can I do?
- What happens next?

Avoid presenting multiple equally dominant actions.

Use visual hierarchy to distinguish:

- primary action
- secondary action
- context
- optional detail
- destructive action

---

## 6. Focused relationship decisions

When the user is choosing how to show up:

- focus on one person or one meaningful decision
- avoid dense ranked lists
- avoid performance metrics
- avoid competing cards
- preserve enough context to make the choice understandable
- provide a clear exit
- provide an accessible alternative to gestures

The focused-person-card pattern should feel intentional, not disposable.

---

## 7. Spacious, not empty

Hearth should use space to create calm and hierarchy.

Spacing should:

- separate decisions
- protect emotional focus
- improve readability
- support touch
- distinguish sections
- reduce visual pressure

Spacing should not:

- create excessive scrolling
- hide the primary action
- force large empty areas without purpose
- reduce information clarity

---

## 8. Editorial hierarchy

Hearth should feel more like a thoughtful editorial experience than a dashboard.

Prefer:

- meaningful headlines
- strong typographic hierarchy
- carefully grouped context
- restrained cards
- calm section rhythm
- content-led layouts

Avoid:

- equal-weight modules
- excessive card grids
- dense metric blocks
- repeated containers around every element
- visual noise
- dashboard widgets

---

## 9. Content before chrome

The person, memory, plan, or moment should remain the visual center.

Navigation, controls, and decoration should support the content.

Avoid:

- oversized toolbars
- decorative backgrounds competing with content
- excessive icons
- heavy borders
- redundant labels
- persistent controls that do not serve the current task

---

## 10. Keep important content visible

Where practical:

- primary actions should not require unnecessary scrolling
- critical context should remain near the decision
- content must not sit behind bottom navigation
- sheets and keyboards must not hide controls
- safe areas must be respected
- text growth must not make the main action unreachable

Do not compress content so aggressively that clarity is lost.

---

# Part II — Navigation and continuity

## 11. Stable product areas

The user should develop a reliable mental model of:

- Hearth
- Tending
- My Folks
- Tales
- You

The exact tab arrangement may vary, but the responsibilities must remain coherent.

Avoid moving the same function between areas without clear reason.

---

## 12. Navigation should answer “where am I?”

Every screen should provide enough orientation to understand:

- current area
- current person, memory, plan, group, or chapter
- whether the user is in a temporary flow
- how to leave
- where completion leads

Do not rely only on animation or memory.

---

## 13. Back, close, cancel, and done are different

Use:

- **Back** to return within navigation history
- **Close** to dismiss a modal or temporary layer
- **Cancel** to stop a specific operation
- **Done** only when the meaning is obvious
- **Save** when content is being committed
- **Keep editing** when preventing accidental loss

Do not use these labels interchangeably.

---

## 14. Preserve continuity

The user should not lose context when moving between:

- a recommendation and a person profile
- a person profile and a Memory Book
- Tales and a source memory
- a group memory and its people
- Hearth Gathering and Tending
- a reminder and its plan

Transitions must preserve:

- identity
- selected object
- scroll or focus where appropriate
- state
- unsaved work where practical

---

## 15. Persistent navigation

Bottom navigation should remain persistent where appropriate.

It may be temporarily hidden or transformed only when:

- focus genuinely requires it
- the user can clearly leave
- the destination after completion is defined
- accessibility is preserved
- the behavior is documented

---

# Part III — Interaction

## 16. Direct manipulation must remain understandable

Gestures may make Hearth feel natural.

They must not be the only path.

For every important gesture:

- provide an accessible control
- communicate the meaning
- allow recovery where practical
- avoid accidental destructive outcomes
- support VoiceOver
- avoid relying on hidden discovery

---

## 17. Swipe behavior

For focused-person planning:

- swipe right means make a plan
- swipe left means not this week
- left must not feel like rejection
- equivalent buttons must exist
- motion should reinforce meaning
- undo should be available where practical
- rapid gestures must not create duplicate or skipped state

---

## 18. Touch targets

Interactive targets must be comfortably tappable.

Do not reduce targets merely to fit a visual concept.

Icon-only controls must:

- have accessible labels
- have clear hit areas
- show state
- avoid relying on subtle color changes

---

## 19. Progressive disclosure

Show the minimum necessary for the current decision.

Reveal more when the user asks or when consequences require it.

Use progressive disclosure for:

- deeper context
- advanced plan details
- AI explanation
- privacy details
- memory organization
- media controls
- group membership
- integration settings

Do not hide:

- why something appeared
- what data is used
- what an action will do
- whether something is optional
- destructive consequences
- save state

---

## 20. Forms

Forms should be short and forgiving.

Prefer:

- sensible defaults
- optional fields
- inline validation
- preserved input
- clear labels
- native controls
- small steps where needed

Avoid:

- long onboarding forms
- forced categorization
- unnecessary required fields
- technical labels
- resetting input after failure
- validation only after submission

---

## 21. Search

Search should be available where the volume of content makes browsing inefficient.

Likely surfaces include:

- Tales
- My Folks
- Memory Books
- Shared Chapters

Search must define:

- searchable fields
- empty state
- no-results state
- result type
- source context
- opening destination
- privacy and indexing behavior

---

# Part IV — Feedback and state

## 22. Every action needs appropriate feedback

The user should know whether an action:

- started
- succeeded
- failed
- is still processing
- requires permission
- created an external effect
- changed data
- can be undone

Feedback should be proportional.

A small reversible action may use a subtle confirmation.

A destructive or external action may require stronger confirmation.

---

## 23. Loading states

Loading should:

- preserve context
- avoid layout jumps
- communicate progress when delay is meaningful
- avoid fake progress
- allow cancellation when appropriate
- distinguish loading from empty

Do not show an empty state before data has finished loading.

---

## 24. Empty states

Every empty state should answer:

- Why is this empty?
- Is that okay?
- What can I do next?
- Can I continue without optional access?

Empty states must not imply failure.

---

## 25. Error states

Errors should:

- explain what failed
- explain what remains safe
- offer a next step
- avoid blame
- preserve user-entered data
- distinguish technical failure from user choice
- avoid generic copy where a specific recovery exists

---

## 26. Interrupted states

Flows must define behavior when:

- the app backgrounds
- the app closes
- permission prompts interrupt
- an external app opens
- the user changes tabs
- a call or message action occurs
- AI or network work continues
- media selection is canceled

The user should return to a coherent state.

---

## 27. Partial states

Hearth must support partial information.

Examples:

- person without photo
- memory without media
- plan without date
- group without all details
- AI result unavailable
- calendar disconnected
- contact method missing

The UI must not appear broken when optional data is absent.

---

## 28. Stale states

When data may be outdated:

- explain or refresh where needed
- avoid pretending certainty
- preserve user control
- avoid destructive automatic replacement
- handle deleted or changed external data

Examples:

- changed Contact
- removed Calendar event
- unavailable photo
- outdated AI summary

---

# Part V — Memory experience

## 29. Memory Books should feel personal

An Individual Memory Book should feel like a living record of a relationship.

It should emphasize:

- meaningful moments
- continuity
- original user voice
- media
- promises
- important details
- time

It should not feel like:

- a spreadsheet
- an audit log
- a CRM record
- a surveillance file
- an AI-generated biography

---

## 30. Tales should support rediscovery

Tales should help the user find memories worth returning to.

It may include:

- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- featured memories
- search
- resurfaced moments

Tales must not become an infinite feed.

The experience should feel curated by relevance and user intent, not engagement optimization.

---

## 31. One memory, many views

A memory may appear in:

- a person profile
- an Individual Memory Book
- Tales
- a Group Memory
- a Shared Chapter
- Hearth resurfacing

These are views of one authoritative memory.

The UI must not imply multiple copies exist unless they actually do.

Edit and deletion behavior must remain consistent across surfaces.

---

## 32. Media

Photos and video should:

- support memory meaning
- load gracefully
- preserve text when unavailable
- show clear selection and deletion behavior
- handle aspect ratio intentionally
- avoid dominating every memory
- include accessible labels or descriptions where appropriate
- define playback and sound behavior
- respect privacy

---

## 33. AI in memory

AI may help:

- extract useful details
- organize memories
- suggest chapters
- summarize with source traceability
- resurface relevant context
- improve search
- identify promises or dates

The experience must:

- distinguish AI output
- preserve original content
- allow correction
- show uncertainty
- avoid replacing the user’s voice
- avoid invented narrative

---

# Part VI — Planning and Tending

## 34. Tending should feel active, not demanding

Tending is where attention becomes action.

It should provide:

- focused suggestions
- current plans
- clear timing
- immediate actions
- rescheduling
- calm completion

It should not feel like a backlog.

---

## 35. Plan creation

Plan creation should make it easy to answer:

- who
- what
- when
- whether a reminder helps
- whether Calendar should be involved

Do not require more detail than the user needs.

---

## 36. Plans should remain editable

The user must be able to:

- change the action
- change timing
- reschedule
- remove reminders
- cancel
- correct completion
- preserve notes

A plan is an intention, not a contract.

---

## 37. Group planning

Group planning should:

- identify the group clearly
- show included people
- avoid duplicate plans
- allow membership changes
- connect to Group Memories and Shared Chapters
- preserve person-level associations
- remain understandable after edits or deletions

---

# Part VII — Hearth Gathering

## 38. Hearth Gathering should feel like a pause

The experience should help the user:

- arrive
- look back
- notice
- choose
- plan forward
- review
- finish

It should not feel like:

- a weekly performance review
- a mandatory ritual
- a multi-step form
- a guilt recap

---

## 39. Flow pacing

The flow should move deliberately.

Avoid:

- abrupt stage changes
- long forced delays
- excessive animation
- repeated confirmation
- visible step numbering unless useful
- automatic advancement before the user understands the state

---

## 40. Completion affirmation

A completion affirmation may:

- acknowledge intention
- reinforce the user’s chosen people
- transition to Tending

It must be:

- brief
- dismissible
- non-gamified
- grounded
- compatible with Reduce Motion
- visually coherent with Hearth

---

# Part VIII — Integrations and permissions

## 41. Explain value before permission

Before requesting Contacts, Calendar, Photos, video, or notifications:

- explain the benefit
- explain what is accessed
- explain optionality
- explain what happens if declined

Do not rely on the system prompt alone.

---

## 42. Connected, denied, limited, revoked, unavailable

Every integration must design for:

- not requested
- connected
- denied
- limited
- revoked
- unavailable
- error
- reconnecting

The UI must not collapse all non-connected states into one generic message.

---

## 43. Contacts

Contacts UI should:

- let the user choose people
- avoid bulk import by default
- show duplicate resolution
- distinguish Contact data from Hearth context
- support manual creation
- explain unlink behavior

---

## 44. Calendar

Calendar UI should:

- show what context Hearth uses
- make read and write behavior clear
- never imply an event was created when it was not
- preserve Hearth plans after failure
- show connection control in You
- avoid exposing irrelevant event details

---

## 45. Photos and video

Media permission should occur when the user chooses to add media.

The experience should:

- prefer limited selection
- show what was selected
- allow replacement
- allow removal
- preserve non-media content
- explain storage where relevant

---

## 46. AI controls

The user should understand:

- where AI is used
- what data may be processed
- what can be corrected
- what can be disabled
- what fallback exists
- whether output is generated or user-authored

AI controls belong in You and in context where AI acts.

---

# Part IX — Accessibility

## 47. Accessibility is a release requirement

A core flow is incomplete if it cannot be completed accessibly.

Accessibility applies to:

- onboarding
- navigation
- Tending
- focused cards
- plans
- Memory Books
- Tales
- Hearth Gathering
- settings
- permissions
- media
- errors
- confirmations

---

## 48. Dynamic Type

Text must grow without:

- clipping
- overlap
- hidden controls
- unreadable truncation
- broken hierarchy
- inaccessible scrolling

Do not lock text into fixed-height containers.

---

## 49. VoiceOver

VoiceOver must provide:

- meaningful labels
- logical reading order
- state
- action
- consequence
- progress where relevant
- announcement of errors and major changes

Decorative elements should not create noise.

---

## 50. Reduce Motion

When Reduce Motion is enabled:

- remove unnecessary movement
- replace spatial transitions with fades or instant changes where appropriate
- avoid parallax
- avoid delayed completion
- preserve hierarchy and state comprehension

---

## 51. Color and contrast

Do not communicate meaning through color alone.

All text and controls must meet approved contrast requirements.

Selected, warning, success, and disabled states need non-color cues.

---

## 52. Gesture alternatives

Swipe, drag, long press, and other gestures require accessible alternatives when they control meaningful behavior.

---

# Part X — Motion and emotional tone

## 53. Motion should explain

Motion may communicate:

- continuity
- hierarchy
- transition
- completion
- expansion
- dismissal

Motion should not exist only for spectacle.

---

## 54. Timing

Transitions should feel deliberate but not slow.

The exact duration system belongs in `motion.md`.

Experience review should reject:

- abrupt appearance
- long blocking animation
- repeated bounce
- celebratory motion
- inconsistent easing
- motion that hides loading or failure

---

## 55. Emotional restraint

Do not overuse:

- affirmations
- fire metaphors
- emotional copy
- dramatic full-screen moments
- praise
- sentimental prompts

The most emotional parts of Hearth should feel earned.

---

# Part XI — Visual consistency

## 56. Design tokens

Before adding a visual value:

1. check the design system
2. reuse an existing token
3. confirm semantic role
4. avoid near-duplicates
5. define Light and Dark behavior
6. verify accessibility

Hardcoded visual values should be flagged unless justified.

---

## 57. Component reuse

Reuse components when:

- behavior is the same
- hierarchy is the same
- state logic is the same
- accessibility is the same

Do not force reuse when it hides meaningful semantic differences.

---

## 58. Platform behavior

Hearth should feel native to iOS.

Prefer:

- familiar navigation behavior
- native control expectations
- platform-consistent gestures
- safe-area support
- keyboard avoidance
- native permission timing
- Dynamic Type
- VoiceOver semantics

Avoid copying Android or desktop conventions.

---

# Part XII — Review standard

## 59. Required state review

Every feature review must inspect:

- initial
- loading
- empty
- ready
- partial
- success
- error
- interrupted
- stale
- denied permission
- limited permission
- revoked permission
- offline or unavailable service
- repeated action
- rapid action
- relaunch

---

## 60. Required screen review

For every screen or surface, verify:

- purpose
- primary action
- secondary actions
- hierarchy
- navigation
- empty state
- loading state
- error state
- accessibility
- Dark Mode
- Dynamic Type
- safe areas
- keyboard behavior
- Reduce Motion
- persistence
- source of truth
- completion destination

---

## 61. Experience acceptance criteria

Experience criteria must be observable.

Weak:

- “The screen should feel warm.”

Strong:

- “The primary action is visually dominant, no more than one high-emphasis action appears in the decision area, and failure copy preserves user-entered information.”

---

## 62. Experience anti-patterns

Reject or revise:

- dashboard density
- unexplained AI
- gesture-only flow
- hidden permission consequences
- inaccessible cards
- fixed-height text
- destructive action without clear consequence
- duplicated memory surfaces
- ambiguous navigation
- excessive modal stacking
- toast-only critical feedback
- content behind bottom navigation
- visual urgency without real urgency
- inconsistent terminology
- settings that do not match actual behavior

---

## 63. Agent enforcement

The Hearth Lead must:

- protect experience principles during scope decisions
- resolve conflicts
- reject misaligned implementation

The Hearth Experience agent must:

- define and verify UX, UI, language, accessibility, and motion requirements
- distinguish blocking issues from polish

The Hearth Architect must:

- ensure the architecture supports state continuity, accessibility, and honest UI behavior

The Hearth Developer must:

- implement approved experience behavior
- reuse tokens and components
- preserve state and accessibility
- report deviations

The Hearth Logic & QA agent must:

- test states, transitions, permissions, gestures, persistence, and failures

---

## 64. Document boundaries

This document defines experience principles.

It does not define:

- exact colors
- exact typography values
- exact spacing values
- exact component specifications
- exact motion durations
- exact navigation graph
- feature-specific screen designs

Those belong in:

- `design-system.md`
- `components.md`
- `motion.md`
- `accessibility.md`
- `docs/architecture/navigation.md`
- feature specifications

---

## 65. Final experience principle

> Hearth should make emotionally meaningful action feel clear, calm, and possible.

The interface should never become more important than the person the user is trying to remember.
