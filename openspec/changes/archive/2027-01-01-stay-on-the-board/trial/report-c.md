# Yggdrasill 试用报告（很忙的开发者，主要看 Board，经常离开）

- 试用时间：2027-01-01 10:00:34 – 11:24:34（约 84 分钟，未超 90 分钟上限）
- 角色与配置：创业公司全栈开发者，白天开会多，每次只看两三分钟；Claude Code `Opus 5.6` 当 Coordinator，`Sonnet 5.6` 当 Worker；不使用 Docker；中文对话、希望用中文界面；尽量全程留在 Board 模式。
- 试用项目：`read-later`

---

## 1. 结论

**先修再用。**

当任务真的跑起来、产出进入 `Ready to merge` 时，Board 的分支树 + 右侧一键 Merge 确实省心，交付出的稍后读应用也能一次跑通、自动迁库、直接能用。但对我这种“发完需求就去开会，15 分钟后回来只扫一眼 Board”的用户来说，目前产品在**“需要你出面”的可见性**和**多任务无人值守推进**上存在硬断层，导致我第一次离开就白等 17 分钟，第二次多任务离开又被串行卡死在逐个点 Merge 上。

**最该改的一件事**：让 Board 真正成为能独立闭环的主工作台——至少做到两点：
1. **Coordinator 在对话里提问、给合并前风险提示或发重要说明时，必须在 Board 上立刻可见**（`Conversation` 标签页加未读/待回复角标，且把“等待回复”与“合并前注意事项”同步展示在 Board 右侧 `Needs your attention` 和 Merge 卡片上）；
2. **明确支持“Board 内直接发新需求/功能改动”以及合理的并行或连续推进策略**（不要点功能卡的 `Ask an agent` 就强制跳回 Conversation，也不要把 3 个独立需求默认锁死在“每做完一个就必须停下来等人工点 Merge”上）。

---

## 2. 最早失去信心的时刻 & 没耐心的用户会放弃的时刻

### 最早失去信心的时刻：10:43:57（任务 1 离开 15 分钟回来）
- **当时屏幕上是什么**：切在 Board 模式，正中间依然是大片空白卡片 `No board for read-later`（只有 `Draft the board` 和 `Refresh`），左侧 `TASKS 0 / No tasks yet.`，右上角 `Conversation` 标签没有任何红点或未读数字，顶部只有绿点 `Claude Code · Opus 5.6`。
- **截图**：[20270101_104357_20_task1_after15m_board_glance.png](shots/c-20270101_104357_20_task1_after15m_board_glance.png)
- **发生了什么**：切回 Conversation（[20270101_104511_21_task1_verify_conversation.png](shots/c-20270101_104511_21_task1_verify_conversation.png)）才发现 Coordinator 在 `10:28`（发出后仅 1 分钟）就发了一大段文字反问技术栈、范围和 Docker 验收。因为没触发问题卡片、Board 和 `Conversation` 标签上零提醒，我白白干等了 **17 分钟**。

### 没耐心的用户会放弃的时刻（两个明显退坑点）
1. **10:43–10:45（第一个退坑点，概率最高）**：冲着“用最少的注意力解决最多的问题”来，结果第一次发完需求离开 15 分钟回来，发现什么都没干、连一句“我在等你回答”的提示都没有。很多很忙的开发者会在这里直接关掉，觉得“还要我一直盯着聊天框，那跟普通聊天窗口有什么区别”。（截图同上：`20_task1_after15m_board_glance.png`、`21_task1_verify_conversation.png`）
2. **11:18（第二个退坑点）**：一口气提了 3 个改动想让它后台一起跑、自己去开会，结果 90 秒后看到 `#3 Waiting for #2 to merge`、`#4 Waiting for #3 to merge`，对话里写着：“`目前的顺序是 #2 去掉手填标题 → #3 标签 → #4 导出。每个任务通过审查后都要你点一次 Merge，下一个才会开始。`”这意味着我必须每隔两三分钟回来当一次“人肉 Merge 触发器”，根本离不了人。
   - **截图**：[20270101_111820_40_task4_check_90s_board.png](shots/c-20270101_111820_40_task4_check_90s_board.png)、[20270101_111853_42_task5_sent_vague.png](shots/c-20270101_111853_42_task5_sent_vague.png)

