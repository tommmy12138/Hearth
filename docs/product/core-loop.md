# Hearth Core Loop

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation  
**Authority:** Source of truth for **stage-level loop behavior** — what the user is doing at each stage, what data moves, and what must not happen. The five-stage summary itself is owned by `docs/PRODUCT.md`; this file expands it. It does not decide which surface hosts what or what is currently built. Built state is recorded in `docs/FEATURE-MAP.md` and verified code.
**Applies to:** Product design, UX, navigation, state management, data modeling, AI behavior, testing, and feature prioritization  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-08-16

> **Scope note, 2026-08-16.** This loop is Hearth's first and best-developed domain, not the whole of Hearth. `docs/VISION.md` defines Hearth as a persistent personal life intelligence; the loop below is one of the things that intelligence is for. Nothing in this document is superseded — every stage stands exactly as written. What changed is that "a feature must support one of these stages" is no longer the only test a capability can pass.

---

## Legacy reference standard

The existing Hearth prototype and prior approved designs are evidence of product learning, not a design ceiling.

For every legacy pattern, the responsible agent must determine whether to:

- preserve it because it remains the best solution
- improve it while preserving the validated user outcome
- merge it into a clearer system
- replace it with a better native iOS pattern
- defer it with explicit approval
- reject it with a documented reason
- classify it as an obsolete duplicate

Legacy behavior must not be followed rigidly when a better solution improves:

- product clarity
- emotional safety
- accessibility
- native iOS behavior
- maintainability
- privacy
- performance
- information architecture
- visual coherence
- long-term product quality

At the same time, no validated product capability may disappear silently.

The requirement is to preserve validated value, not legacy implementation or appearance.

---

## 1. Purpose of this document

This document defines Hearth’s core behavioral loop.

It explains:

- what the user is trying to accomplish
- what Hearth does at each stage
- what decisions belong to the user
- what data is created or updated
- how the stages connect
- what counts as successful completion
- where AI may assist
- what failure and recovery behavior must exist
- how supporting features should connect to the core product

This is not a screen specification.

It defines product behavior that may be expressed through different layouts or implementations.

---

## 2. Core loop summary

Hearth’s core loop is:

1. **Notice** — life creates a signal; the user captures it before it disappears
2. **Hold** — Hearth takes custody of it so the user stops rehearsing it
3. **Surface** — Hearth brings a small number of people and opportunities forward, with honest reasons
4. **Show Up** — Hearth reduces the friction between caring and doing, then stays out of the human part
5. **Remember** — a quiet, optional chance to close the loop

A shorter user-facing interpretation is:

> Notice what matters. Let Hearth hold it. Receive it when the moment is right. Show up in real life. Keep what is worth remembering.

The loop should help the user move from care as an intention to care as a real action, while carrying less of it in their head at every step.

**Hold is the stage that makes the rest possible.** It is the product's core value and the reason the other stages do not feel like a task list: once something is in Hearth, the user is released from mentally rehearsing it. Any change that weakens the user's trust that Hearth is holding things accurately damages the whole loop.

### Learn is a direction, not a stage

Over time, what the user keeps and passes on should make Hearth more timely and require less effort from them: correcting how often someone appears, marking a reason as stale, retrieving the one relevant detail rather than a history.

This is deliberately not a sixth stage:

- Stages are things the **user** does. Learning is something the **system** does.
- **None of it is built.** As of this revision there is no per-person frequency control, no reason feedback, no adaptive timing, and no contextual retrieval. Category cadence is a fixed constant.
- It carries an unresolved product decision: adaptive per-person frequency means storing a per-person judgment. Hearth's principles forbid hidden relationship scores. Whether learned per-person state is meaningfully different from a score must be decided, and reflected in `docs/architecture/privacy.md` and the data model, **before** any of it is built.

Do not implement any Learn capability without an explicit owner decision recorded in `docs/DECISIONS.md`.

### Mapping to the detailed stages below

