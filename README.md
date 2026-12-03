# Yggdrasill

**English** · [中文](README.zh-CN.md)

**Solve the most problems with the least human attention.**

Coding agents are now fast and cheap, and they can run in parallel. The scarce resource is the person who has to understand what the agents did and decide what happens next. Yggdrasill is a local app that runs many coding agents on your own repositories. Every part of it is designed around one objective.

## The objective

$$
\max \; \frac{N_{\text{solved}}}{A_{\text{human}}}
\qquad
A_{\text{human}} \;=\; \sum_{k=1}^{K} \Big( T_{\text{understand}}^{(k)} + T_{\text{instruct}}^{(k)} \Big)
$$

- $N_{\text{solved}}$: problems that end up correctly solved and merged.
- $A_{\text{human}}$: the attention you spend getting there.
- $K$: the number of times the work needs you.
- $T_{\text{understand}}$: the time it takes to see what happened and whether it is right.
- $T_{\text{instruct}}$: the time it takes to say what should happen next.

There are four ways to improve the ratio:

1. **Shrink $K$.** Only interrupt the person when a decision really is theirs.
2. **Shrink $T_{\text{understand}}$.** Show facts in a picture the person already knows, instead of new prose every time.
3. **Shrink $T_{\text{instruct}}$.** Let the person point at something instead of describing it.
4. **Grow $N_{\text{solved}}$ without growing $A_{\text{human}}$.** Run work in parallel, and never let a mistake come back as extra attention later.

Hiding information is not the goal. A screen can carry a lot as long as it is structured, visual and stable. The goal is to put attention only where it is needed.

## Where attention goes today, and what Yggdrasill does instead

| Attention sink in a chat-only workflow | Term | How Yggdrasill removes it |
|---|---|---|
| Approving every shell command, babysitting each agent window, relaying status between windows | $K$ | **One conversation per project.** A read-only coordinator splits your request into Tasks and routes follow-ups (`#3 …`). **Workers run autonomously** inside an OS sandbox, so a command needs no click. The **server, not an agent**, commits work, runs checks and posts cards. You are asked only for a real decision: a question card, a critical approval, or **Land**. |
| Checking whether each change broke something | $K$ | Each finished Task is merged onto the **latest main** as a candidate and checked by code: dependencies are installed and tests run with the network off. A failed check goes back to the worker for repair before you ever see it. A Task that waits too long raises a *stalled* card instead of waiting silently. |
| Reading long prose to learn what an agent did | $T_{\text{understand}}$ | **Cards instead of essays.** Each card shows the diff stat, the candidate SHA, check counts (passed / failed / skipped) and what is still unverified. **Facts come only from scripts** (git, test runs). Anything an agent wrote is labelled as inference until verified. |
| Every explanation is a new picture you have to learn again | $T_{\text{understand}}$ | **A persistent Board.** Features sit in **fixed positions**, like a map you learn once: a tree of branches, and a relation graph. Each sample is bound to a real test. Positions never move, so one glance shows what changed since you last looked. An **Attention** lens and a "needs you" rail bring failures and blocked work forward and let stable parts go quiet. |
| Typing context the agent should already have | $T_{\text{instruct}}$ | **Point instead of describe.** Start from a Board card or test (the anchor travels with your message), or address a Task with `#n`. Delegation patterns (solo, lead + workers, roundtable) are **presets**, not paragraphs you rewrite each time. |
| Waiting on one agent at a time | $N_{\text{solved}}$ | **Parallel workers**, each in its **own git worktree** and branch. Many agents speak one protocol (ACP): Claude Code, Codex, Gemini and others. When another Task lands first, a ready Task is marked *base behind* and can be rebased and retested with one click. |
| Mistakes that cost attention later: a bad push, a leaked key, false green | constraint | **Zero-click guardrails instead of approval prompts.** Workers cannot push. They cannot read `~/.ssh`, `~/.aws`, `~/.npmrc` or GitHub CLI credentials. They can write only their worktree, their temp folder and their agent's own state, never your agent settings. **Land is always yours**, and it moves `main` to exactly the SHA on the card, or refuses. A passing test shows as *passed, not falsified*, never solid green. |

## How one round of work flows

