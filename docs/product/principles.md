# Hearth Product Principles

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation  
**Authority:** Product source of truth  
**Applies to:** Product strategy, feature design, UX, language, AI behavior, architecture, implementation, testing, and prioritization  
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

This document converts Hearth’s product vision into enforceable product principles.

These principles are not suggestions, themes, or branding preferences.

They are decision rules.

They should be used to:

- evaluate new features
- resolve product disagreements
- define acceptance criteria
- review user flows
- assess AI behavior
- guide architecture decisions
- reject harmful or misaligned ideas
- determine whether implementation is complete
- preserve Hearth’s identity as the product grows

When a feature conflicts with one of these principles, the conflict must be made explicit.

A feature may not silently override a principle because it is technically convenient, visually attractive, commercially interesting, or easy to build.

---

## 2. Principle hierarchy

When principles appear to conflict, use the following priority order:

1. **User safety and privacy**
2. **User agency and informed choice**
3. **Emotional safety and trust**
4. **Faithfulness to Hearth’s core purpose**
5. **Clarity and usability**
6. **Product coherence**
7. **Maintainability and technical simplicity**
8. **Speed of implementation**
9. **Engagement, novelty, or growth potential**

A lower-priority benefit does not justify violating a higher-priority principle.

Examples:

- Higher engagement does not justify manipulative notifications.
- Faster implementation does not justify unclear privacy behavior.
- More automation does not justify removing user control.
- A visually impressive flow does not justify confusing navigation.
- Product growth does not justify turning Hearth into a large-network CRM.

---

## 3. Relationships are not tasks

Hearth may help users remember, plan, and follow through.

It must not reduce people to items in a queue.

Therefore:

- people must not appear as overdue obligations
- missed contact must not be framed as failure
- relationships must not be represented as productivity metrics
- completion language must not imply that care is finished
- reminders must not sound like task escalations
- the interface must not reward clearing people from a list
- relationship care must not be reduced to frequency alone

Acceptable:

- “You wanted to check in with Maya this week.”
- “Not this week.”
- “Make a little room for Daniel.”
- “You mentioned wanting to follow up.”

Not acceptable:

- “Maya is overdue.”
- “You failed to contact Daniel.”
- “3 relationships completed.”
- “Clear your relationship backlog.”
- “You are falling behind.”

The product may organize relational intentions.

It must not turn people into work units.

---

## 4. Help the user show up; do not perform care for them

Hearth exists to support human action, not replace it.

The product may:

- surface context
- remind the user of a promise
- suggest a thoughtful action
- help prepare a message
- help plan time
- help the user remember what happened

The product must not:

- impersonate the user
- contact another person without clear approval
- manufacture emotional intimacy
- automate meaningful communication without user review
- present generated language as if it came naturally from the user
- make relational decisions on the user’s behalf
- hide automation from the recipient

The user should remain present in the act of caring.

A feature is misaligned if it creates the appearance of care while reducing genuine human involvement.

---

## 5. Preserve user agency

Hearth should guide without controlling.

Every meaningful suggestion must be:

- optional
- understandable
- dismissible
- editable where relevant
- reversible where practical
- grounded in visible context
- free from emotional coercion

The user must be able to:

- say “not this week”
- dismiss a recommendation
- ignore a reminder
- change a plan
- correct inaccurate context
- deny or revoke permission for planned integrations without losing unrelated core value
- disable integrations
- choose a different action
- leave a flow without punishment

The product must not make declining feel like moral failure.

Default behavior should support the user, not trap them.

---

## 6. Reduce guilt; do not weaponize it

Many users already feel guilt about relationships.

Hearth must not use that guilt as an engagement strategy.

### Naming the load is not assigning blame

Hearth is built on a claim about the user's situation: they are carrying more than one mind can hold. Stating that plainly is required — it is the product's whole reason for existing — and it is not guilt.

The two are opposites, and what separates them is **where the cause is located**:

- Guilt locates the problem in the user's character. Hearth locates it in the volume of life.
- Guilt says *you should have remembered*. Hearth says *you should not have had to*.
- Guilt motivates through debt. Hearth relieves through capacity.

**Hearth may always name the load. Hearth may never imply that the user caused it, that a person was let down, or that the user is behind.**

This resolves what looks like a conflict between the positioning and this principle. Describing the burden to the user is permitted and often necessary. Attributing the burden to the user's failure is forbidden everywhere, without exception.

An honest problem statement is a form of relief. A diagnosis of the user is not.

Avoid:

- overdue warnings
- red urgency states for ordinary relationship drift
- streak loss
- guilt-heavy reminders
- emotionally loaded push notifications
- language implying neglect, failure, or selfishness
- celebration systems that make missed actions feel like defeat
- comparison between relationships

Hearth may acknowledge reality honestly.

It should do so gently.

Good:

- “It has been a little while since you and Leo caught up.”
- “You had hoped to check in after her appointment.”
- “This may be a good week to reconnect.”

Bad:

- “You haven’t spoken to Leo in 43 days.”
- “Don’t let this relationship fade.”
- “You missed your chance.”
- “Your connection score is dropping.”

Urgency should only reflect genuine user-known urgency, not manufactured pressure.

---

## 7. Depth over breadth

Hearth is designed for the few relationships that genuinely matter.

It should not optimize for:

- the largest contact list
- the most interactions
- the widest network
- the highest number of reminders
- the most active users
- the greatest number of people managed

Design implications:

- users should be encouraged to focus on a limited number of meaningful people
- adding more people should not automatically be treated as progress
- recommendation quality matters more than recommendation volume
- important context should remain understandable
- the product should avoid large-network CRM patterns
- features should support depth, memory, and continuity

Hearth becomes weaker when it tries to serve everyone the user has ever met.

---

## 8. Attention is the scarce resource

Hearth should help the user direct attention outward.

It should not compete aggressively for attention itself.

Therefore:

- sessions should be purposeful
- notifications should be selective
- there should be no infinite feed
- content should not exist merely to increase time in app
- completion should often lead away from Hearth
- reminders should be tied to genuine user value
- surfaces should avoid unnecessary density
- AI should reduce mental effort, not generate more material to consume

A successful interaction may be brief.

The product should not confuse app engagement with relationship impact.

---

## 8a. Carrying the load is the product

Hearth's promise is custody: the user sets something down and stops rehearsing it. Everything else the product does depends on the user believing that promise.

Therefore:

- **What is held must be held accurately.** Silent data loss, truncation, or alteration is not a bug class like any other — it breaks the product's central claim. Persistence failures must be visible and non-destructive.
- **What is held must not accumulate as visible work.** Held intentions must not present as a growing backlog, age into overdue states, or generate pressure by existing.
- **Structure is Hearth's job.** The user must never be required to organize, categorize, or tidy what they have set down in order for it to be useful.
- **An unacted intention may fade; it may not harden into a debt.** Letting something quietly go is a legitimate product behavior. Letting it become a reproach is not.

A feature that increases what the user must hold in their head is working against the product, however useful it appears.

---

## 8b. Capacity is finite, and passing is healthy

The user's limit is capacity, not willingness. Hearth must be designed for someone who cares and is already full.

Therefore:

- Many people may live in a user's Hearth; only a few may ask for attention at once.
- "Not this week" is a complete and healthy answer. It must never be softened into an apology, paired with a nudge, counted, or held against a person or the user.
- A quiet week is not a worse week. Hearth must be able to conclude that nothing needs attention.
- More contact is not the goal, and frequency alone must never stand in for care.
- Deferring, changing, and releasing a plan must all be as easy as completing it.

Any design that makes declining feel expensive has converted a relationship into an obligation.

---

## 9. Context, not scores

Hearth may observe patterns.