Part I specifies stage behavior at a finer grain than the five-stage summary. The mapping is:

| Loop stage | Detailed sections |
|---|---|
| Notice | §4a (capture) |
| Hold | §4b (custody) |
| Surface | Stage 1: Notice · Stage 2: Understand |
| Show Up | Stage 3: Choose · Stage 4: Plan · Stage 5: Show up |
| Remember | Stage 6: Remember |
| *(direction)* | Stage 7: Learn gently — unbuilt; see above |

The detailed sections retain their original names and numbering. Where "Notice" appears in Part I it means *Hearth surfacing something to the user*, which the summary calls **Surface**. The user-facing capture stage is specified in §4a.

---

## 3. Loop principles

The core loop must remain:

- user-directed
- emotionally safe
- understandable
- low-friction
- grounded in known context
- flexible
- reversible where practical
- private by default
- useful without requiring perfect data
- functional when an AI service is temporarily unavailable
- meaningfully strengthened by AI without being controlled by it
- integrated with Contacts, Calendar, Photos, video, and groups while preserving permission choice

The loop must not:

- turn people into overdue tasks
- pressure the user to act
- rank human worth
- assume more contact is always better
- hide why a recommendation appeared
- require all integrations
- punish dismissal
- create artificial urgency
- treat planning as the same as caring
- treat completion as the end of a relationship

---

# Part I — Stage behavior

> Sections 4a and 4b specify the capture and custody stages. Sections 4 through 10 retain their original names; see the mapping table in §2.

## 4a. Notice: capturing a signal

### User need

Something happens in life that the user does not want to lose: a detail someone mentioned, a date approaching, a promise just made, a person who came to mind. The window to record it is short, and the cost of recording it must be lower than the cost of trying to remember it.

### Hearth’s role

Hearth must accept a signal in whatever form it arrives, with as little structure as possible:

- spoken naturally, without a required format
- typed as a fragment
- captured from outside the app, at the moment of the thought
- entered as an important date
- entered as a small personal detail
- offered by Contacts or Calendar, with permission, to reduce manual entry

Hearth may interpret an unstructured capture into a proposed memory, person, date, or follow-up.

### Product rule

**Nothing captured through voice or interpretation is saved until the user has seen it and approved it.** Where a single capture produces several proposals — a memory, a new person, a follow-up — each is approved separately. Declining one must not discard the others.

Interpretation must never present a guess as a fact. If Hearth is unsure who a capture is about, it asks rather than assigning.

### User control

The user may edit the text, change where it is saved, approve part of it, or discard it entirely. Discarding must be a plain, unpunished option, and must not require confirmation.

### Data created or updated

- a memory, detail, date, or follow-up, only after approval
- provenance: how the signal arrived and what produced the interpretation

### Success condition

The user has set something down and trusts that it is held.

### Failure risks

- capture takes long enough that the user gives up
- interpretation silently saves something the user did not mean
- a capture is attributed to the wrong person
- the user cannot tell what was saved or where it went
- requiring structure at the moment of the thought

### Required recovery

The user must be able to find, edit, move, and delete anything captured. If interpretation is unavailable or fails, plain typed capture must still work.

---

## 4b. Hold: custody without demand

### User need

The user needs to stop rehearsing. Once something is in Hearth, keeping it in mind should no longer be their job.

This is the stage that earns the product's promise. It is also the stage with no interface of its own — it is experienced as an absence of worry, and it succeeds when the user does not think about it.

### Hearth’s role

Hearth holds the people, details, dates, intentions, plans, and memories the user has entrusted to it:

- accurately, without silent loss or alteration
- durably, surviving relaunch, interruption, and update
- privately, on the user's device
- portably, so the user can take a copy without an account
- **without demand** — held things do not accumulate as a visible backlog, do not age into overdue items, and do not generate pressure by existing

### Product rule

**Holding must never become a queue.** An intention the user is not ready to act on must be able to sit indefinitely without becoming a source of guilt. Hearth may let an unacted intention fade quietly rather than let it harden into a debt.

