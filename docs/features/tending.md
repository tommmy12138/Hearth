# Tending

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation feature specification  
**Last reviewed:** 2026-07-17

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user can see a calm, understandable set of relationship-care opportunities and move one into action without feeling judged or managed.

## Responsibilities

- focused recommendation
- current plans
- reminders
- Reach out now
- reschedule
- completion
- cancellation
- recommendation feedback
- empty and unavailable states

## Recommendation experience

One focused person or group should normally be primary.

The user can:

- Make a plan
- Not this week
- Reach out now
- inspect the reason
- correct the reason

Swipe is supplemental.

## Not this week

- neutral
- reversible where practical
- no red
- no rejection semantics
- no relationship penalty
- may influence short-term resurfacing

## Current plans

Plans should be grouped by useful timing, not guilt.

Avoid:

- overdue backlog language
- streaks
- health scores
- ranking people

## Completion

Opening an external app does not prove completion.

The user may later mark complete, reschedule, cancel, or add reflection.

## Empty state

An empty Tending state may mean:

- no plans
- no recommendation
- data still loading
- permissions unavailable
- user has intentionally paused suggestions

These must not be collapsed into one message.

## Acceptance criteria

- reason is explainable
- AI failure has fallback
- no gesture-only action
- plans survive notification failure
- Not this week is emotionally neutral
- repeated taps do not duplicate plans
- current plan state is accurate after relaunch
