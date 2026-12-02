# Architecture — Yggdrasill

This is the contract between parallel workers. If an implementation needs to deviate, change this file in the same commit and say so in the handoff.

## Repository layout

```
package.json            bun workspaces: packages/*, apps/*
tsconfig.base.json
packages/protocol/      @ygg/protocol — shared types + zod schemas (events, sessions, agents, profiles, presets, board, API)
apps/server/            @ygg/server — Bun HTTP + WS server
  src/index.ts          entry: parse args/env, open store, start server, print URL with token
  src/http/             routing, auth (token + Origin), static web assets
  src/ws/               WS hub: snapshot, event fan-out, replay from seq
  src/store/            SQLite store (bun:sqlite)
  src/agents/           agent registry, detection, AgentAdapter interface, acp/ adapter
  src/profiles/         profiles (agent × endpoint × model), secrets file
  src/sessions/         SessionManager
  src/board/            board.json, local state, test ingestion, view model, since-last-seen
  src/mcp/              (M2) built-in MCP server + stdio bridge
  src/orchestration/    (M2) presets, runs, lead–workers, roundtable, worktrees
  test/fixtures/fake-acp-agent.ts   scripted ACP agent used by tests
apps/web/               @ygg/web — React + Vite
  src/state/            pure reducers / view models (unit-tested with bun test)
  src/api/              WS + REST client
  src/views/            Grid, SessionPane, ApprovalInbox, NewSession, Board (L0/L1/L2), Toggle, Runs (M2)
docs/                   prd, architecture, roadmap, tech_stack, progress, board-vision
.yggdrasill/board.json  this repo's own board (dogfooding)
```

## Process model and security

- One server process per user: `bun run apps/server/src/index.ts [--port 4317] [--data-dir ~/.yggdrasill]`.
- Binds **127.0.0.1** only. On start it creates a random **launch token** (32 bytes, hex) and prints `http://127.0.0.1:<port>/?token=<token>`.
- Every REST call needs header `Authorization: Bearer <token>`; the WS upgrade needs `?token=`. Requests whose `Origin` header is present and is not the server's own origin (or the Vite dev origin `http://127.0.0.1:5173` / `http://localhost:5173` in dev mode) are rejected with 403. This blocks other web pages from driving local agents.
- Data dir (default `~/.yggdrasill`): `ygg.db` (SQLite), `secrets.json` (mode 0600; profile env values marked secret), `agents.json` (optional user overrides of the agent registry).
- Secrets are never sent to the web client: API returns `"••••"` plus a `hasValue` flag.
- Paths received from the client (project paths, cwd) must be absolute, must exist, and are resolved with `realpath`; board file reads stay inside the project root (no `..` escape).

## Normalized event model (`@ygg/protocol`)

```ts
type SessionStatus = 'starting' | 'idle' | 'running' | 'awaiting_approval' | 'error' | 'closed' | 'interrupted';

type AgentEvent =
  | { kind: 'user_message'; text: string }
  | { kind: 'agent_message'; subagentId?: string; messageId: string; text: string; final: boolean }   // chunks share messageId; final=true closes it
  | { kind: 'agent_thought'; subagentId?: string; messageId: string; text: string }
  | { kind: 'tool_call'; subagentId?: string; toolCallId: string; title: string; toolKind?: string;
      status: 'pending' | 'in_progress' | 'completed' | 'failed'; locations?: string[]; output?: string }
  | { kind: 'plan'; subagentId?: string; entries: { content: string; status: 'pending' | 'in_progress' | 'completed'; priority?: 'high' | 'medium' | 'low' }[] }
  | { kind: 'approval_request'; subagentId?: string; requestId: string; toolCallId?: string; title: string;
      options: { optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' }[] }
  | { kind: 'approval_resolved'; subagentId?: string; requestId: string; optionId: string | null }   // null = cancelled
  | { kind: 'subagent'; subagentId: string; title?: string | null; description?: string | null; state?: string | null }
  | { kind: 'turn_end'; stopReason: 'end_turn' | 'cancelled' | 'max_tokens' | 'refusal' | 'error'; usage?: { inputTokens?: number; outputTokens?: number } }
  | { kind: 'status'; status: SessionStatus; detail?: string; authDescriptions?: string[] }
  | { kind: 'error'; message: string };

type EventEnvelope = { seq: number; sessionId: string; ts: string; event: AgentEvent };  // seq: global, strictly increasing, persisted
```

Child agent messages, thoughts, tool calls, plans, and approval events carry an optional `subagentId` in the parent session's stream. `subagent` patches the child's metadata. An omitted field leaves it unchanged and `null` clears it. `state` carries the ACP work-state name, for example `running` or `idle`. Consumers fold events per session into a view model. `tool_call` with an existing `toolCallId` in the same parent or child stream is an update (merge fields).

## Agents (`apps/server/src/agents`)

```ts
type AgentDef = { id: string; name: string; command: string; args: string[]; env?: Record<string,string>;
                  docsUrl?: string; notes?: string };
type AgentCapabilities = { approvals: boolean; cancel: boolean; loadSession: boolean; mcpHttp: boolean; mcpStdio: boolean; usage: boolean };
type AgentAvailability = { id: string; available: boolean; resolvedCommand?: string; version?: string; reason?: string };
```

