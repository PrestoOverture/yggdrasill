# Proposal

## Goal

The Board tells the truth about Node tests whose name is in more than one file. When every file's test ended the same way, the results count normally. When they didn't, the Board says that it can't tell them apart and which name and files it means. Today such a test "was absent from the last run" although it ran, and its failure is named nowhere.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. In this session one Claude worker (Opus 5.6) covers both seats, protocol first.
- **In scope:** additive fields in `packages/protocol`, `apps/server/src/board`, the paths that carry check results to the Board, and texts in `apps/web`.
- **Out of scope:** a new panel, list or filter in the web app; a custom Node reporter; how other runners' reports are read.
- **Follow:** the specs `board/evidence`, `tasks/checks` and `web/board`, and `design.md`.
- Runs and check results stored before this change still load.
- The person sees nothing new while no failure and no linked sample is affected.

## Success Conditions

1. A test shows two files with the same full name, both passing: each linked sample passes, and the run counts both results. Both failing by assertion: each fails, and a message that differs between them is left out.
2. A test shows one passing and one failing: neither sample gets a result. Both say that the result can't be tied to a file, the check health names the test and both files, and the run counts both results. The same holds when the number of results and files differs.
3. A test shows a failing result whose name no source declares: check health names it.
4. A test shows that a repeated name in a mixed outcome with no failure and no linked sample raises no problem.
5. The same information reaches the Board after a Merge, from the confined check of the candidate.
6. A run whose command exits zero and whose only problem is that results can't be matched or identified isn't called failed. The problem's text follows the Board's language.
7. In a browser, steps in `acceptance/scenarios.md` pass, in English and Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/evidence`: results of repeated names, and what the Board says about results without a file
