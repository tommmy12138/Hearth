# Hearth Documentation Status

**Product track:** Active product development
**Last reviewed:** 2026-08-16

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
| `audits/prototype-feature-inventory.md` | Audit in progress against the available repository |
| `audits/prototype-traceability-matrix.md` | Audit in progress against the available repository |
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
- Consent is the user's separate answer, granted in a sheet raised the first time they reach for the hearth, stored by version in `hearth_realtime_consent_v1`, withdrawable from the **Talking with Hearth** row in You, and cleared by Reset Hearth. That row appears only in a build where a transport was configured.
- The harness is closed and exercised against a fake transport: context revisions, stale-call recovery, tool execution, confirmation approval and rejection, and teardown.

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
occurrence, adopts the calendar events the old export path created, and runs at boot and on
every plan change; it is idempotent and writes nothing when nothing differs. The export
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

- **Model and API:** the OpenAI Responses API, model configurable, defaulting to `gpt-5.6`.
  `store: false`, and Hearth carries its own thread rather than using `previous_response_id`.
- **Where the key lives:** on an endpoint the deployer runs (`hearth_intelligence_endpoint_v1`,
  https only). Never in the client. Cleared by Reset Hearth, and deliberately absent from
  backup so a restore never silently reconnects anyone to an address.
- **Gates:** disabled unless both an endpoint and a current-version consent
  (`conversation-text-context-v1`) exist. Its own consent version, because typed conversation
  sends different things than a screen summary.
- **Tools:** 23 of the 37 registered. Reads, keeping, correcting, and Hearth-side planning.
  Nine screen-driving or duplicate tools are withheld with a stated reason each; the five
  calendar-write tools are withheld pending device verification.
- **The model never sees a confirmation token.** It is stripped and held in the runtime's own
  action record, so a held action is answered by a person and cannot be self-approved.
- **Receipts, not prose.** Every call produces an action record carrying the kernel's status;
  nothing parses the assistant's sentence to decide application state.
- **Surface:** a deliberately plain sheet reached from You. The production interaction is
  meant to be voice; this exists so the intelligence can be driven and inspected first.

**Not built, deliberately:** proactivity, autonomous action between turns, external
communication, screenless authorization, realtime voice.

### Apple Calendar

- Hearth and Apple Calendar are one shared layer, not an export. A reviewed plan becomes a real calendar event; editing it in Hearth edits the event; deleting the event in Apple Calendar lets go of the plan here. First names and the intention are written into the event notes and travel wherever the calendar syncs, and the permission copy says so.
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

### Not verified

- Action Button assignment, Siri/Shortcuts discovery, real microphone permissions, interruptions, and physical-device behavior remain unverified until the signed app is installed on an iPhone.
- EventKit reads, writes, and change observation are verified against a fake adapter and remain unverified on a physical device.
- No realtime transport has been attached to a live provider in this repository. The harness is verified; the provider integration is not.
- **No language model has driven the intelligence runtime.** The runtime, the OpenAI adapter, the tool whitelist and the fifteen-case evaluation suite are built and passing, but the suite runs against a scripted model emitting the tool sequences a competent one would. Model *judgment* — what it decides is durable, which person it thinks was meant, whether it declines to keep filler, and whether it sounds like Hearth — is entirely unverified. The suite grades a real model the moment `HEARTH_EVAL_ENDPOINT` is supplied, because its assertions are about the Life Model rather than the wording.
- **EventKit is not device-verified**, so conversational calendar writes are gated off (`hearth_calendar_device_verified_v1`). Event creation, durable identifiers, external reschedule and deletion, permission revoke and restore, timezone behaviour, and reconciliation are all verified against a fake adapter only. Nothing in this repository may be read as device verification.
- Latency figures from the evaluation suite are against a local scripted provider and are therefore a measure of Hearth's own overhead, not of a real turn.
