# Antigravity Acceptance Dogfood Report (Steps 1–7)

- **Run window:** `2027-01-01 16:37:53` – `17:02:05` CST (~24 minutes)
- **Product:** `~/projects/dogfood-runs/.app` (clone of `main`), port `4616`, fresh data dir `~/projects/dogfood-runs/data/g`, `YGG_NO_FOLDER_PICKER=1`
- **Sanitized server environment:** Unset all `GEMINI*`, `GOOGLE*`, `AGY*`, `T3*`, `SSH_CONNECTION`, `BROWSER`; `~/.gemini/bin` removed from `PATH` (`which agy` not found)
- **Browser:** Headless Chrome via Playwright, isolated profile `~/projects/dogfood-runs/g/.browser`, `1440×900`, `zh-CN`
- **Project:** `~/projects/dogfood-runs/g/countdown` (new empty folder initialized via UI → plain single-file `index.html` countdown page, no framework)
- **Models used:** Antigravity `Gemini Neon` (`gemini-4-neon`); in Step 6 Claude Code `Sonnet 5.6` (`sonnet`) for the other role (never Claude Code default)
- **Screenshots folder:** `~/projects/dogfood-runs/g/shots/`

---

## Step-by-Step Results

| Step | Time (CST) | Duration | Result | Screenshots | Summary |
| --- | --- | --- | --- | --- | --- |
| **1. Settings → Agents** | `16:38:45`–`16:38:59` | 14s (2.3s check) | **PASS** | `step1-settings-agent.png`, `step1-antigravity-models.png`, `step1-profiles-tab.png` | `Antigravity (Gemini)` detected as `已登录` with 8 models (default `Gemini Neon`) even though `agy` is not on `PATH`. |
| **2. Coordinator + default worker** | `16:39:56`–`16:40:00` | 4s | **PASS** | `step2-after-model.png`, `step2-after-save.png` | Selected `Antigravity (Gemini)` + `Gemini Neon` and saved defaults; `Worker 池` auto-populated with `Antigravity (Gemini)` + `Gemini Neon` (`已登录`), with no "ask before acting" warning. |
| **3. Chinese request with open point → question card → autonomous Task** | `16:40:44`–`16:44:34` | 3m50s | **FAIL** | `step3-working.png`, `step3-approval-get-board.png`, `step3-question-card.png`, `step3-task-running.png`, `step3-task-panel.png` | Question card appeared and Task #1 started with the Antigravity worker running without approvals, **but** the Antigravity coordinator prompted for **6 manual approvals** (`get_board`, `inspect`, `list_profiles`, `ask_question`, `apply_board_changes`, `create_task`) before the task even started. |
| **4. Restart server mid-Task** | `16:44:58`–`16:48:46` | 3m48s | **PASS** *(caveats)* | `step4-after-restart.png`, `step4-task-bottom.png`, `step4-after-continue.png` | Stopped server at ~26s of Task #1 and restarted (`16:45:28`). Browser auto-reconnected; Task #1 showed `已中断` + English banner `Worker turn interrupted by a server restart`, with only `取消`/`丢弃` buttons (no Resume button). Sending `请继续完成这个任务。` in Task #1's input **did allow continuing**: it printed `空闲: Context could not be restored. 有效模式：--dangerously-skip-permissions` (known limitation), kept the worktree, built & self-verified `index.html`, set the commit message, and entered `审查中`. |
| **5. Ready, checks, review, commit message, Merge** | `16:48:46`–`16:51:30` | 2m44s | **FAIL** *(partial)* | `step5-ready.png`, `step5-checks.png`, `step5-merged.png` | Coordinator review succeeded, commit message was clean English (`Add single-file project launch countdown page`), and Merge produced 1 commit (`55d6aaa`) matching repo git author name & email. **However**, board automated checks did not run (`检查不可用: 看板尚未配置检查命令`; `回退检查（仅供参考）已跳过`, requiring `确认无检查合并`), and coordinator review demanded **6 more manual MCP approvals** (`get_task_diff`, `get_board`, `inspect`, `upsert_feature`, `approve_candidate`, `get_task`) plus **1 post-merge approval** (`get_board`). |
| **6. Cross-provider pairs (Claude Code `Sonnet 5.6` ↔ Antigravity `Gemini Neon`)** | `16:51:49`–`17:01:15` | 9m26s | **PASS** *(friction in 6b)* | `step6a-claude-models.png`, `step6a-config.png`, `step6a-config-saved.png`, `step6a-claude-coord-agy-worker.png`, `step6a-merged.png`, `step6b-config-saved.png`, `step6b-agy-coord-claude-worker.png`, `step6b-claude-worker-panel.png`, `step6b-merged.png`, `step6-result-page.png` | **6a** (Claude Code `Sonnet 5.6` coord + Antigravity `Gemini Neon` worker): worked cleanly in ~2m03s with **0 approvals** (`86437b6 Add bottom page footer text to countdown page`). **6b** (Antigravity `Gemini Neon` coord + Claude Code `Sonnet 5.6` worker): worked in ~1m43s (`b18bb72 Append countdown suffix to page title`, 0 worker approvals), **but** Antigravity coordinator again demanded **8 manual MCP approvals**. Final `index.html` verified in headless Chrome (`step6-result-page.png`). |
| **7. Leftover processes & `~/.gemini` hash audit** | `17:02:05` | <10s | **FAIL** *(config hash)* | *(CLI audit below)* | **Processes PASS:** 0 processes left from this run (`port 4616` free; no `agy`, server, or Playwright processes). **`~/.gemini` hashes:** `settings.json`, `antigravity-cli/settings.json` (absent), and `GEMINI.md` unchanged, **but** `~/.gemini/config` hash changed (`~/.gemini/config/remote_plugin_sync_state.json`, mtime `16:54:52`). Likely written by host's pre-existing `Antigravity.app` (no Yggdrasill Antigravity process was running at `16:54:52`), but flagged for verification. |

