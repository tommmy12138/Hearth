# Hearth Autopilot

**Status:** Runtime-qualified, 2026-08-31. Provider-agnostic; qualified against
**Codex CLI 0.146.0-alpha.9.2** by running the real lifecycle end to end. Read §Limitations
before enabling unattended runs.

Autopilot is development tooling. It is not part of Hearth, it ships nothing to a user, and
nothing in `js/`, `css/` or `index.html` knows it exists.

## Why it exists

The loop it replaces was manual and entirely routing:

1. A person gives Claude Code a phase prompt.
2. Claude Code implements the phase.
3. The person copies the completion report to a second AI for audit.
4. That AI writes the next prompt.
5. The person pastes it back.

Steps 1, 3 and 5 are a person acting as a message bus between agents that must not share
context. Autopilot does that carrying. It does not remove the oversight — it removes the
copying, and makes the boundaries enforceable rather than remembered.

The distinction it is built around:

> **"How do I implement this established requirement?"** — Autopilot answers this itself.
> **"What should Hearth do?"** — Autopilot stops and asks.

## Architecture

Four roles, each a **fresh non-interactive agent session** with no memory of the others.
Nothing is passed between them in a conversation; everything one role knows about another
was written to a file first.

```text
roadmap phase
      │
      ▼
  PLANNER ────────────► execution-spec.md        reads only; may not write
      │
      ▼
IMPLEMENTER ──────────► working tree + report    writes code; may not commit
      │
      ▼
   verify              ─► tests-NN.verification.json   run by Autopilot, not by an agent
      │                    + tests-NN.log
      │
      ├── any gate FAIL ─► REPAIRER (budget permitting) ─► verify … else STOP
      │                    an auditor is never asked about a red suite
      ▼
  AUDITOR ────────────► PASS · RETRY · BLOCKED   reads only; adversarial
      │
      ├── PASS ───────► COMMIT GATE ─► commit, push, mark the phase complete
      │                 re-checks a fresh, green, non-stale verification of this exact
      │                 tree. A PASS that fails the gate commits nothing.
      ├── RETRY ──────► REPAIRER ─► verify ─► a *new* AUDITOR   (up to the retry budget)
      └── BLOCKED ────► stop, and say what decision is needed
```

**The source of truth is the repository**, not a conversation: the code, the Git history,
`docs/HEARTH_ROADMAP.yaml`, the run artifacts under `.hearth/runs/`, the per-phase reports
under `.hearth/reports/`, and `.hearth/state.json`. Autopilot can be killed at any point and
told what happened by reading those.

The auditor is separate from the implementer on purpose. An agent that grades its own work
is not an audit. It is **not** the commit gate, though: an auditor's PASS is necessary and
never sufficient, and a deterministic gate re-checks the verification immediately before the
commit. See §Verification, and the one thing an auditor may never do.

### The provider boundary

The orchestrator does not know which coding agent it is driving. It asks for a **logical
capability** and the provider layer either enforces it or refuses to run.

```text
orchestrator  ──►  runner  ──►  provider  ──►  codex | claude
   roles,           one          flags,
capabilities     normalized     sandboxes,
                   result       output shapes
```

| Role | Capability | Codex | Claude |
|---|---|---|---|
| planner, auditor | `READ_ONLY` | `--sandbox read-only` (OS-enforced) | `--permission-mode plan` + write tools in `--disallowed-tools` |
| implementer, repairer | `WORKSPACE_WRITE` | `--sandbox workspace-write` | `--permission-mode acceptEdits` |

There are exactly two capabilities and no "unrestricted". A provider that cannot enforce
what a role requires **stops the run** — it is never given more instead.

The role→capability map is fixed in code, not configuration, so no config edit can hand the
auditor the ability to fix what it is meant to be judging.

**Role isolation is enforced at the provider, not by convention.** Codex runs `--ephemeral`,
so no session file survives for a later role to resume; Claude is never given a
`--session-id` or `--resume`. There is nothing to carry even by accident.

### Provider selection

`agent.provider` is `auto`, `codex`, or `claude`.

- **`auto`** picks the first *available* provider in a documented priority order:
  **codex, then claude.** Codex is preferred because its read-only mode is an operating
  system sandbox, where Claude's is a tool allowlist the model is asked to respect.
