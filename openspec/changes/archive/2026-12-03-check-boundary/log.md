## 2026-12-02 — Roundtable: where Land's integration checks run

The user asked whether checks should leave the sandbox and wanted Codex and Gemini in the discussion. Mode: roundtable (security boundary, hard to reverse). Brief and both rounds in `docs/check-boundary/`. Claude's own brief was wrong on one point: the integration check uses a write allow-list, stricter than the worker deny-list (Codex and Gemini both caught it in code).

Round 1: all three keep automatic checks confined. Codex proposed a disposable macOS guest for tests that need their own sandbox; Gemini a confined `partial` result plus a human-clicked host run after diff review; Claude a visible skip only. Round 2: Claude and Codex moved to Gemini's two tiers; Codex deferred the guest until the suite is verified there; Gemini adopted Codex's `--ignore-scripts` default with APFS cloning as a fast path. **Consensus**, recorded in `architecture.md` → "Integration check boundary". Order: (1) JUnit-based `partial`, `YGG_CONFINED=1` skips, setup/runner failures without a repair turn, test/manifest diff flags, confirmed Land on `partial`; (2) confined setup phase + test-phase network deny (Gemini: network deny must wait for the setup split, since today's check command installs); (3) host-check button. Codex found that integration currently treats exit 0 as passed without reading JUnit.

## 2026-12-02 — Roundtable: worker commands, network and approvals

Started from Real Test finding 5 and Codex's read-only research (`docs/approvals/research-codex.md`). Round 1: Claude — set modes per role + allow-always, network a known gap; Codex — per-command server approval with a confined runner, offline by default; Gemini — OS-enforced egress through a loopback allow-list proxy, no clicks for local commands. Round 2: Claude and Codex moved to Gemini's OS boundary; Gemini found that workers still have `(allow default)` writes outside protected paths, so click-free commands need default-deny writes first. **Consensus**: pin adapters and set/verify modes per role now; then a manual real-adapter spike; then default-deny writes, read denies, egress proxy. **Three questions for the person** (in `architecture.md` → "Agent modes, commands and network"): click-free local commands (revises decision #2), blocked-host behaviour (Codex: visible failure first; Gemini/Claude: fast 403 + card), adapters that fail the spike.

## 2026-12-02 — Step 1 of the check-boundary decision (12.1–12.3)

| Task | Worker | Result |
|---|---|---|
| 12.1 Protocol: `partial`, counts, `failureKind`, `diffFlags`, `confirmPartialChecks` / `partial_checks_confirmation_required` (`313174f`) | Codex (T3 worktree) | Claude re-ran all checks (333 tests); additive, old records parse. Merged |
| 12.2 Server: fresh JUnit counts, `partial`, runner vs tests failures (runner pauses without the repair turn), Land confirmation bound to the SHA, diff flags, `YGG_CONFINED=1` + sandbox tests skip (`21993d3`) | Codex (T3 worktree) | Claude re-ran all checks (337). Codex's six mutations each failed a test. Note: a timeout without a report counts as `runner` (no repair turn) even when a worker's code hangs. Merged (architecture conflict with the approvals section resolved by Claude) |
| 12.3 Web: partial pill + counts, diff-flag chips, failure-kind pills, partial Land confirmation incl. 409 path, `?demo=m8` cases (`ef9c6fe`) | Gemini (T3 worktree) | Claude re-ran all checks (341); only `apps/web`. Merged. Main: 345 tests, typecheck, build green |

Environment note: this shell now carries `CLAUDE_CODE_MESSAGING_TOKEN`; the server treats `*_TOKEN` variables as secrets and holds back stream chunks that could start one, so four fake-ACP streaming tests fail when it is set. Checks were run with it unset (`env -u`). Tests should not depend on ambient credentials (follow-up).

**Real Test (step 1)** on the clone updated to current main, full check command (`bun install … && bun test` with JUnit): Task #5 → `task_ready` with **Partial checks · 320 passed · 0 failed · 25 skipped**; Land opened "Confirm Land with partial checks — 25 tests were skipped for candidate c463700"; after confirming, `main` fast-forwarded to `c463700`, checkout clean. Restarting the server with a different environment correctly required re-confirming the coordinator provider.

## 2026-12-02 — 12.4–12.6 (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 12.4 Server: confined setup phase + offline test phase | Codex | **Stopped: Codex usage limit until 23:13.** Finding before stopping: Seatbelt's `localhost` network rule also allows this Mac's own LAN addresses and rejects explicit IPs such as `127.0.0.1`, so the test phase can block off-host traffic but not other addresses of the same host; document that exception. Restart scheduled for 23:20 |
| 12.5 Server: pinned adapters, per-role modes | Codex | **Stopped: same usage limit.** Finding: Claude and Codex adapters identify MCP calls differently in permission requests, so auto-allowing Yggdrasill's own MCP tools needs per-adapter matching against the session's tool scope. Restart scheduled for 23:20 |
| 12.6 Web: `#n` to a closed Task; Task panel base | Gemini (T3 worktree, `7c9b608`) | (b) The panel header shows "Candidate base @sha" (candidate `targetSha`) or "Dispatch base @sha". Claude re-ran all checks (347). Merged. (a) correctly not done: the server routes any `#n` anywhere in the text and the send request has no way to ask for coordinator delivery, so "Send to coordinator instead" needs an additive protocol field and server change first (Codex), then the web part. Also `ANTIGRAVITY_CSRF_TOKEN` in Gemini's shell triggers the same `*_TOKEN` redaction test failure |

## 2026-12-02/03 — 12.4, 12.5, 12.7, 12.8 resumed and merged (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 12.7 Protocol + server: `route: "coordinator"` on conversation messages skips `#n` routing (`39e78a0`) | Codex (T3 worktree) | Claude re-ran all checks; one flaky failure under load, three re-runs green. Merged (`4534ed8`) |
| 12.4 Server: confined setup phase (lockfile → `bun install --frozen-lockfile --ignore-scripts` / `npm ci --ignore-scripts` / pnpm, caches in scratch) + offline test phase (`localhost` and unix sockets only); setup repair only when dependency files changed (`7b3e6cd`) | Codex (T3 worktree) | Claude re-ran all checks. Merged (`6ed5890`) |
| 12.5 Server: adapters pinned (claude-agent-acp 0.114.0, codex-acp 2.13.0), modes set and verified per role on start and resume, Yggdrasill's own MCP tools auto-allowed by per-adapter matching (`9b04fc5`) | Codex (T3 worktree) | Claude re-ran all checks. Merged (`4fb839f`) |
| 12.8 Web: `#n` to a closed Task (failed / landing / landed / cancelled / discarded) shows "Send to coordinator instead" / "Keep editing", also after a 409 (`2e43b65`) | Gemini (T3 worktree) | Claude re-ran all checks (355); only `apps/web`. Merged. Main: 364 tests, typecheck, build green |

**Real Test (12.4 / 12.5 / 12.8)** on the clone updated to main, check command without install (`bun test` with JUnit only), server restarted with the pinned adapters (fingerprint changed → coordinator re-confirmed in Settings, as designed):
- Task #6 (Claude worker): the worker's shell command raised an **approval card** in the conversation (Yes / Yes, and always allow access to docs/ / No); clicking Yes resolved it and the worker finished. This is the approval path Real Test M8 could not reach. Cause of the earlier miss confirmed: sessions started before 12.5 ran in Claude's `auto` mode; new coordinator and worker sessions report `default` (Manual).
- The coordinator, now in `default`, created the Task and read the Board without any card: own MCP tools auto-allowed.
- Setup phase: the check passed with no install in the command (dependencies came from the confined setup phase). Result **Partial · 324 passed · 0 failed · 34 skipped**; the 9 extra skips are 12.4's new nested-sandbox tests skipped under `YGG_CONFINED=1`. Land with partial confirmation fast-forwarded main to `92680cb`.
- Unanswered approval: after about 5 minutes the Task showed `task_stalled`; answering afterwards still worked.
- 12.8: "#2 …" (Task #2 failed) showed the offer above the composer without sending; "Send to coordinator instead" delivered the unchanged text and the coordinator replied.

Follow-ups: setup-phase evidence (which install ran, duration) is not stored with the check result; the Task detail does not show the session's effective mode; every check still starts with a cold setup cache.

## 2026-12-03 — Step 3 (host check) and Real Test follow-ups (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 13.1 Protocol + server: `POST …/tasks/:taskId/host-check {candidateSha}` (human-only, REST, no MCP tool), fresh `git init --template=` checkout of the candidate in a 0700 temp dir, target's pinned command, filtered env without `YGG_CONFINED`, same setup phase; `WorkItem.hostCheck` (`boundary: "host"`), new `task_ready` card with `candidate.hostCheck`; host `passed` for the current SHA waives the partial confirmation; cleared by Rebase & retest; no repair turn on failure (`5ab488b`) | Codex (T3 worktree) | Claude re-ran all checks (367) and reviewed the checkout and launcher code. Minor: an error during the run is reported as "Could not prepare the host check checkout". Merged |
| 13.3 Server: Land refusals as `task_failed` + `failure: {kind: "land_refused", candidateSha}` in conversation and Task thread; Board tool `commitSummary` (≤120 chars, no control characters) or a derived subject; `WorkItemCheck.setup` evidence; `WorkItem.effectiveMode`; tests control their own environment (`2a9ff2c`) | Codex (T3 worktree) | Claude re-ran all checks with both token variables set (366). Merge conflicts with 13.1 (integration setup step, Land, architecture) resolved by Claude. Main: 369 tests with tokens set, typecheck, build green |
| 13.4 Web: "Run full check on host" with an outside-the-sandbox confirmation and Review diff, Host evidence next to Confined, running lockouts, Land-refused card, setup row, effective mode in the Task header, `?demo=m8` cases (`11138fc`) | Gemini (T3 worktree; first run failed at start with a provider 404, retried on the same seat) | Claude re-ran all checks with both token variables set (375); only `apps/web`. Merged. Main: 375 tests, typecheck, build green |

**Real Test (step 3 and 13.3)** on the clone updated to main, server restarted, everything clicked in the UI:
- Task #7 (Claude worker, mode shown as **Manual** in the Task header) → confined check **Partial · 338 passed · 0 failed · 37 skipped**, setup row `bun install --frozen-lockfile --ignore-scripts` passed (9.4 s).
- **Run full check on host** → confirmation "runs candidate 7aa937b's code directly on this Mac outside the sandbox" with Review diff → Run on host → "Host check running…" → **Host · passed · 375 passed · 0 failed · 0 skipped** (setup 5.1 s). The nested-sandbox tests ran on the host.
- Land with a dirty checkout → **Land refused** card in the conversation with the reason and candidate SHA; the Task stayed ready.
- After cleaning the checkout, Land went through **without** the partial confirmation (waived by the passed host check) and fast-forwarded main to `7aa937b`.
- Cosmetic: a settled ready card still shows the Land button tinted; a landed Task's confined check text still says "Review the omissions before landing".