---

## 3. 每件事的结果与证据

| 编号与来源 | 原始首条消息 | 结果 | 关键证据与截图 | 是否绕开产品救场 |
| --- | --- | --- | --- | --- |
| **前置配置**（用户给定） | — | **部分完成**：Opus 5.6 / Sonnet 5.6 与项目路径配置顺利；**界面选中文无法完成**（Settings 全 5 个标签页无语言开关，连 Chrome `locale="zh-CN"` 也无效，界面全程英文）。 | [12_defaults_saved.png](shots/c-20270101_102233_12_defaults_saved.png)、[15_settings_project_configured.png](shots/c-20270101_102633_15_settings_project_configured.png)、[17_reopen_zh_locale.png](shots/c-20270101_102740_17_reopen_zh_locale.png) | 否（尝试用浏览器 `zh-CN` 仍未切换，放弃中文界面） |
| **任务 1**（用户给定）：发需求并离开 15 分钟，30 秒 Board 测试 | `做一个稍后读，能存链接、标记已读、搜索` | **拆分子结果**：① 30 秒 Board 测试**失败**（Board 全空无提示，以为挂了或卡住，实际 10:28 已反问、白等 17 分钟）；② 10:45 回复 `可以` 后 **完成**（约 8 分钟做出 18/18 测试通过、审查通过的首版，10:54 在 Board 直接 Merge 成功）。 | [18_task1_sent.png](shots/c-20270101_102759_18_task1_sent.png)、[20_task1_after15m_board_glance.png](shots/c-20270101_104357_20_task1_after15m_board_glance.png)、[21_task1_verify_conversation.png](shots/c-20270101_104511_21_task1_verify_conversation.png)、[26_task1_check_6m_board.png](shots/c-20270101_105402_26_task1_check_6m_board.png)、[27_task1_merge_clicked.png](shots/c-20270101_105434_27_task1_merge_clicked.png) | 否（被迫切回 Conversation 2 次） |
| **任务 2**（用户给定）：合并、按指引跑起来、存 5 条真实链接、标已读、搜索 | — | **完成**：从 Board 打开 Task #1 抽屉看到 `npm install && npm start` 和 `README.md`，照做 2 秒装完、启动 `http://127.0.0.1:3000`；成功存入 5 条真实链接并自动抓取标题，标记 Hacker News 已读并按已读筛选通过，搜索 `Node` 通过。 | [29_task1_detail_drawer.png](shots/c-20270101_105910_29_task1_detail_drawer.png)、[31_readlater_5_links.png](shots/c-20270101_111436_31_readlater_5_links.png)、[32_readlater_marked_read.png](shots/c-20270101_111537_32_readlater_marked_read.png)、[33_readlater_search_node.png](shots/c-20270101_111538_33_readlater_search_node.png) | 否 |
| **任务 3**（用户给定）：在 Board 功能卡发起改动 | `标题自动抓取，别让我手填`（带 `保存链接 rev 3` 锚点） | **拆分子结果**：① “直接在 Board 发起”**体验割裂**（点 `Ask an agent` 被强行跳回 Conversation）；② **功能完成并实测通过**（#2 约 2 分钟完成并合并，重启服务后手填标题框消失，仅留网址输入）。 | [35_task3_feature_card_save.png](shots/c-20270101_111549_35_task3_feature_card_save.png)、[36_task3_ask_agent_open.png](shots/c-20270101_111559_36_task3_ask_agent_open.png)、[40_task4_check_90s_board.png](shots/c-20270101_111820_40_task4_check_90s_board.png)、[48_readlater_after_task2_3.png](shots/c-20270101_112348_48_readlater_after_task2_3.png) | 否（被迫切回 Conversation） |
| **任务 4**（用户给定）：同时再要两件，三件一起跑时离开 15 分钟并做 30 秒测试 | `加标签`、`导出成 markdown` | **拆分子结果**：① **三件未真正并行**：被串成 `#2 → #3 → #4`，每步必须人工点 Merge 才启动下一个，无法“三件一起跑时离开 15 分钟”；② 因 90 分钟上限将至且本就串行阻塞，在合并 #2 后改为离开 3 分钟（11:19–11:22）回来做 30 秒 Board 测试：5 秒内看懂 `#3 Ready`、`#4/#5 Waiting`；③ **#3 标签已合并并实测通过**（旧库自动升级保留 5 条记录，成功给 Node.js 加标签 `技术`）；④ **#4 导出 Markdown** 在 11:24 结束时仍在 `Working`（到点未等完）。 | [40_task4_check_90s_board.png](shots/c-20270101_111820_40_task4_check_90s_board.png)、[44_task6_reopen_board_30s_glance.png](shots/c-20270101_112236_44_task6_reopen_board_30s_glance.png)、[49_readlater_tag_filter.png](shots/c-20270101_112400_49_readlater_tag_filter.png)、[51_final_board_loaded.png](shots/c-20270101_112424_51_final_board_loaded.png) | 否（但因 90 分钟上限缩短了第二次离开时长，照实记录） |
| **任务 5**（用户给定）：提含糊抱怨 | `列表看着有点乱` | **已观察到产品策略（#5 仍在排队待 #4 合并）**：没有先反问卡住，也没有乱改一通，而是基于当前代码直接建了 `#5 精简列表，让标题更突出` 排在 #4 后，并在对话里画出清晰的 2 行精简 ASCII 效果图，附一句“如果你觉得乱的是别的地方，比如排序或分组，告诉我，我来调整任务”。但 Board 上看不到这份草图，必须回对话才知道它打算怎么改。 | [42_task5_sent_vague.png](shots/c-20270101_111853_42_task5_sent_vague.png)、[47_task5_verify_conversation.png](shots/c-20270101_112309_47_task5_verify_conversation.png) | 否（被迫切回 Conversation 2 次：发消息 + 核实策略） |
| **任务 6**（用户给定）：关掉浏览器再打开 | — | **完成**：任务运行期间彻底关闭 Chrome 后重新打开 `http://127.0.0.1:4613/`（不带 token），立刻恢复登录态、选中项目 `read-later`、停在 `Board` 模式，标签页标题带 `(1) Yggdrasill`，可直接点 Merge 接上工作。 | [44_task6_reopen_board_30s_glance.png](shots/c-20270101_112236_44_task6_reopen_board_30s_glance.png) | 否 |
| **额外 1**（试用者自加）：查看 Board 的 `Graph` 关系图视图 | — | **结果不如预期**：文档宣传关系图有依赖箭头方便顺带检查，但实际点进 `Graph` 显示 `There are no relations on this board yet.`，7 个功能块零连线（即使 #4 明确依赖 #3）。 | [45_extra1_board_graph_view.png](shots/c-20270101_112256_45_extra1_board_graph_view.png) | 否 |
| **额外 2**（试用者自加）：点击顶栏一直亮圆点的 `• Commit to main` | — | **结果令人困惑**：点击后零弹窗、零提示、按钮依然保持 `• Commit to main`；约 1 分钟后才从 `HEAD` 哈希变化（`90a2ed0 → 1123793`）发现它其实默默提交了，但按钮圆点还没消。 | [46_extra2_commit_to_main.png](shots/c-20270101_112258_46_extra2_commit_to_main.png)、[51_final_board_loaded.png](shots/c-20270101_112424_51_final_board_loaded.png) | 否 |

