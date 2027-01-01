# Yggdrasill

[English](README.md) · **中文**

**一个本地运行的 macOS 工作台：并行驱动你已经在用的编程 Agent（Claude Code、Codex 等 12 种），一个项目一个对话，结果画在一眼就能看懂的看板上，不用读大段文字。**

![Yggdrasill：北欧神话中，世界之树用枝干撑起九个世界；在这里，主 Agent 是树根，每个子 Agent 是一根枝桠，各自撑起一个 Task](docs/images/tree.zh.jpg)

从 Claude Opus 5.5 这一代模型开始，agent 已经能很好地听懂人的指令，把任务做完，我们可以放心地把任务交给它们。

为了把产出拉到最大，我们也试过一口气开 4 到 8 个窗口，结果一两个小时后就成了甩手掌柜，AI 说什么就听什么。也试过让主 Agent 管一堆子 Agent，可 Agent 做了什么、正在做什么，还是得花大量时间去看懂。

所以瓶颈变了：从「Agent 能不能听懂我们的指令」，变成「我们能不能看懂 Agent 做了什么」。Yggdrasill 要解决的正是这件事：用最少的注意力，解决最多的问题。

## 优化目标

![优化目标：最大化 解决的问题数 ÷ 人的注意力，其中人的注意力等于每次需要你出面时（看懂的时间 + 下达指令的时间）的总和](docs/images/objective.zh.svg)

所以要解决的只有两个问题：

1. 怎样用**最短的时间**看懂 Agent 的输出？
2. 怎样用**最短的时间**向 Agent 下达指令？

## 如何省注意力

![四个方向，各自压低优化目标里的一项：少打扰、看得更快、下达指令更快、一个项目一个对话](docs/images/levers.zh.svg)

| 方向 | 痛点 | Yggdrasill 的做法 |
| --- | --- | --- |
| 少打扰 | 不停点命令审批、盯进度、在窗口间来回传话。 | 只在只有你能拍板时才叫你：回答问题、批准关键操作、点合并。其余都由 agent 自己决定。 |
| 看得更快 | 读 agent 写的长段文字，每次的解释还都长得不一样。 | 视觉是人的母语：看图一瞬间就懂，读文字慢得多。所以结果放进位置固定的看板和简短卡片里。 |
| 下达指令更快 | 反复交代上下文，每次重写 agent 怎么分工。 | 在看板上点卡片或测试直接发消息，或用 `#n` 对话指定 Task。 |
| 一个项目一个对话 | 一次跑一个 agent 太慢，多开窗口又管不过来、容易留坑。 | 底下开几个 agent 由主 Agent 决定，你不用管窗口。 |

## 一轮工作

![流程：你只在黄色的三步出现](docs/images/workflow.zh.svg)

正常一轮下来，你只在黄色的三步出面：提需求、扫一眼就绪卡片、点合并。

## 两种模式，一键切换

右上角的 Conversation / Board 随时切换，两边是同一个项目、同一批任务。

![对话和看板：一键切换，同一个项目、同一批 Task](docs/images/modes.zh.svg)

| | 对话模式（Conversation） | 看板模式（Board） |
| --- | --- | --- |
| 是什么 | 熟悉的聊天：跟 coordinator 说话，进度以卡片出现在对话里 | 一张项目地图：功能、测试和 agent 正在改的地方，一眼看清 |
| 适合 | 提需求、问进度、回答问题 | 看懂 agent 做了什么、正在做什么 |
| 能做什么 | 发消息，`#n` 找任务，在卡片上审批、合并 | 在功能卡上直接下指令；打开任务面板审批、回消息、合并 |

看板不用你手画。先由 agent 读代码和测试起草，之后由主 Agent 维护，颜色由测试结果和 git 改动决定。看板默认只留在你的电脑上；想让别的克隆也看到，就从看板的菜单里共享它，这会把 `.yggdrasill/board.json` 提交到你的分支。

