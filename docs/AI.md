# AI Inside Hearth

## Purpose

AI in Hearth should help the user notice, remember, reflect, and plan.

It should not replace human judgment or simulate certainty about relationships.

## Where the intelligence sits

Hearth is a persistent personal life intelligence (`docs/VISION.md`). That makes the intelligence layer central to what Hearth is becoming, and makes the boundaries in this document more important rather than less.

Three sentences govern everything below, and the full architecture is `docs/architecture/life-model.md`:

- **The model reasons over the Life Model. It does not become it.** Hearth's structured records are the source of truth. Nothing important may live only in prompt history, transcripts, embeddings, or model summaries.
- **The model retrieves the context it needs, when it needs it.** It is not handed the user's life. Bounded, on-demand retrieval is a correctness and privacy requirement, not a token budget.
- **Semantic interpretation may be probabilistic. Persistence behavior may not.** The model decides what a sentence means; deterministic software decides what may be written.

## Core Principle

AI carries attention.

The user carries intention.

Hearth's promise is to carry the mental load. AI is one way to do that, and today it is not the main one — nearly everything the user experiences as intelligence is deterministic local logic, as the next section sets out. Its job is to reduce what the user must hold or re-enter — never to generate more material for them to read, decide about, or verify. An AI feature that adds review work has moved load onto the user, not off them.

That test does not soften as the intelligence grows. A conversational Hearth that produces more for the user to check is a worse product than the deterministic one it replaced.

## What Is Actually AI Today

**Current implementation status, as of 2026-08-10.** Keep this section accurate; it exists so that no one — including a tester or a future agent — mistakes a rule for a model.

Everything the user experiences as intelligence in the core loop is **deterministic local logic**, not a language model:

| Surface | What actually produces it |
|---|---|
| Why someone surfaced in the Gathering | A scoring function over dates, elapsed time, and category cadence |
| The "Why now" sentence | Templated text selected by that score's inputs |
| Suggested destinations in manual memory review | Local regex rules (`processor:'local_rules_v1'`) — name matching, date detection, follow-up trigger words |
| The "This book" line on a person's page | A count and a date. It describes the book; it does not interpret it |
| Suggested times | Calendar free/busy windows and event locations, when permitted |

There is no surface where Hearth infers what a memory *meant*. Keyword-derived claims about a relationship were removed on 2026-08-09 after they were found asserting things that had never happened; see that entry in `docs/DECISIONS.md` before reintroducing anything of the kind.

Three model-backed capabilities exist, all optional, all off by default, and none in the core loop:

1. **Optional written reflections** — a self-hosted endpoint the user configures, used solely to soften wording on an already-saved card. With nothing configured, everything falls back silently.
2. **The realtime agent** — Hearth's voice, described below. Since 2026-08-16 it may also keep what it is told: durable facts, preferences, life events, memories, and intentions, written through a policy layer that decides what may be persisted. This is the first place a model's judgment reaches durable storage, so read *What Hearth was told, and how it is held* below before changing it.
3. **Typed conversation** — the shared intelligence runtime, described in *Talking with Hearth* below. Same kernel, same tools, same command layer as the realtime harness; a different way in. Added 2026-08-17. Since 2026-09-24 it can also be spoken to in the app — words recognized on the device in, the reply read out — and since 2026-09-26 that reply is read in a natural voice made by OpenAI's speech model, with the device's own voice as the fallback until 2026-09-28 and no fallback since, as described in *Speaking to the conversation* below; it is still this one conversation, not the realtime agent, and since 2026-09-28 the center hearth opens it.

**No language model has driven any of this in this repository.** The runtime, the adapter, the tools and the evaluation suite are all built and tested; the suite runs against a scripted model that emits the tool sequences a competent one would. Whether a real model exercises good judgment — what it decides is durable, which person it thinks was meant, whether it declines to keep filler — is **unverified**, and no statement in this repository should be read as claiming otherwise.

**As of 2026-09-26 the production path is wired end to end, and has still never been used.** Conversation understanding in the app is OpenAI's — `gpt-5.6-terra` through the Responses API, requesting Hearth's typed tools — and a reply to something said aloud is voiced by OpenAI's `gpt-4o-mini-tts`, both through a proxy that holds the key. Scripted models exist for tests only; the app contains none and falls back to none. Building and validating this phase made no request to OpenAI, and the rule is now enforced rather than assumed (*No live requests during development*, below). The first live request is reserved, on purpose, for the owner's own test on their iPhone: `docs/INSTALL-ON-IPHONE.md`.

That last one narrows a claim made above, and the narrowing should be stated rather than glossed. Hearth still does not infer what a memory meant, and still makes no claim about a relationship it was not told. But a note kept from conversation is the model's wording of what the user said, not a transcript of it, and a paraphrase can be wrong. That is why every note is shown back on the person's page marked as something the user told Hearth, and why correction is a first-class operation rather than an edit. The user must be able to see what Hearth thinks it heard, and to say no.

