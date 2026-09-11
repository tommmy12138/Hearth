/* The Occurrence: one commitment to spend time with someone, owned by Hearth.

   Tending, the Gathering, person profiles, notifications, and the agent all used to build
   their own idea of a plan from the `PLANS` array and whatever fields happened to be on
   it. That is why the same dinner could read one way on Tending and another inside a
   Gathering. There is one record now, and every surface reads it.

   The split with Apple Calendar is deliberate. The calendar owns schedule facts — when
   it starts, when it ends, where, which time zone, which calendar. Hearth owns what the
   time is *for*: who it is with, why it matters, what was promised, what to prepare, what
   to follow up on. None of that belongs in an event's notes field, where it would be
   readable by anything with calendar access and lost the moment the event is deleted.

   Storage is injected so this can be tested without a browser, and so the same store can
   sit on localStorage in the app and a Map in a test. */
(function installOccurrences(root, factory) {
  const api = factory();
  if (root) root.HearthOccurrences = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function occurrenceFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_occurrences_v1';
  const SCHEMA_VERSION = 1;

  /* Where a plan is in its life. `draft` and `proposed` deliberately write nothing to the
     calendar: exploring a Thursday is not the same as claiming it, and a Hearth that
     blocked out every evening the user considered would make the calendar useless. */
  const OCCURRENCE_STATUS = Object.freeze({
    DRAFT: 'draft',
    PROPOSED: 'proposed',
    AWAITING_RESPONSES: 'awaitingResponses',
    CONFIRMED: 'confirmed',
    COMPLETED: 'completed',
    CANCELLED: 'cancelled'
  });
  // Only these may own a calendar event. Everything earlier is still being decided.
  const CALENDAR_ELIGIBLE = Object.freeze([OCCURRENCE_STATUS.CONFIRMED, OCCURRENCE_STATUS.COMPLETED]);

  const OUTREACH_STATUS = Object.freeze({
    NONE: 'none',
    DRAFTED: 'drafted',
    SENT: 'sent',
    REPLIED: 'replied',
    NO_REPLY: 'noReply'
  });

  /* How the time was actually spent together. Deliberately five values and not a
     communications ontology: the question these have to answer is "when did I last *see*
     Ryan" as against "when did I last *talk to* him", and anything finer would be a
     taxonomy Hearth would then have to make the user maintain.

     `null` is a real and common answer, and it means Hearth knows contact happened and
     does not know how. Retrieval says exactly that rather than promoting it to
     "in person", because a confident wrong answer about whether you saw someone is worse
     than an honest vague one. */
  const INTERACTION_CHANNEL = Object.freeze({
    IN_PERSON: 'in_person',
    PHONE: 'phone',
    VIDEO: 'video',
    TEXT: 'text',
    /* Added when Hearth first became able to answer an email. It is a distinct channel
       rather than a shade of `text` for the same reason `phone` and `video` are distinct:
       "when did I last write to Jenny" and "when did I last text her" are different
       questions about different kinds of contact. */
    EMAIL: 'email',
    OTHER: 'other'
  });
  const CHANNEL_VALUES = Object.freeze(Object.values(INTERACTION_CHANNEL));

  const CONFIRMATION_STATUS = Object.freeze({
    UNCONFIRMED: 'unconfirmed',
    CONFIRMED_BY_USER: 'confirmedByUser',
    DECLINED: 'declined'
  });

  /* The two answers a person can give about a plan once its time has gone by.

     A scheduled evening is not evidence that it happened, so the clock alone moves nothing:
     a plan whose end has passed and that nobody has answered for is simply unknown, and it
     stays unknown until somebody says. "It happened" is `occurredAt`, as it always has been.
     "It didn't happen" closes the plan as cancelled — which is also what letting a plan go
     does — and so it is the one answer that needs a field of its own, below. */
  const OUTCOME = Object.freeze({
    HAPPENED: 'happened',
    DID_NOT_HAPPEN: 'did_not_happen'
  });

  const STATUS_VALUES = Object.freeze(Object.values(OCCURRENCE_STATUS));
  const OUTREACH_VALUES = Object.freeze(Object.values(OUTREACH_STATUS));
  const CONFIRMATION_VALUES = Object.freeze(Object.values(CONFIRMATION_STATUS));

  const uniqueIds = ids => [...new Set((Array.isArray(ids) ? ids : [])
    .filter(id => id !== null && id !== undefined && id !== '')
    .map(String))];
  const text = (value, max) => String(value ?? '').slice(0, max);
  /* `Number(null)` is 0 and `Number('')` is 0, so a plain Number.isFinite check turns
     "no time chosen yet" into midnight on 1 January 1970. An absent value has to be
     rejected before it is coerced. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const oneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;

  function defaultCreateId() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `occ-${c.randomUUID()}`;
    return `occ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  // The device zone is a fallback, never an assumption about an event that carries its own.
  function deviceTimeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch (e) { return 'UTC'; }
  }

  /* Anything read back from storage went through here first, so a hand-edited or
     partially-written record becomes a usable occurrence rather than throwing somewhere
     far away in a render. Unknown fields are dropped; a bad status falls back to draft,
     which is the state that can do the least. */
  function normalizeOccurrence(raw, { now = Date.now, createId = defaultCreateId } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const createdAt = finite(raw.createdAt, now());
    const start = finite(raw.startDate, null);
    const proposedEnd = finite(raw.endDate, null);
    // An end before its start is corrupt rather than meaningful; give it an hour.
    const end = start !== null && (proposedEnd === null || proposedEnd <= start)
      ? start + 3600000
      : proposedEnd;
    const lifecycle = oneOf(raw.lifecycleStatus, STATUS_VALUES, OCCURRENCE_STATUS.DRAFT);
    /* When it actually happened, as against when it was meant to. A plan already marked
       completed before this field existed did happen, and the only honest time to give it
       is the time it was held for — so a record written by an older build answers "when
       did I last see them" correctly rather than not at all. Nothing is derived for a plan
       that never reached completed: a Thursday that was scheduled is not a Thursday that
       occurred, and inventing one would be the exact overclaim this field exists to end. */
    const statedOccurredAt = finite(raw.occurredAt, null);
    const occurredAt = statedOccurredAt !== null
      ? statedOccurredAt
      : (lifecycle === OCCURRENCE_STATUS.COMPLETED ? start : null);
    return {
      id: String(raw.id || createId()),
      schemaVersion: SCHEMA_VERSION,

      title: text(raw.title, 200),
      startDate: start,
      endDate: end,
      allDay: raw.allDay === true,
      timeZone: text(raw.timeZone, 80) || deviceTimeZone(),
      location: raw.location ? text(raw.location, 200) : null,

      participantIds: uniqueIds(raw.participantIds || raw.personIds).slice(0, 32),
      gatheringId: raw.gatheringId ? String(raw.gatheringId) : null,

      relationshipContext: raw.relationshipContext ? text(raw.relationshipContext, 1000) : null,
      intention: raw.intention ? text(raw.intention, 500) : null,
      preparationNotes: raw.preparationNotes ? text(raw.preparationNotes, 1000) : null,
      followUpActions: Array.isArray(raw.followUpActions)
        ? raw.followUpActions.filter(a => a && typeof a === 'object').map(a => ({
            id: String(a.id || createId()),
            text: text(a.text, 300),
            done: a.done === true
          })).slice(0, 32)
        : [],

      outreachStatus: oneOf(raw.outreachStatus, OUTREACH_VALUES, OUTREACH_STATUS.NONE),
      confirmationStatus: oneOf(raw.confirmationStatus, CONFIRMATION_VALUES, CONFIRMATION_STATUS.UNCONFIRMED),
      lifecycleStatus: lifecycle,

      /* Whether this is a plan or something that happened is one field, not two records.
         `occurredAt !== null` is the whole definition of an interaction, and it is what
         "when did I last see Ryan" is answered from. A plan that has not happened yet has
         null here; an unplanned coffee has a time here and no startDate at all. */
      occurredAt,
      channel: CHANNEL_VALUES.includes(raw.channel) ? raw.channel : null,

      /* What the user said about a plan that did not take place — the one answer the fields
         above cannot hold. Letting a plan go and saying afterwards that it did not happen
         both close it as cancelled, and they are two different things to have been told: one
         is a decision made before, the other is a report made after. `plan.outcome` has
         always kept them apart on a plan row, and this keeps them apart on the canonical
         record, in the same word. "It happened" is not stored here, because `occurredAt`
         already is that answer and a second copy of it could only ever disagree.

         Only ever beside a cancelled plan that did not occur. Anywhere else it would
         contradict the record it sits on, so it is dropped rather than believed. */
      outcome: lifecycle === OCCURRENCE_STATUS.CANCELLED && occurredAt === null && raw.outcome === OUTCOME.DID_NOT_HAPPEN
        ? OUTCOME.DID_NOT_HAPPEN
        : null,

      // Kept so a migrated record can still be traced back to the plan it came from.
      legacyPlanId: raw.legacyPlanId ? String(raw.legacyPlanId) : null,

      /* Where this record came from, in the same shape life-context notes use, so a plan
         made by voice can be told apart from one made by tap a year later. Absent on
         everything written before this field existed, which reads correctly as unknown. */
      provenance: normalizeProvenance(raw.provenance),

      createdAt,
      updatedAt: finite(raw.updatedAt, createdAt)
    };
  }

  /* Deliberately the same fields the life-context store records, and deliberately nullable
     throughout: a record with no provenance is one written before Hearth tracked it, which
     is a different thing from one claiming to be a direct user statement.

     `sourceId` is the one field here that is not about the write. `mutationId` answers
     "was this exact write already made", which a retry of the same turn needs and nothing
     else does. `sourceId` names the thing in the user's life that this record *is* — the
     commitment whose completion it represents, say — so two writes made by different
     turns, different surfaces, months apart, can still be recognised as the same phone
     call. It is the only ground on which Hearth may treat two records as one. */
  function normalizeProvenance(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const at = finite(raw.createdAt, null);
    return {
      sourceType: text(raw.sourceType, 40) || 'manual',
      sourceId: raw.sourceId == null ? null : text(raw.sourceId, 128),
      sessionId: raw.sessionId == null ? null : text(raw.sessionId, 128),
      turnId: raw.turnId == null ? null : text(raw.turnId, 128),
      mutationId: raw.mutationId == null ? null : text(raw.mutationId, 128),
      /* Who wrote the words this record is of, when there were words at all. Added for the
         email reply path, which is the first thing Hearth composes and a person sends: the
         history has to be able to say that Hearth drafted it, whether the user rewrote it,
         and that they approved it. Nullable and null on everything written before, which
         reads correctly as "not a composed message". See `AUTHORSHIP` in
         js/domain/email-reply.js for the values that path writes. */
      authorship: raw.authorship == null ? null : text(raw.authorship, 60),
      createdAt: at
    };
  }

  /* A plan as it exists today, read as an occurrence.

     `when` on a plan is free text — "Thursday evening", "this week", sometimes a real
     timestamp. Only a genuine timestamp becomes a startDate; everything else stays a
     draft with no time, which is the honest reading. Inventing a Thursday from the word
     "Thursday" is exactly the kind of guess that would then get written to a calendar. */
  /* Where a plan currently stands, read as occurrence state. One rule in one place: the
     bridge that keeps a plan and its occurrence in step reads it too, so a plan closed in
     Tending and a plan migrated at boot can never end up meaning different things.

     "Didn't happen" is closed and did not occur, so it reads as cancelled rather than
     completed. Reading it as completed would turn Tending's honest answer — the user
     saying the evening fell through — into evidence that they saw each other. */
  function planLifecycle(plan) {
    const exact = finite(plan?.whenTimestamp, null);
    const startDate = Number.isFinite(exact) && exact > 0 ? exact : null;
    const didNotHappen = plan?.outcome === 'did_not_happen';
    const closedAsDone = !didNotHappen && (plan?.state === 'completed' || plan?.state === 'reflected');
    const lifecycleStatus = closedAsDone
      ? OCCURRENCE_STATUS.COMPLETED
      : (didNotHappen || plan?.state === 'released')
        ? OCCURRENCE_STATUS.CANCELLED
        : startDate === null
          ? OCCURRENCE_STATUS.DRAFT
          : OCCURRENCE_STATUS.CONFIRMED;
    return {
      startDate,
      lifecycleStatus,
      /* Only a plan the user said happened carries a time it happened at, and that time is
         the plan's own — the same rule `markOccurred` follows. `happenedAt` is when the card
         was answered, which is a different fact: a lunch confirmed the next morning happened
         at lunch. It is used only for a plan that never had a time, where it is the one honest
         time Hearth has. */
      occurredAt: closedAsDone ? (startDate ?? finite(plan?.happenedAt, null)) : null,
      /* And a plan the user said did not happen says so on its occurrence too, so the
         canonical record can tell it apart from a plan that was let go. */
      outcome: didNotHappen ? OUTCOME.DID_NOT_HAPPEN : null
    };
  }

  function occurrenceFromPlan(plan, options = {}) {
    if (!plan || typeof plan !== 'object') return null;
    const { startDate, lifecycleStatus: lifecycle, occurredAt, outcome } = planLifecycle(plan);
    const durationMinutes = finite(plan.durationMinutes, 60);
    const participants = plan.personIds && plan.personIds.length
      ? plan.personIds
      : (plan.personId !== undefined && plan.personId !== null ? [plan.personId] : []);
    return normalizeOccurrence({
      id: options.createId ? options.createId() : undefined,
      legacyPlanId: plan.id,
      title: plan.what || plan.title || 'Time together',
      startDate,
      endDate: startDate === null ? null : startDate + durationMinutes * 60000,
      location: plan.location || null,
      participantIds: participants,
      gatheringId: plan.groupActivity ? (plan.groupKey || null) : null,
      relationshipContext: plan.reason || null,
      intention: plan.what || null,
      outreachStatus: plan.state === 'awaiting_response' ? OUTREACH_STATUS.SENT : OUTREACH_STATUS.NONE,
      confirmationStatus: plan.state === 'confirmed' ? CONFIRMATION_STATUS.CONFIRMED_BY_USER : CONFIRMATION_STATUS.UNCONFIRMED,
      lifecycleStatus: lifecycle,
      occurredAt,
      outcome,
      // Hearth knows this plan happened. It has never known how, so it does not say.
      channel: null,
      provenance: { sourceType: 'migration', createdAt: finite(plan.planned, null) },
      createdAt: finite(plan.planned, undefined)
    }, options);
  }

  /* When a planned time is over, which is the moment it can first be asked about.

     The end rather than the start: a dinner at six has not "gone by" at five past. An all-day
     plan is over when its day is, not an hour after midnight, which is where normalizing an
     end-less all-day record would otherwise put it. Undated plans are never over — there is
     no time for them to have passed. */
  function occurrenceEnd(occurrence) {
    const start = finite(occurrence?.startDate, null);
    if (start === null) return null;
    const stated = finite(occurrence.endDate, null);
    const end = stated !== null && stated > start ? stated : start + 3600000;
    if (occurrence.allDay !== true) return end;
    const nextDay = new Date(start);
    nextDay.setHours(24, 0, 0, 0);
    return Math.max(end, nextDay.getTime());
  }

  /* What has already been settled about this plan, if anything.

       'happened'        — `occurredAt` is set; Hearth was told it took place
       'did_not_happen'  — cancelled, and the user said it did not take place
       'cancelled'       — let go; nobody has said anything about whether it would have
       null              — nothing has been said, whatever the clock reads

     Null is the honest state of every plan whose time has passed and that nobody answered
     for. The clock can make a plan eligible to be asked about; it can never settle one. */
  function settledOutcome(occurrence) {
    if (!occurrence) return null;
    if (occurrence.occurredAt !== null && occurrence.occurredAt !== undefined) return OUTCOME.HAPPENED;
    if (occurrence.lifecycleStatus === OCCURRENCE_STATUS.COMPLETED) return OUTCOME.HAPPENED;
    if (occurrence.lifecycleStatus === OCCURRENCE_STATUS.CANCELLED) {
      return occurrence.outcome === OUTCOME.DID_NOT_HAPPEN ? OUTCOME.DID_NOT_HAPPEN : OCCURRENCE_STATUS.CANCELLED;
    }
    return null;
  }

  /* Whether the user has told Hearth how this plan went — either answer.

     From that moment the record is history, and history has one owner. The calendar owned
     when the plan was *meant* to be, and while it was still ahead that was the whole of what
     mattered; once somebody has said it happened, or that it didn't, the time it was held for
     is part of what they said, and nothing that moves or deletes a calendar event may rewrite
     it. A plan that was let go is not answered in this sense: letting go is a decision made
     before, and the calendar may still take it with it. */
  const isAnswered = occurrence => {
    const settled = settledOutcome(occurrence);
    return settled === OUTCOME.HAPPENED || settled === OUTCOME.DID_NOT_HAPPEN;
  };
  const SCHEDULE_FIELDS = Object.freeze(['startDate', 'endDate', 'allDay']);

  function createOccurrenceStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createOccurrenceStore requires a storage adapter with read and write');
    }
    let records = null;

    function load() {
      if (records) return records;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); }
      catch (e) { parsed = null; }
      const list = parsed && Array.isArray(parsed.occurrences) ? parsed.occurrences : [];
      records = list.map(r => normalizeOccurrence(r, { now, createId })).filter(Boolean);
      return records;
    }
    // Persistence failing must not take the in-memory record with it; the caller is told.
    function persist() {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, savedAt: now(), occurrences: load() });
      return storage.write(storageKey, payload) !== false;
    }

    const all = () => load().slice();
    const find = id => load().find(o => String(o.id) === String(id)) || null;
    const forPerson = personId => load().filter(o => o.participantIds.includes(String(personId)));
    const linkable = () => load().filter(o => CALENDAR_ELIGIBLE.includes(o.lifecycleStatus) && o.startDate !== null);
    const byLegacyPlanId = planId => load().find(o => o.legacyPlanId !== null && o.legacyPlanId === String(planId)) || null;
    const byMutationId = mutationId => load().filter(o => o.provenance && o.provenance.mutationId === String(mutationId));
    /* Every record Hearth holds of one underlying thing that happened, oldest first.

       This is the whole of what deduplication is allowed to rest on. Two records match
       because something says they came from the same action, never because they are near
       each other in time: a call at noon and a call at five are two calls, and a store that
       folds them together has deleted an afternoon of somebody's life. */
    const bySourceId = sourceId => (sourceId === null || sourceId === undefined || sourceId === '')
      ? []
      : load().filter(o => o.provenance && o.provenance.sourceId === String(sourceId));

    /* Everything that actually happened with this person, newest first.

       `channel` filtering is opt-in and asymmetric on purpose. Asking for `in_person` and
       getting back a record whose channel is unknown would answer "when did I last see
       Ryan" with a phone call, so an unknown channel is excluded from a channel-specific
       question and included in the general one. The caller can tell the difference,
       because the record still carries its null. */
    /* `until` is the other half of `since`, and its absence had a precise cost: "what happened
       with Josh last month" could only be asked as "the last ten things", so a month with
       nothing in it came back full of other months. Both bounds are inclusive, which is what
       a caller passing the last millisecond of a day means by it. */
    function interactions(personId, { channels = [], since = null, until = null, limit = 20 } = {}) {
      const wanted = (Array.isArray(channels) ? channels : []).filter(c => CHANNEL_VALUES.includes(c));
      const floor = finite(since, null);
      const ceiling = finite(until, null);
      return load()
        .filter(o => o.occurredAt !== null && o.participantIds.includes(String(personId)))
        .filter(o => floor === null || o.occurredAt >= floor)
        .filter(o => ceiling === null || o.occurredAt <= ceiling)
        .filter(o => !wanted.length || wanted.includes(o.channel))
        .sort((a, b) => b.occurredAt - a.occurredAt)
        .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    }
    const lastInteraction = (personId, options = {}) => interactions(personId, { ...options, limit: 1 })[0] || null;

    /* What the user has coming up between two moments.

       The exact complement of `interactions()`, and deliberately so: that one answers "what
       happened" and filters on `occurredAt !== null`; this one answers "what is standing" and
       filters on `occurredAt === null`. Between them they partition the store by whether a
       thing has happened yet, which means a dinner can never be returned by both and no caller
       has to work out which of two answers to believe.

       Ranged on `startDate`, which is the only field that says when a planned thing is. An
       occurrence with no `startDate` is an intention without a time — real, and not something
       the user "has on" at any particular hour — so it is invisible here and reachable through
       the person it belongs to.

       Cancelled is excluded because letting go of a plan is the user saying it is not
       happening; returning it would be Hearth arguing. Every other lifecycle state is
       included and carried out as `lifecycleStatus`, because a draft and a confirmed dinner
       are both things on the user's week and only they can say what the difference means.

       Chronological, with a stable tiebreak, so two things at the same hour keep their order
       between calls. */
    function scheduled({ from = null, to = null, limit = 20 } = {}) {
      const start = finite(from, null);
      const end = finite(to, null);
      if (start === null || end === null || end < start) return [];
      return load()
        .filter(o => o.startDate !== null
          && o.occurredAt === null
          && o.lifecycleStatus !== OCCURRENCE_STATUS.CANCELLED
          && o.startDate >= start
          && o.startDate <= end)
        .sort((a, b) => a.startDate - b.startDate || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    }

    /* An interaction that needed no plan. "I ran into Ryan after church" is a real record
       of real contact, and requiring a Plan first would mean inventing an intention the
       user never had purely to satisfy a schema. It has no startDate, so it is invisible
       to `linkable()` and can never reach a calendar. */
    function recordInteraction(input = {}) {
      const at = finite(input.occurredAt, now());
      return create({
        ...input,
        startDate: finite(input.startDate, null),
        endDate: finite(input.endDate, null),
        occurredAt: at,
        lifecycleStatus: OCCURRENCE_STATUS.COMPLETED,
        confirmationStatus: CONFIRMATION_STATUS.CONFIRMED_BY_USER
      });
    }

    /* Marking a plan as something that happened. The time defaults to when it was held
       rather than to now, because a dinner confirmed the next morning happened at dinner. */
    function markOccurred(id, { occurredAt = null, channel = null } = {}) {
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      /* An answered plan is changed by `correctOutcome` or not at all, so this cannot quietly
         turn "it didn't happen" back into a meeting from any caller that happens to hold an id. */
      if (isAnswered(existing)) return { ok: false, reason: 'answered', occurrence: existing };
      return update(id, {
        lifecycleStatus: OCCURRENCE_STATUS.COMPLETED,
        occurredAt: finite(occurredAt, existing.startDate ?? now()),
        channel: CHANNEL_VALUES.includes(channel) ? channel : existing.channel
      });
    }

    // Whether a planned time is over, by the store's own clock.
    const hasEnded = occurrence => {
      const end = occurrenceEnd(occurrence);
      return end !== null && end <= now();
    };

    /* Plans whose time is over and that nobody has answered for, most recently ended first.

       Derived on every read, and never written: nothing moves a plan into this state, the
       clock simply makes it true, and an answer simply makes it false. So there is nothing to
       keep in step and nothing a crash could leave half-done.

       A plan Tending holds is not returned. Its card asks this question itself and its answer
       belongs to the plan — the bridge carries it to the occurrence, and would overwrite an
       answer recorded here from the plan it follows. Nor is anything undated, still under
       way, already answered, or let go.

       `since` is a floor on when it ended. How far back a question stays worth asking is the
       asker's decision, not the record's. */
    function awaitingOutcome({ since = null, limit = 20 } = {}) {
      const floor = finite(since, null);
      return load()
        .filter(o => o.startDate !== null
          && o.legacyPlanId === null
          && settledOutcome(o) === null
          && hasEnded(o)
          && (floor === null || occurrenceEnd(o) >= floor))
        .sort((a, b) => occurrenceEnd(b) - occurrenceEnd(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    }

    /* Recording what the user said about a plan whose time has come.

       The one write behind "did it happen?", wherever it is asked. Every refusal below leaves
       the record exactly as it was and says why.

       - **Happened** is `markOccurred`, so the plan becomes contact in the only sense Hearth
         has one: `interactions()` returns it, and "when did I last see Carly" is answered
         from it. Nothing else is written. The occurrence already *is* the interaction, so
         there is no second record to keep from duplicating it.
       - **Did not happen** cancels it and says why. No interaction exists, and the plan stays
         on the record as something that was planned, because it was.
       - **The same answer twice** changes nothing and succeeds. A double tap, a retry, a
         second device answering the same question: one settled record.
       - **A different answer** is refused. A plan the user said happened is not quietly
         rewritten as one that did not, or the reverse — a second tap that happens to land on
         the other button is not a correction. Correcting is its own act, `correctOutcome`
         below, reached from a control that says it changes the answer.
       - **A plan Tending holds** is refused: its card asks, and the bridge carries the answer.
       - **A plan that has not begun** is refused. Before its time, letting it go is a
         cancellation, and that is a different question with its own path. */
    function settleOutcome(id, answer, { channel = null } = {}) {
      if (answer !== OUTCOME.HAPPENED && answer !== OUTCOME.DID_NOT_HAPPEN) return { ok: false, reason: 'invalid_answer' };
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      if (existing.legacyPlanId !== null) return { ok: false, reason: 'owned_by_plan', occurrence: existing };
      if (existing.startDate === null) return { ok: false, reason: 'not_scheduled', occurrence: existing };
      if (existing.startDate > now()) return { ok: false, reason: 'not_yet', occurrence: existing };

      const settled = settledOutcome(existing);
      if (settled === answer) return { ok: true, changed: false, outcome: settled, occurrence: existing };
      if (settled !== null) return { ok: false, reason: 'already_settled', outcome: settled, occurrence: existing };

      const written = answer === OUTCOME.HAPPENED
        ? markOccurred(id, { channel })
        : update(id, { lifecycleStatus: OCCURRENCE_STATUS.CANCELLED, outcome: OUTCOME.DID_NOT_HAPPEN });
      if (!written.ok) return { ok: false, reason: written.reason, occurrence: existing };
      return { ok: true, changed: true, outcome: answer, occurrence: written.occurrence };
    }

    /* The user changing an answer they already gave: it did happen after all, or it didn't.

       People mis-tap, and an answer that can never be changed is one Hearth would be holding
       against them. So this is the one write that may move an occurrence from one answer to
       the other — and only that. It is not an undo: there is no road back to "unknown", and
       nothing here keeps a trail of earlier answers. The occurrence holds one answer, the
       latest one the user gave.

       Every consequence of the answer lives on this record, so correcting it here corrects
       them all at once. `interactions()`, `lastInteraction()`, shared history, people-query
       and `get_person_context` all read `occurredAt` from this record and nothing else —
       there is no second interaction record to find, guess at, or leave behind.

       - **Did not happen → happened** is exactly what "It happened" writes: completed, at the
         time the plan was held.
       - **Happened → did not happen** takes `occurredAt` away, and the channel with it, so no
         read can go on counting an evening the user says never took place.
       - **The same answer again** changes nothing and writes nothing.
       - **Anything without an answer** is refused: there is nothing to correct, and answering
         is `settleOutcome`'s job. A plan let go is not an answer either.
       - **A plan Tending holds** is refused, as it is for `settleOutcome`: its answer lives on
         the plan row and the bridge would carry the old one straight back. */
    function correctOutcome(id, answer) {
      if (answer !== OUTCOME.HAPPENED && answer !== OUTCOME.DID_NOT_HAPPEN) return { ok: false, reason: 'invalid_answer' };
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      if (existing.legacyPlanId !== null) return { ok: false, reason: 'owned_by_plan', occurrence: existing };
      if (existing.startDate === null) return { ok: false, reason: 'not_scheduled', occurrence: existing };
      /* A record left sitting in the future by an older build must not be corrected into an
         evening that happens next week; nothing may write contact at a time that has not come. */
      if (existing.startDate > now()) return { ok: false, reason: 'not_yet', occurrence: existing };
      const previous = settledOutcome(existing);
      if (!isAnswered(existing)) return { ok: false, reason: 'not_answered', outcome: previous, occurrence: existing };
      if (previous === answer) return { ok: true, changed: false, outcome: previous, previous, occurrence: existing };

      const written = answer === OUTCOME.HAPPENED
        ? write(id, { lifecycleStatus: OCCURRENCE_STATUS.COMPLETED, occurredAt: existing.startDate, outcome: null })
        : write(id, { lifecycleStatus: OCCURRENCE_STATUS.CANCELLED, occurredAt: null, channel: null, outcome: OUTCOME.DID_NOT_HAPPEN });
      if (!written.ok) return { ok: false, reason: written.reason, occurrence: existing };
      return { ok: true, changed: true, outcome: answer, previous, occurrence: written.occurrence };
    }

    /* A caller may supply `createdAt` — migration does, so a plan made in June keeps its
       June. Everything else omits it and gets now, which is what a new plan means. */
    function create(input) {
      const occurrence = normalizeOccurrence({ ...input, createdAt: finite(input?.createdAt, now()), updatedAt: now() }, { now, createId });
      if (!occurrence) return { ok: false, reason: 'invalid_occurrence' };
      load().push(occurrence);
      if (!persist()) {
        load().pop();
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, occurrence };
    }

    /* Patches are merged onto the stored record, never onto a caller's stale copy, so two
       surfaces editing different fields of the same occurrence cannot erase each other.

       One refusal lives here rather than in any caller, so no path can forget it: once the
       user has said how a plan went, its time is part of what they said. Moving a calendar
       event, dragging a block, or asking the agent to "make it Sunday" may not carry a dinner
       that happened last Wednesday into next week, or turn one that fell through into a plan
       that is coming up. A new evening is a new plan. Everything else about the record — its
       title, where it was, who was there — stays editable. */
    function update(id, patch) {
      /* `hasOwnProperty` rather than `!== undefined`: a patch carrying an explicit `undefined`
         still overwrites, because the merge spreads it, so it has to be judged as a change. */
      const previous = find(id);
      if (previous && isAnswered(previous) && patch && SCHEDULE_FIELDS.some(field =>
        Object.prototype.hasOwnProperty.call(patch, field)
        && (field === 'allDay' ? patch.allDay === true : finite(patch[field], null)) !== previous[field])) {
        return { ok: false, reason: 'answered', occurrence: previous };
      }
      return write(id, patch);
    }
    function write(id, patch) {
      const list = load();
      const index = list.findIndex(o => String(o.id) === String(id));
      if (index === -1) return { ok: false, reason: 'not_found' };
      const previous = list[index];
      const merged = normalizeOccurrence({ ...previous, ...(patch || {}), id: previous.id, createdAt: previous.createdAt, updatedAt: now() }, { now, createId });
      if (!merged) return { ok: false, reason: 'invalid_occurrence' };
      list[index] = merged;
      if (!persist()) {
        list[index] = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, occurrence: merged, previous };
    }

    /* Cancelling is a state, not a deletion. What happens to any linked calendar event is
       a separate decision the user makes, and it is never taken from here.

       Letting go is a decision about an evening still ahead. One the user has answered for has
       nothing left to let go of, and cancelling it would write a record that contradicts itself
       — cancelled, and still counted as contact. */
    function cancel(id) {
      const existing = find(id);
      if (existing && isAnswered(existing)) return { ok: false, reason: 'answered', occurrence: existing };
      return update(id, { lifecycleStatus: OCCURRENCE_STATUS.CANCELLED });
    }

    /* Actually remove the record. Only the sync coordinator calls this, and only when the
       calendar it mirrors is confirmed to no longer hold the event — the calendar and
       Hearth are meant to be one shared time layer, so an event deleted there is a plan
       that no longer exists here either.

       Memories are untouched by this. They live in their own store keyed by person, not
       by occurrence, so removing a plan never removes what was remembered about it. */
    function remove(id) {
      const list = load();
      const index = list.findIndex(o => String(o.id) === String(id));
      if (index === -1) return { ok: false, reason: 'not_found' };
      const [removed] = list.splice(index, 1);
      if (!persist()) {
        list.splice(index, 0, removed);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, removed };
    }

    /* One-time adoption of existing plans. Idempotent by `legacyPlanId`, so running it
       again after a partial write adds only what is missing rather than duplicating a
       person's whole week. */
    function migrateFromPlans(plans) {
      const list = load();
      const seen = new Set(list.map(o => o.legacyPlanId).filter(Boolean));
      const added = [];
      (Array.isArray(plans) ? plans : []).forEach(plan => {
        if (!plan || plan.id === undefined || seen.has(String(plan.id))) return;
        const occurrence = occurrenceFromPlan(plan, { now, createId });
        if (!occurrence) return;
        seen.add(String(plan.id));
        list.push(occurrence);
        added.push(occurrence);
      });
      if (!added.length) return { ok: true, added: 0, occurrences: [] };
      if (!persist()) {
        added.forEach(o => {
          const i = list.indexOf(o);
          if (i !== -1) list.splice(i, 1);
        });
        return { ok: false, reason: 'persistence_failed', added: 0, occurrences: [] };
      }
      return { ok: true, added: added.length, occurrences: added };
    }

    const reload = () => { records = null; return load().length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, find, forPerson, linkable, byLegacyPlanId, byMutationId, bySourceId,
      interactions, lastInteraction, scheduled, hasEnded, awaitingOutcome, isAnswered,
      create, update, cancel, remove, recordInteraction, markOccurred, settleOutcome, correctOutcome, migrateFromPlans, reload
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION,
    OCCURRENCE_STATUS, OUTREACH_STATUS, CONFIRMATION_STATUS, CALENDAR_ELIGIBLE, OUTCOME,
    INTERACTION_CHANNEL, CHANNEL_VALUES,
    normalizeOccurrence, occurrenceFromPlan, planLifecycle, occurrenceEnd, settledOutcome, isAnswered,
    createOccurrenceStore, deviceTimeZone
  });
});
