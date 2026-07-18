# Hearth Accessibility

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Accessibility source of truth  
**Applies to:** Product design, SwiftUI implementation, prototypes, components, navigation, motion, media, AI, permissions, QA, and release readiness  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-17

---

## 1. Purpose of this document

This document defines Hearth’s accessibility requirements.

Accessibility is not a finishing pass.

It must shape:

- product decisions
- information architecture
- component APIs
- navigation
- copy
- motion
- media
- permissions
- error handling
- testing
- release approval

A feature is not complete if a user cannot understand and complete it accessibly.

---

## 2. Accessibility principles

Hearth must be:

- perceivable
- operable
- understandable
- robust
- respectful of user settings
- resilient to larger text
- usable without color
- usable without gestures
- usable with assistive technology
- usable during failure and interruption

Accessibility should not create a second, reduced product.

The accessible path must preserve the same meaning, agency, and outcome.

---

## 3. Legacy reference standard

Legacy Hearth may contain useful accessibility clues, but it is not an accessibility standard.

Every legacy pattern must be re-evaluated for:

- VoiceOver
- Dynamic Type
- contrast
- touch target size
- gesture alternatives
- Reduce Motion
- Reduce Transparency
- keyboard behavior
- localization
- interruption
- error recovery

A visually faithful port that preserves inaccessible behavior is not acceptable.

---

# Part I — Platform accessibility

## 4. Native-first behavior

Prefer native iOS controls and semantics when they provide:

- expected VoiceOver behavior
- Dynamic Type
- focus handling
- keyboard support
- switch behavior
- date and time selection
- permission flow
- rotor support
- reduced-motion adaptation

Custom controls require equivalent or better accessibility.

---

## 5. Supported accessibility settings

Hearth must account for:

- VoiceOver
- Dynamic Type
- Bold Text
- Increase Contrast
- Differentiate Without Color
- Reduce Motion
- Reduce Transparency
- Button Shapes
- Switch Control
- Voice Control
- Full Keyboard Access where applicable
- larger accessibility text sizes
- system Light and Dark appearance

---

# Part II — Dynamic Type

## 6. Dynamic Type requirement

All user-facing text must use scalable type.

Core content must not use fixed point sizes without an approved exception.

---

## 7. Layout behavior at larger sizes

At larger text sizes:

- content may wrap
- rows may become vertical
- buttons may expand
- labels may move above controls
- side-by-side actions may stack
- cards may grow
- screens may scroll
- metadata may move below primary content

Do not preserve compact layout at the expense of readability.

---

## 8. Fixed-height prohibition

Do not use fixed-height containers for:

- headings
- body text
- buttons with text
- settings rows
- person rows
- plan cards
- memory cards
- permission explanations
- error messages

Exceptions require proof that text cannot grow.

---

## 9. Truncation

Truncation is acceptable only when:

- the content is supplementary
- the full value is accessible elsewhere
- the user can open or expand it
- meaning is not lost

Do not truncate:

- primary action labels
- person names without recovery
- destructive consequences
- error messages
- permission explanations
- plan actions
- memory text when viewing the memory

---

## 10. Accessibility text-size testing

Every screen must be tested at:

- default text size
- one larger standard size
- largest accessibility category

Critical flows must remain completable at the largest accessibility size.

---

# Part III — VoiceOver

## 11. Labeling

Every interactive element must have a meaningful accessibility label.

Labels should describe:

- object
- action
- current state
- destination where useful

Bad:

- “Button”
- “Arrow”
- “Card”
- “Swipe right”
- “More”

Good:

- “Make a plan with Maya”
- “Open Maya’s Memory Book”
- “Calendar connected”
- “Delete this memory”
- “Show why Maya was suggested”

---

## 12. Hints

Use hints when the result is not obvious from the label.

Examples:

- “Opens plan details”
- “Removes this person from weekly suggestions”
- “Opens the system Messages app”

Do not repeat the label in the hint.

---

## 13. Traits

Use appropriate traits for:

- buttons
- headings
- links
- selected items
- adjustable controls
- images
- static text

Do not overload traits.

---

## 14. Reading order

Reading order must follow the visual and logical hierarchy.

For each screen:

1. title or context
2. primary content
3. explanation
4. primary action
5. secondary actions
6. supporting detail

Do not let decorative elements interrupt the reading order.

---

## 15. Grouping

Group elements when they represent one understandable unit.

Examples:

