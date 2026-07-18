# ADR-0001 — Begin with a documented modular monolith

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Accepted — future-native track; inactive for the browser demo  
**Date:** 2026-07-17 (amended 2026-07-17)

## Context

Hearth is an iOS-first product with interconnected people, memory, planning, integrations, and AI behavior. It needs clear boundaries without speculative distributed-system complexity. This amendment adds the specific target list and dependency graph needed to make the modular-monolith direction concrete enough to build against.

## Decision

Build Hearth as a modular monolith:

- one iOS application
- explicit feature and domain boundaries
- repository-backed persistence
- adapter boundaries for external services
- shared design system
- no microservices unless future evidence requires them

**Target structure:** one app target plus one local Swift package with the following initial targets:

- **`HearthDomain`** — plain domain entities, business rules, state transitions, validation, and domain-facing repository/service contracts (protocols). No concrete persistence, networking, or platform-framework dependency.
- **`HearthPersistence`** — store models, mappings, and concrete repository implementations of the contracts declared in `HearthDomain`. Depends on `HearthDomain`.
- **`HearthIntegrations`** — concrete Contacts/Calendar/Photos/Notifications adapters implementing contracts declared in `HearthDomain`. Depends on `HearthDomain`.
- **`HearthAI`** — concrete local/remote AI implementations of AI task contracts declared in `HearthDomain`. Depends on `HearthDomain`.
- **`HearthDesignSystem`** — UI tokens and reusable accessible components. No dependency on `HearthDomain`.
- **`HearthTestSupport`** (optional) — shared fixtures and test doubles for the contracts in `HearthDomain`. Depends on `HearthDomain`.

**Dependency direction:** the domain-facing repository/service *protocol* lives in `HearthDomain`; only the concrete *implementation* lives in `HearthPersistence` (and analogously for `HearthIntegrations`/`HearthAI`). This is what lets `HearthDomain`, and any feature code that depends only on it, stay ignorant of SwiftData/Core Data and of any specific integration or AI provider.

**Wiring:** the app composition root may import concrete infrastructure (`HearthPersistence`, `HearthIntegrations`, `HearthAI`) to build and inject them. Feature code depends only on `HearthDomain` and `HearthDesignSystem`, receiving concrete infrastructure only as already-injected domain-facing protocol instances — never importing `HearthPersistence`/`HearthIntegrations`/`HearthAI` directly.

Product features (Onboarding, Tending, My Folks, Tales, Hearth Gathering, You) stay organized as folders inside the app target initially; a feature graduates to its own target only with actual dependency, ownership, reuse, or build-time evidence — not preemptively.

## Alternatives considered

- A finer-grained split (a separate package/target per feature and per domain area, ~20 targets) — rejected for now as premature fragmentation before real code exists; package-manifest overhead would outweigh the enforced-boundary benefit at this stage.
- A single undifferentiated `App` target with folder conventions only — rejected because it provides no compile-time enforcement that feature code stays off concrete infrastructure.

## Consequences

Positive:

- simpler development
- easier transactions
- coherent privacy model
- lower operational burden
- clear test boundaries
- `HearthDomain` is independently testable and swappable underneath (persistence, integrations, AI can each be replaced without touching domain or feature code)

Risks:

- modules may erode without enforcement
- a global state container may become tempting
- backend extraction may require later work
- a feature may be tempted to import concrete infrastructure directly; this must be caught in review

## Privacy impact

Clean domain boundaries make the privacy-review gate in `privacy.md` tractable per-feature instead of requiring an app-wide audit, since sensitive data flows are visible at the `HearthIntegrations`/`HearthAI` adapter boundary rather than scattered through feature code.

## Migration impact

None — no prototype data migration is in scope (PD-U10).

## Testing impact

`HearthDomain`'s protocol contracts enable mock-based contract tests for `HearthPersistence`/`HearthIntegrations`/`HearthAI` without live frameworks or network calls; `HearthTestSupport` centralizes shared fixtures/doubles for this purpose.

## Guardrails

- explicit dependencies
- no unrestricted cross-feature imports
- domain logic outside views
- architecture reviews for new shared services
- feature code may depend only on `HearthDomain` and `HearthDesignSystem`, never on concrete infrastructure targets directly

## Supersedes / superseded by

None.
