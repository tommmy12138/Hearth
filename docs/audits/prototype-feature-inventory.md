# Hearth Prototype Feature Inventory

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Archived 2026-08-19 — a July 2026 point-in-time inventory that never completed. `docs/FEATURE-MAP.md` replaced it and is the only evidence a capability exists. Kept for history; do not read as current.
**Last reviewed:** 2026-07-17

## Purpose

This inventory records capabilities and patterns identified across the Hearth prototype and approved discussions. It prevents silent feature loss while allowing substantial redesign.

## Classification values

- Preserve outcome and redesign
- Preserve as-is only if still best
- Merge
- Defer with explicit approval
- Reject
- Obsolete duplicate
- Unresolved

## Product areas

| Capability | Classification | Notes |
|---|---|---|
| Hearth home | Preserve outcome and redesign | Present-tense emotional home, not a dashboard. |
| Tending | Preserve outcome and redesign | Recommendations, plans, reminders, action. |
| My Folks | Preserve outcome and redesign | Intentional people set. |
| Tales | Preserve outcome and redesign | Living-memory library, not an infinite feed. |
| You | Preserve outcome and redesign | Settings, integrations, privacy, data controls. |
| Persistent bottom navigation | Unresolved | Responsibility must remain accessible; exact tabs may change. |
| Signature central Hearth spark | Unresolved | Preserve brand identity; navigation role may change. |

## People

| Capability | Classification | Notes |
|---|---|---|
| Manual person creation | Preserve outcome and redesign | Required fallback. |
| Contacts-assisted selection | Preserve outcome and redesign | Specific selection, no bulk import. |
| Person profile | Preserve outcome and redesign | Improve information architecture. |
| Relationship label | Preserve outcome and redesign | Optional. |
| Important dates | Preserve outcome and redesign | Support partial dates and provenance. |
| Context notes | Preserve outcome and redesign | Avoid dossier behavior. |
| Recommendation mute/preferences | Preserve outcome and redesign | User control. |
| Relationship scoring | Reject | No worth or health scores. |

## Memory

| Capability | Classification | Notes |
|---|---|---|
| Individual Memory Book | Preserve outcome and redesign | Core pillar. |
| Tales People’s Books | Preserve outcome and redesign | Query/view over same memory system. |
| Recent Memories | Preserve outcome and redesign | Avoid feed optimization. |
| Group Memories | Preserve outcome and redesign | Approved term replaces Circle Book. |
| Shared Chapters | Preserve outcome and redesign | User-approved narrative meaning. |
| Text memories | Preserve outcome and redesign | Required. |
| Photos | Preserve outcome and redesign | Required capability; permission optional. |
| Video | Preserve outcome and redesign | Required capability; first-release limits unresolved. |
| Voice capture / Tell the Hearth | Preserve outcome and redesign | Recording and editable transcription. |
| Search | Preserve outcome and redesign | People, memories, groups, chapters. |
| Calendar-style memory view | Unresolved | Validate actual user value before preserving. |
| Memory statistics | Reject or redesign | No gamified counts as primary value. |

## Tending and planning

| Capability | Classification | Notes |
|---|---|---|
| Single focused person card | Preserve outcome and redesign | One decision at a time. |
| Swipe right to plan | Preserve outcome and redesign | Accessible alternative required. |
| Swipe left as Not this week | Preserve outcome and redesign | Neutral, not rejection. |
| Reach out now | Preserve outcome and redesign | No automatic sending. |
| Why this suggestion | Preserve outcome and redesign | Required explainability. |
| Plan creation | Preserve outcome and redesign | Person/group, action, timing, reminder. |
| Plan editing | Preserve outcome and redesign | Required. |
| Reschedule | Preserve outcome and redesign | No guilt. |
| Completion | Preserve outcome and redesign | External launch is not completion. |
| Group planning | Preserve outcome and redesign | Core intended capability. |
| Dating-app rejection visuals | Reject | Wrong emotional semantics. |
| Overdue backlog | Reject | Relationships are not tasks. |

## Hearth Gathering

| Capability | Classification | Notes |
|---|---|---|
| Weekly look-back and plan-forward | Preserve outcome and redesign | Avoid “weekly ritual.” |
| Arrive / look back / notice / choose / plan / review / finish | Preserve conceptual flow | Not necessarily separate screens. |
| Prior-plan review | Preserve outcome and redesign | Complete, carry, reschedule, release. |
| Focused choosing | Preserve outcome and redesign | Accessible. |
| Final review | Preserve outcome and redesign | Editable. |
| Full-screen affirmation | Preserve outcome and redesign | Brief, grounded, dismissible. |
| Hearth Evening name | Obsolete duplicate | Replaced by Hearth Gathering. |
| Rigid numbered stepper | Reject unless evidence supports | Can feel like a form. |

## Integrations

| Capability | Classification | Notes |
|---|---|---|
| Contacts | Preserve outcome and redesign | Capability required; permission optional. |
| Calendar context | Preserve outcome and redesign | Exact read/write boundary unresolved. |
| Calendar settings in You | Preserve outcome and redesign | One-time activation behavior. |
| Photos/video permission | Preserve outcome and redesign | Request in context. |
| Notifications | Preserve outcome and redesign | Promise, follow-up, Gathering, important dates. |
| AI | Preserve outcome and redesign | Required bounded intelligence layer. |
| Backup, restore, export | Preserve intended capability | Exact implementation unresolved. |

## AI

| Capability | Classification | Notes |
|---|---|---|
| Memory organization | Preserve outcome and redesign | User correction and provenance. |
| Important-date extraction | Preserve outcome and redesign | Confirmation required. |
| Promise extraction | Preserve outcome and redesign | Suggestion, not fact. |
| Recommendation assistance | Preserve outcome and redesign | Deterministic safeguards. |
| Outreach ideas | Preserve outcome and redesign | Editable; no auto-send. |
| Shared Chapter suggestion | Preserve outcome and redesign | User approves narrative. |
| AI chat as main product | Reject | Intelligence should be embedded in product jobs. |
| AI moral authority | Reject | No claims about relationship duty or worth. |

## Visual and interaction patterns

| Pattern | Classification | Notes |
|---|---|---|
| Warm emotional character | Preserve outcome and improve | Not exact palette lock. |
| Ember/gold identity | Preserve as exploration anchor | Production colors may change. |
| Editorial serif + functional sans | Preserve as hypothesis | Native font decision unresolved. |
| Warm Light and Dark Mode | Preserve outcome and improve | Both first-class. |
| Hearth spark | Preserve brand outcome and redesign if better | One approved geometry. |
| Rounded cards | Merge and reduce | Prototype overuses one-off cards. |
| Heavy CSS one-off values | Reject | Replace with semantic system. |
| Hover behavior | Reject for iOS dependency | Prototype-only at most. |
| Generic yellow circle | Reject | Explicitly disliked. |
| Smooth deliberate motion | Preserve outcome and improve | No forced slowness. |
| Confetti/gamification | Reject | Emotionally wrong. |

## Required follow-up

Before implementation, each screen and interaction in the current prototype should be mapped to:

- approved product responsibility
- domain entities
- target feature spec
- target component
- preserve/redesign/merge/defer/reject status
- acceptance evidence

Silence is not a product decision.
