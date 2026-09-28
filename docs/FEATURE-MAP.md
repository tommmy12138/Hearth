# Hearth Feature Map

**Status:** Current-product authority — what is built, where it lives, and what should happen to it
**Product track:** Current browser implementation
**Derived from:** the code, at branch `codex/hearth-core-loop-reliability`
**Last reviewed:** 2026-09-09

## What this document is for

There was no document anywhere mapping built code to features. `docs/audits/prototype-traceability-matrix.md` was the designated place and had gone stale against files that no longer exist. This is its replacement, and it is the answer to two questions that kept getting answered by guessing:

- **Does this already exist, and where?**
- **Which stage of the loop does it serve?**

The loop is **Notice → Hold → Surface → Show Up → Remember** (`docs/PRODUCT.md`).

A row here is evidence. A row in `docs/product/v1-scope.md` or `docs/features/` is not — those describe intent. Where they disagree, this file and the code win.

### Reading the columns

- **State** — `built` · `partial` (works, with a named gap) · `not built` · `unreachable` (the code exists; nothing opens it) · `deleted`
- **Lives at** — the entry point, as a file and symbol. Symbols are the stable reference; line numbers drift.
- **Taps** — from app launch, for a user who has finished onboarding. Counted to the point the capability is usable, not merely visible.
- **Verdict** — `keep` · `move` · `flatten` · `delete` · `build` · `done` (the verdict was carried out; the row is kept as a record)

### How taps are counted

The app launches on **Tending**, so every count below starts there. Before the 2026-07-27 rearrangement it launched on the fire screen, which flattered capture and penalised everything else; that distortion is gone.

---

## Notice — capturing a signal

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| Hearth, from any destination, without navigation | built 2026-09-28 — a tap on the center hearth opens the conversation over the current screen and closing it returns there, including onto a sheet it was opened over; a hold opens it already listening. Confirmed in Chrome; not yet on a device. (The realtime harness it used to start is retired from the app.) | `js/app.js` › "The hearth opens Hearth" → `openHearthConversation({listen})` | 1 tap | keep |
| Manual typed memory entry | built | `openTalesAddMemory()` → `#hearthCapture` review sheet | 2 | keep |
| Person-scoped manual memory | built | `js/app.js` › `openTalesAddMemory(personId)` → `openHearthReview('person', …)` | 3 | keep |
| Follow-up-scoped manual memory | built | `js/app.js` › `captureFromFollowUp()` | 2 | keep |
| Source-scoped manual reflection | built | `js/app.js` › `openHearthReviewForSource(context)` | 2 | keep |
| Entry from outside the app (Action Button / Siri / Shortcuts) | built — "Tell Hearth" opens the same conversation over the current screen, without opening the microphone; since 2026-09-28 | `js/integrations/instant-capture.js` › `processInvocation` → `openConversation` | 0 | keep |
| Agent state announcements | built — what opening Hearth from outside the app could not do is announced in `#quickCaptureLiveStatus`; the realtime listening line went with the realtime agent (2026-09-28) | `js/integrations/instant-capture.js` › `announceStatus` | — | keep |
| Local interpretation of a capture | built — local, typed, synchronous | `js/integrations/capture-interpreter.js` › `hearthInterpretMemory` | — | keep |
| Keep / Edit / Let go review boundary | built | `js/app.js` › `fsKeepPending` · `fsEditPending` · `fsLetGoPending` | 3 | keep |
| Destination choice (person / group / this week) | built | `js/app.js` › `destination()`, `fsDestinationChanged` | 4 | keep |
| Secondary proposal — add a person | built | `js/app.js` › `renderProposal()` type `person` | 4 | keep |
| Secondary proposal — keep a Tending follow-up | built | `js/app.js` › `renderProposal()` type `followup` | 4 | keep |
| Add a detail Hearth should remember | built | `index.html` › `#detailSheet`, via `openAddDetail('note')` | 4 | keep |
| Add an important date | built | `index.html` › `#detailSheet`, via `openAddDetail('date')` | 4 | keep |
| Detail capture by voice | built | `js/app.js` › `toggleDetailVoice()` | 5 | keep |

## Hold — custody without demand

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| My Folks — people grouped by category | built | `js/app.js` › `renderCircle()` → `#circleList` | 1 | keep |
| Private Groups with explicit membership | built — local versioned store; a name is enough, and a name is one group whatever its case or a leading "my"; created from My Folks or by saying so; a card opens the people in it, and Edit renames, chooses who is in it, or deletes (after asking once, touching nobody in it); categories remain separate. Onboarding no longer offers groups (since 2026-08-18) | `js/domain/person-groups.js` › `createPersonGroupStore`; `js/app.js` › `window.HearthGroups`, `openHearthGroup()`, `openHearthGroupEditor()` | 2 | keep |
| A person's groups on their page | built 2026-09-22 — listed under what Hearth knows about them, each opening that group | `js/app.js` › `renderPersonKnowledge` → `personGroups()` | 2 | keep |
| Add someone | built — one shared form with onboarding | `js/app.js` › `openAddPerson()`, `renderPersonCaptureForm()` | 2 | keep |
| Add a category | built | `js/app.js` › `openGroupCreator()` → `#groupSheet` | 2 | keep |
| Person profile sheet (the book cover) | built | `js/app.js` › `openPerson(id)` → `#sheet` | 2 | keep |
| Person-sheet unresolved intentions | built 2026-09-03 — up to four current commitments involving that person, phrased by kind so only a promise can read as something told or owed | `js/app.js` › `personIntentions`, `personIntentionRowMarkup` → `#personKnowledge` | 2 | keep |
| Person-sheet interaction history | built 2026-09-03 — up to three completed Occurrences, with unknown connection channels kept explicitly unknown | `js/app.js` › `personInteractions`, `personInteractionRowMarkup` → `#personKnowledge` | 2 | keep |
| Person-scoped surfaced opportunities | built 2026-09-03 — up to three `tending` candidates from the same derived/no-store projection Tending uses, narrowed to the person before the cap | `js/app.js` › `personOpportunities`, `renderPersonKnowledge` → `#personKnowledge` | 2 | keep |
| Profile plan history | built before 2026-09-03 — the existing `PLANS` projection remains separate from Memories and from completed interaction history | `js/app.js` › `renderProfileHistory` → `#personPlanHistory` | 2 | keep |
| Edit a person | built | `js/app.js` › `openEditPerson(id)` → `#editPersonSheet` | 3 | keep |
| Person photo, with crop | built | `js/app.js` › `startPhotoCrop()` → `#cropSheet` | 3 | keep |
| Archive a person ("keep at a distance") | built | `index.html` › `#personRemoveLink` on the person sheet → `openRemovePersonSheet()` → `confirmArchivePerson()` | 3 | keep |
| Delete a person and everything connected | built | `index.html` › `#personRemoveLink` → `confirmDeletePersonCascade()` | 3 | keep |
| Restore an archived person | built | `js/app.js` › `restorePerson(id)` | 2 | keep |
| Duplicate-person catch and merge | built | `index.html` › `#duplicatePersonSheet` | — | keep |
| Contacts picker when adding someone | built — permission-gated, unverified on device | `js/integrations/` › contacts adapter, `#permToggleContacts` | 3 | keep |
| Import all Contacts | built — explicit disclosure, preview, confirmation, deduplication, and atomic rollback; available from Settings and onboarding step 3; native permission flow unverified on device | `js/app.js` › `hearthOpenContactsImport()`, `hearthConfirmContactsImport()` | 2 from Settings | keep |
| Upcoming important-date banner | built | `js/app.js` › `upcomingDate(p)` → `#dateBanner` | 2 | keep |
| Recency as a phrase, never a count | built | `js/app.js` › `softRecencyPhrase()`, `connectionRecencyPhrase()` | — | keep |
| Elapsed time as an input, never as output | built — every caller of `daysSinceContact` either scores with it or converts it to a phrase; no surface shows the user a duration | `js/app.js` › `softRecencyPhrase()`, `bookStateFor()` | — | keep |
| Local persistence and restore across reloads | built | `js/app.js` › `save()`, `saveExtras()`, `savePlans()` | — | keep |
| Back up my Hearth to a file | built | `js/app.js` › `hearthExportBackup()` | 2 | keep |
| Restore from a backup file | built | `js/app.js` › `hearthImportBackup()` | 2 | keep |
| Reset Hearth | built | `js/app.js` › `resetState()` | 2 | keep |

