# Hearth — Project Instructions

## Purpose

Hearth is a persistent personal life intelligence, built iOS-first. Caring for the people you love is its first and best-developed domain, not its definition.

> Hearth carries the mental load that the world throws at you, so you have more room to show up.

Life fills quickly. There are people you meant to call, plans you wanted to make, promises you intended to keep, dates approaching, and small details you hoped you would remember. There are friendships you want to deepen, family you want to check on, and moments you do not want to let pass unnoticed.

You care. You simply cannot hold all of it in your head at once.

That is not a failure of love. It is the ordinary arithmetic of a full life.

Hearth holds those details, intentions, memories, and unfinished threads for you. Then, at the right moment, it brings forward one small and manageable opportunity to show up. Hearth does not manage relationships, rank people, automate affection, or reduce connection to a score. It remembers what you asked it to remember, helps you notice what might otherwise pass by, and makes the next human action easier.

The goal is not only to keep relationships from fading. It is to help you participate more fully in your own life — to laugh more, gather more, celebrate more, grieve together, follow through, and make room for the moments that become memories.

Hearth should leave the user with a quiet, reassuring feeling:

> I do not have to carry everything at once.
> I am not forgetting what matters.
> I have room to show up.

Hearth is not a productivity app that happens to involve relationships.

### What Hearth is, for anyone making a technical decision

Read `docs/VISION.md` before an architectural or AI decision, and `docs/architecture/life-model.md` before touching data, context, or tools. The short form:

- **Hearth is a persistent personal life intelligence, not a reminder app.** A user should eventually be able to talk to Hearth about their life — people, plans, commitments, memories, things they are worried about, things they have forgotten — and be understood. Reminders, notifications, and prompts are capabilities Hearth has, not what Hearth is.
- **The Life Model is the structured source of truth about the user's world.** People, relationships, events, plans, commitments, memories, facts, preferences. A language model reasons over it; it never becomes it. Nothing important lives only in prompt history, transcripts, embeddings, or model summaries.
- **The intelligence retrieves context on demand through deterministic tools.** It does not receive the user's whole life in a prompt. Tools speak life-domain concepts — person, plan, commitment, memory, availability — never storage or UI state.
- **Deterministic software holds what is true; the model decides what is worth saying about it.** Identity, dates, persistence, validation, permissions, transactions, and undo are software's job. Never use AI to compensate for weak deterministic architecture, and never rely on a prompt to maintain data integrity.
- **Tending, the Gathering, the calendar, notifications, memories, and person pages are surfaces and capabilities**, not the definition of Hearth. Each is a projection of the Life Model or a channel for acting on it.
- **New architecture should reduce the software the user must consciously manage.** A capability that exists only as a screen is one the user has to remember to go and use. Test every decision against: *would this still make sense if the user talked to Hearth far more often than they opened the app?*
- **Preserve user agency.** Consequential actions stay the user's, important actions stay inspectable and correctable, and Hearth will be wrong often enough that correction is a first-class operation rather than a settings screen.

None of this authorizes speculative code. `docs/architecture/life-model.md` §15 lists what specifically not to build.

### Naming the load is not assigning blame

Hearth is built on the claim that the load is real and that no one could carry it alone. Saying so plainly is the opposite of guilt, and this distinction governs all product language:

- Guilt locates the problem in the user. Hearth locates it in the volume of life.
- Guilt says *you should have remembered*. Hearth says *you should not have had to*.
- Guilt motivates through debt. Hearth relieves through capacity.

Hearth may always name the load. Hearth may never imply that the user caused it, that a person was let down, or that the user is behind. "Six weeks since you spoke to Ali" is a measurement of failure. "Ali has been on your mind" is the same fact, held correctly.

This file defines how to build Hearth well.

## Instruction Ownership

- `AGENTS.md` is the canonical shared repository policy for Hearth.
- Put shared product, engineering, safety, workflow, and verification rules here.
- Tool-specific entry files may import this policy and add only tool-specific routing; do not duplicate the shared rules.
- If tool-specific guidance conflicts with this file, follow this file for shared Hearth policy and surface the conflict to the owner.

---

## Current Technical State

