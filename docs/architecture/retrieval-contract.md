# The retrieval contract

**CURRENT**, as of 2026-08-30. Verified against behaviour rather than intention: §3's rules and
§7's suites were walked end to end, and §6 separates what was decided from what is missing.

This is an engineering contract, not product documentation. It exists to be read during the
next milestone — a live model choosing and sequencing these tools — so that when the model
picks the wrong one, it is possible to tell *"the capability was missing"* from *"the
capability was there and the model did not find it"*. Those are different bugs with different
fixes, and without this table they look identical.

The architecture it describes:

> user request → the model understands it → the model decides what it needs to know →
> deterministic Hearth tools retrieve canonical data → a minimal structured result →
> the model says something about it

The model never becomes the database, never reads storage, and never performs the arithmetic.

---

## 1. The retrieval hierarchy

Reach for the cheapest layer that can express the question. Reversing this order is the failure
mode this document exists to prevent — a semantic search standing in for a date range is slower,
fuzzier, and wrong in ways nobody can trace.

| | Layer | Use when |
|---|---|---|
| 1 | **Exact canonical lookup** | The id is known. `get_person_context`, `get_plan`, `get_occurrence` |
| 2 | **Structured filtered / range query** | The question is a period, a filter or a state. `get_scheduled_occurrences`, `get_recent_interactions`, `get_open_commitments`, `list_people` |
| 3 | **Aggregate / ordering query** | The answer is *which* person or *how many*. `list_people` with a sort |
| 4 | **Word search over what was said** | The question is fuzzy and no filter expresses it. `search_hearth_context`, `get_self_context` with a query |
| 5 | **Synthesis** | The model, over what came back. Never a tool's job |

"What's happening Friday?" is layer 2. "Who haven't I talked to since June?" is layer 2 with a
filter. "When have I talked about starting a company?" is layer 4, because no filter describes it.

---

## 2. Question → tool → canonical source

| Question type | Example | Tool | Canonical source |
|---|---|---|---|
| One person, everything current | "What's going on with Josh?" | `get_person_context` | person + life context + occurrences + commitments + memories + opportunities; its `plans` are Occurrences and `PLANS` composed by `composePersonHistory()` |
| A period | "What have I got this week?" | `get_scheduled_occurrences` | Occurrences, `scheduled()` |
| **One day, whatever it held** | "What happened on the 12th?" | **`get_day`** | Occurrences + memories + Journal, composed by `composeDay()` |
| Contact that happened | "When did I last see Josh?" | `get_recent_interactions` | Occurrences, `interactions()` |
| Contact in a period | "What happened with Josh last month?" | `get_recent_interactions` + `since`/`until` | Occurrences, `interactions()` |
| What is owed | "What do I still need to do?" | `get_open_commitments` | Commitments, `unresolved()` |
| What is owed, by when | "What's due this week?" / "What am I late on?" | `get_open_commitments` + `due_before`/`overdue` | Commitments, `unresolved({dueBefore})` |
| **Which person** | "Who haven't I seen in a while?" | **`list_people`** | people + Occurrences + Commitments |
| **Who is in a group** | "Who is in my Startup Network?" | **`get_group_members`** | Groups (`hearth_groups_v1`) + people |
| **Which groups a person is in** | "What groups is Daniel in?" | **`get_person_groups`**, or `get_person_context.groups` | Groups |
| **Which groups there are** | "What groups do I have?" / "Which investors do I know?" | **`list_person_groups`**, then `get_group_members` | Groups |
| **Which person, inside a group** | "Who in my Startup Network haven't I talked to since June?" | **`list_people`** + `group` | Groups narrow the roster; then as `list_people` |
| **The user themselves** | "What do you know about me?" | **`get_self_context`** | `HearthSelf` (self model) |
| What Hearth noticed | "What might I be forgetting?" | `get_current_opportunities` | Opportunity projection, `tending` only |
| Something said, by words | "What did Josh say about moving?" | `search_hearth_context` | life context + memories + commitments |
| Something said, in a period | "What was I talking about this summer?" | `search_hearth_context` + `since`/`until` | life context + memories |
| Who is meant | "my sister" | `resolve_person`, `search_identities` | people + identity registry |
| A known thing | by id | `get_plan`, `get_occurrence` | Plans, Occurrences |

