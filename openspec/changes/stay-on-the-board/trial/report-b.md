# Yggdrasill 完整试用报告（有经验的后端维护者 / json-server）

- **试用总时间**：
  - 首轮（昨晚）：2027-01-01 01:18 – 01:37（约 19 分钟，因环境内 Codex 与 Claude Code 双账号额度耗尽中断）
  - 次轮（今早恢复后）：2027-01-01 10:01 – 10:47（约 46 分钟，完成任务 1 Board、任务 2–6 及 2 项自加任务）
- **配置**：Coordinator = `Codex`（`Agent default (6.3 Astra)`），Worker = `Claude Code · Sonnet 5.6`，`Task workers = Autonomous`，`Max concurrent Tasks = 2`。
- **试用项目**：`json-server`
- **环境事件（非产品缺陷，记入背景）**：
  - 昨晚 `01:26`–`01:35` 本机已登录的 Codex 余额（重置 03:50 AM）与 Claude Code 5 小时限额（重置 03:30 AM）先后耗尽，导致首轮停在任务 1 之后；次日早上 `10:01` 额度恢复后，使用原浏览器资料目录无缝续接并跑完全流程。

---

## 1. 结论

**先修再用**。

完整跑通「接手项目摸底 → 多任务并发 → 中途用 `#n` 改需求 → 回答多张问题卡 → 审查 Diff/Checks 后 Merge → 真跑构建产物 → 保留未提交改动 → Git 历史审计」之后，Yggdrasill 的**底子很扎实**：多任务在独立 worktree 里真并发推进、中途 `#1` 改需求精准落地（405 → 403 且带原因）、合并后自动基于新 `main` 重跑检查、本地未提交的 `README.md` 改动在两次 Merge 后毫发无损、产出代码真跑全过且无残留分支/worktree。

但它现在**还不能让我放心在开源维护仓库里日常使用**。

**最该改的一件事**：
**把 `.yggdrasill/board.json` 从业务 Merge 提交里剥离，并给 Merge 增加提交整理能力（至少允许 Squash / 编辑 commit message，且不默认把工具自身状态文件提交进业务主干）**。作为在意提交历史干净的开源维护者，现在每点一次 Merge 都会把中文 `.yggdrasill/board.json` 塞进主干、把多轮修改变成两条完全同名的中文 commit 加一条 `Merge Task #N:` 合并提交——这种历史我绝不可能直接 `git push` 给上游或同事看，等于把产品帮我省下来的注意力，最后全吐回去做 `git rebase -i` 手工洗历史。

---

## 2. 最早失去信心的时刻 & 没耐心的用户会放弃的时刻

- **最早失去信心的时刻（昨晚 `01:24:58`，首轮第 6 分钟）**：
  - **屏幕上是什么**：我已在 Settings 配好 `Coordinator = Codex`、`Worker = Claude Code (Sonnet 5.6)` 以避开没额度的 Fable。切到 Board 点 `Draft the board` 后，弹窗却默认选中 `Claude Code · default`、**没有模型下拉**，且在 `Choose an available agent profile` 列表里塞进了刚检测失败的 Qwen / MiMo / DeepSeek 等 5 个 Agent。让人立刻怀疑 Settings 配置是不是形同虚设。
  - **截图**：[012458_21_draft_board_clicked.png](shots/b-012458_21_draft_board_clicked.png)

- **没耐心的用户会放弃的时刻（两个典型节点）**：
  1. **首轮 `01:26:49`（排障链路断裂）**：`Draft board` 失败后 Board 只给一句含糊的 `Quota exhausted · Draft board · quota` 和按钮 `Open in Chat →`。点进去**没有打开 Chat，而是弹出了 `Settings -> History`**，右侧一整屏全是英文内部 `System briefing` 提示词，根本看不见报错，得往下滚很久才能翻出原因。配合此前翻遍 5 个 Settings 标签找不到中文界面切换，没耐心的用户此时就会放弃。
     - **截图**：[012638_24_board_check1.png](shots/b-012638_24_board_check1.png)、[012649_25_draft_board_open_in_chat.png](shots/b-012649_25_draft_board_open_in_chat.png)
  2. **次轮 `10:34`–`10:38`（如果没在首轮放弃，会在二次“机械重复弹窗 + 脏提交历史”时失去耐心）**：合并 `#1` 后 Coordinator 未经我要求自动开了 `#2` 去改我的测试命名来迁就看板 JUnit 解析，同时提前把原本 import 报错的测试文件写进看板 `testCommand`，导致 `#2`、`#3`、`#4` 三个并发任务**连续三次就同一文件的同一处 3 行 import 错误向我弹窗提问**；好不容易点完 Merge，一查 `git log` 发现 3 个任务变成了 8 个中英文混杂、含重复 commit 和 `.yggdrasill/board.json` 的提交。
     - **截图**：[103405_71_task5_and_parallel_sent.png](shots/b-103405_71_task5_and_parallel_sent.png)、[103621_75_task3_question_panel.png](shots/b-103621_75_task3_question_panel.png)、[103831_78_board_parallel_check.png](shots/b-103831_78_board_parallel_check.png)