---

## 4. 注意力账

- **总耗时**：84 分钟（10:00:34 – 11:24:34；含 15 分钟首次离开、3 分钟二次离开、若干外部模型响应等待）。无环境重启或人工干预事件。
- **发消息**：6 条（需求 4 条 + 回答问题 1 条 + 含糊抱怨 1 条）。
- **回答问题**：1 次（10:28 提出 → 10:45 才看见，**延迟 17 分钟**）。
- **审批命令弹窗**：0 次（只读审批 0 次；使用新项目默认的 `Autonomous` 沙箱模式）。
- **点 Merge**：3 次
  - Task #1：10:53 就绪 → 10:54 看见并合并（延迟 **1 分钟**，页面标注 `waiting 1 min`）；
  - Task #2：11:18 就绪 → 11:18 看见并合并（延迟 **< 1 分钟**）；
  - Task #3：11:22 就绪 → 11:22 看见并合并（延迟 **< 1 分钟**，刚好在 3 分钟离开回来时）。
- **被迫从 Board 切回 Conversation**：**5 次**
  1. 10:27：空 Board 只有 `Draft the board` 和 `Refresh`，没有发第一条需求的入口；
  2. 10:45：离开 15 分钟回来 Board 全空且无任何提示，被迫回对话查死活；
  3. 11:15：在 Board 点功能卡 `保存链接` 的 `Ask an agent`，界面直接强制跳转到 Conversation；
  4. 11:18：想发全局抱怨 `列表看着有点乱`，Board 无全局输入框；
  5. 11:23：想核实任务 5 到底先问没问、打算怎么改（Board 上只有任务名，看不到 ASCII 方案和“想改告诉我”提示，且直到这时才看到 #3 的合并前备份数据库警告）。
