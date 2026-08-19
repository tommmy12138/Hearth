/* Everything the first meeting says.

   One file, for two reasons. The obvious one is that this language is still being refined and
   nobody should have to read a view to find a sentence. The other is that Hearth's copy rules
   are strict — name the load, never the blame; sound like a thoughtful friend, not software —
   and those rules are much easier to hold when every line the user will read sits on one
   screen next to the others.

   These are Hearth's own words, not a model's. That is deliberate and it is the honest
   arrangement: the beats that must happen — the greeting, the naming, the moment Hearth says
   "that's plenty" — happen because they are written here and a state machine plays them, not
   because a prompt was asked nicely to remember to. When a model is attached, it answers
   inside this skeleton; it never replaces it. A first meeting that a model could improvise
   its way out of is a first meeting that will one day forget to end.

   `{name}` is the only substitution, and it is the user's, always as they typed it. */
(function installOnboardingScript(root, factory) {
  const api = factory();
  if (root) root.HearthOnboardingScript = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function onboardingScriptFactory() {
  'use strict';

  const fill = (template, values = {}) => String(template ?? '')
    .replace(/\{(\w+)\}/g, (whole, key) => (values[key] === undefined || values[key] === null || values[key] === '' ? whole : String(values[key])));

  /* ── The four quiet screens ──────────────────────────────────────────── */

  const OPENING = Object.freeze({
    /* The whole of Hearth in two lines, and no third. The supporting line names what Hearth
       is for — people, moments, possibilities — and names no feature to do it, because My
       Folks, Tending and the Gathering are the names of rooms in a house nobody has walked
       into yet. An older opening said "Hearth carries the mental load life throws at you, so
       you can live more fully", which repeated the headline back at itself and made a life
       sound like a weight before the user had agreed it was one. This one says only what the
       user gets to do. */
    title: 'Live more fully',
    body: 'Be present for the people, moments, and possibilities that make life yours.',
    action: 'Begin'
  });

  const NAME_STEP = Object.freeze({
    kicker: 'Before we meet—',
    title: 'What should I call you?',
    placeholder: 'Your name',
    action: 'Continue',
    /* The acknowledgment is its own moment with nothing under it. Answering a name with
       another field is what makes a greeting feel like a form. */
    acknowledgement: '{name}. Nice to meet you.'
  });

  const STYLE_STEP = Object.freeze({
    title: 'How should I be with you?',
    /* Never "choose a personality". A personality is a costume; this is how someone speaks to
       you, which is a thing people actually have preferences about. */
    customLabel: 'Make it my own',
    customTitle: 'How would you like me to be?',
    customPlaceholder: 'Say it however you like',
    customExamples: Object.freeze([
      'Keep things concise.',
      'Be warm but challenge me when I’m making excuses.',
      'I like humour, but don’t overdo it.'
    ]),
    customAction: 'That’s it',
    customBack: 'Back',
    footnote: 'However we start, you can tell me to change at any time.'
  });

  const VOICE_STEP = Object.freeze({
    kicker: 'One last thing before we really meet.',
    title: 'How should I sound?',
    previewLine: 'Hey {name}. Good to finally meet you.',
    playLabel: 'Tap to hear',
    playingLabel: 'Playing…',
    action: 'This one.',
    /* Said only where it is true: no voice provider is configured, so what just played was
       the device reading a line, not Hearth. Leaving this out would let someone choose a
       voice believing they had heard their Hearth speak. */
    standInNote: 'Your device is reading these for now, so you can hear the difference. Hearth will have its own voice on this phone soon.',
    unavailableNote: 'This phone can’t play a sample right now. Pick whichever sounds more like you — I’ll remember it for when I can speak.'
  });

  /* ── The meeting ─────────────────────────────────────────────────────── */

  const MEETING = Object.freeze({
    greeting: 'Hey, {name}.',
    /* The lore, said once and never explained. Andie is the first Hearth — the founder's —
       and the point of saying so is that the user's Hearth is theirs to name, not that there
       is a story to learn. */
    naming: 'The founder calls me Andie. But this Hearth is yours. What would you like to call me?',
    namedReply: '{name}, then.',
    keptDefaultReply: 'Then I’ll stay Hearth.',
    /* An honest re-ask. Hearth is about to answer to this for good, so guessing is worse than
       asking twice. */
    namingUnclear: 'I didn’t catch a name in that. What would you like to call me?',

    invitation: 'Alright. Tell me about you.',
    /* Says what Hearth actually did — kept the sentence — and nothing about having understood
       it. Hearth states what it recorded and does not interpret what it did not see. */
    kept: 'Thank you. I’ll hold on to that.',
    keptAgain: 'Got it.',

    /* Follow-ups. At most two are ever asked, and any whose ground the user has already
       covered is skipped — `topicWords` is what "already covered" is checked against, by plain
       word overlap in `HearthSelf.covers`. They are invitations, not fields: none of them has
       a right answer and none of them is required. */
    followUps: Object.freeze([
      Object.freeze({
        id: 'now',
        text: 'What feels like the biggest part of your life right now?',
        topicWords: Object.freeze(['work', 'working', 'job', 'school', 'studying', 'study', 'startup', 'building', 'company', 'degree', 'course', 'training', 'moving', 'move'])
      }),
      Object.freeze({
        id: 'people',
        text: 'Who tends to make up your world these days?',
        topicWords: Object.freeze(['family', 'wife', 'husband', 'partner', 'girlfriend', 'boyfriend', 'kids', 'son', 'daughter', 'mum', 'mom', 'dad', 'parents', 'brother', 'sister', 'friends', 'roommate', 'roommates'])
      }),
      Object.freeze({
        id: 'toward',
        text: 'Anything you’re working toward that you’d want me to keep in the back of my mind?',
        topicWords: Object.freeze(['want', 'hoping', 'hope', 'goal', 'goals', 'trying', 'learning', 'learn', 'saving', 'training', 'planning', 'future', 'next'])
      })
    ]),

    /* The moment the pressure comes off. Scripted and reliably reached on purpose: it is the
       sentence that teaches the user they do not have to populate Hearth, and a model that
       forgot to say it would leave them believing the opposite. */
    enough: 'That’s plenty for now.',
    enoughBody: 'You don’t need to tell me your whole life today. I’ll get to know you as we go.',

    handoff: 'From here, just talk to me when something happens, when something’s on your mind, or when you need a hand.',
    closing: 'So — what’s on your mind right now?',
    closingDecline: 'Nothing right now',
    closingKept: 'I’ve got it.',
    closingEmpty: 'Then I’ll be here when there is.',

    /* The composer says the same short thing all the way through. Per-beat hints used to go
       here and were simply cut off mid-sentence by the field's width — a placeholder is not
       where guidance belongs. */
    composerPlaceholder: 'Say it, or type it',
    composerPlaceholderTextOnly: 'Type your answer',
    composerSend: 'Send',
    speakLabel: 'Hold to speak',
    listeningLabel: 'Listening — tap to finish'
  });

  /* ── Permissions, offered in conversation ────────────────────────────────
     Value first, permission second, and never a wall of prompts before the user has any idea
     what Hearth is. Each offer is one sentence about what it makes possible, one button that
     asks the operating system, and one that does not. Declining costs nothing and is never
     raised again by the meeting.

     `lead` is only used where `leadWhen` is genuinely satisfied, so Hearth never opens with
     "you mentioned…" about something the user did not mention. */
  const PERMISSION_OFFERS = Object.freeze({
    notifications: Object.freeze({
      body: 'Some of what you tell me will be about something still ahead. If you’d like, I can bring it back to you at the right moment, rather than you having to remember to ask.',
      accept: 'Let Hearth remind me',
      decline: 'Not now',
      accepted: 'Good. I’ll keep it gentle.',
      declined: 'That’s fine. You can turn it on whenever.',
      unavailable: 'I can’t set that up on this device, but nothing is lost — everything else works the same.'
    }),
    calendar: Object.freeze({
      /* Hedged, and narrow. An earlier version said "you mentioned your weeks get full" and
         triggered on words like "studying" — putting a sentence in the user's mouth that they
         had not said. Hearth may say what something sounds like; it may not report back words
         nobody used. */
      lead: 'Your weeks sound full.',
      leadWhen: Object.freeze(['busy', 'hectic', 'packed', 'swamped', 'overwhelmed', 'chaotic', 'slammed']),
      body: 'If you connect your calendar, I can see when you’re actually free and put the plans you approve where you’ll see them. No one is invited, and nothing is sent.',
      accept: 'Connect my calendar',
      decline: 'Not now',
      accepted: 'Connected. I’ll work around your week.',
      declined: 'No problem. Plans still live here either way.',
      unavailable: 'This build can’t reach a calendar, so I’ll keep plans here for now.'
    })
  });

  /* ── Pacing ──────────────────────────────────────────────────────────────
     The pauses are part of the writing. A greeting followed instantly by a question is not a
     greeting; it is a form with a friendly first field. Every number here is a beat somebody
     should be able to feel, and all of them collapse to near-zero under Reduce Motion, where
     waiting for a fade that is not happening is just waiting.

     `fade` is the shared cross-dissolve length, and every screen change in the first meeting
     uses it — one transition, used everywhere, rather than a set of bespoke ones. */
  const TIMING = Object.freeze({
    fadeOut: 420,
    fadeIn: 720,
    /* After the name is submitted: long enough for the keyboard to have gone and the layout
       to have settled before the acknowledgment appears. */
    settle: 340,
    acknowledgement: 2200,
    /* The dissolve out of configuring and into being with Hearth. The longest deliberate
       pause in the product, because it is the one boundary that should be felt. */
    activation: 1400,
    ambientBreath: 1600,
    beforeGreeting: 900,
    betweenLines: 1500,
    afterAnswer: 700,
    reducedMotionFade: 1
  });

  return Object.freeze({ fill, OPENING, NAME_STEP, STYLE_STEP, VOICE_STEP, MEETING, PERMISSION_OFFERS, TIMING });
});
