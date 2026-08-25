# Personalized Agent Audit — Hearth as an Agentic Siri

**Date:** 2026-08-24
**Scope:** The whole repository, measured against one question: how close is Hearth to a personalized, agentic, proactive, attention-conscious assistant?
**Method:** Implementation-first. Every claim below cites a file, a function, or a test run. Documentation was read as evidence, never as truth.
**Baseline:** branch `codex/hearth-core-loop-reliability`, commit `63ab4c7`, tree clean.
> **Superseded in part, 2026-08-24.** The gaps in §1, §4 (proactive intelligence 1/10, attention logic 2/10), and the SURFACE row of all four traces in §5 have been partly closed. `js/domain/opportunity.js` now derives opportunity candidates from dated explicit life context and applies a deterministic attention policy capped at Tending. See `docs/architecture/life-model.md` §14a and the 2026-08-24 entry in `docs/DECISIONS.md`. The rest of this audit stands as written.

**Test evidence:** `node --test tests/*.mjs` → 503 tests, 482 pass, 1 fail, 20 skip. The single failure is `tests/browser-smoke.mjs`, which requires a Chrome listening on `--remote-debugging-port`; it fails with a connection error, not a behavioural one. The 20 skips are `tests/live-intelligence-evals.mjs`, which skip themselves when no API credential is present. That is the intended resting state of this baseline.

---

## 1. Bottom line

**Hearth is much closer to agentic Siri than its own documentation claims, and much further from *proactive* Siri than the vision requires.**

The honest one-sentence summary: **the whole loop from a spoken sentence to a correct, provenance-carrying, correctable record in canonical Hearth state is built, tested, and real. The loop from canonical state back out to the user's attention does not exist at all.**

### What genuinely works

The architectural rule the brief insists on — *there is one Hearth* — is already satisfied, and satisfied better than most codebases manage. There is no AI memory store, no AI contact list, no parallel plan system. The agent writes through `js/commands/hearth-commands.js` and the same domain stores the tap-driven UI writes through. `js/agent/intelligence-runtime.js` is explicit that "Tool results are not memory": within a turn the model sees what it retrieved, across turns it does not, and anything that mattered is retrieved again from the store that owns it.

Four properties are enforced by deterministic code rather than requested in a prompt, and each is verified by tests:

- **The model never sees a confirmation token.** The kernel returns one; `intelligence-runtime.js` strips it into a private action record and hands the model an id it can talk about but not act with. "Spoken assent is not approval" is an architectural property here, not a prompt instruction.
- **Prose is never evidence.** Every tool call produces an action record whose status the kernel decided. Nothing parses the assistant's sentence to determine whether anything happened.
- **Ambiguity is preserved, never resolved downward.** `js/agent/entity-resolver.js` returns a person or a question. Two people matching equally at the same rung is ambiguity, returned to be asked about. No person is ever created or merged there.
- **The loop terminates.** Bounded round trips, bounded tool calls, a hard timeout that reports itself.

### What is pretending to work but is not wired end-to-end

Only one thing, and it is a clean find: **`js/agent/dev-trace-store.js` is fully implemented, fully tested (`tests/dev-trace-store.mjs`), and connected to nothing.** It is absent from `index.html`, absent from the eval harness, and absent from the bridge. The bridge instead uses `HearthTurnTrace` with `limit: 25`, in memory, dying with the tab. The durable observability the brief asks for exists as a component and has no caller.

Separately, `docs/architecture/life-model.md` §15 still lists "Durable observability" as intentionally unimplemented. That line is now stale — the component landed in commit `cf22ab3` and the doc was not updated.

### The biggest missing pieces

1. **Opportunity detection does not exist.** The string `opportunity` appears zero times in `js/`. Nothing reads a `life_event` note like "Josh is moving next month" and notices that it implies anything.
2. **Attention logic does not exist.** There is no relevance scoring, no timing evaluation, no confidence weighting, no interruption-cost model, no surface decision. `js/app.js` `buildGentleNotificationQueue` is condition → queue → cap, with no judgment step — exactly as `life-model.md` §15 admits.
3. **Tending is a plan list, not an attention surface.** It shows open plans. It does not represent commitments, calendar pressure, unfinished coordination, or noticed opportunities.