**That surface exists as of 2026-08-19, and did not before.** Until then the notes were rendered into an element carrying `display:none`, so the sentence above was doctrine with nothing behind it: a model's judgment about what to keep was, in the product, unobservable and uncorrectable. **Person → What Hearth remembers** now shows the current notes, and **See all** opens the whole record with two actions per claim — *Put it right*, which supersedes with a replacement, and *Not true*, which supersedes without one. Neither deletes. `docs/architecture/surface-contract.md` records where every canonical store appears, and exists specifically so this cannot happen again.

Two standing consequences:

- **Do not describe Hearth's recommendations as AI** in product copy, positioning, or documentation. Say what is true: Hearth uses what the user told it.
- **Do not weaken a deterministic path by routing it through a model** for perceived sophistication. Where deterministic logic is clearer and more reliable, it is also more honest — and where it is neither, it should be removed rather than dressed up.

When this changes, update this section in the same change that ships the capability.

## Talking with Hearth: the shared intelligence runtime

**CURRENT, added 2026-08-17.** One loop serves every way of reaching Hearth. Text is the first transport; realtime speech will be the second, and will reuse this without a second architecture.

```
user input → runtime → model reasons → model requests a typed capability
          → kernel validates identity, policy, arguments, revision
          → deterministic command → authoritative receipt
          → model is told what really happened → answer
```

`js/agent/intelligence-runtime.js` owns the loop. `js/agent/hearth-instructions.js` owns the instruction and the tool whitelist — both are doctrine, so both live in one file where they cannot drift from each other. `js/integrations/openai-responses.js` is the only file that knows how Hearth thinks with OpenAI, and `js/integrations/openai-speech.js` the only one that knows how a reply is voiced by it; nothing else in `js/` knows OpenAI's wire formats.

### Model and API

**OpenAI Responses API** (`POST /v1/responses`), model configurable and defaulting to **`gpt-5.6-terra`**. Chosen because it is OpenAI's current interface for tool-capable reasoning — the Assistants API is retired, and Chat Completions carries a different tool shape. Tools are declared flat and results return as `function_call_output` against the model's own `call_id`.

The default was `gpt-5.6` until it was checked against the live model list, and `gpt-5.6` is not a model id — the 5.6 family ships as `-sol`, `-terra` and `-luna`, and a bare family name is a 400 on every request. Terra balances judgment against latency, which is the trade this loop actually makes: the reasoning has to be good enough to classify a promise correctly, and the same loop will later carry voice. `reasoning.effort` is a configurable knob left unset, so the provider default applies until measurement justifies moving it.

Two deliberate choices about state. Hearth sends its own input array every turn rather than using `previous_response_id`, and sets **`store: false`**. The runtime already has a context strategy that drops stale tool results on purpose, and handing thread state to the provider would quietly undo it — and a conversation about someone's family should not be retained on a server because that was the default.

Holding the thread ourselves means carrying the model's reasoning ourselves. Under `store: false` the provider keeps nothing between round trips, and OpenAI's requirement is that every output item between the last user message and the tool result is replayed untouched — reasoning items included, carrying their `encrypted_content`. Hearth does that. Dropping them raises no error; it just makes the model re-derive its plan on every pass of a multi-tool turn, which degrades exactly the judgment this phase exists to measure while looking like a worse model.

A reasoning item only carries that content when the request asks for it, so every request sends `include: ["reasoning.encrypted_content"]` (since 2026-09-26). Without it, under `store: false`, a reasoning item is an id the provider never kept, and sending it back is refused as an item that cannot be found — every turn that reached for a tool would have failed on its second request. This was found by reading, not by a live call; the owner's first device test is where it is confirmed.

Each pass may produce up to `max_output_tokens` 8000 (it was 1200 until 2026-09-26). On a reasoning model that budget covers the thinking as well as the sentence, and a pass that spends it all before writing anything comes back with nothing to act on; nothing is charged for headroom that goes unused, and the round-trip budget and timeout still bound a turn. A response that ran out of room is reported as `model_incomplete` rather than as malformed, because its fix is the budget, not the provider.

### Where the credential lives

**Never in the client.** Hearth talks to an endpoint the deployer configures (`hearth_intelligence_endpoint_v1`, https only), which holds the OpenAI credential and forwards to OpenAI. A key in a shipped app bundle is a published key. Neither key is ever logged, and the endpoint, its access code and the consent are all cleared by Reset Hearth and left out of backups.

**The proxy is `proxy/hearth-proxy.mjs`**, one dependency-free file of standard web code that runs as a Cloudflare Worker (pasted into the dashboard) or under Node (`proxy/serve.mjs`). Its contract:

| Request | Forwarded to | The proxy's own rules |
|---|---|---|
| `GET <address>` | — | says whether the key and access code are set, never what they are |
| `POST <address>` | `/v1/responses`, body unchanged | `store: false` required; model on its allowlist (`gpt-5.6-terra` unless `HEARTH_ALLOWED_MODELS` widens it); `max_output_tokens` set and at most 16000; Hearth's own function tools only (hosted tools cost extra); no priority tier, background work, provider-kept conversation or stream; at most 400,000 characters |
| `POST <address>/speech` | `/v1/audio/speech`, rebuilt from `model`, `voice`, `input`, `instructions`, `response_format` only | model on its allowlist (`gpt-4o-mini-tts`); input 1–4096 characters |

