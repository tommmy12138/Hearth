# Hearth AI Intelligence

> **Partly superseded, 2026-08-16.** This document describes AI as a set of discrete extraction tasks serving a relationship product. That is now one layer of a larger picture: Hearth is a persistent personal life intelligence, and the intelligence retrieves context on demand and acts through deterministic tools. Read `docs/VISION.md` and `docs/architecture/life-model.md` first. Everything below — the task contract, provenance, failure behavior, privacy, and evaluation — remains correct and applies to each task the intelligence performs.

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Proposed, partly superseded  
**Owner approval:** Required  
**Last reviewed:** 2026-08-16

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
- an unbounded model endpoint that mutates Hearth state directly, with no tool boundary, no policy tier, and no deterministic validation
- opaque profiling

The second-to-last item was written in July as "one generic chatbot controlling the product," before Hearth had an agent. The hazard it named is real and still forbidden. A conversational surface reaching typed, policy-gated tools is not that hazard — it is the intended design. `docs/architecture/life-model.md` §11 draws the line.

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