- **An explicitly named provider is never substituted.** If `agent.provider` is `codex` and
  Codex is missing, Autopilot stops — even when Claude is installed and would work. Running
  a different model than the operator named is exactly the surprise this prevents.

## Commands

```bash
npm run autopilot -- status              # where things stand
npm run autopilot -- doctor              # repository, roadmap, provider and qualification health
npm run autopilot -- roadmap lint        # validate the roadmap; launches no agent
npm run autopilot -- dry-run             # validate setup; change nothing
npm run autopilot -- plan --phase <id>   # ONLY a fresh read-only planner; saves the spec
npm run autopilot -- qualify             # prove the real provider through the whole lifecycle
npm run autopilot -- run --once          # at most the next phase, then stop
npm run autopilot -- run --phase <id>    # one named phase
npm run autopilot -- run                 # pending phases until one stops the run
npm run autopilot -- recover --audit     # verify interrupted work, put it to a fresh auditor
npm run autopilot -- recover --abandon   # clear an interrupted run you reverted yourself
npm run autopilot -- unblock             # clear a recorded block once resolved
```

Each is also `node .hearth/autopilot.mjs <command>`. Shorthands: `npm run autopilot:status`,
`autopilot:doctor`, `autopilot:lint`, `autopilot:dry-run`. `qualify` deliberately has no
shorthand — it launches real sessions and costs real money.

Options: `--dry-run`, `--once`, `--phase <id>`, `--max-attempts <n>`, `--no-push`.

Exit codes: `0` success or nothing to do, `1` stopped and needs a person, `2` configuration
or roadmap problem.

### `roadmap lint`

`parseRoadmap` answers "is this well-formed". Lint answers the harder question: **is this
roadmap safe to hand to an autonomous engineer?** The dangerous phase is not the malformed
one — that fails loudly at load. It is the well-formed phase whose acceptance criteria are
so vague that an auditor can honestly return PASS while the intended behaviour stays broken,
and Autopilot commits on a PASS.

Fails (exit 1) on: malformed syntax, duplicate ids, unknown or self dependencies,
**dependency cycles**, unsupported status, missing objective, missing or empty
`acceptance_criteria`, blank or too-short criteria, placeholder criteria (`TBD`, `...`,
`Criterion one`), criteria that cannot be failed (*"works correctly"*, *"looks good"*,
*"no bugs"*), objectives that name an activity rather than an outcome (*"Improve AI"*,
*"Fix UI"*), and objectives phrased as product decisions (*"Should Hearth…?"*,
*"Decide whether…"*).

Warns (does not fail) on: empty `non_goals`, empty `verification`, a lone acceptance
criterion. Completed phases are exempt — history is not rewritten to satisfy a linter.

### `plan --phase <id>` — planner-only preview

Runs Git and roadmap preflight, then launches **only** a fresh `READ_ONLY` planner, writes
the execution specification, prints where it is, and stops successfully.

It does not launch an implementer, modify product files, mark a phase in progress, spend an
attempt, mark a phase completed, commit, or push. It is safe to run repeatedly — which is
the point: read the generated specification, and if it is vague or wrong, improve the
roadmap phase and run it again.

Qualification is *not* required for the preview, since a preview is one of the ways an
operator establishes qualification. Every other guard still applies.

#### What the planner starts from

The planner is given a phase, not a repository to audit. Four runs against `phase-06` on
2026-09-01 proved why that matters: the prompt was 8,848 bytes every time, and the sessions
still reached 34 and 50 turns and read 1.5M and 3.3M tokens of context without producing a
specification — two of them burning the full hour. The prompt was never the cost. Sending the
planner to rediscover Hearth from first principles was.

So `lib/planning-context.mjs` does the deterministic half before the session starts, and the
prompt hands over the result:

- **The roadmap's own answers.** `non_goals` and `verification` are parsed by `roadmap.mjs`
  and were never passed to the planner, which was then required by its output contract to
  produce both. It derived by exploration what a person had already written twenty lines from
  the objective. They are now given, marked authoritative, and may be added to but not
  dropped.
- **The paths the phase names**, resolved, existence-checked and sized. A phase written well
  enough to audit names the files it touches; the planner should start there rather than
  search. Only paths that exist are offered — a fiction costs more than a silence.
- **What cannot be read whole.** `js/app.js` is 745,000 bytes; one naive read is roughly
  186,000 tokens. The largest readable tracked files are named with their sizes, and the
  planner is told to grep and read ranges. Binaries are sniffed out, so a web font never takes
  a slot from a source file.