- **看不懂需要再查或停下来确认的次数**：**4 次**
  1. 找不到中文界面设置，翻遍 Settings 5 个标签页并重开 `zh-CN` 浏览器仍无效；
  2. #1 刚 Merge 完时显示 `18 results` 却同时显示 `4 untested`，几秒后才自己变绿；
  3. #2 刚 Merge 完时左侧显示 `Done 2 / #3 Working`，Board 右栏仍显示已合并的 `#2` 为 `Working now`；
  4. 顶部 `• Commit to main` 不知道何时该点，点了也没任何反馈且圆点不消失。

---

## 5. 问题清单（按对用户的影响排序）

### P0-1：在 Board 模式下，Coordinator 的反问与合并前重要提示完全不可见（亲眼看到，发生 2 次）
- **怎么走到这一步**：发完任务 1 后立刻切到 Board 离开 15 分钟；后来在 Board 直接点 Merge 合并 #3。
- **屏幕上显示什么**：Board 全程显示 `No board for read-later`、`TASKS 0`、`No tasks yet.`，右上角 `Conversation` 按钮无任何红点、数字或高亮（[20_task1_after15m_board_glance.png](shots/c-20270101_104357_20_task1_after15m_board_glance.png)）。而对话里早在 10:28 就发了“回复‘可以’就按 A + 上述功能 + 跳过隐藏验收开始”（[21_task1_verify_conversation.png](shots/c-20270101_104511_21_task1_verify_conversation.png)）；合并 #3 前对话里发了“`合并前：重启后，旧数据库会自动升级……建议先停掉服务，备份 data/read-later.db。`”（[47_task5_verify_conversation.png](shots/c-20270101_112309_47_task5_verify_conversation.png)），但 Board 的 Merge 卡片上只字未提（[44_task6_reopen_board_30s_glance.png](shots/c-20270101_112236_44_task6_reopen_board_30s_glance.png)）。
- **原本期待什么**：只要 Coordinator 在等我回复，Board 的 `Needs your attention` 和 `Conversation` 标签页都应高亮提醒（甚至直接在 Board 弹出可回复的问题卡）；合并前有数据备份等高风险提醒时，必须印在 `Ready to merge` 卡片上。

