/* What Hearth knows about who exists, with no opinion about where it learned it.

   The contact directory that came before this got one thing right and one thing wrong. Right:
   permission to *recognise* someone is not permission to *tend* them, and those two must never
   be the same record. Wrong: it made Apple Contacts the definition of an identity. A person was
   a `contactId` and a name, matching was written against the shape of a CNContact, and the only
   way to be someone Hearth could recognise was to be in the address book.

   That holds for exactly as long as the address book is the only place people come from. It
   already isn't. Someone can be a name said out loud and nothing else — a roommate's friend
   called Mateo, who is coming to dinner on Saturday and is not in anybody's contacts. Later they
   may be a handle, or an account, or a name with no phone number attached to it at all.

   So this file holds the shape every source normalizes into, and the registry that searches
   across whichever sources exist. It knows three things and refuses to know a fourth:

   - **An identity record** is a normalized claim that some human exists, tagged with the
     provider it came from. Not every field applies to every provider and none of them are
     required beyond a name and an id, because forcing a handle-shaped identity through a
     contact-shaped schema is how the last version of this ended up Apple-specific.
   - **A provider** answers for one source. It owns its own permissions, its own cache, its own
     read failures. The registry asks it for identities and nothing else.
   - **The registry** searches across providers and returns one of four answers. It has never
     heard of a Hearth Person, My Folks, Tales, or a memory, and it must not learn — the moment
     it can see relationships it stops being an identity layer and starts being a second,
     worse copy of the roster.

   What is deliberately *not* here: how to reach someone. A phone number is evidence about who
   somebody is and it is also a way to ring them, and those are different questions that happen
   to share a field. Identity answers "who is this"; reachability answers "how would I contact
   them", and the second is not modelled yet. Numbers and addresses live here as identifying
   evidence only — nothing in this file chooses a channel, and nothing should start to.

   Also not here: what a person *means* to the user. Childhood friend, mission companion, the one
   who is moving next month — that is relationship context, it belongs to the Hearth Person, and
   an identity provider must never become its source of truth. Providers supply identity clues.
   Hearth supplies the relationship. */