### One finding that is not a gap

"What's on my calendar tomorrow?" cannot be answered, and **this is a deliberate recorded product boundary, not an oversight.** `docs/DECISIONS.md` (2026-08-01) states: *"Calendar tools may return locally derived availability only; raw event titles and unrelated records are not model context."* The app itself reads event titles (2026-07-28 decision), but the model is deliberately denied them. `check_calendar_availability` returns free windows only. The capability exists at the boundary (`js/calendar/event-repository.js` › `listInRange`, `hearthCalendar.weekAhead`) and is withheld from the model on purpose. **Changing this requires an owner decision, not a patch.**

---

## 2. Current architecture

```text
                        INPUT
        ┌─────────────────┴─────────────────┐
   text surface                       voice transport
 conversation-surface.js              realtime-agent.js
        └─────────────────┬─────────────────┘
                          ▼
            js/agent/intelligence-runtime.js
      one turn: reason → request → validate → execute →
      authoritative receipt → tell the model the truth → answer
      · confirmation tokens stripped and held privately
      · bounded round trips / tool calls / timeout
      · turn stamped with one context revision
                          ▼
              js/agent/agent-kernel.js
      schema validation · policy tier · revision guard ·
      serialized execution · confirmation + rollback tokens
        POLICIES: read | local_reversible | confirmation_required | forbidden
                          ▼
        js/integrations/hearth-agent-bridge.js   (37 typed tools)
      screen-scoping: READ_ACTIONS + AMBIENT_ACTIONS anywhere;
      planning/calendar tools only where the object is visible
                          ▼
              js/commands/hearth-commands.js
              the one command layer, tap or agent
                          ▼
        ┌────────────┬────────────┬─────────────┬──────────────┐
        ▼            ▼            ▼             ▼              ▼
   life-context  commitment   occurrence   identity-      person-
   .js           .js          .js          registry.js    lifecycle.js
   5 kinds       promises     plans +      provider-      promotion
   provenance    due/kept     calendar     agnostic       w/ reason
   supersede                  link         identities
        └────────────┴────────────┴─────────────┴──────────────┘
                          ▼
                   localStorage (canonical)
             audited by tests/storage-inventory.mjs

  RESOLUTION                         OBSERVABILITY
  entity-resolver.js  ✓ wired        turn-trace.js  ✓ wired (25, in-memory)
  session-working-set.js ✓ wired     dev-trace-store.js  ✗ NO CALLER

  ATTENTION / PROACTIVITY
  ✗ does not exist — no opportunity, no relevance, no surface decision
  app.js buildGentleNotificationQueue: condition → queue → cap, no judgment
```

**Duplicated universes: none found.** This is the headline structural result. The identity layer (`identity-registry.js`) is explicitly forbidden from knowing about Hearth People, and the promotion path (`person-lifecycle.js`) is the only road between them. One transitional debt is documented in the source itself: `person.contactId` mirrors the Apple Contacts link because much of `js/app.js` reads it, written in exactly two places (`attach`/`detach`).

---

## 3. Target architecture

The smallest evolution. Everything below the line already exists; only the right-hand column is new.

```text
   canonical Hearth state  (EXISTS — unchanged)
   life-context · commitments · occurrences · interactions · identities
                          │
                          ▼
   ┌──────────────────────────────────────────────────────┐
   │  NOTICING          (NEW, deterministic, read-only)   │
   │  reads canonical state on a schedule and on change;  │
   │  emits Opportunity candidates with provenance.       │
   │  Never writes. Never notifies. Purely a projection.  │
   └──────────────────────────┬───────────────────────────┘
                              ▼
   ┌──────────────────────────────────────────────────────┐
   │  ATTENTION         (NEW, deterministic policy)       │
   │  relevance · timing · confidence · interruption cost │
   │  · how much Hearth has asked lately                  │
   │  →  DISCARD | BACKGROUND | TENDING | IN_APP | NOTIFY │
   └──────────────────────────┬───────────────────────────┘
                              ▼
   existing surfaces: Tending · Gathering · notification queue
                              │
   ┌──────────────────────────┴───────────────────────────┐
   │  new READ tools so conversation can reach the same   │
   │  candidates: "what am I forgetting?" answered from   │
   │  the same projection the surfaces render             │
   └──────────────────────────────────────────────────────┘
```

