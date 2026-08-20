# Hearth Onboarding

> **Planning reference:** This file does not override approved current-product documents, accepted decisions in `docs/DECISIONS.md`, or verified current behavior.

**Status:** Partly superseded — the recommended flow below describes onboarding as it was before 2026-08-18 and no longer matches the product
**Last reviewed:** 2026-08-19

> ## Superseded: read this first
>
> **The flow in "Recommended flow" was deleted on 2026-08-18.** Hearth no longer asks the user
> to add a person, pick a category, or connect anything before entering. Building toward the
> sequence below would rebuild something that was deliberately removed.
>
> **What ships now** is four quiet screens and then a conversation:
>
> 1. **Live more fully** — the promise, and one supporting line. No feature list, no tour.
> 2. **What should I call you?** — their name, acknowledged as its own moment.
> 3. **How should I be with you?** — manner, stored as an instruction sentence rather than an
>    enum, because "be warm but challenge me when I'm making excuses" does not survive being
>    reduced to one of three buttons.
> 4. **How should I sound?** — two voices. Ten would be a configuration task; two is a choice.
>
> Then the shell dissolves, the firelight comes up underneath, and the meeting begins: Hearth
> greets them by name, offers its own name for them to change ("The founder calls me Andie. But
> this Hearth is yours."), invites "tell me about you", asks at most two follow-ups, and says
> **"That's plenty for now."** Permissions are offered inside that conversation — value first,
> one sentence each, declining costs nothing and is never raised again. It closes on **"So —
> what's on your mind right now?"**
>
> **It creates no people.** Someone mentioned goes to `hearth_self_v1` as a sentence, not to My
> Folks as a record. Promotion remains a deliberate act with a stated reason.
>
> - Every line of copy: `js/onboarding/onboarding-script.js`
> - The flags and phases: `js/onboarding/onboarding-state.js`
> - The sequence: `js/onboarding/onboarding-flow.js`
> - The decision: `docs/DECISIONS.md`, 2026-08-18
> - **Still intended, not built:** the optional guided tour, "Want me to show you around?"
>
> **The sections below that remain correct** and should still be honoured: Principles, Required
> states, Permissions, Accessibility, and Acceptance criteria. They describe qualities rather
> than a screen order, and the first meeting satisfies them.

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user understands Hearth, adds at least one meaningful person or intentionally continues without doing so, and reaches a usable product state without surrendering unnecessary data.

## Principles

- demonstrate value quickly
- ask only what is needed
- permissions are contextual and optional
- no survey-heavy setup
- manual entry always works
- “add people later” remains clear
- preserve dignity if the user is not ready to choose someone

## Recommended flow — SUPERSEDED 2026-08-18, see the note at the top

1. Welcome and product promise.
2. Explain that Hearth begins with people who matter.
3. Add one person manually or from Contacts.
4. Optionally add basic relationship context.
5. Explain the first useful action.
6. Request only the permission needed for that action.
7. Enter Hearth or Tending with a meaningful next step.

The exact number of screens is not fixed.

## Required states

- first launch
- returning incomplete user
- no Contacts permission
- limited Contacts
- duplicate contact
- manual person
- user skips
- permission denied
- interrupted
- restored draft
- error

## Permissions

Contacts, Calendar, Photos, video, notifications, and AI should not be front-loaded as a wall of prompts.

Each explainer states value, access, optionality, and fallback.

## Accessibility

- full VoiceOver path
- large Dynamic Type
- persistent labels
- no gesture-only action
- focus restoration after system prompt
- clear skip behavior

## Analytics

Measure flow completion and permission outcomes without names or relationship content.

## Acceptance criteria

- user can complete without Contacts
- user can add a person manually
- user can skip and recover later
- no permission request lacks context
- interrupted onboarding resumes coherently
- no duplicate person is silently created
- first destination provides clear value

## Open decisions

- exact welcome copy
- whether Calendar appears during onboarding
- whether AI explanation appears during onboarding
- exact first destination
