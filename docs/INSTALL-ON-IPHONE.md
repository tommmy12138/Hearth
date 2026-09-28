# Install and Test Hearth on Your iPhone

This guide takes you from this repository to Hearth on your own iPhone, thinking with OpenAI and answering in a natural voice. Building and testing this phase made no request to OpenAI, and the tests can no longer make one by accident. **Your test will be the first time Hearth talks to OpenAI.** The last section, *What has and has not been tested*, says exactly what that means.

It takes about 30–45 minutes the first time.

## How the pieces fit

```
Hearth on your iPhone ──(address + access code)──▶ Hearth proxy ──(your OpenAI key)──▶ OpenAI
```

- **Your OpenAI key never goes on the phone, in Xcode, or in this repository.** It lives in one place: the proxy, as a secret.
- **The proxy** is one small file, `proxy/hearth-proxy.mjs`. It adds your key to each request and passes it to OpenAI. It refuses anything that doesn't carry your access code, and anything Hearth itself would never ask for.
- **The access code** is a long password *you make up*. It is saved in two places: as a secret on the proxy, and pasted once into Hearth on your phone. It only unlocks your proxy. If it ever leaks, change it on the proxy. Your OpenAI key stays safe either way.

| Thing | Where it goes | Never put it |
|---|---|---|
| OpenAI API key | Cloudflare Worker secret `OPENAI_API_KEY` (or an environment variable on your Mac, option B) | in the app, in Xcode, in a file in this repo, in a chat, in a screenshot |
| Access code | Cloudflare Worker secret `HEARTH_ACCESS_CODE` **and** pasted into Hearth once | in a file in this repo, in a chat, in a screenshot |
| Proxy address | pasted into Hearth once (Settings → Writing to Hearth) | nowhere else needed |

Never commit a `.env` or `.dev.vars` file. Both are already ignored by git.

## What you need