Three properties this shape must hold:

- **Noticing writes nothing.** An opportunity is a derived view over canonical state, recomputable from scratch. It is not a sixth store to keep in sync.
- **The model does not decide to interrupt.** Attention is deterministic policy. The model may *phrase* an opportunity; it may not *promote* one. This is the same division that already governs tool policy.
- **Notification is one branch of five, and the rarest.** Building `detected condition → notification` is specifically forbidden by `life-model.md` §14.

---

## 4. AI harness score

| Area | Score | Evidence |
|---|---:|---|
| Conversation orchestration | 9/10 | `intelligence-runtime.js` — bounded loop, revision stamping, stale-retry-once, token isolation, grounding warnings. Verified by `tests/intelligence-runtime.mjs`. −1: no streaming, so a long turn is silent. |
| Canonical Hearth integration | 9/10 | All writes route through `hearth-commands.js` into the same stores the UI uses. No parallel AI state anywhere. −1: the `person.contactId` mirror is acknowledged transitional debt. |
| Person resolution | 9/10 | `entity-resolver.js` evidence ladder; ties never broken downward; never creates or merges. Identity vs. relationship split enforced structurally. −1: cross-provider identity merging is unimplemented (only Contacts exists today). |
| Context retrieval | 7/10 | Small baseline + model-requested retrieval, exactly as the brief prescribes. `get_person_context`, `search_hearth_context`, `get_recent_interactions`, `get_open_commitments`. −3: retrieval is per-person and per-kind. Nothing composes across domains, so "what am I forgetting?" has no answer path. |
| Tool architecture | 9/10 | 37 typed tools, strict JSON-schema validation, `additionalProperties: false` enforced at registration. Tools speak life-domain concepts. −1: no tool returns actual calendar events (a recorded decision, see §1). |
| Agency | 9/10 | Four policy tiers enforced by the kernel; screen-scoping by action consequence; EventKit device gate keeps calendar writes unofferable until verified. −1: no explicit `INFER`/`PREPARE` tier — prepare is folded into `local_reversible`. |
| Persistence / memory | 8/10 | Five note kinds, `stated` vs `uncertain` confidence, supersession rather than deletion, `mutationId` grouping so one sentence is undoable as one. Verified by `tests/life-context.mjs`. −2: no decay or consolidation policy; notes accumulate indefinitely. |
| Proactive intelligence | 1/10 | Does not exist. Zero occurrences of `opportunity` in `js/`. The 1 is for the canonical state being rich enough to build on. |
| Attention logic | 2/10 | `buildGentleNotificationQueue` has a weekly cap, pacing, and refuses to invent reasons — real restraint, no judgment. No relevance, timing, confidence, or interruption-cost model. |
| Observability | 6/10 | `turn-trace.js` wired but in-memory and capped at 25. `HearthAgentInspector` is genuinely good — `moment(mutationId)` answers "what did that sentence do" across every store. −4: `dev-trace-store.js` has no caller, so nothing survives a reload. |
| Testing / evaluation | 8/10 | 482 passing tests. `tests/intelligence-evals.mjs` runs 27 behavioural evals against a scripted model — ambiguity blocking, correction, classification, grounding-after-failure. `tests/live-intelligence-evals.mjs` is ready for a real credential. −2: no eval covers proactive or attention behaviour, because neither exists. |

---

## 5. The four Hearth tests

Traced against the current implementation.

### A — "What's on my calendar tomorrow?"

| Stage | | Detail |
|---|---|---|
| UNDERSTAND | ✓ | Today's date is injected every turn by `buildInput`, so "tomorrow" is resolvable. |
| RESOLVE | — | No person involved. |
| RETRIEVE | ✗ | **No tool returns calendar events.** `check_calendar_availability` returns free windows only — "never what the user has on, and never event titles". `get_occurrence` reads one *Hearth* plan by id. `list_calendar_attention` returns only plans whose link is broken. |
| REASON | △ | Can reason about Hearth's own plans and about free windows. |
| ACT / REMEMBER / SURFACE | — | Not applicable. |