每合并一个任务，你的分支上只多一条普通提交：用你的 Git 名字，提交信息由 worker 按仓库的习惯写好，内容只有这个任务的改动。合并前你可以改提交信息。

一环扣一环的活不用等你：前一个任务通过检查和审查后，下一个直接在它上面开工。回来时最多有五个任务按顺序排好，可以一键合并，也可以逐个合并。前提是看板上配好了测试命令，主 Agent 会配。

![看板模式下打开任务：不离开地图就能审批、发消息、合并](docs/images/board-with-task.zh.png)

## 界面展示

位置固定的分支树看板：失败项直接高亮，右侧列出需要你处理的地方。

![分支树看板，失败的功能被高亮](docs/images/board-tree.zh.png)

每个项目一个对话：卡片由服务端代码发出，只保留此刻用得上的按钮。

![项目对话里的可以合并、问题和需要审批卡片](docs/images/conversation-cards.zh.png)

<details>
<summary>更多截图</summary>

关系图视图：箭头指向依赖被改功能的其他功能，方便顺带检查。

![看板关系图](docs/images/board-graph.zh.png)

就绪卡片：候选 SHA、测试统计、diff，以及可选的本机完整检查。

![可以合并的卡片和主机检查确认](docs/images/ready-to-merge.zh.png)

任务面板：完整对话、diff 和沙箱/本机检查记录，卡片不够看时再点开。

![任务面板里的沙箱检查和主机检查证据](docs/images/task-panel.zh.png)

</details>

## 快速开始

环境要求：macOS（Seatbelt 沙箱）、Bun 1.4、Git、`PATH` 中有 `npx`，并登录要用到的 agent CLI（如 `claude`、`codex`）。Docker 可选：它用来跑隐藏验收测试，也就是不靠干活的 agent、独立证明功能可用；没有 Docker，其他功能照常。

```sh
bun install
bun run start
```

打开终端打印的一次性链接（`http://127.0.0.1:4317/pair#token=…`），之后即使重启服务端，浏览器也会保持登录（设置 → 浏览器 可查看和撤销）。界面跟随浏览器语言，也可以在设置顶部切换。添加一个文件夹（还没有 Git 仓库的话，点一下就能创建，不会动你的文件），选一个主 Agent（它同时会成为第一个 worker）就能开始对话。新项目里，Claude Code、Codex 和 Antigravity 的 worker 不弹审批，也只能改自己那份仓库副本；想逐条审批，就在 设置 → 项目 → 任务 Worker 里选“询问”。

开发模式：`bun run dev`（打开打印的 Vite 地址）。选项：`--port` / `YGG_PORT`（`4317`），`--data-dir` / `YGG_DATA_DIR`（`~/.yggdrasill`）。设置 `YGG_NO_FOLDER_PICKER=1` 后，添加项目时直接输入路径，不再弹出 macOS 选文件夹窗口。

## Agent 和配置

内置 ACP 支持：Claude Code、Codex、Antigravity（Gemini）、Gemini CLI、Qwen Code、Kimi Code、MiMo Code、DeepSeek Harness、MiniMax Code、OpenCode、Cursor CLI、Grok Build。

Antigravity 默认用这台电脑上 `agy` 已有的登录。想同时用别的 Google 账号，在 设置 → Agent 里添加并登录即可，各账号的登录互不影响。

在 Profiles 里可以把任意 agent、接口地址和模型组合（如 Claude Code 接入 DeepSeek、Kimi、GLM、MiniMax 或 Qwen 的 Anthropic 兼容接口）。Secret 字段存在 `<dataDir>/secrets.json`（`0600`），不会发给浏览器；自定义 agent 写 `<dataDir>/agents.json`。

自主 worker 不弹审批，所以只有 Claude Code、Codex 和 Antigravity 可以当：需通过 `bun run probe:worker -- --profile <id>` 验证，启动时不加载你个人的 MCP、connectors 和用户设置。其他 agent 仍可当 Task worker，但每步操作前会先问你。
