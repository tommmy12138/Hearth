# Hearth Documentation Routing

Read the smallest set that fully governs the task.

## Recently completed

The shell was reorganised on 2026-09-09 (Phase 11). Hearth's destinations are **Tending ·
My Folks · Tales · Plan**; the central hearth is a control over all four rather than one of
them; and **You** is no longer a tab — every control it held is a Settings presentation
opened from the header, over whichever destination the user is on. Plan is the existing
calendar surface mounted as a persistent root, reading canonical occurrences so that a
switched-off calendar hides nothing Hearth is keeping. The decision is in `DECISIONS.md`;
what is built and where is in `FEATURE-MAP.md`.


`UI-LOOP-ALIGNMENT-PLAN.md` has been carried out (2026-07-27). The interface is now arranged around
the core loop: the Gathering is entered from Tending and presents over the entry screen, the central
spark captures from any tab in one tap, the app launches on Tending, and the unreachable surfaces are
resolved. The plan is kept as the record of why. For what is built and where it lives, read
`FEATURE-MAP.md`; for the decision itself, `DECISIONS.md` (2026-07-27).

## Current product work

Begin with the relevant active authority file and check `FEATURE-MAP.md` before assuming a capability is absent.

| Task | Required documents |
|---|---|
| "What is Hearth, and what are we building toward?" | `VISION.md` |
| Data ownership, context retrieval, AI tools, or what a new surface owns | `VISION.md`, `architecture/life-model.md`, `AI.md`, `FEATURE-MAP.md` |
| Product scope or behavior | `PRODUCT.md`, `DECISIONS.md` |
| Product loop or stage behavior | `PRODUCT.md`, `product/core-loop.md`, `DECISIONS.md` |
| "Is this built, and where does it live?" | `FEATURE-MAP.md`, then the code it points at |
| Adding a store, or asking where one is displayed | `architecture/surface-contract.md`, `architecture/life-model.md` |
| Adding, moving, or removing a capability | `FEATURE-MAP.md`, `DECISIONS.md`, `product/v1-scope.md` |
| UI, interaction, navigation, motion, or accessibility | `DESIGN.md`, `FEATURE-MAP.md`, relevant code |
| Copy or terminology | `COPY.md`, `DECISIONS.md` |
| AI or privacy behavior | `AI.md`, `DECISIONS.md`, relevant code |
| Logic or persistence fix | `DECISIONS.md`, relevant code, `tests/browser-smoke.mjs` |
| Where a destination lives, what a root owns, or where Settings is reached | `DECISIONS.md` (2026-09-09), `FEATURE-MAP.md`, `tests/navigation-shell.mjs`, `tests/browser-navigation.mjs` |
| Release readiness | Current scope and decision documents, current test evidence, relevant code |

`FEATURE-MAP.md` is the answer to "does this already exist?" — check it before building anything that sounds like it might. `product/core-loop.md`, `product/v1-scope.md`, and `architecture/navigation.md` each describe themselves as a source of truth; `STATUS.md` records what each is actually authoritative for. None of them is evidence that a behavior is built.

## Architectural direction

`architecture/life-model.md` is approved conceptual architecture for **both** tracks: the Life Model, the six layers, context on demand, the deterministic tool boundary, provenance, temporal state, and agency tiers. Read it before deciding where data lives or what the intelligence may reach. It is deliberately not a specification, and §15 lists the speculative code it does not authorize.

`audits/vision-migration-audit.md` records what changed on 2026-08-16, which assumptions were superseded, and the open questions left for the harness audit.

## Future-native planning

Use the lowercase planning tree for work explicitly scoped to the native rebuild:

- `foundation/operating-rules.md`
- relevant `product/`, `experience/`, and `features/` documents
- relevant `architecture/` specifications and ADRs
- `engineering/` standards

Future-native documents become implementation authority only when the owner approves that direction and the decision is recorded in `DECISIONS.md`.

`DEMO_BASELINE.md` and `DEMO_TEST_REPORT.md` are retained as historical July 2026 release evidence, not active instructions.
