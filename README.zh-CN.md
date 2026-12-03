# Yggdrasill

[English](README.md) · **中文**

现在编码 agent 已经又快又便宜，还能好几个一起跑。瓶颈从 Agent 能不能读懂人的指令变为人能不能看懂 Agent 做了什么。Yggdrasill 是一个本地应用，用来在你自己的 Git 仓库上调度多个编码 agent。

## 优化目标

![优化目标：最大化 解决的问题数 ÷ 人的注意力，其中人的注意力等于每次需要你出面时（看懂的时间 + 说清下一步的时间）的总和](docs/images/objective.zh.svg)

纯文本写法：最大化 `解决的问题数 ÷ 人的注意力`。其中「人的注意力」等于每次工作需要你出面时，把 `看懂发生了什么的时间 + 说清下一步的时间` 全部加起来。

分子是最终真正解决并合进 `main` 的问题数，分母是你为此付出的注意力。每次工作打断你，你都要花两段精力：先搞清楚 agent 干了什么、对不对，再说清接下来要怎么走。

能把这个比值拉高的，主要是四个方向：

1. 少打扰：只在真需要人拍板的时候才叫你。
2. 看得更快：把事实放到一张你已经熟悉、位置固定的画面里。
3. 说得更快：直接在画面上指一下，或者直接点名某个 Task。
4. 多线并行，不留烂摊子：多个任务同时跑，别让误操作在事后反过来消耗你的注意力。

目的就是把注意力留给真正需要看的地方。只要结构清楚、位置固定，页面上多放点信息也没关系。

## Yggdrasill 怎么在这四件事上省注意力

### 少打扰

纯聊天工作流里，大量精力耗在杂事上：每条 shell 命令都要点批准，同时盯着好几个 agent 窗口，在窗口之间来回转述进度，改完还得自己确认有没有把别的地方弄坏。

Yggdrasill 每个项目只保留一个对话。只读的 coordinator 负责把你的需求拆成 Task，后续消息用 `#3 …` 直接路由给对应的任务。worker 在系统沙箱里自主干活，日常跑命令不用点审批。提交代码、跑检查、发卡片都由服务端代码完成，只有真该你拍板的事才会推到你面前：回答问题、批准关键操作，或者点 Land。

每个 Task 干完后，服务端会把它合到最新的 `main` 上生成候选提交，装依赖，再断网跑测试。检查没过就直接退回给 worker 自己修，修好之前不会打扰你。如果某个 Task 等太久没动静，服务端会发一张「卡住了」的卡片，不会默默干等。

### 看得更快

读 agent 写的一大段文字来拼凑它到底改了什么，非常费神。就算让 agent 每次临时画一张图或写一页总结，每次排版都是新的，人还是得从头看懂一遍。

Yggdrasill 用状态卡片直接给事实：diff 统计、候选 SHA、测试统计（通过 / 失败 / 跳过），以及还有哪些部分尚未验证。事实只来自 git 和测试脚本这类确定性输出；agent 自己写的内容在验证之前一律标为推断。

对话旁边是一张常驻的看板。功能的位置定下来就不动，像地图一样熟悉一次就行。看板支持分支树和关系图两种视图，每个样例都绑在一条真实测试上。因为东西不会乱跑，隔一阵回来扫一眼就知道上次之后哪里变了。Attention 视图和「需要关注」栏会把失败和卡住的地方提亮，没出问题的部分安静退在背景里。

### 说得更快

很多字其实花在重复交代上下文上，比如代码在哪、测的是什么，或者每次多 agent 协作时重新写一遍怎么分工。

在 Yggdrasill 里，你可以直接从看板上的某张功能卡或某条测试发起对话，位置信息会自动跟着消息带过去；想跟进某个现有任务，直接写 `#n` 就行。常见的分工方式（单人、主从、圆桌）都做成了预设，选一下就能开跑。

### 多线并行，不留烂摊子

一次只等一个 agent 吞吐太低；如果多开以后频频出事故（误推代码、漏密钥、测试假绿），事后收拾现场反而更费注意力。

Yggdrasill 让多个 worker 并行，每个 worker 各自拿一个独立的 git worktree 和分支。各家 agent 通过同一套协议（ACP）接入，支持 Claude Code、Codex、Gemini 等。别的 Task 先 Land 之后，已经就绪的 Task 会标出 `base behind`，点一下就能 rebase 并重测。

安全边界直接由沙箱和服务端代码兜底：

- worker 不能执行 push。
- 读不到 `~/.ssh`、`~/.aws`、`~/.npmrc` 和 GitHub CLI 的登录凭证。
- 只能写自己的 worktree、临时目录和它自己的状态目录，改不了你的 agent 配置。
- Land 永远由你手动点。`main` 只会快进到卡片上显示的那个候选 SHA，只要主干动过就直接拒绝。
- 测试通过标为「通过，未证伪」（没有代表绝对没问题的实心绿色）。