---

## 3. 每件事的结果与证据

### 昨晚排队消息的早上恢复处理（跨天续接）
- **做法**：`10:01:50` 用原浏览器资料目录打开 `http://127.0.0.1:4612/`，登录态完好保持，昨晚排队的 3 条消息（建 Board + 任务 2 两条）与顶部 `Coordinator quota exhausted · 3 messages are waiting for the coordinator.` 横幅仍在（截图 `52`）。按真实用户习惯直接点蓝色的 `Try again`，未重复发送任务 2 消息（截图 `53`）。
- **结果**：**完成（Done）**。Codex 立刻恢复并一次性消化了全部 3 条排队消息（`10:02` 启动，`10:04` 建好 Board 并派发 `#1`）。

### 任务 1：加项目、配好 Agent、了解项目现状与风险 + 看 Board（用户给定）
- **发的第一条消息（原文）**：`这个项目现在是什么情况，哪里最容易出问题`（另为触发建 Board 补发：`帮我把 Board 看板也建起来`）
- **结果（拆分子结果）**：
  1. **添加项目、配置 Agent 与首次问答**：**完成（Done）**。Codex 约 30 秒给出中文结构化表格与 5 个带文件行号的优先级风险（级联删除误删 `src/service.ts:49-79`、数字 ID 关联失效、热更新读写竞争、关联查询性能、`package.json` 测试漏跑 `normalized-adapter.test.ts`），明显比自己翻代码快。
  2. **切换中文界面**：**放弃（Gave up，界面无开关）**。翻遍 Settings 全部 5 个标签页与主界面均无语言切换项，全程英文 UI。
  3. **Board 看板助理解**：**部分完成（Partial）**。次日恢复后 Coordinator 建起了 Board（截图 `57`、`78`、`92`），但**只建了新需求对应的 1 条分支和 2–4 个功能卡**，没有把 `json-server` 原有的 CRUD/过滤/排序/分页/关联/热更新等存量功能画出来——因此**回答文字让我更快懂了项目，Board 并没有帮我更快看懂原有项目**，它更像“进行中需求的进度板”。
- **证据**：[012155_13_saved_defaults.png](shots/b-012155_13_saved_defaults.png)、[012414_19_task1_check1.png](shots/b-012414_19_task1_check1.png)、[012435_20a_task1_reply_top.png](shots/b-012435_20a_task1_reply_top.png)、[100536_57_board_with_task1.png](shots/b-100536_57_board_with_task1.png)
- **有没有绕开产品救场**：无。

### 任务 2：连发两条需求（`--delay` 与只读模式）（用户给定）
- **发的第一条消息（原文）**：
  - `加个 --delay 参数，每个请求延迟指定毫秒数，方便测 loading`
  - `加个只读模式，开了以后不能改数据`
- **结果**：**完成（Done，但合并为单任务执行）**。
  - Codex 读取两条消息后认为它们共用 `src/bin.ts` 与 `src/app.ts`，主动合并派发为一个由 `Claude Code · Sonnet 5.6` 执行的 Task `#1`（`添加 --delay 请求延迟和 --read-only 只读模式`），并在 Board 上拆成 `模拟请求延迟` 和 `只读模式` 两张功能卡分别跟踪（截图 `55`、`57`）。
  - *(注：为了实际验证“多个 Task 真并行运行”，后文在任务 5 时并发派发了额外任务 `#4`，实测了 `#2 / #3 / #4` 同时并发，见下文。)*
- **证据**：[100424_55_morning_check2.png](shots/b-100424_55_morning_check2.png)、[100612_58_board_feature_readonly.png](shots/b-100612_58_board_feature_readonly.png)
- **有没有绕开产品救场**：无。

### 任务 3：运行中补一句 403 要求（用户给定）
- **发的第一条消息（原文）**：`#1 只读模式下被拒绝的请求要返回 403，并且说明原因`
- **结果**：**完成（Done）**。
  - 选用的最顺手方式：直接按输入框提示在 Conversation 输入 `#1 ...`。发送后消息下方立即带出路由标记 `→ 添加 --delay 请求延迟和 --read-only 只读模式 [Reassign]`（截图 `56`），Task 面板显示 `Queued`（截图 `58`）。
  - Worker 完成首轮 405 实现后自动接收该补充指令，将写请求拒绝响应改为 403 并附 JSON 原因；Coordinator 复审时主动确认 403 生效并同步把 Board 里旧的 405 样例文案更新为 403（截图 `62`、`79`）。
- **证据**：[100520_56_task3_routed_to_1.png](shots/b-100520_56_task3_routed_to_1.png)、[102803_62_conv_ready_card.png](shots/b-102803_62_conv_ready_card.png)
- **有没有绕开产品救场**：无。