**Where it stops:** at retrieval, by design. This is the 2026-08-01 decision, not a defect. Hearth answers about *its own plans*, not about the user's calendar. Reversing it is an owner decision with a real privacy cost attached.

### B — "Help me plan dinner with Jamie this Saturday."

| Stage | | Detail |
|---|---|---|
| UNDERSTAND | ✓ | Date resolution from the situation block. |
| RESOLVE | ✓ | `resolve_person`; ambiguity returns a question, verified by Eval 3. |
| RETRIEVE | ✓ | `get_person_context` + `check_calendar_availability`. |
| REASON | ✓ | Free windows plus existing plans. |
| ACT | △ | `propose_occurrence` is `local_reversible` but **screen-scoped**: available on `hearth_home`, `calendar`, `person_profile`, `show_up`, `gathering_flow`. From My Folks or Tales it returns `unavailable_in_current_context`. `commit_occurrence` needs confirmation **and** `hearth_calendar_device_verified_v1`, which is unset — so calendar-write tools are not offered at all in this build. |
| REMEMBER | ✓ | Occurrence store, with a calendar link record. |
| SURFACE | ✗ | Nothing later notices the plan is un-actioned. |

**Where it stops:** the plan lands correctly in Hearth from the right screens; it cannot reach Apple Calendar until a real device verifies EventKit. Eval 12 verifies that moving a plan changes the plan that already exists rather than creating a second one.

### C — "I talked to Dad today. He's doing much better."

| Stage | | Detail |
|---|---|---|
| UNDERSTAND | ✓ | Instructions distinguish interaction from context from commitment. |
| RESOLVE | ✓ | `entity-resolver.js` has a relationship-word rung matched against what *the user* recorded — never inferred from a category. |
| RETRIEVE | ✓ | `get_person_context`. |
| REASON | ✓ | |
| ACT | ✓ | `record_interaction` + `remember_life_context`. Both are `AMBIENT_ACTIONS`: they work on **any** screen, correctly, because remembering changes nothing in front of the user and writes nothing off-device. |
| REMEMBER | ✓ | One `mutationId` groups both writes so the moment is undoable as one. "Doing much better" is classified `observation`, which ages out of retrieval after 21 days rather than being read back as current forever. |
| SURFACE | ✗ | |

**This is the strongest path in the product, and it is genuinely good.** Eval 4 asserts one sentence becomes correctly typed records "and nothing more". Six of seven stages work.

### D — "Josh is moving to Seattle next month."

| Stage | | Detail |
|---|---|---|
| UNDERSTAND | ✓ | Classified `life_event`. |
| RESOLVE | ✓ | If Josh is held, `resolve_person`. If not, `search_identities` → `promote_identity_to_person`, or `add_hearth_person` if unrecognisable. Promotion requires a stated reason; the instructions explicitly forbid promoting someone mentioned in passing. |
| RETRIEVE | ✓ | |
| REASON | ✓ | |
| ACT | ✓ | `remember_life_context` with `kind: life_event`, provenance, confidence. |
| REMEMBER | ✓ | Durable, correctable, exportable, visible on Josh's page. |
| SURFACE | ✗ | **Nothing reads it again.** No process scans `life_event` notes for approaching dates. No opportunity is formed. No relevance is weighed. The note sits until the user asks about Josh. |

**Where it stopped:** exactly at the boundary the brief cares most about. Hearth recorded the fact perfectly and never once acted on it.

**Closed 2026-08-24.** SURFACE is now ✓ for D and for any dated explicit fact: the note is noticed when its date comes within three weeks, becomes one candidate carrying its evidence, and reaches Tending. It stays silent before that, disappears when the date passes or the fact is corrected, and cannot become a notification.

**The pattern across all four:** stages 1–6 are built and tested. Stage 7 does not exist for any input.

---

## 6. Canonical data audit

