# Gemini — round 1 (gemini-4-neon, high)

## 1. Inventory

| c2c capability | Yggdrasill M8 status | Port? |
|---|---|---|
| Dependency queue (`depends_on`, concurrency) | **Present & stronger** (`dependsOn[]`, `maxConcurrentTasks`, slot release on wait) in `apps/server/src/m8/tasks.ts:78-107`, `:556-605`. Waits for `landed`, not branch tip (safer). Gap: terminal failure/cancel/discard on a prerequisite does not immediately wake the coordinator; it waits for the 5 min watchdog (`tasks.ts:782-785`). | Port only immediate wake on failed/cancelled/discarded dependency. |
| Stall detection | **Present & stronger**: token-free watchdog (`no_activity` 3m, `waiting_overdue` 5m, `ready_overdue` 30m) in `tasks.ts:768-789`. | Keep M8 watchdog; add cancel + stall reporting for long acceptance runs. |
| Low-level safety | **Present & stronger**: Seatbelt default-deny writes, credential/data read-denies, no-push Git, confined checks with test-phase network deny (`confinement.ts:61-100`, `integration.ts:171-262`). Gaps: `diff-flags.ts:42` conflates adding new tests with editing existing ones; no conflict-marker check. | Port `existingTestsModified` (c2c `evidence.ts:155`), conflict-marker check, and acceptance leak guards (`containsToken` + event scan, c2c `acceptance.ts:83`). |
| Automated testing (Phases 6–7b) | **Missing.** `integration.ts:238` only counts JUnit cases (`countJUnitCases`) and discards per-test results; Board has no `passed_verified`. | Port: hidden acceptance packages (7b), SQLite outcome log (`caught_by`, c2c `outcomes.ts:49-62`), and revert-falsification (Phase 6) as fallback. Defer per-hunk probe (C5). Skip c2c goal-loop, handoff parser, and `scope` (replaced by Board `featureIds` + `coverageGap`). |

## 2. What "falsified" means for a Board sample

Sample-level is the right Board unit (feature status stays worst-sample: `failed > stale > untested > passed_unfalsified > passed_verified`). Per-hunk probe (`proven`) is a change-level review prompt—weak evidence per c2c's probe round—not a sample status.

c2c Experiments A, C, and D show a critical split:
- Hidden acceptance (`new` test: assertion-failed 2× on base, passed on candidate) proves both spec correctness and change causality (Q3 folded into Q2).
- Revert-falsification of worker tests (production reverted, test diff kept → test fails) proves *test relevance*, not correctness (33.2% defect rate in Exp A).

Proposal: a sample turns `passed_verified` (solid green) when it has fresh falsification evidence from a hidden acceptance `new` test (`source: "acceptance"`), or—if the person opts in—from a revert check (`source: "revert"`), always tagging provenance.

Board UI: `passed_verified` glyphs (`solid-tick`, `solid-ring-tick`) already exist in `apps/web/src/state/board-tree.ts:93-135` and `BoardNodeContent.tsx:41-120`, preserving layout invariance. Add `passed_verified` vs `passed_unfalsified` split counts to `sampleCountsSchema` (`board-scene.ts:62-64`), and show a Falsification provenance row (`Hidden acceptance vN` or `Revert-falsified`, commit SHA) in L2.

## 3. Evidence source, storage, and run cost

