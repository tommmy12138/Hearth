# Hearth Navigation Architecture

> **Future-native planning only:** `docs/DEMO_BASELINE.md` and the existing floating navigation govern the current browser demo.

**Status:** Proposed foundation  
**Authority:** Navigation source of truth **for the future-native rebuild only**. For the shipped browser demo it ranks below the active authority listed in `docs/STATUS.md` — `DEMO_BASELINE.md`, then the uppercase current-product documents, then verified code. Where this file and those disagree about what ships, they win.  
**Last reviewed:** 2026-07-27

## Purpose

This document defines how users move through Hearth, how destinations are owned, and how state, deep links, modals, and completion routes remain coherent.


## Legacy reference standard

The legacy Hearth prototype is evidence of prior learning, not a required blueprint or design ceiling.

Preserve validated user value and approved capabilities. Improve or replace legacy implementation, layout, interaction, language, architecture, and visual treatment when a better solution improves clarity, accessibility, privacy, native iOS behavior, maintainability, performance, or product coherence.

No validated capability may disappear silently. Every legacy behavior must be intentionally preserved, redesigned, merged, deferred, rejected, or classified as an obsolete duplicate.


## Navigation principles

- Navigation reflects product responsibilities, not the legacy screen tree.
- Every destination has one owning feature.
- Users must understand where they are, what object they are viewing, and how to leave.
- Back, close, cancel, save, and done have distinct meanings.
- Deep links must resolve through the same routing model as in-app navigation.
- Navigation must remain accessible with VoiceOver, Dynamic Type, keyboard focus, and Reduce Motion.
- Feature code must not mutate unrelated navigation state.

## Product areas

Hearth must preserve access to these responsibilities:

- **Hearth** — present-tense reflection, meaningful moments, and Hearth Gathering entry.
- **Tending** — recommendations, plans, reminders, and immediate action.
- **My Folks** — intentionally selected people and person-centered context.
- **Tales** — the broader living-memory library.
- **You** — permissions, integrations, preferences, privacy, data controls, and appearance.

A product area may be nested only through an explicit decision that preserves discoverability and mental-model clarity.

### Settled for the shipped product

`docs/DECISIONS.md` (2026-07-27, interface arranged around the loop) settles four items this document previously left open. They govern the browser demo and are the starting assumption for the native rebuild:

- **Tab composition is Tending, My Folks, Hearth, Tales, You**, with Hearth as a central spark.
- **The central spark is a capability, not decoration.** It begins capture — the Notice stage — in one tap from any tab. A central action that only navigated, or only decorated, is what this document was right to warn against; one that performs the loop's first stage is not.
- **Hearth Gathering is entered from Tending, and returns there.** Gathering entry moved out of Tales, which is now only the memory library. Surface and Show Up are adjacent stages, so the flow that creates plans opens from the surface that holds them.
- **The Gathering presents over the screen it was entered from** rather than living inside one tab's stack, and completion returns to that screen.

## Recommended route model

Use typed destinations rather than string routes.

Conceptual destinations include:

- hearthHome
- tendingHome
- myFolksHome
- talesHome
- youHome
- person(personID)
- memoryBook(personID)
- memory(memoryID)
- plan(planID)
- group(groupID)
- groupMemory(memoryID)
- sharedChapter(chapterID)
- gathering(sessionID?)
- integration(kind)
- settings(section)
- search(scope, query?)
- memoryComposer(context)
- planComposer(target)

## Navigation ownership

The app shell owns:

- root product-area selection
- app-level deep links
- account or launch gates
- global restoration
- migration-blocking states

Feature coordinators own:

- feature-specific stacks
- sheets
- full-screen flows
- local destination composition

Views emit intents. Views do not construct arbitrary unrelated destinations.

## Tabs and persistent navigation

Persistent bottom navigation should:

- preserve product orientation
- remain outside feature scroll content
- respect the safe area
- expose selected state without color alone
- use accessible labels
- carry a central action only when it is a real capability rather than decoration

Full-screen flows may temporarily hide bottom navigation when focus genuinely requires it and a clear exit exists.

## Person-centered navigation

A Person is a shared domain object that may be opened from:

- My Folks
- Tending
- Hearth
- Tales
- Group Memory
- Shared Chapter
- search
- notification

The route must preserve origin context where useful without creating different person-profile implementations.

## Memory navigation

One authoritative Memory may appear in multiple surfaces. Opening it should lead to one canonical memory detail behavior with contextual return.

Deletion, editing, or association changes must update all views.

## Hearth Gathering

Hearth Gathering is a resumable focused flow.

Navigation must define:

- entry
- restoration
- current stage
- safe exit
- completion destination
- interruption behavior
- stale session handling

Completion returns the user to the screen the Gathering was entered from, which is normally Tending.

## Modal rules

Use a sheet for:

- short focused creation
- explanation
- selection
- permission education
- quick action

Use full screen for:

- Hearth Gathering
- onboarding
- immersive memory or media when justified
- flows requiring their own navigation stack

Avoid stacked sheets. Protect unsaved work before interactive dismissal.

## Deep links

Deep links may target people, plans, memories, groups, Shared Chapters, Hearth Gathering, or settings.

Every deep link must handle:

- missing data
- deleted data
- stale notification
- permission requirement
- unavailable integration
- restoration after app launch
- a clear back path

## State restoration

Restore when valuable:

- draft memory
- draft plan
- Gathering stage
- selected person
- active search
- long-view position

Do not restore destructive confirmations, obsolete sheets, or external-action launch state blindly.

## Navigation accessibility

Each transition must provide:

- clear title or heading
- logical focus movement
- sensible focus return
- accessible close or back control
- gesture-independent navigation
- reduced-motion alternative

## Testing

Test:

- every route from every approved entry point
- deep links with valid, stale, and deleted objects
- repeated rapid taps
- modal dismissal with drafts
- app backgrounding
- restoration
- large Dynamic Type
- VoiceOver order
- bottom-navigation overlap
- Reduce Motion

## Open decisions

- exact navigation framework and coordinator pattern
- whether search is global or Tales-centered
- exact media-viewer presentation

Bottom-tab composition, the signature central action, and the Gathering's completion route are no longer open; see *Settled for the shipped product* above.

## Final rule

> Navigation should make Hearth feel like one coherent place, even when the same person, memory, or plan appears in several contexts.
