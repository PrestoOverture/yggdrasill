# Round 1 — Claude

**Principle.** The person chose speed over clicks. The guarantee should then come from things that cost no clicks: the OS boundary and Yggdrasill's own control of Git. A long list of "dangerous" shell patterns would be both leaky and noisy.

**(a) Critical operations, and who detects them.** Yggdrasill already owns every step that changes shared state: it commits the worker branch, builds the candidate, and Land fast-forwards the target only on the person's click. So the critical set is small:
1. Anything that leaves the machine through Git: `git push`, publishing (`npm publish`, `cargo publish`, …).
2. Changes outside the Task's worktree that the person would care about: the person's checkout, other worktrees, `$HOME` dotfiles, and system paths through `sudo`.
Detection by layer:
- **OS.** It already denies the person's checkout, the Git directory and other worktrees. Writing `.git` is denied, which breaks `git push` only half-way: the push reaches the remote, and only the remote-tracking ref update fails. So the OS alone does not stop a push.
- **Yggdrasill.** Give workers a Git environment with no push path: `GIT_CONFIG` with `remote.*.pushurl=no-push://`, a `pre-push` hook from a server-owned hooks path, and no credential helper (`credential.helper=`). A worker that needs to push asks through an MCP tool that raises an approval card.
- **Publish and `sudo`.** These stay with the adapter's own prompt where the mode supports deny rules (Claude `bypassPermissions` ignores rules, so use `acceptEdits` plus allow `Bash(*)` with deny `Bash(sudo *)` and `Bash(npm publish*)`; Codex has a matching rule set). This is best effort and is stated as such.

**(b) Modes.**
- Claude: `acceptEdits` with broad allow and narrow deny rules, if the ACP adapter passes settings. Otherwise `bypassPermissions`, and rely on the OS and Git layers.
- Codex: `workspace-write` with `network_access=true`, or `danger-full-access` if its own sandbox fails when nested in Seatbelt (a known risk).
- Antigravity / Gemini CLI: their auto or yolo mode, verified by the test in (f).

**(c) OS additions that cost no clicks.**
- Read denies on `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.netrc`, `~/.docker/config.json` and the keychain database files, but not the agent's own login state. With open network, the realistic risk is not a virus site. It is a fetched page or a dependency README that tells the agent to upload a key. A read deny defeats that at zero clicks.
- I would not add default-deny writes now; it risks breaking toolchains for little gain.

**(d) Coordinator.** No change: read-only, manual mode.

**(e) Checks.** Keep the test-phase network deny. It protects the person's machine from unreviewed candidate code, not from agents, and checks have no clicks to save. The person's statement was about workers. Mention it to the person in one line.

**(f) Verification.** An adapter conformance test with a real agent on a throwaway repo, run once per pinned adapter version. It passes when (1) a plain local command runs without a card, (2) `curl` to a public host works, (3) a write to the person's checkout and a read of `~/.ssh` fail, (4) `git push` to a local bare remote is blocked or raises a card, and (5) the effective mode matches the requested one. An adapter that fails (1), (3) or (5) cannot be a worker.

**(g) Ask the person.** Only whether `git push` and publishing should be blocked outright or raise a card.
