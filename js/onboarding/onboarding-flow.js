/* The first meeting, start to finish, and the one guard that keeps the app out of the way
   until it is over.

   Nothing here renders anything. It owns three questions the two surfaces must not each
   answer for themselves:

   **Is onboarding happening at all?** One answer, read from `HearthOnboardingState`, which
   in turn keeps `hearth_has_onboarded` in step — so a user who finished the old onboarding
   months ago is never met by "Live more fully." on a Hearth full of their own people.

   **Where does it resume?** Derived from the durable flags, so an interrupted meeting comes
   back where it was rather than at the beginning. Someone who was three questions into
   telling Hearth about their life and had to answer the door does not have to do it again.

   **When does the app appear?** Once, at the end, without a completion screen. The boundary
   between "being met" and "using Hearth" is meant to be almost invisible: the fire settles,
   Tending is simply there, and nothing announces that a process has concluded. */
(function installOnboardingFlow(root, doc) {
  'use strict';
  if (!root || !doc) return;

  const state = () => root.HearthOnboardingState;
  const surface = () => root.HearthOnboardingSurface;
  const intro = () => root.HearthOnboardingIntro;
  const meeting = () => root.HearthOnboardingMeeting;
  const allowance = () => root.HearthUsageAllowance;

  const safe = (fn, fallback = undefined) => { try { return fn(); } catch (e) { console.warn('[Hearth onboarding]', e); return fallback; } };

  const isComplete = () => state()?.isComplete() !== false;

  /* Everything the app draws from stored state, redrawn once as it appears. The same set the
     old onboarding refreshed on hand-off — a Hearth that arrives showing a stale empty state
     looks like it lost what was just said. */
  function refreshApp() {
    safe(() => root.renderPeople?.());
    safe(() => root.renderTalesLibrary?.());
    safe(() => root.renderHearthEvening?.());
    safe(() => root.renderHearth?.());
    safe(() => root.renderCircle?.());
    const count = doc.getElementById('profCount');
    if (count && root.peopleCountLabel && root.activePeopleCount) count.textContent = root.peopleCountLabel(root.activePeopleCount());
  }

  function begin() {
    const flow = state();
    if (!flow || flow.isComplete()) return false;
    /* The free allowance for the first meeting, granted once however many times someone
       relaunches into it. Nothing is spent here — only a turn that actually reaches a model
       spends anything. */
    safe(() => allowance()?.grant({ reason: 'first_meeting' }));

    if (flow.phase() === flow.PHASE.MEETING) {
      /* Resuming after the hearth had already come up. The configuring screens are not shown
         again — that boundary was crossed, and crossing it twice would undo the one moment
         the sequence is built around. */
      doc.body.classList.add('onboarding-active');
      intro()?.hide();
      void meeting()?.enter({ resumed: true });
      return true;
    }
    intro()?.show(flow.phase());
    return true;
  }

  root.HearthOnboardingFlow = Object.freeze({
    begin,
    isComplete,

    /* "This one." The one transition in Hearth that is meant to be felt: the configuring
       screens dissolve while the hearth environment rises underneath them, and only then does
       the meeting begin. The flag is set first so a relaunch during the dissolve resumes into
       the meeting rather than back at the voice screen. */
    async enterMeeting() {
      const flow = state();
      flow?.mark('hearthActivated');
      surface().wakeAmbient();
      await intro()?.dissolve();
      await meeting()?.enter({ resumed: false });
    },

    /* The end. No screen says so. */
    finish() {
      const flow = state();
      flow?.mark('onboardingCompleted');
      meeting()?.leave();
      surface().settleAmbient();
      doc.body.classList.remove('onboarding-active');
      refreshApp();
      safe(() => root.go?.('home'));
    },

    /* Only for a device reset and for tests: puts Hearth back to never having been met. */
    reset() {
      state()?.reset();
      root.HearthSelf?.clear?.();
      root.HearthPersona?.clear?.();
      root.HearthUsageAllowance?.clear?.();
      meeting()?.leave();
      surface().settleAmbient();
      return true;
    }
  });

  /* Navigation stays shut until the meeting is over. Wrapped rather than replaced, so every
     other guard the app has layered onto `go` still runs afterwards. */
  const previousGo = root.go;
  if (typeof previousGo === 'function') {
    root.go = function goUnlessBeingMet(screen) {
      if (!isComplete()) { begin(); return undefined; }
      return previousGo.apply(this, arguments);
    };
  }

  /* Boot after the app has loaded its own state, so anything the first meeting refreshes at
     the end is refreshing something that exists. */
  function boot() { if (!isComplete()) begin(); }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => root.setTimeout(boot, 0));
  else root.setTimeout(boot, 0);
})(typeof window !== 'undefined' ? window : null, typeof document !== 'undefined' ? document : null);
