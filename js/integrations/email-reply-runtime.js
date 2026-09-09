/* Answering an email, end to end, without ever answering one on its own.

   Phase 08 gave Hearth a provider that can read. Phase 09 gave it a reason to raise one
   message above the rest. This file is what happens when the user says yes to that: it finds
   the exact conversation, gathers only what bears on it, hands that to whoever is composing,
   holds the result as an inert draft, and — after a person has approved those exact words —
   asks the provider to send it once.

   The order of that sentence is the architecture:

       resolve target -> assemble context -> compose draft -> review and edit
                      -> explicit approval -> provider send -> record what happened

   Six of the seven steps write nothing outward. The seventh is the only thing in Hearth that
   speaks to somebody else, and it is guarded twice: `js/domain/email-reply.js` refuses to
   consider a draft sendable without a live approval bound to its current words, and the
   agent tool that can reach it is `confirmation_required`, so a model cannot fire it without
   a person answering. Neither gate is a screen. Deleting every button in the app would not
   make an unapproved reply sendable.

   Three boundaries are worth naming, because each is a thing this file deliberately does not
   do.

   **It never guesses who it is talking to.** The recipient is the sender of a real message
   the provider still holds, and the person it is filed under is resolved by Phase 08's own
   strict rules — an address, or a unique full name, and nothing weaker. No address, or no
   person, and there is no draft. A reply sent to the wrong Jenny is not a bug the user can
   correct afterwards.

   **It never chooses between conversations.** If a direct request matches two threads, it
   says so and stops. The ambiguity is surfaced; it is not resolved by recency, by scoring, or
   by asking a model which one felt more likely.

   **It reads nothing back into the user's life.** A sent reply becomes exactly one record:
   an interaction, in the store interactions already live in, with the channel and provenance
   that make it honest. Nothing in the outgoing text is interpreted. If the user wrote "I'll
   send the photos tonight", that is a promise Hearth did not hear them make to it, and Phase
   10 does not turn it into a commitment. */
