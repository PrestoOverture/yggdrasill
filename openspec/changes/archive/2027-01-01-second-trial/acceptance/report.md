# Live run on 2027-01-01, 21:46–22:18

Tester: Gemini Neon, mouse and keyboard in headless Chrome, Bun 1.5.0, `main` at `063fdc3`, fresh data folder. Steps 1–11 belong to this change (Claude Code with Sonnet 5.6), steps 12–18 to `antigravity-agent`. Only two of the screenshots are kept.

## What came of it (Claude)

- Success Condition 2 holds: Vite, React and Vitest built, tested and merged, and `vite.config.ts` has nothing about file access. No approvals. After the last Merge the checkout folder was empty.
- **"16 tests not bound" was a fault of the server, not of the coordinator.** It had bound every new test one minute after the Merge, two of them with their template (`连续天数 > %s`). A Vitest report puts the suites into the case's name, and the server took all of it for the title, so no template inside a `describe` ever matched. Fixed with a test. Running the tests again on the same project: none of the features is "not tested" any more.
- **"MCP Tool set_commit_message, failed":** after the restart the worker called the tool under the earlier connection's server name, which `agy` refused, and then under the present one. The name stays random on purpose: with a lasting name a server in the project's own settings could pass for ours. The row now shows the tool's name only.
- Two features read as outdated because Task #2 changed tests that were bound before. This is the present rule; see `openspec/ideas.md`.

---

# Yggdrasill 首次试用测试报告

测试环境：macOS，headless Chrome（1440×900，语言 `zh-CN`，独立 profile `~/projects/dogfood-runs/h/.browser`），服务端 `http://127.0.0.1:4616`。测试时间：21:46–22:18（总计约 32 分钟）。

---

## 一、逐步检查结果表

