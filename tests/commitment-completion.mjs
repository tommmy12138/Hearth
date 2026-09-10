/* Doing what you said you would is not the same as having spoken to someone.

   Completing a commitment used to close the record and move the outreach clock, and write
   nothing else. That is right for "buy Mom a birthday present" and wrong for "call Dad":
   after "I did", the outreach clock said Dad had been reached today while the interaction
   history said nobody had been reached at all, so "when did I last talk to Dad?" could
   contradict the thing the user had just confirmed with their own thumb.

   The rule these tests hold to is: a completed commitment creates a canonical occurrence
   only when the completed action was itself contact with that person, and only when the
   user says they did it. `kind` cannot answer that — "I told Dad I'd call him" and "I told
   Mom I'd order her flowers" are both promises — so the action carries its own field,
   decided when the commitment is created and read deterministically at completion. What
   Hearth was never told stays unknown, and unknown writes nothing.

   The second rule is about what may be called a duplicate. One commitment produces at most
   one occurrence, however many times its completion runs and whichever surface runs it,
   because the occurrence carries a causal identity derived from the commitment. Two
   interactions that share no such identity are two interactions — the same person, the same
   channel, five minutes apart, it does not matter. Hearth would rather hold one call twice,
   which the user can see and correct, than fold two calls into one, which they never will.

   The scenarios run end to end: the model's proposal goes through the real mutation
   coordinator into the real commitment store, and the answer is given by the real Tending
   functions lifted out of js/app.js. js/app.js is a browser file with a boot sequence and
   cannot be imported, so the functions under test are extracted by name — if one is
   renamed or deleted, the extraction fails loudly rather than testing a stale copy. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const Commitments = require('../js/domain/commitment.js');
const Occurrences = require('../js/domain/occurrence.js');
const LifeContext = require('../js/domain/life-context.js');
const Resolver = require('../js/agent/entity-resolver.js');
const WorkingSet = require('../js/agent/session-working-set.js');
const Mutation = require('../js/agent/life-context-mutation.js');
const Attention = require('../js/domain/attention.js');

const APP = readFileSync('js/app.js', 'utf8');

function extract(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js — the commitment surface has been renamed or removed`);
  let depth = 0, i = APP.indexOf('{', start);
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}') { depth--; if (depth === 0) break; }
  }
  return APP.slice(start, i + 1);
}

const PEOPLE_FIXTURE = [
  { id: 3, name: 'Dad Rivera', cat: 'family', details: [] },
  { id: 4, name: 'Jamie Okafor', cat: 'friends', details: [] },
  { id: 5, name: 'Alex Chen', cat: 'friends', details: [] },
  { id: 6, name: 'Mom Rivera', cat: 'family', details: [] },
  { id: 7, name: 'Grandma Lee', cat: 'family', details: [] },
  { id: 8, name: 'Jenny Park', cat: 'friends', details: [] }
];

function memoryStorage() {
  const map = new Map();
  return {
    map,
    read(key) { return map.has(key) ? map.get(key) : null; },
    write(key, value) { map.set(key, value); return true; }
  };
}

/* One world: the real commitment store, the real occurrence store, the real coordinator
   the agent writes through, and the real Tending answers. Nothing here is a stand-in for a
   Hearth store, because the whole question is whether two real stores agree. */
function world({ people = PEOPLE_FIXTURE } = {}) {
  const storage = memoryStorage();
  const PEOPLE = people.map(person => ({ ...person }));
  const COMMITMENTS = [];

  const occurrences = Occurrences.createOccurrenceStore({ storage });
  const commitments = Commitments.createCommitmentStore({
    list: () => COMMITMENTS,
    persist: () => true
  });
  const lifeContext = LifeContext.createLifeContextStore({ storage });
  const workingSet = WorkingSet.createSessionWorkingSet();
  const resolver = Resolver.createEntityResolver({ getPeople: () => PEOPLE, workingSet });
  const coordinator = Mutation.createLifeContextCoordinator({
    lifeContext, commitments, occurrences, resolver, workingSet
  });

  /* The globals the extracted functions reach for. `window.HearthCommitments` is the domain
     rule they read; `window.HearthCalendarStack.occurrences` is the canonical store they
     write to — the same one every other surface reads. */
  const windowObject = {
    HearthCommitments: Commitments,
    HearthCalendarStack: { occurrences }
  };

  const captured = [];
  const surface = new Function('deps', `
    'use strict';
    const { PEOPLE, COMMITMENTS, window, captured } = deps;
    const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    const tendingFollowUpCard = () => null;
    const save = () => true;
    const saveExtras = () => true;
    function tend(p){ p.lastTended = Date.now(); }
    let hhActiveIntention = null;
    let hhCaptureTone = 'good';
    function captureFromFollowUp(personId){ captured.push(String(personId)); }
    ${extract('commitmentIsContact')}
    ${extract('recordCommitmentInteraction')}
    ${extract('answerCommitment')}
    ${extract('answerIntention')}
    return {
      answerCommitment,
      answerIntention: (commitment, outcome) => { hhActiveIntention = commitment; return answerIntention(outcome); },
      commitmentIsContact
    };
  `)({ PEOPLE, COMMITMENTS, window: windowObject, captured });

  /* What the model proposed, written the way create_commitment writes it. `completion_effect`
     is the model's reading of the action, captured once, at creation. */
  const said = (index, item) => {
    const receipt = coordinator.apply({ mutationId: `turn-${index}`, intentions: [item] });
    assert.equal(receipt.ok, true, `the commitment was not written: ${JSON.stringify(receipt.rejected)}`);
    assert.equal(receipt.written.intentions.length, 1);
    return commitments.find(receipt.written.intentions[0]);
  };

  const person = id => PEOPLE.find(p => String(p.id) === String(id));

  return { ...surface, storage, PEOPLE, COMMITMENTS, occurrences, commitments, coordinator, said, person, captured };
}

