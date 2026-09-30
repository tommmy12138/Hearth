/* Talking to Hearth: the one conversation, opened from the center hearth over whatever screen
   the user is on.

   It reuses `.sheet` and its existing gesture, inert and aria handling, so it adds no visual
   system of its own. The center hearth opens it with a tap, and a hold opens it already
   listening (`app.js`, "The hearth opens Hearth"); Settings and Tending's "Ask Hearth" open the
   same sheet. Closing it returns the user to exactly what was underneath.

   It can be spoken to as well as written to. Where the app has its on-device recognizer, the
   hearth beside the field is held to speak, and a turn that began there is answered aloud by
   `spoken-replies.js` — after the reply is shown, and in its words — in Hearth's natural voice
   (`natural-voice.js`) and in no other. When that voice cannot be had, the reply stays on the
   screen and nothing reads it: never the phone's own voice. Speech is a way into this one
   conversation and a way of hearing what it already shows, never a second one.

   Two things here are not throwaway, and both are the reason a development surface was worth
   building at all rather than testing only in Node.

   **A held action is answered by a person, here.** The kernel parks anything that reaches
   outside Hearth. The model is never given the token. The buttons below are what supply the
   answer, which is what "spoken assent is not approval" looks like when it is a button.

   **The panel reads Hearth's records, not Hearth's sentences.** Every line in it comes from
   the runtime's action list, with the status the kernel decided. If the assistant says it
   moved something and the panel says the write failed, the panel is right — and being able
   to see that disagreement is exactly what makes a grounding failure findable. */
