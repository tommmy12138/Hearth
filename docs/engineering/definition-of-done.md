# Hearth Definition of Done

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Last reviewed:** 2026-07-17

## A feature is done only when all applicable criteria are satisfied.

## Product

- approved outcome is met
- scope matches current documentation
- no validated capability disappeared silently
- terminology is approved
- non-goals are respected
- unresolved decisions are not hidden in code

## Experience

- primary action is clear
- loading, empty, error, partial, stale, and interrupted states exist
- Light and Dark Mode work
- Dynamic Type works
- VoiceOver works
- gesture alternatives exist
- Reduce Motion behavior exists
- keyboard and safe areas work
- motion is purposeful
- legacy design was improved where appropriate rather than copied blindly

## Engineering

- source of truth is correct
- domain logic is outside views
- dependencies are explicit
- errors are typed
- concurrency is cancelable
- no sensitive logs
- migrations are safe
- no known data-loss path
- code review is complete

## Testing

- unit tests
- repository or integration tests where applicable
- critical UI path
- accessibility manual evidence
- regression tests for fixed defects
- repeated-action testing
- relaunch or restoration testing
- device and text-size coverage

## Privacy

- data inventory updated
- permission path tested
- retention and deletion defined
- AI processing documented
- analytics and logging reviewed
- notification privacy reviewed

## Documentation

- feature spec updated
- decisions updated
- architecture docs updated if boundaries changed
- component docs updated for shared UI
- known limitations recorded

## Release

- build succeeds cleanly
- no placeholder content
- no broken links
- required usage descriptions exist
- privacy disclosures match behavior
- performance is acceptable
- rollback or mitigation exists for risky changes

## Severity rule

Blocking issues prevent completion.

Important issues require an owner and approved milestone.

Polish issues may be deferred explicitly.

## Final rule

> Done means trustworthy in the user’s hands—not merely implemented on the happy path.
