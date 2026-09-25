/* The smallest surface that can exercise Hearth's intelligence honestly.

   Not the product. The production interaction is meant to be voice, and this exists so the
   conversational loop can be driven and inspected before speech adds another variable. It
   reuses `.sheet` and its existing gesture, inert and aria handling, so it adds no visual
   system of its own and can be deleted without leaving a hole.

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

  const intelligence = () => root.HearthIntelligence || null;

  /* ── Setting the address ─────────────────────────────────────────────────
     The door that was missing. The endpoint is the deployer's to supply, and until now it
     could only be supplied from code — so on every real build the switch below stayed
     hidden and a person looking at You found nothing at all where writing to Hearth should
     have been. A row that is absent and a row that is broken look identical from outside.

     Deliberately the same shape as the "Hearth intelligence" row it sits beside rather
     than a new setup surface: this is a one-time configuration step, not a place anyone
     returns to. */
  root.hearthConfigureConversation = function hearthConfigureConversation() {
    const api = intelligence();
    if (!api) return;
    const answer = root.prompt([
      'Hearth needs an address to think at.',
      '',
      'This is a web address set up by whoever configured Hearth for you. It holds the key and passes messages along; the key never lives on this device. If you do not have one, you can leave this alone — Hearth works fully without it.'
    ].join('\n'), api.getEndpoint?.() || 'https://');
    if (answer === null) return;
    const result = api.configure({ endpoint: String(answer).trim() });
    if (!result?.ok) {
      if (typeof root.showToast === 'function') root.showToast('That doesn’t look like a valid https:// address.');
      return;
    }
    renderRow();
    if (typeof root.showToast === 'function') {
      root.showToast(result.configured ? 'Address saved. Switch on “Writing to Hearth” when you’re ready.' : 'Address cleared.');
    }
  };

  /* ── The You row ─────────────────────────────────────────────────────────
     Present only where an endpoint was configured, and it says which of the two off-states
     the user is in: nothing to offer, versus something to offer they have not agreed to. */
  function renderRow() {
    const row = q('conversationRow');
    const toggle = q('conversationToggle');
    const sub = q('conversationSub');
    if (!row || !toggle) return;
    const api = intelligence();
    const configured = !!api?.isConfigured?.();
    row.hidden = !configured;
    /* Exactly one of these two is offered at a time: the way to set the address, or the
       switch that address makes possible. Never a switch with nothing behind it. */
    const setupRow = q('conversationSetupRow');
    if (setupRow) setupRow.hidden = configured;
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
        ? 'On. What you write, and what Hearth looks up to answer you, go to the service your Hearth was set up with. Nothing else is sent, and nothing is kept there.'
        : 'Off. Nothing you write leaves this device.';
    }
  }
  root.renderConversationRow = renderRow;

  root.hearthToggleConversation = function hearthToggleConversation() {
    const api = intelligence();
    if (!api) return;
    if (api.isAvailable()) {
      api.revokeConsent();
      renderRow();
      if (typeof root.showToast === 'function') root.showToast('Hearth will not read what you write. Nothing leaves this device.');
      return;
    }
    /* The same shape of promise the realtime consent sheet makes, in the terms this feature
       actually needs. Deliberately explicit that a *lookup* travels too: the model is asked
       questions about the user's life and Hearth answers them by retrieving, so what leaves
       the device is wider than only what they typed. Saying less than that would be a
       promise Hearth does not keep. */
    const agreed = root.confirm([
      'Let Hearth read what you write?',
      '',
      'What you type goes to the service your Hearth was set up with, along with whatever Hearth looks up to answer you — a person’s details, a plan, something you told it before.',
      '',
      'Nothing is kept there. Your people, plans and memories stay on this device. You can switch this off at any time.'
    ].join('\n'));
    if (!agreed) return;
    api.grantConsent();
    renderRow();
    if (typeof root.showToast === 'function') root.showToast('You can write to Hearth now.');
  };

  /* ── Opening and closing ─────────────────────────────────────────────── */
  function open() {
    const sheet = q('conversationSheet');
    const api = intelligence();
    if (!sheet || !api) return;
    returnFocus = doc.activeElement;
    sheet.classList.add('show');
    sheet.removeAttribute('aria-hidden');
    sheet.inert = false;
    q('overlay')?.classList.add('show');
    render();
    /* The title, not the field. Focusing the textarea raised the keyboard the instant the
       sheet appeared, over a sheet whose first job is to say what this is and what leaves
       the device — so the explanation was covered before it could be read, and the user
       was put in a hurry they had not asked for. Every other sheet in Hearth lands on its
       title and waits; this one now does too, and the keyboard arrives when someone taps
       the field, which is when they have decided to write. */
    requestAnimationFrame(() => q('conversationTitle')?.focus({ preventScroll: true }));
  }

  function close() {
    const sheet = q('conversationSheet');
    if (!sheet?.classList.contains('show')) return;
    sheet.classList.remove('show');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.inert = true;
    q('overlay')?.classList.remove('show');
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
     Wrapped here, where the sheet is owned, rather than by adding another id to that list. */
  const baseCloseSheet = root.closeSheet;
  if (typeof baseCloseSheet === 'function') {
    root.closeSheet = function closeSheetIncludingConversation() {
      if (q('conversationSheet')?.classList.contains('show')) close();
      return baseCloseSheet.apply(this, arguments);
    };
  }

  /* ── Rendering ───────────────────────────────────────────────────────── */
  function render() {
    const api = intelligence();
    if (!api) return;
    const status = api.getStatus();

    const notice = q('conversationNotice');
    if (notice) {
      notice.textContent = !status.configured
        ? 'Hearth has no address to think at yet. You can set one in Settings.'
        : !status.consented
          ? 'Switch on “Writing to Hearth” in Settings first.'
          : status.calendarWrites
            ? 'Hearth can answer, remember, and change your calendar with your approval.'
            : 'Hearth can answer and remember. It cannot change your calendar yet.';
    }

    const about = q('conversationAbout');
    if (about) {
      const focus = typeof root.hearthConversationFocus === 'function' ? root.hearthConversationFocus() : null;
      about.hidden = !focus?.headline;
      about.textContent = focus?.headline ? `Asking about: ${focus.headline}` : '';
      const input = q('conversationInput');
      if (input) input.placeholder = focus?.headline ? 'Ask about this, or anything else' : 'Tell Hearth something, or ask';
    }

    const log = q('conversationLog');
    if (log) {
      const transcript = api.getTranscript();
      log.innerHTML = transcript.length
        ? transcript.map(entry => `<p class="conv-line conv-${entry.role}"><b>${entry.role === 'user' ? 'You' : 'Hearth'}</b> ${esc(entry.text)}</p>${entry.role === 'assistant' ? receiptMarkup(api, entry) : ''}`).join('')
        : '<p class="conv-line conv-empty">Nothing said yet.</p>';
      log.scrollTop = log.scrollHeight;
    }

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

    const dev = q('conversationTrace');
    if (dev) {
      const rows = status.actions || [];
      dev.innerHTML = rows.length
        ? rows.map(action => `<p class="conv-act conv-act-${esc(action.status)}"><code>${esc(action.tool)}</code> → <b>${esc(action.status)}</b>${action.error ? ` · ${esc(action.error)}` : ''}${Number.isFinite(action.durationMs) ? ` · ${action.durationMs}ms` : ''}</p>`).join('')
        : '<p class="conv-act">Nothing yet.</p>';
    }

    renderKept();

    const send = q('conversationSend');
    if (send) {
      send.disabled = sending || !status.available;
      send.textContent = sending ? 'Thinking…' : 'Send';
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
  function failureNotice(result) {
    const status = String(result?.status || '');
    if (status === 'consent_required') return 'Switch on “Writing to Hearth” in Settings first. Nothing you wrote was sent or saved.';
    if (status === 'unavailable' || status === 'not_configured') {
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

  root.hearthConversationSend = async function hearthConversationSend() {
    const api = intelligence();
    const input = q('conversationInput');
    if (!api || !input || sending) return;
    const text = String(input.value || '').trim();
    if (!text) return;
    sending = true;
    render();
    input.value = '';
    let result;
    try { result = await api.send(text); }
    catch (error) { result = { ok: false, status: 'unexpected', message: String(error?.message || 'Something failed') }; }
    sending = false;
    render();
    /* A failed turn is said out loud with its real reason. "Something went wrong" would hide
       the difference between the endpoint being unreachable and the user not having agreed
       yet, and those need different actions from them — and would hide whether anything was
       saved before it stopped, which is the first thing they need to know. */
    if (!result.ok) {
      const notice = q('conversationNotice');
      const said = failureNotice(result);
      if (notice) notice.textContent = said;
      if (typeof root.showToast === 'function') root.showToast(said);
    }
  };

  root.hearthConversationReset = function hearthConversationReset() {
    intelligence()?.end();
    const notice = q('conversationNotice');
    if (notice) notice.textContent = '';
    render();
    q('conversationInput')?.focus({ preventScroll: true });
  };

  // Approving or rejecting a held action. Delegated, so no inline handlers in new code.
  doc.addEventListener('click', async event => {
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

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', renderRow);
  else renderRow();
})(typeof window !== 'undefined' ? window : null);
