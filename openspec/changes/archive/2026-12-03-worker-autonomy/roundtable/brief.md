# Roundtable brief: carrying out the person's worker-autonomy decisions (2026-12-03)

## Decided by the person (not open)

On 2026-12-03 the person answered the three open questions in `docs/architecture.md` → "Agent modes, commands and network":
1. **Commands.** Workers run local commands without per-command approval, as people do today with bypass-permission modes. Only large or critical operations still ask.
2. **Network.** Workers may reach any host. There is no allow-list and no host card.
3. **Adapters.** An adapter whose mode or behaviour Yggdrasill cannot control cannot be a worker. The person expects Claude (claude-agent-acp), Codex (codex-acp) and Gemini (Antigravity `agy acp`; Gemini CLI `gemini --acp` is also registered) to pass.

This supersedes decision #2 of 2026-12-03 (commands and network ask) and the "agreed direction" of the approvals roundtable (proxy, allow-list, spike gating click-free commands).

## The question

How should Yggdrasill carry out these decisions? Points to settle:
- **(a) What counts as large or critical** and still asks the person, and **who detects it**. Detection can come from the adapter's own permission prompts in a chosen mode, from Yggdrasill (MCP, Git, server-side checks), or from the OS (Seatbelt). Candidates include `git push` (especially force), writes or deletes outside the Task worktree, the person's checkout or main branch, `sudo`, package publishing, credential stores, and very large deletions.
- **(b) The worker mode per adapter.** For example Claude `bypassPermissions` or `acceptEdits` with allow rules, Codex `danger-full-access` or `workspace-write` with network on, and the Antigravity or Gemini CLI equivalents. Consider how each mode behaves inside Seatbelt.
- **(c) What OS confinement stays.** Today a worker's Seatbelt profile is `(allow default)`. It denies writes to the repository's other checkouts and Git directory (except its own worktree), the worktree's `.git` and `.yggdrasill`, and the server data, and it denies reads of the server's private files. With network open, decide whether to add anything that costs no clicks. Examples: read denies on `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, keychain access, or a write deny outside the worktree and scratch. Weigh what each one breaks.
- **(d) Coordinator.** It stays read-only today. Decide whether anything changes.
- **(e) The integration check's test-phase network deny** (12.4) and the confined check (check-boundary roundtable). Decide whether the person's network decision applies to checks too, or only to workers.
- **(f) How to verify** that an adapter passes, so that "cannot be a worker" is decided by a test rather than by assumption.
- **(g) What the person should still be asked**, if anything.

## Read

- `docs/architecture.md`: "Agent modes, commands and network", "Integration check boundary", "M8 dependency setup and test network (12.4)", "Project conversation and Tasks (M8, decided 2026-12-03)".
- `docs/approvals/` (the earlier roundtable and Codex's research).
- `apps/server/src/m8/confinement.ts`, `apps/server/src/sessions/manager.ts` (mode selection), `apps/server/src/agents/registry.ts`, `apps/server/src/agents/acp/mcp-permission.ts`.
- `docs/progress.md`, the latest entries (Real Tests).