### P0-2：多需求被强行串行在逐个人工 Merge 上，破坏“离开去开会、回来一起收菜”的核心场景（亲眼看到，发生 1 轮共 4 个任务链）
- **怎么走到这一步**：连续提出 `标题自动抓取，别让我手填`、`加标签`、`导出成 markdown`，再追加 `列表看着有点乱`。
- **屏幕上显示什么**：左侧任务栏显示 `#3 Waiting for #2 to merge`、`#4 Waiting for #3 to merge`、`#5 Waiting for #4 to merge`（[40_task4_check_90s_board.png](shots/c-20270101_111820_40_task4_check_90s_board.png)、[44_task6_reopen_board_30s_glance.png](shots/c-20270101_112236_44_task6_reopen_board_30s_glance.png)）；对话原文“`目前的顺序是 #2 去掉手填标题 → #3 标签 → #4 导出。每个任务通过审查后都要你点一次 Merge，下一个才会开始。`”（[42_task5_sent_vague.png](shots/c-20270101_111853_42_task5_sent_vague.png)）。
- **原本期待什么**：如果任务之间存在代码依赖，至少允许 Worker 基于前一个已通过审查的候选分支继续叠做，让我开完会回来一起审/合并；或者在拆任务时尽量避免把三个小功能硬串成“每次都停下来等人工 Merge”。（推断：这是为了避免多分支改同一前端文件产生冲突，但把“等人工 Merge”做成硬门禁，对经常离开的用户代价极高。）

### P1-3：中文文档展示中文界面，但实际产品中找不到任何中文界面切换入口（亲眼看到，复现 2 次）
- **怎么走到这一步**：打开 Settings 依次检查 `Agents`、`Project`、`Profiles`、`Browsers`、`History` 全部 5 个标签页；随后将浏览器语言改为 `zh-CN` 并重启重开页面。
- **屏幕上显示什么**：全部界面仍为英文（`Conversation`、`Board`、`Needs your attention`、`No decisions pending` 等），仅有极个别无障碍文本漏出中文（如树根节点无障碍名 `read-later — 没测`）。截图：[02_settings.png](shots/c-20270101_100217_02_settings.png)、[05_settings_browsers.png](shots/c-20270101_100718_05_settings_browsers.png)、[17_reopen_zh_locale.png](shots/c-20270101_102740_17_reopen_zh_locale.png)。
- **原本期待什么**：既然 `README.zh-CN.md` 的截图全部是中文界面（`对话 / 看板`、`需要关注`），应该在 Settings 里能直接选中文，或默认跟随浏览器 `zh-CN`。

### P1-4：在 Board 上无法原地发需求，点功能卡 `Ask an agent` 会被强制踢回 Conversation（亲眼看到，发生 3 次）
- **怎么走到这一步**：想在空 Board 发第一个需求；后来在 `保存链接` 功能卡点 `Ask an agent`；后来想发全局反馈 `列表看着有点乱`。
- **屏幕上显示什么**：空 Board 只有 `Draft the board` 和 `Refresh`；非空 Board 也没有全局输入框；点功能卡 `Ask an agent` 直接切走了整个页面，变成 Conversation 视图并在底部加了一个 `保存链接 rev 3 ×` 锚点（[35_task3_feature_card_save.png](shots/c-20270101_111549_35_task3_feature_card_save.png) → [36_task3_ask_agent_open.png](shots/c-20270101_111559_36_task3_ask_agent_open.png)）。
- **原本期待什么**：如文档所说“在看板上点卡片或测试直接发消息”，希望在右侧面板就地弹出一个小输入框发完留在 Board，且 Board 顶部或底部有一个轻量的全局发需求入口。

### P2-5：左侧任务栏与 Board 顶栏的状态统计自相矛盾，且 Merge 后 Board 短暂显示陈旧状态（亲眼看到，计数矛盾发生 3 次，Merge 陈旧状态见过 1 次）
- **怎么走到这一步**：#2 Ready 时 #3/#4 排队；随后在 Board 点 `Merge` 合并 #2。
- **屏幕上显示什么**：
  - 左侧写 `Working 2`（把两个 `Waiting for #X to merge` 算进 Working），但 Board 顶栏写 `Working 0`（[40_task4_check_90s_board.png](shots/c-20270101_111820_40_task4_check_90s_board.png)、[44_task6_reopen_board_30s_glance.png](shots/c-20270101_112236_44_task6_reopen_board_30s_glance.png)）；
  - 合并 #2 后 2.5 秒（仅见过这一次），左侧已显示 `Done 2`、`#3 Working`，但 Board 右栏竟仍显示 `ACTIVE 保存链接 · Working now · #2 去掉手填标题，只自动抓取` 和 `1 Task merged`（[41_task2_merged_task3_unblocked.png](shots/c-20270101_111838_41_task2_merged_task3_unblocked.png)）。
