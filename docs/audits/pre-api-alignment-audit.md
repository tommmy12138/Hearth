# Pre-API Product Alignment Audit

**Date:** 2026-08-19
**Scope:** The whole repository — architecture, product flows, navigation, screens, design language, copy, feature set, onboarding, notifications, calendar, memory, agent entry points, settings, permissions, empty/loading/error states, data models, internal terminology, and all 70 Markdown documents.
**Method:** Implementation inspection first, documentation second. Every conclusion is traced to a file. No product code, documentation, or configuration was changed.
**Branch:** `codex/hearth-core-loop-reliability` at `4802173`
**Verification:** 400 of 420 node tests pass (20 skip for want of a credential), 0 fail. The browser smoke test did **not** run — no Chrome was listening on `HEARTH_CDP`.

**Gate: READY AFTER P0 FIXES.** Five bounded defects, none architectural. §14 lists them.

> **Closed 2026-08-19.** All five P0 items and the P1 items were implemented in the fix pass that followed this audit. See `docs/DECISIONS.md`, 2026-08-19 (six entries), and `docs/CHANGELOG.md`. This document is kept as the record of what was found; it is not a description of the current product. `docs/FEATURE-MAP.md` and `docs/STATUS.md` are.

---

## How to read this document

Claims are marked:

- **OBSERVED** — what exists, verified in the code
- **INTERPRETATION** — why it may be a problem
- **RECOMMENDATION** — what should change

A recommendation is never written as though it is implemented. Severity uses the repository's own scale plus the brief's P0–P3 ordering:

- **P0** — must resolve before API testing
- **P1** — strongly recommended before API testing
- **P2** — can resolve during API testing
- **P3** — future polish

---

## 1. Executive assessment

### Overall alignment: 72 / 100

The audit brief anticipates a product built around an older model of Hearth, with documentation that would quietly rebuild it. **That is not what is in this repository.**

**What is already right is substantial.** `docs/VISION.md` and `docs/architecture/life-model.md` were written on 2026-08-16 and already define Hearth as a persistent personal life intelligence, with a three-register discipline (CURRENT / DIRECTION / FUTURE) stricter than most production codebases manage. The onboarding shipped on 2026-08-18 already opens on *"Live more fully"*, already lets the user name their Hearth, already ends on *"So — what's on your mind right now?"*, and already offers permissions conversationally rather than as a wall. The architecture the brief asks for in Part VII — canonical data, a tool boundary, context on demand, agency tiers — is built, tested, and honestly documented. Several things the brief asks to check for are things this repository already forbids in writing and enforces in a kernel.

**What costs it the other 28 points** is not conceptual. It is three specific things:

1. **The newest capability is invisible.** Life context — the store holding everything Hearth is told in conversation — is written by the agent, read by the agent, and displayed to nobody. The one element that renders it carries `display:none` and has since the first prototype commit. Three documents state it is visible on the person page. It is not.

2. **The backup no longer backs up Hearth.** `HEARTH_KEYS` was not updated when the domain modules landed. Life context, occurrences, calendar links, the user's own record and their Hearth's name are all excluded from export, from the native crash mirror, and from the clear-before-restore — which additionally means restoring a backup silently grafts the previous device's interaction history onto the restored people, by integer id.

3. **The surfaces still express the older loop.** Tending renders open plans and nothing else. There is no Now / Soon / Ahead / Behind, no upcoming dates, no commitments due, no calendar. It answers *"what plans are open?"*, not *"what deserves my attention?"* That is a legitimate product decision the owner has not yet been asked to make — but it will start mattering the moment a model can propose things Tending has nowhere to hold.

Documentation accuracy has also slipped from excellent to merely good: the last three commits — the entire first-meeting rebuild, the identity registry, the You rows — updated **zero** documentation files. `docs/FEATURE-MAP.md`, which the repository's own rules name as the only evidence a behavior exists, was last reviewed on 2026-07-28 and now describes an onboarding flow that has been deleted.

None of the P0 items is a redesign. All five are small, and four of them are the difference between an API test that measures the model and one that measures a broken surface.

---

## 2. Product alignment scorecard

| Category | Score | Why (every score below 8 explained) |
|---|---:|---|
| Vision alignment | 9 | Canonical and current. Held back only by `PRODUCT.md`'s feature tests, still eight relationship questions — a life-domain feature fails them all. |
| Feature hierarchy | **6** | Four tabs of roughly equal weight. Tales is a full tab; what Hearth was told has no surface at all. The hierarchy reflects the loop's five stages, not what deserves attention. |
| Navigation | **7** | Four tabs plus a persistent hearth control on its own layer is the right shape. Gathering-as-layer and calendar-as-sheet are correct. `HE_SCREEN_NAMES` still names an `insights` screen that no longer exists. |
| Page architecture | **6** | The person sheet writes to five hidden compatibility elements on every open. Tending has one job where it should have two or three. |
| Design language | 8 | Coherent, warm, genuinely non-corporate; Dynamic Type properly plumbed. Seven parallel modal systems and ~100 CSS rules under 11px keep it from 9. |
| Product language | 8 | `COPY.md` is the strongest document in the repo and shipped copy largely honours it. Deductions for dead copy that violates it and one poetic Gathering line. |
| Onboarding | 9 | Already the onboarding the brief describes, shipped the day before this audit. Only gap: no guided tour, and no people are added. |
| Relationship model | 8 | Identity registry / person lifecycle separation is excellent and recent. Vestigial `intent`, `warmth`, `why` fields remain on the person record. |
| Calendar model | 9 | Genuinely a shared layer, not an export. Contextual sheet, conflict states, external-deletion tracking. Unverified on a physical device, and honestly labelled as such. |
| Memory model | **6** | Memories are canonical and Tales is well built. But three stores now hold "things about a person" and only two are ever displayed; no photo-after-the-fact path from conversation. |
| Agent readiness | 8 | 37 typed tools, kernel-enforced policy, confirmation tokens never reach the model, receipts not prose, a 19-scenario live eval suite waiting on a credential. Held back by the invisible-context defect. |
| Notification architecture | **5** | Condition → queue → cap, with no judgment step — accurately documented as such. Not actionable from the notification. The Tending follow-up asks "How did it go?" about promises that have not come due. |
| Data model coherence | **5** | 47 storage keys; 9 documented in the Life Model table; 27 backed up, including two dead ones, excluding five canonical ones. Restore does not clear what it does not replace. |
| Documentation accuracy | **6** | Excellent structure, three weeks stale at the edges. Feature map predates four major commits; tool counts, model id, and the store table all disagree with the code. |
| API readiness | **7** | The rig is real: credential-holding proxy, invariant capture, repeated runs, failure taxonomy. What is missing is the ability to *see* what the model wrote, and a settings path that names a model id that exists. |

---

## 3. Current product map

How the application actually works today, derived from the code rather than the specifications.

