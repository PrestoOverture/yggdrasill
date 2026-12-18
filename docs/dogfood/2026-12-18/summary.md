# Dogfood round 2026-12-17/18: summary

Four fresh testers used Yggdrasill (`main` at `d830937`) as a new user would, to build the RealWorld (Conduit) backend from a spec-only repo. Each had only the README, a running server, and its own copy of conduit, with no Yggdrasill source. They had the same three starting jobs (inferred by Claude from the README): align before dispatch and change your mind mid-run, read the Board, redirect a running Task with `#n`.

| Run | Tester | Skill | Wall time | Verdict | Report |
|---|---|---|---|---|---|
| run-a | Claude Opus 5.5 | dogfood | ~1 h 55 min (two sessions: usage limit, then Mac restart) | Fix first | [run-a-report.md](run-a-report.md), [log](run-a-notes.md) |
| run-b | Claude Opus 5.5 | none (control) | ~80 min | (no verdict format) | [run-b-report.md](run-b-report.md) |
| run-c | Codex gpt-6.3-astra | dogfood | not stated | Fix first | [run-c-report.md](run-c-report.md), [jobs](run-c-jobs.md) |
| run-d | Gemini 4 Neon | dogfood | 53 min | Fix first | [run-d-report.md](run-d-report.md) |

All four ended with a working API on conduit's `main`, which they checked themselves with curl. Screenshots stay in `~/projects/dogfood-runs/<run>/shots/`.

Environment notes:
- run-a, run-b and run-c first hit the native folder window. From run-c on, the test servers ran with the native picker off (a local switch in the test checkout only), so Add project showed the path field.
- Docker was not running for any run.

## Product problems, ranked

The "Runs" column says which testers saw the problem independently.

| # | Problem | Runs | Notes |
|---|---|---|---|
| 1 | **Merge fails silently when the main checkout isn't clean.** The server answers 202, refuses the merge, and the card goes back to Ready with Attempt+1. The UI shows no reason. Triggers seen: an untracked `.DS_Store`, a generated `junit.xml`, an uncommitted README edit, and `package-lock.json` drift after `npm install`. | a b c d | Costs every Mac user up to 25 min. The reason exists in `task_failed` (`land_refused`) but is never rendered. |
| 2 | **A vague request is dispatched without alignment.** "build the backend from the spec" went straight to a Task (run-b), or to a Board, a hidden acceptance package and a dispatch (run-d), with a self-chosen stack. There is no Stop button for a running coordinator turn. Alignment was good once the person asked for it. | b d | run-a and run-c added "let's agree first" to the request, so they never tested a truly vague request and reported alignment as working (see the skill findings). This is the person's main concern. |
| 3 | **`#n` anywhere in a message routes the whole message to that Task.** "…pause or cancel Task #1…" went to worker #1. On a ready Task this resets the candidate. Reassign can't target the coordinator. | a b d | Routing should trigger only on a leading `#n`, or show a visible choice before sending. |
| 4 | **The coordinator can't see what the person sends a Task with `#n`.** At review it treats the person's change as unrequested, asks about it (run-b), or sends the Task back to undo it (run-c, run-d). The ready card doesn't flag the conflict. | b c d | Breaks the README's `#n` promise. |
| 5 | **The Board is wrong after merges.** The coordinator's `testCommand` writes no JUnit, so Run tests fails with 0 results and every feature shows "untested". Samples and paths aren't bound. "Merged N" counts stubs and deferred features. "Nothing needs you" shows while routes still 404 because a planned wiring Task never started. A failed Task isn't on the Board. Features without samples stay grey when their tests fail. "Passed · unverified" and "Verified 0" are unexplained. | a b c d | Reading the Board instead of the conversation doesn't work until the person asks the coordinator to fix the Board. |
| 6 | **Coordinator approvals.** run-a counted ~33 approvals, almost all read-only (`git ls-files`, `ls`, `ps`). Autonomous mode covers workers only. Coordinator approvals don't appear in Board mode or in the Board rail, so Tasks stall in Reviewing. | a b c d | The person said approvals matter little now; the part that matters is that a stalled coordinator is invisible from the Board. |
| 7 | **Board commits go straight to `main`.** `ygg board:` commits (7–8 per run) move `main`, so a Ready Task rebuilds and Merge needs a second click. They also clutter history. | a b c d | |
| 8 | **The coordinator drops its own plan.** It said it would start the next phase after a merge but sat idle (a, c). It made an agreed parallel plan sequential without saying so (a). It misreported history: "no such instruction was given" (a). | a c | |
| 9 | **The Ready card isn't at the bottom of the conversation.** Merge sits on the Task row 1000–1800 px up; the footer only says "1 ready". | a b d | |
| 10 | **Docker is an undocumented prerequisite** for private acceptance checks and for "Verified". | b c d | README requirements. |
| 11 | **Add project on macOS works only through the native window.** With the screen locked, a headless or remote browser, or the window unavailable for any other reason, nothing can be added and no error is shown. The README says "add by absolute path". | a b c | 22.5 removed the path field except for 501. |
| 12 | **The coordinator is stuck after a usage limit and a restart.** The "quota exhausted" banner stayed 13 h after the reset. Sends failed with "configuration changed". Re-selecting the same agent left Save disabled. Only typing a model name unblocked it. | a | |
| 13 | **The coordinator acts outside the repo.** It wrote memory into `~/.claude/projects/<conduit>/memory/` and proposed a broad `pkill -f` that could kill another project's server. | a | Security / trust. |
| 14 | **Leftovers.** 5–7 worktrees (~500 MB) remain after merge. Cancelled Tasks are counted under Done. | a b | |
| 15 | **Smaller issues.** Question cards show raw Markdown (a). A composer draft is lost on reload (b). The candidate SHA overflows the Checks tab (b). The Files panel is a placeholder (d). Workers default to none (d). The plan says T1/T2 while the app says #2/#3 (b). Recommended stack (Prisma) can't install in the offline check sandbox (a). `prisma generate` is needed after a schema merge (a). | | |

