/* The Journal has to reach a screen, and it has to be the Journal that reaches it.

   Written against the failure `docs/architecture/surface-contract.md` exists to prevent: a
   store that works, is tested, is documented as visible, and renders into an element
   nobody can see. A store the user cannot read back is a store they cannot correct, and a
   journal they cannot correct is worse than no journal — it is Hearth holding their own
   words wrongly, in their voice, where they will find them later.

   Two halves, like `tests/person-context-surface.mjs`. The wiring half reads `js/app.js`,
   `index.html` and `css/styles.css` as text and asserts the render path is connected to
   the store and reaches a container the panel pattern actually reveals. The boundary half
   asserts the things this record must never become: a second memory library, a second
   writer of `memory.reflectionText`, or a store somebody forgot to put in the backup.

   The full DOM path is covered by `tests/browser-smoke.mjs`, which drives real Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP = readFileSync('js/app.js', 'utf8');
const HTML = readFileSync('index.html', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');
const BRIDGE = readFileSync('js/integrations/hearth-agent-bridge.js', 'utf8');
const JOURNAL = readFileSync('js/domain/journal.js', 'utf8');

function functionSource(name, source = APP) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing`);
  let depth = 0;
  let cursor = source.indexOf('{', start);
  for (; cursor < source.length; cursor++) {
    if (source[cursor] === '{') depth++;
    else if (source[cursor] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, cursor + 1);
    }
  }
  assert.fail(`${name} has no closing brace`);
}

function inventory() {
  const match = APP.match(/const HEARTH_STORAGE_INVENTORY = Object\.freeze\(\[[\s\S]*?\n\]\);/);
  assert.ok(match, 'HEARTH_STORAGE_INVENTORY is missing from js/app.js');
  // eslint-disable-next-line no-eval
  return eval(match[0].replace('const HEARTH_STORAGE_INVENTORY = ', '').replace(/;$/, ''));
}

const JOURNAL_KEY = 'hearth_journal_v1';

// ── The panel exists, and follows the pattern the others follow ──────────────

test('the Journal is a Tales library panel like the four beside it, and displaces none of them', () => {
  const tabs = [...HTML.matchAll(/data-tales-tab="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(tabs, ['people', 'recent', 'groups', 'shared', 'journal'],
    'the existing sections keep their order and the Journal joins the end');

  const panels = [...HTML.matchAll(/data-tales-panel="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(panels, ['people', 'recent', 'groups', 'shared', 'journal']);

  assert.match(HTML, /id="talesTabJournal"[^>]*class="tales-library-tab(?: [^"]*)?"/,
    'the tab carries the shared class, whatever else it carries beside it');
  assert.match(HTML, /id="talesTabJournal"[^>]*role="tab"/);
  assert.match(HTML, /id="talesTabJournal"[^>]*aria-controls="talesPanelJournal"/);
  assert.match(HTML, /id="talesPanelJournal"[^>]*class="tales-library-panel"/, 'and the panel carries the shared class');
  assert.match(HTML, /id="talesPanelJournal"[^>]*role="tabpanel"/);
  assert.match(HTML, /id="talesPanelJournal"[^>]*aria-labelledby="talesTabJournal"/);
});

test('the panel is revealed by exactly the display handling the other panels use', () => {
  const sync = functionSource('syncTalesTabs');
  assert.match(sync, /querySelectorAll\('\.tales-library-panel'\)/,
    'the toggle is over the shared class, so the Journal is not a special case');
  assert.match(sync, /classList\.toggle\('active'/);
  assert.match(sync, /panel\.hidden\s*=\s*!active/);

  assert.match(CSS, /#screen-tales \.tales-library-panel\{\s*display:none;?\s*\}/,
    'panels are hidden by the shared rule');
  assert.match(CSS, /#screen-tales \.tales-library-panel\.active\{\s*display:block/,
    'and revealed by the shared rule, which is what the toggle above sets');

  /* Five sections need five tab tracks, or the strip silently wraps and the Journal drops
     onto a second row inside the pill. Phase 12 added a sixth track between the fourth tab
     and the Journal — a nine-pixel hairline, because the Journal is a different kind of
     record from the four views of memories beside it — so the contract asserted here is
     that every tab still has a track of its own. */
  const strip = CSS.match(/#screen-tales \.tales-library-tabs\{[\s\S]*?grid-template-columns:([^;]+);/);
  assert.ok(strip, 'the tab strip has no column definition');
  assert.match(strip[1], /repeat\(4,1fr\) 9px 1fr/,
    'four memory views, a hairline, then the Journal — six tracks for five tabs and a rule');
  assert.match(HTML, /<span class="tales-tab-divider" aria-hidden="true"><\/span>/,
    'and the hairline is the sixth item, so it occupies the track rather than a tab doing so');
});

