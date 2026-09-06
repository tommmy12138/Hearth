/* The Journal: what the user wrote or said about a day.

   `docs/architecture/retrieval-contract.md` §6 named this record before anything held it,
   and deferred one read to it — "what happened on the 12th", composed across kinds. This
   file is that record and that composition.

   It is not a Memory and it is not a life-context note, and the difference is what the
   record is *about*. A Memory is a moment worth keeping, attached to the people who were
   in it. A life-context note is a durable truth about somebody — it survives the day it
   was said on. A journal entry is about a day: it belongs to the 12th whether or not it
   names anyone, and it stops being interesting to ask who it is filed under. Those three
   answer different questions, so they stay three stores rather than one store with a
   mode flag. Nothing here reads or writes a Memory.

   Two rules carry most of the weight.

   **Provenance is stated, never inferred.** A record says whether the user wrote it, said
   it aloud, or Hearth composed it, and the store refuses a record that does not say. The
   alternative is guessing from context, which is how "Hearth thinks you felt tired" ends
   up sitting in a person's own diary in their own voice. Hearth stamps the channel it
   knows it used; nothing derives it from the words.

   **A correction supersedes; it never erases.** The same semantics as
   `js/domain/life-context.js`, for the same reason: the earlier version stops being
   treated as true without stopping having been written, so a disagreement stays legible.

   The day composition at the bottom is a pure function of canonical records. It reads no
   store and holds no copy of one — the day view and the agent's day read both call it,
   so the screen and the tool cannot come to different conclusions about the 12th.

   Storage is injected, so the same store sits on localStorage in the app and on a Map in
   a test. */