Hearth must not require the user to organize what they have set down. Structure is Hearth's job, not the user's.

### User control

Everything held is inspectable, editable, and removable. Removing a person offers a distinction between stepping back (reversible, memories preserved) and deleting (a genuine cascade).

### Data created or updated

The person record, memories, details, important dates, plans, and follow-ups — plus their persistence and backup representations.

### Success condition

The user stops carrying it, and finds it intact when it matters.

### Failure risks

- data loss, silent truncation, or corruption on restore
- held items presented as a growing list of outstanding work
- items aging into overdue or turning red
- the user unable to tell whether something was saved
- requiring an account or network to keep something

### Required recovery

Persistence failures must be visible and non-destructive: never overwrite good data with a failed write, and always leave the user a path back to a known-good state. Backup and restore must validate before replacing, and roll back cleanly on failure.

---

## 4. Stage 1: Notice

### User need

The user needs help recognizing which person, promise, moment, or relationship context may deserve attention.

The user may care deeply and still not have the room to hold it in mind at the moment it would matter.

### Hearth’s role

Hearth may surface a person or moment based on:

- an explicit user-created reminder
- an unfinished promise
- an important date
- a planned follow-up
- a user-confirmed life event
- a meaningful gap in recorded contact
- recent reflection
- calendar context
- a saved note
- a pattern previously accepted by the user

### Hearth must show

When practical, Hearth should explain why the item was surfaced.

Examples:

- “You wanted to check in after her interview.”
- “His birthday is next week.”
- “You planned to make time this weekend.”
- “It has been a while since you recorded time together.”

### User control

The user may:

- open the suggestion
- dismiss it
- defer it
- mark the context inaccurate
- choose another person
- ignore the suggestion entirely

### Data created or updated

Potential updates include:

- recommendation impression
- recommendation reason
- dismissal
- deferral
- correction
- user-selected person
- confidence or usefulness feedback

### Success condition

The user understands why something may matter and can decide whether to continue.

### Failure risks

- opaque recommendation
- incorrect context
- too many suggestions
- guilt-heavy language
- repetitive surfacing
- surfacing an unsafe or unwanted relationship
- overreliance on contact frequency

### Required recovery

The user must be able to dismiss, correct, mute, or remove a relationship from future suggestions.

---

## 5. Stage 2: Understand

### User need

The user needs enough context to make a thoughtful decision without searching through scattered information.

### Hearth’s role

Hearth may present:

- the reason for the suggestion
- recent relevant history
- explicit promises
- upcoming dates
- user-authored notes
- recent plans
- prior reflections
- relevant preferences
- sensitive context the user previously chose to save

### Product rule

Only context relevant to the current decision should be shown by default.

Do not overload the user with a complete relationship history.

### User control

The user may:

- inspect more context
- edit inaccurate information
- remove irrelevant context
- continue without reviewing details
- leave the flow

### Data created or updated

Potential updates include:

- corrected context
- deleted note
- confirmed information
- viewed context
- selected reason

### Success condition

The user understands enough to make their own decision.

### Failure risks

- information overload
- private details exposed unnecessarily
- inference shown as fact
- irrelevant context
- AI-generated summaries that distort meaning
- hidden source of recommendation

### Required recovery

The original source should remain accessible when AI summarizes user-authored information.

The user must be able to correct or reject the context.

---

## 6. Stage 3: Choose

### User need

The user decides whether this is the right person and moment, and whether they want to act.

### Hearth’s role

Hearth should make the choice simple and emotionally neutral.

Primary choices may include:

- show up — leading to a choice between reaching out and making time together
- not this week
- remind me later
- choose someone else

### Product rule

A negative choice is not rejection.

“Not this week” means only that the user is not choosing this action now.

It must not:

- reduce a score
- trigger guilt
- mark the relationship as unimportant
- require justification
- create punitive reminders

### Focused-card interaction

When using the approved focused-person-card pattern:

