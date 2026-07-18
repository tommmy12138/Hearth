# Notifications and Reminders

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

Notifications help the user remember an intention without exposing sensitive details, creating guilt, or becoming retention marketing.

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
