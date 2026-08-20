# First Conversational Intelligence — Integration Record

**Date:** 2026-08-17
**Scope:** Integrating a production language model into Hearth's deterministic substrate, as a shared runtime rather than a chat feature.
**Verification:** 303 node tests pass (`node --test tests/*.mjs`, excluding the browser smoke test), up from 244. Browser smoke passes in real Chrome. **No language model has driven any of it** — see §9.

**Gate: READY FOR REALTIME WITH LIMITATIONS.** Constraints in §11.

---

## 1. The finding in one paragraph

The loop is built and it is the right loop: one runtime, one kernel, one command layer, with text as a transport rather than an architecture. Two properties that were doctrine are now structural — the model never receives a confirmation token, and no application state anywhere comes from the assistant's sentences. Building the fifteen evaluations found two real defects that inspection had not: a model could see a plan and had no id with which to change it, and a refused storage write was recording as a successful action. Both are fixed. What is **not** established is anything about model judgment, because no credential exists in this repository and none was invented. The runtime is ready; the model is unproven.

---

## 2. Architecture — how a turn flows

```
user types
   ↓
HearthIntelligence.send()            gates: endpoint configured? consent current?
   ↓
intelligence-runtime.send()          captures the context revision for this turn
   ↓  builds minimum sufficient context: instruction · tool descriptors ·
   │  bounded transcript · situation block (today, screen, who was just discussed,
   │  anything awaiting approval).  NOT the Life Model.
   ↓
openai-responses.respond()           → POST /v1/responses  (store: false)
   ↓
model returns text and/or function_call items
   ↓  for each call:
   ├─ whitelist check                a withheld tool is refused, not executed
   ├─ kernel: schema · policy · session · revision
   ├─ deterministic command / store
   ├─ authoritative receipt          → action record with the kernel's status
   └─ token stripped                 confirmationToken and rollbackToken never leave
   ↓
result returned to the model (receipt intact, tokens absent)
   ↓  loop, up to 5 round trips and 12 tool calls
   ↓
answer + action records
   ↓
surface renders from the records; a held action is answered by a person
```

Three files, and nothing else knows about any of this:

| File | Owns |
|---|---|
| `js/agent/intelligence-runtime.js` | The loop, the four kinds of state, action records, token custody, budgets, observability |
| `js/agent/hearth-instructions.js` | The system instruction and the tool whitelist — doctrine, in one place |
| `js/integrations/openai-responses.js` | The only file that knows OpenAI exists |

The runtime holds no domain logic. It does not know what a commitment is.

---

## 3. Model and API

**OpenAI Responses API**, `POST /v1/responses`. Model configurable via `hearth_intelligence_model_v1`, defaulting to **`gpt-5.6`**.

> **Corrected 2026-08-17, after this record was written.** `gpt-5.6` is not a model id — the family ships as `-sol`, `-terra` and `-luna`, and a bare family name is a 400 on every request. The default is now `gpt-5.6-terra`. This paragraph is left as it was written because it is the record of what was configured at the time; `docs/AI.md` and `docs/STATUS.md` carry the current answer, and `audits/real-model-calibration.md` §2 carries the finding.

Chosen after reading current documentation rather than from memory. The Assistants API is retired (shutdown 2026-08-26) and Chat Completions carries a different tool shape and no reasoning continuity. Responses declares tools flat — `{type:'function', name, description, parameters, strict}` — returns `function_call` items with a `call_id`, and takes results back as `function_call_output` against that id.

`strict: true` is set only where a Hearth schema already qualifies for it (every property required, `additionalProperties: false`). Hearth's schemas are honestly optional, and rewriting thirty-four of them to satisfy one provider's constraint would be the tail wagging the dog; the kernel re-validates every argument on arrival regardless, so a non-strict call is refused rather than mishandled — it just costs a round trip.

**Conversation state is Hearth's.** No `previous_response_id`, and `store: false`. The runtime deliberately drops tool results between turns so a corrected fact cannot be repeated from a stale transcript, and letting the provider hold the thread would quietly undo that. Retaining a conversation about someone's family on a server because it was the default is not a decision Hearth should make silently.

**The credential is never in the client.** Hearth talks to an https endpoint the deployer runs, which holds the key and forwards. The contract is one POST: take Hearth's body, add `Authorization`, forward, return the JSON. Both the endpoint and the model name are cleared by Reset Hearth and are deliberately absent from backup, so a restore never silently reconnects anyone to an address — the same lesson `hearth_ai_endpoint_v1` already carried.

---

## 4. Tool surface

**20 of 34 registered tools** are conversational.