## Surface — the weekly Gathering

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| Gathering entrance | built — above the plan list on Tending; hidden until there is at least one person | `js/app.js` › `renderHearthEveningLegend()` → `#hearthEveningLegend` in `#screen-home` | 1 | keep |
| Gathering as a presentation layer | built — a top-level layer that presents over the entry screen, above the screens and below the navigation | `index.html` › `#hearthGatheringLayer`, `js/app.js` › `openHearthEvening()`, `heSetLayerOpen()` | 2 | keep |
| Stage 1, Arrive — the week Hearth has been holding | built | `js/app.js` › `heArriveMarkup()` | 2 | keep |
| Weekly day and time setting | built — two doors, one implementation | `js/app.js` › `heSettingControls()` in the Gathering and `renderGatheringSetting()` in Settings, both on `updateHearthEveningSetting()` | 2 | keep |
| Stage 2, Look back — memories, promises, open threads | built | `js/app.js` › `renderHearthLookBack()` | 3 | keep |
| Stage 3, Plan forward — the focused-person queue | built | `js/app.js` › `renderHearthPlanner()` | 4 | keep |
| Swipe right — Show up | built | `js/app.js` › `heSwipePlanCurrentV21()` → `openShowUpSheet()` | 5 | keep |
| Swipe left — Not this week | built | `js/app.js` › `heSwipeSkipCurrentV21()` | 5 | keep |
| Accessible buttons equivalent to the swipes | built | `js/app.js` › `renderHearthPlanner()` action row | 5 | keep |
| Undo the last swipe | built | `js/app.js` › `heUndoLastSwipe()` | 6 | keep |
| Honest reason shown on the focused card | built | `js/app.js` › `tendingReason()`, `hearthPriorityCandidates()` | 4 | keep |
| Group activity planning | built | `js/app.js` › `hePlanGroupV20()`, `heOpenGroupRouteV21()` | 5 | keep |
| Plan shelf — what the week now holds | built | `js/app.js` › `renderHearthPlanShelf()` | 4 | keep |
| Edit, move, or remove a plan inside the Gathering | built — only reachable during the Gathering's Finish stage | `js/app.js` › `heSaveWarmthPlan`, `heMoveWarmthPlan`, `heLaterWarmthPlan`, `heRemoveWarmthPlan` | 5 | keep |
| Stage 4, Finish — the grounded affirmation | built | `js/app.js` › `heCarryForwardToTending()` → `#heCarryOverlay` | 6 | keep |
| Return from the Gathering | built — the back button, the Finish stage, and the carry-forward affirmation all return to the entry screen and name it | `js/app.js` › `closeHearthEvening()`, `heReturnLabel()` | 1 | keep |
| First-Gathering behavior (buttons lead, calendar suppressed) | built | `js/app.js` › `hearthFirstGathering`, key `hearth_first_gathering_v1` | — | keep |
| Resume an interrupted Gathering | built | `js/app.js` › `renderHearthEvening()`, `TALES_RITUAL_OPEN` | — | keep |
| Spontaneous mid-week surfacing | not built | — | — | build (unscheduled) |

## Show Up — reducing the friction between caring and doing

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| Tending — the open plans, one focused | built | `js/app.js` › `renderPeople()` → `#people`, `#peopleRest` | 1 | keep |
| Show Up sheet — Reach out or Make time together | built | `js/app.js` › `openShowUpSheet(personId)` → `#showUpSheet` | 2 | keep |
| Reach out — requires an explicit external tap | built | `js/app.js` › Show Up sheet reach options | 3 | keep |
| Make time together — calendar context | built — permission-gated | `js/app.js` › `heSuggestTimeV20/V21`, `heToggleCalendarContextV20` | 4 | keep |
| Mark a plan done ("I reached out" / "It happened") | built | `js/app.js` › `completePlan(planId)` | 2 | keep |
| Seven-state plan model | built | `js/app.js` › `setPlanState()` | — | keep |
| Reschedule a proposed plan | built | `js/app.js` › `rescheduleProposedPlan(planId)` | 3 | keep |
| Show Up from a My Folks card | built — a labelled pill in the person's accent colour | `js/app.js` › `circleItem()` `.folk-showup` | 2 | keep |
| Show Up from the person sheet | built | `js/app.js` › person cover `Show up` | 3 | keep |
| "Plan someone else" on Tending | built — opens the Gathering's Plan forward stage | `index.html` › `#screen-home .section-row button` → `openHearthEvening('forward')` | 1 | keep |
| Export a plan as a local calendar file | built — offered only on plans holding an exact time; loose buckets stay drafts | `js/app.js` › `heShowUpActionsMarkup()` and `renderPeople()`, gated by `hearthPlanHasExactTime()` | 2 | keep |
| Calendar connection toggle | built | `index.html` › `#permToggleCalendar` → `hearthToggleCalendar()` | 2 | keep |
| Write a reviewed plan into the calendar | built — adapter-verified against a fake EventKit; unverified on a physical device | `js/app.js` › `hearthCalendar.createEvent()`, called from the reviewed-export submit; audit at `plan.calendarWrite` | 2 | keep |
| What sits either side of a suggested time | built — shows the neighbouring events and their places so an open evening in another state is visible; Hearth does not judge reachability | `js/app.js` › `slotNeighbourLine()`, `showUpFindOpenWindows()`, `hearthCalendar.around()` | 4 | keep |
| Gentle reminders toggle | built | `index.html` › `#gentleToggleAll` → `toggleGentleReminder()` | 2 | keep |
| Scheduled gentle notifications | built — unverified on a physical device | `js/app.js` › `scheduleGentleNotifications()` | — | keep |
| ~~Reach-out prompt sheet~~ | deleted 2026-07-27 — superseded by the Show Up sheet | — | — | done |
| ~~Event planner sheet~~ | deleted 2026-07-27 — superseded by group plans in the Gathering. The `EVENTS` store itself is kept: look-back, memories, and backup all read it | — | — | done |