It must not pretend that relationships can be fully quantified.

Allowed uses of data:

- recalling the last meaningful interaction
- remembering an upcoming event
- surfacing an explicit promise
- identifying a long gap as one possible signal
- recognizing user-confirmed preferences
- organizing history

Disallowed interpretations:

- assigning a relationship health score
- ranking people by emotional value
- declaring a relationship strong or weak
- inferring love from frequency
- treating contact volume as proof of care
- presenting algorithmic priority as moral truth

Data should provide context for user judgment.

It should not replace judgment.

---

## 10. Explain why

Recommendations and important product behavior should be understandable.

When Hearth suggests something, the user should be able to understand the reason.

Good reasons include:

- “You wanted to check in after her interview.”
- “His birthday is next week.”
- “You saved a note to follow up.”
- “It has been a while since you last recorded time together.”

Weak or unacceptable reasons include:

- “Hearth thinks this relationship needs attention.”
- “Based on your relationship score.”
- “Our AI recommends this.”
- unexplained ranking
- opaque urgency

The product does not need to expose technical implementation details.

It does need to expose meaningful user-facing logic.

---

## 11. Facts, inferences, and suggestions must remain distinct

Hearth must distinguish between:

### Facts

Confirmed information supplied by the user or a trusted source.

Example:

- “Her birthday is August 12.”
- “You wrote that you wanted to call after the appointment.”

### Inferences

Reasonable interpretations that may be wrong.

Example:

- “It may have been a while since you had a meaningful conversation.”

### Suggestions

Optional actions.

Example:

- “You could send a quick voice note.”

The product must never present an inference as a fact.

AI-generated context must be labeled or phrased with appropriate uncertainty.

When confidence is low, Hearth should say less.

---

## 12. Warmth must remain honest

Hearth should feel emotionally warm.

It must not become sentimental, theatrical, or manipulative.

Warmth should come from:

- thoughtful language
- respectful pacing
- calm visual design
- genuine context
- meaningful acknowledgement
- restraint

Warmth should not come from:

- excessive emotional language
- forced intimacy
- dramatic animation
- constant affirmations
- fabricated personalization
- sentimental clichés
- overuse of fire metaphors
- praise disconnected from actual user action

The product should sound like a thoughtful companion, not a motivational poster.

---

## 13. Privacy is part of the product experience

Hearth may hold highly sensitive relationship information.

Privacy decisions must be visible in product behavior.

Every data-dependent feature must answer:

1. What data is needed?
2. Why is it needed?
3. Is it optional?
4. Where is it stored?
5. Does it leave the device?
6. Who or what can access it?
7. What happens if the user declines?
8. Can the user correct or delete it?
9. Is the user likely to expect this use?
10. Can the same benefit be achieved with less data?

Principles:

- collect the minimum necessary
- request access at the moment of relevance
- explain before requesting
- make denial survivable
- avoid hidden background collection
- avoid unnecessary remote processing
- use private defaults
- make deletion meaningful
- never use sensitive data for unrelated engagement or advertising purposes

A feature that depends on vague consent is not ready.

---

## 14. Permission must follow value

Hearth should not request permissions during onboarding merely because they may be useful later.

A permission request should happen when:

- the user understands the feature
- the benefit is immediate
- the reason is clear
- a non-permission path exists where practical
- denial does not break unrelated features

Examples:

- Ask for contacts when the user chooses to import people.
- Ask for calendar access when the user chooses calendar support.
- Ask for notifications when the user creates a reminder.
- Ask for photos when the user adds a photo.

Do not front-load trust requests.

Earn them.

---

## 15. Planned integrations are product capabilities; permission remains the user’s choice

Contacts, Calendar, Photos, video, notifications, AI, and group functionality are planned parts of Hearth.

The correct distinction is:

- the capability belongs in the product
- connecting or granting access remains the user’s choice
- denial or revocation must have defined behavior
- manual or reduced-function paths should remain available where practical
- the architecture must not treat these pillars as disposable add-ons

