/* Email, as the first source of external context.

   Email is here because it is the most ordinary place a person's life arrives in writing
   that Hearth has never been able to read: the dinner somebody proposed, the appointment a
   clinic confirmed, the thing a friend asked for by Friday. It is the proof source for the
   adapter in `js/domain/external-context.js` and nothing more — everything below is either
   the shape of a message or the shape of a provider, and nothing in it is email-specific in
   a way a second source would have to argue with.

   Two objects live here.

   **The normalizer.** A raw message from anywhere — a fixture, an IMAP client, a Gmail API
   response — becomes the one normalized external item everything above reads. The fields it
   pulls out are the ones Hearth can honestly use: who sent it, who else was on it, when, the
   subject, the body, the thread. It refuses a message with no stable id and no date rather
   than inventing either, because both are what deduplication and every relative date in the
   text depend on.

   **The provider.** A small object answering four questions — who are you, may Hearth read,
   what have you got, and what is your state. That is the entire abstraction, deliberately:
   the identity registry proved that a list of objects answering a handful of methods is
   enough to add a source, and a plugin framework here would be a layer with one
   implementation.

   The provider shipped in this file is a fixture provider. It holds messages it was handed
   and returns them, which makes the whole pipeline testable and demonstrable without a
   network, an account, or anybody's real mail. That is not a placeholder for a real one — it
   is the development and test provider, and it stays.

   **Replying is three more methods, and they are the second half of the same object.** Phase
   10 needs a provider to be able to hand back one message it already holds, and to reply to
   the thread that message belongs to. So the contract grew by exactly what that costs:

       message(sourceId)   the normalized item for one id, or null
       canSend()           may Hearth send through this provider at all
       sendReply(reply)    reply to an existing thread, once

   `sendReply` takes an `idempotencyKey` and returns a stable `messageId`, and those two
   together are the whole of safe retry: the same key never produces a second message, and a
   result with no id is not a success. It reports failure as `{ ok: false, reason }` and never
   as a thrown string or a silent null, because "we think it probably went" is the one answer
   a send may not give.

   A provider that cannot send simply does not define `sendReply`, and `canSend()` answers
   false. Reading and sending are separate permissions.

   **The seam for a live provider.** A Gmail or IMAP provider is the same methods over a
   network: `canRead()` becomes "is there a valid token", `items()` becomes a fetch plus this
   file's `normalizeEmailMessage`, `message()` becomes a get by id, `sendReply()` becomes a
   send with `In-Reply-To` and `References` set from the message it was handed, and
   `describe()` reports the account state. Nothing above this file changes, because nothing
   above this file has heard of a mailbox. What a live provider additionally owns and this one
   does not need — OAuth, token refresh, incremental sync cursors, rate limits, send quotas,
   and the consent that must be asked before any of it — is deliberately absent rather than
   stubbed. `docs/architecture/life-model.md` §15 names a fake provider as the tempting move,
   and an empty OAuth shell would be exactly that. */
