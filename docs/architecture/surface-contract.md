# The Surface Contract

**Status:** Approved current-product authority
**Authority:** Source of truth for where each canonical store is written, read, displayed, and corrected.
**Applies to:** The current browser implementation. `architecture/life-model.md` owns the concepts; this owns where they surface.
**Last reviewed:** 2026-08-19

---

## What this document is for

On 2026-08-16 Hearth gained the ability to keep what it was told: facts, preferences, life
events, memories, intentions, heard in conversation and written to a canonical store with
provenance and correction. It was built, unit-tested, whitelisted for the agent, and
documented in three places as visible on the person's page.

It was rendered into `#details`, an element that had carried `display:none` since the first
prototype commit. Nobody ever saw a single note. The user could not check what Hearth
believed, could not correct it, and — when a live model eventually arrived — its judgment
about what to keep would have been invisible to the person evaluating it.

Nothing failed. Every test passed. Three documents were confidently wrong.

That is the failure this file exists to prevent. **A store with no surface is a store the
user cannot correct, and a capability that reaches no screen has not shipped.** Adding a row
here is part of adding a store.

---

## How to read a row

- **Written by** — every path that can create or change a record. If a model can write it, that is named.
- **Read by** — what consumes it, including agent tools.
- **Visible at** — the surfaces a user actually sees it on. **"Nowhere" is a finding, not a row.**
- **Backup** — its disposition in `HEARTH_STORAGE_INVENTORY` (`js/app.js`).
- **Correction** — how a user changes it when Hearth is wrong.

---

## Life context — `hearth_life_context_v1`

Everything Hearth has been told about a person. Five kinds, provenance, validity window,
two-valued confidence, supersession. `js/domain/life-context.js`.

```text
Written by
  · agent tools — remember_life_context, correct_life_context (js/integrations/hearth-agent-bridge.js)
  · the user, through Put it right / Not true on the person context sheet
  · the user accepting an external-context proposal (js/integrations/external-context-ingestion.js),
    stamped sourceType 'external' with the message id in sourceId
  · nothing else. No screen writes here as a side effect, and nothing external writes here
    without somebody accepting it.

Read by
  · agent retrieval — get_person_context, search_hearth_context
  · the person cover — hearthPersonContextNotes() → renderBookCover()
  · the person context sheet — renderContext()
  · the opportunity projection — current() supplies the dated evidence it derives from
  · the development evaluator — renderKept() in js/integrations/conversation-surface.js

Visible at
  · Person → What Hearth remembers          up to 3 current notes, marked "you told Hearth"
  · Person → What Hearth remembers → See all  the complete current record
  · Person → What Hearth noticed            only where a current evidence note derives a surfaced opportunity
  · Writing to Hearth → What Hearth kept     every note incl. superseded, with metadata

Backup
  · canonical, person-scoped. Cleared on restore even when the file carries no replacement.

Correction
  · Put it right — records the corrected claim, then supersedes the original against it
  · Not true     — supersedes without a replacement
  · Neither deletes. current() drops superseded claims and observations older than three weeks.
```

**Two audiences, deliberately.** The person page is a calm summary capped at three notes; the
evaluator view is the whole store in its own vocabulary. A person's page that opens with
fourteen stored facts is a database report. An evaluation that can only see three of them
cannot grade a model.

---

## Opportunities — derived, no store

Current life-context evidence whose explicit date has become timely. Opportunities are a
read-only projection and have no storage key, schema, migration, backup entry, or independent
correction path. `js/domain/opportunity.js`.

```text
Derived by
  · createOpportunityProjection() over current life context, people, occurrences, and commitments
  · surfaced() applies the shared attention decision; background, resolved, expired, and discarded
    candidates never reach a user-facing surface

Read by
  · Tending — tendingOpportunities(), capped at 2
  · agent retrieval — get_current_opportunities, get_person_context
  · the person sheet — personOpportunities(personId), narrowed before its cap of 3

Visible at
  · Tending → What Hearth noticed
  · Person → What Hearth noticed

Backup
  · none. The projection is recomputed from canonical evidence on every read.

Correction
  · Through the evidence note's Person → What Hearth remembers → See all controls.
  · Put it right records a replacement and supersedes the original; Not true supersedes it.
  · The person-scoped projection refreshes after either succeeds, so corrected evidence cannot
    leave a stale visible opportunity behind.
```

---

