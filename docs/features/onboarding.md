# Hearth Onboarding

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation feature specification  
**Last reviewed:** 2026-07-17

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user understands Hearth, adds at least one meaningful person or intentionally continues without doing so, and reaches a usable product state without surrendering unnecessary data.

## Principles

- demonstrate value quickly
- ask only what is needed
- permissions are contextual and optional
- no survey-heavy setup
- manual entry always works
- “add people later” remains clear
- preserve dignity if the user is not ready to choose someone

## Recommended flow

1. Welcome and product promise.
2. Explain that Hearth begins with people who matter.
3. Add one person manually or from Contacts.
4. Optionally add basic relationship context.
5. Explain the first useful action.
6. Request only the permission needed for that action.
7. Enter Hearth or Tending with a meaningful next step.

The exact number of screens is not fixed.

## Required states

- first launch
- returning incomplete user
- no Contacts permission
- limited Contacts
- duplicate contact
- manual person
- user skips
- permission denied
- interrupted
- restored draft
- error

## Permissions

Contacts, Calendar, Photos, video, notifications, and AI should not be front-loaded as a wall of prompts.

Each explainer states value, access, optionality, and fallback.

## Accessibility

- full VoiceOver path
- large Dynamic Type
- persistent labels
- no gesture-only action
- focus restoration after system prompt
- clear skip behavior

## Analytics

Measure flow completion and permission outcomes without names or relationship content.

## Acceptance criteria

- user can complete without Contacts
- user can add a person manually
- user can skip and recover later
- no permission request lacks context
- interrupted onboarding resumes coherently
- no duplicate person is silently created
- first destination provides clear value

## Open decisions

- exact welcome copy
- whether Calendar appears during onboarding
- whether AI explanation appears during onboarding
- exact first destination
