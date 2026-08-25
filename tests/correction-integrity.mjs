/* A correction must leave the user with more than they started with, never less.

   This file exists because of one defect, and the defect is worth stating precisely because the
   shape of it will recur. Two individually correct behaviours combined into data loss:

     · `record()` refuses a note whose fingerprint matches a still-active note, because the same
       fact said twice is one fact. The fingerprint is computed from the text, and deliberately
       not from the dates beside it.
     · `correct()` writes the replacement *before* superseding its target, because a correction
       that retired first and failed second would delete a fact and put nothing in its place.

   Together: correcting only a date — same sentence, new `occurred_on` — made the replacement
   look like a repeat of the very claim it was correcting. It was refused as a duplicate, the
   target was superseded pointing at itself, and `current()` came back empty. "Actually he
   leaves on the 10th" made Hearth forget he was leaving at all.

   The fix is an exemption, not a redefinition: a correction names the records it is replacing,
   and those specific records cannot be the reason their own replacement is refused. Everything
   else about deduplication is untouched, and the tests below are mostly here to prove that. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const LifeContext = require('../js/domain/life-context.js');
const Mutation = require('../js/agent/life-context-mutation.js');
const Resolver = require('../js/agent/entity-resolver.js');
const Opportunity = require('../js/domain/opportunity.js');

const PEOPLE = [
  { id: 1, name: 'Josh Alvarez' },
  { id: 2, name: 'Mira Okonjo' }
];

function build({ now = Date.now } = {}) {
  const written = new Map();
  const lifeContext = LifeContext.createLifeContextStore({
    storage: { read: key => written.get(key) ?? null, write: (key, value) => { written.set(key, value); return true; } },
    now
  });

  // The real resolver over a two-person roster. Resolution itself is graded in its own file.
  const resolver = Resolver.createEntityResolver({ getPeople: () => PEOPLE });

  const service = Mutation.createLifeContextCoordinator({
    lifeContext,
    resolver,
    now,
    journal: {
      snapshot: () => new Map(written),
      restore: token => { written.clear(); for (const [key, value] of token) written.set(key, value); lifeContext.reload(); return true; }
    }
  });
  return { lifeContext, service, written };
}

const MOVING = { person_ref: 'Josh', kind: 'life_event', text: 'Moving to Seattle' };
const seedMoving = (lifeContext, occurredOn = '2026-09-25') => lifeContext.record({
  kind: 'life_event', personIds: ['1'], text: 'Moving to Seattle',
  occurredOn, confidence: 'stated', provenance: { sourceType: 'conversation', mutationId: 'moment-1' }
});

const correct = (service, replacement, extra = {}) => service.correct({
  mutationId: `mut-${Math.random().toString(36).slice(2)}`,
  supersedes_about: 'Josh',
  supersedes_query: 'Moving to Seattle',
  replacement,
  ...extra
});

/* ── The defect, as a regression ─────────────────────────────────────────────────── */

test('same text, corrected date — the replacement lands and the fact survives', () => {
  const { lifeContext, service } = build();
  const original = seedMoving(lifeContext);

  const receipt = correct(service, { ...MOVING, occurred_on: '2026-09-10' });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.written.notes.length, 1, 'a replacement was actually written');
  assert.deepEqual(receipt.superseded, [original.note.id]);

  const current = lifeContext.current();
  assert.equal(current.length, 1, 'exactly one current fact — never zero');
  assert.equal(current[0].occurredOn, '2026-09-10');
  assert.equal(current[0].text, 'Moving to Seattle');

  const retired = lifeContext.find(original.note.id);
  assert.equal(retired.status, 'superseded');
  assert.equal(retired.supersededBy, current[0].id, 'the old record points at what replaced it');
  assert.equal(current[0].supersedes, original.note.id, 'and the new one points back');
});

test('corrected text, same date', () => {
  const { lifeContext, service } = build();
  seedMoving(lifeContext);
  const receipt = correct(service, { ...MOVING, text: 'Moving to Portland', occurred_on: '2026-09-25' });

  assert.equal(receipt.ok, true);
  const current = lifeContext.current();
  assert.equal(current.length, 1);
  assert.equal(current[0].text, 'Moving to Portland');
  assert.equal(current[0].occurredOn, '2026-09-25');
});

