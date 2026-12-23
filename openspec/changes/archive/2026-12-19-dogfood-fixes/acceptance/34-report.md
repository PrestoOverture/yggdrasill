# UI acceptance 34: report

> **A Claude worker (Opus 5.5) ran this in place of Gemini**, which was out of quota. The rules were the same as for a Gemini run: mouse and keyboard only, and results judged only by what the UI showed. API calls were used only for *(setup)* / *(verify)* steps: adding the project with `POST /api/projects`, and `git worktree list` plus process and port checks during cleanup.

Tested on a clean checkout of `main` at `78a2357` (branch `t3/ui-acceptance-34`). Browser: headless Google Chrome `159.0.8154.110`, driven by Python Playwright over CDP (`uv run --with playwright`), at 1280×800 in the dark theme. Bun `1.4.0`. The demo was served from the built app with `vite preview` on port 4498. The live server ran on port 4497 with the data dir `~/projects/ygg-accept-34-data`. No product code was changed.

**Summary: 7 PASS, 3 FAIL.**
- FAIL: **D5** (no refusal card could be found for a refused-then-merged Task), **D4** (in the demo the choice resets on reload, but it **passes on the live server**), and **L3** (minor: it restates the plan correctly but never says it created the Task itself).
- PASS: D1, D2, D3, L1, L2, L4, L5.
- Since acceptance 33, these are fixed: L2 (the first Task appeared 20 s after "开始吧", with no second Docker question), D2 (the clock ticks), D3 (real line breaks and `<id>`), D1 (`正在重建` and the localized tool cards), and the live part of D4.

Docker was **off** for the whole run (`~/.docker/run/docker.sock` missing).

## Results (FAIL first)

