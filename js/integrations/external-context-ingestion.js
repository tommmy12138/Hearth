/* The pipeline, and the gate at the end of it.

   An outside message becomes part of the user's life in five steps and no fewer:

       a provider          hands over raw messages
       normalization       reduces one to the external item in js/domain/external-context.js
       interpretation      reads it deterministically into drafts
       the proposal store  holds them, deduplicates them, and remembers the answers
       acceptance          writes one into the canonical store it named

   This file owns the first, fourth and fifth of those, and the two rules that make the last
   one safe.

   **Nothing here creates a store, a record type, or a retrieval path.** An accepted plan is
   an Occurrence. An accepted obligation is a Commitment in Tending. An accepted fact is a
   life-context note on that person's page. An accepted lived event is a Journal entry on that
   day. Every one of them is then found by the reads that already existed —
   `get_scheduled_occurrences`, `get_open_commitments`, `get_person_context`, `get_day` — and
   there is deliberately no way to ask Hearth to search an email archive. The model retrieves
   life context; it does not go through somebody's mail.

   **Provenance says where it came from, and the surfaces say so too.** Every record written
   here carries `sourceType: 'external'` and a `sourceId` naming the exact message, so a fact
   Hearth read in an email is never read back as something the user said. That distinction is
   the price of admission for letting an outside source write at all.

   Person resolution here is deliberately stricter than the conversational resolver in
   js/agent/entity-resolver.js, and the difference is the evidence available. When the user
   says "Alex" they are pointing at somebody they know; a unique first-name match is a fair
   reading of what they meant. When an unknown address signs itself "Alex", nobody has pointed
   at anybody. So an address match counts, an exact full-name match counts when it is unique,
   and nothing else does — a first name in a signature will not attach a stranger's message to
   somebody the user loves. Nobody is ever created, and nothing is merged. */
