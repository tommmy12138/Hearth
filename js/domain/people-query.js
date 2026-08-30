/* Questions whose answer is a person the asker cannot name.

   Every other way into the Life Model needs you to already know something: `get_person_context`
   needs a person, `get_plan` and `get_occurrence` need an identifier, `get_scheduled_occurrences`
   needs a window. Each is the right shape for its question and all of them are useless to
   somebody asking "who haven't I seen in a while" — because naming the person is precisely what
   they cannot do. Hearth held every fact required to answer it and had no entrance.

   This module is that entrance, and it is deliberately a **filter over canonical records**
   rather than an opinion about anybody.

   ## What this may and may not conclude

   `docs/architecture/life-model.md` §15 said cross-person ranking would never be built. The
   owner reversed that on 2026-08-26; §15 records the reversal and the reasoning. What the
   reversal did *not* do is license Hearth to invent a standard people are failing to meet, so
   two rules hold here and are tested:

   - **Silence is not evidence.** A person Hearth has no interaction record for is not somebody
     the user has neglected the longest — it is somebody Hearth was never told about. They come
     back in a separate `neverRecorded` list and never sort into the ranked one as though their
     last contact were infinitely long ago. Sorting them together is how "I have no idea" becomes
     "you have ignored your mother since the beginning of time".
   - **No cadence, ever.** Nothing here knows how often a relationship *should* have contact.
     `least_recent_contact` orders by a date the user's own records contain; it never compares
     that date against an expectation, because Hearth has no standing to hold one. `person.cat`
     is a display category and is read here only as a filter the user asked for.

   `needs_attention` is the sort that could most easily become a guess, so it is defined as
   narrowly as it can be and still be useful: a person is returned when something **concrete and
   dated** is pending with them — an unresolved commitment, or an occurrence still standing —
   ordered by whichever comes soonest. Nobody appears in it merely for having been quiet. What
   Hearth has *noticed* on its own stays with `get_current_opportunities` and its attention
   policy; re-deriving that judgment here would be a second attention engine disagreeing quietly
   with the first, which `life-model.md` §14c warns about at length.

   ## Why interactions and not `lastTended`

   `js/app.js` › `daysSinceContact` reads `lastTended`, which is an outreach clock set from
   eleven places that mean eleven different things — tapping Call before any call happens, for
   one. As a cadence input that conflation is harmless. As an answer to "when did I last speak to
   them" it is a lie, and it would report an unanswered text as a meeting. Contact that actually
   happened is a completed Occurrence with an `occurredAt`, and that is the only thing read here. */
