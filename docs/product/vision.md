# Hearth Product Vision

> **Partly superseded, 2026-08-16.** `docs/VISION.md` is now the source of truth for what Hearth is. This document remains a useful July 2026 planning summary — the human problem, the audience, the attention relationship, the trust vision, and the decision filter all still hold, and §10 in particular anticipated the direction. Two sections are superseded: **§11 "The role of AI"**, which frames AI as a component inside a relationship product, and **§13 "Long-term product direction"**, which describes the long horizon as a relationship-care system. Read `docs/VISION.md` for both.

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Foundation, partly superseded  
**Authority:** Product source of truth for its unsuperseded sections; `docs/VISION.md` owns Hearth's definition  
**Applies to:** Product strategy, feature design, UX, language, AI behavior, architecture, and prioritization  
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

## 1. Product statement

> `docs/PRODUCT.md` is the single source of truth for Hearth's positioning. This section summarizes it for planning use and must not diverge from it.

Hearth carries the mental load that the world throws at you, so you have more room to show up.

Hearth is not a system for managing people.

It is a quiet layer of support between everything a person intends to remember and the life they actually have the capacity to live. It takes custody of the details, intentions, memories, and unfinished threads surrounding the people the user has chosen, so those things no longer have to be rehearsed in the user's head — then brings forward one small, manageable opportunity to show up at a moment when acting is possible.

---

## 2. The human problem

Life fills quickly.

There are people the user meant to call, plans they wanted to make, promises they intended to keep, dates approaching, and small details they hoped they would remember. They care. They simply cannot hold all of it in their head at once.

That creates a quiet emotional burden: the sense that the people and moments that matter are competing with everything else demanding attention. Days become weeks and weeks become months — not because love ended, but because a full life produces more than one mind can hold.

The problem is not a lack of love, and it is not a lack of discipline. It is that no one was ever meant to carry this alone.

Naming that burden is central to the product, and it is not the same as blaming the user for it. Hearth locates the problem in the volume of life, never in the user's character. See `docs/PRODUCT.md` for the governing distinction and `docs/COPY.md` for the working language rules.

Existing tools do not solve this well.

Calendars manage time.

Task managers manage obligations.

Contact apps store information.

Social networks distribute content.

Customer relationship management systems manage pipelines and activity.

None of these systems are designed to help a person thoughtfully care for a small number of meaningful relationships without making those relationships feel transactional.

The core problem is not a lack of love.

It is the gap between caring and having the room to act on it.

---

## 3. The product opportunity

Hearth can become the trusted place where a person sets down relational attention, memory, and intention — and finds them again at a moment when acting is possible.

It should work with the places where life already happens—Contacts, Calendar, Photos, communication actions, and user-authored memories—so the user does not have to recreate their life manually inside another app.

It can help the user:

- remember the people they do not want to lose
- notice when a relationship may need care
- recall promises, meaningful events, and unfinished conversations
- decide how they want to show up
- make a realistic plan
- follow through without shame or pressure
- preserve meaningful moments through Individual Memory Books and the broader Tales library
- create Group Memories and Shared Chapters
- use photos and video to preserve the texture of shared life
- gradually build a richer understanding of each relationship
- use AI to organize, retrieve, and surface relevant context responsibly
- use Calendar and Contacts to reduce manual effort while preserving user control

The opportunity is not to maximize engagement with Hearth.

The opportunity is to help the user spend more meaningful attention outside Hearth.

A successful session may be brief.

A successful product may cause the user to close the app and call someone.

---

## 4. Intended audience

Hearth is for people who have a small number of relationships they deeply value and do not want to neglect.

The initial audience is likely to include people who:

- care deeply about family, close friends, mentors, or other important people
- feel that life moves faster than their intentions
- sometimes realize too late that they have not reached out
- want help remembering personal context and commitments
- dislike cold productivity systems for relationships
- value privacy and emotional authenticity
- want guidance without surrendering personal judgment

Hearth is not designed primarily for:

- managing large professional networks
- sales prospecting
- audience building
- social-media growth
- tracking transactional favors
- maximizing the number of relationships a user maintains
- monitoring another person without their knowledge

Hearth prioritizes depth over breadth.

---

## 5. Product promise

Hearth will help the user turn care into timely, intentional action.

It will do this by helping the user:

1. **Notice** who or what may deserve attention.
2. **Understand** why that moment may matter.
3. **Choose** whether and how they want to respond.
4. **Plan** an action that fits their real life.
5. **Show up** in a genuine way.
6. **Remember** what happened and what matters next.