- This Mac, with Xcode installed (the project was last built with Xcode 27).
- Your iPhone and its cable.
- Your Apple ID. A free one works; Xcode calls it a "Personal Team".
- An OpenAI API key from [platform.openai.com](https://platform.openai.com). Create a **new key just for Hearth**, in its own project if you can. Under *Limits*, set a **monthly budget** you're comfortable with. That's your real protection against surprise costs: the proxy has no rate limit of its own.
- A free Cloudflare account ([dash.cloudflare.com](https://dash.cloudflare.com)) for the proxy (option A). You can skip this if you use option B.
- **Contacts for the test sentences.** The test says "Daniel", "Josh" and "Alex". For it to go as written, your iPhone's Contacts need exactly **one** Daniel (with *Adobe* as the company), **no** Josh, and **two** Alexes (one with *Fathom* as the company). If you don't have them, add temporary contacts now and delete them after testing.

## Part 1 — Put your OpenAI key in the proxy

### Option A (recommended): a Cloudflare Worker

This gives you a permanent `https://` address your phone can reach from anywhere. Your Mac doesn't need to stay on.

1. Make up your **access code**: at least 16 characters, no spaces. Lowercase words and a number work well, e.g. `copper-lantern-orchard-harbor-72` (don't use this one). Save it in the **Passwords** app (or your password manager) so it syncs to your iPhone. You'll *paste* it into Hearth; typed on an iPhone, autocorrect can change it.
2. In Cloudflare, go to **Workers & Pages → Create → Create Worker**. Name it `hearth-proxy` and press **Deploy**. It deploys a placeholder.
3. Press **Edit code**. Delete everything in the editor. Open `proxy/hearth-proxy.mjs` from this repository, copy **all** of it, paste it in, and press **Deploy**.
4. Go to the Worker's **Settings → Variables and Secrets** and add two variables, each with type **Secret**:
   - `OPENAI_API_KEY`: your OpenAI key
   - `HEARTH_ACCESS_CODE`: your access code

   Save/deploy if Cloudflare asks.
5. **Check it.** Open your Worker's address in Safari. It looks like `https://hearth-proxy.<your-subdomain>.workers.dev`. You should see something like:

   ```json
   {"service":"hearth-proxy","ready":true,"openaiKey":"set","accessCode":"set", …}
   ```

   If `ready` is `false`, the `problem` line says what's missing. The page never shows your key or your code.

(If you prefer the command line: `npx wrangler deploy proxy/hearth-proxy.mjs --name hearth-proxy`, then `npx wrangler secret put OPENAI_API_KEY` and `npx wrangler secret put HEARTH_ACCESS_CODE`. The dashboard route above needs nothing installed.)

The Worker's **Logs** can show whether requests are arriving. They may show request headers, including the access code. Only your Cloudflare account can see them, but don't screenshot them.

### Option B: the proxy on this Mac, behind a tunnel

Use this only if you don't want a Cloudflare account. Your Mac must stay on and awake during testing, and the tunnel address changes every time you start it. Each new address means setting up the address **and pasting the access code again**, because Hearth drops the code whenever the address changes.

```bash
cd ~/Desktop/Hearth
OPENAI_API_KEY='your-key' HEARTH_ACCESS_CODE='your-access-code' node proxy/serve.mjs
```

It prints `Hearth proxy listening on http://127.0.0.1:8787`. Your phone can't reach that address directly, so in a second Terminal window start a tunnel. This needs `cloudflared`, installed once with `brew install cloudflared`:

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

It prints an `https://….trycloudflare.com` address. That is the address you give Hearth.

Typing a key into a Terminal command leaves it in your shell history. Run `history -c` afterwards, or put the key in a file outside this repository and `source` it.

**For the iOS simulator only**, no tunnel is needed. Run `serve.mjs` as above and give Hearth `http://127.0.0.1:8787` and the same access code. If the simulator can't reach it, use your Worker's address instead; that path wasn't checked.

## Part 2 — Build and install on your iPhone

1. **Copy the latest web app into the iOS project.** In Terminal:

   ```bash
   cd ~/Desktop/Hearth
   npm run cap:sync
   ```

   This rebuilds `www/` from the app's files and copies it into the Xcode project. Run it again any time the app's files change.
2. **Open the project in Xcode:** `ios/App/App.xcodeproj` (the `.xcodeproj`; there is no workspace to open).
3. Connect your iPhone with the cable. Unlock it, and tap **Trust** if it asks.
4. At the top of Xcode, choose the scheme **App** and, as the destination, **your iPhone**.
5. **Signing (one time):** in the left sidebar click **App** (the blue project icon), then the **App** target → **Signing & Capabilities**:
   - Tick **Automatically manage signing**.
   - **Team:** choose your Apple ID. If it isn't listed, choose **Add an Account…** and sign in.
   - **Bundle Identifier** is `com.hearth.relationships`. If Xcode says it isn't available to your team, change it to something unique to you, like `com.yourname.hearth`. Change it only there. Nothing else needs to match it.
   - You don't need to add any capabilities.
6. **On the iPhone (first time only):** turn on **Settings → Privacy & Security → Developer Mode**. The phone restarts. If you don't see Developer Mode, press Run once first (step 7); iOS shows it after that.
7. Press **Run** (▶) in Xcode. The first build can take a few minutes while Xcode fetches Capacitor's Swift package. The first install may stop with an "untrusted developer" message. If so, on the iPhone go to **Settings → General → VPN & Device Management**, tap your Apple ID, tap **Trust**, then press Run again.

With a free Apple ID, the app stops opening after 7 days. Press Run again to renew it.

## Part 3 — Set Hearth up on the phone

1. Open Hearth and go through the first meeting as usual. The voice you choose there ("Warm" or "Clear") is the natural voice Hearth will answer in. The voice step plays no sample, so pick by name: Hearth's voice comes through the proxy, which is connected in step 4, and Hearth never uses the iPhone's own voice in its place.
2. Open **Settings**, the button in the header.
3. Under **Connected → Contacts**, tap **Allow** and allow access. Hearth needs this to know who "Daniel" is.
4. Under **Data & Intelligence → Writing to Hearth**, tap **Set up**:
   - Paste your proxy address (`https://hearth-proxy.<your-subdomain>.workers.dev`). The box starts empty; paste the whole address. Tap OK.
   - Paste your access code and tap OK.

   The row now reads **Hearth's address**. Tap it any time to change the address or the code.
5. Switch **Writing to Hearth** on and read what it says leaves the phone before you agree. One line says the service "may hold what it receives for up to 30 days to check for misuse". That's OpenAI's default for API customers even though Hearth asks it not to store your conversations. If you'd rather it kept nothing at all, OpenAI offers "zero data retention" on request (see `docs/DECISIONS.md`, 2026-09-26).
6. Close Settings and **tap the hearth in the middle of the bottom bar**. That opens Hearth, over whatever screen you're on. (If you skipped step 4 or 5, Hearth says what it still needs and shows a **Set up** or **Switch on** button right there.)
7. The first time you hold a hearth to speak, Hearth explains listening. Then iOS asks for **Speech Recognition** and **Microphone**. Allow both.

Permissions iOS will ask for:
- **Contacts**, when you tap Allow.
- **Speech Recognition** and **Microphone**, the first time you hold the hearth.
- **Notifications**, at launch.
- **Calendar**, only if you connect it.

## Part 4 — The first real test

**Talking to Hearth.** Tap the hearth in the middle of the bottom bar to open Hearth. To speak, hold the flame beside the text box until it starts listening, talk, then tap it once to finish — the tap sends what it heard. (Holding the bottom-bar hearth does both at once: it opens Hearth already listening.) Words appear in the text box as you speak, so you can check them as they arrive. You can always type instead.

At the bottom of the conversation, **How Hearth is set up** shows which model answered and at which address, whether an access code is set, how the last turn ended, and which voice said the last reply (or why none did).

Work through it in order and note anything that surprises you:

1. Tap the bottom-bar hearth. Hearth opens over the screen you were on. Close it (pull it down, or tap outside it): you're back exactly where you were.
2. Open it again and say: **"I met Daniel tonight at the tech meetup. He's a software engineer at Adobe. We talked about Hearth. Put him under Startup People."** Check the words in the box, then tap to finish.
3. Hearth answers. The panel says `Last turn: answered`: that was OpenAI.
4. **The right Daniel.** The reply names him in full. In My Folks there is exactly one Daniel, the one from your Contacts, with his number. It didn't ask you whether to add him — you brought him up.
5. **What was kept.** The **Kept** list under the reply, and Daniel's page, show: he's in Startup People; "Met at the tech meetup" (with "talked about Hearth"); "Software engineer" and "Works at Adobe". Nothing you didn't say.
6. **The voice.** The reply is spoken, word for word what's on screen, in a natural voice. The panel says `Last reply said aloud: natural voice (cedar)`, or `marin` if you chose Clear. Judge it: natural, warm, unhurried? How long did it take to start?
7. Say **"I saw Daniel again tonight and we talked about finding a technical cofounder."** On Daniel's page there are now two meetings. The first is unchanged. Still one Daniel.
8. Say **"What did I last talk to Daniel about?"** Hearth answers from what it kept: finding a technical cofounder.
9. Say **"I met Josh tonight."** (No Josh in your Contacts.) Hearth adds Josh to My Folks without asking, with tonight's meeting.
10. Say **"I met Alex tonight."** (Two Alexes in Contacts.) Hearth asks which Alex, and nobody is added yet.
11. Say **"The one at Fathom."** Hearth finishes the first request: Alex from Fathom is added, with tonight's meeting.
12. While Hearth is speaking, tap the flame beside the text box. The voice stops at once. Hold the flame to speak again.
13. Send another turn right after a reply appears, before its voice starts. The earlier voice never plays.
14. Wait ten seconds after steps 12 and 13. No old audio comes back.
15. **AirPods:** the reply plays in them. Take them out mid-reply: the reply stops, and doesn't carry on from the speaker.
16. **Silent switch:** switch to silent and speak to Hearth. The reply is still heard. That's by design for a turn you spoke, and it's your call whether to keep it.
17. **Background:** mid-reply, swipe home. The reply stops, and nothing resumes when you come back.
18. **Phone call:** mid-reply, have someone call you. The reply stops, and nothing resumes after the call.
19. **Offline (optional):** turn on Airplane Mode and speak. Hearth shows at once that it couldn't reach its service and that nothing was saved, and your words stay in the box to send again. Nothing is spoken: Hearth never falls back to the iPhone's own voice.

If you added temporary contacts, delete them. People Hearth added stay in My Folks until you remove them there.

## If something goes wrong

The **How Hearth is set up** panel is the first place to look.

| What it says | What it usually means |
|---|---|
| `Thinking: no address set` | Part 3, step 4 wasn't finished. |
| `Last turn: model_unauthorized (HTTP 401 — the proxy refused the access code)` | The code in Hearth doesn't match `HEARTH_ACCESS_CODE`. Paste it again from the Passwords app (Settings → Hearth's address). |
| `Last turn: model_unauthorized (HTTP 401 — OpenAI refused the key the proxy holds)` | The key in the Worker's `OPENAI_API_KEY` is wrong, revoked, or has no credit. |
| `Last turn: model_unavailable (HTTP 503 …)` | The proxy isn't ready. Open its address in Safari to see why. |
| `Last turn: model_unavailable` (no HTTP code) | The phone couldn't reach the proxy: no internet, a wrong address, or the tunnel stopped. |
| `Last turn: model_rejected_request (HTTP 400 …)` | The proxy or OpenAI turned the request down, e.g. a model the proxy doesn't allow. Please report the code shown after it. |
| `Last turn: model_incomplete` | The model ran out of room before answering. Please report this one. |
| `Last reply said aloud: nothing — the speech service couldn't be reached (…)` (or `turned the request down`, `refused the access code…`) | The natural voice failed, and the reason follows; `voice: invalid_value` means OpenAI refused the voice name. The reply stays on screen, anything saved is unaffected, and a line under the text box says Hearth's voice didn't come through. Hearth never switches to the iPhone's own voice. |
| `Last reply said aloud: nothing — the voice took too long to arrive` | The voice took more than 10 seconds. Hearth stays quiet rather than switching voices late. |
| `Last reply said aloud: nothing — VoiceOver is reading the conversation` | Expected: with VoiceOver on, Hearth doesn't add a second voice. |

## Turning it off

- **Stop sending anything:** switch **Writing to Hearth** off in Settings.
- **Stop all spending:** delete the key at [platform.openai.com](https://platform.openai.com) (API keys). Hearth and the proxy then fail safely: nothing is saved, and Hearth says so.
- **Remove the proxy:** delete the Worker in Cloudflare, or stop `serve.mjs`.
- **Forget everything on the phone:** Reset Hearth in Settings clears the address, the code and your agreement, along with everything else.

## What has and has not been tested

- **Tested, without OpenAI:** everything between your words and Hearth's reply. That means the request Hearth builds, the tools it runs, what it saves and refuses, the proxy, the natural-voice player on the iOS simulator, and every failure path — including the center hearth opening Hearth over each screen, a person you bring up joining My Folks without a question, three Daniels being asked about, and a failed voice staying silent rather than switching to the iPhone's voice. All of it used fake stand-ins for OpenAI.
- **Not tested, and only your phone can show it:**
  - whether OpenAI accepts Hearth's requests exactly as built
  - whether its model makes good choices — above all, whether it adds people you bring up without asking, asks only when several people could be meant, and names the one it chose in full
  - whether the real voice sounds natural, and whether it accepts the voice names `cedar` and `marin`
  - real microphone and on-device recognition
  - AirPods and Bluetooth, the silent switch, and phone calls
  - the proxy running on Cloudflare itself: the file was run locally under Node, never on Cloudflare
