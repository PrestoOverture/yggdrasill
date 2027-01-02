# Round 1: backend seat

From reading the code and the trial's live Board (`~/projects/dogfood-runs/q/tabulate`, which still exists). I ran no tests.

**Where I disagree with the framing**

- **Test identity comes first, for Q2 and Q4.** pytest's class name is dropped (names read `pytest > test_x`; `apps/server/src/board/junit.ts`). Two classes with the same method name therefore collide, and the last result wins, so a pass can hide a failure on the Board. pytest's default report format also has no file name; the coordinator had to add `junit_family=xunit1`.
- **"0 unbound" shouldn't be the goal.** The Board holds 584 samples in 212 KB, up to 146 in one feature. Nobody reads that.
- **A host run is no baseline.** "Run tests" runs unconfined, so its skips need not match a check's.

Suggested order: Q4, Q3, Q1, Q2.

## Q1. One way to start a Board

**Recommendation:** draft through the conversation and remove the session and route. The click counts as explicit direction, so the coordinator writes without asking first.

**Reason:** approve, refuse and stop on a separate session would be a second conversation. The real one already has them, and the coordinator reads with `inspect`.

**Changes**
- Specs: `board/editing` "Draft request" and "Draft guidance"; `web/board` drafting and empty states.
- Protocol: add an intent such as `draft_board` to the coordinator message, so the server attaches the long prompt and the person sees one line. Then remove the three `draftBoard*` schemas and the route. Non-additive, but the web is the only user.
- A stuck Draft session from before the upgrade must show as ended.
- The prompt must say how pytest, Bun, Node and Vitest names look.

**Adding a project:** offer, don't start. It spends quota, and before the person has written, the Board language may be wrong. The person decides.

**Biggest risk:** drafting occupies the coordinator for minutes. Stop works, and `heard-at-once` lets messages in at its next tool call; Q2 shortens it.

**Size:** S–M.

## Q2. Binding many tests

**Recommendation:** a sample is one plain sentence that may cover a group: a file, a suite or class, or one parameterised function. No free name prefixes. A feature holds about 3–8 such sentences.

**Matching**

| Runner | Suite or class |
|---|---|
| pytest | class taken from `classname`, kept as a new field; names stay unchanged |
| Bun, Vitest, Node | `name` starts with `suite > ` |

A Node result that can't be tied to a file, but might belong to the group, makes the group untested. Duplicate names take the worst result.

**Status:** any failure fails; otherwise any pass passes, with the skip count shown.

**Agent:** one `cover` operation, and a listing of unbound tests as groups with counts. At the trial's roughly 0.7 s of writing per sample, 40 sentences take under a minute. One batch per branch shows progress; no background job. New tests in a covered group need no later write.

**Compatibility:** optional `covers` on a sample, `version` stays 1.
- New versions read old Boards.
- An old version ignores `covers`, shows "not tested", and **deletes the field on its next edit**, because it rewrites the parsed Board.
- `version: 2` is worse: "Invalid board.json", which also blocks its checks.

**Changes:** `board/editing` binding; `board/evidence` identity and group status. Protocol additive.

**Biggest risk:** a new, unrelated test falls under a sentence that doesn't describe it. Upkeep should list what joined each group.

**Size:** L.

## Q3. What the states promise

**Recommendation**

| State | Promise |
|---|---|
| Failed 失败 | a linked test ran and failed |
| Not tested 没测 | nothing ran for it |
| Passed 通过 | what ran passed; any skips are counted beside it |
| Verified 已验证 | unchanged |

- A skipped sample stays "not tested, skipped". It no longer lowers a feature in which something else passed: "通过 · 3 项跳过".
- A behaviour with **no** linked test still makes the feature "not tested". Stale is unchanged.
- The detail lists what didn't run and why. The parser must start keeping pytest's skip message.
- The overview says only "通过". "No independent proof" belongs in the feature detail, and the reason nothing is verified appears once in the header. Solid green keeps its rule.

**Reason:** "not tested" must not describe a feature with 98 passing tests.

**Changes**
- `board/evidence` "Feature status"; `board/scene` status lines; `web/board`.
- Protocol additive: a skipped count, and new texts in `board-scene.ts`.
- **Don't add a status value.** Statuses are stored in `state.json`, and an old server fails to read an unknown one.

**Biggest risk / likely objection:** "Passed" can hide that a whole optional capability, such as numpy input, never ran here. The skip count has to sit next to the state everywhere, including the overview.

**Size:** S–M.

## Q4. Skipped tests and Merge

| Case | Asks |
|---|---|
| Skipped here and on the exact target | nobody; counted and listed |
| Passed or failed on target, now skipped; or a new skipped test | the reviewer first: rework, or approve with a note. If it remains, the person, with names |
| Can't compare | the person, as today, with names and why |

**Server needs:** skips by file, name and count, for the candidate and for a confined run of the target with the same command, directory and dependency setup.
- Candidate results are already stored, so a lower Task or the last Merge usually supplies the baseline.
- Otherwise, and only if the candidate skips something, run the target confined, once per commit.
- Timeout, incomplete report or changed settings mean unknown. Random parameter IDs look new, so they ask.
- Also tell the reviewer which passing tests vanished: a module-level skip collapses a file into one entry.

**Changes:** `tasks/checks`, `tasks/merge` (confirmations, remembered click, carried approval, lines), `tasks/lifecycle`, `board/work-status`.

**Protocol:** additive `skips` details. Keep the outcome `partial`: `passed` forbids skips, and old servers couldn't read the record. Old ones ignore the new field and ask, which is safe.

One shared "checks are clean" rule must replace the `outcome === "passed"` tests for dependency start, line Merge, remembered click and approval carry-over.

**Biggest risk:** calling a new skip "the same". Comparing counts, not just names, covers duplicates.

**Size:** M.
