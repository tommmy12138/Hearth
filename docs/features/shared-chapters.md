# Shared Chapters

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Governing decisions

- PD-009 Shared Chapters
- PD-024 Group capability
- PD-042 One authoritative memory system

## Outcome

The user can create or approve a meaningful continuity structure connecting memories across people, time, groups, or a shared experience.

## Scope

- create chapter
- AI-suggested chapter
- title and summary
- people and group associations
- memory membership
- ordering
- cover media
- archive and delete

## Non-goals

- forced narrative
- AI-authored life story presented as truth
- duplicate memory storage
- automatic public sharing

## Source of truth

A Shared Chapter references authoritative Memories.

Deleting a chapter does not delete its memories by default.

## Creation paths

- manual
- from selected memories
- from Person
- from Group
- AI suggestion requiring approval

## AI behavior

AI may suggest:

- chapter title
- summary
- candidate memories
- date range

The user confirms meaning and membership.

## States

- draft
- active
- archived
- no memories
- missing media
- AI suggestion pending
- invalidated source memory
- deleted

## Accessibility

- chapter title heading
- memory ordering understandable
- drag alternatives
- AI-generated labels explicit
- media descriptions

## Acceptance scenarios

- create chapter manually
- accept and edit AI suggestion
- remove memory without deleting source
- delete chapter while preserving memories
- one memory can appear in approved multiple chapters
- stale source handled safely

## Open decisions

- whether multiple chapter membership ships in V1
- ordering behavior
- cover behavior
- exact AI suggestion trigger