- The current product is an interactive HTML, CSS, and JavaScript prototype used to validate behavior and design before native iOS implementation.
- The working application begins at `index.html`.
- `archive/` is reserved; the complete pre-hardening browser baseline is Git commit `e514613`.
- Never modify files inside `archive/`.
- Preserve existing functionality before reorganizing or refactoring.
- Do not introduce a framework, package manager, build system, backend, database, or dependency unless explicitly requested.
- Do not convert the project to React, Vue, Next.js, Swift, or SwiftUI without explicit approval.

Treat the current prototype as a product-validation environment, not automatically as production-ready architecture.

Most of the application lives in `js/app.js`, which is long, cascade-dependent, and full of later blocks that deliberately override earlier ones. `css/styles.css` is the same. Do not reorder, merge, or deduplicate either without reading why the duplication exists. Four smaller directories own real boundaries and should be edited there rather than in `app.js`:

| Directory | Owns |
|---|---|
| `js/domain/` | Occurrences and calendar links — the plan records and their sync state |
| `js/calendar/` | The EventKit boundary, the sync coordinator, and the calendar surface |
| `js/commands/` | The one command layer every mutation passes through, tap or agent |
| `js/agent/`, `js/integrations/` | The agent kernel, the intelligence runtime, the bridge that registers Hearth's typed tools, and the conversation sheet with its speech in and natural voice out. The realtime session coordinator is dormant: the app no longer loads it |

Tests are `node --test tests/*.mjs`. `tests/browser-smoke.mjs` is different from the rest: it drives a real Chrome over CDP and needs one running with `--remote-debugging-port`, addressed by `HEARTH_CDP`. It will fail with a connection error rather than a test failure if no browser is listening.

## Specialist Workflow

For meaningful work, use the Hearth specialist definitions for the active tool:

- **Codex:** use `.codex/agents/`.
- **Claude Code:** use `.claude/agents/`.

These directories provide equivalent implementations of the same Hearth roles. Do not invoke both versions of a role. While working in this repository, prefer a project-scoped Hearth specialist over a matching generic or global specialist. Use only the specialists justified by the task's risk and scope. Small factual questions, tiny obvious edits, and single-command checks do not need delegation.

Invoke specialists by risk:

- **Hearth Lead:** cross-functional or ambiguous work, multiple specialists, conflicting authority, milestones, demos, and release readiness.
- **Hearth Architect:** persistence, data ownership, integrations, AI boundaries, privacy, migrations, dependencies, navigation ownership, and cross-feature state.
- **Hearth Developer:** bounded implementation after the intended behavior and governing decisions are clear.
- **Hearth Experience:** visible UI/UX, copy, permissions, AI consent, accessibility, motion, themes, emotional safety, and fidelity review.
- **Hearth Logic/QA:** defect reproduction, behavior or persistence changes, permissions and integration fallbacks, regression checks, and Go/No-Go verification.

For multi-specialist work, follow this sequence:

1. The main agent or Hearth Lead establishes outcome, scope, governing documents, and unresolved decisions.
2. Relevant reviewers inspect independently and return evidence, severity, and bounded recommendations.
3. The main agent reconciles conflicts and confirms any material scope decision with the owner.
4. One Hearth Developer owns each overlapping file set; do not run parallel writers on the same files.
5. Hearth Logic/QA verifies behavior, and Hearth Experience or Hearth Architect performs the relevant independent review.
6. The main agent returns the final readiness recommendation, tested evidence, gaps, and next decision. The owner is final authority.

Use one shared severity scale:

- **Blocking:** prevents the stated outcome or creates unacceptable correctness, data-loss, security, privacy, or accessibility risk.
- **Important:** material risk or regression that should be corrected, but a safe bounded workaround or reduced scope exists.
- **Polish:** non-blocking quality improvement.

---

## Product Standard

Hearth should feel:

- warm
- calm
- intimate
- intentional
- emotionally intelligent
- human
- native to iOS

Hearth should never feel:

- like a CRM
- like a sales tool
- like a productivity dashboard
- like a task manager
- like a gamified social network
- clinical
- corporate
- demanding
- crowded

The product should help users feel:

- encouraged
- understood
- hopeful
- calm
- intentional
- closer to the people who matter

The product should never make users feel:

