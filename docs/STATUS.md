# Hearth Documentation Status

**Product track:** Active product development
**Last reviewed:** 2026-07-31

## Authority order

1. The owner's explicit current instruction
2. `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/COPY.md`, `docs/AI.md`, and `docs/DECISIONS.md`
3. Approved scoped specifications and architecture decisions
4. `docs/FEATURE-MAP.md` and verified behavior in the current implementation
5. Proposed planning documents, when they do not conflict with the sources above

## Active product authority

| Document | Status |
|---|---|
| `PRODUCT.md` | Approved current product direction |
| `DESIGN.md` | Approved current experience direction |
| `COPY.md` | Approved current language direction |
| `AI.md` | Approved current AI and privacy boundaries |
| `DECISIONS.md` | Approved current decisions |
| `FEATURE-MAP.md` | Current map of built code to loop stage |
| `ROUTING.md` | Active work routing |
| `DEMO_BASELINE.md` | Historical July 2026 release baseline; not active authority |
| `DEMO_TEST_REPORT.md` | Historical July 2026 release evidence; not active authority |

## Planning documents that call themselves a source of truth

Three imported documents describe themselves as a source of truth while ranking at tier 5 above. This is resolved by scope, not by rank: each is authoritative for its own question and for nothing else.

| Document | Authoritative for | Never authoritative for |
|---|---|---|
| `product/core-loop.md` | Stage-level loop behavior, data, failure and recovery | What ships, which surface hosts what, what is built |
| `product/v1-scope.md` | The V1 boundary — required, conditional, deferred, excluded | What is currently built |
| `architecture/navigation.md` | Navigation model for the future-native rebuild | Current implemented navigation |

None of the three is evidence that a behavior exists. Accepted decisions and approved current-product documents govern intent; what is actually built is recorded in `FEATURE-MAP.md` and verified code.

## Imported planning system

- Lowercase planning and foundation documents remain subordinate to the approved uppercase current-product documents and `docs/DECISIONS.md` unless a later owner-approved decision explicitly promotes a document's authority.
- `docs/foundation/`, `docs/product/`, `docs/experience/`, and `docs/features/` are governed by their declared status and scope.
- `docs/architecture/` describes the future-native track unless a document explicitly says it governs the current implementation.
- SwiftUI, typed-navigation, SwiftData, and native persistence ADRs remain proposed until approved for implementation.
- `docs/engineering/` applies where its instructions match the active technology and task.
- Imported feature specifications are not evidence that a behavior is implemented or tested.

## Audit status

| Document | Status |
|---|---|
| `audits/prototype-feature-inventory.md` | Audit in progress against the available repository |
| `audits/prototype-traceability-matrix.md` | Audit in progress against the available repository |
| `audits/legacy-reference-audit.md` | Historical audit reference |

No Proposed, Draft, or future-native document becomes approved implementation authority without owner approval recorded in `docs/DECISIONS.md`.

## Current implementation status

- Capacitor `8.4.2` wraps the current browser experience without a framework conversion.
- `Tell Hearth` is available to iOS through App Intents/App Shortcuts, with an idempotent pending-invocation bridge for cold and warm launches.
- Native speech capture uses foreground-only microphone and speech recognition, no raw-audio persistence, truthful permission copy, and the existing Hearth review boundary.
- Quick Capture and native speech contract tests run locally; the iPhone Simulator build compiles successfully.
- Action Button assignment, Siri/Shortcuts discovery, real microphone permissions, interruptions, and physical-device behavior remain unverified until the signed app is installed on an iPhone.
- Secure remote AI interpretation remains unconfigured; the current production path is explicitly local, typed, and synchronous.