Do not use “optional permission” to mean “optional product capability.”

---

## 16. Every feature must support the core loop

A feature should strengthen at least one stage of Hearth’s core loop:

1. Notice
2. Understand
3. Choose
4. Plan
5. Show up
6. Remember
7. Learn gently

A feature that supports none of these stages needs strong justification.

**2026-08-16.** The loop is Hearth's first domain, not its boundary (`docs/VISION.md`). A capability that deepens Hearth's understanding of the user's world, or lets them reach Hearth without navigating to a screen, can be justified without mapping cleanly onto a stage. The justification still has to be made — this is a widening of what counts, not a removal of the test.

Before approval, identify:

- which stage it supports
- what user problem it solves
- what outcome improves
- what new complexity it introduces

Features should not exist only because:

- competitors have them
- AI can generate them
- they look impressive in a demo
- they increase content volume
- they create more notifications
- they provide speculative future value

---

## 17. Keep the core path simple

The most important Hearth actions should require as little friction as possible.

The product should minimize:

- unnecessary forms
- repeated questions
- forced categorization
- premature configuration
- long onboarding
- hidden navigation
- multi-step flows for simple intentions
- decisions the product does not need yet

Complexity may be introduced when it protects:

- user understanding
- privacy
- irreversible actions
- data integrity
- accessibility
- genuine choice

Simple does not mean vague.

A simple flow still needs clear consequences, recovery, and state behavior.

---

## 18. Progressive disclosure over premature complexity

Show users what they need when they need it.

Do not expose every feature, field, setting, or integration at once.

Use progressive disclosure for:

- optional details
- advanced planning choices
- integration configuration
- AI explanations
- privacy controls
- deeper memory organization
- advanced group controls

Progressive disclosure must not be used to demote core product pillars such as My Folks, Tales, Individual Memory Books, Contacts, Calendar, Photos, AI, Group Memories, or Shared Chapters.

Core actions should remain visible.

Secondary complexity should remain available without dominating the experience.

---

## 19. Respect emotional asymmetry

Relationships are not always equal, mutual, safe, or active.

Hearth must not assume:

- both people feel the same way
- every relationship should be restored
- more contact is always better
- family relationships are automatically healthy
- silence always means neglect
- important dates are always welcome reminders
- the user has permission to store every kind of information
- every relationship should continue

The product must support:

- distance
- boundaries
- grief
- estrangement
- caregiving
- one-sided responsibility
- sensitive histories
- relationships the user no longer wants surfaced

Hearth should never pressure the user toward contact that may be unsafe or unwanted.

---

## 20. Memory is a core product pillar and must serve care, not surveillance

Hearth may help preserve memories and relational context.

It must not encourage exhaustive recording of another person.

Good memory use:

- giving every important person an Individual Memory Book
- allowing the user to rediscover memories through Tales
- remembering meaningful moments
- saving user-authored reflections
- preserving photos and video
- recording explicit preferences
- remembering promises
- preserving Group Memories
- connecting related moments through Shared Chapters
- using AI to organize and retrieve user-approved context while preserving source traceability

Bad memory use:

- secret monitoring
- scraping private behavior
- collecting sensitive details without clear purpose
- building psychological profiles
- storing information the user would be uncomfortable explaining
- encouraging the user to document every interaction

The product should help the user remember what matters.

The memory architecture should be durable, searchable, and shared coherently across My Folks, person profiles, Tales, Group Memories, and Shared Chapters.

It should not turn relationships into dossiers.

---

## 21. AI must remain bounded

AI features must have a defined role, input boundary, output boundary, and fallback.

Every AI feature must specify:

- what data it receives
- what task it performs
- what it is allowed to infer
- what it must not infer
- how uncertainty is communicated
- what happens when data is missing
- whether user confirmation is required
- how incorrect output can be corrected
- whether the action is reversible
- what testing is required

