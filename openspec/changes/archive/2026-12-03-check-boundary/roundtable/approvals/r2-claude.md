# Round 2 — Claude

**Agreed by all three.** Pin adapter versions; set the mode per role and verify it on start and resume; stop inheriting the person's own `auto`/allow settings. Coordinator stays read-only (OS) with a read-only/manual agent mode. Worker edits inside the verified worktree stay click-free. Integration checks keep their own policy. Exemptions live in local settings, never `board.json`.

**I revise toward Gemini.** The guarantee should come from the OS, not from whether an agent chooses to ask. That makes my "commands ask when the agent asks + allow-always" weaker than both other seats. Gemini's loopback proxy is also the piece my round 1 called "a bigger piece, later": with Seatbelt denying all outbound traffic except loopback (MCP + proxy), network becomes enforced while local commands need no clicks.

**Merging Codex's point.** Codex wants network exceptions tied to a named destination. Because the proxy is ours, a blocked host can post an "Allow <host> for this Task" card and the proxy allows it without relaunching the agent: no per-command clicks, but every new destination is a decision. Default allowlist: the profile's model provider endpoints (and the package registry during the setup phase only).

**Where I differ from Codex.** A separate confined command runner plus per-command server approval is the strongest guarantee, but it costs a runner per adapter and 5–20 clicks per Task while holding a Task slot (Codex's own finding at `tasks.ts:466`). With writes and egress enforced by the OS, the residual risk of unprompted local commands is CPU/scratch use and reads of non-denied files that can only leave through the model provider. I'd accept that, add read denies for `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh` and similar, and say it plainly in architecture.md.

**Order.** (1) Pin adapters, per-role mode set and verified, isolated settings (small). (2) A spike before committing: run both real adapters behind the loopback proxy with Seatbelt egress denied (manual Real Test, not CI) to confirm `HTTPS_PROXY` works for model traffic and login refresh. (3) Proxy + egress deny + read denies + "Allow host for this Task" card.

**For the person.** Revise decision #2 to "local commands inside the boundary run without asking; network only to allowed hosts", and choose the blocked-host behaviour (card vs hard fail).
