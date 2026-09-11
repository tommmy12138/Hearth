/* What deserves the user's attention now, and what Hearth is allowed to do about it.

   Everything before this file answered a question somebody asked. Tending composed plans,
   ripe commitments and noticed opportunities into one list; the Journal held days; Phase 08
   read an email into proposals and then left them sitting in a store with no way for anyone
   to see them. Five capabilities, five ideas of what mattered, and no single answer to the
   only question Tending actually asks:

       What deserves my attention today?

   This file is that answer, and it is deliberately one answer rather than five. The
   alternative — a notification rule inside the commitment code, another inside the proposal
   code, a third for the Journal — is how a calm product becomes a noisy one: nothing is
   individually unreasonable and the sum is unbearable, because no single place ever holds
   the total.

   Four properties carry the design, and each is a boundary rather than a feature.

   **It derives; it does not duplicate.** An attention item is a projection over canonical
   state, the way `opportunity.js` is. Nothing here is written when a commitment is made or a
   proposal arrives, nothing has to be kept in step, and deleting the record deletes the
   item. Recomputation is therefore idempotent by construction rather than by bookkeeping,
   which is what makes it safe to run on every render and every app launch.

   **The only thing persisted is what the user told us.** A dismissal, a delivery, a viewing.
   None of those can be recomputed from canonical state, because none of them is a fact about
   the user's life — they are facts about this conversation between them and Hearth. One
   store, three small ledgers, and nothing else survives a reload.

   **Priority is arithmetic, not judgment.** A frozen table of numbers decides the order, and
   every term in it is a fact about the record and the clock. No model is asked whether to
   interrupt somebody. A language model may one day phrase an item; it may never promote one,
   for the same reason it may never promote an opportunity.

   **Reaching somebody who is not asking is a narrower permission than showing them
   something.** Tending is a surface the user opened. A notification is not. So the set of
   sources that may become a notification is smaller than the set that may reach Tending, it
   is frozen, and `opportunity` is deliberately absent from it — the decision of 2026-08-24
   that noticing may reach Tending and no further, kept intact now that a delivery seam
   finally exists to violate it. */
