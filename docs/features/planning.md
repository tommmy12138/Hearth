# Planning

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation feature specification  
**Last reviewed:** 2026-07-17

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user can turn care into a realistic intention with the least detail necessary.

## Plan model

A plan includes:

- person or group
- action
- timing
- optional reminder
- optional note
- optional Calendar behavior

## Creation

Entry points may include:

- focused recommendation
- person profile
- group
- Hearth Gathering
- existing memory
- Reach out now follow-up

## Timing

Support:

- no exact date
- today
- tomorrow
- this week
- date only
- exact time
- Calendar-assisted suggestion

Do not force precision.

## Calendar

Calendar context may help avoid conflicts.

Writing an event requires explicit confirmation.

Calendar failure must not delete the Hearth plan.

## Reminders

Reminder intention is separate from platform scheduling.

If notification permission is denied, the plan remains active and the user receives an honest explanation.

## Editing

The user can:

- change action
- change target where safe
- change timing
- add or remove reminder
- reschedule
- cancel
- correct completion

## Group planning

A group plan identifies current members but preserves historical meaning if membership changes.

## Acceptance criteria

- short default form
- input survives interruption
- duplicate creation is prevented
- exact timing is optional
- Calendar write is explicit
- reminder failure is recoverable
- status transitions are valid