## 一轮工作怎么走

![流程：你只在黄色的三步出现](docs/images/workflow.zh.svg)

第 2、3、4、7 步都在后台自己跑完。正常一轮下来，你只需要在黄色的三步出面：说清要做什么、扫一眼就绪卡片、点 Land。

## 界面展示

看板是项目的一张固定地图。功能位置不变，失败的地方直接高亮，右侧「需要关注」栏列出你当前该看的地方。

![分支树看板，失败的功能被高亮](docs/images/board-tree.png)

关系图用来看改完一处后还要顺带检查哪里，箭头指向依赖被改功能的其他功能。

![看板关系图](docs/images/board-graph.png)

所有动态汇总在一个对话里，卡片由服务端代码发出（任务开始、需要审批、卡住了），每张卡上只保留此刻用得上的按钮。

![项目对话里的任务、审批和卡住卡片](docs/images/conversation-cards.png)

任务就绪后，卡片上会列出候选 SHA、测试数字和 diff；沙箱里跑不了的测试，也可以选择在本机跑一遍完整检查。

![可以 Land 的卡片和主机检查确认](docs/images/ready-to-land.png)

任务面板收着完整的对话记录、diff 以及每一次检查（沙箱内和本机），卡片信息不够时再打开就行。

![任务面板里的沙箱检查和主机检查证据](docs/images/task-panel.png)

## 快速开始

环境要求：macOS（Task worker 运行在 macOS Seatbelt 沙箱里）、Bun 1.4、Git，以及 `PATH` 里有 `npx`。先在要用到的 agent CLI 里各自登录，比如 `claude` 和 `codex`。

```sh
bun install
bun run start
```

打开终端打印出来的完整地址 `http://127.0.0.1:4317/?token=…`。

1. 添加项目，填本地 Git 仓库的绝对路径。
2. 给这个项目选一个 coordinator agent。
3. 在对话里直接说你要做什么，Task、卡片和看板都会跟着出现。
4. 可选：在 Settings → Project → Task workers 里把默认的 Ask 改成 Autonomous，之后 worker 跑命令和联网就不再弹审批卡片。

开发时可以用 `bun run dev`，打开打印出来的 Vite 地址即可热更新。常用选项：

- `--port <port>` 或 `YGG_PORT`：指定端口，默认 `4317`。
- `--data-dir <dir>` 或 `YGG_DATA_DIR`：指定数据目录，默认 `~/.yggdrasill`。

## Agent 和配置

内置的 ACP 注册表包括：

- Claude Code
- Codex
- Antigravity（Gemini）
- Gemini CLI
- Qwen Code
- Kimi Code
- MiMo Code
- DeepSeek Harness
- MiniMax Code
- OpenCode
- Cursor CLI
- Grok Build

每个可用的 agent 都有一个默认配置。在 Profiles 里可以把 agent、接口地址和模型自由组合，比如让 Claude Code 走 DeepSeek、Kimi、GLM、MiniMax 或 Qwen 的 Anthropic 兼容接口。标为 Secret 的值存在 `<dataDir>/secrets.json`（权限 `0600`），不会发给浏览器。要覆盖或新增 agent，写 `<dataDir>/agents.json`。

一个 agent 必须先用真实适配器通过 `bun run probe:worker -- --profile <id>`，才能当自主 worker。这个脚本会跑 8 项沙箱检查：模式、不弹审批、能上网、写不了你的 checkout、读不到凭证文件、push 被拦、拿不到 GitHub 登录、往外写被拦。目前 Claude Code 和 Codex 已经通过。

## 安全模型

- 只在本机：服务端只监听 `127.0.0.1`，每次启动生成一个新 token，每个请求都要带上；其他来源的请求一律拒绝。
- Coordinator：只读、手动模式，只能用 Yggdrasill 自己的工具。
- Worker：跑在 macOS Seatbelt 沙箱里，默认禁止写文件（只放行 worktree、临时目录和指定的 agent 状态目录）；凭证文件禁止读取；Git 环境推不出去；碰不到别的 checkout、看板文件和服务端数据。
- 检查：候选代码在沙箱里跑，跑测试时断网。要在本机跑，必须你先看过 diff，再明确点按钮。
- 已知残留风险（写明，不隐瞒）：命令行工具存在钥匙串里的条目仍然可读，这样各家 agent 的登录才能正常用；在自主模式下，不在禁止名单上的文件可以被读取。

## 了解更多

- [`docs/prd.md`](docs/prd.md)：要解决的问题和原则。
- [`docs/board-vision.md`](docs/board-vision.md)：看板的长期构想，以及怎么证明它真的省注意力。
- [`docs/architecture.md`](docs/architecture.md)：接口约定、沙箱和各项决定。
- [`docs/roadmap.md`](docs/roadmap.md)、[`docs/progress.md`](docs/progress.md)：进度。
