# Vision Migration Audit — Hearth as a Life Intelligence

**Date:** 2026-08-16
**Scope:** Documentation, doctrine, terminology, and architectural assumptions. No product code was changed.
**Outcome:** `docs/VISION.md` and `docs/architecture/life-model.md` are new canonical doctrine. The decision is recorded in `docs/DECISIONS.md`, 2026-08-16, "Hearth is a persistent personal life intelligence."

---

## A. Repository doctrine audit

### Documents inspected

**Read in full:** `README.md` · `AGENTS.md` · `CLAUDE.md` · `docs/PRODUCT.md` · `docs/AI.md` · `docs/STATUS.md` · `docs/ROUTING.md` · `docs/CHANGELOG.md` · `docs/FEATURE-MAP.md` · `docs/foundation/operating-rules.md` · `docs/product/vision.md` · `docs/features/ai-intelligence.md` · `docs/features/notifications.md` · `docs/features/README.md` · `docs/audits/*` · `.claude/agents/hearth-architect.md`

**Read in relevant part:** `docs/DECISIONS.md` (index and the 2026-08 entries) · `docs/architecture/overview.md` (§2–10, 33–37, 59) · `docs/architecture/data-model.md` (headings, V1 entity boundary, provenance) · `docs/product/decisions.md` (PD-001, PD-002, PD-003, PD-023) · `docs/product/principles.md` (§16, 21, 22) · `docs/product/non-goals.md` (§16–18) · `docs/product/core-loop.md` (headings, §2, §19–21)

**Code inspected to keep the doctrine honest:** `js/agent/` (kernel, entity resolver, working set, turn trace) · `js/domain/` (occurrence, calendar link, life context) · `js/commands/hearth-commands.js` · `js/integrations/hearth-agent-bridge.js` tool registrations · storage keys across `js/` and `index.html`

**Deliberately not rewritten:** `docs/experience/*` (5,300 lines of design system, motion, accessibility, components — no product-definition assumptions), `docs/engineering/*`, the five ADRs, `docs/DESIGN.md`, `docs/COPY.md`, and the remaining `docs/features/*` specifications. Their local assumptions survive the migration intact.

### Current source-of-truth files, after this migration

| Document | Authoritative for |
|---|---|
| `docs/VISION.md` | **New.** What Hearth is and what we are ultimately building |
| `docs/PRODUCT.md` | The promise, the problem, the positioning, the core loop summary |
| `docs/architecture/life-model.md` | **New.** Life Model, layers, tool boundary, agency tiers, provenance, temporal state |
| `docs/AI.md` | What AI may do, what is actually AI today, privacy and consent boundaries |
| `docs/DESIGN.md` · `docs/COPY.md` | Experience and language direction |
| `docs/DECISIONS.md` | Every durable decision, append-only, with supersession |
| `docs/FEATURE-MAP.md` | What is built and where it lives — the only evidence a behavior exists |
| `docs/STATUS.md` | Authority order and honest current implementation status |

### The central finding

**The repository's implementation was already further along than its doctrine.** This was not a codebase built around reminders that needed to be redirected. The code already contains:

- a deterministic command layer every mutation passes through, tap or voice
- typed tools with a per-tool policy tier enforced by a kernel, not requested in a prompt
- context-on-demand: a compact screen summary plus read tools, with revision checking
- entity resolution that returns a question rather than a guess
- durable life context with provenance, supersession, and correction as a first-class operation
- one moment applied as one transaction across stores

What was missing was **the name and the center of gravity**. Nothing in the repository said what all of that was *for*. A future agent reading it would have concluded that Hearth is a relationship-care app that happens to have an unusually careful voice feature — and would have made the next architectural decision accordingly.

### Outdated assumptions found

| Where | Assumption | Disposition |
|---|---|---|
| `README.md` line 3, `AGENTS.md` line 5 | Hearth is "an iOS-first relationship-care application" — the definition, full stop | Updated; relationship care named as the first domain |
| `docs/architecture/overview.md` §34 | "Avoid one generic 'AI assistant' endpoint controlling unrelated behavior" | Reframed — the real objection is an unbounded endpoint with no tool boundary, not conversation |
| `docs/features/ai-intelligence.md` non-goals | "one generic chatbot controlling the product" | Same reframing, note added |
| `docs/features/ai-intelligence.md` task list | AI as nine discrete extraction tasks, no conversational or retrieval layer | Note added; the list is preserved as still-valid task shapes |
| `docs/architecture/overview.md` §33–34 | The AI boundary is prompt construction and provider invocation per task | Note added pointing to the layer model |
| `docs/architecture/data-model.md` V1 entity boundary | Entity set assumed to be the domain; commitments, facts, preferences, goals not modeled as distinct | Note added; consolidation left to the harness audit |
| `docs/product/vision.md` §11, §13 | "AI is a required intelligence layer *within* Hearth" — AI as a component of a relationship product | Superseded note added at the head of the file |
| `docs/product/decisions.md` PD-002 | "Hearth is an iOS-first relationship-care product" as the product category | Marked amended, pointing at the new decision |
| `docs/product/decisions.md` PD-023 | AI role as a bounded set of named extraction tasks | Marked amended |
| `docs/features/notifications.md` | Reads as though a surfaced intention is necessarily a notification | Scoping note added; the spec itself is unchanged and still correct |
| `docs/product/core-loop.md` | The five-stage loop implicitly framed as the whole of Hearth | Scoping note added; the loop itself is unchanged |
| `docs/ROUTING.md`, `docs/STATUS.md` | No route to a definition of Hearth, because there was none | Both updated |

