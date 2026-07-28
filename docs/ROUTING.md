# Hearth Documentation Routing

Read the smallest set that fully governs the task.

## Work in progress

`UI-LOOP-ALIGNMENT-PLAN.md` is an approved, not-yet-started plan to align the interface with the
core loop (Notice → Hold → Surface → Show Up → Remember). It moves the Hearth Gathering's entrance
to Tending, makes capture reachable from anywhere, changes the launch screen, and removes several
unreachable surfaces. **Read it before any navigation, information-architecture, or empty-state
work** — it records owner decisions that are not yet reflected in the code.

## Current browser demo

Always begin with `DEMO_BASELINE.md` and the relevant active authority file.

| Task | Required documents |
|---|---|
| Demo scope or product behavior | `DEMO_BASELINE.md`, `PRODUCT.md`, `DECISIONS.md` |
| Product loop or stage behavior | `PRODUCT.md`, `product/core-loop.md`, `DECISIONS.md` |
| UI, interaction, navigation, motion, or accessibility | `DEMO_BASELINE.md`, `DESIGN.md`, `UI-LOOP-ALIGNMENT-PLAN.md`, relevant code |
| Copy or terminology | `DEMO_BASELINE.md`, `COPY.md`, `DECISIONS.md` |
| AI or privacy behavior | `AI.md`, `DECISIONS.md`, relevant code |
| Logic or persistence fix | `DEMO_BASELINE.md`, `DECISIONS.md`, relevant code, `tests/browser-smoke.mjs` |
| Demo release readiness | `DEMO_BASELINE.md`, `DEMO_TEST_REPORT.md`, current browser evidence |

## Future-native planning

Use the lowercase planning tree for work explicitly scoped to the native rebuild:

- `foundation/operating-rules.md`
- relevant `product/`, `experience/`, and `features/` documents
- relevant `architecture/` specifications and ADRs
- `engineering/` standards

Future-native documents do not override the current browser demo's visible behavior or technical implementation.