Built-in registry. The optional `agents.json` is an array of entries keyed by `id`. An entry for a built-in can replace any field, and a new entry supplies a full `AgentDef`.

| id | name | default launch | Official source |
|---|---|---|---|
| claude | Claude Code | `npx -y @agentclientprotocol/claude-agent-acp` | [Release docs](https://github.com/agentclientprotocol/claude-agent-acp/blob/main/docs/RELEASES.md), [package executable](https://github.com/agentclientprotocol/claude-agent-acp/blob/main/package.json#L12) |
| codex | Codex | `npx -y @agentclientprotocol/codex-acp` | [Adapter installation](https://github.com/agentclientprotocol/codex-acp/#installation) |
| antigravity | Antigravity (Gemini) | `agy acp` | [Antigravity CLI ACP](https://antigravity.google/docs/cli/acp/) |
| gemini | Gemini CLI | `gemini --acp` (individual accounts no longer served since 2026-06) | [ACP mode](https://geminicli.com/docs/cli/acp-mode/), [account transition](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/) |
| qwen | Qwen Code | `qwen --acp` | [Qwen Code architecture](https://qwenlm.github.io/qwen-code-docs/en/developers/architecture/) |
| kimi | Kimi Code | `kimi acp` | [Kimi Code IDE integrations](https://www.kimi.com/code/docs/en/kimi-code-cli/guides/ides) |
| mimo | MiMo Code | `mimo acp` | [Xiaomi's docs](https://mimo.mi.com/docs/en-US/tokenplan/integration/mimo-code), [MiMo ACP command source](https://github.com/XiaomiMiMo/MiMo-Code/blob/main/packages/cli/src/cli/cmd/acp.ts) |
| deepseek | DeepSeek Harness | `dsh --profile acp` | [DeepSeek ACP app](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/acp-app/README.md) |
| minimax | MiniMax Code | `mcode acp` | [MiniMax CLI capabilities](https://github.com/MiniMax-AI/minimax-code/blob/main/docs/tui-capabilities.md#launch-scoped-system-prompt-overrides) |
| opencode | OpenCode | `opencode acp` | [OpenCode ACP](https://opencode.ai/docs/cli/acp/) |
| cursor | Cursor CLI | `agent acp` | [Cursor CLI](https://cursor.com/docs/cli/using) |
| grok | Grok Build | `grok agent stdio` | [Grok Build CLI reference](https://docs.x.ai/build/cli/reference) |

At startup, detection resolves each command on PATH without spawning it or installing anything. For `npx` entries, availability means `npx` was found. Starting a session can fetch the adapter package if needed.

`AgentAdapter` (one implementation now: ACP):

```ts
interface AgentConnection {
  capabilities: AgentCapabilities;
  newSession(opts: { cwd: string; mcpServers: McpServerSpec[] }): Promise<{ agentSessionId: string }>;
  loadSession?(agentSessionId: string, cwd: string, mcpServers?: McpServerSpec[]): Promise<void>;
  readonly mode: SessionInfo['mode'];
  readonly authDescriptions: readonly string[];
  setMode(agentSessionId: string, modeId: string): Promise<void>;
  onModeChange(cb: (mode: SessionInfo['mode']) => void): void;
  prompt(agentSessionId: string, text: string): Promise<{ stopReason: string }>;
  cancel(agentSessionId: string): Promise<void>;
  flush(): void;
  onActivity(cb: () => void): void;
  onEvent(cb: (agentSessionId: string, e: AgentEvent) => void): void;
  onPermission(cb: (agentSessionId: string, req: PermissionRequest) => Promise<string | null>): void;  // resolves optionId
  close(): Promise<void>;
}
```

The ACP adapter spawns the process with the profile's env merged over `process.env`, speaks ACP over stdio via `@agentclientprotocol/sdk`, maps `session/update` (`agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`, `subagent_update`) and `session/request_permission` to `AgentEvent`s, and derives capabilities from `initialize`. The client declares `subagents: {}` and leaves fs/terminal capabilities disabled. Updates and permissions for announced children route to the root ACP session and retain their child ID. Unknown session IDs are logged and their messages discarded. Process exit → `status: error` with stderr tail.

## Profiles (`apps/server/src/profiles`)

```ts
type Profile = { id: string; name: string; agentId: string; model?: string; defaultMode?: string;
                 env: { key: string; value?: string; secret: boolean; hasValue?: boolean }[] };
```

Example: `{ name: "Claude Code · DeepSeek", agentId: "claude", env: [{key:"ANTHROPIC_BASE_URL", value:"https://api.deepseek.com/anthropic"}, {key:"ANTHROPIC_AUTH_TOKEN", secret:true}], model: "deepseek-chat" }`. `model` is passed as the agent-specific env/arg the registry entry declares (`modelEnv` / `modelArg`), else ignored with a note. Each available agent has a read-only default profile with ID `default:<agentId>`, name "<Agent> · default", and an empty env.

`defaultMode` is an optional ACP mode ID. The server applies it when creating a fresh agent session, before accepting prompts, and records a status note if the mode is unavailable or the agent rejects it. Loading an existing ACP session preserves the mode reported by the agent. Set `defaultMode` to an empty string in a profile PATCH to clear it.

## Sessions (`apps/server/src/sessions`)

```ts
type SessionInfo = { id: string; projectId: string; profileId: string; agentId: string; title: string; cwd: string;
                     status: SessionStatus; createdAt: string; runId?: string; role?: string;
                     worktreeId?: string; access?: 'ro' | 'rw'; agentSessionId?: string;
                     mode?: { currentId: string; available: { id: string; name: string; description?: string }[] } };
```

SessionManager: `create`, `prompt`, `cancel`, `resolveApproval`, `close`, `list`. Every event is appended to the store **before** fan-out. One agent process per session in the MVP. On server start, sessions left `running/awaiting_approval/starting` become `interrupted`; `resume` re-spawns and calls `loadSession` when the capability exists, else starts a new agent session and records a `status` event with `detail: "context not restored"`. Pending approvals are listed in an inbox derived from unresolved `approval_request` events.

An `idle` session without a live agent uses the same resume path when prompted. The server starts the turn after the agent is ready and returns 409 for concurrent prompts during startup.

Transcript updates outside a prompt mark the session `running` with `detail: "background"`. After three seconds without updates, the server finalizes open messages and returns the session to `idle` when no approvals are pending. Child permissions use the parent session's approval endpoint and can remain pending after the parent turn ends. A prompt ending with `end_turn` and no agent message or tool call records `detail: "no_output"`, with any redacted descriptions from ACP `authMethods`.

`SessionInfo.mode` reflects the agent's mode state from `session/new` or `session/load`, preferring a `configOptions` select with ID `mode` when present. Successful mode requests and agent `current_mode_update` or `config_option_update` notifications update persisted session info and broadcast the session over WebSocket. Yggdrasill requests a mode change only for a user's selection or a configured profile default.

## Projects

`Project = { id, name, path (absolute git repo root), addedAt }`. Added explicitly by path.

## API

REST (JSON, all need the token):

HTTP 400 responses with `error: "Invalid request body"` include an `issues` array of dot-separated field paths and validation messages. Each issue has a `path` and `message`.

| Method | Path | Purpose |
|---|---|---|
| GET | /api/agents | registry + availability, excluding launch environment values |
| GET/POST | /api/projects | list / add `{path}` |
| GET/POST/PATCH/DELETE | /api/profiles[/:id] | profiles (secrets write-only) |
| GET | /api/sessions?projectId= | list |
| POST | /api/sessions | create `{projectId, profileId, title?, cwd?}` |
| POST | /api/sessions/:id/prompt | `{text}`, returns 202 when accepted and streams completion over WS |
| POST | /api/sessions/:id/cancel | |
| POST | /api/sessions/:id/mode | `{modeId}` uses ACP `session/set_mode` or `session/set_config_option`. Returns 204 on success, 400 for an unknown mode, or 409 when no modes are available or the session cannot accept the change. |
| POST | /api/sessions/:id/approval | `{requestId, optionId}` |
| POST | /api/sessions/:id/resume | |
| DELETE | /api/sessions/:id | close |
| GET | /api/sessions/:id/events?after=seq | replay |
| GET | /api/projects/:id/board | board view model (below) |
| GET | /api/projects/:id/board/scene | board tree, relation Graph, HUD, and L0/L1 rail content |
| GET | /api/projects/:id/board/scene/samples/:featureId/:sampleId | L2 sample detail |
| POST | /api/projects/:id/board/test-run | start the board's test command in the background: 202 `{runId}`, or 409 `{runId}` while a run is active |
| POST | /api/projects/:id/board/seen | `{eventSeq, commit}` mark as read and snapshot sample statuses |
| POST | /api/projects/:id/board/draft | `{profileId}` start an agent session to populate the board |
| POST | /api/projects/:id/board/features/:featureId/move | `{branchId, place, expectedRev}` move a feature or swap two occupied places |
| POST | /api/projects/:id/board/graph/rearrange | `{expectedRev}` replace Graph cells; returns the BoardView on success (200) or revision conflict (409), or 400 when there are no relations |

WS `/ws?token=`: client sends `{type:"hello", afterSeq?: number}`; server replies `{type:"snapshot", sessions, projects}` then every missed envelope with `seq > afterSeq`, then live `{type:"event", envelope}` and `{type:"session", session}` (info changes). Client keeps the max seq and reconnects with it.

## Board (`apps/server/src/board`)

How the board is drawn (scene, layout, tokens, intents, conformance) is specified in `docs/board-format.md`; this section covers data and facts.

Two files:

- **Tracked**: `<repo>/.yggdrasill/board.json`
```ts
type Board = { version: 1; rev: number; testCommand?: string; testCwd?: string; junitPath?: string; testTimeoutSec?: number;
  coverageIgnore?: string[];              // git pathspecs excluded from coverage
  trunk?: string; language?: string; branches: { id: string; name: string; summary?: string }[];
  rowSpans?: Record<string, number[]>;   // server-owned row allocation per branch and feature place
  graphPlaces?: Record<string, {col: number; row: number}>; // server-owned Graph cells
  features: { id: string; title: string; summary?: string; branchId?: string; shortName?: string; place?: number;
    paths: string[];                       // git pathspecs owned by the feature
    behaviours: { id: string; text: string; layer: Layer }[];
    samples: { id: string; text: string; input?: string; output?: string; layer: Layer; place?: number;
      test?: { file: string; name: string; bodyHash?: string } }[] }[];
  relations?: Relation[] };
type Relation = { featureId: string; reliesOn: string; text: string; evidence: { path: string; quote: string }[] };
type Layer = 'fact' | 'inference' | 'hypothesis' | 'verdict' | 'intent';
```
Legacy boards parse with no branches and migrate their feature slots in row-major order to the implicit Unsorted branch. Reads derive missing sample places and row spans, and the next successful write persists them alongside the edit. Successful writes omit legacy slots and approval flags. The board language defaults to `en`. The compiled scene uses version 4.

An agent-written relation is an inference for the ordered pair `featureId` relies on `reliesOn`. Board reads keep the first relation per ordered pair and ignore self-relations and missing endpoints. The next successful write drops those ignored entries and omits an empty relation list. Removing a feature also removes its incident relations in the same revision. Feature branch, title and path edits preserve the relations.

The first write that leaves relations arranges and persists Graph cells after applying the full edit. With stored cells, the atomic board writer preserves existing positions and assigns cells to newly added features. Reads repair invalid cells and the next write persists those repairs. Only the human rearrange route requests a fresh arrangement. The writer keeps cells when the last relation is removed. Tracked cells use columns 0–4 and rows 0–199. On boards with more than 1,000 live features, a fresh arrangement uses tree order and overflow nodes are shown in additional rows. The writer persists cells within the tracked range.

- **Local**: `<git-common-dir>/yggdrasill/state.json` (shared by all worktrees, never committed)
```ts
type BoardState = { runs: { id: string; commit: string; dirty: boolean; dirtyFiles?: string[]; startedAt: string; exitCode: number | null;
                            timedOut?: boolean; timeoutSec?: number; error?: string;
                            results: { file: string; name: string; status: 'passed'|'failed'|'skipped'; message?: string; durationMs?: number }[] }[];
                    lastSeen?: { eventSeq: number; commit: string; ts: string;
                                 sampleStatuses?: { featureId: string; sampleId: string; status: SampleStatus }[] } };
```

Test identity = `file` (repo-relative) + full `name` (suite path joined with ` > `). Bind `test.each` and `it.each` by template name. The exact suite and template literals identify expanded JUnit cases. A failed case takes precedence over a passed case, which takes precedence over skipped cases. Parse JUnit XML (`testsuite`/`testcase`, `classname`/`file` attributes, nested suites). `bun test --reporter=junit --reporter-outfile=<path>` is the reference producer. JUnit ingestion resolves each testcase file relative to `testCwd` (defaulting to the project root) and normalises it to a repository-relative path; if that path does not exist in the repository (and, when `testCwd` is set, does not exist relative to the repository root either), it falls back to a unique path-segment suffix match against the board's bound sample test files (ambiguous suffixes stay unmatched).

`POST /api/projects/:id/board/test-run` validates the board config, starts at most one background run per repository (returning **202** `{runId}` immediately, or **409** `{runId}` while a run is already active), and broadcasts WS `{type:"board", projectId, rev}` when the run finishes. The test command runs in `<repo>/<testCwd>` when `testCwd` is set (validated to exist, be a directory, and stay inside the repository) or in the project root otherwise, with a configurable `testTimeoutSec` (integer 10–3600, default 900 seconds). On timeout, the server kills the entire process group (`SIGKILL`) so no orphan processes remain. It receives the absolute output path in `YGG_JUNIT_PATH`. A configured `junitPath` is relative to the project root. The default is a temporary report under the Git common directory. Every finished run is recorded in `state.runs`: a timed-out run records `exitCode: null`, `timedOut: true`, `timeoutSec`, and whatever valid partial JUnit results were written; a completed command with a fresh JUnit report records its exit code and results, including when tests fail; a completed command missing a fresh valid JUnit report records `error` and `results: []` without ingesting any prior report. A run records the commit and `dirtyFiles` (repo-relative tracked modifications and untracked files from `git status --porcelain=v1 -z --untracked-files=all`, excluding `.yggdrasill/`) at launch with `dirty: dirtyFiles.length > 0`, and if HEAD changes during the command marks `dirty: true` without `dirtyFiles` (treated as dirty everywhere).

`bodyHash` is the first 12 hex digits of SHA-256 for the matching test source in `file`. The JS/TS AST walk checks the full name and enclosing suites. Ordinary calls hash their arguments and use the unique last name segment as a legacy fallback. Parameterised calls hash the whole declaration, including inline case tables. Unlocatable → no hash.

Sample status (no solid green in the MVP):

| status | when |
|---|---|
| `failed` (red) | the test failed in the latest run on HEAD, or in an older run whose dirt and commits since do not touch the sample's test file or feature paths |
| `passed_unfalsified` (dashed green) | the test passed in the latest run on HEAD (or an older run) with a matching bodyHash and no dirt or commits since touching the sample's test file or feature paths |
| `stale` (yellow) | the test passed or failed, and `git diff <runCommit>..HEAD` touches the test file or any feature path, the bodyHash changed, or the run's `dirtyFiles` touches the test file or matches any feature path (legacy `dirty: true` runs without `dirtyFiles`, or runs where HEAD changed mid-run, are treated as dirty everywhere) |
| `untested` (orange) | no `test` binding, no matching result in the latest run, or the test was skipped |

A matching failure on HEAD takes precedence over staleness. The current body hash is compared with the test source at the run's commit and with the binding's hash if supplied.

Stale samples list every applicable reason in this order: `test_changed_since_binding`, `test_changed_since_run`, `feature_code_changed_since_run`, `run_had_uncommitted_changes`. A committed change to the bound test file counts as `test_changed_since_run` even when the test body is identical. Untested samples report one reason: `no_test_bound`, `no_run_yet`, `not_in_last_run`, or `skipped`. Passing and failed samples have an empty reason list.

Feature status = worst sample status (red > yellow > orange > dashed green); no samples → `untested`.

MCP upserts for features and the `intent`, `inference`, and `hypothesis` layers take effect immediately. Agents can edit and re-layer items within those layers. Fact and verdict items are protected from agent edits and removals, including when removing a whole feature. The tracked board parser ignores legacy `proposed` and `confirmed` fields, and the next successful write omits them.

View model `GET /board`:
```ts
type BoardView = { head: string; boardRev: number; trunk: string; language: string; branches: Board["branches"]; rowSpans: Record<string, number[]>;
                   graphPlaces: NonNullable<Board["graphPlaces"]>;
                   features: FeatureView[]; relations?: RelationView[]; unlinked: { files: string[]; commits: string[] };
                   coverageGap: { count: number; paths: string[] };
                   sinceLastSeen: { commits: { sha: string; subject: string; files: string[] }[]; changedFeatureIds: string[];
                                    sampleStatusChanges?: { featureId: string; sampleId: string; before: SampleStatus; now: SampleStatus }[] } | null;
                   lastRun?: { id: string; commit: string; startedAt: string; exitCode: number | null;
                               timedOut?: boolean; timeoutSec?: number; error?: string; resultCount: number };
                   runningRun?: { id: string; startedAt: string } };
type RelationView = Omit<Relation, 'evidence'> & { verified: boolean; evidence: (Relation['evidence'][number] & { found: boolean })[] };
type FeatureView = Board['features'][number] & { status: SampleStatus; changedSinceSeen: boolean; active: boolean;
                   samples: (Sample & { status: SampleStatus; reasons: string[]; result?: TestResult; runCommit?: string })[] };
```
`unlinked.files` = files changed since `lastSeen.commit` that match no feature's `paths`. `unlinked.commits` contains commits with at least one such file. Merge file lists are relative to the first parent. `active` (M3) = a running session or worktree touched the feature's paths.

`coverageGap` counts tracked files outside all feature pathspecs, excluding `.yggdrasill/`, lockfiles, and `coverageIgnore` matches. It returns up to 20 examples in Git index order. Marking seen records each sample's status keyed by its feature and sample IDs. `sampleStatusChanges` is present when a sample in the snapshot has since changed status. Older state without a snapshot produces no status changes.

The board view computes relation freshness from the current working tree. An evidence item is `found` when its literal quote occurs in the specified tracked regular file. Evidence paths stay inside the repository, exclude symlinks, and use exact Git index paths. Reads are limited to 1 MiB per evidence file and reused across relations within the view. Missing and unreadable files produce `found: false`. A relation with all its quotes found is `verified`. A relation with missing evidence reads as a hypothesis and automatically verifies again when its quotes are restored. The board stores neither the layer nor the computed fields.

## Orchestration (M2)

```ts
type Preset = { id: string; name: string; topology: 'solo' | 'lead_workers' | 'roundtable';
  roles: { role: 'lead' | 'worker' | 'participant' | 'synthesizer'; profileId: string; access: 'ro' | 'rw'; isolation: 'none' | 'worktree' | 'snapshot' }[];
  rounds?: number; maxConcurrentWorkers?: number };
type Run = { id: string; projectId: string; presetId: string; topology: Preset['topology']; prompt: string;
             status: 'running' | 'done' | 'error' | 'cancelled'; sessionIds: string[]; createdAt: string;
             result?: string; error?: string };
```

- **Worktrees**: `<git-common-dir>/yggdrasill/worktrees/<id>`, branch `ygg/<id>` from the project HEAD. The server records the starting base commit in the branch's local Git config (`branch.ygg/<id>.ygg-base`). When a worker session's turn ends — and again right before a merge — the server commits any uncommitted changes in the managed worktree on `ygg/<id>` (never in the user's main worktree) with message `ygg worker <id>: <first line of task>`, using author/committer from Git config or `Yggdrasill <ygg@localhost>` for that commit only if none is configured. Merge = `git merge --no-ff` into the project's current branch from the main worktree; if the branch has no commits beyond its base (or already merged into HEAD) and the tree is clean, return HTTP 409 `{status:"nothing_to_merge"}` rather than `merged`; on conflict, abort and report files. Discard = remove worktree + branch.
- **Solo**: each participant gets its own session and receives the original prompt.
- **Lead–workers**: the lead session receives `delegate({task, profileId?}) → {workerId}`, `wait_worker({workerId}) → {status, finalMessage, diffStat}`, and `list_workers() → {workers}` on the built-in MCP server. A lead must have `mcpHttp || mcpStdio`. The engine checks this after ACP initialization and records the reason in `run.error` if neither capability is available. Delegation returns an ID immediately and queues tasks above the concurrency limit, which defaults to one. The first configured worker profile is used when the lead omits a profile. Each worker gets a separate worktree and receives the delegated task as its prompt. After the worker turn ends and any uncommitted changes are committed on `ygg/<id>`, `wait_worker`'s `diffStat` is computed from `base..branch`. The run finishes after the lead and all delegated work finish.
- **Roundtable**: participants and the synthesizer use separate detached **snapshot** worktrees at the run's starting commit. The engine automatically rejects approval requests outside `read`, `search`, `think`, and `fetch`. Read-only sessions also lack MCP board write tools. Round 1 sends the original prompt to all participants independently. In each later round, every participant sees the other participants' previous answers. The synthesizer receives all final answers, and its reply becomes `run.result`. The engine closes the snapshot sessions and removes their worktrees before publishing the terminal run state.
- **Built-in MCP server**: streamable HTTP at `http://127.0.0.1:<port>/mcp/<sessionToken>` (per-session token), plus a stdio bridge (`bun apps/server/src/mcp/bridge.ts <url>`) for agents without HTTP MCP. The board write tools are `apply_board_changes`, `set_test_command`, `set_board_meta`, `upsert_branch`, `remove_branch`, `upsert_feature`, `remove_item`, `remove_feature`, `upsert_relation`, `remove_relation`, `set_mapping`, `bind_sample`, and `no_semantic_change`. Each is validated with Zod, takes `expectedRev`, and returns the current state on mismatch. Writes use atomic rename and bump `rev`. Within a branch, only the human move action changes an existing feature’s place.
  - The same Origin check applies to MCP. The URL token grants access to the session's project and is revoked when the agent connection ends. ACP v1 treats stdio as baseline support. An agent can explicitly opt out with `agentCapabilities.mcpCapabilities._meta["yggdrasill.dev/mcpStdio"] = false`. HTTP is preferred when advertised.
  - `get_board({ detail?: "summary" | "full", featureId?, featureIds? })` is available to writable and read-only sessions, including roundtable snapshots. The default `"full"` returns `{ rev, testCommand?, testCwd?, trunk, language, branches, coverageIgnore, coverageGap: { count, paths }, features: [{ id, title, summary?, branchId, shortName?, place, paths, behaviours, samples: [{ id, text, layer, place, test?, status, reasons }], status }], relations: RelationView[] }`. Both modes use the HTTP board view for feature and sample statuses and relation freshness. Either filter selects the requested features and their incoming and outgoing relations. `featureIds` must be non-empty and unique, and cannot be used with `featureId`. An unknown ID returns an MCP tool error with status 404. For `featureIds` the error names every missing ID. Coverage stays board-wide and lists up to 20 paths.
  - Start with `get_board({ detail: "summary" })`, then pass `featureIds` to fetch full details for the features you plan to change. Summary includes optional `junitPath` and `testTimeoutSec` and replaces each feature's `behaviours` and `samples` with `behaviourCount`, `sampleCounts` keyed by all four statuses, and `attentionSamples` with `{ id, status, reasons }` for samples other than `passed_unfalsified`. Summary relations include `featureId`, `reliesOn`, `text`, and `verified`, plus `evidence` for unverified relations.
  - The single-feature tools (`upsert_feature`, `remove_item`, `remove_feature`, `set_mapping`, `bind_sample`, `no_semantic_change`) take `featureId` and the board's `expectedRev`. They return `{ rev, feature }` on write or `{ error, rev, feature }` on conflict. `feature` is `null` if absent, including after removal.
  - `set_board_meta` updates the trunk, board language and coverage-ignore pathspecs. `upsert_branch` updates a branch or appends it, and `remove_branch` requires the branch to be empty.
  - `upsert_feature` takes `title` and optionally `summary`, `branchId`, `shortName`, `behaviours`, and `samples`. Behaviours and samples merge by ID. The server appends new and reassigned features at the end of their destination branch.
  - `remove_item` takes `itemId` and requires `kind` when both a behaviour and a sample have that ID. `remove_feature` vacates the feature’s place without renumbering neighbours. Removing a protected item or a feature containing one returns status 400.
  - `upsert_relation` takes `{ expectedRev, featureId, reliesOn, text, evidence }` and replaces the ordered pair. The trimmed sentence names the behaviour in the board language and fits on one line of 1–120 characters. Every one of the 1–3 evidence items names a repository-relative tracked regular file and quotes a single line verbatim, with at least 8 non-whitespace characters and at most 200 characters. Invalid endpoints, self-relations, and invalid evidence return status 400. `remove_relation` takes `{ expectedRev, featureId, reliesOn }` and returns status 404 if the pair is absent. Both return `{ rev, relation }`, with `relation: null` after removal, and add an error on conflict.
  - `set_mapping` replaces `paths`. `bind_sample` takes `sampleId` and `test: { file, name }`. It requires an existing repository-relative file. In parseable JS/TS files with literal test names, the full name must exactly match a `test` or `it` declaration, including `.only`, `.skip`, and `.each` forms and any enclosing `describe` titles joined with ` > `. A name mismatch returns up to three closest names from the file. Successful binds report `verified`. Files with dynamic titles or source the parser cannot analyze produce `verified: false`. The tool derives `bodyHash` when it can locate the matching test block. Validation applies to new binds. `no_semantic_change` acknowledges the feature and advances the revision with its contents intact.
  - `set_test_command` takes `{ expectedRev, testCommand, testCwd?, junitPath?, testTimeoutSec? }` (and `op: "set_test_command"` is also supported inside `apply_board_changes`). `testCommand` must be non-empty/non-whitespace, at most 500 characters, and contain no newlines; optional `testCwd` must be an existing repository-relative directory inside the repository (omitting it clears any previous `testCwd`); optional `junitPath` must stay inside the repository (omitting it clears any previous `junitPath`); optional `testTimeoutSec` must be an integer 10–3600 (default 900; omitting it clears any previous override). It only stores the configuration without executing it; tests run only via the human's "Run tests" action.
  - `apply_board_changes` takes `{ expectedRev, changes }` with a non-empty list of operations keyed by `op`: `upsert_feature`, `remove_item`, `remove_feature`, `set_mapping`, `bind_sample`, `set_test_command`, `set_board_meta`, `upsert_branch`, `remove_branch`, `upsert_relation`, or `remove_relation`. Operations follow the standalone rules and apply sequentially to a working copy. The batch commits in one atomic write and one `rev` bump. An invalid change aborts the batch and returns per-change errors (`{ error, errors: [{ index, op, error, status? }] }`). Removal and relation errors include `status`. A stale `expectedRev` returns `{ error, rev, features }`. A batch with relation operations also returns the stored `relations` on success or conflict. A successful batch with bindings reports `verified: true` when every binding was verified and `verified: false` otherwise.

API additions (M2) include `GET/POST /api/presets`, `PATCH/DELETE /api/presets/:id`, `GET/POST /api/runs`, `POST /api/runs/:id/cancel`, and `POST /api/worktrees/:id/{merge,discard}`. Run creation takes `{projectId, presetId, prompt, overrides?: {roles?: {index, profileId}[], rounds?, maxConcurrentWorkers?}}` and returns the initial run with HTTP 201. Overrides apply to that run, and role indices are zero-based. Cancellation stops the run's sessions and returns the resulting run with HTTP 200. The server persists every run change before broadcasting `{type:"run", run}`. Presets and runs are stored in SQLite. Built-in presets are seeded when the presets table is created. Worktree actions resolve the ID against Git worktrees in registered projects. Merge conflicts return HTTP 409 with `{status:"conflict", files}`; merging a clean worktree with no commits beyond its base returns HTTP 409 with `{status:"nothing_to_merge"}`.

## Web (`apps/web`)

- Top bar: project picker, **Chat ⇄ Board** toggle (per project, remembered locally), approvals inbox badge.
- Chat mode: grid of session panes (1–4 columns, user-resizable count), each with status badge, streaming messages, collapsible tool calls, plan checklist, inline approval buttons, cancel, prompt box. "New session" dialog: profile picker (unavailable agents disabled with reason).
- Session panes show the current permission mode and let users choose from the agent's available modes. Editable profiles accept an optional default mode ID.
- Session panes group tagged events in collapsible blocks by subagent, showing its title and work state. A `no_output` status shows “Agent returned nothing — it may need login” and any advertised authentication descriptions.
- Board mode renders the scene described in `docs/board-format.md`. The v4 scene provides the tree map, relation Graph and shared branch, feature and sample navigation. "Ask an agent" opens chat with `@feature @sample` prefilled.
- Layer styling: fact = solid border, inference = dotted, hypothesis = dashed, verdict = highlighted.
- All folding of events into views lives in `src/state` as pure functions with unit tests.

## Project conversation and Tasks (M8, decided 2026-12-03)

Roundtable record: `progress.md` (2026-12-03) and `docs/m8-roundtable/`. This section is the contract; M2 runs and free sessions stay as History.

- **One window, one conversation per project.** A project is keyed by its Git common directory (linked worktrees of one repo are one project). It has exactly one **conversation**: a durable transcript in SQLite, driven by a **coordinator** session. The person picks the coordinator profile the first time the project is opened (no default; it must offer MCP). Changing it later, or replacing a lost session, starts a fresh coordinator from a bounded briefing (project instructions and decisions, `get_board` summary, open and recent Tasks, recent turns); switching to another provider asks first.
- **Server-owned state.** Instructions and decisions (editable in project settings, exportable), Tasks, evidence, approvals and delivery records live in SQLite. Nothing needed to continue lives only in an agent's context. After a restart the server reconciles Tasks with Git and marks in-flight turns `interrupted`.
- **Coordinator is read-only in the repository**, enforced by a filesystem boundary rather than by ACP permission filtering. It answers, reads code and the Board, writes the Board through its MCP tools, and starts and steers Tasks. Every code change, install or build is a Task.
- **Task** (UI 任务, protocol `WorkItem`): one worker session in its own worktree (`ygg/<id>`, base SHA pinned at dispatch). States `queued, working, waiting (approval | input | dependency), ready, landing, landed, failed, interrupted, cancelled, discarded`; every wait carries a reason, an owner and the next check time. Coordinator tools: create, message, cancel, list, get. A dependent Task waits until its prerequisites land and starts from the new base. At most 2 Tasks work at once per project (setting); the coordinator asks the person before starting a third from one request. Overlapping Board feature paths warn.
- **Worker permissions.** Edits inside the Task's own worktree are allowed without asking, only where the server can confine them to that worktree; commands, network and paths outside still go to the person. Agents whose writes cannot be confined use their profile's approval mode. Workers read the Board but never write `board.json`.
- **Facts bypass the coordinator.** The server posts cards into the conversation itself: Task created / routed (`→ #n`, Reassign), ready (diff stat, checks, Land), failed, stalled, approval and question cards. Approvals and questions go straight to the person and do not wake the coordinator. The coordinator is woken, coalesced and never during a person's turn, for completions, failures and blockers it can act on; worker text in a wake is marked as untrusted data.
- **Approvals.** The same card appears in the conversation and in the Task's panel and resolves the same `(sessionId, requestId)` by an option click only. A typed reply may answer a question card. A typed "yes" while a permission is pending points to the card.
- **Watchdog** (no tokens): a working Task without activity for 3 min shows a stalled card; a waiting Task unanswered for 5 min raises its signal; a ready Task unlanded for 30 min, or left behind by another landing ("base behind (N)", Rebase & retest), is flagged.
- **Land.** An integration worktree combines the worker's tip with the target branch and runs the pinned check command; the result and the command are recorded with the candidate SHA. The person clicks Land; the server fast-forwards the target if it is unchanged and clean, otherwise rebuilds and retests. Without a check command the card says "Checks unavailable" and Land needs an extra confirmation. Integration runs do not share the Board's run lock or `state.json`.
- **Board commits.** Every Board write on the person's branch (coordinator tools, feature moves, Re-arrange) is committed at once as its own commit touching only `.yggdrasill/board.json` (`ygg board: <summary>`), without using or changing the person's index; if the branch cannot take a commit (detached HEAD, rebase or merge in progress, board.json conflicted) the write is refused with that reason.
- **Shell.** Left sidebar about 220 px: project, Tasks grouped needs you / working / ready, Files (collapsed, read-only), settings; an icon rail on narrow windows and on the Board below 1440 px. Middle: the conversation ⇄ Board (Tree / Graph). One right panel about 340 px: Board inspector (always docked on the Board so map coordinates never move), Task (Thread with its own message box, Diff, Checks, Land), file preview; closed by default in the conversation. Pointing at a feature or sample puts a structured chip in the composer (IDs and Board rev travel with the message). Removed from the daily shell: session grid, columns, New session, Runs, presets.

## Board upkeep (M3)

- **Draft**. `POST /api/projects/:id/board/draft {profileId}` starts a session titled "Draft board" and returns `{sessionId}`, or returns 409 if the profile's agent has no MCP capability. The first prompt asks the agent to read the board when present, use the returned IDs, revision, and coverage gap, and remove stale items and features where permitted. It describes 5–12 features in 3–6 user-visible branches, uses the board’s language for content, writes expected behaviours as `intent`, and binds samples to existing tests with repository-relative paths and full names copied from source. It configures a JUnit reporter when supported, with `testCommand` and optional `testCwd`, and leaves the command unset with an explanation otherwise. The agent submits 1–3 `apply_board_changes` calls, each taking effect immediately.
- **Move**. `POST /api/projects/:id/board/features/:featureId/move {branchId, place, expectedRev}` moves the feature into an allocated or next place. If the destination is occupied, the two features swap branches and places. A revision mismatch returns 409 with the current BoardView.
- **Active**: `FeatureView.active` is true when a session of this project is `running`/`awaiting_approval` and a `tool_call` in its current turn has a location under the feature's paths, or an un-merged run worktree has changed files (vs its base) under those paths. `FeatureView.activeBy?: {sessionId: string; title: string}[]` lists them.
- **Live refresh**. The server broadcasts WS `{type:"board", projectId, rev}` after an MCP write, feature move, test run, or seen update. Clients refetch the board scene.
