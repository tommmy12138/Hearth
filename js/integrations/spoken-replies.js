/* Hearth's reply, said aloud. A presentation of the conversation, and nothing more.

   The conversation decides what happened: the runtime runs the turn, the kernel writes, the
   receipts decide what may be claimed, and the sheet shows the result. Only then is anything
   said, and what is said is what the sheet shows. Nothing here reads a store, calls a model,
   chooses a person, or changes a word it is given, except to leave out what cannot be said
   aloud: markup, and anything that is a machine's rather than Hearth's.

   Three rules, each the answer to a way a voice goes wrong.

   **Answered aloud when the user spoke.** A turn that began at the microphone is answered
   aloud. A typed one is shown and not read, because someone typing may be somewhere they
   cannot be spoken to. `preference` is the seam for a later "always speak replies"; nothing
   offers it yet.

   **One voice, and only the latest.** Every turn takes a ticket as it is sent. A newer turn,
   the user starting to speak, or the sheet closing ends the reply being said and makes every
   earlier ticket stale, so a reply that arrives after its moment is never read at all.

   **Only Hearth's words.** Never JSON, a tool name, a stack trace or a diagnostic. A sentence a
   model wrote that carries one is left unsaid, and a reply that is nothing but that is not said
   at all. The screen still shows it, which is where anyone fixing Hearth should be reading.
   Hearth's own lines — what did not save, what is waiting — are never filtered: they are the
   truth about the turn, and the one thing a listener must not miss. */
