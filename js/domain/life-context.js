/* What Hearth was told: the facts, preferences, and life events that arrive in a sentence
   rather than through a form.

   Most of what a person says in passing already has a home here. A moment worth keeping is
   a canonical Memory. Something they mean to do is a commitment in Tending. A time they
   are claiming is an Occurrence. Those stores exist, they are verified, and nothing in
   this file duplicates them.

   What had no home is the small durable truth — "Claire started medical school", "Mom
   loved that gold necklace", "Jake moved back to Utah". The nearest existing shape was
   `person.details`, an array of plain strings, and it is the wrong shape for this for one
   reason: a string cannot be corrected. When the user says "wait, that was Sarah, not
   Claire", a correction has to find the earlier claim, retire it, and leave a trail
   explaining why the two disagree. Strings in an array support none of that, so a wrong
   fact told to Hearth in conversation could only ever be appended around, never replaced —
   and Hearth would go on repeating it. Details stay exactly as they are: what the user
   typed themselves, which they can already edit and delete by hand.

   So a note here carries the three things a spoken fact needs and a typed one does not:
   where it came from, whether it is still true, and what replaced it if it is not.

   Nothing here is a score, a ranking, or an inference. A note is a record of something the
   user said, held so it can be read back to them and corrected by them. Hearth states what
   it was told and does not interpret what it did not see.

   Storage is injected, so the same store sits on localStorage in the app and on a Map in a
   test. */
