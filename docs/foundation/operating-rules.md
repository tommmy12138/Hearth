# Hearth Operating Rules

> **Planning reference:** Accepted decisions and approved current-product documents outrank this foundation where they conflict.

**Status:** Approved foundation  
**Last reviewed:** 2026-07-17

This file contains cross-cutting rules that other documents should reference rather than repeat at length.

## Authority

1. User’s explicit current instruction
2. Approved product documents
3. Approved feature specifications
4. Approved architecture decisions
5. Verified existing behavior
6. Specialist recommendations
7. Clearly labeled assumptions

The user is final product authority.

## Legacy reference rule

The existing prototype remains evidence of validated outcomes rather than a requirement to copy its visual treatment, interaction model, or technical implementation.

Preserve:

- approved capabilities
- validated user outcomes
- confirmed terminology
- explicit decisions
- privacy, accessibility, and emotional-safety constraints

Improve or replace legacy:

- layout
- navigation
- interaction
- visual treatment
- motion
- architecture
- data structure
- copy
- feature grouping

No validated capability may disappear silently.

## Accessibility rule

Accessibility is a release requirement.

Every core flow must work with:

- VoiceOver
- Dynamic Type
- gesture alternatives
- sufficient contrast
- Reduce Motion
- keyboard and safe-area behavior
- clear error and permission states

## State rule

Every feature must define, where applicable:

- initial
- loading
- empty
- ready
- partial
- success
- error
- interrupted
- stale
- offline
- denied
- limited
- revoked
- repeated action
- relaunch or restoration

## AI rule

AI must be:

- bounded
- explainable
- editable
- dismissible
- source-aware
- privacy-reviewed
- protected by deterministic validation
- safe to fail

AI must not:

- fabricate relationship history
- rank human worth
- claim emotional certainty
- make irreversible relational decisions
- send meaningful communication without review

## Data-safety rule

User-authored data must survive failure of:

- AI
- Calendar
- Contacts
- Photos or video
- notifications
- networking
- optional integrations

## Completion rule

A feature is complete only when product, experience, engineering, testing, privacy, and documentation requirements are satisfied.

Use `docs/engineering/definition-of-done.md`.
