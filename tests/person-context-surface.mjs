/* What Hearth was told has to reach a person who can disagree with it.

   The defect these tests are written against: life context was rendered into `#details`,
   an element carrying `display:none` since the first prototype commit. The store worked.
   The tools worked. Three documents said the notes appeared on the person's page. They
   never appeared anywhere, so nobody could see what Hearth believed and nobody could
   correct it — and a model's judgment about what to keep was, in the product, unobservable.

   Two halves, because the failure had two halves. The behaviour tests exercise the real
   store through the exact calls the person surface makes, so "context for Alex never shows
   up under Sarah" is proved rather than assumed. The wiring tests read `js/app.js` and
   `index.html` as text and assert that the surface is actually connected to those calls —
   which is the half that was broken, and the half a store-level test cannot see.

   The full DOM path is covered by `tests/browser-smoke.mjs`, which drives real Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const LifeContext = require('../js/domain/life-context.js');

const APP = readFileSync('js/app.js', 'utf8');
const HTML = readFileSync('index.html', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');

function memoryStorage() {
  const map = new Map();
  return {
    read: key => (map.has(key) ? map.get(key) : null),
    write: (key, value) => { map.set(key, value); return true; }
  };
}

const store = () => LifeContext.createLifeContextStore({ storage: memoryStorage() });

const JAMIE = '11';
const SARAH = '12';

function functionSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js`);
  let depth = 0;
  let cursor = APP.indexOf('{', start);
  for (; cursor < APP.length; cursor++) {
    if (APP[cursor] === '{') depth++;
    else if (APP[cursor] === '}') {
      depth--;
      if (depth === 0) return APP.slice(start, cursor + 1);
    }
  }
  assert.fail(`${name} has no closing brace`);
}

// ── What the surface reads ───────────────────────────────────────────────────

test('a note kept for a person is what the person surface reads back', () => {
  const notes = store();
  const written = notes.record({ kind: 'life_event', personIds: [JAMIE], text: 'Jamie is moving in September' });
  assert.equal(written.ok, true);

  const shown = notes.forPerson(JAMIE);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].text, 'Jamie is moving in September');
});

test('context kept for one person never appears on another', () => {
  const notes = store();
  notes.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie works at Fathom' });
  notes.record({ kind: 'preference', personIds: [SARAH], text: 'Sarah loves Korean food' });

  assert.deepEqual(notes.forPerson(JAMIE).map(n => n.text), ['Jamie works at Fathom']);
  assert.deepEqual(notes.forPerson(SARAH).map(n => n.text), ['Sarah loves Korean food']);
});

test('a superseded note stops being current, and stops being shown', () => {
  const notes = store();
  const first = notes.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie starts on Monday' });
  assert.equal(notes.forPerson(JAMIE).length, 1);

  notes.supersede(first.note.id);

  assert.equal(notes.forPerson(JAMIE).length, 0, 'a retired claim must not be read back as current');
  assert.equal(notes.all().length, 1, 'but it is kept, so the record still explains itself');
  assert.equal(notes.find(first.note.id).status, 'superseded');
});

/* The exact sequence `hearthSaveContextCorrection` performs: record the corrected version,
   then retire the original against it. Asserted as a whole because the ordering is the
   safety property — if the write fails there must be nothing to undo, and the wrong claim
   must still be standing rather than the right one having replaced nothing. */
test('correcting a note leaves exactly the corrected version current', () => {
  const notes = store();
  const original = notes.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie starts on Monday' });

  const replacement = notes.record({
    kind: original.note.kind,
    personIds: original.note.personIds,
    text: 'Jamie starts on Wednesday',
    supersedes: original.note.id,
    provenance: { source: 'manual', detail: 'corrected by the user' }
  });
  notes.supersede(original.note.id, { replacementId: replacement.note.id });

  const current = notes.forPerson(JAMIE);
  assert.equal(current.length, 1, 'exactly one claim survives a correction');
  assert.equal(current[0].text, 'Jamie starts on Wednesday');
  assert.equal(notes.find(original.note.id).supersededBy, replacement.note.id,
    'the retired claim points at what replaced it, or the disagreement is unexplainable later');
});

