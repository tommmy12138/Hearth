# Hearth Autopilot

**Status:** Bootstrap implementation, 2026-08-31. Verified by its own tests; **not yet run
against a real Claude Code session.** Read §Limitations before enabling it.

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

Four roles, each a **fresh non-interactive Claude Code session** with no memory of the
others. Nothing is passed between them in a conversation; everything one role knows about
another was written to a file first.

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
   verify              ─► tests-NN.log           run by Autopilot, not by an agent
      │
      ▼
  AUDITOR ────────────► PASS · RETRY · BLOCKED   reads only; adversarial
      │
      ├── PASS ───────► commit, push, mark the phase complete
      ├── RETRY ──────► REPAIRER ─► verify ─► a *new* AUDITOR   (up to the retry budget)
      └── BLOCKED ────► stop, and say what decision is needed
```

**The source of truth is the repository**, not a conversation: the code, the Git history,
`docs/HEARTH_ROADMAP.yaml`, the run artifacts under `.hearth/runs/`, the per-phase reports
under `.hearth/reports/`, and `.hearth/state.json`. Autopilot can be killed at any point and
told what happened by reading those.

The auditor is separate from the implementer on purpose. An agent that grades its own work
is not an audit, and Autopilot commits on the verdict.

## Commands

```bash
node .hearth/autopilot.mjs status              # where things stand
node .hearth/autopilot.mjs dry-run             # validate setup; change nothing
node .hearth/autopilot.mjs run --once          # at most the next phase, then stop
node .hearth/autopilot.mjs run --phase phase-01
node .hearth/autopilot.mjs run                 # pending phases until one stops the run
node .hearth/autopilot.mjs unblock             # clear a recorded block, once resolved
```

Also available as `npm run autopilot -- <args>`, `npm run autopilot:status`, and
`npm run autopilot:dry-run`.

Options: `--dry-run`, `--once`, `--phase <id>`, `--max-attempts <n>`, `--no-push`.

Exit codes: `0` success or nothing to do, `1` stopped and needs a person, `2` configuration
or roadmap problem.

**Resuming after an interruption.** Just run it again. If the working tree is clean, the
phase restarts from the planner and says it is resuming. If the working tree holds the
killed run's half-finished work, Autopilot stops and lists it — it will not decide for you
whether that work is worth keeping.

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

### Retries

Three implementation attempts per phase by default (`max_attempts`): one implementer, then
repairers. Each repair is followed by a **new** auditor session. When the budget runs out
the phase is blocked, everything is saved, and no later phase starts. There is no unbounded
repair loop.

### Permissions

Each role gets its own `--allowed-tools` and `--permission-mode`; the planner and auditor
are given no writing tools. `--dangerously-skip-permissions` and equivalents are rejected by
configuration validation, so they cannot be reached by editing `config.json`.

## Configuration

`.hearth/config.json` overrides the defaults in `.hearth/lib/config.mjs`. An unknown key is
an error rather than a typo that silently does nothing.

| Key | Default | Meaning |
|---|---|---|
| `git.branch` | `codex/hearth-core-loop-reliability` | The only branch Autopilot runs on |
| `git.remote` | `origin` | Push target |
| `git.push` | `true` | Push after each passed phase |
| `git.commit_message_template` | `feat: complete {{name}}` | `{{name}}` and `{{id}}` are substituted |
| `verify.command` | `["npm","test"]` | argv, run without a shell |
| `verify.timeout_seconds` | `1800` | |
| `verify.environmental_failures` | `["tests/browser-smoke.mjs"]` | Named to the agents as context; never used by Autopilot to decide a pass |
| `claude.executable` | `claude` | |
| `claude.model` | `claude-opus-5` | |
| `claude.timeout_seconds` | `3600` | Per agent session |
| `claude.flags` | see defaults | Flag names. Set one to `null` to omit it |
| `claude.extra_args` | `[]` | Appended verbatim; may not disable permissions |
| `roles.<role>.max_turns` | 40–200 | Per role |
| `roles.<role>.allowed_tools` | per role | Planner and auditor cannot write |
| `roles.<role>.permission_mode` | per role | |
| `max_attempts` | `3` | Retry budget per phase |
| `min_pass_confidence` | `0.7` | A less confident PASS becomes a stop |

The CLI flag *names* are configuration because the installed Claude Code CLI is the
authority on its own interface, and tracking a rename should not need a code change. Run
`dry-run` after changing them — it prints the exact invocation it would use.

`.hearth/state.json`, `.hearth/runs/` and `.hearth/reports/` are git-ignored. That is load-
bearing: Autopilot demands a clean tree before every phase, so its own output has to be
invisible to Git. `dry-run` checks this.

## Artifacts

```text
.hearth/runs/<timestamp>-<phase-id>/
  planner.prompt.md      planner.json       planner.raw-1.txt
  execution-spec.md
  implementer-01.prompt.md   implementer-01.json
  tests-01.log
  audit-01.prompt.md     audit-01.json
  repair-02.prompt.md    repair-02.json     tests-02.log    audit-02.json
.hearth/reports/<phase-id>.json    the phase outcome, specification, report, verdict, commit
.hearth/state.json                 current phase, attempt, status, last verified commit
```

Every prompt and every answer is written before it is acted on, so an interrupted run can be
understood by reading a directory.

## Tests

```bash
node --test tests/autopilot-roadmap.mjs tests/autopilot-orchestrator.mjs \
            tests/autopilot-git-safety.mjs tests/autopilot-cli.mjs
```

They also run as part of `npm test`. They drive the whole lifecycle against a disposable Git
repository and a scripted agent runner (`tests/support/autopilot-sandbox.mjs`) — **no
network, no credential, and no paid CLI call.**

## Limitations

Read these before enabling unattended runs.

- **No agent has ever been launched by this code.** The Claude Code CLI is not installed on
  the machine where Autopilot was built, so the subprocess layer, the flag names, and the
  `--output-format json` envelope shape are **statically inspected, not tested against a real
  CLI.** Everything above them is tested through a scripted runner. Run `dry-run` first: it
  reports the CLI as missing, and prints the exact argv it would use. Expect to correct
  `claude.flags` on first contact.
- **The roadmap holds no product phases.** Nothing runs until a person writes one.
- **Autopilot does not mark a phase `blocked` in the roadmap.** Doing so would leave an
  uncommitted edit that trips its own clean-tree guard on the next run. A block lives in
  `.hearth/state.json` and in the printed stop; set `status: blocked` by hand if a phase
  should be skipped for good.
- **Verification is one command.** It does not attribute individual test failures; it hands
  the log to the auditor, which judges. `tests/browser-smoke.mjs` needs a Chrome listening on
  CDP and fails without one — it is named in `verify.environmental_failures`.
- **A phase resumed after an interruption is re-planned from scratch.** Planner work is not
  resumed mid-flight.
- **The audit is only as good as the acceptance criteria.** Vague criteria produce generous
  audits, and Autopilot commits on a PASS. This is the weakest link in the system and it is a
  human's to strengthen, one phase at a time.
- Run `--once` and read the artifacts before running the unattended form.
