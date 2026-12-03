# Yggdrasill

[English](README.md) · **中文**

瓶颈从 Agent 能不能读懂人的指令，变为人能不能看懂 Agent 做了什么。Yggdrasill 要解决的正是这件事：用最少的注意力，解决最多的问题。

## 优化目标

![优化目标：最大化 解决的问题数 ÷ 人的注意力，其中人的注意力等于每次需要你出面时（看懂的时间 + 说清下一步的时间）的总和](docs/images/objective.zh.svg)

分子是真正解决并合进 `main` 的改动，分母是每次出面看懂结果和交代下一步花掉的时间。

## 如何省注意力

| 方向 | 痛点 | Yggdrasill 的做法 |
| --- | --- | --- |
| 少打扰 | 不停点命令审批、盯进度、在窗口间来回传话。 | 只在只有你能拍板时才叫你：回答问题、批准关键操作、点 Land。其余都由 agent 自己决定。 |
| 看得更快 | 读 agent 写的长段文字，每次的解释还都长得不一样。 | 视觉是人的母语：看图一瞬间就懂，读文字慢得多。所以结果放进位置固定的看板和简短卡片里。 |
| 说得更快 | 反复交代上下文，每次重写 agent 怎么分工。 | 在看板上点卡片或测试直接发消息，用 `#n` 对话指定 Task，分工直接选预设。 |
| 多线并行 | 一次跑一个 agent 太慢，多开窗口又管不过来、容易留坑。 | 一个项目一个对话，多个 agent 并行干活，不用管窗口；误操作和失败在到你面前之前就被拦住。 |

## 一轮工作

![流程：你只在黄色的三步出现](docs/images/workflow.zh.svg)

正常一轮下来，你只在黄色的三步出面：说需求、扫一眼就绪卡片、点 Land。

## 界面展示

位置固定的分支树看板：失败项直接高亮，右侧列出需要你处理的地方。

![分支树看板，失败的功能被高亮](docs/images/board-tree.png)

关系图视图：箭头指向依赖被改功能的其他功能，方便顺带检查。

![看板关系图](docs/images/board-graph.png)

每个项目一个对话：卡片由服务端代码发出，只保留此刻用得上的按钮。

![项目对话里的任务、审批和卡住卡片](docs/images/conversation-cards.png)

就绪卡片：候选 SHA、测试统计、diff，以及可选的本机完整检查。

![可以 Land 的卡片和主机检查确认](docs/images/ready-to-land.png)

任务面板：完整对话、diff 和沙箱/本机检查记录，卡片不够看时再点开。

![任务面板里的沙箱检查和主机检查证据](docs/images/task-panel.png)

## 快速开始

环境要求：macOS（Seatbelt 沙箱）、Bun 1.4、Git、`PATH` 中有 `npx`，并登录要用到的 agent CLI（如 `claude`、`codex`）。

```sh
bun install
bun run start
```

打开终端打印的 `http://127.0.0.1:4317/?token=…`，填入本地 Git 仓库的绝对路径添加项目，选一个 coordinator agent 就能开始对话。可选：在 Settings → Project → Task workers 中切换为 Autonomous 模式。

开发模式：`bun run dev`（打开打印的 Vite 地址）。选项：`--port` / `YGG_PORT`（`4317`），`--data-dir` / `YGG_DATA_DIR`（`~/.yggdrasill`）。

## Agent 和配置

内置 ACP 支持：Claude Code、Codex、Antigravity（Gemini）、Gemini CLI、Qwen Code、Kimi Code、MiMo Code、DeepSeek Harness、MiniMax Code、OpenCode、Cursor CLI、Grok Build。

在 Profiles 里可以把任意 agent、接口地址和模型组合（如 Claude Code 接入 DeepSeek、Kimi、GLM、MiniMax 或 Qwen 的 Anthropic 兼容接口）。Secret 字段存在 `<dataDir>/secrets.json`（`0600`），不会发给浏览器；自定义 agent 写 `<dataDir>/agents.json`。

自主 worker 需通过 `bun run probe:worker -- --profile <id>` 验证（目前 Claude Code 和 Codex 已通过）。

## 安全模型

- 仅限本机：只监听 `127.0.0.1`，每次启动生成新 token，每个请求校验 token 和 Origin。
- 沙箱隔离：coordinator 只读；macOS Seatbelt 将 worker 写入限制在自己的 worktree、临时目录和 agent 状态目录，禁止读取 `~/.ssh`、`~/.aws`、`~/.npmrc`、GitHub CLI 凭证，且禁止 `git push`。
- 断网检查与手动 Land：候选提交在沙箱中断网测试（本机检查需审完 diff 后手动点击）；Land 永远手动触发，只会把 `main` 快进到卡片上的候选 SHA，做不到就拒绝。
- 已知残留风险：命令行工具的钥匙串条目保持可读以维持登录态；自主模式下，禁止名单外的文件可读。

## 了解更多

- [`docs/prd.md`](docs/prd.md)：问题与原则。
- [`docs/board-vision.md`](docs/board-vision.md)：看板构想与验证方式。
- [`docs/architecture.md`](docs/architecture.md)：接口约定、沙箱和决策。
- [`docs/roadmap.md`](docs/roadmap.md)、[`docs/progress.md`](docs/progress.md)：路线图与进度。