// ── Interaction-producing ────────────────────────────────────────────────────

/* Test A — "I told Dad I'd call him tomorrow." → "I did." */
test('a kept promise to call someone is recorded as contact with them', () => {
  const w = world();
  const before = Date.now();
  const promise = w.said(1, {
    person_ref: 'Dad', text: 'call him', kind: 'promise',
    completion_effect: 'interaction', due_at: before + 86400000
  });
  assert.equal(promise.completionEffect, 'interaction', 'the reading is kept on the record, not re-derived later');
  assert.equal(w.occurrences.interactions(3).length, 0, 'nothing happened merely because it was promised');

  w.answerCommitment(promise.id, 'did');

  const closed = w.commitments.find(promise.id);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.outcome, 'kept');

  const history = w.occurrences.interactions(3);
  assert.equal(history.length, 1, 'one occurrence, associated with Dad');
  assert.equal(history[0].participantIds.includes('3'), true);
  assert.ok(Number.isFinite(history[0].occurredAt) && history[0].occurredAt >= before,
    'the interaction carries a real time, so it can answer when it happened');
  assert.equal(history[0].lifecycleStatus, 'completed');
  assert.equal(history[0].startDate, null, 'contact that already happened is not a plan and can never reach a calendar');
  assert.equal(history[0].channel, null, 'Hearth was told it happened, never how — and does not guess');

  assert.ok(w.person(3).lastTended >= before, 'the outreach clock moves, because contact did happen');
});

/* Test B — "I should text Jamie this week." → "I did." */
test('a kept intention to text someone is recorded as contact with them', () => {
  const w = world();
  const before = Date.now();
  const intention = w.said(1, {
    person_ref: 'Jamie', text: 'text Jamie this week', kind: 'intention', completion_effect: 'interaction'
  });
  w.answerCommitment(intention.id, 'did');

  assert.equal(w.commitments.find(intention.id).status, 'closed');
  const history = w.occurrences.interactions(4);
  assert.equal(history.length, 1);
  assert.equal(history[0].participantIds.includes('4'), true);
  assert.ok(w.person(4).lastTended >= before);
});

/* Test C — "Ask Alex how his interview went." */
test('asking someone something is contact with them, recorded exactly once', () => {
  const w = world();
  const reminder = w.said(1, {
    person_ref: 'Alex Chen', text: 'ask Alex how his interview went', kind: 'reminder',
    completion_effect: 'interaction'
  });
  w.answerCommitment(reminder.id, 'did');
  assert.equal(w.occurrences.interactions(5).length, 1);
  assert.equal(w.commitments.find(reminder.id).status, 'closed');
});

/* Example 4 — "I need to call Grandma." */
test('a kept intention to call is contact, even without a due date', () => {
  const w = world();
  const intention = w.said(1, { person_ref: 'Grandma', text: 'call Grandma', kind: 'intention', completion_effect: 'interaction' });
  w.answerCommitment(intention.id, 'did');
  assert.equal(w.occurrences.interactions(7).length, 1);
});

// ── Non-interaction ─────────────────────────────────────────────────────────

/* Test D — "Remind me to buy Mom a birthday gift." → "Done." */
test('buying someone a present is not evidence of having spoken to them', () => {
  const w = world();
  const tendedBefore = w.person(6).lastTended;
  const reminder = w.said(1, {
    person_ref: 'Mom', text: 'buy Mom a birthday gift', kind: 'reminder', completion_effect: 'non_interaction'
  });
  w.answerCommitment(reminder.id, 'did');

  assert.equal(w.commitments.find(reminder.id).status, 'closed', 'the reminder is still finished');
  assert.equal(w.occurrences.interactions(6).length, 0, 'no interaction occurrence');
  assert.equal(w.occurrences.lastInteraction(6), null, 'and nothing for "when did I last see Mom" to find');
  assert.equal(w.person(6).lastTended, tendedBefore,
    'the outreach clock does not move either, or it would claim contact the history denies');
});

