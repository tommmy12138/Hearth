# My Folks and People

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation feature specification  
**Last reviewed:** 2026-07-17

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user can intentionally maintain a small set of people who matter, understand each person’s context, and reach that person’s plans and Individual Memory Book.

## Scope

- My Folks home
- manual person creation
- Contacts-assisted selection
- person profile
- edit
- archive or remove
- important dates
- relationship context
- recommendation preferences
- Individual Memory Book entry
- groups and Shared Chapters associations

## My Folks home

Should support:

- clear people list
- search
- add person
- meaningful but restrained context
- empty state
- duplicate handling
- archived-state access if approved

Avoid metrics and ranking.

## Person profile

The profile may contain:

- identity
- relationship label
- Reach out now
- active plans
- important dates
- relevant context
- recent memories
- Memory Book
- groups
- Shared Chapters
- recommendation controls

The information architecture may improve substantially over the legacy profile.

## Creation

Manual creation requires only a name.

Contacts-assisted creation:

- user selects a specific Contact
- user reviews imported fields
- Hearth creates its own Person
- external linkage remains optional and reversible

## Removal

Exact semantics remain unresolved.

The flow must explain consequences for memories, plans, groups, and chapters.

## Accessibility

- clear heading structure
- searchable person picker
- 44-point actions
- no color-only identity
- full names recoverable
- VoiceOver custom actions where useful

## Acceptance criteria

- no bulk import
- no duplicate active Contact linkage
- person remains usable without Contacts
- unlink does not delete Hearth context
- profile and Memory Book use authoritative shared data
- removal is explicit
