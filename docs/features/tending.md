# Tending

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation feature specification, outcome updated 2026-08-19
**Last reviewed:** 2026-08-19

> ## What Tending is
>
> **Tending is Hearth's selective attention surface.** Its question is *what deserves my
> attention?*
>
> It is not "what relationships need maintenance", not "what tasks do I have", and not "what
> open plans exist" — the last of which is what it actually showed until 2026-08-19.
>
> It may eventually surface projections from plans, commitments, important dates, calendar
> context, relationship context, stated intentions, relevant life context, and later from
> Hearth's own proactive observations. Every one of those is a **projection of the Life
> Model**, never a store of its own.
>
> **It is not a dashboard.** The surface stays sparse and selective: a few things that
> genuinely matter, and comfortable silence when there is nothing. Empty space is an
> acceptable answer and frequently the right one.
>
> **Built as of 2026-08-19:** open plans, one focused; up to three ripe commitments as light
> rows beside them, each phrased by its kind; one commitment at a time as a question. Answering
> "I did" records contact only when the thing done was contact — see `docs/DECISIONS.md`,
> *A completed commitment records contact only when the action was contact*. The full
> Now / Soon / Ahead / Behind horizon model is **not built** and is not scheduled.

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user can see a small, calm set of things that genuinely deserve their attention — a plan, a promise, a person, a date — and move one into action without feeling judged or managed. Relationship care is the best-developed of those, not the boundary of them.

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