/* Test E — "Remember to book the restaurant." → "Done." */
test('booking a table closes without touching anyone’s history', () => {
  const w = world();
  const tendedBefore = w.person(3).lastTended;
  const reminder = w.said(1, {
    person_ref: 'Dad', text: 'book the restaurant for his birthday', kind: 'reminder',
    completion_effect: 'non_interaction'
  });
  w.answerCommitment(reminder.id, 'did');

  assert.equal(w.commitments.find(reminder.id).status, 'closed');
  assert.equal(w.occurrences.all().length, 0);
  assert.equal(w.person(3).lastTended, tendedBefore);
});

/* An errand with nobody in it is refused outright rather than filed under a guess. */
test('a commitment about nobody Hearth can name is not written at all', () => {
  const w = world();
  const receipt = w.coordinator.apply({
    mutationId: 'turn-x',
    intentions: [{ person_ref: 'the restaurant', text: 'book the restaurant', kind: 'reminder' }]
  });
  assert.equal(receipt.written.intentions.length, 0);
  assert.equal(receipt.rejected.some(item => item.what === 'intention'), true);
});

/* Test F — "I should order flowers for Jenny." → "I did." */
test('ordering something for someone is not interacting with them', () => {
  const w = world();
  const tendedBefore = w.person(8).lastTended;
  const intention = w.said(1, {
    person_ref: 'Jenny', text: 'order flowers for Jenny', kind: 'intention', completion_effect: 'non_interaction'
  });
  w.answerCommitment(intention.id, 'did');

  assert.equal(w.commitments.find(intention.id).status, 'closed');
  assert.equal(w.occurrences.interactions(8).length, 0);
  assert.equal(w.person(8).lastTended, tendedBefore);
});

/* "I should plan something for Dad's birthday." Planning something for someone is not
   talking to them, and the plan itself is a separate record if it is ever made. */
test('planning something for someone claims no contact with them', () => {
  const w = world();
  const intention = w.said(1, {
    person_ref: 'Dad', text: 'plan something for his birthday', kind: 'intention',
    completion_effect: 'non_interaction'
  });
  w.answerCommitment(intention.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 0);
});

// ── What Hearth was never told ───────────────────────────────────────────────

test('a commitment whose action Hearth cannot read records nothing', () => {
  const w = world();
  const tendedBefore = w.person(3).lastTended;
  const intention = w.said(1, { person_ref: 'Dad', text: 'sort out the thing', kind: 'intention' });
  assert.equal(intention.completionEffect, 'unknown', 'silence is unknown, never "no" and never "yes"');

  w.answerCommitment(intention.id, 'did');
  assert.equal(w.commitments.find(intention.id).status, 'closed');
  assert.equal(w.occurrences.interactions(3).length, 0, 'Hearth would rather hold no record than a fabricated one');
  assert.equal(w.person(3).lastTended, tendedBefore);
});

/* Every record written before this field existed. They load, they complete, and they claim
   nothing — which is the honest reading, because Hearth genuinely does not know what they
   were. The user can still say "I talked to Dad" afterwards. */
test('commitments stored before the field existed still load and still complete', () => {
  const w = world();
  const legacy = Commitments.normalizeCommitment({
    id: 'legacy-1', personId: 3, personName: 'Dad Rivera', text: 'reach out to Dad Rivera',
    made: Date.now() - 86400000, status: 'open', outcome: null
  });
  assert.equal(legacy.completionEffect, 'unknown');
  assert.equal(legacy.kind, 'follow_up');
  w.COMMITMENTS.push(legacy);

  w.answerCommitment('legacy-1', 'did');
  assert.equal(w.commitments.find('legacy-1').status, 'closed');
  assert.equal(w.occurrences.interactions(3).length, 0);
});

// ── The follow-up, which is about something that already happened ────────────

/* "How did it go with Alex?" → "We connected" is the user stating contact, not Hearth
   inferring it, so it writes — through the same domain path, and therefore once. */
test('“We connected” records one interaction, and no more than one', () => {
  const w = world();
  const followUp = w.said(1, { person_ref: 'Alex Chen', text: 'reach out to Alex Chen', kind: 'follow_up' });
  w.answerIntention(followUp, 'good');
  w.answerIntention(followUp, 'good');

  assert.equal(w.occurrences.interactions(5).length, 1);
  assert.equal(w.commitments.find(followUp.id).status, 'closed');
  assert.deepEqual(w.captured, ['5', '5'], 'the memory offer still follows, and is still only an offer');
});