(function installEmailReplyRuntime(root, factory) {
  const api = factory(root);
  if (root) {
    root.HearthEmailReplyRuntime = api;
    /* Built on first use rather than at load, for the same reason the ingestion runtime is:
       the stores it binds are installed by a dozen files and the last of them is not ready
       when this one parses. Memoized, so one set of drafts exists rather than one per
       caller. */
    if (typeof root.hearthEmailReplies !== 'function') {
      let runtime = null;
      root.hearthEmailReplies = () => {
        if (runtime) return runtime;
        runtime = api.wireEmailReplies(root);
        if (runtime) root.HearthEmailReplies = runtime;
        return runtime;
      };
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function emailReplyRuntimeFactory(root) {
  'use strict';

  const scope = () => root || globalThis;

  const domain = () => scope().HearthEmailReply
    || (typeof require === 'function' ? require('../domain/email-reply.js') : null);
  const ingestion = () => scope().HearthExternalContextIngestion
    || (typeof require === 'function' ? require('./external-context-ingestion.js') : null);

  /* The channel an email interaction is recorded under. Named here rather than inlined so
     the surface labels and this writer cannot drift apart. */
  const CHANNEL = 'email';

  /* How much of a conversation is enough to answer it. Bounded on purpose: a reply is
     written from the last thing somebody said, not from a year of correspondence, and a
     drafting step handed the whole thread would be a drafting step handed the whole mailbox
     eventually. */
  const MAX_THREAD_MESSAGES = 3;
  const MAX_INCOMING_BODY = 1200;
  const MAX_RELATED = 5;
  const MAX_INTERACTIONS = 3;

  const text = (value, max) => String(value === null || value === undefined ? '' : value).trim().slice(0, max);
  const firstNameOf = name => String(name || '').trim().split(/\s+/)[0] || '';

  function safely(read, fallback) {
    try { const value = read(); return value === undefined || value === null ? fallback : value; }
    catch (e) { return fallback; }
  }

  function createEmailReplyRuntime({
    drafts,                       // the ephemeral draft store from js/domain/email-reply.js
    providers = [],               // email providers, the same objects Phase 08 registers
    proposals = null,             // the external-context runtime or store, for find()
    attention = null,             // the attention projection, for find() and dismiss()
    getPeople = () => [],
    resolveSender = null,         // Phase 08's strict resolver; built from getPeople if absent
    occurrences = null,           // the occurrence store: interactions in, plans out
    commitments = null,           // the commitment store, for what is owed this person
    getUserName = () => '',
    compose = null,               // the drafting seam; the restrained composer when absent
    now = Date.now,
    onChanged = null
  } = {}) {
    if (!drafts || typeof drafts.create !== 'function') {
      throw new Error('createEmailReplyRuntime requires a reply draft store');
    }
    const reply = domain();
    if (!reply) throw new Error('createEmailReplyRuntime requires the email reply domain');

    const registered = new Map();
    function registerProvider(provider) {
      if (!provider || !provider.id) throw new Error('an email reply provider needs an id');
      registered.set(String(provider.id), provider);
      return provider;
    }
    (Array.isArray(providers) ? providers : []).forEach(registerProvider);

    const senderResolver = resolveSender
      || ingestion()?.createSenderResolver({ getPeople })
      || (() => null);
    const personById = id => (safely(getPeople, []) || [])
      .find(one => one && String(one.id) === String(id) && !one.archived) || null;
    const announce = reason => { if (typeof onChanged === 'function') { try { onChanged(reason); } catch (e) {} } };

    const providerFor = id => registered.get(String(id)) || null;
    const sendable = provider => {
      if (!provider || typeof provider.sendReply !== 'function') return false;
      return safely(() => provider.canSend() === true, false) === true;
    };

    /* Which registered provider actually holds this message.

       Needed because a proposal names the *kind* of source it came from — `email` — while a
       provider is registered under its own id, and a device can have two mail accounts. So
       the answer is not looked up, it is found: ask each provider for the message and take
       the one that has it. A caller that named a registered provider is tried first, which
       is the ordinary case and costs one call.

       `itemId` is checked when it is known, because two accounts can both number a message
       `1` and only one of them is the message the proposal was made from. */
    function providerHolding({ provider = null, sourceId = null, itemId = null } = {}) {
      if (sourceId === null || sourceId === undefined || sourceId === '') return { provider: null, item: null };
      const matches = (candidate, item) => !!item && (!itemId || item.id === itemId);
      const named = providerFor(provider);
      if (named && typeof named.message === 'function') {
        const item = safely(() => named.message(sourceId), null);
        if (matches(named, item)) return { provider: named, item };
      }
      for (const candidate of registered.values()) {
        if (candidate === named || typeof candidate.message !== 'function') continue;
        const item = safely(() => candidate.message(sourceId), null);
        if (matches(candidate, item)) return { provider: candidate, item };
      }
      return { provider: null, item: null };
    }

    /* -- Target resolution -------------------------------------------------------------

       An exact provider, an exact message, an exact thread, an exact address and — because
       an interaction has to be filed under somebody — an exact person. Anything less is a
       named refusal rather than a draft with a hole in it. */

    function targetFromItem(item, { provider, extra = {} }) {
      if (!item) return { ok: false, reason: 'source_message_not_found' };
      const sender = item.sender;
      const address = text(sender?.address, 200);
      /* A message from an address Hearth cannot read is a message it cannot reply to. There
         is no fallback to a name, a display string, or a reply-to guessed from the thread. */
      if (!address) return { ok: false, reason: 'unresolved_recipient' };
      const who = senderResolver({ address, name: sender?.name || null });
      /* Ambiguity resolves to null in Phase 08's resolver, and null is a block here rather
         than a draft filed under nobody: the interaction a successful send writes has to
         belong to a person, and picking one would be picking wrong half the time. */
      if (!who || !personById(who.personId)) return { ok: false, reason: 'unresolved_person' };
      return {
        ok: true,
        target: {
          provider: String(provider.id),
          sourceId: item.sourceId,
          itemId: item.id,
          threadId: item.threadId,
          subject: item.subject,
          occurredAt: item.occurredAt,
          recipient: { name: sender?.name || who.name || null, address },
          personId: String(who.personId),
          personName: String(who.name || 'Someone'),
          resolvedVia: who.via,
          ...extra
        },
        item
      };
    }

    /* The conversation a Phase 09 attention row is about.

       An attention id is `source:sourceId` by construction, and only a proposal-backed one
       can carry a message: a commitment or a Journal invitation is not a conversation. */
    function targetFromAttention(attentionId) {
      const id = text(attentionId, 200);
      const [source, ...rest] = id.split(':');
      if (source !== 'proposal' || !rest.length) return { ok: false, reason: 'not_a_communication' };
      return targetFromProposal(rest.join(':'), { attentionId: id });
    }

    function targetFromProposal(proposalId, extra = {}) {
      if (!proposals || typeof proposals.find !== 'function') return { ok: false, reason: 'proposals_unavailable' };
      const proposal = safely(() => proposals.find(proposalId), null);
      if (!proposal) return { ok: false, reason: 'proposal_not_found' };
      const held = providerHolding({ provider: proposal.provider, sourceId: proposal.sourceId, itemId: proposal.itemId });
      if (!held.provider) return { ok: false, reason: 'provider_unavailable' };
      return targetFromItem(held.item, {
        provider: held.provider,
        extra: { proposalId: String(proposal.id), attentionId: extra.attentionId || null }
      });
    }

    /* Whether a row may offer Reply at all.

       Cheap, deterministic, and deliberately conservative: a provider that is registered,
       can send, still holds the message, and whose sender resolves to somebody Hearth knows.
       Everything else answers false and the row simply does not grow a button. */
    function replyable({ provider = null, sourceId = null, itemId = null } = {}) {
      const held = providerHolding({ provider, sourceId, itemId });
      if (!sendable(held.provider)) return false;
      const item = held.item;
      if (!item || !item.sender?.address) return false;
      const who = senderResolver({ address: item.sender.address, name: item.sender.name || null });
      return !!(who && personById(who.personId));
    }

    /* A conversation named by a person and, optionally, by words the user used.

       Grouped by thread rather than by message, because "reply to Jenny about dinner" is a
       question about a conversation. Two threads is ambiguity and stops here; two messages
       in one thread is simply a thread, and the newest of them is what a reply attaches to. */
    function findTargets({ personId = null, query = null, limit = 25 } = {}) {
      const wanted = personId === null || personId === undefined ? null : String(personId);
      const term = text(query, 200).toLocaleLowerCase();
      const found = [];
      for (const provider of registered.values()) {
        if (!sendable(provider)) continue;
        const held = safely(() => provider.items({ limit }), []) || [];
        for (const item of held) {
          if (item.direction === 'outgoing') continue;
          const address = item.sender?.address;
          if (!address) continue;
          const who = senderResolver({ address, name: item.sender?.name || null });
          if (!who || !personById(who.personId)) continue;
          if (wanted !== null && String(who.personId) !== wanted) continue;
          if (term && !`${item.subject || ''} ${item.body || ''}`.toLocaleLowerCase().includes(term)) continue;
          found.push({ provider, item, personId: String(who.personId), personName: who.name });
        }
      }
      const threads = new Map();
      for (const candidate of found) {
        const key = `${candidate.provider.id}:${candidate.item.threadId || candidate.item.sourceId}`;
        const existing = threads.get(key);
        if (!existing || candidate.item.occurredAt > existing.item.occurredAt) threads.set(key, candidate);
      }
      return [...threads.values()].sort((a, b) => b.item.occurredAt - a.item.occurredAt);
    }

    function resolveTarget({ attentionId = null, proposalId = null, provider = null, sourceId = null, personId = null, query = null } = {}) {
      if (attentionId) return targetFromAttention(attentionId);
      if (proposalId) return targetFromProposal(proposalId);
      if (provider && sourceId) {
        const held = providerHolding({ provider, sourceId });
        if (!held.provider) return { ok: false, reason: 'provider_unavailable' };
        return targetFromItem(held.item, { provider: held.provider });
      }
      if (personId || query) {
        const matches = findTargets({ personId, query });
        if (!matches.length) return { ok: false, reason: 'no_matching_message' };
        if (matches.length > 1) {
          return {
            ok: false,
            reason: 'ambiguous_target',
            /* Enough for a person to choose, and nothing more: who, when, and what it was
               called. Hearth surfaces the ambiguity; it does not settle it. */
            candidates: matches.slice(0, 5).map(match => ({
              provider: String(match.provider.id),
              sourceId: match.item.sourceId,
              threadId: match.item.threadId,
              subject: match.item.subject,
              occurredAt: match.item.occurredAt,
              personId: match.personId,
              personName: match.personName
            }))
          };
        }
        return targetFromItem(matches[0].item, { provider: matches[0].provider });
      }
      return { ok: false, reason: 'no_target_named' };
    }

    /* -- Context assembly --------------------------------------------------------------

       Deliberately separate from drafting, and deliberately small. Everything below is
       scoped to the one person this reply is going to and to the one conversation it belongs
       to; nothing about anybody else reaches the composer, whatever the composer turns out
       to be. */
    function assembleContext(target, { instruction = null, attentionId = null } = {}) {
      const provider = providerFor(target.provider);
      const item = safely(() => provider?.message(target.sourceId), null);
      const person = personById(target.personId);

      const thread = (safely(() => provider?.thread(target.threadId, { limit: MAX_THREAD_MESSAGES + 1 }), []) || [])
        .filter(one => one && one.sourceId !== target.sourceId)
        .slice(-MAX_THREAD_MESSAGES)
        .map(one => ({
          sourceId: one.sourceId,
          from: one.sender?.name || one.sender?.address || null,
          occurredAt: one.occurredAt,
          subject: one.subject,
          body: text(one.body, MAX_INCOMING_BODY)
        }));

      const owed = (commitments && typeof commitments.unresolved === 'function'
        ? safely(() => commitments.unresolved({ personId: target.personId, limit: MAX_RELATED }), [])
        : []) || [];

      const upcoming = (occurrences && typeof occurrences.scheduled === 'function'
        ? safely(() => occurrences.scheduled({ from: now(), to: now() + 30 * 86400000, limit: 20 }), [])
        : []) || [];

      const recent = (occurrences && typeof occurrences.interactions === 'function'
        ? safely(() => occurrences.interactions(target.personId, { limit: MAX_INTERACTIONS }), [])
        : []) || [];

      const raised = attentionId && attention && typeof attention.find === 'function'
        ? safely(() => attention.find(attentionId), null)
        : null;

      return {
        target,
        incoming: item
          ? {
              sourceId: item.sourceId,
              from: item.sender?.name || item.sender?.address || null,
              occurredAt: item.occurredAt,
              subject: item.subject,
              body: text(item.body, MAX_INCOMING_BODY)
            }
          : null,
        thread,
        person: person ? { id: String(person.id), name: String(person.name || 'Someone'), firstName: firstNameOf(person.name) } : null,
        /* Person-scoped, all three. Somebody else's promise has nothing to do with this
           reply and would be a stranger's business handed to a composer. */
        commitments: owed.map(one => ({ id: String(one.id), text: one.text, kind: one.kind, dueAt: one.dueAt })),
        occurrences: upcoming
          .filter(one => (one.participantIds || []).map(String).includes(String(target.personId)))
          .slice(0, MAX_RELATED)
          .map(one => ({ id: String(one.id), title: one.title, startDate: one.startDate, lifecycleStatus: one.lifecycleStatus })),
        interactions: recent.map(one => ({ id: String(one.id), title: one.title, occurredAt: one.occurredAt, channel: one.channel })),
        attention: raised ? { id: raised.id, headline: raised.headline, reason: raised.reason } : null,
        instruction: text(instruction, 500) || null,
        user: { name: text(safely(getUserName, ''), 120) || null }
      };
    }

    /* -- Drafting ----------------------------------------------------------------------

       Whatever composes, the result is read back against the context before it becomes a
       draft. A body asserting something the context does not support is not edited into
       shape — it is refused, and the restrained composer's version is used instead, with the
       refusal reported. That rule is here rather than inside a composer so it applies to
       every composer, including a language model wired in later. */
    function composeBody(context) {
      const restrained = reply.composeRestrainedReply(context);
      if (typeof compose !== 'function') return { ...restrained, restrainedFrom: null };
      const offered = safely(() => compose(context), null);
      const body = text(offered?.body, reply.MAX_BODY);
      if (!body) return { ...restrained, restrainedFrom: 'empty_composition' };
      const violations = reply.unsupportedClaims(body, context);
      if (violations.length) return { ...restrained, restrainedFrom: 'unsupported_claim', violations };
      return {
        body,
        requiresUserInput: offered?.requiresUserInput === true,
        composedBy: 'hearth',
        composer: text(offered?.composer, 40) || 'configured',
        restrainedFrom: null
      };
    }

    /* One draft, from whichever way the user asked for it. Writes nothing outward and
       authorizes nothing: this is the step that makes words exist. */
    function createDraft({
      attentionId = null, proposalId = null, provider = null, sourceId = null,
      personId = null, query = null, instruction = null
    } = {}) {
      const resolved = resolveTarget({ attentionId, proposalId, provider, sourceId, personId, query });
      if (!resolved.ok) return resolved;
      const target = resolved.target;
      const context = assembleContext(target, { instruction, attentionId: target.attentionId || attentionId });
      const composed = composeBody(context);

      const created = drafts.create({
        provider: target.provider,
        sourceId: target.sourceId,
        threadId: target.threadId,
        recipient: target.recipient,
        personId: target.personId,
        personName: target.personName,
        subject: target.subject ? (/^re:/i.test(target.subject) ? target.subject : `Re: ${target.subject}`) : null,
        body: composed.body,
        requiresUserInput: composed.requiresUserInput,
        origin: {
          kind: target.attentionId || attentionId ? 'attention' : 'direct',
          attentionId: target.attentionId || attentionId || null,
          proposalId: target.proposalId || proposalId || null,
          instruction
        }
      });
      if (!created.ok) return created;
      announce('email-reply:drafted');
      return {
        ok: true,
        draft: created.draft,
        context,
        composer: composed.composer,
        restrainedFrom: composed.restrainedFrom || null,
        violations: composed.violations || []
      };
    }

    /* -- The draft's life --------------------------------------------------------------
       Four passthroughs, so a surface has one runtime to talk to rather than two objects.
       Every rule they enforce lives in the domain. */
    const inspect = draftId => drafts.find(draftId);
    function edit(draftId, body) {
      const result = drafts.edit(draftId, body);
      if (result.ok) announce('email-reply:edited');
      return result;
    }
    function discard(draftId) {
      const result = drafts.discard(draftId);
      if (result.ok) announce('email-reply:discarded');
      return result;
    }
    function approve(draftId, options = {}) {
      const result = drafts.approve(draftId, options);
      if (result.ok) announce('email-reply:approved');
      return result;
    }

    /* -- Sending -----------------------------------------------------------------------

       The only outward act in Hearth, and the shortest function here on purpose: every
       decision it makes is a check somebody else already owns. */
    function send(draftId) {
      const allowed = drafts.sendable(draftId);
      if (!allowed.ok) {
        /* An already-sent draft is not a failure and must not read as one. It is the
           idempotent answer: nothing was sent again, and the first result still stands. */
        if (allowed.reason === 'already_sent' && allowed.draft) {
          return {
            ok: true, sent: false, duplicate: true, reason: 'already_sent',
            draft: allowed.draft, messageId: allowed.draft.send.messageId
          };
        }
        return { ok: false, reason: allowed.reason, draft: allowed.draft || null };
      }
      const draft = allowed.draft;
      const provider = providerFor(draft.provider);
      if (!sendable(provider)) {
        drafts.markFailed(draft.id, 'provider_unavailable');
        return { ok: false, reason: 'provider_unavailable', draft: drafts.find(draft.id) };
      }

      drafts.markAttempt(draft.id);
      const result = safely(() => provider.sendReply({
        sourceId: draft.sourceId,
        threadId: draft.threadId,
        to: draft.recipient.address,
        subject: draft.subject,
        body: draft.body,
        idempotencyKey: drafts.idempotencyKey(draft.id)
      }), null);

      /* Anything that is not an explicit success with a message id is a failure. A provider
         that returned nothing, threw, or answered without an id has not told Hearth the mail
         went, and recording a success here is the one mistake that cannot be corrected. */
      if (!result || result.ok !== true || !result.messageId) {
        const reason = text(result?.reason, 80) || 'provider_send_failed';
        drafts.markFailed(draft.id, reason);
        announce('email-reply:failed');
        return { ok: false, reason: 'provider_send_failed', detail: reason, draft: drafts.find(draft.id) };
      }

      const marked = drafts.markSent(draft.id, { messageId: result.messageId, threadId: result.threadId, at: result.at });
      if (!marked.ok) return { ok: false, reason: marked.reason, draft: drafts.find(draft.id) };
      const sentDraft = marked.draft;

      /* Only now. Both effects are consequences of a confirmed send and neither may run
         before one. */
      const interaction = recordInteraction(sentDraft, result);
      const resolved = resolveAttention(sentDraft);
      announce('email-reply:sent');

      return {
        ok: true,
        sent: true,
        duplicate: result.duplicate === true,
        messageId: result.messageId,
        threadId: result.threadId || sentDraft.threadId,
        draft: sentDraft,
        /* A receipt reports what happened rather than what was attempted. If the mail went
           and the record did not, both facts are here. */
        interactionId: interaction.ok ? interaction.occurrenceId : null,
        interactionRecorded: interaction.ok === true,
        ...(interaction.ok ? {} : { interactionReason: interaction.reason }),
        attentionResolved: resolved.ok === true ? resolved.attentionId : null
      };
    }

    /* Contact that actually happened, written where contact that happened already lives.

       No sent-mail store, no outbox, no second history. `sourceId` names the provider's own
       message id so the record points at the thing it is a record of, and `authorship` says
       who wrote the words — which, because this line is only reachable through
       `checkSendable`, also says a person approved them. */
    function recordInteraction(draft, result) {
      if (!occurrences || typeof occurrences.recordInteraction !== 'function') {
        return { ok: false, reason: 'occurrences_unavailable' };
      }
      const first = firstNameOf(draft.personName) || 'them';
      const written = safely(() => occurrences.recordInteraction({
        title: draft.subject ? `Replied about ${draft.subject.replace(/^re:\s*/i, '')}` : `Replied to ${first}`,
        participantIds: [draft.personId],
        occurredAt: draft.send.at || now(),
        channel: CHANNEL,
        provenance: {
          sourceType: reply.SOURCE_TYPE,
          sourceId: `${draft.provider}:${result.messageId}`,
          mutationId: `email-reply:${draft.id}:v${draft.version}`,
          authorship: drafts.authorship(draft.id),
          createdAt: now()
        }
      }), null);
      if (!written || written.ok !== true) return { ok: false, reason: written?.reason || 'interaction_failed' };
      return { ok: true, occurrenceId: String(written.occurrence.id) };
    }

    /* The row that asked has been answered.

       Dismissal is the mechanism because dismissal is exactly what this is: the user's
       answer to the question the row put to them, keyed to the version of the message it
       asked about. Nothing else is touched — the proposal underneath keeps whatever status
       it had, because replying to an email is not the same as agreeing to put a dinner in
       the calendar, and no other commitment, plan or opportunity is settled by this. */
    function resolveAttention(draft) {
      const attentionId = draft.origin?.attentionId;
      if (!attentionId || !attention || typeof attention.dismiss !== 'function') {
        return { ok: false, reason: 'nothing_to_resolve' };
      }
      const result = safely(() => attention.dismiss(attentionId), null);
      return result && result.ok ? { ok: true, attentionId } : { ok: false, reason: result?.reason || 'dismiss_failed' };
    }

    const describe = () => ({
      providers: [...registered.values()].map(provider => ({
        id: String(provider.id),
        canSend: sendable(provider),
        ...safely(() => provider.describe(), {})
      })),
      drafts: drafts.all().map(draft => ({
        id: draft.id, status: draft.status, version: draft.version,
        approved: !!draft.approval, send: draft.send.state, personId: draft.personId
      }))
    });

    return Object.freeze({
      registerProvider,
      providers: () => [...registered.values()],
      replyable, resolveTarget, findTargets, assembleContext,
      createDraft, inspect, edit, discard, approve, send,
      all: () => drafts.all(),
      fingerprint: draftId => drafts.fingerprint(draftId),
      describe,
      drafts
    });
  }

  /* The default wiring, for the app.

     Every port is something that already exists. No provider is registered here, for the
     same reason Phase 08 registers none: a shipped build is connected to nobody's mail until
     somebody connects it, and a build that could send through a provider nobody chose would
     be worse than one that could merely read through it.

     No composer is configured either. Without one the restrained composer writes the frame
     and leaves the substance to the user, which is the honest resting state for a capability
     whose failure mode is speaking for somebody. */
  function wireEmailReplies(global) {
    const context = global || scope();
    const reply = context.HearthEmailReply;
    if (!reply) return null;

    return createEmailReplyRuntime({
      drafts: reply.createReplyDraftStore(),
      getPeople: () => (Array.isArray(context.PEOPLE) ? context.PEOPLE : []),
      proposals: typeof context.hearthExternalContext === 'function' ? context.hearthExternalContext() : null,
      attention: typeof context.hearthAttention === 'function' ? context.hearthAttention() : null,
      /* Read through functions: the occurrence store is installed by the calendar surface
         and the attention projection by the Tending surface, neither of which has
         necessarily run when this runtime is first built. */
      occurrences: {
        recordInteraction: input => context.HearthCalendarStack?.occurrences?.recordInteraction?.(input)
          || { ok: false, reason: 'occurrences_unavailable' },
        interactions: (personId, options) => context.HearthCalendarStack?.occurrences?.interactions?.(personId, options) || [],
        scheduled: options => context.HearthCalendarStack?.occurrences?.scheduled?.(options) || []
      },
      /* The live `COMMITMENTS` array, read the way every other caller reads it. A store
         handle would cache nothing and buy nothing: this only ever reads. */
      commitments: {
        unresolved: ({ personId = null, limit = 5 } = {}) => (Array.isArray(context.COMMITMENTS) ? context.COMMITMENTS : [])
          .filter(one => one && (one.status === 'open' || one.status === 'waiting'))
          .filter(one => String(one.personId) === String(personId) || String(one.owedToPersonId) === String(personId))
          .slice(0, limit)
      },
      getUserName: () => context.HearthSelfModel?.getName?.() || '',
      onChanged: () => {
        if (typeof context.renderEmailReplySheet === 'function') { try { context.renderEmailReplySheet(); } catch (e) {} }
      }
    });
  }

  return Object.freeze({
    CHANNEL, MAX_THREAD_MESSAGES, MAX_INCOMING_BODY,
    createEmailReplyRuntime, wireEmailReplies
  });
});
