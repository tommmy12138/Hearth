/* The rules between a draft and a sent email.

   Everything here is about one property: that no sequence of calls produces a sendable draft
   the user has not just approved. The tests are written as sequences rather than as unit
   assertions for that reason — the failure worth catching is not "approve sets a field", it
   is "these six calls in this order left it sendable".

   The second half grades the restraint. A composed reply must not assert availability, a
   promise, or a time nobody named, and the check has to hold against any composer, so it is
   exercised directly on bodies rather than through the one that ships. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);

const reply = require('../js/domain/email-reply.js');

const NOW = new Date(2026, 8, 9, 9, 0, 0).getTime();
const at = when => () => when;

let sequence = 0;
const store = (now = NOW) => reply.createReplyDraftStore({
  now: at(now),
  createId: () => `draft-${++sequence}`
});

const TARGET = {
  provider: 'email',
  sourceId: 'm1',
  threadId: 't1',
  recipient: { name: 'Jenny Alvarez', address: 'jenny@example.com' },
  personId: '1',
  personName: 'Jenny Alvarez',
  subject: 'Re: Thursday',
  body: 'Hi Jenny,\n\nLet me check and come back to you.\n\nTommy'
};

const fresh = (drafts, patch = {}) => drafts.create({ ...TARGET, ...patch }).draft;

/* ── The record ─────────────────────────────────────────────────────────────────────── */

test('a draft with no provider, no source message, or no address is not a draft', () => {
  const drafts = store();
  assert.equal(drafts.create({ ...TARGET, provider: '' }).ok, false);
  assert.equal(drafts.create({ ...TARGET, sourceId: '' }).ok, false);
  assert.equal(drafts.create({ ...TARGET, recipient: { name: 'Jenny', address: '' } }).ok, false);
  assert.equal(drafts.create({ ...TARGET, recipient: { name: 'Jenny', address: 'not-an-address' } }).ok, false);
  assert.equal(drafts.size(), 0, 'and nothing half-made is left behind');
});

test('a new draft is unapproved, unsent, and at version one', () => {
  const drafts = store();
  const draft = fresh(drafts);
  assert.equal(draft.version, 1);
  assert.equal(draft.status, reply.DRAFT_STATUS.OPEN);
  assert.equal(draft.approval, null);
  assert.equal(draft.send.state, reply.SEND_STATE.UNSENT);
  assert.equal(drafts.sendable(draft.id).reason, 'approval_required');
});

test('inspecting a draft returns what would be sent, including where it is going', () => {
  const drafts = store();
  const draft = fresh(drafts);
  const found = drafts.find(draft.id);
  assert.equal(found.recipient.address, 'jenny@example.com');
  assert.equal(found.threadId, 't1');
  assert.equal(found.sourceId, 'm1');
  assert.equal(found.personId, '1');
});

/* ── Approval ───────────────────────────────────────────────────────────────────────── */

test('an approved current version may send, and nothing else may', () => {
  const drafts = store();
  const draft = fresh(drafts);
  assert.equal(drafts.approve(draft.id).ok, true);
  assert.equal(drafts.sendable(draft.id).ok, true);
});

test('editing bumps the version and leaves the earlier approval unusable', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  const edited = drafts.edit(draft.id, 'Hi Jenny,\n\nThursday is tight for me.\n\nTommy').draft;
  assert.equal(edited.version, 2);
  assert.equal(edited.approval.version, 1, 'the approval is kept as the true record of what was answered');
  const blocked = drafts.sendable(draft.id);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'approval_stale', 'and it is stale rather than merely missing');
  assert.equal(drafts.approve(draft.id).ok, true);
  assert.equal(drafts.sendable(draft.id).ok, true, 'approving the new version restores it');
});

test('an edit that changes nothing is not an edit, and does not cost the user their approval', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  const same = drafts.edit(draft.id, TARGET.body);
  assert.equal(same.unchanged, true);
  assert.equal(same.draft.version, 1);
  assert.equal(drafts.sendable(draft.id).ok, true);
});

