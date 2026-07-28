# Hearth Product Language

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation  
**Authority:** Product-language source of truth  
**Applies to:** UI copy, onboarding, navigation, notifications, reminders, errors, confirmations, AI output, accessibility labels, marketing-adjacent product copy, and feature specifications  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-17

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

This document defines how Hearth speaks.

It exists to ensure that every part of the product feels like one coherent system.

It governs:

- terminology
- tone
- sentence style
- button labels
- headings
- helper text
- notifications
- reminders
- empty states
- confirmations
- errors
- permission explanations
- AI-generated language
- accessibility labels
- prohibited language
- naming decisions

Product language is not decorative.

It shapes how users understand Hearth, how much pressure they feel, whether they trust the product, and whether relationships feel human or mechanical.

---

## 2. Core language principle

Hearth should sound like a thoughtful, calm companion that helps the user notice what matters.

It should not sound like:

- a productivity coach
- a therapist
- a CRM
- a social network
- a motivational speaker
- a sales tool
- a judgmental parent
- a robotic assistant
- an overly sentimental friend
- an all-knowing AI

The tone should be:

- warm
- clear
- concise
- grounded
- respectful
- emotionally intelligent
- nonjudgmental
- honest about uncertainty
- useful without becoming clinical

---

## 3. Voice characteristics

### Warm, not sentimental

Good:

- “You wanted to check in after her appointment.”
- “A small moment may mean a lot here.”
- “Anything worth remembering?”

Avoid:

- “Your heart knows what to do.”
- “Love is calling.”
- “Cherish every precious soul.”
- “Your bond deserves better.”

### Calm, not passive

Good:

- “Plan something small.”
- “Reach out now.”
- “Remind me later.”

Avoid:

- “Whenever you maybe feel ready, perhaps consider reaching out.”
- “You could possibly think about doing something someday.”

### Clear, not clinical

Good:

- “Add someone who matters to you.”
- “Choose when you want to be reminded.”

Avoid:

- “Create a relationship entity.”
- “Configure reminder cadence.”
- “Select a contact record.”

### Honest, not authoritative

Good:

- “It may have been a while since you caught up.”
- “This could be a good week to reconnect.”

Avoid:

- “This relationship needs attention.”
- “Hearth knows who matters most.”
- “You should contact her today.”

### Encouraging, not congratulatory

Good:

- “You made room for someone who matters.”
- “Your plan is set.”

Avoid:

- “Amazing job!”
- “You crushed it!”
- “Relationship goal completed!”
- “You’re on fire!”

---

## 4. Sentence style

Prefer:

- short sentences
- natural phrasing
- active voice
- familiar words
- one clear idea at a time
- direct verbs
- specific context
- contractions when natural
- second person where helpful

Avoid:

- long explanatory paragraphs in the interface
- jargon
- corporate phrasing
- vague inspirational language
- excessive metaphor
- overuse of exclamation marks
- unnecessary capitalization
- passive voice
- AI-sounding filler

### Punctuation

Use periods more often than exclamation marks.

Exclamation marks should be rare.

Do not use multiple exclamation marks.

Avoid ellipses unless they indicate an intentional pause in user-authored or highly specific conversational copy.

### Capitalization

Use sentence case for:

- buttons
- headings
- labels
- menu items
- settings
- notifications

Use title case only for proper names and approved product names.

---

## 5. Approved product terms

### Hearth

The product name.

Use as a proper noun.

Do not turn Hearth into a verb unless explicitly approved.

Good:

- “Open Hearth.”
- “Hearth helps you remember what matters.”

Avoid:

- “Hearth your relationships.”
- “Start hearthing.”

### Tending

The action-oriented product area where users notice, choose, plan, and follow through.

Use when referring to intentional relationship care.

Good:

- “Tending”
- “Your tending plans”
- “Choose who to tend this week”

Avoid:

- “Relationship maintenance”
- “Contact management”
- “Follow-up queue”
- “Relationship tasks”

### Hearth Gathering

The approved name for the weekly look-back and plan-forward experience.

Use:

- “Hearth Gathering”

Avoid:

- “Hearth Evening”
- “Weekly ritual”
- “Relationship review”
- “Weekly relationship planning session”

### Individual Memory Book

The approved term for the person-centered memory experience associated with one important person.

Use:

- “Memory Book”
- “Open Maya’s Memory Book”
- “Add to Memory Book”

Avoid:

