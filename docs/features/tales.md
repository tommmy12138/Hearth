# Tales

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Governing decisions

- PD-006 Tales
- PD-007 Individual Memory Books
- PD-008 Group Memory
- PD-009 Shared Chapters
- PD-042 One authoritative memory system

## Outcome

The user can rediscover meaningful relational memories across people, groups, time, and chapters without entering an engagement-optimized feed.

## Scope

- Tales home
- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- search
- resurfaced memories
- memory detail routing
- empty, loading, and error states

## Non-goals

- infinite social feed
- public sharing
- engagement ranking
- duplicated memory records
- generic photo library replacement

## Source of truth

Tales is a set of views over the authoritative Memory system.

It must not own duplicate memory copies.

## Information architecture

Tales should provide clear entry points to:

- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- search

The exact layout may improve beyond the prototype.

## Search

Search may cover:

- memory text
- titles
- people
- groups
- Shared Chapters
- dates
- user-authored context where approved

Every result identifies its type and opens the canonical source.

## Resurfacing

A resurfaced memory must have a grounded reason such as:

- date relevance
- user-selected theme
- related person
- recent plan
- explicit revisit

Avoid manipulative emotional timing.

## States

- first use
- no memories
- loading
- ready
- partial media
- search no results
- stale index
- failed media
- deleted source
- AI unavailable

## Accessibility

- heading structure
- accessible result types
- full-text recovery
- media descriptions
- large Dynamic Type
- logical focus after returning from detail

## Privacy

Tales is private by default.

Group association does not imply sharing.

## Acceptance scenarios

- user finds one memory through search
- same memory opens consistently from person and Tales
- deleting a memory updates all Tales views
- failed media does not hide text
- no infinite-scroll engagement pattern
- AI failure does not block browsing

## Open decisions

- final Tales layout
- resurfacing frequency
- whether Recent Memories is time-based or curated
- search indexing technology