test('waiting to hear back is not contact', () => {
  const w = world();
  const followUp = w.said(1, { person_ref: 'Jamie', text: 'reach out to Jamie Okafor', kind: 'follow_up' });
  w.answerIntention(followUp, 'waiting');
  assert.equal(w.occurrences.interactions(4).length, 0,
    'a message sitting unanswered is not a conversation');
  assert.equal(w.commitments.find(followUp.id).status, 'waiting');
});

test('an outreach that felt hard claims nothing about whether they spoke', () => {
  const w = world();
  const followUp = w.said(1, { person_ref: 'Jamie', text: 'reach out to Jamie Okafor', kind: 'follow_up' });
  w.answerIntention(followUp, 'hard');
  assert.equal(w.occurrences.interactions(4).length, 0);
});

/* Two outreaches to the same person, both answered "We connected". Two commitments, two
   conversations, two records — the follow-up path deduplicates by which commitment was
   answered and by nothing else, so answering both in one sitting keeps both. */
test('connecting twice with the same person keeps both conversations', () => {
  const w = world();
  const morning = w.said(1, { person_ref: 'Alex Chen', text: 'reach out to Alex Chen', kind: 'follow_up' });
  const afternoon = w.said(2, { person_ref: 'Alex Chen', text: 'call Alex back', kind: 'follow_up' });
  w.answerIntention(morning, 'good');
  w.answerIntention(afternoon, 'good');
  assert.equal(w.occurrences.interactions(5).length, 2);
});

/* ── One confirmed action, one record ─────────────────────────────────────────

   What follows is the whole of what Hearth is allowed to call a duplicate.

   Two writes are the same event when something says they came from the same action —
   the same commitment being completed. They are never the same event because they are
   near each other in time. Hearth used to treat any contact with the same person inside
   six hours as one contact, and that reading is wrong about a real afternoon: "I called
   Dad about school at noon" and "Dad called me about the car at five" are two calls, and
   the second one simply vanished. False duplication is a nuisance the user can see and
   correct. Falsely deleting something they actually did is neither. */

/* A — the same commitment completed twice, through the surface the user taps. */
test('confirming the same commitment twice records one occurrence', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');
  w.answerCommitment(promise.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 1);
  assert.ok(w.person(3).lastTended, 'and the outreach clock still reflects the call');
});

/* B — the same completion delivered again by whatever executes it: a retry, a replay, a
   restored session, the command running twice. Five executions, one phone call. */
test('replaying a commitment completion writes one occurrence, however many times it runs', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');
  const commitment = w.commitments.find(promise.id);

  const results = [1, 2, 3, 4, 5].map(() =>
    Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences }));

  assert.equal(w.occurrences.interactions(3).length, 1);
  results.forEach(result => {
    assert.equal(result.created, false, 'nothing after the first execution writes');
    assert.equal(result.interaction, true, 'and every one of them still reports that they spoke');
    assert.equal(result.reason, 'already_recorded');
  });
  assert.equal(new Set(results.map(r => r.occurrenceId)).size, 1, 'all of them name the same record');
});

/* C — the user answers in Tending and the model closes the same commitment, or the other
   way round. Two surfaces, one commitment, one conversation. */
test('the surface and the agent completing the same commitment record one occurrence', () => {
  const uiFirst = world();
  const a = uiFirst.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  uiFirst.answerCommitment(a.id, 'did');
  const viaAgent = Commitments.recordCompletionInteraction({
    commitment: uiFirst.commitments.find(a.id), occurrences: uiFirst.occurrences
  });
  assert.equal(uiFirst.occurrences.interactions(3).length, 1);
  assert.equal(viaAgent.created, false);
  assert.equal(viaAgent.interaction, true);

  const agentFirst = world();
  const b = agentFirst.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  const written = Commitments.recordCompletionInteraction({
    commitment: agentFirst.commitments.find(b.id), occurrences: agentFirst.occurrences
  });
  assert.equal(written.created, true);
  agentFirst.answerCommitment(b.id, 'did');
  assert.equal(agentFirst.occurrences.interactions(3).length, 1);
  assert.ok(agentFirst.person(3).lastTended, 'the answer the user gave still moves the clock, though it wrote nothing');
});

/* H — the model records the call and closes the promise it was. It has said which
   commitment this contact was the doing of, so the two are one action and one record. */
test('an interaction recorded as the doing of a commitment is the occurrence the completion reuses', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', channel: 'phone', completes_commitment_id: promise.id }]
  });
  assert.equal(spoken.written.interactions.length, 1);

  w.answerCommitment(promise.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 1, 'one call the user made is one record');
  assert.equal(w.occurrences.lastInteraction(3).channel, 'phone', 'and the fuller record is the one kept');
  assert.ok(w.person(3).lastTended, 'the outreach clock moves on the contact, not on who wrote it down');
});