## Occurrences — `hearth_occurrences_v1`

Plans and interactions. One canonical record for a planned life activity, and the only
honest answer to "when did I last see Ryan". `js/domain/occurrence.js`.

```text
Written by
  · the command layer (js/commands/hearth-commands.js) — every mutation, tap or agent
  · agent tools — propose_occurrence, propose_occurrence_change, record_interaction,
    commit_occurrence, cancel_occurrence (the last two confirmation_required)
  · js/domain/plan-bridge.js — joins every PLANS row to one occurrence, idempotently
  · confirming a commitment whose action was contact — one interaction, at most once
    (js/domain/commitment.js, recordCompletionInteraction)
  · an interaction the agent records as the doing of a known commitment, which carries that
    commitment's causal id so closing it later reuses the record rather than adding one
  · the user accepting an external-context plan proposal — always as a draft, so it is
    invisible to linkable() and can reach no calendar without the review it always had

Read by
  · agent tools — get_occurrence, get_recent_interactions, list_calendar_attention
  · the calendar surface and sync coordinator
  · Tending, through the PLANS projection the bridge keeps in step
  · the person sheet — personInteractions(personId) → interactions(personId, { limit: 3 })

Visible at
  · Tending           the plan cards
  · Calendar sheet    the event, where one is linked
  · Person → Plans    shared history, after a plan leaves Tending
  · Person → Interactions  up to 3 completed Occurrences, newest first

Backup
  · canonical, person-scoped.

Correction
  · Editing a plan in Tending, or in the calendar sheet where it has an event.
  · Occurrences are cancelled, never removed. The one exception is the sync coordinator
    confirming an event was deleted in Apple Calendar, which is the user letting the plan go.
```

---

## Commitments — `fireside_commitments`

Things the user said they would do. Four kinds; only `promise` carries an owed party. Each
record also carries `completionEffect` — whether doing the thing would be contact with that
person — decided when the commitment is created and read at completion.
`js/domain/commitment.js`.

```text
Written by
  · agent tools — create_commitment, complete_commitment, cancel_commitment
  · logCommitment() in js/app.js, after an outreach the user began (kind: follow_up)
  · the user accepting an external-context obligation — kind follow_up for a request somebody
    made, kind promise only where the message reports a promise the user themselves made

Read by
  · agent tools — get_open_commitments
  · maybeFollowUp() / hearthAskCommitment() — the Tending question
  · tendingCommitments() — the Tending list
  · buildGentleNotificationQueue() — reminders
  · the person sheet — personIntentions(personId) → unresolved({ personId, limit: 4 })

Visible at
  · Tending    up to 3 ripe commitments, as rows beside the plans
  · Tending    one at a time as a question, phrased by kind
  · Person → Intentions    up to 4 unresolved commitments involving that person, phrased by kind

Backup
  · canonical, person-scoped.

Correction
  · I did / Not yet / Let it go, phrased by kind. "Not yet" changes nothing at all.
  · Only follow_up is ever asked "how did it go" — the others have not happened yet.
```

**Completing a commitment does not by itself prove interpersonal contact.** Hearth records an
occurrence only when the completed action represents an actual interaction and the user
confirms it occurred — `completionEffect: interaction`, or the follow-up answer "We connected",
which is the user saying so. `non_interaction` and `unknown` close the commitment and change
nothing about the relationship, including the outreach clock. `unknown` is the default and is
what every record written before the field existed reads as.

**One commitment can produce at most one occurrence, and two occurrences are never merged for
being close together.** The occurrence carries the commitment's causal provenance — a derived
`mutationId` (`commitment-completion:<id>`) and a `sourceId` (`commitment:<id>`) — and that is
the whole of what identifies a duplicate. A double tap, a retry, a replay, and the UI and the
agent both closing one commitment all find the first record. An interaction the agent recorded
as the doing of that commitment is found too, because it carries the same `sourceId`. Nothing
else is deduplicated: a call at noon and a call at five with the same person are two records,
and so are a text and a call back half an hour later. Hearth would rather hold one conversation
twice, which the user can see, than fold two into one, which they cannot.

Whether they spoke and whether this particular write created the record are separate answers.
The outreach clock follows the first, so a completion that reuses an existing occurrence still
moves it.

---

## Memories — `fireside_memories_v1`

Meaningful experience, human-readable. `window.HearthMemories`.

