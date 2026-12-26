# Acceptance report: link-node-tests

2026-12-26. **Pass: 3, 5, 6, 7, 8. Fail: 1, 2, 4.** The three failures are differences between the scenario's wording and what the screen shows. No step showed a wrong colour or a result given to the wrong test.

## Setup

- App built and served from this worktree (code as of `d7ad609`; `71877b3` adds only the scenarios). Fresh data dir, free port, `YGG_NO_FOLDER_PICKER=1`, headless Chrome with its own profile, 1440×900, Node 24.6.
- The server's `PATH` held only Node, Bun and the system directories, so no real agent or Docker could start.
- `agents.json` in the data dir added a stub agent (the test fake). No coordinator was chosen and no agent ran.
- The project was added by typing its path. Run tests needed no agent and no trust step.

## Steps

### 1. Run tests: FAIL

The run finished, Cart turned green (3 of 3 samples "Passed · unverified") and no report problem was shown. The header said **"3 results", not 5**. The two "starts empty" tests share a name, so they are not in the recorded run. Node's own report for this project has five test cases.

![before](shots/s1-before.png)
![after the run](shots/s1-run.png)

### 2. Cart feature and samples: FAIL

Each sample showed "Passed · unverified", `test/cart.test.js`, its source lines and a passed history entry. **The full test name is not shown anywhere.** The panel title is the sample's text ("Discount applies from 100"), and the source shows only `it("applies from 100", …)`, not `discount > applies from 100`. The same holds for `rounds > ignores zero`. Page text and hover titles were checked too.

![feature](shots/s2-feature.png)
![adds](shots/s2-sample1.png)
![discount](shots/s2-sample2.png)
![zero](shots/s2-sample3.png)

### 3. "Empty state": PASS

It was "Untested", with the reason "The test was absent from the last run." and an empty history. See problem 1 about that reason.

![empty state](shots/s3-empty.png)

### 4. Break `discount`: FAIL

`>=` became `>`, uncommitted. Only "Discount applies from 100" turned red ("Assertion failure", "Expected values to be strictly equal:100 !== 90"). **The other two did not stay passed: both showed "Re-check — The test run included uncommitted changes."** Their history entry for that run says passed.

![cart](shots/s4-cart.png)
![discount](shots/s4-sample1.png)
![adds](shots/s4-sample2.png)
![zero](shots/s4-sample3.png)

Extra probe, not in the scenarios: with the same break committed and run again, the other two showed "Passed · unverified" and only discount was red. The commit was then removed.

![committed break](shots/s4-cart-committed.png)

### 5. `total` throws a TypeError: PASS

"Adds the prices" was red with "Cannot read properties of undefined (reading 'reduce')", labelled "Error (did not reach assertion)". "Ignores zero", which also calls `total`, was red with the same message; discount showed "Re-check". The word "TypeError" is not shown.

![cart](shots/s5-cart.png)
![adds](shots/s5-adds.png)

### 6. Only "Empty state" linked: PASS

The right rail showed "The test report matches no sample", that no case matched, that "starts empty" is in `test/a.test.js` and `test/b.test.js`, and three ways to fix it. The text was complete and readable there. The header line cuts it off with "…"; the rail and the hover title have it in full.

![problem](shots/s6-board.png)

### 7. Rename the test in `test/b.test.js`: PASS

"Empty state" turned green ("Passed · unverified"), the problem disappeared and the header said "5 results".

![board](shots/s7-board.png)
![sample](shots/s7-sample.png)

### 8. 中文: PASS

The app has no language control in any Settings tab, so the page was opened with `?lang=zh`. Steps 6 and 7 were repeated. The layout held, and the problem's heading was "测试报告对不上任何样例". The problem's body stays in English.

![step 6](shots/s8-step6-zh.png)
![step 7](shots/s8-step7-zh.png)

## Problems outside the steps, ranked

1. **A repeated name is silent once any other sample matches.** With Cart linked, "Empty state" only says "The test was absent from the last run", although the test ran and passed. Nothing mentions the second file or what to do.
2. **A failing test with a repeated name turns nothing red and is named nowhere.** Probe: all links restored, the "starts empty" assertion in `test/b.test.js` broken. The header said "Last run failed (exit 1) · 3 results"; Cart stayed green, "Empty state" untested, no problem in the rail.
   ![repeated name failing](shots/x-repeated-failure.png)
3. **The result count is lower than the number of tests run** (3 of 5) with no note that two were left out. The unbound list omits them too.
4. **"Last run failed" in red when every test passed**, in the step 6 state (the report problem alone, no exit code).
5. **English in the 中文 UI:** the report problem's body, and "No first-parent base for this feature. Provide a base commit" on every sample.
6. The assertion message reads "equal:100" with no space. Node's reporter writes it that way in the `message` attribute.

## Verdict (Claude, after review)

**Accepted.** The report and the screenshots show that Success Condition 6 holds. The three failed steps were wrong expectations in the scenarios, which now say what the specs promise:

- **1:** a recorded run holds only results that name a file and test (`board/evidence`, Recorded runs).
- **2:** no screen promises the full test name. The file and the source are shown.
- **4:** a pass from a run with uncommitted changes asks for a re-check, for every runner (`board/evidence`, Run context).

Problems 1 to 3 are real and need a place in the run record for results without a file. They went to `openspec/ideas.md`, with 4 and 5.