/* And the same in the other order — the completion writes first, then the model reports
   the call it was. Still one record, because the claim names the same commitment. */
test('reporting the call after completing the commitment does not write it twice', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');

  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', channel: 'phone', completes_commitment_id: promise.id }]
  });
  assert.equal(spoken.written.interactions.length, 0);
  assert.equal(spoken.duplicates.length, 1, 'the model is told it was already held, not that it failed');
  assert.equal(w.occurrences.interactions(3).length, 1);
});

/* The claim is checked, never believed. A commitment id that names somebody else cannot
   fold this call into theirs — the link is dropped and the call is kept on its own. */
test('a commitment link that does not belong to these people is not honoured', () => {
  const w = world();
  const jamie = w.said(1, { person_ref: 'Jamie', text: 'text her', kind: 'intention', completion_effect: 'interaction' });
  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', completes_commitment_id: jamie.id }]
  });
  assert.equal(spoken.written.interactions.length, 1, 'the call still gets its record');
  assert.equal(w.occurrences.lastInteraction(3).provenance.sourceId, null, 'and claims to be nothing else');

  w.answerCommitment(jamie.id, 'did');
  assert.equal(w.occurrences.interactions(4).length, 1, 'Jamie’s text is her own record');
  assert.equal(w.occurrences.interactions(3).length, 1, 'and Dad’s call is still there');
});

/* I — the same person, no claim that the two are the same thing. Preserve both, and leave
   the commitment for the user to answer. Hearth may not decide that a call about the car
   was the conversation about school it was waiting for. */
test('a call about something else does not become the commitment, and neither is lost', () => {
  const w = world();
  const school = w.said(1, {
    person_ref: 'Dad', text: 'talk to Dad about school', kind: 'intention', completion_effect: 'interaction'
  });
  w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Dad called about the car', channel: 'phone' }]
  });

  assert.equal(w.occurrences.interactions(3).length, 1, 'the car call is recorded');
  assert.equal(w.commitments.find(school.id).status, 'open', 'and the school conversation is still owed');
  assert.equal(w.commitments.unresolved({ personId: 3 }).length, 1);

  // Later, the user actually has that conversation. Now there are two, because there were two.
  w.answerCommitment(school.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 2);
});

/* The identity the coordinator stamps and the identity the domain looks for have to be
   the same string, or one call quietly becomes two. The coordinator mirrors it so it can
   plan a mutation without the domain modules loaded; this is what catches the drift. */
test('the causal identity the agent writes is the one the completion looks for', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', completes_commitment_id: promise.id }]
  });
  const recorded = w.occurrences.lastInteraction(3);
  assert.equal(recorded.provenance.sourceId, Commitments.completionSourceId(promise.id));
  assert.equal(w.occurrences.bySourceId(Commitments.completionSourceId(promise.id)).length, 1);
  assert.equal(
    Commitments.findCompletionOccurrence(w.occurrences, promise.id).id, recorded.id,
    'the domain finds what the agent wrote, by cause and not by clock'
  );
});

// ── Independent interactions, however close together ────────────────────────

/* E — noon and five o'clock. Two calls, two records. This is the case the six-hour rule
   got wrong, and it is an ordinary Tuesday. */
test('two calls with the same person five hours apart are two occurrences', () => {
  const w = world();
  w.coordinator.apply({
    mutationId: 'turn-noon',
    interactions: [{ person_ref: 'Dad', title: 'I called Dad about school', occurred_at: '2026-08-19T12:00:00Z' }]
  });
  w.coordinator.apply({
    mutationId: 'turn-evening',
    interactions: [{ person_ref: 'Dad', title: 'Dad called me about the car', occurred_at: '2026-08-19T17:00:00Z' }]
  });

  const history = w.occurrences.interactions(3);
  assert.equal(history.length, 2, 'both happened, so Hearth holds both');
  assert.deepEqual(history.map(o => o.title), ['Dad called me about the car', 'I called Dad about school']);
});

/* F — five minutes apart, which is as close as two separate things get. Nothing hidden
   remains that would fold them together. */
test('two interactions five minutes apart are two occurrences', () => {
  const w = world();
  w.coordinator.apply({
    mutationId: 'turn-a',
    interactions: [{ person_ref: 'Dad', title: 'Quick call', occurred_at: '2026-08-19T12:00:00Z' }]
  });
  w.coordinator.apply({
    mutationId: 'turn-b',
    interactions: [{ person_ref: 'Dad', title: 'He rang straight back', occurred_at: '2026-08-19T12:05:00Z' }]
  });
  assert.equal(w.occurrences.interactions(3).length, 2);
});

