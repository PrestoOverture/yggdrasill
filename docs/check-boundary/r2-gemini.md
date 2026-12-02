# Round 2 — Gemini (gemini-4-neon)

**Seats.** Claude: agree on synthesis, revise step order. Codex: agree on setup hardening and diff flags, object to VM-first.

**(a) Nested-sandbox tests: object to Codex's macOS guest for now; agree with Claude's R2 adoption of the two-tier flow.** Own knowledge: Apple Virtualization macOS guests need multi-GB images, toolchain parity and boot overhead (and Apple's 2-VM limit), too heavy for a local single-user tool and unverified for this suite. Blocking those 22 tests until a VM runner exists stalls Yggdrasill's own dogfooding. Confined `partial` + explicit post-review "Run full check on host" matches the trust of running `bun test` locally; keep `boundary: "vm"` as a future option.

**(b) Dependency setup: revise my R1; agree with Claude's synthesis.** The separate confined setup phase defaults to `--frozen-lockfile --ignore-scripts` (scripts opt-in via local SQLite settings); APFS cloning (`cp -cR`) when the candidate lockfile matches the main checkout's installed lockfile is an instant, script-free fast path. Checked in `confinement.ts:47-50`: `integration-check` uses a write allow-list (scratch + worktree), so package-manager caches must be redirected into scratch.

**(c) Landing `partial` without a host run: agree, with guardrails.** Checked in `architecture.md:312`: Land already allows `unavailable` checks with extra confirmation; hard-blocking `partial` would be stricter than `unavailable`. Allow it only behind a deliberate confirmation naming the skip count and flagging test/manifest diffs, never one-click Land.

**(d) Order: revise step (1).** Checked in `brief.md:14` and `integration.ts:89-94`: today `testCommand` embeds `bun install`; denying outbound network in step (1), before step (2) decouples setup, breaks installs. Move network deny into step (2).

**Final position.** (1) JUnit `partial`, `YGG_CONFINED=1`, non-repair setup/runner errors, test/manifest diff flags, confirmed `partial` Land; (2) confined setup phase (`--frozen-lockfile --ignore-scripts`, scratch caches, APFS fast path) plus test-phase outbound network deny; (3) explicit host-check button (`boundary: "host"`, SQLite-only exemptions, `"vm"` later).