### 任务 4：合并前审查风险、点 Merge、真跑构建产物试两个参数（用户给定）
- **结果（拆分子结果）**：
  1. **仅凭界面信息敢不敢点 Merge**：**勉强敢点，但 Diff 与 Merge 面板信息有明显短板**。
     - 让我敢点的依据：Coordinator 审核总结明确核对了 403 与延迟行为；`Checks` 标签完整展示了 Setup 命令（`pnpm install --frozen-lockfile --ignore-scripts`，19.1s）、测试命令、`Exit code 0` 与 `162 passed · 0 failed · 0 skipped`（截图 `61`）；Unified Diff 里可以看到 `src/bin.ts` 参数校验和空文件只读保护逻辑。
     - 让我犹豫的地方：`Diff` 标签页的 `DIFF STAT` **只写 `5 files changed, 487 insertions(+), 6 deletions(-)`，不给可点击文件列表**，在窄右侧抽屉里要穿过 100 行 `.yggdrasill/board.json` 才能看到业务代码，且长行被裁切（截图 `60`）；`Merge` 标签**完全不展示合并策略（merge commit / squash / ff）和即将生成的 commit message**（截图 `64`）。
  2. **合并与真跑 CLI 验证**：**完成（Done）**。
     - `10:30:48` 点击 `Merge` 成功合入 `main`（`148f9a9`，截图 `67`）。
     - 在 `json-server` 执行 `pnpm run build` 成功，实测 `node lib/bin.js`：
       - `--help` 正确展示 `--delay <ms>` 与 `--read-only`。
       - **单独 `--delay 400`**：`GET /posts` 耗时 `404ms`（200），`POST /posts` 耗时 `407ms`（201）并正确写入 JSON 文件。
       - **单独 `--read-only`**：`GET /posts` 耗时 `1ms`（200）；`POST /posts`、`PUT /posts/1`、`PATCH /posts/1`、`DELETE /posts/1` 全部返回 **`403`**，响应体为 `{"error": "Forbidden: server is running in read-only mode (--read-only)"}`，原 JSON 文件字节级未变。
       - **组合 `--delay 400 --read-only`**：`GET /posts` 耗时 `404ms`（200），`POST /posts` 耗时 **`404ms`** 且返回 **`403`** 与上述原因，原 JSON 文件未变。
       - **非法值 `--delay abc`**：退出码 `1`，明确报错 `Invalid --delay value "abc": expected an integer from 0 to 2147483647 (milliseconds)`。
- **证据**：[102741_60_task1_diff.png](shots/b-102741_60_task1_diff.png)、[102802_61_task1_checks.png](shots/b-102802_61_task1_checks.png)、[102921_64_task1_merge_panel.png](shots/b-102921_64_task1_merge_panel.png)、[103051_67_merge_result.png](shots/b-103051_67_merge_result.png)
- **有没有绕开产品救场**：无。

### 任务 5：未提交修改 README 一行后，让它做一件小事并合并（用户给定）
- **前提**：在 `json-server/README.md` 第 3 行手动添加一行本地草稿说明且不提交。
- **发的第一条消息（原文）**：`把 package.json 里的 test 脚本补上 src/adapters/normalized-adapter.test.ts，让默认测试也覆盖适配器测试`
- **结果**：**完成（Done）**。
  - Coordinator 派发 `#3`，Worker 发现 `normalized-adapter.test.ts` 本身有 3 行错误相对路径后弹出问题卡请求扩范围；我在 Board 侧边栏直接回复 `A，允许修正这三行 import 并重跑 npm test` 后顺利通过 164 项检查并审核就绪（截图 `75`、`76`、`79`）。
  - `10:40:05` 点击 `Merge` 合入 `main`（`2286b19`，截图 `82`）。随后立即检查 `git status`、`git diff`、`git stash list`：**我未提交的 `README.md` 改动 100% 原样保留在工作区**，既没有被覆盖、也没有被误提交进 `#3`，后续再合并 `#4` 时同样完好保留。
- **证据**：[103912_79_task3_diff.png](shots/b-103912_79_task3_diff.png)、[104008_82_task3_merge_with_dirty_readme_result.png](shots/b-104008_82_task3_merge_with_dirty_readme_result.png)
- **有没有绕开产品救场**：无。