/* G — a text, then a call half an hour later. Different channels, same person, and two
   real moments. Similarity is not sameness. */
test('a text and a call from the same person are two occurrences', () => {
  const w = world();
  w.coordinator.apply({
    mutationId: 'turn-text',
    interactions: [{ person_ref: 'Jamie', title: 'I texted Jamie', channel: 'text', occurred_at: '2026-08-19T14:00:00Z' }]
  });
  w.coordinator.apply({
    mutationId: 'turn-call',
    interactions: [{ person_ref: 'Jamie', title: 'Jamie called me', channel: 'phone', occurred_at: '2026-08-19T14:30:00Z' }]
  });

  const history = w.occurrences.interactions(4);
  assert.equal(history.length, 2);
  assert.deepEqual(history.map(o => o.channel), ['phone', 'text']);
  assert.equal(w.occurrences.interactions(4, { channels: ['text'] }).length, 1);
});

/* A commitment completed the same afternoon as an unrelated call is still its own record.
   The completion is evidence about the commitment, and about nothing else that day. */
test('a completion minutes after an unrelated call records its own occurrence', () => {
  const w = world();
  const justBefore = Date.now() - 15 * 60000;
  w.occurrences.recordInteraction({ participantIds: ['3'], title: 'Dad called about the car', occurredAt: justBefore });
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him about school', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 2, 'two conversations, held as two');
});

/* A call last month and a call today were never in any danger, and still are not. */
test('an older interaction does not suppress a new confirmation', () => {
  const w = world();
  const monthAgo = Date.now() - 30 * 86400000;
  w.occurrences.recordInteraction({ participantIds: ['3'], title: 'Sunday lunch', occurredAt: monthAgo });
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');
  assert.equal(w.occurrences.interactions(3).length, 2);
});

// ── "When did I last talk to Dad?" ──────────────────────────────────────────

/* The retrieval behind the question, not the sentence a model would say about it.
   get_recent_interactions reads exactly this. */
test('the confirmed call is what recent-interaction retrieval finds', () => {
  const w = world();
  const before = Date.now();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  assert.equal(w.occurrences.lastInteraction(3), null, 'before the user confirms, Hearth knows of no contact');

  w.answerCommitment(promise.id, 'did');

  const last = w.occurrences.lastInteraction(3);
  assert.ok(last, 'the occurrence created by the confirmed commitment is visible to the canonical retrieval');
  assert.ok(last.occurredAt >= before);
  assert.equal(w.occurrences.interactions(3, { since: before - 1000 }).length, 1);
  /* Asked specifically about seeing him, an unknown channel is not offered as a meeting. */
  assert.deepEqual(w.occurrences.interactions(3, { channels: ['in_person'] }), []);
});

/* Section 13 of the correction: two conversations in one day, and the retrieval that has
   to answer for them. Both are held, the newest is what "when did I last talk to Dad"
   finds, and the earlier one is still there to be found. */
test('two interactions in one day are both retrievable, newest first', () => {
  const w = world();
  const noon = Date.parse('2026-08-19T12:00:00Z');
  const evening = Date.parse('2026-08-19T17:00:00Z');
  w.occurrences.recordInteraction({ participantIds: ['3'], title: 'I called Dad about school', occurredAt: noon });
  w.occurrences.recordInteraction({ participantIds: ['3'], title: 'Dad called me about the car', occurredAt: evening });

  const history = w.occurrences.interactions(3);
  assert.equal(history.length, 2);
  assert.equal(w.occurrences.lastInteraction(3).occurredAt, evening, 'the latest is the answer');
  assert.equal(w.occurrences.lastInteraction(3).title, 'Dad called me about the car');
  assert.equal(w.occurrences.interactions(3, { since: noon }).length, 2, 'and the earlier one is still there');
  assert.equal(w.occurrences.interactions(3, { since: evening }).length, 1);
});

/* Section 9 of the correction, held on its own. The clock follows whether they spoke,
   never whether this particular call was the one that wrote it down. */
test('the outreach clock moves on a completion that reused an existing record', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', completes_commitment_id: promise.id }]
  });
  const before = w.person(3).lastTended;
  assert.equal(before, undefined, 'nothing has answered for Dad yet');

  const result = Commitments.recordCompletionInteraction({
    commitment: { ...w.commitments.find(promise.id), completedAt: Date.now() }, occurrences: w.occurrences
  });
  assert.equal(result.created, false, 'the record was already there');
  assert.equal(result.interaction, true, 'and they still spoke');

  w.answerCommitment(promise.id, 'did');
  assert.ok(w.person(3).lastTended, 'so the clock moves');
  assert.equal(w.occurrences.interactions(3).length, 1);
});