test('an approval belongs to a fingerprint, so a view that has gone stale cannot give one', () => {
  const drafts = store();
  const draft = fresh(drafts);
  const staleView = drafts.fingerprint(draft.id);
  drafts.edit(draft.id, 'Hi Jenny,\n\nDifferent words entirely.\n\nTommy');
  const refused = drafts.approve(draft.id, { expectedFingerprint: staleView });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'stale_view');
  assert.equal(drafts.sendable(draft.id).reason, 'approval_required');
});

test('an empty draft cannot be approved and cannot be sent', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.edit(draft.id, '   ');
  assert.equal(drafts.approve(draft.id).reason, 'empty_body');
  assert.equal(drafts.sendable(draft.id).reason, 'empty_body');
});

/* ── Discarding and sending ─────────────────────────────────────────────────────────── */

test('a discarded draft cannot send, however it was approved before', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  assert.equal(drafts.discard(draft.id).ok, true);
  assert.equal(drafts.sendable(draft.id).reason, 'draft_discarded');
  assert.equal(drafts.approve(draft.id).ok, false, 'and it cannot be approved back into life');
});

test('a sent draft cannot be sent again, edited, or discarded', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  assert.equal(drafts.markSent(draft.id, { messageId: 'sent-1' }).ok, true);
  assert.equal(drafts.sendable(draft.id).reason, 'already_sent');
  assert.equal(drafts.edit(draft.id, 'too late').ok, false);
  assert.equal(drafts.discard(draft.id).reason, 'already_sent');
});

test('a send with no provider message id is not a send', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  const refused = drafts.markSent(draft.id, { messageId: '' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'missing_provider_result');
  assert.equal(drafts.find(draft.id).status, reply.DRAFT_STATUS.OPEN, 'so the draft is still simply unsent');
});

test('a failure leaves the draft open, the approval standing, and the key unchanged', () => {
  const drafts = store();
  const draft = fresh(drafts);
  drafts.approve(draft.id);
  const key = drafts.idempotencyKey(draft.id);
  drafts.markAttempt(draft.id);
  drafts.markFailed(draft.id, 'provider_send_failed');
  assert.equal(drafts.find(draft.id).status, reply.DRAFT_STATUS.OPEN);
  assert.equal(drafts.sendable(draft.id).ok, true, 'so trying again needs no second approval');
  assert.equal(drafts.idempotencyKey(draft.id), key, 'and the retry is the same message, not a new one');
});

test('the idempotency key follows the version, so different words are a different message', () => {
  const drafts = store();
  const draft = fresh(drafts);
  const first = drafts.idempotencyKey(draft.id);
  drafts.edit(draft.id, 'Hi Jenny,\n\nSomething else.\n\nTommy');
  assert.notEqual(drafts.idempotencyKey(draft.id), first);
});

test('authorship records whether the user rewrote it, and always that they approved it', () => {
  const drafts = store();
  const untouched = fresh(drafts);
  assert.equal(drafts.authorship(untouched.id), reply.AUTHORSHIP.DRAFTED_AND_APPROVED);
  const rewritten = fresh(drafts);
  drafts.edit(rewritten.id, 'Hi Jenny,\n\nMy own words.\n\nTommy');
  assert.equal(drafts.authorship(rewritten.id), reply.AUTHORSHIP.EDITED_AND_APPROVED);
});

/* ── The whole sequence the phase names ─────────────────────────────────────────────── */

test('created, approved, edited, refused, re-approved, sent, refused again', () => {
  const drafts = store();
  const draft = fresh(drafts);
  const seen = [];
  seen.push(drafts.sendable(draft.id).reason);          // not approved
  drafts.approve(draft.id);
  seen.push(drafts.sendable(draft.id).ok);              // version 1 may go
  drafts.edit(draft.id, 'Hi Jenny,\n\nSecond thoughts.\n\nTommy');
  seen.push(drafts.sendable(draft.id).reason);          // version 1 approval is not version 2
  drafts.approve(draft.id);
  seen.push(drafts.sendable(draft.id).ok);
  drafts.markSent(draft.id, { messageId: 'sent-9' });
  seen.push(drafts.sendable(draft.id).reason);
  assert.deepEqual(seen, ['approval_required', true, 'approval_stale', true, 'already_sent']);
});

