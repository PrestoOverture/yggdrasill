# Round 1: Claude (written before reading the other seats)

## Q1. Where do Board edits live
Recommend a separate ref per branch, `refs/yggdrasill/board/<branch>`.
- **Writing.** The server writes Board changes there, as commits whose tree holds only `.yggdrasill/board.json`. The web, the MCP tools and the checks read the Board from this ref first, then fall back to the branch's committed file.
- **Reaching the branch.** At Merge, the current Board snapshot rides in the candidate as one file change: the integration commit includes it. Ready Tasks are no longer invalidated by Board edits. Their check pins `testCommand` from the Board ref at check time and records which Board rev it used.
- **Without a Merge.** The person can run "Write Board to branch" (one commit) when they want it in history without merging anything.

Main reason: 7–8 commits per run on `main`, each forcing rebuilds, is the cause of the dogfood problem. A ref keeps the README promise, because `board.json` still lands in the repo with the merges, and Git still keeps the Board's history.

Changes:
- architecture "Board commits" and "Build and check" pinning: not additive;
- board-format: where the file lives between merges;
- protocol: additive (the Board rev source).

Risk:
- Other clones don't see Board edits until a merge or a manual push of the ref.
- Restart and crash repair get simpler, with no index patching.

Size: L.

## Q2. Definitions
- **Merged N:** N features whose planned behaviour was merged into the branch. A Task with stubs or deferrals marks those features "Planned", not Merged. The coordinator says which features a merged Task completed, and the review checks that claim.
- **Verified N:** N samples whose bound acceptance test failed on base and passed on the merged tree (existing rule).
- **Problems N:** features whose latest check failed, plus failed or stalled Tasks touching them.
- **untested:** no check result for the current code.
- **Passed · unverified:** tests pass, but no hidden acceptance test proves this sample. Show that sentence on hover.
- **Nothing needs you:** nothing waits for the person, and no planned work is stalled or failed. Otherwise say what is stuck, even when it is the coordinator's job.
- **Colour:** follows the feature's state, including features without samples (a red test makes them red).

## Q3. Who makes checks work
- **Alignment.** At alignment the coordinator proposes `testCommand` with a JUnit reporter for the chosen stack. The briefing and the `create_board` description require it.
- **Server fallback.** The server detects common stacks (bun, vitest, jest, node test, pytest) and fills in a JUnit-capable default if none is set, shown on the Board as "detected".
- **After a merge.** The coordinator, woken after each merge, binds samples and paths for the merged features.
- **When checks can't run.** The person sees one line saying checks can't run, why, and a one-click "Ask the coordinator to fix".

Sizes: Q2 M, Q3 M.
