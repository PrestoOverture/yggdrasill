# Yggdrasill

**English** · [中文](README.zh-CN.md)

Coding agents are fast and cheap now, and you can run several at once. The bottleneck has shifted from whether an agent can understand your instructions to whether you can understand what the agent did. Yggdrasill is a local app for running multiple coding agents on your own Git repositories.

## The objective

![Objective: maximize problems solved divided by human attention, where human attention is the sum across each interruption of time to understand plus time to instruct](docs/images/objective.en.svg)

In plain text: maximize `problems solved ÷ human attention`, where human attention is the sum across every time the work needs you of `time to understand what happened + time to say what next`.

Problems solved means changes that actually work and get merged into `main`. Human attention is everything you spend getting there. Each time the work interrupts you, you pay once to figure out what happened and whether it looks right, and once to say what should happen next.

Four levers move this ratio:

1. Fewer interruptions: only pull you in when a decision genuinely belongs to you.
2. Faster understanding: show verifiable facts in a layout you already recognize.
3. Faster instruction: let you point at a card, a test, or a task directly.
4. More parallel work without extra attention: run several tasks at once, and keep mistakes from coming back later as cleanup work.

This is about putting attention where it matters. A dense screen is fine as long as it stays structured and things stay in the same place.

## How Yggdrasill pulls each lever

### Fewer interruptions

In a chat-based workflow, you spend a lot of time approving shell commands, watching multiple agent windows, relaying status between them, and checking whether a change broke something else.

Yggdrasill keeps one conversation per project. A read-only coordinator splits your request into Tasks and routes follow-ups (like `#3 …`) to the right one. Workers run autonomously inside an OS sandbox, so routine commands need no approval click. Server code handles commits, checks, and status cards, leaving only real decisions for you: a question card, a critical approval, or clicking Land.

When a worker finishes, the server merges its work onto the latest `main` as a candidate commit, installs dependencies, and runs tests with the network off. Failed checks go straight back to the worker to repair before anything reaches you. If a Task sits waiting for too long, the server posts a stalled card so it never hangs silently.

### Faster understanding

Reading long prose from an agent to piece together what changed is slow. Even when an agent generates a fresh diagram or summary page, you have to learn a brand-new layout every time.

In Yggdrasill, each card reports concrete facts up front: diff stat, candidate SHA, check counts (passed, failed, skipped), and what has not been verified yet. Facts come strictly from scripts like git and test runners. Anything written by an agent is labelled as inference until verified.

Next to the conversation is a persistent Board. Features stay in fixed positions, like a map you learn once. You can switch between a branch tree and a relation graph, and each sample is bound to a real test. Because nothing moves around, a quick glance shows what changed since you last looked. An Attention lens and a "needs you" rail bring failures and blocked work forward while stable areas stay quiet in the background.

### Faster instruction

A lot of typing goes into repeating context the tool already knows, or rewriting the same coordination prompts each time.

You can start a message right from a Board card or a specific test, and that anchor travels with your message. You can also address an existing Task directly with `#n`. Common delegation setups (solo, lead + workers, roundtable) are built-in presets, so you pick one when starting work.

### More parallel work without cleanup debt

Waiting on one agent at a time limits how much gets done. Running several in parallel only pays off if you do not have to babysit them or clean up broken state later.

Each worker gets its own git worktree and branch. Multiple agent CLIs speak one protocol (ACP), including Claude Code, Codex, Gemini, and others. When another Task lands first, any ready Task is marked `base behind` and can be rebased and retested with one click.

Guardrails are enforced by the sandbox and server code so bad pushes, leaked keys, and false greens stay out of your way:

- Workers cannot push.
- They cannot read `~/.ssh`, `~/.aws`, `~/.npmrc`, or GitHub CLI credentials.
- They can only write to their own worktree, their temp folder, and their agent's own state, leaving your agent settings untouched.
- Land is always manual. It moves `main` to the exact candidate SHA shown on the card, or refuses.
- Passing tests show as "passed, not falsified" (there is no solid green badge implying full proof).

