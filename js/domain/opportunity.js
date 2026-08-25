/* Noticing that something Hearth was already told has become timely.

   Every other part of Hearth answers a question the user just asked. This part answers one
   they did not: a fact they mentioned weeks ago has a date attached, that date is now close,
   and nobody has done anything about it. Hearth already knew. Until this file, nothing ever
   went back and looked.

   Three properties hold the whole design, and each is a boundary rather than a feature.

   **This reads. It never writes.** An opportunity is a projection over canonical state, in
   the way a query is a projection over a table. There is no opportunity store, no opportunity
   id that outlives the evidence, nothing to keep in step and nothing to migrate. Run it twice
   and the second run is indistinguishable from the first; delete the note it came from and the
   opportunity was never there. That is what makes it safe to run whenever, and it is why the
   dedupe question — "have we surfaced this already?" — needs no bookkeeping: identity is a
   pure function of the evidence, so the same evidence is the same opportunity, always.

   **It notices; it does not infer a relationship.** Hearth is forbidden from deciding that
   someone is overdue, that a friendship has a cadence, or that one person matters more than
   another. Nothing here counts how long it has been since anything, and nothing here scores
   anyone. The only claim this file will ever make is: *you told Hearth this, and the date on
   it is close*. A stated fact becoming timely is not an invented expectation, and the line
   between those two is the entire reason this was allowed to be built (2026-08-24).

   **A date is used, never derived.** Only `occurredOn` — the structured date the agent already
   recorded — is read. No text is parsed for dates, no "next month" is resolved here, and a note
   with no date produces nothing. Manufacturing a deadline from a vague sentence would turn a
   passing remark into an obligation the user never made, which is the failure this product
   cares most about avoiding.

   Deliberately split in two. `notice()` decides what is true; `evaluate()` decides what is
   worth someone's attention. They are separate because the second is a policy that will change
   and the first is a reading of canonical state that should not, and because a model may one
   day help phrase an opportunity but must never be able to promote one. */
