# Hearth AI Intelligence

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

AI helps Hearth organize context, surface relevant moments, and offer editable assistance without becoming the product’s moral authority or replacing genuine care.

## Approved task categories

- memory organization
- important-date extraction
- promise extraction
- recommendation assistance
- grounded explanation
- Shared Chapter suggestion
- editable outreach ideas
- reflection organization
- search assistance

## Non-goals

- autonomous messaging
- relationship scoring
- emotional diagnosis
- fabricated history
- moral instructions
- one generic chatbot controlling the product
- opaque profiling

## Task contract

Every AI task defines:

- purpose
- minimum input
- structured output
- sources
- validation
- confidence or uncertainty
- user correction
- retention
- fallback
- cost and timeout policy

## Provenance

Generated artifacts record:

- task type
- source references
- generated time
- acceptance state
- user edits
- invalidation when source changes

## Recommendation behavior

AI may assist ranking or explanation only within deterministic eligibility and safety rules.

The system must explain why something appeared.

## Failure

AI failure must:

- preserve input
- preserve authoritative state
- allow retry
- use deterministic fallback where useful
- avoid partial irreversible writes
- communicate honestly

## Privacy

Send the minimum context necessary.

Do not retain raw intimate prompts by default.

Provider, region, retention, and redaction require explicit approval.

## Evaluation

Test:

- malformed output
- hallucinated source
- wrong person
- wrong date
- low confidence
- timeout
- provider unavailable
- user correction
- source deletion

## Acceptance scenarios

- user can inspect and edit generated suggestion
- generated fact is not accepted silently
- AI unavailable does not block memory creation or plan creation
- no auto-send
- source deletion invalidates dependent artifact

## Open decisions

- provider
- local versus remote processing
- prompt retention
- model selection
- embedding search
- cost limits
