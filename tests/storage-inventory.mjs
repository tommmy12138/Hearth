/* Every store Hearth writes has to have been decided about.

   This test exists because of a specific failure. `HEARTH_KEYS` — the list driving backup,
   restore and the native crash mirror — was written out by hand and fell three passes
   behind the code. Life context, occurrences, calendar links, the self model and the
   persona all arrived without anyone adding them to it, so an exported Hearth carried the
   user's people and nothing Hearth knew about them, and a WebView data purge destroyed
   the same stores permanently. Nothing failed. Nothing warned. The lists simply drifted,
   because keeping them in step was a thing someone had to remember.

   So it is no longer a thing someone has to remember. `HEARTH_STORAGE_INVENTORY` in
   `js/app.js` declares a disposition for every key, backup and reset are derived from it,
   and this test fails the moment a key exists in the source without an entry. The failure
   message is the point: it asks the author to decide whether their new store belongs in a
   backup, which is a question that is cheap now and expensive in a year.

   Parsed rather than executed, deliberately. `js/app.js` is a browser file with a boot
   sequence; the inventory is a frozen literal and reading it as text is both sufficient
   and immune to load-order problems. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const APP = readFileSync('js/app.js', 'utf8');

/* Strings shaped like a storage key that are not one. Each needs a reason, because
   "it looked like a false positive" is how a real store gets skipped. */
const NOT_STORAGE_KEYS = new Map([
  ['hearth_home', 'a screen name in the agent bridge’s route table, not a stored value'],
  ['hearth_mirror_restored', 'a sessionStorage flag for one boot, gone when the tab closes']
]);

function inventory() {
  const match = APP.match(/const HEARTH_STORAGE_INVENTORY = Object\.freeze\(\[[\s\S]*?\n\]\);/);
  assert.ok(match, 'HEARTH_STORAGE_INVENTORY is missing from js/app.js');
  const literal = match[0].replace('const HEARTH_STORAGE_INVENTORY = ', '').replace(/;$/, '');
  // eslint-disable-next-line no-eval
  const entries = eval(literal);
  assert.ok(Array.isArray(entries) && entries.length, 'the inventory parsed to nothing');
  return entries;
}

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (name.endsWith('.js')) out.push(path);
  }
  return out;
}

function keysInSource() {
  const found = new Map();
  for (const file of sourceFiles('js')) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/['"`]((?:hearth|fireside)_[a-z0-9_]+)['"`]/g)) {
      if (!found.has(match[1])) found.set(match[1], file);
    }
  }
  return found;
}

const DISPOSITIONS = new Set(['canonical', 'preference', 'consent', 'credential', 'cache', 'device', 'diagnostic', 'dead']);
const BACKED_UP = new Set(['canonical', 'preference']);

test('every storage key in the source is declared in the inventory', () => {
  const declared = new Map(inventory().map(entry => [entry.key, entry]));
  const missing = [];
  for (const [key, file] of keysInSource()) {
    if (declared.has(key) || NOT_STORAGE_KEYS.has(key)) continue;
    missing.push(`${key} (first seen in ${file})`);
  }
  assert.deepEqual(missing, [], [
    'These storage keys are written by the code and declared nowhere:',
    ...missing.map(line => `  · ${line}`),
    '',
    'Add each to HEARTH_STORAGE_INVENTORY in js/app.js with a disposition:',
    '  canonical  — the user’s own life. Backed up, mirrored, cleared by reset.',
    '  preference — a setting they chose. Same treatment.',
    '  consent    — an answer about what Hearth may do. Never backed up.',
    '  credential — an address Hearth talks to. Never backed up.',
    '  cache      — rebuildable from its source. Never backed up.',
    '  device     — true of this install only.',
    '  diagnostic — development only.',
    '  dead       — written by nothing; listed so its absence is a decision.',
    '',
    'If it is keyed by person id, also set personScoped: true, or a restore will graft',
    'the previous occupant of that integer id onto a restored person.'
  ].join('\n'));
});

test('every declared key is actually written somewhere, or is marked dead', () => {
  const inSource = keysInSource();
  const orphans = inventory()
    .filter(entry => entry.disposition !== 'dead' && !inSource.has(entry.key))
    .map(entry => entry.key);
  assert.deepEqual(orphans, [], `declared but written by nothing — mark them dead or remove them: ${orphans.join(', ')}`);
});

