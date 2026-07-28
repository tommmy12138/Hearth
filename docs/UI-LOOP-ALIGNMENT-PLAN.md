# Align Hearth's UI with its core loop

**Status:** Carried out 2026-07-27 — kept as the record of why
**Authority:** Work plan — does not override `docs/DEMO_BASELINE.md` or `docs/PRODUCT.md`
**Owner:** Hearth product owner
**Approved:** 2026-07-27

> **Done.** All three phases were executed. What shipped, and where each capability now lives, is
> recorded in `docs/FEATURE-MAP.md`; the decision itself is in `docs/DECISIONS.md` (2026-07-27,
> *the interface is arranged around the loop*). Verification: `node tests/browser-smoke.mjs` →
> 76/76 (65 original plus 11 new), `node --test tests/instant-capture*.mjs` → 22/22.
>
> **Two departures from the plan as written**, both recorded in `FEATURE-MAP.md`:
>
> 1. **The shadowed originals of `renderPeople` and `renderTalesLibrary` were kept.** The plan
>    listed them as dead. They are not: the boot sequence calls them before the later overrides are
>    installed, so they run on first paint. Verified by instrumenting all four named originals and
>    loading the app. `completePlan` and `renderHearthEveningLegend` never fired and were deleted.
> 2. **Unscoped "Add memory" opens Fireside** rather than only landing on the fire screen. The plan
>    asked for one destination; a request to write something down should reach a writing surface.
>
> One pre-existing bug was fixed in passing because the change made it prominent: the reduced-motion
> rule for `.hearth-evening-journey` was overridden by a later plain rule, so the Gathering's entry
> animation ignored Reduce Motion. It now runs on a full screen, so it is guarded.

> **Transferable brief.** This file is written to be picked up cold in a new session. It carries
> the diagnosis, the decisions already made, and the file references needed to execute. Read it
> top to bottom before touching code.
>
> Line numbers were accurate at the commit below and will drift as Phase 3 moves code. Trust the
> element ids, function names, and file names over the line numbers; re-grep before editing.
>
> **Repo state at time of writing:** branch `codex/hearth-core-loop-reliability`, HEAD `bbb3567`.
> Recent relevant commits: `6930568` (onboarding inverted — experience before scheduling),
> `ba1d5bf` (repositioned around mental load), `bbb3567` (fixed the voice→add-person handoff and
> the elapsed-time copy; deleted three dead layers).
>
> **Verification harness:** headless Chrome on CDP port 9223 plus `tests/browser-smoke.mjs`
> (65 checks) and `node --test tests/instant-capture*.mjs` (22 tests). Both must stay green.
> Start Chrome with:
> `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9223 --user-data-dir=<scratch>/chrome-profile --no-first-run about:blank`

---

## Context

Hearth's positioning and core loop were settled in `ba1d5bf`: **Notice → Hold → Surface → Show Up
→ Remember**, with Hold named as the stage the promise rests on. The UI was never rebuilt around
that loop — it grew screen by screen — so the five tabs and the five stages do not line up.

**The mismatch, precisely:**

