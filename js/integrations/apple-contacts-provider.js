/* Apple Contacts, as one source of identity among the several Hearth will eventually have.

   This was the whole identity system once. It is now a provider: it owns the permission, the
   read, and its own cache, and it answers the identity registry's questions in the registry's
   own shape. Nothing above it knows it is Apple's, which is the point — the day a second source
   arrives, person resolution should not have to change to accommodate it.

   The index is a cache and is treated as one. It holds the smallest thing that can answer "is
   there a Daniel Chen in this person's contacts, and which one": names, the keys numbers and
   addresses normalize to, and where someone works. No photos, no addresses, no notes, no
   birthdays. Those live in Contacts, which is where they already were; one contact is read in
   full only at the moment a person is about to be made out of them. The cache is rebuilt from
   Contacts whenever it is stale, is left out of backup so an exported Hearth never carries an
   address book, and can be thrown away at any time without losing anything.

   Two behaviours here were learned the hard way and are load-bearing:

   - **`note` is never requested.** Since iOS 13 reading it needs an Apple-granted entitlement
     Hearth does not have, and asking without it makes CNContactStore refuse the whole
     enumeration — which is how an earlier version of this silently found zero contacts, every
     time, on every device.
   - **A fresh grant is better evidence than asking again.** Some plugin builds have no
     `checkPermissions`, and one that answers "not requested" a moment after saying yes would
     throw away access just given: an index that empties itself the instant it is built. The
     caller passes what it was told; everyone else asks. */
