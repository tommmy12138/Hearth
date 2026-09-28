/* Becoming someone Hearth holds, and stopping being one.

   This is the only road between the identity layer and the relationship layer, and it is
   deliberately narrow. Everything below it — the registry, the providers — can say that a human
   exists. Nothing below it can make Hearth care. Crossing takes a stated reason, and the reason
   is the entire difference between "I really miss Eric, I want to reach out" and "my dentist
   said my teeth are fine".

   It used to be contact-shaped: promote a CNContact, store a `contactId`. Now it is
   identity-shaped, because a person can arrive from Contacts, from a name said out loud, or one
   day from somewhere with no phone number in it at all. A Hearth Person holds zero or more
   identity links and requires none of them. Mateo, who is a roommate's friend coming to dinner
   on Saturday, is exactly as real here as anyone in the address book.

   Two shapes of link are kept, and the duplication is deliberate rather than careless:

   - `person.identities[]` is the truth: `{ provider, providerId, linkedAt }`, as many as apply.
   - `person.contactId` is a mirror of the Apple Contacts link, maintained because a good deal
     of `js/app.js` reads it — the duplicate-detection in the add-person form, the contact
     picker, the person sheet. Migrating all of that at once would have meant one refactor
     touching identity *and* the person form *and* the picker, which is the kind of change that
     is impossible to verify in pieces. The mirror is written in exactly one place, `attach` and
     `detach` below, and is noted as transitional debt in the report.

   Neither direction destroys anything. A promoted person is Hearth's own record from that
   moment on: deleting the Apple contact invalidates the link and keeps the person, their
   memories, and their history. Letting someone go archives them here and never touches the
   user's Contacts at all — Hearth does not get to edit the address book it was lent. */