## Remember — closing the loop

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| Tales — the memory library | built | `js/app.js` › `renderTalesLibraryOwned()` | 1 | keep |
| Library tabs: People, Recent, Groups, Shared, Journal | built — Journal joined the end on 2026-09-04; the four existing sections keep their order | `index.html` › `.tales-library-tabs` → `setTalesTab()` | 2 | keep |
| Search across people, memories, and groups | built | `index.html` › `#talesSearch` → `filterTales()` | 2 | keep |
| Individual Memory Book | built | `js/app.js` › `openMemoryBook(id)` | 2 | keep |
| Memory Book from the person sheet | built | `js/app.js` › `openMemoryBookFromProfile(id)` | 3 | keep |
| Memory detail | built | `js/app.js` › `openMemoryDetail({memoryId})` | 3 | keep |
| One canonical private memory record | built | `js/app.js` › `window.HearthMemories`, `createMemory()` | — | keep |
| Group Memories | built | `js/app.js` › `renderTalesLibraryOwned()` groups panel | 2 | keep |
| Shared associations panel | built — associations stay private | `js/app.js` › `renderTalesLibraryOwned()` shared panel | 2 | keep |
| Save a memory with a photo | built | `index.html` › `#memorySheet` → `saveMemory()` | 4 | keep |
| Reflection after a confirmed plan, once | built | `js/app.js` › `reflectOnPlanHappened`, `reflectOnPlanRemember`, `reflectOnPlanDismiss` | 2 | keep |
| Recent threads preview on the person sheet | built | `js/app.js` › `renderMemoryBook(p)` → `#memoryBook` | 2 | keep |
| "Add memory" in Tales | built — one destination; the runtime rewire that raced the static handler is gone | `index.html` › `.tales-library-head button` → `openTalesAddMemory()` → the Hearth review | 2 | keep |
| Warm completion glow | built — numberless, unranked | `js/app.js` › `glowMoment(p)` | 2 | keep |
| Tales hero — most recent memory, or first-story invitation | built | `js/app.js` › `renderTalesLibraryOwned()` hero | 1 | keep |
| The Journal — a day, and what the user wrote about it | built 2026-09-04 — a fifth Tales panel; one card per day that holds anything, newest first | `index.html` › `#talesPanelJournal` → `js/app.js` › `renderTalesJournal()` | 2 | keep |
| The Journal record — stated provenance, superseded rather than erased | built 2026-09-04 — `written` · `spoken` · `composed`, refused when unstated; no memory API reached | `js/domain/journal.js` › `createJournalStore`, `hearth_journal_v1` | — | keep |
| Writing about a day | built 2026-09-04 — its own control, so Add memory still keeps a Memory | `index.html` › `#journalEntrySheet` → `js/app.js` › `openJournalEntry`, `hearthSaveJournalEntry` | 3 | keep |
| Putting a day right | built 2026-09-04 — records the corrected version first, then retires the original against it | `js/app.js` › `hearthSaveJournalEntry()` with `replacing`, `HearthJournal.supersede` | 3 | keep |
| What Hearth already had for a day, shown as Hearth's record | built 2026-09-04 — plans, contact and moments kept apart from the user's own words; an unknown channel stays unknown | `js/domain/journal.js` › `composeDay`, `js/app.js` › `journalChannelLabel` | 2 | keep |
| A day with nothing is absent rather than empty | built 2026-09-04 — looking at a day writes nothing at all | `js/domain/journal.js` › `daysWithContent` | — | keep |
| External context — the adapter every source normalizes into | built 2026-09-06 — provider-neutral item: source id, participants, time, subject, body, thread; email is the proof source | `js/domain/external-context.js` › `normalizeExternalItem` | — | keep |
| Email as the first external source | built 2026-09-06 — a deterministic fixture provider, testable with no network or account; a live provider is the same four methods | `js/integrations/email-source.js` › `createFixtureEmailProvider`, `normalizeEmailMessage` | — | keep |
| Reading a message into structured proposals | built 2026-09-06 — deterministic rules only; plans, obligations, stated life events and preferences, lived events | `js/integrations/external-context-interpreter.js` › `interpret` | — | keep |
| The certainty line — explicit against ambiguous | built 2026-09-06 — a bare hour is not a time, a hedge blocks certainty, a deadline is only the one the message gave | `js/domain/external-context.js` › `acceptability` | — | keep |
| Proposals held, accepted, or dismissed for good | built 2026-09-06 — dedupe by what the proposal would write, so re-ingesting finds the answer already given | `js/domain/external-context.js` › `createExternalContextStore`, `hearth_external_context_v1` | — | keep |
| Accepting writes into the stores Hearth already had | built 2026-09-06 — a plan is an Occurrence draft, an obligation a Commitment, a fact a note, a lived event a Journal entry | `js/integrations/external-context-ingestion.js` › `accept` | — | keep |
| External provenance, distinguishable from what the user said | built 2026-09-06 — `sourceType: 'external'` plus the message id; the person sheet says "from an email you received" | `js/integrations/external-context-ingestion.js` › `provenanceFor`, `js/app.js` › `noteSource` | 3 | keep |
| A sender is matched or left unknown, never guessed | built 2026-09-06 — address, or a unique full name; a first name is not enough, and no person is ever created | `js/integrations/external-context-ingestion.js` › `createSenderResolver` | — | keep |
| A review surface for pending proposals | not built — the domain seam is complete (`pending`, `accept`, `reject`); where Hearth raises what it noticed is Phase 09's question | `hearthExternalContext()` | — | build |

## Across the loop