(function installAttention(root, factory) {
  const api = factory();
  if (root) {
    root.HearthAttentionModel = api;
    /* One store per device, built here rather than by whoever writes to it — the same
       reasoning as life context, the Journal and the proposal store. Two stores over one key
       would each hold their own copy of the user's dismissals and quietly overwrite the
       other's, which would look exactly like "not now" not working. */
    if (!root.HearthAttentionState && root.localStorage) {
      try {
        root.HearthAttentionState = api.createAttentionStore({
          storage: {
            read(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
            write(key, value) {
              if (typeof root.hearthSafeSet === 'function') return root.hearthSafeSet(key, value) !== false;
              try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
            }
          }
        });
      } catch (e) { /* no storage: attention still computes, and nothing is remembered */ }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function attentionFactory() {
  'use strict';

  const STORAGE_KEY = 'hearth_attention_v1';
  const SCHEMA_VERSION = 1;

  /* Where an attention item can come from. Six, and each names a canonical Hearth record
     rather than a screen — an item knows it came from a commitment, never that it came from
     "the Tending list".

     `occurrence_outcome` is the same record as `occurrence`, asked a different question at a
     different time: before a plan's end, it is something on the day; after it, it is a thing
     nobody has said happened. The two never describe one plan at once. */
  const SOURCE = Object.freeze({
    COMMITMENT: 'commitment',
    OCCURRENCE: 'occurrence',
    OCCURRENCE_OUTCOME: 'occurrence_outcome',
    OPPORTUNITY: 'opportunity',
    PROPOSAL: 'proposal',
    JOURNAL_INVITATION: 'journal_invitation'
  });
  const SOURCE_VALUES = Object.freeze(Object.values(SOURCE));

  /* Which of those may reach somebody who did not open Hearth.

     `opportunity` is absent on purpose and its absence is the enforcement, exactly as the
     missing NOTIFY value is the enforcement in `opportunity.js`. Something Hearth merely
     noticed is not asking for anything, and waking a person for it would be Hearth deciding
     that a fact it was told once outranks whatever they were doing.

     `occurrence` is absent for a different and duller reason: the gentle-reminder queue in
     js/app.js has sent a reminder before a confirmed plan since long before this file, and a
     second one derived from here would be the same plan said twice.

     `occurrence_outcome` is absent because nothing about it is time-sensitive. Whether last
     Tuesday's dinner happened is worth asking when the user is already looking at Tending,
     and never worth lighting up a phone for. */
  const NOTIFIABLE = Object.freeze(new Set([
    SOURCE.COMMITMENT, SOURCE.PROPOSAL, SOURCE.JOURNAL_INVITATION
  ]));

  /* How close a thing is, in the only terms a person actually uses. Bands rather than a
     continuous urgency, because "in 40 hours" is not a feeling anyone has and every product
     that tried to render one ended up shouting. */
  const BAND = Object.freeze({
    OVERDUE: 'overdue',
    TODAY: 'today',
    SOON: 'soon',      // tomorrow
    AHEAD: 'ahead',    // later than tomorrow, still inside the horizon
    OPEN: 'open'       // nothing anchors it to a time
  });

  /* The whole of prioritisation, in two frozen tables and two adjustments.

     Deliberately legible: anyone can read these numbers and predict the order, which is the
     property that matters most in a system whose job is deciding when to interrupt somebody.
     A scoring function nobody can hold in their head is a scoring function nobody can be held
     to. The bases encode one claim — a thing the user themselves said they would do outranks
     a thing Hearth read somewhere, which outranks a thing Hearth merely noticed. */
  /* A question about a plan that went by sits under everything that is asking for something
     now — a promise, today's evening, an email waiting on an answer — and above what Hearth
     merely noticed, because it is about a plan the user made rather than a fact it was told.
     It is never banded by its date (see `outcomeCandidates`), so nothing can push it higher. */
  const BASE_PRIORITY = Object.freeze({
    [SOURCE.COMMITMENT]: 100,
    [SOURCE.OCCURRENCE]: 80,
    [SOURCE.PROPOSAL]: 70,
    [SOURCE.OCCURRENCE_OUTCOME]: 50,
    [SOURCE.OPPORTUNITY]: 40,
    [SOURCE.JOURNAL_INVITATION]: 20
  });
  const BAND_PRIORITY = Object.freeze({
    [BAND.OVERDUE]: 60,
    [BAND.TODAY]: 40,
    [BAND.SOON]: 15,
    [BAND.AHEAD]: 0,
    [BAND.OPEN]: 0
  });
  /* The user's own word, told to a person or to themselves, against Hearth's bookkeeping
     note that an outreach happened. Both are commitments; only one of them was a decision. */
  const OWN_WORD_BONUS = 10;
  /* A gentle decay so that something already seen yields to something new of equal weight.
     Small on purpose: seeing a promise does not make it less owed. */
  const SEEN_PENALTY = 5;

  /* Twelve hours, matching COMMITMENT_LEAD_MS in js/app.js. Tending has decided for a long
     time that a promise becomes worth showing half a day before it is owed, and attention
     inheriting a different number would mean the row and the brief disagreed about the same
     promise on the same morning. */
  const COMMITMENT_LEAD_MS = 12 * 3600000;
  /* How far ahead a dated thing is worth surfacing at all. A week: long enough that Friday is
     visible on Monday, short enough that a dinner three weeks out is not sitting on the screen
     for three weeks pretending to need something. */
  const HORIZON_DAYS = 7;
  /* How long after its end a plan is still worth asking about. A fortnight — the time a plan
     card already stays in Tending after its evening (PLAN_FADE_DAYS in js/app.js, which
     passes it in), because the same question about the same kind of evening should not last
     a different length of time depending on which door the plan came in by. After that
     "Went by" on the person's page is the honest record, and the question stops taking a
     place something current could have. Nothing is closed or changed when it leaves. */
  const OUTCOME_WINDOW_DAYS = 14;
  /* And never more than two of those questions at once. A week with four dinners in it would
     otherwise put four "did it happen?" rows down the screen, which is a checklist — the one
     shape Tending must never take. Answering one brings the next. */
  const OUTCOME_QUESTION_LIMIT = 2;

  /* The hours of the day Hearth behaves differently in. Only two of these change any
     behaviour — the morning brief and the evening invitation — and they are named rather
     than inlined so a test can state which one it is standing in. */
  const MORNING_HOUR = 5;
  const DAY_HOUR = 12;
  const EVENING_HOUR = 17;
  const NIGHT_HOUR = 22;
  const DAYPART = Object.freeze({ MORNING: 'morning', DAY: 'day', EVENING: 'evening', NIGHT: 'night' });

  /* When the two composed things are said, if they are said at all. The brief lands after the
     quiet hours end at 08:00; the Journal invitation lands at 20:00, before they begin again
     at 21:00 — an end-of-day invitation pushed out of quiet hours would arrive the following
     morning, asking about a day that had already finished. */
  const BRIEF_NOTIFICATION_HOUR = 8;
  const JOURNAL_NOTIFICATION_HOUR = 20;

  /* What the morning brief will bother saying, and how much of it. Four is a glance; a fifth
     line is a list, and a list is something the user has to work through. The floor keeps the
     brief from padding a quiet day with the least important thing Hearth could find. */
  const BRIEF_LIMIT = 4;
  const BRIEF_FLOOR = 40;

  /* How much the ledgers may remember. Dismissals are the user's answers and are kept longest;
     deliveries and viewings age out, because a notification sent six weeks ago is not a fact
     anybody needs and the store should not grow without end. */
  const LEDGER_CAP = 400;
  const LEDGER_MAX_AGE_MS = 45 * 86400000;

  /* `Number(null)` is 0 and `Number('')` is 0, and 0 is a finite timestamp — the first day of
     1970. Left unguarded that makes every undated commitment overdue by fifty-six years and
     sorts it above everything real, which is exactly the sort of confident wrongness that
     makes a person stop trusting the rest of the screen. Absence is absence here. */
  const finite = (value, fallback = null) =>
    (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
      ? fallback : Number(value));
  const text = (value, max) => String(value === null || value === undefined ? '' : value).trim().slice(0, max);

  const hash = value => {
    let h = 2166136261;
    for (const character of String(value === null || value === undefined ? '' : value)) {
      h ^= character.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  const startOfDay = at => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const atHour = (at, hour) => { const d = new Date(at); d.setHours(hour, 0, 0, 0); return d.getTime(); };
  const dayOf = at => {
    const d = new Date(at);
    if (!Number.isFinite(d.getTime())) return null;
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  function daypart(at) {
    const hour = new Date(at).getHours();
    if (hour >= NIGHT_HOUR || hour < MORNING_HOUR) return DAYPART.NIGHT;
    if (hour < DAY_HOUR) return DAYPART.MORNING;
    if (hour < EVENING_HOUR) return DAYPART.DAY;
    return DAYPART.EVENING;
  }

  /* Which band a moment falls in, measured in whole local days rather than in elapsed hours.
     A dinner at 7pm tonight and a promise owed at 9am tonight are both "today" to the person
     living the day, however many hours separate them from now. */
  function bandFor(when, at) {
    if (when === null) return BAND.OPEN;
    const today = startOfDay(at);
    if (when < today) return BAND.OVERDUE;
    const days = Math.floor((startOfDay(when) - today) / 86400000);
    if (days <= 0) return when < at ? BAND.OVERDUE : BAND.TODAY;
    if (days === 1) return BAND.SOON;
    return BAND.AHEAD;
  }

  const firstNameOf = name => String(name || '').trim().split(/\s+/)[0] || 'them';

  /* Does this line already say who it is with?

     Titles people write almost always name the person — "Choir recital with Nadia", "Walk
     with Tobias" — and a surface that appends the name again produces "Walk with Tobias with
     Tobias". One duplicated name is enough to make an entire screen read as generated rather
     than as somebody's own words handed back to them. */
  const namesTitleUses = (title, person) => {
    const haystack = ` ${String(title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    return [person && person.name, firstNameOf(person && person.name)]
      .map(value => String(value || '').trim().toLowerCase())
      .filter(value => value && value !== 'them')
      .some(value => haystack.includes(` ${value.replace(/[^\p{L}\p{N}]+/gu, ' ')} `));
  };

  /* ── The one persisted thing ────────────────────────────────────────────────────────────

     Three ledgers, and none of them is a fact about the user's life. A dismissal is their
     answer to a question; a delivery is what this device has already said out loud; a viewing
     is what they have already had in front of them. Everything else on an attention item is
     recomputed, every time, from the records that actually hold the truth. */
  function createAttentionStore({ storage, now = Date.now, storageKey = STORAGE_KEY } = {}) {
    if (!storage || typeof storage.read !== 'function' || typeof storage.write !== 'function') {
      throw new Error('createAttentionStore requires a storage adapter with read and write');
    }

    let state = null;

    const normalizeDecision = raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const id = text(raw.id, 200);
      if (!id) return null;
      return { id, materialKey: text(raw.materialKey, 40), at: finite(raw.at, 0) || 0 };
    };
    const normalizeSeen = raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const id = text(raw.id, 200);
      if (!id) return null;
      return { id, at: finite(raw.at, 0) || 0 };
    };

    function load() {
      if (state) return state;
      let parsed = null;
      try { parsed = JSON.parse(storage.read(storageKey) || 'null'); } catch (e) { parsed = null; }
      const valid = !!parsed && parsed.version === SCHEMA_VERSION
        && Array.isArray(parsed.dismissed) && Array.isArray(parsed.notified) && Array.isArray(parsed.seen);
      state = valid
        ? {
            dismissed: parsed.dismissed.map(normalizeDecision).filter(Boolean),
            notified: parsed.notified.map(normalizeDecision).filter(Boolean),
            seen: parsed.seen.map(normalizeSeen).filter(Boolean)
          }
        : { dismissed: [], notified: [], seen: [] };
      return state;
    }

    /* Bounded on every write. A dismissal outlives a delivery because it is an answer rather
       than a receipt: forgetting that somebody said no means asking them again, which is the
       precise failure this whole file exists to avoid. */
    function prune(next) {
      const cutoff = now() - LEDGER_MAX_AGE_MS;
      const newestFirst = list => list.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
      return {
        dismissed: newestFirst(next.dismissed).slice(0, LEDGER_CAP),
        notified: newestFirst(next.notified).filter(entry => entry.at >= cutoff).slice(0, LEDGER_CAP),
        seen: newestFirst(next.seen).filter(entry => entry.at >= cutoff).slice(0, LEDGER_CAP)
      };
    }

    function commit(next) {
      const pruned = prune(next);
      const payload = JSON.stringify({ version: SCHEMA_VERSION, ...pruned });
      if (!storage.write(storageKey, payload)) return false;
      state = pruned;
      return true;
    }

    const replace = (list, entry) => [entry, ...list.filter(item => item.id !== entry.id)];

    function dismiss(id, materialKey = '') {
      const key = text(id, 200);
      if (!key) return { ok: false, reason: 'invalid_id' };
      const current = load();
      const entry = { id: key, materialKey: text(materialKey, 40), at: now() };
      if (!commit({ ...current, dismissed: replace(current.dismissed, entry) })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, dismissal: entry };
    }

    /* Undoing a dismissal, because Hearth will be wrong often enough that correction has to be
       an ordinary operation rather than a settings screen. */
    function restore(id) {
      const key = text(id, 200);
      const current = load();
      if (!current.dismissed.some(entry => entry.id === key)) return { ok: true, missing: true };
      if (!commit({ ...current, dismissed: current.dismissed.filter(entry => entry.id !== key) })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true };
    }

    function markNotified(id, materialKey = '') {
      const key = text(id, 200);
      if (!key) return { ok: false, reason: 'invalid_id' };
      const current = load();
      const entry = { id: key, materialKey: text(materialKey, 40), at: now() };
      if (!commit({ ...current, notified: replace(current.notified, entry) })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, delivery: entry };
    }

    /* Recorded in one write rather than one per item, because this is called on every render
       of Tending and a write per row would be a write per row. */
    function markSeen(ids = []) {
      const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(id => text(id, 200)).filter(Boolean))];
      if (!wanted.length) return { ok: true, marked: 0 };
      const current = load();
      const already = new Set(current.seen.map(entry => entry.id));
      const fresh = wanted.filter(id => !already.has(id));
      if (!fresh.length) return { ok: true, marked: 0 };
      const at = now();
      if (!commit({ ...current, seen: [...fresh.map(id => ({ id, at })), ...current.seen] })) {
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, marked: fresh.length };
    }

    const reload = () => { state = null; const current = load(); return current.dismissed.length + current.notified.length + current.seen.length; };

    return Object.freeze({
      storageKey, version: SCHEMA_VERSION,
      dismissed: () => load().dismissed.slice(),
      notified: () => load().notified.slice(),
      seen: () => load().seen.slice(),
      dismiss, restore, markNotified, markSeen, reload,
      all: () => ({ ...load() })
    });
  }

  /* ── The projection ─────────────────────────────────────────────────────────────────────

     Every port is a store that already exists. Nothing here creates a second copy of
     anything, and every one of them is optional: a build with no proposal store simply has
     one fewer source, rather than an attention layer that fails to compute. */
  function createAttentionProjection({
    store = null,               // the ledgers above; without one nothing is remembered
    getPeople = () => [],
    getCommitments = () => [],
    getOccurrences = () => null,   // the occurrence store, for `scheduled()`
    opportunities = null,          // an opportunity projection, for `surfaced()`
    proposals = null,              // the external-context runtime or store, for `pending()`
    journalEntries = null,         // the Journal store, for `forDay()`
    hasPlanCard = () => false,     // does Tending already show this occurrence as a plan card?
    /* Whether the message behind an item can actually be answered from here.

       Off by default, which is the important half: a build with no reply runtime offers
       Reply on nothing, and a row cannot grow an action whose machinery is absent. Only
       proposal-backed items are ever asked, because only they came from a conversation —
       a promise and an unwritten day are not things anybody can be replied to. */
    canReply = () => false,
    now = Date.now,
    commitmentLeadMs = COMMITMENT_LEAD_MS,
    horizonDays = HORIZON_DAYS,
    outcomeWindowDays = OUTCOME_WINDOW_DAYS
  } = {}) {

    const roster = () => (safely(getPeople, []) || []).filter(person => person && !person.archived);
    const personById = id => roster().find(person => String(person.id) === String(id)) || null;

    function safely(read, fallback) {
      try { const value = read(); return value === undefined || value === null ? fallback : value; }
      catch (e) { return fallback; }
    }

    const dismissals = () => {
      const map = new Map();
      for (const entry of store ? safely(() => store.dismissed(), []) : []) map.set(entry.id, entry);
      return map;
    };
    const deliveries = () => {
      const map = new Map();
      for (const entry of store ? safely(() => store.notified(), []) : []) map.set(entry.id, entry);
      return map;
    };
    const viewings = () => {
      const map = new Map();
      for (const entry of store ? safely(() => store.seen(), []) : []) map.set(entry.id, entry);
      return map;
    };

    /* ── Candidate generation, one source at a time ───────────────────────────────────────
       Each of these answers only "does this record deserve to be considered", never "is it
       important" and never "has the user already said no". Ordering and suppression are two
       later passes over the whole set, which is what keeps five sources from each inventing
       their own idea of importance. */

    /* A. What the user said they would do.

       Ripeness is the same twelve hours Tending has always used, and a follow-up is ripe on
       arrival because it asks about something that has already happened. */
    function commitmentCandidates(at) {
      const out = [];
      for (const commitment of safely(getCommitments, []) || []) {
        if (!commitment) continue;
        if (commitment.status !== 'open' && commitment.status !== 'waiting') continue;
        const person = personById(commitment.personId) || personById(commitment.owedToPersonId);
        if (commitment.personId && !person) continue;   // archived, or gone: not for Tending

        const kind = ['promise', 'intention', 'reminder', 'follow_up'].includes(String(commitment.kind))
          ? String(commitment.kind) : 'follow_up';
        /* When it is actually owed, and when it merely got written down. Conflating the two
           made "I should catch up with Jake sometime" — an intention with no date at all —
           read as due the day it was said and overdue every day after, because the fallback
           below was handed to `bandFor` as though the user had named a time. An undated
           intention is BAND.OPEN: Hearth is holding it, nothing is late. Hearth may name the
           load; it may never tell someone they are behind on something they never dated. */
        const owedAt = finite(commitment.dueAt, null);
        /* Ripeness and ordering still fall back to when it was made — a follow-up recorded
           before due dates existed has to sort somewhere — and neither is shown to anyone. */
        const anchor = owedAt ?? finite(commitment.made, null);
        const ripe = kind === 'follow_up' || anchor === null || anchor <= at + commitmentLeadMs;
        if (!ripe) continue;

        const what = text(commitment.text, 200);
        const first = firstNameOf(commitment.personName || person?.name);
        /* Only a promise may ever name the other person as owed. Saying "you told Ali you'd
           call" about a private intention manufactures an obligation to somebody who was
           never told, which the product forbids outright. */
        const headline = kind === 'promise' ? (what ? `You told ${first} you’d ${what}` : `A promise to ${first}`)
          : kind === 'intention' ? (what ? `You wanted to ${what}` : `You wanted to reach out to ${first}`)
          : kind === 'reminder' ? (what || `Something about ${first}`)
            : `How it went with ${first}`;

        out.push({
          source: SOURCE.COMMITMENT,
          sourceId: String(commitment.id),
          materialKey: hash(`${commitment.status}|${anchor}|${what}|${kind}`),
          personId: commitment.personId == null ? null : String(commitment.personId),
          personName: commitment.personName || person?.name || null,
          headline,
          when: owedAt,
          kind,
          ownWord: kind === 'promise' || kind === 'intention',
          evidence: { type: 'commitment', id: String(commitment.id) },
          actions: ['open']
        });
      }
      return out;
    }

    /* B. Something already on the day.

       Bounded by the horizon rather than by a guess about which plans matter, and marked with
       whether Tending already draws it as a plan card — the same occurrence must not become
       both a card and a row, which is the most obvious way this layer could duplicate an
       existing surface. */
    function occurrenceCandidates(at) {
      const store_ = safely(getOccurrences, null);
      if (!store_ || typeof store_.scheduled !== 'function') return [];
      const scheduled = safely(() => store_.scheduled({
        from: startOfDay(at), to: startOfDay(at) + (horizonDays + 1) * 86400000 - 1, limit: 50
      }), []) || [];

      const out = [];
      for (const occurrence of scheduled) {
        if (!occurrence) continue;
        /* Over is not on the day any more. "Happening today" beside a lunch that finished at
           two is untrue by three, and from its end the plan is a different question —
           `outcomeCandidates` below asks it. */
        if (typeof store_.hasEnded === 'function' && safely(() => store_.hasEnded(occurrence), false)) continue;
        const participants = (occurrence.participantIds || []).map(String);
        const person = participants.map(personById).find(Boolean) || null;
        if (participants.length && !person) continue;   // only archived people left on it

        const title = text(occurrence.title, 160) || 'Time together';
        const first = person ? firstNameOf(person.name) : null;
        out.push({
          source: SOURCE.OCCURRENCE,
          sourceId: String(occurrence.id),
          materialKey: hash(`${occurrence.startDate}|${occurrence.lifecycleStatus}|${title}`),
          personId: person ? String(person.id) : null,
          personName: person ? person.name : null,
          headline: first && !namesTitleUses(title, person) ? `${title} with ${first}` : title,
          when: finite(occurrence.startDate, null),
          /* A card is a surface Tending already owns. Saying it again as a row would be the
             same dinner twice on one screen. */
          presentation: safely(() => hasPlanCard(occurrence), false) ? 'card' : 'row',
          external: occurrence.provenance?.sourceType === 'external',
          evidence: { type: 'occurrence', id: String(occurrence.id) },
          actions: ['open']
        });
      }
      return out;
    }

    /* C. Something Hearth was told once, whose date has come close.

       The opportunity projection already decides this — expiry, supersession, and whether the
       user is visibly already acting on it. Asking it for `surfaced()` rather than
       re-deciding here is what keeps the row on Tending and the item in the brief from ever
       disagreeing about the same fact. */
    function opportunityCandidates() {
      if (!opportunities || typeof opportunities.surfaced !== 'function') return [];
      const noticed = safely(() => opportunities.surfaced({ limit: 5 }), []) || [];
      return noticed.map(candidate => ({
        source: SOURCE.OPPORTUNITY,
        sourceId: String(candidate.id),
        materialKey: hash(`${candidate.id}|${candidate.date}`),
        personId: candidate.subject?.personId ? String(candidate.subject.personId) : null,
        personName: candidate.subject?.name || null,
        /* The user's own fact, handed back with its date. Not a summary, and not a suggestion
           about what to do — that stays theirs. */
        headline: `${firstNameOf(candidate.subject?.name)} — ${text(candidate.text, 200)}`,
        when: finite(candidate.relevantUntil, null),
        /* The horizon below does not apply. `opportunity.js` already decided this — three
           weeks of lead, expiry, supersession, and whether the user is visibly acting on it
           — and re-deciding it here with a shorter window would mean the row on Tending and
           the projection behind it disagreeing about the same fact, which is the exact
           failure this file was built to end. One layer owns one question. */
        horizonExempt: true,
        evidence: { type: 'life_context', id: String(candidate.evidence?.[0]?.id || candidate.id) },
        actions: ['open']
      }));
    }

    /* D. Something an outside message said, which nobody has answered yet.

       Phase 08 built the whole pipeline and deliberately left this question open: where does
       a person actually see these. Here — and accepting one goes back through Phase 08's own
       gate, never around it. An ambiguous reading is surfaced too, because "Hearth thinks it
       read something and is not sure" is worth seeing, but it carries no accept action and
       the store would refuse one anyway. */
    function proposalCandidates() {
      if (!proposals || typeof proposals.pending !== 'function') return [];
      const held = safely(() => proposals.pending({ limit: 25 }), []) || [];
      return held.map(proposal => {
        const person = personById(proposal.personId);
        const who = proposal.personName || person?.name || null;
        const quote = text(proposal.evidence?.quote, 180);
        const acceptable = proposal.acceptable === true;
        /* Answering the message and accepting the reading are different acts, and an item
           can offer either, both, or neither. A vague "are we still good for Thursday?" is
           not an acceptable reading and is very much a replyable one. */
        const replyable = safely(() => canReply({
          provider: proposal.provider,
          sourceId: proposal.sourceId,
          threadId: proposal.threadId,
          personId: proposal.personId
        }), false) === true;
        return {
          source: SOURCE.PROPOSAL,
          sourceId: String(proposal.id),
          materialKey: hash(`${proposal.dedupeKey}|${proposal.status}`),
          personId: proposal.personId == null ? null : String(proposal.personId),
          personName: who,
          headline: quote
            ? (who ? `${firstNameOf(who)} wrote: “${quote}”` : `An email said: “${quote}”`)
            : text(proposal.summary, 200),
          when: proposalWhen(proposal),
          proposalKind: proposal.kind,
          acceptable,
          replyable,
          /* Only an acceptable reading offers a yes, and only a resolvable conversation
             offers a reply. Offering either where it would be refused is a button that
             lies. */
          actions: [...(acceptable ? ['accept'] : []), ...(replyable ? ['reply'] : []), 'dismiss'],
          evidence: { type: 'external_proposal', id: String(proposal.id) }
        };
      });
    }

    /* What a proposal is *about*, when it is about a time at all. Read from the mutation it
       would make rather than from when the email arrived, so a dinner next Thursday sorts as
       next Thursday. */
    function proposalWhen(proposal) {
      const mutation = proposal.mutation || {};
      return finite(mutation.startDate, null) ?? finite(mutation.dueAt, null);
    }

    /* E. The end of a day, offered rather than assumed.

       Day-scoped by identity, which is the whole of its suppression: dismissing tonight's
       invitation dismisses `journal_invitation:2026-09-09` and tomorrow asks a different
       question with a different id. No same-day counter, no reset job, nothing to get wrong.

       Nothing is composed by showing this. Phase 07 was explicit that Hearth does not write
       the user's day for them, and this is an invitation to a text field. */
    function journalInvitationCandidates(at) {
      if (!journalEntries || typeof journalEntries.forDay !== 'function') return [];
      if (daypart(at) !== DAYPART.EVENING && daypart(at) !== DAYPART.NIGHT) return [];
      const day = dayOf(at);
      if (!day) return [];
      const written = safely(() => journalEntries.forDay(day), []) || [];
      if (written.length) return [];   // already told Hearth about today: nothing to ask
      return [{
        source: SOURCE.JOURNAL_INVITATION,
        sourceId: day,
        materialKey: hash(day),
        personId: null,
        personName: null,
        headline: 'Wanna tell me about your day?',
        /* No anchor. An invitation is not late and cannot be overdue — it is simply there
           while the evening is, and it sorts below everything that is actually asking. */
        when: null,
        evidence: { type: 'journal_day', id: day },
        actions: ['write', 'dismiss']
      }];
    }

    /* F. A plan whose time is over, and nobody has said whether it happened.

       The store decides which plans those are — over by its own clock, unanswered, not held
       by a plan in Tending — and this decides only which of them are worth asking about now:
       ended inside the window, with somebody on them whose history the answer would change,
       and no more than two at once. A plan nobody is on is still held and still answerable;
       it just changes nobody's history, so it does not take a place here.

       Never banded by its date. The band is how close something is to being owed, and a
       question about an evening that went by is not late for anything — handing its date to
       `bandFor` would call it overdue the morning after, at the highest bonus there is. */
    function outcomeCandidates(at) {
      const store_ = safely(getOccurrences, null);
      if (!store_ || typeof store_.awaitingOutcome !== 'function') return [];
      const windowDays = Number.isFinite(Number(outcomeWindowDays)) && Number(outcomeWindowDays) > 0
        ? Number(outcomeWindowDays) : OUTCOME_WINDOW_DAYS;
      const waiting = safely(() => store_.awaitingOutcome({
        since: at - windowDays * 86400000, limit: 25
      }), []) || [];

      const out = [];
      for (const occurrence of waiting) {
        if (out.length >= OUTCOME_QUESTION_LIMIT) break;
        if (!occurrence) continue;
        // A card already asks "how'd it go?" about its own evening; never a second question.
        if (safely(() => hasPlanCard(occurrence), false)) continue;
        const participants = (occurrence.participantIds || []).map(String);
        const person = participants.map(personById).find(Boolean) || null;
        if (!person) continue;

        const title = text(occurrence.title, 160) || 'Time together';
        out.push({
          source: SOURCE.OCCURRENCE_OUTCOME,
          sourceId: String(occurrence.id),
          materialKey: hash(`${occurrence.startDate}|${occurrence.lifecycleStatus}|${title}`),
          personId: String(person.id),
          personName: person.name,
          /* The plan itself, named as the row before it named it. The question is the row's
             to ask; the item only says which plan it is about. */
          headline: namesTitleUses(title, person) ? title : `${title} with ${firstNameOf(person.name)}`,
          when: finite(occurrence.startDate, null),
          band: BAND.OPEN,
          external: occurrence.provenance?.sourceType === 'external',
          evidence: { type: 'occurrence', id: String(occurrence.id) },
          actions: ['happened', 'did_not_happen']
        });
      }
      return out;
    }

    /* Why Hearth is showing this, in the user's terms.

       Stored provenance and the clock, never a narrative. "From an email Sarah sent you" is
       true because the proposal names its provider and sender; "You told Hearth you'd do this"
       is true because the commitment's kind says so. Nothing here explains reasoning — it
       names the record and the date, which is all Hearth actually knows. */
    function reasonFor(candidate, band) {
      if (candidate.source === SOURCE.COMMITMENT) {
        if (band === BAND.OVERDUE) return 'You meant to do this by now';
        if (band === BAND.TODAY) return 'Due today';
        if (band === BAND.SOON) return 'Due tomorrow';
        if (candidate.kind === 'promise') return 'You told them you would';
        if (candidate.kind === 'intention') return 'You told Hearth you’d do this';
        if (candidate.kind === 'follow_up') return 'You haven’t said how it went';
        return 'You asked to be reminded';
      }
      if (candidate.source === SOURCE.OCCURRENCE) {
        const fromEmail = candidate.external ? ' — from an email' : '';
        if (band === BAND.OVERDUE || band === BAND.TODAY) return `Happening today${fromEmail}`;
        if (band === BAND.SOON) return `Tomorrow${fromEmail}`;
        return `This week${fromEmail}`;
      }
      /* The word the person's page already uses for exactly this state: the date passed and
         nobody said what became of it. Not "missed", not "overdue" — nothing is owed. */
      if (candidate.source === SOURCE.OCCURRENCE_OUTCOME) return candidate.external ? 'Went by — from an email' : 'Went by';
      if (candidate.source === SOURCE.OPPORTUNITY) return 'Coming up';
      if (candidate.source === SOURCE.PROPOSAL) {
        const who = candidate.personName ? firstNameOf(candidate.personName) : null;
        return who ? `From an email ${who} sent you` : 'From an email you were sent';
      }
      return 'The day is winding down';
    }

    /* ── One computation ─────────────────────────────────────────────────────────────────
       Generate, resolve, suppress, score, order. Pure: two calls a millisecond apart over
       unchanged state produce identical output, which is the property that lets this run on
       every render and every launch without producing a second prompt. */
    function compute() {
      const at = now();
      const dismissed = dismissals();
      const seen = viewings();
      const horizon = startOfDay(at) + (horizonDays + 1) * 86400000 - 1;

      const raw = [
        ...commitmentCandidates(at),
        ...occurrenceCandidates(at),
        ...opportunityCandidates(),
        ...proposalCandidates(),
        ...journalInvitationCandidates(at),
        ...outcomeCandidates(at)
      ];

      const byId = new Map();
      for (const candidate of raw) {
        const id = `${candidate.source}:${candidate.sourceId}`;
        /* One item per canonical record, always. Two readings of one commitment are one
           thing needing attention, and the first wins rather than both appearing. */
        if (byId.has(id)) continue;

        // A source may say its date is not a deadline; see `outcomeCandidates`.
        const band = candidate.band || bandFor(candidate.when ?? null, at);
        /* Held rather than surfaced. A dated thing beyond the horizon is real and Hearth is
           still holding it; putting it on the screen for a week would not make it more real. */
        if (!candidate.horizonExempt && candidate.when !== null && candidate.when !== undefined
          && candidate.when > horizon) continue;

        const dismissal = dismissed.get(id);
        /* A dismissal is an answer to a particular version of a question. Reschedule the
           promise or edit the email and the question genuinely changed, so it may be asked
           again; leave it exactly as it was and it stays answered. */
        if (dismissal && dismissal.materialKey === candidate.materialKey) continue;

        const viewed = seen.get(id) || null;
        const priority = (BASE_PRIORITY[candidate.source] || 0)
          + (BAND_PRIORITY[band] || 0)
          + (candidate.ownWord ? OWN_WORD_BONUS : 0)
          - (viewed ? SEEN_PENALTY : 0);

        byId.set(id, Object.freeze({
          id,
          source: candidate.source,
          sourceId: candidate.sourceId,
          materialKey: candidate.materialKey,
          personId: candidate.personId ?? null,
          personName: candidate.personName ?? null,
          headline: candidate.headline,
          reason: reasonFor(candidate, band),
          when: candidate.when ?? null,
          band,
          priority,
          presentation: candidate.presentation || 'row',
          state: viewed ? 'seen' : 'surfaced',
          seenAt: viewed ? viewed.at : null,
          notifiable: NOTIFIABLE.has(candidate.source),
          acceptable: candidate.acceptable === true,
          replyable: candidate.replyable === true,
          proposalKind: candidate.proposalKind || null,
          kind: candidate.kind || null,
          actions: Object.freeze((candidate.actions || []).slice()),
          evidence: Object.freeze({ ...candidate.evidence })
        }));
      }

      /* Highest first, then soonest, then a stable tiebreak on id so a surface that re-renders
         does not reshuffle itself under the user's thumb. */
      return [...byId.values()].sort((a, b) =>
        b.priority - a.priority
        || (a.when === null ? 1 : b.when === null ? -1 : a.when - b.when)
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }

    /* Everything worth attention, ordered. The one function a surface should call. */
    function surfaced({ limit = 25, sources = null, presentation = null } = {}) {
      const wanted = Array.isArray(sources) && sources.length ? new Set(sources) : null;
      return compute()
        .filter(item => !wanted || wanted.has(item.source))
        .filter(item => presentation === null || item.presentation === presentation)
        .slice(0, Math.max(0, limit));
    }

    const find = id => compute().find(item => item.id === String(id)) || null;

    /* ── The morning brief ───────────────────────────────────────────────────────────────

       Not a second engine. It is `surfaced()` with a floor and a cap, which is the entire
       reason it can never disagree with the rows underneath it. The floor is what keeps a
       quiet day quiet: on a morning with nothing but a passing opportunity, the brief has
       nothing to say and says nothing, rather than padding itself to look useful.

       Deliberately no categories. A brief that prints "Commitments: none. Plans: none." every
       morning is a form, and reading a form is work. */
    function brief({ limit = BRIEF_LIMIT, floor = BRIEF_FLOOR } = {}) {
      const at = now();
      const items = compute()
        .filter(item => item.priority >= floor)
        .filter(item => item.band === BAND.OVERDUE || item.band === BAND.TODAY || item.band === BAND.SOON)
        .slice(0, Math.max(0, limit));
      return Object.freeze({
        ok: true,
        at,
        day: dayOf(at),
        daypart: daypart(at),
        quiet: items.length === 0,
        items: Object.freeze(items)
      });
    }

    /* ── The delivery seam ───────────────────────────────────────────────────────────────

       Candidates only. Nothing here sends anything: it hands the gentle-reminder queue in
       js/app.js a list of things that would be reasonable to say, and that queue still
       applies quiet hours, pacing and the weekly limit on top. Two restraints in series,
       and this is the narrower of the two.

       Every timestamp is anchored to the record or to the day, never to `now()`. A
       `scheduledFor` that moved with the clock would produce a new delivery key every minute
       and the same reminder every minute with it. */
    function notifications({ at = null } = {}) {
      const moment = finite(at, null) ?? now();
      const delivered = deliveries();
      const out = [];

      const unsent = (id, materialKey) => {
        const sent = delivered.get(id);
        return !sent || sent.materialKey !== materialKey;
      };

      const composed = brief();
      /* Only while the morning it describes is still ahead. Composed at seven in the evening
         its 08:00 slot is twelve hours past, and a queue that delivers anything already due
         would announce the day at dinner time. */
      const morningStillAhead = moment < atHour(moment, DAY_HOUR);
      /* The brief may be spoken only from what may be spoken. An opportunity can be in the
         brief on screen and can never be in the sentence that arrives on a lock screen —
         the same boundary as everywhere else in this file, applied to composed text. */
      const speakable = composed.items.filter(item => item.notifiable);
      if (!composed.quiet && speakable.length && morningStillAhead) {
        const id = `brief:${composed.day}`;
        const materialKey = hash(speakable.map(item => `${item.id}@${item.materialKey}`).join('|'));
        if (unsent(id, materialKey)) {
          out.push({
            id, attentionId: id, source: 'brief',
            title: speakable.length === 1 ? 'One thing for today' : `${speakable.length} things for today`,
            body: speakable[0].headline,
            scheduledFor: atHour(moment, BRIEF_NOTIFICATION_HOUR),
            personId: speakable[0].personId,
            route: 'tending',
            materialKey
          });
        }
      }

      for (const item of compute()) {
        if (!item.notifiable) continue;
        if (!unsent(item.id, item.materialKey)) continue;

        if (item.source === SOURCE.COMMITMENT) {
          /* Time-sensitive only. A promise owed in six days is being held, and holding it is
             the service — saying so out loud would be Hearth manufacturing urgency it does
             not have. */
          if (item.band !== BAND.OVERDUE && item.band !== BAND.TODAY) continue;
          out.push({
            id: item.id, attentionId: item.id, source: item.source,
            title: item.personName ? `A small moment for ${firstNameOf(item.personName)}` : 'Something you meant to do',
            body: item.headline,
            scheduledFor: Math.max(finite(item.when, 0) || 0, atHour(moment, BRIEF_NOTIFICATION_HOUR)),
            personId: item.personId, route: 'tending', materialKey: item.materialKey
          });
          continue;
        }

        if (item.source === SOURCE.PROPOSAL) {
          /* Only a reading Hearth could actually act on. An ambiguous one has no honest
             question attached to it — "I half understood an email" is not worth a phone
             lighting up. */
          if (!item.acceptable) continue;
          out.push({
            id: item.id, attentionId: item.id, source: item.source,
            title: item.personName ? `${firstNameOf(item.personName)} mentioned something` : 'An email mentioned something',
            body: item.headline,
            scheduledFor: atHour(moment, BRIEF_NOTIFICATION_HOUR),
            personId: item.personId, route: 'tending', materialKey: item.materialKey
          });
          continue;
        }

        out.push({
          id: item.id, attentionId: item.id, source: item.source,
          title: 'How was today?',
          body: 'Tell Hearth as much or as little as you want.',
          scheduledFor: atHour(moment, JOURNAL_NOTIFICATION_HOUR),
          personId: null, route: 'journal', materialKey: item.materialKey
        });
      }

      return out.sort((a, b) => (a.scheduledFor || 0) - (b.scheduledFor || 0));
    }

    /* ── Lifecycle ──────────────────────────────────────────────────────────────────────
       The four transitions a person can cause. Resolution is not among them, because
       resolution is not an event here: a completed commitment stops generating a candidate,
       so the item is gone on the next computation without anything having to notice. */
    const dismiss = id => {
      if (!store) return { ok: false, reason: 'no_attention_store' };
      const item = find(id);
      return store.dismiss(String(id), item ? item.materialKey : '');
    };
    const restore = id => (store ? store.restore(String(id)) : { ok: false, reason: 'no_attention_store' });
    const markSeen = ids => (store ? store.markSeen(ids) : { ok: false, reason: 'no_attention_store' });
    const markNotified = id => {
      if (!store) return { ok: false, reason: 'no_attention_store' };
      const item = find(id);
      const pending = notifications().find(candidate => candidate.id === String(id));
      return store.markNotified(String(id), item ? item.materialKey : (pending ? pending.materialKey : ''));
    };

    /* One computation, for a developer. Structural only — ids, sources, bands, scores — and
       no headline text, following the rule `dev-trace-store.js` holds: a diagnostic that
       accumulates sentences about somebody's life is a transcript wearing a different hat. */
    function describe() {
      const items = compute();
      return Object.freeze({
        at: now(),
        daypart: daypart(now()),
        considered: items.length,
        items: items.map(item => Object.freeze({
          id: item.id, source: item.source, band: item.band, priority: item.priority,
          presentation: item.presentation, notifiable: item.notifiable, state: item.state,
          evidence: `${item.evidence.type}:${item.evidence.id}`
        }))
      });
    }

    return Object.freeze({
      surfaced, find, brief, notifications, describe,
      dismiss, restore, markSeen, markNotified,
      daypart: () => daypart(now()),
      store
    });
  }

  return Object.freeze({
    STORAGE_KEY, SCHEMA_VERSION,
    SOURCE, SOURCE_VALUES, NOTIFIABLE, BAND,
    BASE_PRIORITY, BAND_PRIORITY, OWN_WORD_BONUS, SEEN_PENALTY,
    COMMITMENT_LEAD_MS, HORIZON_DAYS, OUTCOME_WINDOW_DAYS, OUTCOME_QUESTION_LIMIT, DAYPART,
    BRIEF_LIMIT, BRIEF_FLOOR, BRIEF_NOTIFICATION_HOUR, JOURNAL_NOTIFICATION_HOUR,
    EVENING_HOUR, LEDGER_CAP, LEDGER_MAX_AGE_MS,
    daypart, bandFor, dayOf,
    createAttentionStore, createAttentionProjection
  });
});
