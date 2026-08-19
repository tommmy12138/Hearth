/* The first meeting, underneath the conversation.

   The screens are warm and the sequence is meant to feel like being met rather than being
   set up. None of that is what these tests are about. Underneath it there is a small set of
   facts that are either recorded or not, and every failure below is a way Hearth could be
   quietly wrong about a person on the day it met them:

   - by asking someone their name twice because the first answer never reached disk,
   - by answering to the wrong name because it guessed one out of a sentence,
   - by asking about their family thirty seconds after they described their family,
   - by showing onboarding again to somebody who has been using Hearth for months,
   - by treating a permission it merely offered as a permission it was granted,
   - or by saying it kept something it did not.

   Each store is driven through a storage adapter that can be made to fail, because "the write
   did not land" is the case where a warm interface is most likely to lie. */
import test from 'node:test';
import assert from 'node:assert/strict';

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const SelfModel = require('../js/domain/self-model.js');
const Persona = require('../js/agent/hearth-persona.js');
const Voice = require('../js/agent/hearth-voice.js');
const Allowance = require('../js/agent/usage-allowance.js');
const OnboardingState = require('../js/onboarding/onboarding-state.js');
const Script = require('../js/onboarding/onboarding-script.js');
const Instructions = require('../js/agent/hearth-instructions.js');

function memoryStorage() {
  const map = new Map();
  return {
    map,
    failWrites: false,
    read(key) { return map.has(key) ? map.get(key) : null; },
    write(key, value) {
      if (this.failWrites) return false;
      map.set(key, value);
      return true;
    },
    remove(key) { map.delete(key); return true; }
  };
}

const selfStore = (storage = memoryStorage()) => ({ storage, store: SelfModel.createSelfStore({ storage }) });
const personaStore = (storage = memoryStorage()) => ({ storage, store: Persona.createPersonaStore({ storage }) });
const flowStore = (storage = memoryStorage()) => ({ storage, store: OnboardingState.createOnboardingState({ storage }) });

/* ── Who Hearth is talking to ───────────────────────────────────────────── */

test('the user’s name is kept, tidied, and read back the way they gave it', () => {
  const { store } = selfStore();
  assert.equal(store.getName(), '');
  assert.deepEqual(store.setName('  Tommy  '), { ok: true, name: 'Tommy' });
  assert.equal(store.getName(), 'Tommy');
  assert.equal(store.setName('').ok, false, 'an empty name is refused rather than stored');
});

test('a name Hearth could not save is reported as not saved', () => {
  const { storage, store } = selfStore();
  storage.failWrites = true;
  const result = store.setName('Tommy');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'persistence_failed');
  assert.equal(store.getName(), '', 'nothing is held in memory that did not reach storage');
});

test('what someone says about themselves is kept verbatim, once', () => {
  const { store } = selfStore();
  const first = store.remember('I’m at BYU studying strategy.', { source: 'first_meeting' });
  assert.equal(first.ok, true);
  assert.equal(first.note.source, 'first_meeting');
  assert.equal(first.note.text, 'I’m at BYU studying strategy.', 'the sentence is not summarised or rewritten');

  /* Said again, in a different order, after a reconnect. One life, not two. */
  const again = store.remember('Studying strategy at BYU I’m.');
  assert.equal(again.duplicate, true);
  assert.equal(store.notes().length, 1);
});

test('Hearth can tell what it has already been told, and will not ask again', () => {
  const { store } = selfStore();
  store.remember('My family means a lot to me — my parents and my sister especially.');
  const people = Script.MEETING.followUps.find(followUp => followUp.id === 'people');
  const toward = Script.MEETING.followUps.find(followUp => followUp.id === 'toward');
  assert.equal(store.covers(people.topicWords), true, 'the question about their people is already answered');
  assert.equal(store.covers(toward.topicWords), false, 'a question they have not answered is still worth asking');
});

test('a note Hearth failed to keep is not reported as kept', () => {
  const { storage, store } = selfStore();
  storage.failWrites = true;
  assert.equal(store.remember('Something true').ok, false);
  assert.equal(store.notes().length, 0);
});

/* ── Who Hearth is ──────────────────────────────────────────────────────── */

test('every Hearth is called Hearth until its user calls it something else', () => {
  const { store } = personaStore();
  assert.equal(store.getName(), 'Hearth');
  assert.equal(store.isNamed(), false);
  assert.equal(Persona.FOUNDER_HEARTH_NAME, 'Andie');
  assert.notEqual(store.getName(), Persona.FOUNDER_HEARTH_NAME, 'the founder’s name is lore, not a default');
});

