# Capture — Tell the Hearth

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Documents shipped behavior; forward-looking sections are Proposed
**Owner approval:** Required for changes to the review boundary
**Last reviewed:** 2026-07-27

## Governing documents

- `docs/PRODUCT.md` — Notice and Hold are stages one and two of the core loop
- `docs/product/core-loop.md` §4a (Notice: capturing a signal) and §4b (Hold: custody without demand)
- `docs/DECISIONS.md` — 2026-07-27 (interface arranged around the loop), 2026-07-22 (Quick Capture uses a trusted foreground App Intent), 2026-07-20 (memories use one canonical private record)
- `docs/AI.md` — interpretation is a suggestion, never a fact
- `docs/COPY.md` — name the load, never assign the blame

## Why this document exists

Capture ships — by voice, by typing, and from outside the app — and had no feature document, though Notice is the first stage of the loop. This file records what exists, where it lives, and which parts of it are a promise rather than an implementation detail.

## Outcome

Something worth keeping — a detail someone mentioned, a date approaching, a promise just made, a person who came to mind — can be recorded faster than it can be rehearsed, and the user is released from holding it.

## Scope

- Voice capture from the central spark; the fire is presented over the current screen while it listens
- Typed capture, on the fire itself
- Person-scoped and follow-up-scoped capture
- Capture from outside the app: App Intents / Action Button / Siri / Shortcuts
- Interpretation of an unstructured capture into a proposed memory
- The Keep / Edit / Let go review boundary
- Separate secondary proposals: add a person, keep a Tending follow-up
- Destination choice when the memory could belong to a person, a group, or the week

## Non-goals

- Saving anything before the user has seen it and chosen Keep
- Retaining raw audio
- Assigning a capture to a person Hearth is not certain about
- Transcription accuracy as a product promise — the transcript is editable text, not a record
- Background or always-on listening

## The rule the whole feature rests on

**Nothing captured by voice or produced by interpretation is saved until the user has seen it and approved it.** Where one capture produces several proposals — a memory, a new person, a follow-up — each is approved separately, and declining one must not discard the others.

This is enforced at one place: `fsKeepPending` ([js/app.js](../../js/app.js)) is the only path from a capture to `createMemory`. Recording, stopping, interpreting, and closing all leave storage untouched.

## Where capture happens

Capture and review both happen on the fire. There is no separate composing screen: the
typed field and the *Keep this memory?* card rise on the Hearth surface itself, over the
firelit room, and the fire settles when the user is done. See `docs/DECISIONS.md`,
2026-07-31.

## Entry points

| Path | Trigger | Function |
|---|---|---|
| Voice, from any tab | The central spark in the tab bar | `hearthTap` |
| Voice, scoped to a person | Tapping the fire while a follow-up is active | `captureFromFollowUp` |
| Typed, unscoped | "Type it instead" on the fire, or "Add memory" in Tales | `openHearthReview('day', null)` |
| Typed, scoped to a person | Add memory in Tales | `openTalesAddMemory(personId)` → `openHearthReview('person', name)` |
| Typed, scoped to a source | A completed plan or gathering awaiting reflection | `openHearthReviewForSource(context)` |
| Outside the app | Action Button, Siri, Spotlight, Shortcuts | `HearthCapture.processInvocation` |
| Review of an in-progress recording | The recording controls, or a native invocation arriving mid-capture | `HearthCapture.review` / `HearthCapture.cancel` |

Capture must be reachable from every tab in one tap. That is the decision of 2026-07-27; before it, the spark navigated on the first tap and only recorded on the second, and typed capture had no entry point at all.

## Flow

1. **Begin.** The user taps the spark. If speech is unavailable, Hearth says so and offers typing rather than failing silently.
2. **Listen.** `body.recording` reveals *Stop and review* and *Cancel recording*. Elapsed seconds are tracked but never shown — a timer turns capture into a performance.
3. **Stop.** The transcript is handed to the review step. It is not saved.
4. **Interpret.** `hearthInterpretMemory` proposes a memory, and may propose a person or a follow-up separately. Low confidence is stated in the card, not hidden.
5. **Review.** *Keep this memory?* — with the suggested text editable in place, a destination choice when the memory could belong to more than one place, and *Keep · Edit · Let go*.
6. **Keep.** One memory is written, privately. The card names where it went.
7. **Secondary proposals**, if any, are offered one at a time, each declinable.

Letting go is one tap, requires no confirmation, and says plainly that nothing was saved.

## Interruption and failure

| What happens | What Hearth does |
|---|---|
| Speech ends, is interrupted, or hits the two-minute limit with words captured | Preserves the draft and opens review; announces why |
| The limit is reached with no words | Says so and invites another try; saves nothing |
| Permission is denied or restricted | Opens the permission sheet with honest state; typing stays available |
| Nothing was heard | "Hearth didn't catch any words — try again, or type below" |
| `createMemory` fails | Says nothing was saved, keeps the words on screen, offers Keep again |
| The memory saves but the originating reflection cannot be closed | Says the memory is safe, and retries only the reflection — never the save |

The last row is the one worth protecting: a partial failure must never risk a duplicate memory.

## Permissions

Microphone and speech recognition are requested only after an explanation the user has seen, and only in the foreground. Raw audio is not persisted. Voice being off must never read as the product being unusable — typing is a first-class path, not a fallback.

## AI behavior

Interpretation is local, typed, and synchronous by default. It proposes; it never decides. It must not present a guess as a fact, and when it is unsure who a capture is about it asks rather than assigning — the destination choice in the review card is that question made visible.

## Accessibility

- Recording state is announced through a live region, not conveyed by ember motion alone
- The review card's heading takes focus when it appears
- The background is inert while capture is open — the screens, the navbar, and the fire's own resting words — and focus returns to the originating control on close
- Every voice affordance has a typed equivalent
- Ember and spark motion respects `prefers-reduced-motion`

## Privacy

Captures are private by default. A group memory's attendee associations stay in the user's Hearth and are not shared. The calendar file Hearth can prepare never adds attendees, sends invitations, or contacts anyone.

## Open decisions

- Whether a capture may be started from the lock screen without opening the app
- Whether interpretation may run remotely, and under what consent — currently unconfigured, and the shipped path is explicitly local
- Whether repeated declines of a proposal type should quiet that proposal, which is a Learn capability and blocked on the question in `core-loop.md` §2
