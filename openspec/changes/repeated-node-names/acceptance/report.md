# Acceptance report: repeated-node-names

2026-12-26. **Pass: 1, 2, 3, 4, 5, 6, 7, 8, 9. Fail: none.** Problems outside the steps are listed at the end.

## Setup

- App built and served from this worktree at `96e369f`, which contains `349bc70` "Merge: say so when a Node result can't be tied to a file". Fresh data dir in a new temp folder, port 4861, `YGG_NO_FOLDER_PICKER=1`, Node 24.6.
- The server's `PATH` held only links to Node and Bun plus the system directories, so no real agent or Docker could start. No agent was configured and none ran.
- Headless Chrome with its own profile, 1440×900, driven by clicks and typing. The project was added by typing its path.
- `shop` as described in the scenarios. Every project edit was committed before Run tests.

## Steps

### 1. Run tests: PASS

"Last run completed · e1faab9 · Dec 26, 22:08 · 3 results". Cart and Lists were green, with all three samples "Passed · unverified". No problem was shown.

![board](shots/s1-board.png)
![lists](shots/s1-lists.png)

### 2. Break `b.test.js`: PASS

"Last run failed (exit 1) · 8bec591 · … · 3 results". Cart stayed green. Lists and both its samples were "Untested" (grey), with "The test ran, but its result can't be tied to this file." on the feature, on each sample and in each sample's Reasons.

The problem "Some test results can't be tied to a file" read:

> Node's report doesn't say which file this test is in, and more than one fits: "starts empty" (test/a.test.js, test/b.test.js), 1 of 2 failed. Use different names, put each file's tests in its own describe, or use Node 24.12 or later.

![cart green](shots/s2-board.png)
![lists](shots/s2-lists.png)
![list sample](shots/s2-sample0.png)
![queue sample](shots/s2-sample1.png)

### 3. Problems filter and rail: PASS

The rail showed the heading and the whole text above, with "Ask coordinator to fix". With the Problems filter on, the rail also listed "Project-wide · Some test results can't be tied to a file". The number on the filter stayed "Problems 0". See problem 3 about the dimming.

![rail](shots/s3-rail.png)
![filter](shots/s3-filter.png)

### 4. Break `a.test.js` too (expects 2, `b` expects 1): PASS

Both samples were red, "The test failed.", "2 of 2 samples failed." Each sample showed only "Assertion failure — the test reached its assertion and failed." Neither expected value appeared as a message. The problem was gone and the filter read "Problems 1".

![board](shots/s4-board.png)
![lists](shots/s4-lists.png)
![list sample](shots/s4-sample0.png)
![queue sample](shots/s4-sample1.png)

### 5. Repair, remove both links: PASS

"Last run completed · cc8d5dd · … · 3 results". No problem. Lists was "Untested", "No test is bound to this sample." The rail listed "2 unbound tests".

![board](shots/s5-board.png)
![lists](shots/s5-lists.png)

### 6. Break `b.test.js` again, unlinked: PASS

The same problem appeared, with "1 of 2 failed", although no sample was linked to the test. "Last run failed (exit 1) · c67dc72 · … · 3 results".

![board](shots/s6-board.png)

### 7. Third file with a skipped "starts empty", samples linked again: PASS

"Last run completed · b2ccb8b · … · 4 results", in grey, not marked failed. Both samples: "The test ran, but its result can't be tied to this file." The problem read `"starts empty" (test/a.test.js, test/b.test.js, test/c.test.js)` with no failure count.

![board](shots/s7-board.png)
![lists](shots/s7-lists.png)

### 8. Rename in each file, link to the new names: PASS

"Last run completed · 9509908 · … · 4 results". Everything was green and there was no problem. The skipped "stack starts empty" (`test/c.test.js`) was listed as "1 unbound test".

![board](shots/s8-board.png)
![lists](shots/s8-lists.png)

### 9. 中文, step 2 again: PASS

`language: "zh"` in the Board file and `?lang=zh`. To repeat step 2, `c.test.js` was removed, the two names and links went back to "starts empty", and `b` was broken. "上次运行失败（退出码 1） · 08f844a · … · 3 条结果".

- Title: "有些测试结果对不上文件"
- Text: "Node 的报告没有写明测试在哪个文件，而符合的文件不止一个："starts empty"（test/a.test.js, test/b.test.js），2 个结果中 1 个失败。请改用不同的名称，把每个文件的测试放进各自的 describe，或使用 Node 24.12 及以上版本。"
- Reason: "测试运行了，但无法确定结果属于哪个文件。"

The layout held. One other sentence on the sample panel is in English (problem 4).

![board](shots/s9-board.png)
![filter](shots/s9-filter.png)
![lists](shots/s9-lists.png)
![queue sample](shots/s9-sample1.png)

## Extra probe, not in the scenarios

A failing test whose name no source declares literally (`test("adds " + n + " prices", …)`, Success Condition 3). The rail showed: "The report doesn't say which file this test is in: "adds 2 prices", failed. Use a report that names the file. Node's does from version 24.12." All linked samples stayed green.

![undeclared name](shots/x-undeclared.png)

## Problems outside the steps, ranked

1. **Tests in a mixed outcome drop out of the unbound list.** Step 5 listed "2 unbound tests". In step 6, with one of them failing, the list was gone altogether. The problem text still names the test and files, but the Board no longer offers them for binding. (`shots/s5-board.png`, `shots/s6-board.png`)
2. **A sample's history does not show the run that could not be tied.** In step 2 the newest history entry was still "passed · e1faab9", under source that now shows the broken assertion. Only the status and reason say that a later run happened. (`shots/s2-sample1.png`)
3. **The Problems filter dims the affected feature.** With the filter on, Lists was greyed out like Cart, although its samples are what the problem is about. The filter read "Problems 0" beside a visible problem. (`shots/s3-filter.png`)
4. **English in the 中文 UI:** "No first-parent base for this feature. Provide a base commit" on the sample panel. The previous change's report already noted it. (`shots/s9-sample1.png`)

## Verdict (Claude, after review)

**Accepted.** The four problems don't break a requirement. The small ones went to `openspec/ideas.md`; a result that can't be tied to a file is left out of the unbound list on purpose, because no file is known to bind it to.
