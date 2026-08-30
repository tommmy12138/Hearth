/* What Hearth already looked up during this conversation.

   Two jobs, and they have different lifetimes, which is the whole reason this file is
   careful.

   The first is who "Alex" turned out to mean. That answer survives anything the user says
   next, because correcting a fact about Alex does not make them a different Alex. Asking
   twice in one conversation which Alex was meant is the kind of thing that makes an
   assistant feel like it is not listening.

   The second is what Alex's context said. That answer expires the instant anything about
   Alex changes. This is the failure worth being strict about: the user corrects something,
   the canonical store updates, and Hearth then answers from the copy it loaded before the
   correction — confidently telling them the thing they just fixed. A cache that can go
   stale about a fact the user personally corrected thirty seconds ago is worse than no
   cache, so every mutation names the people it touched and their loaded content is dropped.

   Nothing here is truth. The canonical stores are truth. This only saves a second lookup,
   and it is always safe to throw the whole thing away. */
(function installSessionWorkingSet(root, factory) {
  const api = factory();
  if (root) root.HearthSessionWorkingSet = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function sessionWorkingSetFactory() {
  'use strict';

  const DEFAULT_MAX_ENTRIES = 24;

  const normalizeReference = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

  function createSessionWorkingSet({ maxEntries = DEFAULT_MAX_ENTRIES, now = Date.now } = {}) {
    const limit = Math.max(4, Math.min(200, Number(maxEntries) || DEFAULT_MAX_ENTRIES));
    const entities = new Map();  // spoken reference -> {personId, name, at}
    const loaded = new Map();    // "kind:key" -> {personIds, value, at}
    let sessionId = null;

    /* Oldest out first. Bounded because a long conversation should not grow a cache
       without limit, and because everything in here is cheap to fetch again. */
    function trim(map) {
      while (map.size > limit) {
        const oldest = map.keys().next();
        if (oldest.done) return;
        map.delete(oldest.value);
      }
    }

    function rememberEntity(reference, { personId, name = null } = {}) {
      const key = normalizeReference(reference);
      if (!key || personId == null) return false;
      entities.delete(key);
      entities.set(key, { personId: String(personId), name: name == null ? null : String(name), at: now() });
      trim(entities);
      return true;
    }

    function recallEntity(reference) {
      const key = normalizeReference(reference);
      if (!key) return null;
      const entry = entities.get(key);
      return entry ? { personId: entry.personId, name: entry.name } : null;
    }

    /* The one thing that unmakes a resolution: the user saying that word is not what they
       call that person. A resolution survives corrections to facts, because correcting a
       fact about Alex does not make them a different Alex — but taking back a nickname is
       precisely a statement about who the word means, and a session that went on answering
       from the old one would be arguing with the user about their own vocabulary. */
    function forgetEntity(reference) {
      const key = normalizeReference(reference);
      return key ? entities.delete(key) : false;
    }

    /* Cached content always declares whose it is. A cache entry that cannot say who it is
       about cannot be invalidated when that person changes, so `personIds` is required
       rather than optional. */
    function remember(kind, key, value, { personIds = [] } = {}) {
      const cacheKey = `${String(kind)}:${String(key)}`;
      const owners = [...new Set((Array.isArray(personIds) ? personIds : []).map(String))];
      loaded.delete(cacheKey);
      loaded.set(cacheKey, { personIds: owners, value, at: now() });
      trim(loaded);
      return value;
    }

    function recall(kind, key) {
      const entry = loaded.get(`${String(kind)}:${String(key)}`);
      return entry ? entry.value : null;
    }

    /* Called after every successful mutation, with everyone the mutation touched. Drops
       loaded content and deliberately keeps entity resolutions.

       An entry owned by nobody is dropped by any write at all. `personIds` on a cached
       result names who it is *about*, and an empty list does not mean "about nobody" — it
       means the question named nobody, so the answer was drawn from across everyone. A
       search for "anything I said I'd get back to" is exactly that shape, and under the
       owner test alone it could never match an affected id and so could never be dropped:
       the user tells Hearth something, asks again in the same breath, and is told there is
       nothing — from a copy taken before they spoke.

       Deliberately blunt rather than clever. Working out whether a particular write would
       have changed a particular cross-person answer means re-running the query, which costs
       exactly what re-running it costs — and a wrong guess here is the one failure the whole
       cache is not allowed to have. */
    function invalidatePeople(personIds) {
      const affected = new Set((Array.isArray(personIds) ? personIds : [personIds]).filter(id => id != null).map(String));
      if (!affected.size) return [];
      const dropped = [];
      for (const [cacheKey, entry] of [...loaded]) {
        if (!entry.personIds.length || entry.personIds.some(id => affected.has(id))) {
          loaded.delete(cacheKey);
          dropped.push(cacheKey);
        }
      }
      return dropped;
    }

    /* The blunt version, for a change whose reach is not known — a correction that moved a
       fact between people, say. Cheaper to refetch than to reason about. */
    function invalidateAll() {
      const dropped = [...loaded.keys()];
      loaded.clear();
      return dropped;
    }

    function begin(nextSessionId) {
      sessionId = nextSessionId == null ? null : String(nextSessionId);
      entities.clear();
      loaded.clear();
      return sessionId;
    }

    const describe = () => Object.freeze({
      sessionId,
      resolvedEntities: [...entities].map(([reference, entry]) => ({ reference, personId: entry.personId, name: entry.name })),
      loadedKeys: [...loaded.keys()]
    });

    return Object.freeze({
      begin, describe,
      rememberEntity, recallEntity, forgetEntity,
      remember, recall,
      invalidatePeople, invalidateAll,
      getSessionId: () => sessionId
    });
  }

  return Object.freeze({ createSessionWorkingSet, normalizeReference });
});
