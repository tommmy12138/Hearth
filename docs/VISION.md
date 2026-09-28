# What Hearth Is

**Status:** Approved current product direction — the answer to "what are we ultimately building"
**Authority:** Source of truth for Hearth's definition and long-horizon direction. `docs/PRODUCT.md` remains the source of truth for the promise, the problem, and the positioning language, and nothing here contradicts it.
**Last reviewed:** 2026-08-16

---

## Read this first

Hearth is a **persistent personal life intelligence**.

It is not, and should not be built as, a relationship reminder app. It is not a notification engine, a personal CRM, a relationship tracker, a task manager, a calendar wrapper, a memory journal, or a chatbot. Hearth contains capabilities that resemble several of those. None of them is what Hearth is.

The promise has not changed:

> Hearth carries the mental load that the world throws at you, so you have more room to show up.

What has changed is the understanding of what carrying that load actually requires. It requires understanding enough of the user's world to be useful in it. That understanding is the product. Everything else — Tending, the Gathering, the calendar, memories, notifications, the person pages — is a way of building that understanding or a way of acting on it.

A useful mental model:

> **Hearth is the intelligence.**
> **The Life Model is its understanding of the user's world.**
> **Tools let it observe and act within that world.**
> **The app is one interface into that system — an important one, not the definition of it.**

---

## The test

Two questions settle most architectural arguments in this repository.

> **Would this decision still make sense if the user eventually talked to Hearth far more often than they opened the Hearth app?**

> **Are we building another piece of software the user has to manage, or infrastructure that increasingly understands and carries part of their life's mental load?**

A design that only makes sense because the user is standing in a particular screen, tapping, is a design that will not survive the first question. That does not make it wrong today — the app is real and the app matters — but it means the capability underneath it must be reachable without the screen.

---

## Three registers, kept apart

This repository has an unusually strong habit of distinguishing what is built from what is intended, and that habit is worth more than any vision. Every claim in Hearth's documentation belongs to exactly one of these:

| Register | Meaning | Where it is recorded |
|---|---|---|
| **CURRENT** | Hearth does this today, and someone ran it | `docs/FEATURE-MAP.md`, `docs/STATUS.md`, the code |
| **ARCHITECTURAL DIRECTION** | Not built, but new work must be compatible with it | this file, `docs/architecture/life-model.md` |
| **FUTURE** | Intended, not designed, not committed | this file, marked as such |

Never document a future capability as though it exists. A reader who cannot tell the difference will build on a promise.

**As of 2026-08-24, the honest summary is:** Hearth is a browser prototype wrapped for iOS, with a real command layer, a real two-way calendar link, a closed agent harness with typed tools and a policy tier per tool, and a durable life-context store with provenance and correction.

The conversational loop is now built end to end — `js/agent/intelligence-runtime.js` drives model reasoning, typed tool calls, kernel validation and canonical persistence, with an OpenAI Responses adapter behind it and an evaluation suite that grades the resulting Life Model rather than the wording. **No language model has ever actually driven it in this repository:** no credential is configured, `tests/live-intelligence-evals.mjs` skips itself without one, and no realtime transport has been attached to a live provider. Nothing here is evidence about model judgment.

What remains genuinely absent is the other half — the loop from canonical state back out to the user's attention. Nothing notices an opportunity, weighs it, or decides whether it deserves interrupting anyone. See `docs/audits/personalized-agent-audit.md`.

---

## What the user should eventually be able to do

Talk to Hearth about their life, and be understood.

> "I haven't seen Ryan in forever."
> "Jamie seemed pretty stressed when we talked today."
> "Let's do dinner with Mom this weekend."
> "What am I forgetting?"
> "When did I last see the mission guys?"
> "Kelly's moving next month."
> "I told Dad I'd call him tomorrow."
> "Actually, make dinner Sunday instead."
> "I feel like I've been neglecting my friends lately."

None of those sentences is a command. The user should not have to translate their life into software operations — no picking a record type, no choosing a screen, no learning which noun Hearth calls the thing they just said. The intelligence interprets the sentence. Deterministic Hearth capabilities do the work underneath.

