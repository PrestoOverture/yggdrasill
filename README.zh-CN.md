# Yggdrasill

[English](README.md) · **中文**

**用最少的注意力，解决最多的问题。**

编码 agent 已经又快又便宜，还能好几个一起跑。瓶颈从Agent能不能读懂人的指令变为人能不能看懂Agent做了什么：要有人看懂 agent 做了什么，再决定下一步做什么。Yggdrasill 是一个本地应用，在你自己的仓库上调度多个编码 agent。它的每一处设计，都围绕同一个目标。

## 优化目标

$$
\max \; \frac{N_{\text{solved}}}{A_{\text{human}}}
\qquad
A_{\text{human}} \;=\; \sum_{k=1}^{K} \Big( T_{\text{看懂}}^{(k)} + T_{\text{下达}}^{(k)} \Big)
$$

- $N_{\text{solved}}$：最终真正解决、并合进主干的问题数。
- $A_{\text{human}}$：为此花掉的人的注意力。
- $K$：这项工作需要你出面的次数。
- $T_{\text{看懂}}$：每次出面时，看懂发生了什么、对不对，要花多久。
- $T_{\text{下达}}$：每次出面时，说清下一步做什么，要花多久。

要把这个比值做大，有四个抓手：

1. **减少 $K$**：只在真该人拍板的时候打扰人。
2. **缩短 $T_{\text{看懂}}$**：把事实放进一张人已经熟悉的画面里，而不是每次写一段新文字。
3. **缩短 $T_{\text{下达}}$**：在画面上指一下，代替用文字描述。
4. **让 $N_{\text{solved}}$ 增长而 $A_{\text{human}}$ 不增长**：工作并行，而且不让任何错误事后变成额外的注意力开销。

目的不是砍信息。信息可以多，只要结构化、可视化、位置固定。目的是只把注意力引到真正需要的地方。

## 注意力花在了哪里，Yggdrasill 怎么省掉

| 纯聊天工作流里的注意力开销 | 对应项 | Yggdrasill 的做法 |
|---|---|---|
| 每条命令都要点批准，盯着每个 agent 窗口，在窗口之间转述进度 | $K$ | **一个项目一个对话**：只读的 coordinator 把你的话拆成 Task，后续消息用 `#3 …` 直接发给对应任务。**worker 在系统沙箱里自主干活**，跑命令不用点。**由服务端代码而不是 agent** 提交代码、跑检查、发卡片。只有真要你决定的事才找你：回答问题、批准关键操作、点 **Land**。 |
| 每次改动都要自己确认有没有把东西弄坏 | $K$ | 每个完成的 Task 都会被合到**最新的 main** 上生成候选，由代码检查：装依赖、跑测试，跑测试时断网。检查失败就退回给 worker 修，修好之前不会到你面前。等太久的任务会发一张「卡住了」的卡片，不会默默干等。 |
| 读一大段文字才知道 agent 做了什么 | $T_{\text{看懂}}$ | **用卡片代替长文**：diff 统计、候选 SHA、测试数字（通过 / 失败 / 跳过），以及还有哪些没验证。**事实只来自脚本**（git、测试运行）。agent 写的内容在验证之前一律标为推断。 |
| 每次的解释都是一张新图，每次都要重新看懂 | $T_{\text{看懂}}$ | **一张一直存在的看板**：功能放在**固定位置**，像地图一样学一次就够了。有分支树和关系图两种看法，每个样例都绑定到一个真实的测试。位置永远不动，扫一眼就知道上次之后哪里变了。**Attention** 视图和「需要关注」栏会把失败和卡住的地方提到前面，稳定的部分退到背景。 |
| 打字交代 agent 本来就该知道的上下文 | $T_{\text{下达}}$ | **指一下代替描述**：从看板上的某张卡或某个测试发起，位置会跟着消息一起带过去；或者用 `#n` 直接对某个任务说话。分工方式（单人、主从、圆桌）是**预设**，不用每次重写一段说明。 |
| 一次只能等一个 agent | $N_{\text{solved}}$ | **多个 worker 并行**，每个有**自己的 git worktree** 和分支。多家 agent 走同一个协议（ACP）：Claude Code、Codex、Gemini 等。别的任务先 Land 了，已就绪的任务会标出「base behind」，点一下就能 rebase 并重测。 |
| 事后才付出注意力的错误：误推送、泄露密钥、假绿 | 约束 | **用不需要点的防护代替审批弹窗**：worker 不能 push，读不到 `~/.ssh`、`~/.aws`、`~/.npmrc` 和 GitHub CLI 的登录，只能写自己的 worktree、临时目录和它自己的状态目录，改不了你的 agent 设置。**Land 永远由你点**：main 只会快进到卡片上的那个 SHA，否则直接拒绝。测试通过只显示为「通过，未证伪」，不会是实心绿色。 |

