/* Who Hearth is talking to.

   The Life Model holds the people in the user's world. It has never held the user. That was
   defensible while Hearth's job was to carry other people's details, and it stopped being
   defensible the moment Hearth was meant to be talked to about a life: a note requires at
   least one person id (see `life-context.js` → `record`), so "I'm at BYU studying strategy"
   had nowhere at all to go. It would have had to become a Person — putting the user in their
   own My Folks — or be dropped on the floor.

   So this is the user's own record, and it is deliberately the smallest thing that can be
   true rather than a mirror of the person schema:

   - **A name they chose.** Not an account, not an identity, not a login. What Hearth should
     call them out loud, and nothing else about who they are.
   - **What they have said about themselves.** Free text, in their own words, with where it
     came from and when. Hearth keeps the sentence; it does not parse it into a profile it
     would then be tempted to act on. When a language model is actually attached it can
     retrieve these and reason over them — which is the same division of labour every other
     store here follows.

   What is deliberately not here: any inference. No occupation field, no goals list, no
   "interests" array. Every one of those is a claim Hearth would be making about someone
   rather than something they said, and the first time it is wrong the user learns that
   Hearth invents things. If a structured self ever earns its place, it will be because a
   real reader needed it, and it will be derived from these sentences rather than replacing
   them. */