**Register: FUTURE.** Today the agent can hear a sentence, resolve who it is about, and keep a fact, preference, life event, memory, or intention from it. It cannot yet answer "what am I forgetting?", because nothing scores or composes attention from stored context. That sequencing is deliberate: intelligence built on unreliable context is worse than no intelligence.

---

## Speech is a primary modality, not a shortcut

The direction is real-time natural speech — someone the user can call and talk to — not a transcription-first command system where speech is a slower way to press a button.

The shape:

> user speaks → Hearth understands intent → Hearth retrieves the context it needs → Hearth reasons → Hearth may use tools → Hearth responds naturally → Hearth updates structured state when appropriate

**Register: ARCHITECTURAL DIRECTION.** Do not implement this as part of any doctrine work. Do not let anything be built that would have to be undone to reach it. The specific thing to avoid: a design where the conversation is a thin skin over one screen's buttons, and the model's only job is to guess which button the user meant.

The center hearth is the door to this — a tap opens the conversation over whatever screen the user is on, a hold opens it listening, and it is never a destination the user is sent to (2026-07-28, 2026-08-10, amended 2026-09-28). Today speech is turn-based: recognized on the device into the same text a typed turn is, and answered in Hearth's natural voice. The realtime transport is retired from the app. The direction above is unchanged, and whatever carries it next reuses the one conversation rather than standing beside it.

---

## The app is a visual control surface

This is not a plan to replace the app with a chatbot.

Some things are better seen than said. Browsing a year of memories, scanning a week, comparing two possible times, correcting a list of things Hearth believes, adjusting what Hearth may access — all of these are worse as conversation. The native app owns them, and should keep getting better at them.

What changes is the app's relationship to Hearth:

> The app is a visual interface into Hearth's understanding of the user's life.

Consequences worth stating plainly:

- **The user should not have to enter Hearth to receive value from Hearth.** A capability that only exists as a screen is a capability the user has to remember to go and use.
- **Do not optimize for repeat dashboard visits.** A user who mostly talks to Hearth and rarely opens it is a success, not a retention problem. This was already true — `docs/product/vision.md` §10 has said so since July — and it is now load-bearing.
- **The app is where correction lives.** The more Hearth understands, the more it will be wrong about, and being wrong is survivable only if the user can see and fix what Hearth believes.

---

## The existing surfaces, placed

None of these is diminished. Each stops being a definition and becomes a projection or a channel.

| Surface | What it is | What it is not |
|---|---|---|
| **Tending** | Where what deserves attention becomes visible and actionable | Hearth itself |
| **Hearth Gathering** | An intentional weekly workflow for looking back and planning forward | The only way attention surfaces |
| **Calendar** | Both a source of life context and an action surface; one shared layer with Apple Calendar, not an export | A thing Hearth exports to |
| **My Folks / person pages** | Views into what Hearth knows about a person | Separate person databases |
| **Tales / Memory Books** | The human-readable history of meaningful experience | A disconnected store |
| **Notifications** | One delivery channel for something that may deserve attention | The output of the intelligence |
| **You** | Consent, permission, correction, ownership | Settings for their own sake |

The relationship loop — **Notice → Hold → Surface → Show Up → Remember** (`docs/PRODUCT.md`) — remains correct and remains Hearth's first and best-developed domain. It is now understood as the first domain of a life intelligence rather than the whole of the product. Every stage of it survives this migration unchanged.

---

## The Life Model

The Life Model is Hearth's structured, evolving representation of the parts of the user's life that Hearth legitimately knows.

It is the architectural center of gravity. The full doctrine, including what exists today and what does not, is `docs/architecture/life-model.md`. The product-level points:

**It is not "AI memory."** It is the application's source of truth. A language model may interpret input, retrieve from it, reason over it, and propose changes to it. The model does not become it. Nothing important should live only in prompt history, conversation transcripts, embeddings, or model summaries when Hearth can represent it deterministically.

**It is unified.** A person's profile, timeline, memories, dates, plans, and context are views of one underlying representation. Screens do not get their own private copies of the truth because their layout differs. The question "what does Hearth know about Jamie that matters to this request?" must be answerable without understanding every screen's internal storage.