```text
Hearth (browser prototype, Capacitor 8.4.2 shell)
│
├── FIRST MEETING  ← launches here until complete; blocks go()
│   ├── 4 quiet screens: "Live more fully" → your name → how I should be → my voice
│   └── the meeting: greeting · naming (Andie is lore) · "tell me about you"
│       ├── ≤2 follow-ups, skipped if already covered   → hearth_self_v1
│       ├── "That's plenty for now."
│       └── permission offers in conversation: notifications, calendar
│           (Contacts and photos are never offered here)
│
├── TENDING  (tab 1, launch screen)
│   ├── Calendar button ─────────► calendar sheet (whole screen, returns you exactly back)
│   ├── Gathering entrance card
│   ├── ONE open commitment, as "How did it go with X?"   ← ignores kind and dueAt
│   ├── plan card (hero) + "Also this week" rows
│   │   └── Reach out · Cancel · How'd it go? · It didn't happen
│   └── nothing else: no dates, no commitments list, no week, no life context
│
├── MY FOLKS  (tab 2)
│   ├── Add someone · Create group · search across name/group/details
│   ├── grouped by category, archived section below
│   └── person sheet
│       ├── book cover: name · state pill · Show up · "What Hearth remembers"
│       │   └── intent line + upcoming date + ≤2 typed details + ≤1 date  (slice(0,4))
│       ├── #details  — dates, typed details, AND everything Hearth was told
│       │   display:none since the first commit. Nobody has ever seen it.
│       ├── #sheetGoal — "Your goal with X"  · display:none
│       ├── plan history · recent threads preview
│       └── Edit profile → typed details and dates only (no life context)
│
├── TALES  (tab 3)
│   └── hero + search + 4 tabs: People · Recent · Groups · Shared
│
├── YOU  (tab 4)
│   ├── Connected: Calendar toggle · Contacts access
│   ├── Weekly Gathering day/time · Gentle reminders
│   ├── Data & Intelligence: Back up (omits 5 canonical stores) · Restore ·
│   │   Hearth intelligence · Talking with Hearth (hidden: no transport) ·
│   │   Writing to Hearth (hidden until an endpoint is set) · Feedback
│   └── Appearance · Reset Hearth · About
│
├── HEARTH GATHERING  (layer over the entry screen, returns there)
│   └── Arrive → Look back → Plan forward (swipe queue) → Finish
│
├── THE HEARTH  (own layer, survives every sheet)
│   └── hold to talk → realtime agent  — no transport configured; says so, opens nothing
│
└── UNDERNEATH
    ├── js/commands/      one command layer; every mutation, tap or agent
    ├── js/domain/        occurrence · calendar-link · life-context · commitment ·
    │                     identity-registry · person-lifecycle · person-identity ·
    │                     plan-bridge · self-model
    ├── js/calendar/      authorization · event-repository · sync-coordinator · surface
    ├── js/agent/         kernel (37 tools, 4 policy tiers) · intelligence-runtime ·
    │                     instructions+whitelist · entity-resolver · working-set · traces
    ├── js/integrations/  openai-responses (only file that knows a provider exists) ·
    │                     apple-contacts-provider · conversation surface · realtime
    └── js/app.js         11,916 lines, cascade-dependent, 29 duplicated symbols
```

---

## 4. Intended product map

The Hearth defined by the brief, drawn the same way. `✓` built · `△` partial or misplaced · `+` missing.

```text
Hearth — a persistent personal life intelligence
│
├── FIRST MEETING                                        ✓ already built
│   └── + optional guided tour at the end                + missing
│       + "who makes up your world?" may promote people  + decision needed
│
├── HOME — "What deserves my attention?"                 △ Tending is plan-only today
│   ├── NOW      today's commitment · a plan starting · something time-critical
│   ├── SOON     this week: dates approaching, promises due, a person on your mind
│   ├── AHEAD    later this month, held quietly
│   └── BEHIND   what happened, and what is worth keeping from it
│       (each row a projection of the Life Model, not a screen with its own data)
│
├── PEOPLE — My Folks + person pages                     ✓ mostly built
│   └── person page must show, and let the user correct:
│       what Hearth was told · when contact happened ·   △ stored, never displayed
│       what is owed · plans · memories                  △ partial
│
├── TIME — the calendar, contextual                      ✓ built, correctly scoped
│
├── GATHERING — look back / look ahead / plan / act      ✓ built
│
├── MEMORY — Tales, Memory Books, Group Memory           ✓ built
│   ├── + capture from conversation, incl. "add photos?" + missing
│   └── + Year Wrapped                                   + later roadmap
│
├── THE AGENT — voice-first, not voice-only              ✓ architecture built
│   ├── voice (realtime)                                 △ harness only, no transport
│   ├── typed conversation                               ✓ built (dev surface)
│   ├── notification actions                             + missing
│   └── contextual in-app prompts                        + missing
│
├── PROACTIVITY                                          + not built, deliberately
│   └── Life Model → notice → reason → decide IF anything
│       should happen → choose channel (silence is an output)
│
└── THE LIFE MODEL — one truth, many projections
    ├── people · relationships · events · plans · commitments ·
    │   memories · facts · preferences · the user themselves
    ├── provenance · confidence · correction · temporal state
    └── exportable in full, restorable without collision  △ five stores excluded today
```

**The one structural difference.** Today's map is organised by *stage of the relationship loop* — notice, hold, surface, show up, remember — with one tab per stage. The intended map is organised by *time horizon and domain*, with every surface a projection of one model. Both are defensible. The brief asks for the second. Choosing is a product decision, not an engineering one, and it is the largest open question in this audit.

---

## 5. Gap analysis

| Area | Current | Intended | Gap | Severity | Recommendation |
|---|---|---|---|---|---|
| What Hearth was told | Written to `hearth_life_context_v1`; rendered only into `#details`, which is `display:none` | Visible and correctable on the person page | Write-only store. No user can see, doubt, or fix it | **P0** | Render into the book cover; add a correction affordance |
| Backup / restore | `HEARTH_KEYS` = 27 keys; excludes life context, occurrences, calendar links, self, persona | "Everything the user told Hearth… still exportable in a backup" | Export loses it; mirror loses it; restore does not clear it, so ids collide | **P0** | Add the keys; audit the list against `resetState`, which is complete |
| Commitments in Tending | Oldest open commitment, asked as "How did it go with X?" | A promise is surfaced as owed, not as concluded | `kind` and `dueAt` both ignored by the only reader | **P0** | Branch the card on kind; sort by `dueAt`; never ask about a future promise |
| iOS permission strings | Calendar description: "it never adds, changes, or shares anything on your calendar" | Say what actually happens, in the user's terms | False since 2026-08-04. It is the full-access prompt | **P0** | Rewrite both calendar strings and the Contacts string |
| Configured model id | Code + `AI.md`: `gpt-5.6-terra`. STATUS / DECISIONS / integration record: `gpt-5.6` | One answer, everywhere | A bare family name is a 400 on every request; the calibration audit says so | **P0** | Correct the three stale docs before anyone configures from them |
| Feature map accuracy | Last reviewed 2026-07-28; describes the deleted onboarding; tool counts 34/20 | "The only evidence a behavior exists" | Four major commits unrecorded; three docs cite old tool counts | P1 | Regenerate against HEAD; add first-meeting and identity rows |
| Home surface | Open plans only; "Also this week" | Now / Soon / Ahead / Behind over the whole Life Model | Dates, commitments, calendar and context have no home-screen presence | P1 | Owner decision first; then one horizon at a time, each a projection |
| Onboarding spec | `features/onboarding.md` recommends: welcome → add a person → context → permission | Describe the flow that ships | An agent asked to improve onboarding rebuilds the deleted one | P1 | Mark superseded; point at `js/onboarding/onboarding-script.js` |
| Life context → attention | `recordedDetail()` reads memories and `p.details` only | What Hearth was told informs what it surfaces | Conversation cannot influence the Gathering's reason line | P1 | Add life context as a source; keep quoting, never interpreting |
| Person record vestiges | `intent` (unsettable), `warmth` (never read), `why` (canned) | One canonical person shape | Dead branches; `INTENTS.deepen` is unreachable and alters cadence | P1 | Remove, or give `intent` a writer and two distinct labels |
| Gamification remnant | `HEARTH_STAGES` — four tiers by people tended and memories per month | Hearth does not gamify care | Dead code, but revivable and directly contrary to doctrine | P1 | Delete `HEARTH_STAGES`, `hearthStage`, `checkHearthMilestone` |
| Notification actions | Tap opens a screen; no action buttons | "Reach out now" / "Plan something" from the notification | Every nudge costs a full app entry | P2 | Native categories once notifications are device-verified |
| Persona in the instruction | `withPersona()` evaluated once at bridge install | A rename takes effect on the next sentence | Stale for the session in which the Hearth was named | P2 | Make `instructions` a function the runtime calls per turn |
| Durable observability | Turn trace in memory, dies with the tab | Support a bad answer reported the next day | `dev-trace-store` exists, disabled by default, never enabled | P2 | Enable for the API-testing build only, with the documented redaction |
| Memory from conversation | Agent can create a Memory; no follow-up path | "Want to add a few photos from tonight?" | Photos are only attachable from a completed plan | P3 | After proactivity exists; it needs a moment to speak into |
| Year Wrapped | Absent | An annual memory artifact | Nothing blocks it; occurrences and memories both carry dates | P3 | Later. Architecture does not prevent it |

---

## 6. Screen audit