- one person is presented at a time
- swipe right means the user wants to show up, and opens the choice between reaching out and making time together — it does not create a plan directly (`docs/DECISIONS.md`, 2026-07-20)
- swipe left means “not this week”
- equivalent accessible controls must be available
- the interaction must not visually imply dating-app rejection
- accidental decisions should be reversible where practical

### Data created or updated

Potential updates include:

- chosen person
- skipped person
- deferral
- immediate-action selection
- undo state
- recommendation feedback

### Success condition

The user makes a clear, voluntary decision.

### Failure risks

- unclear swipe meaning
- gesture-only interaction
- accidental commitment
- emotionally harsh dismissal
- hidden consequence
- too many decisions in one screen

### Required recovery

The user should be able to undo a recent choice when practical.

---

## 7. Stage 4: Plan

### User need

The user needs to translate intention into a realistic next step.

### Hearth’s role

Hearth helps define:

- what the user wants to do
- when they intend to do it
- whether a reminder would help
- whether the action involves one person or a group
- any context needed to follow through

### Planning principle

The plan should be lightweight.

The user should not need to complete a long form to express a simple intention.

### Plan structure

A plan may include:

- person or people
- action
- timing
- reminder
- reason
- optional note
- optional calendar connection
- source of plan
- status

### Example actions

- call
- send a message
- invite to spend time
- follow up
- help with something
- remember an important date
- plan a group activity
- write a note
- visit

The system must not force all plans into predefined categories.

### User control

The user may:

- choose a suggested action
- write their own action
- choose no date
- create a reminder
- skip a reminder
- change the person
- cancel
- save a partial plan if supported

### Data created or updated

Potential updates include:

- TendingPlan
- Commitment
- Reminder
- calendar event
- plan reason
- plan source
- optional note

### Success condition

The user has a clear and realistic next action, or intentionally chooses not to create one.

### Failure risks

- overcomplicated forms
- forced scheduling
- hidden calendar writes
- duplicate plans
- reminders created without consent
- ambiguous save state
- loss of entered information
- plan detached from the relevant person

### Required recovery

The user must be able to edit, cancel, or delete a plan.

Failed reminder or calendar creation must not silently discard the plan.

---

## 8. Stage 5: Show up

### User need

The user carries out the intended action in real life.

### Hearth’s role

Hearth should support the action without getting in the way.

Support may include:

- a timely reminder
- relevant context
- a prepared but editable message idea
- directions to the planned action
- quick access to call or message
- calendar context
- the ability to mark the plan complete
- the ability to reschedule

### Product rule

Hearth should not imply that tapping “complete” is the meaningful act.

The real-world action is the value.

### Immediate action

For some plans, the user may choose “reach out now.”

Hearth may provide:

- call action
- message action
- voice-note preparation
- a user-reviewed message draft

Hearth must not send meaningful communication without explicit approval.

### Data created or updated

Potential updates include:

- action started
- reminder delivered
- plan rescheduled
- plan completed
- plan dismissed
- external action initiated
- completion time

### Success condition

The user follows through, intentionally reschedules, or consciously decides not to proceed.

### Failure risks

- notification pressure
- accidental communication
- completion logged without action
- app interruption
- external app failure
- duplicate reminders
- unclear rescheduling
- inaccessible quick actions

### Required recovery

The user should be able to:

- reschedule
- dismiss
- mark not completed
- correct an accidental completion
- retry an external action
- continue without external integration

---

## 9. Stage 6: Remember

### User need

The user may want to preserve what happened, what mattered, and what may be important later—not only as a single reflection, but as part of an enduring Individual Memory Book, Group Memory, or Shared Chapter.

### Hearth’s role

Hearth may invite a lightweight reflection.

Possible prompts:

- “Anything worth remembering?”
- “How did it go?”
- “Is there something you want to carry forward?”
- “Add a photo or note.”

### Reflection must be optional

The user must not be required to document every interaction.