(function installJournal(root, factory) {
  const api = factory();
  if (root) {
    root.HearthJournalStore = api;
    /* One store per device, built here rather than by whoever writes to it — the same
       reasoning as life context. The agent is a writer but not the only one, and in a
       build where the agent does not install, days already on disk would otherwise stop
       appearing in Tales, which looks exactly like losing them. */
    if (!root.HearthJournal && root.localStorage) {
      try {
        root.HearthJournal = api.createJournalStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage on this device: the surface will say it cannot keep this */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function journalFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_journal_v1';
  const SCHEMA_VERSION = 1;

  /* Longer than a life-context note, which is one claim. A day is a paragraph. */
  const MAX_TEXT = 2000;

  /* How the entry came to exist. Three values, and they are channels rather than degrees
     of belief: `written` is the user typing, `spoken` is the user saying it aloud to
     Hearth, `composed` is Hearth having assembled the words itself.

     `composed` is in the vocabulary because the record type has to be able to say it — a
     day assembled by Hearth and a day the user wrote are not the same thing, and a store
     that cannot tell them apart will eventually read one back as the other. Nothing in
     this phase writes one: composing journal text on the user's behalf is a stated
     non-goal, and the day view assembles canonical records without generating a sentence.

     There is deliberately no default. A record whose origin was not stated is refused
     rather than filed as something the user wrote. */
  const ENTRY_SOURCE = Object.freeze({
    WRITTEN: 'written',
    SPOKEN: 'spoken',
    COMPOSED: 'composed'
  });
  const SOURCE_VALUES = Object.freeze(Object.values(ENTRY_SOURCE));

  const ENTRY_STATUS = Object.freeze({
    ACTIVE: 'active',
    SUPERSEDED: 'superseded'
  });

  const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  const clean = (value, max = MAX_TEXT) => String(value ?? '').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

  const words = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'the', 'that', 'this', 'is', 'was', 'are', 'were', 'to', 'of', 'in',
    'on', 'at', 'for', 'with', 'it', 'he', 'she', 'they', 'i', 'we', 'you', 'his', 'her',
    'their', 'my', 'our', 'your', 'had', 'has', 'have', 'be', 'been', 'as', 'so', 'but',
    'about', 'really', 'just', 'very', 'today'
  ]);
  const meaningfulWords = value => words(value).filter(word => !STOP_WORDS.has(word));

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value || '')) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  /* Same day, same meaningful words in any order. A voice session that hears the same
     sentence twice rarely transcribes it identically, and two copies of one day is the
     failure the user actually notices. */
  const entryFingerprint = (day, text) => hash(`${day}|${[...new Set(meaningfulWords(text))].sort().join(' ')}`);

  const pad = value => String(value).padStart(2, '0');

  /* The local day a timestamp falls in. Local rather than UTC deliberately: a journal is
     kept in the days the person actually lived, and eleven at night is still tonight. */
  function dayOf(timestamp) {
    const at = Number(timestamp);
    if (!Number.isFinite(at)) return null;
    const d = new Date(at);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /* A day string that names a real date. `new Date(2026, 1, 31)` is the 3rd of March, so
     a shape check is not enough — the constructed date is formatted back and compared,
     and a day that did not survive the round trip was never a day. */
  function isDay(value) {
    if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false;
    const [year, month, date] = value.split('-').map(Number);
    const built = new Date(year, month - 1, date);
    return dayOf(built.getTime()) === value;
  }

  /* The bounds of one day, in local time, inclusive at both ends. Every day-scoped read
     states these back, so a caller can see the period it was actually answered about. */
  function dayBounds(day) {
    if (!isDay(day)) return null;
    const [year, month, date] = day.split('-').map(Number);
    const from = new Date(year, month - 1, date, 0, 0, 0, 0).getTime();
    const to = new Date(year, month - 1, date + 1, 0, 0, 0, 0).getTime() - 1;
    return { from, to };
  }

  function defaultCreateId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `entry-${cryptoObject.randomUUID()}`;
    return `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /* Provenance, or nothing. Unlike every other normaliser here this one can fail, because
     an entry whose origin is unknown must not be written at all. */
  function normalizeProvenance(raw, fallbackTime) {
    const stated = raw && typeof raw === 'object' ? raw : {};
    if (!SOURCE_VALUES.includes(stated.source)) return null;
    const at = Number(stated.createdAt);
    return {
      source: stated.source,
      /* Where the words came from, when they came from something with an identity — a message
         Hearth composed this day out of. Null for everything the user wrote or said, which is
         what keeps the two apart at a glance as well as by `source`. */
      sourceId: stated.sourceId == null ? null : String(stated.sourceId).slice(0, 200),
      sessionId: stated.sessionId == null ? null : String(stated.sessionId).slice(0, 128),
      turnId: stated.turnId == null ? null : String(stated.turnId).slice(0, 128),
      mutationId: stated.mutationId == null ? null : String(stated.mutationId).slice(0, 128),
      createdAt: Number.isFinite(at) && at > 0 ? at : fallbackTime
    };
  }

  function normalizeEntry(raw, fallback = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const text = clean(raw.text);
    if (!text) return null;
    const day = isDay(raw.day) ? raw.day : null;
    if (!day) return null;
    const createdAt = Number(raw.createdAt);
    const at = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : (fallback.createdAt || Date.now());
    const provenance = normalizeProvenance(raw.provenance, at);
    if (!provenance) return null;
    return {
      id: String(raw.id || fallback.id || defaultCreateId()),
      schemaVersion: SCHEMA_VERSION,
      day,
      text,
      createdAt: at,
      status: raw.status === ENTRY_STATUS.SUPERSEDED ? ENTRY_STATUS.SUPERSEDED : ENTRY_STATUS.ACTIVE,
      supersededBy: raw.supersededBy == null ? null : String(raw.supersededBy),
      supersedes: raw.supersedes == null ? null : String(raw.supersedes),
      provenance,
      idempotencyKey: raw.idempotencyKey == null ? null : String(raw.idempotencyKey).slice(0, 200),
      fingerprint: String(raw.fingerprint || entryFingerprint(day, text))
    };
  }

  const validStore = value => !!value
    && value.version === SCHEMA_VERSION
    && Array.isArray(value.entries);

  function createJournalStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createJournalStore requires a storage adapter with read and write');
    }

    let records = null;

    function load() {
      if (records) return records;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      /* A malformed record is dropped rather than repaired. There is no honest default for
         a missing day or an unstated origin, and inventing one would put words in the
         user's mouth on a date they may never have written about. */
      records = validStore(parsed) ? parsed.entries.map(entry => normalizeEntry(entry)).filter(Boolean) : [];
      return records;
    }

    /* Write, then read back and compare. An entry Hearth said it kept and did not keep is
       worse than one it refused to keep, because the user stops checking. */
    function persist(candidate) {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, entries: candidate });
      if (storage.write(storageKey, payload) === false) return false;
      let readback = null;
      try { readback = storage.read(storageKey); } catch (e) { return false; }
      return readback === payload;
    }

    function commit(nextEntries) {
      const previous = records;
      records = nextEntries;
      if (persist(nextEntries)) return true;
      records = previous;
      return false;
    }

    /* Newest day first, and within a day the most recently written first. */
    const all = () => load().slice().sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.createdAt - a.createdAt));
    const active = () => all().filter(entry => entry.status === ENTRY_STATUS.ACTIVE);
    const find = entryId => load().find(entry => entry.id === String(entryId)) || null;
    const forDay = (day, { includeSuperseded = false } = {}) =>
      (includeSuperseded ? all() : active()).filter(entry => entry.day === day);

    /* The days the user has actually written about, newest first. Nothing is created by
       asking: a day with no entry is simply not in this list. */
    function days({ limit = 60 } = {}) {
      const cap = Math.max(1, Math.min(365, Number(limit) || 60));
      const counted = new Map();
      for (const entry of active()) counted.set(entry.day, (counted.get(entry.day) || 0) + 1);
      return [...counted.entries()]
        .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        .slice(0, cap)
        .map(([day, entries]) => ({ day, entries }));
    }

    /* Keeping an entry is idempotent twice over, the same two ways life context is: the
       idempotency key catches a tool result delivered twice, and the fingerprint catches
       the same words said again about the same day.

       `replacing` names the entries this write deliberately takes the place of. A
       correction writes the replacement *before* retiring the original, so the original is
       still active when the fingerprint check runs — without this exemption, correcting a
       typo would match its own target, write nothing, and then supersede that target
       against itself, losing the day entirely. */
    function record(input = {}, { replacing = [] } = {}) {
      const at = now();
      const entry = normalizeEntry({ ...input, createdAt: input.createdAt ?? at }, { createdAt: at, id: createId() });
      if (!entry) {
        if (!isDay(input.day)) return { ok: false, reason: 'invalid_day' };
        if (!clean(input.text)) return { ok: false, reason: 'empty_entry' };
        return { ok: false, reason: 'unstated_provenance' };
      }

      const list = load();
      if (entry.idempotencyKey) {
        const seen = list.find(item => item.idempotencyKey && item.idempotencyKey === entry.idempotencyKey);
        if (seen) return { ok: true, entry: seen, duplicate: true, reason: 'idempotency_key' };
      }
      const beingReplaced = new Set((Array.isArray(replacing) ? replacing : []).map(String));
      const twin = list.find(item => item.status === ENTRY_STATUS.ACTIVE
        && item.fingerprint === entry.fingerprint
        && !beingReplaced.has(item.id));
      if (twin) return { ok: true, entry: twin, duplicate: true, reason: 'fingerprint' };

      if (!commit([entry, ...list])) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, entry, duplicate: false };
    }

    /* Retiring an entry rather than deleting it. What the user wrote on the 12th stops
       being what Hearth reads back for the 12th without stopping having been written. */
    function supersede(entryId, { replacementId = null } = {}) {
      const list = load();
      const index = list.findIndex(entry => entry.id === String(entryId));
      if (index < 0) return { ok: false, reason: 'not_found' };
      if (list[index].status === ENTRY_STATUS.SUPERSEDED) return { ok: true, entry: list[index], alreadySuperseded: true };
      const next = list.slice();
      next[index] = { ...list[index], status: ENTRY_STATUS.SUPERSEDED, supersededBy: replacementId == null ? null : String(replacementId) };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, entry: next[index] };
    }

    /* Put a retired entry back. Used only by whole-moment undo: when the correction that
       retired it is itself withdrawn, what it replaced is what the user wrote again. */
    function reinstate(entryId) {
      const list = load();
      const index = list.findIndex(entry => entry.id === String(entryId));
      if (index < 0) return { ok: false, reason: 'not_found' };
      const next = list.slice();
      next[index] = { ...list[index], status: ENTRY_STATUS.ACTIVE, supersededBy: null };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, entry: next[index] };
    }

    /* Remove an entry outright. Reserved for withdrawing a moment that should never have
       been written — "forget what I just said" — which is a different act from correcting
       it. A correction leaves a trail because the words were really written; a withdrawn
       moment leaves none because the user took them back. */
    function forget(entryId) {
      const list = load();
      const index = list.findIndex(entry => entry.id === String(entryId));
      if (index < 0) return { ok: true, missing: true };
      const next = list.filter((_, i) => i !== index);
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, removed: list[index] };
    }

    const byMutationId = mutationId => load().filter(entry => entry.provenance?.mutationId === String(mutationId));

    const reload = () => { records = null; return load().length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, active, find, forDay, days, byMutationId,
      record, supersede, reinstate, forget, reload
    });
  }

  /* ── One day, across kinds ────────────────────────────────────────────────────────

     The read `retrieval-contract.md` §6 deferred here. "What happened on the 12th" is not
     "what was scheduled on the 12th": it composes the plans that stood that day, the
     contact that actually happened, the moments kept, and what the user wrote about it.

     Pure, and bounded by construction. It takes records rather than stores, so the Tales
     surface and the agent's read compose the same day the same way. It refuses a day it
     cannot bound — an unbounded call would be answered with everything Hearth holds,
     which is not an answer to a question about a Tuesday. */
  function composeDay({ day, entries = [], occurrences = [], memories = [], limit = 20 } = {}) {
    const bounds = dayBounds(day);
    if (!bounds) return { ok: false, reason: 'unbounded_day' };
    const cap = Math.max(1, Math.min(50, Number(limit) || 20));
    const within = value => Number.isFinite(value) && value >= bounds.from && value <= bounds.to;

    const list = Array.isArray(occurrences) ? occurrences.filter(Boolean) : [];

    /* Contact that actually happened. `occurredAt` is the whole definition of an
       interaction in js/domain/occurrence.js, and it is the only thing consulted here. */
    const interactions = list
      .filter(occurrence => within(occurrence.occurredAt))
      .sort((a, b) => a.occurredAt - b.occurredAt)
      .slice(0, cap);

    /* Plans that stood that day. A plan that also happened is already an interaction
       above, so it is left out here rather than reported twice — one evening should be
       one row, whichever way Hearth came to know about it. */
    const held = new Set(interactions.map(occurrence => occurrence.id));
    const plans = list
      .filter(occurrence => !held.has(occurrence.id)
        && occurrence.occurredAt == null
        && occurrence.lifecycleStatus !== 'cancelled'
        && within(occurrence.startDate))
      .sort((a, b) => a.startDate - b.startDate)
      .slice(0, cap);

    const kept = (Array.isArray(memories) ? memories.filter(Boolean) : [])
      .filter(memory => within(Number(memory.ts)))
      .sort((a, b) => Number(a.ts) - Number(b.ts))
      .slice(0, cap);

    const written = (Array.isArray(entries) ? entries.filter(Boolean) : [])
      .filter(entry => entry.day === day && entry.status !== ENTRY_STATUS.SUPERSEDED)
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, cap);

    return {
      ok: true,
      day,
      window: bounds,
      entries: written,
      interactions,
      plans,
      memories: kept,
      found: written.length + interactions.length + plans.length + kept.length
    };
  }

  /* The days there is anything to show, newest first. A day Hearth holds nothing for is
     absent rather than empty, which is what keeps the surface from listing every date
     since install. Nothing is written by asking. */
  function daysWithContent({ entries = [], occurrences = [], memories = [], limit = 30 } = {}) {
    const cap = Math.max(1, Math.min(365, Number(limit) || 30));
    const found = new Set();
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (entry && entry.status !== ENTRY_STATUS.SUPERSEDED && isDay(entry.day)) found.add(entry.day);
    }
    for (const occurrence of Array.isArray(occurrences) ? occurrences : []) {
      if (!occurrence) continue;
      if (Number.isFinite(occurrence.occurredAt)) { found.add(dayOf(occurrence.occurredAt)); continue; }
      if (occurrence.lifecycleStatus === 'cancelled') continue;
      if (Number.isFinite(occurrence.startDate)) found.add(dayOf(occurrence.startDate));
    }
    for (const memory of Array.isArray(memories) ? memories : []) {
      if (memory && Number.isFinite(Number(memory.ts))) found.add(dayOf(Number(memory.ts)));
    }
    found.delete(null);
    return [...found].sort((a, b) => (a < b ? 1 : -1)).slice(0, cap);
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION, MAX_TEXT,
    ENTRY_SOURCE, SOURCE_VALUES, ENTRY_STATUS,
    isDay, dayOf, dayBounds, entryFingerprint, meaningfulWords, normalizeEntry,
    createJournalStore, composeDay, daysWithContent
  });
});
