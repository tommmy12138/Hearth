# Groups and Group Memories

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Partially built in the browser prototype
**Owner approval:** Current prototype slice approved; broader Group scope still requires approval
**Last reviewed:** 2026-08-03

## Current prototype boundary

Hearth now has one versioned, local Group source of truth with explicit Person membership. A Group can be created during onboarding, then created, edited, or archived from My Folks. Relationship categories remain separate, and membership never grants access or notifies anyone.

Group-backed planning, Group profiles, covers, and direct Group associations on plans and memories remain proposed. Existing group-plan and Group Memory participant snapshots have not been silently migrated into the Group store.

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