| Screen | Purpose today | Alignment | Problems | Proposed direction |
|---|---|---|---|---|
| **Opening** (first meeting, screen 1) | "Live more fully" + one supporting line | Aligned | None | Keep exactly |
| **Name / manner / voice** | Three quiet configuration screens | Aligned | Voice sample is the device speaking; correctly disclosed | Keep |
| **The meeting** | Greeting, naming, "tell me about you", permission offers | Aligned | No people are created; no guided tour | Confirm both are intended. A tour is optional per the brief |
| **Tending** (home) | Open plans, one focused; one commitment question; Gathering entrance | Partial | Answers "what plans are open", not "what deserves attention". The commitment card asks the wrong question for three of four kinds | Fix the commitment card now; decide the time-horizon question separately |
| **My Folks** | People by category, search, groups, archive | Aligned | Category vs. group distinction is subtle but explained in place | Keep |
| **Person sheet** | Book cover, remembered details, plan history, recent threads | **Misaligned** | Life context invisible. "Your goal with X" and the old head write to hidden nodes. Cover caps at 4 rows, so ≤2 typed details survive | Make what Hearth was told the primary content of "What Hearth remembers"; delete the hidden compatibility nodes |
| **Edit person** | Name, category, typed details, dates | Partial | No path to correct anything the agent kept | Add life-context rows with a correct/remove action |
| **Tales** | Memory library: People, Recent, Groups, Shared | Aligned | Intro copy is the most ornamental in the product | Keep; tighten one line |
| **Memory Book** | A person's kept moments | Aligned | None — the interpretive "care frame" was correctly removed | Keep |
| **Hearth Gathering** | Arrive → Look back → Plan forward → Finish, as a layer | Aligned | Reads as reflection, not administration. Entrance copy slightly poetic | Keep. Answers Scenario I correctly |
| **Calendar sheet** | Whole-screen day; inspect from Tending, choose from a Gathering | Aligned | Not device-verified; writes gated off for the agent | Keep. This is the model the brief asks for |
| **Show Up sheet** | Reach out, or make time together | Aligned | None | Keep |
| **Writing to Hearth** | Typed conversation; held actions; "What Hearth actually did" panel | Aligned | Deliberately plain; endpoint set through a `prompt()` | Keep for API testing. Delete when voice ships, as planned |
| **You** | Connected · Gathering · Reminders · Data & Intelligence · Appearance · Reset | Partial | Backup row promises "everything" and omits five stores. Three conversation rows for one feature | Fix the backup; keep the three-state row pattern — it is honest |
| **Contacts access sheet** | Explains what is read before iOS asks | Aligned | The system-level string still describes a retired bulk import | Align `Info.plist` with the sheet |
| **Realtime consent sheet** | Versioned consent before any audio | Aligned | Unreachable — no transport configured | Keep |
| **Empty states** | Tending, My Folks, all four Tales panels, person details | Aligned | None. Each says what the space becomes and offers one step | Keep — this is a strength |
| **Error states** | Model failures named by reason; calendar receipts report what actually happened | Aligned | None found | Keep |
| **Loading states** | "Thinking…" on send; contacts read has a slow notice and a 25s limit | Partial | No loading state for calendar reads or the first Gathering render | Low priority |

---

## 7. Feature audit

| Feature | Classification | Keep/Change/Remove | Reason |
|---|---|---|---|
| First meeting (4 screens + conversation) | CORE | Keep | Already the onboarding the brief describes. Strongest recent work in the repo. |
| Life context store | CORE | Change | The store is right. It needs a reader that is not the model. |
| Command layer | CORE | Keep | Every mutation passes through it, tap or agent. Fails closed with no confirmer. |
| Agent kernel + 37 typed tools | CORE | Keep | Schema validation, four policy tiers, revision checks, confirmation held from the model. |
| Intelligence runtime | CORE | Keep | One loop for text now and voice later. Receipts, not prose. |
| Identity registry / person lifecycle | CORE | Keep | Contacts is a provider, not the identity system. Promotion is the only crossing. |
| Two-way Apple Calendar | CORE | Keep | One shared layer with conflict states and external-deletion tracking. |
| Occurrences (plans + interactions) | CORE | Keep | Answers "when did I last see Ryan" deterministically. Add to backup. |
| Commitments | CORE | Change | The store gained `kind` and `dueAt`; the Tending reader was never taught either. |
| Hearth Gathering | CORE | Keep | Look back / plan forward is exactly the brief's §14 sequence. |
| Tales & Memory Books | CORE | Keep | Emotional rather than analytical. No counts, no ratings. |
| Backup / restore | CORE | Change | Key list three passes out of date; restore does not clear what it does not replace. |
| Gentle reminders | SUPPORTING | Change | Cap, quiet hours and spacing are good. No judgment step, no notification actions. |
| Groups & Group Memory | SUPPORTING | Keep | Private, explicit membership, distinct from categories. |
| Local calendar file export | SUPPORTING | Keep | Kept alongside the write path by a 2026-07-22 decision; still the only path without EventKit. |
| Optional written reflections | SUPPORTING | Keep | Self-hosted, off by default, softens wording on an already-saved card. Nothing depends on it. |
| Feedback | SUPPORTING | Keep | Local, no endpoint, carries only the words. |
| Detail dictation (`toggleDetailVoice`) | SUPPORTING | Keep | The one surviving on-device speech path; correctly not a conversational route. |
| Writing to Hearth surface | FUTURE | Keep until voice | A development surface by design; the file says so and says it can be deleted. |
| Realtime agent | FUTURE | Keep | Harness closed and tested; no transport. Intended resting state. |
| Conversational calendar writes | FUTURE | Keep gated | Held on `hearth_calendar_device_verified_v1`. Correct call. |
| `HEARTH_STAGES` / `checkHearthMilestone` | LEGACY | **Remove** | Four progression tiers keyed to people tended and memories per month. Gamification, and never called. |
| `person.intent` + `INTENTS` | LEGACY | **Remove or fix** | No UI writes it; `maintain` and `deepen` both display "Keep close"; `deepen` silently shortens cadence and is unreachable. |
| `person.warmth` | LEGACY | **Remove** | Set to `1` at creation, read nowhere. A relationship-warmth score by name. |
| `person.why` | LEGACY | **Remove** | Canned at all four creation sites, no editor. Already removed from the reason line for printing "Imported from Contacts." |
| `daysLabel()` | LEGACY | **Remove** | Returns "5 days ago". Never called — but exactly the trap `COPY.md` records having been caught once already. |
| `#sheetGoal` "Your goal with X" | LEGACY | **Remove** | Objective language on a person page, written every open, permanently hidden. |
| `chips` in `hearthPriorityCandidates` | LEGACY | **Remove** | Builds "Timely / Weight / Closeness" labels. Computed, never rendered — correctly, since they expose the score. |
| `HE_SCREEN_NAMES.insights` | LEGACY | **Remove** | Names a screen deleted long ago. |
| `hearth_onboarding_draft_v1`, `hearth_stage_seen` | LEGACY | **Remove** | Dead keys, still cleared and still backed up. |
| Person-page head (`sheet-compat-hidden`) | DUPLICATE | Merge | The book cover replaced it; `openPerson` still writes name, meta, avatar, ring and initials into it every time. |
| Shadowed `renderPeople` / `renderTalesLibrary` | DUPLICATE | **Keep** | Deliberate: the originals run at boot before the overrides install. Documented and verified. |

---

## 8. Copy audit

**OBSERVED.** A repository-wide search for the forbidden vocabulary — *overdue, streak, neglected, falling behind, needs attention, score, optimize, engagement, relationship health, contact management, CRM* — returns **no hits in any user-facing string**. Three hits exist, all inside code comments explaining why the thing was avoided. Elapsed time never reaches the user as a number: every caller of `daysSinceContact` either scores with it or converts it to a phrase.

