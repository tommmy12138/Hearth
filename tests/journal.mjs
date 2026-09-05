/* The Journal: the record, and the day it composes.

   `docs/architecture/retrieval-contract.md` §6 named this record and deferred one read to
   it before anything held either. These tests grade the record against the two rules that
   make it safe to keep somebody's own words:

   - **Provenance is stated, never inferred.** An entry that does not say whether the user
     wrote it, said it, or Hearth composed it is refused. The failure this prevents is
     specific and bad: words Hearth assembled, filed as words the user wrote, read back to
     them months later in their own voice.
   - **A correction supersedes; it never erases.** The same semantics as life context, so a
     day the user rewrote still shows they rewrote it.

   The composition is graded separately because it is a pure function over canonical
   records and is the thing the Tales surface and the agent's `get_day` both call. If those
   two ever disagreed about a Tuesday, one of them would be inventing it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const Journal = require('../js/domain/journal.js');

function memoryStorage() {
  const map = new Map();
  return {
    map,
    read: key => (map.has(key) ? map.get(key) : null),
    write: (key, value) => { map.set(key, value); return true; }
  };
}

const store = (storage = memoryStorage()) => Journal.createJournalStore({ storage });

// A local timestamp inside a named day, built the way the store builds its bounds.
const at = (day, hours = 12, minutes = 0) => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hours, minutes, 0, 0).getTime();
};

const written = (day, text, extra = {}) => ({ day, text, provenance: { source: 'written' }, ...extra });

// ── The record ───────────────────────────────────────────────────────────────

test('a day the user wrote about is kept, and read back for that day', () => {
  const journal = store();
  const result = journal.record(written('2026-09-04', 'Walked to the river with Dad. He talked the whole way.'));

  assert.equal(result.ok, true);
  assert.equal(result.entry.day, '2026-09-04');
  assert.equal(result.entry.provenance.source, 'written');
  assert.equal(result.entry.status, 'active');
  assert.deepEqual(journal.forDay('2026-09-04').map(entry => entry.text), [result.entry.text]);
  assert.deepEqual(journal.forDay('2026-09-05'), [], 'and for no other day');
});

test('an entry whose origin was never stated is refused rather than assumed', () => {
  const journal = store();

  assert.equal(journal.record({ day: '2026-09-04', text: 'Something happened' }).reason, 'unstated_provenance');
  assert.equal(journal.record({ day: '2026-09-04', text: 'Something happened', provenance: {} }).reason, 'unstated_provenance');
  assert.equal(journal.record({ day: '2026-09-04', text: 'x', provenance: { source: 'guessed' } }).reason, 'unstated_provenance');
  assert.deepEqual(journal.all(), [], 'nothing was filed under a source nobody claimed');

  for (const source of Journal.SOURCE_VALUES) {
    assert.equal(journal.record({ day: '2026-09-04', text: `arriving as ${source}`, provenance: { source } }).ok, true);
  }
  assert.deepEqual(journal.active().map(entry => entry.provenance.source).sort(), ['composed', 'spoken', 'written']);
});

test('a day Hearth cannot bound is refused, and a date that never existed is not a day', () => {
  const journal = store();
  for (const day of ['', 'yesterday', '2026-9-4', '04/09/2026', '2026-02-31', '2026-13-01']) {
    assert.equal(journal.record({ day, text: 'anything', provenance: { source: 'written' } }).reason, 'invalid_day', day);
  }
  assert.deepEqual(journal.all(), []);
});

test('an empty entry is not a day worth keeping', () => {
  const journal = store();
  assert.equal(journal.record(written('2026-09-04', '   ')).reason, 'empty_entry');
  assert.deepEqual(journal.all(), []);
});

// ── Nothing is created by looking ────────────────────────────────────────────

test('a day with no entry creates nothing, however often it is asked about', () => {
  const storage = memoryStorage();
  const journal = store(storage);

  assert.deepEqual(journal.forDay('2026-09-04'), []);
  assert.deepEqual(journal.days(), []);
  assert.equal(Journal.composeDay({ day: '2026-09-04' }).found, 0);
  assert.equal(Journal.daysWithContent({}).length, 0);

  assert.equal(storage.map.size, 0, 'reading a day writes nothing at all');
});

// ── Duplicate prevention ─────────────────────────────────────────────────────

test('the same moment delivered twice is one entry, not two', () => {
  const journal = store();
  const first = journal.record({ ...written('2026-09-04', 'The pears finally ripened.'), idempotencyKey: 'journal:mut-1:2026-09-04' });
  const again = journal.record({ ...written('2026-09-04', 'Something else entirely'), idempotencyKey: 'journal:mut-1:2026-09-04' });

  assert.equal(again.duplicate, true);
  assert.equal(again.reason, 'idempotency_key');
  assert.equal(again.entry.id, first.entry.id);
  assert.equal(journal.forDay('2026-09-04').length, 1);
});

test('the same words about the same day are one day, however they were punctuated', () => {
  const journal = store();
  journal.record(written('2026-09-04', 'Walked to the river with Dad.'));
  const echo = journal.record(written('2026-09-04', 'walked to the river with dad!'));

  assert.equal(echo.duplicate, true);
  assert.equal(echo.reason, 'fingerprint');
  assert.equal(journal.forDay('2026-09-04').length, 1);

  const otherDay = journal.record(written('2026-09-05', 'Walked to the river with Dad.'));
  assert.equal(otherDay.duplicate, false);
  assert.equal(journal.active().length, 2, 'the same words on a different day are a different day');
});

// ── Correcting ───────────────────────────────────────────────────────────────

test('correcting a day supersedes the earlier version rather than erasing it', () => {
  const journal = store();
  const first = journal.record(written('2026-09-04', 'Dinner with Sarah on Thursday.'));

  const fixed = journal.record(
    { ...written('2026-09-04', 'Dinner with Sarah on Friday.'), supersedes: first.entry.id },
    { replacing: [first.entry.id] }
  );
  assert.equal(fixed.ok, true);
  const retired = journal.supersede(first.entry.id, { replacementId: fixed.entry.id });
  assert.equal(retired.ok, true);

  assert.deepEqual(journal.forDay('2026-09-04').map(entry => entry.text), ['Dinner with Sarah on Friday.']);
  assert.equal(journal.find(first.entry.id).status, 'superseded', 'the earlier version is retired, not gone');
  assert.equal(journal.find(first.entry.id).supersededBy, fixed.entry.id);
  assert.equal(journal.find(fixed.entry.id).supersedes, first.entry.id);
  assert.equal(journal.all().length, 2, 'both versions are still held, so the disagreement is legible');
});

/* The exact defect life context had: a correction that changes only a word matched its own
   target's fingerprint, wrote nothing, and then retired the target against itself — losing
   the day entirely, silently, and only for the smallest corrections. */