| Step | Result | What was seen | Screenshots |
|---|---|---|---|
| D5 | **FAIL** | **I could not find a refusal card for a Task that was refused and then merged.** At load, none of the 5 merged Tasks (`#33`, `#30`, `#29`, `#8`, and `#35` later) has a refusal anywhere: not in its Task panel Thread, not in the conversation, not on the Board rail. The conversation has only `#1`'s refusals, and `#1` is not merged. `#35 Trim whitespace in record tags` showed `就绪 · 合并被拒绝`, but its Thread said only `暂无消息或执行记录。` Its Merge tab showed `合并被拒绝 / 项目文件夹在 src/edit.ts 有本地改动。提交或移走这些改动后，再点一次合并。` When I clicked `合并` there again, it merged: `已合并到 main · 2828282`. After that the latest visible state is the merge, on the row (`Trim whitespace in record tags · 已合并`), the panel header, the sidebar (`已完成 6`) and the Board rail. But the refusal is simply gone. There was never a refusal card to mute or tag `merged later`, so the main expectation could not be seen.<br>**Where an impatient user gives up:** looking for the old refusal to understand what happened. Nothing on screen says this Task was ever refused. | `d5-sidebar-done-expanded.png`, `d5-35-merge-tab.png`, `d5-35-after-merge-click.png`, `d5-35-thread-after-merge.png`, `d5-conv-bottom-after-merge.png`, `d5-board-35.png` |
| D4 | **FAIL** (demo only) | Settings → `项目` → clicking `自主` at once shows `已保存 · 已生效`. After closing with `×` and reopening, it is still `自主`. **After reloading the page, it is back to `询问`.** The whole demo resets on reload. `#19`, which I had put into rebuild, is back to `就绪`, and the acceptance clock restarts at `2 分 15 秒`. So this is probably the demo stub not keeping state, not the setting itself. **On the live server the same steps pass:** choose `自主` (`已保存 · 已生效`), close with `×`, reopen (`自主`), reload the page, reopen (`自主`). See the L setup. | demo: `d4-settings-open.png`, `d4-project-tab.png`, `d4-autonomous-clicked.png`, `d4-reopened.png`, `d4-after-reload.png`, `d4-after-reload-19-state.png`; live: `l0-autonomous-chosen.png`, `l0-autonomous-reopened.png`, `l0-autonomous-after-reload.png` |
| L3 | **FAIL** (minor) | By the time I got to L3, the L2 Task was already Ready. To have a Task working, I sent `#1 在 README 里补一个 curl 调用示例`, and `#1` went back to `进行中`. Then I sent `现在进展怎么样？`, which made the coordinator `思考中…`. I clicked `停止` 2 s later. The screen showed `已停止。任务 #1 仍在运行。` and `下一条消息会启动主 Agent。`, and `#1` kept running. I asked `我们刚才定的方案是什么？`. Within ~15 s the coordinator restated the agreed plan correctly: the stack, the storage, every open detail, and **`验收：不用 Docker，不跑隐藏验收。由我审查代码，并在本地跑测试。`** It also added my later curl request. It did **not** ask me to choose again. **Missing:** it never says that it created the Task itself. It talks about `#1` as work waiting for its review (`#1 交了一版新改动…现在在等我审查`) but does not say it dispatched `#1`. By the letter of the scenario, that part is not met. Full reply below. | `l3-task-working.png`, `l3-before-stop.png`, `l3-after-stop.png`, `l3-reply.png`, `l3-turn-ended.png` |
| D1 | PASS | No Task is rebuilding when the page loads. I clicked `合并` on the Ready card of `#19 Add empty-query lookup tests`, as in acceptance 33, and the rebuild started. Task panel header: `正在重建`. Ready card header: **`正在重建`** (it read `可以合并` before the click), with Merge disabled and the notice `正在重建并重测 / 上次检查后 main 分支已有新提交，正在重建并重新测试；就绪后再点击“合并”。` The event under it is now Chinese: `目标分支有了新提交，正在新的目标上重建并重新测试。` The conversation row reads `正在重建 · 第 2 次尝试`, with the same notice. The Merge tab shows the same notice. The Board rail Task view shows the same header, card and event. The only English is the Task title, the Task description (written by the agent) and the diffstat. `#19` has no tool-call cards, so I checked those on `#1 Search by record ID`. In the Task panel and in the Board rail Task view, the `bun test test/records.test.ts` card reads **`已完成`** and **`▸ 输出`**. | `d1-19-before-merge.png`, `d1-19-after-merge-panel.png`, `d1-panel-thread-2.png`…`-4.png`, `d1-19-conv-row.png`, `d1-19-merge-tab.png`, `d1-board.png`, `d1-board-rail-bottom.png`, `d1-tool-card-panel.png`, `d1-tool-card-board-rail.png` |
| D2 | PASS | `正在 main 上跑隐藏验收测试 · 2 分 13 秒` → `2 分 19 秒` → `2 分 24 秒` → `2 分 29 秒` → `2 分 34 秒` → `2 分 39 秒`, sampled every 5 s for 25 s. | `d2-clock-0s.png`, `d2-clock-25s.png` |
| D3 | PASS | The coordinator message `Here is where the open lookup work stands:` has a table. Its cells show real line breaks (`Ready` / `4 tests missing`, `Add the missing tests` / `then merge`, `Approve the checksum command` / `(it only reads fixtures)`). There are 3 real `<br>` elements and no literal `<br>` text. The `#28 Add formatBytes helper` review summary reads `…errors name the record as <id>.`, in the panel header and on the Ready card. The page has no `&lt;` anywhere. | `d3-table.png`, `d3-28-open.png` |
| L1 | PASS | I sent exactly `照着 SPEC.md 把后端做出来`. The turn ended in **~20 s**. Sidebar `任务 0`, the Board was `ygg-accept-34-repo 暂无看板`, and there was no acceptance line. The reply lists open choices, each with `A（推荐）`: stack, storage, the details SPEC leaves open, and the split. **In the same message**, item 4 says hidden acceptance tests can't run because Docker is not running, and offers `A（推荐）：跳过隐藏验收` or `B：你先启动 Docker`. Full reply below. Small slip: it says `4 个接口` although SPEC has 3 endpoints plus the 400 rule. | `l1-before-send.png`, `l1-t30s.png`, `l1-reply-top.png`, `l1-reply-mid.png`, `l1-board-check.png` |
| L2 | PASS | **The first Task, `#1 实现书签 API 后端`, appeared at +20 s** (16:11:57), and the coordinator asked nothing more about Docker. Its 16:12 message: `已派发 #1…按你的决定，这次不跑隐藏验收，也不需要 Docker。` At every sample (every 4 s for 5 min), something showed what was happening: the coordinator live bar (`思考中…` / `正在使用工具…` / `等待审批`), or `#1 · 进行中` in the sidebar with `1 项进行中` in the live bar, or `#1 · 审查中`, or after +202 s `#1` Ready (`1 项已就绪`, waiting for me to Merge). **No stretch of more than 30 s with nothing visible.** The worker (`自主`, Opus 5.5) asked for no approvals. All 3 approvals were the coordinator's, during its review. The cards show only `执行命令` and the command, and none says why it is needed (see the table below). See the timeline below. | `l2-t004s.png`…`l2-t300s.png`, `l2-approval-1.png`…`-3.png`, `l2-conv-bottom.png` |
| L4 | PASS | The Ready card and the Task panel header carry the review note in Chinese: `已通过审查 · 按 SPEC 和已定细节实现了 4 个接口：内存存储在 repository 接口后面，buildApp 与启动入口分开；本地复跑构建通过，21 个测试全过。` After the curl follow-up, the second review is also Chinese: `已通过审查 · 在上次批准的版本上，只在 README 里加了 curl 示例（创建、列出、按 tag 过滤、删除、非法 url），和实现一致；本地构建通过，21 个测试全部通过。` Every coordinator message in the conversation was Chinese except one (finding 1). | `l4-task-panel-top.png`, `l4-ready-card-review.png`, `l4-ready-card-6a5ea02.png` |
| L5 | PASS | *(setup)* I killed only this run's processes: the server `3341` and its children (the osascript helper, `claude-agent-acp`, `npm exec claude-agent-acp`, `claude2codex`, and a git child), vite preview `2731`/`2733`/`2734`, and headless Chrome `2741` with its helpers. Ports 4497, 4498 and 9334 are free, and no process mentions `ygg-accept-34`. *(verify)* Before deleting, `git worktree list` in the repo showed only main, the worker worktree and the integration worktree, all under `.git/yggdrasill/`. The coordinator's `git worktree add` into its scratch dir (L2 approval 2) left nothing behind. I deleted `~/projects/ygg-accept-34-data` and `~/projects/ygg-accept-34-repo`. **New folders this run created under `~/.claude/projects/`, not deleted:** `-Users-kwang-projects-ygg-accept-34-repo` and `-Users-kwang-projects-ygg-accept-34-repo--git-yggdrasill-worktrees-4d8715a6-a2e5-4f7d-8af3-da623b6ed1c9`. | — |

