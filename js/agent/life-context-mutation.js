/* One thing the user said becoming one change to Hearth.

   "Claire got the internship! We went to Park City last night to celebrate" is a single
   moment, and it lands in three different places: a fact about Claire, a memory of the
   night, and the record that the two of them spent time together. The tempting shape is to
   let the model write each of those on its own. That shape is wrong, and it fails in a way
   that is quiet rather than loud — the fact saves, the memory does not, and Hearth is left
   holding half a moment with no idea that the other half is missing. The user finds out
   weeks later, if ever.

   So a mutation is one object, validated as one object, written as one transaction, and
   reported once. Either the moment is kept or it is not.

   The division of labour with the model is deliberate and it is the part worth reading.
   The model decides what a sentence *means* — which of it is durable, whether "we went to
   Park City" was a memory worth keeping, whether "I should check on her" was a commitment.
   That judgment is semantic and cannot be reduced to rules without becoming stupid. This
   file decides what may be *written* — whether the people are resolved, whether it already
   exists, whether it is specific enough to be worth keeping, whether a correction really
   contradicts something. That judgment is mechanical and must never be probabilistic,
   because it governs what ends up permanently attached to someone the user loves.

   Two rules the receipt enforces. Nothing is written about a person Hearth could not
   identify — a fact filed under the wrong Alex is worse than no fact. And the receipt says
   what happened, never what was attempted; if the write failed, the caller must not be
   able to tell the user it was remembered. */