## 一轮工作怎么走

![流程：你只在黄色的三步出现](docs/images/workflow.zh.svg)

第 2、3、4、7 步都不需要你。一轮正常的工作里，你只花三次注意力：说一句话、扫一眼卡片、点一下。

## 界面展示

**看板：项目的一张固定地图。** 位置永远不变。哪里失败就亮哪里，右侧「需要关注」栏列出你该看的地方。

![分支树看板，失败的功能被高亮](docs/images/board-tree.png)

**关系图：改完一处后该检查哪里。** 箭头指向依赖被改功能的那些功能。

![看板关系图](docs/images/board-graph.png)

**一个对话，卡片由代码发出。** 任务开始、需要审批、卡住了。每张卡片上只有此刻用得上的按钮。

![项目对话里的任务、审批和卡住卡片](docs/images/conversation-cards.png)

**可以 Land 了。** 候选 SHA、测试数字、diff。沙箱里跑不了的测试，可以选择在本机跑一遍完整检查。

![可以 Land 的卡片和主机检查确认](docs/images/ready-to-land.png)

**证据按需展开。** 任务面板保留对话、diff 和每一次检查（沙箱内和本机），卡片不够用时才需要打开它。

![任务面板里的沙箱检查和主机检查证据](docs/images/task-panel.png)

## 快速开始

需要 **macOS**（Task worker 运行在 macOS Seatbelt 沙箱里）、**Bun 1.4**、**Git**，并且 `PATH` 里有 `npx`。先在要用的 agent CLI 里各自登录，比如 `claude`、`codex`。

```sh
bun install
bun run start
```

打开服务器打印出来的完整地址 `http://127.0.0.1:4317/?token=…`。

1. 添加项目：填本地 Git 仓库的绝对路径。
2. 给这个项目选一个 coordinator agent。
3. 在对话里说你要什么，之后的任务、卡片和看板都会跟着出现。
4. 可选：在 **Settings → Project → Task workers** 里选 **Autonomous**，worker 跑命令、上网就不再弹审批卡片。默认是 **Ask**。

开发时用 `bun run dev`，打开打印出来的 Vite 地址即可热更新。可选参数：

- `--port <port>` 或 `YGG_PORT`：端口，默认 `4317`。
- `--data-dir <dir>` 或 `YGG_DATA_DIR`：数据目录，默认 `~/.yggdrasill`。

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

每个可用的 agent 都有一个默认配置。在 **Profiles** 里可以把 agent、接口地址、模型自由组合，比如让 Claude Code 走 DeepSeek、Kimi、GLM、MiniMax 或 Qwen 的 Anthropic 兼容接口。标为 **Secret** 的值存在 `<dataDir>/secrets.json`（权限 `0600`），不会发给浏览器。要覆盖或新增 agent，写 `<dataDir>/agents.json`。

agent 要先用真实适配器跑过 `bun run probe:worker -- --profile <id>`，才能当自主 worker。这个脚本有 8 项沙箱检查：模式、不弹审批、能上网、写不了你的 checkout、读不到凭证文件、push 被拦、拿不到 GitHub 登录、往外写被拦。目前 Claude Code 和 Codex 已经通过。

## 安全模型

- **只在本机。** 服务器只监听 `127.0.0.1`，每次启动生成一个新 token，每个请求都要带上；其他来源的请求一律拒绝。
- **Coordinator：** 只读，手动模式，只能用 Yggdrasill 自己的工具。
- **Worker：** macOS Seatbelt 沙箱，默认禁止写文件（只放行 worktree、临时目录和指定的 agent 状态目录）；凭证文件禁止读；Git 环境推不出去；碰不到别的 checkout、看板文件和服务端数据。
- **检查：** 候选代码在沙箱里跑，跑测试时断网。要在本机跑，必须你先看过 diff，再明确点按钮。
- **已知残留风险（写明，不隐瞒）：** 命令行工具存在钥匙串里的条目仍然可读，这样各家 agent 的登录才能正常用；在自主模式下，不在禁止名单上的文件可以被读取。

## 了解更多

- [`docs/prd.md`](docs/prd.md)：要解决的问题和原则。
- [`docs/board-vision.md`](docs/board-vision.md)：看板的长期构想，以及怎么证明它真的省注意力。
- [`docs/architecture.md`](docs/architecture.md)：接口约定、沙箱和各项决定。
- [`docs/roadmap.md`](docs/roadmap.md)、[`docs/progress.md`](docs/progress.md)：进度。
