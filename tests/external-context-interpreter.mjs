/* Reading a message, and the line between what Hearth may write down and what it may only
   notice.

   This file grades the certainty boundary, which is the whole safety argument of external
   context. Everything that becomes canonical passes through `acceptability`, and
   `acceptability` refuses anything this file marked ambiguous — so the assertions below are
   the specification of what an email is allowed to put into somebody's life.

   Three of them are the ones to read first, because each is a place where the obvious reading
   is the wrong one:

   - "Dinner Thursday at 6" is recognised and stays ambiguous. Six could be the morning.
   - "Maybe we should hang out sometime" produces no scheduled anything, ever.
   - "Can you send that by Friday?" is owed by Friday. "Please bring the documents." is owed
     by nothing, because the message said nothing about when.

   Every rule here is deterministic and dated from the message itself, so these tests carry no
   wall clock and produce the same answers in ten years. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const External = require('../js/domain/external-context.js');
const Email = require('../js/integrations/email-source.js');
const Interpreter = require('../js/integrations/external-context-interpreter.js');

// Tuesday 1 September 2026, nine in the morning, local.
const SENT = new Date(2026, 8, 1, 9, 0, 0).getTime();
const at = (year, month, date, hour = 0, minute = 0) => new Date(year, month - 1, date, hour, minute, 0, 0).getTime();

const KNOWN = { personId: '1', name: 'Sarah Chen', via: 'email' };
const knownSender = () => KNOWN;
const noSender = () => null;

function read(body, { subject = 'A note', resolvePerson = knownSender, from = 'Sarah Chen <sarah.chen@example.com>', direction = 'incoming' } = {}) {
  const item = Email.normalizeEmailMessage(
    {
      messageId: `m-${body.length}`, from,
      to: direction === 'incoming' ? 'me@example.com' : 'sarah.chen@example.com',
      date: SENT, subject, body
    },
    { userAddresses: ['me@example.com'] }
  );
  return Interpreter.interpret({ item, resolvePerson });
}

const only = (result, kind) => result.proposals.filter(one => one.kind === kind);
const first = (result, kind) => only(result, kind)[0] || null;

// ── Person association ───────────────────────────────────────────────────────

test('a known sender resolves, and every proposal from the message is filed under them', () => {
  const result = read('We are meeting September 10 at 6 PM.');
  assert.equal(result.senderResolved, true);
  assert.equal(result.person.personId, '1');
  assert.equal(first(result, External.PROPOSAL_KIND.PLAN).personId, '1');
  assert.equal(first(result, External.PROPOSAL_KIND.PLAN).personName, 'Sarah Chen');
});

test('an unknown sender is not guessed, and what the message said is still held', () => {
  const result = read('We are meeting September 10 at 6 PM.', { resolvePerson: noSender });
  assert.equal(result.senderResolved, false);
  assert.equal(result.person, null);
  const plan = first(result, External.PROPOSAL_KIND.PLAN);
  /* Recognised, kept, inspectable — and unacceptable, because a plan filed under nobody is
     worse than one Hearth did not file at all. */
  assert.equal(plan.personId, null);
  assert.deepEqual(plan.mutation.participantIds, []);
  assert.equal(External.acceptability({ ...plan, status: 'pending' }).reason, 'unresolved_person');
});

test('nothing is read as an obligation out of a message the user themselves sent', () => {
  const outgoing = read('Can you send the photos by Friday?', { from: 'Me <me@example.com>', direction: 'outgoing' });
  assert.equal(only(outgoing, External.PROPOSAL_KIND.COMMITMENT).length, 0);
  const incoming = read('Can you send the photos by Friday?');
  assert.equal(only(incoming, External.PROPOSAL_KIND.COMMITMENT).length, 1);
});

// ── Plans ────────────────────────────────────────────────────────────────────