| Concept | Where it lives | Assessment |
|---|---|---|
| People | `PEOPLE` → `fireside_people`; lifecycle in `person-lifecycle.js` | 🟢 canonical, single |
| Identity | `identity-registry.js` + `apple-contacts-provider.js` | 🟢 provider-agnostic, correctly separated from relationship |
| Interactions | `occurrence.js` › `interactions()` → `hearth_occurrences_v1` | 🟢 canonical |
| Memory | `HearthMemories` → canonical store, `js/app.js` | 🟢 canonical |
| Life context | `life-context.js` → `hearth_life_context_v1` | 🟢 canonical, provenance + supersession |
| Commitments | `commitment.js` → `fireside_commitments` | 🟢 canonical |
| Plans | `occurrence.js` → `hearth_occurrences_v1`, mirrored to `fireside_plans` | 🟡 dual-write, deliberate and bridged by `plan-bridge.js` |
| Calendar state | `calendar-link.js` + `sync-coordinator.js` | 🟢 one shared layer, not an export |
| AI context | **none — by design** | 🟢 the important result |
| Opportunities | **nowhere** | 🔴 does not exist |
| Notifications | `hearth_gentle_notification_queue_v1`, `js/app.js` | 🟡 exists, no judgment layer |

**Duplicated universes: none.** `tests/storage-inventory.mjs` enforces this structurally — every storage key in the source must be declared, every declared key must be written somewhere or explicitly marked dead, and dead keys are verified genuinely dead. That test is unusual and worth keeping.

The one legitimate 🟡 is the occurrence/plan dual-write, which is documented, bridged in exactly one place, and covered by tests.

---

## 7. Markdown audit

**This phase was largely already done.** A prior pass (commits `3be5c63`, `cf22ab3`, `63ab4c7`) established register discipline: every planning document carries a status banner, `docs/STATUS.md` holds the authority order, and `docs/ROUTING.md` routes work. The brief's warning — that Markdown may describe an older relationship-reminder product — is mostly **not** true of this repository. `docs/VISION.md` already opens with "Hearth is a **persistent personal life intelligence**… not a relationship reminder app."

Only genuinely stale items:

| File | Status | Problem | Action |
|---|---|---|---|
| `architecture/life-model.md` §15 | PARTIALLY CURRENT | Lists "Durable observability" as unimplemented; `dev-trace-store.js` now exists | **UPDATE** |
| `VISION.md` | PARTIALLY CURRENT | "No language model has ever driven any of it" — the adapter and live-eval suite now exist, though no credential has been configured | **UPDATE** to distinguish *built* from *never run against a live model* |
| `features/ai-intelligence.md` | OUTDATED | AI as discrete extraction tasks; already banner-flagged "partly superseded" | **MERGE** into `AI.md`, keep banner |
| `architecture/overview.md` (1194 ln), `data-model.md` (1505 ln) | HISTORICAL | Future-native SwiftUI planning; correctly banner-flagged | **KEEP** as-is |
| `experience/*` (~6300 ln) | HISTORICAL | Future-native; correctly banner-flagged | **KEEP** |

**Recommended structure going forward: no new top-level documents.** The existing hierarchy already covers seven of the brief's eight required topics. Only one is genuinely unhomed:

- Vision → `docs/VISION.md` ✓
- Life Model → `docs/architecture/life-model.md` ✓
- Intelligence → `docs/architecture/life-model.md` Parts II–III ✓
- Agency → `life-model.md` §13 + `AI.md` ✓
- **Attention → nowhere.** §14 is three paragraphs marked FUTURE. This is the document to write *when the layer is designed* — not before, per §15's own warning against documenting empty architecture.
- Integrations → `docs/features/integrations.md` + `surface-contract.md` ✓
- Implementation status → `docs/FEATURE-MAP.md` + `docs/STATUS.md` ✓
- Roadmap → `docs/STATUS.md` + this audit ✓

---

## 8. What must change

### KEEP — do not touch

`agent-kernel.js`, `intelligence-runtime.js`, `entity-resolver.js`, `identity-registry.js`, `person-lifecycle.js`, `life-context.js`, `commitment.js`, `occurrence.js`, `hearth-commands.js`, the four-tier policy model, screen-scoping, the EventKit gate, `tests/storage-inventory.mjs`.