test('a correction supersedes rather than erasing', () => {
  const notes = store();
  const original = notes.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie starts on Monday' });
  const replacement = notes.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie starts on Wednesday' });
  notes.supersede(original.note.id, { replacementId: replacement.note.id });

  assert.equal(notes.all().length, 2, 'nothing is deleted — a correction that erases its own mistake explains nothing');
  assert.equal(notes.active().length, 1);
});

test('letting a claim go removes it from the summary without deleting the record', () => {
  const notes = store();
  const kept = notes.record({ kind: 'observation', personIds: [JAMIE], text: 'Jamie seemed off today' });
  assert.equal(notes.forPerson(JAMIE).length, 1);

  const result = notes.supersede(kept.note.id);

  assert.equal(result.ok, true);
  assert.equal(notes.forPerson(JAMIE).length, 0, 'it must leave the visible summary');
  assert.equal(notes.find(kept.note.id).status, 'superseded', 'and be kept as evidence Hearth was told otherwise');
});

/* Written six weeks ago and read today, which needs two stores over one storage: the
   staleness window is measured between when the observation was recorded and when it is
   being read, so a single clock moved wholesale into the past ages nothing. */
test('an observation ages out of the summary on its own', () => {
  const storage = memoryStorage();
  const past = LifeContext.createLifeContextStore({ storage, now: () => Date.now() - 42 * 86400000 });
  past.record({ kind: 'observation', personIds: [JAMIE], text: 'Jamie seemed nervous today' });
  past.record({ kind: 'fact', personIds: [JAMIE], text: 'Jamie works at Fathom' });

  const today = LifeContext.createLifeContextStore({ storage });

  assert.deepEqual(
    today.forPerson(JAMIE).map(n => n.text),
    ['Jamie works at Fathom'],
    'a six-week-old mood read back as current would be Hearth insisting on a feeling it never saw'
  );
  assert.equal(today.all().length, 2, 'ageing out is not deletion — time passing is not the user saying it was wrong');
});

// ── That the surface is actually wired to it ─────────────────────────────────

test('the hidden compatibility containers are gone', () => {
  assert.equal(/id="details"/.test(HTML), false,
    '#details was the display:none element life context was rendered into for three days');
  assert.equal(/id="sheetGoal"/.test(HTML), false, '"Your goal with X" was written on every open and shown never');
  assert.equal(/sheet-compat-hidden/.test(HTML), false, 'a hidden layer that still accepts writes is where work disappears');
  assert.equal(/\.sheet-goal\{/.test(CSS), false, 'its styling should have gone with it');
});

test('the person cover reads life context, and offers the way to all of it', () => {
  assert.match(APP, /function hearthPersonContextNotes\(personId\)/,
    'the surface needs one named reader of the store');
  assert.match(APP, /const spokenNotes = hearthPersonContextNotes\(p\.id\)/,
    'renderBookCover must read what Hearth was told');
  assert.match(APP, /cover-seeall[\s\S]{0,200}openPersonContext/,
    '"See all" is the only path to correcting anything, so the cover has to offer it');
});

test('the cover summary is capped rather than dumping the whole store', () => {
  assert.match(APP, /const COVER_CONTEXT_LIMIT = \d+;/);
  const limit = Number(APP.match(/const COVER_CONTEXT_LIMIT = (\d+);/)[1]);
  assert.ok(limit >= 1 && limit <= 5,
    `the cover shows ${limit} notes — a person's page that opens with a database report is not what Hearth is`);
  assert.match(APP, /spokenNotes\.slice\(0, COVER_CONTEXT_LIMIT\)/);
});

test('every note the surface shows is marked as something Hearth was told', () => {
  assert.match(APP, /cover-told-source[^]{0,80}you told Hearth/,
    'a claim Hearth paraphrased has to be recognisable as one, or it cannot be doubted');
});

test('the correction path records first and supersedes against it', () => {
  const fn = APP.match(/window\.hearthSaveContextCorrection=function[\s\S]*?\n  \};/);
  assert.ok(fn, 'hearthSaveContextCorrection is missing');
  const body = fn[0];
  const recordAt = body.indexOf('store.record(');
  const supersedeAt = body.indexOf('store.supersede(');
  const preservePersonAt = body.indexOf('const correctedPersonId=correcting.personId;');
  const closeAt = body.indexOf('window.closeContextCorrect();', supersedeAt);
  assert.ok(recordAt > -1 && supersedeAt > -1, 'a correction is a record plus a supersession');
  assert.ok(recordAt < supersedeAt,
    'the replacement must exist before the original is retired, or a failed write leaves nothing current');
  assert.ok(preservePersonAt > -1 && preservePersonAt < closeAt,
    'the corrected person must be preserved before closing clears the correction state');
  assert.match(body, /supersedes:original\.id/, 'the new claim must point back at what it replaced');
  assert.match(body, /replacementId:written\.note\.id/, 'and the old one forward at what replaced it');
  assert.match(body, /store\.forget\?\.\(written\.note\.id\)/,
    'if the supersession fails, the orphaned replacement must be withdrawn rather than leaving two current answers');
  assert.match(body, /renderMemoryBook\(person\)[\s\S]*hearthRenderPersonKnowledge\?\.\(correctedPersonId\)/,
    'both person-sheet projections must refresh from the preserved correction identity');
  assert.doesNotMatch(body, /window\.openPersonId/,
    'the file-local open person id is not bridged onto window and cannot identify the refresh target');
});

