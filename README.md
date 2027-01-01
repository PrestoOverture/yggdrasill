# Yggdrasill

**English** · [中文](README.zh-CN.md)

**A local macOS workbench that runs the coding agents you already use (Claude Code, Codex and ten more) in parallel: one conversation per project, and a Board you read at a glance instead of walls of text.**

![Yggdrasill: in Norse myth the world tree holds the nine worlds in its branches; here the coordinator is the root and every worker agent is a branch carrying its own Task](docs/images/tree.en.jpg)

Since models like Claude Opus 5.5, agents understand what we ask and get the task done. We can hand work to them with confidence.

To get the most out of them, we tried opening four to eight windows at once, and within an hour or two we had become hands-off bosses who accepted whatever the AI said. We also tried a coordinator running a crowd of sub-agents, but we still spent most of our time working out what the agents had done and what they were doing now.

So the bottleneck has moved: from whether agents understand us, to whether we can understand what the agents did. Yggdrasill is built for that: solving the most problems with the least attention.

## The objective

![Objective: maximize problems solved divided by human attention, where human attention is the sum across each interruption of time to understand plus time to instruct](docs/images/objective.en.svg)

So there are only two problems to solve:

1. Understand agent output in the least time.
2. Instruct agents in the least time.

## How we save attention

![Four levers, each shrinking one term of the objective: fewer interruptions, faster understanding, faster instruction, one conversation per project](docs/images/levers.en.svg)

| Lever | The pain | What Yggdrasill does |
| --- | --- | --- |
| Fewer interruptions | Constant command approvals, babysitting, and relaying between windows. | Only pings you for decisions only you can make: a question, a critical approval, or Merge. Agents decide everything else. |
| Faster understanding | Reading long agent prose, and every explanation looks different. | Vision is our native language: a picture lands in an instant, text takes much longer. So results show up on a stable visual Board and short cards. |
| Faster instruction | Retyping context and writing out how agents should split the work. | Point at a card or test on the Board, or use `#n` to talk to a Task. |
| One conversation per project | Running one agent is slow; juggling many windows turns into cleanup work. | One project, one conversation. The coordinator decides how many agents run underneath, so you never manage windows. |

## One round of work

![Workflow: you appear only at the amber steps](docs/images/workflow.en.svg)

You appear only at the three amber steps: say what you want, review the ready card, and click Merge.

## Two modes, one switch

Switch between Conversation and Board at the top right. Both show the same project and the same Tasks.

![Conversation and Board: one switch, the same project and the same Tasks](docs/images/modes.en.svg)

| | Conversation | Board |
| --- | --- | --- |
| What it is | The chat you know: talk to the coordinator, progress arrives as cards | A map of the project: features, tests and where agents are working, at a glance |
| Best for | Asking, following up, answering questions | Understanding what agents did and are doing |
| What you can do | Send messages, `#n` to a Task, approve and Merge from cards | Instruct right from a feature card; open a Task to approve, reply or Merge |

An agent drafts the Board from your code and tests, and the coordinator keeps it up to date. Test results and Git changes set the colours. The Board stays on your machine until you share it from its menu, which commits `.yggdrasill/board.json` to your branch for other clones to see.

A Merge adds one ordinary commit per Task to your branch: your Git name, a message the worker wrote in your repository’s style, and only the Task’s changes. You can edit the message before you merge.

Work that builds on other work doesn’t wait for you. Once a Task has passed its checks and its review, the next one starts on top of it. You come back to up to five Tasks in order and merge them with one click, or one by one. This needs a test command on the Board; the coordinator sets it up.

![Board mode with a Task open: approve, reply and Merge without leaving the map](docs/images/board-with-task.en.png)

## What it looks like

Fixed-layout Board tree: failures light up, and the right rail lists what needs you.

![Board tree with one failing feature highlighted](docs/images/board-tree.en.png)

One conversation per project: the server posts the cards, each with only the actions that apply now.

![Project conversation with ready-to-merge, question and approval cards](docs/images/conversation-cards.en.png)

<details>
<summary>More screenshots</summary>

Relation graph: arrows point to dependent features to check after a change.

![Board relation graph](docs/images/board-graph.en.png)

Ready-to-merge card: candidate SHA, check counts, diff, and an optional host check.

![Ready-to-merge card with a host check confirmation](docs/images/ready-to-merge.en.png)

Task panel: full thread, diff, and confined/host check runs when a card is not enough.

![Task panel showing confined and host check evidence](docs/images/task-panel.en.png)

</details>

## Quick start

Requires macOS (Seatbelt sandbox), Bun 1.4, Git, `npx` on `PATH`, and signed-in agent CLIs (`claude`, `codex`, etc.). Docker is optional: it runs hidden acceptance tests, which prove a feature independently of the agent that built it. Without Docker, everything else works.

```sh
bun install
bun run start
```

Open the printed one-time link (`http://127.0.0.1:4317/pair#token=…`); the browser then stays signed in across restarts (Settings → Browsers lists and revokes sign-ins). The interface follows your browser's language; switch it at the top of Settings. Add a folder (if it has no Git repository yet, one click creates it and leaves your files alone), pick a coordinator agent (it also becomes the first worker), and start talking. In a new project, Claude Code, Codex and Antigravity workers run without approval prompts and can change only their own copy of the repo; to be asked instead, choose Ask in Settings → Project → Task workers.

Dev mode: `bun run dev` (open the printed Vite URL). Options: `--port` / `YGG_PORT` (`4317`), `--data-dir` / `YGG_DATA_DIR` (`~/.yggdrasill`). Set `YGG_NO_FOLDER_PICKER=1` to type a project's path instead of using the macOS folder window.

## Agents and profiles

Built-in ACP agents: Claude Code, Codex, Antigravity (Gemini), Gemini CLI, Qwen Code, Kimi Code, MiMo Code, DeepSeek Harness, MiniMax Code, OpenCode, Cursor CLI, Grok Build.

Antigravity uses the sign-in that `agy` already has on this computer. To use other Google accounts next to it, add them in Settings → Agents and sign in there; each keeps its own sign-in.

Profiles combine any agent, endpoint, and model (e.g. Claude Code on DeepSeek, Kimi, GLM, MiniMax, or Qwen Anthropic-compatible endpoints). Secrets stay in `<dataDir>/secrets.json` (`0600`), never sent to the browser; custom agents go in `<dataDir>/agents.json`.

Autonomous workers run without approval prompts, so only Claude Code, Codex and Antigravity qualify: they must pass `bun run probe:worker -- --profile <id>` and start without your personal MCP servers, connectors or user settings. Other agents can still be Task workers that ask before acting.
