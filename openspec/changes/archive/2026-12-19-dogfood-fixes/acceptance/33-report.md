# UI acceptance 33: report

> **Run by a Claude worker (Opus 5.5) in place of Gemini**, which was out of quota. Same rules as a Gemini run: mouse and keyboard only, judged only by what the UI showed. API calls were used only for steps marked *(setup)* / *(verify)*.

Tested on a clean checkout of `main` at `c0f9782` (branch `t3/ui-acceptance-33`) in headless Google Chrome `159.0.8154.110` via Python Playwright (`uv run --with playwright`, `channel="chrome"`), at 1280×800 in the dark theme (plus 900×700 in D7). Bun `1.4.0`. No product code was changed.

**Summary: 8 PASS, 4 FAIL, 1 not testable.**
- FAIL: **L2**, **D4**, **D3**, **D2**. L2 is the serious one. D2 and D3 are small i18n leaks.
- Not testable: **D5**. Neither the demo stub nor this live run produced a table with line breaks or an `<id>` review summary.
- PASS: D1, D6, D7, L1, L3, L4, L5, L6.

Docker was **off** for the whole run (`docker.sock` missing). That is what blocked L2.

## Results (FAIL first)

| Step | Result | What was seen | Screenshots |
|---|---|---|---|
| L2 | **FAIL** | **No Task appeared in the 5 minutes after `用你推荐的，开始吧`.** The coordinator said the hidden acceptance tests were "now running twice on the empty repo", but the acceptance check line never appeared. It then took one `docker info` approval and stopped. Its last message asked the person to pick between "start Docker Desktop" and "skip the acceptance tests". From +82 s to the end of the window (and until I replied at 15:12:52), nothing was running. Sidebar `任务 0`, no live bar, no `需要你` marker. The only sign that it was waiting for me was the prose of the last message. See the timeline below. The first Task (`#1 实现书签 HTTP API 后端`) appeared at **15:13:08**, 16 s after I replied `先不用这套验收测试，直接派 worker 吧`. That is 10 min 23 s after "开始吧".<br>**Where an impatient user gives up:** at 15:04, when they read `请你二选一` right after they had already said "start". To go on they must either launch Docker Desktop, which they never planned to do, or give up the acceptance check. | `l2-t030s.png`, `l2-t060s.png`, `l2-approval-1.png`, `l2-t090s.png`, `l2-t120s.png`, `l2-t300s.png`, `l2-150841.png`, `l2c-151256.png` |
| D4 | **FAIL** | The quiet line is there and reads `正在 main 上跑隐藏验收测试 · 2 分钟` (EN: `Checking hidden acceptance tests on main · 2m`). After Stop the line stays. The Stop summary counts the check: `已停止。任务 #2、#7、#15、#32 和 1 项验收检查仍在运行。` / `Stopped. Tasks #2, #7, #15, #32 and 1 acceptance check keep running.` **But the time never goes up.** It read `2 分钟` at every 15 s sample for 135 s, and 15 s after Stop it still read `2 分钟`. Every other timer in the demo is frozen too (`Verify export snapshot checksums · 3 分 30 秒`), so this is probably the demo stub's fixed clock and not the line itself. By the UI alone the expected "the time goes up" did not happen. The time does jump on some actions: after clicking Merge on #1 the line read `3 分 2 秒`. Compare L3, where the live Task timer did tick every few seconds. | `d4-zh-before-stop.png`, `d4-zh-time-up.png`, `d4-zh-after-stop.png`, `d4-zh-after-stop-15s.png`, `d4-en-*.png` |
| D3 | **FAIL** (minor) | Clicking `合并` on `#19 Add empty-query lookup tests` puts the plain notice where Merge was, on all four surfaces: the row (`正在重建` · `第 2 次尝试`), the Ready card in the Task panel Thread (Merge disabled), the Merge tab and the Board rail. The notice reads `正在重建并重测` / `上次检查后 main 分支已有新提交，正在重建并重新测试；就绪后再点击“合并”。` In English: `main moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.` **However**, right under the Ready card, the zh Task panel Thread shows an English event: `The target branch moved. Rebuilding and retesting on the new target.` The Ready card header also still says `可以合并` (ready to merge) while the Task is rebuilding. | `d3-zh-conv-row.png`, `d3-zh-panel-thread.png`, `d3-zh-panel-thread-event.png`, `d3-zh-panel-merge.png`, `d3-zh-board-rail.png`, `d3-zh-board-rail-l0.png` |
| D2 | **FAIL** (minor) | Almost all Board chrome is Chinese: the HUD, filters including the `更多` dropdown, the `分支树 / 关系图` views, the `全部 / 需关注` lenses, the rail at L0 (`需要关注`, `可合并`, `任务 #n`, `就绪 · 合并被拒绝`, `你的指令 · 2`, `基准落后 2 个提交`), L1 (`Records`), L2 (`Record lookup`: `待重检`, `询问 Agent`, `运行测试`, `等你处理`, `也影响`, `接下来检查`) and L3 (the sample: `示例`, `输入`, `输出`, `运行历史`). The empty Board screen is Chinese too (`New Project (Empty) 暂无看板`, `起草看板`, `刷新`). Agent-written feature names and descriptions stay in English as written. **English chrome left:** when the rail shows a Task's `对话` tab, the tool-call card reads `completed` and `Output` (the Task panel shows the same). **Unsure, possibly data:** the L0 `进行中` row reads `Search by record ID · 正在处理 · Task #2: Improve the help text`. The approval options on `#34` read `No, and tell Codex what to do differently` and `Yes, and don't ask again…`, next to a Chinese `允许一次`. Those option labels probably come from the agent. | `d2-zh-board-l0.png`, `d2-zh-filters-more.png`, `d2-zh-graph.png`, `d2-zh-lens-attention.png`, `d2-zh-l1-records.png`, `d2-zh-l2-lookup.png`, `d2-zh-l3-example.png`, `d2-zh-empty-board.png`, `d2-zh-l0-rail-inprogress.png`, `d2-zh-board-rail-task-thread-english-tool.png` |
| D5 | **NOT TESTABLE** | The demo stub has no coordinator message with a table and no review summary with `<id>`. I checked the whole conversation and the Thread of all 35 Tasks: zero `<table>`, zero literal `<br`, zero `&lt;`. The live run had no such message either. The L1 reply used lists and no table, and the review summary contained `{error}` but no `<id>`. No literal `<br>` or `&lt;` appeared anywhere in the live run. To test D5 the stub needs a seeded message. | — |
| D1 | PASS | (zh) Clicked `合并` on `#1 Search by record ID`. The refusal is Chinese everywhere and says what to do: `项目文件夹中有本地文件 .DS_Store。把这些文件移出项目文件夹后，再点一次合并。` It shows on the conversation row (`已就绪 · 合并被拒绝`), the `可以合并` Ready card in the Task panel Thread, the Task panel `合并` tab, the Board rail (Task view, and L0 `可合并` → `任务 #1`) and a new `合并被拒绝` card (`候选提交 ddddddd` · `打开合并`). The earlier seeded refusal reads `项目文件夹在 src/records.ts 有本地改动。提交或移走这些改动后，再点一次合并。` No English sentence appeared in any of these places. | `d1-zh-conv-row.png`, `d1-zh-refused-card.png`, `d1-zh-panel-thread.png`, `d1-zh-panel-merge.png`, `d1-zh-board-rail.png`, `d1-zh-board-rail-l0.png` |
| D6 | PASS | `/?demo=m8`. D1: `The checkout has local files in .DS_Store. Move these files out of the checkout, then click Merge again.` on the row, the Ready card, the Merge tab, the Board rail and the `MERGE REFUSED` card. D3: `main moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.` on all four surfaces. D4: see D4 (same frozen time). A scan of the EN conversation and Board found no Chinese characters. | `d1-en-*.png`, `d3-en-*.png`, `d4-en-*.png` |
| D7 | PASS | Typing `#2 加上快捷键` shows the chip `→ #2 · Improve the help text` with `发给主 Agent`. Clicking that switches the chip to `→ 主 Agent` with `发给 #2`. `改派` on the queued `#2 Include the keyboard shortcut.` opens a selector with `主 Agent` first and preselected (25 options), plus `移动`. `你的指令 · 2` shows on the `#1` Ready card, the Merge tab and the Board rail. There is no page scroll with the Task panel open, at 1280×800 (`scrollHeight 800 = clientHeight 800`, width 1280 = 1280, wheel leaves `scrollY 0`) or at 900×700 (700 = 700, 900 = 900). Zero console errors on load in EN and ZH. | `d7-zh-chip.png`, `d7-zh-chip-coordinator.png`, `d7-zh-reassign-open.png`, `d7-1280x800-panel.png`, `d7-900x700-panel.png` |
| L1 | PASS | Sent exactly `照着 SPEC.md 把后端做出来`. The turn ended in **~26 s** with `任务 0`, the Board still empty (`ygg-accept-33-repo 暂无看板`) and no acceptance line. The reply proposes a stack with two alternatives, a storage choice, how it will settle what the SPEC leaves open, and how the work is split. It recommends an option for each and asks before acting. Full reply below. | `l1-before-send.png`, `l1-reply.png`, `l1-board-check.png` |
| L3 | PASS | At 15:13:09, while `#1` was `执行中` and the coordinator was `思考中…`, one click on `停止` gave `已停止。任务 #1 仍在运行。` and `下一条消息会启动主 Agent。`, and `#1` kept running. I asked `你冻结的验收测试现在是什么状态？`. The coordinator answered without asking for an ID: version 1 is stuck in `infra_error` ("Could not write or run the acceptance package"), no baseline run happened, the package has no live version and is not attached to any Task, and `#1` is only gated by `npm test` and review. Odd point: it then said `#1` "didn't wait for the acceptance tests" and asked me to choose between the two options again. The Stop had cut the turn in which it handled my choice, so it did not seem to know it had dispatched `#1` itself. | `l3-before-stop.png`, `l3-after-stop.png`, `l3-reply.png` |
| L4 | PASS | *(setup)* With `#1` Ready, I appended a line to `README.md`, which `#1` changes, and added an untracked `.DS_Store`. Clicking `合并` on the Merge tab refused at once: `合并被拒绝` / `项目文件夹在 README.md 有本地改动。提交或移走这些改动后，再点一次合并。` It names only `README.md`, not `.DS_Store`. The same text shows on the row (`已就绪 · 合并被拒绝`), the Merge tab, the Board rail (`可合并` → `任务 #1`) and a `合并被拒绝` card. | `l4-merge-tab-before.png`, `l4-refused-merge-tab.png`, `l4-refused-conv-row.png`, `l4-refused-card.png`, `l4-refused-board-rail.png` |
| L5 | PASS | *(setup)* Ran `git checkout -- README.md`. Clicking `合并` again merged within ~1.5 s with no rebuild notice. The row reads `已合并`, the sidebar reads `已完成 1`, and `main` is at `dbeb343 ygg integration: task #1`. *(verify)* `.DS_Store` was still there, untracked and unchanged (sha1 `11f6ad8e…` before and after). | `l5-after-merge.png`, `l5-merged.png` |
| L6 | PASS | *(setup)* Killed only this run's processes: server `83028` and its agent children (`claude-agent-acp`, `claude`, `claude2codex` MCP), and vite preview `81092` and its children. Ports 4497 and 4498 are free, and no process mentions `ygg-accept-33`. Deleted `~/projects/ygg-accept-33-data` and `~/projects/ygg-accept-33-repo`, including the worker worktree inside `.git`. Left behind, on purpose: the Claude CLI wrote session transcripts for this run to `~/.claude/projects/-Users-kwang-projects-ygg-accept-33-repo*`. `~/.claude` is off-limits, so I did not delete them. | — |