### Contradictions found

**One material contradiction, now resolved.** `docs/architecture/overview.md` §34 and `docs/features/ai-intelligence.md` both prohibit "one generic AI assistant / chatbot controlling the product," while `docs/AI.md` and `docs/DECISIONS.md` (2026-08-01, 2026-08-10) describe and approve exactly one conversational agent that reaches every surface.

The prohibition was written in July, before the agent existed, and it names a real hazard: an unbounded model endpoint that mutates state directly, with no tool boundary, no policy tier, and no deterministic validation. That hazard is still forbidden. A conversational surface reaching typed, policy-gated tools is not that thing, and the two documents now say so.

**Two apparent contradictions that are not.** `docs/product/non-goals.md` §17 ("AI is not a substitute for product logic … It should not become the system") and `docs/product/principles.md` §21 ("AI must remain bounded") read at first as conflicts with a life intelligence. They are not — they are the same doctrine this migration is built on, stated earlier. Both are preserved unchanged.

### Documents that should remain historical

| Document | Why |
|---|---|
| `docs/DEMO_BASELINE.md`, `docs/DEMO_TEST_REPORT.md` | Already labeled historical July 2026 release evidence |
| `docs/UI-LOOP-ALIGNMENT-PLAN.md` | Carried out 2026-07-27; kept as the record of why |
| `docs/audits/legacy-reference-audit.md`, `docs/audits/audit-remediation.md`, `docs/audits/prototype-*.md` | Point-in-time audits |
| Superseded entries in `docs/DECISIONS.md` and `docs/product/decisions.md` | Append-only by design; supersession is recorded in the Status line, never by editing history |

None of these were rewritten. `docs/product/vision.md` is the one document moved toward historical status: it is a July planning summary whose product statement is still accurate and whose AI section is superseded, so it carries a header note rather than an edit.

### Missing architectural doctrine, before this migration

1. **No definition of Hearth beyond a category label.** No document answered "what are we ultimately building?"
2. **No Life Model.** The concept did not exist by any name. Eight stores, no stated relationship between them.
3. **No layer model.** Nothing separated sources, model, retrieval, intelligence, tools, and surfaces.
4. **No context-on-demand doctrine.** The behavior existed in code; the principle was documented only as a privacy constraint ("send the minimum necessary"), not as an architecture.
5. **No proactivity doctrine.** Nothing said that silence is a valid output, or that a channel is a decision.
6. **No provenance doctrine outside life context.** The strongest thinking in the repository lived in one module header.
7. **No temporal doctrine.** Time states existed per store; nothing said temporal state is a first-class architectural concern.
8. **No statement that tools should speak life-domain concepts** rather than storage.

Items 1–8 are now covered by `docs/VISION.md` and `docs/architecture/life-model.md`.

---

## B. Vision migration

`docs/VISION.md` is new and canonical. Uppercase, in `docs/`, alongside the other approved current-product authority files rather than in the lowercase future-native planning tree — because it governs both tracks and is approved, not proposed.

It does not restate `docs/PRODUCT.md`. PRODUCT.md keeps the promise, the problem, the naming-the-load distinction, and the core loop; VISION.md answers what Hearth *is* and what it is becoming. PRODUCT.md now opens with a pointer to it.

---

## C. Architecture doctrine

`docs/architecture/life-model.md` is new and canonical, and is explicitly marked as the one document in `docs/architecture/` that is **not** future-native-only.

It establishes the Life Model, context-on-demand retrieval, the deterministic tool boundary, the intelligence layer, the six-layer separation, consequence-tiered agency, provenance, temporal reasoning, and future conversational interaction — each marked CURRENT, DIRECTION, or FUTURE, with a §15 that names the speculative code this document does **not** authorize.

---

## D. Coding-agent doctrine

`AGENTS.md` — the canonical shared instruction file, imported by `CLAUDE.md` — now opens by defining Hearth as a persistent personal life intelligence, names the Life Model, and states the doctrine in seven lines with links out. `CLAUDE.md` gains a two-line pointer and keeps its tool-specific routing, per the repository's own instruction-ownership rule.

