# Brief: worker commands, network and approvals

## The question
What should Yggdrasill guarantee about worker (and coordinator) **commands and network access**, and how should it enforce that, given what Real Test M8 showed?

## The rule today (docs/architecture.md, M8 → "Worker permissions", "Automatic approvals"; user decision 2026-12-03 #2)
Edits inside a Task's own worktree are auto-approved where the server can confine them; "commands, network and paths outside still go to the person". The user's decision covered edits only ("worktree 内改文件不问").

## What happened (progress.md, Real Test M8, finding 5) and why (`docs/approvals/research-codex.md`)
A Claude worker ran `curl -sI https://example.com`; the adapter sent no ACP permission request, so no card appeared. Workers also ran `git diff --stat`, `git status`, `bun test` the same way, which is why Tasks completed without any clicks. Cause: Yggdrasill sets no agent mode; the unpinned Claude adapter inherits the person's own Claude settings and may start in `auto` (classifier approves) or apply allow rules. Codex's adapter defaults to `on-request` + workspace-write with network off in its own sandbox.

## Facts that constrain the answer
- The Seatbelt boundary confines writes (worktree; protected checkout, Git dir, data dir) and denies reads of Yggdrasill's secrets/db; it allows reads elsewhere (e.g. `~/.ssh`, `~/.aws`) and all network.
- The agent processes themselves need outbound network to reach their model provider, so a plain Seatbelt network deny would break the agent. Seatbelt cannot filter by domain name; domain filtering needs a proxy (Claude Code's own sandbox uses one).
- ACP permission requests only happen when the agent decides to ask; the server cannot intercept a command the agent runs without asking.
- Adapters expose modes the server can set per session (Claude `default`/`acceptEdits`/`plan`/`auto`/`bypassPermissions`; Codex `read-only`/`workspace-write`/`agent`/`agent-full-access`, custom profiles).
- Parallel Tasks are the point of M8; per-command clicks multiply with the number of Tasks (the M8 roundtable listed approval fatigue as something to avoid).

## Constraints
Local single-user tool, macOS primary; agents not fully trusted; keep it simple; no network or real agent CLIs in tests; a change to what the person approved on 2026-12-03 goes back to the person.

## What each seat should give
What the guarantee should be (per role: coordinator, worker), how to enforce it (agent modes, pinning, OS boundary, proxy, server-mediated execution, anything else), what it costs in clicks and complexity, what cannot be guaranteed, how to test it with the fake ACP agent, and what (if anything) the person must decide. Name any sources.
