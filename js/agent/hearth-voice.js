/* How Hearth sounds, in one place.

   Two curated voices, and the mapping from those to whatever a provider calls them. The
   mapping lives here rather than in a view for the ordinary reason — a provider id typed
   into a screen is a provider id that will be typed into the next screen slightly
   differently — and for one specific to Hearth: the user is choosing a voice for something
   that talks to them about their life. They should be choosing between two characters, not
   between two model identifiers, and the copy they read should never leak one.

   Why only two. A catalogue turns a moment of meeting into a settings panel, and a list of
   ten voices is a list of eight the user will wonder about later. Two is a choice; ten is a
   configuration task.

   ## Playing a line

   `preview` answers with what actually happened rather than with a promise, because there
   are three real states here and they are not interchangeable:

     `provider`  a voice provider was configured and played the line. The real path.
     `device`    no provider, so the device's own speech read it. Genuinely audible, and
                 genuinely not Hearth's voice — callers are expected to say so rather than
                 let the user believe they have heard their Hearth.
     unavailable neither exists. The caller says so plainly and offers nothing in its place,
                 which is the same answer the hearth control gives when no voice is
                 configured.

   Nothing here fakes the middle state into looking like the first. */
(function installHearthVoice(root, factory) {
  const api = factory(root);
  if (root) root.HearthVoice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function voiceFactory(root) {
  'use strict';

  /* The two voices, and everything each one needs to exist.

     `realtimeVoiceId` is what a realtime provider is asked for. `speechVoiceId` is what the
     speech endpoint that reads a conversation's replies aloud is asked for (`openai-speech.js`).
     They are the same voices today and are kept apart anyway, because the two endpoints publish
     separate voice lists and one can gain or drop a voice without the other. `deviceHints` are
     substrings matched against the device's installed voices, in order, so the stand-in preview
     at least differs between the two choices the way the real voices do — a preview where both
     options sound identical is worse than none, because it teaches the user the choice is
     cosmetic. */
  const VOICES = Object.freeze([
    Object.freeze({
      id: 'warm',
      label: 'Warm',
      description: 'Lower, and unhurried.',
      realtimeVoiceId: 'cedar',
      speechVoiceId: 'cedar',
      deviceHints: Object.freeze(['Daniel', 'Alex', 'Arthur', 'Male']),
      devicePitch: 0.92,
      deviceRate: 0.92
    }),
    Object.freeze({
      id: 'clear',
      label: 'Clear',
      description: 'Lighter, and easy to follow.',
      realtimeVoiceId: 'marin',
      speechVoiceId: 'marin',
      deviceHints: Object.freeze(['Samantha', 'Karen', 'Serena', 'Female']),
      devicePitch: 1.04,
      deviceRate: 0.98
    })
  ]);
  const DEFAULT_VOICE_ID = 'warm';

  const byId = voiceId => VOICES.find(voice => voice.id === String(voiceId || '')) || null;
  const voiceOr = voiceId => byId(voiceId) || byId(DEFAULT_VOICE_ID);

  /* The provider seam. Whoever deploys Hearth supplies something that can speak a line in a
     named voice; until they do, `configure` has never been called and every read below says
     so honestly. Deliberately the same shape as `HearthAgent.configure({ transport })`, so a
     build that has one usually has both and neither is a special case. */
  let provider = null;

  function configure({ speaker = undefined } = {}) {
    if (speaker !== undefined) provider = speaker && typeof speaker.speak === 'function' ? speaker : null;
    return !!provider;
  }

  const hasProvider = () => !!provider;

  const synthesis = () => {
    try { return root && root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function' ? root.speechSynthesis : null; }
    catch (e) { return null; }
  };

  /* Whether a line can be played at all, and by what. Read by the view before it offers a
     preview control, so a control that cannot do anything is never drawn. */
  function playback() {
    if (provider) return 'provider';
    return synthesis() ? 'device' : 'none';
  }

  function pickDeviceVoice(voice) {
    const speech = synthesis();
    if (!speech || typeof speech.getVoices !== 'function') return null;
    let installed = [];
    try { installed = speech.getVoices() || []; } catch (e) { installed = []; }
    if (!installed.length) return null;
    const english = installed.filter(candidate => /^en(-|_|$)/i.test(String(candidate.lang || '')));
    const pool = english.length ? english : installed;
    for (const hint of voice.deviceHints) {
      const match = pool.find(candidate => String(candidate.name || '').toLowerCase().includes(String(hint).toLowerCase()));
      if (match) return match;
    }
    /* No hint matched, so the two choices would sound the same. Spreading them across the
       available voices by index keeps them audibly different, which is the only property the
       stand-in has to preserve. */
    const index = VOICES.findIndex(candidate => candidate.id === voice.id);
    return pool[Math.min(pool.length - 1, Math.max(0, index))] || null;
  }

  function stop() {
    try { provider?.stop?.(); } catch (e) {}
    const speech = synthesis();
    try { speech?.cancel?.(); } catch (e) {}
  }

  /* Speak one line. Resolves when the line has been handed over or finished, never rejects:
     a preview that throws in a view is a preview that leaves a button stuck saying "Playing". */
  async function speak(voiceId, text, { signalEnd = null } = {}) {
    const voice = voiceOr(voiceId);
    const line = String(text || '').trim();
    if (!voice || !line) return { ok: false, reason: 'nothing_to_say' };
    stop();

    if (provider) {
      try {
        await provider.speak({ voiceId: voice.realtimeVoiceId, hearthVoiceId: voice.id, text: line });
        return { ok: true, source: 'provider', voiceId: voice.id };
      } catch (error) {
        return { ok: false, reason: 'provider_failed', message: String(error?.message || error || '') };
      }
    }

    const speech = synthesis();
    if (!speech) return { ok: false, reason: 'unavailable', voiceId: voice.id };
    try {
      const utterance = new root.SpeechSynthesisUtterance(line);
      const deviceVoice = pickDeviceVoice(voice);
      if (deviceVoice) utterance.voice = deviceVoice;
      utterance.pitch = voice.devicePitch;
      utterance.rate = voice.deviceRate;
      if (typeof signalEnd === 'function') {
        utterance.onend = () => signalEnd({ voiceId: voice.id });
        utterance.onerror = () => signalEnd({ voiceId: voice.id, failed: true });
      }
      speech.speak(utterance);
      return { ok: true, source: 'device', voiceId: voice.id };
    } catch (error) {
      return { ok: false, reason: 'device_failed', voiceId: voice.id, message: String(error?.message || error || '') };
    }
  }

  /* What a realtime transport should ask its provider for. The only place a provider id is
     read out of Hearth, so a transport never has to know the shape of a persona record. */
  const realtimeVoiceIdFor = voiceId => voiceOr(voiceId).realtimeVoiceId;
  /* The same, for the voice a conversation's replies are read in. Someone who never chose gets
     the default, as everywhere else. */
  const speechVoiceIdFor = voiceId => voiceOr(voiceId).speechVoiceId;

  return Object.freeze({
    VOICES, DEFAULT_VOICE_ID,
    byId, voiceOr, configure, hasProvider, playback, speak, stop, realtimeVoiceIdFor, speechVoiceIdFor
  });
});
