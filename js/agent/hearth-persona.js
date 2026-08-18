/* Who Hearth is, to this one person.

   Three preferences that all answer the same question — what is it like to be spoken to by
   this Hearth — and are therefore kept together rather than scattered across the surfaces
   that happen to set them:

   - **A name.** Every Hearth is called Hearth until its user calls it something else. The
     first one was called Andie, and that is lore rather than a default: hard-wiring the
     founder's name onto everybody's Hearth would turn a small piece of history into a
     product decision nobody made.
   - **A way of being.** Three starting points and an open one. The stored form is an
     instruction sentence, not only an enum, because "be warm but challenge me when I'm
     making excuses" cannot survive being reduced to one of three buttons — and the model
     that eventually reads this can act on a sentence.
   - **A voice.** The choice, not the mechanics. What that choice maps to at a provider, and
     how a line gets played, belong to `hearth-voice.js`; this file only remembers which one
     the user picked, so a voice id never has to be read out of a view.

   A baseline, not a rule. The style says how Hearth sounds when nothing else is at stake. It
   never licenses being brisk with someone in grief or jolly about a funeral, and the
   instruction below says so where the model can read it — the alternative is a user choosing
   "Direct" in a calm moment and being answered curtly on the worst day of their year. */
(function installHearthPersona(root, factory) {
  const api = factory();
  if (root) {
    root.HearthPersonaFactory = api;
    if (!root.HearthPersona && root.localStorage) {
      try {
        root.HearthPersona = api.createPersonaStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage: the defaults below still describe a usable Hearth */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function personaFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_persona_v1';
  const SCHEMA_VERSION = 1;

  const DEFAULT_NAME = 'Hearth';
  /* The first Hearth. Kept as a named constant so the one place that tells the story and any
     later place that wants to whisper it cannot disagree about the spelling. */
  const FOUNDER_HEARTH_NAME = 'Andie';

  const MAX_NAME = 24;
  const MAX_CUSTOM = 280;

  /* Three curated ways of being, plus the open one. The `instruction` is what a model is
     actually given; the label and description are what the user reads. They are written
     together, here, because a description that promises warmth and an instruction that asks
     for brevity is how a product stops meaning what it says. */
  const STYLES = Object.freeze([
    Object.freeze({
      id: 'gentle',
      label: 'Gentle',
      description: 'Warm, patient, and thoughtful.',
      instruction: 'Be warm, patient and unhurried. Leave room rather than filling it. Offer rather than push.'
    }),
    Object.freeze({
      id: 'natural',
      label: 'Natural',
      description: 'Like a good friend — warm, honest, and easygoing.',
      instruction: 'Talk like a good friend: warm, honest, easygoing. Say things plainly, and do not perform either cheerfulness or gravity.'
    }),
    Object.freeze({
      id: 'direct',
      label: 'Direct',
      description: 'Straight with you when it matters.',
      instruction: 'Be straight with them. Say the useful thing first and keep it short. Warmth is in the honesty, not in the padding.'
    })
  ]);
  const CUSTOM_STYLE_ID = 'custom';
  const DEFAULT_STYLE_ID = 'natural';
  const STYLE_IDS = Object.freeze(STYLES.map(style => style.id));

  const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  /* What may be a Hearth's name. Letters, marks, spaces and the punctuation that appears
     inside real names; at most two words, because "the one that remembers things for me" is a
     description and answering to it would be absurd. Deliberately permissive about script:
     nothing here assumes Latin. */
  const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}'’.-]*(?: [\p{L}\p{M}][\p{L}\p{M}'’.-]*)?$/u;

  function normalizeName(value) {
    const name = clean(value, MAX_NAME);
    if (!name || !NAME_PATTERN.test(name)) return '';
    return name;
  }

  /* Words that arrive in the shape of an answer but are not a name. Without this, "no thanks"
     becomes a Hearth called No, which the user then has to live with. */
  const NOT_A_NAME = new Set([
    'i', 'you', 'it', 'that', 'this', 'yes', 'yeah', 'yep', 'no', 'nope', 'nah', 'ok', 'okay',
    'sure', 'whatever', 'anything', 'something', 'nothing', 'name', 'names', 'me', 'us',
    'please', 'thanks', 'thank', 'hmm', 'um', 'uh', 'well', 'dunno', 'idk', 'stuff',
    /* The other half of a two-word answer that is a sentence rather than a name. "Andie
       works" is not somebody called Andie Works. */
    'is', 'are', 'works', 'sounds', 'feels', 'fine', 'good', 'great', 'nice', 'right',
    'perfect', 'lovely', 'then', 'too'
  ]);

  /* Phrases that mean "you choose", and phrases that mean "leave it". Neither names anything,
     and both are answered honestly by keeping the default rather than by quietly adopting the
     founder's name — the one outcome the lore must never produce by accident. */
  const DEFER_PATTERN = /\b(?:whatever|anything|you\s+(?:choose|decide|pick)|up\s+to\s+you|i\s+don'?t\s+mind|doesn'?t\s+matter|no\s+preference|surprise\s+me|no\s+thanks|i'?d\s+rather\s+not|(?:it'?s|that'?s)\s+fine|fine\s+as\s+(?:it\s+)?is)\b/i;

  /* Reading a name out of a sentence.

     Deterministic on purpose, and modest on purpose. Hearth is about to answer to whatever
     comes back, so a wrong guess is not a small error — it renames the thing the user is
     talking to. Every path here is one a person can read and predict, and anything it cannot
     read confidently comes back as `ambiguous` so Hearth can simply ask again. Asking twice
     is a much smaller cost than being called the wrong thing forever. */
  function parseNameAnswer(raw) {
    /* Phones type a curly apostrophe. Every pattern below is written with a straight one, so
       without this "I’d rather not" and "I'd rather not" are two different sentences to Hearth
       and only one of them is understood. */
    const said = clean(raw, 400).replace(/[\u2018\u2019\u02BC\u00B4`]/g, "'");
    if (!said) return { status: 'empty' };
    if (DEFER_PATTERN.test(said)) return { status: 'deferred' };

    /* Filler, then the two lead-ins that carry no meaning of their own. "Let's just keep
       Hearth" has to reach the `keep` framing below with "Hearth" behind it; without this it
       matched on the filler and Hearth ended up named "keep Hearth". */
    const stripped = said
      .replace(/^(?:um+|uh+|er+|well|so|okay|ok|hmm+)[,\s]+/i, '')
      .replace(/^(?:let'?s|lets)\s+/i, '')
      .replace(/^(?:just|maybe|perhaps)\s+/i, '')
      .replace(/[.!?…]+$/u, '')
      .trim();

    const candidateOf = value => {
      const name = normalizeName(String(value || '').replace(/[.,!?;:'"”’]+$/u, ''));
      if (!name) return '';
      if (name.split(' ').some(word => NOT_A_NAME.has(word.toLocaleLowerCase()))) return '';
      return name;
    };

    /* Explicit framings first — they are the ones where the user has said which word is the
       name, so nothing has to be inferred from position. `edge` says which end of the capture
       the name sits at when the whole capture is not itself a name: "call you Ember please"
       keeps its first word, "I think Andie is nice" keeps its last. Getting that backwards is
       how a Hearth ends up called "I". */
    const framings = [
      { pattern: /\b(?:i'?ll\s+call\s+you|i\s+want\s+to\s+call\s+you|let'?s\s+call\s+you|can\s+i\s+call\s+you|call\s+you)\s+(.+)$/i, edge: 'first' },
      { pattern: /\b(?:your\s+name\s+is|you'?re|you\s+are|you'?ll\s+be)\s+(.+)$/i, edge: 'first' },
      { pattern: /\b(?:keep|keeping|stick\s+with|stay\s+as|stay|leave\s+it\s+as)\s+(.+)$/i, edge: 'first' },
      { pattern: /\b(?:how\s+about|what\s+about|let'?s\s+go\s+with|i\s+like|go\s+with)\s+(.+)$/i, edge: 'first' },
      { pattern: /^(.+?)\s+(?:is|sounds|works|feels)\s+(?:fine|good|great|right|perfect|nice|lovely)$/i, edge: 'last' }
    ];
    const edgeWord = (value, edge) => {
      const parts = value.split(/\s+/).filter(Boolean);
      return edge === 'last' ? parts[parts.length - 1] : parts[0];
    };
    for (const framing of framings) {
      const match = stripped.match(framing.pattern);
      if (!match) continue;
      const tail = match[1].trim().split(/[,;]/)[0].trim();
      const name = candidateOf(tail) || candidateOf(edgeWord(tail, framing.edge));
      if (name) return { status: 'named', name };
    }

    /* A bare answer. One or two words and nothing else is somebody saying a name; a sentence
       is not, and guessing which word in it was meant is exactly the confident wrong answer
       this function exists to avoid. The one concession is a two-word answer whose second
       word cannot be part of a name — "Andie works" — where the first word is the answer. */
    const bare = candidateOf(stripped);
    if (bare) return { status: 'named', name: bare };
    const parts = stripped.split(/\s+/).filter(Boolean);
    if (parts.length === 2 && NOT_A_NAME.has(parts[1].toLocaleLowerCase().replace(/[^\p{L}\p{M}]+$/u, ''))) {
      const head = candidateOf(parts[0]);
      if (head) return { status: 'named', name: head };
    }

    return { status: 'ambiguous' };
  }

  function normalizeStyle(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const id = String(source.id || '');
    if (id === CUSTOM_STYLE_ID) {
      const instruction = clean(source.instruction, MAX_CUSTOM);
      if (!instruction) return null;
      return { id: CUSTOM_STYLE_ID, label: 'Made your own', description: instruction, instruction };
    }
    const preset = STYLES.find(style => style.id === id);
    return preset ? { ...preset } : null;
  }

  const defaultStyle = () => ({ ...STYLES.find(style => style.id === DEFAULT_STYLE_ID) });

  const validStore = value => !!value && Number(value.version) === SCHEMA_VERSION;

  function createPersonaStore({ storage, now = Date.now, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createPersonaStore requires a storage adapter with read and write');
    }

    let record = null;

    function load() {
      if (record) return record;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      record = validStore(parsed)
        ? {
          name: normalizeName(parsed.name) || DEFAULT_NAME,
          named: parsed.named === true,
          style: normalizeStyle(parsed.style) || defaultStyle(),
          styleChosen: parsed.styleChosen === true,
          voiceId: parsed.voiceId == null ? null : String(parsed.voiceId).slice(0, 40),
          updatedAt: Number(parsed.updatedAt) || 0
        }
        : { name: DEFAULT_NAME, named: false, style: defaultStyle(), styleChosen: false, voiceId: null, updatedAt: 0 };
      return record;
    }

    function commit(next) {
      const previous = record;
      const payload = JSON.stringify({ version: SCHEMA_VERSION, ...next, updatedAt: now() });
      record = { ...next, updatedAt: now() };
      if (storage.write(storageKey, payload) === false) { record = previous; return false; }
      let readback = null;
      try { readback = storage.read(storageKey); } catch (e) { readback = null; }
      if (readback !== payload) { record = previous; return false; }
      return true;
    }

    const getName = () => load().name;
    /* Whether the user actually chose the name, as against Hearth still being called Hearth
       because nobody said otherwise. A later Settings screen needs that difference to know
       whether it is offering a rename or a first naming. */
    const isNamed = () => load().named;

    function setName(value) {
      const name = normalizeName(value);
      if (!name) return { ok: false, reason: 'invalid_name' };
      const current = load();
      if (!commit({ ...current, name, named: true })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, name };
    }

    /* Declining to name it is a real answer, and it is not the same as never having been
       asked: the first meeting should not come back around and ask again. */
    function keepDefaultName() {
      const current = load();
      if (!commit({ ...current, name: DEFAULT_NAME, named: true })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, name: DEFAULT_NAME };
    }

    const getStyle = () => ({ ...load().style });
    const styleChosen = () => load().styleChosen;

    function setStyle(input) {
      const style = normalizeStyle(input);
      if (!style) return { ok: false, reason: 'invalid_style' };
      const current = load();
      if (!commit({ ...current, style, styleChosen: true })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, style };
    }

    const getVoiceId = () => load().voiceId;

    function setVoiceId(voiceId) {
      const value = String(voiceId || '').trim().slice(0, 40);
      if (!value) return { ok: false, reason: 'invalid_voice' };
      const current = load();
      if (!commit({ ...current, voiceId: value })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, voiceId: value };
    }

    const reload = () => { record = null; load(); return true; };
    const clear = () => commit({ name: DEFAULT_NAME, named: false, style: defaultStyle(), styleChosen: false, voiceId: null });

    /* Everything a caller needs to speak as this Hearth, in one read. Views take this rather
       than four getters, so no view ever holds half a persona. */
    const snapshot = () => {
      const current = load();
      return Object.freeze({
        name: current.name,
        named: current.named,
        style: { ...current.style },
        styleChosen: current.styleChosen,
        voiceId: current.voiceId
      });
    };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      DEFAULT_NAME, FOUNDER_HEARTH_NAME, STYLES, CUSTOM_STYLE_ID,
      getName, isNamed, setName, keepDefaultName,
      getStyle, styleChosen, setStyle,
      getVoiceId, setVoiceId,
      snapshot, reload, clear
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION, DEFAULT_NAME, FOUNDER_HEARTH_NAME,
    STYLES, STYLE_IDS, CUSTOM_STYLE_ID, DEFAULT_STYLE_ID, MAX_NAME, MAX_CUSTOM,
    normalizeName, normalizeStyle, parseNameAnswer, createPersonaStore
  });
});