test('a correction that barely changes the words still replaces them', () => {
  const journal = store();
  const first = journal.record(written('2026-09-04', 'We went to the coast on Saturday'));

  const fixed = journal.record(
    { ...written('2026-09-04', 'We went to the coast on Sunday'), supersedes: first.entry.id },
    { replacing: [first.entry.id] }
  );
  assert.equal(fixed.duplicate, false, 'the entry on its way out cannot refuse its own replacement');
  journal.supersede(first.entry.id, { replacementId: fixed.entry.id });

  assert.deepEqual(journal.forDay('2026-09-04').map(entry => entry.text), ['We went to the coast on Sunday']);
});

test('a superseded day can be reinstated, and a withdrawn one leaves no trail', () => {
  const journal = store();
  const kept = journal.record(written('2026-09-04', 'A quiet one.'));

  journal.supersede(kept.entry.id);
  assert.deepEqual(journal.forDay('2026-09-04'), []);
  assert.equal(journal.reinstate(kept.entry.id).ok, true);
  assert.equal(journal.forDay('2026-09-04').length, 1);

  assert.equal(journal.forget(kept.entry.id).ok, true);
  assert.deepEqual(journal.all(), [], 'a withdrawn moment leaves nothing behind, unlike a correction');
  assert.equal(journal.forget('entry-never-existed').missing, true, 'and withdrawing nothing is not a failure');
});

// ── One moment, undone whole ─────────────────────────────────────────────────

test('an entry written in one conversational moment is findable by that moment', () => {
  const journal = store();
  journal.record({ ...written('2026-09-04', 'Told Hearth about the drive home.'), provenance: { source: 'spoken', mutationId: 'mut-9' } });
  journal.record(written('2026-09-04', 'Typed this one myself.'));

  const moment = journal.byMutationId('mut-9');
  assert.equal(moment.length, 1);
  assert.equal(moment[0].provenance.source, 'spoken');
  assert.deepEqual(journal.byMutationId('mut-nothing'), []);
});

// ── Persistence ──────────────────────────────────────────────────────────────

test('an entry Hearth says it kept survives a reload, and one it could not keep is not claimed', () => {
  const storage = memoryStorage();
  const journal = store(storage);
  journal.record(written('2026-09-04', 'The pears finally ripened.'));

  const reopened = store(storage);
  assert.deepEqual(reopened.forDay('2026-09-04').map(entry => entry.text), ['The pears finally ripened.']);

  const refusing = Journal.createJournalStore({ storage: { read: storage.read, write: () => false } });
  const before = refusing.all().length;
  const result = refusing.record(written('2026-09-04', 'This one cannot land.'));
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'persistence_failed');
  assert.equal(refusing.all().length, before, 'and the in-memory list is left exactly as it was');
});

