/* What a turn cost, kept strictly apart from what a turn used.

   Two different kinds of fact get confused the moment they share a field, and the confusion
   is expensive later. **Usage** — how many tokens of which kind a provider reported — is
   something that happened, is true forever, and is recorded whether or not anyone knows the
   price. **Cost** is an interpretation of usage under a price list that changes without
   warning and is not ours. Storing only the interpretation means a price change silently
   invalidates every historical number and there is no way back; storing the usage means any
   past turn can be repriced by running this file again over it.

   So this file holds the interpretation and nothing else, in one place, because pricing
   constants scattered through a codebase are how two parts of a system quietly disagree
   about what something cost.

   **The two double-counting traps, both live.** OpenAI's Responses API reports
   `output_tokens` with reasoning tokens *already inside it*, and `input_tokens` with
   `cached_tokens` *already inside it*. Adding reasoning to output would bill it twice, and
   billing the whole input at the uncached rate would overcharge every cached turn. So
   reasoning is never a cost term — it is reported for analysis only — and input is split
   into its cached and uncached parts before either is priced.

   **No rates ship in this file.** Not an oversight and not laziness: a per-token price is a
   public fact that changes, and a wrong one here would be worse than an absent one, because
   an absent price says "unavailable" and a wrong price says a number. `describeCost` returns
   `available: false` with a reason until somebody who has checked the current price list
   registers it — the same shape as the calendar-write switch, which is also flipped once by
   whoever did the verification. Every estimate carries the rates it used and the version
   they came from, so a number in a trace can always be argued with. */