| Loop stage | Where it lives today | Problem |
|---|---|---|
| **Notice** (capture) | The fire screen | No global affordance. The centre button *navigates* on tap one and only records on tap two ([js/app.js:1039-1040](../js/app.js#L1039-L1040)). Typed capture has **zero** entry points — nothing in `index.html` opens Fireside. |
| **Hold** (custody) | My Folks + Tales | Roughly fine. Deep paths: archiving a person is 5 taps and 3 nested sheets. |
| **Surface** (the Gathering) | A card inside the **Tales** tab ([index.html:112](../index.html#L112)) | The weekly centerpiece is filed under a library, alongside a search index and a person directory that duplicates My Folks. |
| **Show Up** | Tending | Roughly fine. Plan text can only be edited inside the Gathering's Finish stage. |
| **Remember** | The fire screen + Tales | Fire screen is doing Notice *and* Remember. |

Two further findings from the audit, both verified in code:

- **The app launches on the fire screen** — `go('insights')` at [js/app.js:3337](../js/app.js#L3337). A
  returning user with three open plans sees a dark room and a prompt instead of their plans.
- **Three complete sheets in `index.html` have no entry point at all**: `#reachPromptSheet`
  ([index.html:343](../index.html#L343)), `#eventSheet` ([index.html:487](../index.html#L487)), and the
  `#heCalendarExport` modal ([index.html:577](../index.html#L577)) — the last became unreachable when a
  later `renderPeople` override dropped the button that opened it.

**Intended outcome:** every stage of the loop has one obvious home; the weekly moment is not buried;
capture is one tap from anywhere; and a new user who finishes onboarding can find everything without
being taught.

## Decisions already made (owner, this session)

1. **The Gathering is entered from Tending.** Surface and Show Up are adjacent stages — the Gathering
   creates exactly what Tending holds. Tales becomes only a library.
2. **The centre button captures from anywhere**, one tap, with a visible "type instead" alongside it.
3. **Five tabs and the central spark stay** (`docs/DEMO_BASELINE.md`). Fix the mismatch by moving
   capabilities between and within tabs, not by changing the tab bar.
4. **The app launches on Tending.**

---

## Phase 1 — Settle the loop (docs, small)

The loop is already defined in `docs/PRODUCT.md`. The work is reconciliation: several documents still
describe a *different* loop, and three of them claim to be a source of truth.

- **`docs/product/v1-scope.md` §2** — the V1 objective is an 11-step loop with no capture-or-hold
  stage at the front. Rewrite against the five stages.
- **`docs/product/core-loop.md`** — four concrete stale points: §6 still says swipe right means
  *plan* (superseded by `docs/DECISIONS.md` 2026-07-20: right means *Show up*); §10 "Learn gently"
  reads as an active spec while §2 says none of it is built; line ~810 still calls it a seven-stage
  loop; and §§13-15 are numbered twice.
- **`docs/architecture/navigation.md`** — says to "avoid a central decorative action that obscures tab
  semantics," which directly contradicts the shipped spark that `DEMO_BASELINE.md` mandates
  preserving. Record decision 3 above and reconcile.
- **`docs/STATUS.md` / `docs/ROUTING.md`** — `core-loop.md`, `v1-scope.md`, and `navigation.md` each
  self-describe as "source of truth" while STATUS ranks them tier 5 and ROUTING never routes to any
  of them. Resolve explicitly; add a route for core-loop and for the new map from Phase 2.
- **No feature doc exists for capture** — no `docs/features/` entry covers Tell the Hearth, voice, or
  Quick Capture, though all ship. Add one, since Notice is stage one.

Record the IA decisions in `docs/DECISIONS.md` before any code moves — `DEMO_BASELINE.md` freezes the
current experience, so moving the Gathering entrance needs a written decision.

## Phase 2 — Map features to the loop (the missing artifact)

**There is no document anywhere that maps built code to features.**
`docs/audits/prototype-traceability-matrix.md` is the designated place and is 10 stub rows against
HTML files that no longer exist, every one marked `Acceptance evidence: Pending`.

Create **`docs/FEATURE-MAP.md`** — uppercase, so it ranks as current-product authority under
`STATUS.md` rather than as a planning import. One table, one row per capability:

| Capability | Loop stage | State | Lives at | Taps | Verdict |
|---|---|---|---|---|---|

- **State**: built / partial / not built / unreachable.
- **Lives at**: entry point with `file:line`.
- **Taps**: from launch, for an onboarded user.
- **Verdict**: keep / move / flatten / delete / build.

This table is the input to Phase 3 and the artifact that makes the work resumable. Source material
already gathered: the navigation audit in this session covers every entry point, tap count, orphan,
and duplicated-behaviour pair. Re-derive it against the code rather than trusting this file, since
Phase 3 will move things.

Expect roughly 70 rows. Known "not built" entries to include so they are visible rather than implied:
per-person frequency control, reason feedback, adaptive timing, contextual retrieval (all four are
the unbuilt "Learn" direction), and spontaneous mid-week surfacing.

## Phase 3 — Rework the UI (the real work)

Ordered so each step is independently shippable and testable.

### 3a. Launch on Tending
[js/app.js:3337](../js/app.js#L3337) `go('insights')` → `go('home')`. Confirm the onboarding hand-off
still routes to the Gathering ([js/app.js:5089-5090](../js/app.js#L5089-L5090)) and that the smoke
test's assumptions about the active screen still hold.

### 3b. Make the Gathering a presentation layer, entered from Tending
Today `#talesEvening` ([index.html:148](../index.html#L148)) is a sibling section *inside*
`#screen-tales`, toggled against `#talesDefault` by `openHearthEvening()`
([js/app.js:4470-4482](../js/app.js#L4470-L4482)). It has no route and can only be shown while the Tales
tab is active.

- Move `#talesEvening` out of `#screen-tales` to a top-level container so it presents over whatever
  screen the user was on, and returns them there. Id-based selectors and the `[data-stage]` CSS keep
  working; what changes is that it needs its own show/hide instead of inheriting the screen's.
- Put the entrance on Tending. `renderHearthEveningLegend()`
  ([js/app.js:4452-4468](../js/app.js#L4452-L4468)) already renders the card and its copy — re-mount it
  above the plan list in `#screen-home` ([index.html:39-50](../index.html#L39-L50)) instead of
  `#hearthEveningLegend` in Tales.
- Fix the return destination: the injected back button currently says "Back to Tales"
  ([js/app.js:4479](../js/app.js#L4479)) and `heCarryWarmthForward()` hard-codes `go('home')`
  ([js/app.js:6174-6178](../js/app.js#L6174-L6178)). Both should return to the entry screen.
- Relabel Tending's "Plan more" ([index.html:42](../index.html#L42)), which currently lands on the Tales
  library rather than the planner.

### 3c. Capture from anywhere
- `hearthTap()` ([js/app.js:1031-1116](../js/app.js#L1031-L1116)) returns early after `go('insights')`
  when called from another screen. Make it navigate **and** begin capture, so Notice is one tap from
  any tab. Keep the existing follow-up branch first — it is correct.
- Add a visible **"type instead"** on the fire screen that calls `openFireside('day', null)`
  directly. Fireside is currently unreachable except as a side effect of speaking, a follow-up, or
  `openTalesAddMemory` — typed capture is a first-class path and needs a button.
- The recording controls are `display:none` until `body.recording`
  ([css/styles.css:6402-6412](../css/styles.css#L6402-L6412)); confirm they still appear correctly when
  capture starts from a cold navigation.

### 3d. Resolve the orphans
- **Restore** the calendar-file export. `hearthOpenCalendarExport` and the audited `#heCalendarExport`
  modal are intact; only the button was lost. Re-add it to plan cards that carry a real timestamp,
  in the live `renderPeople` ([js/app.js:4232-4272](../js/app.js#L4232-L4272)) — not the shadowed
  original at [js/app.js:468](../js/app.js#L468), whose calendar affordance is the one that disappeared.
- **Delete** `#reachPromptSheet` + `openReachPrompt`/`chooseReach`/`remindLater` (superseded by the
  Show Up sheet's reach options) and `#eventSheet` + `openEventPlanner`/`saveEvent`/`checkEvent`/
  `renderEvents` (superseded by group plans in the Gathering).
- **Delete** the remaining dead symbols: `switchTale`, `hearthPlanGroup`, `hearthPlanPerson`,
  `showMoreIdeas`, `toggleSheetReach`, `saveCommit`, `syncCommitBtn`, `openNextGentleReminder`, and
  the shadowed originals of `renderPeople`, `renderTalesLibrary`, `renderHearthEveningLegend`, and
  `completePlan`.
- **Fix** Tales' "Add memory": [index.html:125](../index.html#L125) has a static `onclick="go('circle')"`
  that a runtime rewire ([js/app.js:6897-6900](../js/app.js#L6897-L6900)) replaces with a handler going
  to `go('insights')`. Two opposite destinations depending on a race. Pick one.

### 3e. Flatten what is buried
- **Archive / delete a person** is 5 taps behind three nested sheets (`#sheet` → `#editPersonSheet` →
  `#removePersonSheet`). Surface "Remove from Hearth" on the person sheet itself.
- **The Gathering day and time** live inside the Gathering's own Arrive stage
  ([js/app.js:4349-4365](../js/app.js#L4349-L4365)) — only findable by entering the ritual. Add the
  setting to You, reusing `updateHearthEveningSetting` ([js/app.js:1199](../js/app.js#L1199)).
- **Show Up from My Folks** is an unlabeled `→` icon ([js/app.js:655](../js/app.js#L655)). Give it a
  visible label.

### 3f. Make each surface explain itself
The owner asked for a wholesome experience "starting from onboarding." Onboarding itself was reworked
in `6930568` and should not be reopened. What is missing is what happens *after*: a user finishes the
first Gathering, lands on Tending with one plan, and has four other tabs they have never seen.

Do **not** add a tour or coach marks — `AGENTS.md` forbids them and the first-Gathering work already
established teaching one thing at a time, after the user acts. Instead make each tab's first-visit
empty state say what the surface is for, in the loop's own language. Tales already has six distinct
empty states ([js/app.js:6870-6890](../js/app.js#L6870-L6890)); audit them for consistency and write the
missing ones. Check `docs/COPY.md` first — the *name the load, never assign the blame* rule and the
ban on elapsed-time counts both apply.

---

## Files that will change

| File | Phases |
|---|---|
| `index.html` | 3b (move `#talesEvening`), 3c (type-instead button), 3d (delete two sheets), 3e |
| `js/app.js` | all of Phase 3 |
| `css/styles.css` | 3b (Gathering as a layer), 3d (remove styles for deleted sheets) |
| `docs/PRODUCT.md`, `docs/DECISIONS.md` | 1 |
| `docs/product/{v1-scope,core-loop}.md`, `docs/architecture/navigation.md`, `docs/STATUS.md`, `docs/ROUTING.md` | 1 |
| `docs/FEATURE-MAP.md` *(new)* | 2 |
| `docs/features/` *(new capture doc)* | 1 |
| `tests/browser-smoke.mjs` | 3 — several checks assume the current screen and the Tales-hosted Gathering |

**Do not edit** `www/` or `ios/App/App/public/` — Capacitor build copies. Run `npm run cap:sync`
before any device test.

## Verification

Run the app from the repo root at a 390×844 viewport with `localStorage.clear()` for a fresh install.

1. **Fresh install** → onboarding → first Gathering → lands on Tending. No console errors, no
   horizontal overflow.
2. **Relaunch as a returning user** → opens on Tending with plans visible.
3. **Gathering from Tending** → entrance is visible above the plan list; opening it presents over
   Tending; finishing and backing out both return to Tending, not Tales.
4. **Capture from every tab** → one tap on the spark starts capture from Tending, My Folks, Tales,
   and You. "Type instead" opens Fireside with a working save path.
5. **Tales is only a library** → no Gathering entrance; "Add memory" has one destination.
6. **Calendar export** → reachable from a timestamped plan on Tending; the review modal opens.
7. **Deleted orphans** → `openReachPrompt`, `openEventPlanner`, `switchTale` etc. are `undefined`;
   nothing in the DOM references them.
8. **Flattened paths** → archive/delete reachable in ≤3 taps; Gathering time settable from You.
9. **Regression sweep** → both themes, `prefers-reduced-motion`, 320px width, 22px root font, long
   names, and a second Gathering free of first-run behaviour.
10. `node tests/browser-smoke.mjs` → 65/65 (plus new checks for the moved Gathering and global
    capture). `node --test tests/instant-capture*.mjs` → 22/22.

Per `AGENTS.md`, this is a redesign of a demo-baseline surface: hearth-experience should review copy
and fidelity, and hearth-logic-qa should own steps 3, 4, and 9 before it is called done.

## Sequencing note

Phases 1 and 2 are cheap and make Phase 3 executable — do them first, but do not let them expand.
Phase 1 is reconciliation, not a rewrite of the planning tree. Phase 2 is one table.

The separate offer to collapse `app.js`'s duplicate override chains (59 functions defined more than
once, 102 redefinitions) is **explicitly deferred** by the owner and is not part of this work. Phase
3d removes some of those duplicates as a side effect of deleting dead code; that is the only overlap.