| Capability | State | Lives at | Taps | Verdict |
|---|---|---|---|---|
| Four destinations plus the central hearth | built 2026-09-09 (Phase 11) — Tending · My Folks · Tales · Plan. The hearth is a control over all four on its own layer and is not one of them; there is no fifth destination | `index.html` › `.navbar` → `go(screen)`, `js/app.js` › `HEARTH_ROOTS`, `#hearthDock` | — | keep |
| Settings as a presentation rather than a destination | built 2026-09-09 (Phase 11) — every control that was on the You screen, opened from a persistent header button over whichever destination the user is on, returning them to it with its state and their focus. `go('profile')` and `go('you')` survive as aliases | `index.html` › `#appSettingsButton`, `#hearthSettingsLayer`; `js/app.js` › `openHearthSettings()`, `closeHearthSettings()` | 1 | keep |
| Plan — the whole of the user's time, as a place | built 2026-09-09 (Phase 11) — the existing calendar surface mounted into a root instead of a sheet. Same session, same day, same timeline, same event editor; no second occurrence or calendar projection | `index.html` › `#screen-plan`, `#hearthPlanBody`; `js/calendar/calendar-surface.js` › `mount`, `unmount`, `selectedDay` | 1 | keep |
| Hearth's own plans visible with the calendar off | built 2026-09-09 (Phase 11) — Plan reads canonical occurrences as well as EventKit, so a disconnected, denied, unavailable or failed integration hides nothing Hearth is keeping and is named in its own words; since Phase 17 a linked plan whose event did not come back from the read — its calendar off the device — is drawn as Hearth's own too | `js/calendar/calendar-surface.js` › `hearthOwnedInRange`, `calendarTrouble`, `TROUBLE_COPY` | — | keep |
| Session-only navigation state | built 2026-09-09 (Phase 11) — each root keeps its scroll, My Folks its search, Tales its subtab and search, Plan its day and hour scale. No persistent key; a fresh launch opens on Tending | `js/app.js` › `hearthRootScroll`; `js/calendar/calendar-surface.js` › `planMemory` | — | keep |
| Launch screen | built — opens on Tending | `js/app.js` › `go('home')` at boot | — | keep |
| The first meeting: four quiet screens, then a conversation | built — replaced the five-form onboarding on 2026-08-18. Opening, name, manner, voice; then the shell dissolves and Hearth is talked to. Creates no people. | `js/onboarding/onboarding-flow.js` › `begin`, `enterMeeting`, `finish` | — | keep |
| Everything the first meeting says, in one file | built — one substitution (`{name}`), every beat scripted so a model cannot improvise its way out of ending | `js/onboarding/onboarding-script.js` | — | keep |
| Where the meeting has got to, so it resumes rather than restarts | built — nine flags, phase derived from them rather than stored beside them | `js/onboarding/onboarding-state.js` › `hearth_onboarding_v2` | — | keep |
| The user's own record | built — a name they chose and sentences they said about themselves, with source and time. No inferred profile. | `js/domain/self-model.js` › `hearth_self_v1` | — | keep |
| The name and manner the user gave their Hearth | built — manner stored as an instruction sentence rather than an enum | `js/agent/hearth-persona.js` › `hearth_persona_v1` | — | keep |
| Two voices, and the mapping to provider ids | built — a provider id never reaches a screen | `js/agent/hearth-voice.js` | — | keep |
| The free allowance for the first conversation | built — counted in turns that actually reached a model | `js/agent/usage-allowance.js` › `hearth_usage_allowance_v1` | — | keep |
| Light / Dark / Auto theme | built | `js/app.js` › `setTheme()` | 2 | keep |
| Reduced-motion handling | built | `js/app.js` › `window.HearthMotion`, CSS media query | — | keep |
| Hearth intelligence (bring-your-own endpoint) | built — unconfigured by default; local path is the shipped one | `js/app.js` › `hearthConfigureAI()` | 2 | keep |
| Toast messaging | built | `js/app.js` › `showToast()` | — | keep |
| One shared Occurrence behind every surface | built — versioned local store; every `PLANS` row joined to one occurrence, idempotently, at boot, on every plan change, and when Apple Calendar moves or deletes the occurrence under a plan | `js/domain/occurrence.js` › `createOccurrenceStore`, `js/domain/plan-bridge.js` › `createPlanBridge` | — | keep |
| A plan exported to Calendar before the join adopts its event rather than duplicating it | built — the event id the plan recorded becomes a real link; the modification baseline stays null because Hearth never saw one | `js/domain/plan-bridge.js` › `adoptLegacyCalendarWrite` | — | keep |
| Contact that actually happened, planned or not | built — `occurredAt` and `channel` on Occurrence; no plan required, no calendar reachable, unknown channel stays unknown | `js/domain/occurrence.js` › `recordInteraction`, `interactions`, `lastInteraction` | — | keep |
| A promise told apart from a note to self | built — `kind`, `completionEffect`, `owedToPersonId`, `dueAt`, provenance over the array Tending already renders | `js/domain/commitment.js` › `createCommitmentStore` | — | keep |
| Typed life context that expires and carries certainty | built — five kinds, `validUntil`, two-valued `confidence`; observations age out of retrieval on their own | `js/domain/life-context.js` › `current`, `isCurrent` | — | keep |
| A name the user calls someone, written at last | built — existing people only, ambiguous aliases refused and named, removable | `js/domain/person-identity.js` › `createPersonIdentityStore` | — | keep |
| Withdrawing a whole conversational moment | built — every record stamped with one `mutationId` reversed, retired claims reinstated, unreachable records reported | `js/agent/life-context-mutation.js` › `revertMoment` | — | keep |
| Apple Calendar link with sync state | built — identity on external event id, ten sync states | `js/domain/calendar-link.js` › `createCalendarLinkStore` | — | keep |
| EventKit boundary | built — authorization and event repository; typed reasons, no throws | `js/calendar/authorization.js`, `js/calendar/event-repository.js` | — | keep |
| Two-way sync with conflict detection | built — adapter-verified; unverified on a physical device | `js/calendar/sync-coordinator.js` › `linkAndCreate`, `pushUpdate`, `pullOccurrence`, `resolveConflict` | — | keep |
| Relationship detail written into the calendar event | built — first names and intention in the notes; travels wherever the calendar syncs, and the permission copy says so | `js/calendar/calendar-surface.js` › `describeOccurrence`, injected into the coordinator | — | keep |
| Deletion in Apple Calendar removes the Hearth plan | built — only on a clean year-wide sweep while the event's calendar is still on the device; a moved event is a reschedule, a failed read or a calendar that is away changes nothing, a revoked permission stops the pass, an answered plan is unlinked instead, and a plan Tending holds is released or moved at once and never rebuilt | `js/calendar/sync-coordinator.js` › `pullOccurrence`, `js/calendar/event-repository.js` › `verifyExists`, `js/domain/plan-bridge.js` › `ensureOccurrence`, `js/app.js` › `installPlanReconciliation` | — | keep |
| One command layer for tap, voice, and notification | built — external mutations fail closed without a confirmer; receipts report what actually happened | `js/commands/hearth-commands.js` | — | keep |
| Calendar reached by a tap, never shown by default | built — a sheet from Tending and from the Gathering; closing restores the exact prior context | `js/calendar/calendar-surface.js`, `hearthOpenCalendarFromTending`, `hearthOpenCalendarFromGathering` | 1 | keep |
| Apple Calendar change observation | built — native `EKEventStoreChanged` observer, debounced; unverified on a physical device | `ios/App/App/HearthCalendarObserver.swift` | — | keep |
| Occurrence and calendar tools for the agent | built — reads free, proposals reversible, every external write `confirmation_required` | `js/integrations/hearth-agent-bridge.js` › `commit_occurrence`, `update_calendar_event`, `cancel_occurrence`, `resolve_calendar_conflict` | — | keep |
| One intelligence runtime for every transport | built — one turn loop; text today, realtime speech later on the same loop; no domain logic in it | `js/agent/intelligence-runtime.js` › `createIntelligenceRuntime` | — | keep |
| Groups by conversation | built 2026-09-22 — "add Jake to my Startup Network", "who is in…", "what groups is…", remove, rename, create; a name that is several people writes nothing and Hearth holds the request for the answer; a near group name is asked about before a new group is started; deleting waits for approval in Hearth, on a card naming the real group, and is not offered to voice. Driven end to end against a scripted model only — no live model has run it | `js/integrations/hearth-agent-bridge.js` › `add_person_to_group`, `get_group_members`, `get_person_groups`, `list_person_groups`, `create_person_group`, `remove_person_from_group`, `rename_person_group`, `delete_person_group` | — | keep |
| Telling Hearth about someone you met | built 2026-09-23 — "I met Brian Lee tonight… add him to Startup Network… I told him I'd send him the demo": found in Contacts, brought in once (photo, birthday, job title from that one card), grouped, and the meeting, facts and promise kept on him; two contacts by one name are asked about and the whole request is held for the answer; nobody in Contacts is made Hearth-native at once, without asking (since 2026-09-28, when a person brought up joins My Folks without a second confirmation, and one contact by first name alone is brought in and named in full); Hearth refuses a choice the user has not made; a clue counts only if the user said it. Scripted model in Node and Chrome; real Contacts framework in the iOS simulator; no live model has run it | `js/integrations/hearth-agent-bridge.js` › `resolve_person`, `search_identities`, `promote_identity_to_person`, `add_hearth_person`, held questions; `js/app.js` › `hearthPromotionAttributes` | — | keep |
| What a turn kept, beneath each reply | built 2026-09-23 — read from the receipts; a reply that claims more than they show is replaced by them, and a turn cut off after writing says what it kept | `js/agent/turn-receipt.js`, `js/integrations/conversation-surface.js` › `receiptMarkup` | 2 | keep until voice ships |
| Speaking to Hearth, and hearing it answer | built 2026-09-24, natural voice 2026-09-26 — in the app, the hearth beside the conversation's field is held to speak (on-device recognition only; not drawn without it, and the dock's hearth steps aside while it is), and since 2026-09-28 a hold on the center hearth opens the conversation already listening; only the user's tap sends; a turn begun there is answered aloud after the reply is shown and in its words, with any not-saved or waiting line beneath it — in Hearth's natural voice (OpenAI `gpt-4o-mini-tts` through the proxy's `/speech` route, in the voice chosen at onboarding: Warm is `cedar`, Clear is `marin`), played by the plugin's `AVAudioPlayer` — and, since 2026-09-28, never the phone's own voice: when the natural voice is not set up or fails, nothing is said, the reply stays on screen, and a quiet line says the voice didn't come through; never retried; typed turns are not read; a touch on the hearth, a newer turn, closing the sheet, leaving the app or headphones disconnecting stops it, and a voice still on its way is abandoned and never plays; nothing is synthesized, or sent to be, while VoiceOver runs. Fake speech provider and stand-in plugin in Node and Chrome; the real player in the iOS simulator with a fake provider; no live request to OpenAI has been made; microphone, recognition, audio routes and how the natural voice sounds unverified on a device | `js/integrations/spoken-replies.js`, `js/integrations/natural-voice.js`, `js/integrations/openai-speech.js`, `js/integrations/conversation-surface.js` › `spokenReply`, `ios/App/App/HearthQuickCapture.swift` › `HearthSpeechPlugin.playAudio` (no `speak`: the synthesizer is removed) | 1 tap + hold | keep |
| Instruction and tool whitelist as doctrine, in one file | built — 29 of 43 tools conversational; nine withheld with a stated reason each, five calendar writes gated on device verification | `js/agent/hearth-instructions.js` | — | keep |
| OpenAI Responses API adapter — the production interpreter | built — with `openai-speech.js`, the only files that know OpenAI's wire formats; `gpt-5.6-terra` by default; `store: false` with `include: reasoning.encrypted_content`, Hearth carries its own thread and the model's reasoning; `max_output_tokens` 8000; sends the proxy's access code in `X-Hearth-Access`, never a key; no scripted fallback exists in the app. Driven by fixtures only — no live request has been made | `js/integrations/openai-responses.js` › `createOpenAIResponsesAdapter` | — | keep |
| The Hearth proxy — where the OpenAI key lives | built 2026-09-26 — one dependency-free file that runs as a Cloudflare Worker or under Node (`proxy/serve.mjs`); refuses without the access code (compared case-blind; a wrong one is `access_code_refused`), refuses a request without `store: false`, a model it does not allow, a tool that is not one of Hearth's functions, a priority tier, background or provider-kept work, a stream, or more input or output than its caps; the Worker answers the iOS app's origin only; forwards thinking to `/v1/responses` and speech to `/v1/audio/speech`, adding the key; scrubs key-shaped text from errors; a GET says whether it is ready. Tested locally against a fake upstream; never deployed or run against OpenAI from here | `proxy/hearth-proxy.mjs`, `proxy/serve.mjs` | — | keep |
| The suite never leaves the machine | built 2026-09-26 — every test process refuses any destination but loopback (fetch, http, https, net, tls, DNS, WebSocket), fails the file if anything tried, and live evaluations run only with `HEARTH_LIVE_EVALS=1` | `tests/support/offline-guard.mjs` | — | keep |
| The model never holds a confirmation token | built — stripped by the runtime and kept in its action record, so a held action cannot be self-approved | `js/agent/intelligence-runtime.js` › `forModel`, `resolvePending` | — | keep |
| Application state comes from receipts, never from assistant prose | built — action records carry the kernel's status; a successful call whose operation failed records as failed | `js/agent/intelligence-runtime.js` › `runToolCall`, `operationFailed` | — | keep |
| Writing to Hearth (development surface) | built — deliberately plain; consent-gated (`conversation-text-context-v2` since 2026-09-26: what is typed or said, and replies voiced by the same service); set up with an address and its access code, which stay changeable from Settings ("Hearth's address"); shows held actions, Hearth's own action records, and how Hearth is set up — interpreter, model, host, whether a code is set, how the last turn ended, which voice said the last reply; a turn that saved nothing gives the words back | `index.html` › `#conversationSheet`, `js/integrations/conversation-surface.js` | 2 | keep until voice ships |
| Conversational calendar writes | not built — gated on `hearth_calendar_device_verified_v1`, which needs real-device EventKit verification | `js/agent/hearth-instructions.js` › `CALENDAR_WRITE_TOOLS` | — | blocked — see `AI.md` "The EventKit gate" |
| Life tools for the agent, reachable wherever the user stands | built — interaction, commitment lifecycle, alias, moment-undo; all `read` or `local_reversible`, none able to reach a calendar | `js/integrations/hearth-agent-bridge.js` › `record_interaction`, `get_recent_interactions`, `create_commitment`, `complete_commitment`, `cancel_commitment`, `get_open_commitments`, `update_person_alias`, `forget_moment` | — | keep |
| A day, across kinds, for the agent | built 2026-09-04 — answers "what happened on the 12th" over occurrences, interactions, memories and journal entries; one day only, bounds stated, an unreadable date refused | `js/integrations/hearth-agent-bridge.js` › `get_day` → `js/domain/journal.js` › `composeDay` | — | keep |
| Keeping the user's own words about a day, from a conversation | built 2026-09-04 — `local_reversible`, withdrawn by `forget_moment`, no calendar reach, and no provenance argument: Hearth stamps the channel it used | `js/integrations/hearth-agent-bridge.js` › `write_journal_entry` | — | keep |
| The calendar export sheet reaches the command layer | built — replaced a direct `hearthCalendar.createEvent` call that created events with no link, no conflict baseline, and no deletion tracking | `js/app.js` › export submit handler → `HearthCommands`, `HearthCalendarStack.reviewed` | 1 | keep |
| Drag a sheet down to close it | built — tracks the finger, resists upward, closes on carry or throw; yields to a sheet's own scroll and to nested scrollers. Scoped to `.sheet`: confirmations and the guided Gathering are decisions in progress and are deliberately not dismissible by gesture | `js/app.js` › `enableSwipeToClose()` | — | keep |
| Feedback, kept locally and shared by a deliberate tap | built — carries the words and a timestamp only; no people, memories, plans, or diagnostics; no collection endpoint | `js/app.js` › `hearthOpenFeedback()`, `hearthSaveFeedback()`, `hearthShareFeedback()`, key `hearth_feedback_v1` | 2 | keep |
| First-visit empty states that explain each surface | built — Tending, My Folks, and Tales' five panels each say what the surface is for | `js/app.js` › `renderPeople`, `renderCircle`, `renderTalesLibraryOwned`, `renderTalesJournal` | — | keep |
| What Hearth was told, shown on the person it is about | built 2026-08-19 — up to three current notes on the cover, marked; the whole record and both correction paths behind “See all”. Before this it was rendered into a `display:none` container and had never been visible. | `js/app.js` › `hearthPersonContextNotes`, `renderBookCover`, `openPersonContext` | 3 | keep |
| Correcting something Hearth was told | built — “Put it right” records the correction and supersedes the original against it; “Not true” supersedes without a replacement. Neither deletes. | `js/app.js` › `hearthSaveContextCorrection`, `hearthForgetContextNote` | 4 | keep |
| What Hearth kept — the evaluator's view | built — every note including superseded, with kind, confidence, dates, provenance. Development surface only. | `js/integrations/conversation-surface.js` › `renderKept` | 3 | keep until voice ships |
| A commitment asked about according to its kind | built — promise · intention · reminder · follow-up, each with its own sentence and answers; only a follow-up is asked how it went | `js/app.js` › `commitmentPrompt`, `answerCommitment` | 1 | keep |
| Nothing raised before it is nearly due | built — `dueAt` orders the queue and gates what is ripe; creation time is the fallback only | `js/app.js` › `commitmentIsRipe`, `commitmentDueAt` | — | keep |
| A kept commitment recorded as contact only when the action was contact | built 2026-08-19 — `completionEffect` is decided when the commitment is created; confirming an interaction writes one canonical occurrence and moves the outreach clock together, everything else closes and changes nothing about the relationship | `js/domain/commitment.js` › `recordCompletionInteraction`, `js/app.js` › `commitmentIsContact` | 1 | keep |
| Commitments beside the plans on Tending | built — up to three ripe ones, as light rows rather than cards | `js/app.js` › `tendingCommitments`, `commitmentRowMarkup` | 1 | keep |
| One declared inventory of every store | built — eight dispositions, backup/reset/mirror all derived from it, guarded by a test that fails on an undeclared key | `js/app.js` › `HEARTH_STORAGE_INVENTORY`, `tests/storage-inventory.mjs` | — | keep |
| A restore that does not graft one person's history onto another | built — person-scoped stores are cleared whether or not the incoming file replaces them | `js/app.js` › `replaceStoredSnapshot` | — | keep |
| The persona reaches the model on the next sentence | built — `instructions` resolved per turn (typed) and at connect (voice) | `js/agent/intelligence-runtime.js` › `resolveInstructions` | — | keep |
| Noticing that a dated fact has become timely | built 2026-08-24 — a read-only projection over current life context; explicit `occurredOn` only, `stated` confidence only, no text parsed for dates | `js/domain/opportunity.js` › `notice()` | — | keep |
| A deterministic attention policy, capped at Tending | built 2026-08-24 — `discard` · `background` · `tending`; frozen with no notification value, so the ceiling is structural rather than conventional | `js/domain/opportunity.js` › `evaluate()`, `ATTENTION` | — | keep |
| Opportunities deduplicated and expired without a store | built 2026-08-24 — identity is a hash of kind, people and evidence ids, so repeated scans yield one candidate; reading `current()` means corrections and passed dates simply stop producing one | `js/domain/opportunity.js` › `candidateId`, `notice()` | — | keep |
| What Hearth noticed, shown on Tending | built 2026-08-24, re-ordered 2026-09-09 — the same row, quoting the user's own fact with its date and opening the person; its position is now chosen by the attention model rather than by a fixed per-source cap | `js/app.js` › `tendingOpportunities`, `opportunityRowMarkup`, `attentionRowMarkup` | 1 | keep |
| A noticing run, for a developer | built 2026-08-24 — ids, dates, evidence and the attention decision for each candidate; carries no note text | `js/domain/opportunity.js` › `describe()`, `HearthAgentInspector.noticing()` | — | keep |
| One model of what deserves attention now | built 2026-09-09 — five candidate generators, one frozen priority table, one suppression pass; derived on every read with no attention record anywhere | `js/domain/attention.js` › `createAttentionProjection`, `compute()` | — | keep |
| Attention over commitments, occurrences, opportunities, external proposals and an unwritten day | built 2026-09-09 — each source names the canonical record it came from; identity is `source:sourceId`, so recomputation is idempotent by construction | `js/domain/attention.js` › `commitmentCandidates`, `occurrenceCandidates`, `opportunityCandidates`, `proposalCandidates`, `journalInvitationCandidates` | — | keep |
| Deterministic priority with no model in it | built 2026-09-09 — frozen base-per-source and band-per-nearness tables, one bonus for the user's own word, one penalty for having been seen | `js/domain/attention.js` › `BASE_PRIORITY`, `BAND_PRIORITY`, `bandFor()` | — | keep |
| A dismissal that survives, and lapses only on material change | built 2026-09-09 — keyed to the item and to a fingerprint of the version it answered, so a rescheduled promise is a new question and an untouched one stays answered | `js/domain/attention.js` › `createAttentionStore`, `materialKey` | — | keep |
| Resolution without a resolve transition | built 2026-09-09 — a completed commitment, cancelled occurrence or answered proposal stops generating a candidate; there is nothing to mark and nothing to forget to mark | `js/domain/attention.js` › `compute()` | — | keep |
| One ordered Tending list instead of per-source blocks | built 2026-09-09 — five rows at most, chosen by what is pressing rather than reserved per source; the rows Tending already drew are still drawn by the functions that drew them | `js/app.js` › `tendingAttention`, `attentionRowMarkup`, `renderLifecyclePlans` | 0 | keep |
| An email Hearth read, answerable on Tending | built 2026-09-09 — quotes the message's own sentence; "Add this" and "Not this" call Phase 08's `accept` and `reject`, and nothing on the surface writes a canonical record | `js/app.js` › `proposalRowMarkup`, `documentClick` › `[data-proposal-accept]` | 0 | keep |
| An end-of-day Journal invitation | built 2026-09-09 — evening only, only when the day is unwritten, day-scoped so declining settles that day alone; showing it composes nothing | `js/domain/attention.js` › `journalInvitationCandidates`, `js/app.js` › `journalInvitationRowMarkup` | 0 | keep |
| A bounded morning brief | built 2026-09-09 — `surfaced()` with a floor and a cap rather than a second engine; no empty categories, and a quiet day produces nothing at all | `js/domain/attention.js` › `brief()`, `js/app.js` › `renderTendingBrief` → `#tendingBrief` | 0 | keep |
| A notification seam derived from canonical attention state | built 2026-09-09 — candidates only; they enter the existing gentle-reminder queue, so its quiet hours, pacing and weekly limit still apply on top | `js/domain/attention.js` › `notifications()`, `js/app.js` › `attentionNotifications`, `buildGentleNotificationQueue` | — | keep |
| Notification restraint, structurally | built 2026-09-09 — `NOTIFIABLE` is frozen and smaller than the set that reaches Tending; one delivery per material version; an ambiguous email reading is never announced; the same commitment is never announced by two systems | `js/domain/attention.js` › `NOTIFIABLE`, `js/app.js` › `spokenCommitments`, `noteSpoken` | — | keep |
| A user-facing reason for what was raised | built 2026-09-09 — from stored provenance and the clock only: "Due today", "From an email Jenny sent you", "Coming up"; never generated narrative | `js/domain/attention.js` › `reasonFor()` | 0 | keep |
| An attention run, for a developer | built 2026-09-09 — ids, sources, bands, scores and decisions; carries no headline text, following the rule `dev-trace-store.js` holds | `js/domain/attention.js` › `describe()` | — | keep |
| Snooze | not built — dismissal carries the persistent state; "remind me Thursday" needs something running while the app is closed, which nothing does | — | — | blocked — see `life-model.md` §14b |
| Answering an email from Hearth | built 2026-09-09 — a communication-backed Tending row grows a Reply; drafting resolves the exact conversation and writes nothing outward | `js/domain/email-reply.js`, `js/integrations/email-reply-runtime.js` › `createDraft()`, `js/app.js` › `openEmailReply` | 1 | keep |
| Reply offered only where a message can actually be answered | built 2026-09-09 — the attention model asks the reply runtime, which requires a registered sendable provider, the message still held, and a sender it can name; off by default, so a build with no account offers Reply on nothing | `js/domain/attention.js` › `canReply` port, `js/integrations/email-reply-runtime.js` › `replyable()` | — | keep |
| Exact target resolution before any reply exists | built 2026-09-09 — provider, message id, thread, address and person; an unknown or ambiguous sender blocks, and two matching conversations are surfaced rather than chosen between | `js/integrations/email-reply-runtime.js` › `resolveTarget()`, `findTargets()` | — | keep |
| A bounded reply context, separate from composing one | built 2026-09-09 — this message, up to three earlier ones on the thread, and only this person's commitments, plans and recent contact; nobody else's life reaches the composer | `js/integrations/email-reply-runtime.js` › `assembleContext()` | — | keep |
| A reply that will not invent availability, a promise, or a time | built 2026-09-09 — the composed body is read back against the context and refused if it asserts what nothing supports; the restraint is applied to whatever composed it, not requested in a prompt | `js/domain/email-reply.js` › `unsupportedClaims()`, `CLAIM_RULES` | — | keep |
| A draft that says out loud it has not answered for you | built 2026-09-09 — with no composer configured Hearth writes the frame and leaves the substance, or repeats the user's own instruction as the clause they asked to send | `js/domain/email-reply.js` › `composeRestrainedReply()`, `instructionClause()` | — | keep |
| Approval bound to one exact version of one exact draft | built 2026-09-09 — the version and a content fingerprint; editing makes the earlier approval stale by construction, with nothing to remember to withdraw | `js/domain/email-reply.js` › `checkSendable()`, `draftFingerprint()` | 1 | keep |
| Sending as an external consequence, enforced below every surface | built 2026-09-09 — `confirmation_required` at the kernel so a model is parked, plus the runtime's own refusal of a draft nobody approved; answering the confirmation is still not approving the words | `js/integrations/hearth-agent-bridge.js` › `send_email_reply`, `js/integrations/email-reply-runtime.js` › `send()` | — | keep |
| One approval, at most one email | built 2026-09-09 — a stable idempotency key per draft version, honoured by the provider on success only; a retry after a known success reports the first result and sends nothing | `js/domain/email-reply.js` › `idempotencyKeyFor()`, `js/integrations/email-source.js` › `sendReply()` | — | keep |
| A send that failed says so, and stays retryable | built 2026-09-09 — no interaction, no attention resolved, no success claimed; the draft stays open with its approval standing, because the words did not change | `js/integrations/email-reply-runtime.js` › `send()`, `js/app.js` › `emailReplySendRefusal` | — | keep |
| A sent reply in the history that already existed | built 2026-09-09 — one interaction with `channel: 'email'`, the provider's message id, and authorship saying Hearth drafted it and the user approved it; no sent-mail store | `js/integrations/email-reply-runtime.js` › `recordInteraction()`, `js/domain/occurrence.js` › `INTERACTION_CHANNEL.EMAIL` | — | keep |
| An answered message stops asking | built 2026-09-09 — the row that raised it is settled by the send, keyed to the version it asked about; no commitment, plan or opportunity is touched, and the reading underneath keeps its own answer | `js/integrations/email-reply-runtime.js` › `resolveAttention()` | — | keep |
| Replying by asking Hearth to | built 2026-09-09 — `draft_email_reply` resolves the conversation and opens the draft; a direct instruction is still not permission to send | `js/integrations/hearth-agent-bridge.js` › `draft_email_reply` | — | keep |
| An outbound seam a live mail account fits behind | built 2026-09-09 — `message`, `canSend` and `sendReply` beside the four Phase 08 methods; the fixture provider is the development and test one and stays | `js/integrations/email-source.js` › `createFixtureEmailProvider` | — | keep |
| Composing a brand-new email conversation | not built — Phase 10 answers messages that already exist; starting one has no target to resolve and no message to be a reply to | — | — | deferred |
| Commitments inferred from what the user sent | not built — "I'll send the photos tonight" in an outgoing reply is real evidence and reading it back is a separate decision; Phase 10 is safe execution, not outgoing-message interpretation | — | — | deferred |
| SMS, iMessage, WhatsApp or social messaging | not built — email is the proof channel; nothing about the seam assumes it, and nothing about the seam justifies adding a second one yet | — | — | deferred |
| Autonomous sending | not built, and structurally so — there is no path to `send()` that does not pass a person's approval of the exact current words | — | — | blocked by design |
| One person's present situation in one call | built 2026-08-25 — seven canonical domains composed, ~1KB, each with its own current-state rule and bound | `js/integrations/hearth-agent-bridge.js` › `get_person_context` | — | keep |
| Opportunities scoped to the person asked about | built 2026-08-25 — `surfaced({ personId })` narrows before capping, so a global cap cannot omit the person in question | `js/domain/opportunity.js` › `surfaced()` | — | keep |
| Discovering what is on, by time | built 2026-08-25 — one `read` over a requested window; ranges canonical Occurrences so a plan and its occurrence cannot be two rows | `js/domain/occurrence.js` › `scheduled()`, `js/integrations/hearth-agent-bridge.js` › `get_scheduled_occurrences` | — | keep |
| A broad week question composed from existing reads | built 2026-08-25 — occurrences + commitments + opportunities requested in one model round, no focus engine | `js/agent/hearth-instructions.js`, verified in `tests/scheduled-retrieval.mjs` | — | keep |
| Person + time in one call | not built — two reads compose it; the entrances stay orthogonal | — | — | see `life-model.md` §9c |
| What Hearth noticed, reachable in conversation | built 2026-08-25 — one `read` tool over the same projection Tending renders; identical set asserted by id and order | `js/integrations/hearth-agent-bridge.js` › `get_current_opportunities`, `noticing()` | — | keep |
| Background opportunities withheld from the model | built 2026-08-25 — only `tending` crosses the tool boundary, filtered before the model sees anything; no clock argument exists to move the window | `js/domain/opportunity.js` › `surfaced()`, and the tool's schema | — | keep |
| A correction that changes only a date keeps the fact | built 2026-08-25 — `record()` takes the ids a write is replacing, so a target cannot be the reason its own replacement is refused; a replayed correction is a true no-op | `js/domain/life-context.js` › `record({ replacing })`, `js/agent/life-context-mutation.js` › `correct()` | — | keep |
| Proactive notification of an opportunity | not built — `ATTENTION` still has no notification value to pass, and `NOTIFIABLE` in the attention model excludes opportunities for the same reason | — | — | blocked — see `life-model.md` §14b |
| Per-person frequency control | not built | — | — | blocked — see `core-loop.md` §2 |
| Recommendation reason feedback | not built | — | — | blocked — see `core-loop.md` §2 |
| Adaptive timing | not built | — | — | blocked — see `core-loop.md` §2 |
| Contextual retrieval of the one relevant detail | not built | — | — | blocked — see `core-loop.md` §2 |

The four `core-loop.md` §2 rows are the whole of the unbuilt "Learn" direction. They are listed so their absence is visible rather than implied. None may be built without an owner decision resolving whether learned per-person state differs meaningfully from the relationship scores Hearth forbids.

The 2026-08-24 proactive slice deliberately leaves all four untouched. The ruling that permitted it drew a line those rows sit on the far side of: Hearth may reason from high-confidence explicit canonical state — a date the user *stated* arriving — and may not infer relationship behaviour. Nothing in `js/domain/opportunity.js` counts how long it has been since anything, and `tests/opportunity.mjs` fails if it starts to.

## Dead code carrying no capability

These symbols are defined and never called. They are not capabilities; they are listed so the map accounts for everything a reader will find in the file.

**Deleted 2026-08-19:** `HEARTH_STAGES` · `hearthStage` · `checkHearthMilestone` (four progression tiers awarded by counting people tended and memories saved per month — gamification, and never called) · the score-component `chips` array in `hearthPriorityCandidates` · `person.warmth` · `person.why` · `daysLabel` · `intentGoalLine` and the hidden `#sheetGoal` it fed · `isThreadQuiet` · the `deepen` intent and its `IDEAS` entry · `HE_SCREEN_NAMES.insights` · the `sheet-compat-hidden` head and `#details`. Every one traced to its callers first; see docs/DECISIONS.md, 2026-08-19.

**Deleted 2026-07-27:** `switchTale` · `hearthPlanGroup` · `hearthPlanPerson` · `showMoreIdeas` · `toggleSheetReach` · `saveCommit` · `syncCommitBtn` · `openNextGentleReminder` · `reachSuggestion` · `wireTalesAddButton` · two empty `if(typeof renderHearthPlanner…){}` blocks — plus the shadowed originals of `completePlan` and `renderHearthEveningLegend` (and its intermediate wrapper).

**Deliberately kept:** the shadowed originals of `renderPeople` and `renderTalesLibrary`. The plan called for deleting these too, but they are not dead: the boot sequence (`loadCustomCats(); renderPeople(); go('home');`) runs *before* the later overrides are installed, so the originals execute on first paint. Verified by instrumenting all four originals and loading the app — `renderPeople` fired twice and `renderTalesLibrary` once, while `completePlan` and `renderHearthEveningLegend` never fired. Removing them would throw a `ReferenceError` at launch.

The wider duplicate-override problem in `js/app.js` — 59 functions defined more than once — is explicitly deferred by the owner and is not addressed here.

## Keeping this file true

Update it in the same change that adds, moves, or removes a capability. A row that says `built` is a claim that someone ran it. If a capability's state is unknown, say `unknown` rather than guessing — the value of this file is that its rows can be trusted.
