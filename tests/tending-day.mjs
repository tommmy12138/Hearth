/* Phase 18 — the day Tending shows.

   `tests/attention.mjs` grades what deserves attention and in what order. This grades the one
   thing Phase 18 added on top of it: which of those things are for today, which are coming
   up, and when a day is quiet. Every item below is shaped the way `attention.surfaced()`
   returns it, and the priorities are attention's own table read from the model, so a change
   to the table cannot leave these stories testing numbers nobody uses. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Day = require('../js/domain/tending-day.js');
const Attention = require('../js/domain/attention.js');
const { BASE_PRIORITY, BAND_PRIORITY, OWN_WORD_BONUS } = Attention;

const HOUR = 3600000;
const NOW = new Date(2026, 8, 14, 8, 30).getTime();

const item = (source, sourceId, band, extra = {}) => ({
  id: `${source}:${sourceId}`, source, sourceId: String(sourceId), band,
  priority: (BASE_PRIORITY[source] || 0) + (BAND_PRIORITY[band] || 0) + (extra.ownWord ? OWN_WORD_BONUS : 0),
  presentation: 'row', when: null, personId: null, headline: `${source} ${sourceId}`, reason: 'r', ...extra
});
const promiseToday = (id = 'sarah') => item('commitment', id, 'today', { kind: 'promise', ownWord: true, when: NOW + 8 * HOUR, personId: 'p-sarah' });
const intention = (id = 'james') => item('commitment', id, 'open', { kind: 'intention', ownWord: true, personId: `p-${id}` });
const dinnerTonight = { id: 'plan-carly', occurrenceId: 'occ-carly', start: NOW + 10.5 * HOUR, phase: 'before' };
const dinnerCard = item('occurrence', 'occ-carly', 'today', { presentation: 'card', when: dinnerTonight.start, personId: 'p-carly' });
const birthday = item('opportunity', 'opp-mom', 'ahead', { when: NOW + 5 * 24 * HOUR, personId: 'p-mom' });
const keys = list => list.map(entry => entry.key);

test('Story A/B/C: a realistic morning puts today first, in attention’s own order', () => {
  const day = Day.composeDay({
    plans: [dinnerTonight],
    items: [dinnerCard, promiseToday(), intention(), birthday]
  });
  assert.deepEqual(keys(day.today), ['item:commitment:sarah', 'plan:plan-carly', 'item:commitment:james'],
    'the promise due today, then tonight’s dinner, then the one intention the day has room for');
  assert.deepEqual(keys(day.later), ['item:opportunity:opp-mom'], 'a birthday on Saturday is coming up, not today');
  assert.equal(day.quiet, false);
});

test('a plan later in the week is shown as coming up however highly it ranked', () => {
  const friday = { id: 'plan-fri', occurrenceId: 'occ-fri', start: NOW + 4 * 24 * HOUR, phase: 'before' };
  const card = item('occurrence', 'occ-fri', 'ahead', { presentation: 'card', when: friday.start });
  const day = Day.composeDay({ plans: [friday], items: [card] });
  assert.deepEqual(keys(day.today), []);
  assert.deepEqual(keys(day.later), ['plan:plan-fri']);
  assert.equal(day.quiet, true, 'a week with a plan in it can still be a quiet day');
});

test('low-value things are not promoted into today', () => {
  const invitation = item('journal_invitation', '2026-09-14', 'open');
  const day = Day.composeDay({ items: [birthday, invitation] });
  assert.deepEqual(keys(day.today), [], 'something Hearth noticed, and an invitation to write, ask for nothing today');
  assert.equal(day.quiet, true);
  assert.deepEqual(keys(day.later), ['item:opportunity:opp-mom', 'item:journal_invitation:2026-09-14']);
});

test('Story D: nothing for today is a quiet day, and nothing is invented to fill it', () => {
  const empty = Day.composeDay({ plans: [], items: [] });
  assert.equal(empty.quiet, true);
  assert.deepEqual([...empty.today, ...empty.later], []);
});

test('today holds three things, and a fourth leads what is coming up rather than disappearing', () => {
  const items = ['a', 'b', 'c', 'd'].map(id => item('commitment', id, 'today', { kind: 'reminder', when: NOW + HOUR }));
  const day = Day.composeDay({ items: [...items, birthday] });
  assert.equal(day.today.length, Day.TODAY_LIMIT);
  assert.deepEqual(keys(day.later), ['item:commitment:d', 'item:opportunity:opp-mom']);
});

test('an open intention takes at most one place, so today never becomes a list of the user’s own sentences', () => {
  const day = Day.composeDay({ items: [intention('james'), intention('jake'), intention('ruth')] });
  assert.equal(day.today.length, 1);
  assert.equal(day.later.length, 2, 'the others are still held, under coming up');
});

test('a question waiting for an answer is for today, whatever day it is about', () => {
  const wentBy = item('occurrence_outcome', 'occ-lunch', 'open', { when: NOW - 2 * 24 * HOUR });
  const email = item('proposal', 'prop-1', 'ahead', { when: NOW + 3 * 24 * HOUR });
  const lastNight = { id: 'plan-last', occurrenceId: 'occ-last', start: NOW - 12 * HOUR, phase: 'after' };
  const day = Day.composeDay({ plans: [lastNight], items: [wentBy, email] });
  assert.deepEqual(new Set(keys(day.today)), new Set(['plan:plan-last', 'item:occurrence_outcome:occ-lunch', 'item:proposal:prop-1']));
});

test('no underlying issue is drawn twice: an evening a plan card holds never also becomes a row', () => {
  const asRow = { ...dinnerCard, presentation: 'row' };
  const day = Day.composeDay({ plans: [dinnerTonight, dinnerTonight], items: [dinnerCard, asRow, promiseToday(), promiseToday()] });
  const all = keys([...day.today, ...day.later]);
  assert.deepEqual(all.sort(), ['item:commitment:sarah', 'plan:plan-carly']);
});

test('a plan that was released is not in the plans Tending hands over, so it cannot surface from its occurrence either', () => {
  // A deleted or released plan leaves both the open plans and attention; a stale card item
  // with no plan behind it is a card nobody can draw, and is not turned into a row.
  const day = Day.composeDay({ plans: [], items: [dinnerCard] });
  assert.deepEqual(keys([...day.today, ...day.later]), []);
});

test('the layout never scores: it reads attention’s priority and carries no table of its own', () => {
  const source = readFileSync('js/domain/tending-day.js', 'utf8');
  for (const forbidden of ['BASE_PRIORITY', 'BAND_PRIORITY', 'cadence', 'overdue relationship', 'lastInteraction', 'daysSince', 'score']) {
    assert.equal(source.includes(forbidden), false, `${forbidden} does not belong in a layout`);
  }
  const reordered = Day.composeDay({ items: [intention(), promiseToday()] });
  assert.deepEqual(keys(reordered.today), ['item:commitment:sarah', 'item:commitment:james'],
    'input order does not matter; attention’s priority does');
});

test('the page loads the layout after the model whose answer it lays out', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.ok(html.indexOf('js/domain/tending-day.js') > html.indexOf('js/domain/attention.js'));
});