### [自加任务 1] 并行修复高风险 Bug：级联删除误删空外键评论（验证真并行与 Base behind / 跨任务依赖）
- **发的第一条消息（原文）**：`修一下你刚才提到的第一个高风险 bug：src/service.ts 里级联删除误删原本就没有 postId 的评论`（与任务 5 同秒连发，形成 `#2 / #3 / #4` 并发运行）
- **结果**：**完成（Done）**。
  - `#4` 与 `#2`、`#3` 真并行运行；同样撞上 `normalized-adapter.test.ts` 旧错误并弹出问题卡（截图 `78`）。在我合并 `#3` 后，我回复 `#4` 让其不改该文件、直接基于最新 `main` 重查；服务端**自动将 `#4` 的 Candidate base 升级到 `@2286b19`**，重跑 `168 passed · 0 failed` 并审核通过（截图 `87`）。
  - 同时，未请求的 `#2` 在 `#3` 合并后自动标出 `Base behind (3)` 并推荐 `Rebase & retest`（截图 `83`），我测试了 `Discard` → `Discard Task` 丢弃 `#2`（截图 `84`、`86`），工作区与分支清理干净。
  - 合并 `#4`（`4d49af2`，截图 `89`）后本地重新 `pnpm run build` 并真跑 `DELETE /posts/1?_dependent=comments`：仅删除 `postId: "1"` 的评论，原本 `postId: null`、无 `postId` 字段以及文章 2 的评论全部保留，验证通过。
- **证据**：[103543_73_answered_task2_ok.png](shots/b-103543_73_answered_task2_ok.png)、[104053_83_task2_base_behind.png](shots/b-104053_83_task2_base_behind.png)、[104329_87_task4_status.png](shots/b-104329_87_task4_status.png)、[104401_89_task4_merged.png](shots/b-104401_89_task4_merged.png)
- **有没有绕开产品救场**：无。

### [自加任务 2] 在 Board 上点击 `Run tests` 验证看板实时状态
- **操作**：合并 `#4` 后在 Board 顶部点击 `Run tests`，随后点开 `模拟请求延迟` 节点查看详情。
- **结果**：**完成（Done）**。约 8 秒跑完 168 项测试；`默认测试覆…` 与 `限制级联删…` 显示绿色勾选，`模拟请求延迟` 与 `只读模式` 显示琥珀色 `Re-check` 并在详情里准确解释 `The test run included uncommitted changes.`（因我未提交的 `README.md` 在这两项映射路径内），而动态子测试的 2 个样例因 JUnit 名称不匹配仍标 `Untested`（截图 `92`、`93`）。
- **证据**：[104531_92_board_run_tests_done.png](shots/b-104531_92_board_run_tests_done.png)、[104617_93_board_feature_delay_inspector.png](shots/b-104617_93_board_feature_delay_inspector.png)
- **有没有绕开产品救场**：无。

### 任务 6：检查 Git 历史和分支，是否愿意推给别人看（用户给定）
- **结果**：**完成（Done）——结论是：分支/工作区卫生过关，但提交历史绝不愿意直接推给别人看**。
- **证据**（在 `json-server` 执行 `git status`、`git branch -a`、`git worktree list`、`git log --graph --oneline`、`git diff --stat c^1 c`）：
  - **好的一面**：`git branch -a` 只有 `* main`，无任何残留 `ygg/*` 分支；`git worktree list` 只有主仓库，无孤立 worktree；我未提交的 `README.md` 改动保留完好。
  - **不能推给上游的三大硬伤**：
    1. **每次 Merge 都把 `.yggdrasill/board.json` 提交进了 `main`**（`148f9a9` 含 `+101` 行、`2286b19` 含 `+107/-??`、`4d49af2` 含 `+23` 行），而这是本地个人工具状态文件且含中文，绝不能推进上游 `json-server`。
    2. **多轮任务产生重复同名中文提交 + 多余 `--no-ff` Merge 提交**：3 个业务任务变成了 8 个提交，且原仓库全部是英文 Conventional Commits（`docs: ...` / `feat: ...` / `fix: ...`），对比极其刺眼：
       ```text
       *   4d49af2 (HEAD -> main) Merge Task #4: 修复级联删除误删原有空外键评论的问题
       |\
       | * 35a9f77 修复级联删除误删原有空外键评论的问题 (Task #4)
       * |   2286b19 Merge Task #3: 将适配器读写测试加入 npm test
       |\ \
       | |/
       |/|
       | * b01d2e3 将适配器读写测试加入 npm test (Task #3)
       | * a0f493c 将适配器读写测试加入 npm test (Task #3)
       |/
       *   148f9a9 Merge Task #1: 添加 --delay 请求延迟和 --read-only 只读模式
       |\
       | * 67f1853 添加 --delay 请求延迟和 --read-only 只读模式 (Task #1)
       | * 8e1321f 添加 --delay 请求延迟和 --read-only 只读模式 (Task #1)
       |/
       * e1c0e35 (origin/main) docs: use npx for the locally installed json-server help command (#1795)
       ```
    3. Merge 面板事先没有任何提交信息预览、Squash 选项或“跳过 `.yggdrasill/`”选项。

---

## 4. 注意力账