AI must not be inserted merely to make the product appear intelligent.

AI is nevertheless an intended core Hearth capability. A deterministic rule is preferable when it is clearer, safer, and sufficient; deterministic safeguards must also support AI failure and verification. This principle must not be interpreted as permission to remove AI from the intended product.

---

## 22. The user owns the final decision

Hearth may prioritize, suggest, or prepare.

The user decides:

- who matters
- whether to reach out
- how to reach out
- whether a relationship should be active
- what information is accurate
- what memories should be saved
- what permissions to grant
- what AI suggestions to accept
- what to delete

No algorithmic output should be framed as an obligation.

---

## 23. Accessibility is a product requirement

A Hearth experience is incomplete if users cannot access its core value.

Every meaningful feature must support:

- readable contrast
- Dynamic Type
- VoiceOver
- meaningful reading order
- accessible labels
- appropriate touch targets
- non-color communication
- Reduce Motion
- keyboard behavior where relevant
- accessible alternatives to gesture-only actions
- clear error communication
- layout resilience

Accessibility issues in core flows are blocking product issues, not polish.

---

## 24. Design should communicate meaning

Visual choices must support comprehension, hierarchy, emotion, and continuity.

Do not add visual elements only because they are attractive.

Every major design choice should answer:

- what does this communicate?
- what action does this support?
- what hierarchy does this establish?
- what state does this distinguish?
- does it remain accessible?
- does it fit Hearth’s emotional character?

Avoid:

- decoration that competes with content
- excessive shadows
- excessive gradients
- bright urgency
- generic gamification visuals
- decorative motion
- dense dashboards
- inconsistent one-off components
- design patterns that imply rejection, scoring, or completion

---

## 25. Calm does not mean unclear

Hearth should be gentle, but not vague.

Users should understand:

- what is happening
- why something is suggested
- what an action will do
- what is optional
- what data is involved
- whether something was saved
- how to undo or change a decision
- where they are in a flow

Do not hide important information in the name of minimalism.

Clarity is part of emotional safety.

---

## 26. Preserve continuity

Hearth should feel like one coherent product.

Across features, preserve:

- terminology
- visual hierarchy
- interaction patterns
- state behavior
- navigation expectations
- confirmation behavior
- privacy language
- error behavior
- motion principles
- accessibility behavior

Do not create a new pattern when an approved pattern already solves the problem.

Variation must have a semantic reason.

---

## 27. Build the smallest complete solution

Hearth should avoid both incomplete shortcuts and speculative overbuilding.

The right scope is the smallest solution that fully addresses:

- the confirmed user problem
- primary behavior
- failure behavior
- accessibility
- persistence where relevant
- privacy
- recovery
- testability
- documentation

Do not build:

- extra settings without need
- abstractions for hypothetical future use
- integrations before the core path works
- AI layers before deterministic behavior is understood
- large systems to avoid one clear decision

Small does not mean fragile.

Complete does not mean broad.

---


## Improve validated ideas instead of fossilizing them

A legacy pattern may have proven that a user need exists without proving that the current solution is best.

Agents must separate:

- the validated user problem
- the validated outcome
- the current implementation
- the current visual treatment
- the current navigation pattern

Only the first two are presumed worth preserving.

The implementation, visual treatment, and navigation remain open to redesign.

Do not use consistency with the prototype as the primary argument for a product decision.

---

## 28. Legacy behavior is evidence, not authority or a design ceiling

The existing Hearth prototype contains valuable discoveries.

It also contains accumulated compromises.

When rebuilding:

- preserve validated product outcomes and logic when they remain the best solution
- preserve language that still fits
- preserve or improve interactions that support the vision
- preserve or improve useful visual principles
- reject accidental complexity
- reject duplicated code patterns
- reject obsolete terminology
- reject behavior that conflicts with current product truth
- do not copy large legacy implementations by default