(function installPeopleQuery(root, factory) {
  const api = factory();
  if (root) root.HearthPeopleQuery = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function peopleQueryFactory() {
  'use strict';

  const MAX_LIMIT = 25;
  const DEFAULT_LIMIT = 10;

  /* Orderings the caller may ask for. Each one is a property of records the user already has;
     none is a verdict about a relationship. */
  const SORT = Object.freeze({
    LEAST_RECENT_CONTACT: 'least_recent_contact',
    MOST_INTERACTIONS: 'most_interactions',
    NEEDS_ATTENTION: 'needs_attention',
    NAME: 'name'
  });
  const SORT_VALUES = Object.freeze(Object.values(SORT));

  /* States that still ask something of the user, mirroring `commitment.js` › UNRESOLVED. Kept as
     a literal rather than imported so this module stays loadable on its own; the commitment
     store remains the authority and `tests/people-query.mjs` asserts the two agree. */
  const UNRESOLVED_COMMITMENT = Object.freeze(['open', 'waiting']);
  const CANCELLED_OCCURRENCE = 'cancelled';

  /* `Number(null)` is 0 and `Number('')` is 0, so an absent bound would silently become
     midnight on 1 January 1970 and quietly match everything. Absent has to be rejected before
     it is coerced — the same guard `occurrence.js` and `commitment.js` each carry. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const idOf = value => (value === null || value === undefined || value === '') ? null : String(value);
  const bounded = value => Math.max(1, Math.min(MAX_LIMIT, Number(value) || DEFAULT_LIMIT));

  /* Every list this module returns is sorted with an explicit final tiebreak on id, so two
     people with the same date keep the same order between calls. An unstable answer to "who
     haven't I seen" would have Hearth naming a different person each time it was asked. */
  const byId = (a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0);
  const byName = (a, b) => a.name.localeCompare(b.name) || byId(a, b);

  /* Builds one row per person from the canonical records, computing every derived number here
     rather than leaving it to be inferred downstream. "Days since" is arithmetic over a stored
     timestamp; a model asked to work it out from a date would eventually get it wrong, and a
     wrong one reads as Hearth being confidently mistaken about someone's life. */
  function describe(person, { occurrences, commitments, now }) {
    const personId = idOf(person.id);
    const mine = occurrences.filter(o => (o.participantIds || []).map(String).includes(personId));

    const happened = mine
      .filter(o => Number.isFinite(o.occurredAt))
      .sort((a, b) => b.occurredAt - a.occurredAt);

    const standing = mine
      .filter(o => Number.isFinite(o.startDate)
        && !Number.isFinite(o.occurredAt)
        && o.lifecycleStatus !== CANCELLED_OCCURRENCE
        && o.startDate >= now)
      .sort((a, b) => a.startDate - b.startDate);

    const owed = commitments
      .filter(item => UNRESOLVED_COMMITMENT.includes(item.status))
      .filter(item => idOf(item.personId) === personId || idOf(item.owedToPersonId) === personId)
      .sort((a, b) => {
        const left = Number.isFinite(a.dueAt) ? a.dueAt : Infinity;
        const right = Number.isFinite(b.dueAt) ? b.dueAt : Infinity;
        return left - right;
      });

    const lastInteractionAt = happened.length ? happened[0].occurredAt : null;

    /* The soonest dated thing genuinely pending with this person, and `null` when nothing is.
       An undated commitment is real but has no place in a "what is coming soonest" ordering,
       so it makes someone eligible for `needs_attention` without pretending to a date. */
    const pending = [
      ...owed.filter(item => Number.isFinite(item.dueAt)).map(item => item.dueAt),
      ...standing.map(o => o.startDate)
    ].sort((a, b) => a - b);

    return {
      personId,
      name: String(person.name || '').slice(0, 120),
      category: person.cat || null,
      lastInteractionAt,
      /* Whole days, floored, so "3" means at least three full days have passed. `null` when
         there is no record — never 0, which would read as "we spoke today". */
      daysSinceLastInteraction: lastInteractionAt === null
        ? null
        : Math.max(0, Math.floor((now - lastInteractionAt) / 86400000)),
      interactionCount: happened.length,
      openCommitmentCount: owed.length,
      nextCommitmentDueAt: owed.length && Number.isFinite(owed[0].dueAt) ? owed[0].dueAt : null,
      upcomingCount: standing.length,
      nextOccurrenceAt: standing.length ? standing[0].startDate : null,
      soonestPendingAt: pending.length ? pending[0] : null,
      // Every interaction timestamp, kept only long enough for a windowed count below.
      interactionTimes: happened.map(o => o.occurredAt)
    };
  }

  /* Trims a row to what a caller outside this module has any business seeing. `interactionTimes`
     is working state and does not travel. */
  const publish = row => ({
    personId: row.personId,
    name: row.name,
    category: row.category,
    lastInteractionAt: row.lastInteractionAt,
    daysSinceLastInteraction: row.daysSinceLastInteraction,
    interactionCount: row.interactionCount,
    openCommitmentCount: row.openCommitmentCount,
    nextCommitmentDueAt: row.nextCommitmentDueAt,
    upcomingCount: row.upcomingCount,
    nextOccurrenceAt: row.nextOccurrenceAt
  });

  /* people:      [{ id, name, cat, archived }]      — canonical Hearth people
     occurrences: normalized Occurrence records      — `occurrence.js` › all()
     commitments: normalized Commitment records      — `commitment.js` › all()

     Plain arrays rather than store handles, so this stays a pure function of state: the same
     inputs give the same answer, and a test can build a life without building a browser. */
  function createPeopleQuery({ people = [], occurrences = [], commitments = [], now = Date.now } = {}) {
    const at = () => (typeof now === 'function' ? now() : Number(now));

    function query({
      noInteractionSince = null,
      interactionSince = null,
      hasOpenCommitment = false,
      hasUpcomingOccurrence = false,
      upcomingWithin = null,
      category = null,
      sort = SORT.NAME,
      limit = DEFAULT_LIMIT
    } = {}) {
      const clock = at();
      const quietFloor = finite(noInteractionSince, null);
      const activeFloor = finite(interactionSince, null);
      const upcomingCeiling = finite(upcomingWithin, null);
      const wantedCategory = category === null || category === undefined || category === '' ? null : String(category);
      const order = SORT_VALUES.includes(sort) ? sort : SORT.NAME;
      const cap = bounded(limit);

      const rows = (Array.isArray(people) ? people : [])
        .filter(person => person && !person.archived && idOf(person.id) !== null)
        .map(person => describe(person, {
          occurrences: Array.isArray(occurrences) ? occurrences : [],
          commitments: Array.isArray(commitments) ? commitments : [],
          now: clock
        }))
        .filter(row => wantedCategory === null || row.category === wantedCategory)
        .filter(row => !hasOpenCommitment || row.openCommitmentCount > 0)
        .filter(row => {
          if (!hasUpcomingOccurrence) return true;
          if (row.nextOccurrenceAt === null) return false;
          return upcomingCeiling === null || row.nextOccurrenceAt <= upcomingCeiling;
        })
        /* Asking who the user *has* been in touch with excludes anyone with no record, because
           an absent record is not evidence of contact any more than it is evidence of silence. */
        .filter(row => activeFloor === null
          || (row.lastInteractionAt !== null && row.lastInteractionAt >= activeFloor));

      /* The split that keeps Hearth honest. `noInteractionSince` asks a question about a date,
         and somebody Hearth has no record for cannot answer it either way — so they are set
         aside rather than counted as the quietest person in the user's life. */
      const unknown = quietFloor === null
        ? []
        : rows.filter(row => row.lastInteractionAt === null);

      let matched = rows;
      if (quietFloor !== null) {
        matched = rows.filter(row => row.lastInteractionAt !== null && row.lastInteractionAt < quietFloor);
      }

      if (order === SORT.NEEDS_ATTENTION) {
        matched = matched.filter(row => row.openCommitmentCount > 0 || row.upcomingCount > 0);
      }

      const sorted = matched.slice().sort((a, b) => {
        if (order === SORT.LEAST_RECENT_CONTACT) {
          /* Only rows with a real date reach here when a floor was given; without one, a person
             with no record still has nothing to order by and goes last rather than first. */
          const left = a.lastInteractionAt === null ? Infinity : a.lastInteractionAt;
          const right = b.lastInteractionAt === null ? Infinity : b.lastInteractionAt;
          return left - right || byName(a, b);
        }
        if (order === SORT.MOST_INTERACTIONS) {
          const window = activeFloor;
          const count = row => (window === null
            ? row.interactionCount
            : row.interactionTimes.filter(time => time >= window).length);
          return count(b) - count(a) || byName(a, b);
        }
        if (order === SORT.NEEDS_ATTENTION) {
          /* Something dated and soon outranks something real but undated — and an undated
             commitment still keeps the person in the list, which is why Infinity rather than
             dropping them. */
          const left = a.soonestPendingAt === null ? Infinity : a.soonestPendingAt;
          const right = b.soonestPendingAt === null ? Infinity : b.soonestPendingAt;
          return left - right || byName(a, b);
        }
        return byName(a, b);
      });

      return {
        people: sorted.slice(0, cap).map(publish),
        /* Named for what it is — an absence of records — so no caller can mistake it for an
           absence of contact. Bounded like everything else. */
        neverRecorded: unknown.slice().sort(byName).slice(0, cap).map(row => ({
          personId: row.personId,
          name: row.name,
          category: row.category
        })),
        found: Math.min(sorted.length, cap),
        totalMatched: sorted.length
      };
    }

    return Object.freeze({ query, SORT });
  }

  return Object.freeze({ SORT, SORT_VALUES, MAX_LIMIT, DEFAULT_LIMIT, createPeopleQuery });
});