**Every POST carries the proxy's access code** in `X-Hearth-Access`. The code is not the OpenAI key: it unlocks one proxy, it can be changed there without touching the key, and a deployed proxy without one refuses everything rather than spend its key for anyone who finds the address. It is compared without regard to letter case, because the iPhone capitalises the first letter of a typed code, and a wrong code is refused with `code: "access_code_refused"` so the app can tell it from OpenAI refusing the key, which is also a 401. The app stores it under `hearth_intelligence_access_v1` (a credential, like the address) and lets go of it whenever the address changes, so an old code is never sent to a new address. The proxy also refuses a page from any origin but Hearth's own — on the Worker, the iOS app's alone — and scrubs anything key-shaped from an error before returning it: OpenAI's refusal of a bad key quotes a masked fragment of it.

These limits mean a leaked code can buy only what Hearth buys. There is no rate limit, so the budget set on the OpenAI project is the real ceiling. A single shared code is right for one owner testing one phone; it is not how Hearth should authenticate many people. The production direction is a credential per install — App Attest or Sign in with Apple exchanged for short-lived tokens with per-user limits, held in the Keychain and attached by native code — recorded in DECISIONS (2026-09-26).

For development the endpoint may be `http://127.0.0.1` or `http://localhost` — the machine's own loopback, which never leaves it — so the same proxy can run on the Mac for the simulator: `OPENAI_API_KEY=… HEARTH_ACCESS_CODE=… node proxy/serve.mjs`. It asks for an access code even there, because a tunnel hands the whole internet's requests to a loopback port. Any other plain-http address is refused.

`tests/support/openai-proxy.mjs` is the same proxy on loopback for the live evaluations, so they exercise the real credential boundary rather than a shortcut where the adapter is handed a key; it allows any model and waives the access code, which only a loopback-bound caller may do.

### No live requests during development

Development and automated validation never call OpenAI. The rule is enforced, not assumed:

- **Every test process is offline.** `tests/support/offline-guard.mjs` is preloaded by `npm test` and imported by every support module that can reach a network. It refuses any destination but loopback before a connection is attempted — `fetch`, WebSockets, `dns.lookup`, and every TCP connection the process opens, since `net.Socket.prototype.connect` is where http, https, http2, tls and undici all end up — and a test file that tried at all fails, even when the code under test caught the error. It cannot see a child process or raw UDP; no test uses either to reach a network.
- **Live evaluations are opt-in, twice.** A key or endpoint in the environment is no longer enough: `HEARTH_LIVE_EVALS=1` must be set as well, by a person, on purpose, and nothing in the repository sets it. It turns the guard off for the whole process, so run only the live file with it.
- **OpenAI is replaced, never reached.** Interpreter tests answer the adapter's `fetch` with whole Responses API objects (`tests/support/openai-fixtures.mjs`); proxy tests stand a fake OpenAI on 127.0.0.1; the speech route is answered with generated silent MP3 audio; the Chrome suites address only the reserved `hearth.test` domain, answered inside the page (this phase's runs also started Chrome with every other hostname unresolvable); the simulator validation answers every request inside the page and records any attempt to reach `openai.com`.

The first live request is the owner's, on their iPhone.

### Who the model thinks it is talking to

The instruction carries three facts that are the user's rather than ours: their name, the name
they gave their Hearth, and how they asked it to be with them. All three are set during the
first meeting, which happens after the agent bridge has installed — so composing the instruction
once at construction meant somebody who had just told Hearth to call itself Andie went on being
answered by something that had never heard the name, until the next launch.

`instructions` therefore accepts a function. The typed runtime resolves it per turn; the realtime
coordinator resolves it at connect, which is as late as that transport allows — a session is
handed its instruction when it opens and cannot be given a new one mid-conversation, so a rename
made while speaking reaches the next session. That is the transport's limit, recorded rather than
papered over with prompt text. Neither path throws into a turn: a persona that cannot be read is
a reason to answer without a name, not to fail the sentence the user just typed.

A style is a baseline for an ordinary moment and never a licence. Somebody who chose "keep things
brief" in a calm minute did not consent to being answered briskly on the worst day of their year,
and `withPersona` says so in as many words.

### The development trace, and what it will not keep

`turn-trace.js` holds the last twenty-five turns in memory and dies with the tab. `dev-trace-store.js` is the durable half, for diagnosing something a day old, and it is **disabled by default and never enabled in a shipped build**.

The boundary is the design, not a setting. It keeps the operational skeleton of a turn: timestamps, session and turn ids, the model that answered each call and what it reported using, which tools ran in which order and how big what came back was, what the kernel said about each, latency, retry attempts, canonical record ids, cost and the pricing version behind it, and a classified error. It never keeps model reasoning — in any mode, because reasoning is the provider's opaque intermediate state and is not evidence of anything Hearth did — nor confirmation or rollback tokens, nor credentials, nor free-text tool arguments. That last one is the subtle one: `remember_life_context` carries the sentence about someone's marriage, so an unfiltered argument log would be a transcript wearing a different hat. Structural values survive under an allowlist (ids, kinds, dates, confidence); everything else is reduced to its shape, so `text(58)` distinguishes an empty note from a paragraph without recording what the paragraph said.