(function installOpportunity(root, factory) {
  const api = factory();
  if (root) root.HearthOpportunity = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function opportunityFactory() {
  'use strict';

  /* One kind, on purpose. Naming an opportunity `SEE_BEFORE_MOVE` would mean deciding that a
     move is the sort of thing you visit someone before — an interpretation of what the user
     said, made by software that did not hear them say it. Hearth states what it recorded and
     does not interpret what it did not see, so the kind describes the *shape* of the evidence
     and the surfaced sentence quotes the user's own fact back to them. What to do about it is
     theirs to decide, which is also the warmer answer. */
  const OPPORTUNITY_KIND = Object.freeze({
    APPROACHING_LIFE_EVENT: 'approaching_life_event'
  });

  /* Three levels, and there is deliberately no fourth.

     Tending is the loudest thing this layer can reach. A notification is a different promise
     to the user — it reaches them when they are not asking — and it is not authorized here
     (2026-08-24). The absence of a NOTIFY value is the enforcement: there is no constant to
     pass, so no caller can request one and no future edit can quietly widen this by adding a
     branch. Widening it means adding a value here, in a frozen object, on purpose. */
  const ATTENTION = Object.freeze({
    DISCARD: 'discard',
    BACKGROUND: 'background',
    TENDING: 'tending'
  });

  /* How long before the date an approaching event starts being worth seeing. Three weeks is a
     judgment, not a measurement: long enough to still do something about a move or a birthday,
     short enough that a date two months out is not sitting on the user's screen for two months.
     Deliberately one number for every kind of event — a per-kind lead time would require
     deciding what each kind of life event deserves, which is the inference this file will not
     make. */
  const DEFAULT_LEAD_MS = 21 * 86400000;

  /* Which notes can carry a date worth noticing. An observation is a perception of one moment
     and ages out on its own; a preference has no date. Both are excluded because a date on
     either would mean something other than "this is when it happens". */
  const DATED_KINDS = Object.freeze(new Set(['life_event', 'fact', 'context']));

  const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

  /* Local midnight, not UTC. `new Date('2026-09-25')` is UTC midnight, which in the Americas is
     the evening of the 24th — so an event would become relevant, and expire, a day early for
     anyone west of Greenwich. The store writes these as local date parts and they are compared
     here as local date parts. */
  function startOfLocalDay(dateOnly) {
    const match = DATE_ONLY.exec(String(dateOnly || ''));
    if (!match) return null;
    const [, year, month, day] = match;
    const at = new Date(Number(year), Number(month) - 1, Number(day), 0, 0, 0, 0);
    return Number.isFinite(at.getTime()) ? at.getTime() : null;
  }
  const endOfLocalDay = dateOnly => {
    const start = startOfLocalDay(dateOnly);
    return start === null ? null : start + 86400000 - 1;
  };

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value || '')) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  const uniqueIds = values => [...new Set((Array.isArray(values) ? values : [])
    .filter(value => value !== null && value !== undefined && value !== '')
    .map(String))];

  /* Identity, and therefore deduplication.

     Derived from what the opportunity is about rather than from when it was noticed, so a scan
     on Monday, Tuesday and Wednesday produces one opportunity three times rather than three
     opportunities. The evidence id is in here, which means a correction — which supersedes the
     old note and writes a new one — correctly ends one opportunity and begins another rather
     than silently mutating the first. */
  const candidateId = (kind, personIds, evidenceIds) =>
    `opp-${hash(`${kind}|${personIds.slice().sort().join(',')}|${evidenceIds.slice().sort().join(',')}`)}`;

  function createOpportunityProjection({
    lifeContext,            // the life-context store; only `current()` is read
    getPeople,              // () -> the roster, for names and archived state
    getOccurrences = null,  // () -> occurrence store, to see a plan already covering this
    getCommitments = null,  // () -> COMMITMENTS, to see something already owed about this
    now = Date.now,
    leadMs = DEFAULT_LEAD_MS
  } = {}) {
    if (!lifeContext || typeof lifeContext.current !== 'function') {
      throw new Error('createOpportunityProjection requires a life context store');
    }
    if (typeof getPeople !== 'function') throw new Error('createOpportunityProjection requires getPeople()');

    const roster = () => (getPeople() || []).filter(person => person && !person.archived);
    const personById = personId => roster().find(person => String(person.id) === String(personId)) || null;

    /* Is the user already doing something about this? Two ways to already be, and neither is
       Hearth guessing: a plan they made with that person before the date, or something they
       said they would do about them before the date. Either means the surfaced sentence would
       be telling them something they have already acted on, which is noise wearing the costume
       of helpfulness.

       Returned rather than filtered, so a trace can say *why* nothing was surfaced. Silence
       with no reason is the hardest kind of behaviour to debug. */
    function resolutionFor(personIds, until) {
      const at = now();
      const subjects = new Set(personIds.map(String));

      const occurrences = (() => {
        try { return getOccurrences?.()?.all?.() || []; } catch (e) { return []; }
      })();
      const plan = occurrences.find(occurrence => occurrence
        && occurrence.lifecycleStatus !== 'cancelled'
        && occurrence.occurredAt === null
        && Number.isFinite(occurrence.startDate)
        && occurrence.startDate >= at
        && occurrence.startDate <= until
        && (occurrence.participantIds || []).some(id => subjects.has(String(id))));
      if (plan) return { type: 'occurrence', id: String(plan.id) };

      const commitments = (() => {
        try { return getCommitments?.() || []; } catch (e) { return []; }
      })();
      const owed = commitments.find(commitment => commitment
        && (commitment.status === 'open' || commitment.status === 'waiting')
        && (subjects.has(String(commitment.personId)) || subjects.has(String(commitment.owedToPersonId)))
        && (!Number.isFinite(commitment.dueAt) || commitment.dueAt <= until));
      if (owed) return { type: 'commitment', id: String(owed.id) };

      return null;
    }

    /* ── Noticing ─────────────────────────────────────────────────────────────────────
       Reads `current()`, which has already dropped everything corrected, expired or aged out,
       so supersession and validity are honoured here by construction rather than re-checked. */
    function notice() {
      const at = now();
      const candidates = [];

      for (const note of lifeContext.current()) {
        if (!DATED_KINDS.has(note.kind)) continue;
        /* A hedge stays a hedge. "I think Jamie's birthday might be April 12" was stored as
           uncertain precisely so it would never be treated as a date, and turning it into one
           here would undo that at the last moment. */
        if (note.confidence !== 'stated') continue;

        const relevantUntil = endOfLocalDay(note.occurredOn);
        if (relevantUntil === null) continue;      // no date: nothing to notice, nothing invented
        if (relevantUntil < at) continue;          // already passed: expired, not surfaced

        const personIds = uniqueIds(note.personIds).filter(personId => personById(personId));
        if (!personIds.length) continue;           // nobody Hearth is holding: not for Tending

        const subject = personById(personIds[0]);
        const relevantFrom = startOfLocalDay(note.occurredOn) - leadMs;

        candidates.push(Object.freeze({
          id: candidateId(OPPORTUNITY_KIND.APPROACHING_LIFE_EVENT, personIds, [note.id]),
          kind: OPPORTUNITY_KIND.APPROACHING_LIFE_EVENT,
          personIds,
          subject: Object.freeze({ personId: String(subject.id), name: String(subject.name || 'Someone') }),
          /* What Hearth was told, verbatim. Not a summary and not a suggestion — the surfaced
             sentence is the user's own fact handed back with its date, and what to do about it
             stays theirs. */
          text: String(note.text),
          date: note.occurredOn,
          relevantFrom,
          relevantUntil,
          /* Enough to find the exact record this came from, and to know how much it is worth.
             `fingerprint` is carried because it, not the id, is what makes two recordings of
             one fact the same fact. */
          evidence: Object.freeze([Object.freeze({
            type: 'life_context',
            id: String(note.id),
            noteKind: note.kind,
            fingerprint: String(note.fingerprint || ''),
            confidence: note.confidence,
            sourceType: note.provenance?.sourceType || null,
            mutationId: note.provenance?.mutationId || null
          })]),
          resolvedBy: resolutionFor(personIds, relevantUntil)
        }));
      }

      /* Soonest first. A stable tiebreak on id keeps two events on the same day in the same
         order between runs, which matters for a surface that should not reshuffle itself. */
      return candidates.sort((a, b) =>
        a.relevantUntil - b.relevantUntil || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }

    /* ── Attention ────────────────────────────────────────────────────────────────────
       Wholly deterministic, and deliberately dull. Every branch is a fact about the candidate
       and the clock; none of them is a judgment about a person. */
    function evaluate(candidate) {
      if (!candidate) return ATTENTION.DISCARD;
      const at = now();
      if (candidate.relevantUntil < at) return ATTENTION.DISCARD;
      // Already being acted on. Saying it again would not be help, it would be noise.
      if (candidate.resolvedBy) return ATTENTION.DISCARD;
      // Known, dated, and still far off. Hearth keeps holding it and says nothing.
      if (at < candidate.relevantFrom) return ATTENTION.BACKGROUND;
      return ATTENTION.TENDING;
    }

    /* What a surface or a tool may show. The one function either should call.

       `personId` narrows to opportunities about one person, and exists because a global list
       answers the wrong question when someone asks about somebody in particular: the cap is
       filled by whoever's date happens to be soonest, so the person actually being asked about
       can fall out of it entirely. Narrowing first and capping second is the difference between
       "the three most urgent things" and "what is going on with Josh".

       The attention filter is applied after narrowing and before the cap, so it can never be
       traded away by a caller asking for more. There is deliberately no option to include
       `background` — a caller who wants to see what Hearth is holding quietly is asking a
       developer question, and `describe()` is where that is answered. */
    function surfaced({ limit = 3, personId = null } = {}) {
      const subject = personId === null || personId === undefined ? null : String(personId);
      return notice()
        .filter(candidate => subject === null || candidate.personIds.includes(subject))
        .filter(candidate => evaluate(candidate) === ATTENTION.TENDING)
        .slice(0, Math.max(0, limit));
    }

    /* One noticing run, for a developer. Structural only — ids, kinds, dates, decisions — and
       no note text, following the same rule `dev-trace-store.js` holds: a diagnostic that
       accumulates sentences about someone's life is a transcript wearing a different hat. */
    function describe() {
      const candidates = notice();
      return Object.freeze({
        at: now(),
        considered: candidates.length,
        candidates: candidates.map(candidate => Object.freeze({
          id: candidate.id,
          kind: candidate.kind,
          personIds: candidate.personIds.slice(),
          date: candidate.date,
          evidence: candidate.evidence.map(item => `${item.type}:${item.id}`),
          resolvedBy: candidate.resolvedBy ? `${candidate.resolvedBy.type}:${candidate.resolvedBy.id}` : null,
          attention: evaluate(candidate)
        }))
      });
    }

    return Object.freeze({ notice, evaluate, surfaced, describe });
  }

  return Object.freeze({
    OPPORTUNITY_KIND, ATTENTION, DATED_KINDS, DEFAULT_LEAD_MS,
    createOpportunityProjection
  });
});