- guilty
- judged
- behind
- manipulated
- overwhelmed
- socially obligated
- responsible for maintaining a score

When two solutions are technically equal, choose the one that feels warmer, calmer, simpler, and more trustworthy.

---

## What Hearth Optimizes For

In order:

1. Trust
2. Emotional warmth
3. Simplicity
4. Clarity
5. Reliability
6. Beauty
7. Speed
8. Feature count

Do not optimize engagement at the expense of meaning.

---

## Product Principles

1. Relationships are not tasks.
2. Carrying the load is the product; the user carries only the human part.
3. Capacity is finite, so attention must feel finite. Many people may live in Hearth; only a few may ask for attention at once.
4. Passing is a healthy answer. "Not this week" is capacity, not failure.
5. Recommendations should feel caring rather than demanding.
6. Hearth should reduce guilt, pressure, and social obligation.
7. Hearth focuses on a small number of meaningful relationships.
8. Every interaction should feel gentle and intentional.
9. Attention matters more than app engagement.
10. Reflection matters more than measurement.
11. Assistance matters more than automation.
12. Privacy matters more than personalization.
13. Simplicity matters more than completeness.
14. Minimize onboarding friction.
15. Calendar, contacts, photos, and notifications must feel optional and clearly explained.
16. The app should lead out of itself. Success is more time in life, not more time in Hearth.

---

## Product Boundaries

Hearth is not:

- a CRM
- a social network
- a messaging platform
- a calendar replacement
- a task manager
- a relationship scorecard
- a streak app

Hearth should assist genuine human effort, not replace it.

Hearth never:

- ranks people
- gamifies relationships
- creates guilt
- rewards app opens
- sends notifications merely to increase engagement
- pressures users to contact someone
- treats relationships as tasks
- diagnoses relationship health
- infers emotions with false certainty
- replaces a meaningful human action with automation

---

## Established Product Decisions

- Hearth is iOS-first.
- Do not create hover-dependent interactions.
- The Hearth page is the emotional center of the product.
- Primary product areas include Hearth, Tending, and You.
- The primary weekly planning flow presents one focused person at a time.
- Swipe right means the user wants to make a plan.
- Swipe left means “not this week,” not rejection.
- Calendar connection is optional and can later be managed from You.
- Hearth and Apple Calendar are one shared layer, not an export. A reviewed plan becomes a real calendar event, editing it in Hearth edits that event, and deleting the event in Apple Calendar lets go of the plan here. Hearth never adds attendees and never sends invitations.
- The center hearth is the door to Hearth: a tap opens the conversation over whatever screen the user is already on, and a hold opens it listening. It is never a destination the user is sent to, and closing the conversation returns the user exactly where they were. The realtime voice is retired from the app and is in no pathway.
- Hearth's voice is its natural voice or nothing. A reply is never read in the phone's own voice: when the natural voice cannot be had, the reply stays on the screen and nothing reads it.
- A person the user brings up belongs in My Folks once who they are is settled. Hearth asks which person when several could be meant, and never whether to add them. Contacts are a directory Hearth recognises people by, never a roster it imports.
- Configuration and consent are separate questions. What is possible is decided by whoever deploys Hearth; what is permitted is decided by the user, is versioned, and is asked before anything is captured.
- Spoken assent is not approval. Anything that touches a calendar, deletes, or shares is answered by a person acting in Hearth.
- The bottom navigation should remain persistent where appropriate.
- Notifications should gently invite, never pressure.
- History exists for reflection, not streaks.
- AI may recommend; the user decides.
- Hearth states what it recorded and does not interpret what it did not see. It never tells the user what a memory meant or what a relationship pattern is.
- Use “Hearth Gathering,” not “Hearth Evening.”
- Avoid calling the planning experience a “weekly ritual” unless specifically requested.
- Use “Group Memory,” not “Circle Book.”
- Completion may show a warm full-screen affirmation.
- Transitions should feel smooth and deliberate, never abrupt.
- Use the established Hearth spark visual instead of generic circles, stars, or yellow placeholders.

Before revisiting an established decision, read `docs/DECISIONS.md`.

---

## Working Process

For meaningful tasks:

1. Inspect `git status`.
2. Read the directly relevant files.
3. Explain what currently controls the requested behavior.
4. Identify the root cause, design issue, or product question.
5. Identify affected files and likely regressions.
6. Propose the smallest safe implementation plan.
7. Wait for approval before major redesigns, architecture changes, deletion, dependency changes, or broad refactors.
8. Change only related and necessary code.
9. Review the diff.
10. Check syntax and references.
11. Test the affected interaction when possible.
12. Check nearby interactions for regressions.
13. Summarize exactly what changed.
14. List every modified file.
15. State what was tested, statically inspected, and not verified.

Do not jump directly into broad edits.

For small, obvious changes, proceed directly while keeping the change focused.

---

## Engineering Standards

- Prefer the smallest safe diff.
- Preserve unrelated behavior, copy, layout, navigation, and animation.
- Do not silently change unrelated code.
- Do not rewrite an entire file when a targeted edit is sufficient.
- Do not refactor while fixing a focused bug unless the refactor is required.
- Prefer simple solutions over clever abstractions.
- Use clear, descriptive names.
- Avoid unnecessary global variables.
- Avoid inline event handlers in new code.
- Do not duplicate functions or CSS rules.
- Do not leave dead code, commented-out experiments, or debug output.
- Do not add frameworks or dependencies without approval.
- Do not rewrite working systems merely because they could be cleaner.
- Treat code and Git history as the implementation source of truth.
- Store durable product decisions in `docs/DECISIONS.md`, not only in chat.

---

## Design Direction

Before meaningful UI work, read `docs/DESIGN.md`.

The visual character should be warm, editorial, spacious, calm, emotionally intimate, and native to iOS.

Avoid:

- bright corporate dashboards
- excessive gradients
- neon colors
- heavy shadows
- overly rounded bubble interfaces
- dense information layouts
- yellow circle placeholders
- unnecessary animation
- Android-specific patterns
- desktop hover effects
- cards nested inside cards without purpose
- competing primary actions

Prefer one obvious action over several competing actions.

The interface should help the user notice people, not software.

---

## Design Consistency

Before adding a new visual value:

1. Search for an existing design token or established value.
2. Reuse existing colors, spacing, typography, radii, shadows, and component patterns.
3. Do not add near-duplicate CSS values without a clear reason.
4. Preserve Light Mode and Dark Mode behavior.
5. Check common mobile widths.
6. Respect iPhone safe areas and bottom-navigation spacing.
7. Keep important content visible without unnecessary scrolling when practical.
8. Check long names, long copy, and text scaling.

Do not add extra cards, buttons, settings, navigation, animation, customization, or AI unless they clearly improve the core experience.

---

## Accessibility

Accessibility is part of the design, not a final polish pass.

For meaningful UI changes:

- maintain readable contrast
- do not communicate meaning through color alone
- give icon-only controls accessible labels
- use semantic HTML where possible
- preserve visible keyboard focus states
- use proper button elements for actions
- respect reduced-motion preferences
- ensure text can grow without clipping or overlap
- use mobile-appropriate touch targets
- preserve logical reading order
- prevent the keyboard from hiding inputs or actions

---

## Motion

Motion exists to communicate:

- what changed
- where something came from
- where it went
- what now deserves attention

Prefer:

- gentle fades
- subtle scale
- restrained movement
- smooth state transitions

Avoid:

- abrupt appearance or disappearance
- excessive bounce
- animation that delays the user
- celebration for ordinary actions
- motion added only because it looks impressive

Completion should feel rewarding, not gamified.

---

## Copy Rules

Before changing user-facing language, read `docs/COPY.md`.

Do not change copy incidentally while fixing layout or code.

Hearth copy should sound like a thoughtful friend, not software.

Avoid language that feels:

- clinical
- corporate
- transactional
- demanding
- guilt-based
- productivity-driven

Prefer clear, warm, concise language that assumes the user already cares.

---

## AI Rules

Before changing AI-powered behavior, read `docs/AI.md`. For the layer separation, the tool boundary, and what the model may and may not own, read `docs/architecture/life-model.md`.

AI inside Hearth should:

- support attention
- offer suggestions rather than commands
- preserve user agency
- communicate uncertainty honestly
- avoid pretending to understand relationships better than the user
- minimize sensitive-data exposure
- use deterministic logic when it is clearer and more reliable
- fail gracefully when output is unavailable, malformed, slow, or irrelevant

AI carries attention. The user carries intention.

---

## Testing Checklist

For meaningful UI changes, verify when possible:

- the page loads without console errors
- navigation still works
- buttons and swipe interactions still work
- modals open and close correctly
- the Hearth planning flow can be completed
- the completion affirmation appears correctly
- Dark Mode remains legible
- text can scale without breaking layout
- mobile layout does not overflow horizontally
- content is not hidden behind bottom navigation
- the keyboard does not hide fields or actions
- existing animations remain smooth
- reduced-motion behavior remains appropriate
- nearby flows still work

When the change touches the calendar or the agent, also verify:

- the calendar sheet opens by tap, and closing it returns the user exactly where they were, with any half-made plan intact
- a plan committed to the calendar reports honestly whether the external write actually happened
- a `confirmation_required` action can be answered, and answering it returns the session to listening
- the center hearth opens the conversation over the current screen, and closing it returns the user exactly where they were
- a spoken reply is heard in Hearth's natural voice or not at all, and the reply on screen is exactly what was said

---

## Verification Language

Use these terms accurately:

- **Tested:** the behavior was actually run and observed.
- **Statically inspected:** the code was reviewed, but the behavior was not executed.
- **Not verified:** the available environment did not allow confirmation.

Never say “fixed” merely because code was edited.

When the owner says something still does not work:

1. Treat that report as valid evidence.
2. Inspect the current saved implementation.
3. Trace the full interaction from trigger to failure.
4. Do not repeat the same unverified solution.
5. Explain why the previous attempt was insufficient.

---

## Git and Command Safety

- Check `git status` before broad or risky work.
- Never modify files in `archive/`.
- Never run destructive Git commands without explicit permission.
- Do not commit, push, reset, force-push, discard changes, or delete branches unless explicitly asked.
- Keep changes focused so they can be reverted cleanly.
- Briefly explain unfamiliar commands before running them.
- Prefer commands limited to this repository.
- Do not install global dependencies without explicit permission.
- Do not delete files or directories without explicit permission.
- Never expose, print, commit, or store passwords, API keys, access tokens, or personal user data.

---

## Communication Style

- Assume the owner is learning software development.
- Use plain language without talking down to them.
- Explain unfamiliar terminal commands.
- Distinguish prototype fixes from production-ready implementation.
- Be direct about tradeoffs.
- Do not claim something was tested unless it was actually tested.
- Be honest about uncertainty.
- When there are several possibilities, recommend one path rather than overwhelming the owner with options.

---

## Context Loading

Load only the documentation relevant to the task.

- Read `docs/VISION.md` for what Hearth is, before any architectural or AI direction decision.
- Read `docs/architecture/life-model.md` for the Life Model, context retrieval, the tool boundary, provenance, temporal state, and agency tiers.
- Read `docs/PRODUCT.md` for product intent or feature decisions.
- Read `docs/DESIGN.md` for UI, interaction, motion, accessibility, or visual-system work.
- Read `docs/COPY.md` before changing user-facing text.
- Read `docs/AI.md` for AI behavior, recommendations, data use, or privacy.
- Read `docs/DECISIONS.md` before revisiting established decisions.

Do not load every document by default.

---

## If You Are Unsure

Choose the option that:

- feels calmer
- asks less of the user
- preserves trust
- requires fewer decisions
- removes more than it adds
- feels native to iOS
- keeps attention on people rather than the app
- would still feel appropriate years from now

If a feature exists mainly because it is technically interesting, it probably does not belong in Hearth.

---

## Definition of Done

A task is not complete merely because the code compiles or the file was edited.

It is complete when:

- the requested behavior works
- nearby behavior still works
- the visual result matches Hearth
- the interaction feels natural
- the interface feels calm
- accessibility is respected
- important edge states are handled
- no new console errors are introduced
- the implementation remains understandable
- no unnecessary complexity was introduced
- every modified file is identified
- testing and uncertainty are honestly reported

The best response to Hearth is not:

> “That is clever.”

It is:

> “I forgot I was using an app.”