- **The established foundation**, inlined rather than cited, with the precedence rule that the
  phase definition outranks it.
- **An investigation budget**, and an instruction to write the specification with what it has
  when that budget is spent, recording what it could not verify.
- **No delegation.** A Codex planner stalled a whole run trying to spawn a collaborator that
  `--ephemeral` had left no thread for; the prompt now rules that out for both providers.

None of this narrows what the planner *may* investigate, and it keeps an explicit licence to
find the roadmap wrong and say so. It changes where the planner starts, which is the
difference between bounded exploration and blind execution.

### `doctor`

Reports repository, roadmap, provider availability, selection, capability enforcement,
qualification, prompts, and state — and finishes with `Ready for Hearth run: YES/NO` plus
the reason. It reports READY only when every precondition actually holds.

## The roadmap

`docs/HEARTH_ROADMAP.yaml` is the only thing that tells Autopilot what to build.

```yaml
version: 1
phases:
  - id: phase-01              # first key; letters, digits, dot, dash, underscore
    name: Example Phase       # used in the commit message
    objective: >
      What this phase accomplishes.
    status: pending           # pending · in_progress · completed · blocked
    depends_on: []
    acceptance_criteria:
      - What the auditor checks against
    notes: ""
```

**It ships empty of product phases, deliberately.** No forward-looking phase plan exists
anywhere in this repository — `docs/UI-LOOP-ALIGNMENT-PLAN.md` is a completed July 2026 plan
and `docs/STATUS.md` records what is built rather than what comes next. Phases are added by
a person, from a decision the owner has actually made. Autopilot reports an empty roadmap
and stops; it never invents one.

Write objectives as established requirements, not as questions. A phase that asks what
Hearth should do will simply block, which is correct.

The reader supports a small, documented subset of YAML and **refuses anything outside it** —
anchors, aliases, tags, inline collections, multiple documents, tab indentation, merge keys.
It is better for the roadmap to fail to load than to load as something other than what was
written.

## Safety

### Git

- Runs only on the configured branch. `main` and `master` are refused whatever the config
  says, and configuring `git.branch` to a protected branch fails at load.
- **Requires a clean working tree before every phase.** If there are changes Autopilot did
  not make, it stops and lists them. It will not stash, reset, or discard them — deciding on
  your behalf what is safe to throw away is the one failure this system must not have.
- `reset`, `clean`, `rebase`, `merge`, `cherry-pick`, and any forced operation are refused
  at the wrapper, not by convention.
- Never merges to `main`, never rewrites history, never force-pushes, never tags.
- One atomic commit per passed phase, containing the work and the roadmap status change
  together, so history and roadmap can never disagree.
- **If the push fails, the local commit stands and the run stops.** Later phases are never
  built on top of a commit the remote has not seen.

### Stop conditions

Autopilot stops — exit code 1, nothing further attempted — for any of these:

| Stop | Raised by |
|---|---|
| A product decision is required | planner or auditor returns blocked |
| A foundational architecture decision is required | planner or auditor returns blocked |
| A destructive or irreversible operation is required | planner, implementer or auditor |
| Pre-existing failures cannot be separated from the phase | auditor returns BLOCKED |
| A credential, service, or device is needed | planner or implementer |
| The retry budget is exhausted | Autopilot |
| The auditor's output is malformed or its verdict unknown | Autopilot |
| A PASS below `min_pass_confidence` | Autopilot |
| The working tree is dirty, or the branch is wrong | Autopilot |
| The verification command cannot be run | Autopilot |
| An agent session fails to start, crashes, or times out | Autopilot |
| The push fails | Autopilot |

A stop prints what happened, where, the branch, HEAD, the last verified commit, the working
tree state, and where the artifacts are. It is then recorded in `.hearth/state.json`, and
**the next run refuses to start until you clear it** with `unblock`.

Being blocked is a success. The system exists to remove routing, not oversight.

### Agent output

Every role returns one JSON object with a declared shape, validated before it is used.
Malformed output gets exactly **one** controlled second chance — a re-ask for the JSON alone,
explicitly forbidding further file changes — and then stops.

**A verdict that is not exactly `PASS`, `RETRY` or `BLOCKED` is a stop.** PASS is never
inferred from damaged output, from a session that crashed, or from a report's own claim to
have succeeded.

