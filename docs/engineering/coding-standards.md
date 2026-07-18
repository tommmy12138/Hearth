# Hearth Coding Standards

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Last reviewed:** 2026-07-17

## Purpose

Define implementation standards that make Hearth safe, readable, testable, accessible, and maintainable.


## Legacy reference standard

The legacy Hearth prototype is evidence of prior learning, not a required blueprint or design ceiling.

Preserve validated user value and approved capabilities. Improve or replace legacy implementation, layout, interaction, language, architecture, and visual treatment when a better solution improves clarity, accessibility, privacy, native iOS behavior, maintainability, performance, or product coherence.

No validated capability may disappear silently. Every legacy behavior must be intentionally preserved, redesigned, merged, deferred, rejected, or classified as an obsolete duplicate.


## Core rules

- Prefer clarity over cleverness.
- Keep domain logic outside SwiftUI views.
- Use typed models and errors.
- Use structured concurrency.
- Inject external dependencies.
- Centralize tokens and shared components.
- Avoid global mutable state.
- Avoid force unwraps in production paths.
- Handle cancellation.
- Preserve user data on optional-service failure.
- Document non-obvious privacy and lifecycle behavior.

## Swift style

- Follow Swift API Design Guidelines.
- Name by responsibility.
- Prefer small focused types.
- Use value types unless identity or shared mutation requires reference semantics.
- Use enums for constrained states.
- Avoid boolean combinations representing exclusive lifecycle states.
- Keep access control as narrow as practical.

## SwiftUI

Views should:

- render state
- emit intent
- remain previewable
- use semantic components
- support Dynamic Type and VoiceOver
- avoid direct persistence and integration calls

Extract a view when it improves comprehension or reuse—not merely to reduce line count.

## Concurrency

- prefer async/await
- use task cancellation
- prevent stale results from overwriting newer state
- isolate mutable shared state
- update UI on the correct actor
- avoid detached tasks without justification

## Errors

Use domain-facing errors.

Errors must distinguish validation, permission, persistence, network, AI, media, and unavailable-service failures.

Do not expose raw provider text to users.

## Logging

Use structured, redacted logs.

Never log intimate content by default.

## Comments

Comment:

- why a non-obvious decision exists
- invariants
- privacy behavior
- migration assumptions
- workaround removal conditions

Do not narrate obvious syntax.

## Dependencies

New dependencies require:

- purpose
- maintenance assessment
- privacy review
- license review
- size and performance impact
- alternative evaluation
- explicit approval

## File organization

Organize by product/domain responsibility, not giant technical buckets.

A feature may contain views, feature state, coordinator, and tests. Shared domain and infrastructure remain separate.

## Review checklist

- correct source of truth
- no duplicated state
- user data preserved
- accessible
- both themes
- cancellation
- failure states
- tests
- privacy-safe logs
- no unrelated refactor
- documentation updated

## Final rule

> Code should make Hearth’s approved behavior obvious to the next person who reads it.
