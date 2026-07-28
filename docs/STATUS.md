# Hearth Documentation Status

**Release track:** July 22, 2026 browser demo and first tester cohort  
**Last reviewed:** 2026-07-27

## Authority order for the current demo

1. The owner's explicit current instruction
2. `docs/DEMO_BASELINE.md`
3. `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/COPY.md`, `docs/AI.md`, and `docs/DECISIONS.md`
4. Verified behavior in `index.html`, `css/styles.css`, and `js/app.js`
5. Imported planning documents, when they do not conflict with the sources above

## Active demo authority

| Document | Status |
|---|---|
| `DEMO_BASELINE.md` | Approved release baseline |
| `PRODUCT.md` | Approved current product direction |
| `DESIGN.md` | Approved current experience direction |
| `COPY.md` | Approved current language direction |
| `AI.md` | Approved current AI and privacy boundaries |
| `DECISIONS.md` | Approved current decisions |
| `FEATURE-MAP.md` | Current map of built code to loop stage |
| `ROUTING.md` | Active work routing |
| `DEMO_TEST_REPORT.md` | Current release-candidate evidence |

## Planning documents that call themselves a source of truth

Three imported documents describe themselves as a source of truth while ranking at tier 5 above. This is resolved by scope, not by rank: each is authoritative for its own question and for nothing else.

| Document | Authoritative for | Never authoritative for |
|---|---|---|
| `product/core-loop.md` | Stage-level loop behavior, data, failure and recovery | What ships, which surface hosts what, what is built |
| `product/v1-scope.md` | The V1 boundary — required, conditional, deferred, excluded | What is built, or the demo's behavior |
| `architecture/navigation.md` | Navigation model for the future-native rebuild | The shipped browser demo's navigation |

None of the three is evidence that a behavior exists. Where any of them disagrees with `DEMO_BASELINE.md`, an uppercase document, or verified code about what ships today, the demo authority wins. What is actually built is recorded in `FEATURE-MAP.md`.

## Imported planning system

- `docs/foundation/`, `docs/product/`, `docs/experience/`, and `docs/features/` are planning references until reconciled with the active demo authority.
- `docs/architecture/` describes the future-native track unless a document explicitly says it governs the browser demo.
- SwiftUI, typed-navigation, SwiftData, and native persistence ADRs are inactive for the browser implementation.
- `docs/engineering/` may guide demo work only where its instructions apply to HTML, CSS, JavaScript, browser storage, accessibility, or Git safety.
- Imported feature specifications are not evidence that a behavior is implemented or tested.

## Audit status

| Document | Status |
|---|---|
| `audits/prototype-feature-inventory.md` | Audit in progress against the available repository |
| `audits/prototype-traceability-matrix.md` | Audit in progress against the available repository |
| `audits/legacy-reference-audit.md` | Superseded for the demo where it conflicts with `DEMO_BASELINE.md` |

No imported Proposed, Draft, or future-native document overrides the current demo baseline without explicit owner approval recorded in `docs/DECISIONS.md`.

## Native V1 wrapper status

- Capacitor `8.4.2` now wraps the approved browser experience without a framework conversion.
- `Tell Hearth` is available to iOS through App Intents/App Shortcuts, with an idempotent pending-invocation bridge for cold and warm launches.
- Native speech capture uses foreground-only microphone and speech recognition, no raw-audio persistence, truthful permission copy, and the existing Fireside review boundary.
- Quick Capture and native speech contract tests run locally; the iPhone Simulator build compiles successfully.
- Action Button assignment, Siri/Shortcuts discovery, real microphone permissions, interruptions, and physical-device behavior remain unverified until the signed app is installed on an iPhone.
- Secure remote AI interpretation remains unconfigured; the current production path is explicitly local, typed, and synchronous.