## L1: the coordinator's reply (verbatim, ~26 s)

> 我已经看过 SPEC.md：要做的是一个书签 HTTP JSON API，共 3 个接口，外加 url 校验。仓库里现在只有 README 和 SPEC，还没有代码，也还没有 Board。技术栈和存储方式定下来以后不太好改，所以开工前想先跟你确认方案。
>
> **我的建议**
>
> - **技术栈：** Node.js + TypeScript + Fastify，测试用 Vitest，配合 Fastify 自带的 `inject`，不用真的起端口就能测请求。
>   - 备选 A：Python + FastAPI + pytest。
>   - 备选 B：Go 标准库 `net/http`。
> - **存储：** 先存在内存里，进程重启后数据会丢。存储逻辑单独放在一个接口后面，以后换成 SQLite 只需要改这一层。如果你要求数据能长期保存，可以一开始就用 SQLite。
> - **SPEC 没写清楚的地方，我打算这样处理：**
>   - `id` 用 UUID。
>   - `createdAt` 用 ISO 8601 格式的时间字符串。
>   - 没填 `title` 时返回 `null`；没填 `tags` 时返回空数组 `[]`。
>   - 只接受 `http` 和 `https` 开头的绝对地址，其他的 url 一律返回 400。
>   - `title` 或 `tags` 类型不对，也返回 400。
>   - 按 tag 筛选时大小写要完全一致，不做额外处理。
>   - 列表返回一个 JSON 数组，不包一层对象。
> - **任务拆分：** 接口很少，由一个 worker 一次做完：搭项目、实现 3 个接口、写测试。验收测试我会先私下准备好，覆盖 SPEC 里的 4 条行为，然后再派任务。
>
> 请回复“按建议做”，或者告诉你想改哪一项（技术栈、存储方式、上面的哪条处理规则）。你确认之后，我再建 Board 和任务。

