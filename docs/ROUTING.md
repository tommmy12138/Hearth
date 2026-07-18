# Hearth Documentation Routing

Read the smallest set that fully governs the task.

## Current browser demo

Always begin with `DEMO_BASELINE.md` and the relevant active authority file.

| Task | Required documents |
|---|---|
| Demo scope or product behavior | `DEMO_BASELINE.md`, `PRODUCT.md`, `DECISIONS.md` |
| UI, interaction, navigation, motion, or accessibility | `DEMO_BASELINE.md`, `DESIGN.md`, relevant code |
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