(function installTurnCost(root, factory) {
  const api = factory();
  if (root) root.HearthTurnCost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function turnCostFactory() {
  'use strict';

  /* The *shape* of a rate, not its value. Bumped when a rate gains or loses a field, never
     when a number changes.

     Which is exactly why it cannot answer "which price list produced this figure". Two
     completely different price lists both report `hearth-pricing-v1`, so a stored cost
     carrying only this is a number nobody can check. `rateSetId` below is the part that
     changes when the numbers do. */
  const PRICING_MODEL_VERSION = 'hearth-pricing-v1';

  /* Deliberately empty. See the header. */
  const DEFAULT_RATES = Object.freeze({});

  const CURRENCY = 'USD';
  const PER = 1000000;                 // rates are quoted per million tokens, as providers quote them

  /* Eight decimal places of a dollar. Turns cost fractions of a cent, so rounding to cents
     would report every one of them as zero; carrying raw float sums instead makes two runs
     of the same fixture disagree in the last bits. This is the smallest unit that is both
     visible and reproducible. */
  const round = value => Math.round(value * 1e8) / 1e8;

  const positive = value => (Number.isFinite(value) && value > 0 ? value : 0);

  /* A count the provider actually gave us. `null` means it did not say, which is a different
     fact from zero and is not allowed to become zero here — a turn whose input token count is
     unknown cannot be priced, and pretending it was free is the one answer that is certainly
     wrong. */
  const reported = value => (Number.isFinite(value) && value >= 0 ? Number(value) : null);

  function normalizeRate(rate) {
    if (!rate || typeof rate !== 'object') return null;
    const inputPerMillion = positive(Number(rate.inputPerMillion));
    const outputPerMillion = positive(Number(rate.outputPerMillion));
    if (!inputPerMillion && !outputPerMillion) return null;
    return Object.freeze({
      inputPerMillion,
      outputPerMillion,
      /* Absent means the provider does not discount cached input, so it bills at the input
         rate. Recorded explicitly in the basis either way, so nobody has to know this rule to
         read the number. */
      cachedInputPerMillion: Number.isFinite(Number(rate.cachedInputPerMillion))
        ? positive(Number(rate.cachedInputPerMillion))
        : inputPerMillion,
      currency: String(rate.currency || CURRENCY),
      source: rate.source ? String(rate.source).slice(0, 120) : null,
      /* When the deployer read this price off the provider's page. The thing you want when a
         cost figure from four months ago looks wrong. */
      snapshot: rate.snapshot ? String(rate.snapshot).slice(0, 40) : null
    });
  }

  /* ── Which price list this was ────────────────────────────────────────────
     A fingerprint of the rate book's actual contents, so that changing a number changes the
     identifier. Without it the version string is a label that survives the thing it names:
     a turn priced at $0.026 under one list and a turn priced at $0.263 under another both
     record `hearth-pricing-v1`, and there is no way afterwards to tell which happened.

     FNV-1a over canonical JSON — keys sorted at both levels so that two books differing only
     in property order fingerprint the same. Not a security hash and not trying to be: this
     detects an honest edit to a config value, and nobody is attacking their own price list.

     The fingerprint says *whether* the rates differ. The rates stored beside each estimate
     say *what they were*. Both are needed: one lets a reader notice the list moved, the other
     lets them recompute the old number anyway. */
  function fingerprintRates(book) {
    const canonical = JSON.stringify(
      Object.keys(book).sort().map(model => [
        model,
        Object.keys(book[model]).sort().map(key => [key, book[model][key]])
      ])
    );
    let hash = 0x811c9dc5;
    for (let index = 0; index < canonical.length; index += 1) {
      hash ^= canonical.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  /* `hearth-pricing-v1/empty` when nothing is configured, so a trace can say plainly that no
     price list was in force rather than showing a hash of nothing. */
  const rateSetIdFor = (book, version) => (
    Object.keys(book).length ? `${version}/${fingerprintRates(book)}` : `${version}/empty`
  );

  /* Usage as this file needs it, from usage as the adapter normalized it. Tolerant of both
     spellings because the adapter speaks camelCase and a stored record read back from an
     older trace may not have every field. */
  function normalizeUsage(usage) {
    if (!usage || typeof usage !== 'object') return null;
    return {
      inputTokens: reported(usage.inputTokens),
      cachedInputTokens: reported(usage.cachedInputTokens),
      outputTokens: reported(usage.outputTokens),
      reasoningTokens: reported(usage.reasoningTokens)
    };
  }

  /* One model call's cost.

     Returns a reason rather than a number whenever a number would be a guess: no rate for
     this model, or a provider that did not report the counts the rate applies to. */
  function describeCost({ model = null, usage = null, rates = DEFAULT_RATES, version = PRICING_MODEL_VERSION, rateSetId = null } = {}) {
    const name = model == null ? null : String(model);
    /* Normalized before fingerprinting so that the id identifies the rates as *applied*,
       including the cached-rate fallback, rather than as written. Two books that behave
       identically should not read as different price lists. */
    const book = {};
    for (const [key, rate] of Object.entries(rates || {})) {
      const normalized = normalizeRate(rate);
      if (normalized) book[String(key)] = normalized;
    }
    const base = {
      model: name,
      pricingVersion: String(version),
      rateSetId: rateSetId || rateSetIdFor(book, String(version)),
      currency: CURRENCY
    };

    const rate = name ? (book[name] || null) : null;
    if (!rate) return Object.freeze({ ...base, available: false, reason: 'no_rates_for_model', amount: null });

    const counts = normalizeUsage(usage);
    if (!counts) return Object.freeze({ ...base, available: false, reason: 'no_usage_reported', amount: null });
    if (counts.inputTokens === null && counts.outputTokens === null) {
      return Object.freeze({ ...base, available: false, reason: 'no_billable_counts', amount: null });
    }

    const inputTokens = counts.inputTokens ?? 0;
    /* Clamped rather than trusted. A provider reporting more cached tokens than input tokens
       is a contract violation, and the honest response is to price what is defensible rather
       than to produce a negative charge. */
    const cachedInputTokens = Math.min(counts.cachedInputTokens ?? 0, inputTokens);
    const uncachedInputTokens = inputTokens - cachedInputTokens;
    const outputTokens = counts.outputTokens ?? 0;

    const amount = round(
      (uncachedInputTokens / PER) * rate.inputPerMillion
      + (cachedInputTokens / PER) * rate.cachedInputPerMillion
      + (outputTokens / PER) * rate.outputPerMillion
    );

    return Object.freeze({
      ...base,
      available: true,
      reason: null,
      currency: rate.currency,
      amount,
      /* Everything needed to redo this sum by hand, including the two facts a reader would
         otherwise have to assume: that cached input was subtracted out of the full-rate
         input, and that reasoning tokens were already inside the output count and so were
         not charged again. */
      basis: Object.freeze({
        inputTokens,
        cachedInputTokens,
        uncachedInputTokens,
        outputTokens,
        reasoningTokens: counts.reasoningTokens,
        reasoningBilledSeparately: false,
        rates: rate
      })
    });
  }

  /* A turn's cost is the sum of its model calls' costs, and it is only honest if every one
     of them could be priced. A turn where two calls priced and one did not is not "the sum of
     the two" — it is an underestimate wearing a total's clothing, so it says so. */
  function describeTurnCost(costs = []) {
    const entries = (Array.isArray(costs) ? costs : []).filter(Boolean);
    if (!entries.length) return Object.freeze({ available: false, reason: 'no_model_calls', amount: null, calls: 0, priced: 0 });

    const priced = entries.filter(entry => entry.available === true);
    if (!priced.length) {
      return Object.freeze({
        available: false,
        reason: entries[0].reason || 'not_priced',
        amount: null,
        calls: entries.length,
        priced: 0,
        pricingVersion: entries[0].pricingVersion || PRICING_MODEL_VERSION,
        rateSetId: entries[0].rateSetId || null
      });
    }

    const amount = round(priced.reduce((total, entry) => total + (entry.amount || 0), 0));
    const complete = priced.length === entries.length;
    return Object.freeze({
      available: true,
      /* A partial total is reported as one rather than suppressed: knowing "at least this
         much, across three of four calls" is useful, and silently rounding the fourth to zero
         is not. */
      reason: complete ? null : 'partially_priced',
      complete,
      amount,
      currency: priced[0].currency || CURRENCY,
      calls: entries.length,
      priced: priced.length,
      pricingVersion: priced[0].pricingVersion || PRICING_MODEL_VERSION,
      /* One id for the turn only when every priced call used the same book. It always does
         today — pricing is built once per bridge install — but a total that silently claimed
         one price list while its calls used two would be the exact failure this id exists to
         prevent, so the claim is checked rather than assumed. */
      rateSetId: [...new Set(priced.map(entry => entry.rateSetId))].length === 1
        ? priced[0].rateSetId
        : 'mixed'
    });
  }

  /* A rate book, so the runtime can be handed one function and stay ignorant of pricing. */
  function createPricing({ rates = DEFAULT_RATES, version = PRICING_MODEL_VERSION } = {}) {
    const book = {};
    for (const [model, rate] of Object.entries(rates || {})) {
      const normalized = normalizeRate(rate);
      if (normalized) book[String(model)] = normalized;
    }
    const id = rateSetIdFor(book, String(version));
    return Object.freeze({
      forModel: model => book[String(model)] || null,
      describeCost: ({ model, usage }) => describeCost({ model, usage, rates: book, version, rateSetId: id }),
      describeTurnCost,
      rateSetId: id,
      describe: () => Object.freeze({
        pricingVersion: String(version),
        rateSetId: id,
        models: Object.keys(book).sort(),
        /* The thing to print before believing a cost figure. An empty list is the resting
           state and means every estimate will say `no_rates_for_model`. */
        configured: Object.keys(book).length > 0
      })
    });
  }

  return Object.freeze({
    createPricing, describeCost, describeTurnCost, fingerprintRates,
    PRICING_MODEL_VERSION, DEFAULT_RATES, CURRENCY
  });
});