User text and model replies are absent unless `retainText` is explicitly requested, and that mode is separately bounded and stamps every record it writes, so a store holding text can never be mistaken for one that does not. Bounded by count and by age, cleared in one call, local only, never a backup target.

**Sizes are kept; the things they measure are not.** A turn records how many characters of core instruction, session transcript, retrieved context and tool descriptors it carried, and how large each tool's result was — and none of the content of any of them. Because every model call re-sends the instruction, the transcript and the whole tool set, those sizes are reported in three separately named groups — `finalRequest` (what the last request carried), `cumulative` (summed over every call, which is what actually crossed the wire) and `unique` (distinct retrieved material, counted once). A four-call turn carrying 20k of tool descriptors transmitted 80k of them, and the trace prints both columns so the two can never be read as the same number. This is the distinction that makes retrieval diagnosable at all: "the read returned nothing" and "the read returned the user's whole life" are the same record until one of them has a number on it. A `Chars` figure is UTF-16 code units of the serialized value. It is not bytes and it is emphatically not tokens; tokens are reported by the provider and stored separately, and the two must never be read as the same quantity.

**Usage is stored so that cost can be recomputed.** `js/agent/turn-cost.js` is the only place that holds a price, and it ships holding none — an absent rate reports "unavailable", where a guessed one would report a confident wrong number. Rates are registered under `hearth_model_pricing_v1` by whoever checked the current price list. Two containment rules are load-bearing and are asserted in `tests/turn-observability.mjs`: cached input is a subset of input, and reasoning tokens are a subset of output. Neither is ever added as a separate charge.

**An estimate keeps enough to defend itself.** Rates are configuration, and configuration gets edited — so a stored amount with nothing behind it becomes unfalsifiable the moment somebody corrects a number. Every persisted estimate therefore carries the token counts it was computed from, the exact rates applied, and a `rateSetId`: the pricing version plus a fingerprint of the rate table's contents. `pricingVersion` alone can never identify a price list, because it names the *shape* of a rate and stays `hearth-pricing-v1` across two entirely different tables. The id changes when any number does. Together these mean a historical estimate can be recomputed exactly, long after the active table has moved, and that repricing old usage at today's rates is a visibly different operation rather than a silent overwrite of history.

`HearthAgentInspector.devTrace.describe()` renders one turn as a few readable lines. It prints metadata only, in any mode — a formatter is precisely where a sentence about someone's life would otherwise end up pasted into a bug report.

### Four kinds of state, kept apart

| | What it is | Lifetime |
|---|---|---|
| **Conversation** | What was said; who was just being discussed | The session. Never canonical |
| **Life Model** | People, interactions, commitments, context, plans, memories | Durable, through deterministic tools |
| **Action** | Proposed, pending approval, executed, failed — with the kernel's own status | The session; the *effects* are durable |
| **Model context** | What is sent for one reasoning step | One request |

Collapsing any two of these is how a model's summary becomes the user's history. The instruction tells the model that its transcript is not memory; the runtime enforces it by not carrying tool results across turns. Anything that matters is retrieved again from the store that owns it.

What the model gets for free every turn is small and fixed: the instruction, the tool descriptors, the bounded transcript, and a situation block naming today's date, the current screen, who was just discussed, and any action awaiting approval. **Not the Life Model.** Today's date is in there because it is the one fact the model cannot retrieve and cannot work without — "tomorrow" and "Saturday" are unanswerable otherwise, and a model that guesses writes wrong due dates.

### The model never sees a confirmation token

This is the architecture's answer to *spoken assent is not approval*, and it is stronger than the prompt that asks for the same thing.

When the kernel parks an action, the token it issues is stripped by the runtime and held in its own action record. The model is told an action is waiting and given an id it can talk about — nothing it can act with. It cannot replay a token, forge one, or approve its own calendar write. The user answers in Hearth, and that answer supplies the token from the runtime's record.

### Receipts, not prose

An action record carries the status the kernel decided. The application renders from those records; nothing anywhere parses the assistant's sentence to work out whether something happened.

Two layers are kept distinct, because conflating them is how "saved" gets said about nothing: a tool call can succeed while the operation inside it fails — a refused storage write, an alias that would have been ambiguous. The record says `failed` for the second case, with the reason.

For evaluating a model rather than debugging a turn, the conversation surface carries a second
panel — **What Hearth kept** — which reads the life-context store's `all()` rather than
`current()` and shows the metadata the person page deliberately leaves out: exact text, which
person it was filed under, which of the five kinds the model chose, whether it recorded that the
user hedged, the dates it attached, and whether a claim has since been superseded. Two audiences,
two views, one store: a person's page that opened with fourteen stored facts would be a database
report, and an evaluation that could only see three of them could not grade anything.

