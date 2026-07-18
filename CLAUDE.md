# Hearth — Claude Code Entry Point

@AGENTS.md

## Claude Code-specific agent routing

- `AGENTS.md` is the canonical source for shared Hearth product, engineering, safety, workflow, and verification rules.
- Use the Hearth specialists in `.claude/agents/` for meaningful delegated work.
- Prefer these project-scoped Hearth specialists over matching generic or global roles while working in this repository.
- Do not invoke matching agents from `.codex/agents/`; those files provide equivalent roles for Codex.
- Use only the specialists justified by the task's risk and scope.
- Put shared rule changes in `AGENTS.md`; keep this file limited to Claude Code-specific behavior.
