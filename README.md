# Yggdrasill

Yggdrasill is a local web app for running multiple coding-agent sessions in one window through the Agent Client Protocol (ACP) and tracking each Git repository on a persistent feature board. Instead of rereading prose transcripts after every run, you can switch between live multi-agent chat panes and a spatial board of features, behaviours, and test-bound samples.

## Quick start

Prerequisites: **Bun 1.4** and **Git**. To run Claude Code or Codex, make sure `npx` is on your `PATH` and authenticate with each agent CLI (`claude` should also be on `PATH` so the Claude ACP adapter can find it).

```sh
bun install
bun run start
```

Open the full `http://127.0.0.1:4317/?token=…` URL printed by the server.

1. Click **+ Project** and enter the absolute path to a local Git repository.
2. Click **+ New session** (or **New run** for multi-agent orchestration), choose a profile, and send a prompt.
3. Toggle **Chat ⇄ Board** in the top bar to view or draft the repository's `.yggdrasill/board.json`.

For local development with Vite hot reload:

```sh
bun run dev
```

Open the printed Vite URL (`http://127.0.0.1:5173/?token=…`). Configuration flags and environment variables:

- `--port <port>` or `YGG_PORT` — API server port (default `4317`).
- `--data-dir <dir>` or `YGG_DATA_DIR` — local data directory (default `~/.yggdrasill`), storing `ygg.db`, `secrets.json`, and optional `agents.json`.

## Agents and profiles

### Built-in agents and `<dataDir>/agents.json`

Yggdrasill includes a built-in ACP registry for Claude Code, Codex, Antigravity (Gemini), Gemini CLI, Qwen Code, Kimi Code, MiMo Code, DeepSeek Harness, MiniMax Code, OpenCode, Cursor CLI, and Grok Build. At startup, the server checks whether each agent's command is on `PATH` without spawning it (`npx`-based agents check for `npx`).

To override a built-in agent's launch command/arguments or register your own ACP agent, create `<dataDir>/agents.json` containing a JSON array keyed by `id`:

```json
[
  {
    "id": "mimo",
    "command": "mimo",
    "args": ["acp"]
  },
  {
    "id": "my-agent",
    "name": "My ACP Agent",
    "command": "/usr/local/bin/my-agent",
    "args": ["--acp"],
    "modelArg": "--model"
  }
]
```

Overrides for built-in IDs merge over the built-in definition; new IDs supply a full agent definition (`id`, `name`, `command`, `args`, plus optional `env`, `modelEnv`, `modelArg`, `docsUrl`, `notes`).

### Profiles and Anthropic-compatible endpoints

Every available agent automatically gets a read-only default profile (`<Agent> · default`). Open **Profiles** in the top bar to create custom **agent × endpoint/env × model** profiles.

You can use the **Template: Anthropic-compatible endpoint** button to run Claude Code against compatible endpoints with a write-only `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL`:

| Provider | `ANTHROPIC_BASE_URL` | Example model |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/anthropic` | `deepseek-chat` |
| Kimi | `https://api.kimi.com/coding/` | `kimi-for-coding` |
| GLM (Z.ai) | `https://api.z.ai/api/anthropic` | `glm-4.7` |
| MiniMax | `https://api.minimax.io/anthropic` | `MiniMax-M2.1` |
| Qwen (DashScope) | `https://dashscope.aliyuncs.com/apps/anthropic` | `qwen3-coder-plus` |

Profile environment entries marked **Secret** are stored in `<dataDir>/secrets.json` (mode `0600`) and are never returned to the browser (`"••••"` + `hasValue` only).

### Sessions

- **Permission mode** — each pane shows the agent's current ACP mode and a dropdown of the modes it offers (Claude: `default` / `acceptEdits` / `plan` / `auto` / `bypassPermissions`; Codex: `read-only` / `workspace-write` / `agent` / `agent-full-access`). Profiles can set a **Default mode** applied to every new session.
- **Resume** — after a server restart, sessions left running become *interrupted*; **Resume** (also offered for errored sessions) re-spawns the agent and restores context with ACP `loadSession` when the agent supports it. Prompting an idle session whose agent is no longer running resumes it automatically.
- **Subagents** — Claude's native subagents appear as collapsible groups inside the parent pane, with their title and state. Activity after a turn ends (e.g. background subagents finishing) shows as *running · background* until it settles.

## Orchestration presets

Click **New run** to launch a structured multi-agent run from a preset (or create/edit custom presets with per-run profile, round, or concurrency overrides):