| 步骤 | 时间 | 结果 | 所见现象 | 截图 |
| --- | --- | --- | --- | --- |
| 1 | 21:48–21:49 | 通过 | 打开「设置 → Agent」，主 Agent 与 Worker 1 均选择了 `Claude Code` + `Sonnet 5.6`（非默认模型）并点击「保存默认设置」，提示「已保存应用默认 Agent 设置。」。顺带注意到 Worker 1 的 Agent 下拉列出了 5 个「未能检查」的 Agent，而主 Agent 下拉仅列出已就绪的 5 项。 | `01-settings-agent-saved.png` |
| 2 | 21:50–21:51 | 通过 | 添加空目录 `~/projects/dogfood-runs/h/habits`，弹出提示确认初始化 Git 仓库并建空提交，点击「创建仓库」后进入对话页（顶栏显示 `Claude Code · Sonnet 5.6`）。发送中文需求后 24.5 秒主 Agent 回复并给出「需要回复」的方案确认卡片，简短回复「好，尽快开工」后立即排入任务 #1。 | `02-project-added.png`、`02-coordinator-reply.png` |
| 3 | 21:51–21:55 | 部分通过 | 对话流中的任务行实时展示 Worker 活动文字并动态变化（`正在运行命令` ↔ `思考中` ↔ `正在处理`），进入 `检查中` / `审查中` / `已就绪` 后活动文字消失；全程行高与坐标固定（`y=330, h=23`），无任何跳动。切换到「看板」，右侧「进行中」卡片同样显示 `正在运行命令`，完成后消失。**差异点**：左侧栏「任务」列表行始终仅显示 `进行中` / `审查中` / `就绪`，不显示具体活动文字（位置高度固定 `h=47`，无跳动）。 | [03-task-check-now.png](shots/03-task-check-now.png)、`03-task-board-running.png`、`03-task-running-1.png`、`03-task-done.png`、`03-task-board-done.png` |
| 4 | 21:55 | 通过 | 合并前在对话流任务行、底部就绪条及看板「可合并」卡片中，「合并」按钮旁的提交主题 `Add a small habit tracker built with Vite, React and TypeScript` 均完整可读、无截断（看板卡片中自动换行显示完整），旁有「编辑」按钮。点击「合并」约 1 秒后合并成功。 | `04-before-merge.png`、`04-after-merge.png` |
| 5 | 21:56 | 通过 | 按 README 与主 Agent 指引在 `habits` 运行 `npm ci && npm run dev`，在浏览器打开 `http://localhost:5173/`，实测添加两个习惯、今日打卡（显示「连续 1 天」「✓ 今日已打卡」及近 7 天记录）、刷新验证 `localStorage` 持久化及删除习惯，均正常；随后停止开发服务器。 | `05-habits-app.png` |
| 6 | 21:56 | 通过 | 检查 `habits/vite.config.ts` 及全部 git 历史与源码：未发现任何因 Worker worktree 路径产生的 `server.fs`、`.git` 或 worktree 相关配置。`vite.config.ts` 仅含 `plugins: [react()]` 与 `test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' }`。 | 无（代码与 git 历史检查） |
| 7 | 21:57 | 部分通过 | 合并（21:55:43）2 分钟后（21:57:50），未点击任何测试按钮直接切到看板：顶栏已自动完成一次运行（`上次运行已完成 · 3ff722e · 1月1日 21:55 · 30 条结果`）。3 个功能下共 14 个样例已自动绑定并标为「已通过 · 未验证」（管理习惯 3/3、打卡与记录 6/7、本地保存 5/6，另有 2 个样例为「未测试：上次运行未包含此测试」），但仍有 **16 个测试未绑定**（30 条结果中超过一半未绑定，旁有「请主 Agent 绑定」按钮）。 | `07-board-2min-after-merge.png`、`07-board-feature-detail.png`、`07-board-feature-storage.png` |
| 8 | 21:58–22:02 | 部分通过 | 发送第二个功能（习惯备注 + 单元测试），在任务 #2 运行中发送第三个小需求（顶部「今日进度」+ 测试），主 Agent 自动将其并入任务 #2；22:00:27 合并（37 项测试通过）。2 分钟后（22:02:35）未点击任何测试按钮查看看板：已自动跑完（`37 条结果`），新增「习惯备注」（2/3 样例已通过·未验证，1 未测试）与「今日进度」（1/1 已通过·未验证）；同时「管理习惯」1 个样例变为「待重检（测试在绑定后发生了变化）」，未绑定测试增至 **20 个测试未绑定**。 | `08-task2-before-merge.png`、`08-task2-after-merge.png`、`08-board-after-all-merges.png`、[08-board-feature-detail.png](shots/08-board-feature-detail.png) |
| 9 | 22:00 | 通过 | 复查 `habits` 中主 Agent 全部消息：按钮名均与屏幕中文文案一致（3 次称 `点"合并"即可` / `可以点"合并"了`）；未提及任何工具调用名或工具报错；仅以自然语言说明环境限制（`隐藏验收测试：目前 Docker 未运行，无法执行，建议跳过`、`页面还没在真实浏览器里看过`）。 | `04-before-merge.png`、`08-task2-after-merge.png` |
| 10 | 21:58–21:59 | 通过 | 位于对话底部时：发送消息后及主 Agent 回复到达后，最新消息均完整处于视口内且未被底部栏遮挡（`distToBottom=0`，消息底边在容器底边上方 14px 处）。发送第 3 个需求后立即用滚轮上滚至 `scrollTop=0`，主 Agent 新回复到达后 `scrollTop` 维持 `0`，文本未跳回底部。 | `10-scroll-after-send.png`、`10-scroll-after-reply.png`、`10-scroll-stayed-up.png` |
| 11 | 22:00 | 通过 | 全部合并后检查 `~/projects/dogfood-runs/h-checkouts`：无任何残留文件或子目录，`du -sh` 为 `0B`。 | 无（终端目录检查） |
| 12 | 22:03 | 通过 | 在「设置 → Agent → Antigravity 账号」新增账号 `试用`：显示 `未登录`，下方说明「登录后才能选为主 Agent 或执行 Agent。」；主 Agent 与 Worker 1 下拉菜单中该项均禁用并标为 `试用 — 请先登录`，原因一目了然。 | `12-account-added.png` |
| 13 | 22:04 | 通过 | 点击「登录」后出现两步引导（`1. 打开 Google 登录页` + `15 分钟后过期` + 蓝色按钮、`2. 粘贴验证码或跳转后的网址` + `提交`/`取消`）；未打开或复制地址。点「取消」正常退回；再次点「登录」后关闭并重开设置，登录流程完整保留。 | `13-login-steps.png`、`13-login-reopen.png` |
| 14 | 22:04–22:05 | 通过 | 粘贴 `hello world` 提交后提示「请粘贴 Google 页面上的验证码或跳转后的网址，当前登录仍在等待。」且登录继续保持；再粘贴伪造码 `4/0Axxxxxxxxxxxxxxxx` 提交后返回清晰拒绝「Antigravity 拒绝了验证码，请重新开始登录。」，恢复「登录」按钮可重新开始。轻微视觉问题：第一条提示出现时下方「取消」按钮被弹窗底部略微裁切。 | `14-code-hello-world.png`、`14-code-invented.png` |
| 15 | 22:05 | 通过 | 点击「删除」后出现内联二次确认「删除“试用”及其登录状态？」，再次确认「删除」后 `试用` 从账号列表中彻底移除。 | `15-account-deleted.png` |
| 16 | 22:06–22:07 | 通过 | 新建空目录项目 `~/projects/dogfood-runs/h/quotes`，当前项目主 Agent 与 Worker 1 均选本机登录的 `Antigravity (Gemini)` + `Gemini Neon` 并保存。发送留白需求（主题语言与视觉风格待定），等待 61.8 秒后主 Agent 提问并弹出确认卡片；全程权限审批次数：**0**。细节：消息末尾写「通过上方卡片确认」，但卡片在下方。 | `16-quotes-agent-settings.png`、`16-quotes-coordinator-question.png` |
| 17 | 22:08–22:15 | 通过 | 回复自定义方案 93.4 秒后任务 #1 启动；运行满 30 秒时停止并重启服务端，浏览器保持登录并在 2 秒内自动重连，任务 #1 显示 `已中断` 与蓝色 `继续` 按钮。点击 `继续` 后 Worker 接续完成开发与 15 项测试并通过审阅（未重复执行重启前已做过的 `ls/git status/get_board`；耗时 4 分 32 秒，审批次数 0）。对话和任务面板中**未见任何上下文丢失提示**。 | `17-before-restart.png`、`17-after-restart-interrupted.png`、`17-task-panel-resumed.png`、`17-task-ready-after-resume.png` |
| 18 | 22:16–22:17 | 部分通过 | 询问主 Agent 重启前敲定的方案：主 Agent 准确复述了我们覆盖其默认建议的全部 5 项决策。点击「合并」1 秒成功。但在排查内部字样时，右侧「任务面板 → 对话」中发现多处 Agent 内部实现细节暴露，包括红框条目 `MCP Tool set_commit_message`（`失败`）、`Run update_steps`、`get_board`、`空闲: 有效模式：自主` 以及内部 worktree/session 绝对路径（主对话流本身未出现 `MCP Tool …`）。 | `18-coordinator-memory-reply.png`、`18-quotes-after-merge.png`、`18-mcp-tool-internal-line.png` |