```text
Written by
  · the Hearth review sheet (Keep / Edit / Let go)
  · agent tool — remember_life_context, memories[]
  · plan completion — a factual memory, then an optional enrichment

Read by
  · Tales, the Memory Book, the person cover's "Latest page"

Visible at
  · Tales → People / Recent / Groups / Shared
  · Person → Recent threads, and Open full book

Backup
  · canonical, person-scoped.

Correction
  · Edit through the memory detail. Enrichment updates the same record rather than adding one.
```

---

## The Journal — `hearth_journal_v1`

What the user wrote or said about a day. Stated provenance, supersession, no person scope.
`js/domain/journal.js`.

```text
Written by
  · the user, through Write about a day / Put it right in Tales → Journal
  · agent tool — write_journal_entry (js/integrations/hearth-agent-bridge.js)
  · the user accepting an external-context lived-event proposal, which is the only writer of
    `composed` (js/integrations/external-context-ingestion.js)
  · nothing else. No screen writes here as a side effect, and nothing composes an entry
    without somebody accepting it first.

Read by
  · the Tales Journal panel — renderTalesJournal() → composeDay()
  · agent retrieval — get_day, which composes the same day the same way
  · nothing else. No memory path reads or writes here.

Visible at
  · Tales → Journal    one card per day that holds anything, newest first:
                       what Hearth already had for it, then what the user wrote
  · Tales → Journal    a day with nothing is absent rather than empty, and looking creates nothing

Backup
  · canonical, not person-scoped — an entry belongs to a date rather than to anyone.
    Carried by a backup, cleared by Reset Hearth, cleared before a restore applies a file.

Correction
  · Put it right — records the corrected version, then supersedes the original against it
  · forget_moment — removes an entry written in a withdrawn conversational moment outright,
    and reinstates whatever that moment's correction had retired
  · Nothing deletes on the user's behalf. forDay() drops superseded versions.
```

**Three sources, and the record says which.** `written` is the user typing, `spoken` is Hearth
having heard them, `composed` is Hearth having assembled the words. The store refuses an entry
that does not say, and no tool takes provenance as an argument — Hearth stamps the channel it
knows it used. Nothing composes journal text on the user's behalf unprompted: the day view
assembles canonical records without generating a sentence, and the one writer of `composed` is
a lived event read out of an external message that a person then accepted (2026-09-06). Tales
labels it "Hearth put this together", and the entry carries the message id in `sourceId`, so
words Hearth assembled can never read back as words the user wrote.

**A day is composed, never stored twice.** `composeDay()` is a pure function over occurrences,
memories and entries. The panel and `get_day` both call it, so the screen and the model cannot
disagree about a Tuesday, and no projection of a day is kept anywhere.

---

## External context proposals — `hearth_external_context_v1`

What Hearth read somewhere else and has not been allowed to believe yet, plus the ledger of
which source items have been ingested. `js/domain/external-context.js`.

This store holds no truth about the user's life. It holds *candidate* truths and the answers a
person gave about them. Everything accepted leaves here and lands in one of the canonical
stores above, carrying `sourceType: 'external'` and the message it came from.

```text
Written by
  · the ingestion runtime (js/integrations/external-context-ingestion.js) — receive(), on every
    ingestion; markAccepted() and reject(), on a person's answer
  · nothing else. No agent tool reaches this store, and no screen writes to it as a side effect.

Read by
  · the ingestion runtime — pending(), find(), forItem(), ledger()
  · nothing else. There is deliberately no retrieval path over it: Hearth retrieves life
    context, and never makes the model search an archive of somebody's mail.

Visible at
  · Nowhere yet, and this is a stated gap rather than an oversight. The domain seam is
    complete — list pending, accept, reject — and a review surface is Phase 09's to place,
    alongside how Hearth raises what it has noticed at all. Until then the seam is reachable
    at `hearthExternalContext()` and nothing is accepted without a call that means yes.

Backup
  · canonical, person-scoped. Backed up, mirrored, cleared by Reset Hearth, and cleared before
    a restore applies an incoming file. Canonical because a dismissal is the user's own answer
    and losing it would make the same rejected proposal come back; person-scoped because a
    proposal names somebody by integer id, and a restored person #1 must not inherit the
    previous occupant's mail.

Correction
  · Reject — the proposal keeps its answer, and the same unchanged message never asks again
  · A materially changed source supersedes the pending readings it no longer supports and
    proposes the new one; an accepted proposal is never reached back through, because the
    record it created is real and correcting it belongs to the store that holds it
  · After acceptance, correction is the receiving store's own — a note supersedes, a plan is
    changed in Tending, a day is put right in the Journal
```

