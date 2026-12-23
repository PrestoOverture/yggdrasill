# Round 2 — Claude

New fact from the person (2026-12-03): publishing a package needs the person to log in first, so it is not urgent.

**Agreed by all three.** Routine worker commands are click-free. The coordinator is unchanged. The 12.4 test-phase network deny stays (checks run unreviewed code). Personal credential files are read-denied at zero clicks. Eligibility is decided by offline fake-ACP tests plus one manual probe per pinned adapter; a failure makes that configuration ineligible.

**Writes: revise toward Gemini, object to default-deny now (Codex).** I adopt Gemini's write-denies on persistence points: `~/.zshrc`, `~/.bashrc`, `~/.profile`, `~/.gitconfig`, `~/Library/LaunchAgents`. Full default-deny writes is the stronger guarantee, but every toolchain and adapter writes to its own state directories. Without a probe that lists them, it would break workers. Proposed: deny-list plus persistence denies now; default-deny after the probe has collected each adapter's real write set.

**Credentials: agree with Gemini on the Keychain.** Keep it readable, because OAuth refresh needs it. Read-deny Gemini's list (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.kube`, `~/.netrc`, `~/.npmrc`, `~/.pypirc`) plus `~/.docker/config.json`. This also makes publishing unavailable to agents, matching the person's note. Residual risk: HTTPS Git credentials stored in the Keychain by `git-credential-osxkeychain` stay usable.

**Push: combine Codex's operation boundary with a Git-level gate. Object to relying on adapter rules alone (Gemini).** Workers never need to push; Yggdrasill commits for them and Land is the person's action. Rule syntax drifts and differs per adapter, so the gate that does not drift is the Git environment Yggdrasill gives a worker:
- `GIT_CONFIG_*` setting `remote.pushDefault` and `url.<any>.pushInsteadOf` to a dead URL;
- `credential.helper=` empty;
- `core.hooksPath` pointing at a server-owned `pre-push` that exits 1;
- `GIT_TERMINAL_PROMPT=0`.

A worker that deliberately overrides its own Git config can still push over HTTPS with the Keychain. State that residual plainly. Adapter ask rules are an optional extra layer.

**Claude mode: object to `auto` (Gemini).** The person asked for bypass-like behaviour. `auto` adds a classifier that can still prompt or refuse, which means clicks, and its decisions are not deterministic. Use `bypassPermissions` (Codex), with the OS and Git layers as the guarantee.

**Codex mode.** Either Gemini's `danger-full-access` with `on-request` and `execpolicy`, or Codex's `agent-full-access`. Let the probe decide: whichever codex-acp 2.13.0 actually exposes without nesting Seatbelt.

**Antigravity / Gemini CLI.** Agree with Gemini: `always-proceed` / `yolo` with the inner sandbox off, then the probe. Gemini CLI on the person's individual account is not probed live (standing rule), so it stays ineligible until probed.

**What to ask the person.** Nothing now (Codex). Gemini's two questions follow from decisions already made. Read-deny is the zero-click default, with a local override only if a real project needs SSH Git. An adapter that cannot gate push passes if the Git gate and credential denies hold, since push is never a worker's job.