- “interaction log”
- “relationship record”
- “contact history”

### Tales

The approved name for Hearth’s broader memory library.

Tales may contain:

- People’s Books
- Recent Memories
- Group Memories
- Shared Chapters
- resurfaced moments

Use “Tales” as a proper product-area name. Do not replace it casually with “Library,” “Feed,” or “Archive.”

### Group Memory

The approved term for a memory associated with more than one person or a meaningful group.

Use:

- “Group Memory”

Avoid:

- “Circle Book”
- “Shared CRM note”
- “Group log”

### Shared Chapter

The approved term for a meaningful continuity structure connecting memories across people, time, or a shared experience.

Use:

- “Shared Chapter”
- “Add to this chapter”
- “Memories in this chapter”

Avoid:

- “content collection”
- “shared record”
- “relationship folder”

### My Folks

The approved name for the people-centered area containing intentionally chosen people, profiles, and Individual Memory Books.

### Not this week

The approved meaning for declining a weekly suggestion.

Use:

- “Not this week”

Avoid:

- “Reject”
- “Skip person”
- “Decline relationship”
- “Not important”
- “Ignore”

### Show up

A core product phrase meaning to be present, thoughtful, and timely.

Use naturally.

Good:

- “A simple way to show up.”
- “Hearth gives you room to show up.”

Avoid overusing it in every screen.

### Carry, hold, room

The vocabulary of Hearth's positioning: Hearth carries the mental load so the user has room to show up. These words describe **what Hearth does for the user**, and they belong mainly in positioning, onboarding, and empty states — not scattered through the interface.

Good:

- “Hearth will hold this gently.”
- “You don’t have to carry all of it.”
- “Room to show up.”
- “Set it down here.”

Avoid:

- using “carry” or “hold” as button labels
- describing the user as burdened in ordinary in-app copy
- any phrasing that makes the user, rather than life, the source of the load

The full rule is in `docs/COPY.md` under *Name the Load, Never Assign the Blame*.

### Capacity

Use when a user declines, defers, or lets something go. The framing is always that capacity varies, never that willingness failed.

Good:

- “Some weeks are full. This one can stay light.”
- “Not this week.”

Avoid:

- “Maybe next time you’ll have more time.”
- “Try to make room for Ali soon.”
- any phrasing that treats a pass as a postponed obligation

### Remember

Use for preserving context, memories, promises, and reflection.

Good:

- “Anything worth remembering?”
- “Save this memory.”

Avoid:

- “Log interaction”
- “Record contact event”
- “Capture relationship data”

### Plan

Use for a concrete future intention.

Good:

- “Make a plan.”
- “Plan something small.”

Avoid:

- “Create task”
- “Add relationship action item”

### Reach out now

Approved for immediate action.

Use:

- “Reach out now”

Avoid:

- “Execute outreach”
- “Contact immediately”
- “Take action”

---

## 6. Words and phrases to avoid

Avoid these unless required in internal technical documentation:

- overdue
- failed relationship
- neglected
- behind
- backlog
- task
- productivity
- score
- rank
- streak
- target
- pipeline
- lead
- contact cadence
- engagement rate
- obligation
- maintain
- optimize relationship
- relationship health score
- priority person
- high-value relationship
- complete relationship
- close relationship task
- relationship performance
- AI knows
- best person to contact
- must
- should, when used as pressure
- urgent, unless genuinely urgent
- last chance
- don’t let this fade
- falling behind
- ignored
- rejected

When a prohibited word appears in legacy copy, replace the underlying framing, not only the word.

---

## 7. Naming rules

A product name should:

- reflect the emotional purpose
- be understandable without explanation
- avoid corporate or technical tone
- avoid gamification
- avoid implying scoring or judgment
- remain concise
- work naturally in sentences

Before creating a new term:

1. Check existing approved vocabulary.
2. Reuse an existing term if possible.
3. Define the exact concept.
4. Explain why a new name is necessary.
5. Check for overlap with current terms.
6. Add the final decision to this document or `decisions.md`.

Do not create poetic names for every minor feature.

---

## 8. Navigation language

Navigation labels should be:

- short
- concrete
- stable
- distinct

Approved primary areas may include:

- Hearth
- Tending
- You

Additional areas require explicit approval.

Avoid navigation labels that describe internal system structure.

Bad:

- Dashboard
- CRM
- Activity feed
- Insights engine
- Relationship analytics

---

## 9. Button language

