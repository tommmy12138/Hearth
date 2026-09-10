/* Hearth must never ask how something went before it has happened.

   `fireside_commitments` gained `kind` and `dueAt` when the domain module landed, and the
   only surface reading it was never taught either. So every commitment was asked about with
   "How did it go with Dad?" — including a promise to call him tomorrow, asked about today,
   where every available answer was untrue and three of them wrote records claiming contact
   had occurred. `dueAt`, added precisely so "tomorrow" would survive the sentence it
   arrived in, changed nothing the user ever saw.

   The scenarios below are the ones from the fix brief, and each asserts both halves: the
   sentence Hearth says, and — more importantly — what it writes. A kept promise is evidence
   two people spoke only when the thing promised was speaking to them; see
   tests/commitment-completion.mjs for that rule end to end.

   The prompt and ripeness functions are lifted out of `js/app.js` and evaluated here.
   `js/app.js` is a browser file with a boot sequence and cannot be imported; the functions
   under test are pure, so extracting them by name keeps the assertions honest — if one is
   renamed or deleted, the extraction fails loudly rather than testing a stale copy. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP = readFileSync('js/app.js', 'utf8');

function extract(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js — the commitment surface has been renamed or removed`);
  let depth = 0, i = APP.indexOf('{', start);
  const open = i;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}') { depth--; if (depth === 0) break; }
  }
  return APP.slice(start, i + 1);
}

/* Pulled from the source rather than restated here, so the window the tests reason about
   is the window the product actually uses. */
function constant(name) {
  const match = APP.match(new RegExp(`const ${name} = ([^;]+);`));
  assert.ok(match, `${name} is missing from js/app.js`);
  return `const ${name} = ${match[1]};`;
}

const sandbox = new Function(`
  ${constant('COMMITMENT_LEAD_MS')}
  ${extract('commitmentKind')}
  ${extract('commitmentDueAt')}
  ${extract('commitmentIsRipe')}
  ${extract('commitmentPrompt')}
  const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  return { commitmentKind, commitmentDueAt, commitmentIsRipe, commitmentPrompt };
`)();

const personRowSandbox = new Function(`
  const PEOPLE = [{ id: 3, name: 'Dad Rivera' }];
  const personById = id => PEOPLE.find(person => String(person.id) === String(id)) || null;
  ${extract('commitmentKind')}
  ${extract('personKnowledgeDate')}
  ${extract('personIntentionRowMarkup')}
  const escapeHtml = s => String(s).replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  return { personIntentionRowMarkup };
`)();

/* The Tending row itself, so what the user reads is asserted rather than inferred from the
   record behind it. */
const rowSandbox = new Function(`
  const PEOPLE = [{ id: 3, name: 'Dad Rivera' }];
  const personById = id => PEOPLE.find(person => String(person.id) === String(id)) || null;
  const esc = s => String(s).replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  ${extract('commitmentKind')}
  ${extract('bucketFor')}
  ${extract('commitmentRowMarkup')}
  return { commitmentRowMarkup };
`)();

const { commitmentKind, commitmentDueAt, commitmentIsRipe, commitmentPrompt } = sandbox;

const HOUR = 3600000;
const DAY = 86400000;
const now = Date.now();

const labels = c => commitmentPrompt(c).answers.map(a => a.label);

// ── "I told Dad I'd call him tomorrow." ──────────────────────────────────────

test('a promise due tomorrow is not surfaced today', () => {
  const promise = { id: 'c1', kind: 'promise', personId: 3, personName: 'Dad Rivera', text: 'call him', dueAt: now + DAY, made: now };
  assert.equal(commitmentIsRipe(promise, now), false,
    'a promise due tomorrow is not today’s business, and asking about it today has no true answer');
});

test('a promise reads as something told to a person, and never as concluded', () => {
  const promise = { id: 'c1', kind: 'promise', personId: 3, personName: 'Dad Rivera', text: 'call him', dueAt: now, made: now - DAY };
  const prompt = commitmentPrompt(promise);

  assert.equal(prompt.question, 'You told Dad you’d call him.');
  assert.equal(/how did it go/i.test(prompt.question), false, 'nothing has happened yet');
  assert.deepEqual(labels(promise), ['I did', 'Not yet', 'Let it go']);
});

test('a promise becomes ripe once it is close enough to act on', () => {
  const soon = { id: 'c1', kind: 'promise', dueAt: now + 2 * HOUR, made: now };
  const later = { id: 'c2', kind: 'promise', dueAt: now + 3 * DAY, made: now };
  assert.equal(commitmentIsRipe(soon, now), true);
  assert.equal(commitmentIsRipe(later, now), false);
});

// ── "I should call Grandma this week." ───────────────────────────────────────