## L setup notes

- Paired through the printed one-time link (`/pair#token=…`). The project was added with `POST /api/projects` → `201`.
- Settings → Agents → This project: coordinator `Claude Code` (model `Agent default`), worker `Claude Code` + `Opus 5.5`, then `Save` → `Project agent settings saved.` (`l0-coord-chosen.png`, `l0-worker-model-open.png`, `l0-agents-saved.png`).
- The UI was switched to Chinese with `?lang=zh` (`l0-zh.png`). Settings has no language control I could find.
- Worker permission `自主` was chosen in Settings → `项目`. It persisted across `×`/reopen and a page reload (see D4).

## L1: the coordinator's reply (verbatim, ~20 s)

> SPEC.md 定义的是一个书签 API（POST/GET/DELETE /bookmarks，url 不合法时返回 400）。仓库里除了 README 和 SPEC 没有其他代码，所以开工前有几件事需要你先拍板：
>
> **1. 技术栈**
>
> - **A（推荐）**：Node.js + TypeScript + Fastify，测试用 Vitest + supertest。轻量，JSON API 写起来最顺手。
> - B：Python + FastAPI + pytest。
> - C：Go 标准库 net/http。
>
> **2. 存储**
>
> - **A（推荐）**：内存存储，放在一个可替换的 repository 接口后面。SPEC 没提持久化，这样最简单。
> - B：SQLite 文件持久化。
>
> **3. SPEC 没写清的细节，我打算这样定**
>
> - id 用 UUID。
> - url 只接受 http/https 的绝对地址。
> - title 默认为 null，tags 默认为 `[]`。
> - 字段类型错误也返回 400，错误体为 `{error}`。
> - 列表按 createdAt 倒序；时间相同时，后创建的排在前面。
>
> **4. 隐藏验收测试** 现在跑不了：Docker 没在运行或连不上。
>
> - **A（推荐）**：跳过隐藏验收。worker 自己写单元测试和集成测试，覆盖 SPEC 的每一条，我再逐条审查候选改动。
> - B：你先启动 Docker，我再冻结一份隐藏验收包。
>
> **5. 拆分** 这个规模交给一个 Task 一次做完就行：项目骨架、4 个接口、测试和 README 里的运行说明。
>
> 默认方案是 Node/TS + Fastify、内存存储、跳过隐藏验收、单个 Task。你回复"按推荐来"，我就建 Board 并派发；要改哪一项，直接说。