- avatar + person name + relationship label
- plan action + timing + status
- memory text + date + people

Do not group interactive controls into one inaccessible block.

---

## 16. Focus management

When presenting:

- sheet
- modal
- alert
- full-screen flow
- permission explainer
- error
- completion affirmation

Move focus to the new context.

On dismissal, return focus to a sensible origin.

---

## 17. Announcements

Announce meaningful state changes such as:

- Memory saved
- Reminder created
- Recording started
- Recording stopped
- Plan rescheduled
- Error occurred
- Next person loaded
- AI result ready

Avoid announcing every visual change.

---

## 18. Custom actions

Use custom accessibility actions when they improve efficiency.

Examples for a plan card:

- Mark complete
- Reschedule
- Edit
- Cancel

Visible controls must still exist where appropriate.

---

# Part IV — Gestures and motor accessibility

## 19. Gesture alternatives

No meaningful action may require:

- swipe
- drag
- long press
- pinch
- multi-finger gesture
- precise timing

Provide visible, accessible alternatives.

---

## 20. Focused-person card

The focused-person card must provide:

- Make a plan button
- Not this week button
- Reach out now button where supported
- Why am I seeing this? action

Swipe behavior is supplemental.

---

## 21. Drag and reorder

If drag and reorder are introduced:

- provide move up/down actions
- announce position
- preserve focus
- avoid precision-only interaction

---

## 22. Touch targets

Minimum touch target:

- 44 by 44 points

Targets should be larger for:

- primary actions
- destructive confirmations
- recording controls
- floating navigation
- gesture alternatives

Visual size may be smaller if the hit area remains sufficient.

---

## 23. Spacing between controls

Adjacent controls must have enough separation to prevent accidental activation.

Do not place:

- Delete beside Save
- Cancel beside destructive action without spacing
- tiny icons beside swipe areas
- multiple compact actions in crowded cards

---

## 24. Repeated input protection

Accessible and standard controls must prevent:

- double save
- duplicate plan creation
- stacked sheets
- repeated external launch
- repeated delete
- duplicate notification creation

---

# Part V — Color and contrast

## 25. Contrast

All text and meaningful graphics must meet approved contrast standards.

At minimum:

- normal text: WCAG AA
- large text: WCAG AA large-text threshold
- controls and icons: sufficient non-text contrast
- selected states: distinguishable
- focus indicators: clearly visible

---

## 26. Differentiate without color

Color must not be the only indicator of:

- selection
- completion
- error
- warning
- recording
- connected state
- plan status
- category
- swipe meaning

Use combinations of:

- label
- icon
- border
- shape
- pattern
- position
- state text

---

## 27. Dark and Light Mode

Accessibility must be verified separately in both themes.

Do not assume a token that passes in one theme passes in the other.

---

## 28. Media overlays

Text over photos or video must use:

- contrast treatment
- scrim
- material
- alternative placement
- or another reliable method

Do not rely on image content remaining dark or light.

---

# Part VI — Motion and sensory accessibility

## 29. Reduce Motion

When Reduce Motion is enabled:

- remove large spatial transitions
- remove parallax
- stop decorative particles
- stop heartbeat effects
- reduce swipe-flight animation
- avoid long fades
- avoid repeated pulse
- preserve immediate state change

---

## 30. Flashing

Do not use flashing content.

Recording and error indicators must not flash rapidly.

---

## 31. Auto-play

Video must not autoplay with sound.

Avoid autoplay entirely unless the user explicitly initiates it and the feature requires it.

---

## 32. Reduce Transparency

Provide opaque alternatives for:

- bottom navigation
- sheets
- overlays
- blurred headers
- translucent cards

Hierarchy and contrast must remain intact.

---

# Part VII — Forms and input

## 33. Labels

Every field must have a persistent label.

Placeholder text is not a sufficient label.

---

## 34. Instructions

Place instructions before the field or group they describe.

Do not rely on error-only explanation.

---

## 35. Validation

Validation should be:

- specific
- inline
- announced
- associated with the field
- non-blaming
- preserved after failure

Do not clear input after validation failure.

---

## 36. Keyboard behavior

Forms must handle:

- keyboard appearance
- focus progression
- return key behavior
- dismissal
- content scrolling
- external keyboard
- larger text

The active field and primary action must remain reachable.

---

## 37. Input alternatives

Where voice input exists, text input must remain available.

Where photo or video input exists, text memory creation must remain available.