test('a completed non-interaction stays invisible to the same question', () => {
  const w = world();
  const reminder = w.said(1, {
    person_ref: 'Mom', text: 'buy Mom a birthday gift', kind: 'reminder', completion_effect: 'non_interaction'
  });
  w.answerCommitment(reminder.id, 'did');
  assert.equal(w.occurrences.lastInteraction(6), null);
});

// ── The domain rule itself ──────────────────────────────────────────────────

test('the rule is read from the action, never from the kind of commitment', () => {
  const promiseToCall = { id: 'a', personId: '3', kind: 'promise', completionEffect: 'interaction' };
  const promiseToBuy = { id: 'b', personId: '3', kind: 'promise', completionEffect: 'non_interaction' };
  const reminderToAsk = { id: 'c', personId: '3', kind: 'reminder', completionEffect: 'interaction' };

  assert.equal(Commitments.completionIsInteraction(promiseToCall), true);
  assert.equal(Commitments.completionIsInteraction(promiseToBuy), false,
    'a promise is not contact merely because it is a promise');
  assert.equal(Commitments.completionIsInteraction(reminderToAsk), true,
    'a reminder is contact when the thing to be reminded of was contact');
  assert.equal(Commitments.completionEffectOf({ completionEffect: 'nonsense' }), 'unknown');
  assert.equal(Commitments.completionEffectOf({}), 'unknown');
  assert.equal(Commitments.completionIsInteraction({ id: 'd', personId: null, completionEffect: 'interaction' }), false,
    'contact needs somebody to have been contacted');
});

test('the completion writer reports what it did rather than what it attempted', () => {
  const w = world();
  const commitment = { id: 'x1', personId: '3', text: 'call him', completionEffect: 'interaction', completedAt: Date.now() };

  const none = Commitments.recordCompletionInteraction({ commitment, occurrences: null });
  assert.equal(none.ok, false);
  assert.equal(none.created, false);
  assert.equal(none.reason, 'occurrences_unavailable');

  const written = Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences });
  assert.equal(written.created, true);
  const again = Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences });
  assert.equal(again.created, false);
  assert.equal(again.reason, 'already_recorded');
  assert.equal(again.occurrenceId, written.occurrenceId);

  const untold = Commitments.recordCompletionInteraction({
    commitment: { id: 'x2', personId: '3', text: 'sort it out' }, occurrences: w.occurrences
  });
  assert.equal(untold.ok, true);
  assert.equal(untold.created, false);
  assert.equal(untold.reason, 'not_an_interaction');
});

/* Whether they spoke and whether this call wrote it down are separate answers, and the
   writer reports both. Anything that follows from contact reads the first. */
test('the completion writer separates “they spoke” from “this call wrote it”', () => {
  const w = world();
  const commitment = { id: 'y1', personId: '3', text: 'call him', completionEffect: 'interaction', completedAt: Date.now() };

  const first = Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences });
  assert.deepEqual(
    { interaction: first.interaction, created: first.created },
    { interaction: true, created: true }
  );
  const second = Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences });
  assert.deepEqual(
    { interaction: second.interaction, created: second.created },
    { interaction: true, created: false }
  );

  const errand = Commitments.recordCompletionInteraction({
    commitment: { id: 'y2', personId: '3', text: 'buy flowers', completionEffect: 'non_interaction' },
    occurrences: w.occurrences
  });
  assert.equal(errand.interaction, false, 'an errand is not contact, so nothing follows from it');

  const nowhere = Commitments.recordCompletionInteraction({ commitment, occurrences: null });
  assert.equal(nowhere.interaction, true, 'the call happened even when Hearth has nowhere to put it');
  assert.equal(nowhere.ok, false, 'and Hearth says so rather than reporting a record it does not hold');
});

/* The completion occurrence explains itself: what wrote it, which commitment it was, and
   the derived identity a second execution finds. */
test('a completion occurrence carries the provenance that explains why it exists', () => {
  const w = world();
  const promise = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });
  w.answerCommitment(promise.id, 'did');

  const provenance = w.occurrences.lastInteraction(3).provenance;
  assert.equal(Commitments.COMPLETION_SOURCE_TYPE, 'commitment_completion');
  assert.equal(provenance.sourceType, Commitments.COMPLETION_SOURCE_TYPE);
  assert.equal(provenance.sourceId, `commitment:${promise.id}`);
  assert.equal(provenance.mutationId, `commitment-completion:${promise.id}`);
  assert.equal(w.occurrences.byMutationId(`commitment-completion:${promise.id}`).length, 1);
});

/* Section 14 of the correction: what a build before `sourceId` existed wrote is still
   this commitment's completion, and is found rather than written beside. */
