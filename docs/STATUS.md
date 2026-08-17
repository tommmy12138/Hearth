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
preference, or life event heard in conversation goes to `hearth_life_context_v1`; a moment
becomes a canonical Memory; an intention becomes an open follow-up in Tending. One
interpreted moment is applied as one transaction, and a failure anywhere in it puts every
store back rather than leaving half a moment behind.

The two reads and two writes are reachable wherever the user is standing, unlike the
planning tools. Nobody is created or merged from conversation, and an unrecognised or
ambiguous name blocks the write it was for. Active notes appear on the person's page marked
as something the user told Hearth. See `docs/DECISIONS.md`, 2026-08-16.

Attention scoring, Opportunity, Gathering composition, and proactive prompting from this
stored context are **not built**. That sequencing is deliberate.

### Apple Calendar

- Hearth and Apple Calendar are one shared layer, not an export. A reviewed plan becomes a real calendar event; editing it in Hearth edits the event; deleting the event in Apple Calendar lets go of the plan here. First names and the intention are written into the event notes and travel wherever the calendar syncs, and the permission copy says so.
- Hearth never adds attendees and never sends invitations.
- The agent reaches the same command layer a tap reaches. Calendar reads are free, proposals are local and reversible, and every external write is `confirmation_required` and answered by the user, never by spoken assent. `HearthCommands` refuses outright when no confirmer is wired, so a missing gate fails closed.
- The local calendar-file export remains alongside the write path (2026-07-22), for plans holding an exact time.

### Optional written reflections

- Separate from the agent, and separate again from anything in the core loop: a self-hosted endpoint the user configures, used only to soften wording on an already-saved card. Nothing depends on it, and with nothing configured every path falls back silently.

### Not verified

- Action Button assignment, Siri/Shortcuts discovery, real microphone permissions, interruptions, and physical-device behavior remain unverified until the signed app is installed on an iPhone.
- EventKit reads, writes, and change observation are verified against a fake adapter and remain unverified on a physical device.
- No realtime transport has been attached to a live provider in this repository. The harness is verified; the provider integration is not.
- The life-context lifecycle is verified by driving the tools directly — in Node against fakes, and in a real browser against real storage across a page reload. **No model has ever driven it.** Whether a language model reliably proposes good notes, resolves the right person, and refrains from keeping filler is entirely unverified and cannot be verified without a live transport.
