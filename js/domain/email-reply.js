/* A reply Hearth drafted, and the rules that stand between a draft and a sent email.

   Phase 08 let an outside message be read. Phase 09 let Hearth say that one of them
   deserves the user's attention. Neither could answer it, and answering it is the first
   thing Hearth does that leaves the device and lands in somebody else's life. So the whole
   of this file is one boundary, expressed twice:

       a draft is not a decision
       an approval belongs to one exact version of one exact draft

   **Drafting and sending are different operations, and neither implies the other.** A draft
   is inert. It can be read, edited, thrown away, and forgotten, and none of that reaches
   anybody. Sending is a separate call that fails unless a person has approved the exact
   words currently in the draft. That is enforced here, in `checkSendable`, rather than in a
   button — a rule that lives in a screen is a rule the next screen does not have.

   **Editing invalidates approval, by construction rather than by remembering to.** An
   approval records the version it answered and a fingerprint of the content it answered
   about. An edit bumps the version and changes the fingerprint, so a stored approval no
   longer matches anything and `checkSendable` says so. The rule does not depend on any
   caller remembering to withdraw anything.

   **Nothing here talks to a provider, a store, or a screen.** This file holds the record and
   the rules. `js/integrations/email-reply-runtime.js` resolves the target, assembles the
   context, calls the provider, and writes what happened. Keeping the rules on this side of
   that line is what makes them testable without a network and impossible to route around
   from a surface.

   **The drafts are deliberately not persisted.** A reply the user abandoned is not a fact
   about their life, and a half-written message surviving a reload is a message that can be
   sent by somebody who has forgotten writing it. Losing a draft to a reload costs a
   re-draft; keeping one costs the property that every send is answered for in the moment.
   What is durable is what actually happened: the interaction record written after a
   confirmed send, which is where "did this go" is answered from. `docs/architecture/
   surface-contract.md` records that this phase adds no store.

   The last section is the restraint. A reply Hearth composed must not assert something
   nobody told it — availability, a promise, attendance, a time that was never named. That is
   not a prompt instruction, because a prompt instruction is a request rather than a
   boundary. `unsupportedClaims` reads the composed text against the context it was composed
   from and names what is not backed by anything, and the runtime refuses such a body
   whatever composed it, including a language model added later. */
