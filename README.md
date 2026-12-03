# Yggdrasill

**English** · [中文](README.zh-CN.md)

The bottleneck has shifted from whether an agent can understand your instructions to whether you can understand what the agent did. Yggdrasill is built for that: solving the most problems with the least attention.

## The objective

![Objective: maximize problems solved divided by human attention, where human attention is the sum across each interruption of time to understand plus time to instruct](docs/images/objective.en.svg)

Working changes merged into `main` go on top; every minute spent understanding results or steering agents goes on the bottom.

## How we save attention

| Lever | The pain | What Yggdrasill does |
| --- | --- | --- |
| Fewer interruptions | Constant command approvals, babysitting, and relaying between windows. | Only pings you for decisions only you can make: a question, a critical approval, or Land. Agents decide everything else. |
| Faster understanding | Reading long agent prose, and every explanation looks different. | Vision is our native language: a picture lands in an instant, text takes much longer. So results show up on a stable visual Board and short cards. |
| Faster instruction | Retyping context and writing out how agents should split the work. | Point at a card or test on the Board, use `#n` to talk to a Task, or pick a preset. |
| Parallel work | Running one agent is slow; juggling many windows turns into cleanup work. | One project, one conversation. Many agents work in parallel without you managing windows; mistakes are blocked before they reach you. |

## One round of work

![Workflow: you appear only at the amber steps](docs/images/workflow.en.svg)

You appear only at the three amber steps: say what you want, review the ready card, and click Land.

## What it looks like

Fixed-layout Board tree: failures light up, and the right rail lists what needs you.

![Board tree with one failing feature highlighted](docs/images/board-tree.png)

Relation graph: arrows point to dependent features to check after a change.

![Board relation graph](docs/images/board-graph.png)

One conversation per project: code-posted cards with only the actions that apply now.

![Project conversation with task, approval and stalled cards](docs/images/conversation-cards.png)

Ready-to-land card: candidate SHA, check counts, diff, and an optional host check.

![Ready-to-land card with a host check confirmation](docs/images/ready-to-land.png)

Task panel: full thread, diff, and confined/host check runs when a card is not enough.

![Task panel showing confined and host check evidence](docs/images/task-panel.png)

## Quick start

Requires macOS (Seatbelt sandbox), Bun 1.4, Git, `npx` on `PATH`, and signed-in agent CLIs (`claude`, `codex`, etc.).

```sh
bun install
bun run start
```

Open the printed `http://127.0.0.1:4317/?token=…` URL, add a local Git repo by absolute path, pick a coordinator agent, and start talking. Optional: enable Autonomous workers in Settings → Project → Task workers.

Dev mode: `bun run dev` (open the printed Vite URL). Options: `--port` / `YGG_PORT` (`4317`), `--data-dir` / `YGG_DATA_DIR` (`~/.yggdrasill`).

## Agents and profiles

Built-in ACP agents: Claude Code, Codex, Antigravity (Gemini), Gemini CLI, Qwen Code, Kimi Code, MiMo Code, DeepSeek Harness, MiniMax Code, OpenCode, Cursor CLI, Grok Build.

Profiles combine any agent, endpoint, and model (e.g. Claude Code on DeepSeek, Kimi, GLM, MiniMax, or Qwen Anthropic-compatible endpoints). Secrets stay in `<dataDir>/secrets.json` (`0600`), never sent to the browser; custom agents go in `<dataDir>/agents.json`.

Autonomous workers must pass `bun run probe:worker -- --profile <id>` (Claude Code and Codex pass today).

## Security model

- Local only: binds to `127.0.0.1` with a per-launch token and Origin checks on every request.
- Sandboxed workers: coordinator is read-only; macOS Seatbelt limits worker writes to its worktree, temp folder, and agent state, blocks `~/.ssh`, `~/.aws`, `~/.npmrc`, and GitHub CLI credentials, and disables `git push`.
- Offline checks and manual Land: candidate tests run sandboxed without network (host checks need an explicit click after diff review); Land moves `main` to the exact candidate SHA on the card, or refuses.
- Known residuals: CLI Keychain items stay readable for adapter logins; Autonomous mode can read files outside the deny list.

## Learn more

- [`docs/prd.md`](docs/prd.md): problem and principles.
- [`docs/board-vision.md`](docs/board-vision.md): Board design and evaluation.
- [`docs/architecture.md`](docs/architecture.md): contracts, sandbox, and decisions.
- [`docs/roadmap.md`](docs/roadmap.md) and [`docs/progress.md`](docs/progress.md): current status.
