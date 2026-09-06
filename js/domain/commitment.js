/* Something the user said they would do, held so Hearth can tell a promise from a note.

   This is not a new store. `fireside_commitments` already existed, already persisted,
   already completed, and already renders in Tending as the open follow-up list — replacing
   it would have thrown away a working surface for fields that can simply be added. So this
   file is discipline over the array that is already there: the same key, the same records,
   the same readers, with the four things a promise needs and a reminder does not.

       kind         what sort of thing this is — see below
       owedToPersonId  the person it was made *to*, which is not always the person it is about
       dueAt        when it is owed, so "tomorrow" survives the sentence it arrived in
       provenance   why Hearth believes this exists

   `kind` is a small typed field rather than a `promised: true` boolean, because the domain
   really does have several origins and booleans accumulate: a second one would arrive for
   "did the user ask to be reminded", a third for "did Hearth suggest it", and the
   combinations would stop meaning anything. Four values, each of which changes what Hearth
   is allowed to say:

       promise    the user told someone they would do it. Only this one may ever be
                  described back as "you told your dad you'd call" — saying that about
                  anything else manufactures an obligation to another person, which the
                  product forbids outright.
       intention  the user's own resolve, told to no one. "I should call Dad."
       reminder   the user asked to be reminded. A request, not a debt.
       follow_up  Hearth's own bookkeeping after an outreach the user began. Every record
                  written before this file existed is one of these, which is what it is.

   The list is mutated in place rather than replaced, because `COMMITMENTS` in app.js is a
   live array that a dozen render paths already hold a reference to. Handing them a new
   array would leave every one of them reading the old one. */
