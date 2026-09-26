/* Hearth's reply in a natural voice, with the phone's own voice behind it.

   `spoken-replies.js` decides whether a reply is said, and says only what the sheet shows. It
   hands each line to a synthesizer — `speak(text, { id })`, `stop()`, `onEvent()` — and this is
   one: the same boundary as the phone's own voice (`createNativeSpeechOutput` in
   native-speech.js), so the controller above it did not change to gain a natural voice.

   For each line it asks the natural voice first — the words go to the speech provider, the audio
   comes back and the native player plays it — and falls back to the phone's own voice when that
   is not set up or does not work: a network failure, a refusal, audio the player could not
   decode. One attempt each. A voice is never worth retrying: by the time a retry came back the
   user would have read the reply and moved on. For the same reason a voice that took too long is
   not replaced at all — the phone's voice starting up out of nowhere, long after the reply
   appeared, would be worse than silence.

   **Only the newest line may make a sound.** A natural voice takes a second or two to arrive, and
   a reply that arrives after its moment must never play. Every line carries its own cancellation:
   `stop()` — a newer turn, the hearth touched, the sheet closed, the app going away — aborts the
   request still in flight, and a line that was stopped while it was being made or handed over is
   never played and never falls back. A line superseded while it was being handed to the player
   is silenced on the device, not left to talk over its replacement.

   **It never falls back when the device would refuse too.** The microphone open, VoiceOver
   reading, the app in the background: the phone's own voice would be refused for the same
   reason, and asking the provider first would spend a request — and send the reply away — for
   nothing, so the device is asked before anything is sent.

   **It changes nothing but what is heard.** No store, no model, no tool. Every line reports which
   voice said it, or why nothing did, for the development panel. */
(function installNaturalVoice(root, factory) {
  const api = factory();
  if (root) root.HearthNaturalVoice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function naturalVoiceFactory() {
  'use strict';

  /* Reasons the device gives for saying nothing at all. The phone's own voice is refused for each
     of them too, so none is a reason to fall back to it. */
  const NOT_NOW = Object.freeze(['listening', 'screen-reader', 'not-foreground', 'empty', 'cancelled']);

  const VOICES = Object.freeze({ NATURAL: 'natural', DEVICE: 'device', NONE: 'none' });

  /* `speech` is the natural voice — `{ isReady(), synthesize(text, { signal }) }`, or a function
     returning it — and `native` is the device: `createNativeSpeechOutput`, which both plays audio
     (`playAudio`) and speaks with the phone's own voice (`speak`), and reports both through one
     `onEvent`. */
  function createNaturalVoiceOutput({ speech = null, native = null, onReport = null, now = Date.now } = {}) {
    if (!native || typeof native.speak !== 'function') throw new Error('createNaturalVoiceOutput needs the device voice behind it');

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
      if (typeof native.playAudio !== 'function') return false;
      if (typeof native.supportsAudio === 'function' && !native.supportsAudio()) return false;
      try { return typeof source.isReady !== 'function' || source.isReady() === true; } catch (error) { return false; }
    }

    function release(line) {
      if (!line || line.cancelled) return;
      line.cancelled = true;
      try { line.controller?.abort(); } catch (error) { /* already stopped */ }
    }

    const skipped = (line, reason) => ({ status: 'skipped', reason, id: line.id });

    async function viaDevice(text, line, reason, detail = null) {
      let result;
      try { result = await native.speak(text, { id: line.id }); }
      catch (error) { result = { status: 'skipped', reason: 'unavailable', id: line.id }; }
      if (line.cancelled) return skipped(line, 'cancelled');
      const said = result?.status === 'speaking';
      report({ id: line.id, voice: said ? VOICES.DEVICE : VOICES.NONE, reason, detail, ...(said ? {} : { deviceReason: String(result?.reason || 'unavailable') }) });
      return result && typeof result === 'object' ? { ...result, voice: VOICES.DEVICE } : { status: 'skipped', reason: 'unavailable', id: line.id };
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

      if (!naturalReady()) return viaDevice(text, line, 'natural_voice_not_set_up');

      /* Asked before anything leaves the device. */
      if (typeof native.availability === 'function') {
        let ready = null;
        try { ready = await native.availability(); } catch (error) { ready = null; }
        if (line.cancelled) return skipped(line, 'cancelled');
        if (ready?.status === 'skipped') {
          const why = String(ready.reason || 'unavailable');
          report({ id: line.id, voice: VOICES.NONE, reason: why });
          return skipped(line, why);
        }
      }

      let audio;
      try { audio = await provider().synthesize(text, { signal: line.controller ? line.controller.signal : null }); }
      catch (error) {
        if (line.cancelled || error?.status === 'speech_cancelled') {
          report({ id: line.id, voice: VOICES.NONE, reason: 'cancelled' });
          return skipped(line, 'cancelled');
        }
        /* Too late to be a reply any more: it has been on the screen for as long as the voice was
           waited for. The phone's own voice starting then, out of nowhere, would be worse than
           nothing, so nothing is said. */
        if (error?.status === 'speech_timeout') {
          report({ id: line.id, voice: VOICES.NONE, reason: 'speech_timeout' });
          return skipped(line, 'speech_timeout');
        }
        return viaDevice(text, line, String(error?.status || 'speech_unavailable'), error?.detail || (error?.httpStatus ? `HTTP ${error.httpStatus}` : null));
      }
      if (line.cancelled) {
        report({ id: line.id, voice: VOICES.NONE, reason: 'cancelled' });
        return skipped(line, 'cancelled');
      }

      line.playing = true;
      let played;
      try { played = await native.playAudio(audio.audio, { id: line.id, format: audio.format }); }
      catch (error) { played = { status: 'skipped', reason: 'unavailable', id: line.id }; }
      if (line.cancelled) {
        /* Overtaken while it was being handed over. Whoever overtook it has already told the
           device to stop, and the device heard that after this line: it does not play. */
        report({ id: line.id, voice: VOICES.NONE, reason: 'cancelled' });
        return skipped(line, 'cancelled');
      }
      if (played?.status === 'speaking') {
        report({ id: line.id, voice: VOICES.NATURAL, reason: null, model: audio.model || null, voiceName: audio.voice || null, bytes: audio.bytes || null, waitedMs: audio.durationMs ?? null });
        return { ...played, voice: VOICES.NATURAL };
      }
      line.playing = false;
      const why = String(played?.reason || 'unavailable');
      if (NOT_NOW.includes(why)) {
        report({ id: line.id, voice: VOICES.NONE, reason: why });
        return skipped(line, why);
      }
      return viaDevice(text, line, `natural_playback_${why}`);
    }

    function stop() {
      const line = current;
      current = null;
      release(line);
      return native.stop();
    }

    return Object.freeze({
      supported: () => typeof native.supported !== 'function' || native.supported() !== false,
      speak,
      stop,
      onEvent: handler => (typeof native.onEvent === 'function' ? native.onEvent(handler) : () => false),
      naturalReady
    });
  }

  return Object.freeze({ VOICES, NOT_NOW, createNaturalVoiceOutput });
});
