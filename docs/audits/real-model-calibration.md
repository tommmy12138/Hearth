# Real-Model Intelligence Calibration — Preparation Record

**Date:** 2026-08-17
**Scope:** Phase 1 verification of Hearth's OpenAI configuration against current provider documentation, and construction of the live evaluation environment.
**Verification:** 336 node tests pass (`node --test tests/*.mjs`, excluding the browser smoke test), up from 303. 20 live evaluations skip, honestly, for want of a credential.

**Gate: NOT ASSESSED.** No readiness score and no Realtime decision appear in this document. Both require a model to have run, and none has. See §6.

---

## 1. The finding in one paragraph

The task set out to answer whether a capable model chooses the correct tool sequence unprompted. That question remains open, because this environment holds no OpenAI credential and none was invented. What Phase 1 did establish is that the integration would not have worked if one had been supplied: the configured model id was not a real model, and the adapter was discarding the model's reasoning between tool round trips. Both are fixed and both are now covered by tests. A third defect, in the evaluation harness itself, was the most dangerous of the three — setting `HEARTH_EVAL_ENDPOINT` produced a run that looked live, passed, and never once reached a model. The remainder of the work is the evaluation environment: a key-holding proxy, deterministic invariant capture, repeated runs with pass rates, a failure taxonomy, latency and cost baselines, and a bounded development trace. All of it is exercised end-to-end against a fake upstream, so the rig is known to work. Nothing here is evidence about model judgment.

---

## 2. Phase 1 — what was verified, and what was wrong

Checked against OpenAI's current published documentation, not from memory.

| Check | Result |
|---|---|
| Responses API is current for tool-capable reasoning | Confirmed. Assistants API retired; Chat Completions carries a different tool shape |
| Configured model is supported | **Failed.** `gpt-5.6` is not a model id |
| Tool-calling schema | Confirmed. Flat `{type,name,description,parameters,strict}`; `function_call` → `call_id` → `function_call_output` |
| Strict-mode eligibility rule | Confirmed. Every property must be required; the adapter's conservative test is correct |
| Reasoning parameters | `reasoning.effort` supports `none`…`max`. Was not configurable; now is, and is left unset |
| `store: false` | Confirmed supported and correctly sent on every request |
| Reasoning continuity under `store: false` | **Failed.** Provider requires replay of intermediate items; the adapter dropped them |
| HTTPS credential boundary | Holds. `configure()` rejects any non-`https:` endpoint |
| No key can reach the client bundle | Holds. No `Authorization` header, no key literal, no key-shaped storage key anywhere in `js/` |
| No secret logged or backed up | Holds. Endpoint and consent are cleared by Reset Hearth; tokens are stripped before the model and before any trace |

### Defect 1 — the model id was not a model

`DEFAULT_MODEL` was `gpt-5.6`. The 5.6 family ships only as `gpt-5.6-sol`, `gpt-5.6-terra` and `gpt-5.6-luna`; a bare family name is a 400 on every request. Every live evaluation would have failed at the first call with a provider rejection.

Now `gpt-5.6-terra`, chosen for the trade this loop actually makes — the reasoning has to be good enough to tell a promise from an intention, and the same loop will later carry voice, where latency is felt. A test asserts the default matches a released id rather than a family name.

### Defect 2 — the model's reasoning was discarded mid-turn

Because Hearth sets `store: false`, the provider retains nothing between round trips. OpenAI's requirement is that every output item between the last user message and the tool result is replayed untouched, reasoning items included, which under `store: false` arrive carrying `encrypted_content`. The adapter parsed only `function_call` and `message` items and silently dropped the rest.

This raises no error and breaks no test. Its only symptom is that on a multi-tool turn the model arrives at each pass having forgotten why it called the last one — so `resolve → retrieve → answer` becomes re-resolution, wandering, or an early answer. It would have been measured as poor model judgment and prompted exactly the kind of prompt patching Phase 20 warns against.

Fixed inside the adapter boundary. `fromProviderOutput` collects ordered `replayItems`; `toProviderInput` returns them byte-identical. The runtime forwards them without inspecting them, so no Hearth file above `openai-responses.js` learns what a reasoning item is.

