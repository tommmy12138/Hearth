# Hearth Git Safety

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Last reviewed:** 2026-07-17

## Purpose

Protect the Hearth codebase and user data from careless source-control changes.

## Branching

Recommended:

- protected `main`
- active `development`
- short-lived feature branches
- pull requests into development
- reviewed promotion into main

Exact release branching may evolve.

## Before work

- confirm branch
- pull latest approved changes
- inspect working tree
- read relevant docs and feature spec
- identify migration or generated-file risk

## Commits

Commits should:

- be focused
- use imperative messages
- avoid unrelated formatting churn
- include tests with behavior
- never include secrets
- never include user data
- mention migrations explicitly

## Dangerous commands

Do not use destructive Git operations without explicit user approval when work may be lost.

Examples:

- `reset --hard`
- force push
- deleting unmerged branches
- cleaning untracked files
- rewriting shared history

## Secrets

Never commit:

- API keys
- certificates
- provisioning secrets
- private configuration
- production exports
- user relationship data

Use approved secret-management patterns and example config files.

## Generated files

Document whether generated files are committed.

Do not commit build products, local databases, personal Xcode state, or media fixtures containing sensitive content.

## Migrations

Schema migrations require:

- isolated commit where practical
- test fixtures
- rollback or safe-failure plan
- release note
- backup consideration

## Pull requests

A PR should include:

- user outcome
- scope
- screenshots where useful
- tests
- accessibility evidence
- privacy impact
- data-model impact
- known limitations
- documentation changes

## Emergency fixes

Emergency work still requires:

- focused diff
- verification
- follow-up documentation
- no silent bypass of privacy or data safety

## Final rule

> The Git history should make it possible to understand what changed, why, and how user trust was protected.