## How one round of work flows

![Workflow: you appear only at the amber steps](docs/images/workflow.en.svg)

Steps 2, 3, 4, and 7 run without you. In a normal round, you show up at the three amber steps: say what you want, review the ready card, and click Land.

## What it looks like

The Board is a fixed map of the project. Positions stay put, failing behaviours light up, and the "needs attention" rail lists what to inspect.

![Board tree with one failing feature highlighted](docs/images/board-tree.png)

The relation graph shows what else to check after a change, with arrows pointing to features that rely on the one you touched.

![Board relation graph](docs/images/board-graph.png)

One conversation holds cards posted by code (task created, approval needed, stalled). Each card only shows the buttons that apply right now.

![Project conversation with task, approval and stalled cards](docs/images/conversation-cards.png)

When a task is ready to land, the card shows the candidate SHA, check counts, and diff, along with an optional button to run a full check on the host for tests the sandbox cannot run.

![Ready-to-land card with a host check confirmation](docs/images/ready-to-land.png)

The Task panel keeps the full thread, the diff, and every check run (both sandboxed and on the host). You only need to open it when a card is not enough.

![Task panel showing confined and host check evidence](docs/images/task-panel.png)

## Quick start

Prerequisites: macOS (Task workers run inside the macOS Seatbelt sandbox), Bun 1.4, Git, and `npx` on your `PATH`. Sign in to each agent CLI you plan to use, for example `claude` and `codex`.

```sh
bun install
bun run start
```

Open the full `http://127.0.0.1:4317/?token=…` URL that the server prints.

1. Add a project using the absolute path to a local Git repository.
2. Pick a coordinator agent for that project.
3. Say what you want in the conversation. Tasks, cards, and the Board follow from there.
4. Optional: in Settings → Project → Task workers, switch from Ask (the default) to Autonomous so workers can run commands and use the network without approval cards.

To develop with hot reload, run `bun run dev` and open the printed Vite URL. Options:

- `--port <port>` or `YGG_PORT`: server port (default `4317`).
- `--data-dir <dir>` or `YGG_DATA_DIR`: data directory (default `~/.yggdrasill`).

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

Every available agent gets a default profile. Under Profiles you can combine an agent, an endpoint, and a model, for example Claude Code against an Anthropic-compatible endpoint from DeepSeek, Kimi, GLM, MiniMax, or Qwen. Values marked Secret are stored in `<dataDir>/secrets.json` (mode `0600`) and are never sent to the browser. You can override or add agents in `<dataDir>/agents.json`.

A worker only qualifies as autonomous after its real adapter passes `bun run probe:worker -- --profile <id>`. It runs eight sandbox checks: mode, no approval prompts, network, protected checkout, credential files, push, GitHub token, and writes. Claude Code and Codex qualify today.

## Security model

- Local only: the server binds to `127.0.0.1`, generates a new token each time it starts, requires that token on every request, and rejects requests from other origins.
- Coordinator: read-only, manual mode, restricted to Yggdrasill's own tools.
- Workers: confined by a macOS Seatbelt profile with a default-deny write policy (worktree, scratch, and named agent-state paths only), read denies on credential files, a Git environment that cannot push, and no access to other checkouts, the Board file, or server data.
- Checks: candidates run confined with the network off during tests. Running checks on the host requires pressing an explicit button after reviewing the diff.
- Known residuals (documented openly): Keychain items stored by command-line tools stay readable so adapter logins keep working. In Autonomous mode, files outside the deny list can be read.

## Learn more

- [`docs/prd.md`](docs/prd.md): the problem and the principles.
- [`docs/board-vision.md`](docs/board-vision.md): the long-term Board concept, and how to test whether it saves attention.
- [`docs/architecture.md`](docs/architecture.md): contracts, sandbox, and decisions.
- [`docs/roadmap.md`](docs/roadmap.md) and [`docs/progress.md`](docs/progress.md): current status.