**Ambiguity is a state, not a lower score.** `acceptability()` refuses to let an ambiguous
reading become canonical at all, and refuses a proposal about somebody Hearth could not name.
"Dinner Thursday at 6" is held and shown and cannot be accepted, because six could be the
morning. That refusal is the reason an outside source is allowed to write here at all.

---

## Calendar links — `hearth_calendar_links_v1`

The external identity of a Hearth plan and its sync state. Ten states.
`js/domain/calendar-link.js`.

```text
Written by  · js/calendar/sync-coordinator.js, only through the command layer
Read by     · the calendar surface, list_calendar_attention, plan-bridge
Visible at  · Calendar sheet — as the event itself, and as a conflict where one exists
              Tending — indirectly, as whether a plan has a calendar affordance
Backup      · canonical
Correction  · resolve_calendar_conflict, unlink_calendar_event — both confirmation_required
```

---

## The self model — `hearth_self_v1`

Who Hearth is talking to: a name they chose, and sentences they have said about themselves.
No inferred profile. `js/domain/self-model.js`.

```text
Written by  · the first meeting (source: first_meeting)
              conversation, where the user talks about themselves
Read by     · the first meeting, to avoid asking what they have already answered (covers())
              personaForModel() — the user's name reaches the model each turn
Visible at  · the first meeting itself, as the conversation
              — no review surface yet. See "Known gaps" below.
Backup      · canonical
Correction  · forget(noteId) exists on the store; no user-facing path yet.
```

---

## The persona — `hearth_persona_v1`

The name the user gave their Hearth, and how they asked it to be with them.
`js/agent/hearth-persona.js`.

```text
Written by  · the first meeting
Read by     · personaForModel() → withPersona(), resolved per turn (typed) / at connect (voice)
Visible at  · You → the profile card shows the name Hearth answers to
Backup      · canonical
Correction  · renaming is not yet reachable outside the first meeting. See "Known gaps".
```

---

## People — `fireside_people`

The relationships Hearth holds. Distinct from identities, which live in the registry and are
not people. `js/domain/person-lifecycle.js` owns every crossing.

```text
Written by  · Add someone, the person editor, the contacts picker
              agent tools — promote_identity_to_person, add_hearth_person (both need a reason)
Read by     · essentially everything
Visible at  · My Folks, the person sheet, Tending, Tales, the Gathering
Backup      · canonical
Correction  · Edit their profile. Archive (demote) and restore keep the record and its history.
```

---

## The contacts index — `hearth_contact_directory_v1`

Names and normalized phone/email keys, so Hearth can work out who a mentioned name means.
**Not a roster.**

```text
Written by  · js/integrations/apple-contacts-provider.js, rebuilt when stale (12h)
Read by     · the identity registry — search_identities, resolve_person
Visible at  · nowhere, by design. Nobody in it appears in My Folks, Tales, Tending, a plan,
              a memory or a notification, and granting access creates no Hearth People.
Backup      · cache — excluded. A Hearth backup must never carry an address book into a file
              the user might send somewhere.
Correction  · withdraw access; the index is emptied immediately.
```

This is the one store whose "visible at: nowhere" is correct, and the reason is stated so it
reads as a decision rather than the bug at the top of this file.

---

## Known gaps

Named so a reader can tell a decision from an oversight.

| Store | Gap | Disposition |
|---|---|---|
| `hearth_self_v1` | What the user said about themselves has no review surface. They can tell Hearth things about their own life and cannot see the list back. | Real gap. Smaller than the life-context one — it is their own words rather than Hearth's paraphrase, so there is less to be wrong about — but the same argument applies. Not built. |
| `hearth_persona_v1` | Renaming Hearth is only reachable during the first meeting. | Real gap. The name is shown in You; changing it is not offered there yet. |
| `fireside_events` | A legacy array read by look-back, memories and backup. No dedicated surface. | Legacy. Superseded in practice by occurrences; not yet migrated. |

---

## The rule

> Before merging a change that adds a canonical store, add its row here and name the surface
> a user sees it on. If the honest answer is "nowhere", that is the finding — either build
> the surface or write down why nowhere is correct, the way the contacts index does above.