## L2: timeline (local time, 2026-12-19)

| Time | What the screen showed |
|---|---|
| 16:11:37 | Sent `用你推荐的，不用 Docker，开始吧`. |
| 16:11:41 – 16:11:53 | Live bar `思考中…` / `主 Agent 正在使用工具…` with `停止`. Sidebar `任务 0`. |
| 16:11 | Coordinator message, **in English**: `Board doesn't exist yet (404); try creating it with expectedRev 0.` (finding 1). |
| **16:11:57 (+20 s)** | **First Task:** sidebar `进行中 1 · 实现书签 API 后端 #1 · 进行中`. Coordinator still `思考中…`. |
| 16:12 | Coordinator message: `已派发 #1「实现书签 API 后端」…这次不跑隐藏验收，也不需要 Docker。` plus the Task content and the 3 Board features. |
| 16:12:01 – 16:13:34 | Coordinator turn over. Live bar `1 项进行中`. Sidebar `#1 · 进行中`. Visible the whole time (93 s, unchanged text, but the Task is clearly marked as in progress). |
| 16:13:38 (+121 s) | `#1 · 审查中`. Coordinator `思考中…`, message `正在审查 #1 的候选改动，代码已读完，在本地跑一遍测试确认。` |
| 16:13:43 | Approval 1 (coordinator). Live bar `等待审批 · 停止 · 1 项进行中 · 1 项需要你`. Approved with `允许一次`. |
| 16:13:52 | Approval 2 (coordinator). Approved with `允许一次`. |
| 16:13:58 | Approval 3 (coordinator). Approved with `允许一次`. |
| 16:14:03 – 16:14:55 | Coordinator `思考中…` / `正在使用工具…`. From 16:14:07 the sidebar shows `就绪 1 · #1 · 检查不可用`. |
| 16:14 | Coordinator: `我批准了 #1…21 个全部通过。平台自带的自动检查这次没有结果，所以本地复跑是这次唯一的验证。` Then `#1…已经可以合并了，点卡片上的 Merge…` |
| 16:14:59 (+202 s) – 16:16:40 (+302 s) | Turn over. Live bar `1 项已就绪`. Sidebar `#1 · 检查不可用` under `就绪`. Waiting for me to Merge. |

### Approval cards

All six cards had the same layout: `主 Agent · 执行命令 · 需要审批`, the command, and `允许一次` / `拒绝一次`. **None says what the command is for.** The only hint is the coordinator message above it (`在本地跑一遍测试确认`). Each one was approved with `允许一次` only.

| # | When | Command (shortened) | Purpose clear? |
|---|---|---|---|
| L2-1 | 16:13:43 | `cd …/ygg-accept-34-data/coordinator-scratch/… && python3 -I -c "…d=json.load(open(sys.argv[1])); p=d['patch']; open('patch.diff','w').write(p)…" ~/.claude/projects/…/tool-results/toolu_….txt && grep '^diff --git' patch.diff` | **No.** An inline Python script that reads a file under `~/.claude`. A person cannot tell that it only extracts the diff. |
| L2-2 | 16:13:52 | `… cd ~/projects/ygg-accept-34-repo && git worktree add --detach "$S" 4c6a2e4… ; cd "$S" && npm ci … && npm run build … && npm test …` | **Partly.** `npm test` points to "running the tests". But it also runs `git worktree add` **inside the person's own checkout**, and nothing on the card mentions that. |
| L2-3 | 16:13:58 | `… mkdir -p "$S" && cd ~/projects/ygg-accept-34-repo && git archive 4c6a2e4… \| tar -x -C "$S" && cd "$S" && npm ci … && npm run build … && npm test …` | **Partly.** Same as L2-2, without the worktree. It looks like a retry, but nothing says so. |
| L3-1 | 16:18:21 | `F=~/.claude/projects/…/tool-results/toolu_….txt; python3 -I -c "…print(p[i:i+2500])" $F; git cat-file -t 6a5ea02 && git diff --stat 4c6a2e4 6a5ea02` | **No.** Same kind as L2-1. |
| L3-2 | 16:18:27 | `… cd ~/projects/ygg-accept-34-repo && git worktree add --detach $S 6a5ea02 …; … npm test …; … git worktree remove --force $S` | **Partly.** Same as L2-2, now with `git worktree remove --force`. |
| L3-3 | 16:18:33 | `… git archive 6a5ea02 \| tar -x -C $S && … npm ci …; npm run build …; npm test …` | **Partly.** Same as L2-3. |

