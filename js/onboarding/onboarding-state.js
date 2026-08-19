/* Where the first meeting has got to.

   The conversation is meant to feel like a conversation. Underneath it is a small set of
   facts that are either true or not, and this file is the only thing allowed to decide which.
   That separation is the whole reason the first meeting can be both warm and reliable: the
   model — when there is one — talks; it never gets to decide whether the user has been asked
   their name, whether a permission has been offered, or whether onboarding is finished. A
   prompt that owned any of those would eventually skip one, repeat one, or declare itself
   complete halfway through, and none of that is recoverable by asking it again nicely.

   Each flag answers exactly one question, in the order the meeting asks them:

     openingViewed             they have seen what Hearth is for
     userNameCaptured          Hearth knows what to call them
     interactionStyleSelected  they have said how Hearth should be with them
     voiceSelected             they have chosen how Hearth sounds
     hearthActivated           the ambient hearth has come up — "This one." has been tapped
     hearthNameCaptured        they have named their Hearth, or kept the name it had
     initialProfileSufficient  they have said enough about themselves for Hearth to stop asking
     optionalPermissionsIntroduced  the offers have been made, whatever the answers were
     onboardingCompleted       the meeting is over and Hearth is just Hearth now

   Two things are deliberately not flags. **Permission answers** are not stored here, because
   the operating system owns them and a cached "granted" that has since been revoked in
   Settings is a lie Hearth would then act on; what is stored is only whether Hearth has
   *offered*, so it never nags. And **what the user said** is not stored here — it belongs to
   `HearthSelf`, which is where it will still be long after this record is deleted.

   The record is written on every change, so a relaunch resumes rather than restarts, and
   `hearth_has_onboarded` is kept in step because the rest of the app has always read that
   one key to decide whether to show the app at all. */
