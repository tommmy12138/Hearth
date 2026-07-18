# Persistence Spike — Results Memo

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Relates to:** `PD-U03` (persistence technology, Unresolved pending this memo).

**Spike parameters:**
- **Duration:** single focused session (compressed from the 3–5 day recommendation given this was executed directly rather than scheduled team work).
- **Code location:** `Hearth/Spikes/PersistenceSpike/` — an isolated, standalone Swift package outside `HearthPackage`, clearly marked throwaway in every file header. Not depended on by any production target.
- **Test fixtures:** synthetic, representative data only (no prototype-derived data, consistent with PD-U10's "no prototype migration" resolution).
- **Framework tested:** SwiftData (the leading candidate per the original proposal). Core Data was not independently spiked — see "What this does not settle" below.
- **Disposition of code:** left in place under `Spikes/` for reference rather than deleted, since it directly informs the ADR-0005 decision below and the reasoning would otherwise be lost. Recommend deleting it once ADR-0005 is written and accepted, per the original spike-disposal parameter — flagging this rather than silently keeping throwaway code around indefinitely.

## Per-criterion results

| # | Criterion | Result | Notes |
|---|---|---|---|
| 1 | Person–Memory many-to-many with role metadata | **Pass** | An explicit join model (`SpikeMemoryPersonLink`) carrying a `role` enum works cleanly; SwiftData's `@Relationship` on both sides resolves correctly. |
| 2 | Chapter-memory ordering | **Pass** | A memory can belong to multiple chapters simultaneously with independent per-chapter ordering via a join model with an `order` field. |
| 3 | Uniqueness/duplicate handling | **Pass, with a caveat** | SwiftData has no composite-uniqueness constraint across two relationship properties (e.g., "one active membership per group+person pair"). Duplicate prevention must be repository/domain logic (an existence check before insert), not a store-level guarantee. This applies generally, not just to group membership. |
| 4 | Deletion-consequence modeling (two candidate policies) | **Pass** | Both a "detach identity, retain memories" policy (via `deleteRule: .nullify`) and a "cascade-delete owned memories" policy (via repository logic layered on the same model) are structurally representable. **This does not select either policy for Hearth** — person-deletion semantics remain an open product decision per `data-model.md` §55. |
| 5 | Atomic multi-entity changes | **Pass** | `ModelContext.rollback()` cleanly discards an in-progress multi-entity change (a new membership plus an invalid intermediate edit) with no partial write reaching the store. |
| 6 | Custom versioned migration (structural rename) | **Pass, after correcting two wrong initial approaches** | See "Migration finding" below — this is the most significant result of the spike. |
| 7 | Observation through repositories | **Pass** | A thin repository (`SpikePersonRepository`) wrapping `ModelContext` cleanly hides SwiftData specifics from callers; no `@Query` needed outside SwiftUI view layers. |
| 8 | Export/transactional-restore round-trip | **Pass, generic capability only** | Tested only the generic capability (serialize to a portable representation, restore into a fresh store, avoid duplicates via an existing-ID check) since `backup-export-design.md` is still a draft. Does not test the specific encrypted-package format that document will eventually define. |
| 9 | Store-opening/corruption-recovery handling | **Pass** | Opening a deliberately corrupted store file throws predictably (`NSCocoaErrorDomain` / `SQLite error 26`) rather than silently succeeding or returning a partially-usable container. A production repository layer can catch this and surface a specific, actionable error per `product-language.md`'s error pattern. |

**All 12 spike tests pass** (5 suites: relationship modeling, deletion policies and transactions, versioned migration, repository-mediated observation, export/restore and corruption handling).

## Migration finding (criterion 6) — the substantive result

The first two migration approaches attempted both **failed silently** (zero records migrated, no thrown error) before the third succeeded:

1. **A bare `.custom(willMigrate:didMigrate:)` stage**, with the old and new record types named differently (`MemoryV1`/`MemoryV2`) and no `@Attribute(originalName:)` declared — produced **zero** migrated records. `willMigrate`/`didMigrate` closures transform data that already exists after a structural change; they do not by themselves establish which old entity maps to which new one. This is an easy trap: the code compiles, the migration runs without error, and it silently discards all data.
2. **Adding `@Attribute(originalName: "text")`** to the renamed field, while still keeping the types named differently (`MemoryV1`/`MemoryV2`) — **still zero** migrated records.
3. **The fix:** SwiftData matches entity continuity across schema versions by **(unqualified) type name**, not by any explicit "this replaces that" declaration. Both schema versions must declare a type with the **same name** (`Memory`), each namespaced under its own `VersionedSchema` enum (referenced externally as `MigrationSchemaV1.Memory` / `MigrationSchemaV2.Memory`) — the pattern Apple's own migration documentation uses, but easy to deviate from without any compiler warning that you've done so. Once both versions used the same type name, the `@Attribute(originalName:)` rename combined with a plain `.lightweight` migration stage worked correctly and passed.

**Why this matters for the persistence-framework decision:** this is exactly the kind of maturity risk the original proposal flagged as grounds for possible rejection — "the spike surfaces migration failures... on the versioned-migration case." The failure mode here is worse than a crash: two of three attempts **silently succeeded with data loss** (no error, no warning, empty result). A production migration must be written by someone aware of this exact pitfall, and migration tests must assert on **record counts and content**, not merely "no error thrown" — an empty successful migration and a correct one are indistinguishable by error-checking alone.

## Evidence assessment against the original acceptance/rejection criteria

**Evidence that would justify accepting SwiftData** (from the original proposal): "all nine items complete without contorting the domain model, migration executes deterministically and is tested, and repository observation performs acceptably." All nine items did complete without contorting the domain model. The migration **does** execute deterministically once written correctly — but "written correctly" required discovering an undocumented-at-the-call-site naming convention through two silent failures first.

**Evidence that would justify rejecting SwiftData**: "the spike surfaces migration failures... on the versioned-migration case." Two migration attempts did fail (silently, which is worse than a crash) before the third succeeded. This is real evidence of migration-authoring risk, but it is a **discoverable, avoidable** pitfall once documented — not a fundamental capability gap. Nothing in the spike suggests SwiftData *cannot* express Hearth's required relational shape; the risk is entirely in migration-authoring discipline.

## Recommendation

**Accept SwiftData** (candidate for `ADR-0005`), on the condition that the migration-naming pitfall discovered above is written into `HearthPersistence`'s engineering documentation (coding-standards addendum or an ADR-0005 guardrail) before any real versioned migration is authored, and that every future migration's tests assert on actual record counts/content, never merely "no error thrown."

## What this spike does not settle

- Core Data was not independently spiked as a comparison — this memo provides evidence *for* SwiftData's viability, not a head-to-head benchmark. If ADR-0005 review wants a direct comparison, that would be additional work.
- Person-deletion semantics (which of the two demonstrated policies Hearth actually uses) — still open, `data-model.md` §55.
- The specific backup/export package format and media pipeline — both still draft specifications, tested here only at the generic-capability level.
- Performance/query behavior at realistic V1 data volumes was not measured (all spike tests use small fixture sets of 1–3 records).
