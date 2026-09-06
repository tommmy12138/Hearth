/* External context: what arrived from somewhere else, held as evidence rather than believed.

   Everything Hearth holds today, the user put there. They said it, typed it, or tapped it,
   and every canonical store is built on that: a life-context note is a claim the user made,
   a commitment is a promise they described, a journal entry is their own day in their own
   words. That assumption is load-bearing, and the moment an email can write into those
   stores it stops being true unless something guards it.

   This file is that guard. It holds two record types and one store:

       an external item   somebody else's message, normalized into the few fields Hearth
                          needs in order to read it. Provider-neutral, because the second
                          source is not email and the schema should not have to change when
                          it arrives.
       a proposal         what Hearth thinks one of those items means, expressed as a
                          canonical mutation it has not made. A proposal is inert. It names
                          the store it would write to and the payload it would write, and
                          until somebody accepts it, nothing is written anywhere.

   Three rules carry the weight.

   **The source is evidence, never truth.** Nothing here is a store of email. The body a
   proposal quotes is kept only so a person can see what Hearth read; no retrieval path
   searches it, and there is deliberately no way to ask Hearth what an email said. Once a
   proposal is accepted the answer lives in the canonical store it was accepted into, which
   is where every existing read already looks.

   **Deduplication is by what the proposal would write, not by when it was seen.** A
   proposal's `dedupeKey` is derived from the item it came from and the canonical record it
   would create. Ingesting the same message twice produces the same key, finds the proposal
   that already exists, and returns it untouched — whatever its status. That one rule gives
   idempotency and makes a rejection stick, because a rejected proposal is simply found
   again rather than proposed again. An item whose content materially changes produces
   different keys, which is a new claim and gets a new proposal; the pending ones the old
   version supported are superseded rather than deleted.

   **Accepted is terminal here.** Once a proposal has been accepted the canonical record
   exists, and correcting it is that store's job — life context supersedes, a plan is
   changed in Tending, a journal entry is put right. Re-ingesting the source must never
   reach back through an accepted proposal, or an edited email would silently rewrite
   somebody's calendar.

   Storage is injected, so the same store sits on localStorage in the app and on a Map in a
   test. */