(function installConversationSurface(root) {
  'use strict';
  if (!root || !root.document) return;

  const doc = root.document;
  const q = id => doc.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));

  let returnFocus = null;
  let sending = false;
  let lastVoiceReport = null;   // which voice said the last reply, or why none did

  const intelligence = () => root.HearthIntelligence || null;

  /* ── Setting the address ─────────────────────────────────────────────────
     The endpoint is the deployer's to supply. A development build comes with it
     (`hearth.local.json`, docs/INSTALL-ON-IPHONE.md), so nobody talking to Hearth is asked for
     one; this is the override, in Developer, for whoever is testing a different proxy.

     It used to be asked from Settings and from the conversation itself, as "Hearth needs an
     address to think at … Hearth works fully without it" — a question the person using Hearth
     had no way to answer, and a promise that was not true: without its proxy Hearth keeps what
     is already on the device, and cannot think at all. */
  root.hearthConfigureConversation = function hearthConfigureConversation() {
    const api = intelligence();
    if (!api) return;
    const current = api.getEndpoint?.() || '';
    const fromBuild = api.describeSetup?.().thinking.addressFrom === 'build';
    /* Offered back when there is one, and otherwise empty. A field pre-filled with "https://" had
       the whole address pasted after it — iOS leaves the cursor at the end of the text — and
       saved "https://https://…". */
    const answer = root.prompt([
      'The address of Hearth’s proxy.',
      '',
      `The proxy holds the OpenAI key and passes Hearth’s requests to OpenAI; the key never lives on this device. Without it, Hearth can’t think: nothing you say or write can be answered.${fromBuild ? ' This build came with the address below.' : ''} Leave it empty to ${fromBuild ? 'keep using the build’s own' : 'clear it'}.`
    ].join('\n'), current);
    if (answer === null) return;
    const address = String(answer).trim();

    /* The address's own access code, asked straight after it. A code belongs to one address, so
       a new address starts without one; the same address keeps its code unless a new one is
       given. Cancelling here changes nothing at all. */
    let code;
    if (address) {
      const keeping = address === current && !!api.hasAccessCode?.();
      const given = root.prompt([
        'And the access code for that address.',
        '',
        `Whoever set up the address chose it, so that only your Hearth can use it. It isn’t an OpenAI key — that never goes on this device.${keeping ? ' Leave this empty to keep the one already saved.' : ''}`
      ].join('\n'), '');
      if (given === null) return;
      const typed = String(given).trim();
      code = typed || (keeping ? undefined : '');
    }

    const result = api.configure({ endpoint: address, ...(code !== undefined ? { accessCode: code } : {}) });
    if (!result?.ok) {
      if (typeof root.showToast === 'function') {
        root.showToast(result?.reason === 'invalid_access_code'
          ? 'That access code has a space or a character Hearth can’t send. Nothing was changed.'
          : 'That doesn’t look like a valid https:// address. Nothing was changed.');
      }
      return;
    }
    renderRow();
    if (q('conversationSheet')?.classList.contains('show')) render();
    renderDeveloper();
    if (typeof root.showToast === 'function') {
      root.showToast(!result.configured ? 'Address cleared.'
        : !address && result.addressFrom === 'build' ? 'Back to the address this build came with.'
        : !result.accessCode ? 'Address saved, without an access code. Your proxy will ask for one.'
          : result.available ? 'Saved. Hearth will use it from your next message.'
            : 'Address saved. Switch on “Writing to Hearth” when you’re ready.');
    }
  };

  /* ── The Settings rows ───────────────────────────────────────────────────
     The switch is present only where there is an address to think at, and it says which of the
     two off-states the user is in: nothing to offer, versus something to offer they have not
     agreed to. The address itself is Developer's, drawn only in a development build. */
  const developmentBuild = () => root.HearthBuild?.development === true;
  function renderRow() {
    const developer = q('developerRow');
    if (developer) developer.hidden = !developmentBuild();
    const row = q('conversationRow');
    const toggle = q('conversationToggle');
    const sub = q('conversationSub');
    if (!row || !toggle) return;
    const api = intelligence();
    const configured = !!api?.isConfigured?.();
    row.hidden = !configured;
    /* In Developer: the address, where it came from, and whether it has a code — the way to put
       right a mistyped address without resetting all of Hearth. */
    const setupRow = q('conversationSetupRow');
    if (setupRow) {
      setupRow.hidden = !api;
      const setup = configured && typeof api?.describeSetup === 'function' ? api.describeSetup().thinking : null;
      const title = q('conversationSetupTitle');
      const detail = q('conversationSetupSub');
      const action = q('conversationSetupValue');
      if (title) title.textContent = 'Hearth’s address';
      if (detail) {
        detail.textContent = configured
          ? `${setup?.address || 'Set'}${setup?.addressFrom === 'build' ? ' · from this build' : ''}${setup && setup.accessCode !== 'set' ? ' · no access code' : ''}`
          : 'No proxy address, so Hearth can’t think.';
      }
      if (action) action.textContent = configured ? 'Change' : 'Set up';
    }
    if (!configured) {
      const openRow = q('conversationOpenRow');
      if (openRow) openRow.hidden = true;
      return;
    }
    const on = !!api?.isAvailable?.();
    toggle.classList.toggle('on', on);
    toggle.setAttribute('aria-checked', on ? 'true' : 'false');
    // The way in appears only once there is something to reach. Nothing to offer, no row.
    const openRow = q('conversationOpenRow');
    if (openRow) openRow.hidden = !on;
    if (sub) {
      sub.textContent = on
        ? 'On. What you write or say, and what Hearth looks up to answer you, go to the service your Hearth was set up with — and so does a reply it reads back to you aloud. Nothing else is sent.'
        : 'Off. Nothing you write or say leaves this device.';
    }
  }
  root.renderConversationRow = renderRow;

  root.hearthToggleConversation = function hearthToggleConversation() {
    const api = intelligence();
    if (!api) return;
    if (api.isAvailable()) {
      api.revokeConsent();
      renderRow();
      if (typeof root.showToast === 'function') root.showToast('Hearth will not read what you write or say. Nothing leaves this device.');
      return;
    }
    /* The same shape of promise the realtime consent sheet makes, in the terms this feature
       actually needs. Deliberately explicit that a *lookup* travels too: the model is asked
       questions about the user's life and Hearth answers them by retrieving, so what leaves
       the device is wider than only what they typed. Saying less than that would be a
       promise Hearth does not keep.

       Spoken words travel as words, exactly as typed ones do — the recognizer is on the phone —
       and a reply to something said aloud goes back to the same service to be made into a
       natural voice. Both are named, because both leave the device.

       What happens to it there is said as it is. Hearth asks the service not to store the
       conversation (`store: false`), and that is all Hearth can ask: OpenAI's default is still to
       hold API requests for up to 30 days to check for misuse. v1 said "Nothing is kept there",
       which that default does not bear out. */
    const agreed = root.confirm([
      'Let Hearth read what you write or say?',
      '',
      'What you type or say goes to the service your Hearth was set up with, along with whatever Hearth looks up to answer you — a person’s details, a plan, something you told it before. When you speak to Hearth, its reply goes there too, so it can be read back to you in a natural voice.',
      '',
      'Hearth asks the service not to store your conversations, though it may hold what it receives for up to 30 days to check for misuse. Your people, plans and memories stay on this device. You can switch this off at any time.'
    ].join('\n'));
    if (!agreed) return;
    api.grantConsent();
    renderRow();
    if (typeof root.showToast === 'function') root.showToast('You can talk to Hearth now.');
  };

  /* ── Opening and closing ─────────────────────────────────────────────── */
  const isOpen = () => !!q('conversationSheet')?.classList.contains('show');

  /* `listen`: the user held the center hearth, so the microphone opens as the sheet does — the
     same hold-to-begin, tap-to-finish the hearth has always meant. A tap opens it quietly. */
  function open({ listen = false } = {}) {
    const sheet = q('conversationSheet');
    const api = intelligence();
    if (!sheet || !api) return false;
    if (isOpen()) {
      if (listen) listenIfAble();
      return true;
    }
    returnFocus = doc.activeElement;
    sheet.classList.add('show');
    sheet.removeAttribute('aria-hidden');
    sheet.inert = false;
    q('overlay')?.classList.add('show');
    render();
    /* One hearth at a time. Where this sheet has its own, the dock's steps aside while it is
       open, as it does for the first meeting: two flames on one screen that answer differently
       is one too many, and only one of them may hold the microphone. */
    doc.body?.classList.toggle('conversation-hearth', !!speechEngine());
    /* The title, not the field. Focusing the textarea raised the keyboard the instant the
       sheet appeared, over a sheet whose first job is to say what this is and what leaves
       the device — so the explanation was covered before it could be read, and the user
       was put in a hurry they had not asked for. Every other sheet in Hearth lands on its
       title and waits; this one now does too, and the keyboard arrives when someone taps
       the field, which is when they have decided to write.

       And the field and its hearth are in view. Once a conversation has some history, the sheet
       is taller than the screen, and opening it at the top left the way to answer below the fold —
       the one thing someone reaching for Hearth needs. So the sheet is scrolled just far enough
       for Send to show, and not at all when everything already fits. */
    requestAnimationFrame(() => {
      q('conversationTitle')?.focus({ preventScroll: true });
      q('conversationSend')?.scrollIntoView?.({ block: 'nearest' });
    });
    if (listen) listenIfAble();
    return true;
  }

  /* Only when the sheet's own hearth could be held: drawn, and not waiting on setup, consent or
     a turn in flight. Otherwise the sheet opens and says what it needs, and nothing listens. */
  function listenIfAble() {
    const spark = q('conversationSpark');
    if (spark && !spark.hidden && !spark.disabled) beginListening();
  }

  function close() {
    const sheet = q('conversationSheet');
    if (!sheet?.classList.contains('show')) return;
    /* Nothing goes on listening or talking once the conversation is out of sight, and words
       left in the field are no longer a spoken turn. */
    stopListening();
    replies?.stop();
    heardInDraft = false;
    doc.body?.classList.remove('conversation-hearth');
    sheet.classList.remove('show');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.inert = true;
    /* Opened from the center hearth over a sheet that was already up — a person, a memory —
       the conversation leaves that sheet as it found it, scrim and all. */
    const underneath = [...doc.querySelectorAll('.sheet.show')].some(other => other !== sheet);
    if (!underneath) q('overlay')?.classList.remove('show');
    /* A question asked about a card ends with the sheet. Opened again from anywhere else, the
       conversation should not still claim to be about that card. */
    if (typeof root.hearthSetConversationFocus === 'function') root.hearthSetConversationFocus(null);
    const target = returnFocus;
    returnFocus = null;
    if (target && doc.contains(target)) requestAnimationFrame(() => target.focus({ preventScroll: true }));
  }

  root.openHearthConversation = open;
  root.closeHearthConversation = close;

  /* The way out.

     Every sheet in Hearth is dismissed through `closeSheet` — the overlay tap, Escape, and
     the pull-down gesture all end there — and it closes a fixed list of ids that this sheet
     was never added to. So all three gestures hid the overlay and left the sheet showing,
     open over an app it had already released focus to: no way back except relaunching.
     Wrapped here, where the sheet is owned, rather than by adding another id to that list.

     The conversation is the top layer whenever it is open, so it is the one dismissed, and
     whatever it was opened over stays: the person the user was looking at is still there when
     they are done talking, with anything half-written in it intact. */
  const baseCloseSheet = root.closeSheet;
  if (typeof baseCloseSheet === 'function') {
    root.closeSheet = function closeSheetIncludingConversation() {
      if (isOpen()) { close(); return undefined; }
      return baseCloseSheet.apply(this, arguments);
    };
  }

  /* ── Rendering ───────────────────────────────────────────────────────── */
  /* Who the user is talking to: the name they gave their Hearth when they met it, or Hearth. */
  function hearthName() {
    try { return String(root.HearthPersona?.getName?.() || '').trim() || 'Hearth'; }
    catch (error) { return 'Hearth'; }
  }

  function render() {
    const api = intelligence();
    if (!api) return;
    const status = api.getStatus();
    const name = hearthName();

    const title = q('conversationTitle');
    if (title) title.textContent = name;

    /* What Hearth needs before it can answer. The user's OK is theirs to give, so it is offered
       right here: the center hearth is the way in, and the way to finish is where they reached.
       An address is not theirs to give — it comes with the build — so a Hearth without one says
       plainly that it cannot answer, and asks for nothing it cannot use. */
    const notice = q('conversationNotice');
    if (notice) {
      notice.textContent = !status.configured
        ? 'Hearth isn’t connected yet, so it can’t answer you.'
        : !status.consented
          ? 'Hearth needs your OK before it reads what you write or say.'
          : status.calendarWrites
            ? 'Hearth can answer, remember, and change your calendar with your approval.'
            : 'Hearth can answer and remember. It cannot change your calendar yet.';
    }
    const setup = q('conversationSetupAction');
    if (setup) {
      const step = status.configured && !status.consented ? 'consent' : null;
      setup.hidden = !step;
      setup.dataset.convSetup = step || '';
      setup.textContent = step === 'consent' ? 'Switch on' : '';
    }

    const about = q('conversationAbout');
    if (about) {
      const focus = typeof root.hearthConversationFocus === 'function' ? root.hearthConversationFocus() : null;
      about.hidden = !focus?.headline;
      about.textContent = focus?.headline ? `Asking about: ${focus.headline}` : '';
      const input = q('conversationInput');
      if (input) input.placeholder = focus?.headline ? 'Ask about this, or anything else' : 'Tell Hearth something, or ask';
    }

    /* Nothing said yet is nothing drawn: no empty frame, and nothing to start over from. */
    const transcript = api.getTranscript();
    const log = q('conversationLog');
    if (log) {
      log.hidden = !transcript.length;
      log.innerHTML = transcript
        .map(entry => `<p class="conv-line conv-${entry.role}"><b>${entry.role === 'user' ? 'You' : esc(name)}</b> ${esc(entry.text)}</p>${entry.role === 'assistant' ? receiptMarkup(api, entry) : ''}`).join('');
      log.scrollTop = log.scrollHeight;
    }
    const reset = q('conversationReset');
    if (reset) reset.hidden = !transcript.length;

    /* Held actions. One card each, with the sentence the user is answering — read from the
       runtime's record, because the assistant's description of what it wants is not what it
       will actually do. */
    const pending = q('conversationPending');
    if (pending) {
      const waiting = api.getPendingActions();
      pending.innerHTML = waiting.map(action => `
        <div class="conv-approve" data-action-id="${esc(action.actionId)}">
          <p>${esc(action.summary || action.tool)}</p>
          <button type="button" class="btn primary" data-conv-approve="${esc(action.actionId)}">Yes, do it</button>
          <button type="button" class="btn" data-conv-reject="${esc(action.actionId)}">Not now</button>
        </div>`).join('');
    }

    renderDeveloper();

    const send = q('conversationSend');
    if (send) {
      send.disabled = sending || !status.available;
      send.textContent = sending ? 'Thinking…' : 'Send';
    }

    const spark = q('conversationSpark');
    if (spark) {
      spark.hidden = !speechEngine();
      spark.disabled = sending || !status.available;
    }
    // The hearth's line, kept with it: drawn, and holding its room, only where the hearth is.
    const hint = q('conversationSpeechHint');
    if (hint) {
      hint.hidden = !speechEngine();
      if (!hint.hidden && !hint.textContent) speechHint('');
    }
  }

  /* What that turn kept, beneath the reply that described it — read from the turn's receipts,
     never from the reply. Questions are left to the reply, which asks them; a reply Hearth already
     composed from the receipts is not repeated beneath itself. */
  const RECEIPT_TONES = Object.freeze(['kept', 'waiting', 'not_saved']);
  function receiptMarkup(api, entry) {
    if (!entry.turnId || entry.fromReceipts || typeof api.getTurnOutcome !== 'function') return '';
    const outcome = api.getTurnOutcome(entry.turnId);
    const lines = (outcome?.lines || []).filter(line => RECEIPT_TONES.includes(line.tone));
    if (!lines.length) return '';
    /* The heading says what is under it: "Kept" only when everything was, so a line that did not
       save is never filed under it. Each line still begins with its own status. */
    const tones = new Set(lines.map(line => line.tone));
    const label = tones.size > 1 ? 'What happened' : tones.has('kept') ? 'Kept' : tones.has('waiting') ? 'Waiting' : 'Not saved';
    return `<div class="conv-receipt" role="group" aria-label="${tones.size > 1 ? 'What happened with this' : `${label} from this`}"><span class="conv-receipt-label">${label}</span><ul>${lines
      .map(line => `<li class="conv-receipt-${esc(line.tone)}">${esc(line.text)}</li>`).join('')}</ul></div>`;
  }

  /* A turn that did not complete, said as which of three different things happened. Hearth
     cannot think here at all; the service it thinks with did not answer; or it answered and a
     change did not go through — and in the last two, whether anything was saved first. */
  /* `restored`: the turn saved nothing and its words were put back in the field, which the user
     is told — otherwise someone listening, or using VoiceOver, would not know they can send them
     again with one tap. */
  function failureNotice(result, { spoken = false, restored = false } = {}) {
    const said = failureReason(result, { spoken });
    return restored ? `${said} Your words are still in the box, so you can send them again.` : said;
  }
  function failureReason(result, { spoken = false } = {}) {
    const status = String(result?.status || '');
    if (status === 'consent_required') return 'Switch on “Writing to Hearth” in Settings first. Nothing you wrote was sent or saved.';
    if (status === 'unavailable' || status === 'not_configured') {
      /* The detail of what is not set up is for the screen. Aloud, only what it means. */
      if (spoken) return 'Hearth can’t think here. Nothing was sent or saved.';
      return result.message || 'Hearth can’t think here. Nothing you wrote was sent or saved.';
    }
    const saved = result?.saved === true;
    if (status === 'round_trip_budget_exhausted' || status === 'tool_budget_exhausted' || status === 'turn_timeout') {
      return saved
        ? 'Hearth ran out of time before it could finish answering. What it kept is in the conversation.'
        : 'Hearth ran out of time before it could answer. Nothing was saved.';
    }
    if (status.startsWith('model_')) {
      const reason = status === 'model_rate_limited' ? 'The service Hearth thinks with is busy right now.'
        : status === 'model_timeout' ? 'The service Hearth thinks with took too long to answer.'
          : status === 'model_unauthorized' ? 'Hearth isn’t set up to reach the service it thinks with.'
            : status === 'model_rejected_request' ? 'The service Hearth thinks with couldn’t take this one. That’s usually how it’s set up, not anything you said.'
              : status === 'model_incomplete' ? 'Hearth couldn’t put an answer together this time.'
                : 'Hearth couldn’t reach the service it thinks with.';
      return `${reason} ${saved ? 'What it kept before that is in the conversation.' : 'Nothing was saved.'}`;
    }
    return saved ? 'Hearth couldn’t finish answering. What it kept is in the conversation.' : 'Hearth couldn’t answer just now. Nothing was saved.';
  }

  /* Everything in the life-context store, newest first, with the fields the person page
     deliberately does not show.

     The consumer surface is a calm summary and should stay one. Evaluating a model is a
     different job: it needs the exact text kept, which person it was filed under, which of
     the five kinds it chose, whether it hedged, what date it attached, whether the claim is
     still current or has been superseded, and where it says it came from. Reading `all()`
     rather than `current()` on purpose — a superseded note is evidence that a correction
     worked, and it disappears from every other view.

     No writes, no actions. This is a window, and it is the only place in Hearth where a
     store is shown in its own vocabulary rather than the user's. */
  function renderKept() {
    const host = q('conversationMemory');
    if (!host) return;
    const store = root.HearthLifeContext;
    if (!store?.all) { host.innerHTML = '<p class="conv-act">No life-context store in this build.</p>'; return; }
    let notes = [];
    try { notes = store.all().slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)); }
    catch (error) { host.innerHTML = '<p class="conv-act">The store could not be read.</p>'; return; }
    if (!notes.length) { host.innerHTML = '<p class="conv-act">Nothing kept yet.</p>'; return; }

    const nameFor = id => {
      const person = (root.PEOPLE || []).find(p => String(p.id) === String(id));
      return person ? person.name : `#${id}`;
    };
    const current = new Set((store.current?.() || []).map(note => note.id));
    host.innerHTML = notes.map(note => {
      const who = (note.personIds || []).map(nameFor).join(', ') || 'nobody';
      const live = current.has(note.id);
      const bits = [
        `<code>${esc(note.kind)}</code>`,
        esc(who),
        note.confidence === 'uncertain' ? 'uncertain' : 'stated',
        note.occurredOn ? `on ${esc(note.occurredOn)}` : null,
        note.validUntil ? `until ${esc(note.validUntil)}` : null,
        note.provenance?.source ? `via ${esc(note.provenance.source)}` : null,
        live ? null : (note.status === 'superseded' ? 'SUPERSEDED' : 'not current')
      ].filter(Boolean);
      return `<p class="conv-act conv-act-${live ? 'ok' : 'stale'}">${esc(note.text)}<br><span class="conv-kept-meta">${bits.join(' · ')}</span></p>`;
    }).join('');
  }
  root.renderHearthKept = renderKept;
  root.renderHearthConversation = render;

  /* ── How Hearth is set up ────────────────────────────────────────────────
     For whoever is testing Hearth on a device: which interpreter it thinks with and at which
     host, whether an access code is set (never what it is), how the last turn ended and why,
     whether the natural voice is set up, and which voice said the last reply — or why none did.
     A development panel like the two above it, in Developer, in the vocabulary of the people
     fixing Hearth rather than the person using it. "The proxy" is the address Hearth was set up
     with, as docs/INSTALL-ON-IPHONE.md calls it. */
  const VOICE_REASONS = Object.freeze({
    natural_voice_not_set_up: 'the natural voice isn’t set up',
    speech_unavailable: 'the speech service couldn’t be reached',
    speech_timeout: 'the voice took too long to arrive',
    speech_unauthorized: 'the proxy refused the access code, or OpenAI refused the key',
    speech_rate_limited: 'the speech service was busy',
    speech_rejected: 'the speech service turned the request down',
    speech_malformed: 'the audio that came back could not be used',
    speech_not_configured: 'the natural voice isn’t set up',
    speech_error: 'the speech service answered unexpectedly',
    service_just_unreachable: 'Hearth’s service had just failed to answer, so it wasn’t asked to speak',
    'screen-reader': 'VoiceOver is reading the conversation',
    listening: 'the microphone was open',
    'not-foreground': 'Hearth wasn’t on screen',
    cancelled: 'it was stopped before it began — a touch on the hearth, a newer turn, or the sheet closing'
  });
  const TURN_HINTS = Object.freeze({
    401: 'the proxy refused the access code, or OpenAI refused the key',
    403: 'the proxy refused this request',
    404: 'nothing answers at that address',
    400: 'the request was turned down — a model the proxy doesn’t allow?',
    429: 'OpenAI is rate-limiting this key',
    502: 'the proxy couldn’t reach OpenAI',
    503: 'the proxy isn’t set up — open its address in Safari to see why'
  });
  /* The refusal's own code, when it gave one, says which of the 401's two meanings it was. */
  const turnHint = last => (last.reason === 'access_code_refused' ? 'the proxy refused the access code'
    : last.reason === 'invalid_api_key' ? 'OpenAI refused the key the proxy holds'
      : TURN_HINTS[last.httpStatus] || '');
  function voiceLine(report) {
    if (!report) return 'Last reply said aloud: none yet';
    if (report.voice === 'natural') return `Last reply said aloud: natural voice (${report.voiceName || 'default'})`;
    const why = String(report.reason || '');
    const because = VOICE_REASONS[why] || (why.startsWith('natural_playback_') ? 'the natural voice couldn’t be played' : why || 'unknown');
    const detail = report.detail ? ` (${report.detail})` : '';
    return `Last reply said aloud: nothing — ${because}${detail}`;
  }
  function renderSetup() {
    const host = q('conversationSetup');
    const api = intelligence();
    if (!host || typeof api?.describeSetup !== 'function') return;
    const { thinking, voice } = api.describeSetup();
    const last = thinking.lastTurn;
    const lines = [
      thinking.address
        ? `Thinking: ${thinking.model || 'no model'} at ${thinking.address}${thinking.addressFrom === 'build' ? ' (from this build)' : ''} · access code ${thinking.accessCode}${thinking.consented ? '' : ' · not switched on'}`
        : 'Thinking: no address set',
      !last ? 'Last turn: none yet'
        : last.ok ? 'Last turn: answered'
          : `Last turn: ${last.status}${last.httpStatus ? ` (HTTP ${last.httpStatus}${turnHint(last) ? ` — ${turnHint(last)}` : ''})` : ''}${last.reason ? ` · ${last.reason}` : ''}${last.saved ? ' · kept some' : ' · nothing saved'}`,
      voice.natural === 'ready'
        ? `Voice: natural — ${voice.model}, ${voice.voice}`
        : `Voice: none — the natural voice is ${voice.natural}, and nothing stands in for it`,
      voiceLine(lastVoiceReport)
    ];
    host.innerHTML = lines.map(line => `<p class="conv-act">${esc(line)}</p>`).join('');
  }

  /* What Hearth actually did: the runtime's action list, with the status the kernel decided. */
  function renderTrace() {
    const host = q('conversationTrace');
    const api = intelligence();
    if (!host || !api) return;
    const rows = api.getStatus().actions || [];
    host.innerHTML = rows.length
      ? rows.map(action => `<p class="conv-act conv-act-${esc(action.status)}"><code>${esc(action.tool)}</code> → <b>${esc(action.status)}</b>${action.error ? ` · ${esc(action.error)}` : ''}${Number.isFinite(action.durationMs) ? ` · ${action.durationMs}ms` : ''}</p>`).join('')
      : '<p class="conv-act">Nothing yet.</p>';
  }

  /* ── Developer ───────────────────────────────────────────────────────────
     The three panels above, and the address, in a sheet of their own. Kept current after every
     turn whether or not it is open, so it says what just happened the moment it is. Opened from
     Settings, and only in a development build; it closes through `closeSheet` like About. */
  function renderDeveloper() {
    renderTrace();
    renderKept();
    renderSetup();
  }

  function openDeveloper() {
    const sheet = q('developerSheet');
    if (!sheet || !developmentBuild()) return false;
    renderRow();
    renderDeveloper();
    q('overlay')?.classList.add('show');
    sheet.classList.add('show');
    root.syncHiddenStates?.();
    requestAnimationFrame(() => q('developerTitle')?.focus({ preventScroll: true }));
    return true;
  }
  root.hearthOpenDeveloper = openDeveloper;

  /* ── Speaking to Hearth, and hearing it answer ───────────────────────────
     The recognizer is the app's own, on this device: the native plugin through its facade in
     native-speech.js. Nowhere else — a browser's recognizer may send the user's voice away to
     be transcribed, and what the sheet promises before iOS asks is that it never leaves the
     iPhone. With no plugin there is no hearth to hold, and the sheet is the written one it was.

     The gesture is the one Hearth already teaches in the dock and the first meeting: hold to
     begin, tap to finish; a keyboard or assistive technology activates it instead. What is
     heard goes into the field as it arrives, after anything already typed there, so the user
     can see they are being heard — and a turn with any of it in is a spoken turn. */
  const SPEECH_OWNER = 'hearth-conversation';
  const HOLD_MS = 350;
  const VOICE_COPY = Object.freeze({
    /* One name whatever it is doing: VoiceOver hears "selected" from `aria-pressed`, and a label
       that changed as the microphone opened would be read aloud into it. */
    label: 'Speak to Hearth',
    idle: 'Hold the hearth to speak, or type.',
    listening: 'Listening — tap to finish',
    askToListen: [
      'Let Hearth hear you?',
      '',
      'Hearth listens from when you hold the hearth until you tap it. What you say becomes words on this iPhone, and your voice never leaves it.',
      '',
      'The words then go to the service your Hearth was set up with, just as if you’d typed them. iOS will ask about the microphone and speech recognition next.'
    ].join('\n'),
    canHear: 'You’re all set. Hold the hearth to speak.',
    notAllowed: 'Hearth can’t hear you — the microphone or speech recognition is off for Hearth in Settings. You can still type.',
    cannotListen: 'Hearth can’t listen on this device. You can still type.',
    stopped: 'Hearth stopped listening. What it heard is still here — send it when you’re ready.',
    nothingHeard: 'Hearth didn’t hear anything. Hold the hearth to try again.',
    /* What the reply's voice is doing. For the eye only: VoiceOver users hear the reply from the
       log, and are never sent a voice of their own. */
    speaking: 'Speaking — touch the hearth to stop.',
    voiceMissed: 'Hearth’s voice didn’t come through this time. The reply is above.',
    /* Said, never shown: the card is already on the screen. Someone listening who hears that
       something waits for their OK would otherwise say "OK", and spoken assent is not approval. */
    approveOnScreen: 'When you’re ready, tap “Yes, do it” on the screen.'
  });

  const speechPlugin = () => root.Capacitor?.Plugins?.HearthSpeech || null;
  let recognizer;   // undefined until first asked for; null where this device has none
  function speechEngine() {
    if (recognizer !== undefined) return recognizer;
    const factory = root.HearthNativeSpeechFactory;
    recognizer = speechPlugin() && typeof factory?.createNativeSpeechFacade === 'function'
      ? factory.createNativeSpeechFacade(speechPlugin()) : null;
    return recognizer;
  }
  /* The voice a reply is said in: Hearth's natural voice, played by the app's own player, and
     nothing else — see natural-voice.js. Where there is no player (a browser) or no natural voice
     to be had, `replies` is quiet and the conversation is the written one it always was. */
  const player = speechPlugin() && typeof root.HearthNativeSpeechFactory?.createNativeSpeechOutput === 'function'
    ? root.HearthNativeSpeechFactory.createNativeSpeechOutput(speechPlugin()) : null;
  const replyVoice = player && typeof root.HearthNaturalVoice?.createNaturalVoiceOutput === 'function'
    ? root.HearthNaturalVoice.createNaturalVoiceOutput({
      speech: () => intelligence()?.speech || null,
      native: player,
      onReport(report) {
        lastVoiceReport = report;
        showVoice(report);
        if (isOpen()) renderSetup();
      }
    })
    : null;
  const replies = root.HearthSpokenReplies?.createSpokenReplies?.({ synthesizer: replyVoice }) || null;
  root.hearthLastVoiceReport = () => lastVoiceReport;

  /* The reply's voice, in one quiet line under the field: speaking while it plays, and a plain
     note when it could not be had — so a reply that goes unheard is never a mystery, and the
     conversation carries on in text either way. A reply that was simply not the moment to say
     (the microphone open, VoiceOver reading, a newer turn) is not a failure and says nothing. */
  const VOICE_QUIET = Object.freeze(['cancelled', 'listening', 'screen-reader', 'not-foreground', 'empty', 'natural_voice_not_set_up', 'service_just_unreachable']);
  let voicePlaying = null;   // the id of the line playing now
  function showVoice(report) {
    if (listening || settlingSpeech) return;
    if (report.voice === 'natural') {
      voicePlaying = report.id;
      speechHint(VOICE_COPY.speaking, { quiet: true });
      return;
    }
    if (!VOICE_QUIET.includes(String(report.reason || ''))) speechHint(VOICE_COPY.voiceMissed, { quiet: true });
  }
  replyVoice?.onEvent(event => {
    if (!voicePlaying || String(event?.id ?? '') !== voicePlaying) return;
    if (event.state !== 'finished' && event.state !== 'cancelled') return;
    voicePlaying = null;
    if (!listening && !settlingSpeech) speechHint('');
  });

  let listening = false;
  let settlingSpeech = false;   // the user tapped to finish; the last words are still arriving
  let heardInDraft = false;     // some of what is in the field came from the microphone
  let draftBefore = '';         // what was typed before the microphone opened
  let holdTimer = null;
  let holdStarted = false;

  /* The line under the field, for the eye; empty means ready. What the hearth is doing — ready,
     listening — is kept from VoiceOver, which has the button's own state and would otherwise say
     "listening" through the speaker just as the microphone opened. What someone has to act on is
     also written to the status line beside it, which is announced. */
  function speechHint(text = '', { quiet = !text } = {}) {
    const hint = q('conversationSpeechHint');
    if (hint) hint.textContent = text || VOICE_COPY.idle;
    const status = q('conversationSpeechStatus');
    if (status) status.textContent = quiet ? '' : text;
  }

  function setListening(on) {
    listening = on;
    const spark = q('conversationSpark');
    if (spark) {
      spark.classList.toggle('listening', on);
      spark.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // Words arriving are written into the field; a finger typing there at the same time would lose.
    const input = q('conversationInput');
    if (input) input.readOnly = on;
    speechHint(on ? VOICE_COPY.listening : '', { quiet: true });
  }

  function showHeard(text) {
    const input = q('conversationInput');
    if (!input) return;
    const words = String(text || '').trim();
    if (words) heardInDraft = true;
    input.value = [draftBefore, words].filter(Boolean).join(' ');
  }

  /* Before iOS asks, Hearth says what listening means — the same shape as the question that
     turns the conversation on. Asked when the user first reaches to speak, never before. */
  async function askToListen() {
    const engine = speechEngine();
    if (typeof engine?.requestPermissions !== 'function') return;
    if (!root.confirm(VOICE_COPY.askToListen)) return;
    let answer = null;
    try { answer = await engine.requestPermissions(); } catch (error) { answer = null; }
    speechHint(answer?.status === 'authorized' ? VOICE_COPY.canHear : VOICE_COPY.notAllowed);
  }

  /* What the recognizer reports. Words while listening; then one reason it stopped by itself. */
  function heard(text, reason) {
    if (!listening) return;   // the user already finished; what the tap settled is the answer
    if (!reason) { showHeard(text); return; }
    setListening(false);
    if (reason === 'permission-notDetermined') { void askToListen(); return; }
    if (String(reason).startsWith('permission-')) { speechHint(VOICE_COPY.notAllowed); return; }
    if (reason === 'audio-capture') { speechHint(VOICE_COPY.cannotListen); return; }
    /* Stopped without the user's tap — a call, the app going away, the recognizer giving up, the
       two-minute limit. Only the user decides a sentence is finished: what was heard stays in the
       field, and nothing is sent. */
    showHeard(text);
    speechHint(heardInDraft ? VOICE_COPY.stopped : VOICE_COPY.nothingHeard);
  }

  function beginListening() {
    const engine = speechEngine();
    const input = q('conversationInput');
    if (!engine || !input || listening || settlingSpeech || sending) return;
    draftBefore = String(input.value || '').trim();
    const started = engine.start(SPEECH_OWNER, heard);
    if (started === false) { speechHint(VOICE_COPY.cannotListen); return; }
    setListening(true);
  }

  /* `then` is what the finish is for: the hearth sends only what it heard; Send sends the field. */
  async function finishListening(then = 'if-heard') {
    const engine = speechEngine();
    if (!engine || !listening) return;
    setListening(false);
    settlingSpeech = true;
    let text = '';
    try { text = await engine.stop(SPEECH_OWNER); } catch (error) { text = ''; }
    finally { settlingSpeech = false; }
    showHeard(text);
    await afterListening(then);
  }

  async function afterListening(then) {
    /* Closed while the last words were settling: they stay in the field, and nothing is sent. */
    if (!q('conversationSheet')?.classList.contains('show')) return;
    if (then === 'send' || heardInDraft) { await root.hearthConversationSend(); return; }
    speechHint(VOICE_COPY.nothingHeard);
  }

  function stopListening() {
    if (listening) {
      try { speechEngine()?.cancel?.(SPEECH_OWNER); } catch (error) { /* already stopped */ }
      setListening(false);
    }
    if (holdTimer) root.clearTimeout(holdTimer);
    holdTimer = null;
    holdStarted = false;
  }

  function wireSpark() {
    const spark = q('conversationSpark');
    if (!spark || spark.dataset.wired === 'true') return;
    spark.dataset.wired = 'true';
    /* The hearth's own artwork, cloned from the dock as the first meeting's is, so there is one
       drawing of the flame in Hearth. The copy's gradient is renamed and pointed at: a
       `url(#…)` finds the first element with that id in the page, the dock's, and stops painting
       whenever the dock is hidden — which it is while this hearth is on screen. */
    const source = q('navSpark')?.querySelector('svg');
    if (source && !spark.querySelector('svg')) {
      const copy = source.cloneNode(true);
      const ids = [...(copy.querySelectorAll?.('[id]') || [])].map(node => node.id);
      for (const node of copy.querySelectorAll?.('*') || []) {
        if (node.id) node.id = `${node.id}-conversation`;
        for (const name of ['fill', 'stroke']) {
          const value = node.getAttribute(name);
          if (value && value.startsWith('url(#')) node.setAttribute(name, ids.reduce((next, id) => next.replace(`url(#${id})`, `url(#${id}-conversation)`), value));
        }
      }
      spark.appendChild(copy);
    }
    spark.setAttribute('aria-label', VOICE_COPY.label);

    const clearHold = () => { if (holdTimer) root.clearTimeout(holdTimer); holdTimer = null; spark.classList.remove('holding'); };
    /* The dock's own guards against iOS, for the same hold: a long press can start WebKit
       selecting whatever is underneath, and a live selection turns the next tap into a
       dismissal. */
    const dropStraySelection = () => {
      try { const selection = root.getSelection?.(); if (selection && !selection.isCollapsed) selection.removeAllRanges(); }
      catch (error) { /* nothing selected */ }
    };
    const buzz = () => { try { doc.dispatchEvent(new root.CustomEvent('hearth:native-feedback', { detail: { kind: 'light' } })); } catch (error) { /* no haptics here */ } };
    let pointerRun = 0;   // when the last pointer gesture resolved; the click after it is not a second one
    spark.addEventListener('pointerdown', event => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (spark.disabled) return;
      /* Reaching to speak ends whatever Hearth is saying — at once, not when the hold has
         decided it is a hold. */
      replies?.stop();
      // Every press begins a new gesture: a release that never arrived must not decide this one.
      holdStarted = false;
      if (listening) return;
      spark.classList.add('holding');
      holdTimer = root.setTimeout(() => { holdTimer = null; holdStarted = true; buzz(); beginListening(); }, HOLD_MS);
    });
    spark.addEventListener('pointerup', () => {
      const crossed = holdStarted;
      clearHold();
      holdStarted = false;
      pointerRun = Date.now();
      dropStraySelection();
      if (crossed) return;   // listening began under the finger, and goes on until a tap
      if (listening) void finishListening('if-heard');
    });
    spark.addEventListener('pointercancel', () => { clearHold(); holdStarted = false; pointerRun = Date.now(); dropStraySelection(); });
    spark.addEventListener('pointerleave', () => { if (holdTimer) { clearHold(); holdStarted = false; } });
    spark.addEventListener('contextmenu', event => event.preventDefault());
    // Keeps WebKit's own long-press gestures — the magnifier — out of the hold. Pointer events still arrive.
    spark.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
    /* A keyboard or VoiceOver activates a button; it cannot hold one, and sends no touches. For
       them the hearth toggles, as the dock's does. A click that only follows a pointer gesture
       already handled above is not a second one. */
    spark.addEventListener('click', event => {
      event.preventDefault();
      if (Date.now() - pointerRun < 700 || spark.disabled) return;
      replies?.stop();
      if (listening) void finishListening('if-heard'); else beginListening();
    });
  }

  /* What was just shown for this turn, as one thing to say, in two parts: `model`, the words a
     model wrote, which the speech layer checks; and `hearth`, what Hearth composed itself, which
     it says whole. The reply; and beneath a reply the model wrote, whatever the turn did not do —
     a line that did not save or is waiting for the user — because a listener cannot see the list
     under it. What was kept is not read out: the reply has said it in its own words, and an
     inventory read aloud is what a reply should never be. A turn that failed says what it kept,
     then the notice the sheet shows. */
  function spokenReply(api, result, { restored = false } = {}) {
    const entry = result?.turnId
      ? (api.getTranscript() || []).filter(line => line.role === 'assistant' && line.turnId === result.turnId).pop() || null
      : null;
    if (!result?.ok) return { hearth: [entry?.text || '', failureNotice(result, { spoken: true, restored })].filter(Boolean) };
    if (!entry) return { hearth: [] };
    const lines = (typeof api.getTurnOutcome === 'function' ? api.getTurnOutcome(entry.turnId)?.lines : null) || [];
    const waiting = lines.some(line => line.tone === 'waiting');
    const approve = waiting ? [VOICE_COPY.approveOnScreen] : [];
    if (entry.fromReceipts) return { hearth: [entry.text, ...approve] };
    const unfinished = lines.filter(line => line.tone === 'not_saved' || line.tone === 'waiting').map(line => line.text);
    return { model: entry.text, hearth: [...unfinished, ...approve] };
  }

  root.hearthConversationSend = async function hearthConversationSend() {
    const api = intelligence();
    const input = q('conversationInput');
    if (!api || !input || sending || settlingSpeech) return;
    /* Send while listening: the words still arriving belong to this turn. */
    if (listening) { await finishListening('send'); return; }
    const text = String(input.value || '').trim();
    if (!text) return;
    const spokenTurn = heardInDraft;
    const ticket = replies ? replies.expect({ origin: spokenTurn ? 'voice' : 'typed' }) : null;
    heardInDraft = false;
    draftBefore = '';
    speechHint('');
    sending = true;
    render();
    input.value = '';
    let result;
    try { result = await api.send(text); }
    catch (error) { result = { ok: false, status: 'unexpected', message: String(error?.message || 'Something failed') }; }
    sending = false;
    /* A turn that saved nothing gives the user's words back, so trying again is one tap on Send
       rather than saying it all again — and a sentence that was spoken is still answered aloud
       when it is sent again. Only into an empty field: anything typed since is theirs, and it
       wins. A turn that kept something does not, because sending it again could keep it twice. */
    const restored = !result.ok && !result.saved && !String(input.value || '').trim();
    if (restored) {
      input.value = text;
      if (spokenTurn) heardInDraft = true;
    }
    render();
    /* A failed turn is said out loud with its real reason. "Something went wrong" would hide
       the difference between the endpoint being unreachable and the user not having agreed
       yet, and those need different actions from them — and would hide whether anything was
       saved before it stopped, which is the first thing they need to know. */
    if (!result.ok) {
      const notice = q('conversationNotice');
      const said = failureNotice(result, { restored });
      if (notice) notice.textContent = said;
      if (typeof root.showToast === 'function') root.showToast(said);
    }
    /* Only now, with the turn finished and on screen, is anything said — and only that. */
    if (ticket) void replies.deliver(ticket, spokenReply(api, result, { restored }));
  };

  root.hearthConversationReset = function hearthConversationReset() {
    stopListening();
    replies?.stop();
    heardInDraft = false;
    intelligence()?.end();
    const notice = q('conversationNotice');
    if (notice) notice.textContent = '';
    render();
    q('conversationInput')?.focus({ preventScroll: true });
  };

  // Out of sight is out of earshot: an app sent to the background stops mid-word.
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') replies?.stop(); });

  // Approving or rejecting a held action. Delegated, so no inline handlers in new code.
  doc.addEventListener('click', async event => {
    if (event.target.closest?.('[data-open-developer]')) {
      event.preventDefault();
      openDeveloper();
      return;
    }
    const step = event.target.closest?.('[data-conv-setup]')?.getAttribute('data-conv-setup');
    if (step) {
      event.preventDefault();
      if (step === 'consent') root.hearthToggleConversation();
      if (isOpen()) {
        render();
        // The step is done and its button has gone; focus goes back to the sheet, not nowhere.
        if (q('conversationSetupAction')?.hidden) q('conversationTitle')?.focus({ preventScroll: true });
      }
      return;
    }
    const approve = event.target.closest?.('[data-conv-approve]');
    const reject = event.target.closest?.('[data-conv-reject]');
    if (!approve && !reject) return;
    const api = intelligence();
    if (!api) return;
    event.preventDefault();
    const actionId = (approve || reject).getAttribute(approve ? 'data-conv-approve' : 'data-conv-reject');
    const outcome = approve ? await api.approve(actionId) : await api.reject(actionId);
    render();
    if (typeof root.showToast === 'function') {
      root.showToast(outcome?.status === 'confirmed' ? 'Done.'
        : outcome?.status === 'rejected' ? 'Left alone.'
        : `That did not go through (${outcome?.status || 'unknown'}).`);
    }
  });

  q('conversationInput')?.addEventListener('keydown', event => {
    // Enter sends; Shift+Enter is a new line, as everywhere else that takes a sentence.
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); root.hearthConversationSend(); }
  });

  const ready = () => { renderRow(); wireSpark(); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready);
  else ready();
})(typeof window !== 'undefined' ? window : null);