(function installPersonLifecycle(root, factory) {
  const api = factory(root);
  if (root) root.HearthPersonLifecycle = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function personLifecycleFactory(root) {
  'use strict';

  const registry = () => (root || globalThis).HearthIdentityRegistry;
  const APPLE_CONTACTS = 'apple_contacts';
  const MANUAL = 'manual';

  /* Every identity a person is linked to, in one shape.

     Reads the legacy `contactId` when there is no `identities` array yet, so a person saved
     before any of this existed answers the same questions as one saved after it. Nothing has to
     be rewritten on disk for a lookup to work; the array is written the next time something
     about the person actually changes. */
  function identityLinks(person) {
    if (!person) return [];
    const links = Array.isArray(person.identities)
      ? person.identities.filter(link => link && link.provider && link.providerId).map(link => ({
        provider: String(link.provider), providerId: String(link.providerId),
        linkedAt: link.linkedAt || null, missingSince: link.missingSince || null, syncedAt: link.syncedAt || null
      }))
      : [];
    const contactId = String(person.contactId || '').trim();
    if (contactId && !links.some(link => link.provider === APPLE_CONTACTS && link.providerId === contactId)) {
      links.push({
        provider: APPLE_CONTACTS, providerId: contactId,
        linkedAt: person.contactLinkedAt || null,
        missingSince: person.contactLinkMissingSince || null,
        syncedAt: person.contactSyncedAt || null
      });
    }
    return links;
  }

  const hasIdentity = (person, provider, providerId) =>
    identityLinks(person).some(link => link.provider === String(provider) && link.providerId === String(providerId));

  function createPersonLifecycle({ registry: identityRegistry = null, list, persist, createPerson, now = Date.now } = {}) {
    if (typeof list !== 'function' || typeof persist !== 'function') {
      throw new Error('createPersonLifecycle requires list() and persist()');
    }
    if (typeof createPerson !== 'function') throw new Error('createPersonLifecycle requires createPerson()');

    const helpers = () => registry();
    const roster = () => (list() || []).filter(Boolean);
    const active = () => roster().filter(person => !person.archived);
    const byId = personId => roster().find(person => String(person.id) === String(personId)) || null;
    const compact = person => ({ personId: String(person.id), name: String(person.name || 'Someone') });

    const personPhoneKeys = person => [
      person.phone, ...((person.contactPhones || []).map(item => item?.number))
    ].filter(Boolean).flatMap(helpers().phoneKeys);

    const personEmailKeys = person => [
      person.email, ...((person.contactEmails || []).map(item => item?.address))
    ].filter(Boolean).map(helpers().emailKey).filter(Boolean);

    /* Writing a link onto a person, and the one place the legacy mirror is kept in step. */
    function attach(person, { provider, providerId }) {
      const id = String(providerId || '').trim();
      const source = String(provider || '').trim();
      if (!id || !source) return false;
      if (!Array.isArray(person.identities)) person.identities = identityLinks(person);
      const existing = person.identities.find(link => link.provider === source && link.providerId === id);
      if (existing) { delete existing.missingSince; return false; }
      person.identities.push({ provider: source, providerId: id, linkedAt: now() });
      if (source === APPLE_CONTACTS) { person.contactId = id; person.contactLinkedAt = now(); delete person.contactLinkMissingSince; }
      return true;
    }

    function detach(person, { provider, providerId = null, keepHistory = true }) {
      const source = String(provider || '').trim();
      if (!Array.isArray(person.identities)) person.identities = identityLinks(person);
      const before = person.identities.length;
      person.identities = person.identities.filter(link =>
        !(link.provider === source && (providerId == null || link.providerId === String(providerId))));
      const removed = person.identities.length !== before;
      if (source === APPLE_CONTACTS && person.contactId && (providerId == null || String(providerId) === String(person.contactId))) {
        if (keepHistory) person.formerContactId = String(person.contactId);
        delete person.contactId;
        delete person.contactLinkMissingSince;
        person.contactUnlinkedAt = now();
      }
      return removed;
    }

    /* Everyone who might already be this identity.

       Ordered by how much the evidence is worth, stopping at the first rung that finds anything.
       An identity link is proof. A shared phone number is near-proof. A name is not: two people
       are called Alex Chen, and a promotion that merged them would put one person's memories on
       the other, which is not a mistake the user can see or undo. So a name-only match is
       reported as a *possible* duplicate for the caller to ask about, never silently reused.

       `firstName` adds one more rung, for the two roads a conversation takes into My Folks:
       somebody Hearth holds by a first name alone and with no contact behind them — "Josh", kept
       from "I met Josh tonight" before Josh was in the address book — may be the "Josh Park" the
       user brings up now. That is a question too, never a second Josh made in silence. The add
       form's own duplicate question (`hearthFindLikelyDuplicate` in app.js) does not use it, and
       the form adds with `allowNameMatch`, so this rung never stops somebody added by hand. */
    function findExisting(identity = {}, { firstName = false } = {}) {
      const provider = String(identity.provider || '').trim();
      const providerId = String(identity.providerId || identity.contactId || '').trim();
      const wantedPhones = new Set([
        ...(identity.phoneKeys || []),
        ...(identity.phones || []).flatMap(helpers().phoneKeys),
        ...helpers().phoneKeys(identity.phone)
      ].filter(Boolean));
      const wantedEmails = new Set([
        ...(identity.emailKeys || []),
        ...(identity.emails || []).map(helpers().emailKey),
        helpers().emailKey(identity.email)
      ].filter(Boolean));

      if (provider && providerId) {
        const linked = roster().find(person => hasIdentity(person, provider, providerId));
        if (linked) return { person: linked, via: 'identity_link', certain: true };
      }
      if (wantedPhones.size) {
        const matched = roster().find(person => personPhoneKeys(person).some(key => wantedPhones.has(key)));
        if (matched) return { person: matched, via: 'phone', certain: true };
      }
      if (wantedEmails.size) {
        const matched = roster().find(person => personEmailKeys(person).some(key => wantedEmails.has(key)));
        if (matched) return { person: matched, via: 'email', certain: true };
      }
      const term = helpers().normalizeName(identity.displayName || identity.name);
      if (term) {
        const named = active().filter(person => helpers().normalizeName(person.name) === term);
        if (named.length) return { person: named[0], via: 'name', certain: false, candidates: named.map(compact) };
      }
      const words = helpers().wordsOf(identity.displayName || identity.name);
      if (firstName && words.length > 1) {
        const byFirst = active().filter(person => helpers().normalizeName(person.name) === words[0]
          && !identityLinks(person).some(link => link.provider === APPLE_CONTACTS));
        if (byFirst.length) return { person: byFirst[0], via: 'first_name', certain: false, candidates: byFirst.map(compact) };
      }
      return null;
    }

    /* Adding to the roster and writing, or neither.

       `createPerson` builds the record and does not file it, so a write that fails leaves the
       roster exactly as it was rather than a person visible in My Folks who is not in storage —
       which survives until the next reload and then vanishes, taking anything said about them in
       the meantime. */
    function insert(person, outcome) {
      const roll = list();
      roll.unshift(person);
      if (!persist(roll)) {
        const at = roll.indexOf(person);
        if (at >= 0) roll.splice(at, 1);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, ...outcome, ...compact(person) };
    }

    function stampPromotion(person, why, provenance) {
      person.promotedAt = now();
      person.promotionReason = why.slice(0, 240);
      if (provenance) person.promotionProvenance = { ...provenance, createdAt: now() };
    }

    /* Promote an identity into a Hearth Person.

       `reason` is required and is not decoration: it is the relationship significance that
       justified crossing this line, it is stored on the person, and it is what makes the
       difference between the friend and the dentist visible afterwards to whoever reads the
       record back.

       Returns `already_linked` rather than creating anything when this identity is already
       someone in Hearth, and `possible_duplicate` when only a name matches — the caller asks in
       that case, because guessing produces the one failure nothing later can repair.

       `attributes` is what the provider holds about this one identity beyond the index — a
       photo, a birthday, a job title — read in full by the caller at the moment of promotion.
       Handed to `createPerson` exactly as `addPerson` hands a form's fields, and only when a
       person is being made: someone already in Hearth is never overwritten from a contact card,
       because what they carry now is Hearth's. */
    function promoteIdentity(identity, { reason = '', provenance = null, allowNameMatch = false, attributes = null } = {}) {
      if (!identity || !identity.providerId || !identity.provider) return { ok: false, reason: 'unknown_identity' };
      const why = String(reason || '').trim();
      if (!why) return { ok: false, reason: 'reason_required' };

      const existing = findExisting(identity, { firstName: true });
      if (existing?.certain) {
        // Already here. Make sure the link is recorded, then hand back who they are.
        if (attach(existing.person, identity) && !persist(list())) return { ok: false, reason: 'persistence_failed' };
        return { ok: true, created: false, status: 'already_linked', via: existing.via, ...compact(existing.person) };
      }
      if (existing && !existing.certain && !allowNameMatch) {
        return { ok: false, reason: 'possible_duplicate', candidates: existing.candidates || [compact(existing.person)] };
      }

      const person = createPerson({
        name: identity.displayName,
        identity,
        contactId: identity.provider === APPLE_CONTACTS ? String(identity.providerId) : '',
        phone: identity.phones?.[0] || '',
        email: identity.emails?.[0] || '',
        organization: identity.organization || '',
        why, provenance,
        attributes: attributes && typeof attributes === 'object' ? attributes : null
      });
      if (!person) return { ok: false, reason: 'not_created' };
      attach(person, identity);
      stampPromotion(person, why, provenance);
      return insert(person, { created: true, status: 'promoted' });
    }

    /* Someone who is in no provider at all. Identity sources assist recognition; they were never
       a prerequisite for mattering, and a roommate's friend called Mateo is a real person in the
       user's week whether or not anyone has his number.

       They still get an identity — a `manual` one, keyed to the person themselves — so that
       "has Hearth met this name before" is one question with one answer rather than two code
       paths that can disagree. */
    /* `attributes` is whatever the surface already knows about this person and this file has no
       opinion about — the category they chose, a detail they typed, a date, a photo, the contact
       fields a picker filled in. It is handed to `createPerson` untouched.

       It exists so that a form with a richer record than a promotion has does not need its own
       road to the roster. Before it, the add-person form built its person and filed it by hand,
       which meant it also missed what `insert` below guarantees: a write that fails takes the
       person back out again. It did not, so a full disk left somebody visible in My Folks who
       was not in storage, under a message saying they had been saved.

       Deliberately opaque here. This file knows what makes a person *findable*; it does not
       know what a category is, and adding a parameter per field would make it start to. */
    function addPerson({ name, reason = '', provenance = null, allowNameMatch = false, attributes = null } = {}) {
      const cleaned = String(name || '').replace(/\s+/g, ' ').trim();
      if (!cleaned) return { ok: false, reason: 'name_required' };
      const why = String(reason || '').trim();
      if (!why) return { ok: false, reason: 'reason_required' };

      const existing = findExisting({ displayName: cleaned }, { firstName: true });
      if (existing && !allowNameMatch) {
        return { ok: false, reason: 'possible_duplicate', candidates: existing.candidates || [compact(existing.person)] };
      }

      const person = createPerson({ name: cleaned, identity: null, contactId: '', phone: '', email: '', organization: '', why, provenance, attributes });
      if (!person) return { ok: false, reason: 'not_created' };
      attach(person, { provider: MANUAL, providerId: String(person.id) });
      stampPromotion(person, why, provenance);
      return insert(person, { created: true, status: 'created' });
    }

    /* Tie an existing Hearth Person to an identity, for the case the user picks someone out of a
       provider for a person Hearth already has. Refuses to move a link off someone else, because
       two Hearth People pointing at one identity is a merge waiting to happen. */
    function linkIdentity(personId, identity) {
      const person = byId(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };
      const provider = String(identity?.provider || '').trim();
      const providerId = String(identity?.providerId || '').trim();
      if (!provider || !providerId) return { ok: false, reason: 'unknown_identity' };
      const taken = roster().find(other => String(other.id) !== String(person.id) && hasIdentity(other, provider, providerId));
      if (taken) return { ok: false, reason: 'identity_already_linked', ...compact(taken) };

      const snapshot = JSON.stringify(person.identities || null);
      const previousContact = person.contactId;
      if (!attach(person, { provider, providerId })) return { ok: true, ...compact(person), changed: false };
      if (!persist(list())) {
        person.identities = snapshot === 'null' ? undefined : JSON.parse(snapshot);
        if (previousContact === undefined) delete person.contactId; else person.contactId = previousContact;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, ...compact(person), changed: true };
    }

    /* Cutting one tie and keeping the person. Used when a contact is deleted from the address
       book, and available on its own — a wrong link should be correctable without putting the
       relationship at risk. */
    function unlinkIdentity(personId, { provider = APPLE_CONTACTS, providerId = null, keepHistory = true } = {}) {
      const person = byId(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };
      const snapshot = JSON.stringify(person.identities || null);
      const previousContact = person.contactId;
      if (!detach(person, { provider, providerId, keepHistory })) return { ok: true, ...compact(person), changed: false };
      if (!persist(list())) {
        person.identities = snapshot === 'null' ? undefined : JSON.parse(snapshot);
        if (previousContact !== undefined) person.contactId = previousContact;
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, ...compact(person), changed: true };
    }

    /* ── The way out of the relationship model ────────────────────────────────────────
       The one operation that means "stop actively tending this person", and the only one the UI
       should call. There were two of these: a sheet that set `archived` by hand and a domain
       call that did it properly, which meant the reason was recorded only when the agent did it
       and never when the user did — the more common case, and the one where knowing why would
       have been worth more.

       Archiving is what My Folks has always meant by letting someone go: they leave Tending, the
       Gathering, and the roster, everything saved with them stays exactly where it is, and one
       tap brings them back. Identity links are kept, so restoring is restoring the same person
       rather than a stranger with their name. Nothing here reaches any provider — Hearth was
       lent the address book to read, and deleting out of it is not a thing this app does. */
    function demote(personId, { reason = '' } = {}) {
      const person = byId(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };
      if (person.archived) return { ok: true, ...compact(person), changed: false, contactPreserved: true };
      person.archived = true;
      person.archivedAt = now();
      if (reason) person.archivedReason = String(reason).slice(0, 240);
      if (!persist(list())) {
        person.archived = false; delete person.archivedAt; delete person.archivedReason;
        return { ok: false, reason: 'persistence_failed' };
      }
      return {
        ok: true, ...compact(person), changed: true,
        // Said out loud in the result because it is the promise the operation is making.
        contactPreserved: true,
        identitiesPreserved: identityLinks(person).length,
        historyPreserved: true
      };
    }

    /* Bringing someone back. The mirror of demote, and the reason it lives here too: the restore
       tap in My Folks was the other half of the pair that bypassed the domain. */
    function restore(personId) {
      const person = byId(personId);
      if (!person) return { ok: false, reason: 'person_not_found' };
      if (!person.archived) return { ok: true, ...compact(person), changed: false };
      person.archived = false;
      person.archivedAt = null;
      if (!persist(list())) {
        person.archived = true; person.archivedAt = now();
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, ...compact(person), changed: true };
    }

    /* Bring linked people back into step with their providers.

       Two jobs, and both are conservative. Identity fields the provider owns are refreshed — a
       new number is genuinely new information. Hearth-owned fields are never touched: the details
       the user wrote, why they matter, their category, their warmth, their memories are Hearth's,
       and a contact that changed its company name has no business editing any of it.

       A link whose identity is gone is invalidated rather than erased. The person stays, the
       history stays, and the id is remembered so that restoring the contact restores the link
       instead of producing a stranger with the same name. */
    function reconcile() {
      if (!identityRegistry) return { checked: 0, updated: 0, missing: 0 };
      let checked = 0, updated = 0, missing = 0, changed = false;

      roster().forEach(person => {
        const links = identityLinks(person);
        if (!links.length) return;
        if (!Array.isArray(person.identities) && links.length) { person.identities = links; changed = true; }

        links.forEach(link => {
          const provider = identityRegistry.provider(link.provider);
          if (!provider) return;
          let canRead = false;
          try { canRead = provider.canRead(); } catch (e) { canRead = false; }
          checked += 1;
          if (!canRead) return;   // no provider to compare against is not evidence of deletion

          const stored = (person.identities || []).find(entry =>
            entry.provider === link.provider && entry.providerId === link.providerId);
          const identity = identityRegistry.identity(link.provider, link.providerId);

          if (!identity) {
            if (!link.missingSince) {
              if (stored) stored.missingSince = now();
              if (link.provider === APPLE_CONTACTS) person.contactLinkMissingSince = now();
              missing += 1; changed = true;
            }
            return;
          }
          if (link.missingSince) {
            if (stored) delete stored.missingSince;
            if (link.provider === APPLE_CONTACTS) delete person.contactLinkMissingSince;
            changed = true;
          }

          let touched = false;
          const phone = identity.phones?.[0] || '';
          const email = identity.emails?.[0] || '';
          if (phone && person.phone !== phone) { person.phone = phone; touched = true; }
          if (email && person.email !== email) { person.email = email; touched = true; }
          if (identity.organization && person.contactOrganization?.company !== identity.organization) {
            person.contactOrganization = { ...(person.contactOrganization || {}), company: identity.organization };
            touched = true;
          }
          if (touched) {
            if (stored) stored.syncedAt = now();
            if (link.provider === APPLE_CONTACTS) person.contactSyncedAt = now();
            updated += 1; changed = true;
          }
        });
      });
      if (changed) persist(list());
      return { checked, updated, missing };
    }

    /* Write the derived links down once, so that `identities` is real state rather than
       something recomputed forever. Idempotent by construction: it only ever adds the array to
       people who have no array, and derives it from what that person already carried. */
    function backfillIdentities() {
      let filled = 0;
      roster().forEach(person => {
        if (Array.isArray(person.identities)) return;
        const links = identityLinks(person);
        if (!links.length) return;
        person.identities = links;
        filled += 1;
      });
      if (filled) persist(list());
      return filled;
    }

    return Object.freeze({
      findExisting, promoteIdentity, addPerson,
      linkIdentity, unlinkIdentity,
      demote, restore, reconcile, backfillIdentities,
      identitiesOf: personId => identityLinks(byId(personId))
    });
  }

  return Object.freeze({
    APPLE_CONTACTS, MANUAL,
    identityLinks, hasIdentity, createPersonLifecycle
  });
});
