# Live Acceptance Report — `stay-on-the-board`

- **Date / Time**: 2027-01-01, 16:01–16:32 CST (31 min total; within 90 min cap)
- **Product**: `~/projects/dogfood-runs/.app` (`main`), server on `http://127.0.0.1:4615`, data dir `~/projects/dogfood-runs/data/s`, `YGG_NO_FOLDER_PICKER=1`
- **Browser**: Headless Chrome via Playwright, fresh profile `~/projects/dogfood-runs/s/.browser`, Chinese (`zh-CN`), 1440×900 (and 900×700 during B2)
- **Project**: `~/projects/dogfood-runs/s/read-later` (plain Bun + `bun:sqlite` + HTML/CSS/JS, no frameworks or third-party dependencies)
- **Agents**: Coordinator & Worker = Claude Code, Sonnet 5.6 (`sonnet`)
- **Screenshots**: `~/projects/dogfood-runs/s/shots/`

---

## Step-by-Step Results

| Step | Time (CST) | Verdict | Key Screenshots | Notes |
| --- | --- | --- | --- | --- |
| Setup | 16:01–16:04, 16:07–16:08 | Done | `00-initial.png`, `00c-after-add-project.png`, `00h-sonnet-selected.png`, `A0-ready-board.png` | Added `~/projects/dogfood-runs/s/read-later`, initialized Git repo, configured Claude Code + Sonnet 5.6 for coordinator & worker, switched to Board (`看板`). |
| **A1** | 16:04:32 (1st try) / 16:08:42 (retry) | **FAIL → PASS on clean retry** | `A1-sent.png`, `A1-working.png`, `A1-retry.png`, `A1-sent-immediate.png`, `A1-working-clean.png` | **1st try failed**: stayed on Board, showed `正在启动…`, then crashed with `主 Agent 未运行 / Invalid ACP session ID`; clicking `重试` and switching model string to `claude-sonnet-5-6` failed identically (caused by 1-char env var `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` triggering credential redaction — Finding #1). **Clean retry** (restarted server without harness env vars): stayed on Board, showed `Claude Code · Sonnet 5.6 思考中…`, right rail `思考中…`, bottom `已发给主 Agent · 思考中…`. |
| **A2** | 16:08:42 → 16:12:13 | **PASS** | `A2-after-2min.png`, `A2-replied.png`, `A2-task-started.png` | Looked away ~2m 24s. Question card appeared on Board (`需要你处理`, `已等 2 分钟`), project badge showed `1`, tab title became `(1) Yggdrasill`. Replied `"可以"` in the card at 16:11:21; Task #1 started and populated the Board by 16:12:13 (~52s wait). |
| **A3** | 16:12:43 → 16:12:50 | **PASS** | `A3-1-board-draft.png`, `A3-2-conv-immediate.png`, `A3-2-conv.png`, `A3-3-board-back-immediate.png`, `A3-3-board-back.png` | Typed half-message `等下想再加个快捷`, switched to `对话` and back to `看板`. Draft stayed in both views, no loading screen flashed, blue unread dot on `对话` and bottom unread strip both disappeared. |
| *(Between A & B)* | 16:13:17 → 16:14:54 | Merged #1 | `B0-feature-card.png`, `A4-task1-panel-merge-note.png`, `A4-task1-merged.png` | Task #1 became Ready (`就绪`, 8 tests pass). Verified `合并前注意` appeared on Board Ready card, Task #1 `对话` tab, and Task #1 `合并` tab. Merged Task #1 from Board so B runs against a real app. |
| **B1** | 16:15:51 → 16:17:44 | **PASS** | `B1-0-feature-card-open.png`, `B1-1-ask-agent-clicked.png`, `B1-2-three-sent.png`, `B1-3-tasks-state.png` | Clicked `询问 Agent` on `保存链接` card (stayed on Board, attached `保存链接 版本 3` chip, focused Board composer). Sent `"标题自动抓取，别让我手填"`, then `"加标签"` and `"导出成 markdown"` immediately. Stayed on Board; coordinator folded all three into Task #2 instead of creating a 3-task chain waiting on Merge. |
| **B2** | 16:12:13 & 16:18:16 | **FAIL** | `A2-task-started.png`, `B2-working-count.png`, `B2-working-clean.png`, `B2-viewport-900x700.png` | Sidebar showed `进行中 1` (1 Task: `#2`; earlier `#1`), while Board pill showed **`进行中 6`** (earlier **`进行中 4`**) because the Board pill counts features instead of Tasks under the exact same label `进行中`. Also checked `900×700` layout (`B2-viewport-900x700.png`), which collapsed sidebar & tree cleanly without horizontal overflow. |
| **B3** | 16:16:07 → 16:21:18 | **Not triggered (N/A)** | `B3-check.png`, `B3-ready-check.png` | Workers ran autonomously in Tasks #1, #2, and #3 and never asked a question, so the worker-waiting map state could not be observed. Merged Task #2 from Board at 16:21:38 after verifying `合并前注意` on Board and Task #2 `合并` tab (`B4-task2-merged.png`). |
| **C1** | 16:21:54 → 16:23:36 | **PASS** | `C1-1-sent.png`, `C1-2-progress.png`, `C1-3-conv-merge-card.png` | Sent `"存储格式改一下：每条链接加上添加时间，旧数据自动升级"`. Task #3 finished in ~1m 42s (26 tests pass). Verified `合并前注意` (stop server & back up `read-later.db` before merging) appeared in **every** Merge location: Board right rail, Task panel `对话` tab, Task panel `合并` tab, Conversation inline card, and Conversation sticky bottom bar. |
| **C2** | 16:23:54 → 16:24:40 | **PASS (partial: no lock file)** | `C2-1-diff-open.png`, `C2-2-diff-jump.png`, `C2-3-diff-wide.png` | Opened Diff via `改动` on Board Ready card. File list with `+`/`-` counts appeared first (`改动了 4 个文件 +116 -29`); clicking `test/store.test.js` jumped straight to that file in one click; long lines wrapped cleanly and stayed readable in both default and widened (`加宽`) drawer widths. Lock-file folding could not be exercised because the no-framework Bun project has no lock file. |
| **C3** | 16:25:17 → 16:31:17 | **PASS** | `C3-1-merged.png`, `C3-2-after-5min.png` | Merged Task #3 from Board at 16:25:17, waited 6 minutes (until 16:31:17). Still `任务 3` / `已完成 3`, zero unasked-for Tasks created. |
| **D1** | 16:27:09 | **PASS** | *(terminal process check)* | Checked 1m 52s after Task #3 merged. Only Yggdrasill server (`bun`), headless Chrome (`.browser`), and coordinator (`claude-agent-acp` / `claude` / `claude2codex`) in `~/projects/dogfood-runs/s/read-later` were running. Zero processes from any Task checkout or sandbox; `~/projects/dogfood-runs/data/s/sandboxes` had no leftover checkout directories. |
| **D2** | 16:31:20 → 16:31:35 | **PASS** | `D2-1-settings-agents.png`, `D2-2-settings-agents-expanded.png`, `D2-3-settings-agents-settled.png` | Opened `设置 → Agent`. The 5 unchecked agents appeared as one collapsed line `▸ 未能检查（5）` (and unavailable ones as `▸ 不可用（2）`). |

---

## Waits Over 30 Seconds

| When | Duration | What I was waiting for |
| --- | --- | --- |
| 16:08:42 → 16:11:06 | ~2m 24s | A1/A2: Deliberate 2-minute look-away after sending first request; coordinator posted question card within ~1 min (`16:09` timestamp in conversation). |
| 16:11:21 → 16:12:13 | ~52s | A2: Replying `"可以"` on the question card until Task #1 started and Board populated. |
| 16:12:13 → 16:13:17 | ~1m 04s | Task #1 execution + review until Ready (`就绪`) (~2m total from reply). |
| 16:16:07 → 16:21:18 | **~5m 11s** | B1/B2/B3: Task #2 implementing all three folded requests (title fetch + tags + Markdown export) + review until Ready. Felt longest because Board gave zero elapsed time or live progress feedback. |
| 16:21:54 → 16:23:36 | ~1m 42s | C1: Task #3 implementing `addedAt` schema migration + review until Ready. |
| 16:25:17 → 16:31:17 | 6m 00s | C3: Required 5-minute post-merge quiet wait. |

---

## Pre-Merge Note Audit (`合并前注意`)

Checked every place that offers Merge across Tasks #1, #2, and #3:

- **Board right rail (`可合并` card)**: Present on #1 (`B0-feature-card.png`), #2 (`B3-ready-check.png`), #3 (`C1-2-progress.png`).
- **Task panel → `对话` tab (`可以合并` card)**: Present on #1 (`A4-task1-panel-merge-note.png`), #3 (`C1-3-conv-merge-card.png`).
- **Task panel → `合并` tab**: Present on #1, #2, #3 (verified in DOM & visually; screenshots of this tab were omitted because the tab displays the Git commit author's email address). Note: it sits below the fold and requires scrolling to see.
- **Conversation view → inline Task card & sticky bottom ready bar**: Present in both places on #3 (`C1-3-conv-merge-card.png`).

---

## D1 Process Listing (16:27:09 CST — 1m 52s after Task #3 merged)

Processes whose `cwd` or command matched `~/projects/dogfood-runs/{s,data/s,.app}` or `read-later`:

- **Yggdrasill server** (`cwd: ~/projects/dogfood-runs/.app`):
  - `PID 77582`: `bun run start`
  - `PID 77583`: `/bin/bash -c bun run --filter @ygg/web build && bun run apps/server/src/index.ts`
  - `PID 77591`: `bun run apps/server/src/index.ts`
- **Playwright headless Chrome** (`--user-data-dir=~/projects/dogfood-runs/s/.browser`):
  - `PID 75963` + Chrome GPU/network/renderer helper processes
- **Live project coordinator** (`cwd: ~/projects/dogfood-runs/s/read-later`):
  - `PID 77817`: `npm exec @agentclientprotocol/claude-agent-acp@0.114.0`
  - `PID 77865`: `node ~/.npm/_npx/.../claude-agent-acp`
  - `PID 77867`: `~/.npm-global/bin/claude --output-format stream-json ...`
  - `PID 77881`, `PID 77986`: `npm exec claude2codex` / `node .../claude2codex` (user MCP server under coordinator)
- **Task checkout / sandbox processes**: **None** (`~/projects/dogfood-runs/data/s/sandboxes` contained only one empty lock file, zero checkout dirs, zero worker processes).

---

## Findings (Ordered by Severity / User Pain)

### 1. [Blocker] Single-character `*TOKEN*` env vars poison the secret redactor and break all ACP sessions (`Invalid ACP session ID`), with contradictory green UI status
- **What I did**: Started the server normally (`YGG_NO_FOLDER_PICKER=1 YGG_DATA_DIR=~/projects/dogfood-runs/data/s YGG_PORT=4615 bun run start`), configured Claude Code + Sonnet 5.6 (which passed Settings probe checks cleanly), and sent A1 from the Board (`16:04:32`). Then retried via `重试` and also switched the model input to `claude-sonnet-5-6` and clicked `立即启动`.
- **What I saw**: Every attempt crashed after ~8s with `主 Agent 未运行 / Invalid ACP session ID / 1 条消息正在等待主 Agent。` (`A1-working.png`, `A1-retry.png`, `A1-started.png`). Worse, the bottom bar simultaneously showed a green dot `● 已发给主 Agent` while the top pill and right rail showed red `出错` / `主 Agent 未运行`. Root cause in the inherited shell environment: a boolean flag env var `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` matched `looksLikeCredential()` because its name contains `TOKEN`, so `"1"` was added to the secret redactor, which redacted every `"1"` in the ACP session UUID and threw `"Invalid ACP session ID"`.
- **What I expected**: Short/boolean non-secret env vars (like `0`, `1`, `true`, `false`) should never be treated as secret strings to redact; startup failures should show an actionable message; and the bottom composer status should never show a green `已发给主 Agent` indicator when the coordinator is in an error state.

### 2. [High — Fails B2] Board `进行中` count disagrees with Sidebar `进行中` count and duplicates the same Task in the right rail
- **What I did**: Compared the left sidebar's `进行中` count with the Board's `进行中` count while Task #1 (`A2-task-started.png`) and Task #2 (`B2-working-clean.png`, `B2-viewport-900x700.png`) were running.
- **What I saw**: Sidebar showed `进行中 1` (1 running Task), while the Board top pill showed **`进行中 4`** during Task #1 and **`进行中 6`** during Task #2 — using the exact same label `进行中` with no unit. The right rail (`需要关注`) also stacked **6 separate `进行中` cards**, all pointing to the exact same `#2 添加链接时自动抓取网页标题`.
- **What I expected**: Both the sidebar and the Board's Working count should agree on how many Tasks are working (or clearly distinguish features vs Tasks), and the right rail shouldn't flood the user with 6 duplicate rows for 1 running Task.

### 3. [Medium] No elapsed timer or live activity on the Board during long Task runs
- **What I did**: Stayed in Board mode while Task #2 implemented three features over 5+ minutes (`16:16:07`–`16:21:18`, `B2-working-clean.png`, `B3-check.png`).
- **What I saw**: Only static blue `进行中` rows with a spinner icon — no elapsed duration, no current step/tool, and no indication whether the worker was making progress or hung. (In contrast, Conversation mode showed `1 分 5 秒` next to a running Task in `A3-2-conv.png`.)
- **What I expected**: As an impatient user staying in Board mode, seeing at least the elapsed time (and a short live status line) on the running Task so a 5-minute wait doesn't feel frozen.

### 4. [Medium] Untranslated English strings throughout the Chinese interface
- **What I did**: Used the app entirely in Chinese (`zh-CN`) across setup, Board, Conversation, Task panel, Diff, and Merge flows.
- **What I saw**: Multiple English strings surfaced in the Chinese UI:
  - Git diffstat on every Ready card (`B0-feature-card.png`, `B3-ready-check.png`, `C1-2-progress.png`) and Merge tab: `10 files changed, 432 insertions(+)`, `11 files changed, 543 insertions(+), 28 deletions(-)`, `4 files changed, 116 insertions(+), 29 deletions(-)`.
  - Task panel event card (`C1-3-conv-merge-card.png`): `WORKER 已完成 · 等待集成`.
  - Conversation sender label (`A3-2-conv.png`, `C1-3-conv-merge-card.png`): `主 AGENT` (all-caps English) vs `主 Agent` elsewhere.
  - Board toolbar (`A2-task-started.png` et al.): `HEAD`.
  - Task execution log (`A4-task1-panel-merge-note.png`): `有效模式：自主（bypassPermissions）`.
  - Add Project dialog placeholder (`00b-add-project.png`): `/path/to/your/project`.
  - Coordinator prose frequently used English `Merge` (`通过后你点 Merge 合入`) while the actual button is `合并`.
- **What I expected**: Consistent Chinese copy in the Chinese UI (especially diffstats like `改动 10 个文件，+432 -0`, `Worker` / `执行者` consistency, and matching button names).

### 5. [Medium] Folded follow-up requests leave the Task title stale and Board feature status briefly inconsistent
- **What I did**: After starting Task #2 (`标题自动抓取，别让我手填`), immediately sent `"加标签"` and `"导出成 markdown"` (`B1-2-three-sent.png`, `B1-3-tasks-state.png`).
- **What I saw**: Although the coordinator smartly folded all three into Task #2, Task #2's title stayed `添加链接时自动抓取网页标题` everywhere (sidebar, right rail, Ready card) — hiding that tags and Markdown export were inside it until reading the commit message. Also, initially `标签` and `导出 Markdown` sat under `已规划 3` (not marked in-progress) while only `保存链接` was `进行中 1`; once the worker edited shared files, all 6 features flipped to `进行中 6` (even untouched features like `标记已读` and `删除链接`).
- **What I expected**: When scope is added to a running Task, its title should reflect the expanded scope, and only the features actually being changed should light up as in-progress.

### 6. [Low-Medium] Ambiguous `项` counter (`6 项 · 10 项未验证`) and transient post-merge stale/untested flicker
- **What I did**: Observed the `稍后读` branch subtitle on the Board after merging Task #2 (`C1-1-sent.png`) and Task #3 (`C3-1-merged.png`, `C3-2-after-5min.png`).
- **What I saw**:
  - The branch node read `6 项 · 1 项已过期 · 7 项未验证` and later `6 项 · 10 项未验证` — using the same word `项` for 6 features and 10 test examples, which reads like a math bug ("10 out of 6 unverified").
  - Right after merging Task #3 (`C3-1-merged.png`, when `上次运行已完成 · 1097784 · 26 条结果` was already shown), `标签` reverted from green to grey (`1 项没测`) and `保存链接` stayed amber (`1 项已过期`), only quietly settling to all-green minutes later (`C3-2-after-5min.png`).
- **What I expected**: Clear units (e.g. `6 个功能 · 10 个样例未验证`) and immediate post-merge green status once the merge test run has already completed.

### 7. [Low-Medium] Board SVG truncation/clipping and Task Merge tab layout polish
- **What I did**: Viewed the Board tree at 1440×900 (`B1-2-three-sent.png`, `B2-working-clean.png`, `C3-2-after-5min.png`) and opened the Task panel → `合并` tab.
- **What I saw**:
  - `导出 Markdown` truncated to `导出 Ma…` on the 1440×900 SVG tree despite huge blank canvas space to its right (ironically, at 900×700 in `B2-viewport-900x700.png` it rendered in full!).
  - When selecting the `稍后读` branch node (`B1-2-three-sent.png`), its 2-line subtitle `4 项 · 1 项没测 · 4 项未验证` overflowed past the bottom border of the blue selection box.
  - On the Task panel → `合并` tab, the 40-char `候选 SHA` wrapped clumsily across two lines (36 chars + 4 orphan chars), and both `合并前注意` and the `合并` button were pushed below the fold requiring vertical scrolling.
- **What I expected**: Feature names shouldn't truncate when half the canvas is empty, selection borders should contain their labels, and `合并前注意` + `合并` should be visible without hunting below the fold.

### 8. [Low] Inconsistent Diff button label (`改动` vs `差异`) and Conversation-centric spatial phrasing on the Board
- **What I did**: Used Ready cards on the Board vs inside the Task panel, and read coordinator messages in the Board bottom strip (`A2-after-2min.png`, `B0-feature-card.png`, `A4-task1-panel-merge-note.png`).
- **What I saw**: The Diff button is labeled `改动` on the Board Ready card, but `差异` in the Task panel tab and Task card. Also, the coordinator told me `"我在上面的卡片里给了推荐方案"` while on the Board the question card is on the right rail (`需要关注`), not above.
- **What I expected**: One consistent Chinese term for Diff across the whole UI, and layout-neutral phrasing from the coordinator.

### 9. [Low] Repeated `404 (Not Found)` console errors before Board exists & redundant ~7s agent re-probe on every Settings open
- **What I did**: Watched browser console errors during A1/A2 and re-opened `设置 → Agent` for D2 (`D2-1-settings-agents.png`).
- **What I saw**: Over a dozen `404 (Not Found)` console errors accumulated while the project had no Board yet. Re-opening Settings immediately re-probed all 10 agents (`正在检查 10 项…`, ~7s) even though they had already been checked. Also, the Worker pool `<select>` listed all 10 agents (including the 5 `未能检查` ones), whereas the Coordinator `<select>` only listed the 5 ready agents.
- **What I expected**: Empty Board state shouldn't emit recurring HTTP 404s; Settings should show cached check results until the user clicks `全部重新检查`; and unchecked agents shouldn't silently appear as normal choices in the Worker dropdown while hidden from the Coordinator dropdown.

---

## After the run (Claude, 2027-01-01)

- **A1:** fixed on the server. Values such as `1` or `true` in a variable named like a credential are no longer hidden; with a test. The line above the composer no longer shows a green "sent" when the coordinator isn't running.
- **B2:** the rail shows one entry per working Task with its features, and the filter row is labelled "功能". Checked with tests and in the demo at 1440×900 (one Task on six features), not in a second live run.
- **B3** did not occur: no worker asked anything. It is covered by web tests only.
- **Findings 3, 5, 6 (second half) and 9** are in the change `second-trial` or in `openspec/ideas.md`. The English texts, the units, the cut names and the Merge tab are fixed.