(function installLifeContext(root, factory) {
  const api = factory();
  if (root) {
    root.HearthLifeContextStore = api;
    /* One store per device, built here rather than by whoever writes to it.

       The agent is the only writer today, but it is not the only reader — a person's page
       shows what Hearth was told about them. Building the store inside the agent bridge
       would mean that in any build where the agent does not install, notes already on disk
       would silently stop appearing, which looks exactly like losing them. And two stores
       over one key is worse still: each would hold its own copy and quietly overwrite the
       other's writes. */
    if (!root.HearthLifeContext && root.localStorage) {
      try {
        root.HearthLifeContext = api.createLifeContextStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage on this device: the agent will report it cannot keep things */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function lifeContextFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_life_context_v1';
  const SCHEMA_VERSION = 1;
  const MAX_TEXT = 500;

  /* Three kinds, kept apart because they answer different questions and a later surface
     will want them separately. A fact is a stable truth about someone. A preference is
     something they like or want. A life event is something that happened to them on or
     around a date. Conflating them is how "Mom wants a necklace" and "Mom got a necklace"
     become the same sentence. */
  const NOTE_KIND = Object.freeze({
    FACT: 'fact',
    PREFERENCE: 'preference',
    LIFE_EVENT: 'life_event'
  });
  const KIND_VALUES = Object.freeze(Object.values(NOTE_KIND));

  const NOTE_STATUS = Object.freeze({
    ACTIVE: 'active',
    SUPERSEDED: 'superseded'
  });

  // Where a note came from. `conversation` is the agent; `manual` is a person typing.
  const SOURCE_TYPE = Object.freeze({
    CONVERSATION: 'conversation',
    MANUAL: 'manual',
    CALENDAR: 'calendar',
    SYSTEM: 'system',
    IMPORTED: 'imported'
  });
  const SOURCE_VALUES = Object.freeze(Object.values(SOURCE_TYPE));

  const uniqueIds = ids => [...new Set((Array.isArray(ids) ? ids : [])
    .filter(id => id !== null && id !== undefined && id !== '')
    .map(String))];

  const clean = (value, max = MAX_TEXT) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  /* Words, lowercased and stripped of punctuation. Used for both search and the duplicate
     fingerprint, so "Mom loved that gold necklace!" and "mom loved that gold necklace"
     are one fact rather than two. */
  const words = value => clean(value, MAX_TEXT)
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  /* Very common words carry no signal for either matching or duplicate detection, and
     leaving them in makes every note look slightly like every other note. */
  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'the', 'that', 'this', 'is', 'was', 'are', 'were', 'to', 'of', 'in',
    'on', 'at', 'for', 'with', 'it', 'he', 'she', 'they', 'i', 'we', 'you', 'his', 'her',
    'their', 'my', 'our', 'your', 'had', 'has', 'have', 'be', 'been', 'as', 'so', 'but',
    'about', 'really', 'just', 'very'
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

  /* The semantic fingerprint. Same kind, same people, same meaningful words in any order.
     Deliberately order-insensitive: a realtime session that hears the same sentence twice
     rarely transcribes it identically twice, and two records of one fact is the failure
     the user actually notices. */
  function noteFingerprint(kind, personIds, text) {
    const bag = [...new Set(meaningfulWords(text))].sort().join(' ');
    return hash(`${kind}|${uniqueIds(personIds).sort().join(',')}|${bag}`);
  }

  const isDateOnly = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

  function defaultCreateId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `note-${cryptoObject.randomUUID()}`;
    return `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function normalizeProvenance(raw, fallbackTime) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const sourceType = SOURCE_VALUES.includes(source.sourceType) ? source.sourceType : SOURCE_TYPE.MANUAL;
    const at = Number(source.createdAt);
    return {
      sourceType,
      sessionId: source.sessionId == null ? null : String(source.sessionId).slice(0, 128),
      turnId: source.turnId == null ? null : String(source.turnId).slice(0, 128),
      mutationId: source.mutationId == null ? null : String(source.mutationId).slice(0, 128),
      createdAt: Number.isFinite(at) && at > 0 ? at : fallbackTime
    };
  }

  function normalizeNote(raw, fallback = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const kind = KIND_VALUES.includes(raw.kind) ? raw.kind : NOTE_KIND.FACT;
    const text = clean(raw.text);
    if (!text) return null;
    const personIds = uniqueIds(raw.personIds);
    const createdAt = Number(raw.createdAt);
    const at = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : (fallback.createdAt || Date.now());
    const status = raw.status === NOTE_STATUS.SUPERSEDED ? NOTE_STATUS.SUPERSEDED : NOTE_STATUS.ACTIVE;
    return {
      id: String(raw.id || fallback.id || defaultCreateId()),
      schemaVersion: SCHEMA_VERSION,
      kind,
      personIds,
      text,
      occurredOn: isDateOnly(raw.occurredOn) ? raw.occurredOn : null,
      createdAt: at,
      status,
      supersededBy: raw.supersededBy == null ? null : String(raw.supersededBy),
      supersedes: raw.supersedes == null ? null : String(raw.supersedes),
      provenance: normalizeProvenance(raw.provenance, at),
      idempotencyKey: raw.idempotencyKey == null ? null : String(raw.idempotencyKey).slice(0, 200),
      fingerprint: String(raw.fingerprint || noteFingerprint(kind, personIds, text))
    };
  }

  const validStore = value => !!value
    && value.version === SCHEMA_VERSION
    && Array.isArray(value.notes)
    && value.notes.every(note => note && typeof note.id === 'string' && typeof note.text === 'string' && Array.isArray(note.personIds));

  function createLifeContextStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createLifeContextStore requires a storage adapter with read and write');
    }

    let records = null;

    function load() {
      if (records) return records;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      const notes = validStore(parsed)
        ? parsed.notes.map(note => normalizeNote(note)).filter(Boolean)
        : [];
      records = notes;
      return records;
    }

    /* Write, then read back and compare. A note Hearth said it kept and did not keep is
       worse than a note it refused to keep, because the user stops checking. */
    function persist(candidate) {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, notes: candidate });
      if (storage.write(storageKey, payload) === false) return false;
      let readback = null;
      try { readback = storage.read(storageKey); } catch (e) { return false; }
      if (readback !== payload) return false;
      return true;
    }

    /* Every mutation goes through here so no path can change the list in memory without
       proving the change reached storage. On failure the in-memory list is left exactly as
       it was, which is what lets a caller report an honest failure. */
    function commit(nextNotes) {
      const previous = records;
      records = nextNotes;
      if (persist(nextNotes)) return true;
      records = previous;
      return false;
    }

    const all = () => load().slice().sort((a, b) => b.createdAt - a.createdAt);
    const active = () => all().filter(note => note.status === NOTE_STATUS.ACTIVE);
    const find = noteId => load().find(note => note.id === String(noteId)) || null;
    const forPerson = personId => active().filter(note => note.personIds.includes(String(personId)));

    /* Recording a note is idempotent twice over.

       The turn key catches the mechanical duplicate: a realtime session that reconnects
       mid-turn, or a tool result delivered twice, arrives with the same key and gets the
       same note back rather than a second one.

       The fingerprint catches the human duplicate: the same fact said again in different
       words on a different day. That one only counts against notes that are still active,
       because a fact that was corrected and then said again is the user reinstating it,
       and reinstating should work. */
    function record(input = {}) {
      const at = now();
      const note = normalizeNote({ ...input, createdAt: input.createdAt ?? at }, { createdAt: at, id: createId() });
      if (!note) return { ok: false, reason: 'invalid_note' };
      if (!note.personIds.length) return { ok: false, reason: 'unresolved_person' };

      const list = load();
      if (note.idempotencyKey) {
        const seen = list.find(item => item.idempotencyKey && item.idempotencyKey === note.idempotencyKey);
        if (seen) return { ok: true, note: seen, duplicate: true, reason: 'idempotency_key' };
      }
      const twin = list.find(item => item.status === NOTE_STATUS.ACTIVE && item.fingerprint === note.fingerprint);
      if (twin) return { ok: true, note: twin, duplicate: true, reason: 'fingerprint' };

      if (!commit([note, ...list])) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, note, duplicate: false };
    }

    /* Retiring a note rather than deleting it. The old claim stops being true without
       stopping having been said, which is what makes a correction explainable later. */
    function supersede(noteId, { replacementId = null } = {}) {
      const list = load();
      const index = list.findIndex(note => note.id === String(noteId));
      if (index < 0) return { ok: false, reason: 'not_found' };
      if (list[index].status === NOTE_STATUS.SUPERSEDED) return { ok: true, note: list[index], alreadySuperseded: true };
      const next = list.slice();
      next[index] = {
        ...list[index],
        status: NOTE_STATUS.SUPERSEDED,
        supersededBy: replacementId == null ? null : String(replacementId)
      };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, note: next[index] };
    }

    /* Search over active notes only. Scoring is plain word overlap — no model, no
       embedding, nothing that could return a confident wrong answer. A retrieval that
       finds nothing must be able to say so, because "I do not have that" is a true answer
       and a guess is not. */
    function search({ personIds = [], query = '', kinds = [], limit = 8 } = {}) {
      const wanted = uniqueIds(personIds);
      const kindFilter = (Array.isArray(kinds) ? kinds : []).filter(kind => KIND_VALUES.includes(kind));
      const terms = [...new Set(meaningfulWords(query))];
      const cap = Math.max(1, Math.min(20, Number(limit) || 8));

      return active()
        .filter(note => !wanted.length || note.personIds.some(id => wanted.includes(id)))
        .filter(note => !kindFilter.length || kindFilter.includes(note.kind))
        .map(note => {
          if (!terms.length) return { note, score: 1 };
          const bag = new Set(meaningfulWords(note.text));
          const hits = terms.filter(term => bag.has(term)).length;
          return { note, score: hits };
        })
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || b.note.createdAt - a.note.createdAt)
        .slice(0, cap)
        .map(entry => entry.note);
    }

    /* Deleting a person removes them from their notes, and a note with no one left in it
       is dropped — the same rule canonical Memories already follow, so Hearth never keeps
       a claim about someone it no longer has. */
    function removeParticipant(personId) {
      const key = String(personId);
      const list = load();
      if (!list.some(note => note.personIds.includes(key))) return true;
      const kept = list
        .map(note => (note.personIds.includes(key)
          ? { ...note, personIds: note.personIds.filter(id => id !== key) }
          : note))
        .filter(note => note.personIds.length > 0);
      return commit(kept);
    }

    const reload = () => { records = null; return load().length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, active, find, forPerson, search,
      record, supersede, removeParticipant, reload
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION,
    NOTE_KIND, NOTE_STATUS, SOURCE_TYPE, KIND_VALUES,
    normalizeNote, noteFingerprint, meaningfulWords, createLifeContextStore
  });
});