- **发出的对话消息**：**7 条**（首问 1 + 建 Board 1 + 任务 2 两条 + `#1` 补充 403 一条 + 任务 5 一条 + 额外级联删除 bug 一条）
- **回答产品问题卡（Needs reply）**：**3 次**（`#2`、`#3`、`#4` 连续 3 次就同一个 `src/adapters/normalized-adapter.test.ts` 的 3 行 import 错误提问）
- **命令审批**：**0 次**（Autonomous 模式全程未弹命令审批）
- **点 Merge**：**3 次**（`#1`、`#3`、`#4`）；**点 Discard**：**1 次**（`#2`）
- **看不懂 / 需额外翻找或纠结的次数**：**7 次**
  1. 翻遍 Settings 5 个标签页找中文界面切换入口（无果）。
  2. `Draft the board` 弹窗未继承已配模型且混入失败 Agent，被迫改选。
  3. 点 `Draft board` 失败卡片 `Open in Chat →` 跳错到 `Settings -> History` 的英文 System briefing 顶部，翻到底才定位真实报错。
  4. 点击左侧 `Files` 发现是未完工占位文案。
  5. 合并前在窄抽屉看 Diff：无文件名列表，穿过百行 `board.json` 且代码长行被裁切。
  6. 合并前 Merge 面板未告知合并策略与提交信息，合并后查 `git log` 才发现脏历史与 `.yggdrasill/board.json` 入库。
  7. 合并 `#1` 后自动派生未请求的 `#2`（为迁就 JUnit 改测试名）并连带引发 `#2/#3/#4` 三连重复提问。
- **“需要我”到我看见的间隔**：
  - 昨晚首问回复：约 1 分钟（`01:23` → `01:24:14`）
  - 昨晚 `Draft board` 失败：约 1 分钟（`01:25`–`01:26` → `01:26:38`）
  - 昨晚 Claude 额度耗尽：约 1 分钟（`01:28` → `01:29:30`）
  - 今早 `#1` Ready to merge：界面显示 `waiting 18 min`（`10:08` 就绪，因对话暂停在 `10:27:20` 查看）
  - 今早 `#2` Needs reply：约 1 分钟（`10:33` → `10:34:05`）
  - 今早 `#3` Needs reply：约 1 分钟（`10:35` → `10:36:02`）
  - 今早 `#4` Needs reply：约 1 分钟（`10:37` → `10:38:31`）
  - 今早 `#4` Ready to merge：约 1 分钟（`10:42` → `10:43:29`）
- **环境恢复额外操作（环境事件）**：昨晚因额度耗尽在 Settings 切换测试 6 次 Provider/模型；今早点击 `Try again` 1 次即完全恢复。

---

## 5. 问题清单（按对用户的影响排序）

*(均已排除环境额度事件，分清亲眼所见与猜测，注明复现次数。)*

### 问题 1：每次 Merge 都把 `.yggdrasill/board.json` 塞进业务主干，且产生重复同名中文提交，无法直接 push 给开源项目
- **怎么走到这一步**：正常合并 `#1`、`#3`、`#4` 后，在项目目录执行 `git log --graph --oneline` 与 `git diff --stat <merge>^1 <merge>`。
- **屏幕上显示什么（原文）**：
  - 合并前 Merge 面板只有 `Target branch: main`、`Candidate SHA` 和 `Merge` 按钮，无任何合并方式或 commit message 设置。
  - 合并后 Git 历史变成 8 个提交，包含 `8e1321f` / `67f1853` 两条完全同名的 `添加 --delay 请求延迟和 --read-only 只读模式 (Task #1)`、`a0f493c` / `b01d2e3` 两条完全同名的 `将适配器读写测试加入 npm test (Task #3)`，外加 3 条 `Merge Task #N: ...`；且每次 merge commit 都在 `main` 上修改了 `.yggdrasill/board.json`。
- **我原本期待什么**：Merge 前允许选择 Squash / Fast-forward 并编辑英文 commit message；`.yggdrasill/board.json` 应默认可选保存在本地/忽略路径，而不是强行混入每一次业务提交。
- **截图**：[102921_64_task1_merge_panel.png](shots/b-102921_64_task1_merge_panel.png)、[103912_79_task3_diff.png](shots/b-103912_79_task3_diff.png)（以及本地 `git log` / `git diff --stat` 实测输出）。
- **证据性质**：亲眼看到（3 次 Merge 100% 复现）。

### 问题 2：Coordinator 为迁就看板 JUnit 解析擅自派发未请求的任务 `#2`，且提前污染 `testCommand` 引发 3 个并行任务连环重复提问
- **怎么走到这一步**：合并 `#1` 后我没有发任何新消息，Coordinator 自动醒来检查 JUnit 绑定。
- **屏幕上显示什么（原文）**：
  - Coordinator 自动输出：`剩余 4 个样例因动态测试名称无法匹配报告，已派发任务 #2 修复` 与 `JUnit 配置已补充适配器测试`。
  - 随后 `#2`、`#3`、`#4` 三个并发任务全都因为看板 `testCommand` 提前加入了原本 import 写错的 `src/adapters/normalized-adapter.test.ts`，接连弹出 3 张几乎一模一样的问题卡（`Task #2 集成失败...`、`Task #3：package.json 已按要求修改...`、`Task #4 的合并检查失败...`），反复问我是否允许改那 3 行 import。
