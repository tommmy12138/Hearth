const TRUSTED_SOURCE = 'appIntent';

function createCaptureCoordinator({
  globalObject,
  documentObject,
  quickPlugin,
  speechFacade,
  schedule = (fn, delay) => setTimeout(fn, delay)
}) {
  const seenTokens = new Map();
  const trustedInvocation = Symbol('trusted-native-invocation');
  const TOKEN_TTL_MS = 10 * 60 * 1000;
  const INVOCATION_MAX_AGE_MS = 5 * 60 * 1000;
  const FUTURE_SKEW_MS = 30 * 1000;
  let startAfterPermission = false;
  let returnFocus = null;
  let backgroundState = [];
  let pendingRetryCount = 0;
  let listenersInstalled = false;

  const byId = id => documentObject?.getElementById(id);
  const fireReviewOpen = () => !!byId('hearthCapture')?.classList.contains('show');
  const agentAvailable = () => !!globalObject.HearthAgent?.isAvailable?.();
  const agentActive = () => !!globalObject.HearthAgent?.isActive?.();
  const captureActive = () => agentActive() || globalObject.hearthIsCaptureListening?.() || documentObject?.body?.classList.contains('recording');

  const isForegroundVisible = () => !documentObject?.visibilityState || documentObject.visibilityState === 'visible';

  function invocationIsCurrent(invocation, pending) {
    const requestedAt = Number(invocation?.requestedAt);
    const now = Date.now();
    return !!(
      pending?.pending && pending?.foreground !== false &&
      invocation?.source === TRUSTED_SOURCE && pending?.source === TRUSTED_SOURCE &&
      String(invocation?.token || '') && String(invocation.token) === String(pending?.token || '') &&
      Number.isFinite(requestedAt) && requestedAt > 0 && requestedAt <= now + FUTURE_SKEW_MS &&
      now - requestedAt <= INVOCATION_MAX_AGE_MS
    );
  }

  function rememberToken(token) {
    const now = Date.now();
    for (const [seenToken, seenAt] of seenTokens) {
      if (now - seenAt > TOKEN_TTL_MS) seenTokens.delete(seenToken);
    }
    if (seenTokens.has(token)) return false;
    seenTokens.set(token, now);
    while (seenTokens.size > 64) seenTokens.delete(seenTokens.keys().next().value);
    return true;
  }

  function visible(element) {
    return !!(element && !element.hidden && element.getAttribute?.('aria-hidden') !== 'true' && element.classList?.contains('show'));
  }

  function presentationBlocker() {
    if (visible(byId('hearthOnboarding'))) return { status: 'blocked-onboarding', focus: byId('hearthOnboardingCard') };
    if (visible(byId('heCalendarExport'))) return { status: 'blocked-calendar-review', focus: byId('heCalendarExportTitle') };
    if (visible(byId('quickCaptureSheet'))) return { status: 'blocked-quick-capture-setup', focus: byId('quickCaptureTitle') };
    if (fireReviewOpen()) return { status: 'review-visible', focus: byId('fsConfirmHeading') };
    const candidates = ['sheet', 'detailSheet', 'memorySheet', 'addSheet', 'editPersonSheet', 'groupSheet', 'sparkSheet', 'chooseSheet', 'eventSheet', 'detectSheet', 'cropSheet', 'reachPromptSheet', 'showUpSheet'];
    const blocking = candidates.map(byId).find(visible);
    return blocking ? { status: 'blocked-presentation', focus: blocking.querySelector?.('[tabindex="-1"], button, input') } : null;
  }

  function stopForPresentation() {
    const blocker = presentationBlocker();
    if (!blocker) return null;
    announceStatus('Finish what is open before starting Quick Capture.');
    blocker.focus?.focus?.();
    return blocker;
  }

  function announceSetup(message) {
    const status = byId('quickCaptureStatus');
    if (status) status.textContent = message || '';
  }

  function announceStatus(message) {
    const status = byId('quickCaptureLiveStatus');
    if (status) status.textContent = message || '';
  }

  function setBackgroundInert(open) {
    const body = documentObject?.body;
    const sheet = byId('quickCaptureSheet');
    const overlay = byId('overlay');
    if (!body?.children) return;
    if (open) {
      backgroundState = [...body.children]
        .filter(element => element !== sheet && element !== overlay && element.tagName !== 'SCRIPT')
        .map(element => ({ element, inert: !!element.inert, aria: element.getAttribute?.('aria-hidden') ?? null }));
      backgroundState.forEach(({ element }) => {
        element.inert = true;
        element.setAttribute?.('aria-hidden', 'true');
      });
      return;
    }
    backgroundState.forEach(({ element, inert, aria }) => {
      element.inert = inert;
      if (aria === null) element.removeAttribute?.('aria-hidden');
      else element.setAttribute?.('aria-hidden', aria);
    });
    backgroundState = [];
  }

  function setSheetState(state = 'intro') {
    if (state === 'intro' && !speechFacade) state = 'unavailable';
    const intro = byId('quickCaptureIntro');
    const denied = byId('quickCaptureDenied');
    const unavailable = byId('quickCaptureUnavailable');
    const allow = byId('quickCaptureAllow');
    const settings = byId('quickCaptureOpenSettings');
    if (intro) intro.hidden = state !== 'intro';
    if (denied) denied.hidden = state !== 'denied';
    if (unavailable) unavailable.hidden = state !== 'unavailable';
    if (allow) allow.hidden = state !== 'intro' || !speechFacade;
    if (settings) settings.hidden = state !== 'denied' || !quickPlugin;
    announceSetup(state === 'denied'
      ? 'Voice access is off. You can type instead, open Settings, or leave it for now.'
      : state === 'unavailable'
        ? 'Voice capture is unavailable on this device. You can still type your thought.'
        : speechFacade
        ? 'Hearth will ask for microphone and speech recognition only after you continue.'
        : 'Voice capture is unavailable here. You can still type your thought.');
  }

  function showPermissionSheet({ state = 'intro', startWhenReady = false } = {}) {
    returnFocus = documentObject?.activeElement || null;
    startAfterPermission = !!startWhenReady;
    setSheetState(state);
    byId('overlay')?.classList.add('show');
    const sheet = byId('quickCaptureSheet');
    sheet?.classList.add('show');
    sheet?.setAttribute('aria-hidden', 'false');
    setBackgroundInert(true);
    schedule(() => byId('quickCaptureTitle')?.focus(), 0);
  }

  function closeSetup() {
    const sheet = byId('quickCaptureSheet');
    sheet?.classList.remove('show');
    sheet?.setAttribute('aria-hidden', 'true');
    byId('overlay')?.classList.remove('show');
    setBackgroundInert(false);
    startAfterPermission = false;
    if (returnFocus && documentObject?.contains(returnFocus)) schedule(() => returnFocus.focus(), 0);
    returnFocus = null;
  }

  /* Hearth has no tab to land on. The fire is presented over whatever the user was
     looking at. Typing is a way in on that same fire for when speaking is not available
     or not wanted, so the quick action never lands anywhere but the hearth. */
  function presentHearth() {
    // A configured realtime session uses the existing compact spark/status presentation
    // over the current screen. The full fire remains the explicit expanded state. Until
    // that transport and its separate consent are configured, preserve local capture.
    if (!agentAvailable()) globalObject.openHearth?.();
  }
  function presentTypedSurface() {
    globalObject.openHearthReview?.('day', null);
  }

  function startVisibleCapture({ navigate = true, localOnly = false } = {}) {
    const blocker = stopForPresentation();
    if (blocker) return blocker;
    if (navigate) presentHearth();
    schedule(() => {
      if (stopForPresentation()) return;
      if (agentAvailable()) {
        void globalObject.HearthAgent.start?.({ origin: localOnly ? 'external_quick_action' : 'quick_action' });
        return;
      }
      if (localOnly) globalObject.__hearthQuickCaptureLocalOnly = true;
      globalObject.hearthTap?.();
    }, 120);
    return { status: 'starting' };
  }

  async function permissionState() {
    if (!speechFacade?.permissionStatus) return { status: 'unavailable' };
    return speechFacade.permissionStatus();
  }

  async function open({ startWhenReady = false, authority = null, origin = 'in_app' } = {}) {
    if (startWhenReady && !isForegroundVisible()) return { status: 'waiting-for-foreground' };
    const blocker = stopForPresentation();
    if (blocker) return { status: blocker.status };
    if (origin === 'external') globalObject.go?.('home');
    presentHearth();
    if (!startWhenReady) return { status: 'opened' };
    if (authority !== trustedInvocation) return { status: 'opened-without-autostart' };
    if (agentActive()) {
      await globalObject.HearthAgent.stop?.({ reason: 'external_toggle' });
      return { status: 'agent-stopped' };
    }
    if (captureActive()) {
      globalObject.hearthReviewCaptureNow?.();
      return { status: 'reviewing' };
    }

    if (agentAvailable()) {
      return startVisibleCapture({ navigate: false, localOnly: origin === 'external' });
    }

    const permission = await permissionState();
    const permissionBlocker = stopForPresentation();
    if (permissionBlocker) return { status: permissionBlocker.status };
    if (permission.status === 'authorized') {
      return startVisibleCapture({ navigate: false, localOnly: true });
    }
    if (permission.status !== 'denied' && permission.status !== 'notDetermined') {
      // Voice genuinely isn't available here — there's no permission to ask for, so skip
      // the explanation sheet. The thought still needs somewhere to go, so the fire opens
      // its typed way in. The user stays at the hearth either way.
      globalObject.__hearthQuickCaptureLocalOnly = false;
      presentTypedSurface();
      return { status: 'unavailable' };
    }
    showPermissionSheet({
      state: permission.status === 'denied' ? 'denied' : 'intro',
      startWhenReady: true
    });
    return { status: 'permission-needed' };
  }

  async function processInvocation(invocation) {
    const token = String(invocation?.token || '');
    if (!isForegroundVisible() || !token || seenTokens.has(token)) return false;
    const pending = await quickPlugin?.getPendingInvocation?.().catch(() => null);
    if (!invocationIsCurrent(invocation, pending) || !rememberToken(token)) return false;
    try {
      await open({ startWhenReady: true, authority: trustedInvocation, origin: 'external' });
    } finally {
      await quickPlugin?.acknowledge?.({ token }).catch(() => {});
    }
    return true;
  }

  async function enableVoice() {
    if (!speechFacade?.requestPermissions) {
      setSheetState('unavailable');
      return { status: 'unavailable' };
    }
    announceSetup('Waiting for your choice…');
    let result;
    try { result = await speechFacade.requestPermissions(); }
    catch { result = { status: 'unavailable' }; }
    if (result?.status === 'authorized') {
      const shouldStart = startAfterPermission;
      closeSetup();
      if (shouldStart) startVisibleCapture({ localOnly: true });
      return result;
    }
    setSheetState(result?.status === 'denied' ? 'denied' : 'unavailable');
    return result;
  }

  function typeInstead() {
    globalObject.__hearthQuickCaptureLocalOnly = false;
    closeSetup();
    presentTypedSurface();
  }

  async function openSettings() {
    try { await quickPlugin?.openAppSettings?.(); }
    catch { announceSetup('Settings could not be opened. You can open Hearth in the Settings app.'); }
  }

  async function review() {
    return globalObject.hearthReviewCaptureNow?.();
  }

  function cancel() {
    globalObject.__hearthQuickCaptureLocalOnly = false;
    globalObject.hearthCancelCapture?.();
  }

  /* Hand a proposed person to the real add-person flow, prefilled. The user
     still reviews and saves — accepting a suggestion opens the form, it does
     not create anyone. */
  function openPersonDraft(proposal = {}) {
    const name = String(proposal.name || '').trim();
    if (!name) return false;
    if (typeof globalObject.openAddPerson !== 'function') return false;

    const details = (Array.isArray(proposal.details) ? proposal.details : [])
      .map(detail => String(detail || '').trim())
      .filter(Boolean);

    // A date Hearth could not resolve to a real calendar date is kept as a
    // note rather than dropped, so the user can correct it themselves.
    const dates = [];
    for (const date of Array.isArray(proposal.dates) ? proposal.dates : []) {
      const occasion = String(date?.occ || date?.occasion || '').trim();
      const when = String(date?.when || '').trim();
      if (!occasion) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(when)) {
        dates.push({ occ: occasion, when });
        continue;
      }
      const spoken = String(date?.spokenDate || '').trim();
      if (spoken) details.push(`${occasion}: ${spoken}`);
    }

    globalObject.closeHearthReview?.();
    globalObject.go?.('circle');
    schedule(() => {
      globalObject.openAddPerson({
        name,
        cat: proposal.groupKey || '',
        detail: details.join('. '),
        dates,
      });
      const heading = byId('addPersonSheet')?.querySelector('.sheet-name');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus();
      }
    }, 120);
    return true;
  }

  async function initialize() {
    const checkPending = async () => {
      if (!isForegroundVisible()) return false;
      const pending = await quickPlugin?.getPendingInvocation?.().catch(() => null);
      if (pending?.pending) {
        pendingRetryCount = 0;
        return processInvocation(pending);
      }
      if (pending?.foreground === false && pendingRetryCount < 8) {
        pendingRetryCount += 1;
        schedule(() => { void checkPending(); }, 150);
      }
      return false;
    };
    if (!listenersInstalled) {
      listenersInstalled = true;
      await quickPlugin?.addListener?.('quickCaptureRequested', processInvocation);
      documentObject?.addEventListener?.('visibilitychange', () => { if (isForegroundVisible()) void checkPending(); });
      globalObject?.addEventListener?.('focus', () => { void checkPending(); });
      documentObject?.addEventListener?.('keydown', event => {
        const sheet = byId('quickCaptureSheet');
        if (!sheet?.classList.contains('show')) return;
        if (event.key === 'Escape') {
          event.preventDefault?.();
          closeSetup();
          return;
        }
        if (event.key !== 'Tab') return;
        const focusable = [...(sheet.querySelectorAll?.('button:not([hidden]):not([disabled]), [href], input:not([hidden]):not([disabled]), [tabindex]:not([tabindex="-1"])') || [])]
          .filter(element => !element.hidden);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1);
        const title = byId('quickCaptureTitle');
        if (event.shiftKey && (documentObject.activeElement === first || documentObject.activeElement === title)) {
          event.preventDefault?.();
          last.focus?.();
        } else if (!event.shiftKey && documentObject.activeElement === last) {
          event.preventDefault?.();
          first.focus?.();
        }
      });
      byId('overlay')?.addEventListener?.('click', () => {
        if (byId('quickCaptureSheet')?.classList.contains('show')) closeSetup();
      });
    }
    return checkPending();
  }

  return {
    open,
    initialize,
    processInvocation,
    showPermissionSheet,
    closeSetup,
    enableVoice,
    typeInstead,
    openSettings,
    review,
    cancel,
    announceStatus,
    openPersonDraft
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const speechFacade = window.hearthSpeech || null;
  const quickPlugin = window.Capacitor?.Plugins?.HearthQuickCapture || null;
  const coordinator = createCaptureCoordinator({
    globalObject: window,
    documentObject: document,
    quickPlugin,
    speechFacade
  });
  window.HearthCapture = Object.freeze({
    showPermissionSheet: ({ state = 'intro' } = {}) => coordinator.showPermissionSheet({ state, startWhenReady: false }),
    closeSetup: coordinator.closeSetup,
    enableVoice: coordinator.enableVoice,
    typeInstead: coordinator.typeInstead,
    openSettings: coordinator.openSettings,
    review: coordinator.review,
    cancel: coordinator.cancel,
    announceStatus: coordinator.announceStatus,
    openPersonDraft: coordinator.openPersonDraft
  });
  void coordinator.initialize();
}

const HearthInstantCaptureFactory = { createCaptureCoordinator };
if (typeof module !== 'undefined' && module.exports) module.exports = HearthInstantCaptureFactory;
