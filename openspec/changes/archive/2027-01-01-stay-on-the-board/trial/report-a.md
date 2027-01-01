# Yggdrasill 首次试用报告（空文件夹记账网页）

- **试用时间**：2027-01-01 01:18:53 CST – 01:36:28 CST（约 17.5 分钟；因本机已登录的两个 Agent 账号先后触及额度上限，且重置时间均晚于 90 分钟试用上限，于 01:36 停止并记录）
- **试用角色**：独立开发者，写过几年前端，平时开一个 Claude Code 终端干活；首次听说 Yggdrasill，只扫了一眼中文 README；不使用 Docker；期望中文界面；从空目录 `expenses` 开始。
- **过程日志**：[notes.md](file://notes.md)

---

## 1. 结论

- **结论：先修再用**（注：因环境额度阻塞，本次仅完整走通了**首次配对、Agent 配置、添加项目、首轮需求澄清、额度耗尽后的跨 Provider 切换、空仓库 Board 与侧边栏 Files 检查及页面刷新恢复**，未能走完“并行 Task 开发 → Merge → 实际运行验证 → 真实 Board 验收”核心闭环，因此结论基于已亲眼见到的首屏/冷启动体验给出。）
- **最该改的一件事**：**修好“新项目冷启动”与未完成入口的破绽**——允许添加空目录时直接在界面内初始化 Git 仓库（或给出明确操作提示），让尚无 `board.json` / 尚无提交的新项目打开 `Board` 时呈现清晰的空状态引导而不是 `Could not load board / Unable to process board` 死报错，并隐藏或补全左侧边栏暴露开发占位文案（`once the files API is available`）的 `Files` 入口。

---

## 2. 最早失去信心的时刻 & 没耐心的用户会放弃的时刻

> 下文严格区分**亲眼看到的界面事实**与**基于角色设定的耐心判断**。

### 最早失去信心的时刻（产品原因）
1. **01:20:26 – 01:21:57（打开后第 1–3 分钟）**
   - **屏幕上是什么**：
     - 浏览器 locale 为 `zh-CN`，但打开后全界面英文；点进 `Settings` 逐一翻遍 `Agents`、`Project`、`Profiles`、`Browsers`、`History` 5 个标签页，找不到任何语言切换设置（[012026_02_settings.png](shots/a-012026_02_settings.png)、[012049_04_settings_browsers.png](shots/a-012049_04_settings_browsers.png)）。
     - `Settings → Agents` 检测完后自动展开 `Couldn't be checked (5)`，把 5 个没装的 Agent（Qwen Code、MiMo Code、DeepSeek Harness、MiniMax Code、OpenCode）都标成 `Check could not complete`，占满弹窗下半屏（[012057_07_settings_agents.png](shots/a-012057_07_settings_agents.png)）。
     - 填完空文件夹路径 `expenses` 点 `Add project`，红框直接拒收：`Path must be an absolute, existing Git repository root`，既没有一键 `git init`，也没说要不要先做初始 commit（[012157_12_add_project_empty_err.png](shots/a-012157_12_add_project_empty_err.png)）。
2. **01:34:58（打开产品最核心卖点 `Board` 与侧栏 `Files` 时）**
   - **屏幕上是什么**：点右上角 `Board` 弹出虚线框报错：`Could not load board` / `Unable to process board` / `Retry`，点 `Retry` 依然报错（[013458_35_board_empty.png](shots/a-013458_35_board_empty.png)、[013514_37_board_retry.png](shots/a-013514_37_board_retry.png)）；点左侧 `Files` 展开半成品文案：`Read-only project files will appear here once the files API is available.`（[013458_36_files_tab.png](shots/a-013458_36_files_tab.png)）。

### 没耐心的用户会放弃的时刻（判断）
- **单纯从产品体验判断**：在 **01:21:57** 空文件夹被拒收、且发现既没有中文界面又要退回终端自己 `git init` 时，如果用户已经习惯在空文件夹里直接 `claude` 开干，就会开始犹豫；若在进入项目后顺手点了一下右上角 `Board` 看到 `Unable to process board` 和左侧 `once the files API is available`（**01:34:58**），大概率会判断“这工具还没做完”，在 15 分钟内关掉网页回到 Claude Code 终端。
- **本次实际中断点（环境因素，非产品缺陷）**：**01:24:58 – 01:28:21**，Claude Code 5 小时限额与 Codex 额度先后耗尽（分别到 03:30 和 03:50 才重置）。即便继续切到 Sonnet 5.6、Haiku 5.5、Codex 6.2 Sol 及未登录的 Gemini CLI / Kimi Code 均无法继续推进，真实用户此时也只能被迫暂停。

---

## 3. 每件事的结果与证据

| # | 任务（来源） | 发送的第一条消息（原文） | 结果 | 关键证据 | 绕开产品 / 救场 | 放弃点 |
|---|---|---|---|---|---|---|
| 1 | 把项目加进来，配置好，能开始说话（用户给定） | — | **Done with rescue**（子结果：Agent 配置 **Done**；添加项目 **Done with rescue**；界面切中文 **Gave up / 不支持**） | 成功进入对话页显示 `expenses`、`Claude Code · Opus 5.6`、`Conversation ready`（[012228_13_add_project_after_git_init.png](shots/a-012228_13_add_project_after_git_init.png)）；5 个 Settings 标签页均无语言选项（[012251_15_settings_project_bottom.png](shots/a-012251_15_settings_project_bottom.png)） | **我自己在终端救场**：因添加空目录报错 `Path must be an absolute, existing Git repository root`，切出界面执行 `git -C .../expenses init` 后再重试添加成功 | 若不懂 `git init` 或不愿离屏折腾，在 01:21:57 就会卡住 |
| 2 | 做能用的第一版记账网页、合并、运行、记 5 笔账并重启验证持久化（用户给定） | `帮我做个记账的网页，自己用` | **子结果拆解**：<br>① 首轮对话与方案澄清：**Done**<br>② 开发、合并、运行与记账验证：**Blocked by environment** | ① 01:23:16 发送原文，Coordinator（Opus 5.6）在 1 分钟内用中文回复方案 A/B/C 对比并主动跳过 Docker 隐藏验收（[012429_17_wait_1m.png](shots/a-012429_17_wait_1m.png)）。<br>② 01:24:58 回复确认后触发本机账号额度耗尽：Claude Opus/Sonnet/Haiku 均报 `You've hit your 5-hour limit · resets 3:30am (Asia/Shanghai) · out of usage credits`（[012458_18_reply_job2.png](shots/a-012458_18_reply_job2.png)、[013108_27_sonnet_wait_2m.png](shots/a-013108_27_sonnet_wait_2m.png)、[013435_34_haiku_test.png](shots/a-013435_34_haiku_test.png)）；Codex 6.3 Astra / 6.2 Sol 均报 `try again at 3:50 AM`（[012821_25_codex_wait_90s.png](shots/a-012821_25_codex_wait_90s.png)、[013347_33_codex_sol_test.png](shots/a-013347_33_codex_sol_test.png)）；Gemini CLI 与 Kimi Code 均未登录认证（[013230_31_gemini_cli_test.png](shots/a-013230_31_gemini_cli_test.png)、[013304_32_kimi_test.png](shots/a-013304_32_kimi_test.png)）。 | 无（未绕开，按界面指引尝试切换其他 Agent/模型均受环境额度或未登录限制） | 环境阻塞于 01:24:58（Claude）与 01:28:21（Codex） |
| 3 | 用完后提改动：“我想看每个月花了多少，按类别分”（用户给定） | 未发出 | **Blocked by environment** | 依赖任务 2 及可用 Agent 额度 | 无 | — |
| 4 | 还在做任务 3 时改主意：“类别我要能自己加”（用户给定） | 未发出 | **Blocked by environment** | 依赖任务 3 及可用 Agent 额度 | 无 | — |
| 5 | 全部合并后不看对话只看 Board 总结项目现状并与实际使用对比（用户给定） | — | **Blocked by environment**（但已测空项目态 Board，见下项） | 依赖任务 2–4 完成 | 无 | — |
| 6（我加的） | 检查空项目态 `Board`、`Files` 入口及刷新浏览器后的状态持久性（测试者补充） | — | **Done**（发现 2 个产品问题 + 1 项通过） | `Board` 持续报 `Could not load board / Unable to process board`（[013458_35_board_empty.png](shots/a-013458_35_board_empty.png)）；`Files` 显示 `Read-only project files will appear here once the files API is available.`（[013458_36_files_tab.png](shots/a-013458_36_files_tab.png)）；刷新页面后登录态、项目、对话与待发消息全部完整保留（[013535_38_after_reload.png](shots/a-013535_38_after_reload.png)）。 | 无 | 若在 01:34 看到 Board 报错和 Files 占位，很容易失去信心 |

---

## 4. 注意力账与运行统计

- **总耗时**：约 17.5 分钟（01:18:53 – 01:36:28）；无付费/额外开销（使用本机既有订阅，额度已满）。
- **发了几条消息**：**2 条**
  1. 01:23:16：`帮我做个记账的网页，自己用`（任务 2 原文）
  2. 01:24:58：`方案 A 可以，只在电脑用，跳过隐藏验收。第一版先简单点，能记收支、用预设分类、看记录列表就行，自定义分类、图表和导出先不做，尽快出个能用的第一版。`（回答方案确认）
- **回答几个问题**：**1 个**（Coordinator 提出的存储方案 / 首版功能 / 是否跳过 Docker 隐藏验收确认）。
- **批准几次命令**：**0 次**（其中只读命令 0 次；未能进入 Task worker 执行阶段）。
- **点了几次 Merge**：**0 次**（未能进入交付阶段）。
- **看不懂需要查/试探的次数**：**4 次**
  1. 找中文界面切换：翻完 Settings 全部 5 个标签页并滚到底，确认不存在（01:20:26 – 01:22:51）。
  2. 配 Coordinator 时的 Workers 状态：保存前显示 `Coordinator only — No workers are configured in the allowed pool.`，不确定是否必须手动点 `+ Add worker`，保存后才发现它自动加了一条（01:21:28）。
  3. `Settings → Project` 底部的 `Acceptance`（`Default image`、`Setup network: Bridge`、`Read-only cache mounts`）：界面无任何解释文字，不清楚和不开启 Docker 有什么关系，只能先忽略不动（01:22:51）。
  4. `Board` 的 `Unable to process board`：完全没有说明原因，点了 `Retry` 也毫无信息变化（01:34:58 – 01:35:14）。
- **每次“需要我”到看见隔了多久**：
  1. Coordinator 首轮回复提问（01:23 回复 → 01:24:29 看见）：约 **1 分钟**。
  2. Opus 5.6 限额报错（01:25 报错 → 01:24:58 实时看见）：**即时（<5 秒）**。
  3. Codex 6.3 Astra 限额报错（01:27 报错 → 01:28:21 看见）：约 **1 分 20 秒**。
  4. Sonnet 5.6 限额报错（01:28 报错 → 01:31:08 看见）：约 **3 分钟**。
- **环境事件（非产品缺陷）**：
  - 01:24:58：本机 Claude Code 账号触及 5 小时用量上限（`resets 3:30am (Asia/Shanghai) · out of usage credits`），Opus 5.6 / Sonnet 5.6 / Haiku 5.5 均不可用。
  - 01:27（01:28:21 看见）：本机 Codex 账号触及用量上限（`try again at 3:50 AM`），6.3 Astra / 6.2 Sol 均不可用。
  - 01:32 – 01:33：本机 Gemini CLI（`invalid_grant`）和 Kimi Code（`Authentication required`）均未登录。

---

## 5. 问题清单（按对用户的影响排序）

### P1. 新项目（刚 `git init` 的空仓库）点进核心页面 `Board` 直接报错且无法恢复
- **怎么走到这一步**：按报错提示对空目录执行 `git init` 并成功添加到 Yggdrasill 后，点击右上角 `Board` 切换看板视图；随后点击 `Retry`。
- **屏幕上显示什么**（原文）：
  > `Could not load board`
  > `Unable to process board`
  > `[Retry]`
- **原本期待什么**：哪怕还没有代码或 `.yggdrasill/board.json`，看板也应该展示清晰的空状态说明（例如“还没有生成看板，在对话里让 Coordinator 先梳理或开工后会自动创建”），而不是一个含糊的通用错误和无效的 `Retry` 按钮。
- **亲眼看到的 vs 猜的**：亲眼看到 `Could not load board / Unable to process board` 且点击 `Retry` 复现；**猜测**是空 Git 仓库尚无初始 commit 或尚无 `.yggdrasill/board.json` 导致后端读取失败（未读源码验证）。
- **截图**：[013458_35_board_empty.png](shots/a-013458_35_board_empty.png)、[013514_37_board_retry.png](shots/a-013514_37_board_retry.png)

### P2. 中文文档配了中文界面截图，但实际产品全英文且完全没有语言切换入口
- **怎么走到这一步**：以 `zh-CN` 浏览器环境打开配对链接，首页全英文；依次点开 `Settings` 的 `Agents`、`Project`、`Profiles`、`Browsers`、`History` 全部标签页并滚动到底查找中文设置。
- **屏幕上显示什么**（原文）：首页 `No project selected / Add a local Git repository to start a project conversation and feature board.`，全部设置页标签和选项均为英文，无任何 Language / 语言选项。
- **原本期待什么**：既然提供了 `README.zh-CN.md`（里面还展示了中文界面截图），至少应当跟随浏览器语言自动显示中文，或在 Settings 里提供语言切换开关。
- **亲眼看到的 vs 猜的**：亲眼看到整个界面无语言选项（复核了添加项目前后全部 Settings 标签页）。
- **截图**：[012011_01_pair.png](shots/a-012011_01_pair.png)、[012026_02_settings.png](shots/a-012026_02_settings.png)、[012251_15_settings_project_bottom.png](shots/a-012251_15_settings_project_bottom.png)

### P3. 从空文件夹新建项目被直接拒收，缺少初始化 Git 引导
- **怎么走到这一步**：点 `+ Add project`，输入新建的空目录 `expenses`，点击 `Add project`。
- **屏幕上显示什么**（原文）：
  > `Path must be an absolute, existing Git repository root`
- **原本期待什么**：对于“想从零建一个新项目”的独立开发者，要么提供“这是一个普通目录，是否帮你执行 `git init`？”按钮，要么明确提示需要切回终端运行 `git init`（并说明是否需要初始 commit）。
- **亲眼看到的 vs 猜的**：亲眼看到红框拒收，切回终端 `git init` 后即可添加成功（只测过一次空目录场景）。
- **截图**：[012157_12_add_project_empty_err.png](shots/a-012157_12_add_project_empty_err.png)

### P4. 侧边栏 `Files` 入口露出未完成的开发占位文案
- **怎么走到这一步**：添加项目后点击左侧栏的 `Files`。
- **屏幕上显示什么**（原文）：
  > `Read-only project files will appear here once the files API is available.`
- **原本期待什么**：要么能看到项目目录/文件树，要么在功能未上线前不要把 `Files` 放在常驻侧边栏里；出现 `once the files API is available` 这种面向开发者的占位语会让新用户怀疑产品整体成熟度。
- **亲眼看到的 vs 猜的**：亲眼看到（只点开确认过一次）。
- **截图**：[013458_36_files_tab.png](shots/a-013458_36_files_tab.png)

### P5. 切换 Coordinator Provider 时不联动提示更新 Workers，易留“隐形额度坑”
- **怎么走到这一步**：Claude Code 额度耗尽后，点顶部红条的 `Open agent settings`，把 Coordinator 从 `Claude Code` 切换成 `Codex`。
- **屏幕上显示什么**（原文）：Coordinator 已变为 `Codex`，但下方 `Workers` 仍保持 `Claude Code | Opus 5.6`，没有任何联动提示或“同时替换同源 Workers”的选项。
- **原本期待什么**：既然是因为某个 Provider 额度耗尽而切走 Coordinator，界面应提示“Workers 仍在使用 Claude Code，是否一并切换到 Codex？”，避免用户只改了主 Agent，开工后子任务立刻又撞上同一个额度墙。
- **亲眼看到的 vs 猜的**：亲眼看到 Workers 不会联动变更；后面是否真的撞墙因额度阻塞未实测，属于合理判断。
- **截图**：[012545_20_codex_models.png](shots/a-012545_20_codex_models.png)

### P6. `Settings → Agents` 默认展开 5 个未安装/检测失败的 Agent，噪音过大且重复触发检测
- **怎么走到这一步**：首次打开 `Settings → Agents` 等待检测完成；后续因额度切换再次打开 `Settings → Agents`。
- **屏幕上显示什么**（原文）：`Couldn't be checked (5)` 默认处于展开状态，列出 5 行 `Check could not complete` + `Recheck` 按钮（Qwen Code、MiMo Code、DeepSeek Harness、MiniMax Code、OpenCode）；每次重新打开 Agents 设置还会再次进入 `Checking 4…`。
- **原本期待什么**：检测失败或未配置的 Agent 默认应该像 `Unavailable (3)` 一样折叠收起，只突出用户已登录/可用的 Agent；不要每次切进设置页又重跑一轮检测。
- **亲眼看到的 vs 猜的**：亲眼看到两次打开均默认展开且二次打开重新触发检测。
- **截图**：[012057_07_settings_agents.png](shots/a-012057_07_settings_agents.png)、[013122_28_check_gemini_cli.png](shots/a-013122_28_check_gemini_cli.png)

### P7. 多次切换 Agent 失败后，聊天区底部无标签堆叠原始错误行
- **怎么走到这一步**：在 01:25 – 01:34 间先后尝试 Opus 5.6、Codex 6.3 Astra、Sonnet 5.6、Codex 6.2 Sol、Haiku 5.5。
- **屏幕上显示什么**（原文）：聊天底部连续堆了 5 条带红竖线的原始报错文字（交替出现 `You've hit your 5-hour limit…` 和 `You’ve hit your usage limit…`），没有时间戳、也没有标明哪条来自哪个 Agent/模型，且无法折叠或清除。
- **原本期待什么**：每条错误标清时间戳和来源模型，或同一条待发消息的多次重试错误只保留最新一条/折叠历史错误。
- **亲眼看到的 vs 猜的**：亲眼看到 5 条堆叠且刷新后仍全部保留。
- **截图**：[013435_34_haiku_test.png](shots/a-013435_34_haiku_test.png)、[013535_38_after_reload.png](shots/a-013535_38_after_reload.png)

### P8. 首次保存 `App defaults` 前后 Workers 显示反差 + `Acceptance` 设置缺说明（轻度困惑）
- **怎么走到这一步**：首次配置 `App defaults` 选中 Coordinator = `Claude Code · Opus 5.6` 后，保存前看 Workers 框；添加项目后打开 `Settings → Project` 滚到底部。
- **屏幕上显示什么**（原文）：
  - 保存前 Workers 显示虚线框 `Coordinator only — No workers are configured in the allowed pool.`，点 `Save defaults` 后突然自动多出一行 `Claude Code | Opus 5.6`（[012128_09_opus_selected.png](shots/a-012128_09_opus_selected.png) → [012128_10_saved_defaults.png](shots/a-012128_10_saved_defaults.png)）。
  - `Project` 设置底部 `Acceptance` 栏直接露出 `Default image`、`Setup network: Bridge`、`Read-only cache mounts`，没有一行说明文字解释这是干什么的、没装 Docker 要不要填（[012251_15_settings_project_bottom.png](shots/a-012251_15_settings_project_bottom.png)）。
- **原本期待什么**：保存前就提示“未添加 Worker 时，保存会自动把 Coordinator 加入 Worker 池”；`Acceptance` 区域加一句“用于 Docker 隐藏验收测试，不启用可留空”或折叠进高级设置。
- **亲眼看到的 vs 猜的**：亲眼看到（首次配置见到一次）。

---

## 6. 觉得好、不该改掉的地方

1. **配对登录与刷新持久性很稳**：打开一次性配对链接直接进入，刷新浏览器后登录态、项目选择、对话记录、待发消息状态全部不丢（[012011_01_pair.png](shots/a-012011_01_pair.png)、[013535_38_after_reload.png](shots/a-013535_38_after_reload.png)）。
2. **Coordinator 的首轮中文方案澄清质量很高**：面对模糊的一句话“帮我做个记账的网页，自己用”，没有盲目开干，而是用简明表格给出 A/B/C 方案和取舍、默认推荐本机 + SQLite，并且**自己检测到未运行 Docker，用大白话解释了“隐藏验收测试”并主动建议跳过**，没有因为 Docker 没开卡死用户（[012429_17_wait_1m.png](shots/a-012429_17_wait_1m.png)）。
3. **额度耗尽与跨 Provider 切换的“不丢消息”机制很靠谱**：
   - 顶部错误条明确标出 `Coordinator quota exhausted`、具体 `Model`、触发时间以及 `1 message is waiting for the coordinator.`，直接给 `Try again` 和 `Open agent settings` 两个直达按钮（[012458_18_reply_job2.png](shots/a-012458_18_reply_job2.png)）。
   - 切换 Coordinator provider 时有内联确认卡片 `Switch coordinator provider?`，清楚解释会携带项目 briefing 开新会话；误点关闭有 `Discard unsaved changes?` 保护（[012604_22_after_switch_codex.png](shots/a-012604_22_after_switch_codex.png)）。
   - 切完回到对话页，待发消息还在，底部直接给一个 `Start now` 按钮续跑，不用重新复制粘贴（[012626_24_back_to_chat_codex.png](shots/a-012626_24_back_to_chat_codex.png)）。
4. **Autonomous 模式的安全边界写得透明坦诚**：`Settings → Project` 里明确分两段列出 `Not protected`（命令不问直接跑、可联网、可读非黑名单文件含 Keychain）和 `Still protected`（Merge 归你、worker 无法 git push、屏蔽 `~/.ssh`/`~/.aws`/`~/.npmrc`、只能写自己的 worktree），让开发者心里有底（[012237_14_settings_project_selected.png](shots/a-012237_14_settings_project_selected.png)）。
5. **模型自动发现做得顺手**：选 Claude Code / Codex 后点模型下拉就能直接看到清晰的模型名与 ID（如 `Opus 5.6 / opus`、`Sonnet 5.6 / sonnet`、`6.3 Astra / gpt-6.3-astra`），不需要用户自己背 model string（[012113_08_claude_models.png](shots/a-012113_08_claude_models.png)、[012545_20_codex_models.png](shots/a-012545_20_codex_models.png)）。

---

## 7. 作为这位开发者的意见

> **说明**：由于本机账号额度在开工阶段耗尽，**本次未能完成与“一个 Claude Code 终端”在实际写代码、改需求、并行任务与看板验收上的实测对比**；以下对比与选型意见属于**基于本次首轮体验与产品文档的判断**。

- **缺什么**：
  1. **真正可用的中文界面**（或至少与中文 README 对齐，不要让用户看完中文截图进来只见到纯英文）。
  2. **零门槛新项目初始化**（允许选空目录时一键 `git init`，且空仓库进 `Board` 是优雅空态而非报错）。
  3. **多 Agent 额度耗尽时的顺滑接力**：切 Coordinator 时可选“把同源 Workers 一并切换”。
- **什么多余**：
  1. `Settings → Agents` 默认展开的一排 `Couldn't be checked (5)` 未装 Agent 列表。
  2. 尚未实现的 `Files` 侧边栏入口及开发期占位语。
  3. `Settings → Project` 里直接暴露给默认用户的 `Acceptance` Docker 参数区块（以及 `History` 里的 `Legacy M1–M7 sessions` 历史归档，对新用户完全是内部术语噪音，见 [012049_05_settings_history.png](shots/a-012049_05_settings_history.png)）。
- **和我平时的做法（一个 Claude Code 终端）相比（判断）**：
  - **什么情况下会选 Yggdrasill**：当项目已经有一定规模（已有 Git 仓库和多模块功能）、需要同时推进 2 个以上互不干扰的需求/修复、且不想自己在多个终端窗口和 git worktree 之间来回切、又想在同一个界面里随时在 Claude 和 Codex 之间切换并保留上下文时，Yggdrasill 的“一个对话 + 隔离 worktree + 统一 Merge + 看板全局视图”是有明显价值的。
  - **什么情况下不会选它（会回到一个 Claude Code 终端）**：像今天这样**从空目录快速撸一个个人小工具**——终端里 `mkdir expenses && cd expenses && claude` 三秒就能直接开工；而进 Yggdrasill 还要先配 Agent、手动 `git init`、面对纯英文设置和报错的空 Board，前期摩擦远大于单任务收益。小工具、一次性脚本、强交互的快速原型，我还是会直接用单个 Claude Code 终端。