(function installSelfModel(root, factory) {
  const api = factory();
  if (root) {
    root.HearthSelfModel = api;
    /* One store over one key, for the same reason `life-context.js` says: two would each
       hold their own copy and quietly overwrite the other. */
    if (!root.HearthSelf && root.localStorage) {
      try {
        root.HearthSelf = api.createSelfStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage: callers get an honest false from every write */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function selfModelFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_self_v1';
  const SCHEMA_VERSION = 1;
  const MAX_NAME = 40;
  const MAX_TEXT = 1200;
  const MAX_NOTES = 200;

  /* Where a sentence about the user came from. `first_meeting` is separated from ordinary
     conversation on purpose: it is the only context Hearth has before it knows anything,
     and a later surface reviewing what Hearth thinks it knows should be able to say "you
     told me this the day we met" rather than implying it was learned. */
  const SOURCE = Object.freeze({
    FIRST_MEETING: 'first_meeting',
    CONVERSATION: 'conversation',
    MANUAL: 'manual'
  });
  const SOURCE_VALUES = Object.freeze(Object.values(SOURCE));

  const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  /* Names are typed by people in a hurry, on phones, with autocapitalize on. Trim, collapse,
     and cap — and do not otherwise correct them. Someone who writes their name in lower case
     or in another script meant it. */
  const cleanName = value => clean(value, MAX_NAME);

  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'the', 'that', 'this', 'is', 'was', 'are', 'were', 'to', 'of', 'in',
    'on', 'at', 'for', 'with', 'it', 'my', 'me', 'i', "i'm", 'im', 'am', 'we', 'our', 'be',
    'been', 'as', 'so', 'but', 'about', 'really', 'just', 'very', 'have', 'has', 'had'
  ]);

  const words = value => clean(value, MAX_TEXT)
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  const meaningfulWords = value => words(value).filter(word => !STOP_WORDS.has(word));

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value || '')) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  /* Same sentence in any order of words is the same sentence. Someone who repeats themselves
     across a reconnect should not end up with two copies of their own life. */
  const fingerprintOf = text => hash([...new Set(meaningfulWords(text))].sort().join(' '));

  function defaultCreateId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `self-${cryptoObject.randomUUID()}`;
    return `self-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function normalizeNote(raw, fallback = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const text = clean(raw.text, MAX_TEXT);
    if (!text) return null;
    const at = Number(raw.createdAt);
    const createdAt = Number.isFinite(at) && at > 0 ? at : (fallback.createdAt || Date.now());
    return {
      id: String(raw.id || fallback.id || defaultCreateId()),
      text,
      createdAt,
      source: SOURCE_VALUES.includes(raw.source) ? raw.source : SOURCE.CONVERSATION,
      sessionId: raw.sessionId == null ? null : String(raw.sessionId).slice(0, 128),
      fingerprint: String(raw.fingerprint || fingerprintOf(text))
    };
  }

  const validStore = value => !!value
    && Number(value.version) === SCHEMA_VERSION
    && Array.isArray(value.notes)
    && typeof value.name === 'string';

  function createSelfStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createSelfStore requires a storage adapter with read and write');
    }

    let record = null;

    function load() {
      if (record) return record;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      record = validStore(parsed)
        ? { name: cleanName(parsed.name), notes: parsed.notes.map(note => normalizeNote(note)).filter(Boolean).slice(0, MAX_NOTES) }
        : { name: '', notes: [] };
      return record;
    }

    /* Write, read back, compare — the same rule the life-context store follows. A name Hearth
       said it kept and did not keep is worse than one it refused, because it will then say it
       out loud on the next screen and be wrong. */
    function commit(next) {
      const previous = record;
      const payload = JSON.stringify({ version: SCHEMA_VERSION, name: next.name, notes: next.notes });
      record = next;
      if (storage.write(storageKey, payload) === false) { record = previous; return false; }
      let readback = null;
      try { readback = storage.read(storageKey); } catch (e) { readback = null; }
      if (readback !== payload) { record = previous; return false; }
      return true;
    }

    const getName = () => load().name;

    function setName(value) {
      const name = cleanName(value);
      if (!name) return { ok: false, reason: 'empty_name' };
      const current = load();
      if (current.name === name) return { ok: true, name, unchanged: true };
      if (!commit({ name, notes: current.notes })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, name };
    }

    /* Keeping a sentence the user said about themselves. Idempotent by fingerprint against
       everything still held, so the same answer given twice — a reconnect, a retry, a user
       repeating themselves — is one memory rather than two. */
    function remember(text, { source = SOURCE.CONVERSATION, sessionId = null, createdAt = null } = {}) {
      const at = now();
      const note = normalizeNote({ text, source, sessionId, createdAt: createdAt ?? at }, { createdAt: at, id: createId() });
      if (!note) return { ok: false, reason: 'empty_text' };
      const current = load();
      const twin = current.notes.find(item => item.fingerprint === note.fingerprint);
      if (twin) return { ok: true, note: twin, duplicate: true };
      const notes = [note, ...current.notes].slice(0, MAX_NOTES);
      if (!commit({ name: current.name, notes })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, note, duplicate: false };
    }

    const notes = () => load().notes.slice().sort((a, b) => b.createdAt - a.createdAt);

    function forget(noteId) {
      const current = load();
      const kept = current.notes.filter(note => note.id !== String(noteId));
      if (kept.length === current.notes.length) return { ok: true, missing: true };
      if (!commit({ name: current.name, notes: kept })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true };
    }

    /* Has the user already said something about this?

       Used by the first meeting so it never asks a question they have already answered. It is
       word overlap and nothing cleverer, which is the point: a confident wrong answer here
       means Hearth skips a question it should have asked, or worse, asks one it should not
       have. Overlap can be checked by reading it. */
    function covers(topicWords, { minimumHits = 1 } = {}) {
      const wanted = [...new Set((Array.isArray(topicWords) ? topicWords : []).map(word => String(word).toLocaleLowerCase()))];
      if (!wanted.length) return false;
      const said = new Set(load().notes.flatMap(note => words(note.text)));
      return wanted.filter(word => said.has(word)).length >= Math.max(1, minimumHits);
    }

    /* What a model would be told about who it is talking to. Sentences, newest first, capped —
       never a summary, because a summary is Hearth deciding what mattered. */
    function summary({ limit = 8 } = {}) {
      return notes().slice(0, Math.max(1, Math.min(20, Number(limit) || 8))).map(note => note.text);
    }

    const reload = () => { record = null; return load().notes.length; };

    /* A reset clears the key; this drops the cache so the next read does not resurrect it. */
    const clear = () => commit({ name: '', notes: [] });

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION, SOURCE,
      getName, setName, remember, notes, forget, covers, summary, reload, clear
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION, SOURCE, MAX_NAME, MAX_TEXT,
    cleanName, meaningfulWords, fingerprintOf, normalizeNote, createSelfStore
  });
});
