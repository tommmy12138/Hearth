# ADR-0005 — Persistence framework

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Accepted — future-native track; inactive for the browser demo  
**Date:** 2026-07-17

## Context

`PD-U03` required a persistence-technology decision (SwiftData, Core Data, or an approved alternative) gated on a time-boxed spike, per the approved proposal's evidence-first process. The spike is documented in full at `docs/architecture/specifications/persistence-spike-results.md`. This ADR records the resulting decision; the spike memo remains the evidence record and is not duplicated here.

## Decision

Adopt **SwiftData** as the persistence framework for `HearthPersistence`, behind the domain-facing repository contracts defined in `HearthDomain` (per `ADR-0001`).

This is conditioned on two guardrails, both required before any production migration is authored:

1. **Same-name entity types across schema versions.** Versioned schema evolutions must declare the evolving type under the *same* unqualified name in each `VersionedSchema` enum (e.g., `SchemaV1.Memory` / `SchemaV2.Memory`), never differently-named types (e.g., `MemoryV1`/`MemoryV2`). SwiftData matches entity continuity by type name; differently-named types are treated as unrelated entities, and the old entity's data is silently dropped with no error.
2. **Migration tests must assert on record counts and content, never merely "no error thrown."** The spike demonstrated that a broken migration can complete without throwing and silently produce zero migrated records. "The migration ran" is not evidence of correctness by itself.

## Alternatives considered

- **Core Data** — not independently spiked (see spike memo's "what this does not settle"). Remains the fallback if a future migration proves SwiftData insufficient for a specific relational shape; no such case was found in this spike.
- **An approved alternative store** — not evaluated; no specific candidate was proposed in the original proposal beyond SwiftData/Core Data.

## Consequences

Positive:

- All nine spike criteria (many-to-many with role metadata, chapter ordering, duplicate-handling caveat, two deletion-policy shapes, atomic multi-entity rollback, versioned migration, repository-mediated observation, export/restore round-trip, corruption handling) are structurally achievable without contorting the domain model.
- Native `@Observable`/SwiftUI integration (per `ADR-0002`) is preserved.

Risks:

- Migration-authoring is a real, demonstrated risk area (see Context). Mitigated by the two guardrails above, which must be enforced in code review for any future migration, not merely documented here.
- Duplicate prevention (e.g., unique active group membership) is not a store-level guarantee and must be implemented as repository/domain logic for every relationship where it matters, not assumed.
- Performance at realistic V1 data volumes was not measured by this spike; if a future performance issue emerges, it does not by itself indicate this ADR should be revisited without first attempting query/indexing optimization within SwiftData.

## Privacy impact

None beyond what `ADR-0001`/`data-model.md` already require; SwiftData supports platform-standard file protection at the store level, consistent with `persistence.md`'s requirements.

## Migration impact

No prototype data migration is in scope (`PD-U10`). Hearth's own future schema migrations must follow the two guardrails above.

## Testing impact

Repository tests (per `testing.md`) must include a versioned-migration test for every schema change that asserts on migrated record counts and content — a "no thrown error" assertion alone is insufficient, per the spike's central finding.

## Supersedes / superseded by

None. This resolves `PD-U03`; see `decisions.md` for the mirrored product-decision entry.