| String / location | Issue | Why it matters | Suggested replacement |
|---|---|---|---|
| "Hearth looks at your week to suggest good times to reach out — it never adds, changes, or shares anything on your calendar." — `Info.plist`, both calendar keys | **False** | Hearth writes real events with first names and the intention in the notes. This is the string iOS shows on the *full-access* prompt. | "Hearth reads your week to suggest good times, and adds the plans you approve. It never invites anyone or sends anything." |
| "…or import your address book. Contact details stay in your private Hearth on this device." — `Info.plist`, contacts | **Retired concept** | Bulk import was replaced on 2026-08-17. The in-app row already says "Your contacts aren't added to My Folks" — the OS prompt says the opposite. | "Hearth reads Contacts so it can tell who you mean when you say a name. Nobody is added to Hearth unless you choose them." |
| "Look back, choose who matters next, and turn care into small promises." — `renderHearthEveningLegend` | Ornamental | The most abstract sentence on any primary surface. `COPY.md` lists "overly poetic" under *is not*. | "Look back at the week, and choose who you want to make time for." |
| "Your shelf of living memory books — the pieces of care that have been saved, resurfaced, and kept warm." — Tales intro | Ornamental | Three metaphors in one sentence, on a screen whose contents already explain themselves. | "Everything you've kept, by person, by group, and by when it happened." |
| "Your goal with {name}" — `#sheetGoal` | **CRM** | Objective language, and the "goal" is canned text the user never set. Currently hidden — remove rather than leave loaded. | Delete the element and its CSS. |
| "How did it go with {name}?" — `maybeFollowUp` | **Wrong tense** | Correct for a follow-up after outreach. Wrong for a promise, an intention, or a reminder — it asks about something that has not happened. | Promise: "You told {name} you'd {text}." · Intention: "You wanted to {text}." · Reminder: "You asked me to remind you: {text}." |
| "Warm thread" / "Quiet lately" — `bookStateFor` → person cover | Judgment call | A recency phrase, which `COPY.md` permits — but read as a pair on a person's page it edges toward a relationship-health label, which `PRODUCT.md` forbids. | Owner's call. If kept, drop "Warm thread" and leave the neutral states only. |
| "Prepare calendar file" — export sheet submit | Minor | Accurate for the `.ics` path, but sits beside a real calendar write and reads as the same action. | "Save a calendar file" — distinguishes it from "Add to my calendar". |
| "You are Hearth, a calm relationship-care agent…" — fallback realtime instruction | Old framing | Only reached if `hearth-instructions.js` fails to load, but it is the pre-vision definition sitting live in a shipped file. | Mirror the first paragraph of `CONVERSATION_INSTRUCTIONS`. |

### Vocabulary audit

| Term | Verdict | Note |
|---|---|---|
| Hearth | **KEEP** | Product name and — separately — the thing you hold to speak. The distinction is already codified. |
| Tending | **RECONSIDER** | The word is good. Its *definition* in `product-language.md` — "intentional relationship care" — is what needs widening if the home becomes life-oriented. |
| Hearth Gathering | **KEEP** | Rename from "Hearth Evening" is complete in copy; ~160 internal identifiers still say Evening. Harmless, but a reader's trap. |
| My Folks | **KEEP** | Warm, unmistakably not "contacts", and it survives the identity/person split cleanly. |
| Tales | **RECONSIDER** | The only tab name that does not say what it contains. Every alternative in the docs is worse; worth one round of thought, not a rename by default. |
| Memory Book · Group Memory · Shared Chapter | **KEEP** | Consistent in code and copy. |
| Reach out · Show up · Not this week · Plan | **KEEP** | All four used consistently and all four pass the debt test. |
| Look back · Look ahead | **KEEP** | Already the Gathering's stage names. |
| Quick Action | **RETIRED** | No longer appears anywhere. The App Intent is "Tell Hearth". |
| Assistant | **RETIRE** | Hearth is Hearth, or whatever the user named it. Do not introduce "assistant" as a noun. |
| Conversation | **RECONSIDER** | Fine while the surface is a dev tool; needs a decision when voice ships. |
| **What Hearth was told** | **MISSING** | The most important new concept in the product has no user-facing name, because it has no user-facing surface. Naming it is part of fixing P0-1. |
| **Now / Soon / Ahead / Behind** | **MISSING** | No vocabulary exists for time horizons. |

---

## 9. Design audit

### What is working

**OBSERVED.** The visual system is coherent and genuinely not corporate. One token set in `:root` with a full Light-Mode redefinition, EB Garamond for editorial text and Figtree for interface, warm neutrals throughout, generous radii (34 / 24 / 18px), a single soft shadow token. Motion is restrained and every animation has a `prefers-reduced-motion` escape. Accessibility is not a polish pass: `inert` and `aria-hidden` are managed per sheet, focus is captured and returned (and re-looked-up on the next frame, because re-renders detach nodes), icon-only controls carry labels, and `aria-current` marks the active tab because colour alone was not enough.

Dynamic Type is handled properly and unusually: iOS does not expose it to a WKWebView, so the code measures `-apple-system-body`, derives a ratio, and drives the rem root from it, clamped to 0.85–1.6. That is a real solution to a real platform gap.

### Type sizing

**OBSERVED.** The scale bottoms out low. At the default 16px root there are 3 rules at 0.59375rem (9.5px), 13 at 0.625rem (10px), 35 at 0.65625rem (10.5px) and 48 at 0.6875rem (11px) — roughly a hundred rules under 11px, including the bottom-navigation labels.

**INTERPRETATION.** Dynamic Type rescues this for anyone who has raised their text size, and the clamp keeps it from breaking. But the default experience — what a first tester sees — puts a lot of secondary copy at 10px. The brief specifically flags that secondary copy has been too small before.

**RECOMMENDATION.** Raise the floor to 0.6875rem and audit the ~50 rules below it. Mechanical, low-risk, and it makes the default build read the way the design intends.

### Modal systems

**OBSERVED.** Seven parallel presentation systems: `.sheet` (with `#overlay`), `.reach-prompt`/`.showup-prompt` (with `.reach-overlay`), `.lifecycle-sheet` (with `.lifecycle-overlay`), `.he-calendar-export`, `.hearth-gathering-layer`, `.onboarding-shell`, `.hearth-meeting`. Each has its own show/hide, inert handling and dismissal.

**INTERPRETATION.** Three are legitimately different presentations — a full-screen layer, a first-run shell, and a modal decision are not sheets. But `.lifecycle-sheet` and `.he-calendar-export` are sheets by every visible property and differ only in that they miss the drag-to-close gesture, which `enableSwipeToClose` scopes to `.sheet`. A user who has learned to pull a sheet down finds two that ignore it.

**RECOMMENDATION.** Not a P0. Fold `.lifecycle-sheet` into `.sheet` when the plan card is next touched; leave the three deliberate layers alone.

### Component consistency

**OBSERVED.** The person sheet contains five elements written on every open and displayed never: `#sheetName`, `#sheetMeta`, `#sheetAvatar`, `#sheetGoal`, `#details`. The markup labels them "compatibility containers".

**INTERPRETATION.** This is how the life-context defect happened. A hidden compatibility layer is a place where new work can be added and silently never appear — and it was. The pattern is the bug, not just its symptom.

**RECOMMENDATION.** Delete the compatibility head and `#sheetGoal`; promote `#details` into the cover as a real, visible section.

### Smaller notes

- `index.html` carries 23 orphaned HTML comment markers left from the inline-script extraction, and 196 blank lines. Cosmetic.
- The class `he-candidate-score` renders "Up first" / "2 of 5" — position, not a score. Misleading name in a codebase where "score" is a loaded word.
- `UIRequiredDeviceCapabilities` declares `armv7`. Modern devices are arm64; worth verifying this does not affect App Store device compatibility.
- No `NSPhotoLibraryUsageDescription` despite photo attachment. Probably fine — WKWebView file inputs use the out-of-process picker — but verify on device.

---

## 10. Markdown audit

**The headline.** This repository already ran a vision migration on 2026-08-16 (`docs/audits/vision-migration-audit.md`) that did most of what Part VIII of the brief asks for. It found and fixed the "Hearth is a relationship-care application" definition in `README.md`, `AGENTS.md`, `product/vision.md`, `product/decisions.md` and the architecture docs.

What has happened *since* is the problem: four significant commits — the identity registry, the intelligence runtime, the You rows, and the entire first-meeting rebuild — landed after that audit, and the last three updated **no documentation at all**.

