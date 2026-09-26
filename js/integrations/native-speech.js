const PERMISSION_ERRORS = new Set(['notDetermined', 'denied', 'restricted', 'unavailable']);

function createNativeSpeechFacade(plugin) {
  let callback = null;
  let latestTranscript = '';
  let active = false;
  let activeOwner = null;
  let listenersReady = false;
  let generation = 0;

  function clearSession() {
    active = false;
    activeOwner = null;
    callback = null;
    latestTranscript = '';
  }

  async function bindListeners() {
    if (listenersReady || !plugin?.addListener) return;
    listenersReady = true;
    await plugin.addListener('transcript', event => {
      if (!active) return;
      latestTranscript = String(event?.text || '');
      callback?.(latestTranscript, null);
    });
    await plugin.addListener('speechEnded', event => {
      if (!active) return;
      const delivered = String(event?.text || latestTranscript || '').trim();
      const deliver = callback;
      const reason = event?.reason === 'interrupted' ? 'interrupted'
        : event?.reason === 'limit' ? 'limit' : 'ended';
      clearSession();
      deliver?.(delivered, reason);
    });
  }

  async function permissionStatus() {
    try {
      const result = await plugin.permissionStatus();
      return result && typeof result.status === 'string' ? result : { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  }

  function supported() { return !!plugin; }
  function isActive() { return active; }
  function owner() { return activeOwner; }

  function start(requestOwner, onUpdate) {
    if (typeof requestOwner === 'function') {
      onUpdate = requestOwner;
      requestOwner = 'hearth';
    }
    if (!plugin || !requestOwner || active) return false;
    const myGeneration = ++generation;
    callback = typeof onUpdate === 'function' ? onUpdate : null;
    latestTranscript = '';
    activeOwner = String(requestOwner);
    active = true;
    void (async () => {
      await bindListeners();
      if (myGeneration !== generation || !active) return;
      const permission = await permissionStatus();
      if (myGeneration !== generation || !active) return;
      if (permission.status !== 'authorized') {
        const deliver = callback;
        const error = PERMISSION_ERRORS.has(permission.status)
          ? `permission-${permission.status}` : 'permission-unavailable';
        clearSession();
        deliver?.(null, error);
        return;
      }
      try {
        await plugin.startListening({ owner: activeOwner });
        if (myGeneration !== generation || !active) {
          await plugin.cancelListening?.().catch(() => {});
        }
      } catch (error) {
        if (myGeneration !== generation) return;
        const deliver = callback;
        clearSession();
        deliver?.(null, error?.code === 'not-authorized' ? 'permission-denied' : 'audio-capture');
      }
    })();
    return true;
  }

  async function stop(requestOwner = activeOwner) {
    if (!active || (requestOwner && requestOwner !== activeOwner)) return '';
    ++generation;
    const fallback = latestTranscript;
    active = false;
    let settled = null;
    try { settled = await plugin.stopListening({ owner: requestOwner }); }
    catch { settled = null; }
    const text = String(settled?.text || fallback || '').trim();
    clearSession();
    return text;
  }

  function cancel(requestOwner = activeOwner) {
    if (requestOwner && activeOwner && requestOwner !== activeOwner) return false;
    ++generation;
    clearSession();
    void plugin?.cancelListening?.({ owner: requestOwner }).catch(() => {});
    return true;
  }

  return {
    supported,
    isActive,
    owner,
    start,
    stop,
    cancel,
    permissionStatus,
    requestPermissions: () => plugin.requestPermissions(),
    openAppSettings: null
  };
}

/* The other half of the same plugin: the device saying something aloud. It carries a line to
   the synthesizer and brings back what became of it — `started`, `finished`, `cancelled` — and
   decides nothing. Whether a reply should be said is `spoken-replies.js`'s question.

   It also plays audio that was made elsewhere — Hearth's natural voice, which
   `natural-voice.js` fetches — through the same plugin, the same audio session and the same
   events, so a line is a line whichever voice says it and one `stopSpeaking` silences both.
   `availability` asks whether the device would say anything right now, so a natural voice is
   never requested for a line the device was always going to refuse.

   The event listener is bound at creation rather than on the first line, so `speak` goes to
   the plugin without waiting on anything: a stop sent a moment later must reach it after the
   line it is stopping, and a `speak` held behind an `await` could arrive after its own stop. */
function createNativeSpeechOutput(plugin) {
  const handlers = new Set();
  try {
    void Promise.resolve(plugin?.addListener?.('speechOutput', event => {
      for (const handler of [...handlers]) {
        try { handler(event || {}); } catch (error) { /* one listener cannot silence another */ }
      }
    })).catch(() => {});
  } catch (error) { /* a plugin that cannot report back still speaks */ }

  async function speak(text, { id = null } = {}) {
    try {
      const result = await plugin.speak({ text: String(text || ''), ...(id ? { id: String(id) } : {}) });
      return result && typeof result.status === 'string' ? result : { status: 'skipped', reason: 'unavailable', id };
    } catch (error) {
      return { status: 'skipped', reason: 'unavailable', id };
    }
  }

  /* `audio` is base64, `format` names what it is — mp3 unless the provider said otherwise. */
  async function playAudio(audio, { id = null, format = 'mp3' } = {}) {
    try {
      const result = await plugin.playAudio({ audio: String(audio || ''), format: String(format || 'mp3'), ...(id ? { id: String(id) } : {}) });
      return result && typeof result.status === 'string' ? result : { status: 'skipped', reason: 'unavailable', id };
    } catch (error) {
      return { status: 'skipped', reason: 'unavailable', id };
    }
  }

  /* A plugin that cannot say is taken to be able to: `playAudio` and `speak` check again, and
     are the answer that counts. */
  async function availability() {
    if (typeof plugin?.outputAvailability !== 'function') return { status: 'available' };
    try {
      const result = await plugin.outputAvailability();
      return result && typeof result.status === 'string' ? result : { status: 'available' };
    } catch (error) {
      return { status: 'available' };
    }
  }

  function stop() {
    try { return Promise.resolve(plugin?.stopSpeaking?.()).catch(() => {}); }
    catch (error) { return Promise.resolve(); }
  }

  function onEvent(handler) {
    if (typeof handler !== 'function') return () => false;
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  return {
    supported: () => typeof plugin?.speak === 'function',
    supportsAudio: () => typeof plugin?.playAudio === 'function',
    speak,
    playAudio,
    availability,
    stop,
    onEvent
  };
}

function installNativeSpeech(globalObject = globalThis) {
  const plugin = globalObject?.Capacitor?.Plugins?.HearthSpeech;
  if (!plugin) return null;
  const facade = createNativeSpeechFacade(plugin);
  globalObject.hearthSpeech = facade;
  return facade;
}

const HearthNativeSpeechFactory = { createNativeSpeechFacade, createNativeSpeechOutput, installNativeSpeech };
if (typeof globalThis !== 'undefined') globalThis.HearthNativeSpeechFactory = HearthNativeSpeechFactory;
if (typeof module !== 'undefined' && module.exports) module.exports = HearthNativeSpeechFactory;
