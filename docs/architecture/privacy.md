# Hearth Privacy Architecture

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Privacy and sensitive-data source of truth  
**Last reviewed:** 2026-07-17

## Purpose

This document defines how Hearth minimizes, stores, processes, explains, and deletes intimate relationship data.


## Legacy reference standard

The legacy Hearth prototype is evidence of prior learning, not a required blueprint or design ceiling.

Preserve validated user value and approved capabilities. Improve or replace legacy implementation, layout, interaction, language, architecture, and visual treatment when a better solution improves clarity, accessibility, privacy, native iOS behavior, maintainability, performance, or product coherence.

No validated capability may disappear silently. Every legacy behavior must be intentionally preserved, redesigned, merged, deferred, rejected, or classified as an obsolete duplicate.


## Privacy principle

Hearth should know only what is necessary to provide user-approved value.

Intimacy is not permission for unlimited collection.

## Sensitive data

Treat as sensitive:

- people and contact linkage
- relationship context
- memories
- promises
- plans
- important dates
- group associations
- Shared Chapters
- photos, video, and audio
- voice transcriptions
- AI prompts and outputs
- Calendar-derived context
- notification contents

## Data minimization

For every field or integration, document:

- purpose
- source
- necessity
- retention
- storage
- processing location
- deletion
- export
- user control

Do not collect information merely because it may be useful later.

## Permission model

A product capability may be required while individual permission remains optional.

Request access:

- at the moment of value
- after a clear explanation
- with a usable decline path
- with limited-access support
- with revocation recovery

## Contacts

Hearth should let users select specific people.

Do not:

- bulk import by default
- upload the address book without explicit approved need
- treat all contacts as Hearth people
- overwrite Hearth context silently

## Calendar

Use the minimum event detail needed for approved context.

Avoid retaining unrelated titles, descriptions, attendees, or locations.

Calendar write actions require explicit user approval.

## Photos and video

Request media access in context.

Prefer limited selection where practical.

Document whether Hearth stores an app-owned copy or external reference.

## AI processing

Before AI processes sensitive data, define:

- exact task
- minimum input
- provider
- transmission
- retention
- redaction
- output storage
- user correction
- fallback
- opt-out

Do not send an entire relationship history when a smaller excerpt is sufficient.

## Local and remote processing

Prefer local processing when it provides adequate quality and reliability.

Remote processing requires a documented privacy boundary.

## Logging

Never log intimate content by default.

Prohibited logs include:

- full memory text
- personal notes
- Contact details
- media content
- full AI prompts
- private Calendar detail

Use identifiers, categories, and redacted diagnostics.

## Analytics

Analytics should measure flow and reliability, not relationship content.

Allowed examples:

- plan-created event
- permission-declined event
- memory-save failure category
- Gathering completed

Avoid names, message content, memory text, and sensitive metadata.

## Notifications

Notification content may appear on a lock screen.

Default copy should avoid exposing sensitive relationship detail.

Allow privacy-conscious notification previews where appropriate.

## Data access and correction

Users must be able to:

- view meaningful stored data
- correct it
- unlink integrations
- delete it
- export it
- understand AI-derived versus user-authored content

## Deletion

Deletion behavior must cover:

- local entities
- media
- search indexes
- AI artifacts
- remote data
- backups
- external references
- analytics identifiers where applicable

No dark patterns.

## Sharing

Hearth is private by default.

Group association does not imply sharing with those people.

Any future collaborative sharing requires a separate consent and access-control architecture.

## Security

Use platform protections and secure transport.

Secrets must not be embedded in client source or logs.

Sensitive files should receive appropriate file protection.

## Threats to consider

- lost device
- shoulder surfing
- lock-screen notifications
- malicious deep links
- insecure backups
- AI-provider retention
- analytics leakage
- stale media references
- account takeover if accounts are added
- accidental export sharing

## Privacy review gate

A feature involving new data requires:

- data-flow diagram
- data inventory
- permission analysis
- retention decision
- deletion behavior
- AI eligibility
- logging review
- user-facing explanation
- test plan

## Open decisions

- account model
- cloud sync
- backend
- AI provider
- encryption beyond defaults
- export encryption
- backup location
- collaboration
- analytics provider
- retention periods

## Final rule

> Hearth should earn trust by making its intelligence legible, limited, and controlled by the user.