test('an intention is never described as a promise made to anyone', () => {
  const intention = { id: 'c2', kind: 'intention', personId: 7, personName: 'Grandma Lee', text: 'call Grandma this week', dueAt: now, made: now };
  const prompt = commitmentPrompt(intention);

  assert.equal(prompt.question, 'You wanted to call Grandma this week.');
  assert.equal(/you told/i.test(prompt.question), false,
    'saying "you told Grandma you would" invents an obligation to another person that the user never made');
  assert.equal(/how did it go/i.test(prompt.question), false);
  assert.match(prompt.sub, /Nothing is owed/);
});

test('person-sheet rows preserve promise and private-intention semantics', () => {
  const promise = {
    id: 'profile-promise', kind: 'promise', personId: 3, owedToPersonId: 3,
    personName: 'Dad Rivera', text: 'bring the family recipe', dueAt: now + DAY
  };
  const intention = {
    id: 'profile-intention', kind: 'intention', personId: 3, owedToPersonId: null,
    personName: 'Dad Rivera', text: 'write down the story about the cabin', dueAt: now + 2 * DAY
  };
  const promisedRow = personRowSandbox.personIntentionRowMarkup(promise);
  const intentionRow = personRowSandbox.personIntentionRowMarkup(intention);

  assert.match(promisedRow, /bring the family recipe/);
  assert.match(promisedRow, /You told Dad/,
    'only a promise carrying an owed party may be presented as something told to them');
  assert.match(intentionRow, /write down the story about the cabin/);
  assert.match(intentionRow, /You meant to/);
  assert.doesNotMatch(intentionRow, /promis|owed|you told/i,
    'a private resolve must not acquire a social debt on the person page');
});

// ── "Remind me to ask Jamie about her move Friday." ──────────────────────────

test('a reminder reads as a request, not a debt', () => {
  const reminder = { id: 'c3', kind: 'reminder', personId: 4, personName: 'Jamie Okafor', text: 'ask Jamie about her move', dueAt: now, made: now };
  const prompt = commitmentPrompt(reminder);

  assert.equal(prompt.question, 'You asked me to remind you: ask Jamie about her move');
  assert.equal(/you told|you promised/i.test(prompt.question), false);
  assert.match(prompt.sub, /not a promise/);
  assert.deepEqual(labels(reminder), ['Done', 'Remind me again', 'Let it go']);
});

// ── "Follow up with Alex after his interview." ───────────────────────────────

test('a follow-up is the only kind that asks how something went', () => {
  const followUp = { id: 'c4', kind: 'follow_up', personId: 5, personName: 'Alex Chen', text: 'reach out to Alex Chen', made: now - DAY };
  const prompt = commitmentPrompt(followUp);

  assert.equal(prompt.question, 'How did it go with Alex?');
  assert.deepEqual(labels(followUp), ['We connected', 'I’m waiting to hear back', 'It felt hard', 'I didn’t reach out']);
});

test('a follow-up is always ripe, because it is about something already done', () => {
  assert.equal(commitmentIsRipe({ kind: 'follow_up', dueAt: now + 30 * DAY, made: now }, now), true);
});

test('a record written before kinds existed is treated as a follow-up', () => {
  const legacy = { id: 'old', personId: 2, personName: 'Ruth Adeyemi', text: 'reach out to Ruth Adeyemi', made: now - 2 * DAY };
  assert.equal(commitmentKind(legacy), 'follow_up',
    'every record written before this field existed was a post-outreach follow-up, which is what they are');
  assert.match(commitmentPrompt(legacy).question, /^How did it go/);
});

// ── Ordering ────────────────────────────────────────────────────────────────

test('due time orders the queue, and creation time is only the fallback', () => {
  const old = { id: 'a', kind: 'follow_up', made: now - 10 * DAY };
  const dueSoon = { id: 'b', kind: 'promise', dueAt: now + HOUR, made: now };
  const sorted = [old, dueSoon].sort((x, y) => commitmentDueAt(x) - commitmentDueAt(y) || (x.made || 0) - (y.made || 0));
  assert.deepEqual(sorted.map(c => c.id), ['a', 'b']);

  const undated = { id: 'c', kind: 'follow_up', made: now - DAY };
  assert.equal(commitmentDueAt(undated), undated.made, 'an undated commitment still has to sort somewhere sensible');
  assert.equal(commitmentDueAt({ kind: 'promise' }), 0);
});

// ── What must not be written ────────────────────────────────────────────────

/* The behavioural half. What "I did" writes depends on what was done, and both halves of
   the answer are gated on the same reading: an action that was contact closes the
   commitment, records one occurrence, and moves the outreach clock; an action that was not
   — or one Hearth was never told about — closes and changes nothing about the relationship.
   Anything else lets the outreach clock say somebody was reached on a day the interaction
   history says nobody was. The full behaviour is exercised in tests/commitment-completion.mjs;
   this only holds the shape of the gate in place. */