test('dead keys are genuinely dead', () => {
  const inSource = keysInSource();
  const alive = inventory()
    .filter(entry => entry.disposition === 'dead')
    .filter(entry => {
      const file = inSource.get(entry.key);
      // The inventory itself names them; anything else reading or writing one is a writer.
      return file && file !== 'js/app.js';
    })
    .map(entry => entry.key);
  assert.deepEqual(alive, [], `marked dead but still referenced outside the inventory: ${alive.join(', ')}`);
});

test('a key exempt from reset says why, and there are very few of them', () => {
  const exempt = inventory().filter(entry => entry.resetExempt);
  assert.ok(exempt.length <= 2,
    `${exempt.length} keys survive a reset. A reset is somebody asking to be forgotten by this device; each survivor needs to be a fact about the hardware or the build rather than about them.`);
  for (const entry of exempt) {
    assert.ok(entry.why && entry.why.length > 10, `${entry.key} survives a reset and does not say why`);
  }
});

test('every entry carries a valid disposition, and every exclusion carries its reason', () => {
  for (const entry of inventory()) {
    assert.ok(DISPOSITIONS.has(entry.disposition), `${entry.key} has an unknown disposition: ${entry.disposition}`);
    if (!BACKED_UP.has(entry.disposition)) {
      assert.ok(
        typeof entry.why === 'string' && entry.why.length > 10,
        `${entry.key} is excluded from backup and does not say why. An unexplained exclusion is indistinguishable from an oversight, which is the bug this file exists to prevent.`
      );
    }
  }
});

/* The five stores whose absence was the original defect. Named individually rather than
   left to the general rule, because a future refactor that quietly reclassifies one of
   them should have to argue with a test that knows what it is doing. */
test('the canonical Life Model stores are backed up and person-scoped where they should be', () => {
  const declared = new Map(inventory().map(entry => [entry.key, entry]));
  const mustBeCanonical = [
    'hearth_life_context_v1',
    'hearth_occurrences_v1',
    'hearth_calendar_links_v1',
    'hearth_self_v1',
    'hearth_persona_v1'
  ];
  for (const key of mustBeCanonical) {
    const entry = declared.get(key);
    assert.ok(entry, `${key} is not in the inventory at all`);
    assert.equal(entry.disposition, 'canonical', `${key} must be backed up — it is the user's own life`);
  }
  for (const key of ['hearth_life_context_v1', 'hearth_occurrences_v1']) {
    assert.equal(declared.get(key).personScoped, true, `${key} is keyed by person id and must be cleared on restore`);
  }
});

test('consents, credentials and the contacts index never reach a backup', () => {
  const declared = new Map(inventory().map(entry => [entry.key, entry]));
  const neverBackedUp = [
    'hearth_realtime_consent_v1',
    'hearth_conversation_consent_v1',
    'hearth_intelligence_endpoint_v1',
    'hearth_intelligence_model_v1',
    'hearth_ai_endpoint_v1',
    'hearth_contact_directory_v1'
  ];
  for (const key of neverBackedUp) {
    const entry = declared.get(key);
    assert.ok(entry, `${key} is not in the inventory`);
    assert.ok(!BACKED_UP.has(entry.disposition), `${key} must never travel inside a backup file`);
  }
});

test('backup and reset are derived from the inventory rather than written out again', () => {
  assert.match(APP, /const HEARTH_BACKED_UP = Object\.freeze\(HEARTH_STORAGE_INVENTORY/,
    'HEARTH_BACKED_UP must be derived from the inventory');
  assert.match(APP, /const HEARTH_RESET_KEYS = Object\.freeze\(HEARTH_STORAGE_INVENTORY/,
    'HEARTH_RESET_KEYS must be derived from the inventory');
  assert.match(APP, /const HEARTH_KEYS=\(typeof HEARTH_BACKED_UP/,
    'the backup key list must come from HEARTH_BACKED_UP, not a second hand-written array');
  assert.equal(
    /const keys=\[\s*'fireside_people'/.test(APP), false,
    'resetState is writing its own key list again — it must use HEARTH_RESET_KEYS'
  );
});

test('a restore clears person-scoped stores even when the file has no replacement for them', () => {
  const fn = APP.match(/async function replaceStoredSnapshot\([\s\S]*?\n  \}/);
  assert.ok(fn, 'replaceStoredSnapshot is missing');
  assert.match(fn[0], /HEARTH_PERSON_KEYS/,
    'replaceStoredSnapshot must clear person-scoped stores, or a restored person inherits the previous occupant of their integer id');
});
