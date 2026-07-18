# Individual Memory Book

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Governing decisions

- PD-007 Individual Memory Books
- PD-010 Photos and video
- PD-042 One authoritative memory system
- PD-043 User ownership of memory

## Outcome

The user can see and preserve the living story of one relationship through memories, plans, important dates, Shared Chapters, and meaningful context.

## Scope

- Memory Book entry from Person profile
- memory timeline or approved structure
- add memory
- search or filter
- media
- Shared Chapters
- group associations
- edit and delete
- export entry where approved

## Non-goals

- surveillance dossier
- exhaustive interaction log
- relationship score
- AI-generated biography presented as fact

## Source of truth

The Memory Book is primarily a query and presentation over:

- Person
- Memories
- Plans
- Important Dates
- Shared Chapters
- Relationship Context

A separate Book entity should exist only if independent metadata is approved.

## User flows

- open from Person profile
- browse memories
- add text, photo, video, or voice-derived memory
- open memory detail
- edit associations
- search
- open Shared Chapter
- delete or export where supported

## States

- no memories
- text only
- media loading
- failed media
- long history
- deleted person state
- archived person
- search no result
- AI unavailable

## AI behavior

AI may suggest:

- titles
- chapter associations
- important dates
- promises
- context summaries

Original content remains preserved and generated interpretation remains labeled.

## Accessibility

- person name as heading
- chronological structure announced
- accessible media
- no fixed-height memory cards
- clear edit and delete actions

## Acceptance scenarios

- one memory appears identically across Book and Tales
- editing updates every view
- unlinking Contact preserves Book
- media failure preserves text
- user can create memory without AI
- delete consequences are explicit

## Open decisions

- chronological versus thematic default
- custom cover or title
- independent Book metadata
- export presentation