No interaction should feel incomplete because the user chose not to record it.

### Memory types and destinations

The user may save:

- a short reflection
- a meaningful detail
- a promise
- a future follow-up
- a photo
- a video
- a preference
- an important date
- an Individual Memory Book entry
- a Group Memory
- a Shared Chapter association
- no record

Every saved memory must use one authoritative memory system and appear consistently in the relevant person profile, Individual Memory Book, Tales surface, group, or chapter.

### Data created or updated

Potential updates include:

- Reflection
- Memory
- Interaction
- new Commitment
- updated relationship context
- media attachment
- follow-up intention

### Success condition

The user preserves useful context without feeling required to create a dossier.

### Failure risks

- overprompting
- forced sentimentality
- privacy overreach
- excessive fields
- unclear media handling
- AI rewriting the user’s meaning
- saving sensitive content unintentionally
- turning every interaction into documentation work

### Required recovery

The user must be able to edit or delete saved reflections and memories.

Media failure must not erase written reflection.

---

## 10. Stage 7: Learn gently

> **Not a stage, and not built.** Learning is a direction the product may grow in, not something the user does; see §2, *Learn is a direction, not a stage*. As of this revision no part of this section is implemented: there is no per-person frequency control, no reason feedback, no adaptive timing, and no contextual retrieval. It also carries an unresolved question — whether learned per-person state is meaningfully different from the relationship scores Hearth forbids.
>
> Read everything below as **constraints on a future build, not a specification to implement**. Do not build any of it without an explicit owner decision recorded in `docs/DECISIONS.md`. The "Hearth must not learn" list applies today regardless.

### User need

Over time, the user benefits when Hearth becomes more relevant without becoming invasive or overconfident.

### Hearth’s role

Hearth may improve future support using:

- explicit user feedback
- accepted and dismissed suggestions
- completed plans
- corrected context
- saved preferences
- repeated user choices
- user-authored reflections
- relationship-specific patterns

### Learning principle

Explicit signals are stronger than inferred signals.

Use this priority:

1. direct user instruction
2. user correction
3. explicit saved information
4. completed or dismissed behavior
5. repeated pattern
6. cautious inference

### Hearth must not learn

Hearth must not infer or store unsupported claims about:

- emotional value
- relationship health
- another person’s intentions
- safety
- compatibility
- obligation
- moral priority

### Data created or updated

Potential updates include:

- recommendation preference
- suppressed reason
- preferred action type
- reminder preference
- confidence adjustment
- relationship-specific pattern
- user correction history

### Success condition

Future suggestions become more relevant and less repetitive while remaining understandable and editable.

### Failure risks

- hidden profiling
- overfitting
- feedback loops
- repeated wrong inference
- unexplained personalization
- sensitive remote processing
- using engagement as a proxy for care

### Required recovery

The user must be able to:

- correct context
- reset or remove learned behavior where practical
- disable AI-supported recommendations
- understand why a suggestion appeared
- remove a person from recommendation logic

---


## Behavioral outcome over legacy flow

The loop defines the intended behavioral outcome — the five stages of §2, expressed through the finer-grained sections mapped there.

It does not require the rebuild to preserve:

- the current number of screens
- current screen order
- current card layout
- current navigation structure
- current transitions
- current field arrangement
- current feature grouping

A redesigned flow is preferred when it reduces friction, improves comprehension, or creates a more native iOS experience while preserving the loop’s meaning and safeguards.

---

# Part II — Loop entry points

## 11. Primary entry points

The core loop may begin from:

### Hearth

The reflective home area may surface:

- recent memories
- resurfaced memories
- unfinished intentions
- upcoming meaningful dates
- weekly reflection
- Hearth Gathering
- context worth remembering
- entry points into Tales and relevant Memory Books

### Tending

The action-oriented area may surface:

- focused recommendations
- current plans
- reminders
- people selected for the week
- immediate actions

### My Folks and person profile

My Folks and a person profile may begin the loop through:

- opening the person’s Individual Memory Book
- plan something
- reach out now
- add a reminder
- save a note
- review history
- record a memory
- view shared chapters or group associations

### Notification

A notification may open directly to:

- a specific plan
- a reminder
- an upcoming event
- a follow-up
- an incomplete intention

### Contacts, Calendar, Photos, and integration context

Planned integrations may surface:

- relevant upcoming events
- open time
- recent shared plans
- an event requiring follow-up

Each user’s permission to connect an integration remains optional. The capabilities themselves are part of the intended Hearth product and must have defined connected, denied, limited, revoked, and unavailable states.

---

## 12. Weekly planning loop

The weekly planning experience is one structured expression of the core loop.

Recommended sequence:

1. Arrive
2. Look back
3. Notice people or intentions
4. Choose who to tend
5. Plan forward
6. Review the coming week
7. Finish with a calm affirmation

The experience may be called **Hearth Gathering**.

Avoid calling it a “weekly ritual” unless explicitly approved.

### Product purpose

Hearth Gathering helps the user pause, remember, and make room for the coming week.

It is not a performance review.

### Required behavior

- last week may be reviewed without judgment
- unfinished plans may be rescheduled, dismissed, or carried forward
- one focused person card may appear at a time
- swipe left means “not this week”
- swipe right means plan
- accessible buttons must provide equivalent actions
- group planning must be available without replacing individual care
- Calendar-assisted planning is a planned capability, while connection remains the user’s choice
- completion may show a warm full-screen affirmation
- the user must be able to exit without completing every step

---

# Part III — Memory, people, and connected-system continuity

## 13. Cross-surface continuity

The same person, plan, memory, promise, group, and chapter must remain coherent across:

- Hearth
- Tending
- My Folks
- person profiles
- Individual Memory Books
- Tales
- Hearth Gathering
- You settings and integration controls

These surfaces may present different views of the same underlying entities.

They must not create duplicate or contradictory records.

## 14. Memory loop

Memory is not only the final step after an action.

It also feeds future Notice and Understand stages.

The memory loop is:

1. Capture or import user-approved context.
2. Associate it with the correct person, people, group, or chapter.
3. Preserve the original source.
4. Organize it for retrieval.
5. Surface it when relevant.
6. Allow correction, editing, deletion, and reclassification.
7. Use it cautiously to improve future suggestions.

AI may assist with organization, extraction, summaries, and retrieval, but must preserve source traceability.

## 15. Connected context loop

Contacts, Calendar, Photos, video, and other approved sources reduce the burden of manual entry.

For every connected source, define:

- permission timing
- exact data read
- exact data written
- retention
- local versus remote processing
- matching to Hearth entities
- duplicate handling
- correction
- revocation
- failure behavior

---

# Part IV — Core entities and state

## 16. Core product entities

The loop will likely depend on these enduring concepts:

### Person

A person the user intentionally chooses to include in Hearth.

### RelationshipContext

User-approved information that helps Hearth support the relationship.

### Recommendation

A temporary suggestion with a reason, source, and status.

### TendingPlan

A user-created intention to take a specific action.

### Commitment

A promise or follow-up the user wants to remember.

### Reminder

A scheduled prompt tied to a user intention.

### Interaction

A recorded real-world moment or action.

### Reflection

A user-authored interpretation of what happened.

### Memory

A durable detail, story, media item, or moment worth keeping.

### Individual Memory Book

The person-centered, durable collection of memories, promises, plans, reflections, dates, media, and relevant relationship context associated with one person.

### Tales

The broader memory library that supports People’s Books, Recent Memories, Group Memories, Shared Chapters, search, rediscovery, and resurfacing.

### Shared Chapter

A meaningful grouping or continuity structure that connects memories across people, time, or a shared experience.

### Group

A user-defined set of meaningful people used for group plans, Group Memories, and Shared Chapters.

### Group Memory

A memory associated with more than one person or a meaningful group.

### RecommendationFeedback