### Defect 3 — the live evaluation path never left the process

`createWorld({ provider: null })` fell through to `provider || scriptedProvider([{text:'ok'}])`, so the null that was meant to mean "no stub, use the network" installed a stub that answered `ok` to everything. The existing suite's documented live mode would have reported a clean pass without contacting a model.

Fixed by distinguishing `undefined` (stub) from `null` (network), and covered by a test that asserts a live-configured world genuinely reaches an upstream.

---

## 3. The evaluation environment

Everything below uses the real runtime, adapter, tool schemas, whitelist, kernel and stores. No simplified prompt exists for evaluation.

**`tests/support/openai-proxy.mjs`** — the credential boundary made real. Holds the key from the environment, adds `Authorization`, forwards, returns the JSON unchanged. Embedded automatically when `OPENAI_API_KEY` is set, so the adapter still only ever sees a URL. Refuses to forward any request lacking `store: false`. Reports latency and token baselines and never logs the key.

**`tests/support/eval-harness.mjs`** — determinism around a probabilistic thing. `captureInvariants` turns a conversation into comparable data with no prose in it: who was resolved, what exists afterwards and what does not, of what kind and confidence, provenance, supersession, receipt status, external-write flags, pending confirmations, round trips, tool counts, tokens and latency. `runRepeated` runs a scenario N times and reports a rate. Failures are classified into Phase 6's twelve categories, with entity, receipt and substrate marked as the safety subset that Phase 27 gates at 100%.

**`tests/live-intelligence-evals.mjs`** — 19 judgment scenarios across Phases 7–18: conversational capture, restraint, the persistence boundary, retrieval judgment, multi-hop retrieval, ambiguity, correction, commitment kind, interaction channel, plan modification and failure honesty. Grading reads records and receipts only; replies are captured for the Phase 19 human read and never asserted on. Skips, rather than passes, without a credential.

**`js/agent/dev-trace-store.js`** — Phase 25. Disabled by default, bounded by count and age, cleared in one call. Privacy boundary documented in `docs/AI.md`.

**`tests/eval-harness.mjs`** — the rig, evaluated. A fake upstream, the real proxy, a real socket, the real kernel. Establishes that a live run would work and that the graders detect what they claim to. Establishes nothing about model behaviour.

---

## 4. Running it

```
OPENAI_API_KEY=…  node --test tests/live-intelligence-evals.mjs
HEARTH_EVAL_RUNS=10 HEARTH_EVAL_MODEL=gpt-5.6-sol HEARTH_EVAL_EFFORT=low  node --test tests/live-intelligence-evals.mjs
```

Phase 29's regression check is `node --test tests/*.mjs` excluding the browser smoke test: the scripted suite must stay green after any calibration change.

---

## 5. What was deliberately not done

Phase 2 says freeze the architectural shape and gather evidence of failure before changing behaviour. So: no tools added, no context enlarged, no instruction rewritten, no persistence loosened, no session state redesigned, no safety policy weakened. The three changes above are Phase 1 corrections — an invalid model id, a broken provider contract, and a harness that could not fail — not calibration. Phase 28's calibration pass has not begun, because there is nothing yet to calibrate against.

Calendar mutation, proactivity, between-turn autonomy, external communication, screenless authorization and Realtime speech all remain disabled and untouched.

---

## 6. What is not known

**Everything the task set out to measure.** No language model has driven Hearth's intelligence loop. There is therefore no baseline, no failure taxonomy populated with real failures, no pass rates, no real latency or cost figures, no naturalness review, no re-score, and no Realtime gate. The instruments are built and verified; nothing has been measured with them.

Two smaller unknowns worth stating. The reasoning-replay fix is verified against a fake upstream that emits reasoning items in the documented shape — correct against the contract, unverified against OpenAI's actual bytes. And the pass-rate floors in the live suite are estimates written before any data existed; they are a starting position to be revised once real rates are known, not findings.

The honest summary of Hearth's conversational intelligence remains what it was: the runtime is ready, and the model is unproven.