- **我原本期待什么**：1）不要为了迁就 Yggdrasill 自己的 JUnit 解析器擅自派发修改项目源码/测试的任务（至少应先问我）；2）更新看板 `testCommand` 前应先确认新加进去的测试能跑通，不要让一个坏配置炸掉后面所有并行任务的集成检查，且当同一阻塞已由 `#3` 处理时应由 Coordinator 协调而不是把同一个问题问我三遍。
- **截图**：[103231_70_conv_post_merge.png](shots/b-103231_70_conv_post_merge.png)、[103405_71_task5_and_parallel_sent.png](shots/b-103405_71_task5_and_parallel_sent.png)、[103621_75_task3_question_panel.png](shots/b-103621_75_task3_question_panel.png)、[103831_78_board_parallel_check.png](shots/b-103831_78_board_parallel_check.png)
- **证据性质**：亲眼看到（本次出现 1 轮，引发 3 次重复提问）。

### 问题 3：合并前 Diff 审查体验局促——无文件清单、被 `board.json` 噪音淹没、窄抽屉截断代码行
- **怎么走到这一步**：任务 `#1` 和 `#3` 变为 `Ready` 后，在 Merge 前打开右侧抽屉 `Diff` 标签试图弄清每个改动动了什么文件、有没有风险。
- **屏幕上显示什么（原文）**：`DIFF STAT` 仅显示一行汇总（如 `5 files changed, 487 insertions(+), 6 deletions(-)`、`3 files changed, 103 insertions(+), 12 deletions(-)`），没有文件列表与按文件折叠/跳转；`UNIFIED DIFF` 最顶部被 100 行 `.yggdrasill/board.json` 占据，右侧抽屉宽约 380px 导致较长代码行直接水平截断。
- **我原本期待什么**：顶部列出变动文件清单（带各自 `+N/-M` 和一键跳转），默认折叠或过滤 `.yggdrasill/board.json`，支持放大/全屏看 Diff，让维护者几秒内扫清改动范围。
- **截图**：[102741_60_task1_diff.png](shots/b-102741_60_task1_diff.png)、[103912_79_task3_diff.png](shots/b-103912_79_task3_diff.png)
- **证据性质**：亲眼看到（在 `#1` 和 `#3` 上均复现）。

### 问题 4：`Draft board` 失败后 `Open in Chat →` 跳错页面且把报错藏在英文 System briefing 底下
- **怎么走到这一步**：昨晚 Board 空状态点 `Draft the board` → 选 `Codex · default` → 失败后点卡片上的 `Open in Chat →`。
- **屏幕上显示什么（原文）**：Board 显示 `Quota exhausted · Draft board · quota · Open in Chat →`；点击后打开的却是 `Settings -> History`，停在 `Project coordinator` 整屏英文 `System briefing` 顶部，真实错误（`Agent prompt failed: You’ve hit your usage limit...`）埋在最底部。
- **我原本期待什么**：像 Conversation 顶部的额度横幅一样，直接标出失败的 Agent/模型与原因并给直达操作按钮，或真正跳转到报错位置。
- **截图**：[012638_24_board_check1.png](shots/b-012638_24_board_check1.png)、[012649_25_draft_board_open_in_chat.png](shots/b-012649_25_draft_board_open_in_chat.png)、[012711_26_history_draft_error.png](shots/b-012711_26_history_draft_error.png)
- **证据性质**：亲眼看到（出现 1 次）。

### 问题 5：`Draft the board` 弹窗无视已配置的 Agent/模型，且把检测失败的 Agent 列为可用
- **怎么走到这一步**：Settings 配好 `Coordinator = Codex`、`Worker = Claude Code (Sonnet 5.6)` 后，在 Board 点 `Draft the board`。
- **屏幕上显示什么（原文）**：`Choose an available agent profile` 下默认选中 `Claude Code · default`，没有模型选择框，且把刚显示 `Check could not complete` 的 Qwen / MiMo / DeepSeek / MiniMax / OpenCode 全部列在其中。
- **我原本期待什么**：默认沿用已配好的 Coordinator/Worker 及其模型，且过滤掉未登录/探测失败的 Agent。
- **截图**：[012458_21_draft_board_clicked.png](shots/b-012458_21_draft_board_clicked.png)
- **证据性质**：亲眼看到（出现 1 次）。

### 问题 6：找不到中文界面切换开关（与中文文档截图不符）
- **怎么走到这一步**：登录后想把界面切成中文，翻遍主界面与 Settings 全部 5 个标签页（添加项目前后均核查）。
- **屏幕上显示什么（原文）**：全程英文 UI（`Settings`、`Conversation`、`Board`、`Needs your attention` 等），没有任何语言切换选项。
- **我原本期待什么**：中文 README 展示了全套中文界面截图，期待在 Settings 里能直接切换为中文。
- **猜测（非亲眼证实）**：可能仅根据浏览器 `Accept-Language` 自动切换而未暴露手动开关。
- **截图**：[011942_01_pair_open.png](shots/b-011942_01_pair_open.png)、[011954_02_settings.png](shots/b-011954_02_settings.png)、[012234_16_settings_project_active.png](shots/b-012234_16_settings_project_active.png)
- **证据性质**：亲眼看到界面无开关（全程持续存在）；绑定浏览器 locale 为猜测。