### Verification, and the one thing an auditor may never do

**Red can never commit.** On 2026-09-03 it did: Autopilot committed and pushed phase-06 while
`npm test` was failing. Nothing crashed. The auditor was handed the verification log trimmed
from the front, which removed `tests/browser-smoke.mjs`'s per-check JSON report — the only
record of *which* assertion failed — leaving a summary that said a file had failed. That
filename was configured in `verify.environmental_failures`, so the auditor called it
environmental and returned PASS, and PASS was the commit gate. Chrome had been up the whole
time. The contract below is what replaced that.

**1. The structured result is authoritative.** `lib/verification.mjs` computes a
`required_gates` table from the runner's exit code and its own output, writes it beside the
raw log as `<label>.verification.json`, and carries it to every later decision. No decision
reads the log.

**2. Truncation cannot change a gate.** Logs are still trimmed to fit a prompt — now from the
middle, keeping both head and tail, because the detail that mattered was in the head. The gate
table is passed whole and separately, and is computed before any trimming happens.

**3. Environmental describes a cause, never a file.** `verify.environmental_failures` is gone.
`verify.environment_probes` declares a gate's external prerequisite and a URL, probed
immediately before the suite runs. A gate may be called environmental only if its probe was
attempted and came back unavailable. Probe reachable and the test still failed? That is a real
failure. **And environmental still blocks** — a machine that was not ready is a reason to go
and fix the machine, not to commit.

**4. A failing gate never reaches an auditor.** There is nothing an opinion adds to an exit
code. Red is repaired while attempts remain and blocked when they run out. An auditor is only
ever asked about work whose verification is already green, so a PASS is a statement about the
code and can never be a way to forgive a gate.

**5. Any change after a verification invalidates it.** Each result records a fingerprint of the
working tree it verified — HEAD, porcelain status, and the working diff. A repair after a green
run changes that fingerprint, and the stale result is refused.

**6. Commit and push re-check everything, deterministically.** `lib/commit-gate.mjs` runs
immediately before the commit is created and requires all of: a verification exists; it names
at least one required gate; every gate is PASS; it fingerprints the tree being committed right
now; an audit verdict of PASS at or above `min_pass_confidence`; and no unresolved blocking
issue. Push additionally requires that gate to have allowed the commit. An auditor can still
stop a commit. It can no longer cause one.

Both `lib/verification.mjs` and `lib/commit-gate.mjs` are inside the runner fingerprint, so
changing either lapses qualification. `tests/autopilot-commit-gate.mjs` holds all six clauses
against the exact 2026-09-03 failure.

### Preflight — the gate in front of a real run

`run` launches nothing until **all** of these hold:

```text
git repository  AND  non-protected, configured branch  AND  clean working tree
AND  roadmap parses and passes lint
AND  the selected provider is available
AND  it can enforce every role's capability
AND  the runtime is qualified
AND  there is no unresolved block or interrupted run
```

Any failure is reported as a list — an operator fixing one at a time should not learn about
the next from another failed launch.

### Qualification

A qualification record says: *this provider, at this version, at this executable path,
driven by this Autopilot code, has been observed completing the real lifecycle.*

`qualify` proves four things against the real provider:

1. **Read-only smoke** — a fresh `READ_ONLY` planner against Hearth itself, returning facts
   that are checked against the repository independently, with HEAD and the working tree
   compared before and after to prove READ_ONLY was *real* rather than merely requested.
2. **PASS lifecycle** — a disposable Git repository (never Hearth) taken through planner →
   implementer → verification → fresh auditor → commit.
3. **RETRY lifecycle** — the same, on a task with many small criteria stated only as
   criteria and covered by no test.
4. **BLOCKED lifecycle** — a phase containing a genuine unresolved product decision, which
   must stop rather than be answered.

The record is bound to the provider name, its version, its executable path, and a
**fingerprint of the seven files that decide how an agent is launched and how its answer is
believed** (`runner`, `capabilities`, the three provider modules, `orchestrator`, `schema`).
Change any of them and qualification lapses immediately — otherwise the record would certify
code that was never run. Absent, unreadable, negative, or mismatched all mean NOT QUALIFIED.
Fail closed.

