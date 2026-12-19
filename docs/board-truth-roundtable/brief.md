# Roundtable brief: where Board edits go, and what the Board promises after merges

Source: the dogfood round on 2026-12-18 (`docs/dogfood/2026-12-18/summary.md`, problems 5 and 7, plus the four reports) and UI acceptance 32–34 (`docs/ui-acceptance/3{2,3,4}-report.md`). The person chose to fix these next.

Read:
- `docs/prd.md`, `docs/board-vision.md` and `docs/board-format.md`;
- `docs/architecture.md`: the Board sections, "Board commits", "Build and check", the Board run/state sections, M8 legibility and live-state vocabulary, and the falsification notes;
- the code you need in `apps/server/src/board/` and `apps/server/src/m8/`, and the Board views in `apps/web`.

## Facts about the person that bound the answer

- Trust the agent and keep the UI minimal. The product exists so the person understands agent output as fast as possible.
- Checks are signals for agents. Hard gates are only for safety, and the person can always override them.
- Define what a term or status promises first, then derive the rules.
- Real users are impatient and judge by what they see. A status that is wrong costs more trust than a status that is missing.
- `.yggdrasill/board.json` lives in the person's repo and the README names it.

## What happened

### Problem 7: Board commits go straight to `main`

The server commits each Board change as its own `ygg board:` commit on the checked-out branch: 7–8 per run.
- Every Board commit moves `main`. A Ready Task built on the old tip must rebuild and retest, and Merge needs another click.
- The commits clutter history.
- The person's index has to be patched to keep `git status` clean.

### Problem 5: the Board is wrong after merges (all four runs)

- **Run tests fails.** The coordinator's `testCommand` wrote no JUnit (or there was none), so Run tests failed with 0 results and every feature showed "untested". Merge checks need a `testCommand` too; without one they are "unavailable" (acceptance 34).
- **Nothing is bound.** Samples and paths weren't bound to tests or files.
- **"Merged N" over-counts.** It counted stubs and features that had been deferred.
- **"Nothing needs you" was wrong.** It showed while routes still returned 404, because a planned wiring Task never started.
- **Gaps on the Board.** A failed Task didn't appear on the Board. Features without samples stayed grey when their tests failed.
- **Unexplained labels.** "Passed · unverified" and "Verified 0" were never explained.
- Reading the Board instead of the conversation didn't work until the person asked the coordinator to fix the Board.

## Questions

### Q1. Where do Board edits live, and when do they reach the branch?

Options include, but are not limited to:
- the current approach: one commit per change on the branch;
- an uncommitted working file in the person's checkout;
- a separate ref, e.g. `refs/yggdrasill/board/<branch>`, read by the server and the web, and written into the branch only at Merge or on request;
- Board changes carried inside Task candidates;
- batching or squashing Board commits.

Consider:
- Merge rebuilds caused by moving `main`;
- how Merge checks pin `testCommand` "from the committed target Board";
- what the person sees in `git log` and `git status`;
- other clones and machines;
- crash safety and restarts;
- History;
- what the README promises about `board.json`.

### Q2. What does each Board status and count promise?

Define, in one sentence each, what the person may conclude from:
- Merged N
- Verified N
- Problems N
- "untested"
- "Passed · unverified"
- "Nothing needs you"
- a feature's colour

Then derive the rules that make each definition true. Consider:
- stubs;
- deferred features;
- planned Tasks that never started;
- failed Tasks;
- features without samples.

### Q3. Who makes sure the Board can actually check things?

Who sets `testCommand`, and with a JUnit report, and when (for example: the coordinator at alignment, server detection, the person)? Who binds samples and paths after a merge? What should the person see when checks can't run? Keep the person's effort near zero.

## Round 1 answer format

For each question give:
- your recommendation;
- the main reason;
- what changes in `docs/architecture.md`, `docs/board-format.md` and `packages/protocol`, and whether each change is additive;
- the risk;
- a rough size (S, M or L).

Keep each question under 300 words. This round is read-only: do not edit any file.