(function installIdentityRegistry(root, factory) {
  const api = factory();
  if (root) root.HearthIdentityRegistry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function identityRegistryFactory() {
  'use strict';

  const MAX_CANDIDATES = 6;

  /* The four answers a search can give, and they are four rather than three on purpose.

     `unavailable` means Hearth cannot look — no provider is readable, because permission was
     never asked for, or was refused, or was withdrawn. `empty` means Hearth looked and there was
     nothing there: permission is granted and the source genuinely holds nobody. Collapsing those
     two was a real bug — a granted-but-empty directory reported itself as missing permission, so
     the model was told to go and ask for access the user had already given. */
  const MATCH = Object.freeze({
    RESOLVED: 'resolved',
    AMBIGUOUS: 'ambiguous',
    UNRESOLVED: 'unresolved',
    EMPTY: 'empty',
    UNAVAILABLE: 'unavailable'
  });

  /* Providers name themselves. Only the first two exist; the rest of the world is why the
     `provider` field is on every record rather than assumed. */
  const PROVIDER = Object.freeze({
    APPLE_CONTACTS: 'apple_contacts',
    MANUAL: 'manual'
  });

  /* The normalization the entity resolver and person identity use, kept identical on purpose.
     A name folded one way here and another way there is an alias that can be written and never
     found again. */
  const normalizeName = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

  const wordsOf = value => normalizeName(value).split(' ').filter(Boolean);

  const emailKey = value => String(value ?? '').trim().toLocaleLowerCase();

  /* Handles are compared without the @ and without case, because people say and type both. */
  const handleKey = value => String(value ?? '').trim().toLocaleLowerCase().replace(/^@+/, '');

  /* One number, several ways of writing it. `+1 (555) 010-9999`, `555-010-9999`, and
     `00 1 555 010 9999` are the same person, and a registry that could not see that would
     answer "no match" for someone sitting in the source it was just handed. */
  function phoneKeys(value) {
    const digits = String(value ?? '').replace(/\D+/g, '');
    if (digits.length < 7) return [];
    const keys = new Set([digits]);
    if (digits.startsWith('00') && digits.length > 10) keys.add(digits.slice(2));
    if (digits.length === 11 && digits.startsWith('1')) keys.add(digits.slice(1));
    if (digits.length > 10) keys.add(digits.slice(-10));
    return [...keys];
  }

  const cleanText = value => String(value ?? '').trim();
  const uniq = values => [...new Set(values.filter(Boolean))];

  /* Provider plus provider id, together. Neither half is unique on its own: contact ids and
     account ids come from different namespaces and will collide eventually. */
  const identityKey = (provider, providerId) => `${cleanText(provider)}:${cleanText(providerId)}`;

  /* A raw record from any provider, reduced to the shape everything downstream reads.

     Everything optional is optional because some provider genuinely lacks it. A contact has no
     handle. An account has no phone number. Neither absence is an error, and a schema that
     treated it as one would be the Apple-shaped schema again under a new name. */
  function normalizeIdentity(raw, { provider = '' } = {}) {
    if (!raw) return null;
    const source = cleanText(raw.provider || provider);
    const providerId = cleanText(raw.providerId ?? raw.contactId ?? raw.id);
    const displayName = cleanText(
      raw.displayName
      || raw.name
      || [raw.given, raw.middle, raw.family].filter(Boolean).join(' ')
    );
    if (!source || !providerId || !displayName) return null;

    const phones = uniq((raw.phones || []).map(item => cleanText(typeof item === 'string' ? item : item?.number)));
    const emails = uniq((raw.emails || []).map(item => cleanText(typeof item === 'string' ? item : item?.address)));
    /* Aliases exist because not every human has exactly one immutable display name. A nickname,
       a maiden name, a name in another script — all of them are things a user will say out loud
       and expect Hearth to place. Learning new ones is a later problem; refusing to hold more
       than one would have made it an impossible one. */
    const aliases = uniq([
      cleanText(raw.nickname),
      ...(raw.aliases || []).map(cleanText)
    ].filter(alias => alias && normalizeName(alias) !== normalizeName(displayName)));

    return {
      provider: source,
      providerId,
      key: identityKey(source, providerId),
      displayName,
      aliases,
      given: cleanText(raw.given),
      family: cleanText(raw.family),
      handle: cleanText(raw.handle),
      profileUrl: cleanText(raw.profileUrl),
      organization: cleanText(raw.organization?.company ?? raw.organization),
      /* Identifying evidence that also happens to be contactable. Held for matching, and
         carried into a new person so the first thing Hearth knows about them is not blank.
         Nothing here decides how to reach anyone — see the header. */
      phones,
      emails,
      phoneKeys: uniq(phones.flatMap(phoneKeys)),
      emailKeys: uniq(emails.map(emailKey)),
      handleKey: handleKey(raw.handle),
      /* Whatever a provider needs to keep that nothing else understands. Opaque here on
         purpose: the day a provider needs one more field is not a day this file should change. */
      metadata: raw.metadata && typeof raw.metadata === 'object' ? { ...raw.metadata } : null
    };
  }

  /* The rungs, strongest evidence first, and the order is the whole argument.

     A tie at a strong rung is ambiguity and is reported as such. It is never broken by dropping
     to a weaker rung that happens to separate the two, because "one of them works at Acme" is
     not evidence about which one the user meant — it is just the only thing that differs, which
     is a different sentence entirely. */
  const RUNGS = Object.freeze([
    { via: 'identity_key', match: (identity, term, raw) => identity.key === raw || identity.providerId === raw },
    { via: 'phone', match: (identity, term, raw) => phoneKeys(raw).some(key => identity.phoneKeys.includes(key)) },
    { via: 'email', match: (identity, term, raw) => !!emailKey(raw) && identity.emailKeys.includes(emailKey(raw)) },
    { via: 'handle', match: (identity, term, raw) => !!identity.handleKey && identity.handleKey === handleKey(raw) },
    { via: 'exact_name', match: (identity, term) => normalizeName(identity.displayName) === term },
    { via: 'alias', match: (identity, term) => identity.aliases.some(alias => normalizeName(alias) === term) },
    {
      via: 'first_name',
      match: (identity, term) => {
        const [first] = wordsOf(identity.displayName);
        return !!first && first === term;
      }
    },
    /* Any of the words a name is made of, in any order, all present. Below `first_name` because
       being someone's first name is the stronger claim, and it deliberately accepts a single
       word: a surname on its own is a normal thing to say, and requiring two words meant "Chen"
       found nobody in a directory holding three. */
    {
      via: 'name_part',
      match: (identity, term) => {
        const parts = wordsOf(identity.displayName);
        const needle = wordsOf(term);
        return needle.length > 0 && needle.every(word => parts.includes(word));
      }
    },
    {
      via: 'organization',
      match: (identity, term) => term.length > 2 && !!identity.organization && normalizeName(identity.organization).includes(term)
    }
  ]);

  /* What a caller is given about a match. Enough to name someone and tell two of them apart,
     and nothing else — a candidate list is shown to a user or handed to a model, and neither
     needs the phone numbers of people they have not asked about yet. */
  const compactIdentity = identity => ({
    provider: identity.provider,
    providerId: identity.providerId,
    key: identity.key,
    displayName: identity.displayName,
    organization: identity.organization || null,
    handle: identity.handle || null
  });

  /* ── The registry ───────────────────────────────────────────────────────────────────
     One question — "who could this name mean?" — asked across every source that can answer.

     Providers are registered rather than discovered. There is no plugin framework here and there
     should not be one: a list of objects that answer a handful of methods is the entire
     abstraction, and it is enough to add a source without anything below it changing. */
  function createIdentityRegistry({ providers = [] } = {}) {
    const registered = new Map();

    function register(provider) {
      if (!provider || !provider.id) throw new Error('an identity provider needs an id');
      registered.set(String(provider.id), provider);
      return provider;
    }
    providers.forEach(register);

    const all = () => [...registered.values()];
    const get = providerId => registered.get(String(providerId)) || null;

    const readable = () => all().filter(provider => {
      try { return provider.canRead(); } catch (e) { return false; }
    });

    const identitiesOf = provider => {
      try { return (provider.identities() || []).filter(Boolean); } catch (e) { return []; }
    };

    /* Search every readable provider, one rung at a time across all of them at once.

       The rung loop is outside the provider loop deliberately. A phone-number match in Contacts
       has to beat a first-name match in some future account source, and it only does if the
       strength of the evidence is compared before the source it came from is. */
    function search(reference, { limit = MAX_CANDIDATES, provider = null } = {}) {
      const raw = cleanText(reference);
      const term = normalizeName(raw);
      const sources = (provider ? [get(provider)].filter(Boolean) : all()).filter(source => {
        try { return source.canRead(); } catch (e) { return false; }
      });

      if (!sources.length) {
        return { status: MATCH.UNAVAILABLE, reference: raw, candidates: [], searched: [] };
      }
      const pool = sources.flatMap(identitiesOf);
      const searched = sources.map(source => String(source.id));
      /* Readable and holding nobody. A real answer, and emphatically not the same answer as
         "Hearth is not allowed to look" — the caller above this decides whether to suggest the
         user grant something, and it must not suggest it to someone who already has. */
      if (!pool.length) return { status: MATCH.EMPTY, reference: raw, candidates: [], searched };
      if (!raw) return { status: MATCH.UNRESOLVED, reference: raw, candidates: [], searched };

      for (const rung of RUNGS) {
        const matches = pool.filter(identity => {
          try { return rung.match(identity, term, raw); } catch (e) { return false; }
        });
        if (matches.length === 1) {
          return {
            status: MATCH.RESOLVED, reference: raw, via: rung.via, searched,
            ...compactIdentity(matches[0]),
            identity: matches[0],
            candidates: [compactIdentity(matches[0])]
          };
        }
        if (matches.length > 1) {
          return {
            status: MATCH.AMBIGUOUS, reference: raw, via: rung.via, searched,
            candidates: matches.slice(0, Math.max(1, Math.min(limit, MAX_CANDIDATES))).map(compactIdentity),
            totalMatches: matches.length
          };
        }
      }
      return { status: MATCH.UNRESOLVED, reference: raw, candidates: [], searched };
    }

    /* One identity, by the pair that names it. */
    function identity(providerId, id) {
      const source = get(providerId);
      if (!source) return null;
      try { return source.get(id); } catch (e) { return null; }
    }

    /* The same, from the single composite token a search hands back. One string is easier for a
       caller to carry around intact than two fields it has to keep together, and a provider id
       may itself contain a colon, so only the first one separates. */
    function identityByKey(key) {
      const raw = cleanText(key);
      const at = raw.indexOf(':');
      if (at <= 0) return null;
      return identity(raw.slice(0, at), raw.slice(at + 1));
    }

    const describe = () => Object.freeze({
      providers: all().map(provider => {
        try { return provider.describe(); } catch (e) { return { provider: String(provider.id), authorization: 'unavailable', indexed: 0 }; }
      }),
      readable: readable().length,
      indexed: readable().reduce((total, provider) => total + identitiesOf(provider).length, 0)
    });

    return Object.freeze({
      MATCH, PROVIDER,
      register,
      provider: get,
      providers: all,
      search,
      identity,
      identityByKey,
      describe,
      canRead: () => readable().length > 0,
      count: () => readable().reduce((total, provider) => total + identitiesOf(provider).length, 0)
    });
  }

  return Object.freeze({
    MATCH, PROVIDER, MAX_CANDIDATES, RUNGS,
    normalizeName, wordsOf, phoneKeys, emailKey, handleKey, identityKey,
    normalizeIdentity, compactIdentity,
    createIdentityRegistry
  });
});
