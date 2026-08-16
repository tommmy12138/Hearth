/* Turning "Mom" into a person, or refusing to.

   Conversation does not use identifiers. It says Mom, Jake, my roommate, her, that friend
   from China. Before Hearth writes anything durable it has to know who was meant, and the
   only two acceptable answers are the right person and a question. Picking the more likely
   of two Alexes is not a third option: a fact filed under the wrong person is worse than
   no fact, because the user will not know it is there to correct, and Hearth will read it
   back to them later as though it were true.

   So the ladder below is ordered by how much evidence each rung actually carries, and a
   tie is never broken by taking the first match. Two people matching equally well at the
   same rung is ambiguity, and ambiguity is returned to be asked about rather than resolved
   downward into a weaker rung that happens to separate them. A weaker signal cannot break
   a stronger tie.

   The one place a question is not required is when nothing durable is at stake. Reading is
   cheap and reversible; if the user asks a vague question about "Alex" it is better to look
   at both than to interrogate them. The caller decides which case it is in.

   No new person is ever created here, and no two people are ever merged. Both of those are
   the user's to do, in My Folks, on purpose. */
(function installEntityResolver(root, factory) {
  const api = factory();
  if (root) root.HearthEntityResolver = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function entityResolverFactory() {
  'use strict';

  const normalize = value => String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

  const wordsOf = value => normalize(value).split(' ').filter(Boolean);

  /* Words that point at whoever is already being discussed rather than naming anyone.
     They resolve only against what the user is looking at, and only when that is one
     person — "they" with three people on screen is not a reference, it is a guess. */
  const DEICTIC = new Set([
    'she', 'her', 'hers', 'he', 'him', 'his', 'they', 'them', 'their', 'theirs',
    'this person', 'that person'
  ]);

  /* Relationship words a person may be called instead of their name. Matched against what
     the user themselves recorded about that person — never inferred from a category alone,
     because "family" does not tell Hearth which one is Mom. */
  const RELATIONSHIP_WORDS = new Set([
    'mom', 'mum', 'mother', 'dad', 'father', 'papa', 'grandma', 'grandmother', 'grandpa',
    'grandfather', 'sister', 'brother', 'son', 'daughter', 'wife', 'husband', 'partner',
    'roommate', 'boss', 'neighbour', 'neighbor', 'aunt', 'uncle', 'cousin'
  ]);

  const RESOLUTION = Object.freeze({
    RESOLVED: 'resolved',
    AMBIGUOUS: 'ambiguous',
    UNRESOLVED: 'unresolved'
  });

  function createEntityResolver({ getPeople, workingSet = null } = {}) {
    if (typeof getPeople !== 'function') throw new Error('createEntityResolver requires getPeople()');

    const roster = () => (getPeople() || []).filter(person => person && !person.archived);
    const byId = personId => roster().find(person => String(person.id) === String(personId)) || null;

    const aliasesOf = person => (Array.isArray(person.aliases) ? person.aliases : [])
      .map(alias => normalize(alias))
      .filter(Boolean);

    /* Everything the user has written about this person, used only for the weakest rung.
       A relationship word found here is evidence the user calls them that; a relationship
       word found nowhere is not evidence at all. */
    const describedBy = person => normalize([
      person.meta, person.why, ...(Array.isArray(person.details) ? person.details : [])
    ].join(' '));

    // `personId` rather than `id`, because every caller is deciding who a note is about and
    // a bare `id` next to a note id and a plan id is one confusion away from a wrong write.
    const compact = person => ({ personId: String(person.id), name: String(person.name || 'Someone') });

    /* Each rung returns everyone it matches. The caller below decides what a count means,
       which is what keeps "exactly one" from being spelled differently seven times. */
    const RUNGS = [
      { via: 'exact_name', match: (person, term) => normalize(person.name) === term },
      { via: 'alias', match: (person, term) => aliasesOf(person).includes(term) },
      {
        via: 'first_name',
        match: (person, term) => {
          const [first] = wordsOf(person.name);
          return !!first && first === term;
        }
      },
      {
        via: 'name_part',
        match: (person, term) => {
          const parts = wordsOf(person.name);
          const needle = wordsOf(term);
          return needle.length > 0 && needle.every(word => parts.includes(word));
        }
      },
      {
        via: 'recorded_relationship',
        match: (person, term) => RELATIONSHIP_WORDS.has(term) && wordsOf(describedBy(person)).includes(term)
      }
    ];

    /* Resolve one spoken reference.

       `focusPersonIds` is who the user is actually looking at, and it does two jobs: it
       answers a pronoun outright, and it breaks a tie further down — if the user is on
       Alex Chen's profile and says "Alex", they mean the Alex in front of them. That is
       context doing the work, not Hearth choosing. */
    function resolve(reference, { focusPersonIds = [], allowSessionMemory = true } = {}) {
      const raw = String(reference ?? '').trim();
      const term = normalize(raw);
      if (!term) return { status: RESOLUTION.UNRESOLVED, reference: raw, reason: 'empty_reference' };

      const focus = [...new Set((Array.isArray(focusPersonIds) ? focusPersonIds : []).map(String))]
        .map(byId).filter(Boolean);

      if (DEICTIC.has(term)) {
        if (focus.length === 1) return { status: RESOLUTION.RESOLVED, ...compact(focus[0]), via: 'on_screen' };
        if (focus.length > 1) return { status: RESOLUTION.AMBIGUOUS, reference: raw, candidates: focus.map(compact) };
        return { status: RESOLUTION.UNRESOLVED, reference: raw, reason: 'no_referent' };
      }

      /* Someone already resolved earlier in this conversation. Cheaper than resolving
         again and, more importantly, stable: the user should not be asked twice in one
         breath which Alex they meant. */
      if (allowSessionMemory && workingSet) {
        const remembered = workingSet.recallEntity?.(term);
        const person = remembered ? byId(remembered.personId) : null;
        if (person) return { status: RESOLUTION.RESOLVED, ...compact(person), via: 'session' };
      }

      for (const rung of RUNGS) {
        const matches = roster().filter(person => rung.match(person, term));
        if (matches.length === 1) return { status: RESOLUTION.RESOLVED, ...compact(matches[0]), via: rung.via };
        if (matches.length > 1) {
          const onScreen = matches.filter(person => focus.some(item => String(item.id) === String(person.id)));
          if (onScreen.length === 1) return { status: RESOLUTION.RESOLVED, ...compact(onScreen[0]), via: `${rung.via}_on_screen` };
          return { status: RESOLUTION.AMBIGUOUS, reference: raw, candidates: matches.map(compact).slice(0, 6) };
        }
      }

      return { status: RESOLUTION.UNRESOLVED, reference: raw, reason: 'no_match' };
    }

    /* Resolve several references at once, reporting the whole picture rather than failing
       at the first problem — a mutation that names three people should be able to say
       which one it could not place, not merely that something went wrong. */
    function resolveAll(references, options = {}) {
      const results = (Array.isArray(references) ? references : []).map(reference => ({
        reference: String(reference ?? '').trim(),
        result: resolve(reference, options)
      }));
      return {
        resolved: results.filter(entry => entry.result.status === RESOLUTION.RESOLVED).map(entry => entry.result),
        ambiguous: results.filter(entry => entry.result.status === RESOLUTION.AMBIGUOUS).map(entry => entry.result),
        unresolved: results.filter(entry => entry.result.status === RESOLUTION.UNRESOLVED).map(entry => entry.result),
        allResolved: results.length > 0 && results.every(entry => entry.result.status === RESOLUTION.RESOLVED)
      };
    }

    return Object.freeze({ resolve, resolveAll, RESOLUTION });
  }

  return Object.freeze({ RESOLUTION, RELATIONSHIP_WORDS, createEntityResolver, normalize });
});
