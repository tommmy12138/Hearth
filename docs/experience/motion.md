# Hearth Motion

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Motion-system source of truth  
**Applies to:** SwiftUI animation, gestures, navigation transitions, sheets, focused cards, Hearth Gathering, recording, memory, accessibility, and prototype behavior  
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

This document defines how motion should behave in Hearth.

It establishes:

- motion roles
- duration ranges
- easing
- gesture response
- transition behavior
- interruption
- completion behavior
- reduced-motion alternatives
- loading animation
- recording animation
- signature spark behavior
- legacy migration rules

Motion in Hearth should clarify, connect, and soften transitions.

It should not exist merely to decorate the interface.

---

## 2. Motion philosophy

Hearth motion should feel:

- calm
- deliberate
- responsive
- natural
- restrained
- emotionally grounded
- native to iOS
- interruptible
- accessible

Hearth motion should not feel:

- abrupt
- bouncy
- playful without reason
- gamified
- theatrical
- sluggish
- attention-seeking
- overproduced

The user should notice the continuity more than the animation.

---

## 3. Legacy interpretation rule

The existing prototype contains useful motion ideas, including slower transitions, faded overlays, card movement, and the Hearth spark.

These are references, not requirements.

The rebuild should improve them when:

- native iOS behavior provides a better pattern
- accessibility improves
- the motion feels too slow
- the motion feels decorative
- the transition obscures state
- interruption behavior is weak
- gesture response is inconsistent
- performance suffers

Do not reproduce legacy animation timings merely because they already exist.

---


## Motion exploration over motion preservation

No legacy duration, easing curve, transition direction, particle behavior, or spark animation is automatically approved.

Motion should be redesigned from first principles around:

- meaning
- responsiveness
- native iOS behavior
- interruption
- accessibility
- performance
- emotional restraint

A simpler transition is preferred when it communicates the same meaning more clearly.

---

# Part I — Motion roles

## 4. Continuity motion

### Purpose

Shows that an object, person, memory, or plan continues across screens.

Examples:

- focused-person card into plan creation
- memory result into Memory Book
- group memory into Shared Chapter
- plan into completion state

### Rules

- preserve spatial or visual continuity where useful
- avoid disorienting scene changes
- do not force matched geometry when it harms performance or accessibility

---

## 5. Hierarchy motion

### Purpose

Clarifies what became primary, secondary, expanded, or dismissed.

Examples:

- opening a bottom sheet
- expanding “Why am I seeing this?”
- revealing advanced plan details
- opening AI explanation

### Rules

- motion should reinforce hierarchy
- newly revealed content should not steal focus unexpectedly
- VoiceOver focus must be managed independently of visual animation

---

## 6. Feedback motion

### Purpose

Confirms immediate interaction.

Examples:

- button press
- successful save
- swipe threshold
- toggle change
- recording start

### Rules

- immediate
- subtle
- proportional
- not a substitute for visible state or copy
- haptics may support but not replace feedback

---

## 7. Emotional motion

### Purpose

Supports rare meaningful moments.

Examples:

- Hearth Gathering completion
- memory resurfacing
- signature spark
- Tell the Hearth listening state

### Rules

- use sparingly
- must feel earned
- must have a static alternative
- must not delay the user
- must not resemble game rewards

---

## 8. System-state motion

### Purpose

Communicates progress, processing, loading, or recording.

Examples:

- AI processing
- media upload
- transcription
- Calendar refresh
- recording

### Rules

- accurately reflect state
- do not imply progress that is not known
- avoid indefinite decorative loops
- provide text or accessible state
- allow cancellation when appropriate

---

# Part II — Duration system

## 9. Duration tokens

Recommended motion durations:

- `instant` = 0 ms
- `micro` = 100–140 ms
- `fast` = 160–220 ms
- `standard` = 240–320 ms
- `slow` = 360–480 ms
- `ceremonial` = 500–700 ms maximum

Use the shortest duration that preserves comprehension.

---

## 10. Duration guidance

### Micro

Use for:

- button press
- icon state
- checkbox
- small opacity change
- scale feedback

### Fast

Use for:

- row insertion
- compact expand/collapse
- selection
- inline error
- small content replacement

### Standard

Use for:

- navigation transition
- sheet presentation
- card dismissal
- plan-state change
- memory opening

### Slow

Use for:

- full-screen affirmation
- major Hearth Gathering stage transition
- emotionally meaningful reveal

### Ceremonial

Use only for rare, approved moments.

No essential interaction should be blocked for the full ceremonial duration.

---

## 11. Timing rules

- Do not stack multiple slow animations.
- Do not delay tap response.
- Do not animate every state change.
- Do not use arbitrary durations in feature code.
- Loading duration must reflect real state, not scripted delay.
- Completion should remain dismissible immediately.

---

# Part III — Easing

## 12. Easing roles

Use a small easing family.

### Standard ease

For ordinary state transitions.

Suggested native behavior:

- easeInOut
- smooth

### Entering ease

For elements arriving or expanding.

Suggested character:

- quick start
- gentle settle
- no bounce

### Exiting ease

For dismissed or completed elements.

Suggested character:

- responsive start
- clean finish

### Gesture spring

For interactive drag and release.

Suggested character:

- low bounce
- medium response
- stable settling

---

## 13. Spring rules

Use springs for:

- card drag
- sheet settling
- interactive dismissal
- selected controls
- matched geometry where appropriate

Avoid:

- repeated bounce
- high overshoot
- elastic destructive actions
- playful springing on emotionally sensitive screens

---

# Part IV — Navigation transitions

## 14. Standard navigation

Prefer platform-consistent navigation transitions.

Do not replace familiar iOS navigation behavior without a product reason.

Requirements:

- back gesture remains predictable
- state survives interruption
- destination identity is clear
- Reduced Motion is respected
- navigation does not depend on visual animation for orientation

---

## 15. Modal presentation

Sheets and modals should:

- enter from an expected direction
- use a scrim where needed
- move focus to the new content
- return focus on dismissal
- support interactive dismissal only when safe
- protect unsaved work

---

## 16. Full-screen flow transition

Used for:

- Hearth Gathering
- onboarding
- focused completion
- Tell the Hearth where appropriate

Rules:

- clear entry and exit
- no abrupt theme change
- avoid hidden back behavior
- stage motion should not imply mandatory progression
- interrupted flow must restore coherently

---

# Part V — Focused-person card motion

## 17. Drag behavior

The card should follow the user’s finger directly.

Requirements:

- no input lag
- limited rotation
- controlled translation
- subtle secondary-card response if a stack is shown
- visible threshold feedback
- accessible non-gesture controls

---

## 18. Swipe right

Meaning:

- Make a plan

Motion should:

- reinforce forward intention
- avoid celebratory excess
- transition smoothly into planning
- prevent duplicate activation
- preserve undo if planning is not yet committed

---

## 19. Swipe left

Meaning:

- Not this week

Motion should:

- feel neutral
- avoid red
- avoid rejection symbols
- avoid aggressive ejection
- allow undo where practical
- bring the next person calmly into focus

---

## 20. Swipe threshold

The threshold must be:

- forgiving
- consistent
- reversible before release
- supported by haptic feedback where appropriate
- tested with motor accessibility needs

A partial drag must return predictably.

---

# Part VI — Hearth Gathering motion

## 21. Stage transitions

Transitions between stages should feel like one continuous reflective experience.

Preferred behavior:

- fade and slight movement
- preserved background continuity
- restrained directionality
- no hard screen cuts
- no unnecessary progress animation

---

## 22. Look-back interactions

Completing, carrying, or dismissing a prior plan should:

- update the card clearly
- avoid red failure effects
- preserve context
- avoid instantly removing content before the user understands what happened

---

## 23. Completion affirmation

The affirmation may use:

- slow fade
- gentle spark behavior
- subtle scale or light shift
- calm text reveal

It must not use:

- confetti
- fireworks
- score count-up
- bounce
- forced wait
- abrupt disappearance

The user may dismiss it immediately.

---

# Part VII — Memory motion

## 24. Opening a memory

Opening a memory should preserve continuity where practical.

Options:

- subtle scale and fade
- matched media transition
- standard navigation
- sheet for lightweight viewing

The choice depends on information architecture, not spectacle.

---

## 25. Memory creation

Saving a memory should:

- show clear progress if needed
- preserve text
- confirm success
- handle media independently
- avoid removing the composer before persistence succeeds

---

## 26. Media

Photos and video should:

- avoid unexpected autoplay
- never autoplay sound
- use calm loading placeholders
- animate aspect-ratio changes carefully
- avoid jumpy layout during loading
- support interactive full-screen dismissal where appropriate

---

## 27. Resurfaced memory

A resurfaced memory may use restrained emphasis.

Allowed:

- soft fade
- warm highlight
- subtle hero transition

Avoid:

- dramatic reveal
- emotional manipulation
- forced full-screen presentation
- repeated resurfacing animation

---

# Part VIII — Recording and AI processing

## 28. Recording state

Recording must be unmistakable.

Use:

- clear label
- timer where useful
- visible stop control
- restrained pulse
- non-color cue
- haptic confirmation

Do not rely on a glowing spark alone.

---

## 29. Recording pulse

The pulse should:

- be slow
- remain subtle
- avoid rapid flashing
- stop immediately when recording stops
- have a static Reduce Motion state

---

## 30. Transcription

When transcription appears:

- avoid character-by-character theatrical typing
- update in readable chunks
- preserve editing
- show processing separately from final text
- announce completion accessibly

---

## 31. AI processing

AI processing should communicate:

- what is happening
- whether the user may leave
- whether data is saved
- whether cancellation is possible
- failure and retry

Avoid generic magical animation that implies intelligence without information.

---

# Part IX — Loading and progress

## 32. Indeterminate loading

Use for unknown-duration tasks.

Allowed:

- system progress indicator
- restrained skeleton
- static placeholder with status text

Avoid:

- fake percentage
- excessive shimmer
- glowing loops
- indefinite decorative animation

---

## 33. Determinate progress

Use only when real progress is available.

Examples:

- media upload
- backup restore
- export
- data migration

Progress must not move backward unless the system can explain why.

