/* The attention model has to actually reach the screen, and reach it once.

   `tests/attention.mjs` grades the model. This grades the wiring, because a model that
   composes the right list and is connected to nothing is the failure this repository has
   already had once: life context worked perfectly and rendered into an element that had
   carried `display:none` since the first prototype commit.

   Read as text on purpose. `js/app.js` is a browser file with a boot sequence and a dozen
   load-order dependencies; the claims here are about what is wired to what, which parsing
   the source answers directly and immune to whether a DOM was available. The full DOM path
   is covered by `tests/browser-smoke.mjs`, which drives real Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP = readFileSync('js/app.js', 'utf8');
const HTML = readFileSync('index.html', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');
const MODEL = readFileSync('js/domain/attention.js', 'utf8');

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const Attention = require('../js/domain/attention.js');

/* ── Reachable at all ──────────────────────────────────────────────────────────────────── */

test('the model is loaded by the page, and after the stores it reads', () => {
  assert.match(HTML, /<script src="js\/domain\/attention\.js"><\/script>/);
  const order = source => HTML.indexOf(`js/domain/${source}.js`);
  for (const dependency of ['occurrence', 'journal', 'external-context', 'opportunity', 'commitment']) {
    assert.notEqual(order(dependency), -1, `${dependency} is loaded`);
  }
  assert.ok(order('attention') > order('opportunity'),
    'attention composes the opportunity projection, so it cannot parse before it');
});

