# Gemini — round 2

**1. Revert-falsification earning `passed_verified` — Revise (conditional agree).** Claude's split between sample claim ("bound test detects this behaviour") and Task gate ("behaviour matches spec") holds, and revert works across JUnit repos without per-Task authoring. I accept revert-falsification earning solid green **with**: (a) Codex's assertion strictness (`<failure>`, not `<error>`/skip/missing; all template cases agree; decline ambiguous runner-config overlays), (b) mandatory provenance (`source: "revert" | "acceptance"`) in SQLite and L2, and (c) `existingTestsModified` shown beside it.

**2. Milestone order — Revise (agree).** M9.1 (0 runs): per-case JUnit + Land promotion, `existingTestsModified`, conflict-marker check, SQLite `caught_by` outcome log, immediate wake + blocker cause on failed/cancelled/discarded prerequisite. M9.2: revert-falsification, `passed_verified` + decay, provenance, on-demand Verify. M9.3: hidden-package pilot after an isolation probe.

**3. Automatic +1 revert run vs on demand — Revise (hybrid).** Run automatically when `testsChanged && prodChanged` and candidate checks pass (skipped when covered by a hidden package), gated by a per-project toggle (default on), plus on-demand Verify in the Task panel and Board L2.

**4. Gaps & required UI.**
- JUnit `<failure>` vs `<error>`: `apps/server/src/board/junit.ts:117-119` folds both into `failed`, and `packages/protocol/src/board.ts:107-112` lacks a failure kind. Preserve both in M9.1 and test Bun's JUnit output in offline fixtures.
- Board scene: glyphs exist (`apps/web/src/state/board-tree.ts:93-138`), but `passed_verified` is absent from `sampleStatusSchema` (`board.ts:139`), `sampleCountsSchema` (`board-scene.ts:62-64`), HUD counts (`board-scene.ts:600`) and quiet-salience (`board-scene.ts:714`, which must quiet it too).
- M9.3 Seatbelt gap: `confinement.ts:95` uses `file-read-data` (allows `stat`); acceptance paths need `file-read*`. Same-process runners share sandbox rights with imported candidate code — M9.3's probe must prove candidates cannot read packages or forge `results.jsonl` (process split or Docker).
- Board UI: existing solid-green glyphs (layout-invariant), split verified/unfalsified counts in L1/HUD, L2 provenance row (`Revert-falsified` / `Hidden acceptance vN`, SHA, decayed note), L2 Verify.
- Task panel & Ready card: split `CheckEvidence.tsx:58-74` into amber "Existing tests modified" vs neutral "Tests added"; conflict-marker error; prerequisite blocker cause; Falsification block (falsified/unfalsified/error counts, declined-overlay reason, provisional pre-Land badge, Verify); in M9.3 an Acceptance block (version, `new`/`keep`, `overlap`/`base_regressions`, red `package_exposed`).

## Final position
1. M9.1 zero-run foundation first, including `<failure>`/`<error>` parsing and SQLite storage.
2. M9.2 revert-falsification earning `passed_verified` with provenance, strict assertion matching, project-toggleable auto-run + on-demand Verify.
3. M9.3 hidden-package pilot after an isolation probe covering workers and candidate execution.
4. Board layout invariant; provenance, split test flags, provisional vs landed evidence in L2 and Task Checks/Land.

## Still open for the person
1. Revert-falsification earning solid green (with provenance), or reserve it for hidden acceptance.
2. Default for the +1 revert run: automatic when tests + prod change (with project toggle) vs on-demand only.
3. Whether a failed hidden acceptance gate may ever be overridden at Land.