Buttons should describe the action that will happen.

Good:

- “Make a plan”
- “Reach out now”
- “Save memory”
- “Remind me later”
- “Not this week”
- “Add someone”
- “Review plan”
- “Keep editing”
- “Delete memory”

Avoid:

- “Continue” when the next action is not obvious
- “Submit”
- “Confirm” without context
- “Done” when completion meaning is unclear
- “Yes”
- “No”
- “Proceed”
- “Execute”

Use “Continue” only when the next step is already clear from the screen.

---

## 10. Headings and titles

Headings should orient the user.

Good:

- “Who feels important this week?”
- “What would you like to do?”
- “Anything worth remembering?”
- “Your plan for this week”
- “A look back”

Avoid:

- poetic headings that obscure the task
- technical headings
- moral framing
- excessive fire metaphors

A heading may be warm, but it must remain useful.

---

## 11. Helper text

Helper text should:

- explain why
- explain consequences
- explain optionality
- reduce uncertainty
- remain brief

Good:

- “You can change this later.”
- “Calendar access is optional.”
- “This stays private unless you choose otherwise.”
- “No reminder will be created unless you ask.”

Avoid:

- repeating the heading
- generic reassurance
- legalistic phrasing
- unnecessary emotional language

---

## 12. Recommendation language

A recommendation must distinguish reason from suggestion.

Pattern:

**Context**
- “You wanted to check in after his interview.”

**Suggestion**
- “This may be a good week to reach out.”

Good:

- “Her birthday is next week. You could make a little room for her.”
- “You saved a note to follow up. Want to make a plan?”
- “It has been a while since you recorded time together.”

Avoid:

- “Hearth recommends prioritizing her.”
- “This relationship needs attention.”
- “You should contact him.”
- “She is your highest-priority relationship.”

---

## 13. Uncertainty language

Use language that matches confidence.

### Confirmed

- “You planned to call today.”
- “His birthday is tomorrow.”

### Likely but not certain

- “It may have been a while since you caught up.”
- “This could be a good moment to check in.”

### Suggestion

- “You could send a quick voice note.”
- “Want to make a plan?”

Avoid false certainty.

Do not weaken clear facts with unnecessary uncertainty.

---

## 14. AI language

AI should not speak as an authority.

Avoid:

- “I know what you need.”
- “This is the best choice.”
- “She probably feels neglected.”
- “Your relationship is weakening.”
- “Based on my analysis, you should call.”

Use:

- “Based on the notes you saved…”
- “One possible way to follow up is…”
- “This suggestion may not fit. You can change or dismiss it.”
- “I may be missing context.”

AI-generated text should be:

- editable
- reviewable
- grounded
- labeled when needed
- concise
- free from fabricated emotional claims

---

## 15. Onboarding language

Onboarding should:

- explain the value quickly
- avoid asking for too much
- avoid emotional pressure
- delay permission requests until relevant
- make skipping possible
- use concrete language

Good:

- “Start with one person who matters.”
- “You can add more later.”
- “Choose people from Contacts, or add someone yourself.”
- “Connecting Contacts is your choice.”
- “Hearth works best when it knows a little context, but you stay in control.”

Avoid:

- “Build your relationship network.”
- “Import all your contacts.”
- “Don’t lose the people you love.”
- “Complete your relationship profile.”

---

## 16. Permission language

Before the system permission prompt, explain:

- what access is requested
- why it helps
- whether it is optional
- what happens if the user declines

### Contacts

Good:

- “Choose people from Contacts. Hearth won’t add anyone automatically.”
- “Connecting Contacts is optional. Adding people to Hearth is always your choice.”

### Calendar

Good:

- “Use your calendar to plan around real life.”
- “Connecting Calendar is optional. Hearth still keeps your plans if you decline.”

### Notifications

Good:

- “Get a reminder for plans you create. You can change this anytime.”

### Photos and video

Good:

- “Add a photo or video to this memory.”
- “Hearth only accesses the items you choose.”
- “Your written memory stays saved if the media can’t be added.”

Avoid vague prompts such as:

- “Enable access for the best experience.”
- “Allow permissions to continue.”
- “Hearth needs your data.”

---

## 17. Reminder language

Reminders should reconnect the user with their own intention.

Good:

- “You wanted to call Mom this evening.”
- “A reminder to check in after Daniel’s appointment.”
- “Your plan with Ava is tomorrow.”

Avoid:

- “Don’t forget Mom.”
- “You’re overdue.”
- “Time to maintain this relationship.”
- “You still haven’t contacted Daniel.”

Reminder copy should not imply judgment.

---

## 18. Notification language

Notifications must be:

- specific
- useful
- selective
- understandable without opening the app
- connected to user intent

Good:

- “You planned to check in with Maya today.”
- “Eli’s birthday is tomorrow.”
- “You asked Hearth to remind you this evening.”

Avoid:

- “Someone needs you.”
- “Your relationships are waiting.”
- “Open Hearth now.”
- “Don’t let this connection fade.”

Do not use vague emotional urgency to increase opens.

---

## 19. Empty-state language

Empty states should explain without implying failure.

### No people

Good:

- “Start with one person who matters.”
- “Add someone when you’re ready.”

### No plans

Good:

- “Nothing is planned right now.”
- “You can make a small plan whenever it feels useful.”

### No memories

Good:

- “Memories you save will appear here.”
- “Add something worth remembering.”

### No recommendation

Good:

- “Nothing needs your attention right now.”
- “You can still choose someone from your people.”

Avoid:

- “You have no relationships.”
- “No activity.”
- “Your list is empty.”
- “You’re all caught up,” if it implies relationships are tasks.

---

## 20. Success and confirmation language

Confirm what happened.

Good:

- “Your plan is set.”
- “Memory saved.”
- “Reminder created.”
- “Calendar access turned off.”
- “You made room for someone who matters.”

Avoid exaggerated praise.

Bad:

- “Incredible!”
- “You’re a relationship hero!”
- “Amazing job completing your care goal!”

A full-screen affirmation may be warmer, but it should remain grounded in the actual action.

---

## 21. Reflection language

Reflection should feel optional and lightweight.

Good:

- “Anything worth remembering?”
- “How did it go?”
- “Is there something you want to carry forward?”
- “Add a note, photo, or promise.”

Avoid:

- “Complete your reflection.”
- “Log the interaction.”
- “Rate the relationship.”
- “How successful was this contact?”

---

## 22. Error language

Error messages must:

- say what happened
- preserve user dignity
- explain what was saved
- offer a next step
- avoid blame
- distinguish technical failure from user choice

Pattern:

1. What failed
2. What remains safe
3. What the user can do

Good:

- “The reminder couldn’t be created. Your plan is still saved.”
- “The photo didn’t upload. Your note is safe.”
- “Calendar access is unavailable. You can keep the plan without it.”

Avoid:

- “Invalid action.”
- “User error.”
- “Operation failed.”
- “Something went wrong,” without a useful next step
- “You forgot to…”

---

## 23. Destructive-action language

Destructive actions should name the object and consequence.

Good:

- “Delete this memory?”
- “This removes the note and photo from Hearth.”
- “Remove Daniel from Hearth?”
- “Existing memories will also be deleted.”

Buttons:

- “Delete memory”
- “Keep memory”

Avoid:

- “Are you sure?”
- “Yes”
- “No”
- “Confirm”
- “Delete,” without context

---

## 24. Cancellation and exit language

Use calm, neutral language.

Good:

- “Keep editing”
- “Discard changes”
- “Save draft”
- “Leave without saving”

Avoid:

- “Abandon”
- “Quit”
- “Give up”
- “Cancel plan,” when it could be confused with canceling the real-world event

Be precise about whether the user is canceling:

- editing
- a Hearth plan
- a calendar event
- a reminder
- the real-world activity

---

## 25. Accessibility labels

Accessibility labels must describe:

- the object
- the action
- the current state
- the consequence where relevant

For focused cards:

Good:

- “Plan something with Maya”
- “Not this week for Maya”
- “More context about Maya”

Avoid:

- “Swipe right”
- “Reject”
- “Button”
- unlabeled icon names

Do not rely on visible decorative language for accessibility labels.

---

## 26. Sensitive relationship language

Hearth must not assume all relationships are safe or active.

Use neutral language for:

- estranged family
- grief
- deceased people
- boundaries
- caregiving
- difficult relationships

Avoid:

- “Reconnect” when contact may be unwanted
- “Repair this relationship”
- “Family always comes first”
- “They need to hear from you”
- “You should forgive”

Allow the user to:

- mute
- archive
- remove
- memorialize
- stop suggestions
- keep memories without receiving prompts

---

## 27. Memory-system language

Memory language should distinguish the destination clearly.

Use:

