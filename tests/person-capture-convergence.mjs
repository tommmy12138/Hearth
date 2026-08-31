/* Whether two surfaces can disagree about who Hearth already holds.

   A person can enter Hearth by more than one door. The agent promotes somebody out of the
   identity registry or adds a name it could not recognise; a person fills in the add-person
   form; Instant Capture proposes a name it heard and, once the user accepts it, hands them to
   that same form. Those are all one semantic operation — *start holding this person* — and the
   question in front of every one of them is the same: is this somebody Hearth already has?

   For a while there were two answers to it. `js/domain/person-lifecycle.js` › `findExisting`
   checks an identity link, then a normalized phone, then an email, then a name. `js/app.js` ›
   `hearthFindLikelyDuplicate` checked an Apple contact id, a name, and the bare `phone` field —
   and nothing else. The gap between them is not academic:

     · an email match was never looked for, so the same person under a different spelling of
       their name became a second record;
     · the phone check missed anybody whose number came from Contacts and therefore lives in
       `contactPhones[]` rather than in `phone`.

   What the user meets in either case is a second, empty copy of someone who already has every
   memory, plan and detail attached to them — with nothing to say the two are the same person,
   and no way to put them back together.

   So the form delegates to the lifecycle now, and these tests hold the two answers against each
   other. They are written as a comparison rather than as fixed expectations on purpose: if
   `findExisting` grows a rung later, the form inherits it and this file keeps passing. If the
   form ever grows its own rule again, it fails.

   `js/app.js` is a browser file with a boot sequence and cannot be imported, so the function is
   lifted out of the source the way `tests/commitment-surface.mjs` lifts its own. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Registry = require('../js/domain/identity-registry.js');
const Lifecycle = require('../js/domain/person-lifecycle.js');

const APP = readFileSync('js/app.js', 'utf8');

function extract(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} is missing from js/app.js — person capture has been renamed or removed`);
  /* Step over the parameter list before looking for the body, because a destructured parameter
     brings braces of its own and the first `{` after the name is often one of them. */
  let index = APP.indexOf('(', start);
  let parens = 0;
  for (; index < APP.length; index += 1) {
    if (APP[index] === '(') parens += 1;
    else if (APP[index] === ')') { parens -= 1; if (parens === 0) break; }
  }
  let depth = 0;
  index = APP.indexOf('{', index);
  for (; index < APP.length; index += 1) {
    if (APP[index] === '{') depth += 1;
    else if (APP[index] === '}') { depth -= 1; if (depth === 0) break; }
  }
  return APP.slice(start, index + 1);
}

/* Somebody Hearth already holds, who arrived from Contacts — so their number and address live
   in the contact arrays rather than in the bare fields, which is the shape that used to slip
   past the form. */
const held = () => ([{
  id: 1,
  name: 'Daniel Chen',
  cat: 'friends',
  contactId: 'c-daniel',
  contactEmails: [{ address: 'daniel@example.com' }],
  contactPhones: [{ number: '+1 (555) 010-0100' }],
  phone: '',
  email: ''
}]);

function surfaces(people = held()) {
  const registry = Registry.createIdentityRegistry({ providers: [] });
  const lifecycle = Lifecycle.createPersonLifecycle({
    registry,
    list: () => people,
    persist: () => true,
    createPerson: ({ name }) => ({ id: 99, name })
  });

  const window = {
    HearthIdentity: { people: lifecycle },
    hearthNormalizeWords: value => String(value || '').toLocaleLowerCase().trim()
  };
  const form = new Function('window', `
    ${extract('hearthPhoneDigits')}
    ${extract('hearthFindLikelyDuplicate')}
    return hearthFindLikelyDuplicate;
  `)(window);

  /* The same function with no identity stack behind it, which is the build where the fallback
     rules are all there is. */
  const formAlone = new Function('window', `
    ${extract('hearthPhoneDigits')}
    ${extract('hearthFindLikelyDuplicate')}
    return hearthFindLikelyDuplicate;
  `)({ hearthNormalizeWords: window.hearthNormalizeWords });

  const asks = values => lifecycle.findExisting({
    provider: 'apple_contacts',
    providerId: String(values.contactId || values.contactRecord?.contactId || ''),
    displayName: values.name,
    phone: values.phone,
    email: values.email,
    phones: (values.contactRecord?.contactPhones || []).map(item => item.number),
    emails: (values.contactRecord?.contactEmails || []).map(item => item.address)
  });

  return { people, lifecycle, form, formAlone, asks };
}

