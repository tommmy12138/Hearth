# Hearth Design System

## Design Character

Hearth should feel:

- warm
- calm
- intimate
- thoughtful
- grounded
- quietly beautiful
- native to iOS

It should not feel:

- clinical
- gamified
- crowded
- trendy for its own sake
- corporate
- overly cute
- like a CRM
- like a productivity dashboard

## Core Design Principle

The interface should help the user notice people, not software.

Design should reduce cognitive load and emotional friction.

## Hierarchy

Each screen should have one primary purpose.

Use hierarchy in this order:

1. placement
2. spacing
3. size
4. typography
5. contrast
6. decoration

Do not use extra cards, borders, shadows, or colors to compensate for weak hierarchy.

## Layout

- Respect iOS safe areas.
- Avoid content hidden behind the bottom bar, keyboard, notch, or Dynamic Island.
- Prefer generous spacing over dense layouts.
- Keep primary content visible without unnecessary scrolling when practical.
- Align related content to a consistent grid.
- Avoid arbitrary spacing values when an existing token works.
- Review long text and small-screen behavior.

## Typography

- Support Dynamic Type.
- Do not rely on fixed-height text containers.
- Preserve readable line lengths.
- Use weight sparingly.
- Avoid using many nearly identical font sizes.
- Let typography establish hierarchy before adding decoration.
- Test long names, long translated copy, and accessibility sizes.

## Color

- Use semantic color roles rather than one-off values.
- Preserve hierarchy in both Light and Dark Mode.
- Do not rely on color alone to communicate state.
- Ensure contrast is sufficient.
- Use accent color deliberately.
- Avoid large areas of overly saturated color unless they serve a clear emotional purpose.

## Components

Components should feel consistent across:

- corner radius
- spacing
- typography
- icon size
- shadow
- pressed state
- disabled state
- loading state

Before creating a new component style, search for an existing pattern.

Avoid unnecessary card nesting.

## Buttons and Actions

- One primary action per screen whenever practical.
- Secondary actions should not compete visually.
- Touch targets should be comfortable.
- Destructive actions must be clearly differentiated.
- Icon-only controls require accessible labels.
- Gesture actions need discoverable feedback or an alternative path when necessary.

## Navigation

- Use familiar iOS navigation behavior.
- Preserve predictable back behavior.
- Do not create hidden or surprising navigation.
- Persistent bottom navigation should not cover content.
- The Hearth tab should feel emotionally central without becoming visually disruptive.

## Motion

Motion exists to communicate:

- what changed
- where something came from
- where it went
- what now deserves attention

Prefer:

- gentle fades
- subtle scale
- restrained movement
- smooth state transitions

Avoid:

- abrupt appearance or disappearance
- excessive bounce
- animation that delays the user
- celebration for ordinary actions
- motion added only because it looks impressive

Support Reduce Motion.

Completion should feel rewarding but not gamified.

## Loading, Empty, and Error States

A screen is incomplete if it only works with ideal data.

Every relevant screen should account for:

- first use
- no data
- loading
- partial data
- network failure
- permission denied
- unavailable service
- retry
- offline behavior

Empty states should provide direction without making the user feel deficient.

## Permissions

Permission requests should:

- appear only when needed
- explain the benefit first
- use plain language
- preserve a usable path when permission is denied
- avoid repeatedly pressuring the user

## Accessibility

Review every meaningful UI change for:

- Dynamic Type
- VoiceOver labels
- VoiceOver reading order
- touch-target size
- contrast
- reduced motion
- keyboard navigation where applicable
- text clipping
- state communication beyond color

Accessibility is not a final polish pass.

It is part of the design.

## Screenshot-Driven Iteration

When matching a reference:

1. identify exact differences
2. separate layout issues from styling issues
3. find the smallest controlling rules
4. preserve unrelated behavior
5. render again
6. compare visually
7. do not claim a match without verification

Evaluate:

- size
- position
- alignment
- spacing
- typography
- color
- radii
- shadows
- icons
- animation timing

## UI Review Output

For each issue, report:

- severity: critical, high, medium, or polish
- location
- observed issue
- user impact
- recommended change
- confirmed or inferred

## Final Design Test

Ask:

- Is the purpose obvious?
- Is the primary action obvious?
- Does this feel calmer than the alternative?
- Is anything competing unnecessarily?
- Does it feel native?
- Does it preserve dignity and trust?
- Does it keep the user’s attention on the relationship?