(function installExternalContextIngestion(root, factory) {
  const api = factory(root);
  if (root) {
    root.HearthExternalContextIngestion = api;
    /* Built on first use rather than at load, because the stores it binds are installed by a
       dozen different files and the last of them is not ready when this one parses. Memoized,
       because two runtimes over one proposal store would each hold a copy of it. */
    if (typeof root.hearthExternalContext !== 'function') {
      let runtime = null;
      root.hearthExternalContext = () => {
        if (runtime) return runtime;
        runtime = api.wireExternalContext(root);
        if (runtime) root.HearthExternalContext = runtime;
        return runtime;
      };
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function externalContextIngestionFactory(root) {
  'use strict';

  const scope = () => root || globalThis;

  const domain = () => scope().HearthExternalContextStore
    || (typeof require === 'function' ? require('../domain/external-context.js') : null);
  const interpreter = () => scope().HearthExternalContextInterpreter
    || (typeof require === 'function' ? require('./external-context-interpreter.js') : null);

  const COMMITMENTS_KEY = 'fireside_commitments';

  const normalizeName = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const emailKey = value => String(value ?? '').trim().toLocaleLowerCase();

  /* Every address Hearth holds for one person, from both the field a person typed and the
     list a contact import left behind. Kept identical to the lookup
     js/domain/person-lifecycle.js does, so an address that finds somebody there finds the
     same somebody here. */
  const personEmailKeys = person => [
    person?.email,
    ...((Array.isArray(person?.contactEmails) ? person.contactEmails : []).map(entry => entry?.address))
  ].filter(Boolean).map(emailKey).filter(Boolean);

  /* Who an outside message is from, or nobody.

     Two rungs, strongest first, and a tie at either one is ambiguity rather than a coin
     toss — the same doctrine every resolver in Hearth follows, for the same reason: a
     message filed under the wrong person is worse than one filed under nobody, because the
     user will not know it is there to correct. */
  function createSenderResolver({ getPeople }) {
    const roster = () => (getPeople() || []).filter(person => person && !person.archived);

    return function resolveSender({ address = null, name = null } = {}) {
      const key = emailKey(address);
      if (key) {
        const matched = roster().filter(person => personEmailKeys(person).includes(key));
        if (matched.length === 1) {
          return { personId: String(matched[0].id), name: String(matched[0].name || 'Someone'), via: 'email' };
        }
        if (matched.length > 1) return null;
      }
      const term = normalizeName(name);
      /* A full name, matched whole, matching exactly one person. A first name is not enough
         here — see the header on why the bar is higher than in conversation. */
      if (term && term.includes(' ')) {
        const named = roster().filter(person => normalizeName(person.name) === term);
        if (named.length === 1) {
          return { personId: String(named[0].id), name: String(named[0].name || 'Someone'), via: 'exact_name' };
        }
      }
      return null;
    };
  }

  function createExternalContextIngestion({
    store,
    providers = [],
    getPeople = () => [],
    lifeContext = null,
    commitments = null,
    occurrences = null,
    journalEntries = null,
    resolveSender = null,
    now = Date.now,
    onChanged = null
  } = {}) {
    if (!store || typeof store.receive !== 'function') {
      throw new Error('createExternalContextIngestion requires an external context store');
    }
    const external = domain();
    if (!external) throw new Error('createExternalContextIngestion requires the external context domain');

    const registered = new Map();
    function register(provider) {
      if (!provider || !provider.id) throw new Error('an external context provider needs an id');
      registered.set(String(provider.id), provider);
      return provider;
    }
    (Array.isArray(providers) ? providers : []).forEach(register);

    const sender = resolveSender || createSenderResolver({ getPeople });
    const person = personId => (getPeople() || []).find(one => one && String(one.id) === String(personId)) || null;
    const announce = reason => { if (typeof onChanged === 'function') { try { onChanged(reason); } catch (e) {} } };

    const readable = () => [...registered.values()].filter(provider => {
      try { return provider.canRead() === true; } catch (e) { return false; }
    });

    /* One item, all the way to held proposals. Deterministic, and safe to call twice — the
       store's own dedupe decides what is new, so a caller does not have to remember what it
       has already ingested. */
    function ingestItem(item) {
      if (!item || !item.id) return { ok: false, reason: 'invalid_item' };
      const read = interpreter();
      if (!read) return { ok: false, reason: 'interpreter_unavailable' };
      const reading = read.interpret({ item, resolvePerson: sender, now });
      if (!reading.ok) return { ok: false, reason: reading.reason };
      const received = store.receive(item, reading.proposals);
      if (!received.ok) return { ok: false, reason: received.reason };
      if (received.created.length || received.superseded.length) announce('external:proposals');
      return {
        ok: true,
        itemId: item.id,
        senderResolved: reading.senderResolved,
        created: received.created,
        existing: received.existing,
        superseded: received.superseded,
        changed: received.changed,
        firstTime: received.firstTime
      };
    }

    /* Read one provider, or every readable one, and interpret what comes back.

       `unavailable` is a real and separate answer from `empty`, the same distinction the
       identity registry draws: a source nobody has connected must not be reported as a source
       holding nothing, or a surface above would tell somebody to go and grant access they
       have already granted. */
    function ingest({ provider = null, since = null, limit = 50 } = {}) {
      const sources = provider
        ? [registered.get(String(provider))].filter(Boolean)
        : [...registered.values()];
      if (!sources.length) return { ok: true, status: 'unavailable', reason: 'no_provider', items: 0, created: [], results: [] };
      const usable = sources.filter(one => { try { return one.canRead() === true; } catch (e) { return false; } });
      if (!usable.length) return { ok: true, status: 'unavailable', reason: 'not_readable', items: 0, created: [], results: [] };

      const results = [];
      const created = [];
      let items = 0;
      let failed = null;
      for (const source of usable) {
        let batch = [];
        try { batch = source.items({ since, limit }) || []; } catch (e) { batch = []; }
        for (const item of batch) {
          items += 1;
          const result = ingestItem(item);
          results.push(result);
          if (!result.ok) { failed = failed || result.reason; continue; }
          created.push(...result.created);
        }
      }
      return {
        ok: !failed,
        reason: failed,
        status: items ? 'read' : 'empty',
        items, created, results,
        providers: usable.map(one => String(one.id))
      };
    }

    /* The reference every canonical record written from one proposal carries back to the
       message that produced it. Stable across ingestions, and specific enough that two
       proposals out of one message never collide. */
    const sourceRef = proposal => external.externalSourceRef(proposal.itemId, proposal.dedupeKey);
    const mutationIdFor = proposal => `external:${proposal.id}`;
    const provenanceFor = proposal => ({
      sourceType: external.SOURCE_TYPE,
      sourceId: sourceRef(proposal),
      mutationId: mutationIdFor(proposal),
      createdAt: now()
    });

    /* Each of the four writes. Every one of them goes through the canonical store's own
       create path, with that store's own idempotency, so a proposal accepted twice — after a
       restore, on a second device — finds what the first acceptance wrote. */
    function writePlan(proposal) {
      if (!occurrences || typeof occurrences.create !== 'function') return { ok: false, reason: 'occurrences_unavailable' };
      const ref = sourceRef(proposal);
      const already = typeof occurrences.bySourceId === 'function' ? occurrences.bySourceId(ref)[0] : null;
      if (already) return { ok: true, duplicate: true, store: 'occurrences', recordId: String(already.id) };
      const created = occurrences.create({
        title: proposal.mutation.title,
        startDate: proposal.mutation.startDate,
        participantIds: Array.isArray(proposal.mutation.participantIds) ? proposal.mutation.participantIds : [],
        /* Draft, like every plan Hearth proposes rather than the user confirms. A draft
           reaches no calendar; committing one stays the user's own act in Tending. */
        lifecycleStatus: 'draft',
        provenance: provenanceFor(proposal)
      });
      if (!created.ok) return { ok: false, reason: created.reason };
      return { ok: true, duplicate: false, store: 'occurrences', recordId: String(created.occurrence.id) };
    }

    function writeCommitment(proposal) {
      if (!commitments || typeof commitments.create !== 'function') return { ok: false, reason: 'commitments_unavailable' };
      const who = person(proposal.personId);
      const created = commitments.create({
        personId: proposal.personId,
        personName: who ? String(who.name || 'Someone') : proposal.personName,
        text: proposal.mutation.text,
        kind: proposal.mutation.kind,
        owedToPersonId: proposal.mutation.owedToPersonId,
        dueAt: proposal.mutation.dueAt,
        completionEffect: proposal.mutation.completionEffect,
        provenance: provenanceFor(proposal),
        idempotencyKey: sourceRef(proposal)
      });
      if (!created.ok) return { ok: false, reason: created.reason };
      return { ok: true, duplicate: created.duplicate === true, store: 'commitments', recordId: String(created.commitment.id) };
    }

    function writePersonContext(proposal) {
      if (!lifeContext || typeof lifeContext.record !== 'function') return { ok: false, reason: 'life_context_unavailable' };
      const recorded = lifeContext.record({
        kind: proposal.mutation.kind,
        personIds: Array.isArray(proposal.mutation.personIds) && proposal.mutation.personIds.length
          ? proposal.mutation.personIds
          : [proposal.personId],
        text: proposal.mutation.text,
        occurredOn: proposal.mutation.occurredOn,
        provenance: provenanceFor(proposal),
        idempotencyKey: sourceRef(proposal)
      });
      if (!recorded.ok) return { ok: false, reason: recorded.reason };
      return { ok: true, duplicate: recorded.duplicate === true, store: 'life_context', recordId: String(recorded.note.id) };
    }

    function writeJournalEntry(proposal) {
      if (!journalEntries || typeof journalEntries.record !== 'function') return { ok: false, reason: 'journal_unavailable' };
      const recorded = journalEntries.record({
        day: proposal.mutation.day,
        text: proposal.mutation.text,
        /* `composed` is the truthful value and the Journal already has it: Hearth assembled
           these words rather than the user writing or saying them, and Tales labels it
           "Hearth put this together". Nothing here is ever read back in the user's voice. */
        provenance: {
          source: 'composed',
          sourceId: sourceRef(proposal),
          mutationId: mutationIdFor(proposal),
          createdAt: now()
        },
        idempotencyKey: sourceRef(proposal)
      });
      if (!recorded.ok) return { ok: false, reason: recorded.reason };
      return { ok: true, duplicate: recorded.duplicate === true, store: 'journal', recordId: String(recorded.entry.id) };
    }

    const WRITERS = {
      [external.PROPOSAL_KIND.PLAN]: writePlan,
      [external.PROPOSAL_KIND.COMMITMENT]: writeCommitment,
      [external.PROPOSAL_KIND.PERSON_CONTEXT]: writePersonContext,
      [external.PROPOSAL_KIND.JOURNAL]: writeJournalEntry
    };

    /* Yes. The one place an outside message becomes part of the user's life.

       The canonical write happens before the proposal is marked, deliberately. If the write
       fails, nothing was accepted and the proposal is still pending, which is true. If the
       write succeeds and marking fails, the record exists and the receipt says so rather than
       reporting a clean success — and a second attempt finds that record through the
       store's own idempotency instead of writing a second one. */
    function accept(proposalId) {
      const proposal = store.find(proposalId);
      const allowed = external.acceptability(proposal);
      if (!allowed.ok) return { ok: false, reason: allowed.reason, proposal };

      /* The person is re-checked at acceptance rather than trusted from ingestion time. A
         proposal can sit for weeks, and somebody removed from Hearth in the meantime must not
         have a promise filed under the integer id that used to be theirs. */
      if (proposal.kind !== external.PROPOSAL_KIND.JOURNAL && !person(proposal.personId)) {
        return { ok: false, reason: 'unresolved_person', proposal };
      }

      const write = WRITERS[proposal.kind];
      if (!write) return { ok: false, reason: 'unsupported_kind', proposal };
      const written = write(proposal);
      if (!written.ok) return { ok: false, reason: written.reason, proposal };

      const marked = store.markAccepted(proposal.id, { store: written.store, recordId: written.recordId });
      if (!marked.ok) {
        return {
          ok: false, reason: 'proposal_state_failed', proposal,
          wrote: { store: written.store, recordId: written.recordId }
        };
      }
      announce(`external:accepted:${written.store}`);
      return {
        ok: true, proposal: marked.proposal,
        store: written.store, recordId: written.recordId, duplicate: written.duplicate === true
      };
    }

    /* No. The proposal keeps its answer, which is how the same message stops asking twice. */
    function reject(proposalId) {
      const result = store.reject(proposalId);
      if (result.ok) announce('external:rejected');
      return result;
    }

    const describe = () => ({
      providers: [...registered.values()].map(provider => {
        try { return provider.describe(); } catch (e) { return { provider: String(provider.id), availability: 'unavailable' }; }
      }),
      readable: readable().length,
      pending: store.pending({ limit: 100 }).length,
      ingested: store.ledger().length
    });

    return Object.freeze({
      register,
      providers: () => [...registered.values()],
      resolveSender: sender,
      ingest, ingestItem,
      pending: options => store.pending(options),
      all: () => store.all(),
      find: id => store.find(id),
      forItem: itemId => store.forItem(itemId),
      accept, reject, describe,
      store
    });
  }

  /* The default wiring, for the app.

     Every port is a store that already exists somewhere else in Hearth. Nothing here creates
     a second copy of anything: life context, the Journal and the occurrence store are the
     single instances their own modules installed, and the commitment store is built over the
     live `COMMITMENTS` array the way every other caller builds one — that store caches
     nothing and reads `list()` on every call, so a second handle over one array is safe and
     is already how the person sheet reads intentions.

     No provider is registered here. Nothing is connected to anybody's mail until somebody
     connects it, and a fixture provider installed by default would be a source with no
     account behind it reporting itself as available. */
  function wireExternalContext(global) {
    const context = global || scope();
    const external = context.HearthExternalContextStore;
    const store = context.HearthExternalProposals;
    if (!external || !store) return null;

    const commitmentStore = context.HearthCommitments?.createCommitmentStore?.({
      list: () => (Array.isArray(context.COMMITMENTS) ? context.COMMITMENTS : []),
      persist: list => {
        const payload = JSON.stringify(list);
        if (typeof context.hearthSafeSet === 'function') {
          if (context.hearthSafeSet(COMMITMENTS_KEY, payload) === false) return false;
        } else {
          try { context.localStorage.setItem(COMMITMENTS_KEY, payload); } catch (e) { return false; }
        }
        try { return context.localStorage.getItem(COMMITMENTS_KEY) === payload; } catch (e) { return false; }
      }
    }) || null;

    return createExternalContextIngestion({
      store,
      getPeople: () => (Array.isArray(context.PEOPLE) ? context.PEOPLE : []),
      lifeContext: context.HearthLifeContext || null,
      journalEntries: context.HearthJournal || null,
      commitments: commitmentStore,
      /* Read through a function: the occurrence store is installed by the calendar surface,
         which may not have run when this runtime is first built. */
      occurrences: {
        create: input => context.HearthCalendarStack?.occurrences?.create?.(input) || { ok: false, reason: 'occurrences_unavailable' },
        bySourceId: id => context.HearthCalendarStack?.occurrences?.bySourceId?.(id) || []
      },
      onChanged: () => {
        context.HearthStateSync?.refresh?.('people', 'hearth', 'gathering');
        if (typeof context.renderTalesLibrary === 'function') { try { context.renderTalesLibrary(); } catch (e) {} }
      }
    });
  }

  return Object.freeze({
    COMMITMENTS_KEY, personEmailKeys, createSenderResolver,
    createExternalContextIngestion, wireExternalContext
  });
});