---

## E. Superseded assumptions

| Previous assumption | New doctrine |
|---|---|
| Hearth is an iOS-first relationship-care application | Hearth is a persistent personal life intelligence; relationship care is its first and best-developed domain |
| Hearth remembers things about people and surfaces them at the right time | Hearth understands enough of the user's world to help them think, remember, plan, reflect, and act |
| AI is a required intelligence layer *within* the product | The intelligence *is* the product; the app is one interface into it |
| Context exists to determine who to surface | Context exists to support understanding, reasoning, action, and proactivity |
| A detected signal becomes a recommendation, then a notification | A detected signal is reasoned about; the output may be silence, a quiet update, a Tending item, a Gathering item, a question, a prepared plan, or a notification |
| Notification is the proactive output | Notification is one channel among several, chosen when it is the right one |
| AI is a set of named extraction tasks with structured output | Named tasks remain valid; above them sits a conversational intelligence that retrieves context on demand and chooses tools |
| Avoid one generic AI assistant endpoint controlling the product | Avoid an *unbounded* endpoint with no tool boundary. A conversational surface over typed, policy-gated tools is the intended design |
| The user navigates the app to operate Hearth | The app is one of several surfaces; the user should not have to enter Hearth to receive value from Hearth |
| Person profiles, memories, Tending, and Gathering are features with their own data | They are projections of one Life Model |
| Person `details` is where things Hearth knows about someone live | Details are what the user typed. What Hearth was told is a separate store with provenance and correction. Both are views of the same person |
| The model should receive the context it needs in the prompt | The model retrieves the minimum sufficient context on demand, through tools |
| Natural language is an alternate way to reach existing buttons | Natural language is a primary modality; the user should not have to translate their life into software operations |
| Memories are the general store for things worth keeping | Memories are meaningful experience. Facts, preferences, commitments, and plans are distinct concepts with distinct lifetimes |
| Success includes the user returning to the app | A user who mostly talks to Hearth and rarely opens it is a success |

Every row is an assumption actually found in this repository, listed in §A with its location.

---

## F. Preserve list

Nothing below is weakened by this migration. Several are *strengthened* by it, because a deeper understanding of a user's life raises the cost of getting these wrong.

**The promise and its ethics**

- "Hearth carries the mental load that the world throws at you, so you have more room to show up" — unchanged, and now the reason the intelligence exists
- Naming the load is not assigning blame. Guilt locates the problem in the user; Hearth locates it in the volume of life
- Elapsed time is an input, never an output
- Hearth states what it recorded and does not interpret what it did not see

**The product boundaries**

- No ranking, scoring, diagnosing, gamifying, streaks, manufactured urgency, or engagement notifications
- Not a CRM, task manager, social network, calendar replacement, or scorecard
- Capacity is finite; passing is healthy; "not this week" is capacity, not failure
- One person at a time; depth over breadth
- Assistance over automation — the meaningful act stays human

**The loop and its surfaces**

- Notice → Hold → Surface → Show Up → Remember, unchanged
- Tending, the Hearth Gathering, My Folks, Tales and the Memory Books, You
- Swipe right means make a plan; swipe left means not this week
- The completion affirmation; reflection optional; history for reflection, not streaks
- Reach Out / Plan Something as notification actions

**The architecture already built**

- One command layer for tap, voice, and notification; external mutations fail closed
- Typed tools with kernel-enforced policy tiers; spoken assent is not approval
- Bounded, revision-checked context
- Entity resolution that asks rather than guesses; no person created or merged from conversation
- One moment, one transaction
- Life context with provenance, supersession, and correction; `person.details` left alone
- Hearth and Apple Calendar as one shared layer; no attendees, no invitations
- Local-first storage, versioned stores, injected storage for testability
- Configuration and consent as separate questions; versioned consent; the agent disabled by default
- Audio and transcripts not retained; turn traces in memory only

**The engineering discipline**

- Verification language: tested / statically inspected / not verified
- `FEATURE-MAP.md` as the only evidence a behavior exists
- Append-only decisions with explicit supersession
- Native iOS quality, accessibility as a release requirement

---

## G. Questions for the harness audit

Open questions this migration exposed and deliberately did not answer. Each names why it matters; none should be resolved by inventing architecture without inspecting the implementation.

**Life Model shape**

