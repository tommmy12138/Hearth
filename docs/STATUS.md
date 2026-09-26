# Hearth Documentation Status

**Product track:** Active product development
**Last reviewed:** 2026-08-25

## Pre-API baseline

**PRE-API BASELINE FROZEN.**

```text
Non-model behavior verified.
Browser baseline verified.
Live-model behavior not yet evaluated.
No API credential configured.
```

Tagged `hearth-pre-api-baseline`. This is the rollback point for the live-model evaluation that
comes next, and it is worth being exact about what it does and does not establish.

**Verified, by execution.** 503 Node tests, 483 passing, 0 failing. 151 of 151 browser checks
against a real Chrome over CDP, no runtime errors and no horizontal overflow at 390px. The 20
skipped tests are `tests/live-intelligence-evals.mjs`, which skip themselves when no credential
is present, and that is the intended resting state of this baseline rather than a gap in it.

**Not verified, and not verifiable here.** Everything under *Not verified* below, unchanged. No
language model has driven the intelligence runtime; the evaluation suite has never reached one.
Nothing in this repository is evidence about model judgment.

**No credential is configured anywhere** — not in the tree, not in the environment, not in a
fixture. `hearth_intelligence_endpoint_v1` is empty, as it is designed to be until a deployer
fills it.

## The proactive loop — 2026-08-24 / 2026-08-25

Hearth notices that something it was already told has become timely, surfaces it in Tending
without being asked, and the conversational agent reads the same judgment.

```text
canonical life context → notice() → OpportunityCandidate → evaluate() → tending
                                                              │
                                          ┌───────────────────┴──────────────────┐
                                          ▼                                      ▼
                                    Tending rows                  get_current_opportunities
```

Explicit dated life context only; deterministic throughout; Tending and an on-request answer are
the ceiling. `background` candidates are withheld from the model, there is no clock argument, and
no notification path is reachable.

**Verified, by execution.** 595 node tests, 574 passing, 0 failing, 20 skipped (live evals, no
credential), 0 todo. 155 of 155 browser checks against a real Chrome over CDP, no runtime errors,
no horizontal overflow at 390px.

**Fixed, 2026-08-25.** Correcting only the date of a fact used to destroy it — the replacement was
refused as a duplicate of the claim it was correcting, which was then superseded against itself.
`record()` now takes the ids a write is replacing, and a note may never be its own successor.
Covered by `tests/correction-integrity.mjs`.

**Personalized retrieval, 2026-08-25.** Asking about one person is one call: `get_person_context`
composes seven canonical domains, each with its own current-state rule and bound, in roughly a
kilobyte. Opportunities are now scoped to the person asked about, because a global cap could
omit them. `docs/architecture/life-model.md` §9b.

**Time retrieval, 2026-08-25.** `get_scheduled_occurrences` closes the last measured retrieval
gap: what the user has on between two times, without needing an id or a person first. Hearth now
has four orthogonal entrances into one life model — who, when, what deserves attention, what is
owed — and a broad week question composes three of them in a single model round. §9c.

See `docs/architecture/life-model.md` §9b–§9c and §14a–§14c, and the 2026-08-24 and 2026-08-25
entries in `docs/DECISIONS.md`.

## Authority order

1. The owner's explicit current instruction
2. `docs/VISION.md`, `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/COPY.md`, `docs/AI.md`, and `docs/DECISIONS.md`
3. `docs/architecture/life-model.md` for conceptual architecture, and approved scoped specifications and architecture decisions
4. `docs/FEATURE-MAP.md` and verified behavior in the current implementation
5. Proposed planning documents, when they do not conflict with the sources above

`VISION.md` answers what Hearth is; `PRODUCT.md` answers what it promises and how it speaks. They do not conflict, and where a reader thinks they do, the promise in `PRODUCT.md` is the one that has never changed.

## Active product authority