## L2: timeline (local time, 2026-12-19)

| Time | What the screen showed |
|---|---|
| 15:02:45 | Sent `用你推荐的，开始吧`. |
| 15:02:50 – 15:03:56 | Live bar alternated between `思考中…` and `正在使用工具…`, with `停止`. Sidebar `任务 0`. |
| ~15:03 | Coordinator message: Board built (3 features, test command `npm test`). 8 hidden acceptance tests submitted, "现在正在空仓库上跑两遍，确认它们在还没有代码时全部失败". **No acceptance check line appeared in the live bar at any point.** |
| 15:04:01 (+76 s) | Approval card `1 项待处理 · 主 Agent · 执行命令 · 需要审批`: `docker info --format '{{.ServerVersion}}' 2>&1 \| head -3; docker image inspect node:22 --format '{{.Id}}' 2>&1 \| head -2`. Live bar `等待审批 · 停止 · 1 项需要你`. The card does not say why the command is needed. You can only guess it from the message above, which mentions the acceptance run. **Purpose: partly clear.** Approved with `允许一次`. |
| 15:04:07 (+82 s) | Turn ended. Coordinator message (15:04): the acceptance check did not run ("Could not write or run the acceptance package"), probably because Docker is not running. It asks the person to pick: **start Docker Desktop (recommended)** or **skip the acceptance tests and dispatch the worker now**. The screen now shows `任务 0`, no live bar and no needs-you marker. |
| 15:04:07 – 15:07:45 (end of 5 min) | Unchanged. Nothing runs. Observed unchanged until 15:11:42. **3 min 38 s inside the window with nothing visible except the question.** |
| — | **No Task within 5 minutes.** |
| 15:12:52 | *(continuing the test)* Sent `先不用这套验收测试，直接派 worker 吧`. |
| 15:13:08 | **First Task:** `#1 实现书签 HTTP API 后端 · 执行中 · 3 秒` in the sidebar (`进行中 1`) and the conversation. Live bar `1 项进行中`. |
| 15:13:09 – 15:15:07 | `#1 · 执行中`. The timer ticks visibly (`43 秒` → `1 分钟` → `2 分钟`). |
| 15:15:22 | `#1 · 检查中`. |
| 15:15:28 | `#1 · 审查中`. |
| 15:15:35 | Coordinator approval: `cd …/coordinator-scratch/… && python3 -I -c "import json,sys …" /Users/kwang/.claude/projects/…/tool-results/toolu_….txt` (a script that strips `package-lock` from a saved diff). **Purpose not clear from the card.** Approved with `允许一次`. |
| 15:15:40 | Coordinator approval: `git cat-file -t dbeb343… && git diff --stat b977bc4 dbeb343 && for f in package.json … src/validation.ts; do … git show dbeb343:$f; done`. **Purpose partly clear** (the row says `审查中`, so it is reading the code). Approved with `允许一次`. |
| 15:15:47 | `#1 · 已就绪 · 合并`, `1 项已就绪`. Coordinator review message, **in English** (see finding 2). |

