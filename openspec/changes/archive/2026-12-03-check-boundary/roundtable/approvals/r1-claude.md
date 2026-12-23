# Round 1 — Claude (written before reading the other seats)

**Make the documented rule match what can be enforced, and stop inheriting personal settings.**

1. **Set the mode per role and verify it** (start and resume; pin adapter versions). Coordinator: Claude `plan`/Codex `read-only` (it already cannot write by OS boundary). Worker: Claude `default` (Manual), Codex `workspace-write`. Never `auto`/`bypassPermissions`/`agent-full-access` unless the person picks it per project. The Task card shows the effective mode. This removes "behaviour depends on the person's own Claude settings".
2. **Fatigue**: approval cards offer the agent's own "allow always" option, scoped to that Task's session, so one click covers `bun test` for the rest of the Task. Plus a per-project list of commands workers may run without asking (local settings, not `board.json`), seeded with read-only Git and the Board's test command.
3. **Network**: be honest that it is not enforced for workers today. A domain-allowlist egress proxy (model provider + package registry) is the only real OS-level control; it is a bigger piece, so record it as a known gap now and decide separately. Integration checks get the network deny already agreed (no model traffic there).
4. **Architecture text**: say exactly what is guaranteed: writes outside the worktree and reads of Yggdrasill secrets are blocked by the OS; commands and network ask *when the agent asks*, in the mode the server set; agents that skip permission events are still confined for writes but not for network.
5. **Tests**: fake agent receives the server-chosen mode before the first prompt; an execute request blocks on a card until clicked; "allow always" covers a repeat in the same session only.

The person decides whether per-command asking (with allow-always) is acceptable, or whether workers should run commands without asking inside the boundary (today's de-facto behaviour) — that changes their 2026-12-03 decision.