test('Tending builds one attention projection and renders from it', () => {
  assert.match(APP, /function hearthAttention\(\)\{/);
  assert.match(APP, /window\.HearthAttentionModel\.createAttentionProjection\(\{/,
    'the surface builds the real model rather than a second idea of what matters');
  assert.match(APP, /if\(window\.HearthAttention\) return window\.HearthAttention;/,
    'memoized, so two projections never hold two copies of the same ledger');

  /* Phase 18 split one list into today and coming up. The split is `tending-day.js`, which
     sorts what attention already ordered and scores nothing; the items themselves still come
     from the model, and a later row is still drawn by the renderer that owns its shape. */
  const compose = APP.match(/function composeTendingDay\(open\)\{[\s\S]*?\n  \}/);
  assert.ok(compose, 'composeTendingDay is missing');
  assert.match(compose[0], /rows=tendingAttention\(\);/, 'the rows come from the model');
  assert.match(compose[0], /attention\.surfaced\(\{limit:25,presentation:'card'\}\)/,
    'and so do the evenings a plan card already draws, so a card and a row can be told apart');
  assert.match(compose[0], /Day\.composeDay\(\{plans,items,/);

  const render = APP.match(/function renderLifecyclePlans\(\)\{[\s\S]*?\n  \}/);
  assert.ok(render, 'renderLifecyclePlans is missing');
  assert.match(render[0], /const day=composeTendingDay\(open\);/);
  assert.match(render[0], /todayItemMarkup\(entry\.item\)/);
  assert.match(render[0], /attentionRowMarkup\(entry\.item\)/);
});

test('every attention source has a way to be drawn', () => {
  const fn = APP.match(/function attentionRowMarkup\(item\)\{[\s\S]*?\n  \}/);
  assert.ok(fn, 'attentionRowMarkup is missing');
  for (const source of ['commitment', 'opportunity', 'proposal', 'journal_invitation', 'occurrence', 'occurrence_outcome']) {
    assert.ok(fn[0].includes(`'${source}'`), `${source} has no renderer, so it would surface as nothing`);
  }
  /* Read from the model rather than restated, so a seventh source added to `SOURCE` without
     a renderer fails here instead of surfacing as an empty row. */
  for (const source of Attention.SOURCE_VALUES) {
    assert.ok(fn[0].includes(`'${source}'`), `${source} is a source the model can produce and nothing draws`);
  }
});

test('the rows Tending already had are drawn by the code that already drew them', () => {
  const fn = APP.match(/function attentionRowMarkup\(item\)\{[\s\S]*?\n  \}/)[0];
  assert.match(fn, /commitmentRowMarkup\(commitment\)/,
    'a commitment row is not re-authored, because its copy carries promise semantics');
  assert.match(fn, /opportunityRowMarkup\(noticed\)/);
});

/* ── Reaching a container that is actually shown ───────────────────────────────────────── */

/* The on-screen brief was retired in Phase 18 (docs/DECISIONS.md, 2026-09-14). Today is now
   the first thing on Tending and holds the same pressing items in the same order, so a brief
   above it could only print them twice. What survives is the brief's real job: composing the
   morning notification, where a summary is genuinely shorter than what it summarises. */
test('the brief no longer repeats the day on Tending, and still composes the morning notification', () => {
  assert.equal(HTML.includes('id="tendingBrief"'), false, 'no second copy of the day above the day');
  assert.equal(/function renderTendingBrief\(/.test(APP), false);
  assert.equal(/\.tending-brief\{/.test(CSS), false, 'and no styles left behind for it');
  assert.match(MODEL, /const composed = brief\(\);/, 'the notification is still composed from the brief');
});

test('the new rows reuse the existing row shape rather than inventing one', () => {
  for (const fn of ['proposalRowMarkup', 'journalInvitationRowMarkup', 'occurrenceRowMarkup', 'outcomeRowMarkup']) {
    const body = APP.match(new RegExp(`function ${fn}\\(item\\)\\{[\\s\\S]*?\\n  \\}`));
    assert.ok(body, `${fn} is missing`);
    /* One shape for "something is here", however it got here. A row may add `tending-asking`
       on top of it — Phase 12's distinction between a row holding a question and a row that
       is only something ahead — but the shared shape underneath it is not optional. */
    assert.match(body[0], /class="tending-commitment tending-attention(?: tending-asking)?"/,
      'one shape for "something is here", however it got here');
    assert.match(body[0], /tc-main|tc-line/);
  }
  assert.match(CSS, /\.tending-attention \.tc-actions\{/);
  assert.match(CSS, /@media \(max-width:360px\)\{\s*\.tending-attention\{/,
    'two answers must wrap rather than squeeze the line above them off a narrow screen');
});

/* ── Actions go through the layers that own them ───────────────────────────────────────── */

test('accepting an email goes through Phase 08 rather than around it', () => {
  const handler = APP.slice(APP.indexOf("const accept=event.target.closest('[data-proposal-accept]')"));
  const body = handler.slice(0, handler.indexOf("const rejectProposal"));
  assert.match(body, /hearthExternalContext\(\)/, 'the ingestion runtime, not the bare store');
  assert.match(body, /runtime\.accept\(/);
  assert.equal(/markAccepted|HearthCalendarStack|HearthJournal\b|HearthLifeContext/.test(body), false,
    'nothing here writes a canonical record; the domain is the only thing that can say yes');
});

test('rejecting an email records the answer with Phase 08, so it stops asking', () => {
  const handler = APP.slice(APP.indexOf("const rejectProposal=event.target.closest('[data-proposal-reject]')"));
  const body = handler.slice(0, handler.indexOf("const journalWrite"));
  assert.match(body, /runtime\.reject\(/);
  assert.equal(/attention\.dismiss/.test(body), false,
    'a rejection belongs to the proposal store, which is what survives reprocessing the message');
});

test('the Journal invitation opens the Journal’s own sheet and composes nothing', () => {
  const handler = APP.slice(APP.indexOf("const journalWrite=event.target.closest('[data-journal-write]')"));
  const body = handler.slice(0, handler.indexOf("const dismiss="));
  assert.match(body, /window\.openJournalEntry\(/);
  assert.equal(/HearthJournal\.record|store\.record/.test(body), false,
    'Phase 07 was explicit that Hearth does not write the user’s day for them');
  assert.match(APP, /window\.openJournalEntry=openJournalEntry;/, 'and that sheet is actually exposed');
});

test('declining is recorded, and only ever as a dismissal', () => {
  const handler = APP.slice(APP.indexOf("const dismiss=event.target.closest('[data-attention-dismiss]')"));
  const body = handler.slice(0, handler.indexOf("/* Something Hearth noticed opens"));
  assert.match(body, /attention\.dismiss\(/);
  assert.equal(/status\s*=|release\(|complete\(|forget\(/.test(body), false,
    '"not tonight" is capacity, and must never resolve or delete anything');
});

test('seen is recorded only when the user is actually looking at Tending', () => {
  const render = APP.match(/function renderLifecyclePlans\(\)\{[\s\S]*?\n  \}/)[0];
  assert.match(render, /home\.style\.display!=='none'/,
    'a background refresh marking things seen would retire a nudge nobody got');
  assert.match(render, /attention\.markSeen\(/);
});

/* ── The delivery boundary ─────────────────────────────────────────────────────────────── */

test('notifications are derived from canonical attention state, not assembled as strings', () => {
  const fn = APP.match(/function attentionNotifications\(\)\{[\s\S]*?\n  \}/);
  assert.ok(fn, 'attentionNotifications is missing');
  assert.match(fn[0], /attention\.notifications\(\)/,
    'the model decides what may be said, and this only carries it');
  assert.equal(/title:\s*['"`](?!.*\$\{)/.test(fn[0]), false, 'no notification text is written here');

  const queue = APP.slice(APP.indexOf('window.buildGentleNotificationQueue='));
  const body = queue.slice(0, queue.indexOf('window.scheduleGentleNotifications'));
  assert.match(body, /q\.concat\(spoken\)/, 'they reach the same queue, and its pacing and caps apply to them too');
});

test('the same commitment is never announced twice by two systems', () => {
  const queue = APP.slice(APP.indexOf('window.buildGentleNotificationQueue='));
  const body = queue.slice(0, queue.indexOf('window.scheduleGentleNotifications'));
  assert.match(body, /const spokenCommitments=new Set\(spoken/);
  assert.match(body, /if\(spokenCommitments\.has\(String\(c\.id\)\)\) return;/,
    'the generic follow-up stands aside for anything the canonical layer already speaks for');
});

test('what was said out loud is recorded against the item, not only against the queue', () => {
  assert.match(APP, /function noteSpoken\(item\)\{/);
  assert.match(APP, /attention\.markNotified\(item\.attentionId\)/);
  const deliver = APP.match(/function deliverDueReminders\(\)\{[\s\S]*?\n  \}/)[0];
  assert.match(deliver, /noteSpoken\(item\)/, 'recorded where delivery actually happened');
});

test('tapping a notification lands where the thing can be answered', () => {
  const open = APP.match(/window\.handleNotificationOpen=function\(payload\)\{[\s\S]*?\n  \};/)[0];
  assert.match(open, /payload\.type==='attention'/);
  assert.match(open, /payload\.route==='journal'/, 'the invitation opens what it invited them into');
  assert.match(open, /window\.openJournalEntry\(\)/);
});

test('the notification queue still cannot reach anything Hearth merely noticed', () => {
  /* The same structural claim tests/proactive-slice.mjs makes, restated here because this
     phase is the first time a delivery seam existed that could have violated it. */
  const queue = APP.slice(APP.indexOf('buildGentleNotificationQueue'));
  const body = queue.slice(0, queue.indexOf('scheduleGentleNotifications'));
  for (const term of ['opportunity', 'Opportunity', 'HearthOpportunity']) {
    assert.equal(body.includes(term), false, `the notification queue does not read ${term}`);
  }
  assert.match(MODEL, /const NOTIFIABLE = Object\.freeze\(new Set\(\[/);
  const notifiable = MODEL.slice(MODEL.indexOf('const NOTIFIABLE'), MODEL.indexOf('const BAND ='));
  assert.equal(/OPPORTUNITY/.test(notifiable), false,
    'the absence of the value is the enforcement, as it is in opportunity.js');
});

/* ── Storage ───────────────────────────────────────────────────────────────────────────── */

test('the one new key is declared, backed up, reset and person-scoped', () => {
  assert.match(APP, /\{key:'hearth_attention_v1',\s*disposition:'canonical', personScoped:true\}/);
  const keys = [...MODEL.matchAll(/['"`]((?:hearth|fireside)_[a-z0-9_]+)['"`]/g)].map(match => match[1]);
  assert.deepEqual([...new Set(keys)], ['hearth_attention_v1'],
    'attention introduces exactly one persistent key');
});

test('nothing derivable is persisted', () => {
  /* Read from what is actually written rather than from the source, because the claim is
     about the bytes on the device: everything an attention item shows — its wording, its
     score, the person it names — is recomputed from canonical stores on every read, and a
     copy of any of it here would be a second truth to keep in step. */
  const map = new Map();
  const store = Attention.createAttentionStore({
    storage: { read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } }
  });
  store.dismiss('journal_invitation:2026-09-09', 'mk');
  store.markNotified('commitment:c1', 'mk');
  store.markSeen(['commitment:c1']);

  const written = JSON.parse(map.get('hearth_attention_v1'));
  assert.deepEqual(Object.keys(written).sort(), ['dismissed', 'notified', 'seen', 'version']);
  assert.deepEqual(Object.keys(written.dismissed[0]).sort(), ['at', 'id', 'materialKey']);
  assert.deepEqual(Object.keys(written.seen[0]).sort(), ['at', 'id']);

  const payload = map.get('hearth_attention_v1');
  for (const derived of ['priority', 'headline', 'reason', 'band', 'personName', 'Jenny']) {
    assert.equal(payload.includes(derived), false,
      `${derived} is recomputed on every read and must never be written down beside the truth`);
  }
});
