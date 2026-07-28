# Hearth Documentation Routing

Read the smallest set that fully governs the task.

## Recently completed

`UI-LOOP-ALIGNMENT-PLAN.md` has been carried out (2026-07-27). The interface is now arranged around
the core loop: the Gathering is entered from Tending and presents over the entry screen, the central
spark captures from any tab in one tap, the app launches on Tending, and the unreachable surfaces are
resolved. The plan is kept as the record of why. For what is built and where it lives, read
`FEATURE-MAP.md`; for the decision itself, `DECISIONS.md` (2026-07-27).

## Current browser demo

Always begin with `DEMO_BASELINE.md` and the relevant active authority file.

| Task | Required documents |
|---|---|
| Demo scope or product behavior | `DEMO_BASELINE.md`, `PRODUCT.md`, `DECISIONS.md` |
| Product loop or stage behavior | `PRODUCT.md`, `product/core-loop.md`, `DECISIONS.md` |
| "Is this built, and where does it live?" | `FEATURE-MAP.md`, then the code it points at |
| Adding, moving, or removing a capability | `FEATURE-MAP.md`, `DEMO_BASELINE.md`, `DECISIONS.md`, `product/v1-scope.md` |
| UI, interaction, navigation, motion, or accessibility | `DEMO_BASELINE.md`, `DESIGN.md`, `FEATURE-MAP.md`, relevant code |
| Copy or terminology | `DEMO_BASELINE.md`, `COPY.md`, `DECISIONS.md` |
| AI or privacy behavior | `AI.md`, `DECISIONS.md`, relevant code |
| Logic or persistence fix | `DEMO_BASELINE.md`, `DECISIONS.md`, relevant code, `tests/browser-smoke.mjs` |
| Demo release readiness | `DEMO_BASELINE.md`, `DEMO_TEST_REPORT.md`, current browser evidence |

`FEATURE-MAP.md` is the answer to "does this already exist?" — check it before building anything that sounds like it might. `product/core-loop.md`, `product/v1-scope.md`, and `architecture/navigation.md` each describe themselves as a source of truth; `STATUS.md` records what each is actually authoritative for. None of them is evidence that a behavior is built.

## Future-native planning

Use the lowercase planning tree for work explicitly scoped to the native rebuild:

- `foundation/operating-rules.md`
- relevant `product/`, `experience/`, and `features/` documents
- relevant `architecture/` specifications and ADRs
- `engineering/` standards

Future-native documents do not override the current browser demo's visible behavior or technical implementation.