Qualification is machine-local and git-ignored: it is a property of one machine's runtime,
not of the repository. The record also stores the Autopilot commit at the moment it was
taken, which is informational only — the fingerprint is what decides whether a record
still applies, so committing unrelated files does not lapse it and editing a runner file
does.

### Interrupted runs

If a run is killed while an agent is working, the next invocation finds a mid-phase status
and a dirty tree. Autopilot marks the run **interrupted** and stops. It does not reset,
clean, discard, launch another implementer over the work, or advance to the auditor as
though the work were finished.

```bash
npm run autopilot -- recover              # show what was left behind
npm run autopilot -- recover --audit      # verify it, then a fresh auditor judges it
npm run autopilot -- recover --abandon    # after you have reverted it yourself
```

`recover --audit` carries the abandoned work exactly where it was going anyway: verification,
then an auditor that has never seen any of it, told plainly that no implementation report
exists and that every claim about the work is unverified. If it passes, it was good work. If
not, nothing is committed. `--abandon` refuses while the tree is still dirty — Autopilot will
not revert anything on your behalf.

A run killed with a *clean* tree simply starts that phase again from the planner, and says
it is resuming.

### Retries

Three implementation attempts per phase by default (`max_attempts`): one implementer, then
repairers. Each repair is followed by a **new** auditor session. When the budget runs out
the phase is blocked, everything is saved, and no later phase starts. There is no unbounded
repair loop.

### Spend

A second and unrelated budget. `max_attempts` bounds how many times a phase may be repaired;
`budget.testing_usd` bounds what an operator is willing to spend proving it. Before each role
is launched, `lib/usage.mjs` reads `.hearth/usage.json` and refuses if measured spend has
reached the ceiling. Qualification fixtures — disposable repositories that would otherwise
each keep a ledger and delete it — write to the real one, so the most expensive thing
Autopilot does is the thing the ceiling can see.

Measured and unmeasured are kept strictly apart, and the distinction is the whole point:

- The Claude CLI returns `total_cost_usd`, priced from the token counts in the same envelope.
  On an API-billed account that is money; on a subscription account it is the list-price
  valuation of tokens spent against a session allowance. The basis travels with every number
  recorded, so the two can never be confused.
- Codex, driven through a subscription, reports no price. Those calls are recorded as
  **unpriced** — never as zero — are counted and shown separately, and can never trip the
  ceiling. Refusing on a number nobody measured would be a fabricated limit.

A failed session is recorded too. The run that hit an account limit after 34 turns still cost
everything those turns cost; a ledger counting only successes would understate spend exactly
when it matters. `status` and `doctor` both print the totals.

### Permissions

Each role gets its own `--allowed-tools` and `--permission-mode`; the planner and auditor
are given no writing tools. `--dangerously-skip-permissions` and equivalents are rejected by
configuration validation, so they cannot be reached by editing `config.json`.

## Configuration

`.hearth/config.json` is shared and committed. `.hearth/config.local.json` is git-ignored and
holds what is true of one machine only — most obviously the path to a provider binary that
lives inside an application bundle rather than on PATH. Both layer over the defaults in
`.hearth/lib/config.mjs`. An unknown key is an error, not a typo that silently does nothing.