---

## 二、超过 30 秒的等待记录

1. **21:51:24–21:55:04（约 3 分 40 秒）**：`habits` 任务 #1（Claude Code · Sonnet 5.6）从回复确认卡片到实现 19 个文件、跑完 30 项 Vitest 测试并完成审查就绪。
2. **21:58:28–22:00:26（约 1 分 58 秒）**：`habits` 任务 #2（Claude Code · Sonnet 5.6，含中途并入的第 3 个小需求）从派发到完成 37 项测试并通过审查。
3. **22:06:45–22:07:47（61.8 秒）**：`quotes` 首次向 `Antigravity (Gemini) · Gemini Neon` 主 Agent 发消息到收到首条回复与确认卡片（期间有较长时间界面内容无变化）。
4. **22:08:14–22:09:47（93.4 秒）**：`quotes` 回复方案确认卡片后，等待 `Antigravity (Gemini) · Gemini Neon` 主 Agent 创建并启动任务 #1。
5. **22:10:42–22:15:13（4 分 32 秒）**：`quotes` 重启服务端并点击「继续」后，任务 #1（Antigravity · Gemini Neon）恢复执行、完成全部代码与 15 项测试并通过审阅。

---

## 三、作为首次使用者看不懂或感到困惑的文案与问题

1. **「隐藏验收测试」与 Docker 提示**（`habits` 21:50、`quotes` 22:07）：两个项目的主 Agent 在首轮确认卡片里都提到「隐藏验收测试：目前 Docker 未运行，无法执行，建议跳过」。首次使用者不知道什么是「隐藏验收测试」，也不知道为什么写个纯前端小应用会牵涉到 Docker。
2. **「已通过 · 未验证」与「3 个样例中有 3 个通过但无独立验收证明」**（`habits` 看板，21:57）：测试全部通过（绿色勾），却同时标注「未验证」「无独立验收证明」，新用户容易困惑到底是测过了还是没测过。
3. **「自动证伪检查已关闭 / 0 已证伪 · 0 仍通过 · 0 出错 · 0 缺失」与「回退检查（仅供参考）」**（`quotes` 任务面板，22:15）：出现在任务审阅卡片中，术语偏内部工程化，缺乏简短解释。
4. **「JUnit 报告输出」**（`quotes` 22:07）：主 Agent 在方案说明中直接向用户提及 `node --test 自动化测试（含 JUnit 报告输出）`，对只想做个简单单页网站的用户属于不必要的内部测试上报细节。
5. **任务面板中的 Agent 内部条目**（`quotes` 任务面板 → 对话，22:15–22:17）：`MCP Tool set_commit_message`（失败）、`Run update_steps`、`get_board`、`空闲: 有效模式：自主`、`YGG_JUNIT_PATH=/tmp/quotes-junit.xml` 以及 `~/projects/dogfood-runs/data/h/antigravity/sessions/...` 内部路径，对普通开发者来说读起来像调试日志而非产品界面。
6. **方位指代错误**（`quotes` 主 Agent 22:07）：消息末尾写「等你通过上方卡片确认偏好后我就立刻开始」，但实际的确认卡片固定在输入框**上方、对话流下方**（屏幕底部）。

