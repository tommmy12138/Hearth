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

function installNativeSpeech(globalObject = globalThis) {
  const plugin = globalObject?.Capacitor?.Plugins?.HearthSpeech;
  if (!plugin) return null;
  const facade = createNativeSpeechFacade(plugin);
  globalObject.hearthSpeech = facade;
  return facade;
}

const HearthNativeSpeechFactory = { createNativeSpeechFacade, installNativeSpeech };
if (typeof globalThis !== 'undefined') globalThis.HearthNativeSpeechFactory = HearthNativeSpeechFactory;
if (typeof module !== 'undefined' && module.exports) module.exports = HearthNativeSpeechFactory;