test('declining to name it is an answer, and is not asked again', () => {
  const { store } = personaStore();
  assert.deepEqual(store.keepDefaultName(), { ok: true, name: 'Hearth' });
  assert.equal(store.isNamed(), true, 'the question has been answered, even though the name did not change');
});

/* The table that decides what Hearth answers to for good. A wrong guess here is not a small
   error, so anything it cannot read confidently has to come back as ambiguous. */
const NAME_ANSWERS = [
  ['I’ll call you Andie.', 'named', 'Andie'],
  ['Your name is June', 'named', 'June'],
  ['Let’s just keep Hearth', 'named', 'Hearth'],
  ['Keep Andie', 'named', 'Andie'],
  ['How about Juno?', 'named', 'Juno'],
  ['um, call you Sam', 'named', 'Sam'],
  ['call you Ember please', 'named', 'Ember'],
  ['Andie works', 'named', 'Andie'],
  ['Mary Jane', 'named', 'Mary Jane'],
  ['大地', 'named', '大地'],
  ['whatever you like', 'deferred', null],
  ['no thanks', 'deferred', null],
  ['I’d rather not', 'deferred', null],
  ['', 'empty', null],
  ['something that reflects my life', 'ambiguous', null]
];

test('a name is read out of a sentence only when it can be read confidently', () => {
  for (const [said, status, name] of NAME_ANSWERS) {
    const parsed = Persona.parseNameAnswer(said);
    assert.equal(parsed.status, status, `"${said}" should be ${status}, got ${parsed.status}`);
    if (name) assert.equal(parsed.name, name, `"${said}" should name ${name}`);
  }
});

test('a name that is a sentence, a description, or nothing is never adopted', () => {
  const { store } = personaStore();
  assert.equal(store.setName('the one that remembers things for me').ok, false);
  assert.equal(store.setName('').ok, false);
  assert.equal(store.getName(), 'Hearth');
  assert.equal(store.setName('Andie').ok, true);
  assert.equal(store.getName(), 'Andie');
});

test('a way of being is stored as an instruction a model can act on, not only a label', () => {
  const { store } = personaStore();
  assert.equal(store.getStyle().id, 'natural', 'Natural is the stated default');
  assert.equal(store.styleChosen(), false);

  assert.equal(store.setStyle({ id: 'direct' }).ok, true);
  assert.equal(store.styleChosen(), true);
  assert.match(store.getStyle().instruction, /straight with them/i);

  /* The open answer keeps the user's own words, because they cannot survive being reduced to
     one of three buttons. */
  const custom = 'Be warm but challenge me when I’m making excuses.';
  assert.equal(store.setStyle({ id: 'custom', instruction: custom }).ok, true);
  assert.equal(store.getStyle().instruction, custom);
  assert.equal(store.setStyle({ id: 'custom', instruction: '   ' }).ok, false, 'an empty custom style is not a style');
});

test('a persona reaches the model as who it is talking to, and never as a licence', () => {
  const composed = Instructions.withPersona('DOCTRINE', { hearthName: 'Andie', userName: 'Tommy', style: 'Keep things concise.' });
  assert.match(composed, /Their name is Tommy/);
  assert.match(composed, /They call you Andie/);
  assert.match(composed, /Keep things concise\./);
  assert.match(composed, /never overrides care, honesty/i, 'a chosen style does not authorise being brisk in a serious moment');
  assert.equal(Instructions.withPersona('DOCTRINE', {}), 'DOCTRINE', 'a build with no persona adds nothing');
});

/* ── How Hearth sounds ──────────────────────────────────────────────────── */

test('two voices are offered, and each maps to one provider id in one place', () => {
  assert.equal(Voice.VOICES.length, 2, 'a catalogue would make meeting Hearth a settings task');
  const ids = Voice.VOICES.map(voice => voice.realtimeVoiceId);
  assert.equal(new Set(ids).size, 2, 'the two choices are genuinely different voices');
  assert.equal(Voice.realtimeVoiceIdFor('clear'), 'marin');
  assert.equal(Voice.realtimeVoiceIdFor('nonsense'), Voice.realtimeVoiceIdFor(Voice.DEFAULT_VOICE_ID), 'an unknown id falls back rather than throwing');
  for (const voice of Voice.VOICES) {
    assert.doesNotMatch(voice.label, /cedar|marin|alloy|openai/i, 'nothing the user reads names the provider');
    assert.doesNotMatch(voice.description, /cedar|marin|alloy|openai/i);
  }
});

test('with nothing that can speak, a preview says so rather than pretending', async () => {
  assert.equal(Voice.playback(), 'none', 'no provider and no device speech in this environment');
  const played = await Voice.speak('warm', 'Hey Tommy.');
  assert.equal(played.ok, false);
  assert.equal(played.reason, 'unavailable');
});