A user signal such as accept, dismiss, defer, correct, or mute.

This document does not define technical schemas.

It defines the conceptual role of each entity.

---

## 17. State model

Every core-loop feature must define:

- initial state
- loading state
- ready state
- empty state
- partial state
- success state
- failure state
- interrupted state
- stale state
- denied-permission state
- offline state where relevant

Every state must define:

- what the user sees
- what actions are available
- what data is authoritative
- what may be retried
- what is preserved
- what happens next

No feature specification is complete if it describes only the happy path.

---

## 18. State transition rules

### Recommendations

Possible states:

- generated
- shown
- opened
- accepted
- dismissed
- deferred
- corrected
- muted
- expired

### Plans

Possible states:

- draft
- scheduled
- active
- completed
- rescheduled
- canceled
- missed
- archived

Avoid using “failed” as a moral label for user behavior.

### Reflections

Possible states:

- not offered
- offered
- skipped
- draft
- saved
- edited
- deleted

### Reminders

Possible states:

- not requested
- permission required
- scheduled
- delivered
- dismissed
- rescheduled
- canceled
- failed technically

User choice and technical failure must remain distinct.

---

# Part V — AI and logic boundaries

## 19. Deterministic safeguards beneath AI

Use deterministic logic when the rule is clear.

Examples:

- explicit reminder due
- birthday approaching
- promise follow-up date reached
- user selected a person
- plan scheduled for today
- permission denied
- duplicate plan detected

Use AI where it adds clear value to Hearth’s intended memory, context, recommendation, preparation, and reflection experiences.

The product should not replace intended AI value with simplistic rules merely to avoid implementation complexity.

Examples:

- summarizing relevant context
- suggesting an editable action
- identifying possible themes across user-authored notes
- generating a cautious conversational preparation
- reducing effort in reflection organization

AI must not replace a clear rule with an opaque judgment.

---

## 20. Recommendation logic principles

Recommendation logic may consider:

- explicit user intention
- time-sensitive events
- promises
- unfinished plans
- user-defined importance
- recent interaction history
- prior dismissals
- relationship-specific preferences
- user availability
- feedback

Recommendation logic must not assume:

- longest silence always wins
- most frequent contact is healthiest
- family always takes priority
- every missed plan should return
- every important event requires contact
- accepted suggestions prove emotional value
- dismissed suggestions mean the person is unimportant

Every recommendation must carry:

- reason
- source
- timestamp
- confidence or certainty class where relevant
- dismissal behavior
- expiry behavior

---

## 21. Feedback loop

User feedback should improve future recommendations.

Supported feedback may include:

- plan
- reach out now
- not this week
- remind later
- not relevant
- wrong information
- do not suggest this reason again
- do not surface this person
- prefer a different kind of action

Feedback must not be hidden.

The user should understand what changed when giving corrective feedback.

---

# Part VI — UI and interaction requirements

## 22. UI hierarchy

The UI should clearly distinguish:

1. Why this matters
2. Who it concerns
3. What the user can choose
4. What will happen next
5. What is optional

The main decision should be visually dominant.

Secondary context should remain available without overwhelming the screen.

---

## 23. Focused decision design

When the user is making a relationship-care decision:

- show one primary decision at a time
- avoid dense lists of people competing for attention
- avoid overdue counters
- avoid ranking numbers
- avoid red urgency unless genuine urgency exists
- preserve an obvious exit
- preserve accessible alternatives to gesture
- make consequences clear

---

## 24. Confirmation behavior

Confirmations should be used when:

- data may be deleted
- communication may be sent
- permissions are requested
- an external event may be created
- a plan may be canceled with meaningful consequences
- an irreversible action occurs

Do not add confirmations to ordinary reversible choices.

After saving a plan or memory, the user should receive clear but calm confirmation.

---

## 25. Completion behavior

Completion should acknowledge follow-through without gamification.

Allowed:

- quiet affirmation
- transition into reflection
- updated plan state
- meaningful summary
- return to Tending or Hearth

