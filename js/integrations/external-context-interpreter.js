/* Reading an outside message, and refusing to read too much into it.

   This is the step between a normalized external item and a proposal: given one message,
   what — if anything — does Hearth think it says about the user's life? Every rule here is
   deterministic and every one of them is written down. There is no model in this file and
   there should not be one, for a reason worth stating plainly: the thing being decided is
   what gets written into somebody's calendar, their promises, and what Hearth believes about
   the people they love. `docs/architecture/life-model.md` §18 settles which side of the line
   that sits on. Deterministic software holds what is true.

   What that costs is coverage. A rule set reads a plainly-worded invitation and misses a
   sideways one, and that is the right trade in this direction: a missed plan is a plan the
   user makes themselves, and an invented one is Hearth putting a Thursday in their life that
   nobody agreed to.

   **The certainty line is the whole design.** Two values, and which one a reading gets is
   decided by whether the message *states* the thing or merely gestures at it:

       explicit    the sentence contains what Hearth would write. A date and a clock time.
                   An obligation in the imperative. A life event in the first person. A
                   proposal like this can be accepted into a canonical store.
       ambiguous   Hearth noticed something real and cannot responsibly turn it into a
                   record. It is kept, it is visible, and `acceptability` in
                   js/domain/external-context.js refuses to let it become canonical.

   Three consequences of that line are deliberate and each of them has a test:

   - **A bare hour is not a time.** "Dinner Thursday at 6" is recognised as a plan and stays
     ambiguous, because six could be the morning. Picking the evening would be Hearth
     inferring from the word "dinner", which is exactly the kind of small confident guess
     that ends up on somebody's calendar at the wrong hour. `6 PM`, `18:00`, `noon` and
     `midnight` are times. `6` is not.
   - **A hedge blocks certainty.** "Maybe", "sometime", "probably" — the sentence is telling
     Hearth it is not settled, and Hearth should believe it.
   - **A deadline is only ever the one the message gave.** A request with no date becomes a
     commitment with no date. Nothing invents Friday.

   **Nobody is guessed and nobody is created.** Person association is resolved by whoever
   wired this up, through the `resolvePerson` port, and an unresolved sender stays unresolved:
   the proposal is made, carries `personId: null`, and cannot be accepted until Hearth knows
   who it is about. Filing an email under the wrong Alex is worse than not filing it.

   Pure, and it holds nothing. It takes an item and a resolver and returns drafts. Nothing in
   this file reads or writes a store. */
