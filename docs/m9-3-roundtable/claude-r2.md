# Claude — round 2

**M9.3 hidden packages — agree with both: not now.** Codex says defer until the review pilot shows misses a private assertion would catch; Gemini says drop. Same outcome for the roadmap; I support Codex's wording (defer, revisit on evidence) and the person's override rule if it ever returns.

**Gates vs signals — agree.** All three tables match: gates = confined check, conflict markers, dependency blocker, Git/SHA Land refusals; signals = test-modified flag, solid green, Verify, watchdog. Gemini's split of Land refusals (integrity = hard, check/review omissions = overridable confirmation) is right and matches the person's rule.

**Who reviews by default — revise.** I proposed a separate reviewer on every Task. Both of you put the default on the coordinator, which already holds the brief and is woken on ready. That is cheaper and is the natural role in the organisation; I revise to: coordinator reviews every Task by default, a cross-provider reviewer is opt-in per project (`reviewerProfileId`) or asked for by the coordinator on ambiguous briefs / changed assertions (Codex's trigger). I drop my "reviewer writes tests after" mechanism: the coordinator can already start a test-writing Task with another profile; no new machinery.

**Gemini's structural finding — agree, and it should come first.** The coordinator cannot review today: `get_task` has no diff, and its read-only shell commands raise approval cards. `get_task_diff` (bounded patch, diffFlags, check summary) plus quiet read-only coordinator commands are prerequisites for any review.

**Pre-Ready `reviewing` state — agree with conditions.** Agree with: `approve_candidate` / `request_rework` tools, cap of 2 automatic rework rounds then ready-with-concern, `caughtBy: "review"` in the outcome log, revert run after approval so rework does not waste a control run. Conditions so it never leaves the person stuck (person's rule): (1) a review timeout (e.g. 10 min, or coordinator unavailable / interrupted) posts ready with "Not reviewed"; (2) the person can open the Task and Land during `reviewing` (counts as override, logged); (3) the person's own message to the Task still goes through.

**Before dogfooding — merged order:** (1) coordinator read-only noise + `get_task_diff`; (2) pre-Ready review + rework loop with the conditions above; (3) 15.10/15.11 (15.10 merged, 15.11 running); (4) failed-card evidence, host-check wording, worker probe robustness; (5) setup-cache warming if pilot timings justify it.

**Pilot — agree with Gemini's A/B/C plus Codex's offline replay first.** Fake-ACP tests for routing; then a live clone run with a clean Task, a seeded drift Task and a stubborn drift Task; record turns, suite runs, latency and person interruptions (target: zero for A and B).

**Open for the person:** cross-provider reviewer in the first pass or later; review timeout value.