test('a completion occurrence written before sourceId existed is still found', () => {
  const w = world();
  const commitment = { id: 'legacy-9', personId: '3', text: 'call him', completionEffect: 'interaction', completedAt: Date.now() };
  w.occurrences.recordInteraction({
    participantIds: ['3'], title: 'call him', occurredAt: Date.now() - 60000,
    provenance: { sourceType: 'commitment_completion', mutationId: 'commitment-completion:legacy-9' }
  });
  assert.equal(w.occurrences.lastInteraction(3).provenance.sourceId, null, 'the old record carries no causal id');

  const result = Commitments.recordCompletionInteraction({ commitment, occurrences: w.occurrences });
  assert.equal(result.created, false);
  assert.equal(result.reason, 'already_recorded');
  assert.equal(w.occurrences.interactions(3).length, 1);
});

/* ── Closing the loop by saying the thing itself happened ─────────────────────────────────

   The last step of `life input → … → action → outcome understood`, told as the user tells
   it. They promised to call Dad. They called Dad. They say "I called Dad" — and Hearth's
   answer to that has to be that the promise is kept, not a second question about whether
   they kept it.

   Before this, `record_interaction`'s `completes_commitment_id` stamped the occurrence with
   the commitment's causal identity and left the commitment open, so the two stores held
   opposite answers to one question and Tending went on asking. These assert the whole arc
   through the real coordinator, the real stores, and the real attention projection Tending
   renders — not the field that fixed it. */

const asksAbout = (commitments, occurrences, people, at) => Attention.createAttentionProjection({
  store: null,
  getPeople: () => people,
  getCommitments: () => commitments,
  getOccurrences: () => occurrences,
  now: () => at
}).surfaced().map(item => item.headline);

test('saying the call happened closes the promise it kept, and Tending stops asking', () => {
  const w = world();
  const at = Date.now();
  const promise = w.said(1, {
    person_ref: 'Dad', text: 'call him', kind: 'promise',
    completion_effect: 'interaction', due_at: new Date(at + 2 * 3600000).toISOString()
  });
  assert.match(asksAbout(w.COMMITMENTS, w.occurrences, w.PEOPLE, at).join(' '), /You told Dad you’d call him/,
    'the promise is what Tending is asking about before the call');

  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Dad', title: 'Called Dad', channel: 'phone', completes_commitment_id: promise.id }]
  });

  assert.equal(spoken.ok, true);
  assert.deepEqual(spoken.closed, [promise.id], 'the receipt says which promise this settled');
  assert.equal(w.commitments.find(promise.id).status, 'closed');
  assert.equal(w.commitments.find(promise.id).outcome, 'kept', 'kept, never let go');
  assert.equal(w.commitments.unresolved().length, 0);
  assert.deepEqual(asksAbout(w.COMMITMENTS, w.occurrences, w.PEOPLE, at), [],
    'nothing is left asking the user to do what they just said they did');

  assert.equal(w.occurrences.interactions(3).length, 1, 'one call, one record');
  assert.equal(w.occurrences.lastInteraction(3).channel, 'phone');
});

/* The claim is still checked before it is acted on. A commitment id belonging to somebody
   else cannot close their promise by being named in a call with a different person — and
   the call itself is still kept, on its own. */
test('a call naming someone else’s commitment closes nothing', () => {
  const w = world();
  const dads = w.said(1, { person_ref: 'Dad', text: 'call him', kind: 'promise', completion_effect: 'interaction' });

  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Jamie', title: 'Called Jamie', channel: 'phone', completes_commitment_id: dads.id }]
  });

  assert.equal(spoken.ok, true);
  assert.deepEqual(spoken.closed, [], 'an unverifiable link settles nothing');
  assert.equal(w.commitments.find(dads.id).status, 'open', 'the promise to Dad is still owed');
  assert.equal(w.occurrences.interactions(4).length, 1, 'and the call with Jamie is kept on its own');
});

/* A promise whose keeping was never contact — "order Mom flowers" — closes the same way
   when the user reports doing it, and still claims no conversation with her. */
test('reporting a non-contact errand settles it without inventing a conversation', () => {
  const w = world();
  const errand = w.said(1, { person_ref: 'Mom', text: 'order her flowers', kind: 'promise', completion_effect: 'non_interaction' });

  const spoken = w.coordinator.apply({
    mutationId: 'turn-2',
    interactions: [{ person_ref: 'Mom', title: 'Ordered the flowers', completes_commitment_id: errand.id }]
  });

  assert.deepEqual(spoken.closed, [errand.id]);
  assert.equal(w.commitments.find(errand.id).status, 'closed');
  // The user reported one thing happening, so exactly one record exists — and completing it
  // again writes nothing more, because the record it would look for is already there.
  assert.equal(w.occurrences.interactions(6).length, 1);
  const again = Commitments.recordCompletionInteraction({
    commitment: w.commitments.find(errand.id), occurrences: w.occurrences
  });
  assert.equal(again.created, false, 'no second record of one errand');
});