Where Contacts exists, manual person creation must remain available.

---

# Part VIII — Navigation

## 38. Navigation clarity

Users must understand:

- current location
- current object
- back behavior
- close behavior
- completion destination
- whether a flow is modal

VoiceOver users must receive equivalent orientation.

---

## 39. Bottom navigation

Bottom navigation must provide:

- accessible tab labels
- selected state
- logical order
- sufficient target size
- no content overlap
- no hidden gesture requirement

The signature Hearth action must not confuse tab structure.

---

## 40. Deep links and notifications

Opening from a notification must:

- land on the correct object
- announce context
- handle deleted or stale data
- provide a clear path back
- avoid trapping the user

---

# Part IX — Components and feature areas

## 41. My Folks

Must support:

- accessible person list
- search
- clear add action
- manual add
- Contacts permission states
- duplicate resolution
- person removal consequences

---

## 42. Person profile

Must provide:

- clear person heading
- structured sections
- accessible actions
- Memory Book entry
- plans
- relevant history
- mute or recommendation controls
- removal behavior

---

## 43. Individual Memory Book

Must support:

- heading structure
- readable memory order
- accessible media
- search
- add-memory action
- clear edit and delete actions
- original user-authored content
- chapter and group associations

---

## 44. Tales

Must provide:

- meaningful section headings
- accessible search
- distinct result types
- clear source context
- no feed-only navigation
- sensible focus after opening and returning

---

## 45. Tending

Must support:

- understandable suggestion reason
- accessible planning actions
- plan status
- rescheduling
- reminder control
- completion
- cancellation
- empty and failure states

---

## 46. Hearth Gathering

Must support:

- clear stage orientation
- exit at any stage
- no gesture-only progression
- preserved state
- accessible look-back actions
- accessible plan review
- dismissible affirmation
- Reduce Motion

---

## 47. Groups

Must support:

- member selection
- member announcement
- group name
- Group Memory association
- Shared Chapter association
- membership-change consequences
- duplicate prevention

---

## 48. You

Settings must:

- expose actual state
- use native controls where possible
- explain integration status
- distinguish denied, limited, revoked, and unavailable
- provide privacy and data controls
- support large text and VoiceOver

---

# Part X — Media accessibility

## 49. Images

Meaningful images need:

- accessibility label
- description
- caption
- or user-editable alternative text where appropriate

Decorative images should be hidden from accessibility.

---

## 50. Video

Video must support:

- play/pause
- scrub or seek where appropriate
- captions if speech is present and available
- no autoplay sound
- clear duration
- accessible controls
- orientation changes
- failure state

---

## 51. User-generated media descriptions

Hearth may:

- invite the user to add a description
- suggest AI-generated description for review
- use captions or memory text as context

AI-generated descriptions must remain editable and labeled where needed.

---

## 52. Audio and recording

Recording controls must expose:

- state
- duration
- start
- stop
- cancel
- permission
- processing
- failure

Transcription must be editable.

---

# Part XI — AI accessibility

## 53. AI output clarity

AI-generated content must be understandable without visual styling alone.

Use explicit labels where needed.

Examples:

- AI suggestion
- Based on your saved note
- Suggested chapter

---

## 54. AI correction

Users must be able to:

- edit output
- dismiss output
- report wrong information
- inspect source context
- understand uncertainty

These controls must be accessible.

---

## 55. AI processing state

Processing must communicate:

- what is happening
- whether the user may leave
- whether input is saved
- whether retry is available

Do not rely only on animation.

---

# Part XII — Permissions and privacy

## 56. Permission explainers

Before a system prompt, explain:

- what access is requested
- why it helps
- what is optional
- what happens if declined

The explainer must be readable and navigable with VoiceOver.

---

## 57. Denied and revoked permissions

The app must provide an accessible path to:

- continue without access
- understand reduced behavior
- open Settings where appropriate
- retry
- unlink
- preserve existing Hearth data

---

## 58. Privacy controls

Privacy and data controls must be:

- discoverable
- clearly labeled
- understandable
- accessible
- explicit about consequence

Deletion must not rely on a hidden gesture.

---

# Part XIII — Error and recovery

## 59. Error announcements

Errors must be announced when they affect task completion.

The user should know:

- what failed
- what was preserved
- what to do next

---

## 60. Retry

Retry controls must:

- be reachable
- be clearly labeled
- avoid duplicate operations
- preserve focus where possible

---

