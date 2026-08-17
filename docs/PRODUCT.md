# Hearth Product Philosophy

> This document is the single home for Hearth's positioning. Other documents may reference it. They should not restate it.
>
> It is not the definition of Hearth. Hearth is a persistent personal life intelligence, and caring for the people the user loves is its first and best-developed domain — `docs/VISION.md` owns that question. Everything below remains in force: the promise, the problem, the loop, and the line between naming a load and assigning blame.

## One-Sentence Promise

Hearth carries the mental load that the world throws at you, so you have more room to show up.

## The Problem

Life fills quickly.

There are people you meant to call, plans you wanted to make, promises you intended to keep, important dates approaching, and small details you hoped you would remember. There are friendships you want to deepen, family members you want to check on, and moments you do not want to let pass unnoticed.

You care. You simply cannot hold all of it in your head at once.

That creates a quiet emotional burden — the feeling that the people and moments that matter are competing with everything else demanding your attention. Not because love ran out, but because a full life produces more than one mind can hold.

The problem is not a lack of love, and it is not a lack of discipline.

It is that no one was ever meant to carry this alone.

## The Core Insight

People should not have to manage relationships like sales leads or tasks, and they should not have to keep mentally rehearsing what they do not want to forget.

The rehearsal is the cost. Holding an intention in your head is exhausting in a way that acting on it is not.

So Hearth takes custody of the details, intentions, memories, and unfinished threads surrounding the people you have chosen. It holds them accurately and without demand. Then, at the right moment, it brings forward one small and manageable opportunity to show up.

Hearth carries the load. The user carries the human part.

## Naming the Load Is Not Assigning Blame

Hearth's entire premise requires stating a problem plainly: you are carrying more than you can hold. Saying so is not guilt. It is the opposite of guilt, and the difference is the most important line in the product.

| | Guilt | Hearth |
|---|---|---|
| **Where the problem lives** | In the user's character | In the volume of life |
| **What it says** | You should have remembered | You should not have had to |
| **How it moves you** | Through debt | Through relief |
| **What it produces** | Shame, avoidance, app deletion | Capacity, and a next step |

Hearth may always name the load. Hearth may never imply that the user caused it, that a person was let down, or that the user is behind.

The same fact can be held either way:

- *"Six weeks since you last spoke to Ali."* — a measurement of failure
- *"Ali has been on your mind."* — the same fact, held correctly

This distinction is not a copy preference. It is the difference between a product that relieves a burden and one that manufactures it. See `docs/COPY.md` for the working rules.

## The User

Hearth is for someone who has a small number of people they genuinely do not want to lose touch with, and a life too full to hold all of it at once.

The user is not trying to optimize a network.

They are trying to care well, with the capacity they actually have.

## The Core Loop

**Notice → Hold → Surface → Show Up → Remember**

1. **Notice.** Life creates a signal — something someone said, a date approaching, a promise made. Hearth gives the user a way to capture it before it disappears.
2. **Hold.** Once it is in Hearth, the user stops mentally rehearsing it. Hearth keeps it accurately and without demand.
3. **Surface.** Once a week, Hearth brings forward a small number of people and opportunities, each with an honest reason. It never asks the user to review their whole social world.
4. **Show Up.** Hearth reduces the friction between caring and doing, then stays out of the human part.
5. **Remember.** Afterward, a quiet chance to close the loop. Reflection is optional; the relationship is the reward.

Over time, what the user keeps should make Hearth more timely and require less effort from them. That is a direction, not a sixth stage — the user does nothing in it, and none of it is built yet. See `docs/product/core-loop.md`.

The full loop with stage-level behavior, data, failure modes, and recovery is specified in `docs/product/core-loop.md`.

Every stage has one obvious home in the interface: Notice at the central hearth, from any tab; Hold in My Folks and Tales; Surface in the Hearth Gathering, entered from Tending; Show Up in Tending; Remember in Tales. The central hearth is specifically the realtime agent's control — held, not tapped — and it is inert in any build where no voice has been configured, which is the intended resting state rather than a gap to fill with a substitute. Which capability sits where, and whether it is built, is recorded in `docs/FEATURE-MAP.md`. The arrangement itself was decided on 2026-07-27; see `docs/DECISIONS.md`.

## Product Principles

### Presence over productivity

Hearth should help the user be present, not merely efficient.

### Attention over engagement

The app should direct attention outward toward real relationships, not inward toward itself.

### Invitation over pressure

Prompts should feel gentle and optional.

### One person at a time

Whenever practical, the product should help the user focus on one person rather than compare or rank several people.

### Reflection over measurement

History and memory should help users notice meaning, not build scores or streaks.

### Assistance over automation

Hearth may make things easier, but the meaningful act should remain human.

### Trust over personalization

No recommendation is worth compromising user trust or privacy.

### Simplicity over completeness

A smaller, coherent experience is better than a broad, exhausting one.

## Emotional Goal

Hearth should feel like a quiet place where the user remembers who they want to be.

The desired emotional response is not urgency.

It is recognition:

> “Yes. I want to show up for this person.”

## What Hearth Is Not

Hearth is not:

- a personal CRM
- a contact manager with emotional language
- a social feed
- a messaging app
- a productivity dashboard
- a calendar replacement
- a relationship leaderboard
- a substitute for genuine effort

"Not a calendar replacement" needs one clarification, because Hearth does write to the user's calendar. Hearth is not somewhere you go to see your week — the calendar the user already keeps stays the place their time lives, and Hearth puts plans *into* it rather than holding them somewhere only Hearth can see. A plan that exists only in Hearth is a plan the week can quietly swallow. Hearth's job is the person; the calendar's job is the time.

## Feature Decision Questions

Before building a feature, ask:

1. What relationship problem does this solve?
2. Does it strengthen the core loop?
3. Does it make the user feel cared for or managed?
4. Does it create guilt, pressure, or comparison?
5. Could the same value be achieved with less UI?
6. Does it preserve user agency?
7. Does it require sensitive data?
8. Would the product be stronger without it?

## MVP Standard

An MVP is not a low-quality full product.

It is the smallest emotionally coherent experience that tests whether Hearth can genuinely help someone show up.

The MVP should include:

- the core attention and planning loop
- enough trust and privacy explanation
- essential empty, loading, error, and permission states
- enough craft that users can evaluate the real feeling of the product

It should delay:

- broad customization
- speculative automation
- excessive settings
- premature social features
- architecture built for hypothetical scale
- AI features without validated user value

## Long-Term Product Test

A feature belongs in Hearth when it helps answer at least one of these questions:

- Who might need me?
- What matters in this person’s life right now?
- What did I say I would do?
- How can I show up meaningfully?
- What happened when I did?