Worker permission was Autonomous, and the worker asked for no approvals. All 3 approvals were the coordinator's own commands.

## Other findings (most serious first)

1. **Docker off means no work starts, and the failure shows only in prose (High, L2).** After "开始吧", the coordinator froze acceptance tests and started a baseline run that could not start without Docker. The UI never showed the acceptance check line, not while it supposedly ran and not when it failed. The result was a second question in the conversation, with an English system error quoted inside it. Nothing else on screen (sidebar, live bar, header) said the project was waiting for the person.
2. **The coordinator's review summary was in English in a Chinese conversation (High, i18n).** At 15:15 the coordinator posted `I approved #1's code (dbeb343). It isn't merged yet: the system is still preparing its Ready card…` and the rest of the review in English. Every other coordinator message in this run was Chinese, and the review note on the Task (`已通过审查 · 三个接口、400/404 规则…`) was Chinese. See `l5-after-merge.png`.
3. **The Autonomous worker setting does not stick unless you press `保存设置` (Medium, settings).** Settings → 项目 → 任务 Worker says `立即生效` (takes effect at once). Clicking `自主` selects it, but after closing and reopening the dialog (or reloading) it is back on `询问`. It only stuck after scrolling to the bottom of the long dialog and clicking `保存设置`. An impatient user would believe Autonomous is on and then meet approval cards. See `l0-settings-autonomous.png`, `l0-settings-autonomous-saved.png`.
4. **Coordinator approval cards show the raw command without a purpose (Medium, L2).** None of the 3 cards said why the command was needed. The python one-liner, which reads a file under `~/.claude/projects/…/tool-results/`, is opaque to a person.
5. **The coordinator lost track after Stop (Low, L3).** After the Stop it asked again for the choice I had already made, and spoke of `#1` as if someone else had dispatched it.
6. **English chrome in the zh Task view (Low, D2/D3):** the tool-call card's `completed` / `Output`, and the rebuild event `The target branch moved. Rebuilding and retesting on the new target.` Probably data rather than chrome: `Task #2: Improve the help text` in the Board L0 `进行中` row, and the Codex approval options.
7. **A merged Task still reads like a refusal (Low, L5).** After the merge, the conversation's last card is still `合并被拒绝 … README.md 有本地改动`, and no merged card follows it. The merged Task's Merge tab says `仅当任务就绪时才能合并（当前状态：已合并）。`, which reads as a refusal instead of "merged as dbeb343". The row and the sidebar do say `已合并`.
8. **The Ready card says `可以合并` while the Task is rebuilding (Low, D3).** The Merge button is disabled and the notice is correct, but the header contradicts it.
9. **The demo clock is frozen (Low, demo stub, D4).** Times only move on actions, and the acceptance line switches format (`2 分钟` → `3 分 2 秒`).
10. **One console error in the live app (Low):** `Failed to load resource: 404` when the Board tab opens on a project with no Board yet (L1). The demo had zero console errors.

