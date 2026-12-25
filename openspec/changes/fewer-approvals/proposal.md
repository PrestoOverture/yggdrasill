# Proposal

## Goal

Building a backend through Yggdrasill asks the person for approvals only when something really needs them. In the dogfood run of 2026-12-25 it asked 79 times in 70 minutes; none of the 79 needed the person's judgement, and 42 only read files or Git history (`dogfood-run-e.md`, issue 1).

## Constraints

- **Owner:** Codex for the server groups, Gemini for the web groups. In this session Claude workers cover the seats, as the person asked on 2026-12-24: Opus 5.6 for the server, Sonnet 5.6 for the web app.
- **In scope:** `apps/server`, `apps/web`, `packages/protocol` (additive).
- **Out of scope:** what a coordinator's own shell may do after an approval, the existing quiet reads, Codex's "don't ask again" options, and network limits for workers.
- **Follow:** `coordinator`, `tasks/worker-confinement`, `tasks/lifecycle`, `agents/settings`, `projects`, `web/settings`, `web/conversation`, and `design.md` here.
- The person decided earlier: Autonomous is the everyday setting (2026-12-03), approvals hardly matter and must not pile up, and safety comes from hard limits. So this change removes questions by making the limits hold, and it never removes a limit.
- Existing projects keep their saved Ask or Autonomous setting.
- Tests never call real agent CLIs or the network, and never open windows.

## Success Conditions

1. The coordinator has a tool that runs a shell command for looking at the project, with no approval card. A test in the real macOS sandbox shows that such a command can read files and any Task's candidate, use pipes, variables and temporary files, and cannot: write to the project, its Git directory or the home folder; reach the network, localhost included; read the server's data, credentials or agent sign-ins; signal a process outside it; or outlive its time limit.
2. A sandbox test shows that a worker, a coordinator and a confined check can signal their own child and grandchild processes, and cannot signal a process they didn't start.
3. In a worker's shell a here-document works in zsh, and the Board's test command finds a writable report path. Both are tested in the sandbox with the environment a worker gets.
4. A new project's Task workers are Autonomous where the agent qualifies. A worker that doesn't qualify can still be picked and asks. A project saved as Ask before this change stays Ask.
5. Choosing the first coordinator of a project with no worker choice also makes it a worker, if it can be one. A saved "Coordinator only" stays.
6. In a turn started by the person, the coordinator creates every Task of the agreed plan without a confirmation. In a wake, the confirmation after two Tasks stays, and its card has Confirm and Decline buttons.
7. Live, with real Claude agents and default settings: "build the backend from the spec" up to a merged result with at least two Tasks brings at most 3 approval cards in total.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: a tool for looking at the project
- `tasks/worker-confinement`: signals, shell temporary files, Autonomous by default
- `tasks/lifecycle`: when another Task needs a confirmation
- `agents/settings`: agents that don't qualify, the first worker
- `projects`: the default for new projects
- `web/settings`: how the default and the exceptions read
- `web/conversation`: buttons on the Task confirmation