test('an explicit date and clock time become a structured plan at that instant', () => {
  const plan = first(read('We are meeting September 10 at 6 PM at the club.', { subject: 'Dinner next week' }), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(plan.mutation.type, 'occurrence');
  assert.equal(plan.mutation.startDate, at(2026, 9, 10, 18, 0));
  assert.equal(plan.mutation.title, 'Dinner next week');
  assert.equal(plan.mutation.lifecycleStatus, 'draft');
  assert.equal(plan.evidence.rule, 'plan_dated_time');
});

test('an appointment somebody else confirmed reads exactly as confidently', () => {
  const plan = first(read('Your appointment is September 14 at 3 PM.', { subject: 'Appointment confirmation' }), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(plan.mutation.startDate, at(2026, 9, 14, 15, 0));
});

test('a weekday and a clock time resolve forward from the day the message was sent', () => {
  const plan = first(read('Dinner Thursday at 6 PM.'), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.EXPLICIT);
  // Sent Tuesday the 1st; the Thursday it means is the 3rd.
  assert.equal(plan.mutation.startDate, at(2026, 9, 3, 18, 0));
});

test('a bare hour is not a time, so "Dinner Thursday at 6" is noticed and stays ambiguous', () => {
  const plan = first(read('Dinner Thursday at 6.'), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(plan.mutation.startDate, null);
  assert.equal(plan.evidence.rule, 'plan_without_settled_time');
  assert.equal(External.acceptability({ ...plan, status: 'pending' }).reason, 'ambiguous_interpretation');
});

test('"Maybe we should hang out sometime" never becomes a scheduled occurrence', () => {
  const plan = first(read('Maybe we should hang out sometime.'), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(plan.mutation.startDate, null);
  assert.equal(External.acceptability({ ...plan, status: 'pending' }).ok, false);
});

test('a day with no time stays ambiguous, including "let\'s meet after class tomorrow"', () => {
  const plan = first(read("Let's meet after class tomorrow."), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(plan.mutation.startDate, null);
});

test('a hedge blocks certainty even when a date and a time are both present', () => {
  const plan = first(read('We might meet September 10 at 6 PM.'), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(plan.mutation.startDate, null);
});

test('one message proposes one dinner, however many times it mentions it', () => {
  const result = read('Dinner sometime soon?\nHow about September 10 at 6 PM?\nLet me know.', { subject: 'Dinner' });
  const plans = only(result, External.PROPOSAL_KIND.PLAN);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(plans[0].mutation.startDate, at(2026, 9, 10, 18, 0));
});

test('a subject line arranges nothing on its own', () => {
  const result = read('Sounds good, talk soon.', { subject: 'Coffee?' });
  assert.equal(only(result, External.PROPOSAL_KIND.PLAN).length, 0);
});

test('a date that does not exist produces no plan rather than a nearby one', () => {
  const plan = first(read('We are meeting February 31 at 6 PM.'), External.PROPOSAL_KIND.PLAN);
  assert.equal(plan.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(plan.mutation.startDate, null);
});

test('a month and day with no year land in the year that puts them nearest the message', () => {
  const plan = first(read('We are meeting January 8 at 6 PM.'), External.PROPOSAL_KIND.PLAN);
  // Sent in September 2026; the January meant is the one four months ahead.
  assert.equal(plan.mutation.startDate, at(2027, 1, 8, 18, 0));
});

test('24-hour and noon are times; a day-first numeric date is refused rather than reinterpreted', () => {
  assert.deepEqual(Interpreter.clockTime('at 18:00'), { hour: 18, minute: 0, source: '18:00' });
  assert.equal(Interpreter.clockTime('at noon').hour, 12);
  assert.equal(Interpreter.clockTime('at 6'), null);
  assert.equal(Interpreter.clockTime('room 6b'), null);
  assert.equal(Interpreter.dateAnchor('on 9/14').month, 8);
  // 14/9 cannot be month-first, and guessing the convention would move somebody's appointment.
  assert.equal(Interpreter.dateAnchor('on 14/9'), null);
});

// ── Commitments ──────────────────────────────────────────────────────────────

test('an explicit request becomes a commitment owed by the date the message gave', () => {
  const owed = first(read('Can you send that by Friday?'), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(owed.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(owed.mutation.type, 'commitment');
  // Owed by the end of Friday the 4th, not by the midnight that starts it.
  assert.equal(owed.mutation.dueAt, at(2026, 9, 5) - 1);
  assert.equal(owed.mutation.completionEffect, 'non_interaction');
  assert.equal(owed.evidence.rule, 'request');
});

test('a request is Hearth’s bookkeeping and never claims the user promised anybody anything', () => {
  const owed = first(read('Please bring the documents tomorrow.'), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(owed.mutation.kind, 'follow_up');
  /* `promise` is the only kind Hearth may describe back as "you told them you would", and
     somebody asking is not the user agreeing. Nobody is recorded as owed. */
  assert.equal(owed.mutation.owedToPersonId, null);
  assert.equal(owed.mutation.dueAt, at(2026, 9, 3) - 1);
});

test('a promise reported back at the user is a promise, and names who it was made to', () => {
  const owed = first(read("You said you'd call me this weekend."), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(owed.mutation.kind, 'promise');
  assert.equal(owed.mutation.owedToPersonId, '1');
  assert.equal(owed.mutation.completionEffect, 'interaction');
  assert.equal(owed.evidence.rule, 'reported_promise');
});

test('a deadline is only ever the one the message gave', () => {
  const undated = first(read('Please bring the documents.'), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(undated.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(undated.mutation.dueAt, null);
  /* A date mentioned for some other reason is not a due date. Nothing turns "we moved in on
     September 10" into something owed on the 10th. */
  const incidental = first(read('Can you look at the photos from September 10?'), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(incidental.mutation.dueAt, null);
});

test('a hedged request stays noncanonical', () => {
  const owed = first(read('Could you maybe take a look at some point?'), External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(owed.certainty, External.CERTAINTY.AMBIGUOUS);
  assert.equal(External.acceptability({ ...owed, status: 'pending' }).ok, false);
});

test('somebody describing their own vague plans creates no obligation on the user at all', () => {
  const result = read("I'll probably finish it next week.");
  assert.equal(only(result, External.PROPOSAL_KIND.COMMITMENT).length, 0);
  assert.equal(result.proposals.length, 0);
});

test('a request to be in touch is contact when it is done, and an errand is not', () => {
  assert.equal(Interpreter.completionEffectFor('Can you call me tomorrow?'), 'interaction');
  assert.equal(Interpreter.completionEffectFor('Can you send the deck?'), 'non_interaction');
  assert.equal(Interpreter.completionEffectFor('Can you think about it?'), 'unknown');
});

test('a request that also names a time is read as the obligation rather than as a plan', () => {
  const result = read('Can you call me tomorrow at 3 PM?');
  assert.equal(only(result, External.PROPOSAL_KIND.PLAN).length, 0);
  const owed = first(result, External.PROPOSAL_KIND.COMMITMENT);
  assert.equal(owed.mutation.dueAt, at(2026, 9, 2, 15, 0));
});

// ── Relationship context ─────────────────────────────────────────────────────

test('a stated life event becomes a life-context note about the sender', () => {
  const note = first(read("I'm starting a new job at Fathom next month."), External.PROPOSAL_KIND.PERSON_CONTEXT);
  assert.equal(note.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(note.mutation.type, 'life_context_note');
  assert.equal(note.mutation.kind, 'life_event');
  assert.deepEqual(note.mutation.personIds, ['1']);
  assert.equal(note.evidence.rule, 'stated_life_event');
});

test('a stated preference is a preference, not a life event', () => {
  const note = first(read("I don't eat dairy, by the way."), External.PROPOSAL_KIND.PERSON_CONTEXT);
  assert.equal(note.mutation.kind, 'preference');
  assert.equal(note.evidence.rule, 'stated_preference');
});

test('ordinary email does not become knowledge about a person', () => {
  for (const body of [
    'Our biggest sale of the year ends Friday. Shop now.',
    'Sounds good, thanks!',
    'Please find attached the invoice for last month.',
    'Sent from my iPhone',
    'The office will be closed on Monday.'
  ]) {
    assert.deepEqual(
      only(read(body), External.PROPOSAL_KIND.PERSON_CONTEXT).map(one => one.summary), [],
      `"${body}" should put nothing into what Hearth knows about somebody`
    );
  }
});

test('a hedged claim about somebody’s life is noticed rather than believed', () => {
  const note = first(read("I might be moving to Denver."), External.PROPOSAL_KIND.PERSON_CONTEXT);
  assert.equal(note.certainty, External.CERTAINTY.AMBIGUOUS);
});

// ── Lived events ─────────────────────────────────────────────────────────────

test('a lived event becomes a Journal proposal on the day it happened, in Hearth’s own voice', () => {
  const entry = first(read('It was so good seeing you on Saturday.'), External.PROPOSAL_KIND.JOURNAL);
  assert.equal(entry.certainty, External.CERTAINTY.EXPLICIT);
  assert.equal(entry.mutation.type, 'journal_entry');
  // Sent Tuesday the 1st; the Saturday meant is the one just gone.
  assert.equal(entry.mutation.day, '2026-08-29');
  assert.match(entry.mutation.text, /^Sarah Chen wrote: /);
  assert.equal(entry.evidence.rule, 'lived_event');
});

test('a past invitation phrase is read as the evening that happened, not as one to come', () => {
  const result = read('It was so good seeing you on Saturday.');
  assert.equal(only(result, External.PROPOSAL_KIND.PLAN).length, 0);
  assert.equal(only(result, External.PROPOSAL_KIND.JOURNAL).length, 1);
});

test('generic email creates no Journal entry, and neither does a lived event with no day', () => {
  assert.equal(only(read('Thanks, talk soon!'), External.PROPOSAL_KIND.JOURNAL).length, 0);
  assert.equal(only(read('Our biggest sale of the year ends Friday.'), External.PROPOSAL_KIND.JOURNAL).length, 0);
  /* No date means no day to file it under, and Hearth will not use the day the email arrived:
     that is when it was told, not when the thing happened. */
  assert.equal(only(read('It was so good seeing you.'), External.PROPOSAL_KIND.JOURNAL).length, 0);
});

// ── Bounds ───────────────────────────────────────────────────────────────────

test('one message proposes a bounded number of things', () => {
  const crowded = Array.from({ length: 20 }, (_, index) => `Can you send file ${index} by Friday?`).join('\n');
  assert.ok(read(crowded).proposals.length <= Interpreter.MAX_PROPOSALS_PER_ITEM);
});

test('an item with no date, or no item at all, is refused rather than anchored to now', () => {
  assert.equal(Interpreter.interpret({ item: null }).ok, false);
  assert.equal(Interpreter.interpret({ item: { id: 'x', occurredAt: 'nonsense' } }).reason, 'undated_item');
});

test('a resolver that throws leaves the sender unresolved rather than taking the reading down', () => {
  const result = read('We are meeting September 10 at 6 PM.', {
    resolvePerson: () => { throw new Error('registry unavailable'); }
  });
  assert.equal(result.ok, true);
  assert.equal(result.senderResolved, false);
});