### 问题 7：连续报错不标来源 Agent/模型，且无法撤回/清空排队消息
- **怎么走到这一步**：昨晚额度耗尽后连续切换模型试错，并发送任务 2 两条消息进入排队。
- **屏幕上显示什么（原文）**：同一条用户消息下堆叠 4 条无标签红竖线报错（3 条 Claude 5-hour limit + 1 条 ChatGPT usage limit），看不出各自来源；顶部提示 `3 messages are waiting for the coordinator.` 但没有任何取消或撤回入口。
- **我原本期待什么**：报错附带来源 `Agent · Model` 与时间；允许撤回或清空尚未送达的排队消息。
- **截图**：[013350_46_claude_haiku_15s.png](shots/b-013350_46_claude_haiku_15s.png)、[013524_49_task2_after_10s.png](shots/b-013524_49_task2_after_10s.png)
- **证据性质**：亲眼看到（昨晚多次切换持续复现）。

### 问题 8：Board 局部状态与标签计数存在细节不一致，且长中文名称截断明显
- **怎么走到这一步**：多任务并发及合并后观察 Board 界面。
- **屏幕上显示什么（原文）**：
  - `10:38:31` 顶部统计条显示 `Working 0`，但树节点 `限制级联删…` 下方仍显示蓝字 `• Working now`，右侧 `Needs your attention` 里同时挂着 `NEEDS YOU` 和 `ACTIVE · Working now` 两张 `#4` 卡片（截图 `78`）。
  - 合并完 `#4`、且 `git diff .yggdrasill` 为空时，顶部工具栏仍常驻 `• Commit to main` 按钮（截图 `90`、`92`）。
  - 中文分支与功能标题在树图里普遍截断：`json-ser…`、`请求处理与数据…`、`默认测试覆…`、`限制级联删…`（截图 `78`、`92`）。
  - 项目设置了 `Max concurrent Tasks = 2`，但在 `#2` 暂停等答复期间派发了 `#3` 和 `#4`，我回答 `#2` 后出现 `Working 3`（3 个任务同时执行，截图 `73`、`76`）。
- **我原本期待什么**：状态口径统一（等回复不算 Working now）、无未提交 board 改动时隐藏 `Commit to main`、中文节点名适当放宽宽度或换行、并发上限严格生效。
- **截图**：[103543_73_answered_task2_ok.png](shots/b-103543_73_answered_task2_ok.png)、[103831_78_board_parallel_check.png](shots/b-103831_78_board_parallel_check.png)、[104531_92_board_run_tests_done.png](shots/b-104531_92_board_run_tests_done.png)
- **证据性质**：亲眼看到（均为本次实测亲见，各出现 1–2 次）。

### 问题 9：侧边栏 `Files` 为未完工占位符；`History` 不标模型且满屏内部提示词；未登录 Agent 切过去才炸堆栈
- **怎么走到这一步**：分别点击侧边栏 `Files`、打开 `Settings -> History`、在 `Settings -> Agents` 尝试切换 `Gemini CLI` / `Kimi Code`。
- **屏幕上显示什么（原文）**：
  - `Files` 显示 `Read-only project files will appear here once the files API is available.`（截图 `47`）。
  - `History` 左侧 7 个会话全叫 `Project coordinator`（不标模型），右侧首屏堆满英文 `System briefing`（截图 `51`）。
  - `Gemini CLI` 切换后启动爆出整段 Node 路径堆栈（`exitCode: 41`, `chunk-7VVHSNDQ.js:336111:29`，截图 `41`）；`Kimi Code` 选完启动才报 `Authentication required`（截图 `44`）。
- **我原本期待什么**：未完成功能先隐藏；History 区分模型并默认折叠 System briefing；未登录 Agent 在下拉里标明状态，启动失败给简明引导而非原始堆栈。
- **截图**：[013137_41_gemini_cli_test.png](shots/b-013137_41_gemini_cli_test.png)、[013247_44_kimi_code_test.png](shots/b-013247_44_kimi_code_test.png)、[013431_47_files_sidebar.png](shots/b-013431_47_files_sidebar.png)、[013559_51_settings_history.png](shots/b-013559_51_settings_history.png)
- **证据性质**：亲眼看到（各出现 1–2 次）。

---

## 6. 觉得好、不该改掉的地方