(function installEmailSource(root, factory) {
  const api = factory(root);
  if (root) root.HearthEmailSource = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function emailSourceFactory(root) {
  'use strict';

  /* Resolved when used rather than when loaded: `js/domain/external-context.js` and this
     file have no load order between them beyond the script tags, and reaching for the
     domain at parse time is how a file ends up depending on being second in a list. */
  const domain = () => (root || globalThis).HearthExternalContextStore
    || (typeof require === 'function' ? require('../domain/external-context.js') : null);

  const PROVIDER = 'email';

  /* What a provider says when it is asked whether it may read. The same four-value shape the
     contacts provider uses, for the same reason: "Hearth cannot look" and "Hearth looked and
     there was nothing" are different answers, and collapsing them tells a user to grant
     access they have already granted. */
  const AVAILABILITY = Object.freeze({
    UNAVAILABLE: 'unavailable',
    NOT_CONNECTED: 'notConnected',
    CONNECTED: 'connected',
    DENIED: 'denied'
  });

  const trim = value => String(value ?? '').trim();

  /* `Sarah Chen <sarah.chen@example.com>`, `"Chen, Sarah" <sarah@x.com>`, or a bare address.

     Quotes are stripped and a display name that is only the address again is dropped, so a
     client that fills the name field with the address does not produce a person called
     `sarah@example.com`. */
  function parseAddress(value) {
    const raw = trim(value);
    if (!raw) return null;
    const angled = /^(.*?)<([^>]+)>\s*$/.exec(raw);
    const address = trim(angled ? angled[2] : raw);
    if (!address.includes('@')) return { name: raw.slice(0, 120), address: null };
    let name = angled ? trim(angled[1]).replace(/^["']|["']$/g, '').trim() : '';
    if (name.toLocaleLowerCase() === address.toLocaleLowerCase()) name = '';
    return { name: name.slice(0, 120) || null, address: address.slice(0, 200) };
  }

  const parseList = value => (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map(entry => (typeof entry === 'string' ? parseAddress(entry) : parseAddress(entry?.address ? `${entry.name || ''} <${entry.address}>` : entry?.name)))
    .filter(Boolean);

  /* Nothing here reads MIME. A provider hands over text that is already text — the fixture
     provider because it was written that way, a live provider because extracting a plain-text
     part is that provider's job and not the interpreter's. What this does do is stop reading
     at a quoted reply, because everything below a quote marker was said in an earlier
     message that has its own id and its own proposals. Without this, every reply in a thread
     re-proposes the whole thread. */
  const QUOTE_MARKERS = [
    /^\s*on .{0,120}\bwrote:\s*$/im,
    /^\s*-{2,}\s*original message\s*-{2,}\s*$/im,
    /^\s*_{5,}\s*$/m,
    /^\s*>{1,}\s?/m
  ];

  function withoutQuotedReply(body) {
    const text = String(body ?? '');
    let cut = text.length;
    for (const marker of QUOTE_MARKERS) {
      const found = marker.exec(text);
      if (found && found.index < cut) cut = found.index;
    }
    return text.slice(0, cut);
  }

  /* A time a provider offered, or nothing. Accepts an epoch or anything `Date.parse`
     understands, and rejects both `NaN` and zero — a message silently dated to the epoch
     would anchor every relative date in it to 1970. */
  function instant(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = typeof value === 'number' ? value : Date.parse(String(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  /* One raw message into one normalized external item.

     `userAddresses` is who the user is, so the message can say whether it came to them or
     from them. Absent, direction stays unknown, which is the honest reading and is what
     stops an obligation being lifted out of the user's own sent mail as though somebody had
     asked them for it. */
  function normalizeEmailMessage(message, { userAddresses = [], ingestedAt = null, now = Date.now } = {}) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
    const external = domain();
    if (!external) return null;

    const sender = parseAddress(message.from ?? message.sender);
    const recipients = parseList(message.to);
    const copied = parseList(message.cc);
    const mine = new Set((Array.isArray(userAddresses) ? userAddresses : [userAddresses])
      .map(one => trim(one).toLocaleLowerCase()).filter(Boolean));

    const senderIsUser = !!(sender?.address && mine.has(sender.address.toLocaleLowerCase()));
    const addressedToUser = recipients.concat(copied)
      .some(one => one.address && mine.has(one.address.toLocaleLowerCase()));
    const direction = !mine.size
      ? external.DIRECTION.UNKNOWN
      : senderIsUser
        ? external.DIRECTION.OUTGOING
        : addressedToUser
          ? external.DIRECTION.INCOMING
          : external.DIRECTION.UNKNOWN;

    return external.normalizeExternalItem({
      provider: PROVIDER,
      sourceId: message.messageId ?? message.id,
      threadId: message.threadId ?? null,
      occurredAt: instant(message.date ?? message.receivedAt ?? message.occurredAt),
      direction,
      sender: sender ? { ...sender, role: external.PARTICIPANT_ROLE.SENDER } : null,
      participants: [
        ...recipients.map(one => ({ ...one, role: external.PARTICIPANT_ROLE.RECIPIENT })),
        ...copied.map(one => ({ ...one, role: external.PARTICIPANT_ROLE.COPIED }))
      ],
      subject: message.subject,
      body: withoutQuotedReply(message.body ?? message.text ?? message.snippet),
      /* Opaque, and kept small. A provider may need to remember which mailbox or label a
         message came from in order to fetch it again; nothing above this file reads it. */
      metadata: message.metadata && typeof message.metadata === 'object' ? { ...message.metadata } : null
    }, { provider: PROVIDER, ingestedAt, now });
  }

  /* The deterministic development and test provider.

     It holds normalized messages and answers the same four questions a live provider would.
     `since` is honoured because a live provider will need it and a caller that cannot ask for
     "since last time" would have to re-read the whole mailbox on every ingestion; the ordering
     is oldest-first so a caller processing a page still ends up with the newest state last.

     `canRead` is a function rather than a flag so a test can turn a provider off mid-run and
     see the pipeline report unavailable rather than empty. */
  function createFixtureEmailProvider({
    id = PROVIDER, messages = [], userAddresses = [], available = true,
    /* Sending is its own permission. A fixture wired for reading is not thereby wired for
       writing, exactly as a read token is not a send scope. */
    sendable = true,
    /* How the next send behaves, so a test can stand a provider up and watch a failure
       without inventing a broken network. A string is the reason it will give. */
    sendFailure = null,
    now = Date.now
  } = {}) {
    let held = [];
    let readable = available;
    let writable = sendable;
    let failure = sendFailure;
    /* Every reply this provider accepted, and the keys it has already honoured. The keys are
       the idempotency ledger: a live provider keeps this on its own side, and one that does
       not is a provider Hearth must not retry against. */
    const sent = [];
    const honoured = new Map();
    let counter = 0;

    function load(list) {
      held = (Array.isArray(list) ? list : [])
        .map(message => normalizeEmailMessage(message, { userAddresses, now }))
        .filter(Boolean);
      return held.length;
    }
    load(messages);

    const bySourceId = sourceId => held.find(item => item.sourceId === String(sourceId)) || null;

    return Object.freeze({
      id: String(id),
      provider: PROVIDER,
      canRead: () => readable === true && held.length >= 0,
      items({ since = null, limit = 50 } = {}) {
        if (readable !== true) return [];
        const floor = since === null || since === undefined || since === '' ? null : Number(since);
        const cap = Math.max(1, Math.min(200, Number(limit) || 50));
        return held
          .filter(item => floor === null || !Number.isFinite(floor) || item.occurredAt >= floor)
          .sort((a, b) => a.occurredAt - b.occurredAt)
          .slice(0, cap);
      },
      /* One message by the id it was normalized under, which is how a reply target is
         resolved back to an exact conversation rather than to a remembered copy of one. */
      message(sourceId) {
        if (readable !== true) return null;
        return bySourceId(sourceId);
      },
      thread(threadId, { limit = 5 } = {}) {
        if (readable !== true || threadId === null || threadId === undefined || threadId === '') return [];
        return held
          .filter(item => item.threadId === String(threadId))
          .sort((a, b) => a.occurredAt - b.occurredAt)
          .slice(-Math.max(1, Math.min(20, Number(limit) || 5)));
      },
      canSend: () => writable === true && readable === true,

      /* The one outward act. Deliberately narrow: it replies to a message this provider
         already holds, and there is no way to ask it to start a conversation. */
      sendReply({ sourceId = null, threadId = null, to = null, subject = null, body = '', idempotencyKey = null } = {}) {
        if (writable !== true || readable !== true) return { ok: false, reason: 'provider_unavailable' };
        const key = String(idempotencyKey || '').trim();
        if (!key) return { ok: false, reason: 'missing_idempotency_key' };
        /* Answered before answering anything else, so a retry after a success that Hearth
           never heard about costs the recipient nothing. */
        if (honoured.has(key)) return { ...honoured.get(key), duplicate: true };
        const source = bySourceId(sourceId);
        if (!source) return { ok: false, reason: 'unresolved_source_message' };
        const address = String(to || '').trim();
        if (!address.includes('@')) return { ok: false, reason: 'unresolved_recipient' };
        if (!String(body || '').trim()) return { ok: false, reason: 'empty_body' };
        if (failure) {
          const reason = String(failure);
          /* One-shot by default, so a test can prove that a retry after a real failure does
             go through rather than having to rebuild the provider. */
          failure = null;
          return { ok: false, reason };
        }
        counter += 1;
        const result = {
          ok: true,
          messageId: `${String(id)}-reply-${counter}`,
          threadId: source.threadId || (threadId == null ? null : String(threadId)),
          inReplyTo: source.sourceId,
          at: now()
        };
        honoured.set(key, result);
        sent.push({
          idempotencyKey: key, to: address, subject: subject == null ? null : String(subject),
          body: String(body), inReplyTo: source.sourceId, threadId: result.threadId,
          messageId: result.messageId, at: result.at
        });
        return result;
      },

      describe: () => ({
        provider: PROVIDER,
        id: String(id),
        availability: readable === true ? AVAILABILITY.CONNECTED : AVAILABILITY.NOT_CONNECTED,
        canSend: writable === true && readable === true,
        held: held.length,
        sent: sent.length
      }),
      // Test affordances. A live provider has none of these, and nothing in the pipeline calls them.
      load,
      setAvailable(value) { readable = value === true; return readable; },
      setSendable(value) { writable = value === true; return writable; },
      failNextSend(reason) { failure = reason === undefined ? 'provider_send_failed' : reason; return failure; },
      sent: () => sent.slice()
    });
  }

  return Object.freeze({
    PROVIDER, AVAILABILITY, QUOTE_MARKERS,
    parseAddress, parseList, withoutQuotedReply,
    normalizeEmailMessage, createFixtureEmailProvider
  });
});
