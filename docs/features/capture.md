# Hearth Conversation and Memory Review

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Documents shipped structure. Since 2026-09-28 the center hearth opens the conversation with Hearth; the realtime agent is retired from the app
**Owner approval:** Required for changes to the review boundary or remote-processing consent
**Last reviewed:** 2026-09-28

## Outcome

Hearth can converse over the screen the user is already viewing, understand bounded current context, and propose existing app actions. It is an agent operating through Hearth, not a page or a second state system.

Manual memory entry and explicit review remain available without being presented as a conversation.

## Current boundaries

- The center Hearth control opens the conversation with Hearth over the current screen: a tap opens it, a hold opens it already listening. Closing it returns the user exactly where they were. (Until 2026-09-28 it started only the realtime agent, which no build configured, so it could only say realtime voice was unavailable.)
- It never navigates or opens a full-screen fire.
- A trusted App Intent opens the same conversation over the current screen, without opening the microphone.
- The conversation is the only conversational path: speech is recognized on the device into the same text as a typed turn, and a reply to a spoken turn is said in Hearth's natural voice or not at all — never the phone's own voice.
- The firelight aesthetic is a decorative, noninteractive layer behind Tending.
- Manual memory entry opens the existing `#hearthCapture` review sheet. Despite the compatibility ID, it is not a speech-capture surface and never starts a microphone.
- Local speech support used by person/detail fields is separate and remains available to those manual workflows.

## Entry points

| Path | Trigger | Function |
|---|---|---|
| Conversation, current screen | Tap the center hearth (hold to open it listening); keyboard and assistive technology activate the button | `openHearthConversation({listen})` |
| Conversation, external | Action Button, Siri, Spotlight, or Shortcuts | trusted `processInvocation` → `openHearthConversation({listen:false})` over the current screen |
| Manual memory, unscoped | Add memory in Tales | `openHearthReview('day', null)` |
| Manual memory, person-scoped | Add memory for a person | `openTalesAddMemory(personId)` → `openHearthReview('person', name)` |
| Manual reflection, source-scoped | A completed plan, event, or commitment | `openHearthReviewForSource(context)` |
| Agent-proposed memory | Typed tool call with a bounded draft | `open_memory_draft` → existing review sheet |

## Conversation behavior

The realtime session this section first described is retired from the app (2026-09-28); the same rules hold for the conversation that replaced it.

1. The application supplies a small situation — today, the screen, who was just discussed — and the model retrieves anything else through typed tools.
2. The agent may use only tools allowlisted for that context.
3. Read and reversible internal actions may proceed within policy. Consequential, external, destructive, sharing, or sensitive saved meaning stays behind application-controlled review or confirmation.
4. Successful actions persist through Hearth's existing state path and refresh existing components.
5. Missing transport, missing/mismatched consent, connection failure, or malformed tool output fails without opening the retired UI or partially changing state.

## Manual memory review

Nothing proposed by interpretation is saved until the user has seen the complete visible text and chosen Keep. Where one draft produces several proposals—a memory, a new person, or a follow-up—each is approved separately.

`fsKeepPending` remains the canonical path from a reviewed draft to `createMemory`. The sheet preserves:

- complete editable text
- private destination choice
- group/person association review
- Keep, Edit, and Let go
- verified persistence and idempotent source completion
- focus containment, background inertness, Escape dismissal, and focus restoration

Manual entry is typed. The old review microphone, “Keep recording,” permission sheet, local center capture, fire greetings/prompts/quotes, and full-screen conversational surface are retired.

## Accessibility

- `#navSpark` remains a real button, named "Talk to Hearth" and marked as opening a dialog; a tap or activation opens the conversation, and a hold opens it listening for pointer users.
- The conversation's own hearth carries listening state through `aria-pressed` and one stable name; what someone has to act on is announced in a polite live region.
- The review sheet has a labelled dialog boundary, contains focus, inerts the background, restores focus, and provides touch-sized controls.
- The Tending firelight backdrop is `aria-hidden` and noninteractive.
- Active-state motion respects `prefers-reduced-motion`.

## Privacy

The conversation sends nothing until an address is set and the user has agreed to the current, versioned consent. Context retrieval is bounded to what is visible, selected, or explicitly requested by typed tool. Raw calendar titles and unrelated relationship records are not model context. Audio and transcripts are not retained by the session coordinator.

Memories remain private by default. Group associations are not shared, and external actions cannot be authorized by model instructions or spoken assent alone.
