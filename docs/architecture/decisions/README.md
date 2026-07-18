# Hearth Architecture Decision Records

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

This folder contains Architecture Decision Records (ADRs).

## Status values

All accepted ADRs in this imported set apply only to the future-native track until the owner activates that track.

- Proposed
- Accepted
- Superseded
- Rejected
- Deprecated

## Required format

Each ADR contains:

- title
- status
- date
- context
- decision
- alternatives
- consequences
- privacy impact
- migration impact
- testing impact
- supersedes or superseded by

## Governance-location rule

Product decisions (`docs/product/decisions.md`, PD-xxx) record the user- and business-facing **policy**: supported-device promise, account posture, sync posture, recovery promise. ADRs record the **technical implementation** chosen to satisfy that policy. Where both exist for one topic, they are mirrored, not substituted for one another — approving the policy PD does not itself accept the technical ADR, and vice versa.

Applying this rule to the list below:

- **Minimum iOS version** and **local-only versus synchronization** are product decisions (see `PD-U02` and `PD-U04` in `decisions.md`), not ADR-track items — corrected from this list's original framing.
- The remaining items stay ADR-track, covering the technical implementation once each has an actual candidate design to propose.

## Initial unresolved ADRs

Create an ADR before finalizing:

1. App architecture and state-management approach — see `ADR-0002`
2. ~~Minimum iOS version~~ — moved to `decisions.md` (`PD-U02`) per the governance-location rule above
3. Persistence framework — see `ADR-0005` (Accepted, SwiftData, following the persistence spike; mirrors `PD-U03`)
4. ~~Local-only versus synchronization~~ — moved to `decisions.md` (`PD-U04`) per the governance-location rule above
5. Media ownership and storage — not yet created; see the media storage pipeline design specification, ADR-eligible once an actual design exists (durability policy itself is `PD-010`)
6. AI provider and execution boundary — not yet created; awaiting `PD-U05` (provider and local/remote split)
7. Backend and authentication — not yet created; awaiting the same AI provider decision (no general user-data backend is planned; a secure AI gateway would be its own ADR only if remote AI processing is selected)
8. Dependency injection — see `ADR-0003`
9. Analytics and diagnostics — not yet addressed
10. Backup and export format — not yet created; see the backup/export design specification, ADR-eligible once an actual design exists (the recovery promise itself is `PD-043`)

Also see `ADR-0001` (modular monolith, target structure) and `ADR-0004` (typed navigation architecture; coordinator topology remains an open question gated on `PD-U01`).

No agent may silently convert an unresolved decision into implementation fact. An ADR is created only once an actual candidate technical decision exists to propose — reserving a number for a topic with no candidate decision yet is itself something to avoid.
