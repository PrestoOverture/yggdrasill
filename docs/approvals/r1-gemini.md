# Round 1 — Gemini (gemini-4-neon)

**Position.** Enforce network at the OS boundary and drop per-command clicks for confined workers.
- Coordinator: OS-enforced read-only repo/data + network limited to its model provider and Yggdrasill MCP; ACP mode read-only/manual (Claude `plan`/`default`, Codex `read-only`); shell commands prompt.
- Worker: OS-enforced worktree/scratch writes + network limited to its model provider by default (optional project/Task domain allowlist in SQLite, never `board.json`). Routine local commands (`git`, `bun test`) run without clicks; disallowed network and outside writes hard-fail.

**Enforcement.** (1) Pin adapter versions (drop unpinned `npx -y`), isolate managed sessions from user `auto`/allow settings, set and verify the ACP mode on start and resume. (2) In `confinement.ts`, deny `network-outbound` except two loopback ports: Yggdrasill MCP and a small loopback HTTP/CONNECT proxy (~200 LOC, via `HTTP_PROXY`/`HTTPS_PROXY`/`NODE_USE_ENV_PROXY=1`) allowing only provider endpoints (+ approved domains). Deny reads of `~/.ssh`, `~/.aws`, `~/.gnupg`.

**For the person.** (1) Revise decision #2 of 2026-12-03 to allow confined local worker commands without clicking, or keep per-command prompts (5–20+ clicks per Task). (2) Whether blocked hosts hard-fail with a notice or post an "Allow host for Task" card.

**Reasoning (checked on the web).** Products converge on OS write/egress boundaries over per-command clicks: Claude Code pairs modes with Seatbelt/bubblewrap and a local domain-allowlist proxy; Codex CLI defaults `workspace-write` to network-off + `on-request` (in-sandbox commands run silently, escalations prompt); Cursor pairs `sandbox.json` network allowlists with a terminal allowlist; VS Code Copilot uses `chat.tools.terminal.autoApprove` + sandboxing; Devin and Conductor use cloud devboxes/microVMs with egress filters or local worktrees with tool approvals. Yggdrasill cannot rely on the agents' own sandboxes because Seatbelt cannot nest. Own knowledge: server-mediated ACP `terminal` is bypassable unless OS-confined; a loopback proxy gives near-zero clicks at modest complexity.

**Testing (offline, fake ACP).** Mode applied before prompting and on resume; command/network `request_permission` blocks until clicked; unprompted direct TCP and proxied HTTP against a local mock server: Seatbelt blocks direct sockets, the proxy rejects unlisted hosts and passes the mock provider.

**Risks.** Cannot guarantee: unprompted local commands (CPU/scratch abuse) or exfiltration of readable `$HOME` files inside prompts to the allowed provider. Adapters/OAuth flows ignoring `HTTPS_PROXY` fail closed. Without Seatbelt, fall back to strict manual prompts.

**What would change my mind.** Real adapters breaking under `HTTPS_PROXY` or an unmaintainable provider-domain list → a lightweight container/VM boundary instead.