(function installExternalContext(root, factory) {
  const api = factory();
  if (root) {
    root.HearthExternalContextStore = api;
    /* One store per device, built here rather than by whoever ingests into it — the same
       reasoning as life context and the Journal. Two stores over one key would each hold
       their own copy and quietly overwrite the other's writes, and a build where the
       ingestion runtime does not install would lose the dismissals already on disk. */
    if (!root.HearthExternalProposals && root.localStorage) {
      try {
        root.HearthExternalProposals = api.createExternalContextStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage on this device: nothing external can be held for review */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function externalContextFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_external_context_v1';
  const SCHEMA_VERSION = 1;

  /* Enough of a message to read it, and not a copy of the mailbox. The body is bounded
     because a proposal is a review artefact rather than an archive: anything past this is
     not going to change what Hearth proposes, and would only make the store heavier and a
     leak worse if one ever happened. */
  const MAX_BODY = 4000;
  const MAX_SUBJECT = 300;
  const MAX_SUMMARY = 300;
  const MAX_QUOTE = 400;

  /* The canonical concept a proposal maps to. Four, because those are the four stores
     Hearth already has that an outside message can honestly speak about. There is
     deliberately no fifth for "something else" — a proposal that cannot name the record it
     would create is not a proposal, it is a note about an email. */
  const PROPOSAL_KIND = Object.freeze({
    PLAN: 'plan',
    COMMITMENT: 'commitment',
    PERSON_CONTEXT: 'person_context',
    JOURNAL: 'journal'
  });
  const KIND_VALUES = Object.freeze(Object.values(PROPOSAL_KIND));

  /* How sure the reading is, and the whole point of the phase.

     `explicit` means the message states the thing Hearth would write. A date and a clock
     time. An obligation in the imperative. A life event in the first person. Hearth is not
     inferring anything; it is reading.

     `ambiguous` means Hearth noticed something and cannot responsibly turn it into a
     record. "Maybe we should hang out sometime" is a real signal and an invented Thursday
     is not an acceptable way to hold it. An ambiguous proposal is kept, is visible, and
     cannot be accepted — see `acceptability` below, which is the one implementation of
     that rule.

     Two values rather than a number, the same argument life context makes about confidence:
     a score invites arithmetic on somebody's life and implies a precision nobody stated. */
  const CERTAINTY = Object.freeze({
    EXPLICIT: 'explicit',
    AMBIGUOUS: 'ambiguous'
  });
  const CERTAINTY_VALUES = Object.freeze(Object.values(CERTAINTY));

  const PROPOSAL_STATUS = Object.freeze({
    PENDING: 'pending',
    ACCEPTED: 'accepted',
    REJECTED: 'rejected',
    SUPERSEDED: 'superseded'
  });
  const STATUS_VALUES = Object.freeze(Object.values(PROPOSAL_STATUS));

  /* What every canonical record written from here stamps as its origin, so a note Hearth
     read in an email is never read back as something the user said. Deliberately one word
     for every provider: which provider it was is in `sourceId`, and the distinction that
     matters to a reader is external against told. */
  const SOURCE_TYPE = 'external';

  /* Who a participant was in the item. `sender` is the strongest identity signal an email
     carries and the only one person resolution is allowed to lean on. */
  const PARTICIPANT_ROLE = Object.freeze({
    SENDER: 'sender',
    RECIPIENT: 'recipient',
    COPIED: 'copied'
  });
  const ROLE_VALUES = Object.freeze(Object.values(PARTICIPANT_ROLE));

  /* Whether the message came to the user or from them. Unknown is a real answer and stays
     one: a provider that cannot say must not have "incoming" assumed for it, because an
     obligation read out of the user's own sent mail is a different claim entirely. */
  const DIRECTION = Object.freeze({
    INCOMING: 'incoming',
    OUTGOING: 'outgoing',
    UNKNOWN: 'unknown'
  });
  const DIRECTION_VALUES = Object.freeze(Object.values(DIRECTION));

  const text = (value, max) => String(value ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
  const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  /* `Number(null)` is 0 and `Number('')` is 0, so an absent value has to be rejected before
     it is coerced — the same guard every store here carries. A timestamp that silently
     became the epoch would date somebody's plan to 1970. */
  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value || '')) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  const addressKey = value => String(value ?? '').trim().toLocaleLowerCase();

  function defaultCreateId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `prop-${cryptoObject.randomUUID()}`;
    return `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /* Provider plus the provider's own id for the item. Neither half is unique on its own —
     two providers will eventually both number something 1 — and the pair is what every
     downstream key is built from, so it has to be stable across ingestions. */
  const externalItemId = (provider, sourceId) => `${text(provider, 40)}:${text(sourceId, 200)}`;

  /* The reference a canonical record carries back to what produced it. One string, so a
     store with a single `sourceId` field can hold the whole answer, and specific enough
     that two proposals out of one message do not collide. */
  const externalSourceRef = (itemId, dedupeKey) => `${itemId}#${dedupeKey}`;

  const participant = raw => {
    if (!raw || typeof raw !== 'object') return null;
    const address = text(raw.address, 200);
    const name = text(raw.name, 120);
    if (!address && !name) return null;
    return {
      name: name || null,
      address: address || null,
      addressKey: address ? addressKey(address) : null,
      role: oneOf(raw.role, ROLE_VALUES, PARTICIPANT_ROLE.RECIPIENT)
    };
  };

  /* The adapter contract.

     One normalized external item. Every provider produces this and nothing else, and
     everything above this file reads only this.

     The fields are the ones the email proof case genuinely needs plus the ones a second
     communication source obviously will: a stable id, who it is from, who else is on it,
     when it happened, a title, the text, and the thread it belongs to. `metadata` is the
     escape hatch for whatever one provider needs to keep that nothing else understands,
     and it is opaque here on purpose — the day a provider needs one more field is not a
     day this file should change.

     Deliberately absent: attachments, labels, folders, read state, importance flags,
     anything about a mailbox. Hearth is not building an email client and none of those
     change what it can honestly propose. */
  function normalizeExternalItem(raw, { provider = '', ingestedAt = null, now = Date.now } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const source = text(raw.provider || provider, 40);
    const sourceId = text(raw.sourceId ?? raw.id, 200);
    const occurredAt = finite(raw.occurredAt, null);
    /* All three are required and none is defaultable. A provider that cannot say which
       message this was cannot be deduplicated, and one that cannot say when it happened
       cannot anchor a single relative date in it — "Thursday at 6" means nothing without
       the day it was said on. Refusing is the honest answer. */
    if (!source || !sourceId || occurredAt === null) return null;

    const people = (Array.isArray(raw.participants) ? raw.participants : []).map(participant).filter(Boolean);
    const stated = participant(raw.sender);
    const sender = stated
      ? { ...stated, role: PARTICIPANT_ROLE.SENDER }
      : people.find(one => one.role === PARTICIPANT_ROLE.SENDER) || null;
    const listed = sender && !people.some(one => one.role === PARTICIPANT_ROLE.SENDER && one.addressKey === sender.addressKey)
      ? [sender, ...people]
      : people;

    const item = {
      id: externalItemId(source, sourceId),
      schemaVersion: SCHEMA_VERSION,
      provider: source,
      sourceId,
      threadId: raw.threadId == null ? null : text(raw.threadId, 200) || null,
      occurredAt,
      direction: oneOf(raw.direction, DIRECTION_VALUES, DIRECTION.UNKNOWN),
      sender,
      participants: listed.slice(0, 32),
      subject: text(raw.subject, MAX_SUBJECT) || null,
      body: text(raw.body, MAX_BODY),
      metadata: raw.metadata && typeof raw.metadata === 'object' && !Array.isArray(raw.metadata)
        ? { ...raw.metadata }
        : null,
      ingestedAt: finite(ingestedAt, now())
    };
    /* What "materially changed" means, in one value. Everything a reading could depend on
       and nothing that could not: when it was ingested is excluded deliberately, or every
       ingestion would look like an edit. */
    item.fingerprint = hash([
      item.id, item.occurredAt, item.direction, item.subject || '', item.body,
      item.participants.map(one => `${one.role}|${one.addressKey || ''}|${one.name || ''}`).join(';')
    ].join('|'));
    return item;
  }

  /* What the proposal would write, if accepted. Kept as a plain payload rather than a
     closure so it survives a reload and can be shown to somebody before it happens. The
     shape belongs to whoever accepts it; this file only checks it is there. */
  const normalizeMutation = raw =>
    (raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : null);

  /* Why Hearth read it this way. A rule name and the sentence it matched — enough for a
     person to see whether the reading was fair, and for a developer to find the rule that
     produced it. Deliberately not a narrative: an explanation generated for a decision is a
     story about the decision rather than the decision. */
  function normalizeEvidence(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { rule: null, quote: null };
    return {
      rule: raw.rule == null ? null : text(raw.rule, 60),
      quote: raw.quote == null ? null : text(raw.quote, MAX_QUOTE)
    };
  }

  /* The identity of the canonical record this proposal would create. Same message, same
     record, same key — across reloads, across devices, across a provider that renumbers
     nothing. Built from the item and the mutation rather than from the proposal, so two
     ingestions of one message agree without having to compare their proposals. */
  function proposalDedupeKey({ itemId, kind, mutation }) {
    const payload = mutation && typeof mutation === 'object' ? mutation : {};
    /* One field per kind: the thing that makes this record *this* record. A plan is its
       time and title; changing either is a different plan. A commitment is its text and its
       due date. A note is its text. A journal entry is its day and its text. */
    const identity = kind === PROPOSAL_KIND.PLAN
      ? `${finite(payload.startDate, '')}|${text(payload.title, 200)}`
      : kind === PROPOSAL_KIND.COMMITMENT
        ? `${text(payload.text, 500)}|${finite(payload.dueAt, '')}`
        : kind === PROPOSAL_KIND.PERSON_CONTEXT
          ? `${text(payload.kind, 40)}|${text(payload.text, 500)}`
          : `${text(payload.day, 10)}|${text(payload.text, 2000)}`;
    return hash(`${itemId}|${kind}|${identity.toLocaleLowerCase()}`);
  }

  function normalizeProposal(raw, { createId = defaultCreateId, now = Date.now } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const kind = oneOf(raw.kind, KIND_VALUES, null);
    if (!kind) return null;
    const mutation = normalizeMutation(raw.mutation);
    if (!mutation) return null;
    const itemId = text(raw.itemId, 240);
    if (!itemId) return null;
    const createdAt = finite(raw.createdAt, now());
    return {
      id: text(raw.id, 128) || createId(),
      schemaVersion: SCHEMA_VERSION,
      itemId,
      provider: text(raw.provider, 40),
      sourceId: text(raw.sourceId, 200),
      threadId: raw.threadId == null ? null : text(raw.threadId, 200) || null,
      kind,
      certainty: oneOf(raw.certainty, CERTAINTY_VALUES, CERTAINTY.AMBIGUOUS),
      /* Who Hearth believes this is about, resolved before the proposal was made. `null` is
         the honest and common answer for a sender nobody in Hearth matches, and it is never
         filled in by guessing later. */
      personId: raw.personId == null || raw.personId === '' ? null : String(raw.personId),
      personName: raw.personName == null ? null : text(raw.personName, 120) || null,
      summary: text(raw.summary, MAX_SUMMARY),
      mutation,
      evidence: normalizeEvidence(raw.evidence),
      status: oneOf(raw.status, STATUS_VALUES, PROPOSAL_STATUS.PENDING),
      createdAt,
      decidedAt: finite(raw.decidedAt, null),
      /* What accepting it actually produced — which store, which record — so the trail from
         a message to a plan is followable in both directions rather than merely claimed. */
      result: raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result) ? { ...raw.result } : null,
      dedupeKey: text(raw.dedupeKey, 64) || proposalDedupeKey({ itemId, kind, mutation })
    };
  }

  /* Whether this proposal may become a canonical record, and why not when it may not.

     One implementation, called by the store's own guard and by anything that wants to show
     a person why something is only being noticed. Both gates are refusals to guess: an
     ambiguous reading has no honest canonical form, and a proposal about somebody Hearth
     cannot name would be filed under the wrong person or under nobody. */
  function acceptability(proposal) {
    if (!proposal) return { ok: false, reason: 'not_found' };
    if (proposal.status === PROPOSAL_STATUS.ACCEPTED) return { ok: false, reason: 'already_accepted' };
    if (proposal.status !== PROPOSAL_STATUS.PENDING) return { ok: false, reason: `not_pending:${proposal.status}` };
    if (proposal.certainty !== CERTAINTY.EXPLICIT) return { ok: false, reason: 'ambiguous_interpretation' };
    /* Every kind except a journal entry is filed under somebody. A journal entry belongs to
       a day, which is the whole distinction Phase 07 drew, so it is the one kind that can
       stand without a person. */
    if (proposal.kind !== PROPOSAL_KIND.JOURNAL && proposal.personId === null) {
      return { ok: false, reason: 'unresolved_person' };
    }
    return { ok: true };
  }

  const validStore = value => !!value
    && value.version === SCHEMA_VERSION
    && Array.isArray(value.proposals)
    && Array.isArray(value.items);

  function normalizeLedgerEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const itemId = text(raw.itemId, 240);
    const fingerprint = text(raw.fingerprint, 32);
    if (!itemId || !fingerprint) return null;
    return {
      itemId,
      provider: text(raw.provider, 40),
      fingerprint,
      firstSeenAt: finite(raw.firstSeenAt, null),
      lastSeenAt: finite(raw.lastSeenAt, null),
      ingestions: Math.max(1, finite(raw.ingestions, 1))
    };
  }

  function createExternalContextStore({ storage, now = Date.now, createId = defaultCreateId, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createExternalContextStore requires a storage adapter with read and write');
    }

    let state = null;

    function load() {
      if (state) return state;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      /* A malformed record is dropped rather than repaired. There is no honest default for
         a proposal whose mutation did not survive, and a repaired one would be Hearth
         inventing the thing it was about to write into somebody's life. */
      state = validStore(parsed)
        ? {
            proposals: parsed.proposals.map(item => normalizeProposal(item, { createId, now })).filter(Boolean),
            items: parsed.items.map(normalizeLedgerEntry).filter(Boolean)
          }
        : { proposals: [], items: [] };
      return state;
    }

    /* Write, then read back and compare. A dismissal Hearth said it kept and did not keep
       is the worst failure this store has: the same rejected proposal comes back, and the
       user learns that saying no does not work. */
    function persist(candidate) {
      const payload = JSON.stringify({ version: SCHEMA_VERSION, proposals: candidate.proposals, items: candidate.items });
      if (storage.write(storageKey, payload) === false) return false;
      let readback = null;
      try { readback = storage.read(storageKey); } catch (e) { return false; }
      return readback === payload;
    }

    function commit(next) {
      const previous = state;
      state = next;
      if (persist(next)) return true;
      state = previous;
      return false;
    }

    const all = () => load().proposals.slice().sort((a, b) => b.createdAt - a.createdAt);
    const find = proposalId => load().proposals.find(item => item.id === String(proposalId)) || null;
    const forItem = itemId => all().filter(item => item.itemId === String(itemId));
    const ledger = () => load().items.slice();
    const seen = itemId => load().items.find(item => item.itemId === String(itemId)) || null;

    /* Everything waiting on a decision, newest first. `acceptable` is stated rather than
       left to the caller, so a surface listing these does not have to re-derive the rule
       and cannot come to a different answer than `markAccepted` will. */
    function pending({ kinds = [], personId = null, limit = 25 } = {}) {
      const kindFilter = (Array.isArray(kinds) ? kinds : []).filter(kind => KIND_VALUES.includes(kind));
      const cap = Math.max(1, Math.min(100, Number(limit) || 25));
      return all()
        .filter(item => item.status === PROPOSAL_STATUS.PENDING)
        .filter(item => !kindFilter.length || kindFilter.includes(item.kind))
        .filter(item => personId === null || String(item.personId) === String(personId))
        .slice(0, cap)
        .map(item => ({ ...item, acceptable: acceptability(item).ok }));
    }

    /* One ingestion of one item.

       Everything about repeat ingestion lives here, and it is deliberately one function so
       there is one answer to "have we seen this before".

       A draft whose dedupe key already exists is not proposed again, whatever became of the
       proposal that holds that key. Pending, accepted, rejected, superseded — all four mean
       Hearth has already had this thought, and having it again would either duplicate a
       record or ask the user a question they have already answered.

       Supersession applies only when the item itself changed and only to proposals still
       pending. An accepted proposal is left exactly as it is: the canonical record it
       created is real, and correcting it belongs to the store that holds it. */
    function receive(item, drafts = []) {
      if (!item || !item.id || !item.fingerprint) return { ok: false, reason: 'invalid_item' };
      const at = now();
      const current = load();
      const itemId = String(item.id);
      const previous = current.items.find(entry => entry.itemId === itemId) || null;
      const firstTime = !previous;
      const changed = !!previous && previous.fingerprint !== item.fingerprint;

      const candidates = (Array.isArray(drafts) ? drafts : [])
        .map(draft => normalizeProposal({
          ...draft,
          itemId,
          provider: item.provider,
          sourceId: item.sourceId,
          threadId: item.threadId,
          createdAt: at,
          status: PROPOSAL_STATUS.PENDING
        }, { createId, now }))
        .filter(Boolean);

      const created = [];
      const existing = [];
      const superseded = [];
      const held = new Map(current.proposals.map(proposal => [proposal.dedupeKey, proposal]));
      const wanted = new Set();

      for (const candidate of candidates) {
        if (wanted.has(candidate.dedupeKey)) continue;
        wanted.add(candidate.dedupeKey);
        const already = held.get(candidate.dedupeKey);
        if (already) { existing.push(already); continue; }
        created.push(candidate);
      }

      let proposals = current.proposals;
      if (changed) {
        proposals = proposals.map(proposal => {
          if (proposal.itemId !== itemId) return proposal;
          if (proposal.status !== PROPOSAL_STATUS.PENDING) return proposal;
          if (wanted.has(proposal.dedupeKey)) return proposal;
          const retired = { ...proposal, status: PROPOSAL_STATUS.SUPERSEDED, decidedAt: at };
          superseded.push(retired);
          return retired;
        });
      }

      const entry = {
        itemId,
        provider: item.provider,
        fingerprint: item.fingerprint,
        firstSeenAt: previous ? previous.firstSeenAt : at,
        lastSeenAt: at,
        ingestions: previous ? previous.ingestions + 1 : 1
      };
      const items = previous
        ? current.items.map(one => (one.itemId === itemId ? entry : one))
        : [entry, ...current.items];

      if (!commit({ proposals: created.length ? [...created, ...proposals] : proposals, items })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, created, existing, superseded, changed, firstTime };
    }

    function decide(proposalId, status, extra = {}) {
      const current = load();
      const index = current.proposals.findIndex(item => item.id === String(proposalId));
      if (index < 0) return { ok: false, reason: 'not_found' };
      const next = current.proposals.slice();
      next[index] = { ...next[index], status, decidedAt: now(), ...extra };
      if (!commit({ proposals: next, items: current.items })) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, proposal: next[index] };
    }

    /* The proposal became a record. `result` names which store and which id, so a proposal
       points at the thing it became rather than only claiming it became something. */
    function markAccepted(proposalId, result = null) {
      const proposal = find(proposalId);
      const allowed = acceptability(proposal);
      if (!allowed.ok) return { ok: false, reason: allowed.reason, proposal };
      return decide(proposalId, PROPOSAL_STATUS.ACCEPTED, {
        result: result && typeof result === 'object' ? { ...result } : null
      });
    }

    /* No. Kept as a record of the answer rather than deleted, which is the entire mechanism
       by which the same message stops asking twice. */
    function reject(proposalId) {
      const proposal = find(proposalId);
      if (!proposal) return { ok: false, reason: 'not_found' };
      if (proposal.status === PROPOSAL_STATUS.REJECTED) return { ok: true, proposal, alreadyRejected: true };
      if (proposal.status === PROPOSAL_STATUS.ACCEPTED) return { ok: false, reason: 'already_accepted', proposal };
      return decide(proposalId, PROPOSAL_STATUS.REJECTED);
    }

    const reload = () => { state = null; return load().proposals.length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      all, find, forItem, pending, ledger, seen,
      receive, markAccepted, reject, reload
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION, MAX_BODY, MAX_SUBJECT, MAX_SUMMARY, SOURCE_TYPE,
    PROPOSAL_KIND, KIND_VALUES, CERTAINTY, CERTAINTY_VALUES, PROPOSAL_STATUS, STATUS_VALUES,
    PARTICIPANT_ROLE, ROLE_VALUES, DIRECTION, DIRECTION_VALUES,
    externalItemId, externalSourceRef, proposalDedupeKey, acceptability,
    normalizeExternalItem, normalizeProposal, createExternalContextStore
  });
});