/* The four shapes somebody can already be here in. Each is a real way one person becomes two. */
const SAME_PERSON = [
  ['their email, under a different spelling of their name', { name: 'Dan Chen', email: 'daniel@example.com', phone: '' }],
  ['their number, written differently', { name: 'Dan Chen', email: '', phone: '555 010 0100' }],
  ['their name', { name: 'Daniel Chen', email: '', phone: '' }],
  ['the same contact, renamed since', { name: 'Danny', email: '', phone: '', contactRecord: { contactId: 'c-daniel' } }]
];

test('the form recognises everyone the person lifecycle recognises', () => {
  const { form, asks } = surfaces();

  for (const [description, values] of SAME_PERSON) {
    const byForm = form(values, held());
    const byLifecycle = asks(values);
    assert.ok(byLifecycle, `the lifecycle should recognise ${description} — the fixture is wrong`);
    assert.ok(byForm, `the form must recognise ${description}, or it makes a second Daniel Chen`);
    assert.equal(String(byForm.id), String(byLifecycle.person.id), 'and it must be the same person');
  }
});

test('somebody Hearth has never held is still nobody, so the check has not simply become "yes"', () => {
  const { form, asks } = surfaces();
  const stranger = { name: 'Mateo Silva', email: 'mateo@example.com', phone: '555-9999' };

  assert.equal(form(stranger, held()), null, 'the form lets a new person through');
  assert.equal(asks(stranger), null, 'and so does the lifecycle');
});

test('an archived person still counts as already held, so letting go is not a way to make a twin', () => {
  const people = held().map(person => ({ ...person, archived: true }));
  const { form } = surfaces(people);

  const again = form({ name: 'Danny', contactRecord: { contactId: 'c-daniel' } }, people);
  assert.ok(again, 'two records pointing at one contact is the duplicate, shelved or not');
});

/* The regression this file exists for. Written against the fallback rules rather than against
   a snapshot of the old function, because the fallback *is* the old rules — so this asserts
   exactly what delegating bought, and keeps asserting it. */
test('the rules the form falls back on are the ones that missed these people', () => {
  const { formAlone } = surfaces();

  assert.equal(
    formAlone({ name: 'Dan Chen', email: 'daniel@example.com', phone: '' }, held()), null,
    'an email was never checked'
  );
  assert.equal(
    formAlone({ name: 'Dan Chen', email: '', phone: '555 010 0100' }, held()), null,
    'and a number living in contactPhones was invisible'
  );
  assert.ok(
    formAlone({ name: 'Daniel Chen' }, held()),
    'a name still matched, which is why the gap was easy to miss'
  );
});

test('with no identity stack in the build, the form still refuses an obvious duplicate', () => {
  const { formAlone } = surfaces();
  assert.ok(
    formAlone({ name: 'Daniel Chen' }, held()),
    'a weaker duplicate check is the right answer when there is no stack, not no check at all'
  );
});

/* Guards the convergence itself rather than its effects: if a second implementation of this
   question reappears in the form, the delegation has been undone. */
test('the form asks the lifecycle rather than carrying its own idea of a duplicate', () => {
  const source = extract('hearthFindLikelyDuplicate');
  assert.match(source, /findExisting/, 'the form must reach the one owner of this question');
  assert.match(source, /HearthIdentity/, 'through the identity stack it is wired to');
});

test('only the add-person form asks this question, so there is one place to keep honest', () => {
  const callers = APP.split('\n')
    .map((line, index) => ({ line, at: index + 1 }))
    .filter(entry => entry.line.includes('hearthFindLikelyDuplicate(') && !entry.line.includes('function hearthFindLikelyDuplicate'));

  assert.equal(callers.length, 1, `expected one caller, found ${callers.length}`);
  assert.match(callers[0].line, /const existing\s*=/, 'and it is the add-person save path');
});

/* ── Who writes the person, once the duplicate question is answered ────────────────

   Unifying the duplicate rule left the second half of the question open: the form still built
   its own record and filed it with `PEOPLE.unshift` followed by `save()`, whose answer it threw
   away. `insert` inside the lifecycle has always taken a person back out again when the write
   fails, precisely so that nobody is visible in My Folks while absent from storage — surviving
   until the next reload and then vanishing, with anything said about them in between.

   The form was not asking it to. So a full disk left a person on screen under a message saying
   they had been saved. These tests hold the two halves of that: the record the form needs still
   arrives whole, and a failed write is neither kept nor announced. */

/* A form far enough along to save: a name, a category, a typed detail. */
const FORM_VALUES = () => ({
  name: 'Mateo Silva',
  cat: 'friends',
  phone: '',
  email: '',
  detail: 'Roommate’s friend, coming to dinner',
  photo: null,
  dates: [],
  contactRecord: null
});

/* The add-person save path, with the collaborators it reaches for. `persists` is the answer
   storage gives, which is the whole subject below. */