(function installAppleContactsProvider(root, factory) {
  const api = factory(root);
  if (root) root.HearthAppleContactsProvider = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function appleContactsProviderFactory(root) {
  'use strict';

  /* Resolved when used rather than when loaded: `js/app.js` and the domain files have no load
     order between them beyond the script tags, and reaching for the registry at parse time is
     how a file ends up depending on being third in a list. */
  const registry = () => (root || globalThis).HearthIdentityRegistry;

  const INDEX_KEY = 'hearth_contact_directory_v1';
  const INDEX_VERSION = 1;
  const PROVIDER_ID = 'apple_contacts';
  /* A stale index is a wrong answer, not a slow one — someone added to Contacts this morning
     should be findable this afternoon. Cheap enough to refresh on a schedule rather than on
     every mention. */
  const STALE_AFTER_MS = 12 * 60 * 60 * 1000;

  const AUTHORIZATION = Object.freeze({
    UNAVAILABLE: 'unavailable',    // no Contacts bridge at all — a browser, or an older build
    NOT_REQUESTED: 'notRequested',
    GRANTED: 'granted',
    LIMITED: 'limited',            // iOS 18 partial access: some contacts, honestly fewer
    DENIED: 'denied'
  });
  const CAN_READ = Object.freeze([AUTHORIZATION.GRANTED, AUTHORIZATION.LIMITED]);

  const displayName = contact => String(
    contact?.name?.display
    || [contact?.name?.given, contact?.name?.middle, contact?.name?.family].filter(Boolean).join(' ')
    || ''
  ).trim();

  /* One CNContact, reduced to a normalized identity.

     Everything absent is absent on purpose. An identity record is not a person record and must
     never be mistaken for the beginnings of one: no photo, no note, no address, no birthday, no
     relationship, no warmth. If Hearth needs those it is because it is making an actual person,
     and then it reads that one contact in full. */
  function toIdentity(contact) {
    return registry().normalizeIdentity({
      provider: PROVIDER_ID,
      providerId: contact?.contactId,
      displayName: displayName(contact),
      given: contact?.name?.given,
      family: contact?.name?.family,
      nickname: contact?.name?.nickname,
      organization: contact?.organization?.company,
      phones: (contact?.phones || []).map(item => item?.number),
      emails: (contact?.emails || []).map(item => item?.address)
    });
  }

  /* The cached form. Kept flat and JSON-shaped rather than storing the normalized record
     wholesale, so that the normalization can change without every device holding a stale
     encoding of it — entries are re-normalized on read. */
  const toCacheRow = identity => ({
    contactId: identity.providerId,
    name: identity.displayName,
    given: identity.given,
    family: identity.family,
    nickname: identity.aliases[0] || '',
    organization: identity.organization,
    phones: identity.phones,
    emails: identity.emails
  });

  const fromCacheRow = row => registry().normalizeIdentity({
    provider: PROVIDER_ID,
    providerId: row?.contactId,
    displayName: row?.name,
    given: row?.given,
    family: row?.family,
    nickname: row?.nickname,
    organization: row?.organization,
    /* Older caches, written before this was a provider, held one display phone and one display
       email under singular keys. Read both shapes: a person who upgrades should not lose the
       ability to be found by their own phone number until the next refresh. */
    phones: row?.phones || [row?.phone].filter(Boolean),
    emails: row?.emails || [row?.email].filter(Boolean)
  });

  function createAppleContactsProvider({ getPlugin, storage, now = Date.now } = {}) {
    if (typeof getPlugin !== 'function') throw new Error('createAppleContactsProvider requires getPlugin()');
    const read = key => { try { return storage?.read ? storage.read(key) : null; } catch (e) { return null; } };
    const write = (key, value) => { try { return storage?.write ? storage.write(key, value) !== false : false; } catch (e) { return false; } };

    let index = null;   // { v, updatedAt, authorization, entries: [] }

    function load() {
      if (index) return index;
      try {
        const parsed = JSON.parse(read(INDEX_KEY) || 'null');
        if (parsed && parsed.v === INDEX_VERSION && Array.isArray(parsed.entries)) index = parsed;
      } catch (e) { /* an unreadable index is an absent one, never a crash */ }
      if (!index) index = { v: INDEX_VERSION, updatedAt: 0, authorization: AUTHORIZATION.NOT_REQUESTED, entries: [] };
      return index;
    }

    const persist = () => write(INDEX_KEY, JSON.stringify(load()));

    async function authorization() {
      const plugin = getPlugin();
      if (!plugin || typeof plugin.checkPermissions !== 'function') {
        return plugin ? load().authorization : AUTHORIZATION.UNAVAILABLE;
      }
      try {
        const result = await plugin.checkPermissions();
        const value = String(result?.contacts || '').toLowerCase();
        if (value === 'granted') return AUTHORIZATION.GRANTED;
        if (value === 'limited') return AUTHORIZATION.LIMITED;
        if (value === 'denied') return AUTHORIZATION.DENIED;
        return AUTHORIZATION.NOT_REQUESTED;
      } catch (e) { return AUTHORIZATION.NOT_REQUESTED; }
    }

    /* Asking iOS. `explain` is Hearth saying, in its own words, what access is for — and it has
       to resolve true before the system sheet appears, because iOS only ever asks once and
       spending that on an unexplained prompt is spending it badly. */
    async function requestAccess({ explain = null } = {}) {
      const plugin = getPlugin();
      if (!plugin || typeof plugin.requestPermissions !== 'function') return AUTHORIZATION.UNAVAILABLE;
      const current = await authorization();
      if (CAN_READ.includes(current)) return current;
      if (current === AUTHORIZATION.DENIED) return current;   // asking again cannot change this
      if (typeof explain === 'function') {
        let agreed = false;
        try { agreed = await explain(); } catch (e) { agreed = false; }
        if (!agreed) return current;
      }
      try {
        const result = await plugin.requestPermissions();
        const value = String(result?.contacts || '').toLowerCase();
        if (value === 'granted') return AUTHORIZATION.GRANTED;
        if (value === 'limited') return AUTHORIZATION.LIMITED;
        return value === 'denied' ? AUTHORIZATION.DENIED : AUTHORIZATION.NOT_REQUESTED;
      } catch (e) { return AUTHORIZATION.NOT_REQUESTED; }
    }

    async function refresh({ force = false, knownStatus = null } = {}) {
      const state = load();
      const fresh = !force && state.updatedAt && now() - state.updatedAt < STALE_AFTER_MS;
      /* A fresh index is not re-read, but its permission is always re-asked. Freshness is about
         who is in the address book; permission is whether Hearth may hold any of it, and the user
         can take that away in iOS Settings at any moment. Skipping the question because the names
         were read recently kept a searchable copy of an address book Hearth had just lost access
         to for up to twelve hours — so a person turning Contacts off saw Hearth go on finding
         people in it. Asking is one cheap bridge call on each launch and return to the app. */
      if (fresh) {
        const current = getPlugin() ? (knownStatus && CAN_READ.includes(knownStatus) ? knownStatus : await authorization()) : state.authorization;
        if (CAN_READ.includes(current)) {
          if (current !== state.authorization) { state.authorization = current; persist(); }
          return { ok: true, status: current, count: state.entries.length, refreshed: false };
        }
        if (getPlugin()) {
          state.authorization = current;
          state.entries = [];
          state.updatedAt = 0;
          persist();
          return { ok: false, status: current, count: 0, refreshed: false };
        }
        return { ok: true, status: state.authorization, count: state.entries.length, refreshed: false };
      }
      const plugin = getPlugin();
      if (!plugin || typeof plugin.getContacts !== 'function') {
        return { ok: false, status: AUTHORIZATION.UNAVAILABLE, count: state.entries.length, refreshed: false };
      }
      const status = knownStatus && CAN_READ.includes(knownStatus) ? knownStatus : await authorization();
      if (!CAN_READ.includes(status)) {
        /* Access went away. The index goes with it — Hearth holding a searchable copy of an
           address book it is no longer allowed to read is exactly the thing this file exists to
           not do. Hearth People are untouched; they stopped being contacts the moment they were
           promoted. */
        state.authorization = status;
        state.entries = [];
        state.updatedAt = 0;
        persist();
        return { ok: false, status, count: 0, refreshed: false };
      }
      try {
        const result = await plugin.getContacts({
          projection: { name: true, organization: true, phones: true, emails: true }
        });
        const returned = result && typeof result === 'object' ? result.contacts : null;
        // An empty address book is an answer. A reply with no contacts field at all is not.
        if (returned == null) return { ok: false, status, count: state.entries.length, refreshed: false, reason: 'response_shape' };
        const raw = Array.isArray(returned) ? returned : Object.values(returned);
        state.entries = raw.map(toIdentity).filter(Boolean).map(toCacheRow);
        state.authorization = status;
        state.updatedAt = now();
        persist();
        return { ok: true, status, count: state.entries.length, refreshed: true };
      } catch (error) {
        return { ok: false, status, count: state.entries.length, refreshed: false, reason: 'read_failed' };
      }
    }

    const canRead = () => CAN_READ.includes(load().authorization);
    const identities = () => (canRead() ? load().entries.map(fromCacheRow).filter(Boolean) : []);
    const get = providerId => identities().find(identity => identity.providerId === String(providerId)) || null;

    /* Read one contact in full, for the moment a person is actually being made of them. Falls
       back to the cached identity when there is no bridge to ask, so promotion still works from
       whatever Hearth already knows. The photo is asked for here and nowhere else: the index
       never holds one, and this is the single contact the user is bringing into Hearth. */
    async function detail(providerId) {
      const cached = get(providerId);
      const plugin = getPlugin();
      if (!plugin || typeof plugin.getContact !== 'function') return cached;
      try {
        const result = await plugin.getContact({
          contactId: String(providerId),
          projection: { name: true, organization: true, birthday: true, phones: true, emails: true, urls: true, postalAddresses: true, image: true }
        });
        if (!result?.contact) return cached;
        const fresh = toIdentity(result.contact);
        return fresh ? { ...fresh, raw: result.contact } : cached;
      } catch (e) { return cached; }
    }

    const describe = () => {
      const state = load();
      return Object.freeze({
        provider: PROVIDER_ID,
        label: 'Contacts',
        authorization: state.authorization,
        indexed: canRead() ? state.entries.length : 0,
        updatedAt: state.updatedAt || null,
        stale: !state.updatedAt || now() - state.updatedAt >= STALE_AFTER_MS,
        /* Said plainly rather than inferred, because "some of your contacts" and "all of your
           contacts" are different promises and Hearth must not claim the larger one. */
        limited: state.authorization === AUTHORIZATION.LIMITED
      });
    };

    /* Throwing the index away. Not a destructive act — it is a cache — and the only correct
       response to access being withdrawn. */
    function forget() {
      index = { v: INDEX_VERSION, updatedAt: 0, authorization: AUTHORIZATION.NOT_REQUESTED, entries: [] };
      persist();
      return true;
    }

    /* Seed the index without a bridge. Used by migration, which knows about contacts only
       because people already carry links to them, and by tests. */
    function seed(records, { status = AUTHORIZATION.GRANTED } = {}) {
      const state = load();
      const seen = new Set(state.entries.map(entry => entry.contactId));
      (Array.isArray(records) ? records : []).forEach(record => {
        const identity = registry().normalizeIdentity({
          provider: PROVIDER_ID,
          providerId: record?.contactId ?? record?.providerId,
          displayName: record?.name ?? record?.displayName,
          given: record?.given, family: record?.family, nickname: record?.nickname,
          organization: record?.organization,
          phones: record?.phones || [record?.phone].filter(Boolean),
          emails: record?.emails || [record?.email].filter(Boolean)
        });
        if (!identity || seen.has(identity.providerId)) return;
        seen.add(identity.providerId);
        state.entries.push(toCacheRow(identity));
      });
      state.authorization = status;
      if (!state.updatedAt) state.updatedAt = now();
      persist();
      return state.entries.length;
    }

    return Object.freeze({
      id: PROVIDER_ID,
      label: 'Contacts',
      AUTHORIZATION, INDEX_KEY,
      // The provider interface the registry uses.
      canRead, identities, get, detail, describe,
      // Apple-specific, used by the Contacts surface in Settings and by nothing below it.
      authorization, requestAccess, refresh, forget, seed,
      status: () => load().authorization,
      count: () => identities().length
    });
  }

  return Object.freeze({
    PROVIDER_ID, AUTHORIZATION, INDEX_KEY, STALE_AFTER_MS,
    toIdentity, createAppleContactsProvider
  });
});