(function installExternalContextInterpreter(root, factory) {
  const api = factory(root);
  if (root) root.HearthExternalContextInterpreter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function externalContextInterpreterFactory(root) {
  'use strict';

  /* Resolved when used rather than when loaded, so this file does not depend on being third
     in a list of script tags. */
  const domain = () => (root || globalThis).HearthExternalContextStore
    || (typeof require === 'function' ? require('../domain/external-context.js') : null);

  /* One message can only say so much. Six is the same bound `js/agent/life-context-mutation.js`
     puts on one interpreted moment, and for the same reason: past it, something has gone
     wrong with the reading rather than right with the message. */
  const MAX_PROPOSALS_PER_ITEM = 6;

  const DAY_MS = 86400000;

  const MONTHS = Object.freeze({
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
  });
  const MONTH_WORDS = Object.keys(MONTHS).join('|');

  const WEEKDAYS = Object.freeze({
    sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
    thursday: 4, thu: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6
  });
  const WEEKDAY_WORDS = Object.keys(WEEKDAYS).join('|');

  /* Words that say the sentence is not settled. Kept short and kept literal: every entry is
     a word whose only job in a sentence is to withdraw commitment from it. "If you're free"
     and "when you get a chance" are deliberately absent — both appear in perfectly firm
     invitations and requests, and treating them as hedges would push real plans into the
     ambiguous pile where nobody can accept them. */
  const HEDGES = /\b(maybe|might|perhaps|possibly|probably|sometime|some time|someday|some day|one of these days|at some point|tentative|tentatively|thinking about|not sure)\b/i;

  /* Something that would be an occurrence if it had a time on it. Nouns and verbs only —
     nothing here decides anything on its own, it merely says the sentence is about spending
     time rather than about a receipt. */
  const PLAN_CUE = /\b(meet|meeting|meet up|get together|hang out|catch up|dinner|lunch|breakfast|brunch|supper|coffee|drinks|party|reception|wedding|birthday|visit|appointment|reservation|booking|call|game|concert|show|class|session|see you|seeing you|come over|stop by)\b/i;

  /* Somebody asking the user for something. Every one of these is addressed to the user in
     the second person, which is what separates a request from the sender describing their
     own plans. */
  const REQUEST_CUE = /\b(can you|could you|would you|will you|please (?:can you |could you )?[a-z]+|don'?t forget to|do not forget to|remember to|make sure you|we need you to|need you to|are you able to)\b/i;

  /* The user's own past promise, reported back at them. This is the only cue that may
     produce a `promise`, because it is the only one where the user is the person who said
     they would do it — see js/domain/commitment.js on why that kind is guarded. */
  const REPORTED_PROMISE_CUE = /\b(you said you'?d|you said you would|you promised|you agreed to|you mentioned you'?d|you were going to)\b/i;

  /* A durable truth about the sender, in their own words. Narrow on purpose: this is the
     path by which an email could pollute what Hearth believes about a person, so it fires on
     stated life events and stated preferences and on nothing else. A newsletter, a receipt, a
     signature block and "sounds good" all match none of it. */
  const LIFE_EVENT_CUE = /\b(?:i|we)(?:'m|'re)?\b\s+(?:(?:am|are|have|will|was|were|might be|may be|could be|just)\s+)?(?:(?:just|probably|likely|finally|soon|really)\s+)?(?:starting|start|started|moving|moved|relocating|relocated|getting married|got married|getting engaged|got engaged|engaged|expecting|graduating|graduated|retiring|retired|switching|changed jobs|had (?:a )?baby|having (?:a )?baby|going in for surgery|having surgery)\b/i;
  const NEW_ROLE_CUE = /\b(?:i|we)\s+(?:got|landed|accepted|took)\s+(?:a |the |an )?(?:new )?(?:job|offer|role|position|promotion)\b/i;
  const PREFERENCE_CUE = /\b(?:i|we)\s+(?:love|really like|prefer|can'?t stand|cannot stand|don'?t eat|do not eat|am allergic to|are allergic to|hate)\b/i;

  /* Something that already happened, with the user in it. Past tense and first or second
     person together — "the office was closed" matches none of this, and neither does a
     marketing email about somebody else's weekend. */
  const LIVED_EVENT_CUE = /\b(?:(?:it was|it'?s been)\s+(?:so\s+|really\s+|very\s+|such\s+a\s+)?(?:great|good|lovely|wonderful|nice|fun)\s+(?:seeing|to see|meeting|to meet|catching up with)\s+you|thanks? (?:you )?for (?:coming|having|hosting|joining|the)|(?:we|you and i) (?:had|went|saw|met|celebrated|finished|visited|talked|caught up))\b/i;

  /* Doing this would mean being in touch with them, or it would not. Read once, here, while
     the sentence that created the commitment is still in view — js/domain/commitment.js
     explains why that answer must not be re-derived at completion time. Anything not on
     either list stays unknown, and unknown writes no interaction. */
  const CONTACT_VERBS = /\b(call|ring|phone|text|message|email|write|meet|visit|see|come|stop by|catch up|talk|speak)\b/i;
  const ERRAND_VERBS = /\b(send|bring|book|buy|order|pay|sign|return|drop off|pick up|print|upload|forward|share|submit|renew|fill out)\b/i;

  const trim = value => String(value ?? '').replace(/[^\S\n]+/g, ' ').trim();

  /* Sentences, roughly. Roughly is enough: every rule below is a within-sentence match, and
     the only thing splitting has to get right is not gluing an invitation onto a signature.
     Newlines end a sentence as firmly as a full stop does, because email is written in lines. */
  function sentences(text) {
    return String(text ?? '')
      .split(/(?<=[.!?])\s+|\n+/)
      .map(trim)
      .filter(one => one.length > 1)
      .slice(0, 60);
  }

  const pad = value => String(value).padStart(2, '0');
  const dayString = ms => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const startOfDay = ms => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  };

  /* A clock time, or nothing.

     `6 PM`, `6:30pm`, `18:00`, `noon` and `midnight` are times. A bare `6` is not, and that
     refusal is the single most load-bearing line in this file — see the header. */
  function clockTime(sentence) {
    const meridiem = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(sentence);
    if (meridiem) {
      let hour = Number(meridiem[1]);
      if (hour < 1 || hour > 12) return null;
      const pm = /^p/i.test(meridiem[3]);
      if (hour === 12) hour = pm ? 12 : 0;
      else if (pm) hour += 12;
      return { hour, minute: Number(meridiem[2] || 0), source: meridiem[0] };
    }
    const twentyFour = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(sentence);
    if (twentyFour) return { hour: Number(twentyFour[1]), minute: Number(twentyFour[2]), source: twentyFour[0] };
    if (/\bnoon\b/i.test(sentence)) return { hour: 12, minute: 0, source: 'noon' };
    if (/\bmidnight\b/i.test(sentence)) return { hour: 0, minute: 0, source: 'midnight' };
    return null;
  }

  /* A day the sentence names, expressed as something that can still be resolved in either
     direction. An absolute date already knows its own day; a weekday and a relative word do
     not, and which way to look is the caller's question — a plan looks forward from the
     message and a lived event looks back at it. */
  function dateAnchor(sentence) {
    const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(sentence);
    if (iso) return { kind: 'absolute', year: Number(iso[1]), month: Number(iso[2]) - 1, date: Number(iso[3]), source: iso[0] };

    const named = new RegExp(`\\b(${MONTH_WORDS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, 'i').exec(sentence);
    if (named) {
      return {
        kind: 'absolute', month: MONTHS[named[1].toLowerCase()], date: Number(named[2]),
        year: named[3] ? Number(named[3]) : null, source: named[0]
      };
    }

    const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_WORDS})\\b(?:,?\\s*(\\d{4}))?`, 'i').exec(sentence);
    if (dayFirst) {
      return {
        kind: 'absolute', month: MONTHS[dayFirst[2].toLowerCase()], date: Number(dayFirst[1]),
        year: dayFirst[3] ? Number(dayFirst[3]) : null, source: dayFirst[0]
      };
    }

    /* `9/14`. Deliberately month-first, and deliberately the only numeric form accepted:
       `14/9` and `9/14` are the same six characters in two conventions, and a store that
       guessed wrong would put somebody's appointment five months away. A form that cannot be
       month-first — the first number above twelve — is refused rather than reinterpreted. */
    const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(sentence);
    if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 12 && Number(numeric[2]) >= 1 && Number(numeric[2]) <= 31) {
      const year = numeric[3] ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]) : null;
      return { kind: 'absolute', month: Number(numeric[1]) - 1, date: Number(numeric[2]), year, source: numeric[0] };
    }

    const relative = /\b(today|tonight|this evening|this afternoon|this morning|tomorrow|yesterday|last night)\b/i.exec(sentence);
    if (relative) {
      const word = relative[1].toLowerCase();
      const offset = word === 'tomorrow' ? 1 : (word === 'yesterday' || word === 'last night') ? -1 : 0;
      return { kind: 'relative', offset, source: relative[0] };
    }

    const weekday = new RegExp(`\\b(?:(next|this|last)\\s+)?(${WEEKDAY_WORDS})\\b`, 'i').exec(sentence);
    if (weekday) {
      return {
        kind: 'weekday', weekday: WEEKDAYS[weekday[2].toLowerCase()],
        qualifier: weekday[1] ? weekday[1].toLowerCase() : null, source: weekday[0]
      };
    }
    return null;
  }

  /* An anchor and an optional clock into one instant, read from the day the message was sent.

     `direction` is which way an unqualified weekday points. A plan looks forward — "Thursday"
     in an invitation is the Thursday that has not happened yet. A lived event looks back —
     "Saturday" in a thank-you is the Saturday that just went. Neither is inferred from the
     tense of the sentence; the caller says which question it is asking. */
  function resolveInstant(anchor, clock, anchorAt, { direction = 'forward' } = {}) {
    if (!anchor) return null;
    const base = new Date(anchorAt);
    const hour = clock ? clock.hour : 0;
    const minute = clock ? clock.minute : 0;

    if (anchor.kind === 'absolute') {
      const year = anchor.year !== null && anchor.year !== undefined
        ? anchor.year
        : yearFor(anchor, base, direction);
      const built = new Date(year, anchor.month, anchor.date, hour, minute, 0, 0);
      /* The 31st of February is not a date. `new Date(2026, 1, 31)` is the 3rd of March, so a
         constructed date that did not survive the round trip was never a date at all. */
      if (built.getMonth() !== anchor.month || built.getDate() !== anchor.date) return null;
      return built.getTime();
    }

    if (anchor.kind === 'relative') {
      const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + anchor.offset, hour, minute, 0, 0);
      return day.getTime();
    }

    if (anchor.kind === 'weekday') {
      const today = base.getDay();
      const wanted = anchor.weekday;
      const back = direction === 'backward' || anchor.qualifier === 'last';
      let delta = back
        ? -(((today - wanted) + 7) % 7)
        : (((wanted - today) + 7) % 7);
      /* The same weekday the message was sent on. Forward, that is today when the stated time
         is still ahead and the following week otherwise; backward, it is the week before,
         because a thank-you sent on Saturday for "Saturday" is not thanking anybody for a day
         that has not finished. */
      if (delta === 0) {
        const sameDay = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0).getTime();
        if (back) delta = -7;
        else if (sameDay < anchorAt) delta = 7;
      }
      if (anchor.qualifier === 'next' && !back && delta < 7) delta += 7;
      const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta, hour, minute, 0, 0);
      return day.getTime();
    }
    return null;
  }

  /* Which year a month-and-day with no year means. The one that puts it nearest the message
     in the direction being asked about, so "September 14" written in December is next
     September rather than one nine months gone. */
  function yearFor(anchor, base, direction) {
    const year = base.getFullYear();
    const candidates = [year - 1, year, year + 1]
      .map(candidate => ({ candidate, at: new Date(candidate, anchor.month, anchor.date, 12, 0, 0, 0).getTime() }));
    const anchorAt = base.getTime();
    const wanted = direction === 'backward'
      ? candidates.filter(one => one.at <= anchorAt + DAY_MS)
      : candidates.filter(one => one.at >= anchorAt - DAY_MS);
    const pool = wanted.length ? wanted : candidates;
    return pool.sort((a, b) => Math.abs(a.at - anchorAt) - Math.abs(b.at - anchorAt))[0].candidate;
  }

  const completionEffectFor = sentence => {
    if (ERRAND_VERBS.test(sentence)) return 'non_interaction';
    if (CONTACT_VERBS.test(sentence)) return 'interaction';
    return 'unknown';
  };

  /* A subject line as a plan title, when the subject is about the plan. `Re:` and `Fwd:` are
     routing rather than the name of an evening, and a subject that says nothing about what is
     being arranged — "thought", "hey", "quick question" — is a worse title than the sentence
     that actually proposed something. */
  const titleFrom = (subject, fallback) => {
    const cleaned = trim(String(subject ?? '').replace(/^\s*((re|fwd|fw)\s*:\s*)+/i, ''));
    if (cleaned && PLAN_CUE.test(cleaned)) return cleaned.slice(0, 200);
    return (trim(fallback) || cleaned).slice(0, 200);
  };

  const senderLabel = item => item?.sender?.name || item?.sender?.address || 'Someone';

  /* One item into the drafts it supports.

     `resolvePerson` is the port. It is handed the sender's address and display name and
     answers with a person or with nothing; it must never create anybody, and the wiring in
     js/integrations/external-context-ingestion.js is deliberately stricter than the
     conversational resolver about what counts as a match. */
  function interpret({ item, resolvePerson = null, now = Date.now } = {}) {
    const external = domain();
    if (!external || !item || !item.id) return { ok: false, reason: 'invalid_item', proposals: [] };

    const anchorAt = Number(item.occurredAt);
    if (!Number.isFinite(anchorAt)) return { ok: false, reason: 'undated_item', proposals: [] };

    /* Read from the message the user received, not from the one they sent. A request in the
       user's own outbox is the user asking somebody else, and lifting it out as an obligation
       on them would invert who owes what. Unknown direction is still read: a provider that
       cannot say has not said the message is the user's. */
    const fromUser = item.direction === external.DIRECTION.OUTGOING;

    let person = null;
    if (typeof resolvePerson === 'function' && item.sender && !fromUser) {
      try { person = resolvePerson({ address: item.sender.address, name: item.sender.name }) || null; }
      catch (e) { person = null; }
    }
    const personId = person?.personId != null ? String(person.personId) : null;
    const personName = person?.name || null;

    const candidates = { plan: [], commitment: [], person_context: [], journal: [] };
    const planningSubject = PLAN_CUE.test(String(item.subject ?? '').replace(/^\s*((re|fwd|fw)\s*:\s*)+/i, ''));

    /* Only the body proposes. The subject is read for a title and for nothing else: a message
       headed "Coffee?" has not arranged anything, and letting a subject line stand on its own
       filled the pending list with a proposal for every email that mentioned lunch. */
    for (const line of sentences(item.body)) {
      const hedged = HEDGES.test(line);
      const clock = clockTime(line);
      const anchor = dateAnchor(line);

      /* Order is evidence, not convenience, and two overlaps make it matter.

         A lived event is read before a plan, because "it was so good seeing you on Saturday"
         contains the word "seeing you" and is emphatically not an invitation.

         A request is read before a plan, because "can you call me tomorrow at 3" is somebody
         asking for something rather than a time being claimed — and a commitment is the more
         conservative of the two readings, since it blocks out nobody's evening. */
      if (LIVED_EVENT_CUE.test(line)) {
        const at = resolveInstant(anchor, null, anchorAt, { direction: 'backward' });
        /* A lived event needs a day it can be filed under, and it has to be a day that has
           already happened. Without one there is nothing to write: a journal entry with no
           date is not a journal entry, and Hearth will not put it on today, because today is
           when the email arrived rather than when the thing happened. */
        if (at === null || startOfDay(at) > startOfDay(anchorAt)) continue;
        const day = dayString(at);
        /* Hearth's own words about the day, and stated as Hearth's. The Journal keeps this as
           `composed`, which Tales already labels "Hearth put this together", so nothing here
           is ever read back to the user in their own voice. */
        const composed = `${senderLabel(item)} wrote: “${line.slice(0, 300)}”`;
        candidates.journal.push({
          kind: external.PROPOSAL_KIND.JOURNAL,
          certainty: hedged ? external.CERTAINTY.AMBIGUOUS : external.CERTAINTY.EXPLICIT,
          personId, personName,
          summary: `${day} — ${line.slice(0, 160)}`,
          mutation: { type: 'journal_entry', day, text: composed },
          evidence: { rule: 'lived_event', quote: line }
        });
        continue;
      }

      /* An obligation. Only ever read out of a message somebody sent *to* the user. */
      if (!fromUser && (REPORTED_PROMISE_CUE.test(line) || REQUEST_CUE.test(line))) {
        const reported = REPORTED_PROMISE_CUE.test(line);
        /* A deadline only when the message gave one, and only when it is shaped like a
           deadline — a date after "by" or "before", or a plain today/tomorrow/weekday. A date
           mentioned for any other reason is not a due date, and inventing one from it would
           make Hearth wrong about when something is owed. */
        const deadlineShaped = anchor && (
          /\b(by|before|due|no later than)\b/i.test(line) || anchor.kind === 'relative' || anchor.kind === 'weekday'
        );
        const resolved = deadlineShaped ? resolveInstant(anchor, clock, anchorAt, { direction: 'forward' }) : null;
        /* A date-only deadline is owed by the end of that day rather than at the midnight that
           starts it. "By Friday" is not "by one minute past Thursday". */
        const dueAt = resolved === null ? null : (clock ? resolved : startOfDay(resolved) + DAY_MS - 1);
        candidates.commitment.push({
          kind: external.PROPOSAL_KIND.COMMITMENT,
          certainty: hedged ? external.CERTAINTY.AMBIGUOUS : external.CERTAINTY.EXPLICIT,
          personId, personName,
          summary: dueAt === null
            ? line.slice(0, 200)
            : `${line.slice(0, 160)} — by ${new Date(dueAt).toLocaleDateString()}`,
          mutation: {
            type: 'commitment',
            text: line.slice(0, 400),
            /* `promise` is reserved for the user having actually said they would do it, which
               only the reported-promise cue establishes. A request from somebody else is
               Hearth's own bookkeeping about something outstanding — a `follow_up` — and it
               names nobody as owed, because the user has not agreed to anything yet and
               Hearth must never manufacture an obligation to another person. */
            kind: reported ? 'promise' : 'follow_up',
            owedToPersonId: reported ? personId : null,
            dueAt,
            completionEffect: completionEffectFor(line)
          },
          evidence: { rule: reported ? 'reported_promise' : 'request', quote: line }
        });
        continue;
      }

      /* A plan. A cue plus a date plus a clock is a time somebody is claiming; anything less
         is a wish, and a wish is held as one.

         The cue may sit in the subject rather than in the sentence naming the time — "Dinner"
         above "How about September 10 at 6 PM?" is how people actually write. A subject still
         arranges nothing on its own: it only lets a sentence that already carries both a date
         and a clock be read as being about the thing the message is about. */
      if (PLAN_CUE.test(line) || (planningSubject && clock && anchor)) {
        const startDate = resolveInstant(anchor, clock, anchorAt, { direction: 'forward' });
        const explicit = !hedged && !!clock && !!anchor && startDate !== null;
        const title = titleFrom(item.subject, line);
        candidates.plan.push({
          kind: external.PROPOSAL_KIND.PLAN,
          certainty: explicit ? external.CERTAINTY.EXPLICIT : external.CERTAINTY.AMBIGUOUS,
          personId, personName,
          summary: explicit
            ? `${title} — ${new Date(startDate).toLocaleString()}`
            : `${title} — no settled time in the message`,
          mutation: {
            type: 'occurrence',
            title,
            startDate: explicit ? startDate : null,
            participantIds: personId ? [personId] : [],
            /* A plan Hearth read somewhere else is a draft, exactly like one the agent
               proposes. Draft plans write nothing outward and reach no calendar; committing
               one stays the user's own act in Tending, through the review it always had. */
            lifecycleStatus: 'draft'
          },
          evidence: { rule: explicit ? 'plan_dated_time' : 'plan_without_settled_time', quote: line }
        });
        continue;
      }

      /* Something durable about the sender, in their own words. */
      if (!fromUser && (LIFE_EVENT_CUE.test(line) || NEW_ROLE_CUE.test(line) || PREFERENCE_CUE.test(line))) {
        const preference = PREFERENCE_CUE.test(line) && !LIFE_EVENT_CUE.test(line) && !NEW_ROLE_CUE.test(line);
        const noteKind = preference ? 'preference' : 'life_event';
        const dated = !preference && anchor ? resolveInstant(anchor, null, anchorAt, { direction: 'forward' }) : null;
        candidates.person_context.push({
          kind: external.PROPOSAL_KIND.PERSON_CONTEXT,
          /* Hedged, and it is still a claim somebody made about their own life — but Hearth
             holds it as noticed rather than as true, the same way life context distinguishes
             a stated fact from an uncertain one. */
          certainty: hedged ? external.CERTAINTY.AMBIGUOUS : external.CERTAINTY.EXPLICIT,
          personId, personName,
          summary: line.slice(0, 200),
          mutation: {
            type: 'life_context_note',
            kind: noteKind,
            personIds: personId ? [personId] : [],
            text: line.slice(0, 400),
            occurredOn: dated === null ? null : dayString(dated)
          },
          evidence: { rule: preference ? 'stated_preference' : 'stated_life_event', quote: line }
        });
      }
    }

    /* One message, one dinner.

       A settled time anywhere in the message answers every loose mention of the same thing in
       it, so the vague readings are dropped rather than offered alongside the exact one. Two
       proposals for one evening is the failure a person actually notices, and it is the one
       that makes a review list feel like software rather than help. Kinds that are genuinely
       plural — two separate requests, two separate facts — keep all of theirs. */
    const settled = candidates.plan.filter(one => one.certainty === external.CERTAINTY.EXPLICIT);
    const plans = settled.length ? settled : candidates.plan.slice(0, 1);

    const drafts = [];
    const seen = new Set();
    for (const draft of [...plans, ...candidates.commitment, ...candidates.person_context, ...candidates.journal]) {
      const token = `${draft.kind}|${JSON.stringify(draft.mutation)}`;
      if (seen.has(token)) continue;
      seen.add(token);
      drafts.push(draft);
      if (drafts.length >= MAX_PROPOSALS_PER_ITEM) break;
    }

    return {
      ok: true,
      itemId: item.id,
      person: person ? { personId, name: personName, via: person.via || null } : null,
      /* Stated rather than implied, so a caller can tell "Hearth could not place the sender"
         from "Hearth placed them and found nothing worth proposing". */
      senderResolved: personId !== null,
      proposals: drafts
    };
  }

  return Object.freeze({
    MAX_PROPOSALS_PER_ITEM, HEDGES, PLAN_CUE, REQUEST_CUE, REPORTED_PROMISE_CUE, LIVED_EVENT_CUE,
    sentences, clockTime, dateAnchor, resolveInstant, titleFrom, completionEffectFor,
    interpret
  });
});
