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

   `speak` answers with what actually happened rather than with a promise, and there are two
   real states:

     `provider`  a voice provider was configured and played the line in Hearth's own voice.
     unavailable there is none. The caller says so plainly and plays nothing in its place.

   There used to be a third: with no provider, the device's own speech (WebKit's
   `speechSynthesis`, which is Apple's synthesizer) read the line as a stand-in. It is gone.
   Hearth's voice is its natural voice or nothing — the owner's rule of 2026-09-28 — so a
   preview with no provider is silent, and the voice step says why. */
(function installHearthVoice(root, factory) {
  const api = factory();
  if (root) root.HearthVoice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function voiceFactory() {
  'use strict';

  /* The two voices, and everything each one needs to exist.

     `realtimeVoiceId` is what a realtime provider is asked for. `speechVoiceId` is what the
     speech endpoint that reads a conversation's replies aloud is asked for (`openai-speech.js`).
     They are the same voices today and are kept apart anyway, because the two endpoints publish
     separate voice lists and one can gain or drop a voice without the other. */
  const VOICES = Object.freeze([
    Object.freeze({
      id: 'warm',
      label: 'Warm',
      description: 'Lower, and unhurried.',
      realtimeVoiceId: 'cedar',
      speechVoiceId: 'cedar'
    }),
    Object.freeze({
      id: 'clear',
      label: 'Clear',
      description: 'Lighter, and easy to follow.',
      realtimeVoiceId: 'marin',
      speechVoiceId: 'marin'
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

  /* Whether a line can be played at all. Read by the view before it offers a preview, so a
     control that cannot do anything is never drawn as though it could. */
  const playback = () => (provider ? 'provider' : 'none');

  function stop() {
    try { provider?.stop?.(); } catch (e) {}
  }

  /* Speak one line in Hearth's own voice. Resolves when the line has been handed over or
     finished, never rejects: a preview that throws in a view is a preview that leaves a button
     stuck saying "Playing". With no provider, nothing is played — never the device's voice. */
  async function speak(voiceId, text) {
    const voice = voiceOr(voiceId);
    const line = String(text || '').trim();
    if (!voice || !line) return { ok: false, reason: 'nothing_to_say' };
    stop();
    if (!provider) return { ok: false, reason: 'unavailable', voiceId: voice.id };
    try {
      await provider.speak({ voiceId: voice.realtimeVoiceId, hearthVoiceId: voice.id, text: line });
      return { ok: true, source: 'provider', voiceId: voice.id };
    } catch (error) {
      return { ok: false, reason: 'provider_failed', message: String(error?.message || error || '') };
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
