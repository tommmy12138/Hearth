# Hearth Roadmap Foundation

**Status:** Current — the reasoning behind `docs/HEARTH_ROADMAP.yaml`
**Written:** 2026-08-31, at commit `936670f`, branch `codex/hearth-core-loop-reliability`

This document exists to stop a future agent confusing historical work with pending work. The
YAML roadmap says *what* Autopilot may build. This says *why* it contains two phases and
not forty, and — more usefully — why particular things that sound like obvious work are
deliberately absent from it.

Read `docs/FEATURE-MAP.md` for what is built and where. Read `docs/VISION.md` for what Hearth
is. This document only connects the two to a work list.

---

## Product destination

Hearth is a persistent personal life intelligence: something the user can talk to about their
life and be understood by, which remembers, retrieves, reasons, anticipates, and makes the
next human action easier. Relationships are its first and best-developed domain, not its
definition. The promise is *spend less time managing life and more time living it* — so a
user who mostly talks to Hearth and rarely opens it is a success, not a retention problem.

The surfaces are Tending (what deserves attention now), My Folks (what Hearth understands
about people), Tales (memory and reflection), and Plan (the whole of the user's time), with
settings behind a header control rather than a primary destination. Intended when this file
was written on 2026-08-31; built on 2026-09-09 as `phase-11`.

---

## Already verified — excluded from the roadmap

None of the following is a roadmap phase, because the repository and its tests already carry
it. Rebuilding any of it would be the most expensive mistake available.

| Foundation | Evidence |
|---|---|
| Canonical Life Model stores — life context, occurrences, commitments, calendar links, memories, groups | `js/domain/`, `tests/life-context.mjs`, `tests/occurrence-domain.mjs`, `tests/commitment-completion.mjs` |
| Identity as three layers: provider, registry, person lifecycle | `js/domain/identity-registry.js`, `js/domain/person-lifecycle.js`, `tests/identity-registry.mjs` |
| Structured personalized retrieval — `get_person_context`, seven domains in one call | `tests/person-context-retrieval.mjs`, tag `hearth-structured-retrieval-verified` |
| Time retrieval — `get_scheduled_occurrences` over a window | `tests/scheduled-retrieval.mjs` |
| Cross-person and bounded retrieval, `list_people`, `resolve_person` | `tests/cross-person-retrieval.mjs`, `tests/people-query.mjs`, `tests/bounded-retrieval.mjs` |
| One intelligence runtime for typed conversation — turn loop, tool whitelist, receipts, held confirmations | `js/agent/intelligence-runtime.js`, `tests/intelligence-runtime.mjs` |
| The model never holds a confirmation token; state comes from receipts, never prose | `tests/intelligence-runtime.mjs`, `tests/agent-kernel.mjs` |
| Turn observability and cost accounting | `js/agent/turn-cost.js`, `tests/turn-observability.mjs` |
| Two-way Apple Calendar as one shared layer, with conflict and deletion handling | `js/calendar/`, `tests/calendar-sync.mjs` |
| One command layer every mutation passes through | `js/commands/hearth-commands.js` |
| Noticing that a stated date has become timely | `js/domain/opportunity.js`, `tests/opportunity.mjs` |
| Correction by supersession, and whole-moment undo | `tests/correction-integrity.mjs`, `js/agent/life-context-mutation.js` |
| The first meeting — four screens, then a conversation, creating nobody | `js/onboarding/`, `tests/first-meeting.mjs` |
| One declared storage inventory driving backup, reset and the native mirror | `tests/storage-inventory.mjs` |

**Specifically not a gap:** person-and-time in one call. `docs/architecture/life-model.md` §9c
records that the four retrieval entrances stay orthogonal on purpose and compose instead.

---

## Remaining roadmap

Two phases. Each is one architectural outcome that can fail on its own. They run in id
order — `phase-06` first, because it adds no store, no key, no migration and no tool, which
makes it the safest representative first autonomous run. They are described below in the
order they were first drafted rather than the order they run; `docs/HEARTH_ROADMAP.yaml` is
authoritative for both the id and the order.

**`phase-07` The Journal.** `docs/architecture/retrieval-contract.md` §6 already names this
record — the Journal — and defers two reads to it: a day-scoped read across kinds ("what
happened on the 12th") and an unfiltered memory browse. Nothing owns either today, and there is
no journal store among the thirty-odd `hearth_*_v1` keys. The phase builds the record and the
day-scoped read and explicitly leaves the browse. Naming is part of the work: `/reflect/i` over
`js/` already matches at least six unrelated things.

**`phase-06` The person page shows what Hearth knows.** `get_person_context` composes eight
domains for the agent. The sheet renders the person record, life-context notes, a memory
preview, an upcoming date and — through `renderProfileHistory`, which `docs/FEATURE-MAP.md`
omits — the plan history. It does **not** render aliases: a planner checked on 2026-09-02 and
`js/app.js` contains no occurrence of the word at all. The roadmap phase's objective still
lists aliases among what the sheet "already shows", which is wrong; whether they should be
shown is a separate question nobody has answered, and phase-06 is scoped to the three named
domains rather than quietly growing a fourth. Intentions owed, interaction history and
person-scoped opportunities are absent, so the agent still sees more about a person than that
person's page shows.

### Two phases were drafted and removed

An adversarial review of the first draft found that both rested on premises the repository
contradicts. They are recorded here so nobody proposes them again without new evidence.

**Attention composition — removed.** The draft claimed attention "lives in four surfaces that
each hold part of it". It does not: `js/app.js` › `renderLifecyclePlans` already composes open
plans, ripe commitments (`tendingCommitments`, capped at three) and opportunities
(`tendingOpportunities`, capped at two) into one ordered, capped list with a shared empty
state, in a deliberate order — plans lead, commitments next, and what Hearth merely noticed
last, "because it is not asking for anything". Worse, the phase would have created a composed
cross-domain attention read, and `docs/architecture/life-model.md` §9c states the opposite
policy outright: *"Broad questions compose these reads rather than needing a new one… No focus
engine exists and none is needed."* That composition is already verified in
`tests/scheduled-retrieval.mjs` test 10. The phase would have rendered duplicate rows, added a
second attention read beside `get_current_opportunities`, and reversed a recorded ordering
decision.

> `docs/VISION.md` says *"what am I forgetting?"* cannot be answered because nothing composes
> attention from stored context. That sentence predates the opportunity work (2026-08-24), the
> time retrieval (2026-08-25) and the Tending composition, and is now **stale**. It is
> classified `PARTIALLY_CURRENT` for that reason.

**Voice / typed runtime unification — removed.** The draft claimed tool execution had two
implementations. It has one: `js/integrations/realtime-agent.js` calls
`toolRegistry.execute({id, name, arguments, contextRevision}, {sessionId})` and
`js/agent/intelligence-runtime.js` calls `actions.execute` with the same shape through the same
kernel. Realtime also already handles `confirmation_required` and `AWAITING_CONFIRMATION`. What
is genuinely not shared is the turn loop — and it cannot be, because the typed runtime is a
client-driven `respond()` loop while a realtime session is provider-driven, so forcing them
together would mean transcribe-then-reason, which `docs/VISION.md` rules out as a direction.
The residue — per-turn instructions and turn observability for voice — depends on transport
capabilities the code documents as absent and on a definition of "a voice turn" that does not
exist. It is recorded below as an external dependency and an open decision rather than as work.

## Open product decisions

Deliberately excluded from the roadmap. Autopilot implements established requirements and
stops on questions; putting any of these into a phase would make an autonomous engineer
answer a founder-level question.

1. **Proactive notification policy.** `docs/FEATURE-MAP.md` carries four `blocked` rows and
   `js/domain/opportunity.js` has no `NOTIFY` value, on purpose — the absence of the constant
   is the enforcement. `docs/VISION.md` describes the standard ("surface something when the
   expected value of the interruption exceeds its cost") without weights, and states that
   none of it is built and it remains blocked pending an owner decision. What is undecided:
   when Hearth may reach the user unasked, how often, and through which channel. Neither
   roadmap phase reaches the user unasked; both are in-app only and are scoped away from this.
2. **The Learn direction.** Per-person frequency control, recommendation-reason feedback,
   adaptive timing, and contextual retrieval of the one relevant detail. `docs/product/core-loop.md`
   §2 requires an explicit owner decision recorded in `docs/DECISIONS.md` first, because
   adaptive per-person cadence means storing a per-person judgment and Hearth's principles
   forbid hidden relationship scores.
3. ~~**Navigation restructure.**~~ **CLOSED 2026-09-09 by owner decision.** Recorded in
   `docs/DECISIONS.md` › "Hearth's four primary places are Tending, My Folks, Tales and Plan"
   and implemented as `phase-11`. The shell is Tending · My Folks · Tales · Plan plus the
   central hearth, which is not a destination; Settings moved to a header control and is a
   secondary presentation over whichever place the user is on. The paragraph in the 2026-08-31
   decision reading "No roadmap phase may change the bottom navigation" is superseded and no
   longer applies. A future-native navigation framework remains unchosen and out of scope.
4. ~~**A dedicated Plan surface.**~~ **CLOSED 2026-09-09 by the same decision.** Plan is a
   persistent root screen drawn by the existing calendar surface in a root mode, reading
   canonical occurrences and — where authorised — the external calendar through the existing
   integration. It adds no second occurrence, plan or calendar projection.
5. **Whether Hearth composes the words a user says to someone they love.** `draft_outreach_message`
   is registered and deliberately withheld. Drafting a message is close to the line
   `docs/PRODUCT.md` draws at "never replaces a meaningful human action with automation", and
   which side it falls on is the owner's call, not an implementer's.
6. **Year-in-review / Year Wrapped.** A designed retrospective experience, not an engineering
   outcome. Needs design authority before it can be specified.
7. **What a "voice turn" is.** The realtime coordinator sees state events and tool calls and
   has no turn concept; the typed path creates a turn explicitly. Where a voice turn begins and
   ends — an utterance, a hold-to-release, a tool-call cluster — determines what an action
   record groups and what observability measures. It must be decided before voice observability
   can be specified.
8. **How the Gathering's ranking and Tending's composition relate.** `hearthPriorityCandidates`
   scores people for the Gathering queue using cadence, closeness, overdue-ness and a rest term;
   `renderLifecyclePlans` composes Tending from canonical records without scoring anyone. Both
   are correct today and they answer different questions, but nothing records whether they are
   meant to stay separate. `docs/architecture/life-model.md` §14c warns against a second
   attention engine, so the answer should be written down even if it is "they stay separate".
9. **Whether Hearth holds an errand about nobody.** `docs/architecture/retrieval-contract.md`
   §6 records that "Return the library book tomorrow" cannot be stored: the tool schema requires
   `person_ref`, the coordinator resolves or rejects, and the store refuses a null `personId`.
   The store is explicitly *not* the obstacle — making the person optional is called "a one-line
   change" — but every surface that shows a commitment is person-scoped, so a personless
   intention "would be written, would come back from `get_open_commitments`, and would appear
   nowhere the user looks". The document names the decision precisely: whether Tending holds
   errands about nobody, which `AGENTS.md` ("Hearth is not a task manager") and whole-life
   assistance answer differently, and it states outright that this is "a product-model decision,
   not a capture fix". It is the largest single gap between Hearth today and the assistant the
   owner describes, and it is the decision most worth making next.
10. **The cold-start invitation.** "What's on your mind right now?" — the underlying capability
   (unstructured speech becoming structured life context) is built. Whether it becomes a
   prompt, and where, is a product and copy decision.

---

## External feasibility and platform dependencies

Capabilities the owner wants that cannot yet be treated as straightforward implementation
requirements. None is a roadmap phase; each needs its central mechanism confirmed against
official platform documentation before it could become one.

| Capability | Why it is not executable yet |
|---|---|
| **Instagram / Facebook context** — birthdays, life events, interests | Requires confirming what a current Graph API app may read about a user's *friends*. Third-party access to friend-level profile data has been heavily restricted since 2018, and the roadmap must not assume a mechanism that may not exist. Needs an official API-capability review and, separately, an app-review and permissions path. |
| **iMessage** | No public iOS API exposes reading or sending iMessage from a third-party app. Until an official mechanism is confirmed, an executable phase would have no central mechanism. |
| **WhatsApp** | The available API is a business-messaging product. Whether it can serve personal message context needs confirmation against official terms before any phase is written. |
| **Email** | The most plausible of the four — IMAP and provider APIs exist — but requires OAuth credentials, provider registration, and a decision about what leaves the device. Blocked on credentials and on decision 1 above rather than on feasibility. |
| **EventKit device verification** | The five calendar-write tools are gated on `hearth_calendar_device_verified_v1`. Verification needs a signed build on a physical iPhone; no autonomous run can produce it. |
| **Live model evaluation** | `tests/live-intelligence-evals.mjs` grades a real model the moment `HEARTH_EVAL_ENDPOINT` is supplied. It needs a credential, so it stays skipped and outside the roadmap. |
| **Realtime voice transport** | The realtime harness is closed and tested against a fake transport. Attaching a live provider needs a transport implementation, a credential, and a consent version — none of which a repository-local phase can supply. Per-turn instructions and voice-turn observability depend on it. |

---

## Future / optional

Outside the current foundational roadmap. Not rejected — simply not required for a coherent
integrated Hearth, and therefore not something an autonomous system should start.

- Year-in-review and retrospective experiences (also decision 6)
- Spontaneous mid-week surfacing, which becomes meaningful only after decision 1
- Group coordination across several people's availability
- Android, web, or any second platform
- Photo-derived memory enrichment
- Multi-device sync or any server-side component
- Model-authored narration of the daily brief, which becomes possible once `phase-07` exists
  but is a copy and tone decision rather than an engineering one

---

## How to extend this roadmap

Add a phase only when its intended behaviour is established by an approved document or a
recorded owner decision, and when its acceptance criteria could fail. Run
`npm run autopilot -- roadmap lint` before committing; it refuses criteria an auditor could
not fail, and objectives phrased as questions. If a candidate turns out to need a founder-level
answer, it belongs in **Open product decisions** above, not in the YAML.
