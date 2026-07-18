# Hearth Decision Log

Use this file for durable product, design, and architecture decisions.

Do not use it for every small spacing adjustment.

---

## 2026-07-16 — Hearth is iOS-first

### Context

The initial product experience is being designed primarily for iPhone.

### Decision

Prioritize native iOS interaction patterns, safe areas, Dynamic Type, Dark Mode, VoiceOver, and touch-first behavior.

### Rationale

A focused platform creates a more coherent and polished early product.

### Consequences

Hover interactions and desktop-first patterns should not be introduced into the core experience.

### Status

Accepted

---

## 2026-07-16 — Use one focused person at a time

### Context

Showing many people at once made relationship planning feel like a task list and encouraged comparison.

### Decision

Use a focused, single-person card during the primary planning flow whenever practical.

### Rationale

The user can consider one relationship intentionally without comparing or ranking people.

### Consequences

The flow may require more gestures, but each decision receives more attention. Skipping must not feel like rejecting the person.

### Status

Accepted

---

## 2026-07-16 — Calendar connection is optional

### Context

Calendar context can improve timing suggestions, but requiring access would create friction and trust concerns.

### Decision

Treat calendar connection as an optional, one-time activation. The user can later manage it in settings.

### Rationale

The core experience should remain useful without calendar access.

### Consequences

The product must support both connected and unconnected states gracefully.

### Status

Accepted

---

## 2026-07-16 — Hearth does not gamify relationships

### Context

Streaks, scores, badges, and ranking may increase app engagement but can introduce guilt and reduce relationships to metrics.

### Decision

Do not use streaks, relationship scores, leaderboards, or rewards for opening the app.

### Rationale

Hearth should encourage authentic attention rather than performance.

### Consequences

Retention must come from genuine value, trust, and emotional resonance.

### Status

Accepted

---

## 2026-07-16 — Preserve unknown relationship history

### Context

Newly added people do not yet have a recorded last-contact date. Inventing a default age makes Hearth present guesses as personal history.

### Decision

Keep relationship recency unknown until the user records a check-in or tending action. Use plain language such as “no check-in history yet” instead of a fabricated day count.

### Rationale

Relationship guidance depends on trust. Hearth must distinguish what it knows from what it has not learned yet.

### Consequences

New people receive neutral context rather than urgency based on fake recency. Ranking logic cannot award or remove priority points for missing history.

### Status

Accepted

---

## 2026-07-16 — My Folks previews memories; Tales owns the archive

### Context

The person sheet and Tales both exposed a full memory-book experience, which made navigation and ownership unclear.

### Decision

My Folks shows relationship context and a short recent-memory preview. Tales is the complete, browsable memory archive.

### Rationale

Each destination should have one clear job: My Folks helps the user understand a person now, while Tales preserves and explores what has been saved.

### Consequences

The person sheet links to the full book in Tales. Full memory browsing and archive language should not be duplicated in My Folks.

### Status

Accepted

---

## 2026-07-16 — Follow-ups close the intention loop

### Context

Reporting how an intention went could save a memory while leaving the original commitment open, causing stale or repeated prompts.

### Decision

When the user answers an intention follow-up, close the linked commitment and record its completion time. Surface one open follow-up at the Hearth before generic prompts.

### Rationale

The core loop must progress from intention to action to reflection without making the user dismiss the same obligation repeatedly.

### Consequences

Legacy completed commitments are normalized to the closed state. A saved reflection and a closed intention are part of the same action.

### Status

Accepted

---

## 2026-07-16 — Use one honest add-person entry point

### Context

My Folks exposed a prominent “add spark” action while the existing-relationship path was difficult to discover, and an empty “group” action actually created only a category.

### Decision

Use one “Add someone” entry point that asks whether the person is already in the user's life or is a new connection. Describe custom organization as categories unless real group behavior exists.

### Rationale

The user should not need Hearth's internal vocabulary to complete a common action, and labels must match the behavior that follows.

### Consequences

“Spark” can remain an internal relationship intent and a supporting metaphor, but primary controls use familiar language. Category creation does not imply group events or membership management.

### Status

Accepted

---

## New Decision Template

## YYYY-MM-DD — Decision title

### Context

What problem or question existed?

### Decision

What was chosen?

### Rationale

Why was it chosen?

### Alternatives considered

What else was considered?

### Consequences

What becomes easier, harder, or intentionally excluded?

### Status

Proposed, accepted, superseded, or reversed.