---

## 34. Skeleton loading

Skeletons should:

- mirror actual layout
- use low contrast
- respect Reduce Motion
- avoid constant high-energy shimmer
- disappear only when content is ready

---

# Part X — Interruption and cancellation

## 35. Interruptible animation

All nontrivial animation should respond correctly when:

- the user taps again
- the user navigates back
- a gesture reverses
- the app backgrounds
- Reduce Motion changes
- data arrives early or late
- the operation fails

Animations should not leave components between states.

---

## 36. Repeated input

Components must prevent:

- duplicate navigation
- duplicate plan creation
- repeated dismissal
- double save
- stacked sheets
- repeated external launch

Visual feedback should begin immediately while business logic prevents duplication.

---

## 37. Cancellation

When an operation is canceled:

- motion should stop cleanly
- user-entered data should remain where appropriate
- UI state should match actual system state
- no false success should appear

---

# Part XI — Reduce Motion

## 38. Reduce Motion principle

Reduce Motion is not “remove all polish.”

It means preserve meaning while reducing spatial movement, pulsing, parallax, and prolonged animation.

---

## 39. Required alternatives

### Navigation

Replace large spatial movement with:

- fade
- short dissolve
- platform reduced transition

### Focused card

Replace flying card motion with:

- brief fade
- state replacement
- minimal translation

### Hearth Gathering

Replace stage movement with:

- fade
- instant layout update
- no delayed sequence

### Spark

Use:

- static spark
- opacity change
- no particle movement
- no heartbeat

### Recording

Use:

- static recording indicator
- timer
- clear label

### Skeleton

Use:

- static placeholder
- no shimmer

---

## 40. Reduce Transparency

Where blur or translucent material is used:

- provide opaque alternatives
- preserve contrast
- preserve hierarchy
- avoid unreadable layered backgrounds

---

# Part XII — Haptics

## 41. Haptic principles

Haptics may reinforce:

- selection
- swipe threshold
- successful save
- recording start or stop
- warning
- destructive confirmation

Haptics must not:

- fire constantly
- replace visual or accessible feedback
- celebrate ordinary relationship actions
- use strong impact for gentle interactions

---

## 42. Haptic roles

- light selection
- medium confirmation
- warning
- error
- success

Use system-standard patterns where possible.

---

# Part XIII — Performance

## 43. Performance requirements

Motion must remain smooth on supported devices.

Avoid:

- too many simultaneous blurs
- complex particle systems
- large animated shadows
- unnecessary matched geometry
- continuous offscreen animation
- large media transforms without optimization

Performance degradation is a product-quality issue.

---

## 44. Battery and background behavior

Continuous animation must stop when:

- offscreen
- app is inactive
- Reduced Motion requires it
- state no longer needs it

Recording and media state must handle background transitions explicitly.

---

# Part XIV — Motion tokens

## 45. Recommended token structure

```swift
enum HearthMotion {
    static let micro = 0.12
    static let fast = 0.20
    static let standard = 0.28
    static let slow = 0.42
    static let ceremonial = 0.60
}
```

Easing and spring definitions should also be centralized.

Example:

```swift
extension Animation {
    static let hearthStandard = Animation.easeInOut(duration: HearthMotion.standard)
    static let hearthEnter = Animation.timingCurve(0.22, 1.0, 0.36, 1.0, duration: HearthMotion.standard)
}
```

Exact values require native testing.

---

## 46. No one-off motion

Feature code should not introduce arbitrary:

- durations
- springs
- delays
- easing curves
- haptic patterns

Exceptions require documented component behavior.

---

# Part XV — Motion review

## 47. Review checklist

For every motion behavior, verify:

- What meaning does it communicate?
- Is it necessary?
- Does it respond immediately?
- Can it be interrupted?
- Is it too slow?
- Is it too expressive?
- Does it preserve state?
- Does it work with Dynamic Type?
- Does it work with VoiceOver?
- What is the Reduce Motion alternative?
- Does it perform smoothly?
- Does it create accidental duplicate actions?
- Does it still feel like Hearth?

---

## 48. Reject these patterns

Reject:

- decorative particle systems
- confetti
- bounce-heavy springs
- long forced transitions
- pulsing every active element
- hover-only animation
- looping decorative backgrounds
- dramatic card rejection
- fake AI thinking animation
- animated relationship scores
- delayed save confirmation
- animation that hides errors

---

## 49. Open motion decisions

The following require feature-specific approval:

- exact focused-card drag physics
- exact Hearth Gathering stage transition
- exact spark animation
- exact completion affirmation sequence
- exact Tell the Hearth recording behavior
- exact media transition
- exact Tales resurfacing treatment
- exact bottom-sheet detents and spring
- exact matched-geometry usage

Legacy behavior may inform these decisions but does not settle them.

---

## 50. Document relationships

This document depends on:

- `experience-principles.md`
- `design-system.md`
- `components.md`
- `accessibility.md`
- feature specifications
- navigation architecture

---

## 51. Final motion principle

> Motion in Hearth should help the user feel continuity, not spectacle.

When motion competes with the person, memory, or intention at the center of the experience, it is too much.
