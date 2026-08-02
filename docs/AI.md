# AI Inside Hearth

## Purpose

AI in Hearth should help the user notice, remember, reflect, and plan.

It should not replace human judgment or simulate certainty about relationships.

## Core Principle

AI carries attention.

The user carries intention.

Hearth's promise is to carry the mental load. AI is one way to do that, and it is not the main one. Its job is to reduce what the user must hold or re-enter — never to generate more material for them to read, decide about, or verify. An AI feature that adds review work has moved load onto the user, not off them.

## What Is Actually AI Today

**Current implementation status, as of 2026-08-01.** Keep this section accurate; it exists so that no one — including a tester or a future agent — mistakes a rule for a model.

Everything the user experiences as intelligence is **deterministic local logic**, not a language model:

| Surface | What actually produces it |
|---|---|
| Why someone surfaced in the Gathering | A scoring function over dates, elapsed time, and category cadence |
| The "Why now" sentence | Templated text selected by that score's inputs |
| Suggested destinations in manual memory review | Local regex rules (`processor:'local_rules_v1'`) — name matching, date detection, follow-up trigger words |
| "Hearth noticed" lines on a person's page | Template heuristics |
| Suggested times | Calendar free/busy windows, when permitted |

The only model-backed capability is an **optional, self-hosted endpoint the user configures themselves**, used solely to soften wording on an already-saved card. Nothing in the core loop depends on it, and with no endpoint configured everything falls back silently.

The application also contains a **transport-neutral realtime-agent harness**. It can describe the current screen, expose allowlisted typed actions, enforce confirmation policy, and synchronize successful actions through Hearth's existing state. The center Hearth control and trusted App Intent address only this harness; they never open a standalone AI page or fall back to the retired local speech-capture flow. It is disabled unless an approved realtime transport and matching remote-processing consent are injected. The repository does not currently contain a live realtime provider, client credential broker, or approval to transmit audio or relationship context, so unavailable realtime access is reported truthfully and opens nothing.

Two consequences:

- **Do not describe Hearth's recommendations as AI** in product copy, positioning, or documentation. Say what is true: Hearth uses what the user told it.
- **Do not weaken a deterministic path by routing it through a model** for perceived sophistication. Where deterministic logic is clearer and more reliable, it is also more honest.

When this changes, update this section in the same change that ships the capability.

## Appropriate Uses

AI may help with:

- summarizing user-provided notes
- identifying promises or follow-ups
- suggesting gentle next steps
- organizing relationship context
- generating optional message ideas
- identifying relevant timing from user-authorized data
- reducing repetitive planning work

## Inappropriate Uses

AI should not:

- rank people by importance
- assign relationship scores
- diagnose relationship health
- infer hidden emotions as fact
- pressure users to reach out
- generate manipulative messages
- impersonate the user without review
- send communication without explicit approval
- use sensitive data merely because it is available
- replace deterministic logic when deterministic logic is clearer

## User Agency

Recommendations must remain suggestions.

The user should be able to:

- ignore
- edit
- postpone
- dismiss
- correct
- understand why a suggestion appeared when practical

Do not trap the user in an AI-generated plan.

## Uncertainty

AI should communicate uncertainty honestly.

Prefer:

- “You may want to check in”
- “This could be a good time”
- “Based on your note…”

Avoid:

- “They need you”
- “This relationship is weakening”
- “You should contact them now”

## Privacy

Minimize collection, retention, and exposure of relationship data.

Before using new data, ask:

1. Is it necessary?
2. Is the benefit clear?
3. Did the user reasonably expect this use?
4. Can the same value be achieved with less data?
5. Can processing happen locally?
6. Can the user review or remove the result?

Privacy is more important than personalization.

## Explainability

When a recommendation may surprise the user, provide a simple reason.

Examples:

- “You mentioned their appointment is this week.”
- “You planned to follow up after their interview.”
- “It has been a while since your last recorded check-in.”

Do not expose internal model reasoning or fabricate explanations.

## Reliability

AI output should be treated as untrusted until validated.

Engineering should account for:

- missing output
- malformed output
- irrelevant output
- unsafe output
- duplicated suggestions
- latency
- offline conditions
- service failure
- cost limits

Provide graceful fallbacks.

## Data Boundaries

Do not send more context to a model than needed for the task.

Prefer structured, minimal inputs.

Do not include unrelated relationship records in a request.

Do not place secrets, access tokens, or private credentials in model prompts.

## Product Review Questions

Before adding AI, ask:

- Is AI necessary?
- Would deterministic logic be more reliable?
- What happens when it is wrong?
- Can the user correct it?
- Is the benefit worth the privacy cost?
- Can the feature work without AI?
- Does it strengthen genuine human effort?