A turn also carries `groundingWarnings`: a labelled heuristic that flags an answer reading like a completion when an action actually failed. It never decides application state. **Since 2026-09-23 it decides whether the model's reply is shown**: a reply that claims a write that did not land (and was not put right later in the turn), that reads as done while something waits for approval, or that says "I've added…" when nothing was written, is replaced by what the receipts say, composed by `js/agent/turn-receipt.js`; the model's words stay on the turn as `modelText` for review. A turn that ends after writing — a timeout, an unreachable model, the pass budget — says what it kept rather than nothing. The conversation sheet draws the same receipt beneath every reply as a quiet "Kept" list, so what was saved is visible without asking.

### Holding a question, and choosing

**CURRENT, 2026-09-28 — people the user brings up.** A person the user brings up — met, saw or talked to them, told Hearth something about them, put them in a group, promised them something, or asked about them — belongs in My Folks, and Hearth never asks whether to add them. Who they are comes first and is never guessed: somebody already in My Folks is used as they are; one contact by that name, even by first name alone, is brought in linked to that contact and named in full in the reply; several people or contacts by the name is a question, with nothing written until it is answered; nobody in Contacts, or no Contacts to look in, is a My Folks-only person. A surname alone, or a match on where someone works, is checked first. Contacts are a directory and never imported. A first-name-only person Hearth already holds may be the contact now named in full: that is asked, and "the same person" links the contact to them (`same_person_id`). `get_recent_interactions` and `get_person_context` return each interaction's note, which is what answers "what did I last talk to Daniel about?". See DECISIONS, 2026-09-28.

**CURRENT, 2026-09-23.** When Hearth asks which of several people or contacts was meant, or whether a name is somebody new, the bridge holds the question with the candidates and the user's own sentence, and hands it back in the next turn's situation; once the answer lands, the rest of that turn carries the request as the one being finished. A question records the turn that asked it — typed turns are counted by sends, spoken ones each time the voice session leaves "listening" — and a write that would pick one of its candidates in that same turn is refused (`needs_user_choice`); `confirm_*` flags count only after Hearth asked. `resolve_person` and `search_identities` accept `clues`, used only when they appear in what the user typed (voice keeps its words with the transport, so a spoken clue is never used and the question is asked). A turn that failed drops the questions it never showed. See DECISIONS, 2026-09-23.

### Speaking to the conversation, and hearing it answer

**CURRENT, 2026-09-24; the center hearth opens it since 2026-09-28.** In the app, the conversation — opened by a tap on the center hearth over whatever screen the user is on, or already listening by a hold — can be spoken to. The hearth beside the field is held to speak; the app's own recognizer turns the words into text on the device (`requiresOnDeviceRecognition` — the audio is never sent or kept), and they are sent through `HearthIntelligence.send` exactly as typed words are. To the runtime a spoken sentence *is* a send: the same tools, receipts and held questions; counted by sends for "choosing is the user's"; and its words are the user's own for `clues`. (The "voice" in the paragraph above is the realtime transport, which kept its words with it; it is retired from the app since 2026-09-28.)

Only the user's tap finishes a sentence. A recognizer that stops by itself — an error, the two-minute limit, a call, the app going away — leaves what it heard in the field and sends nothing.

A turn that began at the hearth is answered aloud, after the sheet has shown the reply and in its words: `js/integrations/spoken-replies.js` takes what the sheet shows for that turn — the reply, plus any "Not saved" or "Waiting for your OK" line beneath a reply the model wrote, or the failure notice with any configuration detail left to the screen — and hands it to the voice. It never reads a store, calls a model or changes a word.

**The voice is natural, and nothing stands behind it** (natural since 2026-09-26; the only voice since 2026-09-28). `js/integrations/natural-voice.js` sends exactly those words to the proxy's `/speech` route, where OpenAI's `gpt-4o-mini-tts` voices them with one fixed delivery instruction — "Speak naturally and warmly, like a thoughtful person responding in a normal conversation…" (`js/integrations/openai-speech.js`) — in the voice the user chose when they met Hearth: Warm is `cedar`, Clear is `marin` (`js/agent/hearth-voice.js` › `speechVoiceId`). The audio comes back as MP3 and is played by the `HearthSpeech` plugin's `AVAudioPlayer`. The plugin has no synthesizer: Apple's was removed, so no page can ask for the phone's own voice. When the natural voice is not set up, or does not work — the network, a refusal, audio the player cannot decode, a voice that took more than ten seconds — nothing is said: the reply stays on the screen, whatever was kept stays kept, a quiet line under the field says Hearth's voice didn't come through, and the conversation carries on. A voice is never retried. It is downstream of everything: the reply is already shown and grounded before it is sent to be voiced. Nothing is sent to be voiced when the device would refuse to play it anyway (VoiceOver running, the microphone open, the app in the background), nor when the service has just failed to answer — the failure notice on the screen already says so.