| Document | Status | Problem | Action |
|---|---|---|---|
| `docs/VISION.md` | CURRENT | None. Defines Hearth as a life intelligence with honest registers. | Keep |
| `docs/architecture/life-model.md` | PARTIALLY OUTDATED | §3 "What exists today" lists 9 stores; there are 47 keys and 5 new canonical stores (self, persona, contact directory, usage allowance, onboarding v2) are absent. §11 says "34 typed tools"; there are 37. | Update §3 table and §11 count |
| `docs/AI.md` | CURRENT | The most accurate technical document in the repo, including the model id. One overstatement: says notes are "shown back on the person's page". | Correct one sentence |
| `docs/PRODUCT.md` | IMPL-ACCURATE / VISION-OUTDATED | Correctly subordinated to VISION.md at the top, but its "Feature Decision Questions" and "Long-Term Product Test" are still eight relationship questions. A life-domain feature fails every one. | Add life-domain tests alongside |
| `docs/FEATURE-MAP.md` | **DANGEROUS** | Named by the repo's own rules as the only evidence a behavior exists. Reviewed 2026-07-28. Describes the deleted onboarding ("promise, people, optional whole-Contacts import"). Tool counts 34/20. Missing every row for identity, self, persona, voice, allowance, the runtime. | **Regenerate against HEAD** |
| `docs/STATUS.md` | PARTIALLY OUTDATED | Reviewed 2026-08-16. Says the model default is `gpt-5.6` — a 400 on every request. No section on the first meeting, the self model, or the persona. | Correct the model id; add a section |
| `docs/DECISIONS.md` | INCOMPLETE | Last entry 2026-08-17. The first-meeting rebuild — arguably the largest product decision since the vision migration — has no entry. Line 2223 also carries the stale model id. | Add the entry; correct the id |
| `docs/CHANGELOG.md` | INCOMPLETE | Last entry 2026-08-17. Missing the identity registry, the You rows, and the first meeting. | Add three entries |
| `docs/COPY.md` | CURRENT | Strongest document in the repository. One note about `candidateCardMarkup` is now stale — that function has since been deleted. | Keep; trim one paragraph |
| `docs/DESIGN.md` | CURRENT | None found. | Keep |
| `docs/features/onboarding.md` | **DANGEROUS** | "Recommended flow" is: welcome → explain people → add one person → context → permission → enter Tending. That flow was deleted on 2026-08-18. An agent asked to improve onboarding rebuilds it. | **Mark superseded; point at the script file** |
| `docs/features/tending.md` | VISION-OUTDATED | "A calm set of relationship-care opportunities" — accurate for today, and the definition that has to change if the home becomes life-oriented. | Revisit after the home decision |
| `docs/features/notifications.md` | PARTIALLY OUTDATED | Carries the correct scoping note. But lists an "important-date reminder" category that does not exist, and omits `on_your_mind`, which does. | Align categories with the queue builder |
| `docs/features/*` (remaining 12) | PLANNING REFERENCE | All dated 2026-07-17, all carry a "does not override verified current behavior" header. Individually harmless; collectively a large body of pre-vision specification. | Keep as reference; do not cite as intent |
| `docs/product/*` (7 docs, 8,600 lines) | PARTIALLY OUTDATED | Amended in place by the vision migration where it mattered (PD-002, PD-023, vision §11/§13). The bulk is still July planning. | Keep; authority order already handles it |
| `docs/architecture/*` (non-life-model) | VISION-ALIGNED / FUTURE-NATIVE | overview, data-model, persistence, navigation and 5 ADRs all describe a SwiftUI rebuild and are labelled Proposed. | Keep. Correctly quarantined |
| `docs/experience/*` (5 docs, 6,300 lines) | FUTURE-NATIVE | Design system, components, motion, accessibility, principles — written against SwiftUI. Not wrong; not the current implementation's system, which lives in `css/styles.css`. | Keep; note the split |
| `docs/audits/*` (8 docs) | CURRENT | Point-in-time records, correctly labelled. `real-model-calibration.md` is exemplary — it reports "Gate: NOT ASSESSED" rather than inventing a score. | Keep. Add this audit |
| `docs/audits/prototype-feature-inventory.md`, `prototype-traceability-matrix.md` | **OBSOLETE** | Both still say "Audit in progress" from 2026-07-17. FEATURE-MAP was explicitly created as the traceability matrix's replacement. | **Archive** |
| `docs/DEMO_BASELINE.md`, `DEMO_TEST_REPORT.md`, `UI-LOOP-ALIGNMENT-PLAN.md` | HISTORICAL | All three correctly labelled as historical, not active authority. | Keep |
| `AGENTS.md` / `CLAUDE.md` | CURRENT | Both open with the life-intelligence definition and the doctrine. Accurate. | Keep |
| `README.md` | CURRENT | Accurate. Points at VISION and life-model. | Keep |
| `.claude/agents/*`, `.codex/agents/*` | CURRENT | Ten specialist definitions; explicitly warn against imposing SwiftUI/ADR direction on current work. | Keep |

### Disposition

- **Keep as-is (11):** VISION, AI, COPY, DESIGN, README, AGENTS, CLAUDE, ROUTING, the audits, the ADRs, the agent definitions.
- **Update (7):** FEATURE-MAP (regenerate), STATUS, DECISIONS, CHANGELOG, life-model §3/§11, features/notifications, features/onboarding.
- **Merge (0):** nothing needs merging — the authority order already resolves the overlaps.
- **Archive (2):** prototype-feature-inventory, prototype-traceability-matrix.
- **Delete (0):** the append-only decision log and the historical records are all worth keeping.
- **Missing (2):** no document describes the first meeting, the self model, or the persona; and no document states the *surface contract* — which store is displayed where. The second is what would have caught the life-context defect.

The brief's proposed `/docs` hierarchy (PRODUCT_VISION, EXPERIENCE_ARCHITECTURE, DATA_MODEL, …) is **not recommended**. This repo already has an equivalent structure with a working authority order recorded in `STATUS.md`, and a rename would break every cross-reference in 70 files to gain nothing.

---

## 11. Contradiction report

### P0-A — Three documents say what Hearth was told is visible. It is not.

**OBSERVED.** `openPerson()` reads `HearthLifeContext.forPerson(p.id)` and appends each note into `#details`. `#details` carries an inline `style="display:none"` in `index.html` and nothing in any JS or CSS removes it. `renderBookCover()` — the visible header — builds its "What Hearth remembers" rows from `intentPresenceLine`, the upcoming date, `p.details` and `p.dates`, and never touches life context. The Edit sheet shows typed details and dates only. Git history: `#details` has been hidden since the initial prototype commit; the spoken-notes block was added into it on 2026-08-16 by `c6dfeb4`.

**INTERPRETATION.** The capability was built, unit-tested at the store level, and documented in three places as user-visible — and has never rendered a single pixel. This is the one defect that would corrupt API testing rather than merely accompany it: the whole point of the test is whether a real model keeps good notes, resolves the right person, and declines to keep filler. None of that is observable, and none of it is correctable by the person running the test, except by asking the model about itself.

**RECOMMENDATION.** Render life context as a real section of the person cover, marked "you told Hearth", with a per-note correct/remove action. Then delete the hidden compatibility containers so this class of bug cannot recur.

**Evidence:** `js/app.js:2110` · `index.html:354` (`<div id="details" style="display:none">`) · `js/app.js:1844–1920` renderBookCover · `js/app.js:2180` renderEditPersonDetails · `docs/STATUS.md:98` · `docs/AI.md:53` · `docs/VISION.md` "The app is where correction lives"

### P0-B — The backup key list is three passes out of date, and restore does not clear what it does not replace.

**OBSERVED.** `HEARTH_KEYS` holds 27 keys. The code writes 47. Excluded: `hearth_life_context_v1`, `hearth_occurrences_v1`, `hearth_calendar_links_v1`, `hearth_self_v1`, `hearth_persona_v1`, `hearth_gathering_progress_v1`. Included: two dead keys (`hearth_onboarding_draft_v1`, `hearth_stage_seen`). `resetState()`, by contrast, is complete — and its comments name exactly which keys are *deliberately* absent from `HEARTH_KEYS` (endpoint, model, contact directory). It says nothing about the six above, so their absence is an oversight, not a decision. `replaceStoredSnapshot()` clears only `HEARTH_KEYS` before writing. Person ids are sequential integers from `nextId++`; occurrences and life-context notes key on `String(personId)`.

**INTERPRETATION.** Three consequences. *Export* loses everything Hearth was told, every interaction, and the user's Hearth's name. *The native mirror* — the safety net for a WebView data purge — mirrors only `HEARTH_KEYS`, so a purge destroys the same stores permanently. *Restore* leaves the previous device's occurrences and life context in place while replacing the people, so restored person #3 inherits the old person #3's interaction history and notes. The You screen promises "Save everything — people, memories, plans"; `life-model.md` §1 sets the test as "still exportable in a backup".

