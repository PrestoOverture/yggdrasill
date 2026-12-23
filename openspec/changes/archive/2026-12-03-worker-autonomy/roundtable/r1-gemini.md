# Round 1 — Gemini (reply recorded by Claude; file:line refer to the 399d573 tree)

**(a)** Yggdrasill sees `session/request_permission` only when an adapter chooses to ask (`sessions/manager.ts:292-317`), so use two layers:
- **OS and server hard gates, zero clicks:** writes to the repository, checkout, `.git`, `.yggdrasill` and server data (`confinement.ts:48-61`); `setuid` and `setgid`; and Land with its diff review (`diffFlags`, `integration.ts:78-81`).
- **Adapter-native ask rules or hooks**, rather than a fragile server-side shell parser: `git push` (especially `--force` or to the default branch), package publishing, `sudo` and remote deploys.

**(b)** macOS rejects nested `sandbox-exec` (exit 71; `progress.md:353`; codex-acp #671).
- **Claude:** move workers from `default` (`manager.ts:82`) to `auto`. Web-checked (claude.com): its classifier blocks force or default-branch pushes, `publish`, `curl|bash` and exfiltration. Add `permissions.ask` or a `PreToolUse` hook for `git push` and `sudo`. Where `auto` is unavailable, use `bypassPermissions` with a Yggdrasill `PreToolUse` hook, which still fires under bypass (web-checked).
- **Codex:** `workspace-write` nests Seatbelt and disables network. Use a custom profile with `danger-full-access` (no inner sandbox, network open), `on-request`, and `execpolicy` `prefix_rule` prompts (web-checked: Codex docs and GitHub). Fall back to `agent-full-access` only if codex-acp cannot decouple these settings.
- **Antigravity and Gemini CLI:** add role-mode entries. Antigravity's `auto` needs its own terminal sandbox (risk of nesting Seatbelt), so target `always-proceed` with `ask` and `deny` rules (precedence deny > ask > allow; web-checked antigravity.google/docs/cli). Gemini CLI uses `yolo` plus `.gemini/policies/*.toml`, which works only for non-individual accounts (`registry.ts:23`; geminicli.com).

**(c)** Keep the `(allow default)` deny-list. A full write deny breaks `npx` and adapter state (`progress.md:327`). Add these zero-click denies:
- Read-deny `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.kube`, `~/.netrc`, `~/.npmrc` and `~/.pypirc`. This blocks silent pushes, publishing and cloud credential theft. It breaks SSH Git and private registries unless the person exempts them locally.
- Write-deny `~/.zshrc`, `~/.bashrc`, `~/.gitconfig` and `~/Library/LaunchAgents`.
- Keep the macOS Keychain allowed. Blocking `securityd` breaks OAuth refresh (web-checked: GitHub, Claude and Codex docs).

**(d)** The coordinator is unchanged: OS read-only, manual or read-only mode, scoped MCP auto-allow. Verify that Codex `read-only` does not hit the nested Seatbelt problem.

**(e)** Keep the 12.4 test-phase network deny. Checks run unreviewed code automatically, setup already has registry access, and the host check covers suites that need network.

**(f)** Worker eligibility is gated on two things:
1. Offline fake-ACP tests for mode lock, resume, drift kill and the MCP matcher.
2. A manual conformance probe per pinned adapter inside the outer Seatbelt. It checks mode lock and reload, a click-free local command, open HTTP, blocked `.git` and `~/.ssh`, and that critical operations ask or are denied.

**(g)** Ask the person two things:
1. If codex-acp or `agy` cannot prompt on `git push` or publish without nesting Seatbelt, is the credential read-deny plus Land review enough for that adapter to pass?
2. Should `~/.ssh` and `~/.npmrc` be read-denied by default, with a local per-project override?

**Risks.** Open network allows exfiltration of readable repository and home files. Adapter rule syntax drifts between versions, so pin releases and re-probe on every bump.

**What would change my mind.** A live probe showing that codex-acp or `agy acp` has no mode that is both unsandboxed and controllable, or that denying the Keychain falls back cleanly to scoped credential files.
