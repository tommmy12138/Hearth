/* Being with Hearth, for the first time.

   Everything before this configured something. Nothing after it does. That boundary is the
   most important moment in the product and it is deliberately made of very little: the
   configuring screens dissolve, the firelight that the rest of Hearth already uses comes up
   underneath them, embers begin to rise, and after a breath Hearth says the user's name.

   ## What is scripted, and why

   The beats are Hearth's, written in `onboarding-script.js` and played by the state machine
   below. A model — when one is attached — answers *inside* that skeleton; it never owns it.
   That is not caution about models, it is about what these particular beats are for. "That's
   plenty for now. You don't need to tell me your whole life today" is the sentence that
   teaches someone they do not have to populate a database, and a first meeting where that
   sentence is emitted only if the model happens to think of it is a first meeting that will
   sometimes leave people believing the opposite. The same goes for the ending: a conversation
   that can only finish when a model decides to finish it is a conversation that can fail to.

   So the machine decides *what happens next* and the flags in `HearthOnboardingState` record
   that it happened. The model, where present, decides what to say about what it just heard.

   ## What Hearth claims

   Nothing it has not done. When there is no model, Hearth's reply to "tell me about you" is
   that it will hold on to what was said — which is exactly and only what happened, because
   the sentence went to `HearthSelf` and is still there. It does not summarise, reflect back,
   or tell the user what their life sounds like. Hearth states what it recorded and does not
   interpret what it did not see.

   ## Voice and text are the same conversation

   Both end up in the same place: a line in the thread and, if it is worth keeping, a record.
   Someone on a bus can type the whole meeting; someone cooking can say all of it. Neither is
   the fallback. And the keyboard never appears on its own — the field is there, quiet, until
   a finger lands on it. */