---

## Waits Over 30 Seconds

1. **Step 4 continuation — Antigravity worker Task #1 (`16:46:11` → `16:48:39`, 2m28s):** Initial ~13s before status flipped from `已中断` to `进行中`, followed by ~2m15s implementing `index.html` and running 3-timezone verification scripts.
2. **Step 5 review — Antigravity coordinator Task #1 (`16:49:42` → `16:50:37`, 55s):** Included a 29s silent `思考中…` wait between approving `inspect` (`16:49:45`) and the next prompt `upsert_feature` (`16:50:14`).
3. **Step 6a — Antigravity worker Task #2 (`16:55:21` → `16:56:52`, 1m31s):** Took 91s for a single-line footer edit (for comparison, Claude Code `Sonnet 5.6` worker completed a comparable 2-line `<title>` edit in Task #3 in **~25s**).
4. **Step 6b — Antigravity coordinator dispatch (`16:59:01` → `16:59:50`, 49s):** Spread across 4 approval interruptions (`get_board`, `list_profiles`, `upsert_feature`, `create_task`); by contrast, Claude Code `Sonnet 5.6` coordinator dispatched Task #2 in **22s** with 0 approvals.

---

## Approvals Requested During the Run (21 Total — All From Antigravity Coordinator)

Every approval was rendered as `需要审批 | 执行命令 | MCP Tool <name>` with only `允许一次` / `拒绝一次` (no "Always allow"):

- **Step 3 (6 approvals):**
  1. `16:41:08` — `MCP Tool get_board`
  2. `16:41:27` — `MCP Tool inspect`
  3. `16:41:42` — `MCP Tool list_profiles`
  4. `16:42:09` — `MCP Tool ask_question`
  5. `16:43:38` — `MCP Tool apply_board_changes`
  6. `16:44:06` — `MCP Tool create_task`
- **Step 5 Review + Post-Merge (7 approvals):**
  7. `16:49:42` — `MCP Tool get_task_diff`
  8. `16:49:44` — `MCP Tool get_board`
  9. `16:49:45` — `MCP Tool inspect`
  10. `16:50:14` — `MCP Tool upsert_feature`
  11. `16:50:16` — `MCP Tool approve_candidate`
  12. `16:50:30` — `MCP Tool get_task`
  13. `16:51:49` — `MCP Tool get_board` (post-merge background wake-up; blocked switching settings until manually stopped)
