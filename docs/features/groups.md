# Groups and Group Memories

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Proposed  
**Owner approval:** Required  
**Last reviewed:** 2026-07-17

## Governing decisions

- PD-008 Group Memory
- PD-024 Group capability
- PD-042 One authoritative memory system

## Outcome

The user can organize meaningful people into a group, plan for them together, and preserve memories involving them without implying public sharing or access.

## Scope

- create and edit Group
- select members
- group profile
- group plans
- Group Memories
- Shared Chapter associations
- archive or delete

## Non-goals

- shared account
- social group chat
- automatic access for members
- duplicate person records
- forced group categorization

## Source of truth

A Group owns membership and associations.

A Group Memory is an authoritative Memory associated with multiple people and optionally a Group.

## Membership

Membership changes must preserve historical memory meaning.

Removing a current member must not silently erase them from past memories.

## Group planning

A group plan targets the Group and records the relevant member context at creation where needed for historical integrity.

## States

- no groups
- empty group
- active group
- archived group
- missing member
- duplicate member attempt
- failed plan
- failed memory media
- deleted group

## Privacy

Group association does not imply sharing with group members.

Future collaboration requires separate architecture and consent.

## Acceptance scenarios

- create group from existing people
- duplicate membership prevented
- create group plan
- create Group Memory
- remove member without corrupting history
- delete group without deleting people
- source memories remain after group deletion according to approved rules

## Open decisions

- group cover
- group categories
- deletion semantics
- historical membership snapshot