Only the newest reply makes a sound. Every line carries its own cancellation: a newer turn, a touch on the hearth, closing the sheet or leaving the app abandons a voice still on its way, and audio that arrives after its moment is never played. Headphones disconnecting stop a reply rather than moving it to the speaker. From a model's words it leaves out markup and any sentence a machine wrote (JSON, tool names, errors, addresses); Hearth's own lines are never filtered, because they are the truth about the turn. When something waits for approval, the spoken reply ends by saying where it is answered — "tap “Yes, do it” on the screen" — because spoken assent is not approval. Typed turns are not read aloud; a `preference` seam exists for "always speak replies", and nothing sets it. A newer turn, a touch on the hearth, closing the sheet or leaving the app ends the reply being said, and a reply that arrives after its moment is never said. While VoiceOver runs nothing is synthesized, because VoiceOver already reads the conversation. See DECISIONS, 2026-09-24.

### Session boundaries

| Survives | Does not survive |
|---|---|
| Another turn: transcript (bounded to 12 exchanges), who was just discussed, pending actions | — |
| Closing the sheet: everything, until reset | — |
| Start over / app restart: **nothing** | Transcript, entity references, pending actions |

A pending action does not outlive its conversation: an approval the user never gave is not owed later. Canonical knowledge survives because it was written to a store, which is the only thing that survives by design.

### Disabled in this phase

Named so a reader can tell a decision from an omission:

- **Realtime voice** — retired from the app (2026-09-28). The conversation is turn-based: Apple's on-device recognizer turns speech into words, the user sends, the interpreter answers, and only then is the reply said, in Hearth's natural voice. Realtime audio, wake words and an always-open microphone are not built; `index.html` does not load the realtime module.
- **Proactivity** — no agent-initiated conversation, background reasoning, polling, or autonomous notification. The first intelligence answers only when spoken to.
- **Autonomous action between turns** — every tool call happens inside a session a person started.
- **External communication** — nothing sends a message, adds an attendee, or issues an invitation, and no such tool exists to offer.
- **Screenless authorization** — the confirmation surface assumes a screen. The pending-action record is the state a later voice-compatible authorization will need, and building it is not this phase's job.
- **Calendar writes** — withheld until EventKit is verified on a real device. See the gate below.
- **Nine registered tools** that drive the screen, duplicate a canonical path, or invite a name guess. `hearth-instructions.js` lists each with its reason.

### The EventKit gate

Calendar mutation is gated on `hearth_calendar_device_verified_v1`, which is **not set**. Until someone runs the verification on a real iOS device, the five calendar-write tools are absent from the conversational surface, and naming one is refused rather than executed. Calendar *reads* remain available; Hearth planning proposals remain available and write nothing outward.

The reason for gating rather than shipping: asking a user to approve a write Hearth may not be able to make is how a confirmation becomes something they dismiss without reading.

## The Realtime Agent

**Retired from the app, 2026-09-28.** The center hearth opens the conversation above; `index.html` no longer loads `js/integrations/realtime-agent.js`, the bridge installs without it, and no transport can be configured. What follows describes the dormant harness, which is kept and exercised only by the tests that load it on purpose.

Holding the center hearth started a live session over the screen the user is already on. The agent answers, reads bounded context, and calls typed tools. It is the only conversational path in Hearth, it never becomes a destination the user is sent to, and when it is unavailable it says so and opens nothing.

It is **disabled unless both a transport and a current-version consent exist**, and that is the intended resting state. No provider, key, or endpoint is bundled. Configuration is the deployer's question; consent is the user's, is versioned, and is asked before any audio is captured. A wider promise is a new promise: widening what leaves the device means a new consent version and a fresh ask.

### What the agent may reach

Every tool the agent can call is registered with a policy the kernel enforces, and an allowlist derived from what the user is actually looking at. A tool the current screen does not afford is refused before it runs.

| Tier | Policy | Where it is offered |
|---|---|---|
| Reads — screen context, people, plans, occurrences, calendar authorization, free windows, who a name means, what Hearth was told, when contact actually happened, what is still owed, and what Hearth noticed and already judged worth raising | `read` | Wherever the user is. They leave nothing behind |
| Keeping — durable life context, an interaction that happened, a commitment, a name someone is called, correcting any of it, withdrawing a whole moment | `local_reversible` | Wherever the user is. See below |
| Starting to hold a relationship — promoting an identity Hearth can recognise, or adding someone it cannot | `local_reversible` | Wherever the user is. Requires a stated reason; undone by archiving. Promotion reads that one contact's card (photo, birthday, job title); `add_hearth_person` refuses a name the user's contacts hold |
| Groups — reading who is in one, starting one, putting someone in or taking them out, renaming | `read` / `local_reversible` | Wherever the user is. Nothing is told to anyone; each can be reversed in conversation or in My Folks |
| Deleting a group | `confirmation_required` | In the typed conversation, wherever the user is, held for an approval card Hearth writes about the group it resolved — never the model's words. The only confirmation-required tool offered to conversation before the EventKit gate, because Hearth can always carry it out; not offered to voice, which cannot answer a held action yet. Its people are never touched |
| Proposals — draft a plan, change a draft, hold a message, open a memory for review | `local_reversible` | Where planning is what the screen is for. These write nothing external |
| External writes — commit, move, cancel, unlink, resolve a conflict on a real calendar event | `confirmation_required` | Only where the plan or the week is in front of the user |