test('what a kept commitment writes is decided by whether the action was contact', () => {
  const fn = APP.match(/function answerCommitment\(id, outcome\)[\s\S]*?\n\}/);
  assert.ok(fn, 'answerCommitment is missing');
  const body = fn[0];
  const did = body.slice(body.indexOf("if(outcome==='did')"), body.indexOf("if(outcome==='let_go')"));

  assert.match(body, /c\.status='closed'; c\.outcome='kept'/, '"I did" resolves the commitment');
  assert.match(did, /if\(commitmentIsContact\(c\)\)\{/,
    'the single gate: only an action that was contact may claim contact');
  assert.match(did, /recordCommitmentInteraction\(c\)/,
    'and when it was, the canonical occurrence is written — one store, not a second history');
  const gated = did.slice(did.indexOf('if(commitmentIsContact(c)){'));
  assert.match(gated, /tend\(p\)/,
    'the outreach clock moves inside the same gate, so it can never disagree with the history');
  assert.equal(/tend\(p\)/.test(did.slice(0, did.indexOf('if(commitmentIsContact(c)){'))), false,
    'nothing may reset the clock before the question is asked');
  assert.equal(/HearthMemories\?\.create|createMemory\(/.test(body), false,
    'a memory is offered, never assumed — Hearth states what it recorded');
});

test('"not yet" costs the user nothing', () => {
  const body = APP.match(/function answerCommitment\(id, outcome\)[\s\S]*?\n\}/)[0];
  const notYet = body.slice(body.indexOf('/* Not yet.'));
  assert.equal(/status\s*=/.test(notYet), false, 'the commitment is unchanged');
  assert.equal(/tend\(/.test(notYet), false, 'nothing is claimed to have happened');
  assert.equal(/asks\s*=|\+\+/.test(notYet), false, 'nothing counts against them');
});

test('the Tending queue is due-ordered, ripe-only, and capped', () => {
  const fn = APP.match(/function tendingCommitments\(\)[\s\S]*?\n  \}/);
  assert.ok(fn, 'tendingCommitments is missing');
  assert.match(fn[0], /commitmentIsRipe\(c\)/, 'a promise due next week is held, not surfaced');
  assert.match(fn[0], /commitmentDueAt\(a\)-commitmentDueAt\(b\)/, 'due time first');
  assert.match(fn[0], /TENDING_COMMITMENT_LIMIT/, 'capacity is finite, so what asks for attention has to be finite too');
  assert.match(fn[0], /archived/, 'someone stepped back from should not still be asking');
});

test('the follow-up card renders the prompt for the kind it is about', () => {
  const fn = APP.match(/function maybeFollowUp\(preferPersonId\)[\s\S]*?\n\}/);
  assert.ok(fn, 'maybeFollowUp is missing');
  const body = fn[0];
  assert.match(body, /commitmentIsRipe/, 'nothing not yet due may be raised');
  assert.match(body, /commitmentDueAt\(a\)-commitmentDueAt\(b\)/, 'soonest due, not oldest made');
  assert.match(body, /commitmentPrompt\(c\)/, 'the sentence comes from the kind');
  assert.equal(/How did it go with <b>/.test(body), false,
    'the hard-coded "How did it go" that was asked about every kind must be gone');
});

/* ── An undated intention carries no time ────────────────────────────────────────────────

   "I should catch up with Jake sometime" has no date, and the row used to put one on it.
   `commitmentDueAt` falls back to when the record was written so ripeness and ordering have
   something to sort by; reading that fallback as a deadline printed "You meant to · Today"
   the day it was said, and "· Someday"/"· Today" thereafter depending only on how long ago
   the user happened to say it. The person page never did this — it reads `dueAt` directly —
   so two surfaces described one record differently. */

test('an undated intention shows no due time in Tending', () => {
  const row = rowSandbox.commitmentRowMarkup({
    id: 'c1', personId: 3, kind: 'intention', text: 'catch up with him', status: 'open',
    made: Date.now() - 3 * DAY, dueAt: null
  });
  assert.match(row, /You wanted to catch up with him/);
  assert.match(row, /You meant to/);
  assert.match(row, /<div class="tc-label">You meant to<\/div>/, 'the label stands alone');
  assert.doesNotMatch(row, /·/, 'no time bucket is appended to an undated intention');
  assert.doesNotMatch(row, /Today|Tomorrow|Someday|This week/, 'and no date is invented for it');
});

test('a dated promise still shows when it is owed', () => {
  const row = rowSandbox.commitmentRowMarkup({
    id: 'c2', personId: 3, kind: 'promise', text: 'call him', status: 'open',
    made: Date.now() - DAY, dueAt: Date.now() + 2 * HOUR
  });
  assert.match(row, /Promised · Today/, 'a real deadline is still named');
  assert.match(row, /You told Dad you’d call him/);
});
