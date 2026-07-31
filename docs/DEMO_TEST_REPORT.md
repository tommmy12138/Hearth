# Hearth Demo Test Report

**Status:** Historical release evidence — not active test authority
**Candidate:** Original browser prototype plus reliability hardening  
**Demo date:** July 22, 2026  
**Last run:** July 17, 2026

## Verdict

The local browser candidate passes the automated demo-critical smoke suite at 320×568, 390×844, and 430×932 viewports. The release hardening did not modify `index.html` or `css/styles.css`; the approved visual baseline remains intact.

## Passing outcomes

- fresh-install onboarding and interrupted-draft restoration
- a usable empty-state route for adding the first person
- Hearth Gathering one-on-one composition
- person-scoped Tales memories
- explicit Keep consent before central Hearth writes anything
- exactly one authoritative memory write after consent
- duplicate group-plan prevention
- editable plans during Gathering finish review
- persistent “Not this week” behavior after reload
- zero horizontal overflow at all tested phone widths
- Light and Dark Mode without overflow
- Reduce Motion suppression of signature looping motion
- no captured browser runtime errors
- replacement-safe backup restoration

## Automated command

The smoke runner has no package or build dependency. It resolves the app relative to the repository and expects Chrome to be running with the DevTools protocol on port 9223. On macOS, start an isolated test browser with:

```bash
open -na "Google Chrome" --args --remote-debugging-port=9223 --user-data-dir=/tmp/hearth-smoke
```

Then run:

```bash
HEARTH_WIDTH=390 HEARTH_HEIGHT=844 node tests/browser-smoke.mjs
```

## Unverified at release

These require real-device or hosted-origin verification and are not release blockers for local development:

- run the happy-path script once in Safari on the actual demo iPhone
- confirm microphone permission and speech recognition in the chosen demo browser
- confirm browser notification permission/fallback behavior on the hosted origin
- confirm backup export and restore through the real mobile file picker
- verify the hosted URL, favicon/install behavior, and first-load font availability on cellular data

Contacts and Calendar were browser-context helpers rather than native integrations in this candidate. Their fallback copy was expected to remain understandable when the browser could not expose those capabilities.

## Recorded five-minute demo path

1. Complete onboarding with one person and one intention.
2. Open that person from My Folks and add a memory.
3. Use the central Hearth, mention that person, and choose Keep.
4. Start Hearth Gathering, make a one-on-one plan, and edit it in the finish review.
5. Show Tales, Light/Dark Mode, and the local backup control.