- **Solo** — Starts one session per configured participant in the repository and sends the prompt to each.
- **Lead–workers** — Starts a lead session with built-in MCP delegation tools (`delegate`, `wait_worker`, `list_workers`). Each delegated worker runs in an isolated Git worktree (`<git-common-dir>/yggdrasill/worktrees/<id>`, branch `ygg/<id>`). From the run view you can **Merge** (`git merge --no-ff` into your current branch, aborting cleanly with conflict paths if needed) or **Discard** a worker's worktree.
- **Roundtable** — Runs 2+ participants and a synthesizer in separate detached, read-only snapshot worktrees for `K` rounds (1–5). Non-read permission requests outside `read`, `search`, `think`, and `fetch` are automatically rejected, and read-only sessions do not receive board write tools. Each round after the first shows participants the other participants' previous answers; the synthesizer's final reply becomes the run result, and snapshot worktrees are cleaned up automatically.

## The board

The board is stored in `<repo>/.yggdrasill/board.json` (tracked in Git) alongside local test-run and read-baseline state in `<git-common-dir>/yggdrasill/state.json` (shared across worktrees, never committed).

### Zoom levels (L0 / L1 / L2)

- **L0 (Map)** — Fixed-slot grid of feature cards showing worst sample status, draft badges, changed-since-seen markers, and live activity pulses when a session or unmerged worktree is touching a feature's paths. Drag cards to empty or occupied slots to reposition or swap them.
- **L1 (Feature)** — Behaviours, samples (styled by layer: fact, inference, hypothesis, verdict), mapped Git pathspecs, and commits since last seen touching those paths.
- **L2 (Sample)** — Bound test file and full test name (`suite > test`), run commit, formatted duration, failure message, and **Ask an agent**, which switches to Chat with `@feature @sample` prefilled.

### Sample statuses

- **Failed** (red) — Bound test failed in the latest run on `HEAD` (or an older clean run with no relevant change since).
- **Passed (unfalsified)** (dashed green) — Bound test passed in a clean run on `HEAD` (or an older clean run with no relevant change since) with a matching test body hash. Passing tests are deliberately dashed rather than solid green because no falsification runs in the MVP.
- **Stale** (yellow) — Run was dirty, or commits / edits since the run touched the test file, test body, or any mapped feature path.
- **Untested** (orange) — Sample has no linked test, was skipped, or did not appear in the latest test run.

### Draft, confirm, and mark as read

- **Draft with agent** (`POST /api/projects/:id/board/draft`) — Starts a "Draft board" session for an MCP-capable agent to inspect the repo and propose user-visible features through validated MCP board tools (`upsert_feature`, `set_mapping`, `bind_sample`, `no_semantic_change`). Drafted features arrive as `confirmed: false` and never overwrite layout slots or human verdicts.
- **Confirm / Reject / Move** — Humans confirm drafts (individually or via **Confirm all drafts**), reject/delete features, or drag cards to move/swap slots. All verdict endpoints check `expectedRev` and return `409` with the latest board on conflict.
- **Mark as read** — Records the current commit and event sequence in `state.json` so subsequent commits and unlinked files surface under "since last seen".

## Security

- **Localhost only**: the server binds exclusively to `127.0.0.1`.
- **Per-launch token**: every server start generates a random 32-byte hex token. REST requests require `Authorization: Bearer <token>`, and WebSocket connections require `?token=<token>`.
- **Origin enforcement**: requests with a foreign `Origin` header are rejected with `403` (allowing only the server's own origin, plus `http://127.0.0.1:5173` / `http://localhost:5173` in `--dev` mode), preventing other browser tabs from driving local agents.
- **Write-only secrets & path containment**: profile secrets are stored in `secrets.json` with mode `0600`, redacted from agent error output and never sent to clients; project/cwd paths are `realpath`-validated and board file reads cannot escape the repository root.

## Known limitations

- **Approvals depend on the agent's permission mode**: Yggdrasill surfaces and resolves ACP `session/request_permission` prompts, but whether an agent asks is up to its mode. Pick a mode in the session pane or set a profile's **Default mode** (e.g. Claude `default`, Codex `read-only`). Claude also honours the repository's `.claude/settings.json` `permissions.defaultMode`; with nothing set, claude-agent-acp starts in `auto`. MCP tool calls (board tools) ask for approval even in Claude's `acceptEdits`.
- **Agents need their own login**: Qwen (`qwen` → `/auth`), Kimi (`kimi` → `/login`), MiniMax (`mcode login`), OpenCode (`opencode auth login`) and MiMo (first-run OAuth) must be signed in through their own CLI; DeepSeek Harness needs `DEEPSEEK_API_KEY` (store it as a profile secret). An unsigned agent typically ends the turn with no output, shown as “Agent returned nothing — it may need login”.
- **No falsification yet**: passing samples render as **Passed (unfalsified)** (dashed green); automated falsification / contract evidence is planned beyond the MVP.