**RECOMMENDATION.** Add the six keys to `HEARTH_KEYS`; drop the two dead ones; add a test asserting `HEARTH_KEYS` ∪ {documented exclusions} equals `resetState`'s list, so the two lists can never drift again.

**Evidence:** `js/app.js:8598–8602` HEARTH_KEYS · `js/app.js:226–275` resetState · `js/app.js:8618` replaceStoredSnapshot · `js/app.js:8722` mirrorCurrentLocalState · `js/app.js:212` nextId · `docs/architecture/life-model.md:42`

### P0-C — Tending asks "How did it go?" about promises that have not come due.

**OBSERVED.** `js/domain/commitment.js` added `kind` (promise · intention · reminder · follow_up) and `dueAt` to the existing `fireside_commitments` array, deliberately keeping "the same readers". The only reader, `maybeFollowUp()`, filters on `status === 'open'`, sorts by `made` ascending, and renders "How did it go with {first}?" with the options *We connected / I'm waiting to hear back / It felt hard / I didn't reach out*. It reads neither `kind` nor `dueAt`. Answering "We connected" calls `tend(p)`, resetting the outreach clock, and opens a memory review with `pendingMemoryKind = 'reached_out'`.

**INTERPRETATION.** This fires on the first sentence anyone will test with. "I told Dad I'd call him tomorrow" creates a `promise` with `dueAt` = tomorrow; the user opens Tending today and is asked how it went. Every available answer is a lie, and three of them write records that say contact happened. It also means `dueAt` — the field added specifically so "tomorrow" would survive the sentence it arrived in — has no effect on anything the user sees.

**RECOMMENDATION.** Branch the card on `kind`; sort by `dueAt` then `made`; suppress anything not yet due. A promise before its time reads "You told Dad you'd call him", with *I did* / *Not yet* / *Let it go*.

**Evidence:** `js/app.js:1087–1128` maybeFollowUp · `js/app.js:1138–1160` answerIntention · `js/domain/commitment.js:14–30` · `js/integrations/hearth-agent-bridge.js:1560` create_commitment

### P0-D — The iOS calendar permission promises Hearth never writes to the calendar.

**OBSERVED.** Both `NSCalendarsFullAccessUsageDescription` and `NSCalendarsUsageDescription` read: "Hearth looks at your week to suggest good times to reach out — it never adds, changes, or shares anything on your calendar." Since 2026-08-04 Hearth creates, updates and cancels real events, writing first names and the intention into the event notes, which travel wherever the calendar syncs. The *full-access* key is the write-permission prompt.

**INTERPRETATION.** The in-app copy is correct and careful — the You row and the calendar-surface comments both say plainly what is written and where it travels. The system prompt, which is the one string a user is guaranteed to read, contradicts all of it. `COPY.md`'s permission rule is explicit: say what appears where, never soften it. The same applies to `NSContactsUsageDescription`, which still describes the bulk address-book import retired on 2026-08-17.

**RECOMMENDATION.** Rewrite all three strings to match the in-app copy. Suggested wording is in §8.

**Evidence:** `ios/App/App/Info.plist:30–36` · `docs/DECISIONS.md` 2026-08-04, 2026-08-17 · `docs/COPY.md:207–213` · `index.html:277` (the correct in-app row)

### P0-E — Three documents name a model id that returns 400 on every request.

**OBSERVED.** `DEFAULT_MODEL = 'gpt-5.6-terra'` in code, matched by `docs/AI.md:77`. But `docs/STATUS.md:147`, `docs/DECISIONS.md:2223` and `docs/audits/first-intelligence-integration.md:61` all still say `gpt-5.6`. `docs/audits/real-model-calibration.md` §2 records this as Defect 1 and states that a bare family name is a 400 on every request.

**INTERPRETATION.** The model is configurable through `hearth_intelligence_model_v1`. Anyone setting it from STATUS.md — the document that describes current implementation status — configures a value the repository already knows is invalid, and every eval fails at the first call with a provider rejection that looks like a Hearth problem.

**RECOMMENDATION.** Correct the three documents. Leave the calibration audit's account intact — it is the record of why.

**Evidence:** `js/integrations/openai-responses.js:52` · `docs/STATUS.md:147` · `docs/DECISIONS.md:2223` · `docs/audits/first-intelligence-integration.md:61` · `docs/audits/real-model-calibration.md:36`

### Lower-severity contradictions

| Contradiction | Evidence | Disposition |
|---|---|---|
| Tool counts: 34 registered / 20 conversational | `life-model.md:295`, `FEATURE-MAP.md:172`, `first-intelligence-integration.md:75` vs. 37 / 23 measured | Correct the three docs |
| The Life Model "has never held the user" | `js/domain/self-model.js:3` says so as its own motivation; `life-model.md` §3 still omits `hearth_self_v1` | Add self, persona, contact directory to §3 |
| FEATURE-MAP describes onboarding as "promise, people, optional Contacts import and private Group" | `FEATURE-MAP.md:150` vs. `js/onboarding/*` | Regenerate the row |
| Notification categories include "important-date reminder" | `features/notifications.md` vs. the five types in `buildGentleNotificationQueue` | Align the spec |
| Persona composed into instructions "read fresh each turn" | Comment at `hearth-agent-bridge.js:2070` vs. `withPersona()` evaluated once at line 2087 | Both true of different things; make the instruction a function |
| 59 duplicate functions in `app.js` | `FEATURE-MAP.md:198` vs. 29 measured today | Restate or drop the number |
| `COPY.md` records fixing dead copy in `candidateCardMarkup` | That function has since been deleted; only its explanatory comment remains | Trim the paragraph |

---

## 12. Legacy Hearth report

### From "Hearth ranks and prioritises relationships"

**OBSERVED.** `hearthPriorityCandidates()` is a live scoring function: `timelyScore + eventScore + closeness*18 + recencyScore + overdueBonus + restScore`. It builds a `chips` array containing "Timely: {label}", "Weight: {weight}" and "Closeness: {category}". `chips` is never rendered anywhere.

**INTERPRETATION.** This is the correct arrangement, not a leftover. The brief itself says the system may rank internally and must never expose a score, and the doctrine says the same. The scoring is genuinely thoughtful — the "rest, not decay" term exists specifically so the same four names do not arrive every week, and its comment records the simulation that tuned it. What *is* legacy is the unrendered `chips` array: a loaded gun in a file where "score" is a forbidden word.

**RECOMMENDATION.** **Keep the scoring. Delete `chips`.**

### From "Hearth is a progression you level up"

**OBSERVED.** `HEARTH_STAGES` defines four tiers — "A new hearth" through "A radiant hearth" — awarded by `hearthStage()` at thresholds of people tended (≥2/4/6) and memories saved this month (≥3/6/12). `checkHearthMilestone()` shows each new tier once as a toast. Neither function is called from anywhere.

**INTERPRETATION.** Dead, and directly contrary to "Hearth does not gamify care" and "history exists for reflection, not streaks". Monthly memory quotas are a streak by another name. It is also revivable in one line by anyone who finds it and assumes it was meant to run.

**RECOMMENDATION.** **Delete** `HEARTH_STAGES`, `hearthStage`, `checkHearthMilestone`, and the `hearth_stage_seen` key.

### From "each person has a relationship objective"

**OBSERVED.** `person.intent` takes `maintain` · `deepen` · `spark`, is written only at creation, and has no editor anywhere. `INTENTS.maintain` and `INTENTS.deepen` both display the label "Keep close". `cadenceFor()` shortens the cadence by 40% for `deepen` — an unreachable branch. `person.warmth` is set to `1` at creation and read nowhere. `person.why` is canned text at all four creation sites, was removed from the Gathering reason line for printing "Imported from Contacts.", and still feeds nothing.

**INTERPRETATION.** Three vestigial fields on the canonical person record, one of which is literally named after a relationship-warmth score. They cost nothing at runtime and cost a great deal in comprehension — a future agent reading `fireside_people` would reasonably conclude Hearth models relationship intensity.

**RECOMMENDATION.** **Remove `warmth` and `why`. Decide `intent`:** either give it a writer and two distinct labels, or delete it and the `IDEAS` table it indexes.

### From "manually managed contacts"

