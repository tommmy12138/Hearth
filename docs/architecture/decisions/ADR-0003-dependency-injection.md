# ADR-0003 — Dependency injection

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Accepted — future-native track; inactive for the browser demo  
**Date:** 2026-07-17

## Context

Hearth needs dependencies (repositories, integration adapters, the AI service) to be explicit and testable, per `overview.md`'s "explicit dependencies" principle, without introducing an external DI framework whose complexity isn't justified at this scale (`overview.md` §51 flags "complex dependency injection without clear value" as an anti-pattern to avoid).

## Decision

- Manual, explicit composition-root DI: the app shell builds concrete services and repositories and wires them together at startup.
- Initializer injection for domain/feature types.
- Selective SwiftUI `Environment` use for widely-needed services (e.g., a shared formatter, the design system's theme).
- Protocols only where they create real testing or replacement value: the adapter boundaries that need test doubles (`ContactsService`, `CalendarService`, `PhotoLibraryService`, `NotificationService`, `AIService`) and the domain-facing repository contracts defined in `HearthDomain` per `ADR-0001`. Not a protocol for every type by default.
- No DI framework (e.g., Factory, Swinject).

## Alternatives considered

- **A DI container framework** — rejected: auto-resolves dependency graphs and centralizes registration, which helps at much larger scale, but adds an external dependency, a runtime resolution failure mode (missing registration discovered at runtime instead of compile time), and complexity not justified by Hearth's current size.
- **Protocol for every type** — rejected per `overview.md` §8: protocols should create real value (testability, platform boundaries, local/remote swap), not exist reflexively.

## Consequences

Positive:

- Fully explicit dependency graph, visible at the composition root.
- Zero external dependency risk.
- Trivial to unit test — construct a service with fake dependencies directly via its initializer.

Risks:

- The composition root will grow as more services are added; if it becomes unwieldy, it can be split into smaller composition functions without changing the underlying manual-DI approach.

## Privacy impact

Protocol boundaries at exactly the adapters that touch Contacts/Calendar/Photos/AI make it possible to test permission-denial and failure paths deterministically (required by `testing.md`'s "permission changes" integration-test coverage) without touching real user data or real system APIs in tests.

## Migration impact

None — no prototype code exists to migrate (PD-U10).

## Testing impact

Every domain/feature type can be constructed directly with fake dependencies in unit tests, without a DI container's test-configuration machinery.

## Supersedes / superseded by

None.