function addPersonForm({ persists = true, people = [] } = {}) {
  const toasts = [];
  const counter = { nextId: 7 };
  const window = { hearthNormalizeWords: value => String(value || '').toLocaleLowerCase().trim() };

  const built = new Function('PEOPLE', 'CATEGORIES', 'window', 'counter', 'toasts', 'values', 'persists', `
    let nextId = counter.nextId;
    const hearthInferCat = () => 'friends';
    ${extract('hearthCreatePersonRecord').replace('nextId++', 'counter.nextId++')}
    ${extract('hearthPhoneDigits')}
    ${extract('hearthFindLikelyDuplicate')}
    const save = () => persists;
    const closeSheet = () => {};
    const renderPeople = () => {};
    const showToast = message => toasts.push(message);
    const openDuplicatePersonSheet = () => toasts.push('DUPLICATE SHEET');
    const addPersonFormController = { getValues: () => values };
    ${extract('saveAddPerson').replace('nextId++', 'counter.nextId++')}
    return { saveAddPerson, hearthCreatePersonRecord };
  `)(people, { friends: 'A friend' }, window, counter, toasts, FORM_VALUES(), persists);

  window.HearthIdentity = {
    people: Lifecycle.createPersonLifecycle({
      registry: Registry.createIdentityRegistry({ providers: [] }),
      list: () => people,
      persist: () => persists,
      createPerson: built.hearthCreatePersonRecord
    })
  };

  return { people, toasts, save: built.saveAddPerson, window };
}

test('saving the form keeps everything the form knew about them', () => {
  const { people, toasts, save } = addPersonForm();

  save();

  assert.equal(people.length, 1, 'exactly one person');
  const [person] = people;
  assert.equal(person.name, 'Mateo Silva');
  assert.equal(person.cat, 'friends', 'the category they chose, not one inferred over the top of it');
  assert.deepEqual(person.details, ['Roommate’s friend, coming to dinner'], 'and what they typed');
  assert.ok(person.createdAt, 'stamped when they arrived');
  assert.deepEqual(toasts, ['<b>Mateo Silva</b> is one of your people now.']);
});

test('saving the form now also leaves the lifecycle’s own marks on the person', () => {
  const { people, save } = addPersonForm();

  save();

  const [person] = people;
  assert.deepEqual(
    (person.identities || []).map(link => link.provider), ['manual'],
    'the identity every person gets, so "has Hearth met this name" has one answer'
  );
  assert.ok(person.promotedAt, 'and when Hearth started holding them');
  assert.match(person.promotionReason, /My Folks/, 'and how they arrived');
});

test('a write that fails takes the person back out, and says so', () => {
  const { people, toasts, save } = addPersonForm({ persists: false });

  save();

  assert.deepEqual(people, [], 'nobody is left visible who is not in storage');
  assert.deepEqual(
    toasts, ['Hearth could not save that just now. Nothing was added.'],
    'and Hearth does not say it kept somebody it did not'
  );
});