Keeping is the one write tier that is not screen-scoped, and the reason is worth stating so it is not mistaken for the allowlist weakening. The allowlist's subject is *action*: opening a draft, moving a plan, navigating all change what is in front of the user, so requiring it to be in front of them is exactly right. Keeping changes nothing in front of the user, writes nothing off the device, and is reversible. Scoping it to the screen would not make it safer — it would only mean Hearth forgets whatever it was told while the user happened to be standing somewhere else, which is the failure the capability exists to prevent.

**Confirmation is owed where something leaves the device.** A command that will not reach Apple Calendar — moving a plan that has no linked event — does not ask about it. A question with no subject is one the user learns to dismiss unread, which is how a confirmation stops being one. Creating an event always asks. And a Hearth surface that has already shown the user the exact sentence, like the calendar export sheet, may hand that answer down instead of raising a second dialog on top of the first; that path is a single-use ticket inside the calendar surface and is unreachable from the tool layer. The kernel's `confirmation_required` tier is upstream of all of it and unchanged.

### What Hearth was told, and how it is held

Durable context heard in conversation is kept in its own versioned store (`hearth_life_context_v1`) rather than appended to a person's typed details. The reason is correction. A detail is a plain string in an array, and a string cannot be retired: when the user says "wait, that was Sarah, not Claire", there is nothing to supersede and nothing to explain the disagreement, so the wrong claim stays true and Hearth goes on repeating it. A note carries where it came from, whether it is still active, and what replaced it. Nothing is deleted; a correction that erases its own mistake explains nothing.

**What kind of claim it is matters, and Hearth records it.** A fact is stable; a preference is a lasting liking; a life event happened on a date; an **observation** is what the user perceived at a moment — "Jamie seemed nervous today" — and may already have passed; **context** is a situation that is true for now. The distinction is not filing. An observation ages out of current retrieval on its own after three weeks, because reading a months-old mood back to the user as current would be Hearth insisting on a feeling it never saw. A note may also carry when the claim stops being true, and whether the user stated it or hedged it — "I think her birthday might be April 12" is a different claim from "her birthday is April 12", and Hearth must be able to say which it was told.

**Contact that happened is an interaction, not a memory.** It records who, when, and how — in person, phone, video, text — and needs no plan behind it, because running into someone after church is as real as a dinner arranged three weeks ahead. When the user did not say how, the channel stays unknown and Hearth says so rather than promoting it to "saw". "When did I last see Ryan?" is answered from this record and from nothing else; `lastTended` is an outreach clock and would report an unanswered text as a meeting.

**A promise is not a reminder.** Something the user told another person they would do carries who it was owed to and when. Something they resolved privately, or asked to be reminded of, does not. Hearth may say "you told your dad you'd call" only about the first; saying it about the others manufactures an obligation to another person, which the product forbids outright.

**Keeping a commitment also means saying what doing it would be.** Contacting the person — calling, texting, seeing them, asking them something — is an interaction; buying them a present, booking a table, or planning a party is not. The model records that judgment once, when the commitment is created and the sentence is still in view, because completing it later must be a lookup rather than a second reading of "call him". Completing a commitment does not by itself prove interpersonal contact: Hearth writes an occurrence only when the action was contact and the user confirms they did it. If the model cannot tell, it leaves the field out, and Hearth holds no record rather than a conversation that never happened.

Moments worth keeping still become canonical Memories. Those stores already exist and nothing here duplicates them.

**Withdrawing one thing and withdrawing a moment are different acts.** "Never mind about checking in" resolves one commitment and leaves the conversation around it intact. "Forget everything I just told you" reverses every record that moment wrote and reinstates whatever it retired. Both remain possible, and confusing them would either leave a promise standing or erase a conversation the user meant to keep.

Where the model's judgment ends and Hearth's begins is fixed. The model decides what a sentence *means* — which of it is durable, whether a night out was a memory, whether "I should check on her" was a commitment. Hearth decides what may be *written*: whether the people are resolved, whether it already exists, whether it is specific enough, whether a correction really contradicts something. Semantic interpretation may be probabilistic. Persistence behavior may not.

Two consequences follow, and both are enforced rather than asked for:

- **Nothing is written about a person Hearth could not identify.** Two people matching a name equally well is a question, never a coin toss — a fact filed under the wrong Alex is worse than no fact, because the user will not know it is there to correct. No one is created or merged from conversation; both are the user's to do, on purpose, in My Folks.
- **One moment is one transaction.** A sentence that implies a fact and a memory writes both or neither. Half a moment kept, with no signal that the other half is missing, is a failure the user would find out about weeks later if at all.

### Rules that do not bend

