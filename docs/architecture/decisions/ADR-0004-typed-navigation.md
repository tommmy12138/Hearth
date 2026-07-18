# ADR-0004 — Typed navigation architecture

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Accepted — future-native track; inactive for the browser demo  
**Date:** 2026-07-17

## Context

Hearth needs navigation that supports cross-surface continuity — the same Person, Memory, Plan, Group, or Shared Chapter must resolve to one canonical detail view regardless of entry point (My Folks, Tending, Tales, notification, search), per `navigation.md`. This ADR covers only the routing mechanism itself. It does **not** cover navigation coordinator topology (how many navigation stacks exist and which product areas own them) — that remains an open question in `navigation.md`'s open-decisions list, gated on **PD-U01** (primary tab arrangement), which is not yet resolved.

## Decision

- `NavigationStack` with typed, enum-based destinations.
- Destinations carry **stable IDs**, not full objects — a view resolves the current object via repository lookup rather than holding an in-memory copy, preventing stale or duplicate state when the underlying entity changes elsewhere.
- Canonical routes for Person, Memory, Plan, Group, and Shared Chapter — one destination type per entity regardless of entry surface.
- App-level deep-link dispatch, handling stale, deleted, missing, and permission-gated targets, per `navigation.md`'s deep-link requirements.

## Alternatives considered

- **String-based routes** — rejected: impossible-to-route states (typos, missing cases) become runtime failures instead of compile errors.
- **Destinations carrying full objects** — rejected: risks stale or duplicate in-memory copies when the underlying entity is edited or deleted elsewhere; ID-based resolution through the repository keeps one authoritative source of truth, per `overview.md`'s "one authoritative source of truth" principle.

## Consequences

Positive:

- Compile-time safety for navigation destinations.
- Cross-surface continuity: opening a Person from My Folks, Tending, Tales, or a notification all resolve to the same canonical route and detail behavior.
- Deep links have one defined dispatch path to handle missing/stale/permission-gated data.

Risks:

- None specific to this ADR; coordinator topology (how stacks map to product areas) is explicitly deferred and must not be inferred from this ADR alone.

## Privacy impact

Deep-link handling for permission-gated targets ensures a notification or link cannot surface data the current permission state shouldn't allow.

## Migration impact

None — no prototype code exists to migrate (PD-U10).

## Testing impact

Typed destinations are directly testable (constructing a destination value and asserting routing behavior) without needing to drive full UI navigation. Deep-link dispatch is testable against valid, stale, and deleted target IDs per `navigation.md`'s testing requirements.

## Supersedes / superseded by

None. Navigation coordinator topology will be a separate ADR once PD-U01 resolves.