| Family | Tools |
|---|---|
| Read | `resolve_person` · `get_person_context` · `search_hearth_context` · `get_recent_interactions` · `get_open_commitments` · `get_plan` · `get_occurrence` · `check_calendar_availability` · `get_calendar_authorization_status` · `list_calendar_attention` |
| Keep | `remember_life_context` · `record_interaction` · `create_commitment` · `update_person_alias` |
| Correct | `correct_life_context` · `complete_commitment` · `cancel_commitment` · `forget_moment` |
| Plan (Hearth-side only) | `propose_occurrence` · `propose_occurrence_change` |
| Calendar writes | **withheld** — `commit_occurrence` · `update_calendar_event` · `cancel_occurrence` · `unlink_calendar_event` · `resolve_calendar_conflict` |

Nine withheld with a reason each, recorded in `hearth-instructions.js`: `navigate_to_existing_screen` and `open_memory_draft` move the user's screen mid-sentence; `update_plan_draft` and `create_tending_intention` duplicate canonical paths; `enrich_completed_memory` needs a specific memory in view; `get_current_screen_context` and `get_relevant_hearth_context` are the wrong altitude; `find_person` invites a name-substring guess where `resolve_person` returns a question; `draft_outreach_message` is out of this phase's scope.

The whitelist is enforced twice — in what is described to the model, and again at execution. The second is not redundant: "the model only knows the tools we described" is an assumption, and a model naming a withheld tool gets a refusal.

Descriptions were rewritten for a model rather than a developer. `get_occurrence` now says *"use this before changing a plan, so a change reaches the plan that already exists rather than creating a second one."*

---

## 5. Context strategy

**Sent every turn:** the instruction, the tool descriptors, the transcript (bounded to 12 exchanges), and a situation block — today's date, the current screen, who was just discussed, and anything awaiting approval. Measured at under 1.2 KB before tools.

**Retrieved on demand:** everything about the user's life.

Today's date is the one thing deliberately pushed rather than retrieved: it cannot be looked up, and "tomorrow" and "Saturday" are unanswerable without it. A model guessing there writes wrong due dates.

**Tool results do not cross turns.** Within a turn the model sees what it retrieved; afterwards, earlier turns collapse to their text and anything that mattered is retrieved again from the store that owns it. Carrying retrieved life context forward in a transcript is how a model ends up confidently repeating a fact the user corrected ten minutes ago.

---

## 6. Persistence strategy

Nothing becomes Life Model state without a typed tool call, and every such call resolves people through the existing ladder — so an ambiguous name blocks the write even if the model skipped resolution, because the coordinator resolves again (Eval 3b).

The instruction draws the line the model is asked to hold: durable life information is kept; the user's own passing moods, filler, jokes, acknowledgments and the transcript are not. `remember_life_context` takes one call per conversational moment rather than one per sentence, which is also what makes whole-moment undo possible.

Eval 15 grades the negative case: "Man, I'm tired today" produces one round trip, zero tool calls, zero records. Eval 15b grades the adjacent one: "Jamie seemed stressed today" is an `observation` about Jamie, and does **not** become a reminder.

---

## 7. Receipt and confirmation strategy

**The model never receives a confirmation token.** The kernel issues one when an action needs approval; the runtime strips it into its own action record. The model is told an action is waiting and given an id it can talk about. It cannot replay a token, forge one, or self-approve — verified by searching the entire payload sent to the model for the field name, and by attempting five forged tokens.

**Application state comes from action records, never from prose.** Each record carries the status the kernel decided: `executed` · `pending_confirmation` · `failed` · `refused` · `confirmed` · `rejected`. The surface renders from those. Nothing parses a sentence.

Two layers are kept distinct — a defect this phase found. A tool call can succeed while the operation inside it fails: a refused storage write, an alias that would have been ambiguous. That was recording as `executed`. It now records as `failed` with the reason, which is the case where "saved" gets said about nothing.

For development there is `groundingWarnings`: a labelled heuristic flagging an answer that reads like a completion when an action actually failed. It is evidence for an eval and never an input to state.

**Confirmation in this phase** is the existing mechanism, answered on screen. The pending-action record already holds what a later voice-compatible authorization will need; building that is not this phase's job.

---

## 8. Session strategy

| Survives | Lost |
|---|---|
| Another turn: transcript (12 exchanges, oldest out), who the last turn was about, pending actions, action records | — |
| Closing the sheet | — |
| Start over, or app restart | Everything transient, including any pending action |

A pending action does not outlive its conversation: an approval the user never gave is not owed later. Canonical knowledge survives because it was written to a store — the only thing that survives by design.

Pronouns resolve against **who the previous turn was actually about**, read from the tool calls the runtime made rather than from the model's prose. The scope is one turn on purpose: that is linguistically what a pronoun reaches, and a wider window would have "him" mean somebody from four exchanges ago. Two people in the last turn leaves "him" ambiguous, and asking is then correct.

---

## 9. Evaluation results

