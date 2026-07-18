# Hearth

Hearth is an iOS-first relationship-care application that helps people show up for the ones they love, at the right time.

## Current state

This repository contains the canonical HTML, CSS, and JavaScript demo candidate for July 22, 2026. Its established UI and UX are the approved experience baseline while the first tester cohort validates Hearth's core loop.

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
- `docs/STATUS.md` identifies current demo authority versus future-native planning.
- `docs/DEMO_BASELINE.md` records the UI/UX that demo hardening must preserve.
- `docs/DEMO_TEST_REPORT.md` records release-candidate checks and remaining device-level verification.
