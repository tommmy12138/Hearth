# Hearth Testing Strategy

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation  
**Last reviewed:** 2026-07-17

## Purpose

Define the evidence required to trust Hearth.


## Legacy reference standard

The legacy Hearth prototype is evidence of prior learning, not a required blueprint or design ceiling.

Preserve validated user value and approved capabilities. Improve or replace legacy implementation, layout, interaction, language, architecture, and visual treatment when a better solution improves clarity, accessibility, privacy, native iOS behavior, maintainability, performance, or product coherence.

No validated capability may disappear silently. Every legacy behavior must be intentionally preserved, redesigned, merged, deferred, rejected, or classified as an obsolete duplicate.


## Testing layers

### Frameworks

Swift Testing is used for new unit and repository tests (parameterized-test and trait support fits the required state-matrix coverage below more directly than XCTest's per-case methods). XCTest/XCUITest is used for UI and performance tests, where Swift Testing does not yet have first-class support.

### Unit tests

Cover:

- domain invariants
- state transitions
- recommendation rules
- deletion consequences
- duplicate handling
- AI schema validation
- time and date semantics
- permission policy

### Repository tests

Cover:

- CRUD
- transactions
- observation
- migration
- corruption
- export and restore
- media references

### Integration tests: mock-based contract tests versus real adapter evidence

Two distinct tiers, not one:

- **Mock-based contract tests** — fast, deterministic, run in the normal CI suite. Verify that an adapter (Contacts, Calendar, Photos, Notifications, AI) satisfies its domain-facing protocol contract against a fake implementation. These do not touch live frameworks, permissions, or network calls.
- **Real adapter integration evidence** — actual Contacts/Calendar/Photos/AI calls against real frameworks or sandboxed services. Run in a slower, dedicated lane or as a manual/device pass, not on every commit. Required before release even when mock-contract tests pass, since a fake conforming to a protocol does not prove the real framework behaves as assumed.

Cover, across both tiers:

- Contacts
- Calendar
- Photos/media
- notifications
- AI boundary
- deep links
- permission changes

### UI tests

Cover critical user flows rather than every visual branch.

### Accessibility testing

Manual and automated evidence is required for core flows.

### Supported-runtime testing

Test the minimum supported runtime (per `PD-U02`), the current runtime, and any relevant intermediate configuration (e.g., a specific OS point release with a known regression) — not simply "two OS versions." Exact release-test-matrix scope is finalized once `PD-U11` (release model) lands.

## Critical end-to-end flows

- onboarding with and without permissions
- add person manually and from Contacts
- create and edit memory
- add media
- find memory in Tales
- create plan
- not this week
- reach out now without false completion
- reminder scheduling failure
- Hearth Gathering completion and interruption
- Group Memory
- Shared Chapter
- AI correction
- export, backup, and restore when implemented
- deletion

## State matrix

Every feature must consider:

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
- relaunch

## Test data

Use realistic but fictional data.

Never use real user relationship content in committed fixtures.

## Time tests

Use injected clocks.

Test:

- time zones
- daylight saving transitions
- date-only values
- partial dates
- “this week”
- notification timing
- stale recommendation expiry

## AI tests

Do not rely only on live model calls.

Use:

- deterministic fixtures
- malformed output
- low confidence
- hallucinated references
- timeout
- rejection
- user edit
- provider unavailable

## Visual regression

Verify important surfaces in:

- Light and Dark
- small and large iPhones
- default and accessibility text sizes
- media and no media
- common error states

## Regression rule

Every confirmed high-severity defect receives regression coverage where practical.

## Release evidence

A release candidate needs:

- passing automated suite
- critical-flow manual results
- accessibility evidence
- migration test evidence
- privacy review
- known-issue list
- device coverage
- crash and performance review

## Final rule

> Testing proves user outcomes and safeguards, not merely that buttons can be tapped.

## The manual behaviour sandbox

`tests/tools/export-manual-hearth-scenario.mjs` prints Hearth as a reasoning problem you can
paste into an ordinary chat window. It exists for the half hour where you want to know whether
a tool description confuses a model *before* spending anything finding out five runs at a time.

```bash
node tests/tools/export-manual-hearth-scenario.mjs --list
node tests/tools/export-manual-hearth-scenario.mjs P10a --model-input   # paste this
node tests/tools/export-manual-hearth-scenario.mjs P10a                 # + the answer key
node tests/tools/export-manual-hearth-scenario.mjs P10a --tool resolve_person --args '{"reference":"Ryan"}'
node tests/tools/export-manual-hearth-scenario.mjs P10a --reset
```

The model asks for a tool in text, you run that line, and you paste the receipt back. The
receipt is real: the same kernel executes it against the same synthetic world, and every step
so far is replayed first so state is stable across the conversation.

**It is faithful because nothing is copied.** The exporter runs one real turn through the real
runtime against a scripted provider and keeps the request body — so the instructions, the 27
tool schemas and the situation block are whatever the runtime produces today. There is no
snapshot to go stale. `tests/manual-sandbox.mjs` asserts that.

**It is not evidence, and it never becomes evidence.** One sample, an unknown model
configuration, no function-calling API, no repetition. Every artifact says
`MANUAL EXPLORATORY RESULT — NOT FORMAL PHASE 5 EVIDENCE`, and observations are written to the
OS temp directory rather than anywhere a diff could pick them up. Behavioural claims come from
`tests/live-intelligence-evals.mjs`.

Nothing in this tool talks to ChatGPT. It writes text to a terminal; a person decides what to
paste. There is no browser, no session reuse, no scraping, and no unofficial endpoint.
