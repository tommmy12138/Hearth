# AI Inside Hearth

## Purpose

AI in Hearth should help the user notice, remember, reflect, and plan.

It should not replace human judgment or simulate certainty about relationships.

## Core Principle

AI carries attention.

The user carries intention.

Hearth's promise is to carry the mental load. AI is one way to do that, and it is not the main one. Its job is to reduce what the user must hold or re-enter — never to generate more material for them to read, decide about, or verify. An AI feature that adds review work has moved load onto the user, not off them.

## What Is Actually AI Today

**Current implementation status, as of 2026-08-10.** Keep this section accurate; it exists so that no one — including a tester or a future agent — mistakes a rule for a model.

Everything the user experiences as intelligence in the core loop is **deterministic local logic**, not a language model:

| Surface | What actually produces it |
|---|---|
| Why someone surfaced in the Gathering | A scoring function over dates, elapsed time, and category cadence |
| The "Why now" sentence | Templated text selected by that score's inputs |
| Suggested destinations in manual memory review | Local regex rules (`processor:'local_rules_v1'`) — name matching, date detection, follow-up trigger words |
| The "This book" line on a person's page | A count and a date. It describes the book; it does not interpret it |
| Suggested times | Calendar free/busy windows and event locations, when permitted |

There is no surface where Hearth infers what a memory *meant*. Keyword-derived claims about a relationship were removed on 2026-08-09 after they were found asserting things that had never happened; see that entry in `docs/DECISIONS.md` before reintroducing anything of the kind.

Two model-backed capabilities exist, both optional, both off by default, and neither in the core loop:

1. **Optional written reflections** — a self-hosted endpoint the user configures, used solely to soften wording on an already-saved card. With nothing configured, everything falls back silently.
2. **The realtime agent** — Hearth's voice, described below.

Two standing consequences:

- **Do not describe Hearth's recommendations as AI** in product copy, positioning, or documentation. Say what is true: Hearth uses what the user told it.
- **Do not weaken a deterministic path by routing it through a model** for perceived sophistication. Where deterministic logic is clearer and more reliable, it is also more honest — and where it is neither, it should be removed rather than dressed up.

When this changes, update this section in the same change that ships the capability.

## The Realtime Agent

Holding the center hearth starts a live session over the screen the user is already on. The agent answers, reads bounded context, and calls typed tools. It is the only conversational path in Hearth, it never becomes a destination the user is sent to, and when it is unavailable it says so and opens nothing.

It is **disabled unless both a transport and a current-version consent exist**, and that is the intended resting state. No provider, key, or endpoint is bundled. Configuration is the deployer's question; consent is the user's, is versioned, and is asked before any audio is captured. A wider promise is a new promise: widening what leaves the device means a new consent version and a fresh ask.

### What the agent may reach

Every tool the agent can call is registered with a policy the kernel enforces, and an allowlist derived from what the user is actually looking at. A tool the current screen does not afford is refused before it runs.

| Tier | Policy | Where it is offered |
|---|---|---|
| Reads — screen context, people, plans, occurrences, calendar authorization, free windows | `read` | Wherever the user is. They leave nothing behind |
| Proposals — draft a plan, change a draft, hold a message, open a memory for review | `local_reversible` | Where planning is what the screen is for. These write nothing external |
| External writes — commit, move, cancel, unlink, resolve a conflict on a real calendar event | `confirmation_required` | Only where the plan or the week is in front of the user |

### Rules that do not bend

- **Spoken assent is not approval.** A `confirmation_required` action is held by the kernel until a person answers it in Hearth. The model cannot approve its own action, and the approval path is deliberately not reachable from the conversation.
- **The agent gets no shortcut around the app.** It reaches the same command layer a tap reaches. There is no tool that writes to a calendar directly, and the command layer refuses outright when no confirmer is wired, so a missing gate fails closed rather than becoming a silent permission.
- **The user must be able to see what they are approving.** External writes are offered only where the object is visible, so the sentence in the confirmation is about something on screen.
- **Audio and transcripts are not retained.** The session coordinator neither stores nor republishes them.
- **Context is bounded and revision-checked.** The agent is given a compact summary of the current screen, not the archive. A call made against a context the user has already moved past is refused — and answered with the current context, so the refusal is recoverable rather than a dead end.
- **Deletion, sharing, and sensitive saved meaning stay behind review**, as they are for a tap.

### What leaves the device, and what the user is told

While the user holds the hearth: their speech, and a compact summary of the screen they are on — the people and plans already in front of them. Not the archive, not unrelated records, not contact details or photos. The consent copy says this in the user's own terms before they agree, and the **Talking with Hearth** row in You repeats it in the on state and can withdraw it at any time.

A plan the agent commits becomes a real event in the user's calendar, carrying first names and the intention in its notes, and travels wherever that calendar syncs. That is a genuine widening of where relationship detail can end up, and the permission copy says so plainly rather than describing it as a local action.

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