What worked, in several runs:
- Alignment, once asked for: a scope card before any Task, A/B/C decision cards, and waiting for "go".
- Careful coordinator reviews, which caught real bugs and spec mismatches.
- Changes of mind mid-run were handled.
- "Ask an agent" from a Board feature.
- Rebase & retest when `main` moved.
- Sign-in survives restarts.
- Leaving and coming back.
- Autonomous workers.

## Did the skill help? (run-a vs run-b, same model)

- **Finding problems:** both found the core problems (1, 3, 5, 6, 7). Each also found problems the other missed:
  - run-a: 8, 12, 13, the Prisma clash.
  - run-b: the numbering mismatch, leftovers, the draft lost on reload, the dev server bound to `0.0.0.0`.
  With one run per arm, the skill did not clearly find *more*.
- **What the skill did add:**
  - Its own corner-case jobs written before testing (run-a J4–J8, run-c, run-d J4). These found problems 12 and 13, and the "break `main` by hand, does the Board notice" result.
  - An outcome per job with an explicit rescue list.
  - Observed facts kept apart from guesses.
  - A verdict with one change.
  The reports are easier to act on.
- **Where it hurt:** two of the three skill runs (a, c) made the vague request less vague ("let's agree first") because the brief said the user cares about alignment. That hid problem 2, which only the control run and run-d caught.

## Skill gaps (for improving `dogfood`)

From the orchestrator's notes ([orchestrator-notes.md](orchestrator-notes.md)) and the testers' "About the skill" sections:

1. **Don't improve the user's input.** Keep each job's starting input exactly as that user would send it (vague stays vague). The user's preferences are facts about what they judge, not instructions to phrase the request better. This missed problem 2 in two runs.
2. **Isolating a fresh agent from the source.** Explain how to give a local product to a fresh agent: a separate build or checkout, a working folder without source, its own data dir and port. Subagent tools may only start inside the source repo.
3. **Shared-machine side effects.** Before running, list what a real run can touch outside the sandbox: OS-level windows on the person's screen, global config (`~/.codex` rules, `~/.claude`), quota, other processes and ports. Fence those off. Once a finding is recorded, change the environment so later runs don't repeat it on the person's machine.
4. **Budget, logging, resuming.** Add a time or cost cap. Keep a timestamped running log (run-a did this on its own, and it was the only reason the run could resume after a usage limit and a reboot). Say how to resume.
5. **Chained jobs and blockers.** When a later job depends on an earlier one, recover the way this user plausibly could (no insider knowledge), log the rescue as cost, and continue. Give up only when recovery would need insider knowledge. Cover a blocker at the very first step.
6. **Exploring beyond the jobs.** When the requester asks for corner cases, say where to look: promises in the docs, concurrency, mid-run changes, recovery after restart, dirty or unusual local state, limits and quotas. Also say roughly how many to try. "Pick jobs before you look" plus "not from the feature list" left testers unsure.
7. **Job provenance.** Labels: given by the user / inferred by the requester / inferred by the tester. Docs and README screenshots count as starting resources, not "looking at the product".
8. **User-owned product files.** Files the docs tell the user about (e.g. `.yggdrasill/board.json` in their repo) are on the user's side.
9. **Mixed outcomes.** Allow sub-outcomes per job, e.g. the API works, private checks unavailable, the card misleading.
10. **Who rescued.** Count help the product gave by accident (a mis-routed question answered by a worker) and log operator interventions (restarts, setting changes) as environment events, not product findings.
11. **Approvals on the user's behalf.** Vet each command, count the prompts, and report counts, not feelings.
12. **Baseline.** When no baseline run is budgeted, say so and report the actual cost, which is what all testers did.
