# Hearth Decision Log

Use this file for durable product, design, and architecture decisions.

Do not use it for every small spacing adjustment.

## How to read this file

Entries are append-only and in date order. A decision is never edited to match what was
built later; it is superseded by a newer entry, and the older entry says so in its Status
line. **Read the Status before applying a decision** — an entry that reads only "Accepted"
is still in force, and one that names a successor is history.

## Template

```
## YYYY-MM-DD — Decision title

### Context
What problem or question existed?

### Decision
What was chosen?

### Rationale
Why was it chosen?

### Alternatives considered
What else was considered?

### Consequences
What becomes easier, harder, or intentionally excluded?

### Status
Proposed, accepted, superseded, or reversed.
```

---

## 2026-07-16 — Hearth is iOS-first

### Context

The initial product experience is being designed primarily for iPhone.

### Decision

Prioritize native iOS interaction patterns, safe areas, Dynamic Type, Dark Mode, VoiceOver, and touch-first behavior.

### Rationale

A focused platform creates a more coherent and polished early product.

### Consequences

Hover interactions and desktop-first patterns should not be introduced into the core experience.

### Status

Accepted

---

## 2026-07-16 — Use one focused person at a time

### Context

Showing many people at once made relationship planning feel like a task list and encouraged comparison.

### Decision

Use a focused, single-person card during the primary planning flow whenever practical.

### Rationale

The user can consider one relationship intentionally without comparing or ranking people.

### Consequences

The flow may require more gestures, but each decision receives more attention. Skipping must not feel like rejecting the person.

### Status

Accepted

---

## 2026-07-16 — Calendar connection is optional

### Context

Calendar context can improve timing suggestions, but requiring access would create friction and trust concerns.

### Decision

Treat calendar connection as an optional, one-time activation. The user can later manage it in settings.

### Rationale

The core experience should remain useful without calendar access.

### Consequences

The product must support both connected and unconnected states gracefully.

### Status

Accepted

---

## 2026-07-16 — Hearth does not gamify relationships

### Context

Streaks, scores, badges, and ranking may increase app engagement but can introduce guilt and reduce relationships to metrics.

### Decision

Do not use streaks, relationship scores, leaderboards, or rewards for opening the app.

### Rationale

Hearth should encourage authentic attention rather than performance.

### Consequences

Retention must come from genuine value, trust, and emotional resonance.

### Status

Accepted

---

## 2026-07-16 — Preserve unknown relationship history

### Context

Newly added people do not yet have a recorded last-contact date. Inventing a default age makes Hearth present guesses as personal history.

### Decision

Keep relationship recency unknown until the user records a check-in or tending action. Use plain language such as “no check-in history yet” instead of a fabricated day count.

### Rationale

Relationship guidance depends on trust. Hearth must distinguish what it knows from what it has not learned yet.

### Consequences

New people receive neutral context rather than urgency based on fake recency. Ranking logic cannot award or remove priority points for missing history.

### Status

Accepted

---

## 2026-07-16 — My Folks previews memories; Tales owns the archive

### Context

The person sheet and Tales both exposed a full memory-book experience, which made navigation and ownership unclear.

### Decision

My Folks shows relationship context and a short recent-memory preview. Tales is the complete, browsable memory archive.

### Rationale

Each destination should have one clear job: My Folks helps the user understand a person now, while Tales preserves and explores what has been saved.

### Consequences

The person sheet links to the full book in Tales. Full memory browsing and archive language should not be duplicated in My Folks.

### Status

Accepted

---

## 2026-07-16 — Follow-ups close the intention loop

### Context

Reporting how an intention went could save a memory while leaving the original commitment open, causing stale or repeated prompts.

### Decision

When the user answers an intention follow-up, close the linked commitment and record its completion time. Surface one open follow-up at the Hearth before generic prompts.

### Rationale

The core loop must progress from intention to action to reflection without making the user dismiss the same obligation repeatedly.

### Consequences

Legacy completed commitments are normalized to the closed state. A saved reflection and a closed intention are part of the same action.

### Status

Accepted

---

## 2026-07-16 — Use one honest add-person entry point

### Context

My Folks exposed a prominent “add spark” action while the existing-relationship path was difficult to discover, and an empty “group” action actually created only a category.

### Decision

Use one “Add someone” entry point that asks whether the person is already in the user's life or is a new connection. Describe custom organization as categories unless real group behavior exists.

### Rationale

The user should not need Hearth's internal vocabulary to complete a common action, and labels must match the behavior that follows.

### Consequences

“Spark” can remain an internal relationship intent and a supporting metaphor, but primary controls use familiar language. Category creation does not imply group events or membership management.

### Status

Superseded by the 2026-07-23 entry "One shared add-person form, no entry-point choice" — the existing-in-life/new-connection question is removed.

---

## 2026-07-20 — Show Up replaces direct plan creation on swipe right

### Context

Swiping right previously created a one-on-one plan immediately. This framed the focused person as an obligation to schedule rather than an invitation to choose how to show up.

### Decision

Swipe right now opens a "Show up" choice between "Reach out" and "Make time together." Swipe left remains "Not this week." Calendar context enters only after "Make time together" is chosen.

### Rationale

Separating the choice to show up from the mechanics of scheduling keeps the moment emotionally honest and avoids treating every person as a calendar problem to solve.

### Consequences

The focused-person card documented in `docs/DEMO_BASELINE.md` is updated to describe "Show up" instead of "make a plan." Focused one-on-one planning now passes through an explicit choice step; the existing group-planning path remains separate.

### Status

Superseded by the 2026-07-28 entry "The Gathering separates who from how" — swipe right now records a yes and schedules nothing; Show Up moves to the yes pile that follows triage.

---

## 2026-07-20 — Show Up plans use a seven-state model

### Context

Plans previously had only a boolean `done`, so there was no way to represent a proposed-but-unconfirmed plan, a lapsed unconfirmed plan, or a completed reflection.

### Decision

Plan state is one of: `reach_out_later`, `awaiting_response`, `confirmed`, `elapsed_unconfirmed`, `completed`, `reflected`, `released`. `completed` truthfully closes a plan after its follow-up is resolved without saving a memory; `reflected` is reserved for a successfully kept memory. The legacy `done` boolean is preserved for existing read sites and kept in sync with `state` (`done = state is completed, reflected, or released`). Legacy plans without a `state` are migrated once on load: `done:true` → `reflected`, `done:false` → `reach_out_later`.

### Rationale

The approved Show Up flow requires distinguishing an intention, a proposal awaiting the other person's response, a confirmed plan, and a plan whose time has passed without confirmation, without breaking existing code that reads `done`.

### Consequences

New Show Up plan creation and every Show Up transition set both `state` and `done` together. Older group, onboarding, and legacy plan creators retain their existing boolean behavior until a later bounded migration; load-time normalization keeps those records compatible. Elapsed-plan detection only runs for plans with a captured `whenTimestamp`; loose-string `when` values never auto-transition. Exact-time plans remain in Tending through their scheduled time and fade relative to that time rather than their creation date. Internal state names never appear in user-facing copy.

### Status

Accepted

---

## 2026-07-20 — Reach Out requires an explicit external tap; Calendar never fabricates availability

### Context

The existing reach-out sheet marked a person as contacted the moment "Call" or "Text" was tapped, without ever opening a real call or message. The "Find a time" and "Add to Calendar" controls returned hardcoded canned times and a success toast regardless of any real calendar data.

### Decision

Reach Out must open a real `tel:`/`sms:` link via an explicit user tap before Hearth records anything; Hearth never auto-marks a person as contacted. When a person has no saved phone or email, Hearth explains this calmly and offers a manual fallback. Calendar timing suggestions only appear when a genuine calendar adapter is available and authorized. Hearth distinguishes Calendar context being off, an unavailable adapter, and a failed read, and always offers manual date/time entry. "Add to Calendar" uses honest "calendar-ready" language rather than implying a real calendar write, since outbound Calendar writes are out of scope for this change.

### Rationale

Hearth must never claim an action happened that did not, and must never fabricate availability data it does not actually have.

### Consequences

Outbound Calendar event creation is recorded as a separately gated future enhancement requiring owner approval. Existing misleading toasts for "Call," "Text," "Find a time," and "Add to Calendar" are replaced.

### Status

Accepted

---

## 2026-07-20 — Reflection after a confirmed plan reuses Keep/Let go, once

### Context

Confirmed plans had no way to prompt a reflection afterward, and any new prompt risked duplicating or nagging.

### Decision

After a confirmed plan's captured time passes, Hearth may first ask whether the time together happened. Only after an explicit yes may it offer one optional reflection ("Anything from your time with [name] worth remembering?") using the existing Keep/Let go accessible control pattern, shown once inline in Hearth. It never repeats after being answered or dismissed, and never fabricates that the meeting happened or automatically saves a memory.

### Rationale

Reflection should feel like an invitation consistent with the existing memory flow, not a new mechanism the user has to learn, and must never become a nag.

### Consequences

"Remember this" routes through the existing memory save flow and changes the plan to `reflected` only after Keep succeeds. "Not now," "Not this time," closing, or Let go resolve the follow-up as `completed` without saving a memory. Elapsed detection and reflection eligibility are tracked on the plan itself to prevent duplicate prompts.

### Status

Accepted

---

## 2026-07-20 — Soften the days-since-contact chip

### Context

The focused-person swipe card showed a bare "N days since last touch" chip on every card regardless of the card's headline reason, which functions as an implicit obligation clock and is inconsistent with "no check-in history yet" language already used elsewhere (and with the 2026-07-16 "Preserve unknown relationship history" decision).

### Decision

Replace the raw day-count chip with banded, warm phrasing: "No check-in history yet," "Recently tended," "A few days since you connected," "About a week since you connected," "A few weeks since you connected," "A little while since you connected."

### Rationale

The signal is useful context, but a raw counter next to a caring reason line reads as guilt rather than care.

### Consequences

No further chip text should reintroduce raw day counts in user-facing copy.

### Status

Accepted

---

## 2026-07-20 — Memories use one canonical private record

### Context

Memories were embedded inside each person, while weekly stories used a separate collection. A group moment could therefore be copied into several books, detail links depended on array positions, and a source plan could close before its memory was safely stored.

### Decision

Use the verified, versioned `fireside_memories_v1` store as the canonical source for saved memories. One memory may privately reference zero, one, or several person IDs and retains a participant snapshot. Group association never means sharing. Fireside interpretation for this flow is deterministic and local-only; the user reviews the complete visible text and destination before Keep. Source plans, events, and commitments move to their reflected state only after canonical persistence succeeds.

### Rationale

One authoritative record prevents duplicate group memories, keeps detail links stable, makes retries idempotent, and preserves the user’s control over sensitive relationship context.

### Consequences

Legacy embedded memories and weekly stories reconcile into the canonical store before their old copies are retired, and remain untouched if verification fails. Malformed canonical data is preserved in a recovery backup while salvageable records are normalized. Canonical writes use Hearth's safe storage path and native mirror. Person Memory Books and every Tales view query canonical associations. Central Hearth and Fireside share the same complete-text review boundary. Group Memory ownership is private, uses explicit selection when several attendees are available, and never silently creates or shares people, dates, follow-ups, or memories. A suggested follow-up names its person and timing for a separate approval.

### Status

Accepted

---

## 2026-07-22 — Plans can be exported as local Calendar files

### Context

Hearth could hold an exact plan in Tending, but its Calendar action only described a future capability. The earlier truthful-action decision deferred every outbound Calendar write to avoid claiming that the browser prototype had scheduled an event.

### Decision

After an explicit review, Hearth may prepare a standards-based `.ics` file containing only the event title, exact start and end, optional location, and the names the user explicitly chooses for the private description. Hearth does not add attendees, organizers, alarms, or invitations; it does not contact anyone; and it describes the result as a prepared or exported Calendar file, never as an event Hearth added or scheduled. Loose time buckets remain drafts and ask the user to choose an exact time. The reviewed event and successful handoff audit live only as nested fields on the existing plan.

This decision supersedes the outbound-export deferral in the 2026-07-20 truthful action-boundaries decision. It does not supersede that decision's requirement for honest states or genuine adapter data.

### Rationale

A local file is a genuine, dependency-free handoff that works offline and without Calendar permission while preserving the user's final choice of calendar and save action. Explicit review keeps relationship details private and prevents Hearth from overstating what happened.

### Consequences

Browser export is available without Calendar context. Native EventKit availability reads and writes, inbound attendee discovery, invitations, and contact suggestions from Calendar remain separately gated future work. Re-export uses a stable non-personal UID and changes sequence only when the reviewed event changes.

### Status

Accepted

---

## 2026-07-22 — Quick Capture uses a trusted foreground App Intent

### Context

The owner wants the iPhone Action Button to make telling Hearth habitual without allowing a hardware shortcut, URL, or AI process to save intimate relationship context automatically.

### Decision

Wrap the approved HTML/CSS/JavaScript experience in Capacitor and expose one `Tell Hearth` App Intent through App Shortcuts. A trusted invocation opens the existing Hearth page and may start native speech recognition only after the app is visible and voice permission has been explained and granted. A second trusted invocation while recording stops for review. External URLs may open Hearth but never auto-start the microphone. Locked/background recording, Camera Control, and Live Activities are out of scope.

Native speech uses `AVAudioEngine` and `SFSpeechRecognizer`, retains no raw audio, and carries the transcript into the existing Fireside Keep/Let go review. The current release uses one synchronous, typed local interpreter path for editable proposals; no remote AI provider runs. A proposed new person opens the existing rich new-connection sheet with editable group, details, and dates; it never creates a sparse Person directly.

### Rationale

This keeps capture fast while preserving Hearth's existing consent boundary, privacy promise, and exact emotional center. The native intent is trustworthy because it is explicit, foreground-only, idempotent, and recoverable across cold and warm launches.

### Consequences

Users assign `Tell Hearth` themselves in Action Button or Shortcuts settings; Hearth does not claim to know whether that assignment is installed. First release requires physical-device verification for Action Button launch, permissions, interruptions, and speech recognition. Remote AI interpretation remains separately gated and is not represented as configured by the current local interpreter.

### Status

