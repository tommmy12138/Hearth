# Hearth Operating Rules

> **Current demo note:** For the July 22, 2026 browser demo, `docs/DEMO_BASELINE.md` and the uppercase current-product documents outrank this imported planning reference. The original prototype is the approved UI/UX baseline during demo hardening.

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

## Current demo reference rule

The original Hearth browser prototype is the approved product and design baseline for the July 22 demo and first tester cohort. Preserve its visible UI and UX exactly while improving reliability, accessibility, restoration, and failure handling. Any visible redesign requires explicit owner approval.

For later future-native work, the prototype remains evidence of validated outcomes rather than a requirement to copy its technical implementation.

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
