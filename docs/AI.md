# AI Inside Hearth

## Purpose

AI in Hearth should help the user notice, remember, reflect, and plan.

It should not replace human judgment or simulate certainty about relationships.

## Where the intelligence sits

Hearth is a persistent personal life intelligence (`docs/VISION.md`). That makes the intelligence layer central to what Hearth is becoming, and makes the boundaries in this document more important rather than less.

Three sentences govern everything below, and the full architecture is `docs/architecture/life-model.md`:

- **The model reasons over the Life Model. It does not become it.** Hearth's structured records are the source of truth. Nothing important may live only in prompt history, transcripts, embeddings, or model summaries.
- **The model retrieves the context it needs, when it needs it.** It is not handed the user's life. Bounded, on-demand retrieval is a correctness and privacy requirement, not a token budget.
- **Semantic interpretation may be probabilistic. Persistence behavior may not.** The model decides what a sentence means; deterministic software decides what may be written.

## Core Principle

AI carries attention.

The user carries intention.

Hearth's promise is to carry the mental load. AI is one way to do that, and today it is not the main one — nearly everything the user experiences as intelligence is deterministic local logic, as the next section sets out. Its job is to reduce what the user must hold or re-enter — never to generate more material for them to read, decide about, or verify. An AI feature that adds review work has moved load onto the user, not off them.

That test does not soften as the intelligence grows. A conversational Hearth that produces more for the user to check is a worse product than the deterministic one it replaced.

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
2. **The realtime agent** — Hearth's voice, described below. Since 2026-08-16 it may also keep what it is told: durable facts, preferences, life events, memories, and intentions, written through a policy layer that decides what may be persisted. This is the first place a model's judgment reaches durable storage, so read *What Hearth was told, and how it is held* below before changing it.

That last one narrows a claim made above, and the narrowing should be stated rather than glossed. Hearth still does not infer what a memory meant, and still makes no claim about a relationship it was not told. But a note kept from conversation is the model's wording of what the user said, not a transcript of it, and a paraphrase can be wrong. That is why every note is shown back on the person's page marked as something the user told Hearth, and why correction is a first-class operation rather than an edit. The user must be able to see what Hearth thinks it heard, and to say no.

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
| Reads — screen context, people, plans, occurrences, calendar authorization, free windows, who a name means, what Hearth was told | `read` | Wherever the user is. They leave nothing behind |
| Remembering — keep durable life context, correct something recorded wrongly | `local_reversible` | Wherever the user is. See below |
| Proposals — draft a plan, change a draft, hold a message, open a memory for review | `local_reversible` | Where planning is what the screen is for. These write nothing external |
| External writes — commit, move, cancel, unlink, resolve a conflict on a real calendar event | `confirmation_required` | Only where the plan or the week is in front of the user |

Remembering is the one write tier that is not screen-scoped, and the reason is worth stating so it is not mistaken for the allowlist weakening. The allowlist's subject is *action*: opening a draft, moving a plan, navigating all change what is in front of the user, so requiring it to be in front of them is exactly right. Remembering changes nothing in front of the user, writes nothing off the device, and is reversible. Scoping it to the screen would not make it safer — it would only mean Hearth forgets whatever it was told while the user happened to be standing somewhere else, which is the failure the capability exists to prevent.

### What Hearth was told, and how it is held

Durable context heard in conversation — a fact, a preference, a life event — is kept in its own versioned store (`hearth_life_context_v1`) rather than appended to a person's typed details. The reason is correction. A detail is a plain string in an array, and a string cannot be retired: when the user says "wait, that was Sarah, not Claire", there is nothing to supersede and nothing to explain the disagreement, so the wrong claim stays true and Hearth goes on repeating it. A note carries where it came from, whether it is still active, and what replaced it. Nothing is deleted; a correction that erases its own mistake explains nothing.

Moments worth keeping still become canonical Memories, and something the user means to do still becomes an open follow-up in Tending. Those stores already exist and nothing here duplicates them.

Where the model's judgment ends and Hearth's begins is fixed. The model decides what a sentence *means* — which of it is durable, whether a night out was a memory, whether "I should check on her" was a commitment. Hearth decides what may be *written*: whether the people are resolved, whether it already exists, whether it is specific enough, whether a correction really contradicts something. Semantic interpretation may be probabilistic. Persistence behavior may not.

Two consequences follow, and both are enforced rather than asked for:

- **Nothing is written about a person Hearth could not identify.** Two people matching a name equally well is a question, never a coin toss — a fact filed under the wrong Alex is worse than no fact, because the user will not know it is there to correct. No one is created or merged from conversation; both are the user's to do, on purpose, in My Folks.
- **One moment is one transaction.** A sentence that implies a fact and a memory writes both or neither. Half a moment kept, with no signal that the other half is missing, is a failure the user would find out about weeks later if at all.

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
- understanding what the user said and finding the part of Hearth that answers it

These are task shapes, not the boundary of the role. The direction is one intelligence that interprets natural speech, retrieves what it needs, reasons, and chooses tools — with tasks like these among the things it does. See `docs/architecture/life-model.md`.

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

Retrieval belongs in tools, not in the prompt. Give the model a way to fetch what it needs and let it ask; do not widen what it is handed by default because retrieval was inconvenient to build.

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
