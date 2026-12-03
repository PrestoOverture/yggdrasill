# Claude — round 1 (written before reading the other seats)

## 1. Inventory

| c2c | Yggdrasill M8 | Port? |
|---|---|---|
| Queue: `depends_on`, `C2C_MAX_CONCURRENT=2`, queued/blocked (`jobs.ts`) | `WorkItem.dependsOn`, `maxConcurrentTasks` (default 2), `waiting(dependency)`, slots released while waiting, dependents start from the new base after Land (architecture "Task", "Scheduling and restart") | No. Equivalent, and stricter: a dependent starts from landed code rather than an unmerged branch tip |
| Scope overlap warning (`scope-overlap.ts`) | Overlapping Board feature paths warn (`overlappingWorkItemIds`) | No |
| Stall warn, idle timeout (kills), hard cap (`jobs.ts`), acceptance watchdog (never kills) | Watchdog 3 min working / 5 min waiting / 30 min ready, timestamps only, never kills | No. A hard cap could come later; c2c itself moved to "report, never kill" for acceptance runs |
| Safety: commands only from the caller, argv-only Docker, env limited in acceptance runs, leak scan | Seatbelt on every managed agent, default-deny worker writes, credential read-denies, no-push Git env, coordinator read-only, scoped MCP, confined checks with test-phase network deny, filtered host check | Only the leak guards (contract-text token check, command scan), and only together with hidden packages. Yggdrasill is otherwise stronger |
| Change flags: `tests_modified` (pre-existing tests edited/deleted), `out_of_scope`, `new_unclassified` | `diffFlags.testsChanged` / `testEntryPointsChanged` / `dependencyFilesChanged` (any change, not "pre-existing edited") | Yes, small: "pre-existing test edited or deleted" is the flag that matters for trust; scope needs a declared scope (Board `featureIds` → paths already exist) |
| Falsification (`evidence.ts`, revert production keep tests) | Missing | **Yes** |
| Outcome log with `caught_by` (`outcomes.ts`) | Missing (Task history only) | **Yes**, needed to measure which gate catches what |
| Hidden acceptance package + base check + gate + revise + probe (§8b) | Missing | Yes, second step |

## 2. Meaning of solid green

The sample-level claim should be: "this bound test detects the behaviour". Evidence: on a candidate, with the candidate's production changes reverted and its test changes kept, the test that passed on the candidate fails (assertion, not error). That is (a) and (d) together, done per test case from JUnit instead of per command as in c2c. It needs no hidden tests, works for every agent and every repo with a JUnit-producing check.

Hidden acceptance tests (b) answer a different question (is the Task's behaviour right?) and should be a Task gate, not a sample status: a hidden test cannot be a visible Board sample. Their base-red / candidate-green proof is a falsification proof, so if the person wants, a package written in the project's own test framework could be committed into the repo at Land and bound to samples as already verified. Probe (c) stays an advisory review prompt.

## 3. Source and storage

An extra confined run in the integration check, only after the normal check passes: target + the candidate's test-path changes. +1 suite run per Task. Store the result on the Task evidence (SQLite, `WorkItemCheck.falsification`: tests that went red, tests still green = unfalsified, errors). At Land, append verification facts to local `state.json` (`verifications: {commit, file, name, bodyHash, candidateSha, workItemId}`), never to `board.json`: facts from scripts, local, not agent-editable.

## 4. Mapping

Reuse the existing JUnit identity (repo-relative `file` + full `name`, templates for `test.each`, the bodyHash walk). Verifications for unbound tests are kept; a sample bound later picks them up if the bodyHash still matches. Hidden tests are not mapped while hidden.

## 5. Decay

`passed_verified` = the sample would be `passed_unfalsified` under the current rules (so every `stale` rule already applies) **and** a verification exists with the current bodyHash **and** no commit after the verification commit touches the feature paths or the test file. Feature code changed later → back to dashed (the new change is unproven) until a later Task or an on-demand verify covers it. A failing run → red as today.

## 6. Ungated changes

They show dashed green. Add an on-demand "Verify" action (person or coordinator) that runs the same revert check for a commit range (last verified commit .. HEAD) in the confined boundary, so hand-written commits and outside agents can earn solid green afterwards.

## 7. Hidden packages

Adopt after falsification. Author: the coordinator (Experiment D). The coordinator is read-only in the repo, so it freezes a package through an MCP tool; files go into a server-data subdirectory that worker sandboxes read-deny (today only the registry, secrets and SQLite are read-denied, so this needs a new deny). No Docker: the package runs inside the existing confined check. Base check twice at freeze (+2 runs), gate on the candidate (+1), re-run when Land rebuilds on a moved target. Keep c2c's revise (re-gate without a worker turn) and the leak guards (package id and test names refused in briefs and messages). Packages written as files for the project's own runner rather than `run.sh` make step 2's "commit at Land" possible.

## 8. Plan

M9a (solid green): protocol (verification records, `passed_verified`, `WorkItemCheck.falsification`, pre-existing-test-edited flag) → server (falsification run, `state.json` verifications, status rule, on-demand verify, outcome log) ∥ web (solid green token in both views, falsification evidence in the Task panel, Verify action). M9b (hidden packages): protocol + server (freeze/revise MCP tools, storage, read-deny, base check, gate, leak guards) → web. Probe later.

**Open for the person:** +1 suite run per Task acceptable?; commit hidden tests at Land or keep them hidden for good?; is on-demand Verify wanted?