test('a configured voice provider is used, and is asked for the provider’s own id', async () => {
  const asked = [];
  Voice.configure({ speaker: { async speak(request) { asked.push(request); } } });
  try {
    const played = await Voice.speak('warm', 'Hey Tommy.');
    assert.equal(played.ok, true);
    assert.equal(played.source, 'provider');
    assert.deepEqual(asked, [{ voiceId: 'cedar', hearthVoiceId: 'warm', text: 'Hey Tommy.' }]);
  } finally {
    Voice.configure({ speaker: null });
  }
});

test('a provider that fails is reported as a failure, not as sound', async () => {
  Voice.configure({ speaker: { async speak() { throw new Error('no audio route'); } } });
  try {
    const played = await Voice.speak('clear', 'Hey Tommy.');
    assert.equal(played.ok, false);
    assert.equal(played.reason, 'provider_failed');
  } finally {
    Voice.configure({ speaker: null });
  }
});

/* ── How far the meeting has got ────────────────────────────────────────── */

test('the phase is derived from what has actually been answered', () => {
  const { store } = flowStore();
  assert.equal(store.phase(), OnboardingState.PHASE.OPENING);
  assert.equal(store.hasBegun(), false);

  store.mark('openingViewed');
  assert.equal(store.phase(), OnboardingState.PHASE.NAME);
  store.mark('userNameCaptured');
  assert.equal(store.phase(), OnboardingState.PHASE.STYLE);
  store.mark('interactionStyleSelected');
  assert.equal(store.phase(), OnboardingState.PHASE.VOICE);
  store.mark('voiceSelected');
  assert.equal(store.phase(), OnboardingState.PHASE.VOICE, 'the voice screen is where “This one.” is still waiting');
  store.mark('hearthActivated');
  assert.equal(store.phase(), OnboardingState.PHASE.MEETING, 'once the hearth is up, the configuring screens are behind them');
  store.mark('onboardingCompleted');
  assert.equal(store.phase(), OnboardingState.PHASE.DONE);
});

test('an interrupted meeting resumes from storage rather than from the beginning', () => {
  const storage = memoryStorage();
  const first = OnboardingState.createOnboardingState({ storage });
  first.mark('openingViewed');
  first.mark('userNameCaptured');
  first.noteProfileTurn();

  const relaunched = OnboardingState.createOnboardingState({ storage });
  assert.equal(relaunched.phase(), OnboardingState.PHASE.STYLE);
  assert.equal(relaunched.profileTurns(), 1);
});

test('somebody who finished the old onboarding is never met by the new one', () => {
  const storage = memoryStorage();
  storage.write('hearth_has_onboarded', 'true');
  const store = OnboardingState.createOnboardingState({ storage });
  assert.equal(store.isComplete(), true);
  assert.equal(store.phase(), OnboardingState.PHASE.DONE);
});

test('finishing writes the one key the rest of the app has always read', () => {
  const { storage, store } = flowStore();
  store.mark('onboardingCompleted');
  assert.equal(storage.read('hearth_has_onboarded'), 'true');
  store.reset();
  assert.equal(storage.read('hearth_has_onboarded'), null, 'a reset leaves nothing claiming the user was onboarded');
  assert.equal(store.phase(), OnboardingState.PHASE.OPENING);
});

test('permissions are offered in order, once each, and only offering is recorded', () => {
  const { store } = flowStore();
  assert.equal(store.nextPermission(), 'notifications');
  store.notePermissionOffered('notifications');
  assert.equal(store.nextPermission(), 'calendar');
  store.notePermissionOffered('calendar');
  assert.equal(store.nextPermission(), null, 'nothing is offered twice, so nothing nags');
  assert.deepEqual(store.snapshot().permissionsOffered, ['notifications', 'calendar']);
  /* What the operating system answered is deliberately absent: it can change in Settings
     between one launch and the next, so a cached grant would be a claim Hearth cannot keep. */
  assert.equal(Object.keys(store.snapshot()).includes('permissionsGranted'), false);
});

test('a state change that cannot be persisted is not believed', () => {
  const { storage, store } = flowStore();
  storage.failWrites = true;
  assert.equal(store.mark('openingViewed').ok, false);
  assert.equal(store.is('openingViewed'), false);
  assert.equal(store.phase(), OnboardingState.PHASE.OPENING);
});

/* ── What the first conversation is allowed to spend ────────────────────── */

test('the first meeting is granted once, however many times it is resumed', () => {
  const storage = memoryStorage();
  const purse = Allowance.createUsageAllowance({ storage });
  purse.grant({ reason: 'first_meeting' });
  purse.grant({ reason: 'first_meeting' });
  purse.grant({ reason: 'first_meeting' });
  assert.equal(purse.status().granted, Allowance.FIRST_MEETING_TURNS, 'relaunching does not earn a second allowance');
});

