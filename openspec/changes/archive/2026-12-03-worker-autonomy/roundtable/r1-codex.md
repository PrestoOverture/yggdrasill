# Round 1 — Codex (reply recorded by Claude; file:line refer to the 399d573 tree)

**(a)** Routine worker commands run click-free. Land, push, force-push and package publishing stay behind explicit human actions. Yggdrasill enforces them at the operation boundary, bound to the exact commit, destination and ref or package version. Privileged execution, credential-store access and writes outside the Task worktree stay blocked. Unusually large tracked deletions are surfaced in the Land review. Yggdrasill already commits worker changes itself (`apps/server/src/m8/tasks.ts:255`), and ACP permission requests arrive separately from tool updates (`apps/server/src/agents/acp/adapter.ts:201`).

**(b) Modes (web-checked candidates).** Under verified outer confinement, test these:
- Claude `bypassPermissions`;
- Codex `agent-full-access`, which avoids its Seatbelt nesting inside ours;
- Antigravity ACP `--dangerously-skip-permissions` with its inner sandbox off (Antigravity ACP Auto needs its own terminal sandbox, which fits open worker networking badly);
- Gemini CLI `yolo` with its inner sandbox off.

Replace the worker's unrestricted profile-mode override with qualified launch configurations (`apps/server/src/sessions/manager.ts:339`). Sources: Anthropic Agent SDK permissions; codex-acp #671; Google Antigravity ACP and sandbox docs; Gemini CLI configuration reference.

**(c–e) Design judgment.**
- Default-deny worker writes, except the worktree, scratch and narrowly scoped adapter state. Keep the Git, Board and server protections.
- Isolate adapter settings and filter ambient credentials. Deny personal credential files, the keychain and agent sockets where that can be enforced. Some login refreshes and private dependency installs will need dedicated credentials.
- The coordinator stays read-only with scoped MCP.
- Keep the integration test phase's outbound restriction, because it runs an unreviewed candidate under a separate policy. Today only integration has the write allow-list (`confinement.ts:48`).
- Cursor's click-free cloud agents likewise rely on a dedicated machine (Cursor Run Modes docs).

**Risks.** Open networking lets workers send any data they can read and make remote changes wherever they have authority. Matching shell commands cannot guarantee approval for those effects. Keep push and publishing credentials in the human-authorized operation path, and qualify model authentication separately.

**(f–g)** Use offline fake-ACP tests for mode mismatch and drift, notification-only writes, and approval replay. Separately, qualify each pinned adapter and auth configuration on macOS: fresh and resumed sessions, login refresh, click-free builds, HTTPS to independent endpoints, and blocked writes or credential reads. A failure makes that configuration ineligible. No further policy decision is needed now. Ask the person when a concrete critical operation is ready for approval.