Every legacy behavior must be re-evaluated.

“Already exists” is not a reason to rebuild it.

---

## 29. Quality must be verified

No feature is complete because:

- the code compiles
- the screen appears
- the happy path works once
- an agent says it is finished
- the implementation looks plausible

Completion requires evidence that:

- acceptance criteria pass
- primary behavior works
- failure and recovery behavior work
- nearby behavior still works
- accessibility requirements are met
- privacy behavior matches documentation
- persistence works where relevant
- no blocking regression remains
- documentation is updated
- independent review occurred

Trust evidence, not confidence.

---

## 30. Product language must remain consistent

Hearth language should help users:

- notice
- understand
- choose
- plan
- show up
- remember

Language should be:

- natural
- concise
- calm
- respectful
- specific
- honest
- nonjudgmental
- clear about uncertainty

Avoid:

- corporate language
- CRM terminology
- productivity jargon
- guilt
- ranking
- vague AI claims
- forced sentimentality
- technical implementation language in user-facing copy

Approved terminology belongs in `product-language.md`.

---

## 31. Principle conflict process

When a proposed feature creates a principle conflict:

1. Identify the principles involved.
2. State the user benefit.
3. State the risk.
4. Determine whether a higher-priority principle is threatened.
5. Consider a narrower alternative.
6. Consider a lower-data, safer, or deterministic supporting path without assuming the intended AI capability should be removed.
7. Define safeguards.
8. Escalate unresolved conflicts to the Hearth Lead and user.
9. Document the final decision.

Do not resolve meaningful conflicts silently.

---

## 32. Feature review checklist

Before a feature is approved, answer:

### Purpose

- What human problem does it solve?
- Which stage of the core loop does it support?
- Is the benefit concrete?

### Agency

- Can the user decline?
- Can the user correct it?
- Can the user leave?
- Can the user undo it?

### Emotional safety

- Does it create guilt?
- Does it rank people?
- Does it imply moral failure?
- Does it pressure contact?

### Trust

- What data does it require?
- Why?
- Is the use expected?
- Can less data work?

### Clarity

- Does the user understand why?
- Are facts and inferences separated?
- Are consequences clear?

### Product fit

- Does it deepen meaningful relationships?
- Does it avoid CRM behavior?
- Does it return attention outward?

### Quality

- Are failure states defined?
- Is accessibility defined?
- Is persistence defined?
- Are tests defined?

If these questions cannot be answered, the feature is not ready.

---

## 33. Principle enforcement

The Hearth Lead must use these principles to:

- define scope
- resolve disagreements
- approve or reject features
- evaluate completion

The Hearth Experience agent must use them to:

- review UI
- review interaction
- review language
- review accessibility
- protect emotional safety

The Hearth Architect must use them to:

- evaluate privacy
- evaluate data boundaries
- reject unnecessary complexity
- ensure architecture supports product intent

The Hearth Developer must use them to:

- implement approved behavior
- avoid silent scope expansion
- preserve privacy and accessibility
- document deviations

The Hearth Logic & QA agent must use them to:

- create test cases
- verify user control
- test failure behavior
- detect regressions
- reject unsupported AI behavior

No agent may override these principles without an explicit approved decision.

---

## 34. Document boundaries

This document defines enduring product decision rules.

It does not define:

- exact feature scope
- exact product terminology
- exact screen layouts
- exact design tokens
- technical architecture
- data schemas
- detailed test procedures
- release criteria for a specific feature

Those belong in:

- `core-loop.md`
- `product-language.md`
- `v1-scope.md`
- experience documentation
- architecture documentation
- engineering documentation
- feature specifications

When another document conflicts with these principles, the conflict must be resolved before implementation.

---

## 35. Final principle

> Hearth should make it easier to care well without making care feel mechanical.

When a feature improves efficiency but weakens humanity, agency, trust, or emotional safety, Hearth should choose the human outcome.