| Document | Status |
|---|---|
| `VISION.md` | Approved definition of Hearth and long-horizon direction |
| `PRODUCT.md` | Approved current product direction |
| `architecture/life-model.md` | Approved architectural direction; the one `architecture/` document that is not future-native-only |
| `architecture/surface-contract.md` | Approved; where each canonical store is written, read, displayed, and corrected |
| `DESIGN.md` | Approved current experience direction |
| `COPY.md` | Approved current language direction |
| `AI.md` | Approved current AI and privacy boundaries |
| `DECISIONS.md` | Approved current decisions |
| `FEATURE-MAP.md` | Current map of built code to loop stage |
| `ROUTING.md` | Active work routing |
| `DEMO_BASELINE.md` | Historical July 2026 release baseline; not active authority |
| `DEMO_TEST_REPORT.md` | Historical July 2026 release evidence; not active authority |

## Planning documents that call themselves a source of truth

Three imported documents describe themselves as a source of truth while ranking at tier 5 above. This is resolved by scope, not by rank: each is authoritative for its own question and for nothing else.

| Document | Authoritative for | Never authoritative for |
|---|---|---|
| `product/core-loop.md` | Stage-level loop behavior, data, failure and recovery | What ships, which surface hosts what, what is built |
| `product/v1-scope.md` | The V1 boundary — required, conditional, deferred, excluded | What is currently built |
| `architecture/navigation.md` | Navigation model for the future-native rebuild | Current implemented navigation |

None of the three is evidence that a behavior exists. Accepted decisions and approved current-product documents govern intent; what is actually built is recorded in `FEATURE-MAP.md` and verified code.

## Imported planning system

- Lowercase planning and foundation documents remain subordinate to the approved uppercase current-product documents and `docs/DECISIONS.md` unless a later owner-approved decision explicitly promotes a document's authority.
- `docs/foundation/`, `docs/product/`, `docs/experience/`, and `docs/features/` are governed by their declared status and scope.
- `docs/architecture/` describes the future-native track unless a document explicitly says it governs the current implementation. `architecture/life-model.md` says so: it is approved conceptual architecture for both tracks.
- `product/vision.md` is a July planning summary. Its product statement still holds; its §11 and §13 treatment of AI as a component inside a relationship product is superseded by `VISION.md`.
- SwiftUI, typed-navigation, SwiftData, and native persistence ADRs remain proposed until approved for implementation.
- `docs/engineering/` applies where its instructions match the active technology and task.
- Imported feature specifications are not evidence that a behavior is implemented or tested.

## Audit status

| Document | Status |
|---|---|
| `audits/life-model-harness-audit.md` | Complete; its P0 and P1 findings are closed by `audits/substrate-completion.md` |
| `audits/substrate-completion.md` | Complete; records the implemented substrate, the re-scored readiness, and the AI integration gate |
| `audits/first-intelligence-integration.md` | Complete; records the shared intelligence runtime, the model/API choice, eval results, and the realtime gate |
| `audits/prototype-feature-inventory.md` | **Archived.** A July 2026 point-in-time inventory that never completed; `FEATURE-MAP.md` replaced it. Not evidence of anything current |
| `audits/prototype-traceability-matrix.md` | **Archived.** Stale against files that no longer exist; `FEATURE-MAP.md` was explicitly created as its replacement |
| `audits/pre-api-alignment-audit.md` | Complete; its P0 and P1 findings are closed by the 2026-08-19 fix pass. Kept as the record of what was found, not as a description of the current product |
| `audits/legacy-reference-audit.md` | Historical audit reference |

No Proposed, Draft, or future-native document becomes approved implementation authority without owner approval recorded in `docs/DECISIONS.md`.

## Current implementation status

### Shell

- Capacitor `8.4.2` wraps the current browser experience without a framework conversion.
- `Tell Hearth` is available to iOS through App Intents/App Shortcuts, with an idempotent pending-invocation bridge for cold and warm launches. A trusted invocation opens Tending and summons the realtime agent; it does not start a separate transcriber.

### Speaking to Hearth

