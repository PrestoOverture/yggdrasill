# Gemini — round 1

## 1. Direction

Yes — M9.3 is drifting. Yggdrasill's product rule (brief.md:13, prd.md:35-37) is *trust the agent, code checks facts, minimal UI, interrupt only when agents cannot resolve*. Deterministic code should enforce **safety, Git integrity, and execution facts**, and emit **signals** for observability. Semantic alignment, spec drift, and rework belong to **agent organisation**.

Today the organisation is structurally blind: `get_task` (apps/server/src/mcp/task-tools.ts:54-57, m8/index.ts:301) returns metadata without the diff; `startIntegration` (m8/tasks.ts:456-465) posts `task_ready` to the person *simultaneously* with waking the coordinator; and read-only coordinator shell commands (`git diff`/`show`) trigger approval cards (sessions/manager.ts:339-357, progress.md:568).

| Mechanism | Code | Verdict | Reason |
|---|---|---|---|
| Confined integration check | integration.ts:126-346, tasks.ts:422-437 | **Keep as gate** | Unreviewed code must stay sandboxed; suite pass/fail is an objective fact (`partial`/`unavailable` remain overridable). |
| Conflict-marker check | integration.ts:43-87 | **Keep as gate** | Zero extra runs; catches broken merges before wasting a test run. |
| `existingTestsModified` | diff-flags.ts:43-83 | **Keep as signal** | Editing tests is often valid; feeds review scrutiny without blocking. |
| Revert falsification / solid green | falsification.ts:84-108 | **Keep as signal** | Earns Board provenance (`passed_verified`), never blocks Land; move *after* review approval so rework never wastes a control run. |
| Board Verify | board/verify.ts | **Keep as signal** | On-demand provenance for hand commits; zero background cost. |
| Dependency blocker | tasks.ts:87-120 | **Keep as gate** | Required for valid base SHAs; dead prerequisites wake the coordinator immediately. |
| Watchdog | tasks.ts:902-920 | **Keep as signal** | Token-free liveness indicator. |
| Land refusals | tasks.ts:620-675, land.ts:18-109 | **Split** | **Gate** Git/SHA/dirty-checkout integrity (prevents data loss); **overridable confirmation** for check/review omissions. |

## 2. M9.3 Hidden Acceptance Packages

**Drop (defer indefinitely).** Hidden packages come from an adversarial anti-cheating model that clashes with trusting and organizing agents:

- **High cost:** Requires a new isolation probe plus process-split or Docker runner (architecture.md:506; confinement.ts:95 uses `file-read-data`, and in-process test runners share rights with imported candidate code), leak guards, private MCP authoring/revisions, and **+2–3 extra suite runs + 1–2 authoring turns per Task**.
- **Low leverage once overridable:** Even c2c's Experiment D missed real bugs, and brittle hidden tests become friction rather than safety when force-Land is allowed.

Replace M9.3's goal with **organisational review** (Section 3): **0 extra suite runs** and **1 bounded review turn**.

## 3. Organisational Correction

1. **Diff visibility via MCP (`get_task_diff`):** Expose the bounded unified patch (m8/task-git.ts:48-53), `diffFlags`, and check summary to the coordinator without shell commands.
2. **Pre-Ready review & bounded rework loop:** When confined checks pass, enter `reviewing` and wake the coordinator with the brief, `diffFlags`, check counts, and `get_task_diff`. Add two coordinator MCP tools:
   - `approve_candidate({ workItemId, summary })` → runs `autoFalsify` (if enabled) and posts `task_ready`.
   - `request_rework({ workItemId, feedback })` → routes targeted fixes to the worker via `tasks.queue` (capped at **2 auto-rework rounds**, logging `caughtBy: "review"` in `m9_task_outcomes`). On hitting the cap, surface `task_ready` with the concern attached so the person can steer or force-Land.
3. **Opt-in cross-provider reviewer (`reviewerProfileId` in project settings):** When set (e.g. Codex reviewing Claude), run 1 short read-only review turn on the candidate diff and pass its structured findings (`pass | rework`, bullets) into the coordinator's decision. Keep M2 roundtables on demand for design calls, never per Task.

**What the person sees:** Silence during auto-rework; on `task_ready`, a 1-line verdict ("Reviewed against brief · 1 rework resolved" or "Concern: weakened auth test"). No new approval queue; Land/override stays available.

**Cost per Task:** Default (coordinator review): 0 extra suite runs, +1 coordinator turn (per rework: +1 worker turn, +1 candidate check, +1 coordinator re-check; saves 1 wasted revert run per rework). Opt-in cross-provider reviewer: 0 extra suite runs, +1 read-only reviewer turn.

## 4. Before Dogfooding on Other Projects

1. Fix coordinator read-only approval-card noise (sessions/manager.ts:339-357): auto-allow confined coordinator read/search operations and provide `get_task_diff`.
2. Pre-Ready coordinator review & bounded rework loop (Section 3, including moving `autoFalsify` after `approve_candidate`).
3. Web Verify & M9.2 polish (tasks 15.10/15.11).
4. Warm integration setup cache (integration.ts:158-174, roadmap.md:152).
5. Minor leftovers (roadmap.md:151,153): per-card check snapshot on `task_failed` and host-check error wording.

Defer Board-card direct approvals, other agent logins, Antigravity/Gemini probes, and M9.3 until after dogfooding starts.

## 5. Pilot (Clone of This Repo, Unattended)

1. Offline tests (`fake-acp-agent.ts`): cover `reviewing` → `approve_candidate` → `falsify` → `ready`, `request_rework` loop, 2-round cap escalation, force-Land override, and `caughtBy: "review"` logging.
2. Live clone pilot (fresh data dir, autonomous worker): Task A (clean) — 0 coordinator approval cards; 1 review turn; 1 candidate + 1 revert run; Land promotes `passed_verified`. Task B (seeded drift) — review catches drift, 1 rework without interrupting the person or running revert early, then lands cleanly. Task C (stubborn drift) — stops at 2 rounds, posts `task_ready` with concern, force-Land succeeds.

## Recommendation

1. Drop M9.3 hidden packages; keep deterministic gates strictly for confinement, Git/SHA integrity, conflict markers, dependencies, and test execution.
2. Eliminate coordinator read-only approval noise and add `get_task_diff`.
3. Ship pre-Ready coordinator review + 2-round rework loop (moving `autoFalsify` after approval), with optional cross-provider `reviewerProfileId`.
4. Finish 15.10/15.11, check setup-cache warming, then run the unattended clone pilot and start daily dogfooding.

## Open for the Person

1. Approve dropping M9.3 hidden packages in favour of the pre-Ready review/rework loop?
2. Default rework cap = 2 rounds before surfacing to `ready` with concerns, and keep `autoFalsify` default-on once moved after review approval?
3. Include opt-in cross-provider `reviewerProfileId` in this pass, or start with coordinator-only review first?
