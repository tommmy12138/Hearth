/* Several people the user says belong together, kept the way the user said it.

   This is not a new store. `hearth_groups_v1` has existed since 2026-08-03 as one versioned
   record with explicit membership, and it already travels through backup, reset, restore and
   the native mirror. What it did not have was a home outside `js/app.js`, which meant nothing
   but the My Folks editor could reach it and nothing could test it without a browser. So this
   file is discipline over the array app.js already holds: the same key, the same records, the
   same readers, and three rules the conversation needs that the editor never did.

   **A group needs only a name.** "Add Ben to AI Founders" makes a group of one, and "create a
   group called BYU Strategy" makes a group of none. The old two-person minimum was a rule about
   when the editor should offer a group, not about what a group is, and it made the sentences
   people actually say impossible to keep.

   **A name is one group.** "Startup Network", "startup network" and "my Startup Network" are
   the same place, so saying any of them reaches the group that exists rather than starting a
   second one beside it. The comparison is a match key derived from the name every time it is
   needed — case, spacing, punctuation, a leading "my", and a trailing plural fall away — and is
   written onto the record as `normalizedName` so the stored file says what it matched on. It is
   recomputed on every load and never read back as authority, so it cannot drift from the name.
   Two groups that already share a name from before this rule are left exactly as they are and
   reported as a question, never merged: joining two sets of people is the user's to decide.

   **Membership keeps its history.** Adding someone is a record with `addedAt`; removing them
   stamps `removedAt` and leaves the record, so "who was in it in March" stays answerable and a
   Group Memory made then keeps its meaning. Adding someone already in a group writes nothing.

   Deleting a group deletes it: the record goes, with its name and who was in it, and nobody in it
   is touched. A group is a way of looking at people rather than a container that owns them, and
   nothing else holds a group's id — plans and Group Memories carry their own participants — so
   there is nothing left pointing at it. A group archived by the editor before 2026-09-22 stays as
   it was: hidden, and never rewritten on load.

   The list is mutated in place rather than replaced, because `GROUPS` in app.js is a live array
   the My Folks renderer, the delete cascade and backup all read. Every write is one commit:
   snapshot, change, persist, and put the snapshot back if the write did not land, so a full disk
   leaves the store as it was rather than a group visible on screen that storage never held. */
