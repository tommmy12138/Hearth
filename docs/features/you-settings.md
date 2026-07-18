# You and Settings

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

The user can understand and control Hearth’s permissions, integrations, AI, notifications, appearance, privacy, data ownership, and recovery behavior.

## Scope

- profile or app identity where approved
- Contacts
- Calendar
- Photos/video
- notifications
- AI controls
- appearance
- privacy
- export
- backup and restore
- deletion
- recommendation preferences
- Hearth Gathering schedule

## Non-goals

- technical control panel
- settings that do not match actual behavior
- hidden data controls
- manipulative defaults

## Information architecture

Group settings by user goal:

- Connections
- Intelligence
- Reminders
- Appearance
- Privacy and Data
- Support and About

Exact grouping remains open.

## Integration rows

Must distinguish:

- not requested
- connected
- limited
- denied
- revoked
- unavailable
- error

## Data controls

Provide clear entry to:

- export
- backup
- restore
- delete data
- unlink integrations
- inspect AI usage where approved

## Accessibility

- native controls
- value announced
- large text reflow
- destructive actions separated
- consequences explicit

## Acceptance scenarios

- connect and disconnect Calendar
- revoke permission externally and return
- change appearance
- disable AI category
- export or backup when implemented
- delete with clear consequence
- no stale toggle state

## Open decisions

- account/profile presence
- exact appearance options
- backup provider
- support links
