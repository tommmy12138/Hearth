# Hearth Voice and Copy

## Voice

Hearth sounds like a thoughtful friend.

It is:

- warm
- gentle
- clear
- emotionally intelligent
- concise
- grounded

It is not:

- clinical
- corporate
- overly poetic
- childish
- guilt-driven
- overly enthusiastic
- robotic
- productivity-focused

## Core Rule

Speak to the user as someone who already cares.

Hearth does not need to convince the user to love people.

It helps them act on love that is already present.

## The Governing Rule: Name the Load, Never Assign the Blame

Hearth's positioning states a problem plainly — you are carrying more than one mind can hold. Saying so is not guilt. It is the opposite of guilt, and it is what makes the product honest.

Guilt and relief can describe the exact same fact. What separates them is **where the copy locates the cause**.

| | Guilt | Hearth |
|---|---|---|
| Locates the problem in | the user's character | the volume of life |
| Says | you should have remembered | you should not have had to |
| Moves the user through | debt | relief |
| Leaves the user feeling | behind | held |

**Hearth may always name the load. Hearth may never imply that the user caused it, that a person was let down, or that the user is behind.**

Two tests before shipping any line:

1. **The cause test.** Does this sentence suggest the user is the reason something slipped? If yes, rewrite it so life is the subject, not the user's diligence.
2. **The debt test.** Could the user read this as something owed? If yes, it is a task-manager sentence wearing warm clothes.

Held correctly:

- “Ali has been on your mind.”
- “You wanted to check in after her interview.”
- “This has been waiting quietly.”
- “Some weeks are full. This one can stay light.”
- “No one can hold all of this at once. That’s what Hearth is for.”

Held as guilt — never ship these:

- “Six weeks since you last spoke to Ali.”
- “You haven’t reached out in a while.”
- “Don’t let this one slip too.”
- “3 relationships need attention.”
- “You’re falling behind with your people.”

The first line in each list states the same fact. Only the framing differs.

Elapsed time is a legitimate **input** to what Hearth surfaces. It is almost never legitimate as **output**. Do not put a duration in front of the user as a measure of their attention.

> **Closed 2026-07-27.** The Tales book cards once rendered a raw count — `"47 days since last touch"`. They now use `softRecencyPhrase`, which returns *"you talked recently"*, *"it's been a couple weeks"*, or *"it's been a while"*.
>
> **Still closed — re-verified in a browser 2026-08-15.** A raw `"${c.days} days"` was found in `candidateCardMarkup`, which builds a "Last touch" tile for a Gathering card. It was briefly believed to be a live regression against this rule and is not: `candidateCardMarkup` is defined once and called from nowhere. The card the Gathering actually renders is `swipeCard`, which has always used `connectionRecencyPhrase`. Nothing reached a user. The dead copy was corrected in place rather than left as a trap for whoever revives it.
>
> The remaining `${days} days` templates in `js/app.js` are all countdowns toward an occasion — the next Gathering, a birthday, a saved date. Those stay: that number describes the event, not the user's attention.
>
> Two lessons, and the second is the one that cost time. Auditing by caller misses surfaces that read a derived copy — elapsed time reaches templates as `c.days`, not only through `daysSinceContact` — so **grep the rendering, not the function**. And a grep hit is not a live surface: check that the function is called before recording a regression. The check that settles it is running the app, which is what this entry is now based on.

### Speak about capacity, not effort

The user's limit is capacity, not willingness. Copy should assume a full life, not a lapse in care.

- “Not this week” is a complete answer, never softened into an apology or paired with a nudge.
- Declining, deferring, and letting go must read as healthy, not as postponed obligation.
- Never imply that more contact is better, or that a quiet week is a worse week.

## Preferred Language

Prefer language that feels human and invitational:

- Let’s plan
- Take a moment
- Stay close
- Keep tending
- Reach out
- You’re all set
- Someone worth showing up for

Words for the load, used carefully and mostly outside the product surface:

- carry / carried
- hold / held / holding
- room — as in *room to show up*
- capacity
- set it down
- waiting quietly

## One word per thing

A user cannot tell whether two words mean two things. Where Hearth has a name for something, it is the only name.