![Workflow: you appear only at the amber steps](docs/images/workflow.en.svg)

Steps 2, 3, 4 and 7 run without you. In a normal round you spend attention three times: one sentence, one glance at a card, one click.

## What it looks like

**The Board: a stable map of the project.** Positions never change. A failing behaviour lights up, and the "needs attention" rail lists exactly what to look at.

![Board tree with one failing feature highlighted](docs/images/board-tree.png)

**Relations: what to check after a change.** Arrows point at the features that rely on the one you changed.

![Board relation graph](docs/images/board-graph.png)

**One conversation, with cards posted by code.** Task created, approval needed, stalled. Each card has only the buttons that apply right now.

![Project conversation with task, approval and stalled cards](docs/images/conversation-cards.png)

**Ready to land.** Candidate SHA, check counts, diff, and an optional full check on the host for tests the sandbox cannot run.

![Ready-to-land card with a host check confirmation](docs/images/ready-to-land.png)

**Evidence on demand.** The Task panel keeps the thread, the diff and every check run (sandboxed and on the host), so you only open it when a card is not enough.

![Task panel showing confined and host check evidence](docs/images/task-panel.png)

## Quick start

Prerequisites: **macOS** (Task workers run inside the macOS Seatbelt sandbox), **Bun 1.4**, **Git**, and `npx` on your `PATH`. Sign in to each agent CLI you want to use, for example `claude` and `codex`.

```sh
bun install
bun run start
```

Open the full `http://127.0.0.1:4317/?token=…` URL that the server prints.

1. Add a project: the absolute path to a local Git repository.
2. Pick a coordinator agent for that project.
3. Say what you want in the conversation. Tasks, cards and the Board follow from there.
4. Optional: in **Settings → Project → Task workers**, choose **Autonomous** so workers run commands and use the network without approval cards. The default is **Ask**.

To develop with hot reload, run `bun run dev` and open the printed Vite URL. Options:

- `--port <port>` or `YGG_PORT` sets the port (default `4317`).
- `--data-dir <dir>` or `YGG_DATA_DIR` sets the data directory (default `~/.yggdrasill`).

## Agents and profiles

The built-in ACP registry covers:

- Claude Code
- Codex
- Antigravity (Gemini)
- Gemini CLI
- Qwen Code
- Kimi Code
- MiMo Code
- DeepSeek Harness
- MiniMax Code
- OpenCode
- Cursor CLI
- Grok Build

Every available agent gets a default profile. Under **Profiles** you can combine an agent, an endpoint and a model, for example Claude Code against an Anthropic-compatible endpoint from DeepSeek, Kimi, GLM, MiniMax or Qwen. Values marked **Secret** are stored in `<dataDir>/secrets.json` (mode `0600`) and are never sent to the browser. Override or add agents in `<dataDir>/agents.json`.

Workers qualify as autonomous only after the real adapter passes `bun run probe:worker -- --profile <id>`. It runs eight sandbox checks: mode, no approval prompts, network, protected checkout, credential files, push, GitHub token and writes. Claude Code and Codex qualify today.

## Security model

- **Local only.** The server binds to `127.0.0.1`. It generates a new token each time it starts, and every request must carry it. Requests from other origins are rejected.
- **Coordinator:** read-only, manual mode, and only Yggdrasill's own tools.
- **Workers:** a macOS Seatbelt profile with a default-deny write policy (worktree, scratch and named agent-state paths only), read denies on credential files, a Git environment that cannot push, and no access to other checkouts, the Board file or server data.
- **Checks:** the candidate runs confined, with the network off during tests. Running it on the host is an explicit button you press after reviewing the diff.
- **Known residuals** (documented, not hidden): Keychain items stored by command-line tools stay readable, so adapter logins keep working. In Autonomous mode, files that are not on the deny list can be read.

## Learn more

- [`docs/prd.md`](docs/prd.md): the problem and the principles.
- [`docs/board-vision.md`](docs/board-vision.md): the long-term Board concept, and how to prove it saves attention.
- [`docs/architecture.md`](docs/architecture.md): contracts, sandbox and decisions.
- [`docs/roadmap.md`](docs/roadmap.md) and [`docs/progress.md`](docs/progress.md): status.
