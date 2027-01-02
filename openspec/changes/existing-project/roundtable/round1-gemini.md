# Round 1: Gemini (`apps/web`)

## Q1. One way to start a Board

**Recommendation.** Remove the standalone draft session and `POST /projects/:id/board/draft`, and send drafting through the conversation—but disagree with posting the 600-word [draft-prompt.ts](apps/server/src/board/draft-prompt.ts) as a fake user message (the way `CoordinatorAskButton` pastes `$YGG_JUNIT_PATH` text today). Clicking **`Draft board`** / **`起草看板`** posts a one-line user request (`"Draft the Board and bind existing tests."` / `"请梳理项目的功能看板，并绑定现有测试。"`), while the server attaches drafting instructions to that coordinator turn. While running, the button reads **`Drafting…`** / **`正在起草…`** and the Board's coordinator bar shows **`Stop`** / **`停止`** inline. Once features exist, drop **`Draft board`** from the header toolbar and move **`Update board`** / **`更新看板`** into the `⋯` menu. On adding an existing project without a Board, show a one-click **`Draft board`** / **`起草看板`** offer in empty Conversation and empty Board—never auto-start without a click.

**Main reason.** The coordinator already has `inspect` (zero shell approvals), Board tools, inline decision cards, and `Stop`; the separate session caused the approval deadlock in [report-q.md](openspec/changes/existing-project/trial/report-q.md), while auto-drafting on project add would lock the coordinator before the person's first question.

**Specs & protocol.** Update `board/editing` ("Draft request") and `web/board` ("Drafting the Board", "Board header actions", "Failed Board draft"). **Non-additive** in [api.ts](packages/protocol/src/api.ts) (remove `draftBoard*` schemas/route); **additive** optional `intent: "draft_board"` on message send in [m8-api.ts](packages/protocol/src/m8-api.ts).

**Biggest risk.** Drafting occupies the single coordinator turn, queuing chat messages until it finishes or is stopped.

**Size.** M.

## Q2. Binding many tests

**Recommendation.** Disagree with *"A sample holds exactly one test (or one parameterised template)."* A sample is a plain-language behaviour for a non-coder, not a JUnit row—549 dots wrapped feature rows, clipped the fourth branch, and hid 128 items behind "Show more". Let one sample bind a test group (`match: "exact" | "prefix" | "suite" | "file"`), and teach [junit.ts](apps/server/src/board/junit.ts) to match `[...]` and `/...` parameterised cases (pytest, Jest, Go). A 549-test library holds 5–12 features and ~40–60 authored samples (0 unbound), written in 1–3 `apply_board_changes` calls (~45s) with live coordinator progress (**`Updating Board · 4 features, 312/549 tests bound`** / **`正在更新看板 · 4 个功能，已绑定 312/549 项测试`**). A multi-test sample shows its plain title plus:
- L1 / tooltip: **`42 tests passed`** / **`42 项测试通过`**; **`38 passed · 4 skipped`** / **`38 项通过 · 4 项跳过`**; or **`1 of 42 tests failed: <summary>`** / **`42 项测试中 1 项失败：<摘要>`**.
- L2: **`test/test_output.py · prefix test_grid_ (42 tests)`** / **`test/test_output.py · 前缀 test_grid_（42 项测试）`**, listing failed/skipped cases first and collapsing passing ones (**`Show 38 passing tests`** / **`展开 38 项通过测试`**).

**Main reason.** Cuts LLM token output ~10× while keeping 0 unbound tests and plain-language sample descriptions.

**Specs & protocol.** Update `board/editing`, `board/evidence`, `board/scene`, `web/board`. **Additive** in [board.ts](packages/protocol/src/board.ts) (optional `test.match`; `name: "*"` for `"file"`) and [board-scene.ts](packages/protocol/src/board-scene.ts) (`caseCounts`). `board.json` stays `version: 1`: old Boards read unchanged; old servers strip unknown `match` via non-strict `testIdentitySchema` without crashing.

**Biggest risk.** Over-broad `"file"` bindings blur which behaviour broke unless L2 foregrounds the failing case name.

**Size.** M.

## Q3. What "not tested" and "passed" promise