Hearth does not promise perfect relationships.

It does not promise that every recommendation will be correct.

It does not replace empathy, judgment, communication, or responsibility.

Its promise is narrower and more credible:

> Hearth helps the user carry attention more intentionally, so care is less likely to remain only an intention.

---

## 6. Core product thesis

Meaningful relationships are strengthened through repeated moments of attention, presence, memory, and follow-through.

People often fail to create those moments not because they do not care, but because the context needed to act is fragmented across memory, messages, calendars, notes, photos, and everyday life.

A product that carefully gathers and organizes relational context can help the user make better personal decisions at the right moment.

Hearth becomes more valuable over time because the user and the product build a private history together:

- people who matter
- shared memories
- important dates
- promises
- preferences
- patterns of contact
- moments of support
- unfinished intentions
- reflections after meaningful interactions

This history should not be treated as a score.

It should be treated as context.

The durable value of Hearth is not merely reminders.

It is the trusted, accumulated understanding that helps the user remember how to care well.

That value is expressed through:

- **My Folks**, where each important person has a coherent profile and Individual Memory Book
- **Tales**, where memories can be rediscovered across People’s Books, Recent Memories, Group Memories, and Shared Chapters
- **Tending**, where context becomes timely action
- **Hearth Gathering**, where the user looks back and plans forward
- **You**, where integrations, permissions, privacy, appearance, AI controls, and data ownership remain understandable

---

## 7. Desired human outcome

The intended outcome is not that the user becomes more efficient at maintaining contacts.

The intended outcome is that the user becomes more present, thoughtful, and dependable in the relationships they value.

Hearth should help create moments such as:

- remembering to call a grandparent before another month passes
- following up after a friend shares something difficult
- keeping a promise that might otherwise be forgotten
- planning time with someone who has slowly drifted away
- noticing an important date without relying on social media
- recalling a detail that helps another person feel known
- preserving a memory that would otherwise disappear
- making room for a relationship before urgency or regret forces attention

The product succeeds when the people in the user’s life experience more genuine care.

---

## 8. What Hearth must feel like

Hearth should feel:

- warm
- calm
- human
- intentional
- emotionally safe
- private
- grounded
- quietly encouraging
- reflective without becoming heavy
- supportive without becoming controlling
- useful without feeling mechanical
- personal without feeling invasive

The experience should feel more like sitting beside a fire and remembering what matters than opening a dashboard of overdue obligations.

---

## 9. What Hearth must never become

Hearth must not become:

- a relationship CRM
- a task manager with people attached
- a social ranking system
- a guilt engine
- a streak-based habit app
- a surveillance tool
- a replacement for personal judgment
- a system that treats frequency as proof of love
- a platform that rewards quantity over depth
- an app that manufactures urgency to drive engagement
- a social network that competes for attention
- an AI authority that claims to know what a relationship means
- a repository that collects sensitive data without a clear user benefit

A technically impressive feature should be rejected if it pushes Hearth toward one of these outcomes.

---

## 10. Product relationship with attention

Most digital products compete to keep the user inside the product.

Hearth should return attention to the people outside it.

Therefore:

- time spent in Hearth is not a primary success metric
- notifications should be selective and useful
- sessions should be purposeful
- completion should often lead away from the app
- the interface should not create infinite feeds
- the product should avoid artificial engagement loops
- reminders should support genuine intention, not platform retention
- AI should reduce mental overhead rather than create more content to consume

Hearth should earn repeat use through trust and usefulness, not compulsion.

---

## 11. The role of AI

AI is a required intelligence layer within Hearth, but it is not the product’s moral authority.

Hearth’s intended differentiation depends partly on AI being able to organize memory, surface relevant context, reduce manual effort, and help the user prepare thoughtfully. The product must still preserve deterministic safeguards, understandable reasons, and graceful fallback behavior.

AI may help the user:

- summarize relevant context
- surface forgotten commitments
- identify possible moments to reach out
- prepare for a conversation
- generate thoughtful but editable ideas
- organize memories and notes
- detect patterns that may be useful
- reduce the effort required to plan or reflect

AI must not:

- rank the value of people
- claim that a relationship is healthy or unhealthy without sufficient basis
- fabricate personal context
- present inference as fact
- pressure the user to contact someone
- shame the user for delay or absence
- make irreversible decisions
- contact people without clear user approval
- impersonate the user
- create false emotional certainty
- treat interaction frequency as a complete measure of relationship quality

The user remains the decision-maker.

