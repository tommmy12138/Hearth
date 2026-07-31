# Hearth

Hearth is an iOS-first relationship-care application that carries the mental load surrounding the people you love, so you have more room to show up for them.

You add the people who matter enough to make room for. Hearth quietly holds the details, intentions, memories, and unfinished threads surrounding them — then, at the right moment, brings forward one small and manageable opportunity to show up. It does not rank people, automate affection, or reduce connection to a score.

`docs/PRODUCT.md` is the single source of truth for positioning.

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

## Important

- `archive/` is reserved and must not be edited.
- Git commit `e514613` preserves the complete pre-hardening browser baseline.
- Create a safety commit before future refactors.

## Development system

- `AGENTS.md` and `CLAUDE.md` define repository rules.
- `.codex/agents/` and `.claude/agents/` contain the Hearth Lead, Architect, Developer, Experience, and Logic/QA specialists.
- `docs/STATUS.md` identifies current product authority and the status of future-native planning.
- `docs/DEMO_BASELINE.md` and `docs/DEMO_TEST_REPORT.md` preserve historical July 2026 release evidence; they are not active instructions.