---

## 3. Rules every retrieval tool holds to

**Bounded.** Every read has a default limit and a ceiling the caller cannot exceed. No read can
return a person's whole history. A model that needs more asks again — that is model-directed
retrieval working, not a shortcoming to be fixed by raising a cap.

**Read-only.** No retrieval tool creates a person, promotes an identity, writes a memory, changes
a plan, resolves a commitment, or mutates a preference. Where identity is ambiguous, retrieval
surfaces the ambiguity rather than picking. Asserted per tool in `tests/cross-person-retrieval.mjs`
and `tests/bounded-retrieval.mjs`, by snapshotting canonical state across every read.

**No clock argument.** Relevance is computed against the application's own time. `get_current_opportunities`
takes no `now`, and neither does anything derived from one — a model choosing the date on which
something counts as timely is the attention policy being bypassed in a different shape. Explicit
*windows* are different and are the model's to choose: it is told today's date and the local time
each turn.

**Arithmetic belongs to code.** `daysSinceLastInteraction` is computed and returned. A model asked
to derive it from a timestamp will eventually get it wrong, fluently, in a sentence the user has
no reason to doubt.

**Provenance survives.** Every returned record carries the canonical id it came from — `personId`,
`id` on notes, commitments, occurrences and memories, plus `source` where a store records one. A
retrieval that flattens canonical facts into anonymous sentences produces claims the user cannot
correct, which is the failure `docs/architecture/life-model.md` §16b was written about.

**A date that will not parse is an error.** It is never treated as "no bound". Silently widening a
question about March to every month Hearth holds is worse than failing.

**No tool calls a model.** Retrieval is deterministic all the way down. Nothing in `js/domain/` or
in any read handler makes a network call.

**A person's plans are not the plan table.** `get_person_context.plans` used to filter `PLANS` on
`plan.personId`, which made it blind twice over: to an evening that never came from Tending — an
accepted email proposal writes an Occurrence and no plan row — and to a group plan where the person
was a participant rather than the named one. It now composes both stores through
`js/domain/person-history.js`, which joins a plan to its own occurrence through
`plan.occurrenceId` and `occurrence.legacyPlanId` so neither can be lost and neither is returned
twice. A row whose `id` is null is a standing plan nothing in Tending owns; its canonical id is
`occurrenceId`, which `get_occurrence` takes. Graded by `tests/person-history.mjs` and
`tests/person-context-retrieval.mjs`.

**Every identifier a read requires is handed out by a read that needs none.** Four reads take a
canonical id — `get_person_context` and `get_recent_interactions` take a person, `get_occurrence`
takes an occurrence, `get_plan` takes a plan. A model has none of those; it has a name, a date or a
topic. So each is reachable only because an entrance produces the id it wants: `resolve_person` and
`list_people` name people, `get_scheduled_occurrences` names occurrences, `get_person_context` names
plans. A read added later that requires an id nothing hands out makes its records unreachable in
conversation however correct the store is, and the failure is invisible — every test of that read
passes and the model simply never gets to call it. `tests/retrieval-graph.mjs` derives the list of
id-taking reads from the registry and walks each chain, so a new one fails there rather than in
someone's hands.

**A retrieval result is disposable; the store is not.** Nothing cached inside a session may outlive
the canonical state it was copied from. A write invalidates the loaded context of everyone it
touched, and an answer drawn from across everyone — a search that named nobody — is invalidated by
any write at all, because it can never match an affected id. See `js/agent/session-working-set.js`.

