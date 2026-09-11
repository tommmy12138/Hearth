/* Time together with one person, whatever made the record.

   The person page could not see an evening that had not come from Tending. It read `PLANS`,
   which is the workflow store — the thing Tending owns, the thing a tap creates — and treated
   it as the definition of what two people had shared. Seven paths in Hearth write an
   Occurrence and exactly one of them writes a `PLANS` row, so a dinner accepted from an email
   was a real, dated, canonical record sitting in the store with the right person on it, and
   her page said nothing had ever happened between them.

   `docs/architecture/life-model.md` §4 names the failure precisely: "a new screen needing
   information in a different arrangement, and getting its own copy of the data rather than a
   new view over the same records." So this is a view, not a store. It writes nothing, owns
   nothing, and holds no state. Given a person and the canonical collections, it returns the
   records that are about them.

   ## The Occurrence is the spine, and the plan is consulted

   §"The plan / occurrence / calendar relationship" already settled which record means what:
   the Occurrence owns the activity — when it is, who is coming, whether it happened — and the
   `PLANS` row owns the Tending workflow around it. A history built by iterating plans can only
   see plans. A history built by iterating occurrences sees everything, and the plan becomes
   what it actually is: the answer to "is this still in Tending", asked of the entry rather
   than defining it.

   That is also the whole of the deduplication. A plan and its occurrence are one entry because
   they are one evening, joined by the identifiers that already exist — `plan.occurrenceId` in
   the three shapes app.js has always accepted, and `occurrence.legacyPlanId` pointing back. A
   plan with no occurrence still becomes an entry of its own, because the one way that happens
   is a plan released after its calendar event was deleted, and `plan-bridge.js` deliberately
   leaves those in profile history rather than rebuilding them.

   ## What is deliberately not here

   **Recorded interactions.** An Occurrence with an `occurredAt` and no `startDate` is contact
   that needed no plan — "I ran into Ryan after church", an answered email. `occurrence.js`
   says so in as many words, the person page already has a place for exactly those, and putting
   them here as well would have the page saying one phone call twice under two headings. They
   remain reachable through `interactions()`, which is the read that owns them.

   **Names.** Membership is exact string identity against the ids the records carry, and
   nothing else. A missing relationship is a gap the user can fill; a false one is a dinner
   filed under somebody who was never there, and they will not know it is there to correct.
   Every resolver in Hearth follows this rule and this is not the place to soften it.

   **Copy.** Entries carry facts — the tense, the lifecycle, whether Tending still holds it —
   and never the word a surface should print. What "Happened" or "Coming up" reads as belongs
   to the surface saying it, and two surfaces may honestly differ. */