- **Step 6a (Claude Code coordinator + Antigravity worker):** **0 approvals**
- **Step 6b (Antigravity coordinator + Claude Code worker — 8 approvals):**
  14. `16:59:25` — `MCP Tool get_board`
  15. `16:59:27` — `MCP Tool list_profiles`
  16. `16:59:44` — `MCP Tool upsert_feature`
  17. `16:59:48` — `MCP Tool create_task`
  18. `17:00:15` — `MCP Tool get_task_diff`
  19. `17:00:16` — `MCP Tool get_board`
  20. `17:00:27` — `MCP Tool approve_candidate`
  21. `17:00:28` — `MCP Tool upsert_feature`

---

## Step 7 Audit Details

### Process Check (after stopping browser & server at `17:02:05`)
- Port `4616`: **free**
- Leftover processes from this run (`agy`, `antigravity-cli`, `~/projects/dogfood-runs/.app`, `data/g`, `.browser`, `playwright`, `driver.py`): **0**
- Pre-existing unrelated processes on the host matching `agy`/`antigravity`/`claude`/`yggdrasill` (all running prior to this run except an unrelated T3 thread bun helper):
  - `PID 1526`: `/Applications/T3 Code (Beta).app/...` (uptime `2d 6h+`)
  - `PID 47319, 47329, 47332, 47339, 47489, 47490` (parent `47309`): `/Applications/Antigravity.app/...` (uptime `3h+`)
  - `PID 72287`: `Cursor Helper (Plugin): extension-host (user) yggdrasill` (uptime `15h+`)
  - `PID 83101, 83103`: parent T3 Claude session (`claude --model=claude-opus-5-6 ...`, uptime `1h38m`)
  - `PID 86398`: this test runner's own T3 `antigravity acp` harness (`~/.t3/tools/antigravity-acp/...`, uptime `25m`)
  - `PID 91774`: unrelated T3 worktree preview server (`~/.t3/worktrees/yggdrasill/...`)

### `~/.gemini` Hash Comparison (Before `16:37` vs. After `17:02`)

| Path | Before SHA-256 | After SHA-256 | Status |
| --- | --- | --- | --- |
| `~/.gemini/settings.json` | `3d65be1bc8c8382995c7f5cc16c38ff431ec17321659f055080aedf060e026f9` | `3d65be1bc8c8382995c7f5cc16c38ff431ec17321659f055080aedf060e026f9` | Unchanged |
| `~/.gemini/antigravity-cli/settings.json` | *(missing)* | *(missing)* | Unchanged |
| `~/.gemini/GEMINI.md` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | Unchanged |
| `~/.gemini/config` (dir aggregate) | `164267991209acaa4547b5919ff4b1db9a280523d948c21cf5287dd3b9e99677` | `4974729a40b42850c73c439dc3c62280e55e9eae59660673b9ba0fbc750b7755` | **Changed** (`~/.gemini/config/remote_plugin_sync_state.json`, mtime `16:54:52`, sha256 `0831702c...`) |

---

## Findings (Ordered by User Pain)

### 1. [Critical] Antigravity coordinator prompts for manual approval on every single Yggdrasill MCP tool call (21 prompts vs. 0 for Claude Code)
- **What I did:** Used `Antigravity (Gemini) · Gemini Neon` as coordinator in Steps 3, 5, and 6b, and compared directly against `Claude Code · Sonnet 5.6` as coordinator in Step 6a.
- **What I saw:** Every internal Yggdrasill MCP call by the Antigravity coordinator (`get_board`, `inspect`, `list_profiles`, `ask_question`, `apply_board_changes`, `create_task`, `get_task_diff`, `upsert_feature`, `approve_candidate`, `get_task`) paused the run and popped `需要审批 | 执行命令 | MCP Tool <name>` with only `允许一次` / `拒绝一次` (`step3-approval-get-board.png`, `step4-after-continue.png`). It even asked approval to call `ask_question` and woke up after Merge to ask approval for `get_board`, leaving the coordinator stuck in `等待审批` and causing Settings changes to fail with `Coordinator is busy` (`step6a-config.png`). By contrast, Claude Code coordinator executed the exact same workflow with **0 approvals**.
- **What I expected:** Yggdrasill's own coordinator MCP tools should be auto-approved for Antigravity just like they are for Claude Code, with zero approval prompts during normal planning, question-asking, task creation, and review.

