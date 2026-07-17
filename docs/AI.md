# AI Inside Hearth

## Purpose

AI in Hearth should help the user notice, remember, reflect, and plan.

It should not replace human judgment or simulate certainty about relationships.

## Core Principle

AI carries attention.

The user carries intention.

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