There are two different things in this repository that involve a microphone, and they are not alternatives to each other. Confusing them is the mistake this section exists to prevent.

- **The realtime agent is Hearth's voice.** Holding the center hearth starts a session over the current screen; the agent answers, reads bounded context, and calls typed tools; tapping finishes. It is the only conversational path, and it opens no substitute UI when it is unavailable.
- **On-device speech recognition is not a conversational path.** It survives only as dictation support inside individual person and detail fields (`toggleDetailVoice`), exactly where the 2026-08-01 decision left it.

The realtime agent is **disabled until both a transport and a current-version consent exist**, and that is the intended resting state. No provider, key, or endpoint is bundled.

- A transport is supplied by `HearthAgent.configure({ transport })`, or by setting `window.HearthRealtimeTransport` before the bridge installs. `configure` updates only the keys it is given.
- Consent is the user's separate answer, granted in a sheet raised the first time they reach for the hearth, stored by version in `hearth_realtime_consent_v1`, withdrawable from the **Talking with Hearth** row in Settings, and cleared by Reset Hearth. That row appears only in a build where a transport was configured.
- The harness is closed and exercised against a fake transport: context revisions, stale-call recovery, tool execution, confirmation approval and rejection, and teardown.

### Meeting Hearth

Since 2026-08-18 onboarding is four quiet screens and then a conversation, replacing five forms
that asked for people, categories, phone numbers and groups before Hearth had said anything about
itself. The screens are a promise ("Live more fully"), a name, a way of being, and a voice; then
the shell dissolves, the firelight comes up underneath, and Hearth says the user's name.

- **It creates nobody.** Someone mentioned during "tell me about you" becomes a sentence in
  `hearth_self_v1`, not a Person. Promotion stays a deliberate act with a stated reason.
- **The beats are scripted, not prompted.** `js/onboarding/onboarding-script.js` holds every line;
  a state machine plays them. When a model is attached it answers inside that skeleton and never
  replaces it — a first meeting a model could improvise its way out of is one that will eventually
  forget to end.
- **It resumes rather than restarting.** Nine flags in `hearth_onboarding_v2`, with the phase
  derived from them rather than stored beside them.
- **Three new records:** the user's own (`hearth_self_v1`), the Hearth they named
  (`hearth_persona_v1`), and the free allowance for that first conversation
  (`hearth_usage_allowance_v1`).
- **Not built:** the guided tour. "Want me to show you around?" remains the intended ending.

### Seeing what Hearth believes

Since 2026-08-19 what Hearth was told reaches the person it is about. Before that it was rendered
into `#details`, an element carrying `display:none` since the first prototype commit — so a
capability that was built, tested and documented in three places as visible had never rendered a
pixel, and the only correction path was asking the model about its own mistake.

- **Person → What Hearth remembers** shows up to three current notes, marked as something the
  user told Hearth, with the whole record behind "See all".
- **Correction is a user operation.** "Put it right" records the corrected claim and supersedes
  the original against it; "Not true" supersedes without a replacement. Neither deletes.
- **The development surface has its own view.** "What Hearth kept" reads `all()` rather than
  `current()` and shows kind, confidence, dates, provenance and superseded state — the metadata
  a model evaluation needs and a calm summary should not carry.
- **The hidden compatibility containers are gone**, along with the class of bug they enabled.
- `docs/architecture/surface-contract.md` now records where every canonical store appears.

### What Hearth was told

Since 2026-08-16 the agent can keep durable life context and find it again. A fact,
preference, observation, life event, or situational context heard in conversation goes to
`hearth_life_context_v1`; a moment becomes a canonical Memory; contact that happened becomes
an interaction; something the user said they would do becomes a commitment in Tending. One
interpreted moment is applied as one transaction, and a failure anywhere in it puts every
store back rather than leaving half a moment behind.

These reads and writes are reachable wherever the user is standing, unlike the planning
tools. Nobody is created or merged from conversation, and an unrecognised or ambiguous name
blocks the write it was for. Active notes appear on the person's page marked as something
the user told Hearth. See `docs/DECISIONS.md`, 2026-08-16.