1. **`#n` 中途插话改需求非常丝滑且闭环完整**：在 `#1` 运行中发 `#1 只读模式下被拒绝的请求要返回 403，并且说明原因`，路由标签清晰（还带 `Reassign`），Worker 收到后精准修改，Coordinator 复审时主动核对新要求并同步更新 Board 旧预期（截图 `56`、`62`）。
2. **保护本地未提交改动做得很稳**：我的 `README.md` 本地未提交修改在连续合并 `#3` 和 `#4` 之后**毫发无损地留在工作区**，没有被覆盖、误提交或丢进 stash；甚至 Board 跑完 `Run tests` 后还会精确提示 `The test run included uncommitted changes.`（截图 `82`、`93`）。
3. **跨任务主干演进感知靠谱**：合并 `#3` 后，`#2` 立刻标出 `Base behind (3)` 并给 `Rebase & retest`；回复 `#4` 基于最新 `main` 重查时，服务端自动把 `#4` 的 Candidate base 升到 `@2286b19` 并重新验证通过（截图 `83`、`87`）。
4. **Worker 的范围纪律 + 问题卡体验很好**：在 Autonomous 模式下，Claude worker 遇到任务范围外的 `normalized-adapter.test.ts` 错误没有擅自越界修改，而是先在临时副本验证可行性、列出具体改哪三行，再发结构化问题卡让我一锤定音；在 Conversation 和 Board 两侧都能直接内联作答（截图 `71`、`75`）。
5. **风险标签与检查证据直观**：Ready 卡片上的 `Tests added`、`Existing tests modified`、`Test entry points changed`、`Dependency files changed` 风险徽章，以及 `Checks` 里清晰的 Setup/Command/Exit code/通过数，帮维护者快速建立判断（截图 `61`、`80`、`83`）。
6. **分支与 worktree 清理干净**：合并 3 个任务、丢弃 1 个任务后，`git branch -a` 只有 `* main`，`git worktree list` 无任何残留，比自己手管多个 worktree 省心得多。
7. **跨天恢复与首次项目分析扎实**：次日打开原浏览器登录态和排队消息都在，点一次 `Try again` 无缝继续；首问分析约 30 秒抓出 5 个精准代码风险，比自己翻源码快得多。
8. **模型发现下拉与切换确认清晰**：Settings -> Agents 直接展示可读模型名与 ID（轻松避开空额度 Fable），切换 Coordinator 时有清晰的 `From / To` 确认卡。

---

## 7. 作为这位开发者的意见

- **缺什么**：
  1. **面向开源维护者的“干净 Git 模式”**：支持 Merge 时选 Squash / Rebase、编辑提交信息（甚至默认沿用仓库英文 Conventional Commits 风格），以及把 `.yggdrasill/board.json` 放到 gitignore / 本地数据目录，绝不污染业务提交历史。
  2. **真正好用的 Diff 审查器**：文件树/变动文件清单、按文件折叠（尤其折叠 `.yggdrasill/board.json`）、可展开大视图看完整代码行。
  3. **跨并发任务的 Coordinator 协调去重**：多个任务撞上同一个底层失败原因时，由 Coordinator 汇总问一次人，而不是 N 个任务各自弹一次相同的问题卡。
  4. **界面语言切换开关 + 待发队列取消/编辑**。

- **什么多余**：
  1. **擅自为迎合 Yggdrasill JUnit 解析器而派发改写项目测试的任务**（如 `#2`）：工具应该适应项目的测试写法，而不是反过来要求项目改写测试代码。
  2. 侧边栏尚未完工的 `Files` 占位项、`History` 首屏整段英文 `System briefing`、`Draft the board` 里列出的检测失败 Agent。

- **和我平时“开三四个终端窗口各跑一个 agent”相比** *(说明：本次没有做同一组任务在纯终端下的对照实测，以下多终端对比基于我平时的工作流经验与本次 Yggdrasill 实测表现的判断)*：
  - **什么情况下会选 Yggdrasill**：
    - **同时推进 2–4 个独立小改动/修 bug、而且中途经常会补需求或切走干别的**：本次实测里，统一收件箱（`Needs you / Ready / Working` 徽章）、自动隔离 worktree + 合并后自动清理、保护我本地未提交的草稿、`#n` 直接给运行中的任务加要求、以及合并后自动提醒其他任务 `Base behind`，确实比我开三四个终端窗口来回切、忘进度、手清 worktree 省心得多。
    - **刚接手陌生项目**：单对话摸底 + 随时在 UI 里配 Coordinator/Worker 不同模型，比记各家 CLI 参数顺手。
  - **什么情况下不会选 Yggdrasill（仍会回终端）**：
    - **要把提交直接 push 到注重 Git 历史规范的开源/团队仓库（当前版本下）**：只要它还把 `.yggdrasill/board.json` 写进每次 Merge、还生成重复同名中文 commit 且不让编辑/squash，我就得在合并后回终端 `rebase -i` 洗历史，或者干脆直接用终端自己掌控 commit。
    - **只需要快速做一个明确小改动，或者排查底层报错/账号认证问题**：终端里直接看 stdout/stderr、直接 `git diff` 反而比在窄抽屉里翻、或在 `History` 的 System briefing 里捞错误更快。
