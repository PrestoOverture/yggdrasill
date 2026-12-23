# Round 1 — Gemini (gemini-4-neon)

**Position.** Keep automatic integration checks inside macOS Seatbelt by default, and add an explicit, human-triggered host-check gate (never automatic) for repositories whose tests cannot nest under `sandbox-exec`. Automatically running unreviewed worker code unsandboxed turns Land's check into a trivial sandbox escape for any confined worker.

Two-tier flow:
1. **Automatic confined check** on worker finish inside `confinement.ts:68-103`, plus `(deny network-outbound)` except loopback once dependency setup is decoupled. Parse JUnit when present so skips never read as green: runs with skipped tests record `partial` (with skip count), not `passed`.
2. **Human-gated host check** only on an explicit "Run check on host" click (like manual Board runs, `board/run.ts:201`): the pinned `testCommand` in the detached integration worktree with stripped env (`integration.ts:87-88`), recorded as `boundary: "host"` on `WorkItemCheck`. Any per-project host-check preference lives in local SQLite `ProjectSettings`, never Git-tracked `board.json`, so workers cannot self-exempt.

**Repos needing sandbox-exec (like Yggdrasill).** Expose `YGG_CONFINED=1` (or probe `supportsConfinement()`). The confined run still verifies ~307 tests and drives repair turns, while the 22 Seatbelt tests skip cleanly instead of burning a repair turn on a kernel error. The Ready card shows "307 passed, 22 skipped (confined)" and offers "Run full check on host" after diff review, before Land. Repos whose whole runner fails under Seatbelt (e.g. `swift test`, Docker) opt in locally to pause directly for the host click.

**Dependencies.** Separate worktree setup from `testCommand`. When lockfiles are unchanged, APFS copy-on-write (`cp -cR`) clones `node_modules` from the main checkout: instant, offline, isolated, no lifecycle scripts. When dependencies change, run the pinned setup command inside Seatbelt (caches redirected to scratch) and flag manifest diffs before any host check.

**Other products.** Checked on the web: macOS forbids nested Seatbelt, breaking `sandbox-exec`, Chromium/Playwright/Electron and `swift test`/`xcodebuild` (GitHub issues, Stack Overflow). Claude Code uses Seatbelt with explicit `excludedCommands` and `allowUnsandboxedCommands` (Anthropic docs); Codex uses Seatbelt plus `setup_scripts` (OpenAI docs); Cursor uses `.cursor/worktrees.json` and `.cursor/sandbox.json` (Cursor docs); Conductor runs `conductor.json` setup without an OS sandbox (Conductor docs). Own knowledge: cloud agents/CI (Devin, GitHub Actions) avoid nesting via ephemeral VMs/containers; local macOS VMs are too heavy here.

**What the brief misses.** (1) `confinement.ts:47-50` already makes `integration-check` a write allow-list (scratch + worktree), stricter than the workers' deny-list, which breaks `$HOME` caches during `bun install`. (2) Seatbelt still permits outbound network and host reads outside the data dir (`~/.ssh`, `~/.aws`); blocking network during checks closes an exfiltration path. (3) `sandbox_apply` failures currently waste a worker repair turn, and workers hit the same 22 failures in their own `bun test`. (4) A host-confirm fallback also unblocks non-macOS hosts that currently 409.

**Risks.** Protects the main checkout, `.git`, other worktrees and server secrets from automatic unreviewed execution while keeping weakened checks visible. Gives up zero-click full checks on nested-sandbox repos (one extra click before Land); post-click host runs still trust the reviewed diff with host permissions.

**What would change my mind.** A fast, zero-config local macOS microVM runner, or an explicit decision that Yggdrasill assumes trusted workers (which would also obsolete worker confinement).