The substrate pass later the same day closed the knowledge gaps the harness audit found:

- **Interaction.** A completed interaction is an Occurrence with an `occurredAt` and a
  `channel`, and needs no prior plan. "When did I last see Ryan" has a deterministic answer.
  An unknown channel stays unknown rather than being read as "saw".
- **Commitment.** `fireside_commitments` gained `kind` (promise · intention · reminder ·
  follow-up), `owedToPersonId`, `dueAt`, and provenance. Only a promise is ever described
  back as something owed to another person.
- **Life context.** Five kinds, plus `validUntil` and a two-valued `confidence`. Retrieval
  drops expired claims and observations older than three weeks without deleting them.
- **Aliases.** Writable at last, against existing people only, refusing any alias that would
  make two people answer to one word.
- **Whole-moment undo.** "Forget everything I just told you" reverses every record stamped
  with one `mutationId` and reinstates whatever that moment retired — a different act from
  cancelling one commitment, and both remain possible.

Attention scoring, Opportunity, Gathering composition, and proactive prompting from this
stored context are **not built**. That sequencing is deliberate.

### One plan, however it was made

Until 2026-08-16 Hearth had two planning stacks that never met: `PLANS`, which every screen
renders, and `hearth_occurrences_v1`, which the command layer and the agent operate on. A
plan exported to Apple Calendar held its event id on the plan and created no link record, so
committing the same dinner through the command path wrote a **second** calendar event.

There is one canonical record now. `js/domain/plan-bridge.js` joins every plan to one
occurrence, adopts the calendar events the old export path created, and runs at boot, on
every plan change, and whenever Apple Calendar moves or deletes the occurrence under a plan; it
is idempotent and writes nothing when nothing differs. The export
sheet's submit handler goes through `HearthCommands` rather than calling
`hearthCalendar.createEvent` directly, so every event the product creates has a link, a
conflict baseline, and external-deletion tracking. A plan whose occurrence was removed by a
confirmed external deletion is released rather than rebuilt.

`plan.occurrenceId` means "has a canonical record", not "is on the calendar". The second
question is `links.forOccurrence(id).externalEventIdentifier`.

`person.lastTended` is an **outreach clock**, not interaction history — it is set from eleven
call sites that mean different things, and reading it as evidence two people met would report
an unanswered text as a meeting. Interaction history lives in occurrences.

### Writing to Hearth

Since 2026-08-17 there is a shared intelligence runtime, and typed conversation is its first
transport. Realtime speech will be the second and will reuse it rather than duplicate it.

- **Model and API:** the OpenAI Responses API, model configurable, defaulting to
  `gpt-5.6-terra`. The bare family name `gpt-5.6` is not a model id and is a 400 on every
  request; see `audits/real-model-calibration.md` §2 for how that was found.
  `store: false`, and Hearth carries its own thread rather than using `previous_response_id`.
- **Where the key lives:** on the Hearth proxy (`proxy/hearth-proxy.mjs`, a Cloudflare Worker or
  `proxy/serve.mjs` on a Mac), at the address in `hearth_intelligence_endpoint_v1` (https only).
  Never in the client. The app holds the address and the proxy's own access code
  (`hearth_intelligence_access_v1`, sent as `X-Hearth-Access`); both are cleared by Reset Hearth
  and deliberately absent from backup so a restore never silently reconnects anyone to an address.
- **Voice (2026-09-26):** a reply to a spoken turn is voiced by `gpt-4o-mini-tts` through the
  proxy's `/speech` route and played natively; Apple's synthesizer is the fallback only. Speech in
  is still Apple's on-device recognizer, and the conversation is still turn-based.
- **Never used live:** building and validating this phase made no request to OpenAI, and tests are
  now offline by rule (`tests/support/offline-guard.mjs`); the first live request is the owner's, on
  their iPhone (`docs/INSTALL-ON-IPHONE.md`).