Superseded in part by 2026-08-01 ("Hearth conversation has no standalone surface or
local-capture fallback"). The `Tell Hearth` App Intent, its trusted-invocation rules, and
the scope exclusions stand. What a trusted invocation starts has changed: it opens Tending
and summons the realtime agent rather than beginning native speech recognition. On-device
speech remains only where that decision left it — individual person and detail fields.

---

## 2026-07-22 — Native Calendar reading and a native Contacts picker are built for MVP; EventKit writes remain deferred

### Context

An MVP-hardening audit found that `js/app.js` already contained fully-written,
correctly-gated integration code for native Calendar reading and a native
Contacts picker, but the underlying Capacitor plugin packages were never
installed, so both silently no-op on device and the You screen presented them
as available. The owner reviewed a defer-and-relabel recommendation and
directed that, since the integration code already exists, it should be
completed rather than hidden behind corrected copy.

### Decision

Install and wire `@ebarooni/capacitor-calendar` (registers as
`CapacitorCalendar`) for read-only calendar-availability timing suggestions,
and `@capacitor-community/contacts` (registers as `Contacts`) for a
single-contact native picker, matching the scope the existing gated code was
already written for. This supersedes the "separately gated future work"
language in the 2026-07-22 "Plans can be exported as local Calendar files"
decision only for calendar reads. EventKit event creation, modification,
deletion, attendees, and invitations remain out of scope and separately
gated, unchanged from that decision. Because Apple does not expose a
read-only calendar grant on iOS, Hearth's iOS build must request EventKit
Full Access to read calendar data at all — Hearth's own code will continue to
never call `createEvent`, `modifyEvent`, `deleteEvent`, or `commit()`, and
permission copy states this plainly. Contacts access remains a single
explicit picker per add-person action; Hearth never bulk-reads or syncs the
contact graph.

### Rationale

The read/picker code was already designed and reviewed under the 2026-07-20
truthful-action-boundaries decision and was sitting inert only for a missing
dependency; completing it removes a truthfulness gap on the You screen
without expanding what Hearth actually does with the data. Native EventKit
writes remain a materially larger, separate privacy and product surface —
attendees, invitations, editing a calendar shared with other people — that
was deliberately scoped out for reasons unrelated to the missing dependency,
and reopening that needs its own explicit review.

### Consequences

`Info.plist` gains `NSCalendarsFullAccessUsageDescription`,
`NSCalendarsUsageDescription`, and `NSContactsUsageDescription`. The You
screen's Calendar and Contacts toggles become functionally real. Calendar
copy must describe an honest OS-level Full Access grant even though Hearth
only reads a coarse free/busy summary and never stores or displays event
titles, attendees, or locations. Physical-device verification is required
for both new permission prompts. Reminders access, bulk contact sync, and
EventKit writes are explicitly not requested or implemented in this pass.

### Status

Superseded in part by 2026-08-03 ("Hearth writes planned times to the calendar and reads where
events are") and 2026-08-04 ("Apple Calendar becomes a two-way shared time layer"). The
read boundary, the Contacts picker, and the permission-copy requirements stand; the
deferral of EventKit writes does not — Hearth now creates, updates, and unlinks real
calendar events behind explicit confirmation.

---

## 2026-07-22 — Notifications, Preferences, Filesystem/Share, and Haptics are installed for MVP

### Context

`js/app.js` already contained gated integration code for native local
notifications, a Preferences-backed storage mirror, native backup export via
Filesystem/Share, and Haptics feedback, but none of the underlying Capacitor
plugin packages were installed. In particular, "Gentle reminders" shipped
default-on in the You screen while silently never firing on iOS — a trust
bug, since the toggle implied a working feature that could not run.

### Decision

Install `@capacitor/local-notifications`, `@capacitor/preferences`,
`@capacitor/filesystem`, `@capacitor/share`, and `@capacitor/haptics`. No new
application logic was written; these packages complete existing gated code
paths. All five remain local, on-device OS integrations with no new data
recipient. Preferences is a write-through mirror used only to recover from a
WebView storage purge — `localStorage` remains the single source of truth,
and Preferences never becomes a parallel or authoritative store.

### Rationale

This fixes a specific truthfulness gap: gentle reminders must actually
notify the user when the app is closed, matching what the toggle already
promises. The other four plugins were prerequisites already relied upon by
existing backup, storage-resilience, and feedback code.

### Consequences

Backup export, storage-purge recovery, gentle reminders, and haptic feedback
become functionally real on iOS rather than silent no-ops. Physical-device
verification is required to confirm delivery, backup file sharing, and
haptic timing.

### Status

Accepted

---

## 2026-07-23 — One shared add-person form, no entry-point choice

### Context

Onboarding's "Tell the Hearth" step and My Folks' "Add someone" flow had drifted into two separate, undocumented implementations. They diverged in a way that broke trust: the main app's form had no phone-number field at all, so a phone picked from Contacts was silently discarded before saving, even though onboarding's version already handled it correctly. The existing-in-life/new-connection choice (2026-07-16) also no longer matched real behavior — the underlying `intent` distinction it fed had already stopped functioning app-wide before this change.

### Decision

Replace both implementations with one shared capture form, used identically by onboarding and My Folks. Tapping "Add someone" goes directly to the form — no "someone in my life" vs. "new connection" choice first. Field order: choose from contacts (optional) → photo (optional) → name → category (colorized pills, always overridable, never blocking) → phone (optional) → one voice-or-text "what Hearth should remember" field.

### Rationale

One implementation cannot silently diverge from itself. A single, honest, low-friction form also doubles as the moment onboarding teaches the voice/text capture pattern used everywhere else in Hearth.

### Alternatives considered

Keeping the entry-point choice but fixing only the phone-field bug in place — rejected because it would have preserved two parallel implementations that could drift again, and the underlying `intent` split the choice existed to support was already dead.

### Consequences

The multi-note/special-dates fields from the old "new connection" path are gone from first capture; a detail or date can still be added afterward from the person's edit sheet. "Spark" and "intent" no longer appear anywhere in the add flow, including internally — the concept was already inert.

### Status

Accepted

---

## 2026-07-23 — Calendar connect is also offered during onboarding

### Context

Calendar connection (2026-07-16) is optional and previously offered only from You settings, discovered later if at all. The point where it's most useful — choosing a weekly Hearth Gathering time — happens during onboarding, before the user has any reason to visit settings.

### Decision

Add an optional, clearly skippable "Connect calendar" button to onboarding's Hearth Gathering day/time step, reusing the existing calendar permission pathway (`hearthToggleCalendar`) rather than a second one. Copy states plainly that iOS will request full calendar access even though Hearth only reads free/busy timing, and never blocks the primary "Set my Hearth Gathering" action.

### Rationale

Asking for a permission only when its benefit is immediately visible, and only as an optional secondary action, keeps the ask honest without adding onboarding friction.

### Consequences

Calendar connection now has two discovery points (onboarding and You settings) instead of one. Both call the same underlying toggle, so there is only one permission implementation to keep honest.

### Status

Accepted

Superseded in part by the 2026-07-27 onboarding inversion: the calendar offer no longer appears during onboarding, because onboarding no longer contains a scheduling step. The weekly time and any calendar connection are now reached after the first Gathering, or from You. The principle — ask only where the benefit is visible, always skippable, one shared implementation — is unchanged and is what motivated the move.

---

## 2026-07-27 — Onboarding gives the experience before asking for the commitment

### Context

Onboarding asked for a weekly Gathering time on its second screen, before the user had named a single person or seen what a Gathering was. It then collected photos, phone numbers, important dates, and voice notes for each person, and manufactured a synthetic "first intention" that stood in for a real plan. Setup came first; the reason for it came last.

A latent data-loss bug made this worse: the commit step replaced the people list wholesale and reset stories, events, and commitments to empty, so re-entering onboarding with existing data erased it.

### Decision

Invert the order. Onboarding is now: a promise, one person, what they are to you, an optional one more — then a hand-off into the real Hearth Gathering with the person just named. The weekly time, and notification permission, are offered on that Gathering's finish screen. People are written to real storage the moment they are kept.

### Rationale

A user cannot meaningfully consent to a weekly ritual they have not seen. Asking afterward means the commitment is informed. Using the real Gathering rather than a tutorial replica means the first thing the user learns is the actual product, and there is no second implementation to drift.

### Alternatives considered

A simplified Gathering replica inside onboarding — rejected because it duplicates the card, the swipe binding, and the plan-saving path. Requiring one person per relationship category — rejected because not everyone has one of each, and it turns onboarding into contact management.

### Consequences

Onboarding is five screens instead of six and collects a name instead of a profile. The first Gathering carries first-run behavior: buttons lead instead of gestures, the calendar panel is suppressed, and the shortest path to a saved plan is three taps. `hearth_first_gathering_v1` tracks that state. Because onboarding is marked finished before the Gathering opens, an abandoned first Gathering leaves a usable Hearth rather than a trapped one.

### Status

Accepted

---

## 2026-07-27 — Hearth is positioned around mental load, not relationship drift

### Context

The prior positioning — *"Hearth helps you show up for the ones you love, at the right time"* — framed the problem as relationships fading because attention drifts. That framing was not comprehensive enough. It described a symptom, put the user implicitly at fault for it, and did not name what the product actually does, which is take custody of things so the user stops rehearsing them.

### Decision

Reposition around the mental load: *"Hearth carries the mental load that the world throws at you, so you have more room to show up."*

The problem is that a full life produces more than one mind can hold — not a lack of love and not a lack of discipline. The core loop becomes **Notice → Hold → Surface → Show Up → Remember**, with **Hold** named explicitly as the stage that makes the rest possible.

Adopt as a governing rule: **naming the load is not assigning blame.** Hearth may always state the problem plainly. Hearth may never imply the user caused it, that a person was let down, or that the user is behind. What separates relief from guilt is where the copy locates the cause — in the volume of life, or in the user's character.

### Rationale

The load framing is more honest about the mechanism, more comprehensive about scope (dates, promises, details, and unfinished threads, not only contact frequency), and moves the user from potentially-neglectful to legitimately-overloaded. It also raises the ambition: the goal is not merely preventing loss but participating more fully — gathering, celebrating, grieving together, following through.

### Alternatives considered

Keeping the drift framing and widening it — rejected as still describing the symptom. Avoiding the term "mental load" because of its association with domestic-labour research — considered and set aside by the owner; the term names the thing accurately and the surrounding copy carries the meaning.

### Consequences

`docs/PRODUCT.md` becomes the single home for positioning; `AGENTS.md`, `README.md`, and `docs/product/vision.md` reference it rather than restating it. Two new principles are enforceable: *carrying the load is the product* (§8a) and *capacity is finite, passing is healthy* (§8b). `docs/COPY.md` gains the cause test and the debt test, and bans elapsed-time counts addressed to the user.

The core-loop document gains specifications for capture and custody, which previously had no stage of their own. "Learn" is recorded as a direction rather than a sixth stage: none of it is built, the user does nothing in it, and adaptive per-person frequency raises an unresolved question about whether learned per-person state differs meaningfully from the relationship scores Hearth forbids. That question must be answered here before any of it is built.

### Status

Accepted

---

## 2026-07-27 — The interface is arranged around the loop, not around the screens it grew into

### Context

The core loop — Notice → Hold → Surface → Show Up → Remember — was settled two commits earlier. The interface was never rebuilt around it; it grew screen by screen, so the five tabs and the five stages did not line up.

Four mismatches, each verified in code:

- **Notice had no global affordance.** The central spark navigated to the fire screen on the first tap and only began recording on the second. Typed capture had zero entry points anywhere in `index.html` — Fireside was reachable only as a side effect of speaking.
- **Surface was filed inside a library.** The Hearth Gathering, the weekly centerpiece, lived as a card in the Tales tab next to a search index and a person directory.
- **The app launched on the fire screen.** A returning user with three open plans saw a dark room and a prompt instead of their plans.
- **Three complete sheets had no entry point at all**: the reach prompt, the event planner, and the calendar-file export — the last lost its button to a later `renderPeople` override.

### Decision

1. **The Gathering is entered from Tending.** Surface and Show Up are adjacent stages; the Gathering creates exactly what Tending holds. The Gathering becomes a presentation layer over whatever screen the user came from, and returns them there. Tales becomes only a library.
2. **The central spark captures from anywhere**, in one tap, with a visible *type instead* alongside it. Notice becomes reachable from every tab.
3. **Five tabs and the central spark stay.** The mismatch is fixed by moving capabilities between and within tabs, not by changing the tab bar.
4. **The app launches on Tending** — the stage a returning user is actually in.
5. **Unreachable surfaces are resolved rather than left in place.** Calendar export is restored to plan cards; the reach prompt and event planner are deleted as superseded.

### Rationale

Every stage of the loop should have one obvious home. A user who has finished onboarding should be able to find each of them without being taught. Burying the weekly moment inside a library made the product's centerpiece the hardest thing to reach, and gating capture behind a screen change made Notice cost a navigation the user did not ask for.

Keeping the tab bar fixed keeps the change to information architecture rather than redesign, which is what `docs/DEMO_BASELINE.md` protects.

### Alternatives considered

Giving the Gathering its own tab — rejected because it would change the navigation composition the baseline preserves, and because a weekly moment does not deserve permanent real estate. Leaving the Gathering in Tales and adding a second entrance from Tending — rejected as two doors to one room, which is how the duplication started. Making the spark's first tap navigate and second tap capture, as today — rejected because it makes the cheapest stage in the loop cost the most taps.

### Consequences

`docs/DEMO_BASELINE.md` changes in two places: Tales no longer carries the Gathering entrance, and Tending does. The Gathering's exit is no longer hard-coded to a single screen. The smoke tests' assumptions about the launch screen and the Tales-hosted Gathering are updated with the code.

This does not reopen onboarding, which was reworked in `6930568`, and it does not add a tour or coach marks. What each surface is for is explained by its own first-visit empty state, in the loop's language.

`docs/FEATURE-MAP.md` is created as the standing map from built code to loop stage, because no document mapped features to the loop and the traceability matrix that was meant to had gone stale.

### Status

Accepted

---

## 2026-07-28 — Recording is global, and the hearth is held rather than tapped

### Context

Tapping the centre hearth navigated to the Hearth screen before recording, and leaving that screen ended the recording outright (`go()` cleared `hearthListening`). Recording also drew two floating controls, "Stop and review" and "Cancel recording", over the fire.

### Decision

The hearth records wherever the user already is; it never navigates. Hold for 350ms to begin, tap to finish and open review. A tap with nothing recording shows a hint rather than doing nothing. The two floating controls are removed: discarding is offered at review, where the words are visible, and review gains "Keep recording" alongside Keep, Edit, and Let go.

### Rationale

A thought worth capturing arrives while the user is looking at something else, and making them leave that place first is how the thought gets lost. Holding prevents an accidental brush against the nav bar from opening a microphone, while tapping stays the light action because finishing is the one the user always means. A cancel button during recording is a panicked choice; discarding at review is an informed one.

### Consequences

`body.recording .navbar>.navitem{opacity:0; pointer-events:none}` was removed — hiding navigation made sense when capture only happened at the fire, but would now strand the user on whatever screen they started from. Recording state is reported by a heartbeat on the spark and a live region outside the screens. Assistive tech and keyboards keep a plain activate, since a hold gesture cannot be performed by VoiceOver; this needs verification on a device.

### Status

Accepted. The gesture is unchanged — hold to begin, tap to finish, from any screen — but
what it holds is now the realtime agent rather than local transcription; see 2026-08-01
and 2026-08-10.

---

## 2026-07-28 — The Gathering separates who from how

### Context

The forward stage asked "who" and "how" on the same card. "Show up" appeared three times with two different behaviours — the in-card button opened a sheet, the control below opened an inline composer, and swipe-right did the latter. "Gather people" had three entrances. The instruction "take one person at a time" appeared twice. The stage did not fit on one screen.

### Decision

Planning forward runs Gather → triage → the yes pile. Gather is asked first, across the week. Triage presents one card carrying no actions at all, answered with "Not this week" or "This week"; swipe-right records a yes and schedules nothing. The yes pile then offers Show Up per person. Each of "show up" and "gather people" has exactly one entrance.

### Rationale

Whether something should be one evening together is only answerable across people, never from inside a single person's card — and settling it first shrinks the queue, because anyone carried by a group plan never comes up individually. Separating the two questions is also what lets the whole decision fit on one screen.

### Consequences

Supersedes the 2026-07-20 entry "Show Up replaces direct plan creation on swipe right": swipe-right no longer opens Show Up. The Context and Timing tiles are removed and the timing phrase joins the relationship line. A yes is stored in `hearth_swipe_kept_v1` and expires with the week exactly as a pass does, so an unplanned yes never becomes a backlog.

### Status

Accepted

---

## 2026-07-28 — Hearth suggests gatherings only within a user's own categories

### Context

`CATEGORIES` defaults to family, friends, mentors, professional, and special. These describe a relationship to the user, not a social circle: two people both tagged "friends" may never have met.

### Decision

Hearth may name a user's own category and invite them to pick who comes. It must never propose that two named people belong in a room together. The user's own selections are not restricted at all.

### Rationale

Suggesting dinner for two people who have never met is precisely the false certainty the product forbids. The user knows who has met whom; Hearth cannot.

### Consequences

Group suggestions stay category-scoped. The composer continues to scope person chips to one category, while a user creating a plan by hand may combine anyone.

### Status

Accepted

---

## 2026-07-28 — Calendar access widens to event titles, with fresh consent

### Context

Calendar reading kept only start, end, and all-day, discarding titles. The permission copy promised "only reads timing to suggest good moments." Offering to bring someone into something already planned requires knowing what that something is.

### Decision

Hearth reads event titles as well as times, and the permission copy is rewritten to say so. Guest lists are deliberately not read. Consent is versioned by scope: anyone opted in under the old wording is switched off once and asked again against the new copy.

### Rationale

Consent to less is not consent to more, so a switch flipped under the narrower promise cannot silently carry over. Guest lists would let Hearth match a calendar against the user's people, which is a far larger step than this feature needs — the user chooses who comes, as everywhere else.

### Consequences

`hearth_calendar_scope` records the agreed scope; `event-titles-v2` is current. The Gather step shows only evening and weekend events, which keeps daytime appointments out of view. Nothing is written to the calendar and no event text leaves the device. Reading guest lists would require its own decision and its own consent.

### Status

Accepted

---

## 2026-07-28 — The weekly look back tells what happened, not how much

### Context

The look back opened with three counters: memories saved, promises carried, threads open.

### Decision

The look back names people and what the user did for them. No counts, no totals, no streaks. A first Gathering says plainly that there is nothing behind it yet.

### Rationale

A number invites the user to judge whether it was enough, which is a scoreboard for a relationship. "You showed up for Molly and Sam" is the same week told as something they did. The first-week state matters most: an empty review would read as a failed start rather than a beginning.

### Consequences

The `wrapped-stats` tiles are gone from this stage. Highlight footers say what a moment did rather than what it counted toward.

### Status

Accepted

---

## 2026-07-28 — Mid-week nudges for a yes with no plan

### Context

Someone can be given a yes during triage and never receive a plan. Without any follow-through the yes simply evaporates.

### Decision

One reminder per person, roughly mid-way to the next Gathering, naming the person and stating that no plan is needed and letting it wait is fine. It disappears when a plan is made for that person, and expires with the week regardless.

### Rationale

This is the user's own stated intention returning to them, not an invented obligation — which is what separates it from engagement bait. The copy has to carry that: it offers a message as sufficient and names waiting as an acceptable answer.

### Consequences

Delivered through the existing gentle-reminders system and silenced by both the master switch and the promise category. Opening one goes to Show Up for that person, since acting is the point of the nudge.

### Status

Accepted

---

## 2026-07-29 — The fire is a surface, not a place

### Context

Hearth had a screen of its own that nothing in the navigation could reach. The spark already recorded from anywhere without navigating, so the screen survived only as the render target for the recording state machine and as the home of the follow-up question — which meant the follow-up was never asked, because the only thing that triggered it was arriving at a screen no one could arrive at.

### Decision

The fire is presented over whatever screen the user is on, for as long as it is being spoken to, and settles away when the words move to review. It is opened by `openHearth()` and never by `go()`. The follow-up question moves to Tending. Reminder taps land on Tending rather than on the fire.

### Rationale

A place to speak is not a place to be sent. Presenting the fire keeps the user where they were, which is the same reason capture was made global in the first place. Tending is where the user already is, so a question asked there is a question that actually gets asked.

### Consequences

`screen-insights` keeps its markup and element ids as the fire's render surface, so the recording state machine is unchanged; it is no longer a `.screen` and no longer appears in `go()`. When voice is genuinely unavailable, capture opens the typed review surface instead of a fire that cannot hear.

### Status

Superseded by 2026-08-01 ("Hearth conversation has no standalone surface or local-capture
fallback"), which deleted the fire surface entirely. The firelight survives only as the
noninteractive ambient layer behind the current screen while the agent is awake.

---

## 2026-07-29 — Looking someone up is one field, not four sort modes

### Context

Sorting My Folks by group, name, upcoming date, and hobby was requested. Group, name, and date were already derivable; hobby was not, because details are free text rather than a taxonomy.

### Decision

One search field on My Folks that matches against name, group, and the saved details and dates. All words must match. Empty query returns the ordinary grouped list.

### Rationale

Sorting by hobby would require the user to maintain a tag vocabulary, which is the CRM shape Hearth is not. Search over free text finds the same people with nothing to maintain, and one field is calmer than a row of sort controls on the quietest screen in the app.

### Consequences

Hobbies stay unstructured. A search with no matches says so plainly rather than showing an empty list. Archived people are searchable too.

### Status

Accepted

---

## 2026-07-29 — "Fireside" is retired as an internal name

### Context

The capture and review dialog was called Fireside in code while the product called the same idea Hearth. One user-facing string had leaked the internal name.

### Decision

Code identifiers, CSS classes, and element ids use `hearthReview` / `hearth-review`. The `localStorage` keys keep their `fireside_` prefix.

### Rationale

The keys are the only record of a tester's people and memories. Renaming them would orphan every existing install for a purely cosmetic gain. `HearthReview` rather than `HearthCapture` because `window.HearthCapture` already names the Action Button coordinator.

### Consequences

Historical entries in this log and in `docs/UI-LOOP-ALIGNMENT-PLAN.md` still say Fireside, because they record what was true when written. Current-state documentation was updated.

### Status

Accepted

---

## 2026-07-29 — The first Gathering opens on a person, never on the group question

### Context

The Plan-forward stage asks "Anything worth doing together?" before it shows anyone, because whether people belong in one evening is only answerable across the week rather than from inside one person's card. For a user arriving straight from onboarding, that meant the first Gathering opened on a screen with nobody on it, under a header promising "Who needs your warmth this week?" — read, correctly, as Hearth having found no one.

### Decision

The gather step is skipped on the first Gathering unless a group plan already exists. Every Gathering after that keeps asking it first.

### Rationale

Onboarding ends by promising one person and one small way to show up. The first Gathering has to deliver that promise before it introduces a second idea. A returning user has context for the group question; a new one has none, and there is nothing to gather around yet anyway.

### Consequences

`gatherStepApplies()` reads `hearthFirstGathering.pending()`. Once the first Gathering is finished the ordering is unchanged, so the reason the step comes first still holds for every week after.

### Status

Accepted

---

## 2026-07-29 — The Hearth review surface carries words only

### Context

`#hearth-review` held a second fire: a flame, a rotating invitation, floating hint chips, and its own recorder. It was surfacing between speaking and saving, and appearing on its own elsewhere. The Hearth surface already owns the fire and hold-to-talk.

### Decision

The review surface is a typing field, its prompt, and the confirmation card. The flame, glow, sparks, log, and hint chips are deleted, along with `fsTyping`, `emitSpark`, and `tendingHealth`, which existed only to drive them.

### Rationale

Two fires in one app is one too many, and the resting state of this one duplicated a surface the user had usually just come from. Deleting it removes the flash rather than chasing each path that could reveal it.

### Consequences

"Type it instead" opens a plain composer. `tendingHealth()` is gone, so nothing varies the interface by how well the user has been doing — which suits a product that does not score anyone. The surface states its own light-on-dark ink because its background stays dark in both themes.

### Status

Accepted

---

## 2026-07-29 — The calendar offers what stands out, not what fills the evening

### Context

The Gathering listed calendar events a gathering could be built around, choosing anything in the coming week that was not all-day and started after 4pm or fell on a weekend, then showing the first four by time. On a real tester's calendar that surfaced "Be present with family", "Dinner/Lunch prep", "For fun/yardwork" and "Prayer time!/Shower", each with a "Bring someone" button. Personal routine blocks cluster in exactly the hours the filter treated as social, and sorting by time then taking four meant a single day's routine consumed every slot before a genuine occasion later in the week could be reached.

### Decision

Rank by how much an event stands out from the user's own week. A title that appears three or more times across the week is a rhythm and is dropped. What remains is scored on duration, with evening and weekend timing reduced from a gate to a lean. At most two are shown, and when nothing clears the bar the section does not appear.

### Rationale

The old rule was not neutral about which events are social — "evening means social" is a guess, and on a calendar of self-care blocks it is the wrong one. Counting repeats is an observation about the calendar rather than a claim about the user's life: it needs no vocabulary, it cannot be culturally narrow the way matching words like "dinner" would be, and it calibrates itself to whatever a given week looks like.

Detection stays inside the existing seven-day, titles-and-times consent scope. A wider or backward-looking read would catch weekly rhythms more reliably, but it would widen what the permission copy promises and force every existing tester to consent again. Daily blocks — the ones that caused this — are fully visible within the week already, and weekly events that survive the filter tend to be real occasions.

### Consequences

The section is empty far more often, which is the honest answer and is what makes "Bring someone" stop reading as absurd. `hearthCalendar.gatherings()` may return nothing on a full calendar. Events shorter than 45 minutes are never offered. Attendee lists and locations remain unread, though both would be stronger signals, because neither is inside the granted scope.

### Status

Accepted

---

## 2026-07-31 — Capture and review happen on the fire, not on a surface of their own

### Context

`#hearth-review` was a separate full-screen surface holding the typed composer and the *Keep this memory?* card. Reaching it meant leaving the Hearth surface: speaking to the fire closed the fire and opened the review, "Type it instead" replaced the fire with a composer, and the Action Button landed there whenever speech was unavailable. Stripped to words only by the 2026-07-29 decision, its resting state was a heading, a field, and a button on a black screen — the fire's own greeting, prompt, and embers gone, with nothing to say where the user was.

### Decision

Delete the surface. The typed field and the review card become a layer on the Hearth surface itself (`#hearthCapture`, `.hh-capture`), presented over the firelit room. The fire's own words carry the invitation, so a person or a finished plan is named once rather than repeated by a second heading. `openHearthReview()` raises the fire if it is not already up; `closeHearthReview()` settles it, returning the user to the screen they came from.

### Rationale

The words were already spoken to the fire; sending them elsewhere to be kept made the app change places at the one moment the user was most engaged. One surface also removes the class of bug where the composer appeared on its own: there is nothing left to appear.

Every route now lands on the hearth, including the Action Button when voice is unavailable — the reason this was raised. Typing stays, on the fire: it is the only way in for anyone who cannot or will not speak, and removing it would have made voice a requirement.

### Consequences

`#fsPrompt` and the close button are gone; `#hhPrompt` is the single heading, and the review is dismissed through the card's own actions or "Not now". Navigating away mid-review closes it properly, so a plan or gathering behind it is left resolved rather than half-asked. `setBackgroundInert` now walks three levels — the layers beside the app shell, the screens and navbar beside the fire, and the fire's resting words — because capture is nested rather than a sibling of everything. The navbar stays visible and is dimmed while capture is open.

Neither the capture layer nor the review card animates `visibility` any more. Doing so left the field and the review actions rendered but unfocusable for the length of the animation, which broke keyboard and VoiceOver access to them.

Element ids and CSS classes for capture read `hearthCapture` / `hh-capture` rather than the `hearth-review` of 2026-07-29. The `openHearthReview` / `closeHearthReview` function names are unchanged, and `localStorage` keys are untouched.

### Status

Superseded by 2026-08-01 ("Hearth conversation has no standalone surface or local-capture
fallback"). Manual memory entry and the Keep/Let go boundary survive exactly as that
decision preserved them — an ordinary sheet that never starts a microphone — but they no
longer live on a fire, because there is no longer a fire to live on.

---

## 2026-08-01 — The realtime agent operates the existing Hearth through a gated harness

### Context

Hearth's agent-native direction requires live conversation to understand the current screen and operate existing workflows. The approved interface is frozen for this phase, while the repository has no approved realtime transport, ephemeral-credential broker, or consent covering remote audio and relationship-context processing.

### Decision

Keep Tending (`screen-home`) as the foundational Hearth home and keep the center spark as the existing contextual Quick Action. Add a transport-neutral harness with compact screen-context providers, allowlisted typed actions, serialized execution, verified persistence, shared UI refresh, and application-enforced confirmation. The session is never a source of truth and may not write DOM, global state, or storage directly.

In-app Quick Action preserves the current screen and object. A trusted external App Intent first opens Tending, then summons Hearth. The full fire remains an expanded presentation rather than a navigation destination. The bottom navigation, layouts, components, styling, motion, and manual workflows do not change.

A live remote session remains disabled until Hearth has an approved provider and ephemeral-credential boundary plus explicit, versioned consent for the audio and relationship context that would leave the device. Calendar tools may return locally derived availability only; raw event titles and unrelated records are not model context. Consequential external actions, deletion, sharing, and sensitive saved meaning remain behind application-controlled review or confirmation and cannot be authorized by model instructions or spoken assent alone.

### Rationale

This gives the realtime model a narrow, testable way to understand and operate Hearth without creating a second state system, an unrestricted mutation surface, or a redesign. Keeping transport and consent injected prevents a structural integration from silently widening Hearth's privacy promise.

### Consequences

The harness can be verified with a fake transport before any remote data is sent. Existing local voice capture remains the fallback while the transport is unavailable. New agent actions must correspond to current manual capability, validate object identity and context revision, persist through Hearth's existing stores, update existing components, and fail without partial state when persistence does not succeed.

### Status

Accepted, with one consequence superseded. The harness, the context providers, the typed
allowlisted actions, the confirmation policy, and the injected transport all stand. The
line in Consequences reading "Existing local voice capture remains the fallback while the
transport is unavailable" was reversed later the same day by "Hearth conversation has no
standalone surface or local-capture fallback": an unavailable transport now opens nothing
at all. 2026-08-10 closes the harness's remaining open edges.

---

## 2026-08-01 — Hearth conversation has no standalone surface or local-capture fallback

### Context

The transport-neutral agent harness had been wired around the old full-screen fire presentation and retained local speech transcription as its unavailable-state fallback. That preserved an obsolete conversational destination and two competing speech paths after Hearth's realtime identity moved into the contextual center control.

### Decision

Delete the standalone Hearth/fire surface and the center control's legacy local-capture path. Holding the center Hearth control starts or stops the realtime agent over the current screen and never navigates. A trusted App Intent opens Tending and invokes the same realtime-only control. When the approved transport or matching consent is unavailable, Hearth says so through the existing visible/live status and opens no substitute conversational UI.

Move the established firelight backdrop into Tending as a restrained, noninteractive, theme-aware decorative layer behind the existing layout. Do not move the fire's greetings, quotations, prompts, ambient animation, capture controls, or cards.

Keep manual memory entry and the Keep/Let go consent boundary as an ordinary existing sheet. It is not a conversational destination, never starts a microphone, and remains available to Tales, follow-up reflection, source completion, and agent-proposed drafts. Local speech support used by unrelated person/detail fields remains outside this decision.

### Rationale

Hearth is the agent operating through the foundational Tending experience, not a place the user is sent. One realtime entry point prevents the retired recognizer from being mistaken for the new agent, while retaining explicit memory review protects accessibility, manual workflows, data ownership, and confirmation policy.

### Consequences

The earlier 2026-08-01 decision's expanded-fire presentation and local-capture fallback are superseded. The realtime control will remain unavailable in this repository until an approved provider, ephemeral-credential boundary, and versioned remote-processing consent are injected. Tests must verify that center and external invocation preserve context, never open a page or fallback capture, and announce unavailable state truthfully.

### Status

Accepted

---

## 2026-08-03 — Gathering decisions use buttons and unfinished progress resumes

### Context

The one-person Gathering step duplicated its visible `Not this week` and `This week` controls with an undisclosed swipe gesture, lateral motion, and a teaching toast. Leaving the Gathering also reset its stage and group-step state, so an interrupted Gathering could not be finished later.

### Decision

The visible buttons and Undo are the complete triage interaction. Remove drag handling, gesture signals, swipe teaching, and lateral card motion. Persist a versioned, week-scoped progress marker containing the stable stage, group-step completion, and current person identity. Closing or changing tabs preserves it; carrying the Gathering into Tending or entering a new week clears it.

### Consequences

The earlier swipe decisions are superseded. Stage changes return the Gathering scroller to its own top without moving the page viewport, and use opacity-only fade-in. In-stage button choices do not animate the card away.

### Status

Accepted

---

## 2026-08-03 — Reach Out records a truthful outcome before completion

### Context

`I reached out` previously completed and removed a plan, created a separate unlinked commitment, and deferred the outcome behind a toast. This made `Not yet` unable to correct the original plan and left the details prompt disconnected from the action just taken.

### Decision

`I reached out` first enters a linked reflection-pending state and immediately asks what happened: connected, waiting for a response, felt hard, or did not reach out. Connected and hard complete the plan and open the existing reviewed, person-scoped memory capture. Waiting remains open without repeat prompting. Did-not-reach restores the intention so it can remain in Tending or be released.

Reach Out may be kept without a time or assigned an exact local date and time. Calendar access and genuine availability suggestions remain only in Make Time.

### Status

Accepted

---

## 2026-08-03 — Whole Contacts import is explicit, previewed, and atomic

### Context

Hearth previously allowed only a single native contact picker. The owner requested an option to import the full address book and to bring over recorded fields including birthdays.

### Decision

Add a separate, explicit whole-Contacts import action. Before requesting iOS access, list the fields Hearth will read. After the native read, show the number found and the number matching existing Hearth people, and require a second confirmation before writing. Import all plugin-supported contact fields locally, including birthday components and the stable native contact ID. Match by native ID, normalized phone, or normalized email, never name alone. Preserve Hearth-authored values when enriching a match, and make the batch atomic: if persistence fails, restore the entire prior people collection.

This supersedes the selected-contact-only scope. No one is contacted and nothing is sent off device by this import.

### Status

**Superseded 2026-08-17** by "A contact is an identity; a Hearth Person is a relationship".
The import no longer exists. Granting Contacts access now builds a searchable identity index
and creates nobody; people become Hearth People one at a time, with a reason. What survives
from this entry is the identity ladder — match on the stable native id, then normalized phone,
then normalized email, never on a name alone — which is now the dedup rule inside promotion,
and the rule that Hearth-authored values are never overwritten by a contact.

---

## 2026-08-03 — Groups are private, explicit sets of people, not categories

### Context

Hearth already grouped My Folks by relationship categories and stored participant snapshots on ad hoc group plans and Group Memories, but it had no authoritative Group or membership record. Calling a category a Group would falsely imply that everyone in it belongs together, while an onboarding-only label would disappear into an uneditable dead end.

### Decision

Add a locally persisted, versioned Group store with stable Group IDs and explicit membership records referencing existing Person IDs. Categories continue to describe each person's relationship to the user; Groups record only people the user explicitly says belong together.

During onboarding, offer optional Group creation only after the user has deliberately added at least two people. No member is preselected, and bulk-imported Contacts are not proposed as members. The same Group editor remains available afterward from My Folks so names and active membership can be corrected. Groups are private to the user's Hearth: creation never notifies members, grants access, creates a plan or memory, changes a category, or changes the person-first opening of the first Hearth Gathering.

For this bounded slice, Groups support creation, editing, and archival. Existing ad hoc group-plan and Group Memory snapshots are not silently migrated. Permanent deletion semantics beyond deactivating current Person membership remain deferred until the wider Group lifecycle is approved.

### Rationale

The user knows who belongs together; Hearth cannot infer that from a category, an address book, or recommendation data. One durable source of truth preserves that agency and makes onboarding Group creation correctable rather than ornamental.

### Consequences

The Group store participates in local persistence, native mirroring, backup and restore, reset, and relaunch recovery. Removing a Person deactivates their current Group membership without deleting the Group. Groups with fewer than two remaining active members stay visible and editable instead of disappearing or inventing replacements.

### Status

Accepted

---

## 2026-08-03 — Hearth writes planned times to the calendar and reads where events are

### Context

Hearth read event times and titles and never wrote back, handing a plan off as a local calendar file the user saved themselves. Two things broke against real use.

A plan the user made in Hearth did not exist anywhere they would look for it. The file handoff was honest but it asked the user to finish the job, and a plan that lives only in Tending is a plan the week can quietly swallow.

The larger failure was in the timing suggestions. Hearth offers evenings that "look open" by checking whether anything else occupies them, which is a claim about a schedule and not a claim about a life. A user in Los Angeles was offered an evening with a friend in Utah. The evening genuinely was open. It was also unreachable, and Hearth had no way to know, because event locations sat outside the granted scope.

### Decision

Hearth may create calendar events for plans the user has explicitly reviewed, and may read event locations to judge whether a suggested time is physically reachable.

Writes are bounded. Hearth creates events; it does not modify or delete events it did not create, does not add attendees, and does not send invitations. The user reviews the event before it is written, as they already do for the calendar file. Whether the file export remains alongside the write is an implementation question, not a decision this entry settles.

Locations are read for feasibility only. Hearth uses them to notice that a proposed time sits between commitments in places the user cannot travel between, and to show the surrounding day so the user can judge for themselves. Location text is not stored, not attached to a person, and does not leave the device. Guest lists remain unread, unchanged from the 2026-07-28 scope decision.

This widens the calendar scope, so the agreed scope version advances from `event-titles-v2` to a new version. Consent to less is not consent to more: anyone who opted in under the old wording is switched off once and asked again against copy that names locations and writes plainly. This supersedes the read-only scope of the 2026-07-22 EventKit decision and the "nothing is written to the calendar" scope of the 2026-07-28 decision. Both remain accurate for everything else they cover.

### Rationale

The two changes are one change. Writing a plan into the calendar is only worth doing if the time is real, and the time is only knowable as real with location. Shipping the write alone would put more confidently wrong times on the user's calendar than before, which is worse than the file handoff it replaced.

Location is a wider read than title, and it is being taken for a narrow purpose: answering a question the user already asked Hearth to answer. Reading it to judge reachability and then discarding it is a materially smaller step than retaining it, and retaining it buys nothing this feature needs.

### Consequences

Permission copy and the calendar section header in `js/app.js` stated that Hearth never writes, and each became false the moment the write shipped. Both changed in the same commit as the code. The scope constant moved from `event-titles-v2` to `event-locations-and-write-v3`.

Existing calendar users lose access once and are asked again. This is a visible cost and the correct one.

One thing the implementation settled that this decision had left open: Hearth does not judge reachability itself. Deciding whether you can get from Provo to Los Angeles needs distances, distances need geocoding, and geocoding is a network call on exactly the data the local-only guarantee protects. So the planning step shows the events either side of a proposed window with their places and times, and says nothing about whether the gap is enough. The user can already tell. This keeps the feature inside the guarantee and inside "AI carries attention, the user carries intention."

Hearth can now be wrong in a new way: a feasibility judgment that wrongly rules a good time out. Suggestions stay suggestions, the surrounding day stays visible, and manual time entry stays available everywhere it already is, so a wrong judgment is always overridable.

### Status

Accepted

---

## 2026-08-03 — The realtime voice transport is configured by the owner, never bundled

### Context

The realtime agent harness is built and tested — session lifecycle, typed tools, a confirmation boundary, and no retention of audio or transcripts — but it has no transport, so it reports itself disabled and no voice capture reaches it. Connecting one means audio leaves the device, which is the first time anything in Hearth does.

### Decision

The realtime transport is supplied as an endpoint the person deploying Hearth configures, following the pattern the optional written-reflection endpoint already uses. No provider, key, or address is bundled in the app. The transport stays absent by default, and absent means the harness stays disabled rather than degraded.

Consent is separate from configuration and versioned. A configured endpoint alone never starts a session; the user must agree, against copy that says plainly that speech leaves the device and where it goes. The existing gate that requires both a transport and a current-version consent is the enforcement point and stays as written.

### Rationale

An API key shipped inside the app is readable by anyone who wants it, and a hardcoded provider makes a privacy promise Hearth cannot keep on the user's behalf. Configuration and consent are different questions — one is about what is possible, the other about what the user has agreed to — and collapsing them is how apps end up sending audio no one approved.

Defaulting to disabled keeps the local-first guarantee true for every user who never configures anything, which is the honest default for a product whose main promise is that it holds things privately.

### Consequences

Voice capture through the realtime agent is unavailable until an endpoint is configured, and that is the intended resting state. On-device speech recognition and local interpretation continue to work with nothing configured.

Hearth's privacy claim becomes conditional and must be stated that way: everything stays local unless the user has both configured an endpoint and consented to it. Copy that says "nothing leaves your device" without that qualifier is no longer accurate wherever realtime voice is reachable.

### Status

Accepted. One line in Consequences needs reading against the decision that preceded it:
"On-device speech recognition and local interpretation continue to work with nothing
configured" is true only of the places 2026-08-01 left on-device speech — individual
person and detail fields. It is not a fallback for the hearth control, which opens nothing
when no transport is configured. The consent requirement this entry sets out is
implemented as of 2026-08-10.

---

## 2026-08-03 — Feedback is kept locally and shared only by a deliberate act

### Context

Hearth had no way for a user to say something is wrong, and the owner needs to hear from early users. The obvious implementation posts feedback to a server, which would make Hearth's storage guarantee false for the sake of a feature that is not part of the core loop.

### Decision

Feedback is written to local storage like everything else and leaves the device only through the iOS share sheet, by an explicit user action, reusing the path backup and restore already use. Hearth never transmits feedback on its own and has no collection endpoint.

Feedback carries what the user typed. It does not attach people, memories, plans, or any relationship content, and it does not silently gather diagnostics. If context would help, Hearth asks for it in words the user can read and edit before sharing.

### Rationale

A local guarantee with one exception is not a guarantee, and the exception would be invisible at exactly the moment the user is telling Hearth it did something wrong. Routing through the share sheet costs the owner some volume and keeps the promise intact.

It also keeps the user in the position Hearth puts them in everywhere else: they see what is being sent and they choose to send it.

### Consequences

Feedback arrives only when a user chooses to send it, so the owner sees less of it than a silent pipeline would collect. That is the accepted trade.

Nothing about feedback requires a backend, an account, or a network permission, so this adds no new privacy surface and no new dependency.

### Status

Accepted

---

## 2026-08-03 — The local-only guarantee is audited, and stated with its exceptions

### Context

"Everything stays on your device" is Hearth's central promise and was being made from memory rather than from evidence. Two decisions taken today — an owner-configured realtime voice transport and calendar writes — both put pressure on it, so the claim needed to be established as fact and written where it can be checked, not asserted again.

### Decision

Hearth's storage is local, and the guarantee is stated with the exceptions named rather than as an absolute.

Relationship data lives in `localStorage`, mirrored to Capacitor Preferences so an iOS build survives a WebView storage eviction. Both are on-device. `sessionStorage` holds one flag, `hearth_mirror_restored`, and no relationship content. Hearth uses no IndexedDB, no cookies, no cache storage, and no beacon.

Content leaves the device only in ways the user starts and can see: a backup file written to the app cache and handed to the iOS share sheet, a calendar file, a calendar event they reviewed, and feedback they chose to send. Each is a deliberate act with the content visible first.

The one automatic exception is `hearthAI`, which POSTs to an endpoint the owner configures. It is unset by default, requires `https://`, and stays silent when unconfigured or offline. Where it is reachable, copy must say what it sends. The realtime voice transport follows the same shape under its own entry.

Verified on 2026-08-03 against the current implementation: one `fetch` in the codebase and no WebSocket, XHR, `sendBeacon`, or dynamic import; a full exercised session in a browser harness produced 36 requests, all to the local origin, and left nine storage keys, all of them cleared by Reset Hearth.

### Rationale

A privacy claim that has never been measured is a hope. Stating the exceptions is what makes the rest of the sentence trustworthy: a user who is told "everything is local except X, and here is when X happens" can believe the promise in a way that an absolute quietly contradicted by one code path does not earn.

### Consequences

Two gaps were found by this audit and were closed the same day.

`hearth_ai_endpoint_v1` was written by the AI configuration and appeared in no reset key list, so Reset Hearth left the device still pointed at a configured remote endpoint. It is now in the reset list, and deliberately still absent from `HEARTH_KEYS`: a restored backup must not silently reconnect anyone to an address. The reset confirmation now says "settings" so the copy matches what it clears.

The You screen stated "Your memories stay on this device either way," and when connected, "Connected. Reflections are optional, and your memories stay on this device." `hearthAI.reflect` sends the memory text and the person's first name to the configured endpoint, so both readings were untrue exactly when the feature was on. The row now reads "Optional. While this is off, nothing you write leaves your device." when off, and names what is sent when on. The configuration prompt states what leaves before asking for an address.

Any new persistence must be added to the reset list in the same change that introduces it, and any new outbound call needs its own entry here.

### Status

Accepted

---

## 2026-08-04 — Apple Calendar becomes a two-way shared time layer, built in the current stack

### Context

The owner directed a full two-way Apple Calendar integration: read authorized events, understand availability, create events on confirmation, update linked events, detect changes made in Apple Calendar, and reflect those changes everywhere Hearth shows a plan. The directive was written against a SwiftUI, EventKit, repository-and-view-model architecture.

Hearth is not that application. It is an HTML, CSS, and JavaScript prototype in a WebView, wrapped by Capacitor, with global arrays persisted to `localStorage`. Executing the directive literally would mean rebuilding Tending, Gathering, onboarding, capture, and memories in SwiftUI before any calendar work began, which `AGENTS.md` forbids without approval and which the proposed SwiftUI ADRs have never received.

Two capability facts came out of reading `@ebarooni/capacitor-calendar@8.2.0` rather than assuming it. It does support create, modify, delete, list, calendar selection, recurrence, and event spans, and it returns `lastModifiedDate` and `timezone`, which is what makes conflict detection and time-zone correctness possible at all. It exposes no change observation of any kind and never references `EKEventStoreChanged`, which means the inbound half of the feature cannot be built on the plugin alone.

### Decision

The integration is built in the current stack. The domain model in the directive is adopted as a model — `Occurrence`, `CalendarLink`, and the lifecycle and sync-status enums — and implemented as versioned local JavaScript stores following the `HearthMemories` and `HearthGroups` precedent. EventKit stays behind a boundary of its own, and no rendering code calls the plugin directly. A small native Swift observer is added for `EKEventStoreChanged`, following the `HearthQuickCapture.swift` precedent, because polling on foreground would make "you should not need to restart Hearth" only half true.

Hearth may now modify and delete linked calendar events, each behind explicit confirmation. This supersedes the creation-only scope of the 2026-08-03 entry.

Every surface reads one occurrence. Tending, Gathering, person profiles, notifications, and the agent do not hold their own copies of a plan, and every mutation — tap, voice, or notification — goes through one command layer that owns confirmation, persistence, external write, and the receipt. The calendar is reachable from Tending and from Gathering by a deliberate tap and is never shown by default.

### Rationale

The directive's architecture and the directive's product are separable, and only the product is the point. Repositories, a command layer, an isolated EventKit boundary, and one shared occurrence are all achievable in JavaScript; what a rewrite would add is Swift, not correctness. Shipping behavior in reviewable slices against a working app is worth more than a months-long rewrite before the first plan syncs.

Reversing creation-only is a real cost. The earlier reasoning was that a Hearth able to rewrite your calendar is a Hearth you have to supervise, and that still holds — which is why the answer is confirmation on every external mutation and a receipt that reports what actually happened, rather than a quieter permission. A plan Hearth cannot move is a plan the user has to maintain twice, and two-way sync is not two-way without it.

### Consequences

Linking requires persisting external event and calendar identifiers, `lastModifiedDate`, and cached schedule fields. That is more than the current scope stores, so the consent scope advances again and calendar access is turned off and asked for once more. This is the third re-ask in two days, which is a genuine cost to early users and still correct: the scope really did change each time.

Confirming every external write is in tension with Hearth feeling calm. The mitigation is that confirmation belongs to the mutation, not the exploration — choosing a tentative time in a Gathering writes nothing and asks nothing.

`EventSpan` in the plugin offers only this-event and this-and-future. Editing an entire recurring series is therefore not expressible without native work, and Hearth will say so rather than silently applying a narrower change.

The native observer adds Swift to a project whose product logic is otherwise entirely JavaScript, and it must be kept small enough to stay reviewable: it observes, it notifies, it does not decide.

### Status

Accepted

---

## 2026-08-05 — The calendar carries the relationship, and a deletion there is a deletion here

### Context

Three judgement calls from the two-way calendar build were put to the owner, and two were reversed. The reasoning below is theirs; what is recorded here is the decision and what it costs.

The third was a defect rather than a judgement: the domain stack was assembled the first time the calendar sheet was opened, so a command arriving before that — from the agent, a notification, or a restored session — found nothing wired and refused. A confirmation gate that fails closed is correct; failing because the machinery was never assembled is not the same thing, and read to the user like a permission problem.

### Decision

Hearth writes the relationship into the calendar event. Who a plan is with, by first name, and what it is for travel in the event's notes. Apple Calendar is meant to be one shared time layer rather than a thin copy of the schedule, and a calendar entry that cannot say who you are seeing is not carrying the plan.

An event deleted in Apple Calendar deletes the plan in Hearth. The two are one layer in both directions.

The command stack is built at load. The fail-closed confirmation gate stays exactly as it was; it is a backstop, not the mechanism.

Deletion carries a standard of evidence that the other rules do not need, because it is the only one that destroys something. Absent from the window a lookup searched is not proof — an event dragged eight months forward is still an event, and is taken as a reschedule. A read that failed is not proof of anything, and leaves the plan alone. Only a clean year-wide sweep finding nothing removes a plan. A revoked permission stops the whole pass before it examines anything, so losing calendar access can never empty Hearth. Memories are in their own store keyed by person and are never touched by any of this.

This supersedes two parts of the 2026-08-04 entry: that no relationship detail reaches the calendar, and that an external deletion is never mirrored.

### Rationale

The first two reversals both follow from taking "one shared time layer" literally. If the calendar is where plans live, it has to hold enough to be read as a plan, and it has to be a place the user can delete from. Half-mirroring — where the calendar shows a bare title and deleting there leaves a ghost in Hearth — is the arrangement that makes people stop trusting either surface.

The cost is real and is not hidden. A friend's first name in an event travels wherever that calendar syncs: iCloud, a work account, a calendar someone else can see. That is a wider exposure than any earlier version of this feature, and it is why the scope version advances again and the permission copy says so in plain words rather than in a footnote.

### Consequences

The scope advances to `event-relational-write-v4` and calendar access is turned off and asked for once more. This is the fourth re-ask in three days. Each one has followed a genuine widening, and this is the widest.

Permission copy on the You screen and in Make Time now states that the details travel with the calendar, and that deleting one of these events in Apple Calendar also lets go of the plan.

Verifying a deletion costs roughly nine calendar reads, since the year-wide sweep runs in slices. It only runs when an event is already missing from its expected window, so the common path is unaffected.

An accidental deletion in Apple Calendar now loses a Hearth plan. The mitigation is that Hearth says so plainly when it happens, while the user still remembers doing it, rather than letting the loss be discovered later.

### Status

Accepted, except that neither the deletion rule nor the external move rule applies to a plan the
user has already answered for — superseded in part by 2026-09-11 ("Phase 16: what happened
belongs to Hearth, and a calendar cannot take it back"). Its event's deletion or move now unlinks
it and leaves the record as it was. Refined by 2026-09-14 ("Phase 17"): a deletion counts only
while the calendar that held the event is still on the device, and the plan row follows at once.

---

## 2026-08-07 — Reach Out is now-or-a-time; Show Up never refuses a person who is already in Tending

### Context

Reviewed on device. Three complaints, all about the same seam.

Tapping `Show up` on someone who already had an open plan did nothing but show a toast: *"Kelly is already in Tending for this week."* The one intention the user had already saved was the reason they could not act on it.

The Reach Out sheet offered five flat choices — Keep in Tending, Send a message, Call, Send an email, Choose when to reach out — with the first repeated in two positions depending on a first-run flag. Two of the five meant nearly the same thing, and the person reading them had to work out which.

Time was chosen through a bare date input and a bare time input, in two separate places. The owner's words: *"people want planning to be visual."*

### Decision

Show Up opens for a person who already has a plan. It presents what is already held and offers to act on it — reach out now, or move the time. The one-open-plan-per-person rule is unchanged; the two writers adopt the existing plan instead of refusing to create a second one.

Reach Out is two labelled groups: **Reach out now** (Call, Send a message; email when there is an email and no phone) and **Choose a time**. `Keep in Tending` is removed. Choosing a time already puts the person in Tending, so a separate no-time intention was a third option that meant almost the second.

Choosing a time opens the calendar day view with genuinely open windows drawn in the timeline where they sit, as tappable blocks. The date and time inputs remain, strictly as the fallback when calendar access is off, the adapter is absent, the read fails, or the user closes the calendar without picking. Nobody is ever left unable to choose a time because a permission is off.

`Their story` is removed from the Tending hero card. `Reach out now` takes its place, routing to the channel the plan already names. It is deliberately absent from two states: `waiting_for_reply`, because chasing a reply is pressure and it is the other person's turn, and `reflection_pending`, because Hearth has just asked how the last reach went and should not ask for another before it is answered.

### Consequences

This supersedes one clause of the 2026-08-03 entry *"Reach Out records a truthful outcome before completion"*: **"Reach Out may be kept without a time"** is no longer true. Everything else in that entry — the linked reflection-pending state, the four outcomes, and the restore path — stands unchanged.

It also supersedes the part of the 2026-07-20 entry *"Reach Out requires an explicit external tap; Calendar never fabricates availability"* that confined calendar assistance to Make Time. Reach Out may now open the calendar. The guarantee that matters is untouched and was re-verified: suggested windows come only from real events read from the device, and a day Hearth has not actually read returns nothing rather than a guess.

The first-run lead that promoted Keep in Tending is gone, in Reach Out and in the Show Up choice view, because the option it led to no longer exists.

### Status

Accepted — owner-directed, 2026-08-07.

---

## 2026-08-09 — The calendar is edited on the calendar, and a gesture is answered by Undo

### Context

Reviewed on device. Choosing a time from a Gathering opened the day view, and then the day view could only be looked at. The user's words: *"Choosing a time is not letting me edit directly on the calendar, I'd have to exit the calendar and fill out the silly form... I want the calendar to be just like apple calendar where I can add, move, edit events on there."*

The 2026-08-07 entry had already made planning visual — real open windows drawn where they sit — but a tappable offer is not the same as a surface you can work on. Anything Hearth did not itself propose still had to be typed into a date field and a time field, with the day you were describing no longer on screen. A calendar you cannot put a finger on is a calendar you have to hold in your head, which is the load Hearth exists to carry.

### Decision

The day view is directly editable in both modes. Press and hold an empty stretch to make something there; press and hold an event to lift it; drag its body to move it or either grip to change how long it lasts; tap it to open its details, edit them, or delete it. A finger held near the top or bottom edge walks the day under it. Everything the gesture reaches is also reachable without one: every block is a tab stop that opens with Enter, and the day bar carries a plus.

**A gesture on the calendar commits immediately and is answered by Undo, not by a confirmation asked in advance.** The change is written to Apple Calendar as the finger lifts, and a receipt inside the sheet says exactly what happened with Undo beside it, which reverses the write.

Deleting still asks first, and is the only act that does.

This supersedes, for direct manipulation only, the 2026-08-04 rule that every external mutation is preceded by explicit confirmation. That rule stands unchanged everywhere else: the agent, voice, notification actions, and every command that arrives without a hand on the block still pass through the fail-closed gate in the command layer.

In a Gathering, a held time is drawn on the day and writes nothing at all until the plan itself is confirmed. Editing a Hearth-linked event goes through the sync coordinator, so the plan in Tending moves with it; its notes stay Hearth's to write, and are shown read-only.

### Rationale

Confirmation exists so the user sees the sentence and agrees to it. When the user is the one dragging the block, they have already said it — more precisely than any dialog could, because they said it in the shape of the day. A modal after every drag would not be extra consent; it would be the app asking someone to repeat themselves, and it is exactly what makes an editable calendar feel unusable.

What confirmation actually protects is reversibility, and Undo protects that better: it names what happened in words, and it puts it back. The pre-write dialog cannot tell you what a write did, because it runs before the write.

The distinction that carries the whole reversal is *who is holding the block*. An instruction Hearth inferred, heard, or received is unverified intent and must be asked about. A gesture the user performed on the thing itself is not.

Deletion is exempt because Undo cannot honour it: a recreated event is a different event, with a new identifier and no link, and for a Hearth plan the plan is gone with it.

### Consequences

`docs/DECISIONS.md` now holds two rules about external writes that must be read together, and the difference between them is the presence of a hand. A future path that writes to the calendar without a direct gesture inherits the confirmation gate, not this exemption.

An edit made here is written optimistically: the block lands where it was put, and the day is put back exactly as it was — with the reason said plainly — if the calendar refuses. A read-only calendar, a revoked permission, and an event deleted in Calendar a moment ago each come back as their own sentence.

All-day events can have their title, place, and notes changed here but not their hours, because this plugin cannot express an all-day span without risking converting the event to a timed one. Recurrence, alerts, invitees, travel time, and choosing which calendar an event lands on remain Apple Calendar's; new events go to the default calendar and no one is invited.

The pre-write confirmation used by the command layer is a browser `confirm`. Delete now reaches it from a surface built around gestures, which is the first place its plainness is visible; replacing it with a Hearth-shaped sheet is a known, non-blocking follow-up.

### Status

Accepted — owner-directed, 2026-08-09.

---

## 2026-08-09 — Hearth does not read Contacts notes

### Context

The whole-address-book import promised to read the note on each contact card, and asked iOS for it. Since iOS 13, `CNContactNoteKey` requires the `com.apple.developer.contacts.notes` entitlement, which Apple grants only by individual request. Without it, `CNContactStore` refuses the *entire* fetch — not just the note — and the Capacitor plugin reports that refusal as an empty list. Every import found zero contacts, on every device, with permission granted.

### Decision

Hearth does not request contact notes, and does not claim to read them. The import reads names, phone numbers, email addresses, birthdays, organizations, postal addresses, websites, and photos.

### Rationale

The entitlement is not something Hearth can assume it will be given, and a note is the least load-bearing field of the set — everything Hearth actually uses to recognize and remember a person survives without it. Anything a user wants Hearth to hold about someone can be written as a detail in Hearth, where it is theirs rather than borrowed.

### Consequences

Any future projection sent to the Contacts plugin must leave `note` out; adding it silently empties the import rather than failing loudly. The consent sheet names exactly the fields the projection asks for, and the two must be changed together.

Because the plugin returns an empty list for both a refused read and an empty address book, an empty result is never presented as a completed import. It says nothing was added, offers Try again, and does not assert the address book is empty.

### Status

Accepted

---

## 2026-08-09 — A time is chosen in the calendar, not typed into a box

### Context

The Show Up sheet's time step drew a date field and a time field of its own, under a heading that read "Choose a day and time." When Hearth could show the real calendar it opened it on top, so the fields were the thing behind it; when it could not, the fields were the whole step. Both flows — Reach Out's "Find a time in your week" and Make Time Together — shared them.

Two fields and two invisible constraints ("both are required", "it has to be in the future") asked the user to answer, in the abstract, a question their week already answers. They also arrived pre-focused, which on iOS meant the date wheel opened before the sheet had been read.

### Decision

The picker is removed. Choosing a time happens in the calendar, where the day is drawn hour by hour and a time is picked by looking at the week. When Hearth can show the calendar, the step hands the screen straight over; when it cannot, the step says why and offers to connect Calendar if that is what is missing.

### Rationale

Owner-directed, and consistent with what the calendar work was for. A second, lesser way to name a time was not a fallback so much as a fork: it produced times chosen without seeing what else was that day, and it was the only place in the sheet where Hearth could tell the user they had got something wrong.

### Consequences

Where the calendar cannot be shown — Calendar access off and declined, or a build with no adapter — the flow cannot reach a time. This was accepted knowingly. The step is honest about it rather than offering a way around it.

Closing the calendar without choosing returns to the step before it: the activity step for Make Time Together, the reach-out choices for Reach Out. There is no longer a step whose only content was the calendar.

`showUpManualPickerHTML`, `showUpManualContinue`, `showUpSaveReachWhen`, `showUpParseLocal`, `ShowUp.manualDate`, `ShowUp.manualTime`, and the `.showup-error` style went with it.

### Status

Accepted — owner-directed, 2026-08-09.

---

## 2026-08-09 — Opening a step never opens a picker or the keyboard

### Context

Revealing the Gather people composer focused the first control inside it, which is the category `<select>`. On iOS, focusing a select opens its wheel — so the step arrived with a list of categories already covering half of it, before the user had read what was being asked. The activity step had a quieter version of the same problem: with "Something else" chosen, every later chip tap redrew the step and re-focused the text field, raising the keyboard over an answer already given.

### Decision

Opening or redrawing a step moves focus to the step, not into a field. Focus lands on a container that is focusable but not a control, so keyboard and VoiceOver users still arrive at what just appeared. A keyboard or picker opens only in direct response to the tap that asked for it — choosing "Something else" opens its field once, and nothing reopens it afterwards.

### Rationale

A picker that opens on its own answers before the question has been read, hides the rest of the step, and has to be dismissed before anything else can be seen. It is also the loudest possible way to arrive somewhere, in a product that should feel like it is waiting rather than asking.

### Status

Accepted — owner-directed, 2026-08-09.

---

## 2026-08-09 — Steps inside a flow move; selections inside a step do not

### Context

Screens already fade on arrival (`.screen.entering`), and the Hearth Gathering already fades its body between stages (`he-fade-in`). Two places still cut: the Show Up sheet, which replaces its whole body between steps, and the planner, which swaps between the gather step, the queue of people, and the pile at the end.

### Decision

Both use the same `he-fade-in` the Gathering already uses. A change of step fades. A change *within* a step does not: tapping an activity or duration chip redraws the same step and passes `fade:false`, and advancing to the next person in the queue does not fade the stage around a card that carries its own movement. First paint of a planner stage does not fade either — the layer around it is already fading in, and doing both makes the surface arrive twice.

### Rationale

Motion says what changed and where it came from. Fading on every selection would say the screen moved when only an answer did, and would put a delay in front of every tap.

### Consequences

Reduced motion switches all of it off through the existing `prefers-reduced-motion` rule that already covers `.he-fade-in`.

### Status

Accepted — owner-directed, 2026-08-09.

---

## 2026-08-09 — Tending plans are separate intentions with a time-derived before and after

### Context

Show Up adopted an existing open plan for a person, and Tending exposed different controls for proposal, confirmation, waiting, and reflection states. That made a second intention overwrite the first and made the card ask the user to manage Hearth's internal workflow. Completed and canceled plans also had no neutral, authoritative profile history of their own.

### Decision

Every Show Up session creates a new intention. Multiple plans for the same person coexist as separate `PLANS` records with stable IDs; editing one never adopts or rewrites a sibling.

Every Tending card has two visible phases derived at render from its exact scheduled start. Before that instant, including when no exact instant exists, it shows **Reach out** and **Cancel plan**. At or after the instant it shows **How’d it go?** and **It didn’t happen**. Internal compatibility states may remain, but proposal, confirmation, reschedule, and sent-state controls no longer appear on Tending cards. A hold opens the stable-ID editor; keyboard and assistive-technology users can focus the card and use Enter or the context-menu command.

Canceling and “It didn’t happen” close the plan without deleting it, so it leaves Tending and remains in the involved profiles' plan history. “How’d it go?” first writes one idempotent factual canonical Memory (`completed-plan:<plan id>`) for every involved person and only then closes the plan as happened. Reflection and one supported photo or video may enrich that same record; they never create a second completion memory. Calendar-linked changes use the existing command path when the plan already has an occurrence identity. Older creation-only calendar links are not silently migrated or rewritten and must say that their calendar entry remains.

Profile plan history is derived from `PLANS`, including scalar and multi-person associations, and is separate from the Memory Book preview. New lifecycle records use **In Tending**, **Happened**, **Didn’t happen**, and **Canceled**; older released records remain **Let rest** rather than being rewritten as cancellations. Exact plans use absolute dates and undated intentions say plainly that no exact date exists.

Hearth-authored activity defaults use **Lunch** rather than Coffee. Existing user-authored Coffee plans and memories remain unchanged.

### Rationale

An intention is a specific human commitment, not a per-person slot. Time supplies the only phase boundary the user needs, while stable identity preserves sibling plans, truthful history, calendar linkage, and idempotent memory completion. Writing the factual Memory before closing the plan makes retry safe and prevents an optimistic completion from losing the record it claims to have kept.

### Consequences

This supersedes the one-open-plan-per-person and existing-plan-adoption clauses in the 2026-08-07 decision. It also supersedes older Tending-card action models wherever they exposed confirmation or rescheduling controls. Those richer states remain readable for compatibility and history but do not control the visible phase.

The browser prototype stores supported media as bounded local data URLs. It does not promise production media durability, cloud backup, or transcoding. Realtime voice remains gated by the existing transport and consent; when unavailable, the completion follow-up says that nothing was sent and offers manual text into the same Memory.

The stable-ID Tending editor is a bounded exception to the initial-planning calendar-only rule: once an intention exists, its explicit edit window may correct its details, date, time, and duration together. Calendar-linked records still use the calendar command path when they have an occurrence identity; an older creation-only calendar entry is never silently claimed to have moved.

### Status

Accepted — owner-directed, 2026-08-09.

---

## 2026-08-09 — Hearth reports what it recorded, and stops interpreting what it did not see

### Context

A multi-perspective experience audit of the running prototype found three places where Hearth asserted something it had not observed, and one place where the home screen's shape contradicted the product's own capacity principle.

`careFrameFor` decided the line under every Memory Book entry from regexes over the user's own words: "dinner" produced "You helped Ruth feel included in a moment they might have missed"; "talked" produced "You created space for a real conversation." A memory reading "they cried a little and then apologised for crying" fell through to a line congratulating the user on care becoming visible. `bookInsight` reported the same kind of keyword match under the heading "Hearth noticed", as a pattern in the relationship. The Gathering's "Why now" spliced the category label into a sentence — "Because Sofia is Mentors, this is a good week to tend them intentionally" — which is broken English for four of the five built-in labels and for any category a user writes. The Gathering's closing affirmation said "You made room for love this week" and "Hearth will keep them warm" on weeks where nothing was chosen and there was no "them".

Separately, `cardMarkup` rendered every open plan identically, so nine open plans became nine full-width ember "Reach out" buttons down Tending, printing each plan's time twice.

### Decision

Hearth states only what it recorded. The line under a Memory Book entry appears when Hearth knows the fact — a completed plan, a shared event, something spoken aloud — and is otherwise not drawn. The book-level card describes the book (how much is kept, how recent, that it is not shared) under the heading "This book", and no longer claims to have noticed a pattern.

The "Why now" sentence keeps the event and the week and drops the category clause. The candidate card's meta line carries the event's name alongside its timing.

A Gathering that ends with nothing chosen says so warmly and truthfully — "A quiet week is a fine answer" — rather than affirming an act that did not happen. The earned wording is unchanged.

Tending draws one plan as the next step and the rest as the week. Every action stays present, reachable, labelled and full-size on every card; only the ember fill is reserved for the first. The duplicated "Held for …" line is dropped wherever the row above it already carries the same time, and remains in the accessible name on every card.

### Rationale

`docs/AI.md` requires that Hearth communicate uncertainty honestly and not pretend to understand a relationship better than the person in it. A keyword match is not an observation, and printing one as a confident sentence above someone's own words is the failure that rule exists to prevent — deterministic logic was chosen here precisely because it was supposed to be more reliable, and it was not.

Product Principle 3 says attention must feel finite and Principle 4 says passing is a healthy answer. A screen of identical primary buttons contradicts the first; praise for a week where nothing was chosen quietly contradicts the second, and spends the affirmation's meaning on the weeks it is not earned.

### Consequences

Memory Book entries whose kind is `reached_out`, and ordinary typed memories, no longer carry a framing line; the "Showed up" tag still marks the former. Book insight text is now derived from memory count and recency rather than content, so it never varies by what a memory says.

`--faint` was raised in both themes (night `#948572`, day `#776a5a`) to clear 4.5:1 for the small type it carries, keeping its step below `--muted`. `.section-row-actions button` and `.tending-calendar-action` joined the existing 44px hit-area group. `softWhen` now tolerates a plan whose `when` is missing or not a string, which previously threw out of `renderPeople` and blanked the whole home screen.

The center spark still opens no substitute UI when the realtime transport is absent, per the 2026-08-01 and 2026-08-03 decisions. A tap now goes straight to the truthful unavailable announcement instead of first inviting a hold that cannot succeed.

### Status

Accepted — audit-directed, 2026-08-09. Pending owner review.

---

## 2026-08-10 — The hearth is the agent's control, and the harness behind it is closed

### Context

The realtime harness was built, tested, and unreachable in three separate ways that only appear when a transport is actually attached.

A tool call whose `contextRevision` was not current was refused, correctly, and then nothing sent the context that would not have been refused — so a model one revision behind kept calling with the old number and kept being refused, with no way back. A `confirmation_required` result parked the session in `awaiting_confirmation` and issued a token, but `confirmations.approve` was never exposed outside the kernel, so nothing could answer. And all twelve occurrence and Apple Calendar tools were registered and then allow-listed out of every screen, so an agent could never read a plan's calendar state or move an event no matter what was asked of it.

Configuration had no seam either: `HearthAgent.configure` existed but nothing called it, `configure({})` silently cleared both transport and consent, and there was no way for a user to grant the versioned consent the 2026-08-03 decision requires.

### Decision

The realtime agent is Hearth's voice, and the center hearth is its control. Holding it starts a session over the current screen; the agent answers, reads context, and calls tools; tapping finishes.

The tool loop is closed. A stale rejection is followed immediately by the current context, so the retry can succeed. `HearthAgent.approve(token)` and `HearthAgent.reject(token)` answer a held action, report the outcome to the model, and return the session to listening. Neither is reachable by the model: approval comes from a person acting in Hearth, never from spoken assent.

The agent may reach the calendar, on the same terms a tap does. Calendar reads are available wherever the user is. Proposals, which write nothing external, are available where planning happens. Every write that touches Apple Calendar stays `CONFIRMATION_REQUIRED` and is offered only where the plan or the week is in front of the user, so the sentence they approve is about something they can see. The calendar sheet is now a context presentation of its own.

Configuration and consent are separate and both are addressable. A transport is supplied either by calling `HearthAgent.configure({ transport })` or by setting `window.HearthRealtimeTransport` before the bridge installs. `configure` updates only the keys it is given. Consent is granted by the user in a sheet raised the first time they reach for the hearth, is stored by version in `hearth_realtime_consent_v1`, and can be withdrawn from a You row that appears only in a build where a voice was configured.

### Rationale

A gate with no door on the far side is not a safety property, it is a dead end; the confirmation policy only means something if the user can actually answer. Handing back the current context with a stale refusal preserves the optimistic-concurrency guarantee — the model still cannot act on a screen the user has moved past — while making the guarantee recoverable.

Separating configuration from consent, and updating only the keys given, means an integration handing over a transport can never silently grant or revoke a permission that belongs to the user.

### Consequences

`HearthAgent` gains `hasTransport`, `needsConsent`, `grantConsent`, `revokeConsent`, `approve`, and `reject`. The coordinator gains `reportConfirmation`. `configure({})` is now a no-op rather than a full reset; revocation is said explicitly.

The tool surface on Tending goes from 11 to 21. Nothing new can be written to Apple Calendar without a confirmation the user answers, and `HearthCommands` still refuses outright when no confirmer is wired, so a missing gate fails closed.

On-device speech recognition is unchanged and remains what it already was: support for individual person and detail fields, not a second conversational path. The center hearth still opens no substitute UI when no transport is configured.

`hearth_realtime_consent_v1` is cleared by Reset Hearth. It is deliberately not part of backup and restore: agreeing to be listened to is a decision about a device, not a record to carry between them.

### Status

Accepted — owner-directed, 2026-08-10. Amended 2026-09-24 in one line: on-device speech recognition is also an input to the one conversation in Writing to Hearth — still not a second path — and the center hearth steps aside while that sheet shows a hearth of its own.

---

## 2026-08-10 — Categories are named where someone is in them

### Context

My Folks opened with three actions of equal weight: Add someone, Add a category, Create group. A category is what one person is to you; a group is several people who belong together. Nothing on the screen said so, and both were offered before the user had anyone to put in either.

### Decision

The standalone category creator and its sheet are removed. Create group stays. Categories are still created in the one place they mean something — the "+ New" pill while answering who a person is to you.

### Consequences

`openGroupCreator`, `checkGroupSave`, `saveGroup`, `groupColorIndex` and `#groupSheet` are gone. `CUSTOM_CATS`, `addCustomCategory`, `openCatCreator` and the palette are untouched, so every category anyone already made still loads, colours its people, and keeps its cadence. The My Folks action row is two columns.

### Status

Accepted — owner-directed, 2026-08-10.

---

## 2026-08-10 — Onboarding says what it does, and the load screen names the user's care first

### Context

The first screen opened on *"You shouldn't have to hold all of it."* — a true sentence about the load, asked of someone who did not yet know what Hearth was. Step 2 asked "Who is {First} to you?" under a kicker that asked the same question again, and offered only the five built-in categories: the one screen that asks what a person is to you was the one screen that could not name a relationship Hearth had not thought of. Step 3 offered four competing actions, one of which — Import all Contacts — asked the opposite question of the screen before it and of the three-person cap the flow enforces. Step 5 was headed "One quiet minute", promising a duration Hearth does not measure, and its reassurance ("Nothing is sent") never said to whom.

### Decision

Five screens, each saying plainly what it is and what happens next:

1. **Welcome** — *"Your intention means the world."* The load is still named, in the body, as the thing Hearth keeps.
2. **First person** — "Type a name" rather than "Add a name", which did not distinguish itself on a screen entirely about adding a person.
3. **Who they are** — the "+ New category" pill is available here, labelled with what it makes. The footnote says a category is how you think of them, which is what separates it from a group.
4. **Your Hearth** — Import all Contacts is removed. It lives in You.
5. **Last thing** — *"Let's make one plan for {First}."* The reassurance names the person: *"{First} won't be told, and nothing is shared."* The button says "Make a plan" rather than "Begin".

### Rationale

Warmth and precision are not in tension here. Every ambiguity removed was a place where a first-time user had to guess: what begins, who is told, what a category is, whether Hearth wants one person or all of them.

### Alternatives considered

Demoting Import all Contacts to a quiet text link rather than removing it. Rejected: the step's job is to feel finished, and a fourth offer is a fourth decision no matter how quietly it is styled.

### Consequences

`ob.importStatus` and `hearthOnboarding.contactsImported` are gone, along with `.ob-import-contacts` and `.ob-import-status`. `renderCatPills` no longer withholds the creator pill from onboarding, and `openCatCreator` takes the caller's options so onboarding can hold the selection on the person the way a tapped pill already does. The browser smoke test drives Contacts import through `hearthOpenContactsImport()` instead of a button, so what a bulk import must not disturb — the onboarding draft, the group candidates, the promised person — is still covered.

### Status

Accepted — owner-directed, 2026-08-10.

---

## 2026-08-10 — One word per thing, and the copy is fixed where it is written

### Context

Several things in Hearth had more than one name, and a user could not tell whether two words meant two things. "Your circle" appeared beside a navigation label reading My Folks and a real, separate feature called groups. "The fire" survived in fifteen source strings and was rewritten into "Hearth" at display time — once for every toast, and once for every leaf element in the document on every render pass. "Tell the Hearth" was a dictation button and, in the Gathering, a destination that does not exist. "Calendar context" appeared in eleven user-facing strings for a switch the user had only ever seen labelled Calendar.

Separately, some copy measured rather than described: a stat tile counting people "to consider", a card saying a person "may be worth showing up for", a fallback reason offering "a small touchpoint", and a line praising the user for "the quiet work of a real friend".

### Decision

- **Your people**, not "your circle".
- **Hearth** is the product; **the hearth** is only the thing you hold to speak. The three runtime rewriters that enforced earlier renames — including one that turned "to Hearth" into "to the Hearth" in every toast — are removed, and the source strings say what they mean.
- **Your calendar**, connected or disconnected, not "calendar context".
- No count of people awaiting attention is shown. The Gathering's third stat tile is gone.
- **Not now** steps out of an offer; **Never mind** steps out of a confirm sheet; **Back** moves backwards in a flow.
- The remove-person link reads **Delete profile**, and its sheet asks *"Delete {First}'s profile?"* — the gentler "Keep at a distance" remains the first answer to that question.

### Consequences

Copy fixes must land on the block that actually renders. `js/app.js` overrides itself repeatedly: the forward heading lives in `hearthForwardHeadingText`, the Tending line and empty state in `renderLifecyclePlans`, the Gathering's last stage in `renderFinish`. Earlier copies of those strings still render for a frame before being replaced, so they were corrected too rather than left to contradict.

Left deliberately for a separate decision: the two calendar vocabularies ("Prepare calendar file" against "Added to your calendar"), the stacked Tales metaphors (shelf, book, chapter, library), and `connectionRecencyPhrase`, which still puts a duration in front of the user ("About a week since you connected") where `softRecencyPhrase` does not.

### Status

Accepted — owner-directed, 2026-08-10.

---

## 2026-08-11 — An activity knows when it belongs, and the calendar opens on a time already held

### Context

Making time with someone asked two questions — "What kind of time?" and "About how long?" — and then handed over an empty grid. The second question made the user do arithmetic about a coffee, and answering it did not stop the calendar from offering lunch at eight in the evening: `openWindows` only ever proposed 5:30pm and 7pm, whatever was being planned. A free hour was being treated as a suitable one.

Three further things did not work as the product claimed. Resize grips were drawn on every lifted block and could not be grabbed at all, because `[aria-hidden="true"] {pointer-events:none!important}` — written for closed overlays — also switched off the one thing they exist for. The day could only be changed by aiming at a number in a row of seven. And `heSuggestTimeV20` toasted "Hearth found a gentle window this weekend" from a function that read nothing, with two identical ternary branches.

### Decision

- An activity carries its own **usual length and its own hours**: coffee is 45 minutes in the morning or mid-afternoon, lunch an hour around midday, dinner 90 minutes in the evening, a call half an hour. Coffee joins the offered activities.
- The duration question is **removed**. The activity answers it, the step says plainly what Hearth will suggest, and the length is adjusted by stretching the block against the hours.
- Choosing a time opens the calendar with **the time already held** — the first opening that fits the activity's hours, on the first day Hearth has actually read that has room. The user says yes, moves it, or stretches it.
- While the calendar is open to **choose** a time, a long press anywhere holds a time, including on top of an existing event. Two things may share an hour and the day already draws them side by side. In Tending, where the point is the week itself, a long press on an event still lifts it.
- The day is **swiped**: left forward, right back, one day per gesture, losing to vertical scrolling and to any block already in hand.
- Events are drawn in **their own calendar's colour**, read from the plugin. Hearth's own plans keep the ember and keep saying "Kept by Hearth" in words.
- `heSuggestTimeV20` says what it did, which is hold the weekend, and points at the calendar for an exact time.

### Rationale

Carrying the load means Hearth arrives with a proposal, not a grid. The activity is the one thing the user has already told us, and it is enough to place a sensible first offer — which is the difference between a calendar that helps and a calendar that asks. A wrong suggestion is cheap because the block moves; a suggestion Hearth pretends to have checked is not, which is why nothing is ever placed on a day Hearth has not read, and why an unread day still offers nothing at all.

### Alternatives considered

Keeping the duration chips and only fixing the hours: still two questions, and still worse than a block shown against the hours it would occupy. Having the caller read the calendar and pass windows in: the cache that knows which days were actually read lives in the surface, so the honest answer is only available there. Deriving colours from a palette of Hearth's own: distinguishable, but it is not the user's week, and the plugin reports the real colours.

### Consequences

`ShowUp.minutes` is now the length of a plan and `duration` is a phrase derived from it; plans record `durationMinutes`. `openWindows` takes the activity's ranges, and `HearthCalendarSurface.open` accepts `prefer` and answers `onPick(start, end)`. Callers that only want a start may ignore the second argument. Reach-out has no activity and no natural length, so it still gets the calendar's own reading of the week.

`IDEAS` in `js/app.js` — a per-intent table of activity suggestions with explanations — remains unreferenced by anything, and is left for a separate decision about whether the Gathering should show that kind of context at all.

### Status

Accepted — owner-directed, 2026-08-11.

---

## 2026-08-15 — Attention rotates, and finite attention is enforced where it is spent

### Context

Four mechanisms in the core loop were measured rather than read, and each failed.

The Gathering's ranking had no rotation term, so a twelve-person hearth returned the same five names in the same order every week — verified identical across simulated weeks one, two and three. Its top-five slice ran *before* the filter that removes people already dealt with, so passing on five people emptied the week regardless of how many others were waiting. Unknown contact history scored zero on both the recency and overdue terms, ranking every person the user had never reached out to below everyone they had. `hearthStage` counted anyone with an upcoming birthday or a life event as untended, dimming the hearth at the moment someone needed them.

Notifications were uncapped, unspaced and awake at any hour; a realistic week produced eleven. A soft time bucket whose hour had passed was returned unchanged, so a plan written at three in the afternoon announced itself the moment it was saved. The one unprompted nudge in the product, `midWeekTime`, recomputed the midpoint of the *remaining* week on every rebuild and so receded as it was approached: stepped minute by minute over a fortnight it delivered nothing, ever.

### Decision

- Attention **rests**. `p.lastConsidered` is recorded when the user answers about someone, and subtracts up to 54 points decaying over 28 days. Tuned by simulation, not taste: at 21/36 the same four names still returned three weeks in four.
- The five are taken **after** filtering, never before. Unknown history is worth 30 points. Ties break on who has waited longest, then by name.
- Only a quiet thread counts as untended.
- The notification queue enforces quiet hours, a 45-minute minimum gap, and seven per week ahead. A plan in the user's calendar and the Gathering they scheduled keep their hour; everything else is arranged around them.
- The mid-week nudge is pinned to the moment the yes was said.

### Rationale

Capacity is finite, so being asked for attention has to feel finite — and that is a property of the queue, not of any single reminder, each of which was individually defensible. Rotation is framed as rest rather than decay because nobody loses standing in Hearth; someone just asked about steps back so the rest of the hearth can be seen.

### Alternatives considered

Rotating by shuffling ties: hides the problem without giving anyone a turn, and makes the order unstable between renders. Capping notifications by type rather than in total: the total is what the user experiences. Letting the cap count already-due items: silences the week ahead to pay for a week that has already happened.

### Consequences

`PEOPLE` gains `lastConsidered`. `hearthPriorityCandidates` takes a `limit`; `0` returns everything and the default of five is what every caller outside the Gathering still expects, including one that renders the count as user-facing copy. Dropping past the weekly cap is silent by design — the items remain in the app, waiting to be looked at rather than announced. `tendingReason` was deleted: a second complete prioritizer, rendered nowhere, whose only caller needed one fact from it.

### Status

Accepted — owner-directed, 2026-08-15.

---

## 2026-08-15 — The Gathering says back what the user told it

### Context

With the ranking fixed, the card was surfacing the right people and still knew nothing about them. Run over five deliberately different people it produced three sentences between them, three of those people receiving the identical line. "Recovering from knee surgery" — the most actionable thing in the roster, typed by the user — produced "Send Ruth a small, warm check-in". The suggestion read only a first name, an occasion keyword, elapsed days and a cadence.

Three separate duplicate-function bugs sat underneath it. `window.cadenceFor` and `window.hearthCandidateAction` shadowed the originals and each dropped a branch, so the `deepen` intent was ignored twice over: its shortened cadence never applied and "Make a specific plan with them" had never once appeared. A second write to `#sheetGoal` landed a moment after `openPerson` filled it, so whichever of the two you read the source for, the other was what the user saw.

`p.why` supplied the "why now" line for anyone with history who was not overdue. It is canned text at all four sites where a person can be created and no screen lets the user change it, so the answer to "why her, why this week" was frequently the literal string "Imported from Contacts."

### Decision

- The card **quotes what the user recorded** — newest memory first, then profile details, newest first. Nothing is summarised, inferred or rephrased.
- The reason line quotes only when the record holds more than the suggestion already carries, so the same words never appear twice on one card.
- The category shapes the **verb**, not the person's worth: family a call, a partner time set aside, work a note, everyone else a question.
- Where nothing is recorded, the action comes from `IDEAS`, rotated per person. This answers the action half of the open question left by the 2026-08-11 entry.
- `p.why` is retired from every rendering surface. "Your goal with X" and "Why they're here" read the intent, which the user actually chooses.

### Rationale

The gap was never that Hearth could not infer. It was that Hearth already held what the user typed and never said it back at the moment it asked them to act. Quoting is the only honest use of someone's own words, it is what `docs/AI.md` already requires, and it is what produces the recognition the product is for. It is also the right foundation for a model later: choosing *which* fact to lead with and phrasing it naturally is a real improvement over this, not a rescue of it.

### Alternatives considered

Conjugating details into natural sentences ("Ruth is recovering from…"): details are written in mixed person and tense, so this breaks often and, when it breaks, Hearth is putting words in the user's mouth. Truncating long prose at a character count: leaves the user reading half their own sentence, so a clause boundary is preferred. Writing richer generic strings: more variety, still no recognition.

### Consequences

Five people produced 3 distinct actions before and 7 after; ten produce 10. The "why now" line runs 100–135 characters when it quotes, against roughly 90 before, which is the thing to watch on a narrow screen. `recordedDetail` scans the memory store, so it is looked up once per person per ranking pass and handed down. `p.why` remains on the person record and in two search haystacks; it is written but no longer read by any screen. The `note` on each `IDEAS` entry — the reasoning behind the action — is still unused, and the fixed line "There is a small way to show up for X this week" is the obvious place for it; that remains open.

### Status

Accepted — owner-directed, 2026-08-15.

---

## 2026-08-16 — Hearth keeps what it is told, in a store built for correction

### Context

The agent could read Hearth and change what was on screen, but it could not remember. A
user who said "Mom really liked that gold necklace we saw" and asked about it a fortnight
later got nothing back, because nothing had been kept. Everything the agent could write was
either about the visible screen or a plan.

The nearest existing home for a spoken fact was `person.details` — an array of plain
strings, editable in My Folks.

### Decision

A durable life-context store (`hearth_life_context_v1`) holds facts, preferences, and life
events heard in conversation, each carrying provenance, an active/superseded status, and a
link to whatever replaced it. Memories heard in conversation still become canonical
Memories; intentions still become open follow-ups in Tending; plans are still Occurrences.
Only the fact-shaped remainder is new.

Four tools reach it: `resolve_person`, `search_hearth_context`, `remember_life_context`,
`correct_life_context`. The two reads and the two writes are available wherever the user is
standing, unlike the planning tools, which stay screen-scoped.

The model proposes what a sentence means. A deterministic policy decides what may be
written — entities resolved, not a duplicate, specific enough, non-contradictory — and one
interpreted moment is applied as one transaction across every store it touches.

### Rationale

`person.details` was rejected because a string cannot be corrected. When the user says
"that was Sarah, not Claire", a correction has to find the earlier claim, retire it, and
leave a trail explaining the disagreement. Appending around a wrong fact leaves it active,
and Hearth reads it back later as though it were true.

Remembering is not screen-scoped because the allowlist's subject is action. Opening a
draft or moving a plan changes what is in front of the user, so requiring it to be in front
of them is right. Remembering changes nothing visible, writes nothing off the device, and
is reversible. Scoping it to the screen would only mean Hearth forgets what it was told
while the user was standing somewhere else — the exact failure the capability exists to
prevent.

One transaction rather than independent writes, because a sentence that implies a fact and
a memory failing halfway leaves Hearth holding half a moment with no signal that the other
half is missing.

### Alternatives considered

- **Extend `person.details`.** Smallest diff, no correction path, and it mixes what the
  user typed with what a model paraphrased in a field the user edits by hand.
- **Let the model write each record independently.** Simpler, and it is the shape that
  produces half-kept moments.
- **Resolve ambiguous names by choosing the likeliest.** Fewer questions, and a fact filed
  under the wrong Alex that the user never learns is there to correct.
- **Deterministic filler filtering.** Rejected as the primary guard: whether a sentence
  carries durable meaning is semantic. The real guard is that a note must be about a person
  Hearth can name, which is mechanical and cannot be argued with.

### Consequences

- The first place a model's judgment reaches durable Hearth storage. A note is the model's
  wording of what was said, not a transcript, so every note appears on the person's page
  marked as something the user told Hearth, and correction is first-class.
- Nobody is created or merged from conversation. An unrecognised name is a question.
- Attention, Opportunity, Gathering composition, and proactive prompting are deliberately
  **not** part of this change. Deterministic intelligence is worth building on trustworthy
  stored context and worthless on top of unreliable context.
- `hearth_life_context_v1` is cleared by Reset Hearth and by removing a person.

### Status

Accepted.

---

## 2026-08-16 — Hearth is a persistent personal life intelligence

### Context

Every document in this repository defined Hearth by its category: "an iOS-first
relationship-care application." That definition was accurate about the first domain and
wrong about the product. A future agent reading it would conclude that Hearth is a
relationship app with an unusually careful voice feature, and would make the next
architectural decision on that basis — narrowing tools to screens, treating a detected
signal as a notification, and letting each surface own its own copy of what Hearth knows.

The implementation had already outgrown the doctrine. The command layer, the policy tiers,
context on demand, entity resolution that asks rather than guesses, and life context with
provenance and correction all exist and are verified. Nothing in the repository said what
they were for.

Two documents actively contradicted the direction: `architecture/overview.md` §34 and
`features/ai-intelligence.md` both prohibited "one generic AI assistant / chatbot
controlling the product," written in July, before Hearth had an agent that every surface
can reach.

### Decision

Hearth is a persistent personal life intelligence. Caring for the people the user loves is
its first and best-developed domain, not its definition.

Two new canonical documents:

- **`docs/VISION.md`** — what Hearth is and what it is becoming. Approved, top-tier
  authority alongside `PRODUCT.md`.
- **`docs/architecture/life-model.md`** — the Life Model, the six layers, context on
  demand, the deterministic tool boundary, agency tiers, provenance, temporal state.
  Approved architectural direction for **both** tracks, unlike the rest of
  `docs/architecture/`.

The doctrine, in short: the Life Model is the structured source of truth about the user's
world; a model reasons over it and never becomes it; the intelligence retrieves the minimum
sufficient context on demand through deterministic tools that speak life-domain concepts;
semantic interpretation may be probabilistic and persistence behavior may not; Tending, the
Gathering, calendar, notifications, memories, and person pages are surfaces and
capabilities rather than the definition of Hearth; and proactivity means deciding whether
anything should happen at all, with silence as a frequent right answer.

The prohibition on an unbounded model endpoint is preserved and restated in both places
that carried it. A conversational surface over typed, policy-gated tools is not that
hazard; it is the intended design.

`docs/PRODUCT.md` keeps the promise, the problem, the naming-the-load distinction, and the
loop, unchanged.

### Rationale

The mental model a future engineer brings to a decision determines the decision. Renaming
the category without changing that model would have been a branding exercise; leaving the
model unstated would have meant re-deriving it, differently, in every subsequent piece of
work.

Two tests were adopted because they resolve most architecture arguments without appeal:
*would this still make sense if the user talked to Hearth far more often than they opened
the app?* and *are we building more software to manage, or infrastructure that carries part
of a life?*

Naming the Life Model mattered more than any single rule it implies. Eight stores existed
with no stated relationship between them, which is how a new screen ends up with its own
copy of the truth.

### Alternatives considered

- **Rewrite `PRODUCT.md` to carry the new definition.** Rejected: PRODUCT.md is the
  positioning document and its promise has not changed. Overloading it would have buried
  the one thing that was already right.
- **Put the vision in the lowercase planning tree, beside `product/vision.md`.** Rejected:
  that tree is explicitly subordinate and future-native. The definition of Hearth cannot be
  a planning reference.
- **Rewrite the affected planning documents in place.** Rejected: the decision log is
  append-only for a reason, and a superseded document that explains why it was superseded
  is worth more than a silently corrected one. Eleven documents carry scoped notes instead.
- **Also consolidate the stores toward a real Life Model.** Rejected as out of scope and
  premature. `life-model.md` §15 lists the speculative code this decision explicitly does
  not authorize, because "align doctrine, then inspect, then change" is the order that
  keeps a working prototype working.

### Consequences

- `product/vision.md` §11 and §13, `product/decisions.md` PD-002 and PD-023,
  `features/ai-intelligence.md`, and `architecture/overview.md` §34 are superseded or
  amended in their scope. Each says so in place.
- `architecture/data-model.md` now names four concepts the Life Model needs that it does
  not model: commitment, fact/preference, interaction, and goal. Whether to add them is the
  harness audit's question, not a doctrine decision.
- The core loop is now one domain rather than the boundary. `principles.md` §16 widens
  accordingly: a capability may justify itself by deepening understanding or by reaching
  the user without a screen.
- Nothing in the product changed. No code was touched; the 152 node tests pass unchanged.
- The next work is the Hearth Intelligence Harness Audit. Eighteen open questions are
  recorded in `audits/vision-migration-audit.md` §G and must not be answered by inventing
  architecture ahead of inspecting the implementation.

### Status

Accepted.

## 2026-08-16 — One canonical plan, and a substrate that knows how a life changes

### Context

The harness audit (`audits/life-model-harness-audit.md`) scored the safety machinery at 8–9
and the knowledge at 2–5, and gated AI integration as READY WITH KNOWN LIMITATIONS. Its
finding in one line: an excellent model connected that day would have been safe, and would
have felt like it had not been listening.

It named one P0 and four P1s.

**P0 — two plan universes.** `PLANS` is what every screen renders; `hearth_occurrences_v1`
is what the command layer, the calendar sync, and the agent's tools operate on. Nothing
wrote `plan.occurrenceId` and nothing called `migrateFromPlans`, so the two never met. A
plan exported to Apple Calendar through the export sheet held its event id on the plan and
created no link record — so when the same dinner was later committed through the command
path, the sync coordinator looked for a link, found none, and wrote a **second** calendar
event. Two dinners, one evening, and the user has to work out which to delete.

**P1s.** No interaction record, so "when did I last see Ryan?" had no deterministic answer
and `lastTended` — set from eleven call sites meaning different things — would have answered
it with an outreach attempt. Commitments with no due date and no owed party, so a promise
and a note to self were the same record. `person.aliases` read by the resolver and written
by nothing. And life-context notes with no validity window and no confidence, so "moving in
August" stayed present-tense forever and "I think" was stored like "definitely".

### Decision

Close the P0 and all four P1s deterministically, before any model is connected. Extend what
exists; create nothing speculative.

**One canonical record for a planned life activity.** The Occurrence owns the activity —
when, where, who, whether it happened, which calendar event. The `PLANS` row owns the
Tending workflow and is a projection of the occurrence for everything else.
`js/domain/plan-bridge.js` joins them: idempotent by `legacyPlanId`, silent when nothing
differs, run at boot and on every `state:plans` event. It adopts the calendar events the old
export path created rather than guessing at them — the event id on the plan is what Apple
Calendar returned, not an inference — and leaves the modification-date baseline null,
because Hearth never saw one. The export sheet's submit handler now goes through
`HearthCommands`.

**A completed interaction is an Occurrence that happened**, not a new entity. Two fields:
`occurredAt` and `channel`. An interaction requires no prior plan and carries no
`startDate`, so it can never reach a calendar and no fake plan is invented for it.

**The commitment store was kept and extended**: `kind` (promise · intention · reminder ·
follow-up), `owedToPersonId`, `dueAt`, provenance. Only a promise may be described back as
something owed to another person.

**Life context gained two kinds and two fields**: `observation` and `context` alongside
fact, preference and life event; `validUntil` and a two-valued `confidence`.

**Aliases gained a writer** that can only ever name an existing person, and refuses any
alias that would make two people answer to one word.

**Whole-moment undo** — `revertMoment(mutationId)` — reverses every record one conversational
moment wrote and reinstates anything it retired.

Confirmation was refined in two ways, neither of them a weakening. A command that will not
reach Apple Calendar no longer asks about it. And a Hearth surface that has already put the
sentence in front of the user may hand that answer down through a single-use ticket that
lives in the calendar surface's closure and is unreachable from the tool layer.

### Rationale

The P0 was not untidiness. It was the one failure a user notices and cannot repair from
inside Hearth, and it would have been triggered by the user and the model both behaving
correctly.

Extending beat replacing everywhere it was possible. `fireside_commitments` already
persisted, completed, and rendered in Tending; a new Commitment entity would have abandoned
a working store and a working surface for fields that could simply be added. Occurrence
already modelled participants, time, and lifecycle correctly; a separate Interaction entity
would have duplicated all three and created a second thing to keep in sync with plans.

`kind` rather than `promised: Bool` because the domain really does have several origins, and
booleans accumulate: a second would have arrived for "did the user ask to be reminded", a
third for "did Hearth suggest it", and the combinations would have stopped meaning anything.

Two confidence values rather than a number because a score invites arithmetic on someone's
life and implies a precision no one ever stated.

An unknown `channel` stays unknown. A confident wrong answer about whether you saw someone
is worse than an honest vague one, so a channel-specific question excludes unknown channels
and a general one includes them.

### Alternatives considered

- **Make Occurrence canonical and rewrite every surface to read it.** Rejected: Tending, the
  Gathering, notifications, profile history, backup, and person deletion all read `PLANS`
  across roughly sixty call sites. The regression risk is the whole product, and the join
  achieves the invariant that matters — one source of truth for the activity — without it.
- **A separate Interaction entity.** Rejected; see Rationale.
- **A separate store per context kind.** Rejected: four stores for what is one record shape
  with a `kind` field is a taxonomy project, and `life-model.md` §15 forbids exactly this.
- **Harvest aliases from conversation.** Rejected: an alias inferred from a phrase is a
  guess about identity, and identity guesses are the one thing the entity resolver exists to
  refuse.
- **Leave the export sheet's direct calendar write alone and only fix the agent side.**
  Rejected: that is the path that creates almost every event the product actually makes.
  Fixing the rarer path would have left the bug in place under a different name.

### Consequences

- Five new modules: `domain/plan-bridge.js`, `domain/commitment.js`,
  `domain/person-identity.js`, plus extensions to `domain/occurrence.js` and
  `domain/life-context.js`.
- Eight new tools, all `read` or `local_reversible`, none screen-scoped, none able to reach a
  calendar. `search_hearth_context` no longer requires `person_ids`.
- `plan.occurrenceId` no longer means "on the calendar". Two UI guards that read it that way
  were corrected; one of them had begun refusing to let the user drop the time from an
  ordinary plan.
- Correction-by-description now retires only the single best match. A scenario showed it
  retiring "seemed nervous about the new job" alongside the job date it was aimed at.
- A plan whose occurrence was removed by a confirmed external deletion is released rather
  than rebuilt. Reconciliation must never resurrect a dinner cancelled in Apple Calendar.
- `person.lastTended` keeps its cadence role and is documented as an outreach clock. It is
  no longer anywhere read as evidence that two people met.
- 244 node tests pass, up from 195, plus the browser smoke test in real Chrome. No test was
  removed or weakened; nine `GAP:` tests flipped to assert the closed behavior.
- Still deliberately unbuilt: Goals, relationship-as-record, cross-domain "what changed",
  record-scoped revisions, durable observability, and proactive evaluation.
  `life-model.md` §15 lists them so a later reader can tell a decision from an oversight.

### Status

Accepted.

## 2026-08-17 — One intelligence runtime, and the model never holds a token

### Context

The substrate reached READY WITH KNOWN LIMITATIONS at 8/10 (`audits/substrate-completion.md`).
A production language model should now operate against it — for the first time.

Two ways to get this wrong were available and both are common. The first is to build a
chatbot: a conversation surface that owns its own state, its own idea of the user's life, and
its own path to persistence. The second is to build a *text* AI, and then later a *voice* AI
beside it, and discover that the two disagree about what a promise is.

### Decision

**Build the shared runtime first, and make text a transport around it.**
`js/agent/intelligence-runtime.js` owns one loop: input → model → requested capability →
kernel → deterministic command → authoritative receipt → model informed → answer. It contains
no domain logic. Realtime speech will be the second transport into it, not a second copy of it.

**Doctrine in one file.** `js/agent/hearth-instructions.js` carries the system instruction and
the tool whitelist, because both are policy and prompt strings scattered through a codebase
drift away from the code they describe.

**The OpenAI Responses API**, model configurable, defaulting to `gpt-5.6`. Hearth sends its own
input array and sets `store: false` rather than using `previous_response_id`.

**The credential never reaches the client.** Hearth talks to an https endpoint the deployer
runs, which holds the key and forwards to OpenAI.

**Twenty of thirty-four tools.** Reads, keeping, correcting, Hearth-side planning. Nine
withheld with a stated reason each; five calendar writes withheld pending device verification.

**The model never receives a confirmation token.** The kernel issues one when an action needs
approval; the runtime strips it and holds it in its own action record. The model learns that
an action is waiting and gets an id it can talk about — nothing it can act with.

**Prose is never evidence.** Every call produces an action record carrying the kernel's own
status, and the application renders from those records. A call that succeeds while the
operation inside it fails is recorded as a failure.

### Rationale

The runtime-first decision is the whole reason this phase exists separately from realtime
voice. Speech adds barge-in, screenless approval, latency perception, and audio consent — four
variables at once, on top of an unproven loop. Proving the loop while it can still be typed at,
inspected, and asserted about in Node is worth one phase.

The token decision is the one that would be hardest to retrofit. "Spoken assent is not
approval" has been Hearth's doctrine since the calendar work, and until now it was enforced by
the kernel refusing to let a tool self-approve. Holding the token outside the model's reach
makes it structural: there is no prompt to jailbreak, because there is nothing in the model's
context to use.

`store: false` and Hearth-owned threading go together. The runtime deliberately drops tool
results between turns so a corrected fact cannot be repeated from a stale transcript; letting
the provider hold the thread would silently undo that, and would retain a conversation about
someone's family because that was the default.

Two confidence choices worth recording. Model *judgment* is unverified and is stated as
unverified everywhere — no key exists in this repository and none was invented. And calendar
writes are gated rather than shipped, because asking a user to approve a write Hearth may not
be able to make is how a confirmation becomes something they dismiss without reading.

### Alternatives considered

- **Put the tool loop on the proxy.** Rejected: the tools are the kernel, and the kernel is on
  the device with the user's life. Moving the loop server-side would mean moving the Life Model
  or shipping it over the wire every turn.
- **A generic multi-provider abstraction.** Rejected: we are building Hearth, not an AI SDK.
  One thin adapter is the whole boundary, and its job is to be replaceable, not general.
- **Ship a long-lived key in the client behind a "developer setting".** Rejected outright.
- **Expose all thirty-four tools and let the model choose.** Rejected: a tool being registered
  is not a decision that a conversation may use it. Nine of them drive the screen, duplicate a
  canonical path, or invite a name guess.
- **Let the model carry the context revision.** Rejected: asking something that reasons in
  prose to echo a counter correctly is a bad bet, and a model that chooses its own revision
  could choose a stale one. The runtime stamps a turn with the revision it started on and
  retries once when a call comes back stale.
- **Grade evals on the assistant's wording.** Rejected: a fluent answer with the wrong mutation
  is a failure. Every assertion is about the Life Model and the action records, which is also
  what lets the same suite grade a real model unchanged.

### Consequences

- Three new modules, one development conversation surface, and one substantive fix:
  `compactPlan` exposed no `occurrenceId`, so a model could see a plan and had no way to change
  the canonical record — found by writing Eval 12.
- The runtime learned to distinguish a successful call from a successful operation, found by
  writing Eval 13. A refused storage write had been recording as `executed`.
- Typed conversation has its own consent version, `conversation-text-context-v1`. It sends what
  the user typed *and* whatever Hearth retrieves to answer them, which is wider than the
  realtime promise, and a wider promise is a new promise.
- The realtime harness now reads its instruction from the shared file, so the two transports
  cannot drift apart on doctrine.
- 303 node tests pass, up from 244, plus the browser smoke test. Nothing was removed.
- Still deliberately unbuilt: proactivity, autonomous action between turns, external
  communication, screenless authorization, realtime voice.

### Status

Accepted.

## 2026-08-17 — A contact is an identity; a Hearth Person is a relationship

### Context

Granting Hearth access to Contacts imported the whole address book into `PEOPLE`. Every
entry became a Hearth Person: a row in My Folks, a book in Tales, a candidate for the
Gathering, something that could be scored, reminded about, and planned around. On a normal
phone that is several hundred people, most of whom the user is not trying to stay close to —
a dentist, a landlord, a recruiter from 2019 — sitting in the same list as the handful the
product exists for.

The bug was in the mental model rather than the code. "Hearth may read my contacts" had been
implemented as "Hearth should tend everyone in my contacts", and those are different
sentences. It also broke the third product principle outright: capacity is finite, so
attention must feel finite, and four hundred rows is the opposite of that.

The pressure in the other direction was real too. Nothing in Hearth could create a person
from conversation, so "I haven't talked to Daniel Chen since my mission and I want to
reconnect" ended in Hearth explaining that the user would have to go and add him by hand —
about someone already in their phone.

### Decision

Two layers, kept separate in code, with one narrow road between them.

- **The Contact Directory** (`js/domain/contact-directory.js`) is an identity source. It
  answers "is there a Daniel Chen in this person's contacts, and which one". It holds the
  smallest index that can answer that — names, the keys phone numbers and email addresses
  normalize to, and where someone works — and nothing else. No photos, no notes, no
  addresses, no birthdays. Nobody in it appears in My Folks, Tales, Tending, the Gathering,
  a plan, a memory, or a notification.
- **A Hearth Person** is unchanged: a relationship Hearth is actively helping with. It may
  carry an optional `contactId`, and it may carry none.
- **Promotion** is the only crossing, and it takes a stated reason. `promote_contact_to_person`
  for someone in the directory, `add_hearth_person` for someone who is not in it at all.
  Demotion is the existing archive: they leave the roster, everything saved with them stays,
  one tap brings them back.

Resolution is ordered. Hearth People first, always; the directory only once they come back
empty; a question whenever more than one candidate survives. `resolve_person` reports
directory candidates alongside an unresolved result so the model can see both in one call.

The user-facing feature is now "Contacts — let Hearth recognise the people you mention by
name. Your contacts aren't added to My Folks", and the sheet says the same thing before iOS
is asked.

### Rationale

- Permission to recognise someone is not permission to tend them. Collapsing the two is what
  produced the address book in My Folks, and no amount of copy fixes a model that is wrong.
- A stated reason is the only durable difference between "I really miss Eric" and "my dentist
  said my teeth look fine". It is required by the schema, stored on the person, and readable
  a year later by whoever is wondering why they are there.
- Identity operations stay in deterministic code. The model asks who someone is and says
  whether there is a reason to hold them; the dedup ladder, the certainty levels, and the
  refusal to merge on a name alone are software's.
- The index is a cache and is treated as one: rebuilt from Contacts when stale, emptied the
  moment access is withdrawn, absent from backup so an exported Hearth never carries someone's
  address book, and cleared by Reset Hearth.

### Alternatives considered

- **Keep the import, add a picker.** Still puts hundreds of people in the relationship
  database; the picker only changes who arrives first.
- **One model with a `isHearthPerson` flag.** Rejected. The same record for "authorized
  contact" and "relationship Hearth models" is how the two got confused in the first place,
  and every read in the app would need to remember the flag. One forgotten filter and the
  address book is back in Tales.
- **Put the contact list in the system prompt.** Rejected outright: hundreds of unrelated
  people in every request, most of a context window spent on a directory, and the user's whole
  address book leaving the device to answer "hi".
- **Confirm every promotion with the user.** Rejected. Asking permission to help is not the
  same as asking who someone is. Ask when identity is uncertain, not because promotion is
  happening.
- **A Contacts tab.** Rejected. The directory is infrastructure. Hearth is not a contacts
  manager, and a screen is a thing the user has to remember to go and use.

### Consequences

- Existing Hearth People are untouched, including everyone a previous bulk import created.
  Migration seeds the directory from the contact links those people already carry and writes
  a marker; it deletes nobody. Deleting someone's My Folks because the architecture changed
  underneath them would be data loss with a nicer name.
- Going forward, granting access creates nobody. The sheet reports how many names Hearth can
  place and says plainly that none of them were added.
- The conversational toolset gains three tools and loses none:
  `search_contact_directory`, `promote_contact_to_person`, `add_hearth_person`.
- Deleting an Apple contact invalidates the link and keeps the person, their memories, and
  their history; the id is remembered so restoring the contact restores the link. A changed
  contact updates identity fields only — what the user wrote is Hearth-owned.
- Removing someone from Hearth never touches Contacts. Hearth was lent the address book to
  read, and editing it is not something this app does.
- The photo-harvesting pass, its byte budget, and the bulk write with its rollback are gone
  with the import they served.
- 379 node tests pass, up from 357, plus 113 browser smoke checks.

### Status

Accepted. Supersedes the 2026-08-03 whole-Contacts import; that import no longer exists.

The separation described here still holds exactly as written. Its **implementation** was
generalized the same day — see "Apple Contacts is one identity provider, not the identity
system" below. `js/domain/contact-directory.js` named above no longer exists: its directory half
is `js/integrations/apple-contacts-provider.js` behind `js/domain/identity-registry.js`, its
promotion half is `js/domain/person-lifecycle.js`, and `search_contact_directory` /
`promote_contact_to_person` are now `search_identities` / `promote_identity_to_person`.

## 2026-08-17 — Apple Contacts is one identity provider, not the identity system

### Context

The previous entry separated a contact from a Hearth Person and was right to. But it left
Apple Contacts standing in for the whole identity layer: a person Hearth could recognise was
a `contactId` and a name, the matching rungs were written against the shape of a CNContact,
and the only way to be recognisable at all was to be in the address book.

That holds exactly as long as the address book is the only place people come from, and it
already isn't. Someone can be a name said out loud and nothing else — a roommate's friend
called Mateo, coming to dinner on Saturday, in nobody's contacts. Later they may be a handle,
or an account, or a name with no phone number attached to it. Every one of those would have
required person resolution and promotion to be rewritten, because both were contact-shaped.

Two defects found in the previous work were also outstanding: an empty index reported itself
as missing permission, and there were two ways to archive someone of which only the rarer one
recorded why.

### Decision

Three layers, in place of Contacts doing all three jobs.

- **An identity record** (`js/domain/identity-registry.js`) is a normalized claim that a human
  exists, tagged with the provider it came from: display name, aliases, phones, emails, handle,
  organization, opaque per-provider metadata. Every field beyond a name and an id is optional,
  because forcing a handle-shaped identity through a contact-shaped schema is the mistake being
  corrected.
- **A provider** answers for one source and owns its own permission, cache, and read failures.
  `js/integrations/apple-contacts-provider.js` is the only real one. Manual identities need no
  provider object; they are minted at the point a person is created.
- **The registry** searches across providers, one evidence rung at a time across all of them at
  once, so a phone match in one source beats a name match in another. It has never heard of a
  Hearth Person and must not learn.
- **`js/domain/person-lifecycle.js`** is the single crossing: promote, add, link, unlink,
  demote, restore, reconcile. A Hearth Person holds `identities[]` — zero or more, from any
  provider — and requires none.

Deliberately excluded: no plugin framework, no dynamic provider loading, no networking layer,
no OAuth, no social integration. A list of objects answering a handful of methods is the whole
abstraction, and it is enough to add a source without anything below it changing.

Two things are kept apart that could easily have been conflated. **Identity is not a
communication channel:** a phone number is evidence about who someone is and also a way to ring
them, and only the first is modelled here. **Identity is not relationship context:** what a
person means to the user belongs to the Hearth Person, and a provider must never become the
source of truth for a memory.

`search_contact_directory` and `promote_contact_to_person` became `search_identities` and
`promote_identity_to_person`, addressing identities by a provider-qualified key. Tool
descriptions still say "contacts" because that is what is true for this user today; telling a
model about sources that do not exist would invite it to imagine them.

### Consequences

- Adding a source later means writing a provider and registering it. Resolution, promotion,
  deduplication, My Folks, and Tales are untouched by that.
- `person.contactId` is kept as a mirror of the Apple Contacts link, because a good deal of
  `js/app.js` reads it. Written in exactly one place. Transitional debt, not a second truth.
- Storage is unchanged: the Apple provider still owns `hearth_contact_directory_v1`, and older
  caches holding singular `phone`/`email` are read as well as the new arrays. `identities[]` is
  derived on read and backfilled once, idempotently, so no person record had to be rewritten.
- An empty source now answers `empty` rather than `unavailable`, and the model is told in as
  many words not to ask for access the user has already given.
- Archiving has one domain operation. The person sheet, the restore tap, and the agent all go
  through it, so the reason is recorded whoever does it.
- Limited iOS access is still detected and described honestly, and still has no in-app widening
  path. Deferred, documented, not a blocker.
- 389 node tests pass (369 passing, 20 skipped live-model evals), up from 379, plus 114 browser
  smoke checks, up from 113.

### Status

Accepted. Extends, and does not supersede, "A contact is an identity; a Hearth Person is a
relationship" — that separation is unchanged; this generalizes what sits on the identity side.

---

## 2026-08-18 — Hearth is met before it is set up

### Context

Onboarding was five forms. It asked for people, categories, phone numbers and groups, and the
first thing a person did in a product about being cared for was data entry on behalf of a
database. Whatever Hearth said about itself afterwards was contradicted by what it had just
made them do.

### Decision

Four quiet screens, then a conversation. The screens are a promise ("Live more fully"), a
name, a way of being, and a voice. Then the shell dissolves, the firelight comes up
underneath, and Hearth says the user's name. It asks what they want to stop holding and who
is on their mind, then says that is plenty for now. No tour, no feature list, no permission
wall, and nothing that explains Tending or Tales — the names of rooms are no use to someone
who has not walked into the house.

Every Hearth is called Hearth until its user calls it something else. The founder's is called
Andie; that is lore, said once, and never becomes anybody's default.

Four records exist underneath it, each in its own file because each answers a question the
meeting only happens to be the first to ask:

- `js/domain/self-model.js` — the user's own record. The Life Model held every person in their
  world except them, and a note requires at least one person id, so "I'm at BYU studying
  strategy" had nowhere to go: it would have had to become a Person in their own My Folks, or
  be dropped. The smallest thing that can be true, not a mirror of the person schema.
- `js/agent/hearth-persona.js` — name, manner, voice. The manner is an instruction sentence
  rather than an enum, because "be warm but challenge me when I'm making excuses" does not
  survive being reduced to one of three buttons.
- `js/agent/hearth-voice.js` — two voices and the mapping to provider ids, so a provider id
  never reaches a screen. Ten voices would be a configuration task; two is a choice.
- `js/agent/usage-allowance.js` — the free allowance, counted in turns that actually reached a
  model.

### Rationale

The first meeting is the one conversation Hearth cannot afford to cut short, and it happens
before anyone has a reason to trust it. Asking for a database first spends that trust on the
wrong thing.

The beats that must happen — the greeting, the naming, "that's plenty for now" — happen because
`js/onboarding/onboarding-script.js` writes them and a state machine plays them, not because a
prompt was asked nicely to remember. A first meeting a model could improvise its way out of is
a first meeting that will one day forget to end. When a model is attached it answers inside
this skeleton; it never replaces it.

### Consequences

- Onboarding creates no people. Someone mentioned during "tell me about you" is a sentence in
  `HearthSelf`, not a Person — promotion stays a deliberate act with a stated reason.
- `docs/features/onboarding.md` describes a flow that no longer exists and is marked superseded.
- The guided tour ("Want me to show you around?") remains the intended ending and is not built.

### Status

Accepted.

---

## 2026-08-19 — What Hearth was told is shown to the person it is about

### Context

Life context — everything Hearth is told in conversation — was written to
`hearth_life_context_v1`, retrievable by the agent, and rendered into `#details`, an element
carrying `display:none` since the first prototype commit. The store worked. The tools worked.
`STATUS.md`, `AI.md` and the Life Model doctrine all said the notes appeared on the person's
page. They appeared nowhere. The capability was built, tested, documented as visible, and had
never rendered a pixel.

The consequence was not cosmetic. The only correction path was `correct_life_context`,
reachable by talking to the model about its own mistake — the one witness that cannot be
trusted about it. And a live-model evaluation would have been grading judgment nobody could see.

### Decision

**What Hearth remembers is a real section of the person cover**, showing current life context
first, marked as something the user told Hearth, capped at three with the whole record one tap
away. **"See all" opens a sheet listing everything Hearth holds about that person**, with the
kind, the date, where it came from, whether the user hedged — and two actions per claim:

- **Put it right** records the corrected version and supersedes the original against it.
- **Not true** supersedes without a replacement.

Neither deletes. A correction that erases its own mistake explains nothing, and the
disagreement between two claims is frequently the useful part.

**The hidden compatibility containers are deleted** — `#details`, `#sheetGoal`, and the
`sheet-compat-hidden` head. A hidden layer that still accepts writes is a place for work to
disappear into, and it did.

**The development surface gets its own view.** "What Hearth kept", in the conversation sheet,
reads `all()` rather than `current()` and shows the metadata the consumer surface deliberately
leaves out: exact text, person, kind, confidence, dates, provenance, superseded state. Two
audiences, two views, one store.

### Rationale

`docs/VISION.md`: "The app is where correction lives. The more Hearth understands, the more it
will be wrong about, and being wrong is survivable only if the user can see and fix what
Hearth believes." That sentence was doctrine with no implementation behind it.

The cover is capped rather than complete because a person's page that opens with fourteen
stored facts is a database report. `docs/DESIGN.md` and the product standard both say the
interface should help the user notice people, not software.

### Consequences

- Correction is a first-class user operation rather than a settings screen or a tool call.
- Typed details stay a separate thing, edited where they were written. Three stores hold
  "things about a person"; two of them are the user's words and one is Hearth's paraphrase of
  them, and the surface says which is which.
- `tests/person-context-surface.mjs` covers the store semantics and the wiring; the browser
  smoke suite covers the real render path in Chrome.

### Status

Accepted.

---

## 2026-08-19 — A commitment is asked about according to what kind of thing it is

### Context

`fireside_commitments` gained `kind` (promise · intention · reminder · follow_up) and `dueAt`
when `js/domain/commitment.js` landed. Its only reader, the Tending follow-up card, was never
taught either. Every commitment was asked about with "How did it go with X?", sorted by
creation time.

So "I told Dad I'd call him tomorrow" was asked about today, and every available answer was
untrue: three of the four wrote records claiming contact had occurred, and one reset the
outreach clock. `dueAt` — added precisely so "tomorrow" would survive the sentence it arrived
in — changed nothing the user ever saw.

### Decision

The card branches on kind, and nothing is raised before it is nearly due:

| Kind | Hearth says | Answers |
|---|---|---|
| `promise` | "You told Dad you'd call him." | I did · Not yet · Let it go |
| `intention` | "You wanted to call Grandma this week." | I did · Not yet · Let it go |
| `reminder` | "You asked me to remind you: …" | Done · Remind me again · Let it go |
| `follow_up` | "How did it go with Alex?" | We connected · Waiting to hear back · It felt hard · I didn't reach out |

Only `promise` names another person. Only `follow_up` asks how something went. Ordering is
`dueAt` first and creation time only as a fallback. A commitment that is not a follow-up is
suppressed until it is within twelve hours of due.

**"I did" writes no interaction.** It closes the commitment and moves the outreach clock, and
nothing else. Some kept promises are contact and some are not — "buy Mom a birthday present"
is a promise kept with nobody spoken to — so inventing an occurrence from either would put a
meeting in the record that never happened. A memory is offered, never assumed.

Records written before `kind` existed default to `follow_up`, which is what they were.

### Rationale

Saying "you told Grandma you would" about an intention the user formed privately manufactures
an obligation to another person that they never made, which `docs/PRODUCT.md` forbids outright.
Asking how something went before it has happened is the same failure in the other direction:
it presumes an outcome and then offers only untrue ways to report it.

### Consequences

- Tending now shows up to three ripe commitments beside the plans, as light rows rather than
  cards. A commitment has no time, no place and nobody to meet; giving it the weight of a
  dinner would turn the surface into a task list.
- `tests/commitment-surface.mjs` covers all four kinds, the ordering, and what must not be
  written.

### Status

Accepted, except the paragraph beginning **"I did" writes no interaction** — superseded by
*A completed commitment records contact only when the action was contact* (2026-08-19).

---

## 2026-08-19 — One declared inventory of every store, and a restore that does not graft

### Context

Three lists of storage keys existed and drifted. `resetState` was kept meticulously current.
`HEARTH_KEYS` — which drives backup, restore and the native crash mirror — was not updated when
the domain modules landed, so life context, occurrences, calendar links, the self model and the
persona were absent from all three. An exported Hearth carried the user's people and nothing
Hearth knew about them; a WebView data purge destroyed the same stores permanently.

Worse, `replaceStoredSnapshot` cleared only the keys it was about to write. Person ids are
sequential integers, so a restored person #3 inherited whatever the previous occupant of id 3
had said and done — and it would read exactly like Hearth remembering.

### Decision

`HEARTH_STORAGE_INVENTORY` in `js/app.js` declares every key Hearth writes with one of eight
dispositions — canonical, preference, consent, credential, cache, device, diagnostic, dead —
and backup, reset and the mirror are derived from it. Every exclusion carries its reason inline.
Keys keyed by person id are marked `personScoped` and are cleared on restore whether or not the
incoming file has a replacement for them.

`tests/storage-inventory.mjs` fails when a key exists in the source with no entry, and its
failure message asks the author to decide which disposition it has.

### Rationale

The cost of adding a store should include deciding, once and in writing, whether it belongs in
a backup. Keeping three hand-written lists in step was a thing someone had to remember, and
remembering is not a mechanism.

A restore that loses a store the file did not carry is honest. A restore that silently grafts
one stranger's history onto another is not.

### Consequences

- Backup covers 32 keys, up from 27, and drops two dead ones.
- Consents, credentials, the Contacts index, the free allowance and the dev trace stay out of
  backups, each with its reason recorded where the exclusion is made.
- `docs/architecture/surface-contract.md` records where each canonical store is displayed.

### Status

Accepted.

---

## 2026-08-19 — Internal ranking is allowed; showing its arithmetic is not

### Context

`hearthPriorityCandidates` scores every person on timeliness, event weight, closeness, recency,
overdue-ness and a rest term. It also built a `chips` array — "Timely: birthday", "Weight:
meaningful", "Closeness: Mentors" — that nothing rendered. Separately, four progression tiers
(`HEARTH_STAGES`) awarded by counting people tended and memories saved per month sat unused,
along with `person.warmth`, `person.why`, `daysLabel()` and a hidden "Your goal with X".

### Decision

**Keep the scoring.** Hearth may weigh closeness, recency, important dates, life events,
promises, intentions, calendar opportunity, recent interaction, cooldown and situational
urgency. That is infrastructure, and the rest term in particular is why the same four names do
not arrive every week.

**Expose reasons, never scores.** No relationship health score, warmth number, priority number,
closeness metric, neglected label, overdue-friendship label, or optimization language reaches a
user. Deleted: the `chips` array, `HEARTH_STAGES`/`hearthStage`/`checkHearthMilestone`,
`person.warmth`, `person.why`, `daysLabel()`, `#sheetGoal` and its styling.

**`person.intent` is kept and completed rather than retired.** `maintain` and `spark` both have
writers and produce distinguishable copy. The third value, `deepen`, is retired: nothing ever
wrote it, it shared the label "Keep close" with `maintain` so it was invisible even if
something had, and it silently shortened the cadence through a branch that could not fire.
`hearthNormalizePerson` coerces unrecognised values to `maintain`, so old installs migrate
themselves.

### Rationale

A monthly memory quota is a streak wearing warmer words. A closeness label beside a person's
name is a score with a friendlier font. Neither belongs in a product whose standard is that the
user should never feel measured — but the ranking underneath is what lets Hearth bring forward
a few people rather than all of them, and finite attention is the point.

### Consequences

- Dead code that contradicted doctrine can no longer be revived by someone assuming it was
  meant to run.
- `js/agent/hearth-instructions.js` already forbids the model from ranking or scoring; this
  makes the deterministic half match.

### Status

Accepted.

---

## 2026-08-19 — The persona reaches the model on the next sentence

### Context

`withPersona` was composed once, when the agent bridge installed. The user names their Hearth
during the first meeting — which happens after that. So somebody who had just told Hearth to
call itself Andie went on being answered by something that had never heard the name, until the
next launch.

### Decision

`instructions` accepts a function as well as a string. The typed runtime resolves it per turn;
the realtime coordinator resolves it at connect. Neither throws into a turn: a persona store
that cannot be read is a reason to answer without a name, not to fail the sentence.

### Consequences

Connect is as late as the realtime path can resolve — the transport is handed its instruction
when the session opens and has no way to be given a new one mid-session, so a rename made while
speaking reaches the next session. That is the transport's limit, recorded rather than papered
over with prompt text.

### Status

Accepted.

---

## 2026-08-19 — The permission prompts say what Hearth actually does

### Context

`NSCalendarsFullAccessUsageDescription` — the string iOS shows on the *write* permission prompt
— read "it never adds, changes, or shares anything on your calendar". Hearth has written events
since 2026-08-04. `NSContactsUsageDescription` still described the bulk address-book import
retired on 2026-08-17.

### Decision

Both rewritten to match the in-app copy, which was already correct. Calendar: Hearth reads the
week, adds or updates the plans the user approves, never invites anyone, and events it adds
travel wherever their calendar already syncs. Contacts: Hearth reads contacts so it can tell
who the user means, and nobody is added to Hearth unless they choose them.

### Rationale

`docs/COPY.md`: say what appears where, and say what does not happen as well as what does. The
system prompt is the one string a user is guaranteed to read, and it was the only place in the
product still making a promise Hearth had stopped keeping.

### Status

Accepted.

---

## 2026-08-19 — A completed commitment records contact only when the action was contact

### Context

Confirming a commitment closed it and moved the outreach clock, and wrote nothing else. For
"buy Mom a birthday present" that is right. For "I told Dad I'd call him tomorrow" it left the
two halves of the Life Model disagreeing: the outreach clock said Dad had been reached today,
and the interaction history said nobody had been reached at all. "When did I last talk to Dad?"
is answered from the second, so Hearth could contradict the thing the user had just confirmed
with their own thumb.

The tempting fix — promise and intention write an occurrence, reminder does not — is wrong.
`kind` describes where a commitment came from, not what the action is. "I told Dad I'd call
him" and "I told Mom I'd order her flowers" are both promises, and only one of them is a
conversation once it is done.

### Decision

The action carries its own field, `completionEffect`, on the record in `fireside_commitments`:
`interaction`, `non_interaction`, or `unknown`. It is decided once, when the commitment is
created and the sentence that produced it is still in view — the model supplies it through
`create_commitment` / `remember_life_context` — and read deterministically at completion. There
is no keyword matching of the commitment text at completion time.

- **`interaction`** — confirming it closes the commitment, records one canonical occurrence in
  `hearth_occurrences_v1` with an unknown channel, and moves the outreach clock.
- **`non_interaction`** — it closes, and nothing about the relationship changes. The outreach
  clock does not move either, or it would go on claiming a contact the history denies.
- **`unknown`** — the same as `non_interaction`. This is the default, and it is what every
  record written before the field existed reads as.

"We connected", on a follow-up Hearth raised about an outreach the user had already begun,
also records one — that answer is the user stating contact rather than Hearth inferring it.
"Waiting to hear back" and "It felt hard" do not.

One commitment can produce at most one occurrence: the occurrence carries a provenance
`mutationId` derived from the commitment id, so any second completion, by any surface, finds
the first record instead of writing beside it. Contact already on record for that person within
six hours of the confirmation also counts as the same contact, which is what keeps a model that
records "I called Dad" and then closes the promise in one turn from writing it twice.

### Rationale

Occurrence history has to be trustworthy or it is worse than absent, and it is the only honest
answer to when two people last spoke — `lastTended` has never been that, and `docs/…/life-model.md`
says so. Under-recording is recoverable: the user can still say "I talked to Dad". A fabricated
meeting is not, because the user will not know it is there to correct.

### Alternatives considered

- **Derive it from `kind`.** Records a conversation with Mom because a present was bought.
- **Read the commitment text at completion.** `text.includes('call')` is a guess, made late,
  about a sentence Hearth already understood once. If interpretation is needed it belongs at
  creation, written into the canonical record.
- **Record an occurrence for every completion.** The failure this entry exists to prevent.
- **Keep moving the outreach clock for errands.** It would restore the same disagreement in a
  quieter form.

### Consequences

- `fireside_commitments` gains one field. No new store, no new key, no second contact log, and
  backup and restore carry it because it is embedded in a store the inventory already declares.
- Legacy commitments complete exactly as before except that they no longer move the outreach
  clock, because Hearth was never told what they were.
- `tests/commitment-completion.mjs` covers the scenarios end to end; the agent path is covered
  in `tests/hearth-agent-bridge.mjs`.

### Status

Accepted, except for the six-hour clause in the Decision above, which is superseded by
**2026-08-19 — Occurrences are deduplicated by cause, never by clock**. Everything else in this
entry — `completionEffect`, the three values, the outreach rule, the derived mutation id — is
still in force.

## 2026-08-19 — Occurrences are deduplicated by cause, never by clock

### Context

The entry above ended with a second, quieter rule: contact already on record for that person
within six hours of a confirmed completion counted as the same contact. It was there to stop one
real duplicate — a model that records "I called Dad" and then closes the promise to call him in
the same turn, writing one phone call twice.

It is the wrong rule, and it is wrong about an ordinary Tuesday:

```
12:00  I called Dad about school.
17:00  Dad called me about the car.
```

Two calls, five hours apart. Under the six-hour rule the second one was never written. The
history said one call, the user's day held two, and nothing anywhere said which had been
dropped. The same rule swallowed a text at two o'clock and a call back at half past.

Under-recording was described in the entry above as the recoverable error, and for a commitment
Hearth was never told about it is. Silently discarding a conversation the user *did* report is
not the same thing. Correction is only possible where the user can see there is something to
correct, and a record that was never written leaves nothing to see.

### Decision

**Commitment-generated occurrences use deterministic causal provenance for idempotency. Hearth
does not deduplicate independent interactions merely because they involve the same person within
a short time window.** There is no time window, of any length, anywhere in occurrence identity.

Two writes are the same occurrence only when provenance says they came from the same underlying
action. That identity is carried on the occurrence itself, in two fields with two different jobs:

- `provenance.mutationId` — *has this exact write already been made*. Derived from the
  commitment as `commitment-completion:<commitmentId>`, unchanged from the entry above. This is
  what makes a double tap, a UI retry, an agent retry, a replay, a restored session, and the UI
  and the agent both closing one commitment produce one record.
- `provenance.sourceId` — *what, in the user's life, is this a record of*. `commitment:<id>` for
  an occurrence that represents one commitment being done. It survives being written by a
  different turn, a different surface, or months later, which `mutationId` does not.

`sourceId` is what solves the duplicate the six-hour rule was built for. `record_interaction`
and `remember_life_context` take an optional `completes_commitment_id`: the model saying *this
contact was the doing of that commitment*. The interaction is then written carrying that
commitment's causal id, and completing the commitment afterwards finds it and reuses it. Either
order works, and the order does not matter.

The claim is checked, never believed. A `completes_commitment_id` is honoured only when the
commitment exists and belongs to one of the people the interaction is with. An unverifiable link
is dropped and the interaction is written as its own record.

Where no provenance links two records, they stay two records. A call about the car at two and a
promise to talk about school completed at quarter past are not merged, and the school
conversation stays open until the user actually has it.

Two answers that had been one are now separate on the way back out. `recordCompletionInteraction`
returns `interaction` — whether the two of them actually spoke — alongside `created` — whether
this call was the one that wrote it down. Anything that follows from contact reads the first.
The agent tool reports `interactionRecorded` from whether Hearth now holds the record, not from
whether this execution created it, so a model that finds its own earlier write is not invited to
write it again.

### Rationale

False duplication is visible and correctable. False deletion of real history is neither, because
the user never learns it is missing. Between the two, canonical history favours faithful
recording.

Proximity was never evidence in the first place. It is a proxy for causality that is right often
enough to look like it works and wrong exactly where people are closest — the person you speak to
twice in an afternoon is the person you speak to most.

### Alternatives considered

- **A shorter window — one hour, three hours, the same day.** Every threshold has a Tuesday it
  is wrong about. A one-hour rule still loses the text at two and the call at half past.
- **Fuzzy matching on title or channel.** Inferring sameness from similarity, which is the same
  mistake with more machinery. Two calls about different things are two calls.
- **Let the model decide after the fact whether two records are one.** Merging is destructive and
  cannot be undone by the person it happened to. Deterministic software decides what is one
  thing; the model may only assert the link at the moment it writes.
- **Have the model close the commitment instead of recording the interaction.** Correct when the
  model does it, and Hearth cannot depend on that. The link makes both orders safe.

### Consequences

- `hearth_occurrences_v1` provenance gains `sourceId`. No new store and no new key; records
  written before it exists carry `null`, and are still found by their derived `mutationId`.
- Two agent tools gain one optional field. Nothing requires it, and nothing is merged without it.
- Two interactions with one person minutes apart are two records, which is the point.
- `tests/commitment-completion.mjs` holds the invariant in both directions; the tool path is
  covered in `tests/hearth-agent-bridge.mjs`.

### Status

Accepted.

---

## 2026-08-24 — Hearth may notice a stated date arriving, and may not infer a relationship

### Context

Hearth's conversational loop was complete and verified: a sentence resolves to a person, becomes a typed canonical record with provenance, and can be corrected. Nothing ever read those records back. A fact the user mentioned once — "Josh is moving to Seattle next month" — sat correctly stored and inert until they thought to ask about Josh, which is the moment they had already remembered him. Hearth knew, and never said.

The unbuilt "Learn" direction stood in the way. `docs/FEATURE-MAP.md` carries four `blocked` rows — per-person frequency control, recommendation reason feedback, adaptive timing, contextual retrieval of the one relevant detail — held pending an owner decision on whether learned per-person state differs meaningfully from the relationship scores Hearth forbids. Read broadly, that block covered anything proactive at all.

### Decision

The block is narrower than it looked, and the line runs here:

> Hearth may reason proactively from **high-confidence explicit canonical state**. Hearth may not **infer relationship behaviour**.

Noticing that a date the user *stated* is approaching is reading back a fact they gave Hearth. Deciding that a friendship has a cadence, that someone is overdue, or that one person matters more than another is Hearth inventing an expectation the user never expressed. The first is permitted. The second remains forbidden, and the four blocked rows are untouched by this entry.

Built on that basis, deliberately narrow:

- **Opportunities are derived, never stored.** A read-only projection over `current()` life context. No opportunity store, no records to migrate, nothing to keep in step, and nothing that can go stale. Identity is a hash of kind, people, and evidence ids, so repeated scans produce one opportunity rather than one per scan and deduplication needs no bookkeeping.
- **Explicit dates only.** Only the structured `occurredOn` the agent already recorded is read. No text is parsed for dates. A note recorded as `uncertain` never becomes a deadline.
- **Tending is the ceiling.** `ATTENTION` is frozen at `discard` · `background` · `tending`. There is no notification value to pass, so widening this means editing a frozen object on purpose rather than adding a branch.
- **The path is wholly deterministic.** The model has no part in noticing or attention. It may one day help phrase a candidate; promotion between attention levels is application policy.
- **Hearth states, and does not recommend.** The surfaced row is the user's own sentence with its date. Hearth does not decide that someone moving away is an occasion to visit — that would be interpreting what it did not hear.

### Rationale

The distinction is defensible because it is about the *source* of the claim rather than the sophistication of the reasoning. A stated date is something the user is entitled to have remembered on their behalf; that is the product's whole promise. An inferred cadence is something Hearth made up about a relationship it cannot see, and it is what turns a companion into a scorecard.

Deriving rather than storing removes the failure mode that would have mattered most. A persisted opportunity is a second opinion about the user's life that can drift from the first — surviving a correction, outliving its evidence, needing its own expiry and its own migration. A projection cannot drift, because there is nothing to drift from.

### Consequences

`js/domain/opportunity.js` is the only file that decides what deserves attention, and it may not grow a relationship model — `tests/opportunity.mjs` fails if `overdue`, `cadence`, `frequency`, `importance` or `score` appear in it. Notification generation is untouched and remains condition → queue → cap; the proactive path cannot reach it, verified in both the node suite and the browser. Future evidence classes — calendar context, location, external context — can be added to the candidate's `evidence` array without a new intelligence architecture, but none is authorized here.

`docs/architecture/life-model.md` §14a records what is built and §14b what this entry specifically does not authorize.

---

## 2026-08-25 — A correction may never leave the user with less, and the agent sees what Hearth noticed

### Context

Two problems, one belonging to the other. Building the proactive slice exposed a data-loss defect in the correction path; closing that made it safe to let conversation read what Hearth had noticed.

**The defect.** Correcting *only* the date of a life-context note silently destroyed it. Two individually correct behaviours combined: `record()` refuses a note whose text fingerprint matches a still-active note, and `correct()` writes the replacement *before* superseding its target so a failure cannot delete a fact and leave nothing behind. The target was therefore still active when the fingerprint check ran, so a same-text/new-date replacement was refused as a repeat of the very claim it was correcting — and the target was then superseded pointing at itself. "Actually he leaves on the 10th" made Hearth forget he was leaving at all.

**The gap.** Tending could show that seeing Josh before he moves was worth attention. The conversation could not. That is two Hearths, and the architecture exists to prevent exactly that.

### Decision

**Corrections.** `record()` accepts the ids a write is deliberately replacing, and those specific records are exempt from the fingerprint check. This is an exemption for named ids, not a redefinition of what a fingerprint means: two notes with one fingerprint remain one fact for every other caller, and a genuine duplicate elsewhere still refuses the write. Separately, a note may never be its own successor — the guard that makes a replayed correction a true no-op rather than a second act of destruction.

**Conversation.** One typed `read` tool, `get_current_opportunities`, over the *same* projection Tending renders. Not a copy, not a second interpretation: `js/domain/opportunity.js` remains the only place an opportunity is derived and the only place attention is decided.

Three boundaries hold:

- **Only `tending` crosses the tool boundary.** `background` is Hearth deciding *not yet*. A model that could read it could talk about it, which would make a deliberate silence into a suggestion. The filter runs before the model sees anything.
- **No clock argument.** Relevance is computed against the application's own time. A `now` parameter would let a model choose the day on which something deserves attention.
- **Read only.** Nothing promotes, dismisses, resolves or schedules an opportunity, and no such tool exists to be reached by mistake.

The model is given who, what it was told, the date, how far off it is, and the canonical note ids. It is not given fingerprints, mutation ids, internal hashes, or the attention tier.

### Rationale

The correction fix is placed where the knowledge is. Ordinary `record()` cannot know that a write is a replacement; `correct()` knows exactly which claim it is retiring. Solving it by widening the fingerprint to include dates would have changed deduplication for every caller in order to fix one, and would have made "the same fact said twice on different days" into two facts.

Withholding `background` is the load-bearing half of the second decision. Retrieval that can reach every candidate makes the attention policy advisory, and an advisory attention policy is how a companion becomes a feed. The deterministic layer decides *whether*; the model decides only *how to say it*.

### Consequences

A question about one particular person that touches a fact Hearth is holding quietly still has no answer path. That is correct for now and belongs to the future cross-domain retrieval work — it must never be solved by letting the opportunity API step around attention. Noticing still runs only when something asks it to; there is no scheduler, and none is authorized. Dismiss and snooze remain unbuilt because they need the first genuinely persistent state in this layer.

V1 resolution semantics — any plan with that person before the date counts as already acting on it — are recorded in `docs/architecture/life-model.md` §14a as provisional rather than as Hearth's final philosophy.

---

## 2026-08-25 — A person's present situation is one call, and the person asked about cannot fall out of it

### Context

Asking Hearth "what's going on with Josh?" should not require the user, or the model, to query Hearth domain by domain. An audit of every agent-facing read found this was already mostly true: `get_person_context` composes what Hearth was told, when contact happened, upcoming plans, what is still owed, and recent memories into one bounded call of roughly a kilobyte, with each domain filtered by its own store's notion of still-true.

One domain was missing — opportunities, the thing Hearth works out for itself. And the available workaround was worse than an extra round trip. `get_current_opportunities` fills its cap with whoever's date is soonest across everyone, so a model compensating for the missing field could ask about one person and be handed three others. Measured, with four people holding dated facts: asking about Ryan returned Jamie Rivera, Jamie Osei and Kelly Moore. The person actually being asked about fell out of the answer.

### Decision

Extend the existing read rather than add a second one. `surfaced()` gains a `personId` filter that narrows *before* the cap, and `get_person_context` gains an `opportunities` field carrying `tending` candidates for that person, bounded at three.

No new tool, no new store, no retrieval abstraction, and no new composition logic: `js/domain/opportunity.js` remains the only place an opportunity is derived and attention decided.

What is deliberately not done: no way to enumerate plans without an id was added, so a life-wide question still cannot reach the user's own plans. That gap is recorded in `docs/architecture/life-model.md` §9c rather than closed opportunistically here.

### Rationale

Adding a second composed read would have been the "duplicated read tools with equivalent semantics" failure — two ways to ask about a person, diverging over time. Building a retrieval abstraction would have been worse: there is no duplicated composition logic to extract, and one obvious home already existed.

Narrowing before capping is the part that matters. A cap over a global list answers "what is most urgent"; a cap over a narrowed list answers "what is going on with this person". Those are different questions, and only one of them was asked.

### Consequences

Person is the first slice, not the permanent root. The composition is one tool handler over canonical stores and assumes nothing about all context beginning with a person; time-, event- and situation-scoped retrieval can be added beside it. The attention boundary holds through this path as through every other — a `background` candidate stays invisible, while the underlying fact remains legitimate context, because a thing the user said is theirs and Hearth's judgment about its timeliness is Hearth's.

---

## 2026-08-25 — "When" becomes a way in, and it ranges over occurrences

### Context

Hearth could answer *who* (a person's whole present situation in one call), *what deserves attention*, and *what is owed*. It could not answer the plainest of the four: what have I got on. Every route into a plan required an occurrence id, a plan id, or a person — and naming one of those is exactly what someone asking about a period cannot do. Measured: a user with "Dinner with Jamie" that week, asking what to focus on, could not have it found.

The audit confirmed no range query existed anywhere. The occurrence store offers `all`, `find`, `forPerson`, `linkable`, `byLegacyPlanId`, `byMutationId`, `bySourceId` and `interactions` — the last of which ranges over the *past* and is person-scoped. The calendar surface ranges over external EventKit events, not Hearth occurrences; Tending reads the `PLANS` array with no range at all.

### Decision

One function on the existing store, one thin tool over it. `js/domain/occurrence.js` › `scheduled({ from, to, limit })` and `get_scheduled_occurrences` at `read`. No new store, no schedule abstraction, no retrieval engine.

It ranges over **Occurrences rather than `PLANS`**, because the plan bridge makes the Occurrence canonical for the activity itself. A dinner and its Tending workflow are the same evening; ranging over the canonical record makes returning two copies impossible by construction rather than something to filter afterwards. The occurrence carries `planId` so the workflow is still reachable.

The state rules stay in the store, where every other state rule already lives. `scheduled()` is the exact complement of `interactions()` — `occurredAt === null` against `occurredAt !== null` — so the two partition the store and no caller has to choose between two answers about the same dinner.

The window is the model's and the clock is not. The model works out what "this week" means from the date and local time it is given each turn; whether something is cancelled, past or standing stays deterministic. Bounded at two months and 25 results.

### Rationale

Putting the predicate in the bridge would have meant reimplementing lifecycle semantics beside the store that owns them — the beginning of a second, worse idea of what a plan is. Ranging over `PLANS` would have been faster to write and would have reintroduced the exact duplication the plan bridge was built to end.

Broad questions needed no new machinery. "What should I focus on this week?" is three existing reads requested in one model round: what is on, what is owed, what Hearth noticed. Building a deterministic focus engine would have replaced the model's judgment about a question the user explicitly asked, which is different from Hearth deciding on its own to interrupt them — and only the second is forbidden.

### Consequences

Hearth now has four orthogonal entrances into one canonical life model: person, time, attention, obligation. They are entrances and not intelligences, and new domains — places, projects, events — should join them rather than being folded into the existing ones.

Person + time in one call is deliberately not built; two reads compose it. Calendar contents remain outside model context, unchanged. Nothing here touches attention: `get_current_opportunities` is still the only opportunity read, `background` candidates remain unreachable, and the new read queries no opportunity state at all.

---

## 2026-08-26 — "Which person?" becomes a way in, and §15 is reversed to let it

### Context

Hearth could answer *who* (given a person), *when* (given a window), *what deserves attention*, and *what is owed*. It could not answer a question whose **answer is a person**. "Who haven't I seen in a while?", "Who am I forgetting to get back to?", "Who have I got something coming up with?" — every existing read needed a person, an id, or a window first, and `find_person` needs a name, which is no help when the name is what is being asked for. Hearth held every record required and there was no entrance.

`docs/architecture/life-model.md` §15 forbade this in terms: *"Retrieval is per-person and per-kind. There is no ranking of who deserves attention, and there will not be one."*

The audit also found three smaller gaps of the same shape — a canonical store that could answer a question, wrapped in a tool that could not ask it. `get_recent_interactions` had no date range, so "what happened with Josh last month" degraded to "the last ten things". `get_open_commitments` had no `due_before` or `overdue`, though `unresolved()` has always taken a ceiling. And `js/domain/self-model.js` — written at the first meeting, holding the user's own words about their life — reached the model only as a name inside the persona block, so Hearth could greet somebody and could not say what it had been told about them.

### Decision

The owner reversed §15 on 2026-08-26 after the conflict was raised, and the boundary was redrawn rather than removed.

`js/domain/people-query.js` — a pure function over people, occurrences and commitments — plus `list_people` at `read`. Filters: no interaction since, interaction since, has open commitment, has upcoming occurrence, category. Sorts: least recent contact, most interactions, needs attention, name. Bounded at 25.

Three rules make it safe, and each is tested:

- **No expectation anywhere.** Nothing knows a cadence, an expected contact frequency, a per-person importance, or an "overdue" relationship. Ordering is by dates the user's own records contain, never against a standard. Guarded as source the way `tests/opportunity.mjs` guards noticing.
- **Silence is not evidence.** Someone with no interaction record returns in a separate `neverRecorded` list carrying no date and no day count. Merged into the ranked list they would come first, and Hearth would say something confident and false about a year of neglect built out of an absence of data.
- **`needs_attention` is concretely pending, never quiet.** Only an unresolved commitment or a standing occurrence qualifies anyone. `get_current_opportunities` remains the only thing that decides what Hearth has *noticed*.

Alongside it, three windows the stores already supported were exposed: `since`/`until` on `get_recent_interactions` (and `until` added to `occurrence.js` › `interactions()`), `due_before`/`overdue` on `get_open_commitments`, `since`/`until` on `search_hearth_context` (and on `life-context.js` › `search()`). And `get_self_context` at `read`, over the existing self model.

### Rationale

§15 was written to protect a real thing and drawn one step too wide. The thing it protects is that Hearth must not hold an opinion about how often somebody should be seen, and must not measure the user against it. What it also blocked was a factual question the user can plainly ask about their own records. The distinction that makes the reversal safe is the same one that permitted §14a: Hearth may reason from high-confidence explicit canonical state, and may not infer relationship behaviour.

The filter lives in the domain rather than the tool handler because "days since contact" is arithmetic, and a tool adapter computing it would be the second place in Hearth that knows what contact means — with `lastTended` already standing nearby as the wrong answer to that question. It reads completed Occurrences, never `lastTended`, which is an outreach clock and would report an unanswered text as a meeting.

An unparseable date now fails loudly in every windowed read. Falling through to "no bound" would answer a question about March with every month Hearth holds, which is worse than failing.

No new store, no new storage key, no index, no vector database, and no external service. Semantic search was not added: `search_hearth_context` remains lexical, and the tool contract would not change if the ranking behind it did.

### Consequences

Five orthogonal entrances now: person, time, **which person**, attention, obligation. Plus the user themselves, which is not a person in Hearth and deliberately does not go through `get_person_context`.

`docs/PRODUCT.md` still governs the surface — the product shows one person at a time and displays nobody ranked against anybody. This is retrieval answering a question the user asked, not a leaderboard, and nothing in Tending or My Folks changed.

Still blocked, and recorded in `docs/architecture/retrieval-contract.md` §6: commitments require a person, so a personless commitment ("return the library book") cannot be stored or retrieved — the single largest remaining obstacle to whole-life assistance. Genuinely semantic memory search remains future work.

## 2026-08-31 — Tales owns memory and reflection; My Folks owns what Hearth understands about a person

### Context

`docs/HEARTH_ROADMAP.yaml` was written on this date as the authoritative remaining-work list
for autonomous execution. Two of its phases rest on which surface owns which part of the Life
Model, and an adversarial review of the draft pointed out — correctly — that the direction they
cited existed only in an instruction, not in this file. `AGENTS.md` requires durable product
decisions to be recorded here rather than left in chat, and an autonomous implementer acting on
an unrecorded direction is the failure that rule exists to prevent.

### Decision

The owner's stated direction for the primary surfaces, recorded so that work may depend on it:

- **Tending** is the home of what needs attention now.
- **My Folks** is the home of Hearth's understanding of the people in the user's life — their
  context, interactions, the commitments involving them, and what Hearth has noticed about them.
- **Tales** is the home of memory and reflection specifically: journaling, accumulated life
  memories, looking back. It is not a miscellaneous feature area.
- **Plan** is intended as a dedicated planning surface, and **You** is intended to stop
  occupying a primary bottom-navigation destination in favour of a settings or profile
  affordance.

### What this decision does and does not settle

**Settled, and available to depend on:** which surface owns which domain. `phase-06` may give
the Journal a home in Tales; `phase-07` may put a person's intentions, interactions and
opportunities on the person page.

**Not settled, and still requiring design authority:** the navigation restructure itself. Adding
a Plan destination, retiring You as a tab, and the information architecture and aesthetics of
either remain open. No roadmap phase may change the bottom navigation. `docs/ROADMAP-FOUNDATION.md`
carries this as open decision 3.

The relationship loop and every non-goal in `docs/PRODUCT.md` are unchanged by this.

### Status

Accepted for domain ownership; **partially superseded on 2026-09-09** by "Hearth's four primary
places are Tending, My Folks, Tales and Plan". The domain ownership above stands exactly as
written. What is superseded is the paragraph headed "Not settled": the navigation restructure is
now an owner-approved decision, Plan is a primary destination, You is retired as one, and the
prohibition on a roadmap phase changing the bottom navigation no longer applies.

## 2026-09-09 — Hearth's four primary places are Tending, My Folks, Tales and Plan

### Context

The 2026-08-31 entry above settled which surface owns which part of the Life Model and then
deliberately stopped short: it recorded the navigation restructure as design authority the owner
had not yet exercised, and wrote "No roadmap phase may change the bottom navigation."
`docs/ROADMAP-FOUNDATION.md` carried the same thing as open decisions 3 and 4.

That hold has now been released. The owner has decided the information architecture directly.

### Decision

Hearth's primary product destinations are exactly four, in this order:

1. **Tending** — what deserves my attention today.
2. **My Folks** — the people I have chosen to keep close, and what Hearth knows about them.
3. **Tales** — what has happened in my life, and what I want to remember.
4. **Plan** — what I am doing, and what is ahead.

Settings and user configuration no longer occupy a primary destination. They are one secondary
presentation, reached from a persistent control in the global header, over whichever destination
the user is already on, and they return there unchanged.

The central Hearth control is **not** a destination and is not counted among the four. It stays
in its established position on its own layer, over all four places, behaviourally unchanged. The
shell is four destination controls plus the hearth.

### What this settles, and what it does not

**Settled:** the four places, their order, their ownership, and the retirement of You as a tab.
Plan is a persistent root screen — a tab that only opened the existing calendar sheet and left an
empty root behind would not satisfy this.

**Explicitly not settled, and not to be inferred from this:** any future-native navigation
framework. `docs/architecture/` remains future-native. Phase 11 uses the shell Hearth already has
— root-screen swapping plus layered presentations — and introduces no router, no History API, and
no typed navigation coordinator.

### Rationale

The three places Hearth already had were about people, attention and memory, and the fourth was
about the app itself. A settings screen sitting permanently beside the user's relationships and
their memories is the one destination in Hearth that is not part of anybody's life; it earns a
control, not a quarter of the bar. What genuinely was missing is the plain question "what am I
actually doing, and what is ahead" — which Hearth could already answer from canonical occurrences
and could only be asked through a sheet hidden off Tending.

Tending and Plan are kept apart deliberately, and this is the distinction the whole phase rests
on. **Tending is the bounded, prioritised subset of life that deserves attention now. Plan is the
complete approved projection of time.** Moving the whole schedule into Tending would turn the
calmest surface in the product into a dashboard; letting Plan decide what deserves attention
would be a second attention engine, which `docs/architecture/life-model.md` §14c forbids. Phase 09
remains the only thing that decides what needs the user, and Plan reads occurrences without
ranking anybody.

### Alternatives considered

- **Settings as a fifth tab.** Rejected: five destinations is a toolbar, and the hearth would
  have had to move to make room for it.
- **Plan as an entry on Tending that opens the calendar sheet.** Rejected by the owner in the
  approved decision, and rightly: a destination that leaves an empty root behind is not a place.
- **A Plan surface with its own occurrence projection.** Rejected: it would be a second answer to
  "what is on my calendar", and the first one is canonical.

### Consequences

- The bottom shell is Tending · My Folks · Tales · Plan, plus the hearth.
- The Tending Calendar action navigates to Plan rather than opening a competing calendar.
- The Gathering's pick-a-time calendar stays a modal workflow returning a time to the Gathering.
  It does not become a Plan subroute.
- `go('profile')` and `go('you')` survive as compatibility aliases that open Settings. They never
  become a fifth destination and never fail silently.
- Navigation state stays session-only. Phase 11 introduces no persistent key, and a fresh launch
  after onboarding opens on Tending.
- A Gathering notification now opens the Gathering over Tending. It used to anchor through Tales,
  which stopped being where the Gathering lives some time ago.

### Status

Accepted. Supersedes the "Not settled" paragraph of 2026-08-31 and closes open decisions 3 and 4
in `docs/ROADMAP-FOUNDATION.md`.

## 2026-09-10 — Phase 12: one product, not five screens

### Context

Phase 11 settled the architecture — Tending, My Folks, Tales, Plan, the central hearth, and
Settings as a presentation. It did not settle how those four surfaces *read*. Each had grown its
own idea of a page inset, its own way of heading a section, its own idea of how loud an action
should be, and each opened by telling the user the name of the app they had just chosen to open.
The four places worked; they did not look like one product.

### Decision

**The header names the place, not the app.** The wordmark and its tagline sat above all four
destinations. `#appTitle` and `#appSubtitle` are written by `go()` on every arrival: the
destination's name in the serif, and one plain line saying what the place is for. It is the page's
one h1 and the focus target on arrival, which retired the four `sr-only` headings that used to do
that job silently, and the in-screen `<h2>Tales</h2>` that duplicated it.

**One gutter.** `--gutter` (18px) and `--section-gap` (26px), declared once. New and corrected
rules read them. Existing rules were not swept — this file is cascade-ordered and a sweep is a
different, riskier change than the one this phase was asked for.

**A row that asks something looks different from a row that is only ahead.** `.tending-asking` on
commitments, email proposals and the journal invitation. Colour is never the signal on its own:
the label ("Promised", "Happening today") and the answers still carry it.

**One question is asked once.** The follow-up card and the attention row were drawing the same
promise, in the same words, on the same screen; the row stands down while the card is asking. The
morning brief appears only when it is genuinely shorter than the list it summarises.

**Navigation says a thing once.** Tending's own "Calendar" pill opened Plan, which the bar already
does, from the top of the one screen that is about today. Removed. This supersedes the Phase 11
consequence line "The Tending Calendar action navigates to Plan"; the bar is the route.

**Tales leads with a memory, not with a claim about one.** The hero said a person's "Memory Book
is glowing" above three chips naming Hearth's own storage and navigation. It now carries the last
thing the user kept, in their words, with whose it is and when. The Journal is separated from the
four memory views by a hairline in the tab strip, because it is a different kind of record.

**Plan says which day it is.** "Today · Thursday, September 10", and tomorrow and yesterday by
name. What is true about the calendar is a line beside the day rather than a panel above it.

### Rationale

Every change above removes something the user had to read, look past, or work out. None of them
add a capability. That is the whole shape of the phase: Hearth is a place you visit briefly to
understand your life and then leave, and the measure of these surfaces is how quickly they can be
put down.

### Consequences

- Destination names live in the header. Anything that wants to name a root reads
  `HEARTH_ROOT_TITLES`.
- A subtitle may never be a count or a measure of how the user is doing; `tests/browser-navigation.mjs`
  asserts no digit appears in one.
- `--hcal-mine` and `--hcal-theirs` belong to the calendar surface, not to the sheet it used to
  live in. They are declared on `.plan-body` as well.

### Status

Accepted. Amends the Phase 11 entry of 2026-09-09 on the Tending Calendar action only; everything
else in that entry stands.

## 2026-09-10 — Phase 13: a person is not a view of the plan table

### Context

`PLANS` is the store Tending owns — reach out, awaiting a reply, elapsed, reflected, released.
It is not, and has not been since the substrate pass, the record of what two people have
shared. That is the Occurrence. Seven paths in Hearth write an Occurrence and exactly one of
them writes a `PLANS` row:

| Writer | Writes a plan row |
|---|---|
| `js/domain/plan-bridge.js` — a plan made by tap | yes, it *is* the plan |
| the command layer — `propose_occurrence`, `commit_occurrence` | no |
| `record_interaction`, and the agent's life-context mutation | no |
| a commitment whose completion was contact | no |
| an accepted external-context plan proposal | no |
| an approved email reply a provider confirmed sending | no |

The person page read `PLANS`. So a dinner accepted from an email was a real, dated, canonical
record sitting in the store with her id on it, and the page about her said nothing had ever
happened between them. `get_person_context.plans` had the same defect and a second one: it
matched `plan.personId` only, so a group plan naming somebody else made her a participant
rather than the plan's person, and she fell out of her own context.

### Decision

**One person-centric read over the canonical records, and no second copy of them.**
`js/domain/person-history.js` › `composePersonHistory({ personId, occurrences, plans })` is a
pure function: plain arrays in, entries out, nothing written. `life-model.md` §4 names the
failure it exists to avoid — "a new screen needing information in a different arrangement, and
getting its own copy of the data rather than a new view over the same records."

**The Occurrence is the spine; the plan is consulted.** A history built by iterating plans can
only ever see plans. Built over occurrences it sees everything, and the plan row becomes what
it actually is: the answer to *is this still in Tending*, asked of an entry rather than
defining it. This follows the ownership table already in `life-model.md`.

**Deduplication rests on identifiers, in both directions, and on nothing else.** A plan and its
occurrence are one entry, joined by `plan.occurrenceId` (in all three shapes app.js has
accepted) and by `occurrence.legacyPlanId` — both, because either half can be the one that
survived a partial write. Time proximity is never evidence: two dinners on one night stay two
dinners.

**Nothing is projected and no plan is manufactured.** There is no `occurrence → plan` write and
no bridge added in that direction, so there is no `plan → occurrence → plan` loop to make
idempotent. The one write in this area remains `plan-bridge.js`, unchanged.

**A plan whose occurrence is gone is still an entry.** `plan-bridge.js` › `releaseDeleted`
deliberately leaves a plan in profile history after its calendar event is deleted. Building
history from occurrences alone would delete an evening out of somebody's past because they
tidied their calendar.

**Contact that needed no plan stays with the read that owns it.** An Occurrence with an
`occurredAt` and no `startDate` — "I ran into Ryan after church", an answered email — is
excluded from shared history and remains under Interactions. Drawing it in both would have one
phone call appear twice on one page under two headings.

**Identity is exact.** Membership is string comparison against the ids records carry. No name
matching, no fuzzy resolution, no new identity layer — the existing conservative sender/person
resolution already refuses to attach a stranger's message to somebody the user loves, and an
occurrence Hearth cannot place stays whole in the store and appears on nobody's page.

**Copy stays with the surface.** Entries carry facts — tense, lifecycle, whether Tending holds
it. The word printed is the surface's. A plan says where it stands in Tending's own words; an
occurrence no plan owns may read "Coming up", "Happened" or "Let rest", and may never claim
"In Tending", because nothing in Tending is holding it.

### Consequences

- `get_person_context.plans` is Occurrences and `PLANS` composed, soonest first. A row with a
  null `id` is a standing plan nothing in Tending owns; its canonical id is `occurrenceId`.
  `tests/retrieval-graph.mjs` no longer assumes the plan-backed row is first.
- `absoluteDate(plan)` is gone; `entryDate(entry)` formats an entry's own time.
- Adding an eighth writer of Occurrences now needs no change here. That is the point.

### Deferred, and named so it reads as a decision rather than an oversight

A plan the user closed appears under **Interactions** *and* under **Shared history** — once as
contact that happened, once as a plan that happened. Measured against the same seeded state,
the pre-Phase-13 render produced the identical pair, so this is older than this change and was
not introduced by it. Both framings are honest and the two sections are the product's, not the
domain's; resolving it means either narrowing Interactions to contact that needed no plan
(which makes "when did we last connect" incomplete) or dropping completed plans from shared
history (which makes the ledger incomplete). That is a presentation decision of the same
family as the repeated-memory question deferred from Phase 12, and it is left with it.

### Status

Accepted. Extends the "plan / occurrence / calendar relationship" entry of the substrate pass;
nothing in it is superseded.

## 2026-09-10 — Phase 14: a thing reported as done stops asking to be done

### Context

Phase 14 was a dogfooding pass: eight realistic situations driven through the running app,
entered where a real sentence enters — the typed tool boundary the model calls — and followed
across every surface rather than examined screen by screen.

Most of the loop held. Person resolution stayed conservative, an email-derived evening kept its
person and its single canonical record across a reload, a memory stayed a memory, and no vague
sentence became a calendar event. Three failures were found, and all three were the same shape:
**a surface deciding a fact the domain had already decided, and deciding it differently.** In
each case the record was right and the sentence about it was wrong.

### Decision

**Reporting the doing of a thing settles it.** `record_interaction`'s `completes_commitment_id`
already stamped the occurrence with the commitment's causal identity — this call *was* the
keeping of that promise — and left the commitment open. Saying "I called Mom" now closes the
promise to call Mom, in the mutation coordinator that validates the link, and the receipt names
what it closed. Nothing new is written: the occurrence already carries `commitment:<id>`, which
is what `findCompletionOccurrence` looks for, so one call stays one record from either
direction. A commitment already settled is silence, not a failure.

**When something was written down is not when it is owed.** Both attention projections fell
back from `dueAt` to `made` and handed the result to the band. So "I should catch up with Jake
sometime" read as due the day it was said and **overdue** every morning after, at the highest
band bonus there is, while the commitment store correctly reported it as not overdue at all.
The fallback is kept for ripeness and ordering, which nobody sees; the band and the printed
label now read the real `dueAt`, and an undated intention is `BAND.OPEN` for as long as it
lives. Hearth may name the load. It may never tell someone they are late for something they
never put a time on.

**Standing means still ahead, not merely unclosed.** Nothing marks an ordinary plan as done
when its evening passes, so an occurrence keeps `lifecycleStatus: 'draft'` and a null
`occurredAt` indefinitely. Person context filtered on exactly that pair and so returned every
plan Hearth had ever held as still standing — sorted soonest-first, which put last week's
dinner at the top of "what has he got coming up". `composePersonHistory` already decides the
tense and its own comment names this case; both the retrieval and the person page read that
tense now instead of re-deriving it.

**An evening whose date passed and which nobody closed reads "Went by".** This is the fourth
status word, and it exists because the other three would all lie. It is not "Coming up",
because it is not. It is not "Happened", because Hearth was never told that it did — it states
what it recorded and does not interpret what it did not see. "Went by" is the whole of what it
knows.

### Rationale

The tempting repair in each case was local: close the commitment in the tool handler, special-
case the label in the row, filter the past out of the person page. All three would have added a
second opinion about a fact that already had an owner, which is the failure this architecture
exists to prevent. Every fix here deletes a derivation rather than adding one.

Rejected: closing the commitment from the bridge's tool handler instead of the coordinator —
the coordinator is where the claim is validated against the people the contact was with, and
splitting those two apart is how an unverifiable link would start closing promises. Rejected:
dropping the `made` fallback outright — a follow-up recorded before due dates existed still has
to sort somewhere. Rejected: writing an `occurredAt` when a plan's date passes, so "standing"
could keep its old test — that would have Hearth recording that an evening happened on no
evidence but the clock.

### Consequences

- The mutation receipt has a top-level `closed` array. It is deliberately not a member of
  `written`: the turn summary counts everything under `written` as a newly created record, and
  nothing was created.
- `intentionsPort` gained `complete`, which emits the same `followup:completed` event every
  other completion emits, so Tending, the Gathering and the notification queue do not care
  which path closed a commitment. `record_interaction` refreshes that same set of views.
- An undated commitment scores `BAND_PRIORITY[OPEN]` (0) rather than `OVERDUE` (60), so it no
  longer outranks something genuinely owed today.
- `tests/browser-core-loop.mjs` drives the whole loop in a real browser and takes the same
  suite lock as the other two browser files.

### Superseded by this entry

The Phase 13 entry above lists the status words an occurrence no plan owns may read as "Coming
up", "Happened" or "Let rest". That list was missing the case where the date has passed and
nobody answered for it; **"Went by" is added to it.** Nothing else in that entry changes.

### Still deferred, and now measured rather than assumed

**A completed plan under both Interactions and Shared history.** Phase 13 deferred this. It was
reproduced in Phase 14 and the finding is narrower than recorded: it needs an Occurrence
carrying *both* a `startDate` and an `occurredAt`, and no product path exercised in dogfooding
produces one. Completing a plan through `HearthPlanLifecycle.happened` leaves `occurredAt`
null; `record_interaction` and commitment completion write no `startDate`; external acceptance
writes no `occurredAt`. The pair renders twice only for a record constructed directly against
the store. Left deferred, with the precise condition written down so it is recognisable if a
future path starts creating it.

**One memory shown twice on a screen.** Deferred from Phase 12, re-examined against a realistic
several-memory state rather than a single-memory one. Tales shows the newest memory as "the
last thing you kept" and again as the "Latest:" preview on that person's shelf; the person page
shows it as "Latest page" and again as the first row of the book. Both are the ordinary
featured-plus-list pattern, both framings are honestly scoped differently (across everyone
versus about this person), and the counts beside them are explicit and correct — "2 saved
moments" — so no user can be misled into thinking two things were kept. It creates no ambiguity
and no false meaning, which is the bar for repairing duplication, so it is not repaired.

### Status

Accepted. Amends the status-word list in the Phase 13 entry; nothing else is superseded.

## 2026-09-11 — Phase 15: a plan that went by is asked about, and the answer is kept

### Context

Phase 14 gave an evening whose date had passed its honest word, "Went by", and named what was
still missing: nothing ever asked. Tending's plan card asks "How'd it go?" about a plan Tending
holds. An occurrence nothing in Tending owns — an evening agreed in conversation, a dinner
accepted from an email — had no way to be closed at all, so it read "Went by" for as long as
Hearth held it. It could never become contact, and a dinner that fell through could not be told
apart from one nobody mentioned. The loop stopped one step short:

```
plan → time passes → [outcome understood] → history updated
```

### Decision

**Time passing is not evidence.** A scheduled occurrence whose end has passed and that nobody
has answered for is *outcome unknown*. That state is derived on every read and never written:
the clock can make a plan eligible to be asked about, and it can never settle one.

**The states, and the fields that already hold them:**

| State | Held as | Set by |
|---|---|---|
| Scheduled | not yet ended — `occurrenceEnd()` is after now | nothing; it is the clock |
| Outcome unknown | ended, `occurredAt === null`, neither completed nor cancelled | nothing; derived |
| Happened | `occurredAt !== null`, `lifecycleStatus: 'completed'` | an answer, or any existing completion path |
| Did not happen | `lifecycleStatus: 'cancelled'`, `outcome: 'did_not_happen'` | an answer |
| Let go *(preserved)* | `lifecycleStatus: 'cancelled'`, `outcome: null` | cancelling, before or after |

**One new field, and why the existing ones were not enough.** "It didn't happen" and "let it go"
both close a plan as cancelled — `planLifecycle` has always read a plan's `did_not_happen` that
way, so that Tending's honest answer never becomes evidence two people met — and they are two
different things to have been told: a decision made before, a report made after. `plan.outcome`
has always kept them apart on the plan row ("Didn't happen" and "Canceled" are different history
words), and an occurrence no plan owns had nowhere to keep it. So the Occurrence gains one
nullable field, `outcome`, in the same word the plan row uses. Normalization lets it hold exactly
one value, and only beside a cancelled plan that did not occur; anywhere else it would contradict
its own record, so it is dropped. "Happened" is deliberately *not* stored in it — `occurredAt`
already is that answer, and a second copy of it could only ever disagree. It is written by the
closure answer and carried by the plan bridge from a plan closed as "didn't happen"; nothing else
writes it, and nothing time-driven ever does.

**The Occurrence is the canonical record of what became of a plan.** For a plan Tending holds,
the card asks and the plan row keeps its own answer; the bridge carries that answer to the
occurrence — now at once, rather than at the next launch, because the card's verified write raises
no `state:plans`. `settleOutcome` refuses a plan-owned occurrence (`owned_by_plan`): the bridge
follows the plan, and would overwrite an answer recorded beside it. `legacyPlanId` is how the store
knows a plan owns an occurrence, so the bridge now records it on the occurrence whenever it finds a
plan pointing at one that does not name the plan back — data from an older build — once.

**"It happened" is the interaction; nothing else is written.** Settling uses `markOccurred`, so
the occurrence becomes contact in the only sense Hearth has one — `interactions()` returns it and
"when did I last see Carly" is answered from it — at the hour it was held, not the hour it was
confirmed. No separate interaction record is created, so there is none to deduplicate. The
surface that recorded the answer moves the outreach clock, as `answerCommitment` does for a kept
call, and only on the answer that recorded the contact. No memory is assumed. A plan card's "How'd
it go?" keeps the rules it already had — its occurrence takes the plan's `happenedAt`, as the
substrate pass decided and `tests/life-intelligence-harness.mjs` pins, and it does not move the
clock — so the two paths differ on both, and that is an open question below rather than a change
made here.

**"It didn't happen" writes no contact.** It cancels the occurrence with its reason, leaves any
calendar event exactly where it is, and keeps the plan in the person's shared history, reading
"Didn't happen".

**The same answer twice is one answer.** `settleOutcome` returns `changed: false` and writes
nothing — not even `updatedAt` — so a double tap, a retry, or a second device answering the same
question leaves one settled record. The row's buttons also stand down at the first press.

**A different answer is refused, not applied.** There is no correction mechanism for an outcome,
so a plan settled as happened is not quietly rewritten by the other button, or the reverse.
`already_settled` carries what Hearth already holds and writes nothing. Correction, when it comes,
must be something the user can see — not a second tap that happens to land elsewhere.

**Where it is asked.** One more attention source, `occurrence_outcome`, over
`occurrences.awaitingOutcome()`:

- base priority 50 — under everything asking for something now, above what Hearth merely noticed;
- never banded by its date, so it is never "overdue" and can never climb;
- not notifiable, and never in the morning brief;
- asked for the fortnight a plan card already stays after its evening (`PLAN_FADE_DAYS`, passed
  in by `js/app.js`), and no more than two at once;
- only about plans with somebody on them, since the answer changes nobody else's history.

The existing `occurrence` source now stops at a plan's end, so a lunch that finished at two is
never "Happening today" at three, and one plan is never both.

**One evening, one question, answered by its id.** Two dinners with the same person are two
questions and each row carries its own date. Nothing is settled because its title, person or day
resembles another's.

**Conversation cannot settle an occurrence yet.** `record_interaction` links only to
commitments, and no tool settles an occurrence. "Dinner with Carly was awesome" is kept as its own
contact and the planned dinner stays unanswered — Hearth does not guess that this contact was that
evening. This is a model-layer capability, deferred below, not an oversight.

**A planned evening is drawn once on the person page.** Shared history draws every plan with its
status; the Interactions section now lists only contact that needed no plan, by the same
`isRecordedInteraction` definition shared history uses to leave those out. `interactions()` — what
"when did we last connect" is answered from — is unchanged.

### Rationale

Every alternative was a second opinion about a fact that already had an owner, or a guess:

- **Writing `occurredAt` when a date passes** — rejected in Phase 14 for the same reason: Hearth
  would record a meeting on no evidence but the clock.
- **A new `did_not_happen` lifecycle status** — every reader of `lifecycleStatus` (`scheduled()`,
  `linkable()`, attention, the sync coordinator, the commands, person history, people-query,
  noticing) would have had to learn it, when `cancelled` already means "not happening".
- **No new field** — the person page would print "Let rest" beside a dinner the user said fell
  through, a word that claims a decision they never made.
- **Recording an interaction on "happened"** — a second record of one evening, which is the
  duplication `sourceId` exists to prevent.
- **Letting the closure question answer plan-owned occurrences** — two writers of one fact.
- **Settling from `record_interaction` by person and time** — deduplication by clock, which
  2026-08-19 ruled out.
- **A "Not now" on the row** — not built. The fortnight and the two-at-a-time cap already bound
  it, and the plan card offers no dismissal once its evening has passed either.

### Consequences

- `hearth_occurrences_v1` records gain `outcome`. No new store and no new key; backup and restore
  carry it because it is embedded in a store the inventory already declares. Records from before
  it read as unanswered. The first reconciliation after upgrade writes it onto plan-backed
  occurrences whose plan was already closed as "didn't happen" — derived from the plan's own
  answer, once.
- `mark_occurrence_happened` now validates through `settleOutcome` (it had no callers);
  `mark_occurrence_did_not_happen` is new. Neither is in `EXTERNAL`.
- `get_occurrence` returns `occurredAt` and `outcome`, so a model reading one plan cannot mistake
  "it didn't happen" for "you let it go". No tool writes either.
- The person page reads a record in the domain's order — contact first — so an evening that
  happened and was later cancelled by another path still reads "Happened", as `interactions()`
  counts it.
- Attention has six sources. `tests/attention.mjs` enumerates them.
- Plan draws only standing occurrences, so a settled Hearth-only evening leaves Plan's past day,
  as a plan-backed one already did once closed.
- `tests/occurrence-outcome.mjs` holds the domain stories; `tests/browser-core-loop.mjs` drives
  the whole arc in Chrome, including the email path, the plan card, and a reload.

### Superseded by this entry

- **Phase 13 / Phase 14 deferred: "A completed plan under both Interactions and Shared
  history."** Resolved. Phase 15 makes the condition — an occurrence carrying both a `startDate`
  and an `occurredAt` — an ordinary product path, which is exactly the case both entries said to
  watch for. It is resolved on the page, where it appeared, rather than by narrowing retrieval.
- **The status words a plan-free occurrence may read** (Phase 13, extended in Phase 14): "Coming
  up", "Went by", "Happened", "Let rest", and now **"Didn't happen"**.

### Open decisions for the owner

Raised by the architecture review of this phase and deliberately not decided inside it, because
each one is the edge of a decision already made rather than a gap in this one.

- **An answered plan and its calendar event.** 2026-08-05 decided that an event deleted in Apple
  Calendar deletes the plan in Hearth, and that an external move is a move. Neither rule knew
  about answered plans. For a plan with no Tending card that was committed to the calendar,
  deleting its past event now removes the occurrence and, with it, the answer — a "happened"
  evening leaves `interactions()`. Moving the event after "it didn't happen" gives the record
  next week's date while it still reads "Didn't happen". Recommended: an answered plan is
  history, so its event's later deletion or move unlinks it rather than rewriting it. Not done
  here because it amends an established decision.
- **When a plan-card evening happened, and whether it moves the clock.** The card records the
  moment of the tap (`happenedAt`) and its factual memory is dated at the plan's start, so the
  card's own two records disagree, and the Tending question dates the same kind of evening at its
  start. Recommended: the plan's exact start where there is one, and `happenedAt` for an undated
  plan — which rewrites the recorded time of every plan already closed this way, once, at the next
  reconciliation, and changes two assertions the substrate pass wrote on purpose.
- **Correcting an answer.** Refused today, as the phase required. The two answers sit side by
  side in Tending's existing button size, 34px tall as rendered — under the 44pt iOS guideline — so a
  mis-tap is plausible and cannot be undone from the product.

### Still deferred

- **Settling from conversation.** Needs an explicit, verified occurrence link on the typed tool
  boundary and past unanswered occurrences in the model's retrieval, then evals of the model's
  choice. Ambiguity must stay a question: with two candidate evenings, no link.
- **"We moved it" as an answer.** Moving an evening that went by already works where plans are
  moved, and makes it ahead again rather than "didn't happen"; the question itself offers only
  two answers.
- **A reflection offer after "It happened"** on a plan-free evening, as the plan card makes.

### Status

Accepted. Resolves the item deferred in the Phase 13 and Phase 14 entries; extends the Phase 13
status-word list; supersedes nothing else. Superseded in part by 2026-09-11 ("Phase 16"), which
decides the three open decisions above: an answered plan's event is unlinked rather than
followed, `occurredAt` is the plan's start on every path, and an answer can be corrected from
the person's shared history. A different answer through the question is still refused.

## 2026-09-11 — Phase 16: what happened belongs to Hearth, and a calendar cannot take it back

### Context

Phase 15 made "scheduled" and "happened" two different facts and left them tied together at
one place: the calendar link. Both of the edges its architecture review raised were reproduced
against `90adccb` before anything changed:

- **Happened, then deleted.** A dinner committed to the calendar and answered "It happened" was
  removed by the sync coordinator when its event was deleted in Apple Calendar
  (`sync-coordinator.js` › `pullOccurrence` → `occurrences.remove`). The occurrence was gone,
  `lastInteraction` went from the dinner to nothing, and her page lost the row. A plan card's
  evening went the same way one step later: the bridge released its plan as `calendar_deleted`.
- **Didn't happen, then moved.** A lunch answered "It didn't happen" whose event was dragged to
  next week was given next week's date (`pullOccurrence` → `occurrences.update`), stayed linked
  and in sync, and read on her page as a future evening that "Didn't happen".

Two further things were open. The plan card dated "It happened" at the moment of the tap
(`happenedAt`) while the Tending question dated the same kind of evening at its start. And an
answer could not be changed at all, beside two answers 34px tall.

### Decision

**Two owners, one record.** The Occurrence stays the one canonical record; what changed is who
may write which half of it.

| The calendar owns | Hearth owns |
|---|---|
| when the plan is meant to be — `startDate`, `endDate`, `allDay`, time zone | whether it happened — `occurredAt`, `lifecycleStatus` completed, `outcome: 'did_not_happen'` |
| where, as a schedule fact — `location` | the answer's consequences — interactions, shared history, the outreach clock |
| which event it is — the link record | the answer's correction |

Until the user answers, the calendar's half is the whole story and every 2026-08-05 rule applies
unchanged: a move there is a move here, and a confirmed deletion there lets the plan go here.

**An answered plan is history.** *Answered* means Hearth was told it happened or that it didn't
(`occurrence.js` › `isAnswered`). A plan let go is not answered in this sense — letting go is a
decision about an evening still ahead, and the calendar may still take it with it. From the moment
of an answer:

- **External deletion or move lets go of the link, never the record.** When the sync coordinator
  finds an answered plan's event confirmed gone, moved (near or far), or otherwise changed, it
  unlinks it and leaves the occurrence byte-for-byte as it was. This is checked before conflict
  classification: there is no Hearth version of an evening already over to reconcile. The event,
  wherever it now is, is simply the user's own. Nothing is deleted in either place, and nothing
  is announced, because nothing in Hearth changed.
- **Nothing in Hearth moves it either.** `occurrences.update()` refuses a change to the start,
  end or all-day of an answered occurrence (`reason: 'answered'`), so a drag on Plan, the agent's
  `propose_occurrence_change` or `update_calendar_event`, and the plan bridge all meet the same
  refusal. `commit_occurrence` is refused, because its lifecycle has no room for "didn't happen".
  Title, place and people stay editable. Each refusal says what to do instead: a new evening is a
  new plan.
- **It cannot be let go.** `cancel_occurrence` and the calendar sheet's delete never cancel an
  answered occurrence. Where it still has an event, the event may be unlinked or deleted —
  confirmed as before, in words that say what the user told Hearth stays — and the answer is
  untouched. With no event to act on there is nothing to do, and that is a refusal.
- **Hearth never infers a second attempt.** An event dragged from last Wednesday to next Wednesday
  does not become a new plan. If the user means to do it again, that is a plan they make.

**`occurredAt` is when the evening was held.** For a plan with a time, it is the plan's start —
whether answered on Tending's question, on a plan card, or by a correction, and however long after
the evening the answer came. For an all-day plan it is the start of its day, read with `allDay` as
a date; the person page prints a date and no hour. A plan that never had a time is the one
exception: a plan card closed as "It happened" keeps `happenedAt`, the moment it was answered,
because it is the only honest time there is; a plan-free occurrence with no time is never answered
at all, so no time is invented for it. `plan.happenedAt` and `plan.didNotHappenAt` remain what
they always were on the plan row — when it was said — and no new timestamp was added.

**An answer can be corrected, on purpose.** `correctOutcome` is the one write that moves an
occurrence between the two answers, and `correct_occurrence_outcome` the one command in front of
it:

- It names one occurrence by id and moves only between *happened* and *didn't happen*. It refuses
  anything unanswered or let go (`not_answered` — answering is the question's job), a plan with no
  time, and a plan Tending holds (`owned_by_plan`: its answer is on the plan row, and the bridge
  would carry the old one straight back).
- The same answer again returns `changed: false` and writes nothing. There is no road back to
  "unknown", and no trail of earlier answers: the record holds one answer, the latest.
- *Didn't happen → happened* writes exactly what "It happened" writes. *Happened → didn't happen*
  takes `occurredAt` and the channel away and cancels it with `outcome: 'did_not_happen'`.
- It is local. Nothing asks, nothing reaches the calendar, and the agent has no tool for it —
  spoken assent is not approval. The first answer's other button is still refused
  (`already_settled`): a correction is reached only from a control that says it changes the answer.
- It is reached from the person's Shared history, the surface that owns historical truth: a quiet
  **Change** under the status, which opens "Happened after all?" / "Didn't happen after all?" with
  the other answer and **Never mind**. Two presses, so no single tap anywhere changes what Hearth
  holds.

**Consequences follow the record, by cause.** The occurrence *is* the interaction, so
`interactions()`, `lastInteraction`, `get_person_context`, `get_recent_interactions`, people-query
and shared history all follow a correction with nothing else written and nothing to find. The one
consequence stored elsewhere is the outreach clock:

- "It happened" moves `person.lastTended` to the evening's `occurredAt` — never to the tap, and
  never backwards — and records the move beside the clock in `person.lastTendedByOutcome`: which
  occurrence, what it set, and what was there before (at most eight, newest last).
- Correcting away from "happened" puts the clock back only if this evening is what holds it now. If
  anything else has set the clock since, that move is real and stays; if a later evening holds it,
  it stays; and when that one is corrected too, the clock drops past every evening beneath it that
  no longer happened, to the last value something real set. No person, date or title is matched.

**Plan is a schedule surface.** It draws what is standing, so an answered evening whose event is
gone is not on Plan's past day, and one whose event moved shows only the moved event, as the
user's own. History is the person's page.

### Rationale

- The calendar was never the authority on whether two people met; it was the authority on when
  they meant to. Letting its later edits reach an answer made tidying a calendar into rewriting
  somebody's past — the one change a user would never think to check for.
- Unlinking rather than following keeps both halves true. The event remains exactly what the user
  made it; the evening remains exactly what they said. Following the move would have required
  Hearth to decide what the user meant by it.
- A refusal in the store, rather than in each caller, is deterministic protection every future
  path inherits.
- A correction that rewrites one record is exact. The interaction has no second record, so there
  is nothing to guess about; the outreach clock needed one small causal record because `tend()` is
  called from many places that never said why.

### Alternatives considered

- **Unlink every event at the moment of the answer.** Simpler, and wrong for an evening whose
  event nobody touches: it would stop being drawn as Hearth's on Plan for no reason the user can
  see, and "It didn't happen" would no longer leave the calendar "exactly where it is".
- **Keep following a moved event.** Turns a dinner that happened into a plan that is coming up.
- **Treat a moved event as a new plan.** A guess about intent, and a second record of one evening.
- **Keep the deletion rule and tombstone the answer.** A second history store for one fact.
- **Let `settleOutcome` accept a different answer.** Makes the other button on Tending a silent
  flip — the exact accident a correction exists to repair.
- **Undo on Tending's receipt.** Returns an answer to "unknown", which is a third transition nobody
  asked for; and a correction days later needs a home that is not a toast.
- **Leave the outreach clock at the tap.** A dinner confirmed a week late would read as contact
  today, and nothing would say which move a correction should take back.
- **Let a correction reach a plan card's answer.** That answer carries a factual memory in Tales;
  changing it well is its own question (below).

### Consequences

- The 2026-08-05 rules now apply only until a plan is answered, and the calendar permission copy
  says so: deleting the event lets go of the plan, unless the user has already told Hearth how it
  went.
- A link deliberately let go is not adopted back. `plan.calendarWrite` outlives an unlink, so the
  bridge now adopts a legacy calendar write only for a plan that has never had a link record —
  without which a detached event would be re-linked at the next launch and the year-wide deletion
  sweep would run again every time.
- An answer recorded before this change moved the clock with `tend()` and carries no record of
  what it moved, so correcting one leaves the outreach clock where it is. It fails closed.
- `hearth_occurrences_v1` gains no field. `occurredAt` on plan-backed occurrences closed through a
  plan card is rewritten once, at the next reconciliation, from the answer's time to the plan's
  start. Records from before this change are otherwise read unchanged.
- `fireside_people` records may carry `lastTendedByOutcome`; it rides the person record, so backup
  and restore carry it with the clock it explains. Absent, it reads as "no move to take back".
- `pullAll` reports `detached` beside `deleted` and `changed`; the observer's refresh redraws on it
  and says nothing.
- New refusal reason `answered` in the store, the sync coordinator, the command layer and the
  calendar sheet, each with one sentence.
- `tests/outcome-integrity.mjs` holds the domain stories; `tests/browser-core-loop.mjs` drives the
  whole arc in Chrome against a stand-in calendar plugin. Two assertions in
  `tests/life-intelligence-harness.mjs` and one in `tests/occurrence-outcome.mjs` changed, each
  because it pinned the tap as the time something happened.

### Superseded by this entry

- **2026-08-05, "An event deleted in Apple Calendar deletes the plan in Hearth"** and the external
  move rule behind it — in part: neither applies to a plan the user has answered for.
- **Phase 15, "A different answer is refused, not applied. There is no correction mechanism"** —
  in part: a different answer through the question is still refused; a correction now exists.
- **Phase 15, the plan card's `happenedAt` as `occurredAt`**, and all three of its open decisions
  for the owner, which this entry decides.

### Still deferred

- **Correcting a plan card's answer.** Its "It happened" wrote a factual memory to Tales; changing
  the answer means deciding what becomes of that memory, which a correction may never leave the
  user with less of (2026-08-25).
- **Correcting to "unknown"**, and any history of earlier answers.
- **Settling or correcting from conversation**, unchanged from Phase 15.

### Status

Accepted. Supersedes in part the 2026-08-05 entry and the Phase 15 entry, as listed above. Refined
by 2026-09-14 ("Phase 17"), which adds what counts as evidence that an event was deleted.

## 2026-09-14 — Phase 17: what a calendar says is evidence, not history

### Context

Phase 16 made an answer outlast its calendar event. This phase was asked to make the life model
hold whenever an external source changes. Three failures were still reproducible against `0237f18`
— in the running app, through the app's own calendar observer, over the real stores — before
anything changed:

- **An outage read as a deletion.** A calendar that leaves the device — an account signed out, a
  subscription switched off, a calendar still coming back after a restore — takes its events out
  of every EventKit read without any read failing. The year-wide sweep came back clean, so every
  unanswered plan in that calendar was removed, every answered one was unlinked, and the user was
  told "2 plans were deleted in Apple Calendar, so Hearth let them go too." When the calendar came
  back its events were intact, and the plans were gone for good.
- **A plan Tending holds did not follow the calendar.** The sync coordinator removed or moved the
  occurrence, but the plan row reconciled only at boot and on `state:plans`. A picnic deleted in
  Apple Calendar stayed on Tending with its reminder queued, and `get_person_context` still returned
  it as a confirmed upcoming plan, beside a toast saying Hearth had let it go. A supper moved there
  kept its old time on its card and in its reminder.
- **Reconciliation wrote twice after a deletion.** `releaseDeleted` clears the plan's pointer, so the
  next reconciliation found nothing to refuse and built the released plan a fresh, cancelled
  occurrence — against "a plan whose occurrence has been removed is never rebuilt".

### Decision

**One order of precedence, held by the fields that already exist.**

| | What Hearth holds | What an external source may do to it |
|---|---|---|
| 1 | **Established history** — an answered plan (`occurredAt`, `outcome: 'did_not_happen'`), recorded contact | Nothing. A moved or deleted event is unlinked and the record stays exactly as it was (Phase 16) |
| 2 | **What the user did in Hearth** — a plan or link let go, a plan released after its event was deleted, an edit made while the calendar also changed, a corrected answer | Nothing silently. A let-go link is not adopted back, a released plan is not rebuilt, and an edit on both sides is a conflict rather than an overwrite |
| 3 | **What the source currently shows** — an event's time, place and existence | Moves a plan nobody has answered for, and lets one go — on confirmed evidence only |

**Absence is evidence only where the source is present.** A deletion is confirmed by a clean
year-wide sweep and — where Hearth knows which calendar held the event — by that calendar still
being on the device (`event-repository.js` › `verifyExists`, new reason `calendarUnavailable`). A
calendar that is away, a calendar list that cannot be read, and any failed read are not evidence:
the occurrence, its answer and its link are left as they are, the link records why (`failed`,
`lastError`), and nothing is said, because nothing in Hearth changed. When the calendar returns, the
same link finds the same event and is in step again, and nothing is created twice. Every successful
read records the calendar the event was seen in, so a link from an older build learns it and an
event moved to another calendar is followed there. A link that has never learned its calendar has
only the sweep to go on, as before.

**A plan Tending holds follows what the calendar did, at once.** The app's one plan reconciliation
also runs when the sync coordinator announces that the calendar moved an occurrence
(`calendar:occurrence-updated` with `source: 'external'`) or confirmed its deletion
(`calendar:external-deleted`). A deleted plan leaves Tending, its reminder, and every read that
looks ahead in the same moment as the toast that says so; a moved one shows its new time on its
card and in its reminder. Every path that pulls is covered: the observer, a return to the app, and a
conflict resolved by keeping the calendar's version.

**A plan released because its event was deleted is never rebuilt — at the next pass or any after.**
The bridge recognises that release by what `releaseDeleted` itself writes (`state: 'released'` with
`outcome: 'calendar_deleted'`, or its `source: 'calendar_deleted'` log entry). A plan opened again is
no longer released, and is joined like any other.

**Unchanged:** every 2026-08-05 rule for a plan nobody has answered for, given confirmed evidence;
every Phase 16 rule for an answered one; and `lastInteraction`, interaction history, shared history
and people-query, which were already derived from occurrences on every read and are stored nowhere a
reconciliation could leave stale.

### Rationale

- A deletion is the one sync outcome that destroys something, so it is the one that has to be
  paranoid about its evidence. EventKit reports an unavailable account by omission, not by error.
  The one signal that separates "this event was deleted" from "this calendar is not here" is whether
  the calendar is listed, and the plugin already exposes it.
- Waiting out an outage fails safe. The worst case, a calendar deleted on purpose, leaves plans the
  user can let go by tap; the alternative loses plans nobody let go of, silently and for good.
- The plan row is what the user sees and what the reminder queue reads. A canonical record that
  changed while its projection did not is Hearth disagreeing with itself, and the toast made the
  disagreement visible.
- One reconciliation subscribed to the one announcement for each change, rather than each path
  remembering to project — the same reason it already runs on `state:plans`.

### Alternatives considered

- **Read a calendar missing from the list as its events deleted.** Indistinguishable from an account
  signed out, so it destroys plans on an outage.
- **Unlink during an outage.** Leaves nothing to find the event by when the calendar returns, so the
  plan and its event drift apart and a later commit writes a second event.
- **Record the calendar's account, and treat a calendar deleted within a present account as a
  deletion.** Closer, but a new link field and a guess about intent, with no failing case that needs
  it; the fail-safe direction already holds.
- **Announce the outage.** A toast on every return to the app while an account is away says nothing
  actionable, and every plan it would be about is intact.
- **Reconcile once per `calendar:pulled`.** Covers the observer but not a conflict resolved by
  keeping the calendar, which pulls one occurrence without that announcement.
- **Keep the plan's pointer on release.** Makes `plan.occurrenceId` point at nothing, which every
  reader of it would have to learn.

### Consequences

- New repository reason `calendarUnavailable`; `verifyExists` takes the link's calendar id. No new
  store, key or field: `externalCalendarIdentifier` already existed and is now kept current.
- `js/app.js` › `installPlanReconciliation` subscribes to the two coordinator announcements.
- `js/domain/plan-bridge.js` › `ensureOccurrence` refuses to rebuild a plan released with its event
  (`occurrence_deleted`), which `reconcile` already answers by doing nothing further. The calendar
  export sheet therefore cannot re-export such a plan.
- Plan draws a plan kept through an outage. `calendar-surface.js` › `hearthOwnedInRange` used to
  leave every linked occurrence to the calendar's read whenever that read succeeded; it now leaves
  only one whose event actually came back, so a successful read without the event cannot take the
  plan off Plan's day. One assertion in `tests/navigation-shell.mjs` changed to pin the stricter rule.
- `tests/outcome-integrity.mjs` gains eight stories over a stand-in calendar that now behaves like
  EventKit — events keep their calendar, and calendars can be listed, lost and regained;
  `tests/browser-core-loop.mjs` gains scenario 7. Against `0237f18`, 7 of the 8 stories and 8 of the
  11 browser checks fail.

### Superseded by this entry

- **2026-08-05, "only a clean year-wide sweep that finds nothing removes a plan"** — refined: where
  Hearth knows the event's calendar, that calendar must also still be on the device.

### Still deferred

- **A Hearth edit whose push failed is not remembered as unsynced.** A failed write replaces
  `locallyModified` with its failure status, and a pull adopts the calendar's schedule whenever the
  two differ without a conflict. So a plan moved in Hearth while its calendar is away goes back to
  the calendar's older time when the calendar returns. Reproduced, pre-existing, and about a plan
  still ahead rather than about history. Fixing it means deciding whether and how an
  already-confirmed external write is retried or surfaced, which the coordinator deliberately never
  does on its own.
- **A calendar deleted on purpose** reads as an outage; its plans stay in Hearth until they are let
  go by tap or their day passes.
- **Identifiers that change across a full re-sync.** EventKit can give a calendar or an event a new
  identifier when an account is removed and added back; Hearth then keeps the plan, and its link
  cannot find the event again. Not reproducible without a device.

### Status

Accepted. Refines the 2026-08-05 deletion evidence rule and extends Phase 16; supersedes nothing
else.

---

## 2026-09-14 — Phase 18: Tending opens on the day

### Context

Phase 17 closed the integrity work. The question this phase answered is a product one: when the
user opens Hearth in the morning, can they tell what matters within a few seconds, why, and what
to do about it?

Seeded with one ordinary morning — a promise to Sarah due today, dinner with Carly tonight, an
undated "I should catch up with James", Mom's birthday on Saturday — Tending at `d39b576` showed:

- **The least pressing thing first.** The follow-up card raised itself on arrival for the soonest
  ripe commitment, which on that morning was the undated intention, so "You wanted to catch up
  with James" was the largest thing on the screen, above a promise due in hours and a dinner that
  evening. Attention had ordered them correctly (145, 120, 105); the page drew plans first and
  everything else second, and threw the order away.
- **Everything twice.** The morning brief printed the promise and the dinner, then the list printed
  them again. The intention was on the follow-up card and, a few lines lower, as a row — the guard
  meant to stop that ran before the card existed.
- **No reason and no clear step.** "Monday, Sep 14, 7:00 PM" on the morning of Monday the 14th,
  "Up next" and "In Tending" as the only kickers, and "Open" as the only answer on every row.

### Decision

**Today, Coming up, or a quiet day.** `js/domain/tending-day.js` sorts what `attention.js` already
ranked into two sections. It holds no priority table and cannot promote or suppress anything; a
source test fails if it grows one. Its rules are about capacity, not importance:

- Today holds **at most three** things: anything dated today or overdue, a plan whose time has come,
  and a question waiting for an answer (an evening that went by, an email). A fourth leads Coming up.
- An **undated intention of the user's own** may take one of those places, never more than one.
- Nothing dated after today is for today, however highly it ranked. A plan on Friday is under
  Coming up, drawn quietly, asking for nothing.
- A day with nothing for today says **"Nothing needs you right now."** as two lines of type, not a
  box, with no button. "Coming up" appears only when something is.

**Every card explains itself.** A kicker in the words attention already uses ("Due today",
"Happening today", "You meant to"), the user's own sentence, the person as a tappable chip, and a
"Why this is here" disclosure built only from the record's dates and source ("You told Hearth on
Saturday. There's no date on it, so nothing is late."). Hearth says when it was told and where
from; it never says what the thing means.

**Every card leads somewhere, through a door that already existed.** A promise or intention: Reach
out (the show-up sheet, only when doing it *is* contact), Done (`answerCommitment`, which closes it
and keeps the record), Let it rest (attention's own dismissal, which holds until the commitment
materially changes; the commitment stays open and stays on the person's page). A plan: View plan,
which opens Plan on that day, scrolled to that evening, marked and focused (`mount({ focusOccurrenceId })`,
looked for as Hearth's own block or as its linked event). Nothing here contacts anyone or writes to
a calendar; Cancel plan still asks, and confirmation-required tools are still held for a person.

**Ask Hearth hands over the card, not a description of a life.** Offered only where the typed
conversation is actually available. The bridge holds a transient `focus` — the card's sentence and
reason, and the ids of its person, plan, occurrence or commitment — in the screen context (so a voice
session reads it too) and in the model's situation block. The model retrieves everything else
through `get_person_context` and the other reads, exactly as for any question. The focus is cleared
by navigating, never persisted, and widens no permission.

**Retired from Tending.** The on-screen morning brief (the Today section is the glance; the brief
still composes the morning notification) and the follow-up card raising itself on arrival (it now
appears when an answer is being given, or when a reminder names someone).

**Relationship attention stays on stated ground.** The brief for this phase offered "You haven't
talked with James in three weeks" as an example. It was not built: the 2026-08-24 decision and
`docs/COPY.md` hold that Hearth may surface what the user said or dated, and may not infer that a
relationship is due from silence, nor put elapsed time in front of the user as a measure of their
attention. Story A is met by a person the user said they meant to reach, with the user's own words.
Surfacing people from quiet alone is an owner decision that would amend 2026-08-24, not a layout
change.

### Consequences

- `#tendingBrief` and its styles are gone; `tests/attention-surface.mjs` asserts the brief no longer
  repeats the day and still composes the notification.
- `tests/browser-smoke.mjs` scenario 2 answers the promise from its Today card instead of from a row
  that opened the follow-up card.
- New: `tests/tending-day.mjs` (the layout), `tests/tending-ask-hearth.mjs` (the focus through the
  real kernel and runtime), scenario 8 of `tests/browser-core-loop.mjs` (the loop in Chrome), and
  `tests/support/daily-life.mjs` (the morning, reusable for evaluation by eye).

### Status

Accepted. Amends the Phase 12 entry's "the morning brief appears only when it is genuinely shorter"
(it no longer appears on Tending at all) and the 2026-09-09 arrival behaviour of the follow-up card.

---

## 2026-09-22 — Groups are said, not only edited

### Context

The owner is networking and needs to organize people by talking: "Add Jake to my Startup
Network", "Put Daniel in Technical Cofounder Prospects", "Who is in my Startup Network?",
"What groups is Daniel in?", "Remove Jake from Cofounder Prospects". The request required
persistent storage, conversational actions, retrieval, and a basic My Folks surface, and forbade
a second people database.

Hearth already had the record this needs. The 2026-08-03 decision made `hearth_groups_v1` one
versioned store with explicit membership — `{personId, addedAt, removedAt}` inside each group —
which is the Person ↔ Membership ↔ Group shape the request described, and it already travelled
through backup, reset, restore and the native mirror. What it could not do was be reached by
anything but the My Folks editor. Its rules lived inline in `js/app.js`, where no conversation
tool and no test could touch them, and three of those rules made the sentences above impossible:
a group needed two people, two groups could share a name, and nothing could add or remove one
person.

### Decision

**One store, moved to where it can be reached.** `js/domain/person-groups.js` holds the rules;
`js/app.js` keeps the live `GROUPS` array, the one write to storage, and builds the one store over
both (`window.HearthGroups`). Same key, same version, same records. The file is loaded ahead of
`js/app.js` — the only domain file that is — because the groups are read while `app.js` is still
being parsed. Without it the app still opens and carries the stored groups exactly as they were:
nothing can edit them, and a write that passes through — deleting a person closes their
memberships — puts back what was stored rather than an empty list.

**A group needs only a name.** Empty and one-person groups are groups. The two-person minimum was a
rule about when the editor offered a group, and "Add Ben to AI Founders" makes a group of one.

**A name is one group.** Matching ignores case, spacing, punctuation, a leading "my", "our" or
"the", and a trailing plural: "Startup Network", "startup network", "my Startup Network" and
"Startup Networks" reach the same group, and none of them can start a second one. The comparison
key is written on the record as `normalizedName` so the file says what it matched on; it is
recomputed on every load and never read back as authority. Groups that already share a name from
before this rule are left exactly as they are and are a question, never merged.

**A near name is a question before a new group exists.** Adding someone to a group that does not
exist starts it — "no unnecessary confirmation" for the obvious case — unless the name is close to
one the user already has (one is the other with words added, or a typo away): "Cofounder
Prospects" beside "Technical Cofounder Prospects". Then nothing is written, the model asks, and
`confirm_new_group` is the answer that it is new.

**Membership keeps its history; adding someone twice writes nothing.** Removing closes a membership
with `removedAt` and keeps the record. A person let go keeps their memberships and is not drawn or
counted while archived. The editor may only take out people it showed as members, so someone added
in conversation while it was open is not removed by a save that never saw them.

**Eight tools, at the tier their consequences justify.**

| Tool | Policy | Offered |
|---|---|---|
| `list_person_groups`, `get_group_members`, `get_person_groups` | `read` | everywhere |
| `create_person_group`, `add_person_to_group`, `remove_person_from_group`, `rename_person_group` | `local_reversible` | everywhere (ambient) |
| `delete_person_group` | `confirmation_required` | typed conversation, everywhere; held for the approval card; not offered to voice |

The ambient writes follow the life-context reasoning: they change nothing in front of the user,
write nothing off the device, and each can be reversed in conversation or in My Folks. Deleting is
a deletion, and anything that deletes is answered by a person in Hearth (AGENTS.md), so the kernel
holds it and the conversation's approval card is the only thing that can carry it out. What that
card approves is settled before it is held: the group is found when the call is made, the held call
carries its id rather than the model's words for it, and the card is Hearth's sentence — "Delete the
group Startup Network. The 3 people in it stay in your Hearth." A name that finds no single group is
answered at once and leaves nothing waiting. Voice is not offered the tool at all, because nothing
yet lets a spoken session answer a held action; calendar edits share that gap where they are
offered, and this does not widen it.

This is the first confirmation-required tool offered to the typed conversation before the EventKit
gate opens. `tests/conversational-opportunity.mjs` asserted that none was; it now names this one
exception. The gate exists because a confirmation for a write Hearth may not be able to make teaches
people to dismiss confirmations unread. A local group archive is always within Hearth's power, so
that reasoning does not reach it. Calendar writes stay withheld exactly as before.

**Person resolution is the resolver every write uses.** A unique name executes. Several matches write
nothing and return the candidates with what tells them apart (a company, the groups they are
already in). Removal narrows a shared name to whoever is actually in the group named — context doing
the work, like the person on screen. A name Hearth does not hold is answered with how to start
holding them: `add_hearth_person`, or `promote_identity_to_person` when the user's contacts know the
name. No group tool creates a person, so there is still exactly one road into the roster. Being put
in one of the user's groups is now named, in the instructions, as a reason to start holding someone.

**The unfinished request is Hearth's to hold.** "Which Alex?" is answered on a later turn, and the
runtime carries no tool results across turns. So the bridge holds the pending group change for the
conversation that asked it — the tool, the reference, the candidates with their ids, the groups — and
the runtime puts it in the model's situation block ("Waiting on the user's answer: …"). It gets one
turn: answered, it is settled and teaches that conversation who "Alex" is; not answered, the user has
moved on and it is let go, so a later "Alex Rivera called me" cannot quietly finish an old request.
Fifteen minutes and the end of the session are backstops. Never written, never canonical.

**Retrieval.** `get_person_context` carries a person's groups as names and ids, at most eight.
`list_people` takes a `group` filter that narrows the roster before the query runs, so every rule in
`people-query.js` — the silence rule above all — applies inside a group unchanged, and a group that
does not exist is said so rather than widened to everybody.

**Delete deletes, after asking once.** The group's record goes — its name and who was in it — and
nobody in it is touched. In My Folks, Delete group gives way to one question in place, "Delete
{name}?", with the same destructive choice and the same Never mind as deleting a profile. Nothing
holds a group's id (plans and Group Memories carry their own participants), so nothing is left
pointing at it. Groups the editor archived before today stay as they were: hidden, never rewritten
on load, and never reachable by name.

**My Folks.** The group shelf keeps its place under the people and gains a count and a three-name
preview (no count on an empty group — "No one in it yet" says it). A card opens the group on its
people — each a way through to their page, which takes focus with it — with Edit beside the name,
the way a person's cover carries its own; Edit is the existing editor, now members-first, needing
only a name, keeping the group's own heading while it is edited, and with "Delete group" in place of
"Archive group". A save that returns to the group says "Saved." inside the sheet, politely, because
a toast would sit under it unseen and unheard. A person's page lists their groups under what Hearth
knows about them. "Create group" is unchanged.

**One runtime defect fixed on the way.** Since `cf22ab3` the runtime sent the user's sentence only
on a turn's first model pass; `store: false` means the provider keeps nothing between requests, so
every later pass asked the model to finish a request it could no longer see. Invisible to scripted
tests, fatal to "I met Kevin tonight… add him to Technical Cofounder Prospects", whose third pass is
the one that groups him. The sentence now travels on every pass.

### Rationale

The request was a vertical slice through layers that already existed: an owned record, a resolver
that asks rather than guesses, a kernel with tiers, a runtime that grounds replies in receipts, and
a My Folks shelf. Building it as a new "networking" store would have been the second people database
the owner ruled out; building it as screen buttons would have failed the VISION test that a
capability must be reachable without the screen.

### Alternatives considered

- **A `category` property, or a many-to-many on the person record.** Rejected by the owner and by
  2026-08-03: a category is what one person is to the user, a group is several people who belong
  together, and membership history lives with the group.
- **Merging same-named legacy groups on load.** Rejected: joining two sets of people is the user's
  decision, and a merge nobody asked for cannot be seen or undone.
- **Relying on the transcript to finish an ambiguous request.** A competent model usually would. The
  request being recoverable because a model remembered it is not the same claim as Hearth holding it.
- **Deleting as archiving.** Built first, and reversed after review: the archived record had no reader
  and no way back, so it kept only a name — perhaps a sensitive one — in storage and in every backup,
  under a button that said Delete. A deletion the user confirmed is the honest version of what they
  asked for.
- **A model-level guarantee that a failure is never described as success.** The receipt is
  authoritative, the model is handed the failure, and the runtime flags a reply that reads as
  completion over a failed action. Replacing the model's words when that flag fires is a runtime-wide
  change and was left for its own decision.

### Consequences

- New: `js/domain/person-groups.js`, `tests/person-groups.mjs`, `tests/person-groups-conversation.mjs`,
  `tests/browser-groups.mjs` (dogfood A–F in Chrome, against a scripted model at the endpoint), and
  live-model scenarios P22a–d in `tests/live-intelligence-evals.mjs`, which skip without a key.
- `tests/browser-smoke.mjs` follows the new sheet: a card opens the group's people, Edit reaches the
  editor, a name alone enables Create, saving an edit returns to the group, and deleting asks once
  and removes the record.
- `tests/intelligence-runtime.mjs` pins the runtime fix: every pass carries the user's sentence,
  before that turn's tool results. It fails against `0df0d43`.
- `tests/support/hearth-world.mjs` reads people and groups back from storage, so a world built on an
  earlier world's storage is a relaunch; its `save()` had been writing an empty people list, which
  nothing noticed until something read people back.
- No live model has driven any of this. `tests/live-intelligence-evals.mjs` grades it the moment an
  endpoint or key exists.

### Status

Accepted — owner-directed, 2026-09-22. Amends 2026-08-03: a group needs only a name, a name is one
group, and deleting a group removes it after the user confirms. Supersedes nothing else.

## 2026-09-23 — Telling Hearth about someone you met

### Context

The owner wants to tell Hearth about somebody they just met — "I met Brian Lee tonight at the
tech meetup. He works at Adobe as an iOS engineer and seems interested in Hearth. Add him to
Startup Network and Technical Cofounder Prospects. I told him I'd send him the demo next week" —
and have Hearth understand it, find Brian in their phone, hold him once, and start his
relationship history, all on one person. The request drew the line explicitly: the model
understands; deterministic Hearth code searches Contacts, resolves identity, handles ambiguity,
persists, and reports what actually happened.

Almost every piece existed. The runtime and the OpenAI adapter; `resolve_person` reaching into
the Apple Contacts index when Hearth holds nobody by a name; promotion with its dedup ladder; a
Hearth-native `add_hearth_person`; groups; life context, interactions and commitments through one
mutation. What did not hold was the part between them:

- **Only group changes were held across a question.** "Which Kevin?" asked after a lookup kept
  nothing, and even a held group change vanished from the model's situation the moment the first
  write answered it — so "the BYU one" brought Kevin in and dropped the meeting, the facts and the
  promise. Found by the Chrome dogfood, not by reasoning.
- **Nothing stopped a model choosing for the user.** It could promote the first of two Kevin Wus,
  file a fact under "Alex Rivera" when the user said "Alex", or pass `confirm_possible_duplicate` in
  the same breath as the question it answers.
- **The user's own words could not tell two contacts apart.** "He works at Adobe" beside two
  Brian Lees, one at Adobe, still produced "which Brian Lee?".
- **`add_hearth_person` could give somebody in Contacts a second identity.**
- **A reply claiming a write that failed was flagged for developers and still shown.**
- Two defects on the way. The situation named the UTC date beside the local one — after 18:00
  MDT the model was told "Today is Wed Sep 23 2026 (2026-09-24)", at the hour people come home
  from a meetup and say "next week". And a contact index younger than twelve hours skipped the
  permission check, so turning Contacts off in iOS Settings was ignored for up to half a day.
- No credential exists in this repository. No language model has driven any of this.

### Decision

**The unfinished request is Hearth's to hold, whoever asked.** The group mechanism became the
general one: an ambiguous name among Hearth People, several contacts by one name, nobody in
Contacts, a possible duplicate, a name the user's contacts already hold — each is held for the
conversation with the candidates, their ids or identity keys, and the user's own sentence. The next
turn's situation carries it ("Waiting on the user's answer: which "Kevin Wu" in their contacts they
meant — Kevin Wu (BYU, identity_key …) or Kevin Wu (Qualtrics, …). … The user's words were: "…""),
and once the answer's first write settles it, the rest of that turn carries it as the request being
finished, so every part of it lands. One turn, fifteen minutes, three per conversation, gone with
the session; never canonical, never written. The request is recoverable because Hearth kept it.

**Choosing is the user's.** A question records the turn that asked it, and anything that would
pick one of its candidates in that same turn is refused and the question stands: promoting one of
several contacts (`needs_user_choice`), any write naming one of several Hearth People — by id in
any tool's `person_id` / `person_ids`, checked once in `sessionActions.execute`, or by a full name
the user did not say, checked in the resolver the mutation layer is given — and
`confirm_possible_duplicate` / `confirm_not_in_contacts` before Hearth has asked. The user speaking
is what changes the turn: the typed conversation counts sends, and voice counts each time the
session leaves "listening" — a transport that never reports listening leaves the question standing,
which fails closed. A full name the user did say is theirs to use. Questions asked in the current
turn are never evicted by the per-conversation cap, because the guard reads them. Sessions that
belong to neither transport — a test driving the kernel directly — are not turn-counted and not
guarded.

**A question counts only if the user could have seen it.** A turn that failed drops the questions
it asked, because the user saw an error instead. A reply Hearth composes in place of the model's
includes this turn's questions. What remains is stated rather than hidden: a question raised by a
lookup whose answer the model then gave without asking is still held for one turn, and the
instruction, not the code, decides that the next sentence was not an answer. "Answered" means a
later turn happened and a write reached one of the candidates; the line that carries the request
forward says so and asks the model to leave the earlier request alone if the user's latest message
was about something else — whether a sentence answers a question is language, and the model's.

**A clue counts only if the user said it.** `resolve_person` and `search_identities` take `clues`
— where someone works, an email, a phone number — and Hearth uses one only when it appears in the
user's own words in this conversation and leaves exactly one candidate. That is not the
rung-dropping the identity registry refuses: "one of them works at Adobe" is not evidence about who
was meant; "the user said he works at Adobe" is. An invented clue is ignored and the question asked.

**One person, one identity.** `add_hearth_person` refuses a name the user's contacts hold and names
the contact to bring in instead; only the user saying it is somebody else — on a later turn —
creates a Hearth-native person of that name. Somebody already in Hearth is always used as they are.

**The three cases, in the instruction.** One contact by that name is who they mean: bring them in
and carry on without asking (a first name alone is checked first). Several: ask, naming where each
works. Nobody in Contacts: say so and ask whether to add them anyway — the request is held and "yes"
finishes it. When Hearth cannot see Contacts at all and the user plainly wants them held, add them
without asking, because the question would carry no information. Asking in Case C is instruction,
not code: the request said Hearth *may* ask, and the next sentence is the user's to correct.

**The receipts decide what is said.** `js/agent/turn-receipt.js` turns action records into
Hearth's own sentences. The runtime shows them in place of a reply that claims a write that did not
land (a failure nothing later in the turn put right, something still waiting for approval, or a
first-person "I've added…" with no write at all), keeping the model's words on the turn for review;
and in place of silence when a turn ends after writing — the adapter's "nothing was changed" is not
said about a turn that changed something. The conversation sheet draws a quiet "Kept" list beneath
every reply, so what was saved is visible without asking. This resolves the question the 2026-09-22
entry left open.

**A contact becomes a person with their card.** Promotion reads that one contact in full — never
the address book — and the new person carries its photo (shrunk to an avatar), birthday, every
number and email, and where they work and as what: the fields the add form's contact picker already
brings. Never the card's note, postal address or links, and nothing about the relationship. Someone
already in Hearth is never written over from a card. The index itself still holds no photo and no
birthday.

**Smaller, each load-bearing.** The situation gives the local date and its UTC offset. The contact
provider re-asks permission on every launch and return to the app, and empties a fresh index the
moment access is gone. Life-context search folds a plural, so "engineers I've met" finds "iOS
engineer". A meeting's note shows under its title on the person's page. A turn may take six model
passes (find, bring in, keep and group, answer, and one read of slack). The intelligence endpoint may
be `http://127.0.0.1` or `http://localhost` for the development proxy, which never leaves the device;
any other plain-http address is still refused.

### Rationale

The request was a vertical slice, and each of its promises — never guess, never duplicate, never
claim — was already doctrine. What was missing was each one being a property of the code rather than
a sentence in a prompt. A prompt is a request; the guards are why a model that ignores it still
cannot file a fact under the wrong Alex, and the replacement is why a model that says "added" about
nothing is not believed on screen.

### Alternatives considered

- **One "capture a person" tool** that resolves, promotes and writes everything in a call. Fewer
  round trips, and a second road beside `remember_life_context`, `add_person_to_group` and
  promotion, which the request asked not to build. The guarantees live in the guards instead.
- **Promoting a uniquely matching contact inside a write.** Rejected: promotion stays the single,
  reasoned crossing between an identity and a relationship.
- **Narrowing by any word the user said that matches a candidate's company.** Rejected: "at
  Northwind's launch" is not a statement that Alex works there. The model says which words are the
  clue; the code checks they were said.
- **Enforcing the Case C question in code.** Rejected for the reason above.
- **Replacing the whole reply on any failure.** Rejected: a failure the model recovered from in the
  same turn — it tried to group somebody Hearth did not hold, brought them in, and grouped them — is
  not a false claim, and replacing it would punish the correct behaviour.

### Consequences

- New: `js/agent/turn-receipt.js`; `tests/contact-conversation.mjs` (22 cases, scripted model);
  `tests/browser-contacts.mjs` (dogfood A–G in Chrome against a stand-in for the Contacts plugin);
  `tests/tools/ios-contacts-validation.mjs` (the iOS simulator against the real Contacts framework);
  `tests/support/contact-dogfood.mjs` (the scripted model both share); live scenarios P23a–l in
  `tests/live-intelligence-evals.mjs`, which skip without a key, and P22c now answers Hearth's
  question in a second turn.
- `resolve_person` always reports what Contacts said when Hearth holds nobody — `unavailable`,
  `empty` and `unresolved` included — with a note saying what to do next.
- `tests/support/hearth-world.mjs` reads commitments back on relaunch, as `js/app.js` does.
- Reviewed by the Hearth Architect and Experience specialists; their findings are applied above —
  the id guard unified, this turn's questions never evicted, unshown questions dropped or asked in
  the composed reply, voice counted, the carry-forward conditional, the write-claim detector
  narrowed so a read-only "I remembered…" is never replaced; receipt copy that names what was kept,
  says a promise as the user made it ("You told Brian you'd send him the demo — Sep 30"), headed
  "Kept" only when everything was, and meets 4.5:1 in both themes.
- Known and left: three existing tests assume a daytime clock ("due in an hour", "tonight's plan")
  and fail in the evening — one after 19:00 local, two after about 22:00 — identically at 74723df; one smoke check about date-only stories
  is timezone-sensitive, identically at 74723df.
- No live model has run any of it. `tests/live-intelligence-evals.mjs` grades it the moment an
  endpoint or key exists.

### Open decisions for the owner

- **A contact's birthday on someone met once.** Promotion now brings the card's birthday across as a
  date, as the add form's picker always has. Somebody met tonight and brought in from Contacts may
  therefore surface near their birthday — which the old sparse promotion never produced. Keep, or
  bring the birthday across only for people the user adds themselves.
- **Voice guard source.** Voice turns are counted from the session leaving "listening". When a real
  transport exists, a user-turn event from it would be the better signal.

### Status

Accepted — owner-directed, 2026-09-23. Resolves the replacement question deferred on 2026-09-22.
Amends the 2026-08 contact-directory decision in one respect: promotion now reads the promoted
contact's card for identity fields. Supersedes nothing else.

## 2026-09-24 — Hearth answers aloud when it was spoken to

### Context

The owner asked for the conversation that already works — the runtime, the tools, the receipts, the
held questions — to be spoken to and to answer aloud: the user speaks, Hearth interprets and does
what it already does, and says its final reply. The brief was explicit that speech is presentation
only, that it uses the phone's own speech, and that nothing is added: no cloud voice, no new API, no
dependency, no second conversation system.

What existed: `HearthSpeechPlugin` recognized speech on the device (`requiresOnDeviceRecognition`),
but nothing spoke, its JavaScript facade had never been installed, and Writing to Hearth could only
be typed at. Installing the facade as `window.hearthSpeech` would have broken the first meeting,
which stops it under an owner name the facade does not know. And the 2026-08-10 entry had said
on-device recognition was "not a second conversational path".

### Decision

**Speech is a way into the one conversation and a way of hearing it, never a second one.** In the
app, the hearth beside the field in Writing to Hearth is held to speak — the dock's gesture, hold to
begin and tap to finish; a keyboard or VoiceOver toggles it. Heard words go into the field as they
arrive and are sent through `HearthIntelligence.send` exactly as typed words are. To the runtime a
spoken sentence is a send: the same tools, receipts and held questions, counted by sends for
"choosing is the user's", and its words are the user's own for clues. The recognizer's reading is
taken as what the user said, as a typed sentence is, and is on screen as it arrives.

**Only the user's tap finishes a sentence.** A recognizer that stops by itself — an error, the
two-minute limit, a call, the app going away — leaves what it heard in the field and sends nothing.

**On-device recognition only.** The conversation's hearth uses the app's own recognizer, through
`createNativeSpeechFacade` under its own owner, and nothing else: a browser's recognizer may send a
voice away to be transcribed. Where there is no plugin — a desktop browser — no hearth is drawn.
`window.hearthSpeech` is untouched, so the first meeting is unchanged.

**Said after it is shown, and only what is shown.** The sheet renders the turn first; then
`js/integrations/spoken-replies.js` is handed what the sheet shows for it — the reply; beneath a reply
the model wrote, any "Not saved" or "Waiting for your OK" line, which a listener cannot see; for a
turn that failed, what it kept and the notice, with any configuration detail left to the screen.
"Kept" lines are not read: the reply has said it, and an inventory is not a reply. When something
waits for approval, the spoken reply ends "When you’re ready, tap “Yes, do it” on the screen":
spoken assent is not approval, and a spoken "yes" is only a new turn. From a model's words, markup
and any sentence a machine wrote — JSON, a tool name, an error, an address — are left unsaid;
Hearth's own lines are never filtered, because they are the truth about the turn.

**Spoken turns are answered aloud; typed turns are not.** A turn is spoken if any of its words came
from the microphone. `preference` is the seam for "always speak replies"; nothing sets it.

**One voice, and only the latest.** Every turn takes a ticket as it is sent. A newer turn, a touch on
the hearth, closing the sheet, Start over, or the app going to the background ends the reply being
said, and a reply whose ticket has gone stale is never said.

**The phone's own voice, owned beside the microphone.** `HearthSpeechPlugin` gains `speak` and
`stopSpeaking` — an `AVSpeechSynthesizer` in the same object as the recognizer, so one object owns
the audio session. It uses the best installed voice for the phone's language at the default rate and
pitch, and the user's Spoken Content settings win. It never speaks while the microphone is open or
settling, or when the app is not in front; `startListening` silences it before anything else, and so
do an audio interruption and the app resigning active. Speaking uses `.playback` and `.spokenAudio`
with `.duckOthers` and `.interruptSpokenAudioAndMixWithOthers` — music is lowered, someone else's
podcast pauses — and the session is handed back with `.notifyOthersOnDeactivation` when the reply
ends, once more a moment later if iOS refuses while the audio drains. Because the category is
`.playback`, a reply is heard with the ring/silent switch on silent.

**Nothing is synthesized while VoiceOver runs.** VoiceOver already reads the conversation's log, and a
second voice would say everything twice. The hearth keeps one name, "Speak to Hearth", with
`aria-pressed` carrying its state; what it is doing ("Listening — tap to finish") is shown and not
announced, so nothing is said through the speaker just as the microphone opens. Only what someone has
to act on is announced.

**Asked before iOS asks.** The first reach for the hearth, when iOS has never asked, says what
listening means — from the hold until the tap, words made on this iPhone, the voice never leaving it,
the words going on as if typed — before `requestPermissions`. The microphone and speech-recognition
usage strings no longer promise a review before anything is saved, which a spoken turn does not have.

**One hearth at a time.** While Writing to Hearth shows its own hearth, the dock's steps aside, as it
does for the first meeting, so there is one flame on screen and one thing that may hold the
microphone.

### Amends

2026-08-10, one line: on-device speech recognition is no longer only "support for individual person
and detail fields". It is also an input to the one conversation, which is still not a second path.
The center hearth is otherwise unchanged — the realtime agent's control, which says so and opens
nothing in its place when no transport is configured — except that it now also steps aside while this
sheet shows its own hearth.

### Rationale

The runtime was built so that speech would be "the second transport into it, not a second copy of
it" (2026-08-17). This is the smallest honest step toward that: the spoken sentence becomes the same
text the runtime has been proven on, and what is said is the same text the sheet already grounds
against the receipts, so speech adds no way for anything to be claimed that the screen does not
show. The realtime agent remains the planned full-duplex voice, and nothing here stands in its way.

### Alternatives considered

- **Route the center hearth to this conversation when no realtime transport is configured.**
  Rejected: the established decision is that it opens nothing in its place, and one control meaning
  two things by configuration is a control nobody can learn.
- **Speak with WebKit's `speechSynthesis`.** Rejected: in the app it would inherit whatever category
  the recognizer left the session in — `.record` — and could not be kept off the microphone.
- **Install the native facade as `window.hearthSpeech`.** Rejected for now: it breaks the first
  meeting's stop.
- **Send when the recognizer finishes on its own.** Rejected: a half-heard sentence could reach the
  model and change things the user had not finished asking for.
- **Check the whole spoken text for machine words.** Rejected: a "Not saved" line can carry the
  user's own words, and dropping it would leave only what went well.

### Consequences

- New: `js/integrations/spoken-replies.js`; `createNativeSpeechOutput` in
  `js/integrations/native-speech.js`; `speak` and `stopSpeaking` in `HearthSpeechPlugin`; the hearth
  and its line in `#conversationSheet`; `tests/spoken-replies.mjs` (the real runtime and receipts,
  with a stand-in plugin), `tests/browser-voice.mjs` (the real page in Chrome, with a stand-in
  plugin), and `tests/tools/ios-voice-validation.mjs` (Apple's synthesizer in the iOS simulator).
- `tests/support/contact-dogfood.mjs` now reads "I met Brian at the tech meetup." as a meeting;
  every sentence it read before, it reads the same way.
- Found in the simulator (iOS 26.5): a reply stopped with `stopSpeaking(at: .immediate)` a second
  or two in was reported through `didFinish`, not `didCancel`, so which one iOS calls cannot say
  whether a reply was heard to the end. The plugin remembers the lines it cut off and reports those
  as `cancelled` either way. One run also saw two lines start and never report an end, with the
  simulator's audio running slow throughout; the plugin now leaves an idle synthesizer alone rather
  than stopping it just before a new line, and the next full run passed. Which of the two it was is
  not proven, and belongs on the device checklist.
- Not verified on a physical iPhone: microphone capture and on-device recognition (a simulator cannot
  be spoken to, and speech recognition cannot be granted to one from outside), the audio session
  across listen, speak and listen with a real microphone, Bluetooth and AirPods routes, the silent
  switch, VoiceOver end to end, and a phone call interrupting a reply.
- Seen and left alone: Hearth asks iOS about notifications at every launch
  (`syncNativeNotifications`), so a first-time prompt can arrive mid-conversation and — correctly —
  stops a reply; the first meeting's copy of the flame paints its arch with the dock's gradient,
  which vanishes while the dock is hidden for the meeting; `window.hearthSpeech` in the app is
  WebKit's recognizer where WebKit offers one, which may not be on the device; the dock's haptic is
  dispatched on `window` while its listener is on `document`.

### Open decisions for the owner

- **One hearth at a time.** Hiding the dock over this sheet narrows "over whatever screen the user is
  already on" for one sheet. Keep it, or show both flames. Before any realtime transport ships, "one
  microphone owner at a time" must also cover the Action Button, which does not yet know this sheet
  can listen.
- **Consent wording.** The switch still says "What you type goes to the service…". What leaves the
  device is still text, so the consent version stands; when the copy is next revised it should say
  "type or say".
- **The first-use explanation is tied to iOS never having asked.** Someone who allowed the
  microphone somewhere else in Hearth never sees it.
- **The silent switch.** A reply to a spoken turn is heard in silent mode. Keep, or follow the switch.

### Status

Accepted — owner-directed, 2026-09-24, from the owner's brief. Reviewed by the Hearth Architect and
Experience specialists; their findings are applied above, and the four open decisions wait for the
owner. Amends 2026-08-10 in one line. Supersedes nothing else.

## 2026-09-26 — A real interpreter and a natural voice, ready for the owner's first live test

### Context

The owner asked for the two remaining placeholders in the conversational core to be replaced — the
interpreter behind Writing to Hearth, and the phone's robotic synthesizer answering it — so that
Hearth can be installed on their iPhone, pointed at their own OpenAI credential, and tested live by
them. The brief's central testing rule was absolute: build the real integration but never use it —
no request to OpenAI from development, tests, the simulator or any check, not even one.

What the repository held, read before anything changed: the production conversation path already
used a real OpenAI Responses adapter (`openai-responses.js`), reached through an address that
holds the key. Scripted models existed only in tests. What stood between the owner and a live
test was different from what the brief assumed:

- **No proxy a phone could reach.** The only one, `tests/support/openai-proxy.mjs`, bound to the
  Mac's own loopback, and the app refuses plain http beyond loopback, correctly.
- **No natural voice.** Replies were read by `AVSpeechSynthesizer`.
- **Tests that could go live by accident.** `live-intelligence-evals.mjs` and `intelligence-evals.mjs`
  went live whenever `OPENAI_API_KEY` or `HEARTH_EVAL_ENDPOINT` happened to be set, so `npm test` in
  a shell exporting a key would have spent it.
- **An output budget a reasoning model could spend thinking.** `max_output_tokens` was 1200, which
  covers reasoning as well as the sentence.
- **Reasoning that could not be sent back.** The adapter replays reasoning items under `store: false`
  but never asked for their `encrypted_content` (`include: ["reasoning.encrypted_content"]`). Without
  it a replayed reasoning item is an id the provider never kept, which it refuses — so, by reading
  the provider's documentation, every tool-using turn would have failed on its second request. Found
  by reading during this phase; the scripted suites could not see it, because the scripts supply
  the encrypted content themselves.

### Decision

**The model interprets. Hearth acts. Hearth verifies. The voice speaks the verified result.** None of
the runtime, the kernel, the tools, the receipts or the grounding check changed; the interpreter is
the Responses adapter it already was, and the voice sits entirely downstream of a finished turn.

**The key lives on a proxy, and only there.** `proxy/hearth-proxy.mjs` is one dependency-free file
of standard web code that runs as a Cloudflare Worker, pasted into the dashboard with the key and an
access code as Worker secrets, or under Node (`proxy/serve.mjs`). `POST <address>` is forwarded to
`/v1/responses` unchanged; `POST <address>/speech` is rebuilt from five allowed fields and forwarded
to `/v1/audio/speech`; `GET` says whether it is ready and never what its secrets are. It refuses a
request without `store: false`, a model it does not allow, more output than its cap, and a page from
any origin but Hearth's; it scrubs anything key-shaped from an error. `tests/support/openai-proxy.mjs`
is now this same proxy on loopback, so there is one credential boundary rather than two that drift.

**An access code between the app and the proxy.** A deployed proxy is reachable by anyone who learns
its address, and without a code it would spend the key for them. The app sends the proxy's own code
in `X-Hearth-Access`; it is not the OpenAI key, it unlocks one proxy, and it can be changed there
without touching the key. A Worker without one refuses everything, and `serve.mjs` requires one even
on loopback, because a tunnel hands the whole internet's requests to a loopback port. It is compared
without regard to letter case (the iPhone capitalises the first letter of a typed code), and a wrong
one is refused as `access_code_refused`, so it is told apart from OpenAI refusing the key. The app
keeps it under `hearth_intelligence_access_v1` (a credential: never backed up, cleared by reset) and
lets go of it whenever the address changes, so an old code is never sent to a new address. Set up
in Settings → Writing to Hearth, straight after the address; once set, the same row stays, as
"Hearth's address · Change". An address pasted after a scheme already in the field
("https://https://…") is taken as the address.

**What a leaked code can buy is what Hearth buys.** Beyond `store: false` and the model allowlist the
proxy forwards only Hearth's own function tools — OpenAI's hosted tools are charged on top — and no
priority tier, background work, provider-kept conversation or stream, at most 400,000 characters. It
has no rate limit: the budget on the OpenAI project is the real ceiling. The Worker answers the iOS
app's origin only; any sandboxed frame on any website says "null", so only the Mac proxy answers that.

**The natural voice.** `openai-speech.js` asks the proxy's `/speech` route for `gpt-4o-mini-tts` in
MP3, with one fixed delivery instruction ("Speak naturally and warmly, like a thoughtful person
responding in a normal conversation…"), in the voice the user chose when they met Hearth — Warm is
`cedar`, Clear is `marin`, now also recorded as `speechVoiceId` in `hearth-voice.js` because the
speech and realtime endpoints publish separate voice lists. `natural-voice.js` is a synthesizer in
the boundary `spoken-replies.js` already had, so the controller above it is unchanged. The audio is
played natively by `HearthSpeechPlugin.playAudio` through `AVAudioPlayer` — the same object, audio
session, refusals, stops and `speechOutput` events as Apple's synthesizer — rather than in the web
view, which would have inherited whatever category the recognizer left the session in.

**Apple's synthesizer is the fallback only**: when the natural voice is not set up, or fails — the
network, a refusal, audio the player cannot decode — it says the same words, once. A voice is never
retried, and one that has not arrived within ten seconds is not replaced at all: a different voice
starting out of nowhere, long after the reply appeared, would be worse than none. Nothing is sent to be voiced when the device would refuse to say it anyway (VoiceOver, the
microphone open, the app in the background); a failure notice for a service that was just
unreachable is said at once in the phone's own voice rather than after waiting on that service again.

**Only the newest line makes a sound.** Every line carries its own cancellation: a newer turn, a touch
on the hearth, closing the sheet or leaving the app abandons a voice still on its way, and audio that
arrives after its moment is never played. Lines in quick succession leave no backlog: an overtaken
line is never even requested. Headphones disconnecting now stop a reply, in either voice, rather than
letting iOS move it to the speaker.

**What the user agrees to widened, so they are asked again.** Consent is now
`conversation-text-context-v2`: "What you type or say goes to the service your Hearth was set up
with… When you speak to Hearth, its reply goes there too, so it can be read back to you in a natural
voice." Spoken words already travelled as words; Hearth's own replies had not left the device before.

**And what it says about keeping is now true.** v1 said "Nothing is kept there." Hearth sends
`store: false`, so OpenAI keeps no stored conversation — but OpenAI's default is still to hold API
requests, for thinking and speech alike, for up to 30 days to check for misuse. v2 says so: "Hearth
asks the service not to store your conversations, though it may hold what it receives for up to 30
days to check for misuse." Both reviewers asked for this before anyone agreed to v2, because
changing it afterwards means a v3 and asking again. The Settings line drops the claim.

**No live request during development, enforced.** `tests/support/offline-guard.mjs` is preloaded by
`npm test` and imported by every support module that can reach a network; it refuses any destination
but loopback before a connection is attempted and fails a test file that tried at all, even when the
code under test caught the error. Live evaluations need `HEARTH_LIVE_EVALS=1` as well as a key or
endpoint. The first live request is reserved for the owner's device test.

**Reasoning is asked back encrypted.** Every request now sends
`include: ["reasoning.encrypted_content"]`, so the reasoning the adapter replays between tool calls
is something the provider can use rather than an id it never kept.

**Smaller things found on the way.** `max_output_tokens` is 8000, and a response that ran out of room
is `model_incomplete` rather than "malformed". The sheet names a rejected request and an incomplete
one in their own words rather than calling both "couldn't reach". A turn that saved nothing gives the
user's words back to the field and says so — "Your words are still in the box, so you can send them
again." — and a spoken one is still answered aloud when sent again. A development panel, "How Hearth
is set up", shows the interpreter, model, host, whether a code is set, how the last turn ended (its
HTTP status and which refusal it was), and which voice said the last reply or why none did — never
the code. `HearthAgentInspector.setup()` returns the same. Stopping one reply for the next no longer
hands the audio session back in between, which let music swell for an instant.

### Amends

2026-09-24, two lines: the phone's own voice is no longer the voice replies are said in, only the
fallback; and "the consent version stands" no longer holds, because a natural voice sends Hearth's
replies off the device.

### Rationale

Everything the brief asked the model to do, it already did through the existing tools, receipts and
held questions; replacing any of that would have been rebuilding a proven path to change a provider
that was already the real one. The work that mattered was the credential boundary a phone can reach,
the voice, and making the no-live-request rule something the suite enforces rather than a promise.

### Alternatives considered

- **Play the audio in the web view.** Rejected: WKWebView media would inherit the recognizer's
  session category and could not be kept off the microphone — the same reason `speechSynthesis` was
  rejected on 2026-09-24.
- **Let the plugin fetch the audio itself.** Rejected: the request, the access code and cancellation
  would then live in Swift, where they cannot be tested offline beside the rest.
- **A proxy without an access code, relying on the origin check.** Rejected: origins are a browser
  courtesy; anything else can claim one, and a public address would spend the key.
- **Plain http to the Mac over Wi-Fi.** Rejected: it sends what the user said across a network in the
  clear, which the app already refuses.
- **Retry the natural voice, or retry it in a safe voice.** Rejected: a retried voice arrives after the
  moment, and substituting a voice the user did not choose is not the voice they chose.
- **Keep consent at v1 with new wording.** Rejected: a wider promise is a new promise.

### Consequences

- New: `proxy/hearth-proxy.mjs`, `proxy/serve.mjs`, `js/integrations/openai-speech.js`,
  `js/integrations/natural-voice.js`, `HearthSpeechPlugin.playAudio` and `outputAvailability`,
  `docs/INSTALL-ON-IPHONE.md`, `tests/support/offline-guard.mjs`, `tests/support/openai-fixtures.mjs`,
  `tests/support/voice-bench.mjs` (the sheet bench, moved out of `tests/spoken-replies.mjs` so two
  suites share it), `tests/offline-guard.mjs`, `tests/hearth-proxy.mjs`,
  `tests/production-interpreter.mjs`, `tests/natural-voice.mjs`,
  `tests/tools/ios-natural-voice-validation.mjs`.
- Storage: `hearth_intelligence_access_v1`, `hearth_speech_model_v1`, `hearth_speech_voice_v1`, all
  credentials. `.dev.vars` is ignored alongside `.env`.
- Verified without OpenAI: every path from a sentence to the audio played back — in Node, in Chrome
  (this phase's runs started Chrome with every hostname but loopback unresolvable; the suites
  themselves address only `hearth.test`), and in the iOS simulator with the real player and Apple's
  voice behind a fake interpreter and a fake speech provider. The offline guard covers `fetch`,
  WebSockets, `dns.lookup` and every TCP connection; it cannot see a child process or raw UDP.
- Not verified, and only a device can: whether a real model makes good calls; that the provider
  accepts the request as built — the reasoning `include` above among it; whether the real voice
  sounds natural; whether `gpt-4o-mini-tts` accepts `cedar` and `marin` on the owner's account (a
  refusal falls back to Apple's voice and the panel says `voice: invalid_value`); the Worker running
  on Cloudflare itself (it was run under Node's web APIs only); the simulator reaching the Mac proxy
  over plain `http://127.0.0.1` (App Transport Security may want `NSAllowsLocalNetworking`, which is
  not set); microphone and recognition on a device; AirPods, the silent switch, and a call arriving
  mid-reply.

### Open decisions for the owner

- **Retention wording.** v2 now says what OpenAI's default does (above). With zero data retention
  arranged for the project, the stronger sentence could return — as a v3, asked again.
- **How Hearth should authenticate beyond one phone.** A single shared access code, kept in the web
  view's storage, is right for one owner testing one phone: it is not in exports, and Reset clears
  it, but it is in device backups and readable by any script in the page, and Cloudflare's request
  logs may show it. The production direction is a credential per install — App Attest or Sign in
  with Apple exchanged for short-lived tokens with per-user limits, kept in the Keychain and attached
  by native code — decided before anyone else installs Hearth.
- **Where the proxy runs.** Cloudflare is the path the install guide describes; any host that runs
  standard web code, or Node, can run the same file.
- **The voice itself.** Warm (`cedar`) or Clear (`marin`) comes from the first meeting; whether either
  sounds right is the owner's to judge, and `hearth_speech_voice_v1` can try another without a code
  change.
- **Reasoning effort.** Left at the provider's default. It trades judgment against the seconds a
  spoken reply waits; measure it on the device before moving it.
- **The silent switch** (carried from 2026-09-24): a reply to a spoken turn is heard in silent mode, in
  either voice.

### Status

Accepted — owner-directed, 2026-09-26, from the owner's brief. Reviewed by the Hearth Architect
(nothing blocking; five important findings) and Experience (one blocking finding — an address
pasted after a pre-filled "https://" was saved broken, with no way back but a reset — and six
important) specialists; their findings are applied above. The reasoning `include` was found in
reconciling them. Amends 2026-09-24 in two lines. Supersedes nothing else. No request to OpenAI was
made in building or validating it.

## 2026-09-27 — One edge on every page, and Settings drawn as the You screen was

### Context

The owner reported grid and layout problems on every page of the app, worst in Settings and Tales.
Measured on an iPhone 17 (402×874pt, Dynamic Island inset), in Chrome and in the iOS simulator's
WKWebView, the causes were specific:

- **Settings.** Its rows were styled for the You screen, as `#screen-profile …` rules. When Settings
  became a presentation on 2026-09-09 the element carrying that id went away and every one of those
  rules stopped matching. The rows kept a card's fill from a generic rule and lost the card's padding
  and corners, so titles and switches sat flush against the edges of a filled box, and each
  description wrapped at a fixed 210px.
- **Tales.** The hero card sat inside a wrapper already inset 20px and was given an 18px margin of
  its own on top, at a fixed 360px width, so it ran off the right side of the screen. The search
  field, tabs and section labels sat at 20px while the button and books sat at 18px, and a hairline
  crossed the full width of the phone above the library.
- **Everywhere else.** Phase 12 (2026-09-10) declared one `--gutter` and recorded that older rules were
  not swept. My Folks still used 18, 20 and 24px; Settings 20 and 24px; Plan, which mounts the
  calendar surface drawn for a sheet with its own 14px padding, put its "+" and the current-time
  marker against the edge of the glass and its month off-centre; the person page inset each section
  a second time (40px from either edge); the Gathering card's Phase 12 section gap lost to an older
  `!important` margin; and the `.phone` frame drew a hairline down each side of the screen.

### Decision

- **Every destination's content starts and ends on `--gutter` (18px).** The sweep lives in one block
  at the end of `css/styles.css`, "One edge, finished", for the reason Phase 12's did: the file is
  cascade-ordered and most of what it corrects is `!important` further up.
- **Settings is drawn by the You screen's rules again.** `#screen-profile` is renamed
  `#hearthSettingsLayer` throughout the stylesheet, which restores the approved card rows exactly;
  `js/app.js` already addressed the rows by that id. The rows then take the gutter like the rest.
- **Sheets keep their shared 22px inset**; the person page no longer adds its own on top.
- **Plan's day bar has two equal sides**, so the month stays over the middle of the week whether or
  not "Today" is showing, as the bar's own comment always intended; a side that needs more room
  takes it and the month gives way, so nothing overlaps at large text sizes.
- **Bar controls meet the gutter with their glyph or words**, not their tap target: the settings
  gear, "Done", and Plan's "+". Their 44pt and 36pt targets reach outward past the edge instead.
- **"Reset Hearth" keeps the ember it was written in**, as the one row that cannot be taken back;
  on the light theme that is `#a8542a`, the ember Hearth already uses for text on paper.
- **Settings reads at 4.5:1 or better in both themes.** The You screen dimmed every row carrying a
  value, for rows that once said "Soon"; every such row is live now, so the dimming is gone. On
  paper, secondary words take the ink the surface already used for its notes (`rgba(48,38,31,.70)`),
  section labels take `#694615` (Hearth's brass for small labels on paper), and the calendar's status
  line takes `#a8542a`. Rendered contrast went from as low as 2.6:1 to at least 4.9:1.
- **Inside a card, text starts where every row's does** (18px). The note and the profile card sat
  2px further in.

### Rationale

This finishes a decision already made rather than making a new one: one edge was the Phase 12
decision, and the card rows were the approved Settings design that a markup move silently dropped.
Nothing was added to any page; every change moves something onto the edge it was meant to share, or
restores a treatment that had been lost.

### Consequences

- Page insets are set in the final block of `css/styles.css`. A new surface reads `--gutter` rather
  than choosing its own number.
- Settings styling addresses `#hearthSettingsLayer`; `#screen-profile` no longer appears in the CSS.
- No markup, JavaScript, copy or behaviour changed.

### Verification

- Tested in Chrome at 402×874 with the iPhone's safe areas emulated, dark and light: every
  destination's blocks measure 18→384px, and Plan's month centres on the screen. Also at 375×667,
  440×956, 320px wide, and at 130%, 160% and 200% text, with nothing overflowing the screen.
- Tested in the iOS 26.5 simulator (iPhone 17) in the app's own WKWebView, dark and light, using a
  build made from a scratch copy of `ios/` with a stepping script that exists only in that build.
- Node suite 1619 tests / 1579 pass / 0 fail / 40 skipped. Browser, each suite alone against a Chrome
  that could resolve only loopback: navigation 42/42, smoke 186/186, core loop 111/111, groups
  41/41, contacts 36/36, voice 26/26 (voice needs a fresh browser profile if contacts ran first).
- Not verified: the owner's iPhone on iOS 27, and a real finger tap. In the simulator the Settings
  heading shows its keyboard focus ring because the harness opens Settings from script with no tap
  at all. WebKit records a tap on a button even though the button does not take focus (WebKit bug
  236782, fixed in Safari 15.5), so after a real tap on the gear the ring should not show.

### In Settings, only rows are cards (the owner's decision, the same day)

Reviving the You screen's rules also drew the section notes ("Hearth works with the parts of your
life…") and the "Next Hearth Gathering" line as the same filled cards as the rows you can press, so
the weekly Gathering read as three cards for one setting. Asked whether that should stay, the owner
chose plain text. The notes now sit on the gutter under their section label, and the next Gathering
is a quiet line under the day and time it follows from, in the style `.he-setting-next .prow-sub`
first gave it (the row rules had made it a row's bold title). Rendered contrast: notes 5.2:1 on
paper and 9.5:1 at night; the next-Gathering line 4.7:1 and 7.7:1.

### Status

Accepted — owner-directed, 2026-09-27 ("fix the grid and layout on every page; Settings and Tales
worst"), with plain-text explanations in Settings chosen by the owner after review. Reviewed by the
Hearth Experience specialist: nothing blocking; one important finding (the dimming and light-mode
contrast above) applied, with its measurement extended to every text style in Settings; the 2px
inner offset applied; the card question answered above. Two polish notes were checked and left: at
200% text Plan's "+" glyph grows past the gutter by about 4pt, and the focus rings of the gear and
"Done" still fit on the screen (the gear's with 2.5pt to spare; "Done"'s ends exactly at the edge).
Finishes the Phase 12 gutter decision of 2026-09-10 and supersedes nothing.

## 2026-09-28 — People first: the center hearth opens Hearth, a person brought up joins My Folks, and Hearth speaks in its own voice or not at all

### Context

On the owner's iPhone, tapping the center hearth said "Hearth's realtime voice isn't available right
now. Nothing was sent.", and there was no obvious place to simply talk to Hearth. The owner narrowed
the MVP to one job done exceptionally well: the user talks naturally about a person; Hearth works out
who they are, makes sure they are in My Folks, keeps what was said, and says what it actually kept —
aloud, in a natural OpenAI voice. They asked for realtime voice to leave the path, for Apple's
synthesizer never to speak a Hearth reply, and for a person the user brings up to join My Folks
without a second confirmation, while who that person is stays the user's to settle.

What the audit found, read before anything changed:

- **The center hearth was wired only to the realtime session** (`HearthAgent.toggle`). No build
  configures a realtime transport — no provider, no key, and `window.HearthRealtimeTransport` is never
  set — so every tap reached `announceUnavailable()`. The same path served "Tell Hearth" from Siri and
  Shortcuts (`instant-capture.js`), and the "Add anything else?" sheet after a plan happened showed
  "Realtime voice is not available. Nothing was sent." every time.
- **The conversation that works was hidden.** Typed and spoken turns, the Responses interpreter
  through the proxy, the receipts, the held questions and the natural voice all existed, reachable
  only through Settings → Writing to Hearth → Open, or Tending's "Ask Hearth".
- **The bridge would not install without the realtime module**, so the conversation depended on code
  it never used.
- **Apple's synthesizer spoke as Hearth in three places**: `HearthSpeechPlugin.speak` behind the
  natural voice when it was not set up or failed; the same for a failure notice after the service had
  just been unreachable; and WebKit's `speechSynthesis` — Apple's synthesizer underneath — for the voice
  sample and every line of the first meeting.
- **The doctrine asked before adding.** "Nobody in their contacts: … ask whether to add them to My
  Folks anyway", `resolve_person` held a "whether to add" question for it, and a first name matching
  one contact was "checked first".
- **"What did I last talk to Daniel about?" had nothing to answer from.** An interaction keeps what was
  talked about as its note (`occurrence.intention`), and neither `get_recent_interactions` nor
  `get_person_context` returned it.
- **A first-name-only person and the same person from Contacts became two.** "Josh", kept before Josh
  was in the address book, and the "Josh Park" brought up from Contacts later were made two people with
  no question, and nothing in conversation could link a contact to someone already in My Folks.
- **Reopened after some history, the conversation opened at the top**, with its field and hearth below
  the fold.

### Decision

**The center hearth opens Hearth.** A tap opens the conversation over whatever screen the user is on;
a hold opens it listening — hold to begin, then tap the conversation's own hearth to finish. Closing
it returns the user exactly where they were: the conversation is the top layer whenever it is open, so
dismissing closes only it, and a sheet it was opened over stays, scrim and all. "Tell Hearth" opens the
same conversation over the current screen and does not open the microphone by itself. The sheet is
titled with the name the user gave their Hearth. When Hearth still needs an address or the user's OK,
the sheet says so and offers that one step in place ("Set up", "Switch on"). Opening scrolls the sheet
just far enough for the field and Send to show. The hearth is `aria-haspopup="dialog"`, named "Talk to
Hearth", with no pressed state, because it opens something rather than toggling it.

**Realtime voice is out of the path.** `index.html` no longer loads `realtime-agent.js`; the bridge
installs without it and stands in a session that can never start, and no transport can be given to
it. The realtime consent sheet, the hidden "Talking with Hearth" row, the listening line and the
"isn't available" copy are gone; the plan follow-up offers writing the details. `realtime-agent.js`
and the tests that exercise it are kept, dormant, and loaded only by those tests.

**Hearth's voice is its natural voice or nothing.** `HearthSpeechPlugin` has no synthesizer: `speak`
and every `AVSpeech*` use are removed, so no page can ask for Apple's voice. `natural-voice.js` plays
the natural voice or says nothing and reports why; `hearth-voice.js` no longer touches
`speechSynthesis`, so the first meeting's lines and the voice sample are shown and not read — nothing
in this build gives the first meeting the natural voice (see the open decisions) — and the voice step
asks the user to choose by feel ("Pick whichever feels more like you — I'll remember it, and use it
whenever I speak."). When the voice fails, the reply stays on screen, whatever was kept stays kept, the
conversation carries on, and one quiet line under the field says Hearth's voice didn't come through.
A service that has just failed to answer is not asked to voice its own absence.

**A person the user brings up belongs in My Folks.** Met, saw or talked to them, told Hearth something
about them, put them in a group, promised them something, or asked about them: bringing them up is the
choice, and Hearth never asks whether to add them. Who they are comes first and is never guessed:

- somebody already in My Folks is used as they are;
- one contact by that name — even when only a first name was said — is brought in, linked to that
  contact by its identifier, and the reply names them in full so a wrong Daniel is caught at once;
- several people or several contacts by the name is a question, and nothing is written about any of
  them until it is answered (unchanged);
- nobody in Contacts, or no Contacts to look in, is a My Folks-only person made from what was said;
- a surname alone, or a match on where someone works, is still checked first.

Contacts stay a directory: nothing is imported from them, and granting access makes nobody. Someone
named only as part of something else — the dentist in a sentence about a checkup — was not brought up.

**Duplicates.** The possible-duplicate check gains one rung, used by the conversation's two roads into
My Folks only: somebody held by a first name alone, with no contact of their own, may be the contact
now named in full. That is a question. On "the same person", `promote_identity_to_person` with
`same_person_id` links the contact to them — only as the answer to Hearth's own question from an
earlier turn, never onto someone who already has a different contact, and never moving a contact that
belongs to someone else. On "someone new", `confirm_possible_duplicate`, as before. The add form's own
duplicate question is unchanged.

**History answers "what did we talk about".** Both history reads return each interaction's note.
Interactions are records of their own: a second meeting is added beside the first, never over it.

**Receipts stay true when the model recovers.** A write about somebody not yet in My Folks is refused
with the way in — find them, bring them in, keep it again. A "Not saved" line about it is left out
only when a later write in the same turn kept that same kind of thing (a note, a meeting, an
intention, a memory) for that person; bringing someone in keeps nothing that was said about them, so
it never hides the line on its own. A group change for somebody not yet in My Folks is no longer
"Want me to add them?": it is left out once the same groups were given to that person later in the
turn, and otherwise said as not saved — with "they aren't in My Folks yet" only while that is true. A
contact linked to the person already there is said as linked, in full.

**Nothing is kept about someone while Hearth asks whether they are the person just named.** Asked
"is Josh Park the Josh already in My Folks?", a write about that Josh in the same turn — by name or
by id, a fact, a meeting or a group — is refused with the same question, which the receipt asks once.
The answer comes in a later turn, as for "which Alex?".

**Smaller.** The recognizer tries the phone's own locale, then each language the user prefers, for one
that recognizes on the device, rather than refusing when `Locale.current` pairs a language with a
region iOS has no recognizer for. The center hearth's haptic is dispatched where its listener is (seen
and left on 2026-09-24). The App Intent reads "Open Hearth, ready for you to speak or type." The
Contacts permission string, and the Contacts copy in the app, say people join Hearth when the user adds them or talks to Hearth about them — asking about someone included, as the rule above says.

### Amends

- 2026-07-28 and 2026-08-10: the center hearth is no longer the realtime agent's control that "opens
  nothing in its place"; it opens the conversation. It is still never a destination.
- 2026-09-23, "The three cases": nobody in Contacts is added without asking; one contact by first name
  alone is brought in without checking, and named in full.
- 2026-09-24 and 2026-09-26: the phone's own voice is no longer the fallback, or any voice of Hearth's.
- The realtime agent as Hearth's voice (2026-08-03, 2026-08-16) no longer describes the app.

### Rationale

The conversation already did the job the owner described. What stood between them was a door wired to
a voice no build ever had, and a doctrine asking a question the owner does not want asked. The owner's
architecture was already the code's — the model decides what a sentence means, including whether a
person was brought up; deterministic code settles identity, refuses guesses, writes, and reports what
landed — so the changes are to the door, the doctrine, and the few places that were not yet true to it.
Removing the synthesizer from the plugin, rather than only not calling it, makes "never the phone's
voice" a property of the build instead of a promise in a comment.

### Alternatives considered

- **Keep loading `realtime-agent.js` and only unhook the controls.** Rejected: the conversation should
  not depend on a module it never uses, and "out of the path" is only checkable when it is not loaded.
- **Delete the realtime module and its tests.** Rejected for now: the owner asked that useful code not
  be deleted without need. It is dormant and loaded only on purpose.
- **Keep Apple's voice for the first meeting and the sample, labelled as a stand-in.** Rejected: the
  rule is that Apple's voice never speaks as Hearth.
- **One "ensure this person" tool that resolves and adds in a single call.** Rejected, as on
  2026-09-23: another road beside promotion and adding; the guards live in the tools that exist.
- **Ask before adding when Contacts cannot be seen.** Rejected: the owner's rule; if the contact is
  seen later, the link path settles the question instead of a duplicate.

### Open decisions for the owner

- **The voice sample.** The voice step plays no sample, even once Hearth is connected: nothing gives
  the first meeting a voice (`HearthVoice.configure` has no caller). Samples could be made through the
  proxy (a request each), or recorded once and shipped with the app.
- **"Tell Hearth" and listening.** It opens the conversation quietly. It could open it listening, as a
  hold on the hearth does.
- **Asking about someone only in Contacts adds them.** That follows the rule as given. If it proves too
  eager for questions, a question could resolve without adding.
- **A first name alone.** If Hearth links the wrong Daniel in practice, the rule can ask for a surname
  or a clue before linking. Undoing a wrong link takes several steps today; there is no single
  "that's the wrong Daniel".
- **The contact identifier.** A contact Hearth matches reaches the model service as its name, its
  workplace and its `identity_key`, which carries the Contacts record's identifier (meaningless off
  this phone). The consent covers "whatever Hearth looks up"; the Contacts copy names only name and
  workplace. Say so there too, or send a key made for the conversation instead.
- **The language speech is heard in.** Recognition uses the phone's own language first, then the
  others the user prefers. English spoken to a phone set to another language may be heard wrongly.
- **"Writing to Hearth".** The Settings row that switches the conversation on also covers speaking to
  it. It could be called "Talking to Hearth".
- **`tests/tools/ios-voice-validation.mjs`** validated Apple's synthesizer and is retired; it exits at
  once. Delete it when you are ready.

### Consequences

- Hearth is one tap away on every screen, and what it opens is the conversation that was already
  built and tested; nothing new decides what a sentence means.
- Realtime voice is out of the app. Bringing a realtime voice back would be wired deliberately, under
  its own decision, not by setting a transport.
- Hearth has no voice but its own. Until the natural voice is reachable, replies are read, not heard,
  and the first meeting is silent.
- More people join My Folks: everyone the user brings up, including someone they only asked about.
  The Contacts copy says so ("when you add them or talk to Hearth about them").

### Verification

- **Tested, offline (Node):** 1,653 tests; 1,613 pass, 0 fail, 40 skipped — the live-model evals,
  which are opt-in and were not run. `tests/my-folks-capture.mjs` (33) covers the owner's scenarios
  A–J, both end-to-end cases with the spoken reply, duplicates and linking, receipts while the model
  recovers, and the same-turn guard. One file failed once, without reporting a test, while the machine
  was under heavy load; it passed alone and in the full run that followed.
- **Tested, headless Chrome over CDP:** voice 32/32, contacts 37/37, groups 42/42, smoke 187/187,
  navigation 43/43, core loop 112/112.
- **Tested, iOS 26.5 simulator (Xcode 27):** Contacts 28/28 against the real Contacts framework.
  Natural voice 29/29 in the morning, with the real `AVAudioPlayer`, a fake speech service and no
  synthesizer. Three later runs, on the final code, passed the same 21 checks that do not need a sound
  to start — the words sent to be voiced are the reply shown, nothing reaches for Apple's voice, a
  voice that fails leaves the reply and says so quietly, nothing reached OpenAI — and failed the 8
  that do: the simulator's own audio device timed out starting every sound, iOS's keyboard click
  included ("skipping cycle due to overload", "timed out after 15.000s"), on a Mac also running
  another simulator. The player and the voice's scripts did not change between the passing run and
  these; the sound starting is re-verified on the iPhone.
- **Reviewed:** Hearth Architect found one Blocking issue — a "Not saved" line hidden when a later
  write had only brought the person in — and two Important: a write onto the person a possible-
  duplicate question was about was not stopped in the same turn, and on a cold launch "Tell Hearth"
  could run before the conversation had loaded. Hearth Experience found four Important: the old
  "Want me to add them?" receipt line, Contacts copy promising less than the rule, two fields still
  pointing at the hearth, and an install step describing the flame wrongly. All fixed; the Blocking
  issue, the same-turn guard and the cold launch each have a test, and the first two were shown to
  fail without their fix.
- **Not verified:** anything on the iPhone — OpenAI accepting Hearth's requests, the model's judgment
  (adding without asking, asking only when several could be meant, naming the one it chose in full),
  the real voice, the microphone and on-device recognition, audio routes, iOS 27 on a device, and the
  proxy running on Cloudflare.

### Status

Accepted — owner-directed, 2026-09-28, from the owner's brief. Structurally wired; the first live
test on the owner's iPhone is next.

## 2026-09-29 — The build brings Hearth's address; the conversation is a capture sheet; diagnostics live in Developer

### Context

On the owner's iPhone, the center hearth opened the conversation and it read as a separate page. It
had Hearth's name, "Hearth isn't connected yet…", **Set up**, the field, Send, three development
panels (*What Hearth actually did*, *What Hearth kept*, *How Hearth is set up*) and **Start over**.
**Set up** asked "Hearth needs an address to think at … If you do not have one, you can leave this
alone — Hearth works fully without it." The owner didn't know what to type.

What the audit found, read before anything changed:

- **The address is the proxy's.** Hearth sends `POST <address>` (thinking, forwarded to OpenAI's
  `/v1/responses`) and `POST <address>/speech` (the reply's voice, forwarded to `/v1/audio/speech`).
  Each carries `X-Hearth-Access`, the proxy's access code. The address was held in `localStorage`
  (`hearth_intelligence_endpoint_v1`, the code under `hearth_intelligence_access_v1`) and could be
  set only by hand.
- **A working proxy already existed.** `proxy/hearth-proxy.mjs` was deployed on 2026-09-27 as the
  Cloudflare Worker `https://hearth-proxy.haosen2004.workers.dev`. Its health check (`GET /`, which
  never calls OpenAI) reported `ready: true`, key set, code set. The OpenAI key lives only there, as
  a Worker secret. It is in no app file, no xcconfig, and not in this Mac's environment.
- **The Mac's Wi-Fi address was never the answer.** `proxy/serve.mjs` listens on `127.0.0.1:8787`,
  nothing was listening there, and this Mac has no OpenAI key. The app refuses plain `http://` to
  anything but loopback, so the words would not cross Wi-Fi unencrypted.
- **"Works fully without it" was false for the conversation.** Without the proxy, Hearth keeps what is
  on the device but cannot think. Nothing answers. The same sentence was on the older "Hearth
  intelligence" reflection row. That row sends an Anthropic-shaped request with no access code,
  which the proxy refuses, and it said "connected" on saving an address nothing had reached.
- **The voice path was already right.** Replies are spoken only by the natural voice (the proxy's
  `/speech`, played by `AVAudioPlayer`). No `AVSpeechSynthesizer` or `speechSynthesis` remains
  (2026-09-28).

### Decision

- **A development build carries its proxy address and access code.** `hearth.local.json` (ignored by
  git) is written into the build by `npm run cap:sync` as `hearth-build.js` → `window.HearthBuild`.
  The bridge uses it as the default. An address set on the device wins, and the build's code is only
  ever sent to the build's own address. The build step refuses an invalid address, and anything
  shaped like an OpenAI key.
- **The person using Hearth is never asked for an address.** The conversation offers one step only,
  the user's OK. Without an address it says it can't answer and offers nothing.
- **Configuration is still not consent.** A build with an address still asks before anything is sent.
- **Diagnostics move to Developer**, a sheet opened from Settings and drawn only in a development
  build. It holds Hearth's address (with where it came from), the reflection row, and the three
  panels, unchanged in content.
- **The conversation is a capture sheet.** Before anything is said it shows only the name, one line,
  the field with its hearth, and Send. The transcript frame and **Start over** appear once there is a
  conversation.
- **The copy says what is true.** No "works fully without it", and no "connected" for a saved address.

### Rationale

Configuration and consent are separate questions (established): the deployer decides what is
possible, the user decides what is permitted. Asking the user for the deployer's answer put a question
in the consumer UI that only the deployer could answer. The Worker is https and reachable from any
network. The Mac need not stay on, no App Transport Security exception or Local Network permission is
needed, and nothing is weakened for development.

### Alternatives considered

- **The Mac's LAN address.** It needs the proxy bound to `0.0.0.0`, the key on the Mac, an ATS
  exception, Local Network permission, and plain `http://` on Wi-Fi, which the app rightly refuses.
  Rejected.
- **Seeding `localStorage` on first launch.** Rejected: it hides where the address came from, and a
  corrected `hearth.local.json` would never reach a phone that already had one.
- **Closing the sheet automatically after a reply.** Not done. The reply on screen is what was said;
  "Which Alex?" needs an answer; and the owner's first test reads the reply. A pull-down or a tap
  outside returns the user to exactly where they were.

### Consequences

- A build made with `hearth.local.json` carries the access code. It is for the owner's own devices,
  never for distribution. Hearth for other people needs per-person authentication at the proxy, and
  that is not built.
- Reset Hearth clears consent and any device-set address. A development build keeps the address it
  was built with.
- The reflection service remains, in Developer, and cannot work with the current proxy.

### Verification

- **Tested, offline (Node):** 1,674 tests; 1,633 pass, 40 skipped (the opt-in live evaluations,
  not run). The one failure was `browser-navigation.mjs` still expecting "Hearth intelligence" in
  Settings. It was updated to expect the row gone and Developer's row present, then passed 43/43
  alone. `tests/development-build.mjs` (14) covers:
  - the build file, its refusals, and the OpenAI-key guard
  - the build's address and code
  - device override, fallback, and never sending the build's code elsewhere
  - consent still being asked
  - the sheet without panels, the empty transcript, and Start over
  - Developer drawn only in a development build
- **Tested, headless Chrome over CDP:** smoke (the hearth opens the conversation over My Folks, no
  address asked, no panels in the sheet, empty transcript and Start over hidden), voice, contacts,
  groups, core loop and navigation all pass.
- **Tested, against the deployed Worker, without reaching OpenAI:** `GET /` reported `ready: true`.
  A `POST` carrying the Keychain's access code and a body with `store: true` came back
  `400 Refusing to forward a request that would be stored upstream`. The code was accepted, and the
  proxy refused the body itself before forwarding anything.
- **Tested, build:** `npm run cap:sync` wrote `hearth-build.js` into `www/` and the iOS `public/`.
  `xcodebuild` succeeded for the owner's iPhone, and the build was installed. There is no App
  Transport Security exception in the built Info.plist.
- **Not verified:** the app launching and the sheet on the iPhone (it was locked), and anything
  that needs OpenAI. Those are the owner's first live test.

### Status

Accepted — owner-directed, 2026-09-29, from the owner's brief after the first on-device attempt.