test('a write that did not reach storage is reported as a failure rather than as a keep', () => {
  const storage = memoryStorage();
  // Accepts the write and stores something else: the readback comparison is what catches it.
  const lying = { read: storage.read, write: key => { storage.map.set(key, '{"version":1,"entries":[]}'); return true; } };
  const journal = Journal.createJournalStore({ storage: lying });

  assert.equal(journal.record(written('2026-09-04', 'Kept?')).reason, 'persistence_failed');
});

test('reload picks up what another writer put in the same store', () => {
  const storage = memoryStorage();
  const journal = store(storage);
  assert.deepEqual(journal.all(), [], 'the first store has read the store and found it empty');

  const other = store(storage);
  other.record(written('2026-09-04', 'Written by the other hand.'));

  assert.deepEqual(journal.all(), [], 'and goes on holding that view until it is told to look again');
  assert.equal(journal.reload(), 1);
  assert.deepEqual(journal.forDay('2026-09-04').map(entry => entry.text), ['Written by the other hand.']);
});

// ── Malformed and missing data ───────────────────────────────────────────────

test('a store that is missing, empty or corrupt reads as no journal rather than as an error', () => {
  for (const stored of [null, '', 'not json at all', '[]', '{"version":9,"entries":[]}', '{"version":1}']) {
    const journal = Journal.createJournalStore({ storage: { read: () => stored, write: () => true } });
    assert.deepEqual(journal.all(), [], JSON.stringify(stored));
  }
});

test('a record that lost its day or its origin is dropped rather than repaired', () => {
  const stored = JSON.stringify({
    version: 1,
    entries: [
      { id: 'e1', day: '2026-09-04', text: 'Good', provenance: { source: 'written' } },
      { id: 'e2', day: null, text: 'No day', provenance: { source: 'written' } },
      { id: 'e3', day: '2026-09-04', text: 'No origin' },
      { id: 'e4', day: '2026-09-04', text: '', provenance: { source: 'written' } },
      'not an object'
    ]
  });
  const journal = Journal.createJournalStore({ storage: { read: () => stored, write: () => true } });

  assert.deepEqual(journal.all().map(entry => entry.id), ['e1'],
    'there is no honest default for a missing day or an unclaimed source');
});

// ── One day, across kinds ────────────────────────────────────────────────────

test('a day composes what Hearth holds for it, and states the bounds it answered about', () => {
  const day = '2026-09-04';
  const entries = [Journal.normalizeEntry({ day, text: 'A long walk.', provenance: { source: 'written' }, createdAt: at(day, 21) })];
  const occurrences = [
    { id: 'occ-met', occurredAt: at(day, 18), startDate: null, channel: 'in_person', participantIds: ['1'], lifecycleStatus: 'completed' },
    { id: 'occ-plan', occurredAt: null, startDate: at(day, 19, 30), participantIds: ['2'], title: 'Dinner', lifecycleStatus: 'confirmed' }
  ];
  const memories = [{ id: 'mem-1', ts: at(day, 20), text: 'She laughed at the burnt pie.' }];

  const composed = Journal.composeDay({ day, entries, occurrences, memories });

  assert.equal(composed.ok, true);
  assert.equal(composed.day, day);
  assert.equal(composed.window.from, at(day, 0, 0));
  assert.equal(composed.window.to, at(day, 0, 0) + 86400000 - 1, 'the whole day, inclusive at both ends');
  assert.deepEqual(composed.interactions.map(o => o.id), ['occ-met']);
  assert.deepEqual(composed.plans.map(o => o.id), ['occ-plan']);
  assert.deepEqual(composed.memories.map(m => m.id), ['mem-1']);
  assert.deepEqual(composed.entries.map(e => e.text), ['A long walk.']);
  assert.equal(composed.found, 4);
});

test('a day it cannot bound is refused rather than widened to everything Hearth holds', () => {
  const occurrences = [{ id: 'occ-1', occurredAt: at('2026-09-04', 12), startDate: null, participantIds: [] }];
  for (const day of [undefined, null, '', 'the 12th', '2026-09', '2026-02-31']) {
    const composed = Journal.composeDay({ day, occurrences });
    assert.equal(composed.ok, false, String(day));
    assert.equal(composed.reason, 'unbounded_day');
    assert.equal(composed.interactions, undefined, 'a refusal returns no records at all');
  }
});

