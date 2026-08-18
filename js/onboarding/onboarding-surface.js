/* The presentation rules the first meeting shares, in one place so no screen can quietly
   break one.

   Three things live here, and each of them is here because the alternative was the same hack
   copied into four views.

   ## The fade

   Every change of thought in the first meeting is the same cross-dissolve: the current
   content goes, there is a real pause, the next arrives. Not a slide, not a spring, not a
   page turn. One transition used everywhere is what makes the sequence read as one thought
   giving way to another rather than as navigation, and having exactly one implementation is
   what stops the timings drifting apart screen by screen. Under Reduce Motion it becomes an
   immediate swap that keeps the same pacing and order — the content still arrives when it
   would have, it simply does not travel.

   ## Focus, and the keyboard

   **Nothing here ever focuses a text field.** Not on arrival, not after a delay, not "just
   this once because the user obviously wants to type". A keyboard that appears because a
   screen appeared covers half of what the screen was trying to say and puts the user in a
   hurry they did not ask for. The field is focused when a finger lands on it, which is the
   moment somebody decided to write something.

   That is not the same as ignoring focus. When a screen changes, focus moves to its heading —
   a real element with `tabindex="-1"` — which is what the rest of Hearth already does for
   sheets. Someone using VoiceOver hears the new screen from its first line; someone using a
   keyboard is standing in the right place; and no software keyboard appears, because a
   heading is not a field. `focusHeading` is the only focus call in the first meeting, and it
   refuses to act on anything that could raise a keyboard, so the rule cannot be broken by
   passing it the wrong element.

   ## The hearth environment

   Waking and settling the ambient layer that already exists — `#hearthAmbient` and
   `spawnTendingEmber`, the same firelight the agent raises when it starts listening and the
   same embers the affirmation lifts. Nothing here draws anything: a second particle system
   for onboarding would be a competing answer to a question Hearth has already answered. */
(function installOnboardingSurface(root, doc, factory) {
  const api = factory(root, doc);
  if (root) root.HearthOnboardingSurface = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(
  typeof window !== 'undefined' ? window : null,
  typeof document !== 'undefined' ? document : null,
  function onboardingSurfaceFactory(root, doc) {
    'use strict';

    const script = () => root?.HearthOnboardingScript || null;

    const reducedMotion = () => {
      if (root?.HearthMotion?.reduced) return true;
      try { return !!root?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; }
      catch (e) { return false; }
    };

    const escapeText = value => String(value ?? '').replace(/[&<>"]/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
    }[character]));

    const timing = () => script()?.TIMING || { fadeOut: 420, fadeIn: 720, reducedMotionFade: 1 };

    /* A pause the caller can await. Collapses under Reduce Motion, where a deliberate wait
       with nothing visibly happening is indistinguishable from the app being slow. */
    const pause = ms => new Promise(resolve => {
      const wait = reducedMotion() ? Math.min(Number(ms) || 0, timing().reducedMotionFade || 1) : (Number(ms) || 0);
      root?.setTimeout ? root.setTimeout(resolve, wait) : setTimeout(resolve, wait);
    });

    /* The one transition. `mutate` replaces the content while the element is invisible, so the
       swap itself is never seen — which is the difference between a cross-dissolve and a
       flash of both states at once. */
    async function crossFade(element, mutate) {
      if (!element) { await Promise.resolve(mutate?.()); return; }
      const { fadeOut, fadeIn } = timing();
      if (reducedMotion()) {
        element.classList.remove('ob-fade-out', 'ob-fade-in');
        await Promise.resolve(mutate?.());
        return;
      }
      element.classList.remove('ob-fade-in');
      element.classList.add('ob-fade-out');
      await pause(fadeOut);
      await Promise.resolve(mutate?.());
      /* Settle the previous run before starting the next, in one synchronous block. With a
         paint between the two, the incoming content shows at full opacity for a frame before
         the animation snaps it back to transparent, and that reads as a second flash. */
      element.classList.remove('ob-fade-in');
      void element.offsetWidth;
      element.classList.remove('ob-fade-out');
      element.classList.add('ob-fade-in');
      await pause(fadeIn);
    }

    const FOCUSABLE_BY_KEYBOARD = /^(INPUT|TEXTAREA|SELECT)$/;

    /* The only focus call in the first meeting. Refuses anything that could raise a keyboard,
       so the no-autofocus rule is enforced by the helper rather than by everyone remembering
       it. Returns whether focus actually moved, so a caller can tell the difference between
       "put focus on the heading" and "silently did nothing". */
    function focusHeading(element) {
      if (!element || FOCUSABLE_BY_KEYBOARD.test(element.tagName || '')) return false;
      if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
      try { element.focus({ preventScroll: true }); } catch (e) { return false; }
      return doc?.activeElement === element;
    }

    /* Put the keyboard away and leave focus somewhere sensible. Called when a step is left and
       when an answer is submitted, so a keyboard never carries into a screen the user has not
       tapped a field on. */
    function dismissKeyboard() {
      const active = doc?.activeElement;
      if (active && FOCUSABLE_BY_KEYBOARD.test(active.tagName || '')) {
        try { active.blur(); } catch (e) {}
        return true;
      }
      return false;
    }

    /* ── The hearth environment ──────────────────────────────────────────
       The same layer, class and ember function the rest of Hearth uses. The interval matches
       the agent bridge's so an ambient raised by the first meeting and one raised by a
       listening session are the same fire at the same rhythm.

       It never puts the fire out from under a live session: if the agent is listening when the
       meeting settles, the layer is the agent's and stays up. */
    const AMBIENT_EMBER_INTERVAL_MS = 900;
    let emberTimer = null;
    let ambientRaisedHere = false;

    const ambientElement = () => doc?.getElementById('hearthAmbient') || null;

    function stopEmbers() {
      if (emberTimer === null) return;
      root?.clearInterval ? root.clearInterval(emberTimer) : clearInterval(emberTimer);
      emberTimer = null;
    }

    function riseEmber() {
      if (typeof root?.spawnTendingEmber === 'function') root.spawnTendingEmber();
    }

    function wakeAmbient() {
      const layer = ambientElement();
      if (!layer) return false;
      ambientRaisedHere = !layer.classList.contains('awake');
      layer.classList.add('awake');
      stopEmbers();
      /* Embers are decoration and never start under Reduce Motion — the firelight still
         arrives, it simply does not move. */
      if (reducedMotion() || typeof root?.setInterval !== 'function') return true;
      riseEmber();
      emberTimer = root.setInterval(riseEmber, AMBIENT_EMBER_INTERVAL_MS);
      return true;
    }

    function settleAmbient() {
      stopEmbers();
      const layer = ambientElement();
      if (!layer) return false;
      if (!ambientRaisedHere) return false;
      if (root?.HearthAgent?.isActive?.()) return false;
      layer.classList.remove('awake');
      ambientRaisedHere = false;
      return true;
    }

    const ambientAwake = () => !!ambientElement()?.classList.contains('awake');

    return Object.freeze({
      reducedMotion, escapeText, pause, crossFade,
      focusHeading, dismissKeyboard,
      wakeAmbient, settleAmbient, ambientAwake
    });
  }
);