(function installPersonHistory(root, factory) {
  const api = factory();
  if (root) root.HearthPersonHistory = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function personHistoryFactory() {
  'use strict';

  const DEFAULT_LIMIT = 50;
  const MAX_LIMIT = 200;

  /* `Number(null)` is 0 and `Number('')` is 0, so an absent date would silently become
     midnight on 1 January 1970 and sort as the oldest thing in somebody's life. Absent has to
     be rejected before it is coerced — the same guard `occurrence.js` and `people-query.js`
     each carry. */
  const finite = value => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  const idOf = value => (value === null || value === undefined || value === '') ? null : String(value);
  const bounded = value => Math.max(1, Math.min(MAX_LIMIT, Number(value) || DEFAULT_LIMIT));

  /* Exactly the three places app.js and `plan-bridge.js` already look for the join, so a plan
     written by an older build is recognised rather than treated as unjoined and drawn twice. */
  const statedOccurrenceId = plan =>
    idOf(plan?.occurrenceId) || idOf(plan?.calendarOccurrenceId) || idOf(plan?.schedule?.occurrenceId);

  /* Who a plan is with. The default mirrors the plan record's own shape; app.js injects its
     own `planPersonIds` so there is one definition at runtime rather than two that can drift. */
  function defaultPlanPersonIds(plan) {
    const ids = [];
    if (plan?.personId !== null && plan?.personId !== undefined) ids.push(plan.personId);
    if (Array.isArray(plan?.personIds)) ids.push(...plan.personIds);
    if (Array.isArray(plan?.participantSnapshot)) ids.push(...plan.participantSnapshot.map(person => person && person.id));
    return [...new Set(ids.filter(value => value !== null && value !== undefined && value !== '').map(String))];
  }

  /* Contact that needed no plan. See the header: the Interactions read owns these, and an
     entry here as well would draw the same phone call twice on one page. */
  const isRecordedInteraction = occurrence =>
    finite(occurrence?.startDate) === null && finite(occurrence?.occurredAt) !== null;

  /* Where a plan with no canonical record stands, read as an occurrence lifecycle, so an
     entry's `lifecycleStatus` means the same thing however the entry was reached. Kept
     deliberately close to `occurrence.js` › `planLifecycle`, which is the authority; this
     covers only the states a plan can be in once its occurrence is gone. */
  function lifecycleOfOrphanedPlan(plan) {
    if (plan?.outcome === 'did_not_happen') return 'cancelled';
    if (plan?.state === 'released' || plan?.outcome === 'cancelled') return 'cancelled';
    if (plan?.state === 'completed' || plan?.state === 'reflected') return 'completed';
    return finite(plan?.whenTimestamp) === null ? 'draft' : 'confirmed';
  }

  /* When a plan thinks it is. `whenTimestamp` first, then the reviewed calendar event — the
     same two sources app.js › `exactStart` reads, and in the same order. Free text like
     "Thursday evening" is deliberately not parsed into a date here or anywhere else. */
  function planStart(plan) {
    const stated = finite(plan?.whenTimestamp);
    if (stated !== null) return stated;
    const reviewed = plan?.calendarEvent?.startAt;
    const parsed = reviewed ? Date.parse(reviewed) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  }

  /* Whether this is ahead of the user or behind them, and never a claim about state.

     A dinner last Tuesday that nobody has closed is `past` and may still be `In Tending`;
     those are two different questions and conflating them is how a surface ends up telling
     somebody a plan is upcoming three weeks after the evening went by. */
  function tenseOf({ occurredAt, startDate }, now) {
    if (occurredAt !== null) return 'past';
    if (startDate === null) return 'undated';
    return startDate >= now ? 'ahead' : 'past';
  }

  function entryFromOccurrence(occurrence, plan, now) {
    const occurredAt = finite(occurrence.occurredAt);
    const startDate = finite(occurrence.startDate);
    return {
      key: `occ:${occurrence.id}`,
      occurrenceId: String(occurrence.id),
      planId: plan ? String(plan.id) : null,
      title: String(occurrence.title || '').trim(),
      startDate,
      occurredAt,
      at: occurredAt !== null ? occurredAt : startDate,
      /* An all-day plan's times are the start of its day, which is a date and not an hour.
         Carried so a surface can say "Sep 9" rather than "Sep 9, 12:00 AM". */
      allDay: occurrence.allDay === true,
      tense: tenseOf({ occurredAt, startDate }, now),
      lifecycleStatus: occurrence.lifecycleStatus || 'draft',
      /* "It didn't happen" as against "let go" — both cancelled, and only this says which.
         Null on everything else, including every plan nobody has answered for. */
      outcome: occurrence.outcome ?? null,
      channel: occurrence.channel ?? null,
      location: occurrence.location ?? null,
      /* Whether Tending still holds it, which is the one thing the plan row is authority for
         and the only reason this read looks at plans at all. */
      inTending: !!plan && plan.done !== true,
      planState: plan?.state ?? null,
      planOutcome: plan?.outcome ?? null,
      /* Where the record came from, so a surface can say "Hearth read this in an email"
         without having to go back to the store to find out. Null on anything written before
         provenance existed, which reads correctly as unknown. */
      origin: occurrence.provenance?.sourceType ?? null,
      createdAt: finite(occurrence.createdAt) ?? 0
    };
  }

  /* A plan whose occurrence is gone. The only way this happens is the sync coordinator
     confirming its calendar event was deleted, which `plan-bridge.js` › `releaseDeleted`
     answers by releasing the plan and clearing the pointer — deliberately leaving it in
     profile history. Dropping it here would delete an evening out of somebody's past
     because they tidied their calendar. */
  function entryFromPlan(plan, now) {
    const startDate = planStart(plan);
    const lifecycleStatus = lifecycleOfOrphanedPlan(plan);
    // When it was held, as `occurrence.js` › `planLifecycle` reads it; when it was answered only for a plan with no time.
    const occurredAt = lifecycleStatus === 'completed' ? (startDate ?? finite(plan?.happenedAt)) : null;
    return {
      key: `plan:${plan.id}`,
      occurrenceId: null,
      planId: String(plan.id),
      title: String(plan.activity || plan.what || plan.title || '').trim(),
      startDate,
      occurredAt,
      at: occurredAt !== null ? occurredAt : startDate,
      allDay: false,
      tense: tenseOf({ occurredAt, startDate }, now),
      lifecycleStatus,
      outcome: plan?.outcome === 'did_not_happen' ? 'did_not_happen' : null,
      channel: null,
      location: plan?.location ?? null,
      inTending: plan.done !== true,
      planState: plan?.state ?? null,
      planOutcome: plan?.outcome ?? null,
      origin: null,
      createdAt: finite(plan?.planned) ?? 0
    };
  }

  /* Newest first, with an explicit final tiebreak, so two things on the same evening keep
     their order between renders. Undated entries have nothing to sort by and go last,
     ordered by when Hearth learned of them rather than jumbled. */
  function newestFirst(a, b) {
    if (a.at === null && b.at === null) return b.createdAt - a.createdAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    if (a.at === null) return 1;
    if (b.at === null) return -1;
    return b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  }

  /* occurrences: normalized Occurrence records — `occurrence.js` › all()
     plans:       the `PLANS` array as every Hearth surface holds it

     Plain arrays rather than store handles, so this stays a pure function of state: the same
     inputs give the same answer, and a test can build a shared history without a browser. */
  function composePersonHistory({
    personId,
    occurrences = [],
    plans = [],
    planPersonIds = defaultPlanPersonIds,
    now = Date.now,
    limit = DEFAULT_LIMIT
  } = {}) {
    const who = idOf(personId);
    const empty = { personId: who, entries: [], ahead: [], past: [], counts: { total: 0, ahead: 0, past: 0, undated: 0 } };
    /* Nobody asked about is not everybody. A read with no person must return nothing rather
       than the whole store, or one absent argument becomes another person's history. */
    if (who === null) return empty;

    const clock = typeof now === 'function' ? now() : Number(now);
    const at = Number.isFinite(clock) ? clock : Date.now();
    const personIdsOf = typeof planPersonIds === 'function' ? planPersonIds : defaultPlanPersonIds;

    const allPlans = (Array.isArray(plans) ? plans : []).filter(plan => plan && plan.id !== undefined && plan.id !== null);
    const allOccurrences = (Array.isArray(occurrences) ? occurrences : []).filter(Boolean);

    /* The join, built once and in both directions, because either half can be the one that
       survived: a plan states its occurrence, and an occurrence adopted at migration states
       its plan. Reading only one of them is how the same evening gets drawn twice. */
    const planByOccurrenceId = new Map();
    const claimedPlanIds = new Set();
    allPlans.forEach(plan => {
      const stated = statedOccurrenceId(plan);
      if (stated && !planByOccurrenceId.has(stated)) planByOccurrenceId.set(stated, plan);
    });
    allOccurrences.forEach(occurrence => {
      const legacy = idOf(occurrence.legacyPlanId);
      if (legacy === null || planByOccurrenceId.has(String(occurrence.id))) return;
      const plan = allPlans.find(candidate => String(candidate.id) === legacy);
      if (plan) planByOccurrenceId.set(String(occurrence.id), plan);
    });

    const entries = [];
    allOccurrences.forEach(occurrence => {
      if (!(occurrence.participantIds || []).map(String).includes(who)) return;
      if (isRecordedInteraction(occurrence)) return;
      const plan = planByOccurrenceId.get(String(occurrence.id)) || null;
      if (plan) claimedPlanIds.add(String(plan.id));
      entries.push(entryFromOccurrence(occurrence, plan, at));
    });

    allPlans.forEach(plan => {
      if (claimedPlanIds.has(String(plan.id))) return;
      /* A plan still pointing at an occurrence that is present has already been drawn through
         it — this only catches plans whose canonical record is genuinely gone. */
      const stated = statedOccurrenceId(plan);
      if (stated && allOccurrences.some(occurrence => String(occurrence.id) === stated)) return;
      if (!personIdsOf(plan).includes(who)) return;
      entries.push(entryFromPlan(plan, at));
    });

    const ordered = entries.sort(newestFirst).slice(0, bounded(limit));
    return {
      personId: who,
      entries: ordered,
      ahead: ordered.filter(entry => entry.tense === 'ahead'),
      past: ordered.filter(entry => entry.tense === 'past'),
      counts: {
        total: ordered.length,
        ahead: ordered.filter(entry => entry.tense === 'ahead').length,
        past: ordered.filter(entry => entry.tense === 'past').length,
        undated: ordered.filter(entry => entry.tense === 'undated').length
      }
    };
  }

  return Object.freeze({
    DEFAULT_LIMIT, MAX_LIMIT,
    statedOccurrenceId, defaultPlanPersonIds, isRecordedInteraction, composePersonHistory
  });
});