(function installPersonGroups(root, factory) {
  const api = factory();
  if (root) root.HearthPersonGroups = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function personGroupsFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_groups_v1';
  const STORE_VERSION = 1;
  const MAX_NAME_LENGTH = 60;

  const GROUP_STATE = Object.freeze({ ACTIVE: 'active', ARCHIVED: 'archived' });

  /* The name as the user sees it. Deliberately the same rule the editor always applied — trim,
     one space between words, sixty characters — so a group saved before this file existed
     reads back byte for byte. */
  function normalizeName(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
  }

  /* "my Startup Network" is the user's possessive, not part of the name. Only a leading word,
     and only when something follows it, so a group actually called "Mine" stays itself. */
  const LEADING_DETERMINER = /^(?:my|our|the)\s+(?=\S)/;

  /* The name a group is started under when it comes from a sentence. "Add Daniel to my
     Startup Network" names Startup Network, so a group started from speech drops a leading
     "my" or "our" before it is written. The editor does not use this: a group someone types
     as "My Family" by hand is called exactly that. */
  function spokenGroupName(value) {
    const name = normalizeName(value);
    return name.replace(/^(?:my|our)\s+(?=\S)/i, '') || name;
  }

  /* A trailing plural, so "Investor" reaches "Investors". Short words, and words ending in
     -ss, -us or -is, keep their s: "bus", "class", "status", "analysis". Both sides of every
     comparison go through the same rule, so an imperfect singular is still a consistent one. */
  function singular(word) {
    if (word.length <= 3 || !word.endsWith('s') || /(?:ss|us|is)$/.test(word)) return word;
    return word.slice(0, -1);
  }

  function matchKey(value) {
    const lowered = normalizeName(value).normalize('NFKC').toLowerCase();
    const words = lowered
      .replace(/['’]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(LEADING_DETERMINER, '')
      .split(' ')
      .filter(Boolean)
      .map(singular);
    /* A name made only of symbols — an emoji, say — has no words to compare, and is still a
       name. It matches itself exactly rather than matching every other wordless name. */
    return words.length ? words.join(' ') : lowered;
  }

  /* Bounded edit distance, for a typo in a name that is otherwise the same one. Stops counting
     past the ceiling because nothing further away than that is a typo. */
  function editDistance(left, right, ceiling) {
    if (Math.abs(left.length - right.length) > ceiling) return ceiling + 1;
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let i = 1; i <= left.length; i += 1) {
      const current = [i];
      let rowMinimum = i;
      for (let j = 1; j <= right.length; j += 1) {
        const cost = left[i - 1] === right[j - 1] ? 0 : 1;
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        rowMinimum = Math.min(rowMinimum, current[j]);
      }
      if (rowMinimum > ceiling) return ceiling + 1;
      previous = current;
    }
    return previous[right.length];
  }

  /* Two different names that might be the same group: one is the other with words added
     ("Cofounder Prospects" and "Technical Cofounder Prospects"), or the two differ by a typo.
     Used only to ask before starting a group, never to pick one — a near name is a question. */
  function similarKeys(left, right) {
    if (!left || !right || left === right) return false;
    const leftWords = new Set(left.split(' '));
    const rightWords = new Set(right.split(' '));
    const within = (inner, outer) => [...inner].every(word => outer.has(word));
    if (within(leftWords, rightWords) || within(rightWords, leftWords)) return true;
    const shorter = Math.min(left.length, right.length);
    if (shorter < 5) return false;
    const allowed = shorter >= 10 ? 2 : 1;
    return editDistance(left, right, allowed) <= allowed;
  }

  /* ── Reading a stored file ──────────────────────────────────────────────────────────
     Loose on an ordinary launch, strict for a backup being restored. Loose repairs what it can
     and drops what it cannot; strict refuses the whole file, because restoring half of somebody's
     groups is worse than telling them the file could not be read. The rules are the ones the
     store has always applied, with one field added. */
  function normalizeMembership(raw, index = 0, strict = false, clock = Date.now) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const personId = raw.personId;
    if (personId === null || personId === undefined || String(personId).trim() === '') return null;
    const addedAt = Number(raw.addedAt);
    const removedAt = raw.removedAt === null || raw.removedAt === undefined ? null : Number(raw.removedAt);
    if (strict && (!Number.isFinite(addedAt) || (removedAt !== null && !Number.isFinite(removedAt)))) return null;
    return {
      personId,
      addedAt: Number.isFinite(addedAt) ? addedAt : clock() + index,
      removedAt: Number.isFinite(removedAt) ? removedAt : null
    };
  }

  function normalizeGroup(raw, index = 0, strict = false, clock = Date.now) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const name = normalizeName(raw.name);
    if (!name) return null;
    const id = String(raw.id || '').trim();
    if (!id) return null;
    const createdAt = Number(raw.createdAt);
    const updatedAt = Number(raw.updatedAt);
    if (strict && ((raw.state !== GROUP_STATE.ACTIVE && raw.state !== GROUP_STATE.ARCHIVED)
      || !Number.isFinite(createdAt) || !Number.isFinite(updatedAt) || !Array.isArray(raw.memberships))) return null;
    const memberships = (Array.isArray(raw.memberships) ? raw.memberships : [])
      .map((membership, membershipIndex) => normalizeMembership(membership, membershipIndex, strict, clock))
      .filter(Boolean);
    if (strict && memberships.length !== raw.memberships.length) return null;
    /* One active membership per person. A second is closed as of the group's last change
       rather than deleted, which is what the editor would have done had it made the mistake. */
    const activeSeen = new Set();
    for (const membership of memberships) {
      if (membership.removedAt !== null) continue;
      const key = String(membership.personId);
      if (activeSeen.has(key)) {
        if (strict) return null;
        membership.removedAt = Number.isFinite(updatedAt) ? updatedAt : clock();
      } else activeSeen.add(key);
    }
    const created = Number.isFinite(createdAt) ? createdAt : clock() + index;
    return {
      id,
      name,
      normalizedName: matchKey(name),
      state: raw.state === GROUP_STATE.ARCHIVED ? GROUP_STATE.ARCHIVED : GROUP_STATE.ACTIVE,
      createdAt: created,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : created,
      memberships
    };
  }

  function normalizeStore(value, strict = false, clock = Date.now) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Number(value.version) !== STORE_VERSION || !Array.isArray(value.groups)) {
      return strict ? null : { version: STORE_VERSION, groups: [] };
    }
    const ids = new Set();
    const groups = value.groups
      .map((group, index) => normalizeGroup(group, index, strict, clock))
      .filter(group => group && !ids.has(group.id) && ids.add(group.id));
    if (strict && groups.length !== value.groups.length) return null;
    return { version: STORE_VERSION, groups };
  }

  function defaultCreateId(at) {
    return `group-${at}-${Math.random().toString(16).slice(2)}`;
  }

  /* `list()` must return the live array — the one app.js renders from — because every write
     below changes it in place. `persist()` writes it and says whether the write landed.
     `getPeople()` is the roster, read only to refuse a membership for somebody Hearth is not
     holding: a group cannot be the way a stranger, or someone let go, gets back in. */
  function createPersonGroupStore({ list, persist, getPeople = () => [], now = Date.now, createId = defaultCreateId } = {}) {
    if (typeof list !== 'function' || typeof persist !== 'function') {
      throw new Error('createPersonGroupStore requires list() and persist()');
    }

    const records = () => { const value = list(); return Array.isArray(value) ? value : []; };
    const copy = value => (value == null ? null : JSON.parse(JSON.stringify(value)));
    const keyOf = group => matchKey(group.name);
    const activeGroups = () => records().filter(group => group.state === GROUP_STATE.ACTIVE);
    const byId = groupId => records().find(group => String(group.id) === String(groupId)) || null;
    const activeById = groupId => activeGroups().find(group => String(group.id) === String(groupId)) || null;
    const heldPeople = () => new Map((getPeople() || [])
      .filter(person => person && !person.archived && person.id !== null && person.id !== undefined)
      .map(person => [String(person.id), person]));
    const activeMemberIds = group => (group?.memberships || [])
      .filter(membership => membership.removedAt === null)
      .map(membership => membership.personId);
    const isActiveMember = (group, personId) => (group?.memberships || [])
      .some(membership => membership.removedAt === null && String(membership.personId) === String(personId));

    /* Who is in a group as far as anyone looking at it is concerned: members Hearth still holds.
       Someone let go keeps their membership record — letting them back restores it — and simply
       is not drawn or counted meanwhile. */
    function memberIds(group) {
      const held = heldPeople();
      return activeMemberIds(group).map(String).filter(personId => held.has(personId));
    }

    function summarize(group) {
      if (!group) return null;
      return {
        id: String(group.id),
        name: group.name,
        memberCount: memberIds(group).length,
        state: group.state,
        createdAt: group.createdAt,
        updatedAt: group.updatedAt
      };
    }

    /* Snapshot, change, persist — or put it all back. Nothing a caller is told succeeded can be
       missing from storage on the next launch. */
    function commit(change) {
      const live = records();
      const snapshot = JSON.stringify(live);
      try {
        const result = change(live);
        if (persist() === false) throw new Error('persistence_failed');
        return { ok: true, ...(result || {}) };
      } catch (error) {
        live.splice(0, live.length, ...JSON.parse(snapshot));
        return { ok: false, reason: error?.message === 'persistence_failed' ? 'persistence_failed' : 'write_failed' };
      }
    }

    /* A group reference as the user or the model gave it: an id, or a name in any of its
       spellings. Exactly one match is found; two groups that share a name from before names
       were unique are a question; nothing is not-found, with the near names alongside so the
       caller can ask "did you mean". Archived groups are never found — deleting one means it is
       gone from every way of reaching it. */
    function find(reference) {
      const text = String(reference ?? '').trim();
      if (!text) return { status: 'not_found', requested: '', similar: [] };
      const direct = activeById(text);
      if (direct) return { status: 'found', group: copy(direct) };
      const key = matchKey(text);
      const exact = activeGroups().filter(group => keyOf(group) === key);
      if (exact.length === 1) return { status: 'found', group: copy(exact[0]) };
      if (exact.length > 1) return { status: 'ambiguous', requested: normalizeName(text), candidates: exact.map(copy) };
      const similar = activeGroups().filter(group => similarKeys(key, keyOf(group)));
      return { status: 'not_found', requested: normalizeName(text), similar: similar.map(copy) };
    }

    const validPersonIds = personIds => {
      const held = heldPeople();
      return [...new Set((Array.isArray(personIds) ? personIds : []).map(String))].filter(personId => held.has(personId));
    };

    function newGroup(name, personIds, at) {
      return {
        id: String(createId(at)),
        name,
        normalizedName: matchKey(name),
        state: GROUP_STATE.ACTIVE,
        createdAt: at,
        updatedAt: at,
        memberships: personIds.map(personId => ({ personId, addedAt: at, removedAt: null }))
      };
    }

    /* A new group, optionally with people already in it. A name that is already a group is
       refused with that group's id, so the editor can open the one that exists and the
       conversation can say it was already there — never a second group of the same name. */
    function create(name, personIds = []) {
      const display = normalizeName(name);
      if (!display) return { ok: false, reason: 'name_required' };
      const taken = activeGroups().find(group => keyOf(group) === matchKey(display));
      if (taken) return { ok: false, reason: 'duplicate', duplicateId: String(taken.id), group: copy(taken) };
      const group = newGroup(display, validPersonIds(personIds), now());
      const committed = commit(live => { live.push(group); });
      return committed.ok ? { ok: true, created: true, group: copy(group) } : committed;
    }

    /* The editor's save: a name and the whole set of people it should hold. People the editor
       could not offer — someone let go — keep whatever membership they had, because not being
       on the screen is not the same as being unchecked. `openedWith`, when given, is who was in
       the group when the editor opened: only they can be taken out by being unchecked, so someone
       added in conversation while the editor was open is not removed by a save that never saw
       them. */
    function update(groupId, name, personIds, openedWith = null) {
      const group = activeById(groupId);
      if (!group) return { ok: false, reason: 'not_found' };
      const display = normalizeName(name);
      if (!display) return { ok: false, reason: 'name_required' };
      const key = matchKey(display);
      if (key !== keyOf(group)) {
        const taken = activeGroups().find(other => other !== group && keyOf(other) === key);
        if (taken) return { ok: false, reason: 'duplicate', duplicateId: String(taken.id), group: copy(taken) };
      }
      const editable = heldPeople();
      const selected = new Set(validPersonIds(personIds));
      const seen = Array.isArray(openedWith) ? new Set(openedWith.map(String)) : null;
      const at = now();
      const committed = commit(() => {
        group.name = display;
        group.normalizedName = key;
        group.memberships.forEach(membership => {
          const personId = String(membership.personId);
          if (membership.removedAt === null && editable.has(personId) && !selected.has(personId)
            && (!seen || seen.has(personId))) membership.removedAt = at;
        });
        const active = new Set(activeMemberIds(group).map(String));
        selected.forEach(personId => { if (!active.has(personId)) group.memberships.push({ personId, addedAt: at, removedAt: null }); });
        group.updatedAt = at;
      });
      return committed.ok ? { ok: true, group: copy(group) } : committed;
    }

    function rename(groupId, name) {
      const group = activeById(groupId);
      if (!group) return { ok: false, reason: 'not_found' };
      const display = normalizeName(name);
      if (!display) return { ok: false, reason: 'name_required' };
      const previousName = group.name;
      if (display === group.name) return { ok: true, changed: false, previousName, group: copy(group) };
      const key = matchKey(display);
      if (key !== keyOf(group)) {
        const taken = activeGroups().find(other => other !== group && keyOf(other) === key);
        if (taken) return { ok: false, reason: 'duplicate', duplicateId: String(taken.id), group: copy(taken) };
      }
      const committed = commit(() => {
        group.name = display;
        group.normalizedName = key;
        group.updatedAt = now();
      });
      return committed.ok ? { ok: true, changed: true, previousName, group: copy(group) } : committed;
    }

    /* One person into one or more groups, as one write. A target is an existing group's id or a
       name; a name that matches no group starts one. Every target is settled before anything is
       written, so "add Alex to Investors and Startup Network" lands whole or not at all.

       Already being in a group is not a failure and writes nothing. The caller is told which
       groups were joined, which were already theirs, and which were started for this. */
    function addPersonToGroups(personId, targets = []) {
      const id = String(personId ?? '');
      if (!heldPeople().has(id)) return { ok: false, reason: 'person_not_found' };
      const plan = [];
      for (const target of Array.isArray(targets) ? targets : []) {
        if (target && target.groupId !== undefined && target.groupId !== null) {
          const group = activeById(target.groupId);
          if (!group) return { ok: false, reason: 'group_not_found', groupId: String(target.groupId) };
          plan.push({ group });
          continue;
        }
        const display = normalizeName(target?.name);
        if (!display) return { ok: false, reason: 'name_required' };
        const same = activeGroups().filter(group => keyOf(group) === matchKey(display));
        if (same.length > 1) return { ok: false, reason: 'ambiguous_group', requested: display, candidates: same.map(copy) };
        plan.push(same.length ? { group: same[0] } : { create: display });
      }
      if (!plan.length) return { ok: false, reason: 'group_required' };

      /* The same group asked for twice — by id and by name, or in two spellings — is one join. */
      const seen = new Set();
      const steps = plan.filter(step => {
        const key = step.group ? `id:${step.group.id}` : `new:${matchKey(step.create)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      const already = steps.filter(step => step.group && isActiveMember(step.group, id)).map(step => step.group);
      const joining = steps.filter(step => !(step.group && isActiveMember(step.group, id)));
      if (!joining.length) {
        return { ok: true, changed: false, added: [], alreadyMember: already.map(summarize) };
      }

      const at = now();
      const touched = [];
      const committed = commit(live => {
        for (const step of joining) {
          if (step.create) {
            const group = newGroup(step.create, [id], at);
            live.push(group);
            touched.push({ group, created: true });
            continue;
          }
          step.group.memberships.push({ personId: id, addedAt: at, removedAt: null });
          step.group.updatedAt = at;
          touched.push({ group: step.group, created: false });
        }
      });
      if (!committed.ok) return committed;
      return {
        ok: true,
        changed: true,
        added: touched.map(entry => ({ ...summarize(entry.group), created: entry.created })),
        alreadyMember: already.map(summarize)
      };
    }

    /* One person out of one or more groups. Their membership is closed, not erased, and a group
       they were never in is reported as such rather than treated as an error — the user's intent
       already holds. */
    function removePersonFromGroups(personId, groupIds = []) {
      const id = String(personId ?? '');
      const groups = [];
      for (const groupId of Array.isArray(groupIds) ? groupIds : []) {
        const group = activeById(groupId);
        if (!group) return { ok: false, reason: 'group_not_found', groupId: String(groupId) };
        if (!groups.includes(group)) groups.push(group);
      }
      if (!groups.length) return { ok: false, reason: 'group_required' };
      const leaving = groups.filter(group => isActiveMember(group, id));
      const notMember = groups.filter(group => !isActiveMember(group, id)).map(summarize);
      if (!leaving.length) return { ok: true, changed: false, removed: [], notMember };
      const at = now();
      const committed = commit(() => {
        for (const group of leaving) {
          group.memberships.forEach(membership => {
            if (membership.removedAt === null && String(membership.personId) === id) membership.removedAt = at;
          });
          group.updatedAt = at;
        }
      });
      if (!committed.ok) return committed;
      return { ok: true, changed: true, removed: leaving.map(summarize), notMember };
    }

    /* Deleting a group. The record goes — its name and who was in it — and every person in it
       stays exactly where they were. Nothing else holds a group's id, so nothing is left behind. */
    function remove(groupId) {
      const group = activeById(groupId);
      if (!group) return { ok: false, reason: 'not_found' };
      const people = memberIds(group).length;
      const deleted = copy(group);
      const committed = commit(live => {
        const at = live.indexOf(group);
        if (at >= 0) live.splice(at, 1);
      });
      return committed.ok ? { ok: true, group: deleted, peopleKept: people } : committed;
    }

    /* Someone removed from Hearth leaves every group they were in, and the groups stay. */
    function deactivatePerson(personId) {
      const id = String(personId ?? '');
      const affected = activeGroups().filter(group => isActiveMember(group, id));
      if (!affected.length) return { ok: true, changed: false, group: null };
      const at = now();
      const committed = commit(() => {
        affected.forEach(group => {
          group.memberships.forEach(membership => {
            if (membership.removedAt === null && String(membership.personId) === id) membership.removedAt = at;
          });
          group.updatedAt = at;
        });
      });
      return committed.ok ? { ok: true, changed: true, group: null } : committed;
    }

    const byName = (left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
      || String(left.id).localeCompare(String(right.id));

    return Object.freeze({
      STORAGE_KEY,
      all: () => records().map(copy),
      active: () => activeGroups().map(copy),
      get: groupId => copy(byId(groupId)),
      activeMemberIds,
      memberIds: groupOrId => memberIds(typeof groupOrId === 'object' ? groupOrId : byId(groupOrId)),
      /* The groups one person is in now, by name. What a person's page and their context read. */
      groupsFor: personId => activeGroups()
        .filter(group => isActiveMember(group, personId))
        .map(summarize)
        .sort(byName),
      summary: groupOrId => summarize(typeof groupOrId === 'object' ? groupOrId : byId(groupOrId)),
      /* Every current group, alphabetically, with how many people Hearth holds in each. */
      summaries: () => activeGroups().map(summarize).sort(byName),
      find,
      create,
      update,
      rename,
      addPersonToGroups,
      removePersonFromGroups,
      remove,
      deactivatePerson,
      normalizeStore: (value, strict = false) => normalizeStore(value, strict, now)
    });
  }

  return Object.freeze({
    STORAGE_KEY, STORE_VERSION, MAX_NAME_LENGTH, GROUP_STATE,
    normalizeName, spokenGroupName, matchKey, similarKeys,
    normalizeStore, createPersonGroupStore
  });
});