**OBSERVED.** The bulk Contacts import still exists (`hearthOpenContactsImport`) but the 2026-08-17 identity decision retired the concept: granting access builds a searchable index and creates no Hearth People. The You row and the sheet copy are both correct. Only `Info.plist` still describes the import.

**INTERPRETATION.** This migration was done properly and is nearly finished. Migration of previously bulk-imported people is idempotent and deletes nobody, which is the right call.

**RECOMMENDATION.** **Keep. Finish the string.**

### From "Tending-first, fixed recommendation counts"

**OBSERVED.** `hearthPriorityCandidates` defaults to a limit of 5. The app launches on Tending. `HE_SCREEN_NAMES` still names an `insights` screen. ~160 identifiers still say "HearthEvening" after the rename to Gathering.

**INTERPRETATION.** The limit of 5 is doctrine, not legacy — "capacity is finite, so attention must feel finite". Launching on Tending is a recorded 2026-07-27 decision. Only the orphan screen name and the identifier drift are debt, and the identifier drift is documented and deliberate (renaming would orphan installs).

**RECOMMENDATION.** **Keep all of it.** Remove the `insights` entry.

### From "the fire is a place you go"

**OBSERVED.** The hearth now lives on its own layer outside the app shell, positioned exactly where it sat in the nav bar. `enableSwipeToClose`, the layer stack, and the "steps aside only for onboarding, contacts import, and a full-screen affirmation" rule are all built around it.

**INTERPRETATION.** Fully migrated. The comment in `index.html` explaining why is one of the clearest pieces of reasoning in the repo.

**RECOMMENDATION.** **Keep.**

---

## 13. Missing product pieces

### Needed before API testing

- **A surface for what Hearth was told.** Not a new screen — a section of the person page. Without it, the model's judgment is unobservable and uncorrectable.
- **A complete backup.** Testing will produce a lot of life context. It must survive a reset, an export, and a WebView purge.
- **A correct commitment surface.** The first thing a model does with a promise is create one; the app must be able to hold it honestly.

### Needed during AI integration

- **Durable turn tracing, for the test build only.** `dev-trace-store.js` is built, bounded, redacted and disabled. A bad answer reported the next day is otherwise unsupportable — the in-memory trace dies with the tab.
- **Life context feeding attention.** Until `recordedDetail()` can read it, nothing the model keeps can change what Hearth surfaces, and the loop the brief describes cannot close.
- **Notification actions.** "Reach out now" / "Plan something" from the notification itself, per §17 of the brief.
- **A decision on the home surface.** Once the model can propose commitments, dates and plans across horizons, Tending's plan-only shape will start losing things.

### Later roadmap

- **Proactive evaluation.** The judgment step between a detected condition and a channel choice, with silence as a first-class output. Four `blocked` rows in FEATURE-MAP are held pending an owner decision on whether learned per-person state differs from the scores Hearth forbids — that decision is still owed.
- **Photos after a moment.** "Want to add a few photos from tonight?" needs proactivity to have a moment to speak into.
- **Year Wrapped.** Nothing blocks it; occurrences, memories and life context all carry dates.
- **Goals.** Deliberately unbuilt and correctly so — `life-model.md` §15 explains that every near-term use is served by a preference or a series of plans.
- **Screenless authorization.** The pending-action record is the state a voice-compatible confirmation will need. Named as out of scope, which is right.

### The nine scenarios

| # | Scenario | Verdict | Notes |
|---|---|---|---|
| A | New user, 60 seconds | **Passes** | "Live more fully", a name, a manner, a voice, then a conversation. Nothing to configure and no feature list. Permissions offered in context with value stated first. |
| B | "Jamie is moving next weekend" | Partial | Full path exists: `resolve_person` → `promote_identity_to_person` if needed → `remember_life_context` with kind `life_event` and `occurred_on`. But the resulting note is invisible, and nothing will prompt about it later — proactivity is unbuilt. |
| C | "Plan dinner with Jamie Saturday" | Partial | Resolve, `check_calendar_availability`, `propose_occurrence` all work. `commit_occurrence` is withheld pending device-verified EventKit, so the plan stays Hearth-side. Correct and deliberate. |
| D | "I should call Grandma this week" | **Fails** | The commitment is created correctly, with kind `intention` and a due date. Tending then asks "How did it go with Grandma?" — see §11 P0-C. |
| E | "Back from Jenny's wedding" | Partial | One `remember_life_context` call can write the memory and the life event in one transaction. No photo follow-up, and the memory is not turned into a task — which is right. |
| F | Proactive: "Jenny's moving. Check in?" | Safe, unbuilt | The architecture supports it — `validUntil`, `occurredOn` and the five kinds are exactly what a judgment step would weigh. Nothing is built and nothing prevents it. |
| G | "What does Thursday look like?" | **Passes** | `check_calendar_availability` returns open windows only — never titles, never what the user has on. Answerable without opening the calendar. |
| H | "When did I last see Daniel?" | **Passes** | `get_recent_interactions` reads occurrences with `occurredAt`. Unknown channel stays unknown; the instruction forbids answering from anything else. `lastTended` is explicitly excluded. |
| I | The Gathering, felt | **Passes** | Reflection, not administration. Look back names what happened without counting it; reasons quote the user's own words rather than interpreting them; "Not this week" carries no penalty; a person who has just come up rests for four weeks so the same names do not recur. |

---

## 14. Pre-API worklist

```text
P0 — Before API testing
1. Make what Hearth was told visible and correctable
2. Repair backup, restore, and the native mirror
3. Teach the Tending follow-up about kind and due date
4. Correct the iOS permission strings
5. Reconcile the model id across the documentation

P1 — Ideally before API testing
1. Regenerate the feature map and catch up the record
2. Mark the onboarding specification superseded
3. Remove the legacy scoring, gamification and dead copy
4. Decide what Tending is for

P2 — During API testing
1. Enable the bounded development trace for the test build
2. Let life context reach the attention layer
3. Make the persona instruction per-turn
4. Notification actions

P3 — Later
1. The proactivity decision
2. Type-scale floor, modal consolidation, markup tidy
3. Year Wrapped · photos from conversation · full time horizons
```

### P0-1 — Make what Hearth was told visible and correctable

- **Reason:** The API test measures whether a model keeps good notes. Nobody can see the notes. Correction is doctrine and currently only the model can perform it.
- **Files:** `js/app.js` (`renderBookCover`, `openPerson`, `renderEditPersonDetails`), `index.html` (person sheet), `css/styles.css`
- **Risk:** Low–medium. The cover's `rememberRows.slice(0,4)` cap needs rethinking so notes do not push out dates. Correction should go through `HearthLifeContext`'s supersede path, never a delete.
- **Approach:** Add a "What you've told me" section to the cover, sourced from `HearthLifeContext.forPerson()`, each row marked and each carrying a remove/correct affordance. Then delete `#sheetGoal`, `.sheet-compat-hidden`, and the now-empty `#details`.

### P0-2 — Repair backup, restore, and the native mirror

- **Reason:** Testing generates the exact data the backup omits. Restore additionally grafts stale occurrences onto restored people by integer id.
- **Files:** `js/app.js` (`HEARTH_KEYS`, `replaceStoredSnapshot`, `mirrorCurrentLocalState`), plus a new test
- **Risk:** Low. Additive. The one care point is that consents and the endpoint must stay excluded — those exclusions are deliberate and documented.
- **Approach:** Add the six missing keys, drop the two dead ones, and add a test asserting `HEARTH_KEYS` plus the documented exclusion list equals `resetState`'s key list. That test is what stops this recurring.

### P0-3 — Teach the Tending follow-up about kind and due date

- **Reason:** Fires on the first sentence a tester will use. Every answer to the current question is untrue for three of four commitment kinds, and three of them write records claiming contact happened.
- **Files:** `js/app.js` (`maybeFollowUp`, `answerIntention`, `intentionNotYet`)
- **Risk:** Medium — `answerIntention` calls `tend()` and opens a memory review. New branches must not reset the outreach clock for something that has not happened.
- **Approach:** Sort by `dueAt ?? made`; suppress anything not yet due; branch the copy on `kind`. Only `follow_up` keeps "How did it go?". Only a `promise` may name who it was made to.

### P0-4 — Correct the iOS permission strings

