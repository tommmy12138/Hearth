# Groups and Group Memories

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Partially built in the browser prototype
**Owner approval:** Current prototype slice approved, including conversational groups (2026-09-22); broader Group scope still requires approval
**Last reviewed:** 2026-09-22

## Current prototype boundary

Hearth has one versioned, local Group source of truth with explicit Person membership, held by `js/domain/person-groups.js`. A group needs only a name, and a name is one group: case, spacing, a leading "my" and a trailing plural do not make a second one. Membership keeps its history — removal closes a membership rather than erasing it — and adding someone already in a group writes nothing.

Groups are reached two ways:

- **By conversation** — "add Jake to my Startup Network", "put Sarah in Investors and Startup Network", "who is in my Startup Network?", "what groups is Daniel in?", "remove Jake from Cofounder Prospects", "create a group called BYU Strategy People", rename, and delete (which waits for the user's approval in Hearth). A name that could be several people writes nothing and is asked about; Hearth holds the request until the answer. Someone Hearth does not hold is started as a Hearth-native person first, through the one road that creates people.
- **In My Folks** — the group shelf shows each group with a count; a group opens on the people in it; Edit renames it, chooses who is in it, or deletes it. A person's page lists their groups.

Deleting a group asks once, then removes it: its name and who was in it are gone, its name is free, and no person is touched. In conversation, deleting waits for the user's approval in Hearth. Relationship categories remain separate, and membership never grants access or notifies anyone.

Group-backed planning, Group profiles, covers, and direct Group associations on plans and memories remain proposed. Existing group-plan and Group Memory participant snapshots have not been silently migrated into the Group store. A group holds people, not notes: what the user says about someone they grouped is kept in life context and commitments, the way it is for anyone.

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
- whether a deleted group should ever be restorable (today it is not; deleting asks first)
- historical membership snapshot
