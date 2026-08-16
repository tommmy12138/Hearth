/* Why Hearth did that.

   When the agent gets something wrong, the useful question is never "what did it say" — it
   is which person it thought was meant, what it went and read, what it proposed to keep,
   and which of that the policy refused. Without a record of those, a wrong answer is
   unfalsifiable and every fix is a guess.

   Held in memory only, and never written to disk. A durable log of what someone said about
   the people they love is a far more sensitive object than anything else Hearth stores, and
   it would exist purely for the developer's convenience. So this dies with the tab, keeps a
   short window, and stores summaries rather than transcripts: reference words, record ids,
   decisions and reasons. Enough to explain a turn, not enough to reconstruct a
   conversation. */
(function installTurnTrace(root, factory) {
  const api = factory();
  if (root) root.HearthTurnTrace = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function turnTraceFactory() {
  'use strict';

  const DEFAULT_LIMIT = 25;
  const MAX_STAGE_TEXT = 240;

  const summarize = value => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value.slice(0, MAX_STAGE_TEXT);
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; }
  };

  function createTurnTrace({ limit = DEFAULT_LIMIT, now = Date.now, enabled = true } = {}) {
    const cap = Math.max(1, Math.min(200, Number(limit) || DEFAULT_LIMIT));
    const turns = [];
    let current = null;

    function begin({ turnId, sessionId } = {}) {
      if (!enabled) return null;
      current = {
        turnId: String(turnId || `turn-${now().toString(36)}`),
        sessionId: sessionId == null ? null : String(sessionId),
        startedAt: now(),
        stages: []
      };
      turns.unshift(current);
      while (turns.length > cap) turns.pop();
      return current.turnId;
    }

    /* A stage outside a turn still gets recorded — a tool can be called before anything
       opened a turn, and losing that is exactly when it would have been useful. */
    function record(stage, detail = null) {
      if (!enabled) return false;
      if (!current) begin({});
      current.stages.push({ stage: String(stage).slice(0, 80), at: now(), detail: summarize(detail) });
      return true;
    }

    function end(detail = null) {
      if (!enabled || !current) return null;
      current.endedAt = now();
      current.latencyMs = current.endedAt - current.startedAt;
      if (detail) current.stages.push({ stage: 'turn:end', at: current.endedAt, detail: summarize(detail) });
      const finished = current;
      current = null;
      return finished.turnId;
    }

    const list = () => turns.map(turn => JSON.parse(JSON.stringify(turn)));
    const last = () => (turns.length ? JSON.parse(JSON.stringify(turns[0])) : null);
    const clear = () => { turns.splice(0, turns.length); current = null; return true; };

    /* One turn as a few readable lines, for a console rather than a UI. The inspector this
       is meant to become is not worth building before the behaviour it inspects is
       trustworthy. */
    function describe(turnId = null) {
      const turn = turnId ? turns.find(item => item.turnId === String(turnId)) : turns[0];
      if (!turn) return '';
      const lines = [`turn ${turn.turnId}${turn.sessionId ? ` · session ${turn.sessionId}` : ''}`];
      for (const stage of turn.stages) {
        const detail = stage.detail === null ? '' : ` ${typeof stage.detail === 'string' ? stage.detail : JSON.stringify(stage.detail)}`;
        lines.push(`  ${stage.stage}${detail}`);
      }
      if (turn.latencyMs != null) lines.push(`  latency ${turn.latencyMs}ms`);
      return lines.join('\n');
    }

    return Object.freeze({ begin, record, end, list, last, describe, clear });
  }

  return Object.freeze({ createTurnTrace });
});