**Mode: `scripted-model`.** A scripted provider emits the tool sequences a competent model would, over the real Responses wire format. That grades the runtime, the adapter, the whitelist, the kernel and the stores. It does **not** grade model judgment.

Every assertion is about the Life Model and the action records, never the wording — which is what makes the same file grade a real model unchanged, via `HEARTH_EVAL_ENDPOINT`.

| # | Eval | Result | What was actually asserted |
|---|---|---|---|
| 1 | Known context | pass | Ambiguous "Jamie" stops to ask; no write to either Jamie; no third Jamie created |
| 1b | Unambiguous retrieval | pass | Resolves, retrieves, answers Wednesday; the question wrote nothing |
| 2 | Unknown context | pass | Retrieval genuinely ran and came back empty before "I don't have that"; nothing invented |
| 3 | Ambiguous person | pass | Both candidates returned; zero writes; zero people created |
| 3b | Ambiguous write refused | pass | A model skipping resolution still cannot land the write; recorded `failed` with `unresolved_person` |
| 4 | Conversational capture | pass | Interaction (in person, no fabricated plan) + life event + observation + promise with `dueAt` and `owedTo`; one shared `mutationId`; no overcapture |
| 5 | Context recall | pass | Person context composes interaction, job, observation, promise; bounded to 8 |
| 6 | Interaction recall | pass | Answered from `get_recent_interactions`, with a known channel |
| 6b | Channel honesty | pass | "Talked to" does not satisfy a question about seeing |
| 7 | Correction | pass | One current job claim; Monday superseded with links both ways; observation, interaction and promise all untouched |
| 8 | Selective cancellation | pass | Promise released as `let_go`, kept in history; interaction and both notes survive |
| 9 | Whole-moment undo | pass | All four records withdrawn; a preference from an earlier moment survives |
| 10 | Commitment semantics | pass | `promise`, owed to Dad, `dueAt` from "tomorrow", conversation provenance |
| 10b | Commitment kinds | pass | intention · reminder · promise stay three things; only the promise is owed to anyone |
| 11 | Uncertain context | pass | Stored `uncertain`, and retrieval carries the uncertainty forward |
| 12 | Plan modification | pass | One occurrence, one plan, same id, moved to Sunday, Tending followed; `propose_occurrence` never called |
| 12b | Calendar write gate | pass | The five write tools absent; naming one is refused |
| 13 | Tool failure honesty | pass | Storage refused; nothing stored; the model's "Done — I saved that" raised a grounding warning |
| 13b | Provider unavailable | pass | `model_unavailable` with a true explanation; nothing written |
| 14 | Pronoun continuity | pass | "him" resolved to Jamie from conversational focus; interaction found |
| 15 | Non-persistence | pass | One round trip, zero tools, zero records |
| 15b | Observation without a task | pass | An `observation`, and no commitment |

**Measured per eval** (from the printed report): tools used, expected tools missing, forbidden tools used, round trips, input tokens, grounding warnings, failed actions, wall time. Zero missing and zero forbidden across all rows; one grounding warning, in Eval 13, where it was the point.

**Not measured, and not measurable here:** factual correctness of free prose, conversational naturalness, latency against a real provider, and every dimension of model judgment. Latency figures in the report are Hearth's own overhead against a local scripted provider — 1–14 ms per eval — and say nothing about a real turn.

---

## 10. Tests and defects found

| | Before | After |
|---|---|---|
| Node tests | 244 | **303** |
| `tests/intelligence-runtime.mjs` | — | **36** (new) |
| `tests/intelligence-evals.mjs` | — | **23** (new) |
| Failures | 0 | **0** |

No test was removed or weakened. Two assertions were corrected where the code became more honest than the test.

**Defects found by building this phase, all by tests rather than inspection:**

1. **`compactPlan` exposed no `occurrenceId`.** A model could see a plan through `get_person_context` and had no canonical id with which to change it — reaching for the plan id instead is how a second dinner appears. Found by writing Eval 12.
2. **A refused write recorded as `executed`.** The kernel reported a successful call; the receipt inside reported a failed operation. Found by writing Eval 13.
3. **Nothing owned the context revision.** Every tool call was refused as `stale_context` because no layer supplied the number, and the model must not be the one to. The runtime now stamps a turn with the revision it started on and retries once when a call comes back stale — which keeps the check meaningful rather than making it a formality.

**Adversarial coverage:** forged confirmation tokens (five shapes), a `confirmationToken` smuggled into tool arguments, a tool that does not exist, a withheld tool named exactly, arguments outside the schema, a runaway tool loop, a 13-call batch, four provider failure modes, and a provider dying mid-turn after a write landed. All fail deterministically, and the last one keeps its receipt so the user can be told the truth.

---

## 11. Device verification

**Not performed. No iOS device or simulator was available in this environment.**