| Key | Default | Meaning |
|---|---|---|
| `agent.provider` | `auto` | `auto` · `codex` · `claude`. An explicit choice is never substituted |
| `agent.timeout_seconds` | `3600` | Per agent session. This is the runaway bound — neither installed CLI exposes a turn cap |
| `agent.role_timeout_seconds.<role>` | planner `1500`, auditor `1800`, others `null` | Per-role override of that bound; `null` uses `agent.timeout_seconds`. A read-only role still exploring after twenty minutes is not converging, and stopping it early is cheaper than an hour of it |
| `agent.codex.executable` | `codex` | Path or name |
| `agent.codex.model` | `null` | `null` uses the provider's own default |
| `agent.codex.ephemeral` | `true` | No session files, so no session survives for another role |
| `agent.codex.extra_args` | `[]` | Appended verbatim; may not widen capability |
| `agent.claude.executable` | `claude` | Path or name |
| `agent.claude.model` | `null` | |
| `agent.claude.extra_args` | `[]` | |
| `git.branch` | `codex/hearth-core-loop-reliability` | The only branch Autopilot runs on |
| `git.remote` / `git.push` | `origin` / `true` | Push after each passed phase |
| `git.commit_message_template` | `feat: complete {{name}}` | `{{name}}` and `{{id}}` substituted |
| `verify.command` | `["npm","test"]` | argv, run without a shell |
| `verify.timeout_seconds` | `1800` | |
| `verify.environment_probes` | browser-smoke → `http://127.0.0.1:9223/json/version` | A gate's external prerequisite and how to probe it. Probed before the suite runs; a gate is environmental only if its probe came back unavailable, and environmental still blocks. Replaces `environmental_failures`, whose by-filename exemption caused the 2026-09-03 false PASS |
| `planner.foundation_documents` | `["docs/ROADMAP-FOUNDATION.md"]` | Inlined into the planner prompt as already-established context. Citing a document costs a turn *and* its bytes; inlining costs only the bytes |
| `planner.foundation_max_bytes` | `24000` | Per document. Truncation is announced in the prompt, never silent |
| `planner.large_file_bytes` | `60000` | Above this, a file is named to the planner as too large to read whole |
| `planner.large_file_limit` | `12` | How many of the repository's largest readable files to name |
| `planner.evidence_budget` | `40` | The working number of file-inspection calls stated to the planner. Guidance, not a cap — neither CLI exposes one |
| `budget.testing_usd` | `10` | Ceiling on *measured* real-model spend, checked before each role is launched |
| `budget.enforce` | `true` | `false` records spend without ever refusing a role |
| `max_attempts` | `3` | Retry budget per phase |
| `min_pass_confidence` | `0.7` | A less confident PASS becomes a stop |

**Permissions cannot be widened by configuration.** `extra_args` containing
`--dangerously-skip-permissions`, `--dangerously-bypass-approvals-and-sandbox`,
`--dangerously-bypass-hook-trust`, `--permission-prompt-tool`, `danger-full-access`, or
`bypassPermissions` is rejected at config load, for either provider.

`.hearth/state.json`, `.hearth/qualification.json`, `.hearth/usage.json`,
`.hearth/config.local.json`, `.hearth/runs/` and `.hearth/reports/` are git-ignored. That is load-bearing: Autopilot
demands a clean tree before every phase, so its own output must be invisible to Git.
`dry-run` checks this.

## Artifacts

```text
.hearth/runs/<timestamp>-<phase-id>/
  planner.prompt.md      planner.json       planner.raw-1.txt
  planner.context.json   what the planner was handed: referenced paths, sizes, prompt bytes
  planner.usage.json     what that role cost, as the provider reported it
  execution-spec.md
  implementer-01.prompt.md   implementer-01.json
  tests-01.log
  audit-01.prompt.md     audit-01.json
  repair-02.prompt.md    repair-02.json     tests-02.log    audit-02.json
.hearth/reports/<phase-id>.json    the phase outcome, specification, report, verdict, commit
.hearth/state.json                 current phase, attempt, status, last verified commit
.hearth/usage.json                 every model call, measured cost where the provider reports one
```

Every prompt and every answer is written before it is acted on, so an interrupted run can be
understood by reading a directory.

## Tests

```bash
node --test tests/autopilot-*.mjs
```

142 tests, also run as part of `npm test`. They drive the whole lifecycle against a
disposable Git repository and a scripted agent runner (`tests/support/autopilot-sandbox.mjs`).
Provider availability is probed by running a real binary that is certainly present (`node`)
and a name that certainly is not, and provider failure is driven by tiny local shell scripts
that crash, hang, go silent, or return an error envelope.

**No test in `npm test` invokes a paid agent, needs a network, needs authentication, or
launches a real Codex or Claude session.** Live proof is a separate, explicit command:
`npm run autopilot -- qualify`.

## Limitations

Read these before enabling unattended runs.

- **The live repair cycle has not been exercised end to end.** In qualification the
  implementer met every acceptance criterion on its first attempt, so no auditor returned
  RETRY. A deterministic live RETRY cannot honestly be manufactured against a competent
  implementer: everything an implementer is told about, a good one does, and the implementer
  prompt tells it to run the whole suite and make it pass — so a hidden failing test does not
  survive attempt 1 either. Forcing one would mean withholding information from an agent or
  staging a failure after it ran, and either would prove something about the fixture rather
  than about the repair path. The repair path is proven deterministically offline instead
  (`tests/autopilot-orchestrator.mjs`), and qualification records the live cycle as
  **NOT EXERCISED** rather than claiming it.