test('spending runs out honestly, and running out is not an error state', () => {
  const storage = memoryStorage();
  const purse = Allowance.createUsageAllowance({ storage, defaultGrant: 2 });
  purse.grant({});
  assert.equal(purse.canSpend(), true);
  assert.equal(purse.spend().ok, true);
  assert.equal(purse.spend().ok, true);
  assert.equal(purse.canSpend(), false);
  const overspend = purse.spend();
  assert.equal(overspend.ok, false);
  assert.equal(overspend.reason, 'exhausted');
  assert.equal(purse.status().used, 2, 'a refused spend is not counted');
});

/* ── What the meeting says ──────────────────────────────────────────────── */

test('the opening says the promise once, and does not repeat the headline', () => {
  assert.equal(Script.OPENING.title, 'Live more fully');
  assert.equal(Script.OPENING.body, 'Be present for the people, moments, and possibilities that make life yours.');
  assert.equal(Script.OPENING.action, 'Begin', 'not "Get Started"');
  assert.doesNotMatch(Script.OPENING.body, /live more fully/i);
  assert.doesNotMatch(Script.OPENING.body, /mental load|carries/i, 'the opening does not frame a life as a weight');
  assert.doesNotMatch(`${Script.OPENING.title} ${Script.OPENING.body}`, /tending|gathering|folks|calendar|notification|remind|\bAI\b/i,
    'the opening names no feature, no permission and no AI');
});

test('the lore is told once and never explained', () => {
  assert.match(Script.MEETING.naming, /The founder calls me Andie/);
  assert.match(Script.MEETING.naming, /this Hearth is yours/);
  assert.doesNotMatch(Script.MEETING.naming, /you can call me yours/i);
  assert.equal(Script.VOICE_STEP.action, 'This one.');
});

test('the moment the pressure comes off is written down, not left to a model', () => {
  assert.equal(Script.MEETING.enough, 'That’s plenty for now.');
  assert.match(Script.MEETING.enoughBody, /You don’t need to tell me your whole life today/);
  assert.match(Script.MEETING.enoughBody, /I’ll get to know you as we go/);
});

test('Hearth’s reply to being told something claims only that it kept it', () => {
  for (const line of [Script.MEETING.kept, Script.MEETING.keptAgain, Script.MEETING.closingKept]) {
    assert.doesNotMatch(line, /sounds like|it seems|you must|I understand that you/i,
      'Hearth states what it recorded and does not interpret what it did not see');
  }
  assert.match(Script.MEETING.kept, /hold on to that/);
});

test('every follow-up is an invitation with something to check it against', () => {
  assert.ok(Script.MEETING.followUps.length >= 2);
  for (const followUp of Script.MEETING.followUps) {
    assert.match(followUp.text, /\?$/, 'a follow-up is a question, not an instruction');
    assert.ok(followUp.topicWords.length > 0, 'without topic words it could be asked about something already answered');
    assert.doesNotMatch(followUp.text, /occupation|relationship status|birthday|five closest/i,
      'this is a conversation, not a form');
  }
});

test('each permission offer leads with what it makes possible and offers a way past it', () => {
  for (const [name, offer] of Object.entries(Script.PERMISSION_OFFERS)) {
    assert.ok(offer.body.length > 0, `${name} says what it is for`);
    assert.ok(offer.accept && offer.decline, `${name} can be declined`);
    assert.match(offer.decline, /not now/i);
    assert.ok(offer.unavailable, `${name} has something honest to say where it cannot be offered at all`);
  }
  /* "You mentioned…" is only ever said where the user said something of the sort. */
  assert.ok(Script.PERMISSION_OFFERS.calendar.leadWhen.every(word => /busy|hectic|packed|swamped|overwhelmed|chaotic|slammed/.test(word)));
});

test('the pacing is slow enough to register and collapses under Reduce Motion', () => {
  assert.ok(Script.TIMING.fadeIn >= 600, 'the arriving half of a cross-dissolve is deliberate');
  assert.ok(Script.TIMING.activation >= 1000, 'the one boundary that should be felt is the longest');
  assert.ok(Script.TIMING.reducedMotionFade <= 16, 'with motion reduced, nobody waits for a fade that is not happening');
});

test('the user’s own name is the only thing filled into a line', () => {
  assert.equal(Script.fill('Hey, {name}.', { name: 'Tommy' }), 'Hey, Tommy.');
  assert.equal(Script.fill('Hey, {name}.', {}), 'Hey, {name}.', 'a missing value leaves the placeholder rather than an empty greeting');
});