This is the substrate the brief hoped to find. It is better than the brief assumes.

### CONNECT — built, disconnected

1. **`dev-trace-store.js` → the bridge and `index.html`.** Fully built, fully tested, zero callers. This is the single highest value-per-risk change in the repository.

### MODIFY

2. **`life-model.md` §15 and `VISION.md`** — correct the two stale claims.
3. **Cross-domain retrieval** — a composing read so "what am I forgetting?" has an answer path.

### BUILD — genuinely missing

4. **Noticing / opportunity projection** — deterministic, read-only, derived.
5. **Attention policy** — relevance, timing, confidence, interruption cost → one of five outcomes.
6. **Tending as an attention surface** — data layer first, no UI redesign.

### RETIRE

Nothing. No legacy concept in this repository actively conflicts with the agentic-Siri direction. The relationship-reminder framing survives only in banner-flagged historical documents, where it belongs.

---

## 9. Implementation plan

**Phase 1 — Durable observability (low risk, no product decision needed).**
Wire `dev-trace-store.js` to the bridge and the page. Goal: a turn survives a reload, so "Hearth behaved incorrectly yesterday" is answerable. Reuses the store as written; `recordTurn` already takes exactly the `{turnId, sessionId, turn, actions, status}` shape `runtime.send()` returns. Files: `js/integrations/hearth-agent-bridge.js`, `index.html`, `js/agent/dev-trace-store.js` (if a policy accessor is needed). New components: none. Tests: extend `tests/dev-trace-store.mjs`, add bridge coverage. Risk: very low — disabled by default, bounded, and the store already refuses tokens and free text. Done when a turn is inspectable after reload and disabled-by-default is proven by test.

**Phase 2 — Documentation truth-up (no risk).** Correct `life-model.md` §15 and `VISION.md`. Done when no approved document makes a claim the code contradicts.

**Phase 3 — Cross-domain retrieval (medium risk).** One composing read over commitments, occurrences, and life context. Enables "what am I forgetting?". Risk: must not become a ranking of people — `docs/PRODUCT.md` forbids that, and the line between "what is time-sensitive" and "who deserves attention" must be drawn explicitly in code. **Needs an owner decision on where that line sits.**

**Phase 4 — Noticing (medium risk).** Deterministic opportunity projection. Writes nothing.

**Phase 5 — Attention (highest product risk).** The five-outcome policy. Notification stays the rarest branch. **Needs an owner decision** — `life-model.md` §14 marks proactivity FUTURE and `FEATURE-MAP.md` carries four `blocked` rows gated on whether learned per-person state differs meaningfully from the relationship scores Hearth forbids.

> **A distinction worth putting to the owner:** those blocked rows concern *learned* per-person state — inferred frequency, adaptive timing. Noticing that a date the user **stated** is approaching ("Josh is moving next month") is categorically different: it is reading back a fact the user gave Hearth, not inferring a pattern about a relationship. If the owner accepts that distinction, Phases 4–5 can proceed on stated facts alone without touching the forbidden territory.

---

## 10. Recommended first vertical slice

**Wire durable observability (Phase 1), then put the Phase 4–5 distinction to the owner.**

The brief's preferred slice — conversation → resolution → retrieval → controlled persistence → canonical state — is the one thing that is **already built and tested end-to-end**. Rebuilding it would violate the brief's own rule against recreating working architecture under new terminology.

The next honest slice is the one that makes every subsequent slice verifiable. Everything in Phases 3–5 is a judgment system, and judgment systems cannot be developed against a 25-entry in-memory buffer that dies with the tab. The brief's own OBSERVABILITY section asks to inspect a run for resolved entities, context retrieved, tools requested, agency decision, persistence mutations, latency, and token usage — `dev-trace-store.js` already records every one of those fields and is reachable by nothing.

It is also the correct slice by risk: it is development-only, disabled by default, bounded by count and age, structurally forbidden from storing tokens or free text, and it changes no user-facing behaviour.
