const TRUSTED_SOURCE = 'appIntent';

function createCaptureCoordinator({
  globalObject,
  documentObject,
  quickPlugin,
  schedule = (fn, delay) => setTimeout(fn, delay)
}) {
  const seenTokens = new Map();
  const trustedInvocation = Symbol('trusted-native-invocation');
  const TOKEN_TTL_MS = 10 * 60 * 1000;
  const INVOCATION_MAX_AGE_MS = 5 * 60 * 1000;
  const FUTURE_SKEW_MS = 30 * 1000;
  const unavailableCopy = 'Hearth can’t open here. Nothing was sent.';
  let pendingRetryCount = 0;
  let listenersInstalled = false;

  const byId = id => documentObject?.getElementById(id);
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
    /* The first meeting is already a conversation with Hearth. Starting a second one over the
       top of it — which is exactly what the quick action would do — would leave two Hearths
       listening and the user talking to whichever one answered first. */
    if (visible(byId('hearthMeeting'))) return { status: 'blocked-onboarding', focus: byId('hearthMeetingHeading') };
    if (visible(byId('heCalendarExport'))) return { status: 'blocked-calendar-review', focus: byId('heCalendarExportTitle') };
    if (visible(byId('hearthCapture'))) return { status: 'review-visible', focus: byId('fsConfirmHeading') };
    const candidates = [
      'sheet', 'detailSheet', 'memorySheet', 'addSheet', 'editPersonSheet', 'groupSheet',
      'sparkSheet', 'chooseSheet', 'eventSheet', 'detectSheet', 'cropSheet',
      'reachPromptSheet', 'showUpSheet'
    ];
    const blocking = candidates.map(byId).find(visible);
    return blocking ? { status: 'blocked-presentation', focus: blocking.querySelector?.('[tabindex="-1"], button, input') } : null;
  }

  function announceStatus(message) {
    const status = byId('quickCaptureLiveStatus');
    if (status) status.textContent = message || '';
  }

  function announceUnavailable() {
    announceStatus(unavailableCopy);
    if (typeof globalObject.showToast === 'function') globalObject.showToast(unavailableCopy);
  }

  function stopForPresentation() {
    const blocker = presentationBlocker();
    if (!blocker) return null;
    announceStatus('Finish what is open before starting Hearth.');
    blocker.focus?.focus?.();
    return blocker;
  }

  /* "Tell Hearth" — from Siri, Shortcuts or the Action Button — opens the same conversation the
     center hearth does, over whatever the user was looking at, ready to speak or type. It does
     not open the microphone by itself: listening starts when the user holds the hearth. It used
     to start a realtime voice session instead, which no build ever configured, so all it could
     do was say that voice was unavailable.

     On a cold launch from Siri this can run before the conversation's own script has: it loads
     after this one, and the native calls above may answer first. So it waits for the page to
     finish loading before deciding there is nothing to open — and the request is acknowledged
     only after that, so it is never used up on a page that was not ready. */
  const pageLoaded = () => new Promise(resolve => {
    if (!documentObject || documentObject.readyState !== 'loading' || typeof documentObject.addEventListener !== 'function') { resolve(); return; }
    documentObject.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
  });

  async function openConversation(origin) {
    if (typeof globalObject.openHearthConversation !== 'function') await pageLoaded();
    const opened = typeof globalObject.openHearthConversation === 'function'
      && globalObject.openHearthConversation({ listen: false }) !== false;
    if (!opened) {
      announceUnavailable();
      return { status: 'unavailable', origin };
    }
    return { status: 'conversation-opened', origin };
  }

  async function open({ startWhenReady = false, authority = null, origin = 'in_app' } = {}) {
    if (startWhenReady && !isForegroundVisible()) return { status: 'waiting-for-foreground' };
    const blocker = stopForPresentation();
    if (blocker) return { status: blocker.status };
    if (!startWhenReady) return { status: 'ready' };
    if (authority !== trustedInvocation) return { status: 'ignored-untrusted-autostart' };
    return openConversation(origin === 'external' ? 'external_quick_action' : 'in_app_quick_action');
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

  /* Hand a proposed person to the real add-person flow, prefilled. The user
     still reviews and saves — accepting a suggestion opens the form, it does
     not create anyone. */
  function openPersonDraft(proposal = {}) {
    const name = String(proposal.name || '').trim();
    if (!name || typeof globalObject.openAddPerson !== 'function') return false;

    const details = (Array.isArray(proposal.details) ? proposal.details : [])
      .map(detail => String(detail || '').trim())
      .filter(Boolean);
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
        dates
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
    }
    return checkPending();
  }

  return { open, initialize, processInvocation, announceStatus, openPersonDraft };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const quickPlugin = window.Capacitor?.Plugins?.HearthQuickCapture || null;
  const coordinator = createCaptureCoordinator({
    globalObject: window,
    documentObject: document,
    quickPlugin
  });
  window.HearthCapture = Object.freeze({
    announceStatus: coordinator.announceStatus,
    openPersonDraft: coordinator.openPersonDraft
  });
  void coordinator.initialize();
}

const HearthInstantCaptureFactory = { createCaptureCoordinator };
if (typeof module !== 'undefined' && module.exports) module.exports = HearthInstantCaptureFactory;
