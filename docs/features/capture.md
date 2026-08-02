# Hearth Conversation and Memory Review

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Documents shipped structure; live realtime transport remains unconfigured
**Owner approval:** Required for changes to the review boundary or remote-processing consent
**Last reviewed:** 2026-08-01

## Outcome

Hearth can converse over the screen the user is already viewing, understand bounded current context, and propose existing app actions. It is an agent operating through Hearth, not a page or a second state system.

Manual memory entry and explicit review remain available without being presented as a conversation.

## Current boundaries

- The center Hearth control starts or stops only the realtime agent.
- It never navigates, opens a full-screen fire, or falls back to local transcription.
- A trusted App Intent opens Tending, then invokes the same realtime-only control.
- The repository has no live realtime provider, ephemeral-credential broker, or approved remote audio/context consent. Until those are injected, the control reports that realtime voice is unavailable and opens nothing.
- The firelight aesthetic is a decorative, noninteractive layer behind Tending.
- Manual memory entry opens the existing `#hearthCapture` review sheet. Despite the compatibility ID, it is not a speech-capture surface and never starts a microphone.
- Local speech support used by person/detail fields is separate and remains available to those manual workflows.

## Entry points

| Path | Trigger | Function |
|---|---|---|
| Realtime conversation, current screen | Hold center Hearth; keyboard and assistive technology activate the button | `HearthAgent.toggle({origin:'in_app_quick_action'})` |
| Realtime conversation, external | Action Button, Siri, Spotlight, or Shortcuts | trusted `processInvocation` → Tending → `HearthAgent.toggle({origin:'external_quick_action'})` |
| Manual memory, unscoped | Add memory in Tales | `openHearthReview('day', null)` |
| Manual memory, person-scoped | Add memory for a person | `openTalesAddMemory(personId)` → `openHearthReview('person', name)` |
| Manual reflection, source-scoped | A completed plan, event, or commitment | `openHearthReviewForSource(context)` |
| Agent-proposed memory | Typed tool call with a bounded draft | `open_memory_draft` → existing review sheet |

## Realtime behavior

1. The application supplies compact current-screen, visible-object, selected-object, and relevant Hearth context.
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

- `#navSpark` remains a real button with a hold gesture for pointer users and direct activation for keyboard and assistive technology.
- Agent state is exposed through `aria-pressed`, state-specific labels, the existing visible status line, and a polite live region.
- The review sheet has a labelled dialog boundary, contains focus, inerts the background, restores focus, and provides touch-sized controls.
- The Tending firelight backdrop is `aria-hidden` and noninteractive.
- Active-state motion respects `prefers-reduced-motion`.

## Privacy

Realtime remains disabled until approved transport, ephemeral credentials, and versioned consent are present. Context retrieval is bounded to what is visible, selected, or explicitly requested by typed tool. Raw calendar titles and unrelated relationship records are not model context. Audio and transcripts are not retained by the session coordinator.

Memories remain private by default. Group associations are not shared, and external actions cannot be authorized by model instructions or spoken assent alone.
