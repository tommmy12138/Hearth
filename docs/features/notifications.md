# Notifications and Reminders

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

Notifications help the user remember an intention without exposing sensitive details, creating guilt, or becoming retention marketing.

**A notification is one channel, not the output of Hearth's intelligence.** When Hearth notices something that may deserve attention, sending a notification is one of the things it may choose — alongside saying nothing, holding it until the user next talks to Hearth, updating context quietly, raising it in Tending, or including it in the next Gathering. Silence is frequently the right answer. Do not build logic that assumes a detected condition becomes a notification. See `docs/VISION.md` and `docs/architecture/life-model.md` §14.

## Notification categories

- plan reminder
- promise or follow-up reminder
- Hearth Gathering reminder
- important-date reminder

## Non-goals

- marketing notifications
- urgency manipulation
- relationship warning
- streaks
- public lock-screen disclosure of intimate context

## Reminder intention

The user’s desired reminder is authoritative.

Platform scheduling is an external implementation result.

## Copy

Use specific, gentle language.

Avoid:

- overdue
- neglected
- falling behind
- last chance
- relationship warning

## Privacy

Default lock-screen copy should minimize intimate details.

Allow more private preview behavior where supported.

## Deep links

Open the correct plan, person, Gathering, or important-date context.

Handle stale and deleted objects safely.

## States

- permission not requested
- denied
- authorized
- scheduled
- delivered where known
- failed
- canceled
- stale
- revoked

## Acceptance scenarios

- create reminder with permission
- create plan when permission denied
- revoke permission after scheduling
- stale deep link
- edit plan timing and reschedule notification
- cancel plan and remove notification
- repeated save does not duplicate requests

## Open decisions

- default notification detail
- quiet hours
- recurring Gathering schedule
- notification grouping
