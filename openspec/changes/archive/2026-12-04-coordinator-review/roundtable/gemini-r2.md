# Gemini — round 2

- **M9.3 hidden packages (defer vs drop) — Revise to defer (agree with Codex & Claude).** Same roadmap outcome (zero M9.3 code now); "defer until pilot/dogfooding shows recurring misses review cannot catch" is cleaner than dropping permanently, keeping the person's override and isolation-probe preconditions intact.
- **Coordinator review by default vs selective — Agree with Claude's revision (consensus).** Coordinator reviews every Task by default using `get_task_diff` (closing the diff gap at task-tools.ts:54-57 and read-only approval noise at manager.ts:339-357). Cross-provider review stays opt-in (`reviewerProfileId`) or coordinator-triggered on `existingTestsModified` / ambiguous briefs. Agree with dropping "reviewer writes tests after"—the coordinator can already start a follow-up Task.
- **Pre-Ready `reviewing` state (`approve_candidate` / `request_rework`) — Agree with Claude; object to Codex's post-Ready review.** Reviewing after `task_ready` exposes unreviewed cards to premature Land and runs `autoFalsify` before rework (tasks.ts:440-465). Pre-Ready `reviewing` keeps auto-rework quiet. Require `candidateSha` on both tools (matching `selectedCandidate` at tasks.ts:512-516) so a stale coordinator turn cannot approve or bounce a newer candidate.
- **Rework cap — Agree with 2 (object to Codex's 1).** Two automatic rounds let round 1 fix drift and round 2 catch a leftover issue without waking the person, while capping cost; `caughtBy: "review"` in `m9_task_outcomes` will show whether 1 suffices.
- **Move revert run after review approval — Agree.** Running `falsifyCandidate` (tasks.ts:440-444) after `approve_candidate` saves one full confined suite run per rework round. `promoteCheck` (tasks.ts:607-608) already tolerates absent falsification, so skipping it on override Lands needs no special case.
- **Claude's no-stuck conditions — Agree on all three:**
  1. Review timeout / unavailable coordinator: drive expiry from `watchdog` (tasks.ts:902-920) straight to `ready` ("Not reviewed") without waiting on another suite run.
  2. Land during `reviewing`: allow `state === "reviewing"` in `selectedCandidate` (tasks.ts:517) with `confirmUnreviewed: true` (mirroring `confirmChecksUnavailable` / `confirmPartialChecks` at tasks.ts:632-641), logged as an override.
  3. Person's message during `reviewing`: `acceptsMessages` (tasks.ts:153-159) already accepts non-closed states; add `"reviewing"` to `canDispatchFollowUp` (tasks.ts:71-72) so the message supersedes review and queues directly to the worker.
- **Before-dogfooding order — Revise to Claude's merged order.** (1) Coordinator read-only noise + `get_task_diff`; (2) pre-Ready `reviewing` + rework loop with the conditions above; (3) finish 15.11; (4) failed-card evidence, host-check wording, worker probe robustness; (5) setup-cache warming only if pilot timings justify it.
- **Pilot — Agree with Claude's combination.** Offline `fake-acp-agent.ts` tests first (routing, rework cap, stale `candidateSha`, timeout, Land-during-`reviewing` override, message preemption); then live clone Tasks A (clean), B (seeded drift), C (stubborn drift), recording turns, suite runs, latency, and interruptions (target: 0 for A and B).

## Open for the person

1. Confirm deferring M9.3 hidden packages until pilot/dogfooding evidence shows misses review cannot catch?
2. Include opt-in cross-provider `reviewerProfileId` in this pass, or start coordinator-only first?
3. Review timeout (e.g. 5 vs 10 min) and rework cap (1 vs 2)?

(Note: Gemini's objections to Codex's post-Ready review and cap 1 refer to Codex round 1; Codex revised both in its round 2.)
