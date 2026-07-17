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