---

## 4. What is deliberately not here

**No `search_database`, `query_hearth(sql)`, or `get_all_user_data`.** The tool vocabulary is small
and each entry corresponds to a real information need, because scope, typing, limits and
authorization are enforced at the tool boundary and a generic query tool has no boundary to enforce
them at.

**No second plan universe.** `get_scheduled_occurrences` ranges over Occurrences, which
`plan-bridge.js` makes canonical for the activity itself; a `PLANS` row is a workflow attached to
one. Duplication is impossible by construction rather than filtered out afterwards. There is no
`get_plans(range)` and adding one would reintroduce exactly the ambiguity that design removed.

**No semantic/vector index.** `search_hearth_context` and `get_self_context` do lexical retrieval:
tokenize, drop stop words, score by overlap, tie-break by recency — the same `meaningfulWords` the
stores use for duplicate detection, so search and dedupe agree on what a word is. This answers
"what did Josh say about moving" and does not answer "what themes kept coming up for me", which
needs meaning rather than words. See §6.

**No cadence, and no expectation.** Nothing in retrieval knows how often a relationship *should*
have contact. `list_people` reports dates the user's own records contain; it never compares them
against a standard, because Hearth has none. Guarded as source in `tests/people-query.mjs`.

---

## 5. `list_people`, and the one thing it must never do

Added 2026-08-26, reversing `life-model.md` §15. The reversal is recorded there and in
`docs/DECISIONS.md`.

Filters: `no_interaction_since`, `interaction_since`, `has_open_commitment`,
`has_upcoming_occurrence` (+ `upcoming_within`), `category`, `group`.

`group` narrows the roster to the people in one of the user's groups *before* the query runs, so
every rule below holds inside a group exactly as it does across everyone. A group name that matches
nothing returns an empty answer that says so — `group.status: 'no_such_group'` with the near names —
and is never widened to everybody. Added 2026-09-22.
Sorts: `least_recent_contact`, `most_interactions`, `needs_attention`, `name` (default).
Limit: 10 by default, 25 ceiling. Ties always break alphabetically then by id, so the same
question asked twice names the same person.

**`neverRecorded` is a separate list, and this is the load-bearing part.** Somebody Hearth has no
interaction record for is not the person the user has neglected longest — they are somebody Hearth
was never told about. Sorted into the same list they would rank first, and Hearth would generate a
fluent, confident sentence telling the user they have not seen their father in living memory, built
entirely out of an absence of data. They come back in their own list, carrying no date and no day
count, so nothing downstream can turn silence into an accusation.

**`needs_attention` means concretely pending, never merely quiet.** A person appears only when
something dated is actually outstanding with them — an unresolved commitment or an occurrence still
standing — ordered by whichever comes soonest. Nobody appears for having been quiet. What Hearth has
*noticed* on its own stays with `get_current_opportunities`, which owns the attention policy;
re-deriving that judgment here would be a second attention engine quietly disagreeing with the
first.

The filtering, arithmetic and ordering live in `js/domain/people-query.js` as a pure function of
canonical records. The tool handler reads three collections, hands them over, and shapes the result.

---

## 6. Known gaps

Listed so a later reader can tell a decision from an oversight.

- **Commitments require a person.** "Return the library book tomorrow" cannot be stored, so no
  retrieval can find it. Investigated in Phase 3 and left in place deliberately; the shape of it is
  pinned in `tests/durable-responsibility.mjs`.

  The block is three checks deep — the tool schema requires `person_ref`, the coordinator resolves
  it or rejects the write, and the store refuses `personId: null` without `groupActivity`. But the
  store is *not* the obstacle: a Gathering group plan already writes a commitment with no person
  and is filed happily, so making the person optional is a one-line change.

  It is the wrong one. Every surface that shows a commitment is person-scoped — Tending's
  follow-ups filter on `personId === person.id`, and the notification queue drops any commitment
  whose person it cannot find. A personless intention would be written, would come back from
  `get_open_commitments`, and would appear nowhere the user looks; Hearth would say it had kept it
  and never mention it again. Giving it a home means deciding whether Tending holds errands about
  nobody, which `AGENTS.md` ("Hearth is not a task manager", "relationships are not tasks") and
  whole-life assistance answer differently. That is a product-model decision, not a capture fix.