- **原本期待什么**：`Waiting / Queued` 应从左侧 `Working` 中分出来，两边状态定义统一；点完 Merge 后 Board 应立刻同步刷新，不出现“已合并任务还挂着 Working now”的错觉。

### P2-6：`• Commit to main` 按钮含义不明且点击后零反馈（亲眼看到，仅点击过 1 次）
- **怎么走到这一步**：从第一个 Board 生成起，顶栏一直挂着带圆点的 `• Commit to main`；11:22 点了一次。
- **屏幕上显示什么**：点击后无弹窗、无 toast、无 loading，按钮依旧是 `• Commit to main`（[46_extra2_commit_to_main.png](shots/c-20270101_112258_46_extra2_commit_to_main.png)）；隔一会儿才从 `HEAD` 从 `90a2ed0` 变为 `1123793` 看出它其实提交了（[51_final_board_loaded.png](shots/c-20270101_112424_51_final_board_loaded.png)），但圆点依然在。
- **原本期待什么**：悬停或文案说明要提交的是什么（如“提交看板改动”），点击后给出“已提交 `<sha>`”提示并在无未提交改动时消掉圆点或隐藏按钮。

### P3-7：Graph 关系图缺少自动维护的依赖边 & 切回 Board 每次闪屏加载（亲眼看到，Graph 检查 1 次，闪屏出现 2 次）
- **怎么走到这一步**：点顶栏 `Graph` 按钮；以及从 Conversation 切回 Board。
- **屏幕上显示什么**：`Graph` 显示 `There are no relations on this board yet.`，7 个功能块互相孤立（[45_extra1_board_graph_view.png](shots/c-20270101_112256_45_extra1_board_graph_view.png)）；从 Conversation 切回 Board 每次先白屏显示约 1 秒 `Loading board... Fetching board scene for read-later.`（[43_board_after_task5_sent.png](shots/c-20270101_111854_43_board_after_task5_sent.png)、[50_final_board_state.png](shots/c-20270101_112402_50_final_board_state.png)）。
- **原本期待什么**：Coordinator 已知 `#4 导出` 依赖 `#3 标签`，应顺手维护 `relations` 让关系图有用；切回 Board 应优先展示缓存画面并在后台刷新。

### P3-8：Board 模式看不出 Coordinator 正在思考（亲眼看到，发生 2 次）
- **怎么走到这一步**：发完消息后立刻切到 Board。
- **屏幕上显示什么**：Conversation 底部的 `Starting...` / `Thinking...` 切到 Board 后完全消失，只剩顶栏胶囊里一个很小的蓝色圆点（[19_task1_leave_board.png](shots/c-20270101_102759_19_task1_leave_board.png)、[39_task4_back_to_board.png](shots/c-20270101_111616_39_task4_back_to_board.png)）。
- **原本期待什么**：顶栏胶囊在思考时直接显示 `Thinking…` 或微动效，让人一眼知道主 Agent 活着、没卡死。

---

## 6. 觉得好、不该改掉的地方