/* ── Restraint ──────────────────────────────────────────────────────────────────────── */

const INCOMING = {
  incoming: { subject: 'Thursday', body: 'Hey! Are we still good for dinner Thursday at 6?' }
};

test('an availability the user never stated is not invented, even though the email named the time', () => {
  const found = reply.unsupportedClaims('Hi Jenny,\n\nThursday at 6 works perfectly.\n\nTommy', INCOMING);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'availability');
  assert.equal(found[0].reason, 'not_stated_by_user');
});

test('a promise the user never made is not invented', () => {
  const found = reply.unsupportedClaims("I'll send them tonight.", {
    incoming: { body: 'Can you send the photos tonight?' }
  });
  assert.ok(found.some(one => one.kind === 'promise'));
});

test('attendance nobody confirmed is not invented', () => {
  const found = reply.unsupportedClaims("See you then. I'll be there at 6.", INCOMING);
  assert.ok(found.some(one => one.kind === 'availability'));
});

test('a time that appears nowhere in the conversation is refused', () => {
  const found = reply.unsupportedClaims('Could we make it 8:30 instead?', INCOMING);
  assert.deepEqual(found.map(one => one.kind), ['stated_detail']);
  assert.equal(found[0].sentence, '8:30');
});

test('echoing a time the other person named is not a claim', () => {
  assert.deepEqual(reply.unsupportedClaims('You mentioned Thursday at 6.', INCOMING), []);
});

test('what the user actually said may be said back to the person they said it about', () => {
  const context = { ...INCOMING, instruction: 'Reply to Jenny and tell her Thursday works' };
  assert.deepEqual(reply.unsupportedClaims('Hi Jenny,\n\nThursday works.\n\nTommy', context), []);
});

test('a question about availability does not license an answer about it', () => {
  const context = { ...INCOMING, instruction: 'Reply to Jenny and ask whether Thursday works for her sister too' };
  const found = reply.unsupportedClaims('Thursday works for me.', context);
  assert.ok(found.some(one => one.kind === 'availability'),
    'the vocabulary overlaps, but a question is not a statement of its own subject');
});

test('a promise Hearth already holds as a commitment may be repeated', () => {
  const context = {
    incoming: { body: 'Can you send the photos?' },
    commitments: [{ id: 'c1', text: 'send Jenny the photos', kind: 'promise' }],
    instruction: 'tell her I will send the photos'
  };
  assert.deepEqual(reply.unsupportedClaims('I will send the photos.', context), []);
});

/* ── The restrained composer ────────────────────────────────────────────────────────── */

test('with nothing to go on, the composer leaves the answer to the user and says so', () => {
  const composed = reply.composeRestrainedReply({
    person: { name: 'Jenny Alvarez' }, user: { name: 'Tommy' }, ...INCOMING
  });
  assert.equal(composed.requiresUserInput, true);
  assert.ok(composed.body.includes(reply.PLACEHOLDER));
  assert.ok(composed.body.startsWith('Hi Jenny,'));
  assert.ok(composed.body.trimEnd().endsWith('Tommy'));
  assert.deepEqual(reply.unsupportedClaims(composed.body, INCOMING), [],
    'and what it did write claims nothing');
});

test('the user’s own instruction becomes the reply, in their words', () => {
  const context = {
    person: { name: 'Jenny Alvarez' }, user: { name: 'Tommy' }, ...INCOMING,
    instruction: 'Reply to Jenny and tell her Thursday works'
  };
  const composed = reply.composeRestrainedReply(context);
  assert.equal(composed.requiresUserInput, false);
  assert.ok(composed.body.includes('Thursday works.'));
  assert.deepEqual(reply.unsupportedClaims(composed.body, context), []);
});

test('an instruction that carries no message for anybody yields no words', () => {
  assert.equal(reply.instructionClause('what has Jenny been up to'), null);
  assert.equal(reply.instructionClause(''), null);
  const composed = reply.composeRestrainedReply({ person: { name: 'Jenny' }, instruction: 'have a look at her email' });
  assert.equal(composed.requiresUserInput, true);
});
