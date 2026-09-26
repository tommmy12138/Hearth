# Hearth

Hearth is a persistent personal life intelligence, built iOS-first. It carries the mental load that the world throws at you, so you have more room to show up.

You add the people who matter enough to make room for. Hearth quietly holds the details, intentions, memories, and unfinished threads surrounding them — then, at the right moment, brings forward one small and manageable opportunity to show up. It does not rank people, automate affection, or reduce connection to a score.

Caring for those people is Hearth's first domain, not its ceiling. The direction is something you can talk to about your life and be understood by, with the app as one interface into what it understands rather than the only way to reach it.

`docs/VISION.md` defines what Hearth is. `docs/PRODUCT.md` is the single source of truth for positioning.

## Current state

This repository contains Hearth's current HTML, CSS, and JavaScript product-validation build, wrapped for iOS with Capacitor. Verified behavior remains implementation evidence while approved decisions may evolve the experience and architecture.

## Open locally

Clone and open the repository:

```bash
git clone https://github.com/tommmy12138/Hearth.git
cd Hearth
code .
```

Then open `index.html` directly in a browser, or use the VS Code Live Server extension. If the `code` command is unavailable, open VS Code, choose **File → Open Folder**, and select the cloned `Hearth` folder.

## On an iPhone

`docs/INSTALL-ON-IPHONE.md` covers building Hearth onto a phone and giving it an OpenAI key the right way. The key lives only on a small proxy (`proxy/`), never in the app or this repository.

## Tests

```bash
npm test
```

Every test runs offline and none can reach OpenAI; `tests/support/offline-guard.mjs` enforces it. The `tests/browser-*.mjs` suites also need a Chrome listening on `--remote-debugging-port` (`HEARTH_CDP`).

## Important

- `archive/` is reserved and must not be edited.
- Git commit `e514613` preserves the complete pre-hardening browser baseline.
- Create a safety commit before future refactors.

## Development system

- `AGENTS.md` and `CLAUDE.md` define repository rules.
- `.codex/agents/` and `.claude/agents/` contain the Hearth Lead, Architect, Developer, Experience, and Logic/QA specialists.
- `docs/VISION.md` and `docs/architecture/life-model.md` define what Hearth is and the architecture it is being prepared for.
- `docs/STATUS.md` identifies current product authority and the status of future-native planning.
- `docs/DEMO_BASELINE.md` and `docs/DEMO_TEST_REPORT.md` preserve historical July 2026 release evidence; they are not active instructions.