(function installCommitments(root, factory) {
  const api = factory();
  if (root) root.HearthCommitments = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function commitmentFactory() {
  'use strict';

  const STORAGE_KEY = 'fireside_commitments';

  const COMMITMENT_KIND = Object.freeze({
    PROMISE: 'promise',
    INTENTION: 'intention',
    REMINDER: 'reminder',
    FOLLOW_UP: 'follow_up'
  });
  const KIND_VALUES = Object.freeze(Object.values(COMMITMENT_KIND));

  /* What doing the thing would actually amount to — which is a different question from
     what kind of commitment it is, and the one that decides whether "I did" is evidence
     two people spoke.

     `kind` describes the origin of the commitment: whether the user told someone, resolved
     privately, or asked to be reminded. It says nothing about the action. "I told Dad I'd
     call him" and "I told Mom I'd buy her a present" are both promises; only one of them
     is contact when it is done. Deriving contact from `kind` would have Hearth recording a
     conversation with Mom because a present was bought, and the record of when the user
     last spoke to someone has to be trustworthy or it is worse than absent.

     So the action carries its own field, decided once when the commitment is created and
     read deterministically at completion:

       interaction      doing it means contacting or being with that person — call, text,
                        visit, ask them something. Completing it is contact.
       non_interaction  doing it involves the person but not their company — buy a gift,
                        book a table, plan a party, order flowers.
       unknown          Hearth was not told, and does not guess.

     `unknown` is the default and it writes nothing. Every commitment stored before this
     field existed reads as unknown, which is the honest reading: Hearth genuinely does not
     know what those actions were. Under-recording is recoverable — the user can still say
     "I talked to Dad" — and a fabricated meeting is not. */
  const COMPLETION_EFFECT = Object.freeze({
    INTERACTION: 'interaction',
    NON_INTERACTION: 'non_interaction',
    UNKNOWN: 'unknown'
  });
  const COMPLETION_EFFECT_VALUES = Object.freeze(Object.values(COMPLETION_EFFECT));

  /* The states app.js already uses. `waiting` is a real and important one — the user did
     reach out and is waiting to hear back — and it is neither open nor resolved. */
  const COMMITMENT_STATUS = Object.freeze({
    OPEN: 'open',
    WAITING: 'waiting',
    CLOSED: 'closed',
    RELEASED: 'released'
  });
  const STATUS_VALUES = Object.freeze(Object.values(COMMITMENT_STATUS));
  // States that still ask something of the user. Everything else is settled.
  const UNRESOLVED = Object.freeze([COMMITMENT_STATUS.OPEN, COMMITMENT_STATUS.WAITING]);

  const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const oneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
  /* `Number(null)` is 0, so an absent due date would become midnight on 1 January 1970 —
     and an epoch due date makes every commitment permanently overdue. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const personId = value => (value === null || value === undefined || value === '') ? null : String(value);

  function defaultCreateId() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.randomUUID === 'function') return `cmt-${c.randomUUID()}`;
    return `cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function normalizeProvenance(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return {
      sourceType: text(raw.sourceType, 40) || 'manual',
      /* The thing in the world this commitment came from, when there was one — the message
         Hearth read it in. Distinct from `mutationId`, which only answers whether this exact
         write already happened. Null on everything written before it existed. */
      sourceId: raw.sourceId == null ? null : text(raw.sourceId, 200),
      sessionId: raw.sessionId == null ? null : text(raw.sessionId, 128),
      turnId: raw.turnId == null ? null : text(raw.turnId, 128),
      mutationId: raw.mutationId == null ? null : text(raw.mutationId, 128),
      createdAt: finite(raw.createdAt, null)
    };
  }

  /* Unknown fields are kept rather than dropped. Records here carry `asks`, `groupActivity`,
     `groupKey`, `remindAt`, `channel` and `releasedAt`, all of which existing surfaces read
     and none of which this file has any business deciding about. Normalizing by whitelist
     would quietly delete a working feature. */
  function normalizeCommitment(raw, { now = Date.now, createId = defaultCreateId } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const made = finite(raw.made, finite(raw.createdAt, now()));
    return {
      ...raw,
      id: raw.id === undefined || raw.id === null || raw.id === '' ? createId() : raw.id,
      personId: personId(raw.personId),
      personName: text(raw.personName, 120) || null,
      text: text(raw.text, 500),
      kind: oneOf(raw.kind, KIND_VALUES, COMMITMENT_KIND.FOLLOW_UP),
      /* Who the promise was made to. Defaulted for a promise — "I promised Dad I'd call
         him" names one person in both roles — and left null otherwise, because a note
         about someone is owed to nobody and pretending otherwise is how Hearth would
         invent a social obligation. */
      owedToPersonId: raw.owedToPersonId !== undefined
        ? personId(raw.owedToPersonId)
        : (raw.kind === COMMITMENT_KIND.PROMISE ? personId(raw.personId) : null),
      /* Absent means unknown, never "no". A record written before this field existed is
         one Hearth was never told about, and it must not be read as a task with nobody in
         it any more than as a conversation. */
      completionEffect: oneOf(raw.completionEffect, COMPLETION_EFFECT_VALUES, COMPLETION_EFFECT.UNKNOWN),
      dueAt: finite(raw.dueAt, finite(raw.remindAt, null)),
      status: oneOf(raw.status === 'done' ? COMMITMENT_STATUS.CLOSED : raw.status, STATUS_VALUES, COMMITMENT_STATUS.OPEN),
      outcome: raw.outcome === undefined ? null : raw.outcome,
      made,
      createdAt: finite(raw.createdAt, made),
      completedAt: finite(raw.completedAt, null),
      releasedAt: finite(raw.releasedAt, null),
      provenance: normalizeProvenance(raw.provenance),
      idempotencyKey: raw.idempotencyKey == null ? null : String(raw.idempotencyKey).slice(0, 200)
    };
  }

  /* ── Completing a commitment, and what that does or does not prove ──────────────────

     Completion alone is not evidence of contact. Hearth writes an occurrence only when the
     action itself was contact *and* the user said they did it. Everything below is the one
     implementation of that rule; both the Tending answer and the agent's
     complete_commitment call it, because two implementations of "did they speak" would
     eventually disagree and the user would have no way to tell which record was true. */

  const completionEffectOf = commitment =>
    oneOf(commitment?.completionEffect, COMPLETION_EFFECT_VALUES, COMPLETION_EFFECT.UNKNOWN);

  /* Contact needs somebody to have contacted. A group commitment with no person on it
     resolves to nobody, and an occurrence with no participant answers no question. */
  const completionIsInteraction = commitment =>
    completionEffectOf(commitment) === COMPLETION_EFFECT.INTERACTION
    && personId(commitment?.personId) !== null;

  /* One commitment, one completion occurrence, forever. The id is derived from the
     commitment rather than generated, so a second completion — by another surface, after a
     reload, in a restored backup — finds the first record instead of writing beside it. */
  const completionMutationId = commitmentId => `commitment-completion:${String(commitmentId)}`;

  /* The thing in the user's life that a completion occurrence *is*, named so that any
     write representing it can say so.

     `mutationId` above answers "has this exact write already been made", which catches a
     double tap and a replayed command and nothing else. This answers the larger question:
     is the call the user is describing the call this commitment was about. The agent can
     stamp it on an interaction it records in one turn, and the completion of that
     commitment a turn later finds it and reuses it rather than writing a second record of
     one phone call.

     Time is deliberately not part of this and never becomes part of it. Hearth used to
     treat any contact with the same person within six hours as the same contact, which
     read "I called Dad about school at noon" and "Dad called me about the car at five" as
     one event and quietly threw the second away. Two records may only be treated as one
     when something says they came from the same action. */
  const COMPLETION_SOURCE_TYPE = 'commitment_completion';
  const completionSourceId = commitmentId => `commitment:${String(commitmentId)}`;
  const completionProvenance = (commitmentId, at = null) => ({
    sourceType: COMPLETION_SOURCE_TYPE,
    sourceId: completionSourceId(commitmentId),
    mutationId: completionMutationId(commitmentId),
    createdAt: finite(at, null)
  });

  /* The occurrence Hearth already holds for this exact commitment being completed, if
     there is one.

     Both lookups are causal. The first finds what a completion wrote — including every
     record written before `sourceId` existed, which carries only the derived mutation id.
     The second finds an interaction some other path recorded *as* this commitment's
     completion. Neither asks what else happened near it in time, because proximity is not
     evidence: false duplication is a nuisance, and falsely deleting something the user
     actually did is not recoverable, because they will never know it is missing. */
  function findCompletionOccurrence(occurrences, commitmentId) {
    if (!occurrences || commitmentId === undefined || commitmentId === null || commitmentId === '') return null;
    const written = typeof occurrences.byMutationId === 'function'
      ? occurrences.byMutationId(completionMutationId(commitmentId))
      : [];
    if (written.length) return written[0];
    const causal = typeof occurrences.bySourceId === 'function'
      ? occurrences.bySourceId(completionSourceId(commitmentId))
      : [];
    return causal[0] || null;
  }

  /* Write the interaction a completed commitment proves, if it proves one.

     `occurrences` is the canonical occurrence store, injected rather than imported: this
     file must not decide where interactions live, and the caller already holds the one
     store there is. Returns a reason for every case that wrote nothing, so a caller can
     tell "not contact" from "could not write" and never report the second as the first.

     `interaction` and `created` are separate answers, and keeping them separate is the
     point. `interaction` is whether the two of them actually spoke. `created` is only
     whether this particular call was the one that wrote it down. A completion that finds
     the record another surface wrote a moment earlier did not create anything and the
     contact still happened, so anything that follows from contact — the outreach clock
     above all — has to read the first answer rather than the second. */
  function recordCompletionInteraction({
    commitment, occurrences, at = null, channel = null, confirmedInteraction = false,
    now = Date.now
  } = {}) {
    if (!commitment) return { ok: false, interaction: false, created: false, reason: 'not_found' };
    /* `confirmedInteraction` is the user saying contact happened, not Hearth deciding it
       did. Exactly one answer sets it: "We connected", on a follow-up Hearth raised about
       an outreach the user had already begun. It outranks the stored effect because the
       person answering knows better than the reading of the sentence that created the
       record. Nothing else may pass it — a plain "I did" is not this answer, and using it
       for one would put the whole invariant back where it started. */
    const contact = (confirmedInteraction === true && personId(commitment?.personId) !== null)
      || completionIsInteraction(commitment);
    if (!contact) return { ok: true, interaction: false, created: false, reason: 'not_an_interaction' };
    if (!occurrences || typeof occurrences.recordInteraction !== 'function') {
      // The contact still happened. Hearth simply has nowhere to put it, and says so.
      return { ok: false, interaction: true, created: false, reason: 'occurrences_unavailable' };
    }

    const already = findCompletionOccurrence(occurrences, commitment.id);
    if (already) {
      return { ok: true, interaction: true, created: false, occurrenceId: String(already.id), reason: 'already_recorded' };
    }

    const when = finite(at, finite(commitment.completedAt, now()));
    const created = occurrences.recordInteraction({
      participantIds: [String(commitment.personId)],
      title: commitment.text || 'Reached out',
      // Unknown is a real answer. Hearth was told it happened, not how.
      channel,
      occurredAt: when,
      provenance: completionProvenance(commitment.id, when)
    });
    if (!created || created.ok === false) {
      return { ok: false, interaction: true, created: false, reason: (created && created.reason) || 'persistence_failed' };
    }
    return { ok: true, interaction: true, created: true, occurrenceId: String(created.occurrence.id) };
  }

  /* `list()` returns the live array this store works on, and `persist()` writes it. Both
     are injected so the app can hand over the array every render path already holds while
     a test hands over a plain one. */
  function createCommitmentStore({ list, persist, now = Date.now, createId = defaultCreateId } = {}) {
    if (typeof list !== 'function' || typeof persist !== 'function') {
      throw new Error('createCommitmentStore requires list() and persist()');
    }

    const all = () => list().slice();
    const find = id => list().find(item => item && String(item.id) === String(id)) || null;
    const indexOf = id => list().findIndex(item => item && String(item.id) === String(id));

    /* Change one record and prove it reached storage before reporting success. On failure
       the record is put back exactly as it was, so a caller can tell the user the truth. */
    function mutate(id, apply) {
      const index = indexOf(id);
      if (index === -1) return { ok: false, reason: 'not_found' };
      const live = list();
      const previous = live[index];
      const next = normalizeCommitment({ ...previous, ...apply(previous) }, { now, createId });
      if (!next) return { ok: false, reason: 'invalid_commitment' };
      live[index] = next;
      if (!persist(live)) {
        live[index] = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, commitment: next, previous };
    }

    function create(input = {}) {
      const at = now();
      const record = normalizeCommitment({
        ...input,
        id: input.id || createId(),
        made: finite(input.made, at),
        createdAt: finite(input.createdAt, at),
        status: input.status || COMMITMENT_STATUS.OPEN
      }, { now, createId });
      if (!record) return { ok: false, reason: 'invalid_commitment' };
      if (!record.text) return { ok: false, reason: 'empty_text' };
      if (!record.personId && !record.groupActivity) return { ok: false, reason: 'unresolved_person' };

      const live = list();
      if (record.idempotencyKey) {
        const seen = live.find(item => item && item.idempotencyKey === record.idempotencyKey);
        if (seen) return { ok: true, commitment: seen, duplicate: true, reason: 'idempotency_key' };
      }
      live.unshift(record);
      if (!persist(live)) {
        const index = live.indexOf(record);
        if (index !== -1) live.splice(index, 1);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, commitment: record, duplicate: false };
    }

    /* Kept. Completing something already settled is refused rather than quietly repeated,
       because the second completion would move the timestamp and Hearth would then be
       wrong about when the user actually did it. */
    function complete(id, { outcome = 'kept', at = null } = {}) {
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      if (!UNRESOLVED.includes(existing.status)) return { ok: false, reason: 'already_resolved', commitment: existing };
      const when = finite(at, now());
      return mutate(id, () => ({ status: COMMITMENT_STATUS.CLOSED, outcome, completedAt: when, closed: when }));
    }

    /* Let go. Not a deletion and not a failure — "not this week" is capacity, and the
       record stays in history saying exactly that. */
    function release(id, { outcome = 'let_go', at = null } = {}) {
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      if (existing.status === COMMITMENT_STATUS.CLOSED) return { ok: false, reason: 'already_completed', commitment: existing };
      if (existing.status === COMMITMENT_STATUS.RELEASED) return { ok: true, commitment: existing, alreadyReleased: true };
      const when = finite(at, now());
      return mutate(id, () => ({ status: COMMITMENT_STATUS.RELEASED, outcome, releasedAt: when }));
    }

    function reschedule(id, dueAt) {
      const existing = find(id);
      if (!existing) return { ok: false, reason: 'not_found' };
      if (!UNRESOLVED.includes(existing.status)) return { ok: false, reason: 'already_resolved', commitment: existing };
      const when = finite(dueAt, null);
      if (when === null) return { ok: false, reason: 'invalid_time' };
      return mutate(id, () => ({ dueAt: when }));
    }

    /* Remove outright. Only whole-moment undo uses this: the user withdrawing something
       they just said is different from letting a real commitment go, and leaving a
       released record behind would have Hearth remembering a promise that was never made. */
    function forget(id) {
      const index = indexOf(id);
      if (index === -1) return { ok: true, missing: true };
      const live = list();
      const [removed] = live.splice(index, 1);
      if (!persist(live)) {
        live.splice(index, 0, removed);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, removed };
    }

    /* What the user still owes, soonest first. Anything with no due date sorts after
       everything that has one — an undated intention is not more urgent than a promise
       due this afternoon merely because it was said first. */
    function unresolved({ personId: forPerson = null, kinds = [], dueBefore = null, limit = 20 } = {}) {
      const kindFilter = (Array.isArray(kinds) ? kinds : []).filter(kind => KIND_VALUES.includes(kind));
      const ceiling = finite(dueBefore, null);
      return list()
        .filter(item => item && UNRESOLVED.includes(item.status))
        .filter(item => forPerson === null || String(item.personId) === String(forPerson) || String(item.owedToPersonId) === String(forPerson))
        .filter(item => !kindFilter.length || kindFilter.includes(item.kind))
        .filter(item => ceiling === null || (Number.isFinite(item.dueAt) && item.dueAt <= ceiling))
        .sort((a, b) => {
          const left = Number.isFinite(a.dueAt) ? a.dueAt : Infinity;
          const right = Number.isFinite(b.dueAt) ? b.dueAt : Infinity;
          return left - right || (b.made || 0) - (a.made || 0);
        })
        .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    }

    const overdue = (at = null) => unresolved({ dueBefore: finite(at, now()) });
    const forPerson = id => list().filter(item => item
      && (String(item.personId) === String(id) || String(item.owedToPersonId) === String(id)));
    const byMutationId = mutationId => list().filter(item => item?.provenance?.mutationId === String(mutationId));

    return Object.freeze({
      storageKey: STORAGE_KEY,
      all, find, forPerson, unresolved, overdue, byMutationId,
      create, complete, release, reschedule, forget
    });
  }

  return Object.freeze({
    STORAGE_KEY, COMMITMENT_KIND, COMMITMENT_STATUS, KIND_VALUES, STATUS_VALUES, UNRESOLVED,
    COMPLETION_EFFECT, COMPLETION_EFFECT_VALUES, COMPLETION_SOURCE_TYPE,
    completionEffectOf, completionIsInteraction, completionMutationId, completionSourceId,
    completionProvenance, findCompletionOccurrence, recordCompletionInteraction,
    normalizeCommitment, createCommitmentStore
  });
});
