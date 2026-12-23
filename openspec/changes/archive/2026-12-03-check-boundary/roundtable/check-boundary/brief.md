# Brief: where Land's integration checks run

## The question
Should the integration check that gates **Land** keep running inside the macOS filesystem boundary (sandbox-exec), run outside it, or run some other way? And what happens to tests that cannot run inside the boundary?

## How it works today (`apps/server/src/m8/integration.ts`, `confinement.ts`, architecture.md → M8 sections)
- When a worker finishes, the server builds a candidate in a separate integration worktree: target branch tip + the worker's commits. It then runs the Board's `testCommand`, pinned from the **target** branch (the command string comes from the target, but the code it executes is the candidate: the worker's source, tests, `package.json` scripts and dependency lifecycle scripts).
- The check runs through `confine("integration-check", …)`: the same deny-list Seatbelt boundary as workers. Writes are denied to the person's checkout, the common Git dir, other worktrees and the server data dir; reads of `secrets.json`, `ygg.db` (+ companions) and `agents.json` are denied. Writes elsewhere follow host permissions; reads elsewhere and the network are allowed. Environment is filtered to toolchain/locale variables. On hosts without the boundary, checks return 409.
- A passed check (recorded with `candidateSha`) is what lets the person click Land; Land fast-forwards the person's branch to exactly that candidate.
- Worker sessions already execute their own code (e.g. `bun test`) inside their own boundary during their turns.

## What the Real Test found (progress.md, 2026-12-02)
- macOS cannot apply a sandbox from inside a sandbox (`sandbox_apply: Operation not permitted`). Yggdrasill's own M8 server tests launch `sandbox-exec`, so 22 of them fail in every integration check of this repository. Other projects may hit the same with tools that set up their own sandbox (unknown how common: e.g. headless browsers, other sandboxing test harnesses).
- Integration and worker worktrees have no installed dependencies; the check command had to begin with `bun install` (which runs dependency lifecycle scripts). A worktree setup step is planned separately but interacts with this question.

## Constraints
- Local, single-user tool; macOS primary; the person's own repositories; agents are not fully trusted (their code is unreviewed until Land).
- Checks are the evidence Land relies on; a check that is weakened or skipped must be visible.
- Keep it simple; tests must not use the network or real agent CLIs.
- Shared files additive where possible; `packages/protocol` changes land first.

## What each seat should give
Your recommended design, what it protects and what it gives up, how a project like Yggdrasill (tests that need sandbox-exec) gets a meaningful check, how the dependency install fits, and anything the brief is missing. Name any web sources you used.
