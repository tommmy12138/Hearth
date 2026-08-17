/* The names a person is actually called.

   `entity-resolver.js` has always had an `alias` rung, and it has always been unreachable:
   it reads `person.aliases` and nothing in Hearth ever wrote it. So "I call Alexander Alex"
   changed nothing, and "Ryan is the roommate I keep referring to" changed nothing, and the
   resolver went on depending entirely on names and on prose the user happened to type into
   a details field. This file is the missing writer.

   Three rules, and each of them is load-bearing.

   **No alias creates a person.** Every write here names an existing person by their
   canonical id. "I met Audrey" with no Audrey in Hearth is not an invitation to make one —
   that is the user's to do, in My Folks, on purpose — and an alias path that could create
   people would be a back door around exactly that doctrine.

   **An alias that would be ambiguous is refused, and says who it collides with.** Letting
   the user call two people "Alex" does not give Hearth a richer vocabulary; it gives it a
   coin to flip on every durable write, and a fact filed under the wrong Alex is worse than
   no fact. Refusing and naming the other person is the answer the user can act on.

   **Aliases are added deliberately, not harvested.** Nothing here reads a transcript. A
   caller passes one alias for one person because the user said so plainly, which is the
   only evidence that survives being read back to them a year later. */
(function installPersonIdentity(root, factory) {
  const api = factory();
  if (root) root.HearthPersonIdentity = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function personIdentityFactory() {
  'use strict';

  const MAX_ALIASES = 8;
  const MAX_ALIAS_LENGTH = 60;

  /* Exactly the normalization the resolver matches with. If these two ever disagreed, an
     alias would be stored in a form that could never be found — the worst kind of bug,
     because everything reports success and nothing works. */
  const normalize = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

  const aliasesOf = person => (Array.isArray(person?.aliases) ? person.aliases : [])
    .map(alias => String(alias ?? '').trim())
    .filter(Boolean);

  /* Words that name a role rather than a person, and that only ever mean one person in one
     household. Allowed as aliases — "Mom" is genuinely what the user calls her — but the
     collision rule matters most here: two people cannot both be Mom. */
  const nameMatches = (person, term) => normalize(person.name) === term
    || aliasesOf(person).some(alias => normalize(alias) === term);

  function createPersonIdentityStore({ list, persist, now = Date.now } = {}) {
    if (typeof list !== 'function' || typeof persist !== 'function') {
      throw new Error('createPersonIdentityStore requires list() and persist()');
    }

    const roster = () => (list() || []).filter(person => person && !person.archived);
    const find = personId => roster().find(person => String(person.id) === String(personId)) || null;

    const compact = person => ({ personId: String(person.id), name: String(person.name || 'Someone') });

    /* Who else already answers to this word. Checked against names as well as aliases,
       because "Alex" colliding with someone actually named Alex is the same problem as it
       colliding with someone else's nickname. */
    function conflicts(term, exceptPersonId) {
      return roster()
        .filter(person => String(person.id) !== String(exceptPersonId))
        .filter(person => nameMatches(person, term))
        .map(compact);
    }

    /* Give an existing person another name they are called.

       Returns a reason rather than throwing, because every one of these outcomes is
       something the user should hear in plain words: nobody by that id, that word is
       already someone else's, they are already called that. */
    function addAlias(personId, alias, { provenance = null } = {}) {
      const person = find(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };

      const cleaned = String(alias ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_ALIAS_LENGTH);
      const term = normalize(cleaned);
      if (!term) return { ok: false, reason: 'empty_alias' };
      if (term.length < 2) return { ok: false, reason: 'alias_too_short' };

      if (normalize(person.name) === term) return { ok: true, person, alias: cleaned, duplicate: true, reason: 'is_their_name' };
      if (aliasesOf(person).some(existing => normalize(existing) === term)) {
        return { ok: true, person, alias: cleaned, duplicate: true, reason: 'already_known' };
      }

      const collision = conflicts(term, person.id);
      if (collision.length) return { ok: false, reason: 'alias_ambiguous', candidates: collision };

      const existing = aliasesOf(person);
      if (existing.length >= MAX_ALIASES) return { ok: false, reason: 'too_many_aliases' };

      const previous = person.aliases;
      person.aliases = [...existing, cleaned];
      if (provenance) person.aliasProvenance = { ...(person.aliasProvenance || {}), [term]: { ...provenance, createdAt: now() } };
      if (!persist(list())) {
        if (previous === undefined) delete person.aliases; else person.aliases = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, person, alias: cleaned, duplicate: false };
    }

    /* Taking one back. A nickname Hearth got wrong has to be removable, or the only repair
       for a bad alias is editing storage by hand. */
    function removeAlias(personId, alias) {
      const person = find(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };
      const term = normalize(alias);
      const existing = aliasesOf(person);
      const kept = existing.filter(item => normalize(item) !== term);
      if (kept.length === existing.length) return { ok: true, person, removed: false };

      const previous = person.aliases;
      person.aliases = kept;
      if (person.aliasProvenance) delete person.aliasProvenance[term];
      if (!persist(list())) {
        person.aliases = previous;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, person, removed: true };
    }

    const listAliases = personId => {
      const person = find(personId);
      return person ? aliasesOf(person) : [];
    };

    return Object.freeze({ addAlias, removeAlias, listAliases, conflicts, find });
  }

  return Object.freeze({ MAX_ALIASES, normalize, createPersonIdentityStore });
});