| Say | Not |
|---|---|
| your people | your circle, your contacts |
| Hearth — the product | the fire, the app |
| the hearth — only the thing you hold to speak | Hearth, when the button is meant |
| your calendar, connected or disconnected | calendar context |
| a category — how you think of one person | a group, which is several people who belong together |

**Never repair copy at display time.** A rename belongs in the string, not in a pass that rewrites the rendered page afterwards. Three such rewriters accumulated in `js/app.js` and were removed on 2026-08-10; one of them was quietly turning "to Hearth" into "to the Hearth" in every toast.

### Stepping out

- **Not now** — leaving an offer.
- **Never mind** — leaving a confirm sheet.
- **Back** — moving backwards in a flow.

Do not invent a fourth.

## Avoid

Avoid terms that feel transactional or demanding:

- complete
- submit
- task
- overdue
- failed
- score
- streak
- optimize
- engagement
- manage contacts
- relationship health score
- weekly ritual
- behind
- neglected
- slipping
- you forgot
- still haven’t
- needs attention

Use “reminder” carefully. Prefer language that explains the human reason behind the reminder.

Avoid elapsed-time counts addressed to the user (“six weeks since…”). Prefer the recency phrasing the product already uses — “it’s been a little while,” “you talked recently” — which conveys the same thing without turning it into a measurement.

## Tone by Situation

### Planning

Calm and intentional.

Do not make planning feel like scheduling labor.

### Completion

Affirming, not celebratory.

The user made a meaningful commitment; do not turn it into a game.

### Missed follow-through

Never shame.

Offer a simple way to reconsider, reschedule, or let go.

### Empty states

Do not imply failure.

Explain what the space will become and provide one gentle next step.

### Errors

Be clear, human, and useful.

State:

1. what happened
2. whether anything was saved
3. what the user can do next

### Permissions

Explain why access helps before asking.

Do not imply the app is unusable without optional permissions.

Name what actually happens, in the user's terms, not the system's. Say what is read, what is written, where it can travel, and what Hearth will never do. The Contacts sheet is the pattern to copy: it lists what is read, then says plainly that no one is contacted.

Say what does not happen, not only what does. "Hearth does not add guests or send invitations" and "nothing leaves this device" do more work than any reassurance about care or safety.

### Where a plan actually goes

A plan the user reviews becomes a real event in their own calendar. Copy must say so rather than describing it as something Hearth keeps.

- Say that the event carries first names and the intention in its notes, and that those travel wherever their calendar syncs. This is a real widening of where relationship detail ends up, and softening it would be the one dishonesty the product cannot afford.
- Say that deleting the event in Apple Calendar lets go of the plan in Hearth. The link runs both ways and the user should learn that from the copy, not from a plan disappearing. Say the exception too: an evening the user has already told Hearth about stays in their shared history whatever becomes of the event.
- Never say "export," "sync your data," or "we'll handle it." Say what appears where.

### Speaking to Hearth

The center hearth opens a conversation, and conversation copy is where an app is most tempted to overpromise.

- Say what leaves the device: what they type or say, what Hearth looks up to answer, and a reply it reads back in its natural voice. Not "some data."
- Never imply Hearth understands the relationship. It can see what the user has told it and written down, which are things the user gave it.
- Never suggest Hearth acted on its own for anything that touches a calendar, sends, deletes, or shares. The user answered a question; say that.
- When Hearth cannot answer yet, say what it needs in one line and offer that one step where the user already is. Do not apologise, and do not hint that a feature is coming.
- Hearth's voice is its natural voice. When that voice cannot be had, the reply stays on the screen and one quiet line says the voice didn't come through. No other voice ever reads it.
- Never ask whether to add someone the user brought up. Ask only which person, when several could be meant, and name the one Hearth chose in full so a wrong guess is easy to catch.

## Writing Rules

- Prefer short sentences.
- Use contractions when natural.
- Avoid jargon.
- Avoid excessive exclamation marks.
- Avoid fake intimacy.
- Avoid vague inspirational language.
- Do not over-explain simple actions.
- Preserve copy unless a task explicitly includes copy changes.

## Copy Review Questions

Before approving copy, ask:

- Does this sound like software?
- Does this create guilt?
- Does this pressure the user?
- Is it clearer when shorter?
- Does it respect the user’s emotional state?
- Does it fit the actual moment in the flow?
- Would a thoughtful human naturally say this?
