# Backup/Export Design Specification (Draft)

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Draft specification — not yet an ADR. Becomes ADR-eligible once this document contains a complete, reviewed technical design in the repository's required ADR format (title, status, date, context, decision, alternatives, consequences, privacy impact, migration impact, testing impact, supersedes/superseded-by).

**Relates to:** `PD-043` (user ownership of memory, amended), `PD-U04` (account and synchronization model, amended).

## Purpose

Defines the technical mechanism satisfying the product promise in `PD-043`/`PD-U04`: the user must be able to back up and recover meaningful Hearth data, with no Hearth account and no continuous sync in the first beta.

## Two distinct artifacts

Hearth produces two separate artifacts, not one:

### 1. Restore-capable backup package

- Integrity-protected. If the approved threat model requires confidentiality and tamper-resistance (likely, since the package may sit in Files, be AirDropped, or emailed), it is **authenticated-encrypted** (e.g., AES-GCM) rather than merely checksummed.
- Only this format may ever be restored automatically by Hearth.

### 2. Human-readable export

- Explicitly user-requested, inspectable, and potentially editable.
- Never treated as a trusted restore source.
- Does **not** require a detached digital signature unless a concrete authenticity requirement and signing-key lifecycle are separately approved — adding one now would be complexity without clear value.

## Restore-capable package requirements

- **Integrity vs. confidentiality vs. authenticity are distinct properties.** A cryptographic hash (e.g., SHA-256) detects accidental corruption only. It provides neither confidentiality nor tamper resistance. Where confidentiality/tamper-resistance is required, use authenticated encryption instead of (not in addition to, redundantly) a bare hash.
- **iOS file protection does not travel with an exported file.** Once a file leaves the device (Files, AirDrop, Mail, or another destination), the platform's file-protection class no longer applies. Package security must be self-contained within the package itself.
- **Key/passphrase handling:** who holds the key, how it is created, what recovery looks like, and explicitly what happens if the user loses it. A lost passphrase for a passphrase-protected package plausibly means permanently unrecoverable data — this tradeoff must be disclosed to the user at creation time, not discovered at restore time.
- **Manifest semantics:** the manifest lists every included entity and media file together with that file's individual content hash, and is kept inside the same authenticated-encryption boundary as the rest of the package contents — not a separately-described "checksum for the whole package."
- **Versioning:** every package carries a schema/model version (per `persistence.md` §59) so restore can detect and handle version mismatches.
- **Destination:** user-facing share sheet / Files export for the package itself. Whether Hearth's app container participates in standard iOS device backup (vs. explicitly excluding it) is a separate decision to record here once made.
- **Completion verification:** a completed backup must be confirmed restorable (e.g., verify the authenticated-encryption tag and manifest hashes immediately after creation), not merely "written to disk."
- **Retention:** Hearth does not lifecycle-manage export files after creation; this is a stated choice, not an omission.
- **Corruption handling:** a damaged package must fail gracefully with a specific, actionable error, per `product-language.md`'s error-language pattern (what failed / what remains safe / what to do next) — never crash or silently apply a partial restore.
- **Duplicate handling on restore:** restoring into an app that already has data must not create duplicate People/Memories.
- **Transactional restore:** a restore either fully completes or safely rolls back to the pre-restore state; no partially-imported state is ever left visible to the user.

## Open questions requiring a decision before this becomes an ADR

- Exact encryption scheme and key-derivation function for passphrase-based packages.
- Whether Hearth's app container opts in or out of standard iOS device backup.
- Whether restore supports merge (into existing data) or only clean restore (into an empty app state) for V1.
- Exact package container format (e.g., a single encrypted archive vs. a directory bundle).

## Relationship to the persistence spike

Item 8 of the persistence spike (`docs/architecture/specifications/persistence-spike-results.md` once written) exercises an export/transactional-restore round-trip scoped to whatever this document defines at the time the spike runs. If this document is still incomplete when the spike executes, the spike tests only the generic transactional-restore capability, not the specific package format above.
