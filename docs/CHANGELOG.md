# Hearth Documentation Changelog

## First conversational intelligence integrated — 2026-08-17

- added the shared intelligence runtime (`js/agent/intelligence-runtime.js`), the doctrine and
  tool-whitelist file (`js/agent/hearth-instructions.js`), and the OpenAI adapter
  (`js/integrations/openai-responses.js`) — one loop for text now and speech later
- recorded the API choice in `AI.md`: the Responses API with `store: false` and Hearth carrying
  its own thread, and why the credential lives on a deployer-run endpoint rather than a client
- documented the four kinds of state the runtime keeps apart, and the two properties that make
  "spoken assent is not approval" structural: the model never receives a confirmation token,
  and prose is never evidence
- named the disabled set — proactivity, autonomous action, external communication, screenless
  authorization, realtime voice, calendar writes pending device verification — in `AI.md`,
  `STATUS.md` and `hearth-instructions.js`, each with its reason
- added `audits/first-intelligence-integration.md`: architecture, eval results, readiness score,
  and the realtime gate
- stated plainly in `STATUS.md` and `AI.md` that no language model has driven any of it here
- product code changed: three new modules, a development conversation surface, and one
  correction to `compactPlan`, which exposed no canonical id and so left a model able to see a
  plan and unable to change it

## Life intelligence substrate completed — 2026-08-16

- closed the P0 in `architecture/life-model.md` §3: one canonical record for a planned life activity, with `js/domain/plan-bridge.js` joining `PLANS` to `hearth_occurrences_v1` and adopting calendar events the old export path created
- documented the plan / occurrence / calendar-link ownership split, interaction semantics, commitment semantics, life-context kinds, and alias behavior as CURRENT
- recorded what `person.lastTended` means after the change: an outreach clock, never interaction history
- added `audits/substrate-completion.md`: what was built, what was deliberately not, the re-scored readiness, and the AI integration gate
- recorded the substrate decisions in `DECISIONS.md` and the state change in `STATUS.md`
- narrowed correction-by-description to the single best match after a scenario showed it retiring the context beside its target
- product code changed: five new domain modules, eight new tools, and the calendar export path routed through the command layer

## Hearth defined as a life intelligence — 2026-08-16

- added `VISION.md`: what Hearth is and what it is becoming, approved alongside `PRODUCT.md`
- added `architecture/life-model.md`: the Life Model, six layers, context on demand, the deterministic tool boundary, agency tiers, provenance, temporal state — approved direction for both tracks
- added `audits/vision-migration-audit.md`: documents inspected, superseded assumptions, preserve list, and eighteen questions for the harness audit
- recorded the decision in `DECISIONS.md` and updated the authority order in `STATUS.md` and the routes in `ROUTING.md`
- reframed the July prohibition on "one generic AI assistant / chatbot" in `architecture/overview.md` §34 and `features/ai-intelligence.md`: an unbounded endpoint is still forbidden, a conversational surface over typed policy-gated tools is the intended design
- scoped `product/vision.md` §11 and §13, `product/decisions.md` PD-002 and PD-023, `product/core-loop.md`, `principles.md` §16, and `features/notifications.md` against the new doctrine
- named in `architecture/data-model.md` the four Life Model concepts it does not model: commitment, fact/preference, interaction, goal
- no product code changed

## Interface arranged around the loop — 2026-07-27

- added `FEATURE-MAP.md`: the missing map from built code to loop stage, replacing the stale traceability matrix
- added `features/capture.md`: Notice shipped without a feature document
- recorded the information-architecture decision in `DECISIONS.md` and reflected it in `DEMO_BASELINE.md`
- rewrote `product/v1-scope.md` §2 against the five stages
- corrected four stale points in `product/core-loop.md`: swipe-right semantics, the unbuilt Learn section, the "seven-stage" reference, and duplicated section numbers
- settled tab composition, the central action, and the Gathering's completion route in `architecture/navigation.md`
- resolved the three "source of truth" conflicts by scope in `STATUS.md`, and routed to the feature map in `ROUTING.md`
- closed the elapsed-time known gap in `COPY.md` — it had already been fixed in code

## 2.0 corrected candidate — 2026-07-17

- added canonical operating rules
- added document status index
- added task-to-document routing table
- added missing feature specifications
- added feature-spec template
- added prototype traceability matrix
- changed ADR-0001 from Accepted to Proposed
- expanded agent execution tools
- clarified fallback when Task delegation is unavailable
- separated V1 data-model entities from future concepts
- clarified architecture structures as proposals
- regenerated manifest

## 1.0 foundation — 2026-07-17

- initial product, experience, architecture, engineering, feature, audit, agent, and CLAUDE documentation package
