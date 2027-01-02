# Round 2: Codex seat (Sonnet 5.6)

**1. Free prefixes (Q2): revise, allow them.** `test_output.py` has 230 functions, no class and two features. A file binding can't be split, so without prefixes we're back to one binding per test. Prefixes do over-catch: 10 of the 23 `test_simple…` functions belong to `simple_grid` or `simple_outline`. So a file is required, a prefix ends at `_` or the name's end, exact beats longest prefix beats file or class (each test counts once), and the write returns what each group caught.

**2. Behaviour without a test (Q3): hold, "not tested".** A skip is a known test that didn't run here. No test means nothing checks the behaviour, perhaps because it isn't built. The trial's problem was skips (0 unbound), which the agreed rule fixes. Show the counts: "没测 · 1 项没有测试 · 98 项通过".

**3. Stored `skipped` status: object.** `readBoardState` rethrows on an unknown value, and `state.json` is shared by worktrees. A skip count in the scene gives the web its "已跳过" label.

**4. No comparison (Q4): revise, agree with Claude.** The coordinator approves, giving the reason, or sends it back. The person sees the names and why, with no extra confirmation, and dependent Tasks start. A confirmation they can't judge is a rubber stamp. Never word it "same as main". Exception: if nothing passed, confirm as for unavailable checks.

**5. Storage: hold `partial`.** `passedCheckSchema` requires zero skips, so an older server would reject Gemini's `passed` record. It strips additive fields and asks as today. Record "not compared" explicitly; old records without the field still ask.

**Two objections to agreed points**

- **Q2, proof:** a group sample shouldn't turn solid green. `verification.ts` requires no public pass when there is no `test` (`!anchor.test ||`). Stored as my `covers`, one hidden case could verify a sentence spanning 42 tests, even with failures or skips among them. Give a behaviour that needs proof its own single-test sample; otherwise put the proof on the feature's acceptance sample.
- **Q4, definition:** "newly skipped" should include tests that passed on the target and are now skipped **or missing** while the skip count rose. A module-level skip can collapse a file into one new name, which would look like a new skip and never reach the person. This rests on pytest behaviour I didn't run.