test('the form reaches the roster through the lifecycle rather than writing it itself', () => {
  const source = extract('saveAddPerson');

  assert.match(source, /people\.addPerson\(/, 'creation goes through the one owner');
  assert.match(source, /HearthIdentity/, 'reached through the identity stack');
  /* By position rather than by absence, because the comment explaining the change names the old
     call. What matters is that the only remaining one sits behind the no-stack fallback. */
  const call = source.indexOf('PEOPLE.unshift(');
  const fallback = source.indexOf('No identity stack in this build');
  assert.ok(fallback > -1, 'the fallback branch is still labelled');
  assert.ok(
    call === -1 || call > fallback,
    'the primary path no longer files a person by hand'
  );
});

test('with no identity stack, the fallback write still refuses to lie about a failure', () => {
  const people = [];
  const toasts = [];
  const counter = { nextId: 7 };
  const built = new Function('PEOPLE', 'CATEGORIES', 'window', 'counter', 'toasts', 'values', `
    let nextId = counter.nextId;
    ${extract('hearthPhoneDigits')}
    ${extract('hearthFindLikelyDuplicate')}
    const save = () => false;
    const closeSheet = () => {};
    const renderPeople = () => {};
    const showToast = message => toasts.push(message);
    const openDuplicatePersonSheet = () => toasts.push('DUPLICATE SHEET');
    const addPersonFormController = { getValues: () => values };
    ${extract('saveAddPerson').replace('nextId++', 'counter.nextId++')}
    return saveAddPerson;
  `)(people, { friends: 'A friend' }, { hearthNormalizeWords: v => String(v || '').trim() }, counter, toasts, FORM_VALUES());

  built();

  assert.deepEqual(people, [], 'the fallback rolls back too');
  assert.deepEqual(toasts, ['Hearth could not save that just now. Nothing was added.']);
});

/* ── The other two doors are unchanged ─────────────────────────────────────────── */

test('the agent’s own way of adding somebody is untouched', () => {
  const people = [];
  const lifecycle = Lifecycle.createPersonLifecycle({
    registry: Registry.createIdentityRegistry({ providers: [] }),
    list: () => people,
    persist: () => true,
    createPerson: ({ name, why }) => ({ id: 11, name, cat: 'friends', why })
  });

  assert.equal(lifecycle.addPerson({ name: 'Eric Zhang' }).reason, 'reason_required', 'a reason is still required');

  const created = lifecycle.addPerson({ name: 'Eric Zhang', reason: 'the user misses him and wants to reach out' });
  assert.equal(created.ok, true);
  assert.equal(people.length, 1);

  const again = lifecycle.addPerson({ name: 'Eric Zhang', reason: 'the user misses him and wants to reach out' });
  assert.equal(again.reason, 'possible_duplicate', 'and a name already held is still a question');
  assert.equal(again.candidates[0].name, 'Eric Zhang');
});

test('promoting somebody out of Contacts is untouched', () => {
  const people = [];
  const lifecycle = Lifecycle.createPersonLifecycle({
    registry: Registry.createIdentityRegistry({ providers: [] }),
    list: () => people,
    persist: () => true,
    createPerson: ({ name, contactId }) => ({ id: 12, name, cat: 'friends', contactId })
  });

  const promoted = lifecycle.promoteIdentity(
    { provider: 'apple_contacts', providerId: 'c-eric', displayName: 'Eric Zhang' },
    { reason: 'planning something with him this weekend' }
  );

  assert.equal(promoted.ok, true, JSON.stringify(promoted));
  assert.equal(people[0].contactId, 'c-eric', 'the legacy mirror is still kept in step');
  assert.deepEqual(
    people[0].identities.map(link => link.provider), ['apple_contacts'],
    'and the link is written where the identity model can see it'
  );
});

/* Instant Capture reaches creation through the same form, which is what makes proving the form
   enough. Asserted at the wiring rather than restated, so a future path around it fails here. */
test('an accepted Instant Capture name still arrives at that same form', () => {
  assert.match(
    APP, /HearthCapture\?\.openPersonDraft\(draft\)/,
    'an accepted name proposal opens the add-person draft rather than writing anybody'
  );
  const writers = APP.split('\n').filter(line => line.includes('PEOPLE.unshift('));
  assert.ok(writers.length <= 2, `direct roster writes should be the fallback and the dead detected-spark path, found ${writers.length}`);
});

test('a person added from a picked contact is still found by that contact afterwards', () => {
  const people = [];
  const counter = { nextId: 7 };
  const toasts = [];
  const window = { hearthNormalizeWords: value => String(value || '').toLocaleLowerCase().trim() };

  const values = {
    ...FORM_VALUES(),
    name: 'Eric Zhang',
    contactRecord: { contactId: 'c-eric', contactPhones: [{ number: '555-0101' }], contactEmails: [] }
  };
  const built = new Function('PEOPLE', 'CATEGORIES', 'window', 'counter', 'toasts', 'values', `
    let nextId = counter.nextId;
    const hearthInferCat = () => 'friends';
    ${extract('hearthCreatePersonRecord').replace('nextId++', 'counter.nextId++')}
    ${extract('hearthPhoneDigits')}
    ${extract('hearthFindLikelyDuplicate')}
    const save = () => true;
    const closeSheet = () => {};
    const renderPeople = () => {};
    const showToast = message => toasts.push(message);
    const openDuplicatePersonSheet = () => toasts.push('DUPLICATE SHEET');
    const addPersonFormController = { getValues: () => values };
    ${extract('saveAddPerson').replace('nextId++', 'counter.nextId++')}
    return { saveAddPerson, hearthCreatePersonRecord };
  `)(people, { friends: 'A friend' }, window, counter, toasts, values);

  const lifecycle = Lifecycle.createPersonLifecycle({
    registry: Registry.createIdentityRegistry({ providers: [] }),
    list: () => people,
    persist: () => true,
    createPerson: built.hearthCreatePersonRecord
  });
  window.HearthIdentity = { people: lifecycle };

  built.saveAddPerson();

  assert.equal(people.length, 1);
  assert.equal(people[0].contactId, 'c-eric', 'the contact link the picker gave is kept');

  /* The person now carries a `manual` identity as well, which must not hide the contact one.
     `identityLinks` folds the legacy mirror in regardless, so adding the manual link cannot
     orphan somebody from the contact they were picked out of. */
  const found = lifecycle.findExisting({ provider: 'apple_contacts', providerId: 'c-eric' });
  assert.ok(found, 'and they are still reachable by it');
  assert.equal(found.via, 'identity_link');
  assert.equal(String(found.person.id), String(people[0].id));
});
