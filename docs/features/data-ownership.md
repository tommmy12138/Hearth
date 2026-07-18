# Data Ownership, Backup, Restore, and Export

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Outcome

The user can trust that meaningful Hearth data is durable, inspectable, portable, correctable, and deletable.

## Scope

- access
- correction
- deletion
- backup
- restore
- export
- media inclusion
- versioning
- migration
- failure recovery

## Non-goals

- proprietary lock-in
- opaque backup
- silent partial restore
- deletion that leaves unexplained copies

## Backup

Define:

- included entities
- media
- encryption
- manifest
- version
- destination
- retention
- completion verification

## Restore

Must:

- validate integrity
- avoid duplicates
- preserve provenance
- be transactional
- report skipped items
- leave current data safe on failure

## Export

Should include:

- human-readable representation
- machine-readable manifest
- associations
- timestamps
- media where approved
- AI provenance
- version information

## Deletion

Must address:

- local data
- remote data
- media
- search indexes
- AI artifacts
- backups
- external references

## Accessibility and privacy

Data controls must be discoverable, understandable, and accessible.

Exports require privacy warnings because files may contain intimate content.

## Acceptance scenarios

- successful backup
- failed backup with safe state
- restore into empty app
- restore with duplicates
- corrupt package
- export without media
- delete data
- revoke integration without deleting Hearth data

## Open decisions

- format
- encryption
- destination
- cloud sync
- recovery window