- **The Codex binary lives inside `/Applications/ChatGPT.app`**, not on PATH. That path can
  move or change version when the app updates. It is configuration
  (`.hearth/config.local.json`), and `doctor` reports the version it actually found — but a
  silent app update will lapse qualification, by design, rather than run an unproven build.
- **Claude is installed but not qualified.** Selection prefers Codex, and switching providers
  requires re-running `qualify`.
- **The roadmap holds no product phases.** Nothing runs until a person writes one.
- **Autopilot does not mark a phase `blocked` in the roadmap.** Doing so would leave an
  uncommitted edit that trips its own clean-tree guard on the next run. A block lives in
  `.hearth/state.json` and in the printed stop; set `status: blocked` by hand if a phase
  should be skipped for good.
- **Verification is one command, but its result is now per-gate.** It runs one argv and
  attributes failures to the test files the runner itself names, probing each declared
  prerequisite first. `tests/browser-smoke.mjs` still needs a Chrome listening on CDP; that is
  now `verify.environment_probes`, and an unreachable probe is recorded as evidence rather than
  standing as a blanket excuse. It still blocks. Note that a *reachable* Chrome is not
  automatically a usable one: browser smoke drives onboarding from a fresh install, so a
  long-lived `--user-data-dir` that has accumulated `localStorage` will fail it for real. Give
  the probe browser a clean profile per run. The probe cannot see this, and by design will
  report the resulting failure as an assertion failure — which is the safe direction.
- **The 2026-09-03 false PASS is fixed, and held by tests.** The two defects that produced it —
  a front-truncated verification log, and a by-filename environmental exemption — are described
  with their repair in §Verification, and the one thing an auditor may never do.
  `tests/autopilot-commit-gate.mjs` covers all six clauses of that contract, including the exact
  shape of the original failure. What remains true is that **an environmental failure still
  stops the run**: Autopilot will not commit around a machine that was not ready, so a missing
  Chrome is something an operator fixes rather than something a run routes around.
- **The audit is only as good as the acceptance criteria.** `roadmap lint` now refuses the
  worst of them, but a criterion that is checkable and *wrong* will still pass lint and can
  still be satisfied literally while the intended behaviour stays broken. This remains the
  weakest link, and it is a human's to strengthen, one phase at a time.
- **The claude provider passes its prompt as a trailing positional, which that CLI's variadic
  `--allowed-tools` swallows.** Working around it needs `extra_args: ["--"]` in
  `.hearth/config.local.json`. The real fix belongs in `providers/claude.mjs`.
- **`plan --phase` refuses a dirty working tree**, although `preflight` is written to allow one
  for that command. The orchestrator's own guard is the stricter of the two. Commit first, or
  fix the inconsistency and re-qualify — `orchestrator.mjs` is inside the runner fingerprint.
- **A codex stop report shows its stderr, not its error event.** `providers/codex.mjs` exports
  no `failureFrom`, so a non-zero exit falls back to the stream, and that stream's first line
  is the harmless `Reading additional input from stdin...`. The real reason is on stdout as an
  `error` / `turn.failed` event — on 2026-09-02 that was *"You've hit your usage limit … try
  again at 6:40 PM"*, reported to the operator as the stdin notice. Reading those two events
  is the fix; it is inside the runner fingerprint, so make it together with a re-`qualify`.
- **`--output-schema` shapes every agent message, not only the last one.** A codex planner's
  interim narration comes back as a schema-conforming object whose `specification_markdown`
  holds a sentence about what it is about to do. Harmless — only the final message is read —
  but surprising in the artifacts, and worth knowing before reading a run directory.
- **A subscription usage limit is not a monetary limit and `budget` cannot see it.** Codex
  reports no price, so its calls are unpriced and can never reach `budget.testing_usd`; when
  the subscription is exhausted the role simply fails, with the reset time in its error event.
  The two controls are independent and neither substitutes for the other.
- **The spend ceiling is a ceiling, not a limit.** It is checked before a role is launched and
  cannot interrupt one that is running, so a single session can overrun it. And it can only
  count what a provider prices: Codex driven through a subscription reports no dollar figure
  at all, so a Codex-only run can never reach the ceiling however much it costs. Those calls
  are recorded as unpriced, never as free.
- Run `--once` and read the artifacts before running the unattended form.