## How it was run

- **Build:** `bun install && bun run build` on `c0f9782`.
- **Part D:** served `apps/web/dist` with `bun --bun vite preview --port 4498 --host 127.0.0.1 --strictPort`. Each step ran in a fresh headless Chrome context (`viewport 1280×800`, `color_scheme dark`) on `/?demo=m8&lang=zh` or `/?demo=m8`, so every step started from the stub's initial state. Elements were found by visible text or role (or a row's container) and clicked with the mouse. The UI text was read with `innerText`.
- **Part L:** *(setup)* Created `~/projects/ygg-accept-33-repo` with one commit holding `README.md` (`Bookmarks service`) and `SPEC.md`, the exact block from `33.md` and nothing else. Started `bun run apps/server/src/index.ts --port 4497 --data-dir ~/projects/ygg-accept-33-data`, paired through the printed one-time `/pair#token=…` link, and added the project with `POST /api/projects`. Then, in the UI (`/?lang=zh`): coordinator Claude Code · Opus 5.5, worker pool Claude Code · Opus 5.5 (Opus pinned so an empty-credits default model could not interfere), and worker permission `自主`, saved with `保存设置` (see finding 3). Docker was off. The browser session was kept across steps through a saved cookie, and nothing was typed except the messages quoted above.
- Never touched `~/.codex`, `~/.yggdrasill`, `~/projects/conduit` or port 4317. Nothing in `~/.claude` was edited; the agent CLIs themselves wrote session transcripts there (see L6). No native windows. Every approval was answered with `允许一次` only.
