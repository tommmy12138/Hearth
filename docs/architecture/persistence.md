# Hearth Persistence

> **Future-native planning only:** This document does not govern the current implementation's localStorage and backup behavior until its architecture is approved and migrated.

**Status:** Proposed foundation  
**Authority:** Persistence and data-durability source of truth  
**Last reviewed:** 2026-07-17

## Purpose

This document defines persistence requirements, repository behavior, migrations, backup, restore, export, media durability, and failure recovery.


## Legacy reference standard

The legacy Hearth prototype is evidence of prior learning, not a required blueprint or design ceiling.

Preserve validated user value and approved capabilities. Improve or replace legacy implementation, layout, interaction, language, architecture, and visual treatment when a better solution improves clarity, accessibility, privacy, native iOS behavior, maintainability, performance, or product coherence.

No validated capability may disappear silently. Every legacy behavior must be intentionally preserved, redesigned, merged, deferred, rejected, or classified as an obsolete duplicate.


## Persistence goals

Hearth must protect intimate, user-owned data from:

- accidental loss
- duplicate records
- partial writes
- corrupt migrations
- stale external references
- silent overwrite
- AI failure
- permission changes
- app termination during save

## Persistence model

Persist authoritative domain entities through repositories:

- people
- memories
- plans
- groups
- Shared Chapters
- settings
- integration preferences
- accepted AI artifacts
- reminder intentions
- Gathering sessions when recovery requires them

Derived presentation state should normally be recalculated.

## Technology selection criteria

The persistence technology must support:

- typed relationships
- migrations
- transactions
- offline-first use
- query performance
- media references
- unit and integration tests
- export
- backup
- corruption handling
- future synchronization if approved

The final framework remains unresolved.

## Repository contract

Repositories must provide domain-oriented operations, not raw table access.

They must define:

- create
- read
- query
- update
- archive
- delete
- transactional changes
- observation
- migration support
- test implementation

## Save semantics

User-authored text must not disappear because media, AI, Calendar, or notification work failed.

For multi-part operations:

1. validate local domain intent
2. save authoritative local state
3. perform optional external work
4. record external result
5. surface recoverable failure without rolling back unrelated success

Exceptions require an explicit transaction design.

## Transactions

Use atomic operations for:

- Person deletion and relationship updates
- Group membership changes
- Memory association edits
- Shared Chapter ordering
- Plan state transitions
- migration steps
- restore

## Draft persistence

Define recovery for:

- memory drafts
- plan drafts
- chapter drafts
- Gathering sessions
- onboarding

Drafts should have:

- owner
- last-updated time
- version
- expiration policy
- cancellation behavior
- merge behavior

## Media storage

Media must distinguish:

- source Photo Library asset
- app-managed copy
- thumbnail
- export copy
- remote copy if approved

External identifiers alone are not durable enough for irreplaceable memories unless the product accepts loss risk explicitly.

Media strategy must define compression, thumbnails, checksums, unavailable assets, cleanup, and deletion.

## Schema versioning

Every persisted model has a version.

Every migration includes:

- source and target versions
- mapping
- defaults
- validation
- failure handling
- rollback or safe-stop strategy
- tests using representative data

Never ship an untested destructive migration.

## Corruption recovery

The app must:

- detect unreadable storage where possible
- avoid overwriting recoverable data
- preserve diagnostic metadata without intimate content
- offer retry or recovery
- support restore if available
- communicate honestly

## Backup

Backup is a required product capability, though the exact mechanism is unresolved.

The design must define:

- what is included
- media behavior
- encryption
- version manifest
- completion verification
- retention
- restoration
- incompatible versions

## Restore

Restore must:

- validate package integrity
- preview consequences where useful
- prevent duplicates
- preserve provenance
- support transactional import
- report skipped or unsupported records
- leave existing data safe on failure

## Export

Export should support user ownership, portability, and inspection.

The final format remains unresolved, but should consider:

- human-readable data
- machine-readable manifest
- media
- timestamps
- associations
- AI provenance
- versioning
- privacy warning

## Synchronization

Cloud sync is unresolved.

If approved, it must define:

- identity
- conflict resolution
- deletion propagation
- offline edits
- media upload
- encryption
- account removal
- multi-device consistency

Do not build sync abstractions prematurely.

## External references

Contacts, Calendar, Photo Library, and notification identifiers must be treated as external references that can become stale.

The app must preserve Hearth-owned meaning when a reference disappears.

## Testing

Persistence testing must cover:

- CRUD
- transactions
- duplicate prevention
- migration
- failed migration
- media loss
- stale references
- app termination mid-operation
- backup
- restore
- export
- deletion
- large datasets
- privacy-sensitive logs

## Open decisions

- SwiftData, Core Data, or approved alternative
- local-only versus cloud
- media copying policy
- backup destination
- export format
- recovery window
- encryption beyond platform defaults
- legacy prototype migration

## Final rule

> A user should never lose a meaningful Hearth memory because an optional integration, AI task, animation, or implementation detail failed.