---

## 四、按严重程度排序的问题清单（事实与推测分开）

### 1. 高优先级：任务面板对话中暴露 Agent 内部工具名、报错与内部路径（Step 18）
- **所见事实**：在 `quotes` 项目的右侧「任务面板 → 对话」标签中，直接向用户展示了 `MCP Tool set_commit_message`（红框标注 `失败`，随后又出现一条 `set_commit_message` `已完成`）、多次 `Run update_steps`、`get_board`、`空闲: 有效模式：自主`，以及包含 `h-checkouts/...` 与 `data/h/antigravity/sessions/...` 的完整内部绝对路径和 `YGG_JUNIT_PATH` 命令（见 `18-mcp-tool-internal-line.png`）。
- **推测原因**：Antigravity Worker 的工具事件/状态流在渲染到任务面板对话记录时，未对内部工具前缀（`MCP Tool `）、计划工具（`update_steps`）以及内部 harness 状态（`空闲: 有效模式：自主`）做过滤或人性化映射，且失败重试的内部 MCP 调用也以醒目红框直接呈现。

### 2. 中优先级：合并后自动测试虽已运行，但过半测试用例仍处于「未绑定」且出现「未测试」样例（Step 7 & 8）
- **所见事实**：在 `habits` 两次合并后等待超过 2 分钟（未点击任何测试按钮），看板均自动完成了测试运行（30 条 / 37 条结果），但第 1 次合并后有 **16 / 30** 个测试未绑定、2 个样例显示「未测试：上次运行未包含此测试」；第 2 次合并后增至 **20 / 37** 个测试未绑定、3 个样例未测试、1 个旧样例变为「待重检（测试在绑定后发生了变化）」（见 `07-board-feature-detail.png`、`08-board-after-all-merges.png`）。
- **推测原因**：自动绑定或任务交付时的样例-测试映射仅覆盖了部分测试名称，当测试文件被拆分（如工具函数单测 vs UI 集成单测）或被后续任务微调后，未能自动把新增/改动的全部测试重新关联到对应功能样例上。