### 2. [High] Interrupted task after server restart has no "Continue / Resume" button and shows raw English error text
- **What I did:** Stopped and restarted the server mid-Task #1 (Step 4), then looked at Task #1 to continue it.
- **What I saw:** Task #1 changed to `已中断` (`需要你: 1`) with an English banner `Worker turn interrupted by a server restart`, and the only top action buttons were `取消` and `丢弃` (`step4-after-restart.png`, `step4-task-bottom.png`). There was no `继续` button or hint explaining that typing a message in `直接给此任务发消息…` resumes the task. Sending `请继续完成这个任务。` worked (printing the known `空闲: Context could not be restored. 有效模式：--dangerously-skip-permissions`), and worktree progress was preserved.
- **What I expected:** A localized Chinese interruption notice and an obvious `继续` (Continue) button so users do not mistakenly click `取消` or `丢弃`.

### 3. [High] Antigravity coordinator shows no live tool activity while working (unlike Claude Code)
- **What I did:** Watched the status bar and conversation thread while Antigravity coordinator vs. Claude Code coordinator planned and reviewed tasks.
- **What I saw:** Antigravity coordinator stayed silently on `思考中…` for 15–29s stretches and then abruptly jumped to `等待审批`, never showing `正在使用工具…` or which action it was taking. Claude Code coordinator visibly transitioned `正在启动…` → `思考中…` → `正在使用工具…` and completed reviews in ~6s.
- **What I expected:** Live tool-use status (`正在使用工具…` or brief activity) while Antigravity works so the user knows it has not hung.