- “Add to Maya’s Memory Book”
- “Save to Tales”
- “Create a Group Memory”
- “Add to Shared Chapter”
- “Recent Memories”
- “People’s Books”
- “Open Memory Book”

Avoid:

- “log interaction”
- “save record”
- “archive contact activity”
- “memory feed”
- “content database”

When one memory appears in multiple surfaces, the copy must not imply that multiple copies were created.

## 28. Group language

Group features should remain human and specific.

Good:

- “Plan something with your family.”
- “Save a Group Memory.”
- “Who would you like to include?”

Avoid:

- “Manage group”
- “Group engagement”
- “Relationship cluster”
- “Contact segment”

---

## 29. Time language

Use natural time where it improves comprehension.

Good:

- “Tomorrow”
- “This weekend”
- “Next Tuesday”
- “In two weeks”

Use exact dates when ambiguity matters.

Avoid unnecessary precision:

- “43 days since last interaction”

Prefer:

- “It has been a little while.”

Exact intervals may be shown when explicitly useful and not judgmental.

---

## 30. Settings language

Settings should describe user control.

Good:

- “Notifications”
- “Calendar”
- “Contacts”
- “Photos and video”
- “Appearance”
- “Privacy”
- “AI suggestions”
- “Data and backup”
- “Import and export”
- “People you’ve muted”

Avoid:

- “Optimization”
- “Engagement preferences”
- “Relationship algorithm”
- “Automation controls,” unless technically necessary

---

## 31. Product-language templates

### Recommendation card

**Reason**
> You wanted to check in after her interview.

**Primary action**
> Make a plan

**Secondary actions**
> Reach out now  
> Not this week

### Reminder

> You planned to call Jordan this evening.

### Reflection

> Anything worth remembering?

### Empty state

> Nothing needs your attention right now.

### Technical failure

> The reminder couldn’t be created. Your plan is still saved.

### Permission explanation

> Use your calendar to plan around real life. Calendar access is optional.

---

## 32. Copy review checklist

Before approving user-facing copy, verify:

- Does it respect agency?
- Does it avoid guilt?
- Does it distinguish fact from inference?
- Does it explain why?
- Is it concise?
- Is it natural when spoken aloud?
- Does it avoid technical language?
- Does it avoid productivity framing?
- Does it clearly describe the action?
- Does it match approved terminology?
- Does it remain accurate in failure states?
- Does it create false urgency?
- Does it sound like Hearth?

---

## 33. Agent enforcement

The Hearth Lead must:

- resolve product-language conflicts
- approve new terminology
- reject language that changes product meaning

The Hearth Experience agent must:

- review all user-facing copy
- enforce tone and terminology
- identify accessibility-label issues
- distinguish blocking language problems from polish

The Hearth Developer must:

- implement approved copy exactly
- avoid introducing new terms casually
- update this document when approved terminology changes

The Hearth Logic & QA agent must:

- test copy in success, failure, empty, and permission states
- verify that language matches actual behavior
- flag misleading confirmations or errors

The Hearth Architect must:

- ensure system terminology does not leak into user-facing language
- flag architecture that makes honest copy impossible

---


## Legacy copy is not automatically approved

Prototype copy may reveal useful tone, meaning, or terminology.

It may still be revised when it is:

- unclear
- overly sentimental
- too long
- inconsistent
- inaccessible
- misleading
- tied to obsolete UI
- weaker than a new alternative

Approved terminology should remain stable.

Sentence-level legacy copy should be treated as editable unless explicitly recorded as an approved decision.

---

## 34. Language-decision process

When new language is needed:

1. Define the concept.
2. Check existing approved terms.
3. Draft at least two options when the decision is meaningful.
4. Review for clarity, agency, emotional safety, and consistency.
5. Check accessibility implications.
6. Approve one term.
7. Record rejected terms when confusion may recur.
8. Update this document and relevant feature specs.

Do not let temporary placeholder copy become permanent by accident.

---

## 35. Document boundaries

This document defines how Hearth speaks.

It does not define:

- exact screen layout
- exact component design
- complete feature behavior
- technical architecture
- release scope
- marketing campaigns
- legal disclosures

Those belong in their respective documents.

When another document uses language that conflicts with this one, the conflict must be resolved before implementation.

---

## 36. Final language standard

> Hearth should speak with enough warmth to feel human, enough clarity to be trusted, and enough restraint to leave the relationship itself at the center.
