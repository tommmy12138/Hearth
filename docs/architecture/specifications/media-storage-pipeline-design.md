# Media Storage Pipeline Design Specification (Draft)

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Draft specification — not yet an ADR. Becomes ADR-eligible once this document contains a complete, reviewed technical design in the repository's required ADR format.

**Relates to:** `PD-010` (photos and video, amended), `PD-U07` (first-release media limits, still Unresolved).

## Purpose

Defines the technical pipeline satisfying the durability policy in `PD-010`: Hearth stores an app-owned durable copy of any photo or video added to a memory, with the source `PHAsset` identifier retained only as a supplementary "view original" link.

## Durability policy recap (already approved, PD-010 amendment)

- App-owned durable copy is the default. Not merely a `PHAsset` reference.
- Whether the durable copy preserves original bytes as-is or creates a compressed/transcoded derivative is **not yet decided** — that belongs to `PD-U07` and this specification, not the policy statement.

## Verification rule (corrected — depends on copy type)

- **If the managed copy is byte-for-byte identical to the source:** source and destination hashes can be compared directly to verify the copy.
- **If the managed copy is a compressed or transcoded derivative:** the destination cannot hash-match the source. Instead: verify successful encoding, decodability, and expected properties (dimensions, duration, and other required attributes), then compute and retain a hash of the *resulting managed asset itself* — used for later corruption/integrity checks against that asset, not as proof it matches the source.
- **Either way:** atomic staging and commit is required — copy to a temporary location, verify, then atomically commit into managed storage. A memory must never reference a partially-copied asset.

## Pipeline requirements

- **Independent text persistence:** memory text must persist even if media import fails or is mid-flight, per `operating-rules.md`'s data-safety rule.
- **Regenerable thumbnails:** thumbnails are a cache derived from the managed copy, never an independent source of truth. If lost, they are regenerated from the managed asset, not re-fetched from the source `PHAsset` (which may no longer exist).
- **Separate photo vs. video policies:** different size/compression/duration and storage-quota treatment for each — to be specified with concrete numbers once `PD-U07` resolves.
- **Storage quotas:** a defined ceiling/warning to prevent unbounded on-device growth. Exact thresholds are part of `PD-U07`.
- **Orphan cleanup:** media no longer referenced by any memory (e.g., after the memory or its media is removed) must be identified and reclaimed, not silently accumulate.
- **Deletion:** deleting a memory's media must delete the managed copy itself, not merely drop the reference — a stronger, auditable privacy guarantee required by `privacy.md`'s "Deletion... must cover... media."
- **Backup/export participation:** media is very likely the largest part of any export package; its inclusion, compression, and encryption within a package follow `backup-export-design.md`.

## Open questions requiring a decision before this becomes an ADR

- Byte-for-byte copy vs. compressed/transcoded derivative (feeds `PD-U07`).
- Exact size/format/duration limits per photo and video (`PD-U07`).
- Storage quota thresholds and user-facing warning behavior.
- Whether video is in scope for the first beta or deferred (`v1-scope.md` §17 leaves this open pending the memory feature specification).

## Relationship to the persistence spike

The persistence spike does not exercise media storage directly — it tests the domain/relationship modeling capability of the candidate persistence framework (`persistence-spike-results.md`), not the media pipeline itself. Media asset references (per `data-model.md` §18) are part of the domain model the spike exercises, independent of which storage-pipeline decisions above are still open.
