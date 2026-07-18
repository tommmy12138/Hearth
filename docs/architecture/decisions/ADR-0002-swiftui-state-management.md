# ADR-0002 — SwiftUI architecture and state management

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Accepted — future-native track; inactive for the browser demo  
**Date:** 2026-07-17

## Context

Hearth needs a state-management approach for SwiftUI feature code that keeps domain logic out of views (per `coding-standards.md`), avoids both a single giant app-wide state object and reflexive one-view-model-per-screen boilerplate, and keeps the domain layer independent of both SwiftUI and the persistence framework so it remains testable and swappable (see `ADR-0001`).

## Decision

- Feature-presentation state uses native `@Observable`, normally `@MainActor`.
- Explicit **State** and **Intent/Action** types are used where the interaction is nontrivial (multiple fields, async operations, or meaningful transitions) — not mandatory for trivial views with no independent state.
- Every async operation a view triggers must support cancellation and stale-result protection (a returning result from a superseded request must not overwrite newer state).
- Domain logic (business rules, state transitions, validation) stays outside views, in `HearthDomain` and domain services — views render state and emit intent only.
- Avoid both extremes: no single giant `AppState` shared across unrelated features, and no reflexive one-view-model-per-screen when a screen has no independent state to manage.
- **Domain models stay independent of SwiftUI and of SwiftData** — persistence-layer `@Model` types (in `HearthPersistence`) map to and from plain Swift domain types (in `HearthDomain`) at the repository boundary. Feature presentation state may reference domain types, but domain types never import SwiftUI or SwiftData.

## Alternatives considered

- **The Composable Architecture (TCA) or similar reducer-based framework** — rejected for V1: stronger enforced testability and a single consistent pattern, at the cost of significant boilerplate, a steeper learning curve, and an external dependency to maintain through every SwiftUI OS revision. Native `@Observable` achieves the same domain-logic-outside-views goal with less ceremony, at the cost of relying on code review rather than the framework itself to enforce it.
- **A single shared `AppState` object** — rejected: couples unrelated features, makes it harder to reason about what changes when, and works against the modular-monolith boundaries in `ADR-0001`.

## Consequences

Positive:

- Lower boilerplate and learning curve than a reducer framework.
- Domain layer stays framework-independent and unit-testable without SwiftUI or SwiftData in the test target.
- Async cancellation/stale-result protection is called out explicitly rather than left to individual feature implementations to remember.

Risks:

- Without a framework enforcing the pattern, discipline in code review is what keeps domain logic out of views — this must be a checked item in review, per `coding-standards.md`'s review checklist.

## Privacy impact

None directly; keeping domain logic and sensitive-data handling out of views makes it easier to audit where sensitive fields are read/transformed, supporting the privacy-review gate in `privacy.md`.

## Migration impact

None — no prototype code exists to migrate (PD-U10).

## Testing impact

Feature presentation state (`@Observable` types) is unit-testable in isolation from views. Domain logic is testable without importing SwiftUI or SwiftData, per `ADR-0001`'s dependency graph.

## Supersedes / superseded by

None.