// ── The render path actually reaches it ──────────────────────────────────────

/* `js/app.js` defines `renderTalesLibrary` twice: an early declaration and a later
   `renderTalesLibraryOwned`, which the file assigns over it. Only the second one ever runs,
   and hooking the first is a render path that silently does nothing — which is how the
   Journal panel first shipped showing the wrong thing. So the assertion is against whichever
   function the file actually hands to `window.renderTalesLibrary`. */
test('the Tales render path calls the Journal render, which reads the Journal store', () => {
  const owner = APP.match(/window\.renderTalesLibrary\s*=\s*([A-Za-z0-9_$]+);/);
  assert.ok(owner, 'nothing is assigned to window.renderTalesLibrary');
  assert.match(functionSource(owner[1]), /renderTalesJournal\(q\)/,
    'the panel is rendered whenever the library is, including after an agent write');

  const render = functionSource('renderTalesJournal');
  assert.match(render, /getElementById\('talesJournalList'\)/, 'into the container inside the panel');
  assert.match(render, /window\.HearthJournal\b/, 'reading the store rather than a copy of it');
  assert.match(render, /daysWithContent/);
  assert.match(render, /composeDay/, 'and composing a day the one way it is composed anywhere');

  assert.match(HTML, /id="talesJournalList"/, 'the container exists');
  const panel = HTML.slice(HTML.indexOf('id="talesPanelJournal"'), HTML.indexOf('</section>', HTML.indexOf('id="talesPanelJournal"')));
  assert.ok(panel.includes('id="talesJournalList"'), 'and it is inside the panel the tab reveals');
});