- **Spoken assent is not approval.** A `confirmation_required` action is held by the kernel until a person answers it in Hearth. The model cannot approve its own action, and the approval path is deliberately not reachable from the conversation.
- **The agent gets no shortcut around the app.** It reaches the same command layer a tap reaches. There is no tool that writes to a calendar directly, and the command layer refuses outright when no confirmer is wired, so a missing gate fails closed rather than becoming a silent permission.
- **The user must be able to see what they are approving.** External writes are offered only where the object is visible, so the sentence in the confirmation is about something on screen.
- **Audio and transcripts are not retained.** The session coordinator neither stores nor republishes them.
- **Context is bounded and revision-checked.** The agent is given a compact summary of the current screen, not the archive. A call made against a context the user has already moved past is refused — and answered with the current context, so the refusal is recoverable rather than a dead end.
- **Deletion, sharing, and sensitive saved meaning stay behind review**, as they are for a tap.

### What leaves the device, and what the user is told

While the user holds the hearth: their speech, and a compact summary of the screen they are on — the people and plans already in front of them. Not the archive, not unrelated records, not contact details or photos. The consent copy says this in the user's own terms before they agree, and the **Talking with Hearth** row in Settings repeats it in the on state and can withdraw it at any time.

A plan the agent commits becomes a real event in the user's calendar, carrying first names and the intention in its notes, and travels wherever that calendar syncs. That is a genuine widening of where relationship detail can end up, and the permission copy says so plainly rather than describing it as a local action.

**No identity source is ever in the prompt.** Contact access gives Hearth a searchable index so
it can work out who a mentioned name belongs to; that index is reached through `search_identities`,
on demand, and returns at most a handful of candidates for the name actually asked about. Putting
an address book in a system prompt would send hundreds of people Hearth was not asked about to
answer a question about one, and would spend most of a context window doing it. The same holds
for any source added later: the registry is queried, never injected. Finding someone in it also
does not make them a person Hearth holds — that is a separate operation with its own stated
reason. See `docs/DECISIONS.md`, 2026-08-17.

**An empty source is not a refused one.** `search_identities` distinguishes `empty` — Hearth may
look and there is nobody there — from `unavailable`, where it may not look at all. The model is
told the difference in as many words, because reporting the first as the second means asking a
user for permission they have already granted, and few things make a person doubt what an
assistant says about itself faster.

## Appropriate Uses

AI may help with:

- summarizing user-provided notes
- identifying promises or follow-ups
- suggesting gentle next steps
- organizing relationship context
- generating optional message ideas
- identifying relevant timing from user-authorized data
- reducing repetitive planning work
- understanding what the user said and finding the part of Hearth that answers it

These are task shapes, not the boundary of the role. The direction is one intelligence that interprets natural speech, retrieves what it needs, reasons, and chooses tools — with tasks like these among the things it does. See `docs/architecture/life-model.md`.

## Inappropriate Uses

AI should not:

- rank people by importance
- assign relationship scores
- diagnose relationship health
- infer hidden emotions as fact
- pressure users to reach out
- generate manipulative messages
- impersonate the user without review
- send communication without explicit approval
- use sensitive data merely because it is available
- replace deterministic logic when deterministic logic is clearer

## User Agency

Recommendations must remain suggestions.

The user should be able to:

- ignore
- edit
- postpone
- dismiss
- correct
- understand why a suggestion appeared when practical

Do not trap the user in an AI-generated plan.

## Uncertainty

AI should communicate uncertainty honestly.

Prefer:

- “You may want to check in”
- “This could be a good time”
- “Based on your note…”

Avoid:

- “They need you”
- “This relationship is weakening”
- “You should contact them now”

## Privacy

Minimize collection, retention, and exposure of relationship data.

Before using new data, ask:

1. Is it necessary?
2. Is the benefit clear?
3. Did the user reasonably expect this use?
4. Can the same value be achieved with less data?
5. Can processing happen locally?
6. Can the user review or remove the result?

Privacy is more important than personalization.

## Explainability

When a recommendation may surprise the user, provide a simple reason.

Examples:

- “You mentioned their appointment is this week.”
- “You planned to follow up after their interview.”
- “It has been a while since your last recorded check-in.”

Do not expose internal model reasoning or fabricate explanations.

## Reliability

AI output should be treated as untrusted until validated.

Engineering should account for:

- missing output
- malformed output
- irrelevant output
- unsafe output
- duplicated suggestions
- latency
- offline conditions
- service failure
- cost limits

Provide graceful fallbacks.

## Data Boundaries

Do not send more context to a model than needed for the task.

Prefer structured, minimal inputs.

Retrieval belongs in tools, not in the prompt. Give the model a way to fetch what it needs and let it ask; do not widen what it is handed by default because retrieval was inconvenient to build.

Do not include unrelated relationship records in a request.

Do not place secrets, access tokens, or private credentials in model prompts.

## Product Review Questions

Before adding AI, ask:

- Is AI necessary?
- Would deterministic logic be more reliable?
- What happens when it is wrong?
- Can the user correct it?
- Is the benefit worth the privacy cost?
- Can the feature work without AI?
- Does it strengthen genuine human effort?
