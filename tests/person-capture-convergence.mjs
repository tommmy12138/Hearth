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
  let depth = 0;
  let index = APP.indexOf('{', start);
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
