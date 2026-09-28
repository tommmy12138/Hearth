/* Hearth's reply in a natural voice, and in no other.

   `spoken-replies.js` decides whether a reply is said, and says only what the sheet shows. It
   hands each line to a synthesizer — `speak(text, { id })`, `stop()`, `onEvent()` — and this is
   the only one Hearth has: the words go to the speech provider, the audio comes back, and the
   native player plays it (`playAudio` in native-speech.js).

   **Never the phone's own voice.** When the natural voice is not set up, or does not work — a
   network failure, a refusal, audio the player could not decode, a voice that took too long —
   nothing is said. The reply is already on the screen, whatever was kept is already kept, and
   the conversation carries on; the report says why it was quiet. Hearth's thinking and Hearth's
   voice fail separately, and a voice that failed is silence, never a different voice: Apple's
   synthesizer reading a Hearth reply is the one outcome this file exists to rule out (the
   owner's decision, 2026-09-28, replacing the fallback of 2026-09-26). One attempt per line and
   no retry — by the time a retry came back the user would have read the reply and moved on.

   **Only the newest line may make a sound.** A natural voice takes a second or two to arrive, and
   a reply that arrives after its moment must never play. Every line carries its own cancellation:
   `stop()` — a newer turn, the hearth touched, the sheet closed, the app going away — aborts the
   request still in flight, and a line that was stopped while it was being made or handed over is
   never played. A line superseded while it was being handed to the player is silenced on the
   device, not left to talk over its replacement.

   **Nothing is sent when the device would refuse to play it.** The microphone open, VoiceOver
   reading, the app in the background: asking the provider then would spend a request — and send
   the reply away — for nothing, so the device is asked before anything is sent.

   **It changes nothing but what is heard.** No store, no model, no tool. Every line reports which
   voice said it, or why none did, for the conversation and its development panel. */
(function installNaturalVoice(root, factory) {
  const api = factory();
  if (root) root.HearthNaturalVoice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function naturalVoiceFactory() {
  'use strict';

  /* Reasons the device gives for playing nothing at all. They are the moment, not a fault: the
     microphone is open, VoiceOver is reading, the app is not in front, or the line was stopped. */
  const NOT_NOW = Object.freeze(['listening', 'screen-reader', 'not-foreground', 'empty', 'cancelled']);

  const VOICES = Object.freeze({ NATURAL: 'natural', NONE: 'none' });

  /* `speech` is the natural voice — `{ isReady(), synthesize(text, { signal }) }`, or a function
     returning it — and `native` is the device that plays what came back: `createNativeSpeechOutput`,
     with `playAudio`, `availability`, `stop` and one `onEvent` for every line it plays. */
  function createNaturalVoiceOutput({ speech = null, native = null, onReport = null, now = Date.now } = {}) {
    if (!native || typeof native.playAudio !== 'function') throw new Error('createNaturalVoiceOutput needs a device that can play audio');

    let current = null;   // { id, controller, cancelled, playing }

    const provider = () => {
      try { return typeof speech === 'function' ? speech() : speech; } catch (error) { return null; }
    };
    const report = detail => {
      if (typeof onReport !== 'function') return;
      try { onReport(Object.freeze({ at: now(), ...detail })); } catch (error) { /* a panel cannot cost a reply its voice */ }
    };

    /* Set up, agreed to, and something on the device that can play audio. Read per line: the
       address, the consent and the voice can all change while the sheet is open. */
    function naturalReady() {
      const source = provider();
      if (!source || typeof source.synthesize !== 'function') return false;
      if (typeof native.supportsAudio === 'function' && !native.supportsAudio()) return false;
      try { return typeof source.isReady !== 'function' || source.isReady() === true; } catch (error) { return false; }
    }

    /* Why the natural voice cannot be asked just now, when its source can say — not set up, or
       its service having just failed to answer — and otherwise that it is not set up. */
    function notReadyReason() {
      try { return String(provider()?.whyNotReady?.() || '') || 'natural_voice_not_set_up'; }
      catch (error) { return 'natural_voice_not_set_up'; }
    }

    function release(line) {
      if (!line || line.cancelled) return;
      line.cancelled = true;
      try { line.controller?.abort(); } catch (error) { /* already stopped */ }
    }

    /* Nothing is said for this line, and the report says why. */
    function quiet(line, reason, detail = null) {
      report({ id: line.id, voice: VOICES.NONE, reason, ...(detail ? { detail } : {}) });
      return { status: 'skipped', reason, id: line.id };
    }

    async function speak(text, { id = null } = {}) {
      /* A line still being made or handed over belongs to an earlier moment. If it may already
         have reached the player, the device is told to stop now — before this line's audio could
         arrive — rather than letting it talk until it is replaced. */
      if (current) {
        const earlier = current;
        release(earlier);
        if (earlier.playing) void native.stop();
      }
      const line = {
        id: String(id ?? ''),
        controller: typeof AbortController === 'function' ? new AbortController() : null,
        cancelled: false,
        playing: false
      };
      current = line;

      if (!naturalReady()) return quiet(line, notReadyReason());

      /* Asked before anything leaves the device. */
      if (typeof native.availability === 'function') {
        let ready = null;
        try { ready = await native.availability(); } catch (error) { ready = null; }
        if (line.cancelled) return quiet(line, 'cancelled');
        if (ready?.status === 'skipped') return quiet(line, String(ready.reason || 'unavailable'));
      }

      let audio;
      try { audio = await provider().synthesize(text, { signal: line.controller ? line.controller.signal : null }); }
      catch (error) {
        if (line.cancelled || error?.status === 'speech_cancelled') return quiet(line, 'cancelled');
        return quiet(line, String(error?.status || 'speech_unavailable'), error?.detail || (error?.httpStatus ? `HTTP ${error.httpStatus}` : null));
      }
      if (line.cancelled) return quiet(line, 'cancelled');

      line.playing = true;
      let played;
      try { played = await native.playAudio(audio.audio, { id: line.id, format: audio.format }); }
      catch (error) { played = { status: 'skipped', reason: 'unavailable', id: line.id }; }
      /* Overtaken while it was being handed over. Whoever overtook it has already told the device
         to stop, and the device heard that after this line: it does not play. */
      if (line.cancelled) return quiet(line, 'cancelled');
      if (played?.status === 'speaking') {
        report({ id: line.id, voice: VOICES.NATURAL, reason: null, model: audio.model || null, voiceName: audio.voice || null, bytes: audio.bytes || null, waitedMs: audio.durationMs ?? null });
        return { ...played, voice: VOICES.NATURAL };
      }
      line.playing = false;
      const why = String(played?.reason || 'unavailable');
      return quiet(line, NOT_NOW.includes(why) ? why : `natural_playback_${why}`);
    }

    function stop() {
      const line = current;
      current = null;
      release(line);
      return native.stop();
    }

    return Object.freeze({
      supported: () => typeof native.supportsAudio !== 'function' || native.supportsAudio() !== false,
      speak,
      stop,
      onEvent: handler => (typeof native.onEvent === 'function' ? native.onEvent(handler) : () => false),
      naturalReady
    });
  }

  return Object.freeze({ VOICES, NOT_NOW, createNaturalVoiceOutput });
});
