# Hearth Documentation Changelog

## Product navigation and information architecture — 2026-09-09 (Phase 11)

Hearth was reorganised around four places, on an owner decision recorded in `DECISIONS.md`
that supersedes the "Not settled" paragraph of the 2026-08-31 entry and closes open decisions
3 and 4 in `ROADMAP-FOUNDATION.md`.

- **Four destinations: Tending · My Folks · Tales · Plan.** The central hearth stays where it
  is, on its own layer over all four, and is not one of them. There is no fifth destination.
- **You is retired as a tab.** Every control it held is a Settings presentation, opened from a
  persistent header button over whichever destination the user is on, returning them to it
  with its scroll, its search and their focus. `go('profile')` and `go('you')` survive as
  compatibility aliases that open it; neither becomes a destination.
- **Plan is a place, not a sheet.** It is the calendar surface Hearth already had, mounted
  into a root instead of a modal — the same session, day, timeline and event editor. It adds
  no second occurrence, plan or calendar projection, and opening it writes nothing.
- **Tending and Plan are deliberately different questions.** Tending is the bounded subset
  that deserves attention now, and Phase 09 remains the only thing that decides it. Plan is
  the complete projection of time and ranks nobody.
- **A switched-off calendar no longer hides a plan.** The surface read only EventKit, so with
  the calendar off it showed nothing at all. Plan reads canonical occurrences too, and the
  states it can be in — disconnected, not granted, denied, restricted, unavailable, failed —
  are six sentences rather than one. Arriving at Plan asks iOS for nothing.
- **The Gathering notification stops going through Tales.** It opens the Gathering over
  Tending and gives Tending back. The Journal invitation reaches Tales with the Journal
  section already selected.
- **Navigation state is session-only.** Each root keeps its scroll, My Folks its search, Tales
  its subtab and search, Plan its day and hour scale. No persistent key was added, and a fresh
  launch opens on Tending.

## Pre-API alignment fix pass — 2026-08-19

The stabilisation pass before a live model is connected, working from
`audits/pre-api-alignment-audit.md`. Everything here is about making the product coherent so the
next phase evaluates the model rather than unrelated defects.

- **What Hearth was told is visible.** It was rendered into `#details`, an element carrying
  `display:none` since the first prototype commit, so a capability built, tested and documented
  in three places as visible had never reached a pixel. Now on the person cover, with the whole
  record and both correction paths behind "See all", and its own metadata-carrying view on the
  development surface.
- **Correction is a user operation.** "Put it right" supersedes with a replacement; "Not true"
  supersedes without one. Neither deletes.
- **Commitments are asked about by kind.** A promise, an intention and a reminder are no longer
  asked "how did it go" before they have happened, and `dueAt` orders the queue.
- **A kept commitment records contact only when the action was contact.** Commitments carry
  `completionEffect`, decided when they are created. Confirming "call Dad" writes one canonical
  occurrence and moves the outreach clock together; confirming "buy Mom a present" closes and
  changes nothing about the relationship. What Hearth was never told writes nothing.
- **Occurrences are deduplicated by cause, never by clock.** The rule that treated any contact
  with the same person inside six hours as the same contact was losing real afternoons — a call
  about school at noon and a call about the car at five were held as one. Identity now comes from
  provenance: a derived `mutationId` for "this exact write already happened", and a `sourceId`
  naming the commitment an occurrence is the doing of, which the agent can stamp on an
  interaction so closing that commitment reuses the record. Nothing else is merged.
- **Tending gained commitments** as light rows beside the plans, and its definition is settled in
  `features/tending.md`: the selective attention surface, not a plan list and not a dashboard.
- **One declared storage inventory.** Eight dispositions, backup and reset derived from it, and a
  test that fails when a key is added without one. Life context, occurrences, calendar links, the
  self model and the persona were all missing from backup and are not now; a restore no longer
  leaves one person's history attached to another's integer id.
- **The persona reaches the model on the next sentence** rather than the next launch.
- **The iOS permission strings say what Hearth does.** The calendar string promised Hearth never
  writes to the calendar, on the write prompt, for a fortnight.
- **Legacy removed after tracing:** four gamification tiers, the score-component chips,
  `person.warmth`, `person.why`, `daysLabel`, the hidden "Your goal with X", the `deepen` intent,
  and the hidden compatibility containers. `person.intent` was kept and completed rather than
  retired; internal ranking was kept deliberately.
- **New:** `architecture/surface-contract.md` records where every canonical store is displayed —
  the document whose absence let the life-context defect exist.
- **Documentation:** FEATURE-MAP regenerated, STATUS gained three sections, six decisions
  recorded, `features/onboarding.md` marked superseded, notification categories corrected against
  the code, tool counts corrected to 37/23, model id corrected to `gpt-5.6-terra` in current docs
  while historical records keep what they said at the time.
- 460 node tests (440 passing, 20 skipped live-model evals), up from 420. The browser smoke suite
  passes in real Chrome: 151 checks, up from 145, all green.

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
