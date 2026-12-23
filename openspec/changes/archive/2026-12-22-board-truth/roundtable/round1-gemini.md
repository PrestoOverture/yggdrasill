# Round 1: Gemini (gemini-4-neon)

## Q1. Board edits on `refs/yggdrasill/board/<branch>` (M)
- **Where edits go:** commit them atomically to a branch-scoped ref, never to `refs/heads/<branch>`.
- **How they reach the branch:** fold the ref's `board.json` blob into each integration candidate, so Merge lands it with no extra commits.
- **Board-only edits:** show a quiet HUD badge, "Board edits pending merge", with a one-click "Commit to <branch>".
- **Checks:** pin them to the ref's SHA (integration.ts:134). Workers still can't write it.
- **Divergence:** if a pull or a hand-made commit moves HEAD's `board.json` past the ref's base, fast-forward the ref or flag a conflict.
- **Reason:** direct commits (commit.ts:103) move `main` 7–8 times, which trips land.ts:174 and forces rebuilds and second clicks. They clutter `git log` and need fragile index patching (commit.ts:53–66, 130–161).
- **Doc changes:**
  - architecture: not additive. Remove `followBoardInIndex` and `repairBoardCheckout`.
  - board-format and protocol: additive. They gain `hud.boardSync`, a `commit_board` intent and `boardRefSha` on the candidate.
- **Risk:** an editor shows the last committed `board.json` until the next Merge.

## Q2. Promises (M)
- **Merged N:** N active features received real merged work. Deferred features are excluded. A landed Task counts only if its diff touches the feature's paths *and* the Task declared the feature or the feature has passing tests. This filters out stubs in shared files.
- **Verified N:** N active features pass with independent hidden acceptance proof. Use the same unit (features) everywhere. When acceptance is off, explain why the count is 0.
- **Problems N:** current failures or broken checks: failing features, forced-Merge concerns, failed or parked Tasks, errored Board runs. Stale stays separate.
- **untested:** no applicable HEAD result yet. Always show the reason. A feature with 0 samples turns red if a test under its paths failed.
- **Passed · unverified:** project tests pass, but there is no hidden acceptance proof. Drop "unfalsified" from the UI and add a one-line explanation.
- **Nothing needs you:** zero approvals, questions, Ready Tasks, failed or blocked Tasks, failing tests and run errors. It always ends with a factual line naming unstarted or untested features and planned Tasks.
- **Colour:** only HEAD evidence. Red means failed, amber stale or concern, hollow or solid green passed, grey untested or deferred. Keep it separate from the work marks.
- **Code today:**
  - scene-cache.ts:138–140 counts stubs and deferred overlaps as Merged.
  - board-snapshot.ts:15 omits failed Tasks.
  - view.ts:199 leaves features with 0 samples grey on failure.
  - Verified counts samples in one place and features in another.
  - "Nothing needs you" shows over failed runs.
- **Protocol (additive):** `feature.stage` (deferred), `m8.failedTasks`, new attention codes and `rail.empty.summaryLine`.

## Q3. Coordinator plus server guardrails (M)
1. The coordinator sets `testCommand` with `$YGG_JUNIT_PATH` at alignment, or at the first post-merge wake that introduces a runner. Today only draft-prompt.ts:15 mentions JUnit. When `set_test_command` omits JUnit, the server warns. It includes manifest-detected recipes (Bun, Vitest, Jest, node --test, pytest, Go) in the wakes as suggestions.
2. A coalesced post-merge coordinator wake (tasks.ts:1132–1155) carries the changed paths, the parsed test names and the coverage gap. The coordinator binds samples and mappings and dispatches the next phase. Skip the wake when nothing is new.
3. Three explicit check-health states in the HUD and L0, each with a one-click coordinator prompt:
   - "Checks not set up";
   - "Tests exited N, no JUnit report: colours can't update";
   - runner or timeout error, listed as a Problem.
- **Protocol (additive):** `hud.checkHealth` and a `warning` on the `set_test_command` result.
