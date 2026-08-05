/* Calendar permission, in one place.

   Hearth needs full access to read a calendar at all — Apple does not offer a read-only
   grant that also returns event detail — so the permission Hearth asks for is wider than
   what Hearth does with it. That gap is the reason this service exists rather than a
   `requestAccess()` scattered through the app: the ask has to be explained before iOS
   shows its own sheet, and it must only happen at the moment the user reaches for
   something that needs it.

   Permission can also disappear between launches. Nothing here caches a grant; every
   answer is asked for fresh, so a revoked permission surfaces as a state Hearth can
   explain instead of a write that silently fails. */
(function installCalendarAuthorization(root, factory) {
  const api = factory();
  if (root) root.HearthCalendarAuthorization = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function authorizationFactory() {
  'use strict';

  const STATUS = Object.freeze({
    UNAVAILABLE: 'unavailable',   // no adapter — a browser, or an unsupported build
    NOT_REQUESTED: 'notRequested',
    GRANTED: 'granted',
    WRITE_ONLY: 'writeOnly',      // can add events, cannot read the week
    DENIED: 'denied',
    RESTRICTED: 'restricted'      // policy, not choice; asking again will not help
  });
  // The states where reading the week is possible. Write-only cannot answer "is this free".
  const CAN_READ = Object.freeze([STATUS.GRANTED]);
  const CAN_WRITE = Object.freeze([STATUS.GRANTED, STATUS.WRITE_ONLY]);

  function normalizeStatus(raw) {
    const value = String(raw && (raw.result ?? raw.status ?? raw) || '').toLowerCase();
    if (value === 'granted' || value === 'authorized' || value === 'full') return STATUS.GRANTED;
    if (value === 'writeonly' || value === 'write_only') return STATUS.WRITE_ONLY;
    if (value === 'denied') return STATUS.DENIED;
    if (value === 'restricted') return STATUS.RESTRICTED;
    if (value === 'prompt' || value === 'notdetermined' || value === 'not_determined' || value === '') return STATUS.NOT_REQUESTED;
    return STATUS.NOT_REQUESTED;
  }

  function createCalendarAuthorizationService({ getPlugin, onStatusChange = null } = {}) {
    if (typeof getPlugin !== 'function') throw new Error('createCalendarAuthorizationService requires getPlugin');
    let lastStatus = null;

    function announce(status) {
      if (status !== lastStatus) {
        lastStatus = status;
        if (typeof onStatusChange === 'function') { try { onStatusChange(status); } catch (e) {} }
      }
      return status;
    }

    async function status() {
      const plugin = getPlugin();
      if (!plugin) return announce(STATUS.UNAVAILABLE);
      try {
        if (typeof plugin.checkPermission === 'function') {
          const r = await plugin.checkPermission({ scope: 'writeCalendar' });
          const write = normalizeStatus(r);
          const read = typeof plugin.checkPermission === 'function'
            ? normalizeStatus(await plugin.checkPermission({ scope: 'readCalendar' }))
            : write;
          if (read === STATUS.GRANTED) return announce(STATUS.GRANTED);
          if (write === STATUS.GRANTED) return announce(STATUS.WRITE_ONLY);
          return announce(read === STATUS.NOT_REQUESTED ? write : read);
        }
        if (typeof plugin.checkAllPermissions === 'function') {
          return announce(normalizeStatus(await plugin.checkAllPermissions()));
        }
      } catch (e) { /* an unreadable permission is not a granted one */ }
      return announce(STATUS.NOT_REQUESTED);
    }

    /* Only ever called after Hearth has explained, in its own words, why it is asking.
       `explain` is supplied by the caller and must resolve true before iOS is involved;
       a false answer leaves the permission untouched rather than recording a refusal. */
    async function request({ explain = null } = {}) {
      const plugin = getPlugin();
      if (!plugin) return announce(STATUS.UNAVAILABLE);
      const current = await status();
      if (current === STATUS.GRANTED) return current;
      if (current === STATUS.RESTRICTED) return current; // asking again cannot change this
      if (typeof explain === 'function') {
        let agreed = false;
        try { agreed = await explain(); } catch (e) { agreed = false; }
        if (!agreed) return current;
      }
      try {
        if (typeof plugin.requestFullCalendarAccess === 'function') {
          announce(normalizeStatus(await plugin.requestFullCalendarAccess()));
          return status(); // re-read rather than trust the request's own answer
        }
        if (typeof plugin.requestAllPermissions === 'function') {
          announce(normalizeStatus(await plugin.requestAllPermissions()));
          return status();
        }
      } catch (e) { /* fall through to the honest current state */ }
      return status();
    }

    const canRead = async () => CAN_READ.includes(await status());
    const canWrite = async () => CAN_WRITE.includes(await status());

    return Object.freeze({ status, request, canRead, canWrite, STATUS });
  }

  return Object.freeze({ STATUS, CAN_READ, CAN_WRITE, normalizeStatus, createCalendarAuthorizationService });
});
