/* The four quiet screens, before Hearth is anything at all.

   A promise, a name, a way of being, a voice — and then it stops. There is no tour, no
   feature list, no permission wall, and nothing on any of these screens explains Tending or
   Tales or the Gathering, because a person who has not met Hearth yet has no use for the
   names of its rooms. What they need is to be asked four things they might actually enjoy
   answering, and then to meet it.

   Each answer is written to its real home the moment it is given — the name to `HearthSelf`,
   the style and voice to `HearthPersona` — and the flag that says it happened to
   `HearthOnboardingState`. That is what makes a relaunch resume rather than restart, and it
   is also why nothing here holds a draft: there is no half-finished copy of a preference
   waiting to disagree with the real one.

   Every screen is rendered into the same card and swapped with the shared cross-dissolve.
   Nothing slides, nothing springs, and no field is ever focused for the user — see
   `onboarding-surface.js` for why both of those are rules rather than preferences. */
(function installOnboardingIntro(root, doc) {
  'use strict';
  if (!root || !doc) return;

  const surface = () => root.HearthOnboardingSurface;
  const script = () => root.HearthOnboardingScript;
  const state = () => root.HearthOnboardingState;
  const self = () => root.HearthSelf;
  const persona = () => root.HearthPersona;
  const voices = () => root.HearthVoice;

  const shell = () => doc.getElementById('hearthOnboarding');
  const card = () => doc.getElementById('hearthOnboardingCard');

  const esc = value => surface().escapeText(value);
  const fill = (template, values) => script().fill(template, values);

  /* The step being shown. Not persisted: where the meeting resumes is derived from the
     durable flags, and a second copy of "where are we" is a second thing to be wrong. */
  let step = 'opening';
  let rendering = false;

  /* What the voice screen is holding before it is committed. Deliberately module state rather
     than a store: nothing is chosen until "This one." is tapped, and an uncommitted selection
     is not a preference. */
  let voiceChoice = null;
  let previewing = null;
  /* The style screen opens on Natural — the stated default — unless the user has already been
     here and chosen something, in which case it opens on theirs. */
  let styleChoice = null;
  let customDraft = '';

  const userName = () => self()?.getName() || '';

  /* ── Rendering ──────────────────────────────────────────────────────────
     One function per screen, each returning markup and naming the element focus should land
     on. The heading, always — never the field. */

  function opening() {
    const copy = script().OPENING;
    return {
      html: `
        <div class="ob-quiet">
          <h1 class="ob-title" id="obHeading" tabindex="-1">${esc(copy.title)}</h1>
          <p class="ob-copy ob-lede">${esc(copy.body)}</p>
        </div>
        <div class="ob-actions">
          <button class="ob-btn primary" type="button" data-ob-action="begin">${esc(copy.action)}</button>
        </div>`
    };
  }

  function nameStep() {
    const copy = script().NAME_STEP;
    return {
      html: `
        <div class="ob-quiet">
          <div class="ob-kicker">${esc(copy.kicker)}</div>
          <h1 class="ob-title" id="obHeading" tabindex="-1">${esc(copy.title)}</h1>
          <div class="ob-fieldset">
            <input class="ob-input" id="obUserName" type="text" autocomplete="given-name" autocapitalize="words"
                   spellcheck="false" enterkeyhint="done" maxlength="40"
                   aria-labelledby="obHeading" placeholder="${esc(copy.placeholder)}" value="${esc(userName())}">
            <div class="ob-warning" id="obNameWarning" role="status"></div>
          </div>
        </div>
        <div class="ob-actions">
          <button class="ob-btn primary" type="button" data-ob-action="keepName">${esc(copy.action)}</button>
        </div>`
    };
  }

  /* The acknowledgment is a whole screen with nothing to do on it. It leaves on its own after
     a beat, which is the point: replacing it with another field would turn the one moment
     where Hearth is simply pleased to meet someone back into a form. */
  function nameAcknowledgement() {
    const copy = script().NAME_STEP;
    return {
      html: `
        <div class="ob-quiet ob-centred">
          <h1 class="ob-title" id="obHeading" tabindex="-1">${esc(fill(copy.acknowledgement, { name: userName() }))}</h1>
        </div>`
    };
  }

  function styleStep() {
    const copy = script().STYLE_STEP;
    const chosen = styleChoice || persona()?.getStyle()?.id || 'natural';
    const options = (persona()?.STYLES || []).map(option => `
      <button class="ob-choice${option.id === chosen ? ' sel' : ''}" type="button"
              data-ob-style="${esc(option.id)}" aria-pressed="${option.id === chosen ? 'true' : 'false'}">
        <span class="ob-choice-title">${esc(option.label)}</span>
        <span class="ob-choice-sub">${esc(option.description)}</span>
      </button>`).join('');
    return {
      html: `
        <div class="ob-quiet">
          <h1 class="ob-title ob-title-sm" id="obHeading" tabindex="-1">${esc(copy.title)}</h1>
          <div class="ob-choice-grid">${options}</div>
          <button class="ob-link" type="button" data-ob-action="customStyle">${esc(copy.customLabel)}</button>
          <p class="ob-footnote left">${esc(copy.footnote)}</p>
        </div>
        <div class="ob-actions">
          <button class="ob-btn primary" type="button" data-ob-action="keepStyle">Continue</button>
        </div>`
    };
  }

  function customStyleStep() {
    const copy = script().STYLE_STEP;
    const examples = copy.customExamples.map(example => `<li>${esc(example)}</li>`).join('');
    return {
      html: `
        <div class="ob-quiet">
          <h1 class="ob-title ob-title-sm" id="obHeading" tabindex="-1">${esc(copy.customTitle)}</h1>
          <div class="ob-fieldset">
            <textarea class="ob-textarea" id="obCustomStyle" maxlength="280" rows="3"
                      aria-labelledby="obHeading" placeholder="${esc(copy.customPlaceholder)}">${esc(customDraft)}</textarea>
            <ul class="ob-examples">${examples}</ul>
            <div class="ob-warning" id="obStyleWarning" role="status"></div>
          </div>
        </div>
        <div class="ob-actions">
          <button class="ob-btn primary" type="button" data-ob-action="keepCustomStyle">${esc(copy.customAction)}</button>
          <button class="ob-btn quiet" type="button" data-ob-action="backToStyle">${esc(copy.customBack)}</button>
        </div>`
    };
  }

  function voiceStep() {
    const copy = script().VOICE_STEP;
    const playback = voices()?.playback?.() || 'none';
    const options = (voices()?.VOICES || []).map(voice => {
      const selected = voiceChoice === voice.id;
      const playing = previewing === voice.id;
      const play = playback === 'none'
        ? ''
        : `<span class="ob-voice-play" aria-hidden="true">${playing ? esc(copy.playingLabel) : esc(fill(copy.playLabel, { voice: voice.label }))}</span>`;
      /* One control per voice, and it does both jobs: it selects the voice and it plays the
         line. Splitting them would put a play button and a radio next to each other and make
         the user answer the same question twice. */
      return `
        <button class="ob-choice ob-voice${selected ? ' sel' : ''}${playing ? ' playing' : ''}" type="button"
                data-ob-voice="${esc(voice.id)}" aria-pressed="${selected ? 'true' : 'false'}"
                aria-label="${esc(voice.label)} — ${esc(voice.description)}${playback === 'none' ? '' : '. Hear a sample.'}">
          <span class="ob-choice-title">${esc(voice.label)}</span>
          <span class="ob-choice-sub">${esc(voice.description)}</span>
          ${play}
        </button>`;
    }).join('');
    const note = playback === 'device' ? copy.standInNote : playback === 'none' ? copy.unavailableNote : '';
    return {
      html: `
        <div class="ob-quiet">
          <div class="ob-kicker">${esc(copy.kicker)}</div>
          <h1 class="ob-title ob-title-sm" id="obHeading" tabindex="-1">${esc(copy.title)}</h1>
          <div class="ob-choice-grid">${options}</div>
          ${note ? `<p class="ob-footnote left">${esc(note)}</p>` : ''}
        </div>
        <div class="ob-actions">
          <button class="ob-btn primary ob-reveal${voiceChoice ? ' shown' : ''}" type="button"
                  data-ob-action="activate" ${voiceChoice ? '' : 'hidden'}>${esc(copy.action)}</button>
        </div>`
    };
  }

  const SCREENS = { opening, name: nameStep, nameAck: nameAcknowledgement, style: styleStep, customStyle: customStyleStep, voice: voiceStep };

  function paint() {
    const host = card();
    if (!host) return;
    const screen = (SCREENS[step] || opening)();
    host.innerHTML = screen.html;
    /* Focus lands on the heading of the screen that just arrived. Never on a field — see
       `focusHeading`, which refuses one. */
    surface().focusHeading(doc.getElementById('obHeading'));
  }

  /* A step change is the shared cross-dissolve and nothing else. Same-step repaints — a voice
     selection, a warning appearing — go straight to `paint` so a tap never replays the
     screen's arrival. */
  async function goTo(next) {
    if (rendering) return;
    rendering = true;
    surface().dismissKeyboard();
    try {
      await surface().crossFade(card(), () => { step = next; paint(); });
    } finally {
      rendering = false;
    }
  }

  function warn(id, message) {
    const element = doc.getElementById(id);
    if (element) element.textContent = message || '';
  }

  /* ── Answers ─────────────────────────────────────────────────────────── */

  function keepName() {
    const field = doc.getElementById('obUserName');
    const value = String(field?.value || '').trim();
    if (!value) { warn('obNameWarning', 'A first name is plenty.'); return; }
    const kept = self()?.setName(value);
    if (!kept?.ok) { warn('obNameWarning', 'Hearth couldn’t save that just now. Try once more?'); return; }
    state()?.mark('userNameCaptured');
    /* The keyboard goes before anything moves, and the layout is given time to settle, so the
       acknowledgment arrives on a still screen rather than riding a collapsing keyboard. */
    surface().dismissKeyboard();
    void (async () => {
      await surface().pause(script().TIMING.settle);
      await goTo('nameAck');
      await surface().pause(script().TIMING.acknowledgement);
      if (step === 'nameAck') await goTo('style');
    })();
  }

  function selectStyle(id) {
    styleChoice = id;
    paint();
    const chosen = doc.querySelector(`[data-ob-style="${CSS.escape(id)}"]`);
    /* The row is rebuilt on tap, which destroys the button that was just activated. Put focus
       back where the user left it, and only when it was actually lost. */
    if (chosen && (doc.activeElement === doc.body || !doc.activeElement)) chosen.focus({ preventScroll: true });
  }

  function keepStyle() {
    const id = styleChoice || persona()?.getStyle()?.id || 'natural';
    const kept = persona()?.setStyle({ id });
    if (!kept?.ok) return;
    state()?.mark('interactionStyleSelected');
    void goTo('voice');
  }

  function keepCustomStyle() {
    const field = doc.getElementById('obCustomStyle');
    const value = String(field?.value || '').trim();
    if (!value) { warn('obStyleWarning', 'Say anything at all, or go back and pick one.'); return; }
    const kept = persona()?.setStyle({ id: persona().CUSTOM_STYLE_ID, instruction: value });
    if (!kept?.ok) { warn('obStyleWarning', 'Hearth couldn’t save that just now. Try once more?'); return; }
    styleChoice = persona().CUSTOM_STYLE_ID;
    customDraft = '';
    state()?.mark('interactionStyleSelected');
    surface().dismissKeyboard();
    void goTo('voice');
  }

  /* Choosing a voice plays it. The selection is held here and committed on "This one." — the
     user is allowed to listen to both without having decided anything. */
  function chooseVoice(id) {
    voiceChoice = id;
    const line = fill(script().VOICE_STEP.previewLine, { name: userName() });
    previewing = id;
    paint();
    const chosen = doc.querySelector(`[data-ob-voice="${CSS.escape(id)}"]`);
    if (chosen && (doc.activeElement === doc.body || !doc.activeElement)) chosen.focus({ preventScroll: true });
    void (async () => {
      const played = await voices().speak(id, line, {
        signalEnd: () => { if (previewing === id) { previewing = null; paint(); } }
      });
      /* A provider that returns when it has finished, or a device that never calls back, both
         have to release the "Playing…" label. Nothing may leave a control stuck. */
      if (!played?.ok || played.source === 'provider') {
        if (previewing === id) { previewing = null; paint(); }
      }
    })();
  }

  function activate() {
    if (!voiceChoice) return;
    voices()?.stop?.();
    previewing = null;
    const kept = persona()?.setVoiceId(voiceChoice);
    if (!kept?.ok) return;
    state()?.mark('voiceSelected');
    root.HearthOnboardingFlow?.enterMeeting?.();
  }

  /* ── Wiring ─────────────────────────────────────────────────────────────
     Delegated, so no markup carries a handler and a re-render never leaves a listener behind. */
  doc.addEventListener('click', event => {
    const host = shell();
    if (!host?.classList.contains('show')) return;
    const target = event.target;
    if (!host.contains(target)) return;

    const voiceButton = target.closest?.('[data-ob-voice]');
    if (voiceButton) { chooseVoice(voiceButton.getAttribute('data-ob-voice')); return; }

    const styleButton = target.closest?.('[data-ob-style]');
    if (styleButton) { selectStyle(styleButton.getAttribute('data-ob-style')); return; }

    const action = target.closest?.('[data-ob-action]')?.getAttribute('data-ob-action');
    if (!action) return;
    if (action === 'begin') { state()?.mark('openingViewed'); void goTo('name'); return; }
    if (action === 'keepName') { keepName(); return; }
    if (action === 'customStyle') { customDraft = ''; void goTo('customStyle'); return; }
    if (action === 'backToStyle') { customDraft = String(doc.getElementById('obCustomStyle')?.value || ''); void goTo('style'); return; }
    if (action === 'keepStyle') { keepStyle(); return; }
    if (action === 'keepCustomStyle') { keepCustomStyle(); return; }
    if (action === 'activate') { activate(); return; }
  });

  /* Enter submits the name, the same as tapping Continue. A single-line field that ignores the
     return key makes the keyboard's own "done" button a dead end. */
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    const target = event.target;
    if (target?.id === 'obUserName') { event.preventDefault(); keepName(); }
  });

  root.HearthOnboardingIntro = Object.freeze({
    /* Open at the step the durable flags say the user reached. `paint` rather than `goTo`,
       because arriving is the shell's own fade — running the step transition as well would
       fade the card in twice at slightly different speeds. */
    show(phase) {
      const flow = state();
      const at = phase || flow?.phase?.() || 'opening';
      step = at === 'name' ? 'name' : at === 'style' ? 'style' : at === 'voice' ? 'voice' : 'opening';
      styleChoice = flow?.is?.('interactionStyleSelected') ? (persona()?.getStyle()?.id || null) : null;
      voiceChoice = flow?.is?.('voiceSelected') ? (persona()?.getVoiceId() || null) : null;
      previewing = null;
      doc.body.classList.add('onboarding-active');
      const host = shell();
      if (host) {
        host.classList.add('show');
        host.removeAttribute('aria-hidden');
        try { host.inert = false; } catch (e) {}
      }
      paint();
    },
    hide() {
      voices()?.stop?.();
      previewing = null;
      const host = shell();
      if (host) {
        host.classList.remove('show');
        host.setAttribute('aria-hidden', 'true');
        try { host.inert = true; } catch (e) {}
      }
    },
    /* Fade the whole shell away rather than cutting it. This is the first half of the one
       transition in Hearth that most needs to be felt, and the ambient rises underneath it. */
    async dissolve() {
      const host = shell();
      if (!host) return;
      if (surface().reducedMotion()) { root.HearthOnboardingIntro.hide(); return; }
      host.classList.add('ob-dissolving');
      await surface().pause(script().TIMING.activation);
      root.HearthOnboardingIntro.hide();
      host.classList.remove('ob-dissolving');
    },
    currentStep: () => step
  });
})(typeof window !== 'undefined' ? window : null, typeof document !== 'undefined' ? document : null);