### 3. 中优先级：Antigravity（Gemini Neon）首轮响应及任务启动等待偏长（Step 16 & 17）
- **所见事实**：同样是空仓库，`Claude Code · Sonnet 5.6` 首轮回复仅需 24.5 秒、确认后数秒内即启动任务 #1；而 `Antigravity (Gemini) · Gemini Neon` 首轮回复耗时 61.8 秒，回复确认卡片后等待 93.4 秒才启动任务 #1，重启恢复后完成单个静态页面任务耗时 4 分 32 秒。其中首轮和确认后均有数十秒界面文本无新增反馈。
- **推测原因**：Antigravity 会话冷启动、初始化或后台工具探查（如多次 `get_board`、Docker 检查、规划看板）叠加模型推理耗时较长，且主 Agent 阶段缺乏像 Worker 那样的细粒度阶段提示。

### 4. 低优先级：左侧栏任务行未显示 Worker 实时活动文字（Step 3）
- **所见事实**：任务运行期间，对话流中的任务条与看板右侧「进行中」卡片均会动态显示 `正在运行命令` / `思考中` / `正在处理` 等文字；但左侧边栏「任务」列表中的任务行仅显示 `进行中`，不包含细粒度活动文案（见 [03-task-check-now.png](shots/03-task-check-now.png)）。
- **推测原因**：左侧栏可能有意保持紧凑两行布局以避免换行跳动，但当用户在浏览其他区域或长对话滚到上方时，侧栏无法直接一眼看出 Worker 当前在做什么。

### 5. 低优先级：设置弹窗中局部细节不一致与轻度裁切（Step 1 & 14）
- **所见事实**：
  1. 「设置 → Agent」中，主 Agent 下拉仅列出已就绪的 5 项，而 Worker 1 下拉同时列出了 5 个「未能检查」的 Agent（如 `Qwen Code`、`OpenCode` 等）。
  2. 在「Antigravity 账号 → 试用」登录时提交 `hello world`，出现红色提示条后，底部的「取消」按钮在 1440×900 视口下略微被设置弹窗底部边缘裁切，需要向下轻滚才能完整看到（见 `14-code-hello-world.png`）。
- **推测原因**：主 Agent 与 Worker 下拉的过滤条件未统一；设置弹窗高度固定且在提示条动态展开后未自动滚动将表单底部带入可视区。

### 6. 低优先级：首次使用者面对过多内部概念与少量措辞偏差（Step 2, 7, 16）
- **所见事实**：主 Agent 与看板向新用户暴露「隐藏验收测试 / Docker」「JUnit 报告输出」「已通过 · 未验证 / 无独立验收证明」「自动证伪检查」等术语；`quotes` 主 Agent 还误将底部的确认卡片称为「上方卡片」。
- **推测原因**：系统提示词或界面文案直接沿用了内部验收流水线的专业术语，且模型未感知确认卡片在 UI 中的实际停靠位置。