1. **Is the current person model sufficient?** People are an array in `fireside_people` with `details` as plain strings. Aliases, relationship-to-user, and contact linkage state are thin or absent. What does conversational reference resolution actually need?
2. **Is there a unified source of truth, or eight stores?** Three modules under `js/domain/` are well-shaped; `fireside_people`, `fireside_events`, `fireside_commitments`, and Tending state are legacy arrays in `js/app.js`. Should they converge, and at what cost to a working prototype?
3. **Are plans, events, and commitments sufficiently distinct?** Occurrences model plans well. Events are a legacy array. Commitments are follow-ups in Tending with no store of their own. Is "I told Dad I'd call him" representable today with a subject, an owed party, and a resolution state?
4. **Are memories and facts represented appropriately, and is the boundary holding?** Life context took the fact-shaped remainder. Does anything still land in the wrong store?
5. **Is interaction history a record?** "When did I last see Ryan" is a stated acceptance question. Is there anything that answers it beyond plan completion?
6. **Do goals and preferences have anywhere to live?** Neither exists. Should they, and does the notification-preference model generalize?

**Retrieval and intelligence**

7. **Can the intelligence retrieve context without understanding UI storage?** The read tools are typed, but how much do their handlers reach into `js/app.js` render state?
8. **Are the current tools at the right abstraction level?** Roughly two dozen exist. Which are life-domain concepts and which are wrappers over a store or a screen?
9. **Is the compact screen context the right retrieval primitive** once conversation is no longer anchored to a screen? The allowlist is derived from what the user is looking at — what happens when the user is looking at nothing?
10. **What does the working set do across a longer conversation?** It is per-session and invalidates on mutation. Does that hold for a conversation that ranges over many people?

**Action safety**

11. **Can actions be undone?** Correction exists for life context. Is there a general undo, and what is its scope?
12. **Does provenance exist outside life context?** Memories, occurrences, and people carry little or none. What would it cost to add, and where is it actually needed?
13. **Is temporal state modeled correctly across the model,** or only inside occurrences and calendar links? Is there any answer to "what changed recently"?
14. **Can person and entity resolution support conversational reference** beyond names — "my roommate", "her", "that friend from China", "the mission guys"? The resolver's ladder is built for names and saved details.
15. **Can calendar and Hearth state stay synchronized** under a conversational load rather than a screen-anchored one? Conflict detection is verified against a fake adapter and unverified on a device.
16. **Is the confirmation model reachable when there is no screen?** External writes are offered only where the object is visible. What is the equivalent for a user who is talking to Hearth while walking?

**Observability**

17. **Is a turn explainable after the fact?** `turn-trace.js` is memory-only and dies with the tab, which is right for privacy. Is it enough to debug a wrong answer the user reports the next day?
18. **What is the evaluation harness for a live model?** No model has ever driven any of this. What must be true before one does?

---

## Final consistency pass

A second sweep after the edits, for language implying Hearth is fundamentally a reminder app, relationship tracker, notification system, CRM, or AI notification generator. Each remaining occurrence was classified rather than removed.

| Occurrence | Classification |
|---|---|
| `docs/product/v1-scope.md` §39, "Hearth V1 is a private, trustworthy, accessible relationship-care product" | **Still correct locally.** This is a V1 scope boundary, not a definition of Hearth. V1 *is* scoped to relationship care. Left unchanged |
| `docs/features/tending.md`, "a calm, understandable set of relationship-care opportunities" | **Still correct locally.** Describes what Tending shows, which is what Tending shows |
| `docs/product/decisions.md` PD-002 superseded wording | **Historical by design.** Preserved as the amended wording, which is how this log works |
| `docs/product/vision.md` §13, "a deeply personal relationship-care system" | **Superseded**, covered by the header note rather than an edit |
| `docs/product/non-goals.md` §16–18 | **Still correct**, and load-bearing. "AI should not become the system" is the doctrine this migration rests on |
| `docs/features/notifications.md` categories and states | **Still correct.** The spec describes notifications well; only the assumption that a signal implies one was scoped |
| `docs/PRODUCT.md` "What Hearth Is Not" | **Still correct and strengthened.** A wider vision is exactly when these get quietly dropped |

**Checked in the other direction**, for new documentation claiming capability that does not exist: every CURRENT claim in `docs/VISION.md` and `docs/architecture/life-model.md` was traced to a file — the 27 registered tools in `js/integrations/hearth-agent-bridge.js`, the seven plan states and ten calendar sync states in `docs/FEATURE-MAP.md`, `occurredOn` in `js/domain/life-context.js`, the four `blocked` rows, the memory-only turn trace. Everything else is marked DIRECTION or FUTURE. The sentence "no language model has ever driven any of it" appears in both documents, because it is the fact most likely to be forgotten.

## Verification

- **Tested:** `node --test tests/*.mjs` (excluding the browser smoke test, which requires a Chrome on `HEARTH_CDP`) — unchanged and passing after these edits, confirming no product code was affected.
- **Statically inspected:** every documentation edit listed in §A, and every code claim in `docs/VISION.md` and `docs/architecture/life-model.md`, traced to the file it describes.
- **Not verified:** nothing in this migration changes runtime behavior, so there is no runtime behavior to verify.
