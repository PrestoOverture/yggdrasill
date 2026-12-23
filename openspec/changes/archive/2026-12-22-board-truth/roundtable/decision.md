# Decision: where Board edits live and what the Board promises (roundtable closed 2026-12-20)

Seats: Claude, Codex (gpt-6.3-astra xhigh) and Gemini (gemini-4-neon). After round 2 all three agree on all three questions. Codex's round-2 qualification on "Merged" is adopted.

## Q1. Board edits live on a local ref
- **Where edits go.** Live Board edits go to `refs/yggdrasill/board/<branch>`. Each edit is an atomic ref update with a revision check. The commit chain is kept for History and for restart recovery. The ref starts from the tracked `.yggdrasill/board.json`.
- **How they reach the branch.** Integration folds the ref's snapshot into the candidate before the checks run. Merge lands it as the tracked `board.json`, with no extra commit.
- **Pinning.** Confined, host and control checks pin the Board commit next to `targetSha`. Acceptance bindings are pinned at freeze. A later Board edit stays pending and does not invalidate a Ready candidate.
- **What the person sees.**
  - Board-only edits show a quiet HUD badge: "Board edits pending merge · Commit to <branch>". Committing makes one commit, on request.
  - If the tracked `board.json` on HEAD moved past the ref's base, the badge turns amber: "Board diverged · Compare". The person then chooses Keep Board edits, Use the branch version, or Ask the coordinator to reconcile. Neither version is dropped silently.
  - If a binding changed after freeze, the Ready card and the L2 sample say "Checked with frozen binding (rev N)".
- **What goes away.** No more `ygg board:` commits on the branch. The index patching (`followBoardInIndex`) and the checkout repair for Board commits are removed.
- **Docs.** The README says other clones see only the last published Board.

## Q2. What the Board promises
All five HUD pills count features, and clicking a pill highlights exactly those features.
- **Merged N.** Distinct, active, non-deferred features that a landed candidate in HEAD history touched, *and* that the Task declared complete or whose bound test for the agreed behaviour passes on that candidate.
  - An explicit "partial" status wins, and the feature stays Planned.
  - Overlap by path alone shows as "Touched" in details.
  - "N Tasks merged" is a separate L0 line that opens the list of merged Tasks.
- **Verified N.** Features with at least one sample where every sample has fresh, qualifying hidden acceptance proof. The same unit is used everywhere. When acceptance can't run, a 0 carries a one-line reason.
- **Problems N.** Features with unresolved failures, parked or failed Tasks, acceptance concerns or broken runs, deduplicated. Unscoped problems show project-wide. Stale stays separate.
- **untested.** No applicable HEAD result yet. The reason is always shown.
- **Passed · unverified.** Tests pass, but there is no independent acceptance proof. This gets a one-line explanation. "unfalsified" no longer appears in the UI.
- **Colour.** Taken from HEAD evidence only: red for failed, amber for stale or a concern, hollow or solid green for passed, grey for untested or deferred. A feature with 0 samples turns red when a failing test sits under paths only it owns.
- **"Nothing needs you" becomes "No decisions pending".** It shows when no approval, question or Ready Merge waits. It is always followed by one clickable factual line, e.g. "1 failed Task · 2 planned · 3 untested". Agreed scope is saved before dispatch, so wiring that was never started stays visible.

## Q3. Who makes the Board checkable
- **Setup.** The coordinator owns `testCommand` and the bindings. It sets `testCommand` with `$YGG_JUNIT_PATH` at alignment or before the first dispatch. If reporter support needs code, that goes into the first Task.
  - The server only suggests runner recipes found in the manifests; it never fills them in.
  - `set_test_command` warns when JUnit is missing.
- **Report validation.** The server validates the actual report independently of the exit status and tells apart missing, empty, invalid and unmatched reports. The person sees the same plain line on Ready cards and on the Board, with "Ask coordinator to fix".
- **Check health on the Board.** The HUD and L0 show one of three states:
  - "Checks not set up", with "Ask coordinator to configure";
  - a report problem;
  - a runner error or timeout, counted under Problems.
- **Upkeep after Merge.** A durable, coalesced post-merge upkeep wake carries the changed paths, the public test identities and the coverage gap. The coordinator binds samples and mappings and dispatches the next agreed phase. The wake is skipped when nothing is new. Ambiguous bindings stay unresolved and show in L1 as "Unbound test", with "Ask coordinator to bind".
- **Unchanged.** Host commands never run automatically. Overrides stay.