### 4. [Medium] Antigravity worker thread is cluttered with raw temp-dir MCP paths, failed `instructions.md`, duplicate calls, and English/flag leaks (vs. Claude Code's clean Chinese UI)
- **What I did:** Opened the Task panel for Antigravity worker Task #1 (`step3-task-panel.png`, `step4-task-bottom.png`) and compared it side-by-side with Claude Code worker Task #3 (`step6b-claude-worker-panel.png`).
- **What I saw:**
  - Mode pill: Antigravity shows `模式: Autonomous (Antigravity)` (English), whereas Claude Code shows `模式: 自主` (Chinese).
  - Effective mode line: Antigravity prints `空闲: 有效模式：--dangerously-skip-permissions` (leaking a raw CLI flag), whereas Claude Code prints `空闲: 有效模式：自主（bypassPermissions）`.
  - Tool cards: Antigravity worker emits noisy cards like `File ../../../../../../../../../../private/var/folders/.../ygg-.../gemini/antigravity-cli/mcp/yggdrasill_.../get_board.json` (truncated with `展开完整命令`), a failing read of `instructions.md` (`失败`), `Run list_resources`, and duplicate `MCP Tool get_board` calls. Claude Code worker showed only 4 clean tool calls (`cat`, `ToolSearch`, `sed`, `set_commit_message`).
  - Speed: Antigravity worker took ~91s for a 1-line footer edit (Task #2) vs. ~25s for Claude Code on a 2-line title edit (Task #3).
- **What I expected:** Localized `自主` mode badge, clean human-readable tool names, and internal MCP schema/discovery file reads hidden or collapsed so Antigravity matches Claude Code's signal-to-noise ratio.

### 5. [Medium] Missing thinking/effort selector & truncated Antigravity model labels
- **What I did:** Opened Settings → `Agent` and expanded Antigravity's model combobox (`step1-antigravity-models.png`) and Claude Code's model combobox (`step6a-claude-models.png`).
- **What I saw:** Neither agent offers a thinking/reasoning-effort choice. In Antigravity's dropdown, longer model names are truncated (`Orchestrator (...`, `Orchestrator (Carb...`) because right-aligned raw IDs (`gemini-pro-orchestrator-neon`) consume over half the dropdown width.
- **What I expected:** Full readable model names (or wider dropdown / two-line items) and, where supported by the model, a thinking/effort control.

### 6. [Medium] Extensive untranslated English UI in Chinese mode
- **What I did:** Used the entire app in `中文` mode (Settings → `Agent`, `配置`, Task panel, error banners).
- **What I saw:**
  - The entire Settings → `配置` (Profiles) tab is in English (`Configure agent × endpoint/env × model profiles. Secret values are write-only.`, `+ New profile`, `Profile name is required.`, etc., `step1-profiles-tab.png`).
  - Error banner when saving settings during a busy coordinator: `Coordinator is busy` (`step6a-config.png`).
  - Task interruption & resume messages: `Worker turn interrupted by a server restart`, `Context could not be restored.`.
  - Task badge: `Autonomous (Antigravity)`.
  - Approval cards: `执行命令` + `MCP Tool <name>` (misleading label for MCP tools).
- **What I expected:** Consistent Chinese UI across all tabs, banners, badges, and prompts when language is set to `中文`.

### 7. [Medium] Step 5 automated board checks skipped (`检查不可用`) and `候选 SHA` clipped in Checks tab
- **What I did:** Waited for Task #1 to become Ready and opened the `检查` tab (`step5-checks.png`).
- **What I saw:** Because the plain HTML repository had no check command configured on the board, automated checks did not run (`检查不可用: 看板尚未配置检查命令`; `回退检查（仅供参考）已跳过`), forcing a `确认无检查合并` confirmation on every merge (Tasks #1, #2, #3). Also, the 40-char `候选 SHA` string overflowed and clipped past the right edge of the `检查不可用` card (`step5-checks.png`).
- **What I expected:** Either a lightweight check configured/run automatically when feasible (or clearer guidance), and `候选 SHA` wrapped or shortened so it never clips off-card.

### 8. [Medium] `~/.gemini/config` hash changed during the test window (`remote_plugin_sync_state.json`)
- **What I did:** Hashed `~/.gemini/settings.json`, `~/.gemini/config`, `~/.gemini/antigravity-cli/settings.json`, and `~/.gemini/GEMINI.md` before starting the server and after stopping it.
- **What I saw:** Three targets were identical, but `~/.gemini/config` changed due to `~/.gemini/config/remote_plugin_sync_state.json` being modified at `16:54:52`. Note that at `16:54:52` no Yggdrasill Antigravity coordinator or worker was running (stopped at `16:53:40`), while the host's pre-existing `Antigravity.app` (PID `47309`) was running — so this was likely background sync from `Antigravity.app`, but should be verified to ensure `agy` spawned by Yggdrasill never writes to `~/.gemini/config`.
- **What I expected:** Zero writes to `~/.gemini/*` from Yggdrasill's `agy` runs.

### 9. [Low] Worker 1 model reset to `Agent 默认` when saving simultaneous coordinator + worker provider switch
- **What I did:** In Step 6b, opened Settings → `Agent` → `当前项目`, changed coordinator from Claude Code to Antigravity + `Gemini Neon` AND changed Worker 1 from Antigravity to Claude Code + `Sonnet 5.6`, then clicked `保存` → `确认切换`.
- **What I saw:** The provider switch saved, but Worker 1's model silently reverted to `Agent 默认` (verified in screenshot before re-saving; I had to reopen Settings, select `Sonnet 5.6` again, and save a second time).
- **What I expected:** Both the coordinator switch and the Worker 1 model choice to persist in a single save.

### 10. [Low] Question card shows raw Markdown syntax, Q&A summary appears out of chronological order, and Worker pool auto-fill only shows after Save
- **What I did:** Viewed the question card (`step3-question-card.png`), answered it (`step3-task-running.png`), and configured defaults in Step 2 (`step2-after-model.png`, `step2-after-save.png`).
- **What I saw:**
  - Inside the `需要回复` question card, `**事件标题与目标日期**` and `` `index.html` `` rendered as literal asterisks and backticks instead of formatted Markdown.
  - Once answered, the `问：… — 答：…` summary remained *above* the coordinator's `16:42` message rather than in chronological order.
  - In Step 2, picking `Antigravity (Gemini)` + `Gemini Neon` left `Worker 池` showing `仅主 Agent — 当前允许池中未配置 Worker。` until after clicking `保存默认设置`, which briefly made it look like Antigravity hadn't been added as the first worker.
  - Both Antigravity and Claude Code coordinators posted two consecutive near-duplicate "Ready to merge" messages when a task became Ready.
- **What I expected:** Rendered Markdown in question cards, chronological Q&A placement, immediate preview of default worker auto-fill before saving, and a single Ready message.
