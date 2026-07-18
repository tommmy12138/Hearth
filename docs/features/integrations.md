# Integrations and Permissions

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

The user can connect Contacts, Calendar, Photos/video, notifications, and approved AI services with clear value, limited access, and safe fallback.

## Scope

- permission explainers
- Contacts
- Calendar
- Photos/video
- notifications
- AI service state
- denied, limited, revoked, unavailable, and error states
- management in You

## Non-goals

- bulk contact upload
- hidden Calendar writes
- automatic media collection
- manipulative permission prompts
- integration-required core usability

## State model

Every integration supports:

- not requested
- authorized
- limited where applicable
- denied
- revoked
- unavailable
- error
- reconnecting

## Contacts

- user selects specific people
- manual add remains available
- external fields do not overwrite Hearth context silently
- unlink preserves Hearth data

## Calendar

- minimum useful context
- exact read/write scope requires approval
- event write requires explicit confirmation
- plan survives Calendar failure

## Photos and video

- request at add-media moment
- support limited selection
- preserve text on media failure
- explain app-owned versus external media

## Notifications

- permission separate from reminder intention
- lock-screen privacy considered
- failure does not delete plan

## AI service

- explain where AI is used
- preserve fallback
- allow user controls
- privacy boundary documented

## Acceptance scenarios

- decline every permission and still use core app
- authorize then revoke
- limited Photos access
- stale Contact
- Calendar unavailable
- notification scheduling failure
- AI unavailable

## Open decisions

- Calendar write scope
- app-owned media policy
- AI provider
- exact integration settings layout