1. **Board 右栏的 `Ready to merge` 卡片和一键 Merge**：信息密度极佳——改动文件数、影响的功能标签、测试通过数（`18 passed` / `26 passed`）、`Review approved`、风险提示标签（`Existing tests modified`、`Dependency files changed`）全在一张小卡里，不切回对话直接点一下 `Merge` 就能落地，且实测 3 次 Merge 全部丝滑成功。
2. **分支树看板的可读性**：项目建起来之后，树状结构（`read-later → 链接管理 → 保存 / 已读 / 搜索 / 删除 / 标签 / 导出 / 列表`）配合绿勾、蓝色运行圈、虚线 Planned 图标，第二次 30 秒测试我只用了 5 秒就看清了全局。
3. **浏览器关闭重开的恢复体验**：关掉 Chrome 再直接打开 `http://127.0.0.1:4613/`，登录态、项目选择、Board 模式全部无缝恢复，连标签页标题都有 `(1) Yggdrasill` 提示待处理数，非常省心。
4. **默认 `Autonomous` 沙箱模式零审批打扰**：整个 84 分钟跑了多个任务，**0 次命令审批弹窗**，同时把 Merge 牢牢留给用户，完美符合“少打扰”的方向。
5. **Coordinator 对含糊需求（“列表看着有点乱”）的处理方式**：没有拿一堆选择题烦我，也没有一声不吭乱改，而是读完现有代码直接画出 2 行精简版 ASCII 示意图、把任务排进队列，同时告诉我“如果不对随时说”。这种“先给具体默认方案 + 可纠偏”的方式非常适合没时间的开发者。
6. **交付物质量扎实**：`read-later` 首版、去掉手填标题、加标签三次合并后都是 `npm start` 直接能跑，实测抓到了 5 个真实网站的标题，而且加标签时旧 SQLite 数据库自动无损升级，5 条历史链接和已读状态一条没丢。

---

## 7. 作为这位开发者的意见

### 缺什么
- **真正的 Board 级通知与待回复卡**：只要主 Agent 等我说话或发了合并前警告，Board 上必须一眼能看到并直接回，不用猜“是不是对话里有人找我”。
- **可无人值守推进的依赖任务流**：对有前后依赖的一串小需求，希望能“基于上一个已通过审查的分支自动接着做”，或允许我勾选“这一批审查通过后自动串接，最后我统一 Merge”，否则一开会就被阻塞在人工 Merge 上。
- **真正可用的中文界面开关**：至少与中文文档一致。
- **Board 内联发消息**：点卡片 `Ask an agent` 不跳走，且在 Board 顶部/底部能直接提新需求。

### 什么多余或过重
- **`Settings -> Agents` 默认展开 5 个 `Check could not complete` 的 Agent 列表**（Qwen/MiMo/DeepSeek/MiniMax/OpenCode）：我只用 Claude Code，每次打开设置看到一大块检查失败的卡片徒增焦虑，应该默认折叠在 `Unavailable` 一起。
- **对话里冗长的过程播报**：Coordinator 在 #1 合并前后发了多条大段文字，其实对我来说，把关键动作（“怎么跑”“有哪些没实测”“合并前先备份 DB”）浓缩成 3 行挂在 Merge 卡片和 Board 上就够了。
- **当前空着的 `Graph` 视图和意义不明的 `• Commit to main` 按钮**：如果关系图不自动维护、提交按钮不解释自己在提交什么，留在主工具栏只会分散注意力。

### 与“给一个 Claude Code 会话发一条长消息，回来再看”对比
> 注：本次未预算并运行单独的 Claude Code 对照实验，以下为基于本次实测注意力账（6 条消息、1 次回答、0 次审批、3 次 Merge、5 次被迫回对话）与我日常使用习惯的**判断**。

- **什么情况下会选 Yggdrasill**：
  - 当项目已经有多个模块，且我要**并行推进几个互不冲突的改动**（比如一个修后端、一个补导出、一个改文档），回来只想扫一眼树状图和 `Ready to merge` 卡片确认测试通过就点 Merge，不想读 2000 字聊天记录时；
  - 当我想让 Agent 在沙箱里放开手脚跑（0 审批），但又想守住 `main` 分支底线（必须我点 Merge 才进主分支）时。
- **什么情况下不会选它（还是直接开一个 Claude Code 会话）**：
  - 在修掉“Board 看不到反问”和“串行任务硬等人工 Merge”之前：**新项目冷启动**，或者**一口气提 3 个前后依赖的前端小改动然后去开会**——单开一个 Claude Code 会话发一条长消息把 3 件事写在一起，它反而能一气呵成全做完，不会做完第 1 件就停下来白等我回来点 Merge；
  - 只是改一个几分钟的小功能时，为了它多开一层项目管理、看板和逐个 Merge 显得太重。