- **Gates:** disabled unless both an endpoint and a current-version consent
  (`conversation-text-context-v2` since 2026-09-26, which adds what is said and the replies
  voiced by the same service) exist. Its own consent version, because typed conversation sends
  different things than a screen summary.
- **Tools:** 23 of the 37 registered. Reads, keeping, correcting, and Hearth-side planning.
  Nine screen-driving or duplicate tools are withheld with a stated reason each; the five
  calendar-write tools are withheld pending device verification.
- **The model never sees a confirmation token.** It is stripped and held in the runtime's own
  action record, so a held action is answered by a person and cannot be self-approved.
- **Receipts, not prose.** Every call produces an action record carrying the kernel's status;
  nothing parses the assistant's sentence to decide application state.
- **Surface:** a deliberately plain sheet reached from Settings. The production interaction is
  meant to be voice; this exists so the intelligence can be driven and inspected first.

**Not built, deliberately:** proactivity, autonomous action between turns, external
communication, screenless authorization, realtime voice.

### Apple Calendar

- Hearth and Apple Calendar are one shared layer, not an export. A reviewed plan becomes a real calendar event; editing it in Hearth edits the event; deleting the event in Apple Calendar lets go of the plan here, unless the user has already told Hearth whether it happened, which stays in their shared history. First names and the intention are written into the event notes and travel wherever the calendar syncs, and the permission copy says so.
- Hearth never adds attendees and never sends invitations.
- The agent reaches the same command layer a tap reaches. Calendar reads are free, proposals are local and reversible, and every external write is `confirmation_required` and answered by the user, never by spoken assent. `HearthCommands` refuses outright when no confirmer is wired, so a missing gate fails closed.
- The local calendar-file export remains alongside the write path (2026-07-22), for plans holding an exact time.

### Identity, and who Hearth actually holds

Three layers since 2026-08-17, and the separation is the point. Apple Contacts is one identity
provider, not the identity system.

- **A provider answers for one source** and owns its permission, cache, and read failures.
  `js/integrations/apple-contacts-provider.js` is the only real one; a `manual` identity is
  minted directly for someone Hearth cannot recognise from anywhere.
- **The Identity Registry** (`js/domain/identity-registry.js`) normalizes every source into one
  record — display name, aliases, phones, emails, handle, organization — and searches across
  providers one evidence rung at a time, so stronger evidence in one source beats weaker
  evidence in another. It has never heard of a Hearth Person.
- **The Person Lifecycle** (`js/domain/person-lifecycle.js`) is the only crossing: promote, add,
  link, unlink, demote, restore, reconcile.
- **Granting access is not a roster.** The Apple index — names, normalized phone and email keys,
  organization — lives under `hearth_contact_directory_v1` and exists so Hearth can work out who
  "Daniel Chen" means. Nobody in it appears in My Folks, Tales, Tending, the Gathering, a plan, a
  memory, or a notification, and granting access creates no Hearth People at all.
- **What the index deliberately does not hold:** photos, notes, addresses, birthdays. Those stay
  in Contacts. One contact is read in full only at the moment a person is being made of them. The
  projection must never ask for `note` — see the 2026-08-09 entitlement finding.
- **A Hearth Person holds `identities[]`** — zero or more, from any provider — and requires none.
  `contactId` remains as a mirror of the Apple link because much of `js/app.js` reads it; it is
  written in exactly one place and is transitional.
- **Promotion is the only crossing**, and it takes a stated reason that is stored on the person.
  `promote_identity_to_person` for someone a provider knows, `add_hearth_person` for someone none
  does. Both are `local_reversible` and ambient — reachable from any screen — because "I miss
  Eric and want to reach out" has nothing to do with where the user is standing.
- **Resolution is ordered.** Hearth People first, always. Providers only once they come back
  unresolved — never to break a tie among Hearth People. `resolve_person` attaches identity
  candidates to an unresolved result so both arrive in one call. More than one survivor is a
  question, never a guess.
