# Hearth Prototype Traceability Matrix

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Archived 2026-08-19 — went stale against files that no longer exist. `docs/FEATURE-MAP.md` was explicitly created as its replacement. Kept for history; do not read as current.
**Last reviewed:** 2026-07-17

This matrix is the required mechanism for proving that no validated legacy capability disappears.

The current browser repository is now available. Entries must be verified against `index.html`, `css/styles.css`, and `js/app.js` before they are considered complete.

## Required columns

| Source file | Screen / element | Current behavior | User value | Known defect | Classification | Target feature spec | Target component | Domain entity/service | Acceptance evidence | Approval |
|---|---|---|---|---|---|---|---|---|---|---|

## Known starting entries

| Source file | Screen / element | Current behavior | User value | Known defect | Classification | Target feature spec | Target component | Domain entity/service | Acceptance evidence | Approval |
|---|---|---|---|---|---|---|---|---|---|---|
| Hearth_v7_calendar.html | Calendar week-ahead context | Shows upcoming week context during planning | Helps realistic planning | Exact read/write behavior unclear | Preserve outcome and redesign | integrations.md, planning.md | Calendar context panel | CalendarService, Plan | Pending | Proposed |
| Hearth_v7_calendar.html | Settings integrations | Calendar, Contacts, Photos controls | User control | Legacy on/off model may hide limited/revoked states | Preserve outcome and redesign | you-settings.md, integrations.md | Integration row | Integration state | Pending | Proposed |
| Hearth_Tales_RitualEvening.html | Individual Memory Books | Person-centered memory collection | Core relationship continuity | IA and naming need refinement | Preserve outcome and redesign | memory-book.md | Memory Book header/list | Person, Memory | Pending | Proposed |
| Hearth_Tales_RitualEvening.html | Tales recent memories | Browse recent memories | Rediscovery | Risk of feed behavior | Preserve outcome and redesign | tales.md | Tales section | Memory query | Pending | Proposed |
| Hearth_Tales_RitualEvening.html | Circle books | Group-oriented memory collection | Shared relational memory | Term obsolete | Merge into Group Memories | groups.md | Group Memory card | Group, Memory | Pending | Approved terminology |
| Hearth_Tales_RitualEvening.html | Shared Chapters | Narrative memory grouping | Continuity across people/time | Exact model unresolved | Preserve outcome and redesign | shared-chapters.md | Shared Chapter card | Chapter, Memory | Pending | Proposed |
| Legacy focused planning | Swipe right | Plan for person | Fast planning | Gesture-only risk | Preserve outcome and redesign | tending.md, planning.md | Focused-person card | Recommendation, Plan | Pending | Approved meaning |
| Legacy focused planning | Swipe left | Skip current person | Reduce pressure | Dating-app rejection semantics | Preserve meaning as Not this week | tending.md | Focused-person card | Recommendation feedback | Pending | Approved meaning |
| Legacy completion | Full-screen affirmation | Affirms weekly commitment | Emotional closure | Could be slow or theatrical | Preserve outcome and redesign | hearth-gathering.md | Full-screen affirmation | Gathering session | Pending | Proposed |
| Legacy branding | Yellow circular placeholder | Decorative spark substitute | None unique | Explicitly disliked | Reject | design-system.md | Hearth spark | N/A | Approved rejection | Approved |

## Completion procedure

1. Search every current prototype source file.
2. Enumerate every screen, route, modal, sheet, action, state, and persistent field.
3. Add each item to this matrix.
4. Classify it.
5. Link it to a target feature spec and component.
6. Define acceptance evidence.
7. Obtain approval for defer, reject, and obsolete classifications.
8. Do not begin destructive legacy removal until the matrix is reviewed.

## Current limitation

This document remains incomplete until every current product-visible screen, action, state, and persistent field has executable acceptance evidence.
