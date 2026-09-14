/* How Tending lays out one day: what is for today, what is coming up, and whether the day is
   quiet.

   Not a second attention engine. `attention.js` decides what deserves attention and in what
   order, and this file never ranks, promotes or suppresses anything it is handed. It answers
   a smaller question the screen has to answer and attention deliberately does not: of the
   things already worth attention, which belong to *today* — something dated today, something
   waiting for the user's answer — and which are simply ahead.

   Before this, Tending drew its plans first and its rows second, so a promise due in an hour
   sat under "Also this week" beneath a dinner on Friday, and an undated "I should catch up
   with Jake" could be the largest thing on the screen on a morning that held a plan that
   evening. The order attention computed was right; the page threw it away.

   Three rules carry the layout, and each is a statement about capacity rather than about
   importance:

   - **Today holds at most three things.** A fourth is not hidden; it leads "Coming up". A day
     with nine things in it is still shown as three, because a screen that shows everything
     is a list to work through, and Tending is not one.
   - **An open intention may take one of those places, never more.** "You wanted to catch up
     with James" is the user's own word and worth a place when the day has room. Three of them
     would be a to-do list wearing the user's sentences.
   - **Nothing dated later than today is for today**, however high attention ranked it. A plan
     on Thursday is real and is shown — under "Coming up", where it does not ask for anything.

   A day with nothing for today is `quiet`. That is a successful state, not an empty one, and
   nothing here reaches for something to fill it. */
(function installTendingDay(root, factory) {
  const api = factory();
  if (root) root.HearthTendingDay = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function tendingDayFactory() {
  'use strict';

  const TODAY_LIMIT = 3;
  const INTENTION_LIMIT = 1;

  /* Bands that mean "today" to a person. `overdue` is here because a promise that was due this
     morning is still something for today — and attention already refuses to call anything
     undated overdue, so nothing arrives in this band without a date the user gave. */
  const TODAY_BANDS = Object.freeze(new Set(['overdue', 'today']));

  /* Sources that are a question waiting for the user rather than a thing on a date. Asked
     today because an answer is what they need, whatever day they are about. */
  const QUESTION_SOURCES = Object.freeze(new Set(['occurrence_outcome', 'proposal']));

  const REASON = Object.freeze({
    DATED_TODAY: 'dated_today',
    QUESTION: 'question',
    INTENTION: 'intention',
    AHEAD: 'ahead'
  });

  const finite = value => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

  const byPressing = (a, b) =>
    b.priority - a.priority
    || (a.when === null ? 1 : b.when === null ? -1 : a.when - b.when)
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

  const bySoonest = (a, b) =>
    (a.when === null ? (b.when === null ? 0 : 1) : b.when === null ? -1 : a.when - b.when)
    || b.priority - a.priority
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

  /* `plans` are the open plans Tending draws as cards, reduced to what the layout needs:
     `{ id, occurrenceId, start, phase }`. `items` is attention's `surfaced()` output, cards
     and rows alike. `questionPriority` is the weight a plan asking "how did it go?" carries —
     attention's own weight for the same question about a plan no card holds, passed in so the
     two can never drift apart. */
  function composeDay({ plans = [], items = [], questionPriority = 50, todayLimit = TODAY_LIMIT, intentionLimit = INTENTION_LIMIT } = {}) {
    const entries = [];
    const seen = new Set();
    const planOccurrences = new Set();

    const itemsByOccurrence = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (item && item.source === 'occurrence') itemsByOccurrence.set(String(item.sourceId), item);
    }

    for (const plan of Array.isArray(plans) ? plans : []) {
      if (!plan || plan.id === null || plan.id === undefined) continue;
      const key = `plan:${plan.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const occurrenceId = plan.occurrenceId === null || plan.occurrenceId === undefined ? null : String(plan.occurrenceId);
      if (occurrenceId) planOccurrences.add(occurrenceId);
      const item = occurrenceId ? itemsByOccurrence.get(occurrenceId) || null : null;
      const when = finite(plan.start);
      let reason = REASON.AHEAD;
      let priority = item ? item.priority : 0;
      /* An evening whose time has come asks how it went on its own card, and that question is
         for today whichever day the evening was. */
      if (plan.phase === 'after') { reason = REASON.QUESTION; priority = questionPriority; }
      else if (item && TODAY_BANDS.has(item.band)) reason = REASON.DATED_TODAY;
      entries.push({ key, type: 'plan', planId: String(plan.id), occurrenceId, item, when, priority, reason });
    }

    for (const item of Array.isArray(items) ? items : []) {
      if (!item || !item.id) continue;
      // A card is a plan's to draw, and a plan above has already drawn it.
      if (item.presentation === 'card') continue;
      if (item.source === 'occurrence' && planOccurrences.has(String(item.sourceId))) continue;
      const key = `item:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const when = finite(item.when);
      let reason = REASON.AHEAD;
      if (QUESTION_SOURCES.has(item.source)) reason = REASON.QUESTION;
      else if (item.source === 'commitment' && item.kind === 'follow_up') reason = REASON.QUESTION;
      else if (item.source === 'journal_invitation') reason = REASON.AHEAD;
      else if (TODAY_BANDS.has(item.band)) reason = REASON.DATED_TODAY;
      else if (item.source === 'commitment' && item.band === 'open' && (item.kind === 'promise' || item.kind === 'intention')) reason = REASON.INTENTION;
      entries.push({ key, type: 'item', item, when, priority: Number(item.priority) || 0, reason });
    }

    const candidates = entries.filter(entry => entry.reason !== REASON.AHEAD).sort(byPressing);
    const today = [];
    const overflow = [];
    let intentions = 0;
    for (const entry of candidates) {
      const isIntention = entry.reason === REASON.INTENTION;
      if (today.length >= Math.max(0, todayLimit) || (isIntention && intentions >= Math.max(0, intentionLimit))) {
        overflow.push(entry);
        continue;
      }
      if (isIntention) intentions += 1;
      today.push(entry);
    }
    const ahead = entries.filter(entry => entry.reason === REASON.AHEAD).sort(bySoonest);

    return Object.freeze({
      today: Object.freeze(today.map(Object.freeze)),
      later: Object.freeze([...overflow, ...ahead].map(Object.freeze)),
      quiet: today.length === 0
    });
  }

  return Object.freeze({ TODAY_LIMIT, INTENTION_LIMIT, REASON, composeDay });
});
