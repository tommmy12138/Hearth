/* How much thinking Hearth will do for free before anyone is asked to pay for it.

   The reason this exists as its own thing, rather than as a number somewhere in the first
   meeting: the first meeting is the one conversation Hearth cannot afford to cut short, and
   it is also the one conversation that happens before the user has any reason to trust
   Hearth with money. Those two facts need a single place to be reconciled, and a later
   product decision about limits needs one number to change rather than four call sites.

   What it counts is **turns that actually reached a model**. Not tokens, not requests, not
   seconds. A turn is the unit the user would recognise if it were ever explained to them —
   "you said something and Hearth thought about it" — and it is the only unit that stays
   meaningful if the model, the endpoint or the provider changes underneath.

   What it deliberately does not do:

   - **Show anything.** There is no balance, no counter, no "3 of 20 left". A person mid
     sentence about their family should not be reading a meter. Everything here is internal.
   - **Speak in tokens, credits, or quota.** Those are our words for our problem.
   - **Block the product.** Running out never ends the first meeting and never loses what the
     user said; it changes only whether the *next* sentence is sent to a model. Hearth keeps
     what it is told either way, because keeping is deterministic and never needed a model.

   There is no subscription in Hearth yet, so today the only consumer is the first meeting.
   That is why `grant` takes a reason and the store records it: when a paywall does arrive it
   should be able to see what was already given away rather than guess. */
(function installUsageAllowance(root, factory) {
  const api = factory();
  if (root) {
    root.HearthUsageAllowanceFactory = api;
    if (!root.HearthUsageAllowance && root.localStorage) {
      try {
        root.HearthUsageAllowance = api.createUsageAllowance({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage: `canSpend` stays false and nothing is sent anywhere */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function usageAllowanceFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_usage_allowance_v1';
  const SCHEMA_VERSION = 1;

  /* Enough for the first meeting to be a real conversation with room to wander, and not so
     much that an unattended tab could spend a fortune. A judgement, in one place, meant to be
     changed by whoever knows what a turn costs. */
  const FIRST_MEETING_TURNS = 24;

  const validStore = value => !!value
    && Number(value.version) === SCHEMA_VERSION
    && Number.isFinite(Number(value.granted))
    && Number.isFinite(Number(value.used));

  function createUsageAllowance({ storage, now = Date.now, storageKey = STORAGE_KEY, defaultGrant = FIRST_MEETING_TURNS } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createUsageAllowance requires a storage adapter with read and write');
    }

    let record = null;

    function load() {
      if (record) return record;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      record = validStore(parsed)
        ? {
          granted: Math.max(0, Math.floor(Number(parsed.granted))),
          used: Math.max(0, Math.floor(Number(parsed.used))),
          grants: Array.isArray(parsed.grants) ? parsed.grants.slice(0, 20) : []
        }
        : { granted: 0, used: 0, grants: [] };
      return record;
    }

    function commit(next) {
      const previous = record;
      const payload = JSON.stringify({ version: SCHEMA_VERSION, ...next });
      record = next;
      if (storage.write(storageKey, payload) === false) { record = previous; return false; }
      return true;
    }

    /* Give an allowance once, keyed by reason. Called on every entry into the first meeting,
       including a resumed one — which is exactly why it must be idempotent: a user who
       relaunches four times has not earned four allowances. */
    function grant({ reason = 'first_meeting', turns = defaultGrant } = {}) {
      const current = load();
      const key = String(reason || 'first_meeting');
      if (current.grants.some(entry => entry.reason === key)) return { ok: true, granted: current.granted, alreadyGranted: true };
      const amount = Math.max(0, Math.floor(Number(turns) || 0));
      const next = {
        granted: current.granted + amount,
        used: current.used,
        grants: [...current.grants, { reason: key, turns: amount, at: now() }].slice(-20)
      };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, granted: next.granted };
    }

    const remaining = () => { const current = load(); return Math.max(0, current.granted - current.used); };
    const canSpend = () => remaining() > 0;

    /* Spend one turn. Called *after* a turn actually reached a model, never before: charging
       for a request that failed to leave the device would quietly shorten the one
       conversation this allowance exists to protect. */
    function spend(turns = 1) {
      const current = load();
      const amount = Math.max(1, Math.floor(Number(turns) || 1));
      if (current.granted - current.used <= 0) return { ok: false, reason: 'exhausted', remaining: 0 };
      const next = { granted: current.granted, used: Math.min(current.granted, current.used + amount), grants: current.grants };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed', remaining: remaining() };
      return { ok: true, remaining: Math.max(0, next.granted - next.used) };
    }

    /* For whoever is debugging Hearth, not for the user. No surface renders this. */
    const status = () => {
      const current = load();
      return Object.freeze({ granted: current.granted, used: current.used, remaining: Math.max(0, current.granted - current.used) });
    };

    const reload = () => { record = null; load(); return true; };
    const clear = () => commit({ granted: 0, used: 0, grants: [] });

    return Object.freeze({ storageKey, version: SCHEMA_VERSION, FIRST_MEETING_TURNS, grant, spend, remaining, canSpend, status, reload, clear });
  }

  return Object.freeze({ STORAGE_KEY, SCHEMA_VERSION, FIRST_MEETING_TURNS, createUsageAllowance });
});