AI suggestions must be understandable, editable, dismissible, and grounded in available information.

---

## 12. Trust and privacy vision

Hearth may contain some of the most sensitive information in a person’s life.

Trust is therefore not a legal footer or security feature.

It is part of the product itself.

The long-term product should follow these principles:

- collect only data that creates a clear user benefit
- explain why access is requested before requesting it
- build Contacts, Calendar, Photos, notifications, and related integrations as planned product capabilities while keeping each user’s permission to connect them optional
- clearly distinguish local data from data sent to external services
- avoid hidden enrichment or background collection
- give users meaningful control over deletion and correction
- avoid exposing one person’s private information to another
- design AI features around data minimization
- never use emotionally sensitive data in ways users would not reasonably expect
- prefer private defaults
- make refusal and permission denial survivable

If a feature cannot be explained honestly and simply, it is not ready.

---

## 13. Long-term product direction

Hearth is intended to become a deeply personal relationship-care system that helps the user across time.

Its long-term potential includes:

- understanding the user’s close relationships
- remembering meaningful shared history
- supporting timely follow-up
- helping plan individual and group moments
- integrating carefully with Calendar, Contacts, reminders, Photos, video, and communication actions
- using AI to help organize, retrieve, and interpret user-approved context
- helping the user prepare for meaningful conversations
- preserving the story of important relationships through Individual Memory Books, Tales, Group Memories, and Shared Chapters
- adapting recommendations based on user feedback and real outcomes
- supporting major transitions, distance, caregiving, family life, friendship, mentorship, and community

However, long-term breadth must not weaken the central promise.

Every expansion must still help the user show up more thoughtfully for people they genuinely value.

---

## 14. Product success

Hearth succeeds when users can truthfully say things such as:

- “I reached out before it was too late.”
- “I remembered something that mattered to them.”
- “I followed through on what I said I would do.”
- “I feel less scattered about the people I care about.”
- “This helped me be more present.”
- “The app understands enough to be helpful, but it never feels invasive.”
- “I spend less time managing relationships and more time living them.”
- “The memories here have become more valuable over time.”

Long-term success should be evaluated through outcomes such as:

- meaningful actions completed
- promises followed through
- useful recommendations accepted
- recommendations dismissed without friction
- reflections or memories preserved
- user trust
- sustained value without excessive engagement
- qualitative evidence that Hearth improved real relationships

Raw app-open frequency, notification clicks, and time in app are insufficient measures of success.

---

## 15. Product decision filter

A proposed feature should move forward only when it can answer these questions well:

1. Which meaningful relationship problem does it solve?
2. How does it help the user notice, choose, plan, show up, or remember?
3. Does it reduce or increase guilt and pressure?
4. Does it preserve user agency?
5. Does it require sensitive data, and is that data justified?
6. Could it make relationships feel transactional?
7. Does it support depth rather than scale for its own sake?
8. Can the user understand why the feature behaves as it does?
9. Does it fit the current product scope?
10. Is the user benefit greater than the complexity, privacy cost, and maintenance burden?
11. Does it help the user return attention to another person?
12. Would Hearth still feel like Hearth after this feature is added?

If the answers are weak or unclear, the feature should be revised, deferred, or rejected.

---


### Improvement over preservation

Hearth’s vision is defined by the human outcome, not by the current prototype.

Future designs may substantially change:

- navigation
- screen layout
- visual style
- interaction patterns
- information architecture
- feature grouping
- AI presentation
- memory organization

Such changes are encouraged when they better deliver the approved promise and principles.

A recognizable legacy appearance is not a success criterion.

---

## 16. Vision boundaries

This document defines enduring product direction.

It does not define:

- the complete V1 feature list
- exact screen layouts
- exact navigation
- final design tokens
- technical architecture
- data schemas
- implementation timelines
- pricing
- growth strategy
- detailed AI implementation models
- exact Memory Book, Tales, group, media, Calendar, and Contacts feature specifications
- individual feature acceptance criteria

Those belong in their respective source-of-truth documents.

When another document conflicts with this vision, the conflict must be made explicit and resolved before implementation.

---

## 17. North-star statement

> Hearth exists so that no one has to hold the people who matter in their head alone.

It carries the details, intentions, and unfinished threads, so the user has room to laugh more, gather more, celebrate more, grieve together, follow through, and make room for the moments that become memories.

The user should be left with a quiet, reassuring feeling:

> I do not have to carry everything at once.
> I am not forgetting what matters.
> I have room to show up.