**It distinguishes kinds.** A plan is not an event that happened. A commitment is not a memory. A fact is not a preference. A thing the user said is not a thing Hearth inferred. Collapsing these is how "Mom wants a necklace" and "Mom got a necklace" become the same sentence — a failure the life-context store was specifically built to avoid.

**It knows where things came from.** Provenance, confidence, and staleness are first-class, because Hearth will be wrong and the user must be able to correct it. Correction supersedes rather than erases: a correction that deletes its own mistake explains nothing.

**It is temporal.** Past, present, future, planned, tentative, scheduled, completed, cancelled, unresolved, recurring. Hearth exists inside a continuously changing life, and "when did I last see Ryan" is not answerable by a system that only stores the present.

---

## Proactivity is not notification volume

The old shape was *context → rule → notification*. That shape is not wrong; it is too small to be the whole intelligence.

The direction:

> Life Model → interpretation → noticing what may matter → reasoning → deciding whether anything should happen at all → choosing the right moment and channel

The available outputs include: **say nothing**; hold it until the user next talks to Hearth; quietly update context; surface it in Tending; include it in the next Gathering; send a notification; ask the user a question; prepare a plan.

**Silence is frequently the best output.** Design that assumes every detected condition becomes a prompt is the design Hearth exists to be an alternative to. Repeatedly telling someone to contact a person because a timer expired is not intelligence; it is a stopwatch with feelings.

The standard for interrupting:

> Surface something when the expected value of the interruption exceeds its cost.

Weighed against: importance, recency, urgency, confidence, whether the user already knows, whether there is anything useful to do about it, what is already planned, and how much Hearth has asked of them lately.

**Register: FUTURE.** None of this is built. `docs/FEATURE-MAP.md` records four `blocked` rows that constitute the whole of the unbuilt "Learn" direction, and they remain blocked pending an owner decision. This section does not unblock them; it describes what they should become if they are ever built.

---

## Understanding without surveillance

The feeling we are aiming at is *"Hearth understands me."* The feeling one bad decision away is *"why is this app watching me?"*

The difference is not the amount of data. It is whether the user can see what Hearth believes, knows where it came from, and can change it. So:

- Context comes from sources the user knowingly connected, and Hearth says what leaves the device before it leaves.
- Every belief can be traced to how Hearth came to hold it.
- Inference is labelled as inference and never presented as something the user said.
- Correction and deletion are first-class operations, not settings.
- Hearth states what it was told. It does not tell the user what their relationships mean.

This is unchanged doctrine, and it becomes more important as understanding deepens, not less. `docs/AI.md` and `docs/architecture/privacy.md` hold the working rules.

---

## What Hearth still never does

Everything in `docs/PRODUCT.md` under "What Hearth Is Not" and in `docs/product/non-goals.md` stands. Restated because a broader vision is exactly when these get quietly dropped:

Hearth does not rank people, score relationships, diagnose relationship health, gamify care, manufacture urgency, reward app opens, pressure the user to contact anyone, treat frequency as proof of love, infer emotions with false certainty, or replace a meaningful human action with automation.

"Persistent life intelligence" is not permission to become an autonomous agent that runs the user's life. Jarvis is a reference for the interaction model, not for the authority. Hearth earns trust progressively, and the consequential actions stay the user's.

---

## What to read next

| Question | Document |
|---|---|
| What is the promise, the problem, the positioning? | `docs/PRODUCT.md` |
| What is the Life Model, and how do the layers separate? | `docs/architecture/life-model.md` |
| What may AI do, and what is actually AI today? | `docs/AI.md` |
| What is built, and where does it live? | `docs/FEATURE-MAP.md` |
| Why is something the way it is? | `docs/DECISIONS.md` |
| What changed in this migration, and what is now superseded? | `docs/audits/vision-migration-audit.md` |

---

## The one-sentence version

> Hearth helps you show up for the people and the life that matter to you by understanding your world, carrying some of its mental load, and helping you act at the right moment.
