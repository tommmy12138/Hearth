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
    normalizeCommitment, createCommitmentStore
  });
});