Avoid:

- points
- streaks
- confetti
- exaggerated praise
- completion counts
- leaderboards
- “relationship closed” language

A full-screen affirmation may be used when it is calm, brief, dismissible, and appropriate.

---

# Part VII — Failure, recovery, and interruption

## 26. Interruption principles

The user may leave at any point.

Where practical:

- entered plan details should not be lost
- saved state should be clear
- partially completed flows should resume safely
- repeated submissions should not create duplicates
- app backgrounding should not corrupt state
- navigation should restore sensibly

---

## 27. Technical failure principles

When a technical operation fails:

- distinguish technical failure from user choice
- preserve user-entered information
- explain what failed
- provide a retry when appropriate
- offer a non-integrated fallback
- avoid false success
- avoid duplicate actions on retry

Examples:

- calendar event fails, but plan remains saved
- reminder scheduling fails, but user can retry
- photo upload fails, but written memory remains
- AI suggestion fails, but manual planning and previously saved context remain available

---

## 28. Empty-state principles

An empty state should help the user move forward without implying failure.

Examples:

- no people added
- no plans this week
- no saved memories
- no recommendation available
- no calendar access
- no recent activity

Every empty state should define:

- why the state may exist
- whether action is needed
- the primary next step
- an option to continue without optional data

---

# Part VIII — Measurement and quality

## 29. Core-loop success measures

Useful measures may include:

- recommendation accepted
- recommendation dismissed
- plan created
- plan completed
- plan rescheduled
- reminder useful
- reflection saved
- promise followed up
- user correction made
- suggestion relevance
- user trust
- reduced repetitive recommendations
- meaningful real-world action reported

Measures must not be interpreted as proof of relationship quality.

---

## 30. Core-loop quality criteria

The loop is healthy when:

- the user understands why something appears
- the user can decline without pressure
- planning is lightweight
- reminders are intentional
- follow-through is supported
- reflection is optional
- future suggestions improve
- private data remains controlled
- accessibility is preserved
- permission denial does not destroy unrelated core value
- temporary integration or AI-service failure has a safe fallback
- AI, Contacts, Calendar, Photos, video, groups, Memory Books, and Tales work coherently when enabled

The loop is unhealthy when:

- users feel judged
- recommendations feel random
- the same people repeat without reason
- plans become a backlog
- notifications create anxiety
- the app rewards quantity
- the user cannot correct context
- the product requires too much documentation
- AI appears more certain than the evidence

---

## 31. Core-loop feature review

Every feature touching the loop must answer:

1. Which stage does it support?
2. What user decision does it enable?
3. What data does it read?
4. What data does it write?
5. Who owns that state?
6. What is the success condition?
7. What are the failure states?
8. How does the user recover?
9. What role does AI play, and what deterministic safeguards or fallback are required?
10. What happens when the user declines or revokes permission for a planned integration?
11. What is the accessible interaction?
12. What happens if the user declines?
13. How does it affect future recommendations?
14. Does it create pressure or guilt?
15. Does it preserve Hearth’s language and emotional character?

If these are unresolved, implementation is not ready.

---

## 32. Document relationships

This document governs behavior.

Related documents govern:

- `vision.md` — why Hearth exists
- `principles.md` — enduring product rules
- `product-language.md` — approved terminology and tone
- `v1-scope.md` — what is included in the first release
- `non-goals.md` — what Hearth intentionally does not become
- experience documentation — exact UI, components, motion, and accessibility
- architecture documentation — technical implementation and state ownership
- feature specifications — detailed behavior and acceptance criteria

When a feature specification conflicts with this core loop, the conflict must be resolved before implementation.

---

## 33. Final core-loop statement

> Hearth lets the user set down what matters, holds it accurately and without demand, brings it back at a moment when acting is possible, makes the next human action easier, and keeps what is worth remembering.

Every major product feature should make this loop clearer, safer, more useful, or more meaningful — and should leave the user carrying less than they were before.