(function installEmailReply(root, factory) {
  const api = factory();
  if (root) root.HearthEmailReply = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function emailReplyFactory() {
  'use strict';

  const SCHEMA_VERSION = 1;

  /* Where a draft is in its life. Three, and the two terminal ones are terminal: a
     discarded draft never becomes sendable again and a sent one never sends twice. */
  const DRAFT_STATUS = Object.freeze({
    OPEN: 'open',
    DISCARDED: 'discarded',
    SENT: 'sent'
  });

  /* What the provider has said about this draft so far. `failed` is deliberately not
     terminal — a provider that was unreachable a minute ago is worth trying again, and the
     approval that was valid before the attempt is still valid after it, because the words
     did not change. */
  const SEND_STATE = Object.freeze({
    UNSENT: 'unsent',
    FAILED: 'failed',
    SENT: 'sent'
  });

  /* Who wrote the words that were sent, kept on the interaction record afterwards so the
     history can say honestly what happened. Both values state the same two facts — Hearth
     composed the first version, a person approved the final one — and differ only on
     whether the person rewrote it in between. There is no value for "Hearth sent this on
     its own", because there is no path that could write one. */
  const AUTHORSHIP = Object.freeze({
    DRAFTED_AND_APPROVED: 'composed_by_hearth_approved_by_user',
    EDITED_AND_APPROVED: 'composed_by_hearth_edited_and_approved_by_user'
  });

  /* What a record written by the send path stamps as its origin. One value, and it is only
     ever written after `checkSendable` passed and a provider returned a message id — so the
     type itself carries "a person approved this and it actually went". */
  const SOURCE_TYPE = 'email_reply';

  const MAX_BODY = 4000;
  const MAX_SUBJECT = 300;

  const text = (value, max) => String(value === null || value === undefined ? '' : value)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, max);
  const finite = (value, fallback = null) =>
    (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
      ? fallback : Number(value));

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value === null || value === undefined ? '' : value)) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  function defaultCreateId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return `draft-${cryptoObject.randomUUID()}`;
    return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  const firstNameOf = name => String(name || '').trim().split(/\s+/)[0] || '';

  /* What an approval is an approval *of*.

     Everything that would change where the message goes or what it says. Not the version
     number — two edits that end at the same words are the same message, and asking the user
     to approve the same sentence twice because they typed a letter and deleted it teaches
     them that the approval means nothing. */
  const draftFingerprint = draft => hash([
    text(draft?.body, MAX_BODY),
    String(draft?.recipient?.address || '').toLocaleLowerCase(),
    String(draft?.provider || ''),
    String(draft?.sourceId || ''),
    String(draft?.threadId || ''),
    text(draft?.subject, MAX_SUBJECT)
  ].join(' '));

  /* The identifier the provider is asked to deduplicate on.

     Bound to the draft and its version rather than to the attempt, which is what makes a
     retry a retry: the same approved words carry the same key however many times the
     network drops, and a provider that already sent this one says so instead of sending a
     second copy. Editing produces a new version and therefore a new key, which is correct —
     different words are a different message. */
  const idempotencyKeyFor = draft => `reply:${draft.id}:v${draft.version}`;

  function normalizeRecipient(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const address = text(raw.address, 200);
    if (!address || !address.includes('@')) return null;
    return { name: text(raw.name, 120) || null, address };
  }

  /* -- The draft ---------------------------------------------------------------------- */

  function normalizeDraft(raw, { createId = defaultCreateId, now = Date.now } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const provider = text(raw.provider, 40);
    const sourceId = text(raw.sourceId, 200);
    const threadId = raw.threadId == null ? null : text(raw.threadId, 200) || null;
    const recipient = normalizeRecipient(raw.recipient);
    /* A reply with no provider, no message to reply to, and no address is not a draft with
       fields missing - it is a message to nobody. Refused here rather than blocked later,
       so a dead draft never reaches a screen offering to send it. */
    if (!provider || !sourceId || !recipient) return null;
    const at = finite(raw.createdAt, now());
    const draft = {
      id: text(raw.id, 128) || createId(),
      schemaVersion: SCHEMA_VERSION,
      provider,
      sourceId,
      threadId,
      recipient,
      personId: raw.personId == null || raw.personId === '' ? null : String(raw.personId),
      personName: raw.personName == null ? null : text(raw.personName, 120) || null,
      subject: text(raw.subject, MAX_SUBJECT) || null,
      body: text(raw.body, MAX_BODY),
      version: Math.max(1, finite(raw.version, 1)),
      requiresUserInput: raw.requiresUserInput === true,
      status: DRAFT_STATUS.OPEN,
      approval: null,
      send: { state: SEND_STATE.UNSENT, attempts: 0, messageId: null, threadId: null, at: null, reason: null },
      /* Where the reply came from, so a successful send can settle the exact thing that
         asked for it and nothing else. */
      origin: {
        kind: raw.origin?.kind === 'direct' ? 'direct' : 'attention',
        attentionId: raw.origin?.attentionId == null ? null : text(raw.origin.attentionId, 200) || null,
        proposalId: raw.origin?.proposalId == null ? null : text(raw.origin.proposalId, 128) || null,
        instruction: raw.origin?.instruction == null ? null : text(raw.origin.instruction, 500) || null
      },
      edited: false,
      createdAt: at,
      updatedAt: at
    };
    draft.fingerprint = draftFingerprint(draft);
    return draft;
  }

  /* Why a draft may not be sent, in one place.

     Every refusal is named separately because the caller has different things to say about
     each: an unapproved draft asks for a tap, a stale approval asks for another look at
     words that changed, and an already-sent one is not a failure at all. Collapsing them
     into "cannot send" would make the surface guess. */
  function checkSendable(draft) {
    if (!draft) return { ok: false, reason: 'draft_not_found' };
    if (draft.status === DRAFT_STATUS.DISCARDED) return { ok: false, reason: 'draft_discarded', draft };
    if (draft.status === DRAFT_STATUS.SENT || draft.send.state === SEND_STATE.SENT) {
      return { ok: false, reason: 'already_sent', draft };
    }
    if (!draft.recipient || !draft.recipient.address) return { ok: false, reason: 'unresolved_recipient', draft };
    if (!draft.sourceId && !draft.threadId) return { ok: false, reason: 'unresolved_target', draft };
    if (!String(draft.body || '').trim()) return { ok: false, reason: 'empty_body', draft };
    if (!draft.approval) return { ok: false, reason: 'approval_required', draft };
    /* Both halves are checked. The version catches an edit; the fingerprint catches a draft
       rebuilt or restored around an approval that was about other words. */
    if (draft.approval.version !== draft.version) return { ok: false, reason: 'approval_stale', draft };
    if (draft.approval.fingerprint !== draftFingerprint(draft)) return { ok: false, reason: 'approval_stale', draft };
    return { ok: true, draft };
  }

  /* Held in memory, on purpose. See the header: a draft nobody is looking at is not
     something Hearth should be able to send later. */
  function createReplyDraftStore({ now = Date.now, createId = defaultCreateId, limit = 20 } = {}) {
    const held = new Map();

    const find = draftId => held.get(String(draftId)) || null;
    const all = () => [...held.values()].sort((a, b) => b.createdAt - a.createdAt);

    /* Oldest first, and never one that has been sent - those are the receipts a caller may
       still be reading. Bounded so a long session cannot accumulate drafts without end. */
    function prune() {
      if (held.size <= limit) return;
      const disposable = all().reverse().filter(draft => draft.status !== DRAFT_STATUS.SENT);
      while (held.size > limit && disposable.length) held.delete(disposable.shift().id);
    }

    function create(input) {
      const draft = normalizeDraft(input, { createId, now });
      if (!draft) return { ok: false, reason: 'invalid_draft' };
      held.set(draft.id, draft);
      prune();
      return { ok: true, draft };
    }

    /* The one mutation that changes what would be sent, and therefore the one that
       invalidates an approval. Unchanged text is not an edit: the version stays, and so does
       an approval the user already gave. */
    function edit(draftId, body) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      if (draft.status !== DRAFT_STATUS.OPEN) return { ok: false, reason: `not_editable:${draft.status}` };
      const next = text(body, MAX_BODY);
      if (next === draft.body) return { ok: true, draft, unchanged: true };
      draft.body = next;
      draft.version += 1;
      draft.edited = true;
      draft.requiresUserInput = false;
      draft.fingerprint = draftFingerprint(draft);
      /* The approval is kept, not deleted, and that is deliberate. It is a true record —
         the user did approve something — and leaving it in place is what lets
         `checkSendable` answer `approval_stale` rather than `approval_required`. The two
         are different sentences to a person: one asks for a first look, the other says the
         words changed after you looked. Nothing here has to remember to withdraw anything;
         the version and the fingerprint simply stop matching. */
      draft.updatedAt = now();
      return { ok: true, draft };
    }

    function discard(draftId) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      if (draft.status === DRAFT_STATUS.SENT) return { ok: false, reason: 'already_sent', draft };
      draft.status = DRAFT_STATUS.DISCARDED;
      draft.approval = null;
      draft.updatedAt = now();
      return { ok: true, draft };
    }

    /* A person saying yes to these exact words.

       `expectedFingerprint` is optional and is how a surface proves it was showing what the
       user was looking at: a screen holding a stale render cannot approve words that have
       since changed underneath it. */
    function approve(draftId, { expectedFingerprint = null } = {}) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      if (draft.status !== DRAFT_STATUS.OPEN) return { ok: false, reason: `not_approvable:${draft.status}` };
      if (!String(draft.body || '').trim()) return { ok: false, reason: 'empty_body', draft };
      const fingerprint = draftFingerprint(draft);
      if (expectedFingerprint && String(expectedFingerprint) !== fingerprint) {
        return { ok: false, reason: 'stale_view', draft };
      }
      draft.approval = { version: draft.version, fingerprint, at: now() };
      draft.updatedAt = now();
      return { ok: true, draft, approval: { ...draft.approval } };
    }

    /* Recorded so a surface can say "Hearth is sending" honestly, and so the count of
       attempts is visible when a provider has been failing. */
    function markAttempt(draftId) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      draft.send = { ...draft.send, attempts: draft.send.attempts + 1, reason: null };
      draft.updatedAt = now();
      return { ok: true, draft };
    }

    function markSent(draftId, { messageId, threadId = null, at = null } = {}) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      const id = text(messageId, 200);
      /* A send with no message id is not a confirmed send. Refusing it here is what keeps
         "the provider probably managed it" out of the record. */
      if (!id) return { ok: false, reason: 'missing_provider_result', draft };
      draft.send = {
        state: SEND_STATE.SENT,
        attempts: draft.send.attempts,
        messageId: id,
        threadId: threadId == null ? draft.threadId : text(threadId, 200) || draft.threadId,
        at: finite(at, now()),
        reason: null
      };
      draft.status = DRAFT_STATUS.SENT;
      draft.updatedAt = now();
      return { ok: true, draft };
    }

    /* Failure leaves the draft open and the approval standing, because nothing about what
       the user approved has changed. The screen stays actionable and the next attempt
       carries the same idempotency key. */
    function markFailed(draftId, reason) {
      const draft = find(draftId);
      if (!draft) return { ok: false, reason: 'draft_not_found' };
      draft.send = { ...draft.send, state: SEND_STATE.FAILED, reason: text(reason, 80) || 'unknown' };
      draft.updatedAt = now();
      return { ok: true, draft };
    }

    const authorshipOf = draft => (draft.edited ? AUTHORSHIP.EDITED_AND_APPROVED : AUTHORSHIP.DRAFTED_AND_APPROVED);

    return Object.freeze({
      version: SCHEMA_VERSION,
      create, find, all, edit, discard, approve,
      markAttempt, markSent, markFailed,
      sendable: draftId => checkSendable(find(draftId)),
      fingerprint: draftId => { const draft = find(draftId); return draft ? draftFingerprint(draft) : null; },
      idempotencyKey: draftId => { const draft = find(draftId); return draft ? idempotencyKeyFor(draft) : null; },
      authorship: draftId => { const draft = find(draftId); return draft ? authorshipOf(draft) : null; },
      clear: () => { held.clear(); return 0; },
      size: () => held.size
    });
  }

  /* -- Restraint -----------------------------------------------------------------------

     A reply is the first thing Hearth says in the user's name to somebody else. Getting the
     tone wrong is embarrassing; getting a fact wrong is a promise the user did not make.

     So a composed body is read back against the context it was composed from, and a sentence
     that asserts something the context does not support is refused. Three classes, because
     three are what an email actually tempts a composer into:

       availability   "Thursday at 6 works." - Hearth does not know the user's Thursday.
       promise        "I'll send them tonight." - nobody said they would.
       stated detail  a date, a time or a day that appears nowhere in the conversation.

     The supporting vocabulary differs by class, and the difference is the whole point.
     Availability and promises may be supported only by the user's own instruction or by a
     canonical record - never by the incoming message, or "are we still good for Thursday at
     6?" would license "Thursday at 6 works" out of its own words. A stated detail may also
     be supported by the incoming message, because echoing a time the other person named is
     repeating them rather than claiming anything. */

  const CLAIM_RULES = Object.freeze([
    Object.freeze({
      kind: 'availability',
      pattern: /\b(works for me|that works|works\b|sounds good|i'?m free|i am free|i can make|i can do|we'?re (still )?(on|good)|see you (then|there)|count me in|i'?ll be there|i will be there|yes,? that)/i
    }),
    Object.freeze({
      kind: 'promise',
      pattern: /\b(i'?ll |i will |i'?m going to |i am going to |i promise|consider it done|will do)/i
    })
  ]);

  /* Anything that names a moment. Deliberately generous - a false positive costs a
     restrained draft, and a false negative costs a time the user never agreed to. */
  const TIME_TOKEN = /\b(\d{1,2}(?::\d{2})?\s?(?:am|pm)|\d{1,2}:\d{2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tonight|tomorrow|this (?:morning|afternoon|evening|week|weekend)|next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|january|february|march|april|may|june|july|august|september|october|november|december)\b/gi;

  const STOPWORDS = new Set([
    'the', 'and', 'for', 'you', 'your', 'are', 'was', 'were', 'that', 'this', 'with', 'have',
    'has', 'had', 'not', 'but', 'can', 'will', 'would', 'about', 'from', 'its', 'our', 'their',
    'them', 'they', 'she', 'her', 'him', 'his', 'yes', 'all', 'any', 'still', 'good', 'let',
    'get', 'got', 'just', 'like', 'know', 'see', 'been', 'yeah', 'okay'
  ]);

  const contentWords = value => String(value || '')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .map(word => word.replace(/^'+|'+$/g, ''))
    .filter(word => word.length >= 3 && !STOPWORDS.has(word));

  const sentencesOf = body => String(body || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(part => part.trim())
    .filter(Boolean);

  /* Everything the context actually establishes, split by what it is allowed to support.

     `stated` is the user's own instruction plus their canonical records - things they said
     or Hearth already holds. `heard` adds the message being replied to. A claim is checked
     against `stated`; a mentioned time is checked against both. */
  function supportFrom(context = {}) {
    const records = []
      .concat((context.commitments || []).map(one => one && one.text))
      .concat((context.occurrences || []).map(one => one && one.title))
      .concat((context.interactions || []).map(one => one && one.title))
      .filter(Boolean)
      .join(' \n ');
    /* Only what the user asserted. An instruction that asks a question is not a statement of
       its own subject: "ask whether Thursday works" and "tell her Thursday works" are built
       from one vocabulary and mean opposite things, and a bag of words cannot tell them
       apart. So an interrogative clause supports nothing. */
    const stated = sentencesOf(`${context.instruction || ''} \n ${records}`)
      .filter(sentence => !/\?\s*$/.test(sentence) && !/\b(?:ask|asking|whether)\b/i.test(sentence))
      .join(' \n ');
    const heard = `${context.incoming?.subject || ''} \n ${context.incoming?.body || ''} \n ${(context.thread || []).map(one => one && one.body).filter(Boolean).join(' \n ')}`;
    return {
      statedWords: new Set(contentWords(stated)),
      statedText: stated,
      allWords: new Set(contentWords(`${stated} \n ${heard}`)),
      allText: `${stated} \n ${heard}`
    };
  }

  const mentionedTimes = value =>
    [...String(value || '').matchAll(TIME_TOKEN)].map(match => match[0].toLocaleLowerCase().replace(/\s+/g, ' '));

  /* What in this body is not backed by anything.

     Returns the sentences rather than a boolean, so a caller can say which line it refused
     and a test can name the exact failure. An empty array means every assertion in the body
     traces to something the user said or something Hearth holds. */
  function unsupportedClaims(body, context = {}) {
    const support = supportFrom(context);
    const out = [];

    for (const sentence of sentencesOf(body)) {
      for (const rule of CLAIM_RULES) {
        if (!rule.pattern.test(sentence)) continue;
        /* The user's instruction has to make the same kind of claim, not merely share
           words with it: "ask her whether Thursday works" and "tell her Thursday works" are
           opposite messages built from one vocabulary. */
        if (!rule.pattern.test(support.statedText)) {
          out.push({ kind: rule.kind, sentence, reason: 'not_stated_by_user' });
          break;
        }
        const missing = contentWords(sentence).filter(word => !support.statedWords.has(word));
        if (missing.length) {
          out.push({ kind: rule.kind, sentence, reason: 'unsupported_subject', missing });
        }
        break;
      }
    }

    /* A moment nobody named. Checked over the whole body rather than per sentence, because
       a composer that invents a time rarely does it inside a claim. */
    const allowed = new Set(mentionedTimes(support.allText));
    for (const moment of new Set(mentionedTimes(body))) {
      if (!allowed.has(moment)) out.push({ kind: 'stated_detail', sentence: moment, reason: 'never_mentioned' });
    }

    return out;
  }

  /* -- The restrained composer ---------------------------------------------------------

     The default, and the floor under whatever else is wired in. It writes the frame of a
     reply and refuses to write the substance unless the user already provided it, which is
     exactly what the phase asks for: draft noncommittal language, or leave the draft
     requiring the user's input.

     The one thing it will put in the body is the user's own instruction, reduced to the
     clause addressed to the other person. "Reply to Jenny and tell her Thursday works"
     becomes "Thursday works." - their words, not Hearth's reading of their week. When no
     such clause is there, the body carries a marked blank and the draft says out loud that
     it is waiting for them. */

  const PLACEHOLDER = '[Your reply goes here - Hearth has not answered this for you.]';

  /* The clause a person meant to send, pulled out of the sentence they said to Hearth.

     Two rungs and no guessing. An instruction that does not clearly contain a message for
     somebody else yields nothing, and yielding nothing is safe: the draft simply waits. */
  function instructionClause(instruction) {
    const said = String(instruction || '').trim();
    if (!said) return null;
    const withoutAddress = said
      .replace(/^\s*(?:please\s+)?(?:can you\s+|could you\s+)?(?:reply|respond|write back|answer|email|message)\b(?:\s+to\s+[^,]{1,40}?)?\s*(?:,|:|\band\b)?\s*/i, '')
      .trim();
    const spoken = /\b(?:tell|let)\s+\S+?\s+(?:know\s+)?(?:that\s+)?(.+)$/i.exec(withoutAddress)
      || /\b(?:say|write)\s+(?:that\s+)?(.+)$/i.exec(withoutAddress);
    const clause = (spoken ? spoken[1] : '').trim();
    if (!clause || clause.length < 2) return null;
    const cleaned = clause.replace(/^["']+|["']+$/g, '').trim();
    if (!cleaned) return null;
    const sentence = cleaned.charAt(0).toLocaleUpperCase() + cleaned.slice(1);
    return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
  }

  function composeRestrainedReply(context = {}) {
    const first = firstNameOf(context.person?.name || context.target?.recipient?.name);
    const signature = firstNameOf(context.user?.name);
    const clause = instructionClause(context.instruction);
    const lines = [first ? `Hi ${first},` : 'Hi,', '', clause || PLACEHOLDER];
    if (signature) lines.push('', signature);
    return {
      body: lines.join('\n'),
      requiresUserInput: !clause,
      composedBy: 'hearth',
      composer: 'restrained'
    };
  }

  return Object.freeze({
    SCHEMA_VERSION, DRAFT_STATUS, SEND_STATE, AUTHORSHIP, SOURCE_TYPE,
    MAX_BODY, MAX_SUBJECT, PLACEHOLDER, CLAIM_RULES, TIME_TOKEN,
    draftFingerprint, idempotencyKeyFor, normalizeDraft, checkSendable,
    createReplyDraftStore,
    supportFrom, unsupportedClaims, instructionClause, composeRestrainedReply
  });
});
