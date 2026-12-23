# M8 round 2 — Gemini (gemini-4-neon, high)

Condensation of r1 faithful; r1 wrongly assumed `access: "ro"` could coexist with MCP Board write tools.

1 Merge — revise to Codex + Claude: integration worktree + Land, plus "ready · base behind (N)" + Rebase & retest; drop staging auto-merge from M8.1.
2 board.json — agree workers read-only, object to Codex's worker writes; revise on dirt: Board writes on the main checkout (write.ts:54) dirty it and today's merge rejects a dirty checkout (worktrees.ts:248); coordinator / post-land Board updates must commit cleanly or fold into the Land candidate.
3 Coordinator never edits code; enforcement: `ro` only filters ACP permission callbacks (bypassed by auto modes) and strips Board write tools (manager.ts:243, server.ts:54) → separate `boardWrite` from `fsAccess`; enforce read-only by runtime / ACP read-only mode or a detached read-only workspace.
4 Approvals by click only, nudge on typed "yes"; typed replies may answer question cards.
5 No coordinator wake for approvals or human questions; wake (coalesced, never during a user turn) for completions, failures, actionable blockers.
6 Server fact cards — agree.
7 Concurrency 2 (1–6) + confirmation at ≥3 — revise to the others.
8 Dependents wait until prerequisites land, branch from new HEAD — revise to the others.
9 Right panel always docked on the Board, closed by default in Chat; sidebar icon rail below 1440 px.
10 Memory in SQLite, export/import later — revise to the others.
11 Task / 任务, `WorkItem`, states queued, working, waiting(approval | input | dependency), ready, landing, landed, failed, interrupted, cancelled, with wait reason, owner, next check.
12 Worker permissions: no cross-agent mode normalization (manager.ts:278, adapter.ts:365; acceptEdits is Claude-specific) → per-agent mode mapping and/or server auto-approval of edits strictly inside the worker's worktree, still asking for shell / network / outside paths.
13 M8.1 as Claude merged, plus refactoring `startBoardTestRun` for integration worktrees; post-landing Board upkeep (bind_sample) deferred to M8.2.

Missed by all: Board writes vs clean fast-forward Land (run.ts:180 ignores `.yggdrasill/` dirt, worktrees.ts:248 rejects any dirt); the test-run lock per commonDir and the shared state.json (run.ts:21, :198) would block manual runs and corrupt main's staleness if integration checks reuse it; main branch switches while Tasks are open, and retention / GC of landed or discarded worktrees and installs; worker reports in coordinator wakes are untrusted text and must be delimited so a worker cannot hijack coordinator tools.

For the user: board.json and Git cleanliness (auto-commit / include in Land / leave uncommitted); worker permission default (auto-approve worktree-local edits vs prompt); coordinator default (Claude vs first MCP-capable) and confirmation before switching providers.