1. Confined JUnit check (existing 1 run): switch `integration.ts:238` from `countJUnitCases` to `parseJUnit` — +0 runs.
2. Hidden acceptance package (when attached): 2 runs of `run.sh` at freeze (task's acceptance script, typically seconds) + 1 run during integration (+1 base run only if target moves). No revert check needed when acceptance covers the change.
3. Fallback revert-falsification (no package, `testsChanged` + prod changed): +1 confined run on `(targetSha + test diff)`.
4. On `finishLanding` (`tasks.ts:467`): promote the candidate's already-checked JUnit + falsification/acceptance records to the landed SHA (+0 runs) and broadcast `{type:"board"}`.

Stored in SQLite: M9 tables alongside `m8_tasks` for acceptance packages, gate reports, sample falsification records and outcome rows. Pass falsifications into `createBoardView` (`view.ts:106`) like `activity`. Never write transient evidence or hidden test names to `board.json`.

## 4. Mapping test identity

- Bound repo tests: exact `file` + full `name` + `boundTestMatcher` (`junit.ts:182-209`). A testcase that failed on the reverted snapshot and passed on the candidate records `(file, name, bodyHash, commitSha)` in SQLite.
- Unbound repo tests: in `WorkItemCheck.counts` and Task Checks; no Board samples.
- Hidden tests (`results.jsonl`): never in `board.json`. Coordinator binds optional `sampleRef: {featureId, sampleId}` per `new` test in server-owned SQLite. On Land, passing `new` tests grant `passed_verified` to their linked sample. Feature-only or unlinked hidden tests gate the Task and appear in the Task panel without turning all feature samples solid green.

## 5. Decay

- Later run fails → `failed`.
- Commits touch `feature.paths` or bound test file, or `bodyHash` changes → `stale` until re-run; a plain Board run afterwards gives `passed_unfalsified`, with an L2 note ("Falsified at @sha; changed since").
- Moved base before Land → rebuild clears candidate; `overlap` (`new` already passes on new base) loses falsification credit.
- Unrelated commits and `ygg board:` commits do not decay solid green.

## 6. Changes without a gated Task

They show `passed_unfalsified` after manual runs. Solid green on demand via `POST /api/projects/:id/board/falsify` (confined revert check against a chosen base, default `HEAD~1`, +1 run) or a coordinator acceptance run against a base commit. Pure refactors with no test changes stay dashed.

## 7. Hidden acceptance packages

- Author: the coordinator (c2c Exp D).
- Isolation without Docker: `<dataDir>/acceptance/<id>/v<N>/` (0700) and `(deny file-read* (subpath "<dataDir>/acceptance"))` in the `task-worker` Seatbelt policy (`confinement.ts:93-97`), plus `containsToken` prompt rejection and worker event-stream exposure scan. Execute in the existing confined integration-check runner. Keep an `AcceptanceRunner` interface so Docker is an optional later adapter.
- Authoring: coordinator MCP tools `create_acceptance_package` (inline files, no symlinks/`..`, digest), `get_acceptance_package`, `revise_acceptance_package` (vN+1 re-gates ready/failed Tasks without a worker turn), `cancel_acceptance_run`; `acceptancePackageId` on `create_task` (stripped from worker prompt).
- Task panel: split `testsChanged` into amber "Existing tests modified" vs neutral "Tests added"; Acceptance block in Checks/Land and `task_ready` cards (version/state, `new`/`keep` rows, `overlap`/`base_regressions` banner, red `package_exposed` alert); Falsification pill when revert-check ran; probe later inline in Diff.

## 8. Order (M9)

- M9.1 Foundation (0 extra runs). Codex: `parseJUnit` in integration + promote on Land; `existingTestsModified` + conflict-marker check; SQLite outcome log; fast wake on terminal dependency failure. Gemini: chip; Board refresh after Land.
- M9.2 Hidden acceptance (Seatbelt) + solid green. Codex: protocol, storage + read-deny + leak guards, MCP tools, base check, gate, revision re-gate, falsification records + decay. Gemini: `passed_verified` counts + L2 provenance; Acceptance panel, `package_exposed`.
- M9.3 Revert-falsification fallback (+1 run when no package) + `/board/falsify`. Gemini: badge, L2 Verify action.
- Deferred: probe, Docker runner, package GC.

## Recommendation

1. M9.1 first. 2. Seatbelt-native hidden acceptance as the primary path to solid green. 3. Revert-falsification as a labelled fallback and on-demand tool. 4. Probe deferred, advisory.

## Open for the person

1. Should revert-falsification of worker-written tests earn solid green (`source: "revert"`), or stay dashed so solid green is reserved for coordinator-written hidden tests?
2. Seatbelt-only acceptance execution sufficient for M9 on macOS?
3. Without a package, run the +1 revert check automatically on every `testsChanged` Task, or only on demand?