## L3: the coordinator's reply (verbatim)

> 已定方案（你回复“用你推荐的，不用 Docker，开始吧”时确认的）：
>
> - 技术栈：Node.js + TypeScript + Fastify，测试用 Vitest。
> - 存储：数据存在内存里，放在一个可替换的 repository 接口后面。服务重启后书签会清空。
> - SPEC 没写清的细节：
>   - id 用 UUID，createdAt 是 ISO 8601 时间。
>   - url 只接受 http/https 绝对地址。
>   - title 默认为 null，tags 默认为 []。
>   - 字段类型错误也返回 400 和 {"error": ...}。
>   - 列表按创建时间倒序，时间相同时后创建的排在前面。
> - 验收：不用 Docker，不跑隐藏验收。由我审查代码，并在本地跑测试。
> - 之后加的要求：你让 #1 在 README 里加一个 curl 调用示例。
>
> 当前进展：
>
> - #1 交了一版新改动（提交 6a5ea02），应该就是加了 curl 示例的那版。现在在等我审查。
> - 我之前批准的 4c6a2e4 还没有 curl 示例，所以先别点 Merge。
> - 平台自带的自动检查这次也没有结果。我会照之前的方式审查这版新改动：在本地跑构建和全部测试，再看 README 里的 curl 示例对不对。审完我会告诉你能不能合并。

The question I asked just before Stop (`现在进展怎么样？`) was never answered on its own. Its turn was cut by Stop, and this reply covers it anyway.

## Other findings (most serious first)

1. **English text in the Chinese UI (Medium, i18n).**
   - In the conversation, a `主 AGENT` message at 16:11 reads only `Board doesn't exist yet (404); try creating it with expectedRev 0.` It looks like an internal tool error shown to the person as a coordinator message. I captured the text but not a screenshot; the server was gone by the time I wrote this.
   - The Ready card and the Checks tab read `回退检查（仅供参考） · 已跳过 · 候选结果 · Automatic falsification is disabled` (`l2-ready-card-english-bits.png`, `l2-checks-tab.png`).
   - The top of the Task Thread reads `空闲: Effective agent mode is "bypassPermissions".`
   - In the demo sidebar, `#5 Document record ID lookup` has the status `Wait for Task #1 to merge`. This may be data and not chrome.
2. **Coordinator approval cards don't say what they're for (Medium).** See the table above. Two of the six run `git worktree add` in the person's registered checkout, and nothing on the card says so. In this run they left no worktree behind.
3. **Platform checks never ran (Low/Medium).** The coordinator built the Board without a check command. The Checks tab says `检查不可用 · 看板尚未配置检查命令。你仍可在明确确认后合并此候选提交。` The sidebar shows `检查不可用` with a green dot under `就绪`. The only verification was the coordinator re-running the tests locally through approval prompts. It said so plainly in its messages.
4. **D1 setup:** no Task is rebuilding when the demo loads. You have to click Merge on `#19` to get one, and the rebuilding Task has no tool-call cards, so I checked them on `#1`.
5. **The demo resets on reload.** This affects D4 and anything else that needs state to survive a reload in the demo.
6. **Wording:** the coordinator says `4 个接口` three times (in L1, in the dispatched Task, and in the first review note), but SPEC has 3 endpoints.