## 61. Offline and unavailable services

Hearth must distinguish:

- offline
- AI unavailable
- Calendar unavailable
- Contacts unavailable
- media unavailable
- permission denied
- server error

These states require different recovery paths.

---

# Part XIV — Localization and language

## 62. Long-string resilience

Layouts must support longer text.

Do not:

- fix widths around English labels
- truncate critical translations
- embed text inside images
- rely on compact English word length

---

## 63. Chinese and multilingual support

Hearth should preserve:

- hierarchy
- warmth
- readability
- action clarity

Typography choices must account for scripts beyond Latin.

Do not assume the editorial Latin serif has a suitable Chinese equivalent.

---

## 64. Plain language

Accessibility includes cognitive clarity.

Use:

- direct sentences
- familiar terms
- explicit consequences
- consistent terminology
- short instructions

Avoid:

- jargon
- metaphor overload
- ambiguous buttons
- unexplained AI language

---

# Part XV — Testing

## 65. Required manual testing

Critical flows must be manually tested with:

- VoiceOver
- largest Dynamic Type
- Reduce Motion
- Differentiate Without Color
- Increase Contrast
- Light Mode
- Dark Mode

---

## 66. Critical accessible flows

At minimum, test:

1. Complete onboarding.
2. Add a person manually.
3. Add a person from Contacts.
4. Open a person profile.
5. Open an Individual Memory Book.
6. Create a text memory.
7. Add photo or video.
8. Search Tales.
9. Use a focused-person card without swiping.
10. Create a plan.
11. Create and edit a reminder.
12. Open from a notification.
13. Complete, reschedule, and cancel a plan.
14. Complete Hearth Gathering.
15. Create a Group Memory.
16. Open a Shared Chapter.
17. Change integration settings.
18. Correct AI output.
19. Recover from a failed save.
20. Delete and recover or confirm data consequences.

---

## 67. Automated checks

Use automated accessibility checks where available for:

- missing labels
- small hit targets
- contrast
- clipped text
- invalid traits
- duplicate identifiers
- accessibility audit warnings

Automation does not replace manual assistive-technology testing.

---

## 68. Accessibility regression tests

Confirmed accessibility defects require regression coverage where practical.

Examples:

- clipped settings text
- inaccessible swipe-only action
- wrong VoiceOver order
- hidden keyboard action
- missing error announcement
- overlapping bottom navigation

---

# Part XVI — Acceptance criteria

## 69. Feature acceptance

Every feature specification must include:

- Dynamic Type behavior
- VoiceOver labels
- reading order
- gesture alternatives
- color-independent state
- Reduce Motion behavior
- permission behavior
- error announcements
- keyboard behavior
- media accessibility where relevant

---

## 70. Release blockers

The following are Blocking:

- core flow cannot be completed with VoiceOver
- primary action inaccessible at large text size
- gesture-only essential action
- unreadable contrast
- destructive action without accessible consequence
- hidden recording state
- inaccessible permission flow
- content obscured by keyboard or bottom navigation
- critical error not exposed to assistive technology

---

## 71. Important issues

Examples:

- inefficient reading order
- missing optional hint
- weak selected-state distinction
- inconvenient focus return
- incomplete media description
- awkward layout at very large text

Important issues require ownership and milestone.

---

# Part XVII — Governance

## 72. Accessibility review ownership

The Hearth Experience agent must:

- define requirements
- review language and interaction
- inspect Dynamic Type and VoiceOver
- identify blockers

The Hearth Developer must:

- implement semantics
- use native controls where appropriate
- preserve focus and state
- fix audit warnings

The Hearth Logic & QA agent must:

- test complete flows
- verify error and permission states
- record regression evidence

The Hearth Lead must:

- prevent accessibility work from being cut silently
- approve exceptions
- block release when core access fails

---

## 73. Exception process

An accessibility exception requires:

1. exact limitation
2. affected users
3. reason
4. attempted alternatives
5. mitigation
6. owner
7. deadline
8. explicit approval

“Too difficult” is not sufficient.

---

## 74. Document relationships

This document works with:

- `experience-principles.md`
- `design-system.md`
- `components.md`
- `motion.md`
- `docs/architecture/navigation.md`
- feature specifications
- testing standards

---

## 75. Final accessibility principle

> Hearth must be fully usable by people who experience the interface differently.

Accessibility is part of whether Hearth truly helps someone show up—not an optional layer added afterward.
