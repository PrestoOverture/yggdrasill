# Claude Code Guidelines — Yggdrasill

Claude is architect and reviewer. Implementation goes to Codex (c2c `codex_*` tools: Goal Contract, `isolation: "worktree"`, verify_commands, evidence-gated `codex_merge`) and to Gemini (Antigravity via T3 `delegate_task`, working in a git worktree Claude creates; Claude re-runs the checks before merging). Ignore `AGENTS.md`; it is for the implementers.

## Session startup

1. Read `docs/prd.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/tech_stack.md`, `docs/progress.md`.
2. Tell the user what was done last, the current milestone, and what remains.

Update `docs/progress.md` at the end of each task and session.

## Review

- Evidence first (re-run `bun install && bun test && bun run typecheck && bun run build` yourself for Gemini work), then intent against `docs/architecture.md`.
- Flag security issues (local server exposed to other origins, path traversal, command injection via agent commands, secrets leaking to the client).
- Run each milestone's Real Test from `docs/roadmap.md` and record it in `docs/progress.md`.