- **A memory listing with neither a person nor a topic.** `search_hearth_context` returns memories
  when the question names somebody (`person_ids`, no query needed) or names a subject (`query`), and
  `get_person_context` carries a person's own. What it will not do is hand back every memory Hearth
  holds when the question narrows on nothing, and that is deliberate: the result would be "the four
  most recent memories", which is a dump rather than an answer and reads as Hearth changing the
  subject. Verified reachable both ways in `tests/retrieval-graph.mjs`; the unfiltered browse belongs
  to the Journal, alongside the day-scoped read below, and should be designed there rather than
  arrived at by loosening a search. Still open: the Journal took the day-scoped read below and
  explicitly left this one.

- ~~**A day-scoped read across kinds.**~~ **Closed 2026-09-04.** `get_day` composes the plans that
  stood, the contact that actually happened, the moments kept, and what the user wrote in their
  journal, for one day. The composition is `js/domain/journal.js` › `composeDay`, a pure function
  the Tales Journal panel calls too, so the screen and the model cannot disagree about a Tuesday.
  One day only, bounds stated, and a date it cannot read is refused rather than widened.

- **Genuinely semantic memory search.** Lexical retrieval finds "moving" in a sentence containing
  "moving". It does not find "thinking about leaving the city". "What themes kept coming up for me
  this summer" remains out of reach. The tool contract would not change if the ranking behind it did,
  which is why lexical is a first implementation rather than a wrong one.
- **Memory text matching is substring, not tokenized.** Notes are scored by word overlap; memories
  are matched with `includes`, so "move" matches "movie". Contained and worth fixing; not fixed here
  because it was not the identified gap.
- **Person + time in one call.** "What do I have with Jamie this week" is two reads. Left as
  composition so the entrances stay orthogonal.
- **Aggregates beyond counting.** `most_interactions` counts. There is nothing that averages,
  trends, or compares periods, and nothing should be added without deciding what Hearth is claiming
  when it does.
- **No live-model verification.** Every tool here is proven deterministically. Whether a real model
  reliably picks the right one is the next milestone and is deliberately untested here, so the two
  failure classes stay separable.

---

## 7. Where the tests are

| File | Grades |
|---|---|
| `tests/people-query.mjs` | The cross-person filter as a pure function: filters, ordering, ties, bounds, and the silence rule |
| `tests/cross-person-retrieval.mjs` | `list_people` at the tool boundary, plus one model round with no name known in advance |
| `tests/bounded-retrieval.mjs` | Interaction and commitment windows, self context, search windows, schema accept/reject, read-only |
| `tests/person-context-retrieval.mjs` | The composed person read |
| `tests/scheduled-retrieval.mjs` | The time window read |
| `tests/opportunity.mjs` | The attention policy, and the guard that noticing holds no cadence |
| `tests/retrieval-graph.mjs` | The joins: every id-taking read reached from an entrance, and retrieval staying current after a moment is withdrawn |
| `tests/journal.mjs` | The Journal record, and the day composition: provenance, correction, bounds, and the day boundary |
| `tests/journal-surface.mjs` | That the Journal reaches a screen the user can correct it from, and stays out of the memory library |
| `tests/session-context.mjs` | Session-scoped caching: what one conversation may keep, what a write drops, and what neither transport may take from the other |
| `tests/person-groups-conversation.mjs` | The group reads at the tool boundary: exact and near names, a person's groups, a group's members, `list_people` inside a group, read-only, and answers after a relaunch |