**Recommendation.** Disagree twice: (1) skipped tests must not make a feature with passing tests `"untested"` (fixing `"2 个没测 · 142 个样例通过"` in [q-063-step8-board-final.png](openspec/changes/existing-project/trial/shots/q-063-step8-board-final.png)); (2) drop `"Passed · unverified"` / `"已通过 · 未验证"` from badges—without Docker, `"未验证"` reads like a fault. Omit missing proof from overview; state once in L2: **`Passed project tests; no independent acceptance check ran.`** / **`已通过项目测试；未运行独立验收检查。`** Add `"skipped"` (**`Skipped`** / **`已跳过`**) for skipped-only samples. Feature lines:
- **Failed** (*broken*): **`Failed · 2 of 98 tests failed`** / **`失败 · 98 项测试中 2 项失败`**
- **Needs recheck** (*outdated pass*): **`Needs recheck · changed since last run`** / **`待重检 · 上次运行后有改动`**
- **Untested** (*0 passing*): **`Untested · no tests bound`** / **`未测试 · 尚未绑定测试`** (or **`Untested · all 4 tests skipped`** / **`未测试 · 4 项测试均已跳过`**)
- **Passed** (*hollow green; ≥1 passed, 0 failed/stale*): **`Passed · 136 tests passed`** / **`已通过 · 136 项测试通过`** (with skips: **`Passed · 98 passed, 3 skipped`** / **`已通过 · 98 项通过，3 项跳过`**)
- **Verified** (*solid green; all proven by hidden acceptance, 0 skips*): **`Verified · 49 tests verified`** / **`已验证 · 49 项测试通过独立验收`**
- **Deferred** (*put off*): **`Deferred`** / **`已推迟`**

**Main reason.** `"Untested"` promises zero passing protection; hollow vs solid green separates `Passed` from `Verified` without false alarms.

**Specs & protocol.** Update `board/evidence`, `board/scene`, `web/board`. **Non-additive** in [board.ts](packages/protocol/src/board.ts) / [board-scene.ts](packages/protocol/src/board-scene.ts) (add `"skipped"` to `sampleStatusSchema`; feature test/skip counts).

**Biggest risk.** New skips inside a passing feature look calm unless Q4 flags them.

**Size.** M.

## Q4. Skipped tests and Merge

**Recommendation.** Disagree with marking every run with skips `"partial"`—that broke 1-click Merge, dependent Tasks starting at Ready ([task-lines.ts](apps/server/src/m8/task-lines.ts)), Line Merge, Remembered Merge, and rebuild approval carry-over—and with comparing counts (compare skipped **test identities** `file + name + caseName` against `targetSha`):
- **Nobody** (`passed`): all skips existed on `targetSha` and `passed > 0`. Ready Task: **`Checks passed · 531 passed · 31 skipped (same as master)`** / **`检查通过 · 531 通过 · 31 跳过（与 master 相同）`**, 1-click **`Merge`** / **`合并`**, dependents start at Ready.
- **Coordinator** (review): Task-touched test newly skipped or `passed === 0`; requests rework or sets `mergeNote`.
- **Person** (`partial`, holds dependents): **newly skipped** tests (unwaived by host check), `passed === 0`, or unknown baseline. Ready Task: **`Partial checks · 531 passed · 2 newly skipped (+31 on master)`** / **`部分检查 · 531 通过 · 新增 2 项跳过（另有 31 项与 master 相同）`**, lists the 2 names, checkbox **`Merge with 2 newly skipped tests`** / **`新增跳过 2 项测试，仍要合并`**.
If `targetSha` has no run when skips appear, run one confined check on `targetSha` automatically; if it fails or omits names, fall back to `partial` (**`no baseline on master`** / **`master 尚无基线`**).

**Main reason.** Pre-existing skips are environment facts, not Task regressions.

**Specs & protocol.** Update `tasks/checks`, `tasks/merge`, `web/board`. **Non-additive** in [work-items.ts](packages/protocol/src/work-items.ts) (drop `skipped.max(0)` on `passedCheckSchema`; add `newSkippedCases`/`baselineSkips`, additive in [board-m8.ts](packages/protocol/src/board-m8.ts)).

**Biggest risk.** Uncached `targetSha` costs one extra confined check when skips occur.

**Size.** M.