(function installOnboardingState(root, factory) {
  const api = factory();
  if (root) {
    root.HearthOnboardingStateFactory = api;
    if (!root.HearthOnboardingState && root.localStorage) {
      try {
        root.HearthOnboardingState = api.createOnboardingState({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            },
            remove(key) { try { root.localStorage.removeItem(key); return true; } catch (e) { return false; } }
          }
        });
      } catch (e) { /* no storage: the meeting still runs, it simply cannot be resumed */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function onboardingStateFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_onboarding_v2';
  /* The key the whole app has always asked "has this person set Hearth up". Kept in step
     rather than replaced: every navigation guard, backup, and reset in Hearth already reads
     it, and a second source of truth for "is onboarding done" is how a user ends up being
     shown onboarding again on a Hearth full of their own people. */
  const LEGACY_ONBOARDED_KEY = 'hearth_has_onboarded';
  const SCHEMA_VERSION = 2;

  const FLAGS = Object.freeze([
    'openingViewed',
    'userNameCaptured',
    'interactionStyleSelected',
    'voiceSelected',
    'hearthActivated',
    'hearthNameCaptured',
    'initialProfileSufficient',
    'optionalPermissionsIntroduced',
    'onboardingCompleted'
  ]);

  /* The named places the meeting can be resumed at, in order. A phase is derived from the
     flags rather than stored beside them, so the two can never disagree — a stored phase that
     drifts from its flags is the bug where somebody is asked their name twice. */
  const PHASE = Object.freeze({
    OPENING: 'opening',
    NAME: 'name',
    STYLE: 'style',
    VOICE: 'voice',
    MEETING: 'meeting',
    DONE: 'done'
  });

  /* Which optional permissions the first meeting is willing to raise, and nothing about
     whether they were granted. Order matters: it is the order they are offered in. */
  const PERMISSIONS = Object.freeze(['notifications', 'calendar']);

  const emptyRecord = () => ({
    flags: FLAGS.reduce((all, flag) => { all[flag] = false; return all; }, {}),
    permissionsOffered: [],
    /* How many free-form turns the "tell me about you" beat has already had. Held here rather
       than in the view so a relaunch mid-answer does not restart the questions. */
    profileTurns: 0,
    startedAt: 0,
    updatedAt: 0
  });

  const validStore = value => !!value && Number(value.version) === SCHEMA_VERSION && value.flags && typeof value.flags === 'object';

  function createOnboardingState({ storage, now = Date.now, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createOnboardingState requires a storage adapter with read and write');
    }

    let record = null;

    function load() {
      if (record) return record;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      const base = emptyRecord();
      if (validStore(parsed)) {
        FLAGS.forEach(flag => { base.flags[flag] = parsed.flags[flag] === true; });
        base.permissionsOffered = (Array.isArray(parsed.permissionsOffered) ? parsed.permissionsOffered : [])
          .map(String).filter(name => PERMISSIONS.includes(name));
        base.profileTurns = Math.max(0, Math.floor(Number(parsed.profileTurns) || 0));
        base.startedAt = Number(parsed.startedAt) || 0;
        base.updatedAt = Number(parsed.updatedAt) || 0;
      }
      /* Somebody who finished the old onboarding has finished onboarding. Reading the legacy
         key here is what stops an existing user being met, on a Hearth they have been using
         for months, by "Live more fully". */
      let legacy = null;
      try { legacy = storage.read(LEGACY_ONBOARDED_KEY); } catch (e) { legacy = null; }
      if (legacy === 'true') FLAGS.forEach(flag => { base.flags[flag] = true; });
      record = base;
      return record;
    }

    function commit(next) {
      const previous = record;
      const payload = JSON.stringify({ version: SCHEMA_VERSION, ...next, updatedAt: now() });
      record = { ...next, updatedAt: now() };
      if (storage.write(storageKey, payload) === false) { record = previous; return false; }
      return true;
    }

    const flags = () => ({ ...load().flags });
    const is = flag => load().flags[flag] === true;

    function mark(flag, value = true) {
      if (!FLAGS.includes(flag)) return { ok: false, reason: 'unknown_flag' };
      const current = load();
      if (current.flags[flag] === !!value) return { ok: true, unchanged: true };
      const next = {
        ...current,
        flags: { ...current.flags, [flag]: !!value },
        startedAt: current.startedAt || now()
      };
      if (!commit(next)) return { ok: false, reason: 'persistence_failed' };
      /* The legacy key flips with `onboardingCompleted` and with nothing else, so the app's
         own guard and this record are the same fact written twice rather than two facts. */
      if (flag === 'onboardingCompleted') {
        if (value) storage.write(LEGACY_ONBOARDED_KEY, 'true');
        else if (typeof storage.remove === 'function') storage.remove(LEGACY_ONBOARDED_KEY);
      }
      return { ok: true };
    }

    function noteProfileTurn() {
      const current = load();
      if (!commit({ ...current, profileTurns: current.profileTurns + 1 })) return current.profileTurns;
      return current.profileTurns + 1;
    }
    const profileTurns = () => load().profileTurns;

    function notePermissionOffered(name) {
      const key = String(name || '');
      if (!PERMISSIONS.includes(key)) return { ok: false, reason: 'unknown_permission' };
      const current = load();
      if (current.permissionsOffered.includes(key)) return { ok: true, unchanged: true };
      if (!commit({ ...current, permissionsOffered: [...current.permissionsOffered, key] })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true };
    }
    const permissionOffered = name => load().permissionsOffered.includes(String(name || ''));
    /* The next offer to make, or nothing left to offer. Deterministic, so an interrupted
       meeting picks up at the offer it had not made rather than at the first one. */
    const nextPermission = () => PERMISSIONS.find(name => !permissionOffered(name)) || null;

    /* Where to resume. Read top-down: the earliest unfinished thing is where the user is. */
    function phase() {
      const current = load().flags;
      if (current.onboardingCompleted) return PHASE.DONE;
      if (current.hearthActivated) return PHASE.MEETING;
      if (!current.openingViewed) return PHASE.OPENING;
      if (!current.userNameCaptured) return PHASE.NAME;
      if (!current.interactionStyleSelected) return PHASE.STYLE;
      if (!current.voiceSelected) return PHASE.VOICE;
      return PHASE.VOICE;
    }

    const isComplete = () => is('onboardingCompleted');
    /* Has anything at all happened? Used only to tell a fresh install from a resumed one. */
    const hasBegun = () => FLAGS.some(flag => is(flag));

    const snapshot = () => Object.freeze({
      phase: phase(),
      flags: flags(),
      profileTurns: profileTurns(),
      permissionsOffered: load().permissionsOffered.slice(),
      complete: isComplete()
    });

    const reload = () => { record = null; load(); return true; };

    /* Only for a full device reset and for tests. Clears the legacy key too, because leaving
       it behind is precisely the state where the app believes onboarding is done and this
       record believes it has not started. */
    function reset() {
      record = emptyRecord();
      if (typeof storage.remove === 'function') { storage.remove(storageKey); storage.remove(LEGACY_ONBOARDED_KEY); }
      else { storage.write(storageKey, ''); storage.write(LEGACY_ONBOARDED_KEY, ''); }
      return true;
    }

    return Object.freeze({
      storageKey, legacyKey: LEGACY_ONBOARDED_KEY, version: SCHEMA_VERSION,
      FLAGS, PHASE, PERMISSIONS,
      flags, is, mark, phase, isComplete, hasBegun, snapshot,
      profileTurns, noteProfileTurn,
      permissionOffered, notePermissionOffered, nextPermission,
      reload, reset
    });
  }

  return Object.freeze({ STORAGE_KEY, LEGACY_ONBOARDED_KEY, SCHEMA_VERSION, FLAGS, PHASE, PERMISSIONS, createOnboardingState });
});