test('corrected text and corrected date', () => {
  const { lifeContext, service } = build();
  seedMoving(lifeContext);
  const receipt = correct(service, { ...MOVING, text: 'Moving to Portland', occurred_on: '2026-09-10' });

  assert.equal(receipt.ok, true);
  const current = lifeContext.current();
  assert.equal(current.length, 1);
  assert.equal(current[0].text, 'Moving to Portland');
  assert.equal(current[0].occurredOn, '2026-09-10');
});

/* ── The exemption is exactly as wide as it needs to be ──────────────────────────── */

test('colliding with the record being replaced is allowed', () => {
  const { lifeContext, service } = build();
  seedMoving(lifeContext);
  // The only active note with this fingerprint is the target itself.
  const receipt = correct(service, { ...MOVING, occurred_on: '2026-09-10' });
  assert.equal(receipt.written.notes.length, 1);
  assert.equal(lifeContext.current().length, 1);
});

test('colliding with a different active record is still refused', () => {
  const { lifeContext, service } = build();
  const target = lifeContext.record({
    kind: 'life_event', personIds: ['1'], text: 'Starting a new job',
    occurredOn: '2026-09-25', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  // A second, unrelated active claim that the replacement would duplicate.
  const bystander = seedMoving(lifeContext);

  const receipt = service.correct({
    mutationId: 'mut-collide',
    supersedes_note_ids: [target.note.id],
    replacement: { ...MOVING, occurred_on: '2026-09-10' }
  });

  /* The write is refused as an ordinary duplicate: the exemption covers the target being
     replaced, and the bystander is not that target. So no second copy of "Moving to Seattle"
     is created — the correction merges into the claim Hearth already held, and the job note is
     retired pointing at it. That is the pre-existing behaviour and it is the right one; what
     matters here is only that the exemption did not widen far enough to duplicate anything. */
  assert.deepEqual(receipt.written.notes, [], 'no second copy of the bystander was written');
  assert.equal(lifeContext.find(bystander.note.id).status, 'active', 'the bystander itself is untouched');
  assert.equal(lifeContext.find(target.note.id).supersededBy, bystander.note.id, 'the target merged into it');
  assert.equal(lifeContext.current().length, 1, 'one claim, not two copies of one claim');
  assert.equal(lifeContext.current()[0].id, bystander.note.id);
});

test('ordinary recording still refuses a repeat, exactly as before', () => {
  const { lifeContext } = build();
  const first = seedMoving(lifeContext);
  const again = lifeContext.record({
    kind: 'life_event', personIds: ['1'], text: 'moving to Seattle!',
    occurredOn: '2026-10-01', confidence: 'stated', provenance: { sourceType: 'conversation' }
  });
  assert.equal(again.duplicate, true, 'the same fact said again is one fact');
  assert.equal(again.note.id, first.note.id);
  assert.equal(lifeContext.current().length, 1);
});

/* ── Failure atomicity ───────────────────────────────────────────────────────────── */

test('a replacement that cannot be admitted leaves the original current', () => {
  const { lifeContext, service } = build();
  const original = seedMoving(lifeContext);

  // A replacement naming nobody Hearth can resolve. Validation fails before anything retires.
  const receipt = service.correct({
    mutationId: 'mut-bad',
    supersedes_about: 'Josh',
    supersedes_query: 'Moving to Seattle',
    replacement: { person_ref: 'Nobody At All', kind: 'life_event', text: 'Moving somewhere', occurred_on: '2026-09-10' }
  });

  assert.equal(receipt.ok, false, 'the correction failed');
  const current = lifeContext.current();
  assert.equal(current.length, 1, 'and the user still has what they started with');
  assert.equal(current[0].id, original.note.id);
  assert.equal(current[0].occurredOn, '2026-09-25');
  assert.equal(lifeContext.find(original.note.id).status, 'active', 'nothing was retired');
});

test('an empty replacement is refused before anything is retired', () => {
  const { lifeContext, service } = build();
  const original = seedMoving(lifeContext);
  const receipt = service.correct({
    mutationId: 'mut-empty',
    supersedes_about: 'Josh',
    supersedes_query: 'Moving to Seattle',
    replacement: { person_ref: 'Josh', kind: 'life_event', text: '   ' }
  });

  assert.equal(receipt.ok, false);
  assert.equal(lifeContext.find(original.note.id).status, 'active');
  assert.equal(lifeContext.current().length, 1);
});

/* ── Retiring without replacing is still a thing a user may do ───────────────────── */

test('"that is not true" still retires with nothing in its place', () => {
  const { lifeContext, service } = build();
  const original = seedMoving(lifeContext);
  const receipt = service.correct({
    mutationId: 'mut-not-true',
    supersedes_about: 'Josh',
    supersedes_query: 'Moving to Seattle'
  });

  assert.equal(receipt.ok, true);
  assert.deepEqual(receipt.superseded, [original.note.id]);
  assert.equal(lifeContext.current().length, 0, 'letting a claim go is not the same as losing it');
  assert.equal(lifeContext.find(original.note.id).status, 'superseded');
  assert.equal(lifeContext.find(original.note.id).supersededBy, null);
});

test('a correction that finds nothing to correct and offers no replacement is rejected', () => {
  const { lifeContext, service } = build();
  const receipt = service.correct({
    mutationId: 'mut-nothing',
    supersedes_about: 'Josh',
    supersedes_query: 'Something never said'
  });
  assert.equal(receipt.ok, false);
  assert.ok(receipt.rejected.some(item => item.reason === 'nothing_to_correct'));
  assert.equal(lifeContext.current().length, 0);
});

test('a correction delivered twice writes once, and does not eat the fact', () => {
  const { lifeContext, service } = build();
  seedMoving(lifeContext);
  const twice = () => service.correct({
    mutationId: 'mut-stable',
    supersedes_about: 'Josh',
    supersedes_query: 'Moving to Seattle',
    replacement: { ...MOVING, occurred_on: '2026-09-10' }
  });
  twice();
  twice();
  assert.equal(lifeContext.current().length, 1, 'the mutation id is the idempotency boundary');
  assert.equal(lifeContext.current()[0].occurredOn, '2026-09-10');
});

/* ── And the reason the defect mattered: noticing follows the truth ──────────────── */

test('noticing uses the corrected date immediately, and forgets the old timing', () => {
  /* 2026-09-04. The 30th is 26 days out and outside the 21-day lead; the 10th is six days out
     and inside it. So the correction is the difference between silence and a Tending row —
     which is only observable at all because the fact survived the correction. */
  const today = new Date(2026, 8, 4, 10).getTime();
  const { lifeContext, service } = build({ now: () => today });
  seedMoving(lifeContext, '2026-09-30');

  const projection = Opportunity.createOpportunityProjection({
    lifeContext, getPeople: () => PEOPLE, now: () => today
  });

  const before = projection.notice();
  assert.equal(before.length, 1);
  assert.equal(before[0].date, '2026-09-30');
  assert.equal(projection.evaluate(before[0]), Opportunity.ATTENTION.BACKGROUND, 'too far off to surface');

  correct(service, { ...MOVING, occurred_on: '2026-09-10' });

  const after = projection.notice();
  assert.equal(after.length, 1, 'one opportunity, not one per version of the fact');
  assert.equal(after[0].date, '2026-09-10', 'noticing follows the correction');
  assert.notEqual(after[0].id, before[0].id, 'because it rests on different evidence');
  assert.equal(projection.evaluate(after[0]), Opportunity.ATTENTION.TENDING, 'and now it is worth seeing');

  // The old timing is gone rather than lingering as a second candidate.
  const atOldDate = Opportunity.createOpportunityProjection({
    lifeContext, getPeople: () => PEOPLE, now: () => new Date(2026, 8, 29, 10).getTime()
  });
  assert.equal(atOldDate.notice().length, 0, 'the superseded date never comes back');
});