- **Dedup is deterministic and knows how sure it is.** An identity link, then normalized phone,
  then normalized email are treated as proof and link rather than duplicate. A matching *name* is
  only a possible duplicate and is returned for the user to answer; `confirm_possible_duplicate`
  is how they say it is genuinely someone else.
- **The index is a cache and is treated as one.** Rebuilt when stale (12h) and on return to the
  foreground, emptied the instant access is withdrawn, absent from backup so an exported Hearth
  never carries an address book, and cleared by Reset Hearth.
- **Empty is not unavailable.** A readable source holding nobody answers `empty`; a source Hearth
  may not read answers `unavailable`. The model is told the difference so it never asks for
  access the user has already given.
- **Archiving has one domain operation.** The person sheet, the restore tap, and the agent all go
  through `demote`/`restore`, so the reason is recorded whoever does it, identity links survive,
  and no provider is touched.
- **Contact changes and deletions never reach relationship data.** A changed contact updates
  identity fields only; a deleted one marks the link missing and keeps the person, their memories
  and their history, remembering the id so restoring the contact restores the link. Removing
  someone from Hearth never touches Contacts.
- **Migration deletes nobody and is idempotent.** People a previous bulk import created remain
  Hearth People with everything attached to them; their contact links seed the provider index,
  and `identities[]` is backfilled once from whatever they already carried.

### Optional written reflections

- Separate from the agent, and separate again from anything in the core loop: a self-hosted endpoint the user configures, used only to soften wording on an already-saved card. Nothing depends on it, and with nothing configured every path falls back silently.

### What survives a backup

Since 2026-08-19 there is one declared inventory of every store Hearth writes
(`HEARTH_STORAGE_INVENTORY` in `js/app.js`), with a disposition per key, and backup, reset and
the native mirror are all derived from it. Before that, three lists drifted: `resetState` was
current and the backup list was three passes behind, so life context, occurrences, calendar
links, the self model and the persona were absent from every export, from the crash mirror,
and from the clear-before-restore.

- **32 keys are backed up** — the user's life and the choices they made.
- **Deliberately excluded, each with its reason recorded inline:** consents (a restore on a new
  device has not been given permission), the intelligence endpoint and model (a restore must
  never silently reconnect anyone to a service), the Contacts index (a backup must never carry
  an address book into a file the user might send on), the free allowance, and the dev trace.
- **A restore clears person-scoped stores whether or not the file replaces them.** Person ids
  are sequential integers, so a restored person #3 previously inherited whatever the previous
  occupant of id 3 had said and done — and it read exactly like Hearth remembering.
- `tests/storage-inventory.mjs` fails when a key exists in the source with no declared
  disposition, so the decision cannot be skipped by forgetting.

### Not verified

- Action Button assignment, Siri/Shortcuts discovery, real microphone permissions, interruptions, and physical-device behavior remain unverified until the signed app is installed on an iPhone.
- EventKit reads, writes, and change observation are verified against a fake adapter and remain unverified on a physical device.
- No realtime transport has been attached to a live provider in this repository. The harness is verified; the provider integration is not.
- **No language model has driven the intelligence runtime.** The runtime, the OpenAI adapter, the tool whitelist and the fifteen-case evaluation suite are built and passing, but the suite runs against a scripted model emitting the tool sequences a competent one would. Model *judgment* — what it decides is durable, which person it thinks was meant, whether it declines to keep filler, and whether it sounds like Hearth — is entirely unverified. The suite grades a real model the moment `HEARTH_EVAL_ENDPOINT` is supplied, because its assertions are about the Life Model rather than the wording.
- **EventKit is not device-verified**, so conversational calendar writes are gated off (`hearth_calendar_device_verified_v1`). Event creation, durable identifiers, external reschedule and deletion, permission revoke and restore, timezone behaviour, and reconciliation are all verified against a fake adapter only. Nothing in this repository may be read as device verification.
- Latency figures from the evaluation suite are against a local scripted provider and are therefore a measure of Hearth's own overhead, not of a real turn.