test('letting a claim go supersedes rather than deleting', () => {
  const fn = APP.match(/window\.hearthForgetContextNote=function[\s\S]*?\n  \};/);
  assert.ok(fn, 'hearthForgetContextNote is missing');
  assert.match(fn[0], /store\.supersede\(noteId\)/);
  assert.equal(/store\.forget\(noteId\)/.test(fn[0]), false,
    'a hard delete would lose the fact that Hearth once believed it and was told otherwise');
});

test('the detail sheet exists and is reachable', () => {
  assert.match(HTML, /id="personContextSheet"/);
  assert.match(HTML, /id="contextCorrectSheet"/);
  assert.match(APP, /window\.openPersonContext=function/);
  assert.match(APP, /closeSheetIncludingPersonContext/,
    'both sheets must join the one dismissal path, or the overlay tap leaves them up');
});

test('the person knowledge host sits inside the person sheet before memory history', () => {
  const sheetStart = HTML.indexOf('id="sheet"');
  const sheetEnd = HTML.indexOf('id="personContextSheet"');
  const cover = HTML.indexOf('id="personBookCover"', sheetStart);
  const knowledge = HTML.indexOf('id="personKnowledge"', sheetStart);
  const memory = HTML.indexOf('class="history-nest ui"', sheetStart);
  assert.ok(sheetStart > -1 && knowledge > cover && knowledge < memory && knowledge < sheetEnd,
    '#personKnowledge must be a static part of #sheet, after the cover and before memory history');
  assert.doesNotMatch(CSS, /\.person-knowledge[^\{]*\{[^}]*display\s*:\s*none/i,
    'a populated canonical projection must not be wired into a hidden host');
  assert.match(CSS, /\.person-knowledge:not\(:empty\)/,
    'the host should gain layout only when at least one domain has records');
});

test('the person renderer reads every new domain and is the final person-sheet wrapper', () => {
  const renderer = functionSource('renderPersonKnowledge');
  assert.match(renderer, /personIntentions\(personId\)/);
  assert.match(renderer, /personInteractions\(personId\)/);
  assert.match(renderer, /personOpportunities\(personId\)/);
  assert.match(renderer, /getElementById\('personKnowledge'\)/);
  assert.match(renderer, /intentions\.map\(personIntentionRowMarkup\)/);
  assert.match(renderer, /interactions\.map\(personInteractionRowMarkup\)/);
  assert.match(renderer, /opportunities\.map\(personOpportunityRowMarkup\)/);

  const wrapper = functionSource('openPersonWithKnowledge');
  assert.match(wrapper, /personKnowledgePriorOpenPerson\.apply\(this,arguments\)/,
    'the established cover and plan-history chain must run exactly once');
  assert.match(wrapper, /renderPersonKnowledge\(id\)/);
  assert.doesNotMatch(wrapper, /renderProfileHistory/,
    'the new wrapper must not render plan history a second time');
  assert.ok(APP.indexOf('function openPersonWithKnowledge') > APP.indexOf('renderProfileHistory(id)'),
    'knowledge must wrap the already-wired plan-history path');
});

test('intentions are a bounded live adapter over the canonical commitment implementation', () => {
  const reader = functionSource('personIntentions');
  assert.match(reader, /HearthCommitments\?\.createCommitmentStore/);
  assert.match(reader, /list:\(\)=>Array\.isArray\(COMMITMENTS\)\?COMMITMENTS:\[\]/,
    'the adapter must read the current COMMITMENTS array, not retain a copied list');
  assert.match(reader, /\.unresolved\(\{personId:String\(personId\),limit:4\}\)/);
  assert.doesNotMatch(reader, /localStorage|fireside_commitments/,
    'the person projection must not create a storage path of its own');
});

test('interaction history uses canonical occurrences and never the outreach clock', () => {
  const reader = functionSource('personInteractions');
  assert.match(reader, /HearthCalendarStack\?\.occurrences/);
  assert.match(reader, /\.interactions\(String\(personId\),\{limit:\d+\}\)/);
  assert.match(reader, /\.slice\(0,3\)/, 'still three rows at most');
  assert.doesNotMatch(reader, /lastTended/,
    'lastTended can mean an attempted outreach and is not interaction evidence');
});

/* A planned dinner that happened is contact, and it is also a planned dinner. Shared history
   draws every planned evening with "Happened" beside it, so drawing the same record under
   Interactions too put one dinner on one page twice. The two sections split on the one
   predicate both read — the same one that keeps a plan-free phone call out of Shared history. */
test('interactions on the person page are contact that needed no plan, by the one shared definition', () => {
  const reader = functionSource('personInteractions');
  assert.match(reader, /HearthPersonHistory\?\.isRecordedInteraction/,
    'the complement of shared history is read from shared history’s own rule, not re-derived');
  assert.match(reader, /\.filter\(planFree\)/);
});

test('person opportunities reuse the one application projection and narrow before the cap', () => {
  const reader = functionSource('personOpportunities');
  const renderer = functionSource('renderPersonKnowledge');
  assert.match(reader, /currentOpportunityProjection\(\)/);
  assert.match(reader, /\.surfaced\(\{personId:String\(personId\),limit:3\}\)/);
  assert.equal((APP.match(/createOpportunityProjection\(/g) || []).length, 1,
    'there must still be exactly one application opportunity projection');
  assert.doesNotMatch(renderer, /createOpportunityProjection|localStorage|fireside_/,
    'rendering a person must not create a projection, cache, or store');
});

test('the three domains remain separate and add no per-domain empty invitation', () => {
  const renderer = functionSource('renderPersonKnowledge');
  assert.match(renderer, /personKnowledgeGroup\('intentions','Intentions'/);
  assert.match(renderer, /personKnowledgeGroup\('interactions','Interactions'/);
  assert.match(renderer, /personKnowledgeGroup\('opportunities','What Hearth noticed'/);
  assert.doesNotMatch(renderer, /empty|nothing|invite/i,
    'an absent domain contributes no row, message, or invitation');
});

test('the evaluator view reads the whole store, including what is no longer current', () => {
  const surface = readFileSync('js/integrations/conversation-surface.js', 'utf8');
  assert.match(surface, /function renderKept\(\)/);
  assert.match(surface, /store\.all\(\)/,
    'evaluating a model needs superseded notes too — they are the evidence a correction worked');
  assert.match(surface, /note\.kind|esc\(note\.kind\)/, 'which of the five kinds the model chose is the judgment being graded');
  assert.match(surface, /uncertain/, 'and whether it recorded that the user hedged');
  assert.match(HTML, /id="conversationMemory"/);
});