(function installSpokenReplies(root, factory) {
  const api = factory();
  if (root) root.HearthSpokenReplies = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function spokenRepliesFactory() {
  'use strict';

  const ORIGINS = Object.freeze({ VOICE: 'voice', TYPED: 'typed' });
  const PREFERENCES = Object.freeze({ VOICE_TURNS: 'voice', ALWAYS: 'always' });

  function shouldSpeak(origin, preference = PREFERENCES.VOICE_TURNS) {
    if (preference === PREFERENCES.ALWAYS) return true;
    return origin === ORIGINS.VOICE;
  }

  /* Things Hearth's own sentences never contain. A sentence holding any of them is a machine
     talking — a tool or field name, a JSON key, an error, a stack frame, a log prefix, an
     address — and is left for the screen. */
  const MACHINE = Object.freeze([
    /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b(?!@)/,
    /[{[]\s*"[^"]*"\s*:/,
    /\b[A-Z][A-Za-z]*Error\b/,
    /\b[\w./-]+\.(?:m?js|ts|swift|json)(?::\d+)+/,
    /\[(?:object \w+|Hearth\b[^\]]*|debug\b[^\]]*|trace\b[^\]]*)\]/i,
    /\bundefined\b|\bNaN\b/,
    /\bhttps?:\/\/|\bwww\.\w/i
  ]);
  const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*|️/gu;

  /* Structured data where a sentence should be: nothing in it is said. */
  function isData(text) {
    const value = text.trim();
    if (!/^[{[]/.test(value)) return false;
    try { return typeof JSON.parse(value) === 'object'; } catch (error) { return /^[{[]\s*["{[]/.test(value); }
  }

  /* A reply cut into sentences that join back into exactly the text they came from. A sentence
     ends at a stop followed by a space or the end, so "3.5", an address and a file name stay
     whole — a stack frame split at its dots would slip past the check that catches it whole. */
  function sentencesOf(value) {
    const pieces = [];
    const boundary = /[.!?…]+[”’"')\]]*(?:\s+|$)/g;
    let start = 0;
    let match;
    while ((match = boundary.exec(value))) {
      const end = match.index + match[0].length;
      pieces.push(value.slice(start, end));
      start = end;
      if (end >= value.length) break;
    }
    if (start < value.length) pieces.push(value.slice(start));
    return pieces;
  }

  /* The words of a reply as they can be said: markup gone, anything pictorial gone, and every
     sentence that is a machine's left out. Nothing is reworded. */
  function speakableText(text) {
    let value = String(text ?? '').slice(0, 4000);
    if (!value.trim() || isData(value)) return '';
    value = value
      .replace(/```[\s\S]*?(?:```|$)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1')
      .replace(/`+/g, '')
      .replace(/(^|\s)#{1,6}\s+/g, '$1')
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/\*+/g, '')
      .replace(EMOJI, '');
    return sentencesOf(value)
      .filter(sentence => !MACHINE.some(pattern => pattern.test(sentence)))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  let lineSequence = 0;
  const defaultLineId = () => `reply-${Date.now().toString(36)}-${(++lineSequence).toString(36)}`;

  /* `synthesizer` is the boundary: `speak(text, { id })` resolving `{ status: 'speaking' }` or
     `{ status: 'skipped', reason }`, `stop()`, and `onEvent(handler)` reporting `{ id, state }`
     as `started`, `finished` or `cancelled`. The native one is `createNativeSpeechOutput` in
     native-speech.js; tests hand in their own. With none, nothing is ever said. */
  function createSpokenReplies({
    synthesizer = null,
    preference = () => PREFERENCES.VOICE_TURNS,
    createLineId = defaultLineId
  } = {}) {
    let generation = 0;
    let current = null;   // the line handed to the synthesizer and not yet ended
    const subscribers = new Set();

    const notify = () => {
      const speaking = !!current;
      for (const subscriber of [...subscribers]) {
        try { subscriber(speaking); } catch (error) { /* a view cannot stop Hearth being quiet */ }
      }
    };
    const readPreference = () => {
      try { return typeof preference === 'function' ? preference() : preference; }
      catch (error) { return PREFERENCES.VOICE_TURNS; }
    };
    const available = () => !!synthesizer && typeof synthesizer.speak === 'function'
      && (typeof synthesizer.supported !== 'function' || synthesizer.supported() !== false);

    synthesizer?.onEvent?.(event => {
      if (!current || String(event?.id ?? '') !== current.id) return;
      if (event.state === 'finished' || event.state === 'cancelled') {
        current = null;
        notify();
      }
    });

    function silence() {
      if (!current) return false;
      current = null;
      void synthesizer.stop();
      notify();
      return true;
    }

    /* A turn is about to be sent. Whatever is being said belongs to an earlier one. */
    function expect({ origin = ORIGINS.TYPED } = {}) {
      generation += 1;
      silence();
      return Object.freeze({ generation, origin: origin === ORIGINS.VOICE ? ORIGINS.VOICE : ORIGINS.TYPED });
    }

    /* The user began to speak, the sheet closed, the app went away, the conversation started
       over. Hearth stops mid-word, and nothing already on its way is said. */
    function stop() {
      generation += 1;
      return silence();
    }

    /* The reply to a ticketed turn, as the sheet now shows it: `model`, the words a model wrote,
       which are checked sentence by sentence; and `hearth`, the lines Hearth composed itself — a
       receipt, a notice — which are said whole. Those can carry the user's own words, and a check
       meant for a model must never drop a "Not saved" and leave only what went well. A plain
       string is a model's. */
    async function deliver(ticket, content) {
      if (!ticket || ticket.generation !== generation) return { spoken: false, reason: 'superseded' };
      if (!shouldSpeak(ticket.origin, readPreference())) return { spoken: false, reason: 'not_asked_aloud' };
      if (!available()) return { spoken: false, reason: 'unavailable' };
      const parts = typeof content === 'string' ? { model: content, hearth: [] } : (content || {});
      const said = [
        speakableText(parts.model),
        ...(Array.isArray(parts.hearth) ? parts.hearth : []).map(line => String(line ?? '').replace(/\s+/g, ' ').trim())
      ].filter(Boolean).join(' ').slice(0, 4000);
      if (!said) return { spoken: false, reason: 'nothing_to_say' };

      const line = { id: String(createLineId()) };
      current = line;
      notify();
      let result;
      try { result = await synthesizer.speak(said, { id: line.id }); }
      catch (error) { result = { status: 'skipped', reason: 'unavailable' }; }

      if (current !== line) {
        /* Overtaken while it was being handed over. A newer line replaces it on its own; if
           Hearth was told to be quiet instead, it must not be left talking. */
        if (current === null && result?.status === 'speaking') void synthesizer.stop();
        return { spoken: false, reason: 'superseded' };
      }
      if (result?.status !== 'speaking') {
        current = null;
        notify();
        return { spoken: false, reason: String(result?.reason || 'unavailable') };
      }
      return { spoken: true, id: line.id, text: said };
    }

    function subscribe(subscriber) {
      if (typeof subscriber !== 'function') return () => false;
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    }

    return Object.freeze({
      expect,
      deliver,
      stop,
      subscribe,
      isSpeaking: () => !!current,
      available
    });
  }

  return Object.freeze({ ORIGINS, PREFERENCES, shouldSpeak, speakableText, createSpokenReplies });
});