test('the day boundary is the local midnight either side of it', () => {
  const day = '2026-09-04';
  const occurrences = [
    { id: 'first-second', occurredAt: at(day, 0, 0), startDate: null, participantIds: [] },
    { id: 'last-second', occurredAt: at(day, 23, 59), startDate: null, participantIds: [] },
    { id: 'just-before', occurredAt: at(day, 0, 0) - 1, startDate: null, participantIds: [] },
    { id: 'just-after', occurredAt: at(day, 0, 0) + 86400000, startDate: null, participantIds: [] }
  ];

  assert.deepEqual(
    Journal.composeDay({ day, occurrences }).interactions.map(o => o.id),
    ['first-second', 'last-second'],
    'eleven at night is still tonight, and one minute past midnight is tomorrow'
  );
});

test('a plan that also happened is one row, not two', () => {
  const day = '2026-09-04';
  const occurrences = [
    { id: 'occ-1', startDate: at(day, 19), occurredAt: at(day, 19), participantIds: ['1'], title: 'Dinner', lifecycleStatus: 'completed' }
  ];
  const composed = Journal.composeDay({ day, occurrences });

  assert.deepEqual(composed.interactions.map(o => o.id), ['occ-1']);
  assert.deepEqual(composed.plans, [], 'an evening Hearth planned and then recorded is still one evening');
  assert.equal(composed.found, 1);
});

test('a plan that was let go is not something that happened', () => {
  const day = '2026-09-04';
  const composed = Journal.composeDay({
    day,
    occurrences: [{ id: 'occ-gone', startDate: at(day, 19), occurredAt: null, participantIds: [], lifecycleStatus: 'cancelled' }]
  });
  assert.deepEqual(composed.plans, []);
  assert.equal(composed.found, 0);
});

test('a corrected day composes as the corrected version only', () => {
  const day = '2026-09-04';
  const entries = [
    Journal.normalizeEntry({ id: 'e-old', day, text: 'Thursday', status: 'superseded', provenance: { source: 'written' } }),
    Journal.normalizeEntry({ id: 'e-new', day, text: 'Friday', provenance: { source: 'written' } })
  ];
  assert.deepEqual(Journal.composeDay({ day, entries }).entries.map(e => e.id), ['e-new']);
});

test('the days worth showing are the days something is actually held for', () => {
  const entries = [Journal.normalizeEntry({ day: '2026-09-01', text: 'Wrote about this one.', provenance: { source: 'written' } })];
  const occurrences = [
    { id: 'occ-1', occurredAt: at('2026-09-02', 10), startDate: null, participantIds: [] },
    { id: 'occ-2', occurredAt: null, startDate: at('2026-09-03', 10), participantIds: [], lifecycleStatus: 'confirmed' },
    { id: 'occ-3', occurredAt: null, startDate: at('2026-09-09', 10), participantIds: [], lifecycleStatus: 'cancelled' }
  ];
  const memories = [{ id: 'mem-1', ts: at('2026-09-04', 10), text: 'kept' }];

  assert.deepEqual(
    Journal.daysWithContent({ entries, occurrences, memories }),
    ['2026-09-04', '2026-09-03', '2026-09-02', '2026-09-01'],
    'newest first, and a day whose only plan was let go is not a day'
  );
});

test('a day read is bounded even when a great deal happened', () => {
  const day = '2026-09-04';
  const occurrences = Array.from({ length: 80 }, (_, index) => ({
    id: `occ-${index}`, occurredAt: at(day, 1) + index * 1000, startDate: null, participantIds: []
  }));

  assert.equal(Journal.composeDay({ day, occurrences }).interactions.length, 20, 'a default bound');
  assert.equal(Journal.composeDay({ day, occurrences, limit: 500 }).interactions.length, 50, 'and a ceiling above it');
});

// ── The Journal is not the memory library ────────────────────────────────────

/* The record has to stay its own thing. A Journal that reached into memories would give
   one act two homes, and the first symptom would be a memory quietly rewritten by
   something the user thought was a diary. */
test('the Journal module references no memory API at all', () => {
  const source = readFileSync('js/domain/journal.js', 'utf8');
  for (const forbidden of ['HearthMemories', 'createMemory', 'addMemory', 'enrich']) {
    assert.equal(source.includes(forbidden), false, `js/domain/journal.js reaches for ${forbidden}`);
  }
});

/* "reflection" is taken six times over in js/ — memory.reflectionText, the post-plan
   prompt and its plan states, the written-reflections endpoint, the fsReflect capture
   sheet, enrich_completed_memory, and the Gathering's look-back. A seventh meaning would
   make every one of them unsearchable. */
test('the Journal introduces no seventh meaning of the word reflection', () => {
  assert.equal(/reflect/i.test(readFileSync('js/domain/journal.js', 'utf8')), false);
});