test('the render composes rather than holding its own copy of anything', () => {
  const render = functionSource('renderTalesJournal');
  assert.equal(/localStorage/.test(render), false, 'the surface never reaches storage itself');
  assert.equal(/\.record\(|\.supersede\(|\.forget\(/.test(render), false, 'and rendering writes nothing');
});

// ── Writing and correcting are reachable, and correcting supersedes ──────────

test('writing about a day and putting one right are both reachable from the panel', () => {
  assert.match(HTML, /onclick="openJournalEntry\(\)"/, 'the panel has its own write control');
  assert.match(HTML, /id="journalEntrySheet"[^>]*role="dialog"/);
  assert.match(HTML, /id="journalEntrySheet"[^>]*aria-modal="true"/);
  assert.match(HTML, /id="journalEntrySheet"[^>]*aria-labelledby="journalEntryTitle"/);
  assert.match(HTML, /id="journalEntryDay"/, 'a day is chosen rather than assumed');
  assert.match(HTML, /id="journalEntryText"[^>]*aria-label=/, 'and the field it is typed into is labelled');
  assert.match(HTML, /onclick="hearthSaveJournalEntry\(\)"/);

  assert.match(functionSource('renderTalesJournal'), /data-journal-correct=/, 'every kept entry offers a correction');
  assert.match(APP, /\[data-journal-correct\]/, 'which is wired to the sheet');
  assert.match(APP, /\[data-journal-write\]/);
});

test('saving a correction records the new version and retires the old one, in that order', () => {
  const save = functionSource('hearthSaveJournalEntry');
  const recordAt = save.indexOf('store.record(');
  const supersedeAt = save.indexOf('store.supersede(');
  assert.ok(recordAt > -1 && supersedeAt > -1, 'both halves of a correction are here');
  assert.ok(recordAt < supersedeAt,
    'the replacement is written first, so a failed write leaves what the user wrote standing');
  assert.match(save, /replacing:\s*\[original\.id\]/,
    'and the entry on its way out cannot be the reason its own replacement is refused');
  assert.equal(/store\.forget\(/.test(save), false, 'a correction never erases');
  assert.match(save, /source:\s*'written'/, 'the user typed this, and Hearth stamps the channel it knows');
});

test('the journal sheet joins the one dismissal path every other sheet uses', () => {
  const close = functionSource('closeSheet');
  assert.match(close, /journalEntrySheet/);
  assert.match(close, /window\.closeJournalEntry/);
});

// ── What it must not become ─────────────────────────────────────────────────

test('Tales still keeps a memory with the button that has always kept one', () => {
  assert.match(HTML, /<button onclick="openTalesAddMemory\(\)">Add memory<\/button>/,
    'Add memory is not repurposed; one act does not gain two homes');
  const journalPanel = HTML.slice(HTML.indexOf('id="talesPanelJournal"'));
  assert.equal(journalPanel.includes('openTalesAddMemory'), false, 'and the Journal does not borrow it');
});

test('no path writes memory.reflectionText from the Journal, or reads one into it', () => {
  for (const [name, source] of [['js/app.js', APP], ['js/integrations/hearth-agent-bridge.js', BRIDGE]]) {
    for (const line of source.split('\n')) {
      if (!/reflectionText/.test(line)) continue;
      assert.equal(/journal|HearthJournal/i.test(line), false,
        `${name} joins the Journal to memory.reflectionText: ${line.trim()}`);
    }
    for (const line of source.split('\n')) {
      if (!/HearthJournal/.test(line)) continue;
      assert.equal(/reflectionText|HearthMemories\?\.create|createMemory/.test(line), false,
        `${name} routes the Journal into a memory: ${line.trim()}`);
    }
  }
  assert.equal(/reflectionText/.test(JOURNAL), false);
});

// ── Declared, backed up, cleared ────────────────────────────────────────────

test('the Journal key is declared with a stated disposition', () => {
  const entry = inventory().find(item => item.key === JOURNAL_KEY);
  assert.ok(entry, `${JOURNAL_KEY} is not declared in HEARTH_STORAGE_INVENTORY`);
  assert.equal(entry.disposition, 'canonical', 'the user’s own words about their own days');
  assert.ok(!entry.personScoped, 'an entry belongs to a date rather than to a person');
  assert.equal(JOURNAL.includes(`'${JOURNAL_KEY}'`), true, 'and the store writes the key it declares');
});

test('journal entries are carried by a backup', () => {
  const backedUp = inventory()
    .filter(entry => entry.disposition === 'canonical' || entry.disposition === 'preference')
    .map(entry => entry.key);
  assert.ok(backedUp.includes(JOURNAL_KEY));
  assert.match(APP, /const HEARTH_BACKED_UP = Object\.freeze\(HEARTH_STORAGE_INVENTORY[\s\S]*?disposition==='canonical'/,
    'and the backup list is derived from the inventory rather than written out again');
});

test('journal entries are cleared by Reset Hearth', () => {
  const reset = inventory()
    .filter(entry => entry.disposition !== 'dead' && !entry.resetExempt)
    .map(entry => entry.key);
  assert.ok(reset.includes(JOURNAL_KEY), 'being forgotten by a device means being forgotten');
  assert.match(functionSource('resetState'), /HEARTH_RESET_KEYS/);
});

test('journal entries are cleared before a restore applies an incoming file', () => {
  const replace = functionSource('replaceStoredSnapshot');
  assert.match(replace, /\[\.\.\.new Set\(\[\.\.\.HEARTH_KEYS, \.\.\.HEARTH_PERSON_KEYS\]\)\]/);
  assert.match(replace, /toClear\.forEach\(key=>localStorage\.removeItem\(key\)\)/,
    'so a restored Hearth cannot keep the previous occupant’s days');
  assert.match(APP, /const HEARTH_KEYS=\(typeof HEARTH_BACKED_UP!=='undefined'/,
    'and what is cleared is derived from what is backed up, which now includes the Journal');
});

// ── The rollback journal covers it ──────────────────────────────────────────

/* Two unrelated things share the word. `JOURNAL_KEYS` in the bridge is the cross-key
   rollback snapshot; the Journal is the record. The snapshot has to cover the record, or a
   conversational moment that failed half-way could leave an entry behind that Hearth
   believes it rolled back. */
test('a failed conversational moment restores the Journal along with everything else', () => {
  assert.match(BRIDGE, /const JOURNAL_ENTRIES_KEY = 'hearth_journal_v1';/);
  assert.match(BRIDGE, /const JOURNAL_KEYS = \[[^\]]*JOURNAL_ENTRIES_KEY\]/);
  assert.match(BRIDGE, /journalStore\?\.reload\(\)/, 'and the live store is told to look again');
});