(function installOnboardingMeeting(root, doc) {
  'use strict';
  if (!root || !doc) return;

  const surface = () => root.HearthOnboardingSurface;
  const script = () => root.HearthOnboardingScript;
  const state = () => root.HearthOnboardingState;
  const self = () => root.HearthSelf;
  const persona = () => root.HearthPersona;
  const voices = () => root.HearthVoice;
  const allowance = () => root.HearthUsageAllowance;
  const intelligence = () => root.HearthIntelligence;

  const layer = () => doc.getElementById('hearthMeeting');
  const thread = () => doc.getElementById('hearthMeetingThread');
  const composer = () => doc.getElementById('hearthMeetingComposer');
  const answerRow = () => doc.getElementById('hearthMeetingAnswers');
  const field = () => doc.getElementById('hearthMeetingInput');
  const sendButton = () => doc.getElementById('hearthMeetingSend');
  const sparkButton = () => doc.getElementById('hearthMeetingSpark');

  const esc = value => surface().escapeText(value);
  const fill = (template, values) => script().fill(template, values);
  const userName = () => self()?.getName() || '';
  const MEETING = () => script().MEETING;

  let running = false;
  let pendingAnswer = null;      // resolve() for the answer currently being waited on
  let listening = false;
  let holdTimer = null;
  let holdStarted = false;
  const SPEECH_OWNER = 'hearth-first-meeting';
  const HOLD_MS = 350;           // the same threshold the hearth dock uses

  /* ── The thread ──────────────────────────────────────────────────────────
     Hearth's lines are the page. What the user said sits underneath in a quieter hand, so
     they can see what was heard without the screen turning into a chat transcript. Everything
     before the current exchange dims rather than disappearing: still there if you look back,
     never competing with what is being said now. */

  function dimPast() {
    const host = thread();
    if (!host) return;
    const lines = [...host.querySelectorAll('.meeting-line')];
    const lastHearth = lines.map((line, index) => (line.classList.contains('from-hearth') ? index : -1))
      .filter(index => index >= 0)
      .pop();
    lines.forEach((line, index) => line.classList.toggle('past', lastHearth !== undefined && index < lastHearth));
  }

  function scrollToLatest() {
    const host = layer()?.querySelector('.meeting-scroll');
    if (!host) return;
    host.scrollTop = host.scrollHeight;
  }

  function appendLine(text, from) {
    const host = thread();
    if (!host) return null;
    const line = doc.createElement('p');
    line.className = `meeting-line from-${from}`;
    line.textContent = String(text || '');
    host.appendChild(line);
    dimPast();
    /* Arrival is opacity and a breath of upward drift, the same as everywhere else in the
       first meeting. Reduce Motion gets it immediately, in place. */
    if (!surface().reducedMotion()) {
      line.classList.add('arriving');
      root.setTimeout(() => line.classList.remove('arriving'), 900);
    }
    scrollToLatest();
    return line;
  }

  /* Hearth says one line: it appears, and it is spoken if this Hearth has a voice it can
     actually use. The pause afterwards is part of the writing — see TIMING. */
  async function say(text, { pauseAfter = null, speak = true } = {}) {
    const line = String(text || '').trim();
    if (!line) return;
    appendLine(line, 'hearth');
    if (speak) void speakAloud(line);
    await surface().pause(pauseAfter === null ? script().TIMING.betweenLines : pauseAfter);
  }

  /* The voice the user chose, used for real. With no provider configured this plays through
     the device, which is the same stand-in the voice screen was honest about; with neither,
     the line is simply read on screen and nothing pretends otherwise. */
  async function speakAloud(text) {
    const voiceId = persona()?.getVoiceId();
    if (!voiceId || !voices()) return;
    if (voices().playback() === 'none') return;
    try { await voices().speak(voiceId, text); } catch (e) { /* a silent line is still a line */ }
  }

  /* ── Asking, and waiting ─────────────────────────────────────────────────
     One question at a time. `chips` are the scripted ways to answer without typing — an offer
     accepted, an offer declined, "that's enough for now" — and they are the same choice
     treatment the rest of onboarding uses rather than a new control. */

  function renderAnswers(chips) {
    const row = answerRow();
    if (!row) return;
    row.innerHTML = (chips || []).map((chip, index) => `
      <button class="ob-choice meeting-answer" type="button" data-meeting-chip="${index}">
        <span class="ob-choice-title">${esc(chip.label)}</span>
      </button>`).join('');
    row.hidden = !(chips && chips.length);
  }

  let currentChips = [];
  /* Something the user said while Hearth was still talking.

     People type over the top of a sentence — that is what a conversation is — and the first
     version of this simply discarded anything sent while `pendingAnswer` was empty, so an
     answer given a second early vanished with no sign that it had. Held here instead and
     delivered the moment Hearth is ready for it. */
  let queuedAnswer = null;

  function setComposer({ enabled = true } = {}) {
    const input = field();
    if (input) {
      /* One placeholder for the whole meeting, and it only mentions speaking where speaking
         is actually possible. */
      input.placeholder = speech() ? MEETING().composerPlaceholder : MEETING().composerPlaceholderTextOnly;
      input.disabled = !enabled;
    }
    const send = sendButton();
    if (send) send.hidden = !String(input?.value || '').trim();
    const spark = sparkButton();
    if (spark) spark.disabled = !enabled;
  }

  /* Wait for whatever the user does next: type, speak, or take one of the offered answers.
     Resolves with `{text}` for something said, or `{chip}` for one of the chips. Never
     rejects, and never times out — the user is allowed to take as long as they like. */
  function awaitAnswer({ chips = [] } = {}) {
    currentChips = chips;
    renderAnswers(chips);
    setComposer({ enabled: true });
    return new Promise(resolve => {
      pendingAnswer = value => {
        pendingAnswer = null;
        currentChips = [];
        renderAnswers([]);
        resolve(value);
      };
      /* Answered before it was asked. Delivered on the next tick so the caller's `await` is
         already in place, and so the line the user typed still lands after the line they were
         typing over. */
      if (queuedAnswer) {
        const held = queuedAnswer;
        queuedAnswer = null;
        root.setTimeout(() => pendingAnswer?.(held), 0);
      }
    });
  }

  function deliverText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return false;
    appendLine(text, 'user');
    const input = field();
    if (input) input.value = '';
    setComposer({});
    surface().dismissKeyboard();
    if (pendingAnswer) pendingAnswer({ text });
    else queuedAnswer = { text };
    return true;
  }

  function deliverChip(index) {
    const chip = currentChips[Number(index)];
    if (!chip || !pendingAnswer) return false;
    if (chip.echo !== false) appendLine(chip.label, 'user');
    pendingAnswer({ chip: chip.id, label: chip.label });
    return true;
  }

  /* ── Speaking ────────────────────────────────────────────────────────────
     The speech engine Hearth already has, reached exactly as every other capture surface
     reaches it: `window.hearthSpeech`. Where the device has none the control is not drawn at
     all, rather than drawn and dead. Hold to begin, tap to finish — deliberately the same
     gesture as the hearth dock, so the first meeting teaches the control the user will keep
     rather than inventing one it will never see again.

     Two facades answer to that name in this repository and they do not have the same
     signature: the Web Speech one in `app.js` takes `start(callback)` and returns the
     transcript from a synchronous `stop()`, while the native one in
     `js/integrations/native-speech.js` takes `start(owner, callback)` and returns a promise.
     Calling the single-argument form works on both — the native facade defaults its owner —
     and `await` copes with a plain string, so nothing here has to know which one it got. */

  const speech = () => (root.hearthSpeech?.supported?.() ? root.hearthSpeech : null);

  function setListening(on) {
    listening = on;
    const spark = sparkButton();
    if (spark) {
      spark.classList.toggle('listening', on);
      spark.setAttribute('aria-pressed', on ? 'true' : 'false');
      spark.setAttribute('aria-label', on ? MEETING().listeningLabel : MEETING().speakLabel);
    }
    const hint = doc.getElementById('hearthMeetingSpeechHint');
    if (hint) hint.textContent = on ? MEETING().listeningLabel : '';
  }

  function beginListening() {
    const engine = speech();
    if (!engine || listening) return;
    const started = engine.start((text, reason) => {
      if (reason && reason !== 'ended' && reason !== 'limit') {
        setListening(false);
        /* A refused microphone is said once, plainly, and typing still works. It is never a
           dead end and it is never asked for again. */
        const hint = doc.getElementById('hearthMeetingSpeechHint');
        if (hint) hint.textContent = 'I can’t hear you on this device — you can type instead.';
        return;
      }
      /* An engine that reports its own end delivers straight away; one that only streams
         waits for the tap that says the sentence is finished. Either way the words on the way
         in are shown, so somebody speaking can see they are being heard. */
      if (reason) { setListening(false); deliverText(text); return; }
      const hint = doc.getElementById('hearthMeetingSpeechHint');
      if (hint && text) hint.textContent = String(text);
    });
    if (started !== false) setListening(true);
  }

  async function finishListening() {
    const engine = speech();
    if (!engine || !listening) return;
    let text = '';
    try { text = await engine.stop(SPEECH_OWNER); } catch (e) { text = ''; }
    setListening(false);
    if (text) deliverText(text);
  }

  function wireSpark() {
    const spark = sparkButton();
    if (!spark || spark.dataset.wired === 'true') return;
    spark.dataset.wired = 'true';
    /* The hearth's own artwork, cloned from the dock rather than copied into this file, so
       there is exactly one drawing of the flame in Hearth. */
    const source = doc.getElementById('navSpark')?.querySelector('svg');
    if (source && !spark.querySelector('svg')) spark.appendChild(source.cloneNode(true));
    spark.setAttribute('aria-label', MEETING().speakLabel);

    const clearHold = () => { if (holdTimer) root.clearTimeout(holdTimer); holdTimer = null; spark.classList.remove('holding'); };
    spark.addEventListener('pointerdown', event => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (listening) return;
      holdStarted = false;
      spark.classList.add('holding');
      holdTimer = root.setTimeout(() => { holdTimer = null; holdStarted = true; beginListening(); }, HOLD_MS);
    });
    spark.addEventListener('pointerup', () => {
      const crossed = holdStarted;
      clearHold();
      holdStarted = false;
      if (crossed) return;                 // listening began under the finger
      if (listening) { void finishListening(); return; }
    });
    spark.addEventListener('pointercancel', () => { clearHold(); holdStarted = false; });
    spark.addEventListener('pointerleave', () => { if (holdTimer) { clearHold(); holdStarted = false; } });
    /* Assistive technology and keyboards activate a button; they cannot hold one. For them the
       control toggles, which is the same accommodation the hearth dock makes. */
    spark.addEventListener('click', event => {
      if (event.detail !== 0) return;
      if (listening) void finishListening(); else beginListening();
    });
  }

  /* ── Keeping what was said ───────────────────────────────────────────────
     Straight to the user's own record. No parsing, no extraction, no inference — the sentence
     is kept as it was said, which is the only version Hearth can honestly claim to have. */
  function keep(text) {
    const kept = self()?.remember(text, { source: 'first_meeting' });
    return !!kept?.ok;
  }

  /* Where a model gets to answer, if this build has one and the free allowance has anything
     left. Everything about the beat is decided before and after this call; all it can change
     is the sentence Hearth says back. A failure is not an error the user has to deal with —
     it falls through to Hearth's own words, and what they said is already kept either way. */
  async function modelReply(text) {
    const api = intelligence();
    if (!api?.isAvailable?.()) return null;
    const purse = allowance();
    if (purse && !purse.canSpend()) return null;
    let result = null;
    try { result = await api.send(text); }
    catch (error) { return null; }
    if (!result?.ok) return null;
    purse?.spend(1);
    const said = String(result.text || result.reply || '').trim();
    return said || null;
  }

  /* ── The beats ───────────────────────────────────────────────────────── */

  async function greetAndName() {
    await surface().pause(script().TIMING.beforeGreeting);
    await say(fill(MEETING().greeting, { name: userName() }));
    await say(MEETING().naming);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const answer = await awaitAnswer();
      const parsed = root.HearthPersonaFactory.parseNameAnswer(answer.text || '');
      if (parsed.status === 'named') {
        const kept = persona().setName(parsed.name);
        if (kept.ok) {
          state()?.mark('hearthNameCaptured');
          await say(fill(MEETING().namedReply, { name: kept.name }));
          return;
        }
      }
      if (parsed.status === 'deferred' || parsed.status === 'empty') {
        persona().keepDefaultName();
        state()?.mark('hearthNameCaptured');
        await say(MEETING().keptDefaultReply);
        return;
      }
      await say(MEETING().namingUnclear);
    }
    /* Three tries is enough. Keeping the default is a real answer and a far better place to
       leave someone than a loop they cannot get out of; it is changeable later. */
    persona().keepDefaultName();
    state()?.mark('hearthNameCaptured');
    await say(MEETING().keptDefaultReply);
  }

  /* Which follow-up to ask next, or none. Anything the user has already covered is skipped —
     asking someone about their family thirty seconds after they told you about their family
     is the single clearest sign that nothing is being listened to. */
  function nextFollowUp(asked) {
    return MEETING().followUps.find(followUp => !asked.includes(followUp.id) && !self()?.covers(followUp.topicWords)) || null;
  }

  async function tellMeAboutYou() {
    const flow = state();
    if (flow?.profileTurns() === 0) {
      await say(MEETING().invitation);
    }

    const asked = [];
    const enoughChip = { id: 'enough', label: 'That’s enough for now', echo: false };
    /* Answer, reply, and at most two follow-ups — each of which is asked only after an answer
       and always answered before the beat ends, so the meeting never leaves Hearth's own
       question hanging. The cap is the point: this is a conversation, and a third question in
       a row is an interview. */
    for (;;) {
      const answer = await awaitAnswer({ chips: [enoughChip] });
      if (answer.chip === 'enough') break;

      const said = String(answer.text || '').trim();
      if (said) {
        keep(said);
        flow?.noteProfileTurn();
        const reply = await modelReply(said);
        await say(reply || (flow?.profileTurns() <= 1 ? MEETING().kept : MEETING().keptAgain), { pauseAfter: script().TIMING.afterAnswer });
      }

      if (asked.length >= 2) break;
      const followUp = nextFollowUp(asked);
      if (!followUp) break;
      asked.push(followUp.id);
      await say(followUp.text);
    }

    flow?.mark('initialProfileSufficient');
    await say(MEETING().enough);
    await say(MEETING().enoughBody);
  }

  /* Wait, briefly and with a bound, for a permission answer that arrives outside Hearth. The
     operating system owns the sheet and does not report back through us, so the honest thing
     is to watch the state Hearth actually reads and to stop watching rather than hang. */
  async function waitFor(predicate, { timeoutMs = 20000, everyMs = 250 } = {}) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      try { if (predicate()) return true; } catch (e) { return false; }
      await surface().pause(everyMs);
    }
    return false;
  }

  const calendarConnected = () => {
    try { return root.localStorage?.getItem('hearth_calendar_context') === 'on'; } catch (e) { return false; }
  };

  async function offerPermission(name) {
    const offer = script().PERMISSION_OFFERS[name];
    if (!offer) return;
    /* "You mentioned…" only where they did. A lead-in about something the user never said is
       Hearth claiming to have heard something it did not. */
    const lead = offer.lead && self()?.covers(offer.leadWhen) ? `${offer.lead} ` : '';
    await say(`${lead}${offer.body}`);

    const answer = await awaitAnswer({
      chips: [
        { id: 'accept', label: offer.accept },
        { id: 'decline', label: offer.decline, echo: false }
      ]
    });
    state()?.notePermissionOffered(name);

    if (answer.chip !== 'accept') {
      /* Anything other than yes is a no, including a typed sentence — nobody has to find the
         right button to decline, and nothing is asked twice. */
      await say(offer.declined);
      return;
    }

    if (name === 'notifications') {
      const channel = root.hearthNotificationChannel;
      if (!channel?.present?.()) { await say(offer.unavailable); return; }
      const display = await channel.request();
      await say(display === 'granted' ? offer.accepted : offer.declined);
      return;
    }

    if (name === 'calendar') {
      if (!root.hearthCalendar?.available?.()) { await say(offer.unavailable); return; }
      /* The one calendar permission path in Hearth, which explains the whole contract in its
         own words before iOS is ever shown. The card above is the invitation; this is the
         agreement. */
      root.hearthToggleCalendar?.();
      const connected = await waitFor(calendarConnected);
      await say(connected ? offer.accepted : offer.declined);
    }
  }

  async function offerPermissions() {
    const flow = state();
    let next = flow?.nextPermission?.();
    while (next) {
      await offerPermission(next);
      const following = flow?.nextPermission?.();
      if (following === next) break;   // an offer that could not be recorded must not loop
      next = following;
    }
    flow?.mark('optionalPermissionsIntroduced');
  }

  async function close() {
    await say(MEETING().handoff);
    await say(MEETING().closing);
    const answer = await awaitAnswer({
      chips: [{ id: 'nothing', label: MEETING().closingDecline, echo: false }]
    });
    const said = String(answer.text || '').trim();
    if (said) {
      keep(said);
      const reply = await modelReply(said);
      await say(reply || MEETING().closingKept, { pauseAfter: script().TIMING.afterAnswer });
    } else {
      await say(MEETING().closingEmpty, { pauseAfter: script().TIMING.afterAnswer });
    }
    /* No completion screen, no badge, no "you're all set". Onboarding ends by the app simply
       being there. */
    root.HearthOnboardingFlow?.finish?.();
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      const flow = state();
      if (!flow?.is('hearthNameCaptured')) await greetAndName();
      if (!flow?.is('initialProfileSufficient')) await tellMeAboutYou();
      if (!flow?.is('optionalPermissionsIntroduced')) await offerPermissions();
      await close();
    } catch (error) {
      /* A failure here must not strand anyone inside a half-finished meeting, and must not
         corrupt what has already been recorded — every flag was written as it happened. Say so
         plainly and let them into Hearth. */
      console.warn('[Hearth first meeting]', error);
      await say('Something went wrong on my side. Everything you told me is kept — let’s carry on inside.', { pauseAfter: 900 });
      root.HearthOnboardingFlow?.finish?.();
    } finally {
      running = false;
    }
  }

  /* ── Wiring ──────────────────────────────────────────────────────────── */

  doc.addEventListener('click', event => {
    const host = layer();
    if (!host?.classList.contains('show')) return;
    const chip = event.target.closest?.('[data-meeting-chip]');
    if (chip) { deliverChip(chip.getAttribute('data-meeting-chip')); return; }
    if (event.target.closest?.('#hearthMeetingSend')) { deliverText(field()?.value); }
  });

  doc.addEventListener('input', event => {
    if (event.target?.id !== 'hearthMeetingInput') return;
    const send = sendButton();
    if (send) send.hidden = !String(event.target.value || '').trim();
  });

  doc.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.target?.id !== 'hearthMeetingInput') return;
    event.preventDefault();
    deliverText(event.target.value);
  });

  root.HearthOnboardingMeeting = Object.freeze({
    /* Coming up. The ambient rises first and is given a moment on its own — the fire is Hearth
       waking, not a transition effect, and it needs a beat where nothing else is happening for
       that to read. */
    async enter({ resumed = false } = {}) {
      const host = layer();
      if (!host) return;
      surface().wakeAmbient();
      host.classList.add('show');
      host.removeAttribute('aria-hidden');
      try { host.inert = false; } catch (e) {}
      doc.body.classList.add('meeting-active');
      const heading = doc.getElementById('hearthMeetingHeading');
      if (heading) surface().focusHeading(heading);
      wireSpark();
      const spark = sparkButton();
      if (spark) spark.hidden = !speech();
      setComposer({});
      if (!resumed) await surface().pause(script().TIMING.ambientBreath);
      void run();
    },
    /* Leaving. The thread is cleared rather than kept: it was a conversation, not a document,
       and nothing in it was the record of anything — what mattered went to `HearthSelf` as it
       was said. */
    leave() {
      const host = layer();
      if (host) {
        host.classList.remove('show');
        host.setAttribute('aria-hidden', 'true');
        try { host.inert = true; } catch (e) {}
      }
      doc.body.classList.remove('meeting-active');
      if (listening) { try { root.hearthSpeech?.cancel?.(SPEECH_OWNER); } catch (e) {} }
      setListening(false);
      voices()?.stop?.();
      pendingAnswer = null;
      queuedAnswer = null;
      currentChips = [];
      const host2 = thread();
      if (host2) host2.innerHTML = '';
    },
    isRunning: () => running,
    /* Whether Hearth has finished saying its piece and is waiting on the user. Nothing in the
       interface reads this — the composer is always live, because a person may answer whenever
       they like — but it is the one honest signal for a test that needs to answer at the point
       a person would. */
    isAwaiting: () => !!pendingAnswer
  });
})(typeof window !== 'undefined' ? window : null, typeof document !== 'undefined' ? document : null);