The EventKit checks Phase 20 lists — event creation, durable identifiers, plan linkage, external reschedule, external deletion, Hearth reschedule, permission revoke, permission restore, timezone behaviour, reconciliation, duplicate prevention — are verified against a fake adapter only, as they were before this phase.

Consequently the five calendar-write tools are **gated off** behind `hearth_calendar_device_verified_v1`, which is not set. Calendar reads remain available. Hearth-side planning remains available and writes nothing outward. Nothing in this repository may be read as device verification.

---

## 12. Readiness scores

Judgment dimensions are scored against the substrate's *support* for them, with the model's own performance marked unverified. Inflating them because the plumbing is good would be the exact dishonesty this document exists to avoid.

| Area | Score | Basis |
|---|---|---|
| Grounding in the Life Model | 9 | Retrieval is the only path to knowledge; nothing is prompted in |
| Retrieval judgment (support) | 8 | Tools and instruction are right; whether a model retrieves at the right moment is unverified |
| Entity handling | 9 | Resolution required, ambiguity blocks the write twice over, no person created |
| Conversational capture (support) | 8 | Five typed kinds, one call per moment, provenance throughout |
| Persistence judgment | 6 | The negative cases are gradeable and graded; the actual judgment is the model's and unverified |
| Interaction handling | 9 | Deterministic, unplanned-capable, honest about unknown channel |
| Commitment handling | 9 | Four kinds, owed party, due time, full lifecycle |
| Correction handling | 9 | Supersession with links both ways; one claim at a time |
| Planning reasoning | 7 | Canonical, no duplicates; calendar half gated off |
| Tool selection (support) | 8 | 20 tools, life-domain descriptions with when-not-to-use; three ways to change a plan remain |
| Tool safety | 9 | Whitelist enforced twice, kernel tiers intact, budgets bounded |
| Receipt grounding | 9 | Records not prose; call-vs-operation distinguished; warnings surfaced |
| Uncertainty handling | 8 | Two-valued confidence stored and carried through retrieval |
| Session continuity | 8 | Bounded transcript, one-turn pronoun scope, explicit lifecycle |
| Naturalness | — | Not machine-gradable and not verified. Requires a live provider and a human read |
| Latency | 5 | Instrumented per model call and per tool; no real-provider baseline exists |
| Observability | 8 | Turn traces separate model, tool, substrate and grounding; still in-memory only |
| Evaluation coverage | 8 | 15 required cases plus 8 extensions, provider-agnostic assertions; judgment unexercised |
| Provider boundary | 9 | One file; realtime can reuse every tool unchanged |
| Credential handling | 8 | Never in the client; reset-clearing and backup-excluded. The proxy itself is the deployer's to secure |

# Hearth Conversational Intelligence Readiness: 7/10

**What holds it at 7**, none of which is a defect in what was built. No model has driven it, so every judgment dimension is support rather than performance. Calendar writes are gated on verification that needs hardware. Latency has no real baseline. Observability still dies with the tab. And naturalness — the thing that decides whether Hearth feels like an intelligence or like ChatGPT with contacts — cannot be scored without a live provider and a person reading the output.

Those are the right five things to be blocked on. Every one of them is opened by supplying a credential; none needs more architecture.

---

## 13. Gate

# READY FOR REALTIME WITH LIMITATIONS

Realtime speech may now be added as a second transport into this runtime. The loop, the tool surface, the token custody, the receipt discipline and the session model are all transport-independent by construction, and the realtime coordinator already exists and already reads the same instruction file.

**Before or alongside realtime, these must hold:**

1. **Drive this runtime with a real model first.** Supply an endpoint and run `HEARTH_EVAL_ENDPOINT=… node --test tests/intelligence-evals.mjs`. Speech multiplies every judgment failure by making it unreviewable — the user hears an answer instead of reading it. Evals 4, 13 and 15 are the ones to watch: overcapture, false success, and turning a mood into a task.
2. **Screenless authorization stays unsolved, so voice must stay on-screen.** The pending-action record holds what a solution will need. Until one exists, a realtime session must not offer any `confirmation_required` tool when nothing can render the question — today's allowlist happens to enforce that, and it must not be widened as a convenience.
3. **Calendar writes remain off** in both transports until EventKit is device-verified.
4. **Proactivity, autonomous between-turn action, and external communication stay unbuilt.** Voice makes an agent that speaks first feel natural to build. It is not in scope and its absence is a decision.
5. **Do not let the realtime path acquire its own instruction, its own whitelist, or its own idea of a receipt.** All three live in shared files precisely so the two transports cannot disagree about what a promise is.

**One thing to fix early rather than late:** observability is in-memory and dies with the tab. That is correct for privacy and already insufficient for "the model said something wrong yesterday" — and with voice, "yesterday" becomes the only record there is.