- **Reason:** The calendar string promises Hearth never writes to the calendar, on the write-permission prompt. It is the most visible false statement in the product and an App Review risk.
- **Files:** `ios/App/App/Info.plist`
- **Risk:** None. Three strings.
- **Approach:** Mirror the in-app copy, which is already correct. Say what is written, that it travels with the calendar, and that nobody is invited.

### P0-5 — Reconcile the model id across the documentation

- **Reason:** Anyone configuring from `STATUS.md` sets a value the repository already knows returns 400 on every request.
- **Files:** `docs/STATUS.md:147`, `docs/DECISIONS.md:2223`, `docs/audits/first-intelligence-integration.md:61`
- **Risk:** None.
- **Approach:** Correct to `gpt-5.6-terra`. Leave the calibration audit's account of the defect intact — it is the record of why.

### P1-1 — Regenerate the feature map and catch up the record

- **Reason:** The repo's own rule names FEATURE-MAP as the only evidence a behavior exists. It is three weeks and four major commits stale, and it describes a deleted onboarding.
- **Files:** `docs/FEATURE-MAP.md`, `docs/STATUS.md`, `docs/CHANGELOG.md`, `docs/DECISIONS.md`, `docs/architecture/life-model.md` §3/§11
- **Risk:** None to runtime. The risk of *not* doing it is that the next agent rebuilds something that exists.
- **Approach:** Regenerate against HEAD. Add rows for the first meeting, self model, persona, voice, usage allowance, identity registry and person lifecycle. Correct 34→37 and 20→23. Add a DECISIONS entry for the first meeting.

### P1-2 — Mark the onboarding specification superseded

- **Reason:** It recommends the flow that was deleted. An agent asked to improve onboarding will read it and rebuild it.
- **Files:** `docs/features/onboarding.md`
- **Risk:** None.
- **Approach:** Header note pointing at `js/onboarding/onboarding-script.js`, which already holds every line of copy in one place. Keep the required-states and accessibility sections — those are still correct.

### P1-3 — Remove the legacy scoring, gamification and dead copy

- **Reason:** Each is dead, revivable, and contrary to doctrine. `COPY.md` has already recorded one incident of exactly this kind.
- **Files:** `js/app.js`, `index.html`, `css/styles.css`
- **Risk:** Low, but verify each is genuinely uncalled before deleting — the file has real override cascades and two shadowed originals that *are* live.
- **Approach:** Delete `HEARTH_STAGES`/`hearthStage`/`checkHearthMilestone`, `daysLabel`, the `chips` array, `person.warmth`, `person.why`, `#sheetGoal` and `.sheet-goal`, `HE_SCREEN_NAMES.insights`, and the two dead storage keys. Decide `intent` separately.

### P1-4 — Decide what Tending is for

- **Reason:** This is the audit's largest open product question, and it is the owner's, not an engineer's. Everything else in this list is a repair; this is a direction.
- **Files:** Decision first. Then `js/app.js` (`renderLifecyclePlans`), `index.html`, `docs/features/tending.md`, `docs/product/product-language.md`
- **Risk:** High if done without a decision. Tending is the launch screen and the most-touched surface in the product.
- **Approach:** Do not build a four-horizon home in one pass. Add *one* horizon — commitments due soon, beneath the plans — and see whether it feels like Hearth or like a dashboard. That single addition also gives P0-3's corrected commitment card somewhere better to live than a one-at-a-time question.

### P2-1 — Enable the bounded development trace for the test build

- **Reason:** The in-memory trace dies with the tab, so a bad answer reported the next day cannot be supported.
- **Files:** `js/agent/dev-trace-store.js` (built, bounded, redacted, disabled)
- **Risk:** Low — the redaction boundary is designed and documented. Do not enable `retainText` casually.
- **Approach:** Enable in the test build only; never in a shipped one.

### P2-2 — Let life context reach the attention layer

- **Reason:** Nothing the model keeps can currently change what Hearth surfaces, so the loop cannot be observed closing.
- **Files:** `js/app.js` (`recordedDetail`, `recordedTopic`, `recallClause`)
- **Risk:** Medium. These feed the sentence on the Gathering's focused card. Keep quoting, never interpreting; observations must not be quoted as facts.
- **Approach:** Add life context as a third source after memories and typed details, filtered to `current()`.

### P2-3 — Make the persona instruction per-turn

- **Reason:** A Hearth named during the first meeting is not named in the instruction until the next launch.
- **Files:** `js/integrations/hearth-agent-bridge.js:2087`, `js/agent/intelligence-runtime.js`
- **Risk:** Low. The realtime transport takes its instruction at connect and cannot be updated mid-session — that limit is already recorded.
- **Approach:** Accept `instructions` as a function and call it each turn.

### P2-4 — Notification actions

- **Reason:** Brief §17. Every nudge currently costs a full app entry.
- **Files:** `js/app.js` gentle-reminders block, iOS notification categories
- **Risk:** Medium — unverified on device, and the delivery path already has three states.
- **Approach:** After notification delivery is device-verified, not before.

### P3-1 — The proactivity decision

- **Reason:** Four `blocked` rows are held pending an owner decision on whether learned per-person state differs meaningfully from the relationship scores Hearth forbids. That decision is still owed and gates the whole "Learn" direction.
- **Files:** Decision, then `docs/DECISIONS.md`, `docs/FEATURE-MAP.md`
- **Risk:** The risk is answering it implicitly by building something.
- **Approach:** Answer it in writing before anything scores attention.

### P3-2 — Type-scale floor, modal consolidation, markup tidy

- **Reason:** ~100 CSS rules below 11px; two sheets that ignore the drag gesture; 23 orphaned HTML comment markers.
- **Files:** `css/styles.css`, `index.html`
- **Risk:** Low, but the stylesheet is deliberately cascade-dependent — do not reorder.
- **Approach:** Raise the floor to 0.6875rem; fold `.lifecycle-sheet` into `.sheet` next time the plan card is touched.

### P3-3 — Year Wrapped · photos from conversation · full time horizons

- **Reason:** All three are aligned with the vision and none is blocked by the architecture.
- **Approach:** After proactivity. Each needs a moment to speak into that does not exist yet.

---

## Final question — Is Hearth ready to connect to the live AI API?

### YES, AFTER P0 FIXES

**Why not YES.** One defect would actively corrupt the test rather than merely accompany it. Everything the agent keeps from conversation — the facts, preferences, life events, observations and situational context that the whole intelligence phase exists to evaluate — is written to a store that no screen displays. The stated purpose of connecting a real model is to find out what it decides is durable, whether it resolves the right person, and whether it declines to keep filler. None of that is observable in the product, and none of it is correctable by the person running the test except by asking the model about itself, which is the one witness that cannot be trusted about its own work.

Three of the other four P0s compound it. Without a complete backup, a week of test data does not survive a reset. Without a kind-aware commitment card, the first promise a tester records is misreported back at them the same day. Without a truthful calendar permission string, a device test asks the user to approve something on a false premise.

**Why not NO.** Because the product model is not misaligned. This is the finding that matters most and the one the brief did not expect: the doctrine, the architecture, the tool boundary, the agency tiers, the identity model, the calendar layer, the command layer and the onboarding are all already the Hearth the brief describes. The vision migration was done properly in August, and the substrate that followed it was built to the doctrine rather than around it. API testing here would test the right Hearth. It would simply test it through a surface that cannot show its results.

**Why AFTER P0 FIXES is the honest answer.** All five items are bounded, none is a redesign, and none requires a product decision. The largest is a rendering change to one sheet. The smallest is three strings in a plist. Together they are the difference between an evaluation that measures a language model and one that measures a hidden `div`.

P1-4 — deciding what Tending is for — is the one item that is genuinely the owner's and genuinely open. It is not a blocker for API testing, and it should not be answered implicitly by whatever gets built next.

---

## Verification

- **Tested:** `node --test` across 18 suites — 420 tests, 400 pass, 20 skip (live evals, no credential), 0 fail. Storage-key, tool-count, duplicate-symbol and font-size figures were computed from the source.
- **Statically inspected:** every finding in §11 traced from render path to markup to CSS, and where useful to git history. Every documentation claim in §10 checked against the file it describes.
- **Not verified:** the browser smoke test (no Chrome on `HEARTH_CDP`); anything on a physical iOS device — EventKit, notification delivery, microphone, App Intents; and all model behaviour, since no language model has driven this repository.

No product code, documentation, or configuration was changed during this audit.