(function installLifeContextMutation(root, factory) {
  const api = factory();
  if (root) root.HearthLifeContextMutation = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function lifeContextMutationFactory() {
  'use strict';

  const MAX_ITEMS_PER_MUTATION = 6;

  const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  const meaningful = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  /* Things people say that are complete sentences and mean nothing durable. This list is
     not the filler filter — the model's judgment is, and the real guard is that a note
     must be about someone Hearth can name. This only catches the case where a model
     proposes an acknowledgment as a fact, which is cheap to check and embarrassing to
     store. */
  const ACKNOWLEDGMENTS = new Set([
    'ok', 'okay', 'yeah', 'yes', 'no', 'sure', 'thanks', 'thank you', 'haha', 'lol',
    'nice', 'cool', 'right', 'got it', 'sounds good', 'never mind'
  ]);

  const MIN_MEANINGFUL_WORDS = 2;

  /* Mirrors of the two domain vocabularies, kept here so this file validates a proposal
     without needing the stores loaded. Each store re-checks its own value on write, so a
     drift between the two lists is caught rather than persisted. */
  const COMMITMENT_KINDS = new Set(['promise', 'intention', 'reminder', 'follow_up']);
  /* What doing the thing would amount to, which `kind` does not say. See
     js/domain/commitment.js — an unrecognised or absent value stays unknown and writes no
     interaction when the commitment is completed. */
  const COMPLETION_EFFECTS = new Set(['interaction', 'non_interaction']);
  const INTERACTION_CHANNELS = new Set(['in_person', 'phone', 'video', 'text', 'other']);
  /* The causal identity js/domain/commitment.js gives an occurrence that represents one
     commitment being completed, mirrored here for the same reason the two vocabularies
     above are: this file plans a mutation without needing the domain modules loaded. The
     two constructions are asserted to agree in tests/commitment-completion.mjs, so a drift
     fails loudly rather than quietly splitting one phone call into two records. */
  const commitmentSourceId = commitmentId => `commitment:${String(commitmentId)}`;

  /* A time the model offered, or nothing. `Date.parse` of nonsense is NaN and `Number('')`
     is 0, so both have to be rejected before anything is coerced — a due date that
     silently became the epoch would make a commitment permanently overdue, and Hearth
     would go on raising it forever. */
  function instant(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = typeof value === 'number' ? value : Date.parse(String(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  function defaultCreateId(prefix) {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `${prefix}-${cryptoObject.randomUUID()}`;
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function createLifeContextCoordinator({
    lifeContext,
    memories = null,
    intentions = null,
    commitments = null,
    occurrences = null,
    identity = null,
    /* The Journal store. Named for the entries because `journal` immediately below is the
       cross-key rollback snapshot and means something else entirely. */
    journalEntries = null,
    resolver,
    workingSet = null,
    journal = null,
    now = Date.now,
    createId = defaultCreateId,
    onTrace = null
  } = {}) {
    if (!lifeContext) throw new Error('createLifeContextCoordinator requires a life context store');
    if (!resolver || typeof resolver.resolve !== 'function') throw new Error('createLifeContextCoordinator requires an entity resolver');

    /* One port under two names. `intentions` is what this was called when a stated
       intention was all it could write; `commitments` is what the store became once a
       promise had a due date and someone it was owed to. Accepting both keeps existing
       wiring working without leaving two half-supported paths in the code. */
    const commitmentPort = commitments || intentions || null;
    const canWriteCommitments = !!(commitmentPort
      && (typeof commitmentPort.create === 'function' || typeof commitmentPort.add === 'function'));

    const trace = (stage, detail) => { if (typeof onTrace === 'function') { try { onTrace(stage, detail); } catch (e) {} } };

    /* A person reference may already be an id (the screen knew who was meant) or a spoken
       word (the model heard a name). Both end here, and both may end in a question. */
    function resolvePerson(reference, focusPersonIds) {
      if (reference && typeof reference === 'object') {
        if (reference.person_id != null) return resolver.resolve(String(reference.person_id), { focusPersonIds });
        return resolver.resolve(reference.person_ref, { focusPersonIds });
      }
      return resolver.resolve(reference, { focusPersonIds });
    }

    function resolveGroup(references, focusPersonIds) {
      const list = Array.isArray(references) ? references : [references];
      const resolved = [];
      const questions = [];
      for (const reference of list) {
        if (reference == null || String(reference).trim() === '') continue;
        const result = resolvePerson(reference, focusPersonIds);
        if (result.status === 'resolved') {
          resolved.push(result);
          workingSet?.rememberEntity?.(typeof reference === 'object' ? reference.person_ref : reference, {
            personId: result.personId, name: result.name
          });
        } else {
          questions.push(result);
        }
      }
      return { resolved, questions };
    }

    /* The commitment an interaction claims to be the doing of, checked rather than
       believed.

       The claim is only honoured when the commitment exists and belongs to one of the
       people this interaction is with. Everything else is dropped and the interaction is
       written as its own record: an unverifiable link would let one wrong id fold a call
       the user really made into a different one, and there is no correction path for
       something the user never learns is missing. A spare record of the same call is the
       error Hearth would rather make. */
    function completedCommitmentFor(reference, resolved) {
      if (reference === null || reference === undefined || reference === '') return null;
      if (!commitmentPort || typeof commitmentPort.find !== 'function') return null;
      const commitment = commitmentPort.find(String(reference));
      if (!commitment) return null;
      const participants = new Set(resolved.map(person => String(person.personId)));
      return participants.has(String(commitment.personId)) ? String(commitment.id) : null;
    }

    /* Reporting the call *was* reporting that the promise was kept.

       `completedCommitmentFor` has already checked the claim against the people this
       contact was with, so by here the link is one Hearth believes. Without this the two
       halves of the same sentence disagreed: the occurrence carried the commitment's causal
       identity — this call was the doing of that promise — while the commitment store still
       held it open, so Tending went on asking the user to do the thing they had just said
       they did. An item that stays actionable after it is done is the one kind of reminder
       Hearth must never produce.

       Nothing is written here. The occurrence the caller just recorded carries
       `commitment:<id>`, which is exactly what `findCompletionOccurrence` looks for, so a
       later completion from any surface reuses it rather than writing the call twice.
       `already_resolved` is silence rather than a failure: the loop was closed either way,
       and the moment's other records must not be rolled back over an argument about who
       closed it. */
    function settleCommitment(commitmentId, receipt) {
      if (!commitmentId) return;
      if (!commitmentPort || typeof commitmentPort.complete !== 'function') return;
      const result = commitmentPort.complete(commitmentId);
      if (result && result.ok) receipt.closed.push(String(commitmentId));
    }

    /* Deterministic admission control. Everything here is a mechanical property of the
       proposal, never an opinion about whether it was worth saying. */
    function admissible(text) {
      const value = clean(text);
      if (!value) return { ok: false, reason: 'empty' };
      if (ACKNOWLEDGMENTS.has(value.toLocaleLowerCase().replace(/[.!?]+$/, ''))) return { ok: false, reason: 'not_durable' };
      if (meaningful(value).length < MIN_MEANINGFUL_WORDS) return { ok: false, reason: 'too_vague' };
      return { ok: true, text: value };
    }

    const provenanceFor = (mutationId, sessionId, turnId) => ({
      sourceType: 'conversation',
      sessionId: sessionId == null ? null : String(sessionId),
      turnId: turnId == null ? null : String(turnId),
      mutationId: String(mutationId),
      createdAt: now()
    });

    /* Snapshot before touching anything, restore if any part fails. localStorage has no
       transaction across keys, so this is the safest available equivalent: capture, apply,
       and put everything back on the first failure. When no journal is wired the write
       still proceeds, but a partial failure is reported as exactly that rather than
       silently left in place. */
    function begin() {
      const token = journal && typeof journal.snapshot === 'function' ? journal.snapshot() : null;
      return {
        token,
        rollback() {
          if (!journal || typeof journal.restore !== 'function' || token === null) return false;
          try { return journal.restore(token) !== false; } catch (e) { return false; }
        }
      };
    }

    /* Apply one interpreted moment.

       `mutationId` is the idempotency boundary. The same turn delivered twice — a
       reconnect mid-sentence, a tool result replayed — carries the same id, and every
       record it writes derives its key from that id, so the second delivery finds what the
       first one wrote instead of writing it again. */
    function apply(proposal = {}) {
      const mutationId = clean(proposal.mutationId || createId('mut'), 128);
      const sessionId = proposal.sessionId == null ? null : clean(proposal.sessionId, 128);
      const turnId = proposal.turnId == null ? null : clean(proposal.turnId, 128);
      const focusPersonIds = Array.isArray(proposal.focusPersonIds) ? proposal.focusPersonIds : [];
      const provenance = provenanceFor(mutationId, sessionId, turnId);

      const notes = (Array.isArray(proposal.notes) ? proposal.notes : []).slice(0, MAX_ITEMS_PER_MUTATION);
      const memoryItems = (Array.isArray(proposal.memories) ? proposal.memories : []).slice(0, MAX_ITEMS_PER_MUTATION);
      const intentionItems = [
        ...(Array.isArray(proposal.intentions) ? proposal.intentions : []),
        ...(Array.isArray(proposal.commitments) ? proposal.commitments : [])
      ].slice(0, MAX_ITEMS_PER_MUTATION);
      const interactionItems = (Array.isArray(proposal.interactions) ? proposal.interactions : []).slice(0, MAX_ITEMS_PER_MUTATION);
      const aliasItems = (Array.isArray(proposal.aliases) ? proposal.aliases : []).slice(0, MAX_ITEMS_PER_MUTATION);

      const receipt = {
        ok: false,
        mutationId,
        written: { notes: [], memories: [], intentions: [], interactions: [], aliases: [] },
        duplicates: [],
        /* Commitments this moment settled by reporting the thing itself being done. Its own
           field rather than a member of `written`, because nothing here was created and the
           turn summary counts everything under `written` as a new record. */
        closed: [],
        rejected: [],
        questions: [],
        people: [],
        failure: null
      };

      if (!notes.length && !memoryItems.length && !intentionItems.length
        && !interactionItems.length && !aliasItems.length) {
        receipt.rejected.push({ what: 'mutation', reason: 'nothing_proposed' });
        trace('mutation:empty', { mutationId });
        return receipt;
      }

      /* Everything is resolved and admitted before anything is written, so a proposal that
         names an unknown person does not leave half of itself behind. */
      const plannedNotes = [];
      const plannedMemories = [];
      const plannedIntentions = [];
      const plannedInteractions = [];
      const plannedAliases = [];
      const touched = new Set();

      notes.forEach((item, index) => {
        const check = admissible(item?.text);
        if (!check.ok) { receipt.rejected.push({ what: 'note', index, reason: check.reason }); return; }
        const { resolved, questions } = resolveGroup([item?.person_ref ?? item?.person_id ?? null], focusPersonIds);
        if (questions.length || !resolved.length) {
          receipt.rejected.push({ what: 'note', index, reason: 'unresolved_person' });
          receipt.questions.push(...questions);
          return;
        }
        resolved.forEach(person => touched.add(person.personId));
        plannedNotes.push({
          kind: item?.kind || 'fact',
          personIds: resolved.map(person => person.personId),
          text: check.text,
          occurredOn: item?.occurred_on || null,
          /* Both optional and both nullable. A claim with no stated end does not expire,
             and a claim with no stated hedge was stated — the store defaults it, so a
             model that never sets either behaves exactly as it did before. */
          validUntil: item?.valid_until || null,
          confidence: item?.confidence || null,
          provenance,
          idempotencyKey: `${mutationId}:note:${index}`
        });
      });

      memoryItems.forEach((item, index) => {
        const check = admissible(item?.text);
        if (!check.ok) { receipt.rejected.push({ what: 'memory', index, reason: check.reason }); return; }
        const references = Array.isArray(item?.person_refs) ? item.person_refs : [];
        const { resolved, questions } = resolveGroup(references, focusPersonIds);
        if (questions.length) {
          receipt.rejected.push({ what: 'memory', index, reason: 'unresolved_person' });
          receipt.questions.push(...questions);
          return;
        }
        if (!resolved.length) { receipt.rejected.push({ what: 'memory', index, reason: 'unresolved_person' }); return; }
        resolved.forEach(person => touched.add(person.personId));
        plannedMemories.push({
          text: check.text,
          personIds: resolved.map(person => person.personId),
          occurredOn: item?.occurred_on || null,
          idempotencyKey: `${mutationId}:memory:${index}`
        });
      });

      intentionItems.forEach((item, index) => {
        const check = admissible(item?.text);
        if (!check.ok) { receipt.rejected.push({ what: 'intention', index, reason: check.reason }); return; }
        const { resolved, questions } = resolveGroup([item?.person_ref ?? item?.person_id ?? null], focusPersonIds);
        if (questions.length || !resolved.length) {
          receipt.rejected.push({ what: 'intention', index, reason: 'unresolved_person' });
          receipt.questions.push(...questions);
          return;
        }
        const dueAt = instant(item?.due_at);
        if (item?.due_at != null && dueAt === null) {
          receipt.rejected.push({ what: 'intention', index, reason: 'unreadable_time' });
          return;
        }
        /* Who it was promised to, when that is someone other than who it is about. "I
           promised Mom I'd check on Grandpa" is one commitment with two people in it, and
           collapsing them would have Hearth telling the user they owe Grandpa something
           they said to Mom. Unresolvable means the whole item is refused rather than
           quietly filed under the wrong half. */
        let owedToPersonId = null;
        if (item?.owed_to_ref != null) {
          const owed = resolveGroup([item.owed_to_ref], focusPersonIds);
          if (owed.questions.length || !owed.resolved.length) {
            receipt.rejected.push({ what: 'intention', index, reason: 'unresolved_person' });
            receipt.questions.push(...owed.questions);
            return;
          }
          owedToPersonId = owed.resolved[0].personId;
          touched.add(owedToPersonId);
        }
        resolved.forEach(person => touched.add(person.personId));
        const kind = COMMITMENT_KINDS.has(item?.kind) ? item.kind : 'intention';
        plannedIntentions.push({
          personId: resolved[0].personId,
          personName: resolved[0].name,
          text: check.text,
          kind,
          /* Whether doing this would mean contacting them. Decided here, once, while the
             sentence that created the commitment is still in view — so completing it later
             is a lookup rather than a second interpretation of "call him". Anything the
             model did not say stays unknown, and unknown writes nothing. */
          completionEffect: COMPLETION_EFFECTS.has(item?.completion_effect) ? item.completion_effect : 'unknown',
          // A promise names who it was made to even when that is the same person.
          owedToPersonId: owedToPersonId || (kind === 'promise' ? resolved[0].personId : null),
          dueAt,
          idempotencyKey: `${mutationId}:intention:${index}`
        });
      });

      /* Something that actually happened. No plan is required and none is invented: an
         interaction is its own record, and "I ran into Ryan after church" is exactly as
         real as a dinner that was arranged three weeks ahead. */
      interactionItems.forEach((item, index) => {
        const references = Array.isArray(item?.person_refs) ? item.person_refs : [item?.person_ref ?? null];
        const { resolved, questions } = resolveGroup(references, focusPersonIds);
        if (questions.length || !resolved.length) {
          receipt.rejected.push({ what: 'interaction', index, reason: 'unresolved_person' });
          receipt.questions.push(...questions);
          return;
        }
        const occurredAt = item?.occurred_at == null ? now() : instant(item.occurred_at);
        if (occurredAt === null) {
          receipt.rejected.push({ what: 'interaction', index, reason: 'unreadable_time' });
          return;
        }
        resolved.forEach(person => touched.add(person.personId));
        plannedInteractions.push({
          participantIds: resolved.map(person => person.personId),
          title: clean(item?.title, 200) || `Time with ${resolved[0].name.split(' ')[0]}`,
          // Unknown is a real answer and stays one. See INTERACTION_CHANNEL.
          channel: INTERACTION_CHANNELS.has(item?.channel) ? item.channel : null,
          occurredAt,
          intention: clean(item?.note, 500) || null,
          /* Which open commitment this contact *was*, when the model can say so. This is
             the only thing that lets Hearth tell "I called Dad" recorded here from the
             promise to call him closed a moment later — one call, one record — without
             falling back on the two being close together, which would also swallow the
             second call Dad made that afternoon about something else. */
          completesCommitmentId: completedCommitmentFor(item?.completes_commitment_id, resolved),
          idempotencyKey: `${mutationId}:interaction:${index}`
        });
      });

      /* A name the user calls someone. Never a new person: the reference has to resolve to
         somebody Hearth already holds, which is the same doctrine every other write here
         follows and the reason an alias cannot become a back door around it. */
      aliasItems.forEach((item, index) => {
        const alias = clean(item?.alias, 60);
        if (!alias) { receipt.rejected.push({ what: 'alias', index, reason: 'empty' }); return; }
        const { resolved, questions } = resolveGroup([item?.person_ref ?? item?.person_id ?? null], focusPersonIds);
        if (questions.length || !resolved.length) {
          receipt.rejected.push({ what: 'alias', index, reason: 'unresolved_person' });
          receipt.questions.push(...questions);
          return;
        }
        resolved.forEach(person => touched.add(person.personId));
        plannedAliases.push({ personId: resolved[0].personId, alias });
      });

      if (!plannedNotes.length && !plannedMemories.length && !plannedIntentions.length
        && !plannedInteractions.length && !plannedAliases.length) {
        trace('mutation:rejected', { mutationId, rejected: receipt.rejected });
        return receipt;
      }

      const transaction = begin();
      const fail = (stage, reason) => {
        const restored = transaction.rollback();
        receipt.ok = false;
        receipt.failure = { stage, reason, restored };
        trace('mutation:failed', { mutationId, stage, reason, restored });
        return receipt;
      };

      for (const planned of plannedNotes) {
        const result = lifeContext.record(planned);
        if (!result.ok) return fail('note', result.reason);
        if (result.duplicate) receipt.duplicates.push({ what: 'note', id: result.note.id, reason: result.reason });
        else receipt.written.notes.push(result.note.id);
      }

      for (const planned of plannedMemories) {
        if (!memories || typeof memories.create !== 'function') {
          receipt.rejected.push({ what: 'memory', reason: 'memories_unavailable' });
          continue;
        }
        const at = planned.occurredOn ? new Date(`${planned.occurredOn}T12:00:00`).getTime() : now();
        const created = memories.create({
          text: planned.text,
          factualText: planned.text,
          reflectionText: '',
          personIds: planned.personIds,
          scope: planned.personIds.length > 1 ? 'group' : 'person',
          ts: Number.isFinite(at) ? at : now(),
          createdAt: now(),
          source: 'conversation',
          kind: 'memory',
          tone: 'neutral',
          detailed: false,
          sourceContext: { sourceType: 'conversation', sessionId, turnId, mutationId },
          idempotencyKey: planned.idempotencyKey
        });
        if (!created) return fail('memory', 'persistence_failed');
        if (receipt.written.memories.includes(String(created.id))) continue;
        receipt.written.memories.push(String(created.id));
      }

      for (const planned of plannedIntentions) {
        if (!canWriteCommitments) {
          receipt.rejected.push({ what: 'intention', reason: 'intentions_unavailable' });
          continue;
        }
        const record = {
          personId: planned.personId,
          personName: planned.personName,
          text: planned.text,
          kind: planned.kind,
          completionEffect: planned.completionEffect,
          owedToPersonId: planned.owedToPersonId,
          dueAt: planned.dueAt,
          idempotencyKey: planned.idempotencyKey,
          origin: 'realtime_agent',
          provenance,
          madeAt: now(),
          made: now()
        };
        /* The commitment store speaks `create`; the older intentions port speaks `add`.
           Both return the same three answers — written, duplicate, or a reason — so the
           handling below does not care which is wired. */
        const added = typeof commitmentPort.create === 'function'
          ? commitmentPort.create(record)
          : commitmentPort.add(record);
        if (!added || added.ok === false) return fail('intention', (added && added.reason) || 'persistence_failed');
        const commitmentId = String(added.id ?? added.commitment?.id ?? '');
        if (added.duplicate) receipt.duplicates.push({ what: 'intention', id: commitmentId });
        else receipt.written.intentions.push(commitmentId);
      }

      for (const planned of plannedInteractions) {
        if (!occurrences || typeof occurrences.recordInteraction !== 'function') {
          receipt.rejected.push({ what: 'interaction', reason: 'interactions_unavailable' });
          continue;
        }
        const existing = typeof occurrences.byMutationId === 'function'
          ? occurrences.byMutationId(mutationId).find(o => o.title === planned.title && o.occurredAt === planned.occurredAt)
          : null;
        if (existing) { receipt.duplicates.push({ what: 'interaction', id: existing.id }); continue; }
        const { completesCommitmentId, ...fields } = planned;
        /* The same call, already on record — because completing that commitment wrote it
           first, in this turn or an earlier one. One action, one occurrence, whichever
           side of it Hearth heard about first. */
        const causal = completesCommitmentId && typeof occurrences.bySourceId === 'function'
          ? occurrences.bySourceId(commitmentSourceId(completesCommitmentId))[0] || null
          : null;
        if (causal) {
          receipt.duplicates.push({ what: 'interaction', id: causal.id });
          settleCommitment(completesCommitmentId, receipt);
          continue;
        }
        const recorded = occurrences.recordInteraction({
          ...fields,
          provenance: completesCommitmentId
            ? { ...provenance, sourceId: commitmentSourceId(completesCommitmentId) }
            : provenance
        });
        if (!recorded.ok) return fail('interaction', recorded.reason);
        receipt.written.interactions.push(String(recorded.occurrence.id));
        settleCommitment(completesCommitmentId, receipt);
      }

      for (const planned of plannedAliases) {
        if (!identity || typeof identity.addAlias !== 'function') {
          receipt.rejected.push({ what: 'alias', reason: 'aliases_unavailable' });
          continue;
        }
        const result = identity.addAlias(planned.personId, planned.alias, { provenance });
        /* An alias that would be ambiguous is refused without failing the moment. The fact
           and the memory around it are still worth keeping, and the question of which
           person the user meant is one to ask rather than to roll everything back over. */
        if (!result.ok) {
          receipt.rejected.push({ what: 'alias', reason: result.reason, candidates: result.candidates || null });
          continue;
        }
        if (result.duplicate) receipt.duplicates.push({ what: 'alias', id: `${planned.personId}:${planned.alias}` });
        else receipt.written.aliases.push({ personId: planned.personId, alias: result.alias });
      }

      receipt.people = [...touched];
      receipt.ok = true;
      const dropped = workingSet?.invalidatePeople?.(receipt.people) || [];
      trace('mutation:written', {
        mutationId,
        written: receipt.written,
        duplicates: receipt.duplicates,
        rejected: receipt.rejected,
        invalidated: dropped
      });
      return receipt;
    }

    /* A correction is not an append.

       Saying "Sarah got the Adobe job, not Claire" while leaving the Claire note active
       leaves Hearth holding both, and it will happily read the wrong one back. So the
       earlier claim is retired in the same transaction that records the new one, and the
       two are linked in both directions — the old note knows what replaced it, the new one
       knows what it replaced. Nothing is deleted; a correction should be explainable, and
       an erased mistake explains nothing. */
    function correct(proposal = {}) {
      const mutationId = clean(proposal.mutationId || createId('mut'), 128);
      const sessionId = proposal.sessionId == null ? null : clean(proposal.sessionId, 128);
      const turnId = proposal.turnId == null ? null : clean(proposal.turnId, 128);
      const focusPersonIds = Array.isArray(proposal.focusPersonIds) ? proposal.focusPersonIds : [];

      const receipt = {
        ok: false,
        mutationId,
        superseded: [],
        written: { notes: [] },
        questions: [],
        rejected: [],
        people: [],
        failure: null
      };

      /* What is being corrected: named outright, or found by looking. Searching is
         restricted to the person the user is talking about, so a correction can never
         reach across the whole store and retire something unrelated. */
      let targets = [];
      const explicitIds = Array.isArray(proposal.supersedes_note_ids) ? proposal.supersedes_note_ids : [];
      if (explicitIds.length) {
        targets = explicitIds.map(noteId => lifeContext.find(noteId)).filter(Boolean);
      } else if (proposal.supersedes_query) {
        const about = resolveGroup([proposal.supersedes_about ?? null], focusPersonIds);
        if (about.questions.length) {
          receipt.questions.push(...about.questions);
          receipt.rejected.push({ what: 'correction_target', reason: 'unresolved_person' });
          return receipt;
        }
        /* Found by description rather than named, which makes this a guess — so it is
           deliberately the narrowest guess available.

           Only the single best match, because word overlap ranks rather than identifies.
           "His job starts Wednesday, not Monday" matched both the job claim and "seemed
           nervous about the new job", and retiring the runner-up too would quietly eat the
           context around the thing being corrected — the user would have corrected one
           claim and lost two, without being told.

           Not filtered by kind, deliberately: "Kelly isn't moving after all" corrects a
           life event with a fact, and a correction that changes what sort of claim it is
           is still a correction.

           Naming ids explicitly still retires several. That is the caller being certain,
           which is a different situation from Hearth searching. */
        targets = lifeContext.search({
          personIds: about.resolved.map(person => person.personId),
          query: proposal.supersedes_query,
          limit: 1
        });
      }
      targets = targets.filter(note => note && note.status === 'active');

      if (!targets.length && !proposal.replacement) {
        receipt.rejected.push({ what: 'correction', reason: 'nothing_to_correct' });
        return receipt;
      }

      const transaction = begin();
      const fail = (stage, reason) => {
        const restored = transaction.rollback();
        receipt.ok = false;
        receipt.failure = { stage, reason, restored };
        trace('correction:failed', { mutationId, stage, reason, restored });
        return receipt;
      };

      /* The replacement is written first so the retired note can point at it. If the
         replacement cannot be admitted, nothing is retired — a correction that only
         deletes would leave the user with less than they started with. */
      let replacementId = null;
      if (proposal.replacement) {
        const check = admissible(proposal.replacement.text);
        if (!check.ok) return fail('replacement', check.reason);
        const { resolved, questions } = resolveGroup(
          [proposal.replacement.person_ref ?? proposal.replacement.person_id ?? null],
          focusPersonIds
        );
        if (questions.length || !resolved.length) {
          receipt.questions.push(...questions);
          return fail('replacement', 'unresolved_person');
        }
        /* The targets are named as being replaced, so none of them can be mistaken for a
           duplicate of the thing replacing it. Without this a correction that changes only a
           date — same sentence, new `occurred_on` — is refused as a repeat of the very claim
           it is correcting, and the fact is then superseded with nothing to take its place.
           A genuine duplicate elsewhere in the store still refuses the write. */
        const written = lifeContext.record({
          kind: proposal.replacement.kind || 'fact',
          personIds: resolved.map(person => person.personId),
          text: check.text,
          occurredOn: proposal.replacement.occurred_on || null,
          validUntil: proposal.replacement.valid_until || null,
          confidence: proposal.replacement.confidence || null,
          supersedes: targets.length ? targets[0].id : null,
          provenance: provenanceFor(mutationId, sessionId, turnId),
          idempotencyKey: `${mutationId}:correction`
        }, { replacing: targets.map(target => target.id) });
        if (!written.ok) return fail('replacement', written.reason);
        replacementId = written.note.id;
        if (!written.duplicate) receipt.written.notes.push(replacementId);
        resolved.forEach(person => receipt.people.push(person.personId));
      }

      for (const target of targets) {
        /* A note may never be its own successor, and there is one way to arrive here asking
           for exactly that: the same correction delivered twice. The second delivery finds the
           replacement written by the first — it is now the only active claim, so the search
           for what to correct lands on it — and the idempotency key hands that same note back
           as the replacement. Superseding it would retire the corrected fact against itself
           and leave the user with nothing, which is the failure the mutation id exists to
           prevent rather than to cause. Skipping is the whole no-op: the correction has
           already been applied, so there is nothing left to retire. */
        if (replacementId && target.id === replacementId) continue;
        const result = lifeContext.supersede(target.id, { replacementId });
        if (!result.ok) return fail('supersede', result.reason);
        receipt.superseded.push(target.id);
        target.personIds.forEach(personId => receipt.people.push(personId));
      }

      receipt.people = [...new Set(receipt.people)];
      receipt.ok = true;
      /* A correction can move a claim from one person to another, so the reach of the
         change is wider than the people named in it. Everything loaded is dropped. */
      const dropped = workingSet?.invalidateAll?.() || [];
      trace('correction:written', {
        mutationId,
        superseded: receipt.superseded,
        written: receipt.written,
        invalidated: dropped
      });
      return receipt;
    }

    /* Taking back a whole moment.

       "Forget everything I just told you" is a different act from "never mind about
       checking in", and the difference is the whole reason this exists. Cancelling one
       commitment resolves one record and leaves the conversation it came from intact.
       This withdraws the moment: every record stamped with the same `mutationId` goes,
       and any claim that moment retired comes back.

       It removes rather than supersedes, because the user is saying the thing was never
       true rather than that it stopped being true — and a superseded trail of something
       withdrawn would have Hearth quietly holding what it was asked to forget.

       Everything it cannot reach is reported rather than passed over. A store with no
       removal, a memory the user typed themselves: the caller is told exactly what
       survived, because a partial undo the user believes was total is the failure that
       would make "forget that" unusable. */
    function revertMoment(mutationId) {
      const key = clean(mutationId, 128);
      const receipt = {
        ok: false, mutationId: key,
        removed: { notes: [], memories: [], intentions: [], interactions: [], entries: [] },
        reinstated: [], unreachable: [], people: []
      };
      if (!key) { receipt.unreachable.push({ what: 'mutation', reason: 'missing_id' }); return receipt; }

      const transaction = begin();
      const touched = new Set();

      const notes = typeof lifeContext.byMutationId === 'function' ? lifeContext.byMutationId(key) : [];
      for (const note of notes) {
        /* Anything this note superseded becomes true again. The correction is being
           withdrawn, so the claim it replaced was never wrong. */
        for (const earlier of lifeContext.all()) {
          if (earlier.supersededBy !== note.id) continue;
          const back = lifeContext.reinstate(earlier.id);
          if (!back.ok) {
            transaction.rollback();
            receipt.unreachable.push({ what: 'note', id: earlier.id, reason: back.reason });
            return receipt;
          }
          receipt.reinstated.push(earlier.id);
        }
        const dropped = lifeContext.forget(note.id);
        if (!dropped.ok) {
          transaction.rollback();
          receipt.unreachable.push({ what: 'note', id: note.id, reason: dropped.reason });
          return receipt;
        }
        note.personIds.forEach(personId => touched.add(personId));
        receipt.removed.notes.push(note.id);
      }

      /* What the user said about a day in that moment. Removed rather than superseded, for
         the same reason a withdrawn note is: they are saying they never wrote it. Anything
         it replaced becomes what they wrote again, because the correction is being taken
         back along with everything else the moment did. */
      if (journalEntries && typeof journalEntries.byMutationId === 'function' && typeof journalEntries.forget === 'function') {
        for (const entry of journalEntries.byMutationId(key)) {
          for (const earlier of journalEntries.all()) {
            if (earlier.supersededBy !== entry.id) continue;
            const back = journalEntries.reinstate(earlier.id);
            if (!back.ok) {
              transaction.rollback();
              receipt.unreachable.push({ what: 'entry', id: earlier.id, reason: back.reason });
              return receipt;
            }
            receipt.reinstated.push(earlier.id);
          }
          const dropped = journalEntries.forget(entry.id);
          if (!dropped.ok) {
            transaction.rollback();
            receipt.unreachable.push({ what: 'entry', id: entry.id, reason: dropped.reason });
            return receipt;
          }
          receipt.removed.entries.push(entry.id);
        }
      } else if (journalEntries) {
        receipt.unreachable.push({ what: 'entry', reason: 'store_cannot_withdraw' });
      }

      if (memories && typeof memories.byMutationId === 'function' && typeof memories.forgetFromMutation === 'function') {
        for (const memory of memories.byMutationId(key)) {
          if (memories.forgetFromMutation(memory.id, key)) receipt.removed.memories.push(String(memory.id));
          else receipt.unreachable.push({ what: 'memory', id: String(memory.id), reason: 'refused' });
          (memory.personIds || []).forEach(personId => touched.add(String(personId)));
        }
      } else if (memories) {
        receipt.unreachable.push({ what: 'memory', reason: 'store_cannot_withdraw' });
      }

      if (commitmentPort && typeof commitmentPort.byMutationId === 'function' && typeof commitmentPort.forget === 'function') {
        for (const commitment of commitmentPort.byMutationId(key)) {
          const dropped = commitmentPort.forget(commitment.id);
          if (dropped.ok) receipt.removed.intentions.push(String(commitment.id));
          else receipt.unreachable.push({ what: 'intention', id: String(commitment.id), reason: dropped.reason });
          if (commitment.personId) touched.add(String(commitment.personId));
        }
      } else if (commitmentPort) {
        receipt.unreachable.push({ what: 'intention', reason: 'store_cannot_withdraw' });
      }

      if (occurrences && typeof occurrences.byMutationId === 'function') {
        for (const occurrence of occurrences.byMutationId(key)) {
          /* Only an interaction is withdrawn here. A plan is not a sentence the user can unsay —
             letting it go is `cancel_occurrence`, which asks about the calendar event first, and
             once they have said whether it happened it is their history rather than this turn's.
             A dated record is a plan however it was answered, so "it happened" and "it didn't"
             are treated alike here. */
          if (occurrence.occurredAt === null || occurrence.startDate !== null) {
            receipt.unreachable.push({ what: 'occurrence', id: occurrence.id, reason: 'not_an_interaction' });
            continue;
          }
          const dropped = occurrences.remove(occurrence.id);
          if (dropped.ok) receipt.removed.interactions.push(occurrence.id);
          else receipt.unreachable.push({ what: 'interaction', id: occurrence.id, reason: dropped.reason });
          occurrence.participantIds.forEach(personId => touched.add(personId));
        }
      }

      receipt.people = [...touched];
      receipt.ok = true;
      const dropped = workingSet?.invalidateAll?.() || [];
      trace('mutation:reverted', { mutationId: key, removed: receipt.removed, reinstated: receipt.reinstated, invalidated: dropped });
      return receipt;
    }

    return Object.freeze({ apply, correct, revertMoment, admissible });
  }

  return Object.freeze({ createLifeContextCoordinator, MIN_MEANINGFUL_WORDS, ACKNOWLEDGMENTS });
});
