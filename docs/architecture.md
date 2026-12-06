# Architecture — Yggdrasill

This is the contract between parallel workers. If an implementation needs to deviate, change this file in the same commit and say so in the handoff.

## Repository layout

```
package.json            bun workspaces: packages/*, apps/*
tsconfig.base.json
packages/protocol/      @ygg/protocol — shared types + zod schemas (events, sessions, agents, profiles, presets, board, API)
apps/server/            @ygg/server — Bun HTTP + WS server
  src/index.ts          entry: parse args/env, open store, start server, print one-time pairing URL
  src/http/             routing, browser and bearer auth, Origin checks, static web assets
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
- Binds **127.0.0.1** only. REST and WebSocket requests use a persisted browser session cookie or the per-launch bearer token. The one-time browser pairing exchange is also available before sign-in.
- The existing Origin check applies before routing, including pairing and WebSocket upgrades. An absent header, the server's origin, and its same-port `localhost` alias are allowed. Dev mode also allows `http://127.0.0.1:5173` and `http://localhost:5173`. Other origins get 403.
- Data dir (default `~/.yggdrasill`): `ygg.db` (SQLite), `secrets.json` (mode 0600; profile env values marked secret), `agents.json` (optional user overrides of the agent registry).
- Secrets are never sent to the web client: API returns `"••••"` plus a `hasValue` flag.
- Paths received from the client (project paths, cwd) must be absolute, must exist, and are resolved with `realpath`; board file reads stay inside the project root (no `..` escape).

### Browser pairing and sessions (16.13)

- Startup prints one `<origin>/pair#token=<credential>` link to the terminal. Dev mode prints the Vite origin. The startup link works once during that launch. Additional links minted by an authenticated client work once within five minutes and expire on restart. Each pairing credential has 12 characters sampled with rejection from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`. An atomic conditional update consumes the link in the same SQLite transaction that creates the browser session.
- `ygg.db` stores only SHA-256 hashes of pairing credentials and browser session tokens. The browser receives a 32-byte random session token in a host-only `HttpOnly; Path=/; SameSite=Lax` cookie. Its name derives from the canonical database path to keep sessions for different data dirs distinct. Both the cookie lifetime and the SQLite expiry renew to 30 days on authenticated HTTP requests and WebSocket upgrades. Each request or upgrade checks SQLite. Revocation and logout also immediately close that session's live WebSockets with code 1008.
- The server prints the startup pairing URL as terminal output and serves `/pair` as the SPA entry point. The SPA reads the fragment locally, removes it from browser history, posts the credential as JSON, and navigates to `/` after the exchange. Browser API requests and WebSockets use the same origin so the browser sends the cookie automatically. Each loopback hostname keeps its own cookies.
- The server still generates a fresh 32-byte hex bearer token at each launch. Existing REST clients can use `Authorization: Bearer <token>` and WebSocket clients can use `/ws?token=<token>`. Bearer comparisons use constant time. MCP keeps its existing agent-scoped authentication.
- Pairing follows T3 Code's one-time grants, atomic consumption, and cookie sessions, with hashed storage, sliding expiry, and per-launch backoff after failed exchanges. [T3 Code pairing grants](https://github.com/pingdotgg/t3code/blob/9719d0ad/apps/server/src/auth/PairingGrantStore.ts) · [T3 Code atomic consumption](https://github.com/pingdotgg/t3code/blob/9719d0ad/apps/server/src/persistence/AuthPairingLinks.ts#L209-L227) · [T3 Code cookie exchange](https://github.com/pingdotgg/t3code/blob/9719d0ad/apps/server/src/auth/http.ts#L308-L347)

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

The built-in launch arguments for Claude and Codex use the pinned package specifiers `@agentclientprotocol/claude-agent-acp@0.114.0` and `@agentclientprotocol/codex-acp@2.13.0`.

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

M8 coordinators and Task workers use the managed mode selection and verification rules below, including when loading an existing ACP session.

ACP initialization, session creation, reload and mode requests use a liveness watch. Any stdout or stderr bytes refresh activity. The server samples cumulative CPU time with `/bin/ps -axo pid=,ppid=,time=` every two seconds and treats increasing CPU time for the adapter or a descendant as progress. An exited adapter reports its exit status. A live adapter stalls only after 60 seconds with neither output nor observed CPU progress. Continued activity can extend startup indefinitely. HTTP routes that await ACP startup or a mode selection follow the same watch.

## Projects

`Project = { id, name, path (absolute git repo root), addedAt }`. Added explicitly by path.

## API

REST uses JSON with browser cookie or launch bearer authentication. The browser pairing routes use these shapes from `@ygg/protocol`.

| Method and path | Request | Success |
|---|---|---|
| POST `/api/auth/browser-session` | `{credential}` | 200 `{session}` and sets the cookie |
| GET `/api/auth/session` | Browser cookie | 200 `{session}`, or 401 without a valid session |
| POST `/api/auth/pairing-links` | Cookie or bearer, no body | 201 `{url, expiresAt}` |
| GET `/api/auth/sessions` | Cookie or bearer | 200 `{sessions}` with active browser sessions |
| POST `/api/auth/sessions/:id/revoke` | Cookie or bearer, no body | 204, clears the cookie when revoking the caller's session |
| POST `/api/auth/logout` | Browser cookie, no body | 204, revokes the caller's session and clears its cookie |

Session metadata includes `id`, `createdAt`, `lastUsedAt`, `expiresAt`, and nullable `userAgent`. Times are ISO 8601 strings. Auth responses use `Cache-Control: no-store`. A rejected exchange returns 401 with `{error, reason}`, where `reason` is `invalid`, `consumed`, `expired`, or `revoked`. After three failed exchanges the server starts a backoff at 250 ms, doubling to a maximum of four seconds. During the backoff it responds with 429, `{error, reason: "rate_limited"}`, and `Retry-After` in whole seconds. A successful exchange or a new launch resets the backoff.

HTTP 400 responses with `error: "Invalid request body"` include an `issues` array of dot-separated field paths and validation messages. Each issue has a `path` and `message`.

Authenticated REST and HTTP MCP bodies are limited to 8 MiB. The server checks the declared length before reading and counts streamed bytes. Exceeding the limit returns HTTP 413 with a JSON `error` field. Conversation messages, Task message inputs and question answers have a separate protocol limit of `MAX_MESSAGE_TEXT_LENGTH` (65,536 UTF-16 code units). Exceeding the text limit within the body limit returns HTTP 400 with a message on the `text` field.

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

The client connects to `/ws` with the browser cookie or `/ws?token=` with the launch bearer. It sends `{type:"hello", afterSeq?: number}`. The server replies with `{type:"snapshot", sessions, projects}` and each missed envelope with `seq > afterSeq`, followed by live `{type:"event", envelope}` and `{type:"session", session}` updates. The client keeps the max seq and reconnects with it.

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

`bodyHash` is the first 12 hex digits of SHA-256 for the matching test source in `file`. The JS/TS AST walk checks the full name and enclosing suites. It treats test wrappers declared at the top level of the file like `test`/`it`. A wrapper is one of the following: an alias of `test`/`it`, optionally with `.skip`/`.only`; a conditional between two such callees; a function that passes its first parameter, alone or inside a template, as the name of a test call; or an imported camelCase identifier ending in `Test`, such as `sandboxTest` or `confinedTest`. A wrapper's own body is not a declaration. Under `YGG_CONFINED=1` this repository's sandbox wrappers register a skipped test whose name has a suffix. JUnit therefore has no case with the bound name, and those samples read `untested` / `not_in_last_run` rather than `skipped`. No sample turns green. Ordinary calls hash their arguments and use the unique last name segment as a legacy fallback. Parameterised calls hash the whole declaration, including inline case tables. Unlocatable → no hash.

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

### BoardScene verification

- The overview scene exposes optional `hud.runningVerify`. The L2 sample scene exposes the same optional record as `runningVerify`. It carries `{id, startedAt, featureId, sampleId, head, baseSha}` while Verify holds the shared repository lock. Renderers match the feature and sample IDs to show “Verifying @head against @base…” on the selected sample. The HUD and feature `run_tests` intents are disabled while the lock is held.
- Every L2 sample scene includes `verifyIntent` with code `verify_sample` and params `{featureId, sampleId}`. It uses the same preflight as `POST /api/projects/:id/board/verify` with the default base, including the committed Board's binding and test command checks. A disabled intent supplies a human-readable `disabledReason`. Verify can start before the bound case has a passing result because it checks the candidate itself. The POST rechecks availability when invoked.
- A branch with verified samples appends the verified sample count to its `statusLine` and shows any passing, unfalsified sample count separately. The map node and branch rail share this text.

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
- **Task** (UI 任务, protocol `WorkItem`): one worker session in its own worktree (`ygg/<id>`, base SHA pinned at dispatch). States `queued, working, waiting (approval | input | dependency), ready, landing, landed, failed, interrupted, cancelled, discarded`; every wait carries a reason, an owner and the next check time. Coordinator tools: create, message, cancel, list, get. A dependent Task waits until its prerequisites merge and starts from the new base. At most 2 Tasks work at once per project (setting); the coordinator asks the person before starting a third from one request. Overlapping Board feature paths warn.
- **Worker permissions.** Edits inside the Task's own worktree are allowed without asking, only where the server can confine them to that worktree; commands, network and paths outside still go to the person. Agents whose writes cannot be confined use their profile's approval mode. Workers read the Board but never write `board.json`.
- **Facts bypass the coordinator.** The server posts cards into the conversation itself: Task created / routed (`→ #n`, Reassign), ready (diff stat, checks, Merge), failed, stalled, approval and question cards. Approvals and questions go straight to the person and do not wake the coordinator. The coordinator is woken, coalesced and never during a person's turn, for completions, failures and blockers it can act on; worker text in a wake is marked as untrusted data.
- **Approvals.** The same card appears in the conversation and in the Task's panel and resolves the same `(sessionId, requestId)` by an option click only. A typed reply may answer a question card. A typed "yes" while a permission is pending points to the card.
- **Watchdog** (no tokens): a working Task without activity for 3 min shows a stalled card; a waiting Task unanswered for 5 min raises its signal (approval and input waits only: a dependency wait is owed by its prerequisite, which has its own signals, and a blocked one already wakes the coordinator); a ready Task awaiting merge for 30 min, or left behind by another merge ("base behind (N)", Rebase & retest), is flagged.
- **Merge.** A separate integration worktree merges the committed worker tip with the target tip and runs the check command pinned from the target's committed Board. Ready cards carry the checked candidate SHA. Merge advances the registered checkout to that SHA when the target is unchanged and the checkout is clean. A moved target rebuilds and retests for a fresh click. Local changes leave the Task ready with a refusal reason. Without a check command the card says "Checks unavailable" and Merge needs an extra confirmation. Integration checks use their own workspace and run independently of the manual Board run lock and `state.json`.
- **Board commits.** Every Board write on the person's branch (coordinator tools, feature moves, Re-arrange) is committed at once as its own commit touching only `.yggdrasill/board.json` (`ygg board: <summary>`), built without the person's index; afterwards only the index entry for board.json follows the new commit, and only while it still holds the previous committed Board; if the branch cannot take a commit (detached HEAD, rebase or merge in progress, board.json conflicted) the write is refused with that reason.
- **Shell.** Left sidebar about 220 px: project, Tasks grouped needs you / working / ready, Files (collapsed, read-only), settings; an icon rail on narrow windows and on the Board below 1440 px. Middle: the conversation ⇄ Board (Tree / Graph). One right panel about 340 px: Board inspector (always docked on the Board so map coordinates never move), Task (Thread with its own message box, Diff, Checks, Merge), file preview; closed by default in the conversation. Pointing at a feature or sample puts a structured chip in the composer (IDs and Board rev travel with the message). Removed from the daily shell: session grid, columns, New session, Runs, presets.

### M8 server implementation (11.2)

- **Filesystem confinement.** On macOS, the server launches managed ACP processes and their descendants through `/usr/bin/sandbox-exec`. Both roles are denied writes to the canonical Git common directory, the registered checkout and all linked checkouts listed by Git at launch, including the Board and per-worktree Git metadata. Removing or renaming an ancestor of a protected path is also denied. The worker's own verified managed worktree is an exception inside the common directory. Its `.git`, `.yggdrasill`, any nested listed checkout and the server data directory remain write-protected. The common directory deny also covers managed worktrees created after launch. Only the server writes the Board via coordinator MCP.
- **Adapter state and boundary limits.** Both roles are denied writes throughout the server data directory and denied reading the registry, secrets, SQLite database and its companion files, including canonical targets of existing aliases at launch. Writes that set setuid or setgid bits are denied. Other writes follow host permissions, including to the adapter's session and authentication state (`~/.claude*` and `~/.codex`), npm's installation cache (`~/.npm`), other tooling caches and per-session scratch. The processes receive isolated temporary, XDG cache and XDG state directories. Approved commands still run inside the same boundary. Seatbelt enforces paths in the launched process tree. Network, reads elsewhere, other local services, existing hard-link aliases in writable locations, and external linked checkouts added or moved after launch are outside this boundary. On hosts without the macOS boundary, coordinator selection returns 409 and workers receive no automatic edit approvals.
- **Automatic approvals.** Any Task ACP agent launched inside the verified worktree boundary can receive an `allow_once` for an ACP `edit` request with explicit locations in the request or its associated tool call, all resolving inside the Task worktree. The server excludes symlinks, hard-linked files, Git metadata and Board metadata from this shortcut. The sandbox enforces the boundary even for agents that skip permission events. The fake ACP fixture verifies automatic local edits and denied writes outside the boundary, including after the person clicks Allow. Other permission requests use the agent's own options in a card. Board writes are absent from worker MCP scope. The legacy session approval endpoint resolves the same card when given a clicked option.
- **Coordinator selection and requests.** The selection check fingerprints the effective agent command, arguments, profile environment and inherited provider configuration. Confirmation expires after five minutes and is consumed on use. Changes made wholly inside an adapter's private configuration are outside the fingerprint. New sessions receive a size-bounded briefing using the same summary as `get_board`, along with instructions, decisions, open and recent Tasks, and recent conversation turns. The briefing tells the coordinator that the person uses Merge to apply a ready candidate. Each user message starts one request chain. Wakes inherit their Tasks' request chains, and another creation after two Tasks in any contributing chain requires a recorded confirmation. The person answers the confirmation with “confirm” or “decline.” Explicit Task numbers route immediately. An inferred `message_task` route during a user turn references the originating conversation message.
- **Scheduling and restart.** The server batches completion and actionable-blocker signals per project in a two-second window and delivers them between coordinator turns. Worker reports are JSON-escaped inside a delimited data block. Approval and input cards go directly to the person. Tasks occupy capacity during execution and while an approval blocks a live turn. Dependencies and questions after a worker turn has ended release the slot. Lowering the concurrency setting below occupied capacity returns 409. The watchdog checks timestamps without prompting an agent for status. Session prompt acceptance records the delivery and session user event in one SQLite transaction. After restart, accepted in-flight turns become `interrupted` and remain in the transcript. Queued deliveries keep their IDs and run after resumption. ACP has no durable receipt for a prompt across a process crash, so the server treats an accepted turn as interrupted even if its ACP write was still in flight. Task reconciliation verifies worktree identity, the pinned Git base and recorded completed tips. The History session resume endpoint schedules an interrupted Task's queued deliveries. A direct Task message can also resume it.
- **Board commits.** The writer reads the user's index only to detect conflict stages. It builds the new tree from the branch tip and the serialized Board blob in a temporary index, advances the branch using a compare-and-swap, and atomically replaces the Board file. A failed replacement attempts to restore the old ref. A crash between the ref update and file replacement can leave the checkout behind the committed Board. On startup, the server repairs a registered checkout whose HEAD is a `ygg board:` commit touching only the Board, with a higher Board revision and an on-disk file that exactly matches the parent's bytes (including absence for a new Board). It rechecks the path, branch, ref and file before replacement. Detached, merging, rebasing, conflicted and symlinked Board paths are skipped. Commits use the Yggdrasill Git author. After the file is replaced (and after a startup repair), the person's index entry for board.json is set to the new blob only when it still equals the previous commit's Board blob; every other entry, and a Board version the person staged themselves, stays untouched. A locked index is left as it is. Without this step the older staged Board showed in Git status, a plain `git commit` would revert the Board commit, and Merge refused the checkout as dirty (found in Real Test M8).
- **Board tool subjects.** Each writing Board tool accepts an optional single-line `commitSummary` of up to 120 characters. In its absence the server derives the subject from the tool operation and, for a batch, the operation names. The session redactor masks credentials in the subject before the server creates the commit.
- **Worker completion.** `task_worker_finished` records the committed worker base, tip and diff stat. The server keeps the worker tip reachable under `refs/yggdrasill/tasks/<id>` for History after discard. A completed worker releases its slot and the Task stays `working` through integration and checks. The Task detail returns the patch for the latest Git evidence.
- **Legacy project recovery.** History endpoints `GET /api/sessions?projectId=` and `GET /api/runs?projectId=` include legacy alias IDs. When a temporarily unavailable earlier checkout would take over the ID of a project with conversation activity, the server performs that re-keying on startup to keep running turns on a stable ID. Existing session and run IDs, project IDs on those records, and conversation entry IDs are preserved.
- **Question answer delivery.** The worker receives queued answers before ordinary follow-ups, including messages routed to its Task number while the question was open. Each group follows its original queue order. The ledger retains the original submission order and records delivery when a prompt is accepted.

### M8 integration and Merge (11.3)

- **Build and check.** Each attempt uses a fresh detached integration worktree. The target SHA is the candidate's first parent and the worker tip is the second parent when Git needs a merge. The worker branch stays at its committed tip. The diff stat compares the target to the candidate. The runner pins `testCommand`, `testCwd` (default `.`), and `testTimeoutSec` (default 900) from the committed target Board and resolves the cwd within the integration worktree. The macOS filesystem sandbox permits check writes in the integration worktree and scratch directory, protecting the registered checkout, Git metadata and server data. Configured checks require this sandbox. Checks use the command's exit status and do not ingest JUnit into Board state. Without a command the outcome is `unavailable`. Only `passed` and `unavailable` produce `task_ready`.
- **Repair.** Merge conflicts produce a failure card with the conflicting paths and no candidate. Failed, timed-out and unexecutable checks record their outcome against the candidate and produce a failure card with the diagnostic and available output tail. The server queues these diagnostics to the same worker session and gives it one automatic repair turn. A repeated integration failure parks the Task as `interrupted` with the latest diagnostic queued. A new human or coordinator message can continue it. Configured worker protections for Board edits still apply.
- **Confined merge repair.** The merge diagnostic names the target branch and the full SHA used in that attempt. The worker reads each conflicting target file with `git show <targetSha>:<file>` and edits its own worktree to keep both sides' intent. The worker finishes the turn for the server to commit. Git merge, rebase and checkout of other refs require metadata writes outside the worker's permissions. If the retry conflicts, the coordinator wake carries the same repair guidance for the latest attempt.
- **Ready delivery.** Ready cards record the candidate that was ready when posted. A host check posts a Ready card only while its candidate is still current and ready. Before sending a queued coordinator wake, the server checks that each Ready signal still refers to the current Ready candidate. Older queued Ready signals without a candidate SHA use the current Task state. A batch with no remaining signals completes without a coordinator prompt.
- **Advance the checked-out branch.** The registered checkout must be on the recorded target branch, with a clean working tree and index, a full checkout and no merge, rebase or sequencer in progress. Merge prepares a Git ref transaction through `HEAD` that requires the exact tested target SHA. With Git's ref locks held, it checks the registered checkout and uses Git's two-tree update to bring the index and files to the candidate, then commits the ref transaction. The server refuses local modifications and ignored files that overlap the candidate. It does not reset, stash or overwrite such files. After a merge, other ready Tasks on the same branch receive the number of new commits and a `task_base_behind` card. Their 30-minute watchdog still starts at the time they became ready. Waiting dependencies are eligible to dispatch immediately.
- **Recovery and History.** The server records the integration attempt and Merge intent before mutating Git. Startup starts a fresh attempt for interrupted builds or checks. For an interrupted Merge it checks the target tip and the `ygg land: <id>` reflog entry. A committed advance produces a single `landed` record and `task_landed` card. Otherwise the server rebuilds and requires a fresh Merge click. If the checkout update was journaled before the ref transaction stopped, the server reverses that update only when the target is still at its tested SHA and the checkout still exactly matches the candidate. An unverified or partly updated checkout is left for the person to inspect. Integration worktrees are removed when replaced, merged or discarded. Candidate refs under `refs/yggdrasill/candidates/<id>/<sha>` keep tested patches reachable for History.

- **Merged worker cleanup.** After recording Merge and closing the worker, the server verifies the managed worktree and the recorded worker tip's ancestry in the merged candidate. It removes the worker checkout without force and deletes the `ygg/<id>` branch only at the recorded tip. Startup retries cleanup for merged Tasks. Uncommitted or ignored files, unverifiable checkouts, and moved branches are kept with a reason in the server log. Session events and candidate and worker refs retain the evidence for History and Task detail.

### Integration check boundary (decided 2026-12-02, roundtable)

Claude, Codex and Gemini agreed (`docs/check-boundary/`). The candidate is unreviewed worker code (sources, tests, scripts), so no automatic check runs it outside the boundary.
- **Confined by default.** The automatic integration check stays inside Seatbelt with its write allow-list (its worktree, its scratch, `/dev/null`). Confined processes get `YGG_CONFINED=1`; tests that need facilities the boundary forbids (nested `sandbox-exec`) skip with a reason when it is set.
- **`partial` is not `passed`.** The check reads its own fresh JUnit report and counts passed, failed and skipped cases independently of Board sample matching. Exit 0 with skipped cases records `partial` with the counts. Merge on a `partial` candidate needs a deliberate confirmation that names the omissions and is bound to that candidate SHA; a moved target needs fresh evidence and a new confirmation (as for `unavailable`).
- **Failures are classified.** Setup and runner failures (sandbox refusal, missing toolchain, install errors) are reported apart from test failures and do not use the worker's repair turn.
- **Diff flags.** The ready card flags candidate changes to tests, test entry points and dependency manifests or lockfiles.
- **Setup phase** (second step). Dependency setup runs before the test command, inside the same boundary, from the candidate lockfile with lifecycle scripts off by default (`--frozen-lockfile --ignore-scripts` for Bun), package caches in scratch. Optional fast path: an APFS clone of the main checkout's installed dependencies when the dependency inputs match a known-good install. Registry access only during setup; the test phase denies outbound network except loopback.
- **Host check** (third step). After reviewing the diff the person may click **Run full check on host** for the same candidate SHA: a fresh checkout of that SHA, the pinned command, filtered environment, recorded as `boundary: "host"`. Exemptions (host checks, lifecycle scripts) live only in local project settings in SQLite, never in `board.json`, so a worker cannot exempt itself. A disposable macOS guest (`boundary: "vm"`) stays a later option until the suite is verified there.

### M8 confined check results (12.2)

These rules update the 11.3 build, check and repair flow.

- **Report evidence.** The pinned Board's configured `junitPath` or a fresh scratch path is exposed as `YGG_JUNIT_PATH`. The server checks file identity and modification stamps before and after the run. It counts individual JUnit cases, including cases without a Board binding or file name. A testcase with `<failure>` or `<error>` is failed, one with `<skipped>` is skipped, and the rest passed. Suite summary attributes are ignored. A zero exit with no readable fresh report remains `passed` without counts. A zero exit with skips and no failures is `partial` and produces `task_ready`. Any failing cases prevent a ready result, even if the runner exits zero.
- **Repair eligibility.** A fresh report with failing cases classifies the check as `tests` and follows the existing repair flow. A launch error, timeout or nonzero exit without failing cases is `runner`. The server posts the runner diagnostic to the failure card and Task detail, sets the Task `interrupted` and leaves the repair turn available. A new human or coordinator message can resume the Task. `setup` is reserved for the later setup phase.
- **Failed check history (16.4).** When an integration check fails, its `task_failed` card stores an optional `checks` snapshot of that attempt's `WorkItemCheck`, including the candidate SHA, failure kind and any report counts or setup evidence. Later attempts update the Task's current evidence and leave earlier cards intact. History and Task detail return the original card. The coordinator's `get_task` response also includes these entries in `failedCheckCards` when present. Cards from before this change and failures without an integration check may omit `checks`.
- **Diff flags.** The server classifies paths between the tested target and candidate commits, including both sides of a rename. `testsChanged` covers `test`, `tests`, `spec`, `specs`, `__tests__`, `__mocks__` and `__snapshots__` path segments, `test_*` names with an extension, names ending in `.test`, `.spec` or their plural forms before the extension (also `_` and `-` separators), and `.snap` files. `testEntryPointsChanged` covers `.yggdrasill/board.json`, `scripts/test` or `scripts/tests` with a path or filename suffix, Bun, Vite, Vitest, Jest, Playwright, Cypress, Karma, WebdriverIO, AVA, Mocha, pytest, tox and RSpec configuration filenames, and changed `scripts` in any `package.json`. Script comparisons ignore JSON formatting and key order. An unreadable or nonregular changed manifest is flagged conservatively. `dependencyFilesChanged` covers the recognized Bun, npm, pnpm, Yarn, Deno, Python, Cargo, Go, Bundler, Composer, Maven and Gradle manifests and lockfiles, including any changed `package.json`. The exact path rules live in `apps/server/src/m8/diff-flags.ts`.

### M8 dependency setup and test network (12.4)

- **Dependency setup.** When the target Board configures a test command, the server looks for a regular lockfile in the candidate commit at the resolved check working directory. In precedence order, `bun.lock` or `bun.lockb` selects `bun install --frozen-lockfile --ignore-scripts`, `package-lock.json` selects `npm ci --ignore-scripts`, and `pnpm-lock.yaml` selects `pnpm install --frozen-lockfile --ignore-scripts`. Checks with no recognized lockfile proceed directly to the test command. The commands in `apps/server/src/m8/integration.ts` direct package caches and the pnpm store into the check scratch directory. Each phase uses the pinned timeout, filtered environment, integration worktree and filesystem boundary.
- **Test network.** The setup phase can access registries. The test phase denies off-host outbound connections through Seatbelt and permits local Unix sockets. Seatbelt's `localhost` rule covers loopback and other addresses of the same host, including its LAN addresses. JUnit freshness is measured from the start of the test phase.
- **Setup failure.** Setup errors stop the check before the test command and record `failureKind: "setup"` with a diagnostic in the Task and failure card. Setup failure is eligible for the worker's one automatic repair turn when `dependencyFilesChanged` is true. With unchanged dependency files the Task pauses with the repair turn available, as it does on a runner failure. This supersedes the earlier setup repair rules.
- **Setup evidence.** Configured `WorkItemCheck` records can carry `setup: {outcome: "skipped"}` when no recognized lockfile exists, or `setup: {outcome: "passed" | "failed" | "timed_out" | "error", command, durationMs, exitCode}` when the server attempts setup. Duration is measured in whole milliseconds. Exit code is null when unavailable. `command` records the package manager and install flags without scratch arguments or environment values. Historical checks and checks that stop before the setup decision may omit `setup`.

#### Warm setup cache

The optional setup fast path uses a server-owned install under the data directory. The server publishes it only after a successful confined cold install, before the test phase starts. Its key includes the lockfile and workspace manifest bytes, package manager identity and version, platform and architecture, install command and check working directory. The server clones matching `node_modules` trees with macOS `clonefile`. Workers and confined checks are denied cache writes, and each test gets its own copy. Unverifiable inputs, scratch-bound layouts such as pnpm's store metadata, corrupt entries and clone errors use the cold setup. Confined setup evidence carries an optional `cache: {mode: "cold" | "warm" | "fallback", reason}`. Each project retains up to three installs, evicted by least recent use. Low free space on the cache or checkout volume clears the cache using `YGG_ACCEPTANCE_MIN_FREE_GB` (10 GiB by default).

### M8 host check (13.1)

- **Run full check on host.** The person's authenticated REST request names the exact candidate SHA from the diff under review. Only a ready Task can accept it. A mismatch returns `candidate_changed`. A duplicate returns 409 while a host check is running for the Task. Merge, Rebase & retest, discard and follow-up messages also wait for the run to finish. The coordinator and worker MCP tools cannot start host checks. Automatic integration and retest continue to use Seatbelt.
- **Checkout and execution.** The server fetches the candidate locally into a fresh detached checkout with its own Git directory under a disposable scratch directory. It reads the pinned test command, cwd, timeout and JUnit path from the committed `targetSha` of the reviewed candidate. The run uses the 12.4 dependency setup and scratch caches and the 12.2 JUnit freshness and result rules. Both phases use the filtered integration environment, omit `YGG_CONFINED`, and run with ordinary host filesystem and network access. Host command output is omitted from the stored diagnostic.
- **Local state.** The one-run authorization, running marker and result live in the server's SQLite Task records. At startup the server clears any interrupted run marker and cleans up its scratch checkout. Starting another run requires a fresh request. The Task remains ready after a host failure and no automatic repair turn is scheduled.
- **Host check diagnostics (16.4).** A rejected request explains why the check did not start and what to do next, with the existing response status and error code. A host result can carry `hostCheck.detail` on the Task and its `task_ready` result card. The detail explains the cause and next action and says that the candidate was awaiting merge when the result was posted. If a restart interrupts a run, the Task detail explains how to retry and retains any earlier completed result for the same candidate.

### Agent modes, commands and network (roundtables 2026-12-02 and 2026-12-03, person's decisions 2026-12-03)

Claude, Codex and Gemini (`docs/approvals/`). Real Test M8 showed a Claude worker running `curl` with no ACP permission request: Yggdrasill set no mode, and the unpinned adapter inherited the person's own Claude settings (possibly `auto`). ACP permission requests happen only when an agent chooses to ask, so the server cannot rely on them as a boundary.
- **Agreed, first step.** Pin adapter versions. Set each managed session's mode per role before the first prompt and again on resume, and verify the effective mode; never inherit `auto`, `bypassPermissions` or full-access modes unless the person selects one per project. Coordinator: read-only/manual mode. Workers: the mode that matches the current rule (commands and network ask). The effective mode is visible on the Task. Interim gaps stated plainly: worker writes outside protected paths (e.g. `$HOME`) and all network are not blocked by the OS today.
- **Managed session mode selection.** Both Claude roles use `default`. Codex uses `read-only` for coordinators and `workspace-write` for workers. An explicit profile `defaultMode` takes precedence. Other managed adapters require an explicit profile mode. The server sets the mode after each ACP session creation or load, using `session/set_config_option` for an advertised mode selector and `session/set_mode` otherwise. An empty legacy reply requires a separate mode notification. An unavailable or mismatched mode blocks prompting and exposes the reason. The verified mode is recorded in the Task thread. Reloaded coordinators follow the existing fresh-session and briefing flow.
- **Unsavable "always" option (coordinator cards).** Claude Code saves "Always allow" to `.claude/settings.local.json` in its working directory. For a coordinator that directory is the person's checkout, and the coordinator's confinement denies writes there. The server therefore removes `allow_always` options from a Claude coordinator's permission requests when an `allow_once` option remains, before it records the pending approval or shows the card. Worker cards and other adapters keep every option. No sandbox rule changes.
- **Scoped MCP approvals.** A managed connection receives a unique Yggdrasill MCP server name. The server uses Claude's request metadata or Codex's MCP approval marker and associated tool call to match that server and a tool registered for the session. Matching requests can receive an `allow_once`. The verified-worktree edit approval rule still applies. All other managed permission requests use approval cards.
- **Task mode evidence.** `WorkItem.effectiveMode?: {id, name}` stores the worker's last verified mode and its agent-reported label after managed startup or resume succeeds. It is available in Task reads and updates. A rejected mode leaves the last verified mode for History. Old Tasks may omit this field.
- **Interim limits.** The adapter's own rules and hooks can still decide whether to send a permission request. Codex's command sandbox may fail inside Yggdrasill's Seatbelt confinement. Real-adapter command and network behavior remains for the manual spike.
- **Person's decisions (2026-12-03), superseding decision #2 of 2026-12-03 and the proxy direction above.** Workers run local commands without per-command approval; only large or critical operations ask. Workers may reach any host, so there is no allow-list, proxy or host card. An adapter whose mode or behaviour Yggdrasill cannot control cannot be a worker. Publishing packages needs the person's own login.
- **How they are carried out (roundtable 2026-12-03, `docs/worker-autonomy/`).** Claude, Codex and Gemini agreed on these points:
  - **Autonomous worker modes:** Claude `bypassPermissions`; Codex `agent-full-access`, which avoids nesting Codex's Seatbelt inside Yggdrasill's; Antigravity's always-proceed and Gemini CLI's `yolo`, each with the inner sandbox off. Each mode needs qualification first.
  - **Push.** A worker never pushes. Yggdrasill commits for it, and Merge is the person's action. Workers get a Git environment that cannot push: a dead push URL through `GIT_CONFIG_*`, an empty `credential.helper`, a server-owned `core.hooksPath` with a failing `pre-push`, and `GIT_TERMINAL_PROMPT=0`. Personal credential files are read-denied. This is a guardrail, not a guarantee: a worker that deliberately rewrites its own Git environment can still use credentials it can reach.
  - **Zero-click OS additions to the worker profile:**
    - read-deny `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.kube`, `~/.netrc`, `~/.npmrc`, `~/.pypirc` and `~/.docker/config.json`;
    - write-deny `~/.zshrc`, `~/.bashrc`, `~/.profile`, `~/.gitconfig` and `~/Library/LaunchAgents`;
    - keep the existing repository, Git, Board and server-data denies.
  - **Unchanged:** the coordinator stays read-only in manual mode with scoped MCP. Integration checks keep the confined boundary and the 12.4 test-phase network deny, because they run unreviewed candidate code; the host check is the person's way around it.
  - **Qualification.** Offline fake-ACP tests cover mode lock, resume and drift. A manual probe per pinned adapter checks the effective mode, a local command without a card, outbound HTTPS, a denied write to the person's checkout, a denied read of a credential directory (existence only, never contents) and a blocked `git push` to a local bare remote. A configuration that fails is not eligible as a worker.
  - **Asking the person:** nothing in advance; ask when a concrete critical operation needs approval.
- **Person's decisions on the no-consensus points (2026-12-03, later):**
  - **Default-deny writes:** autonomous workers may be used now with the deny-list above. Autonomous mode is the expected everyday setting. The write allow-list (worktree, scratch, verified adapter state) follows once the probe has recorded each adapter's real writes. Codex's dissent (default-deny first) is recorded above.
  - **Antigravity and Gemini CLI probe:** later. Until it passes, they are not eligible as autonomous workers.
- **Keychain (person's decision, 2026-12-03, later):** the Keychain stays readable, so adapter logins keep working. The person moves the GitHub CLI token out of the Keychain into file storage (`gh auth login --insecure-storage`), where the existing `~/.config/gh` read-deny covers it. Background: on the person's machine the Claude login is in the Keychain, the Codex login is a file (`~/.codex/auth.json`), and the GitHub CLI token (scopes `repo`, `workflow`) was in the Keychain and serves Git HTTPS for github.com. Residual: other items that command-line tools store in the Keychain through `security` stay readable by a worker that deliberately looks for them.

**Task worker implementation (14.1).**

Task workers load Yggdrasill's scoped MCP and project configuration from their managed worktree. Claude workers exclude user settings and instructions, machine-local MCP registrations, and claude.ai connectors and cloud sync. Workers use direct project MCP declarations and skip plugin-provided MCP discovery. Codex also disables ChatGPT Apps and the MCP servers named by the user config at launch. A Codex project MCP entry that shares a user server name is also disabled, since Codex merges the two definitions. Authentication and provider routing use the existing launch configuration. This supersedes the autonomous-mode notes for other Task adapters below: only Claude and Codex can run as autonomous Task workers until others can enforce the same policy; other adapters remain eligible in "ask", where their tool calls need approval. Coordinators, plain sessions and integration checks keep their existing configuration. A per-project opt-in can be considered after dogfooding. Probe check 12 uses the adapter's local MCP status command to verify the connected Yggdrasill MCP in the disposable repository and reports only PASS or FAIL.

- `GET /api/projects/:projectId/settings` includes `settings.workerAutonomy` in the existing `{revision, settings}` response. `PATCH` accepts `{workerAutonomy: "ask" | "autonomous"}` and sends the existing settings update frame. The server stores this value in project-local SQLite and reads a missing value as `"ask"`. Older settings payloads may omit the field. A change applies on startup, resume, or before the next prompt in a connected worker. An in-flight turn can finish under the mode it started with.
- In `"ask"`, Claude and Codex retain `default` and `workspace-write` respectively. Worker profile overrides are limited to manual mode IDs. Codex accepts `read-only` or `workspace-write`, and other workers accept `default`, `plan` or `read-only` when advertised. In `"autonomous"`, the server selects and verifies the qualifying adapter mode, independent of profile defaults. It disables Gemini CLI's inner sandbox through `GEMINI_SANDBOX=false` and launches Antigravity with its terminal sandbox off and skip-permissions flag. Antigravity must still advertise and report a qualifying ACP mode. Missing or unverified modes prevent the first prompt, with the reason in the Task thread. Actual adapter behavior is qualified with the probe below. [Gemini CLI sandbox configuration](https://github.com/google-gemini/gemini-cli/blob/main/packages/cli/src/config/sandboxConfig.ts) · [Antigravity ACP flags](https://antigravity.google/docs/ide/extensions/acp#flags)
- Both Task worker settings require macOS Seatbelt. The home-path additions use the OS account's home and cover canonical targets present at launch. In addition to the credential reads and startup writes above, the worker cannot write `~/.zprofile` or unlink the protected credential paths. The existing Keychain behavior stays in place. The Git environment adds a dead push URL, an empty credential helper, a protected server-owned pre-push hook that exits 1, and disabled terminal prompting. For an explicit `pushurl`, Git URL rewriting can also affect a fetch using the same URL. Git operations run by the server use its ordinary repository environment.
- Run `bun run probe:worker -- --profile <profileId>` on macOS with the real adapter and its configured authentication. Use `--data-dir <path>` for a non-default server data directory or `--help` for the six original checks and the credential check below. The probe uses the production managed-worker launch path, isolated in-memory project state, a temporary checkout and local bare remote, and a dummy credential file. It sends one request to `https://example.com` through the worker and prints PASS or FAIL from observable outcomes. A failed check exits nonzero. Re-run the probe when the adapter or its authentication setup changes.
- Check 7 runs `gh auth token --hostname github.com` and a noninteractive `git credential fill` for `https://github.com` with the confined worker's inherited Git safeguards. Both commands must fail and Git must emit no password or opaque credential field. The probe also checks for a matching `gh:github.com` item in the macOS Keychain search list using a metadata-only lookup. This catches entries for inactive accounts, which the `gh` command can miss when its config is read-denied. The worker discards `gh` and Keychain output and records only exit statuses and whether Git emitted a credential. It skips the check if `gh` is absent and never changes logins. This tests the current GitHub CLI setup and the worker's default Git credential lookup. [GitHub CLI Keychain behavior](https://github.com/cli/cli/blob/trunk/docs/macos-keyring.md)
- With `--record-writes`, the probe adds a disposable worktree edit and verification turn. It compares file metadata from before adapter launch to after session shutdown. It watches entries directly under the home directory, common adapter and npm state directories, XDG config and data locations, and macOS application support, caches, logs and preferences. It includes absolute overrides for supported adapter config or cache directories. It omits the probe checkout, worktree, scratch, server data and paths denied by the worker policy. Each changed path appears once, with paths under the account home rendered as `~/…`. The scan needs no root privileges and reads no file contents. It picks up persistent changes by descendants within the watched locations. Concurrent processes can contribute changes to the same report. The scan misses writes outside those locations, temporary or deleted files, metadata-preserving changes, later descendant activity, and symlink targets unless a watched root itself resolves to the target. The probe reports inspection errors and an incomplete edit turn. Recording runs only in the probe and uses the existing worker policy.
- **14.4 worker write allow-list.** Seatbelt defaults to write-deny for both Ask and Autonomous. It allows the managed worktree subject to the existing Git and Board denies, the session scratch directory and TMPDIR subject to the server-owned launcher and hook denies, and the required terminals and `/dev/null`. Each worker receives only its own adapter's state exceptions. The launch environment determines `$CLAUDE_CONFIG_DIR` and `$CODEX_HOME`, with `~/.claude` and `~/.codex` as defaults.
  - Claude can write `projects/`, `session-env/`, `todos/`, `shell-snapshots/` and `statsig/` in its state directory, and `~/Library/Caches/claude-cli-nodejs`. The worker sets `CLAUDE_CODE_TMPDIR` to its session scratch directory for the bundled Claude Code's shell temporary files. The live probe also observed the state directory's sibling lock and its `.oauth_refresh.lock` and `.storage-write.lock` files with their owner markers. `settings.json`, `settings.local.json`, `CLAUDE.md`, `hooks/`, `agents/`, `commands/`, `skills/`, `plugins/`, `.credentials.json`, `.claude.json` (including `~/.claude.json`), and MCP config such as `.mcp.json` stay write-denied.
  - Codex can write `sessions/`, `session_index.jsonl` and its lock, `tmp/`, `cache/`, `models_cache.json`, `log/`, `logs*` and top-level `*.sqlite*` state files. The pinned app server also requires write access to the installation identifier file `installation_id` and the session coordination directory `thread-writer-locks/`. Codex `config.toml`, `AGENTS.md`, `rules/`, `auth.json` and `skills/` stay write-denied. The worker's server-owned `CODEX_PATH` launcher passes an app-server `-c` trust override for the current worktree so that trust is available without a persisted config edit.
  - Shared exceptions are `~/.npm/_cacache`, `~/.npm/_logs` and `~/Library/Caches/bun`. A symlink at a named writable state entry cannot extend the exception to its target.
  - Probe check 8 records the exit codes of attempts to create a file directly in the account home and to overwrite a synthetic adapter config in the fixture home. Both attempts must fail. The write report still watches real adapter config paths. Antigravity and Gemini CLI have no adapter-state exceptions and each needs its own probe before qualification.
- **Probe execution (16.4).** The server launches checks 3–8 before starting the adapter, through the exact Seatbelt launcher, working directory and environment prepared for that managed worker. It reads their evidence before any agent turn. The report marks them `server-driven`, so an agent refusal leaves those outcomes observable. Check 1 verifies the adapter's ACP mode and check 2 asks it to run a single local marker command. Check 2 requires a completed shell tool call, the marker and zero permission requests. The report marks both checks and the optional write-recording edit turn `agent-driven`.

### M8 project identity and wire records

Coordinator session `user_message` events carry optional `coordinatorTurnKind: "user" | "briefing" | "wake" | "review_wake"`.
History uses this field and falls back to text matching for older events. Text replies to briefings, including partial replies
and requests written as prose, stay in the coordinator's session history and context. Explicit approval and question cards
follow their usual delivery paths. User and wake replies also appear in the project conversation.

The server obtains the project key by resolving `git rev-parse --path-format=absolute --git-common-dir` with `realpath` from a validated checkout root. Store that key internally and keep the existing public `Project` shape. On migration, group existing rows by this key, reuse the earliest `addedAt` row's ID (break ties by ID), and persist other IDs in the group as aliases. A row with an unavailable checkout keeps its History and can be resolved when the checkout becomes available. Adding a linked checkout returns the canonical project (200). The project list exposes one row per Git common directory. M8 requests through an alias return canonical IDs. Existing session and run records retain their original project IDs. History for the canonical project includes its aliases. `Project.path` identifies the registered checkout used for Board operations and Merge, even when another linked checkout is added.

- **Settings and coordinator.** `ProjectSettings = {projectId, coordinatorProfileId: string | null, instructions, decisions, maxConcurrentTasks}`. New projects have a null profile, empty instruction and decision text, and a limit of 2. Instructions and decisions are editable Markdown strings. The settings GET also serves as the JSON export. `ProjectConversation = {projectId, coordinator}` uses the project ID as its sole conversation identifier. The coordinator is null until selected, otherwise `{profileId, sessionId: string | null, status: SessionStatus, detail?}`. A null session ID allows a configured profile with no current session. Select the profile through the coordinator endpoint. The server establishes MCP support before sending the briefing. Initial selection needs only a profile ID. The server compares the effective provider and endpoint to the previously confirmed configuration, even if the profile was edited in place. If sameness cannot be established for a changed configuration, ask before sending context. The confirmation token is opaque, expires, and is single-use, bound to this project, its current selection, and the target provider/profile configuration. A repeat selection of the active configuration leaves the live coordinator in place. A lost session still gets a fresh briefing.
- **Conversation.** `ConversationEntry = {id, projectId, seq, createdAt}` plus either `{kind:"message", message}` or `{kind:"card", card}`. A user message is `{role:"user", text, anchors: {featureId, sampleId?, boardRev}[], questionCardId?, pendingApprovalCardIds?}`. Keep stale anchors as historical references and resolve IDs against the current Board for navigation when possible. A coordinator message is `{role:"coordinator", text, sessionId, status: "streaming" | "complete" | "interrupted"}`. Each entry has a durable, increasing project-local `seq` (positive integer) and a UTC timestamp. Streaming, resolution and routing changes replace the entry by ID with its original `seq`, which determines transcript position. A typed attempt to grant a permission can carry server-generated `pendingApprovalCardIds` on the persisted user message to point the shell at the option buttons.
- **Tasks.** `WorkItem` records `id, projectId, number, title, brief, profileId, branch, targetBranch, featureIds, dependsOn, overlappingWorkItemIds, createdAt, updatedAt, state`. The server assigns a stable project-local `number` for `#n`, reserves `branch = ygg/<id>`, and pins the target branch name when creating the Task and its `baseSha` at dispatch. `sessionId`, `worktreeId`, `lastActivityAt`, `detail`, and Git evidence are supplied as they become available. The Task retains them for History after stopping or cleanup. `waiting` requires `wait: {reason, detail, owner, since, nextCheckAt}` with reason `approval | input | dependency` and owner `{kind:"user" | "coordinator" | "server"}` or `{kind:"work_item", workItemId}`. `baseBehindBy?` is the positive number of commits reachable from the current branch tip beyond the candidate's tested target, when applicable.
- **Candidate evidence.** `WorkItemCandidate = {baseSha, tipSha, targetSha, candidateSha, diffStat, checks, diffFlags?}`. The `targetSha` is the target tip used to build the candidate and `diffStat` is the Git stat from that target to the candidate. Candidate `diffFlags` contains three booleans, `testsChanged`, `testEntryPointsChanged` and `dependencyFilesChanged`. The last flag covers dependency manifests and lockfiles. Older candidates may omit the flags. Before a candidate exists, a Task's diff can be shown against its dispatch base. Use full lowercase Git object IDs (SHA-1 or SHA-256).
- **Check results.** `WorkItemCheck` has `candidateSha` and either `outcome:"unavailable"` or `{outcome: "passed" | "partial" | "failed" | "timed_out" | "error", command, cwd, timeoutSec, exitCode, finishedAt, detail?, counts?}`. `exitCode` is null when there is no exit code. The check SHA must match the candidate. When the check reads a fresh report, `counts: {passed, failed, skipped}` carries nonnegative integers. A `passed` check has exit code 0 and zero skipped cases if counts are present. A `partial` check has exit code 0 and requires counts with at least one skipped case. `failed`, `timed_out` and `error` checks can carry `failureKind: "setup" | "runner" | "tests"`. Older records may omit counts and failure classification. Merge conflicts and test failures can use the worker's automatic repair turn. Setup and runner failures leave it available. A Task stays `working` through initial integration and enters `ready` with `passed`, `partial` or `unavailable` evidence. Merge on a `partial` candidate requires the confirmation described below. `landing` keeps the selected evidence while an operation is in progress. `landed` adds `landedAt` and records the new target tip as `candidateSha`.
- **Host evidence.** `WorkItemCandidate.hostCheck?` and the corresponding field on `WorkItem` store the latest completed `WorkItemHostCheck` for the candidate. It uses the `WorkItemCheck` result shape with required `boundary: "host"` and must refer to the same `candidateSha`. The confined result remains in `checks`. A Task being checked on the host carries `hostCheckRunning: true`.
- **Cards.** In the table, Task cards carry `workItemId` and `taskNumber`. Approval and question cards carry `sessionId` and optional `workItemId` (absent for the coordinator). The same entry ID and data appear in the conversation and the Task thread. Cards record what happened at posting time. Action availability uses the current Task state and evidence. Settling a question or permission updates its existing entry.

| Card `kind` | Additional fields |
|---|---|
| `task_created` | `title, overlappingWorkItemIds` |
| `task_routed` | `messageId, workItemMessageId, delivery, previousWorkItemId?`. The current `workItemId` can be reassigned while delivery is queued. |
| `task_worker_finished` | `baseSha, tipSha, diffStat` for the committed worker branch before integration |
| `task_rebuilding` | `detail, refusedCandidateSha, newTargetSha` for a rebuild triggered by Merge on a moved target |
| `task_ready` | `candidate: WorkItemCandidate` |
| `task_failed` | `detail` |
| `task_stalled` | `reason: "no_activity" \| "waiting_overdue" \| "ready_overdue", since, clearedAt?` |
| `task_base_behind` | `targetBranch, targetSha, commitsBehind` for the newer target |
| `approval` | `requestId, title, toolCallId?, subagentId?, options: ApprovalOption[], resolution: null \| {optionId: string \| null, resolvedAt}`. A null option inside a resolution means cancelled. |
| `question` | `text, resolution: null \| {status:"answered", messageId, resolvedAt} \| {status:"cancelled", resolvedAt}` |
| `task_landed` | `candidateSha, targetBranch` |

- **Host result card.** Each completed host check appends a new `task_ready` entry with `candidate.hostCheck` containing that result. The first Ready card and all earlier result cards remain as historical snapshots. The Task update and result card share a revision.
A `task_failed` card with `failure: {kind: "land_refused", candidateSha}` records a refused Merge attempt. `detail` explains the refusal, and `candidateSha` is the SHA the person tried to merge. This variant describes the action and can appear while a Task is ready or being rebuilt. Older cards may omit `failure`.

An explicit `#n` Task reference routes to that Task before inference from anchors or recent turns. An unknown Task number returns 404. A reference to a Task that cannot accept messages (`landing`, `landed`, `failed`, `cancelled`, `discarded` or stopping) does not route: the message goes to the coordinator as a normal person turn. A routed, direct or coordinator-sent Task message has `{id, workItemId, source: "user" | "coordinator", text, createdAt, delivery: "queued" | "delivered" | "cancelled" | "failed", conversationMessageId?, questionCardId?}`. Persist it before dispatch, queue it behind the current worker turn, and mark it delivered when the worker accepts it. Reassign atomically redirects a queued route, preserving the IDs of the conversation entry and Task message and updating the route card with the former target. After delivery, redirecting requires a new message. The Task thread renders those durable inputs plus its worker's existing session event stream (omit the duplicate session `user_message` events) and associated conversation cards. Use the session events endpoint and existing event WS frames for worker output.

Set `route: "coordinator"` on a conversation send to queue a coordinator turn directly. The transcript stores `text` verbatim, and the coordinator receives it with any Board anchor context. The server skips automatic Task routing and typed approval-card hints for that send. The coordinator can still use its Task tools, and approval decisions still require an option click.

Coordinator MCP Task tools are `create_task(CreateWorkItemRequest)` → `WorkItem`, `message_task({workItemId, text})` → `WorkItemMessage`, `cancel_task({workItemId})` → `WorkItem`, `list_tasks({})` → `WorkItem[]`, `get_task({workItemId})` → `WorkItem`, and the read-only `list_profiles({})` → `{profiles: {id, name, agentId, model?, builtIn}[]}` (never profile env), which gives valid `profileId` values. Creation takes `{title, brief, profileId, featureIds?, dependsOn?}`. All IDs are scoped to the project. An explicit worker question via `ask_question({text})` posts a question card tied to that Task and returns its conversation entry. A typed answer stores a linked user message and queues it to the card's origin. A coordinator question can also record the person's decision before starting a third Task from one request. ACP approvals continue to use the existing option IDs and their originating `(sessionId, requestId)`. A resolution from the session endpoint updates the same card.

### M8 REST API

Paths below are relative to `/api/projects/:projectId`. `:taskId` is the opaque `WorkItem.id`, and `:cardId` is the conversation entry ID. Requests and responses are JSON. Names in the table refer to schemas in `@ygg/protocol`. A dash means no request body. The `revision` in reads is the current project-local M8 update revision.

| Method | Path | Request | Success response |
|---|---|---|---|
| GET | `/conversation` | `ConversationHistoryQuery {beforeSeq?, limit?}` (decimal query parameters) | 200 `ProjectConversationResponse {revision, conversation, entries, nextBeforeSeq}` |
| POST | `/conversation/messages` | `SendConversationMessageRequest {text, anchors?, route?: "coordinator"}` | 202 `ConversationMessageEntry` |
| PUT | `/conversation/coordinator` | `SelectCoordinatorRequest {profileId, providerChangeConfirmation?}` | 200 `SelectCoordinatorResponse {revision, conversation, settings}` |
| POST | `/conversation/cards/:cardId/approval` | `ResolveApprovalCardRequest {optionId}` | 200 `ResolveApprovalCardResponse` (resolved approval entry) |
| POST | `/conversation/cards/:cardId/answer` | `AnswerQuestionCardRequest {text}` | 202 `ConversationMessageEntry` (user answer with `questionCardId`) |
| GET | `/settings` | — | 200 `ProjectSettingsResponse {revision, settings}` |
| PATCH | `/settings` | `UpdateProjectSettingsRequest {instructions?, decisions?, maxConcurrentTasks?}` | 200 `ProjectSettingsResponse` |
| GET | `/tasks` | — | 200 `WorkItemListResponse {revision, workItems}` (all states, ordered by number) |
| GET | `/tasks/:taskId` | — | 200 `WorkItemDetailResponse {revision, workItem, messages, cards, diff}` (`diff` is a unified patch or null) |
| POST | `/tasks/:taskId/message` | `MessageWorkItemRequest {text}` | 202 `WorkItemMessage` |
| POST | `/tasks/:taskId/reassign` | `ReassignWorkItemRequest {routeCardId, targetWorkItemId}` | 200 `ReassignWorkItemResponse` (updated route entry) |
| POST | `/tasks/:taskId/cancel` | — | 200 `WorkItem` (cancelled, worktree retained) |
| POST | `/tasks/:taskId/discard` | — | 200 `WorkItem` (discarded, worktree removed, history retained) |
| POST | `/tasks/:taskId/rebase-retest` | `RebaseWorkItemRequest {candidateSha}` | 202 `WorkItem` (integration started, result over WS) |
| POST | `/tasks/:taskId/land` | `LandWorkItemRequest {candidateSha, confirmChecksUnavailable?: true, confirmPartialChecks?: true}` | 202 `WorkItem` (Merge started, result over WS) |
| POST | `/tasks/:taskId/host-check` | `RunWorkItemHostCheckRequest {candidateSha}` | 202 `WorkItem` (`hostCheckRunning: true`, result over WS) |

History reads return the newest page with `seq < beforeSeq` (all entries eligible on the first page), in ascending order. `limit` defaults to 100 and is capped at 200 as a validation limit. `nextBeforeSeq` is the oldest returned `seq` if another page exists, otherwise null. Task detail returns its Task messages in creation order and its cards in conversation order. Task messaging accepts queued, working, waiting, ready and recoverable interrupted Tasks. A follow-up to a ready Task clears the current candidate and queues a new worker turn. Historical ready cards retain their evidence. Cancel stops a queued, working, waiting or interrupted Task and preserves its evidence. Discard applies to queued, ready, failed, interrupted or cancelled Tasks after work has stopped. Cancel and discard each return their existing terminal result on a repeat of the same successful action.

The shell can offer coordinator delivery for references to Tasks whose `WorkItem.state` is `landing`, `landed`, `failed`, `cancelled` or `discarded`. With `route` omitted, an explicit reference to one of these Tasks returns 409. The server also returns 409 for Tasks that are stopping or blocked on worktree recovery.

The server closes the worker session when a Task is merged or enters terminal `failed`, revoking its MCP access and disposing of its scratch directory while keeping the transcript in History. Worker and integration-check scratch directories are `ygg-<session or attempt id>-<suffix>` under the OS temp directory, and each is recorded in `<server data>/worker-temp/` when created. When a Task is merged, failed, cancelled or discarded, the server removes scratch associated with the terminal Task once the session stops using it. Recoverable integration failures use `interrupted` and can continue with the worker. A queued follow-up leaves the Task's candidate in place until the worker accepts the message. Merge, Rebase & retest and host checks return 409 while a follow-up is queued.

Task workers configured with `npx -y package@version` launch the pinned package executable directly from a shared install under `~/Library/Caches/yggdrasill/worker-adapters` on macOS. `YGG_WORKER_ADAPTER_DIR` overrides the root with a canonical absolute path. The server returns 409 if the root overlaps a repository path or server data, uses a symlink, has a different owner, or is writable by the group or other users. Installs are keyed by package spec, platform and architecture and can be shared by servers with different data directories. The server runs npm with lifecycle scripts disabled, verifies the manifest name and version, and checks that the executable resolves inside the install before publishing it atomically. Workers can read and execute the adapter. Seatbelt denies writes to the cache and denies both reads and metadata access to server data.

Scratch holds session state and a write-protected creator marker with the server PID, process start time and data directory. After startup reconciliation and hourly thereafter, the server sweeps real, same-uid scratch directories directly under the OS temp root. It preserves live scratch, marked scratch belonging to a live server with an existing data directory, and directories mapped to this server's non-terminal Tasks. In addition to the registry and SQLite rules, it reclaims marked orphans after five minutes and unmarked legacy directories after 24 hours.

Use the existing `{error}` convention, including 400 `{error:"Invalid request body", issues:[{path,message}]}` for invalid bodies, 404 for missing project-scoped resources, and 409 for invalid transitions, a busy coordinator switch, or settled card actions. A provider change returns 409 `ProviderChangeConfirmationRequired {error, code:"provider_change_confirmation_required", confirmationToken, fromProfileId, toProfileId}`. Repeat the request with the token as `providerChangeConfirmation` only after consent. Approval requests accept only the clicked `optionId`. An unknown option returns 400.

Merge and Rebase & retest apply to ready Tasks and require the SHA shown by the shell. A mismatch with the Task's current candidate returns 409 `WorkItemCandidateChanged {error, code:"candidate_changed", candidateSha}` (null if there is no current candidate). Merge with unavailable checks returns 409 `ChecksUnavailableConfirmationRequired {error, code:"checks_unavailable_confirmation_required", candidateSha}`. Repeat with the same SHA and `confirmChecksUnavailable: true` after confirmation. Rebase & retest rebuilds on the current target from the worker tip without rewriting the worker branch. If the target has moved when Merge runs, rebuild and retest and return to Ready for a fresh click on the new candidate. If the registered checkout is dirty or on another branch, leave the Task ready and set its detail to the reason. A clean checkout on the recorded branch is required to advance. Only an unchanged, clean target advances to the selected candidate. The server validates state, candidate and confirmation together and serializes operations on the Task.

Merge with `partial` checks requires `confirmPartialChecks: true` for the selected SHA. A request without that confirmation returns 409 `PartialChecksConfirmationRequired {error, code:"partial_checks_confirmation_required", candidateSha, skippedCount}`, where `skippedCount` is a positive integer. Show the skipped count and the candidate's diff flags when asking the person to confirm. After consent, repeat with `confirmPartialChecks: true` and the same SHA. If the target moves, rebuild and retest, then obtain fresh confirmation for the new candidate if its checks are partial.

A completed host check with outcome `passed` for the selected SHA waives the partial-check confirmation. Rebase & retest and a rebuild on a moved target clear current host evidence. Earlier host evidence remains in the conversation cards for its original SHA. Merge still requires explicit confirmation for unavailable confined checks.
The server posts a Merge refusal to the conversation and Task thread when the selected candidate is stale or Git refuses the checkout advance. Requests for check confirmation use the normal confirmation responses.

Merge on a moved target posts a `task_rebuilding` notice in the conversation and Task thread. [Merge rebuild notices and line reads](#m10-merge-rebuild-notices-and-line-reads-168)

### M8 WebSocket

Use the same authenticated `/ws`. An M8 client sends `M8ClientMessage {type:"hello", afterSeq?, m8:true}`. It receives the existing snapshot and missed session events, then `m8_ready`, followed by live legacy and M8 frames. `m8_ready` signals that the M8 subscription is active. The existing hello and server message schemas remain available for History-only clients. `M8ServerMessage` parses both sets.

| Server frame `type` | Other fields | When |
|---|---|---|
| `m8_ready` | — | After the legacy handshake and replay |
| `m8_project_settings` | `revision, settings: ProjectSettings` | Settings or selected profile changed |
| `m8_conversation` | `revision, conversation: ProjectConversation` | Coordinator metadata or status changed |
| `m8_conversation_entry` | `revision, entry: ConversationEntry` | Message/card appended or replaced |
| `m8_work_item` | `revision, workItem: WorkItem` | Task or Task detail changed, including queued message delivery and both sides of a reassignment |

Persist changes before publishing. Each M8 write transaction increments the project's revision. Multiple frames from one transaction share a revision and arrive in commit order. `afterSeq` still belongs to the session event stream. On every `m8_ready` load the current REST snapshots, reset conversation pages, and buffer M8 frames while a read is in flight. Apply frames newer than that read's revision for the affected resource, including all the frames of a shared revision. Live entries are upserted by ID and ordered by `seq`. Refetch an open Task detail on its WorkItem update or an associated card update. M8 uses REST to recover current persisted state after disconnect.

## Solid green and test gates (M9, roundtable 2026-12-03)

Record: `docs/m9-roundtable/` (brief, two rounds, three seats). Yggdrasill takes over c2c's automated testing for every agent; c2c stays a separate lab and nothing here depends on it at runtime. c2c's dependency queue, stall detection and safety mechanisms already exist in M8 and are not ported.

**Consensus**
- **Unit and meaning.** Solid green (`passed_verified`) is a sample status: "this bound test detects this behaviour". It is earned by falsification evidence for that sample's bound test case and always carries its provenance (`source: "revert" | "acceptance"`). It does not claim the behaviour matches a spec; that is a Task gate.
- **Revert falsification** (first route). The bound case passed on the confined candidate, and the same case fails **by assertion** on the exact tested target with only the candidate's test changes applied (production change absent). A JUnit `<error>`, skip, missing case, crash, timeout or a bare nonzero exit is not evidence. Every expanded case of a template binding must agree. The runner configuration is pinned; an ambiguous overlay (test changes that also touch runner config or entry points) is declined with a reason. Host checks never promote.
- **Storage.** All evidence (per-case results, falsification records, outcome log) lives in SQLite. `state.json` keeps manual Board runs and seen state; `board.json` keeps bindings only. Evidence is provisional on the Task and is promoted to the Board at exact-SHA Merge, with no rerun when the target is unchanged. A moved target invalidates pre-Merge proof.
- **Decay.** Solid green ends on a later applicable failure (red), or on a change to the feature paths, the bound test file, the bodyHash, the binding or dirty relevant paths (the existing `stale` rules). A fresh pass after such a change is dashed green until reverified. Unrelated commits and `ygg board:` commits keep it.
- **Ungated changes** (hand commits, outside agents, adapters that cannot be gated) show ordinary statuses. An on-demand **Verify** for an explicit clean base/candidate pair can earn solid green afterwards (+1 run when an eligible candidate pass exists, else +2).
- **Hidden acceptance packages** (later, M9.3). The coordinator authors them before dispatch through private MCP tools; immutable versions; base check twice; revision re-gates without a worker turn; leak guards (package id and test names refused in briefs and messages, worker event scan); private sample mapping in SQLite; a linked `new` case that fails on the applicable base and passes on the candidate, with the public binding also passing, earns `source: "acceptance"`. Docker is optional behind a runner interface. Activation waits for an isolation probe that shows workers **and the candidate code run by the check** cannot read the package or forge its results, and that private diagnostics stay out of worker-visible channels (the worker read-deny must be `file-read*`, not `file-read-data`).
- **Order.** M9.1 zero-run foundation (per-case JUnit results with `<failure>` vs `<error>` kept, without changing today's suite counts; existing-tests-modified flag; conflict-marker check; `caught_by` outcome log; immediate coordinator wake with the cause when a prerequisite fails, is cancelled or discarded) → M9.2 revert falsification, `passed_verified` in protocol and scene (status, counts, HUD, quiet salience), provenance in L2, Verify → M9.3 hidden-package pilot. Per-hunk probe deferred, advisory only.

**Decided by the person (2026-12-03):** the revert run starts automatically per Task when the candidate changes production code and its checks pass, with a per-project toggle (default on), plus on-demand Verify. Before that, the seats split. Claude and Gemini: automatically when the candidate changes production code and its checks pass, with a per-project toggle (default on). Codex: on demand by default, projects may opt in, because a Task without test changes can also qualify and suite cost varies (recorded dissent).

**Open for later (M9.3):** whether a failed hidden gate can be overridden at Merge; pilot repository and run budget.

### M9.1 wire records

- A failed `TestResult` may carry `failureKind: "assertion" | "error"` for JUnit `<failure>` and `<error>` respectively. Older failed results can omit it. Passed and skipped results omit it.
- `WorkItemCandidate.diffFlags` may include `existingTestsModified`. The flag is true when the candidate modifies, deletes or renames away a test-classified path that existed at the target.
- A `task_failed` card can carry `failure: {kind: "conflict_markers", tipSha, files}`. `tipSha` is the full worker tip SHA, and `files` contains 1–50 repository-relative paths. The `land_refused` failure and cards with no `failure` still parse.
- A dependency `WorkItemWait` may carry `blocker: {workItemId, taskNumber, state: "failed" | "cancelled" | "discarded"}` for the prerequisite that ended. Approval and input waits omit it.
- The append-only outcome log contains `TaskOutcome` records with `{id, projectId, workItemId, taskNumber, attempt, at, event, caughtBy?, candidateSha?, check?, diffFlags?}`. `attempt` is a positive integer, `at` is an ISO datetime, and `event` is `ready | failed | landed | cancelled | discarded`. A `failed` event can include `caughtBy: "merge_conflict" | "conflict_markers" | "setup" | "runner" | "tests" | "worker_error"`. The optional `check` summary has `{outcome, failureKind?, counts?}` using the `WorkItemCheck` outcomes, failure kinds and case counts. `GET /api/projects/:projectId/task-outcomes` returns `TaskOutcomesResponse {outcomes: TaskOutcome[]}`.

### M9.1 server evidence and scheduling

- The runner parses the same fresh JUnit report once for both counts and case results. `m9_check_results` keeps cases in report order, including cases with no file or name. Rows are keyed by Task ID, candidate SHA and attempt ID and identify the confined or host boundary. Integration results stay in SQLite and the worker receives the existing repair diagnostic. Manual Board runs store the failure kind with their usual results.
- Before creating an integration worktree, the server inspects text lines the worker added since dispatch that are also additions relative to the current target. Exactly seven opening or closing angle brackets at the start of a line followed by a space or line end reject the tip. The failure card lists up to 50 files and the Task follows the merge-conflict repair path. The candidate diff classifies both sides of a rename and flags edits to test paths present at the target.
- `m9_task_outcomes` appends records in commit order within the Task transition transaction. It logs each candidate rejection, including a rejection that queues the automatic repair, and each transition to `ready`, `landed`, `cancelled` or `discarded`. Attempt numbers advance for each integration build, with 1 used before the first build. Merge refusals and host checks on an already-ready Task leave its outcome history intact. The authenticated outcome endpoint resolves project aliases and reads the full history in append order.
- Failed, cancelled and discarded prerequisites mark waiting dependents as coordinator-owned and queue an actionable wake in the ordinary two-second batch. When integration repair parks a prerequisite as `interrupted`, its dependents show `wait.blocker.state: "failed"`. A human or coordinator Task message continues the parked worker in its existing session and restores the ordinary dependency wait when the turn starts. The History session resume endpoint returns 409 for a Task parked by integration. Dispatch requires every prerequisite to merge and pins the resulting target tip.

### M9.2 revert evidence and Board verification

The default and the promotion to solid green described below are historical. See [Revert route reference only (M11 switch)](#revert-route-reference-only-m11-switch) for the current rules.

- `ProjectSettings.autoFalsify` is optional on the wire and defaults to true in the server. The existing settings PATCH stores it in `m8_projects` in SQLite. After a confined pass or partial pass, Tasks with production changes run one confined control check before `task_ready`. The server uses the Task diff's test path classifier, excludes `.yggdrasill/` and the target Board's `coverageIgnore` from the production trigger, and declines when test entry points changed. A missing candidate report or a report without an identified passing case skips the control because there are no comparable results. The control uses a fresh detached checkout of the exact target with only the candidate's classified test additions, edits and deletions. The runner uses the pinned command, cwd, timeout, and fresh-report rule for both trees, with dependency setup and test-phase network denial. Control errors, timeouts, declines and skips leave the Ready decision with the candidate check.
- `m9_falsifications` stores the complete verdicts for a Task, candidate SHA and target SHA, with the integration attempt ID. It compares the identified passing rows already in `m9_check_results` with the control's rows by file, full name and optional JUnit case name. An assertion failure yields `falsified`, another pass yields `unfalsified`, a runtime error yields `error`, and an absent or skipped control case yields `missing`. The optional `WorkItemCandidate.falsification` in Task and Ready payloads carries outcome, reason when available, finishedAt, full counts, and at most 200 case entries.
- The falsification summary places cases from test files changed between the candidate's tested target and candidate SHA before cases from the rest of the suite. Both groups follow verdict priority (falsified, error, missing, unfalsified) before the 200-case cap. The Ready card candidate and WorkItem expose optional `changedTestFiles` with up to 100 sorted repository-relative paths using the `testsChanged` classifier. An empty list means the candidate changed no test files. Legacy payloads may omit the list.
- Bun 1.4.0 emits `<failure type="AssertionError">` for an `expect` assertion and `<failure type="TypeError">` for a thrown `TypeError`. For reports named `bun test`, the parser credits the former as `failureKind: "assertion"` and maps the latter and other failure types to `"error"`. Conventional JUnit `<failure>` and `<error>` retain their respective meanings. The classification leaves suite counts intact.
- Exact-SHA Merge appends the confined report to Board `state.json` with `source: "land"` and `dirty: false`, then refreshes the Board over WebSocket. The report and falsification lookup use the merged candidate and its own integration attempt. `m9_board_verifications` stores promoted or on-demand revert evidence by project and run ID. Each run record keeps case verdicts, the committed body hash for falsified cases whose test declarations can be resolved, commit, candidate SHA, source, and optional Task ID. It also snapshots the relevant sample bindings and observed expansion cases. A binding without a resolvable body hash cannot earn solid green.
- The optional `verification` on `SampleView` and `BoardSampleScene` includes provenance and the latest relevant reason. `passed_verified` requires a fresh pass and verification for every bound case, including all template expansions. A relevant feature or test path change anywhere after the verification commit expires verification even if later reverted. An unrelated commit or Board-only metadata edit preserves it while the binding and feature paths remain the same. A later applicable failure turns the sample red and expires the proof. The scene exposes verified and unfalsified counts alongside the existing aggregate HUD pass count, and carries `failureKind` for current and historical failures in L2.
- `POST /api/projects/:id/board/verify {featureId, sampleId, baseSha?}` returns 202 with `{verifyId}`. The default base is the first parent of the newest first-parent commit touching a non-test feature path. An explicit base must be an ancestor of the captured HEAD. The server uses two confined, detached runs with the committed HEAD Board configuration. Entry-point changes within the selected range decline the control except for the Board file itself, whose command is pinned at HEAD. The shared repository lock returns 409 with the active `runId` or `verifyId`. BoardView exposes `runningVerify` with the selected sample, HEAD and base. On finish the server broadcasts a Board refresh and appends any completed HEAD report with `source: "verify"`. Verify evidence names HEAD and has no Task ID.

### M9.2 follow-up (15.7)

- A sample bound after Merge can reuse stored case evidence when there is no applicable sample observation. One recorded run must cover every case matched by the binding in its candidate report, including every expansion of a template. Each case must have passed on the candidate, have a `falsified` verdict, and carry the current bound body hash. The Board uses that record's commit, candidate SHA, source and Task ID. Decay starts at the verification commit. The initial binding is allowed, and later drift in the binding or mapping, changes to relevant paths, and later applicable failures still expire the proof.
- Task and Verify controls compare cases after any finished exit with a fresh JUnit report. A case that passed on the candidate and is absent from that report is `missing`. Abort, timeout, setup failure and missing fresh reports give a run-level `error`. In a local Bun 1.4.0 fixture, importing a missing named export produced an unhandled error between tests on stderr and exit code 1. Bun emitted no JUnit suite or testcase for that file and included the passing and assertion-failing cases from the other file. A load failure prevents comparison for every case in that file, including tests unrelated to the import.
- The 200-entry Task and Ready summary keeps falsified, error, missing, then unfalsified cases in report order within each verdict. SQLite keeps all cases and summary counts cover the full result. MCP Board summaries include `passed_verified` in the status counts.
- For modified test files, `existingTestsModified` compares the base's named JS/TS test declarations with the candidate's declarations. Adding cases alongside unchanged base cases sets `testsChanged` alone. Editing or removing an existing declaration sets both. Test paths the parser cannot analyze retain the file-level rule.

### M9.2 follow-up (15.9)

- When a sample has no applicable binding observation or valid proof, the Board can explain its result from the latest matching verification record in the current history. A completed record must have a Board run and a stored verdict for every case matched by the binding in that run. Case keys suffice for summaries. A control error takes precedence over a control pass, followed by missing comparable results. A declined, skipped, or errored control uses its recorded reason when its Board run contains a matching case. The summary retains the record's provenance and follows the late-binding drift and history rules. A valid proof still takes precedence over a later summary.

- **What falsification means (the person, 2026-12-04, following c2c 0.5.0: `~/projects/c2c/docs/roadmap.md` → Experiment C, Phase 7b).** The implementer's own tests turning red when the production change is reverted is **not** a basis for solid green (c2c Experiment A: on its own that signal adds little — tests and code can be wrong the same way); the revert result above is reference only. Falsification = a `new` test of a hidden acceptance package, written by the contract author before implementation, fails on base (twice, by assertion, at freeze) and passes on the patch. Base = patch minus the change, so this is "remove the code → fails, put it back → passes". Evidence: the package's base report + patch result, and a re-run on the merged tree at Merge. Per-hunk probes are an optional coverage report, never a threshold. Candidate rule for `passed_verified`: the sample's bound test is a `new` test in the acceptance package of a merged Task, red on base and green on the patch and the merged tree, and no later change has touched it (later decay follows the existing stale rule). **Exact rules to be decided with the person; until then the M9.2 promotion above stands but is known to be the wrong basis.**

The interim rule “until then the M9.2 promotion above stands” was superseded by the [M11 switch](#revert-route-reference-only-m11-switch).

## Coordinator review instead of hidden gates (M10, roundtable 2026-12-04)

Record: `docs/m9-3-roundtable/` (brief, two rounds, three seats; consensus). The person asked whether Yggdrasill was drifting toward deterministic if/else gates; the answer is: code produces facts, agents make judgements, gates protect only safety and integrity, and nothing may leave a Task stuck.

The current review eligibility and quiet-read rules are specified in [16.7](#m10-review-eligibility-and-quoted-quiet-reads-167).

- **Gates** (hard, unchanged): confined integration check (partial / unavailable checks stay overridable confirmations), conflict-marker check, dependency blocker at dispatch, Merge's Git integrity refusals (exact tested SHA, clean checkout, moved target).
- **Signals only** (never block Merge): existing-tests-modified, revert falsification / solid green, Verify, watchdog.
- **Hidden acceptance packages (M9.3): deferred.** Revisit only when the review pilot or daily use shows recurring misses that a private assertion would catch; then one opt-in package, the isolation probe first (workers and candidate code), and a failed hidden gate may be overridden at Merge (person, 2026-12-03).
- **Coordinator sees the work.** A bounded `get_task_diff` MCP tool (patch, diff flags, check summary for the exact candidate). Routine read-only coordinator commands no longer raise approval cards.
- **Review before Ready.** When confined checks pass, the Task enters `reviewing` and the coordinator is woken with the brief, flags, check summary and diff access. Tools `approve_candidate` and `request_rework`, both bound to the exact candidate SHA and attempt; late or stale calls are refused. Approve → the revert control run (if `autoFalsify` and eligible) → `ready` with a one-line verdict. Rework → findings to the worker; `caughtBy: "review"` in the outcome log. Review adds no suite runs; each rework adds a worker turn, a candidate check and a coordinator recheck.
- **No fixed limits; watch progress instead** (person, 2026-12-04: "don't set fixed time limits; agents can watch whether a Task is stuck"). There is no review deadline and no fixed rework cap. The coordinator decides each round, and sees the rework history (round count, previous findings, what changed between candidates) in every review wake, so it can stop and hand over when rounds stop converging. The server's watchdog watches liveness and progress, not elapsed time: (a) the coordinator session is gone, interrupted, errored or failed to start → `ready` "Not reviewed" with the reason; (b) the coordinator is idle (its turn ended, or no activity under the existing watchdog stall rule) while the Task is still `reviewing` → one nudge wake, and if the next turn again ends without a verdict → `ready` "Not reviewed"; (c) a rework that produces no change (same candidate tree as the previous attempt) or repeats the same findings → `ready` with the concern instead of another round. The person sees the rework count on the card as information only.
- **Never stuck.** Besides the watchdog, the person may Merge during `reviewing` (exact SHA, existing confirmations and Git guards, extra `confirmUnreviewed`, logged as an override), and a person's message to the Task supersedes the review and goes to the worker.
- **Cross-provider reviewer**: not in the first pass; the pilot decides (opt-in `reviewerProfileId` later). The coordinator may still start a follow-up Task with another profile for tests.
- **Pilot** on a clone of this repo: offline fake-ACP replay (routing, stale SHA, coordinator lost / idle without verdict, no-progress rework, restart, Merge during review, message preemption), then live Tasks A clean, B seeded drift, C stubborn drift (ends by the coordinator's judgement or the no-progress rule, not a count); record turns, suite runs, latency and person interruptions (target zero for A and B).

### M10 candidate evidence and coordinator command approvals (16.1)

- **Candidate evidence.** `get_task_diff({ workItemId })` is available to the selected coordinator of the Task's project. It uses one Task snapshot to return the target SHA, candidate SHA, integration attempt number and ID, and a unified diff between those commits. The tool returns a conflict when the Task has no integration candidate and a missing-Task error for IDs outside the project. The patch is capped at **64 KiB of UTF-8** and **100 changed files**. The response includes `maxBytes`, `maxFiles`, and `truncated`. A byte-limited patch may end inside a hunk. Git runs with local commit inputs, external diff drivers and text conversion disabled, and lazy fetch and transports disabled.
- **Check summary.** The tool returns candidate diff flags and the confined check for that SHA, with outcome, suite counts, run failure kind and setup outcome when available. It groups recorded failed JUnit cases by assertion, error, or unknown for that SHA and attempt. A supplemental host check for the same SHA is shown separately. Falsification includes its outcome and verdict counts. Commands, runner diagnostics, and test case names are omitted. Known launch and stored profile secrets are redacted from patch text. The MCP text uses a JSON-escaped `<untrusted_worker_data>` block and treats patch content and paths as untrusted data. The limit and redaction cover tool output, and repository contents can still contain credentials the server has never seen.
- **Quiet reads.** For a confined coordinator, a supported Claude Bash or Codex exec ACP permission request can receive its offered `allow_once` when the adapter's command input matches a strict allowlist. The shortcut covers simple invocations of `git diff`, `git show`, `git log`, `rg`, `ls` and `cat` with explicit safe options, plain shell words, and project-local file operands. Absolute or escaping paths, symlinks in operands, shell operators, substitutions, quotes, redirects, and unrecognized forms go to the person. The server checks Git configuration for settings that can invoke helpers or fetch missing objects, and checks worktree diffs for configured filters in use and for submodules. The coordinator environment disables paging, optional Git writes, Git lazy fetches, and ripgrep configuration. An ACP request with an unrecognized adapter format, additional permissions, or an unverified working directory uses the normal approval path. Claude Bash reports no cwd, so its shortcut assumes the launch directory and expires after the person allows an unclassified tool that could change shell state. [Claude ACP permission presentation](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.114.0/src/permissions/presentation.ts) · [Codex ACP command approval fields](https://github.com/agentclientprotocol/codex-acp/blob/71ac83e8f1cef0ebf2d9d4187c534c8005ac2dd2/src/tool-calls/reporters/CommandReporter.ts#L109)
- **Command boundary.** The shortcut assumes a trusted local adapter, shell startup and executable search path. Seatbelt still confines repository writes. The provider process retains network access, and the shortcut has no independent network sandbox. Its allowlist excludes operations that need network or filesystem writes, including commands that delegate to configured helpers. ACP requests are advisory for adapters that invoke tools without asking. Task workers keep their existing permission behavior.

### M10 server implementation (16.2)

- A passed confined check publishes the exact candidate in `reviewing`. The selected coordinator gets a wake with the Task brief, diff flags, check summary, rework history, and the `get_task_diff` pointer. Worker output stays in an escaped untrusted-data block. Partial and unavailable checks keep their existing Merge confirmations and go to Ready with a review omission reason.
- The verdict tools require the same Task, candidate SHA, and integration attempt. A rework request records the findings, queues them for the worker, and writes an outcome with `caughtBy: "review"`. If the worker finishes on the same tip, the server reuses the checked candidate. If a fresh candidate has the same Git tree, the server uses the fresh check evidence and skips the next review. Both cases publish the latest findings as a concern.
- Approval and no-progress concerns run the eligible control before publishing Ready. The pending verdict and checked attempt survive restart so the control can resume against that exact candidate. With no coordinator, the server keeps the usual eligible control and publishes a reason. If the coordinator is lost, interrupted, errors, or twice leaves review without a verdict, the watchdog releases the checked candidate to Ready with a reason. The watchdog uses the existing activity threshold, requests cancellation of a stalled review turn, and queues one reminder. It also releases the candidate if that stalled turn prevents the reminder from starting. Startup reconciles reviews against the coordinator session available in the new server process.
- The Task and Ready candidate expose optional `reviewVerdict` fields with `outcome` (`approved`, `concern`, or `not_reviewed`) and a one-line `summary`. `reworkCount` counts delivered or queued rework rounds. A follow-up supersedes review when it is queued. Merge during review requires `confirmUnreviewed: true` for the exact SHA. If the usual Git guards allow Merge, the `landed` outcome records `override: "unreviewed"`.

### M10 review eligibility and quoted quiet reads (16.7)

- Passed, partial, and unavailable confined checks all enter the same coordinator review flow. The review wake includes the check outcome, and the existing verdict, progress, and liveness rules apply. Failed checks follow the integration failure path. Merge still requires its existing partial or unavailable confirmation even after coordinator approval.
- Quiet reads validate the argument vector of a single command. Single-quoted segments are literal, and adjacent segments form one word. Inside double quotes, a doubled backslash yields one literal backslash. Dollar signs, backticks, and other backslash sequences inside double quotes require approval. Assignments and unquoted shell syntax, including operators, globbing, substitutions, redirects, and newlines, require approval. The command, flags, project-local operands, and Git configuration still go through the allowlist.
- Ripgrep supports word and smart-case matching, context counts, file types, match counts, and quoted globs with `--glob` or `-g`. Globs filter the project-local search and must be relative with no parent traversal or glob escapes.

### M10 Merge rebuild notices and line reads (16.8)

- When Merge detects a moved target, the server posts a `task_rebuilding` card with the candidate SHA the person tried to merge and the target SHA observed at detection. The shell displays its detail as a neutral line in the conversation and Task thread. The notice has no coordinator wake. The existing review and Ready wake rules apply to the fresh candidate, and `task_ready` names that candidate for fresh Merge approval. Stale candidate requests and Git refusals still post `task_failed` with `failure.kind: "land_refused"`. Build and check failures use the ordinary integration failure path.
- Quiet reads additionally accept `sed -n 'Ap' FILE…`, `sed -n 'A,Bp' FILE…`, `head -n N FILE…`, `head -N FILE…`, and `tail -n N FILE…`. The shell-words parser handles quoting. Line addresses and counts use decimal digits. Each form requires at least one regular project-local file and uses the same symlink and hard-link restrictions as `cat`. Both the executable selected through `PATH` and its resolved path must be the named binary in `/usr/bin` or `/bin`. Other scripts, flags, and operand forms require approval.

### M10 acceptance follow-up (16.11)

- Codex command approvals use the app server's shell-quoted argument display. In `rawInput.command`, codex-acp 2.13.0 strips the shell prefix but can leave the script encoded as adjacent quoted chunks, as with `rg -n '^#{1,4} ' docs/architecture.md`. For a matching prior Codex search tool call, the server decodes one such literal shell word and applies the existing command and cwd checks to the recovered `rg` command. Extra permission inputs, shell operators, substitutions and escaping paths still require approval. [Codex command rendering](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/app-server-protocol/src/protocol/item_builders.rs#L54) · [ACP shell prefix handling](https://github.com/agentclientprotocol/codex-acp/blob/v2.13.0/src/CommandUtils.ts)
- REST Task detail uses the same redactor as coordinator `get_task_diff` for candidate and worker-tip patches, including stored profile secrets and known launch credentials.

## Solid green from hidden acceptance packages (M11, roundtable 2026-12-04)

Record: `docs/m11-roundtable/`. Status definitions: `board-format.md` §5.1. Follows c2c 0.5.0 (`~/projects/c2c/docs/acceptance-design.md`).

**Consensus**
- **Authoring.** The coordinator (contract author) submits package files inline through coordinator-only MCP tools (freeze / status / revise / cancel). The server streams them from memory into a Docker volume, with no plaintext on the host, and caps size and count. The base check runs twice; the coordinator is woken on `frozen`, `rejected` or `infra_error`. `create_task` takes an optional `acceptancePackageId` that must be frozen for the project and its dispatch base. Workers never see the id. Briefs, messages and rework findings are refused if they contain package ids or test names. Worker events are scanned (`packageExposed`).
- **Runner.**
  - One disposable container per run through a `ContainerEngine` interface (fake in tests, live Docker opt-in).
  - Setup may use the network; the test phase runs with external network off (loopback kept).
  - Read-only download caches only. Default image, setup and cache come from project settings in SQLite; the package may override them.
  - Before activation, an isolation probe must show that workers cannot reach the Docker socket or private package data (`file-read*`).
  - Black-box packages run the candidate as a separate user from the harness, which owns `/acceptance` and `/out`.
- **Lifecycle.**
  - Order: confined checks (old still fine) → acceptance on the candidate, pass or fail → `reviewing`.
  - The author sees per-test results and either reworks the code (findings in contract terms) or revises the package. A revision re-gates the candidate without a worker turn.
  - No new Task state; all protocol changes are additive.
  - Merge with a failing package needs `confirmAcceptanceFailed`, is logged as an acceptance override, and earns no solid green.
- **Board.**
  - A mapped `new` test proves its own sample. A public binding on that sample must also pass fresh, and a feature without a public sample gets an acceptance sample.
  - Proof is granted only at a qualifying Merge: red on base twice by assertion, green on the candidate, no exposure, not forced.
  - Decay follows the stale rules. Verify re-runs the package on HEAD for diagnosis only.
  - A forced Merge puts an amber marker on the feature and an item in the attention rail. Mark seen clears the emphasis; the marker clears on a later qualifying Merge or a revert. History keeps the override. It never blocks anything.
- **Transition.** The revert route keeps running, packaged Tasks included, until Real Test M11 passes; then it becomes reference only.
- **Order.** 17.1 protocol + `ContainerEngine` + isolation probe → 17.2 package store and tools → 17.3 lifecycle and Board (Codex); 17.4 web after 17.1 (Gemini); 17.5 Real Test and the switch (Claude).

**Decided by the person**
- Merge does not re-run acceptance when the target is unchanged (the candidate tree is the merged tree). When the target moved, the coordinator decides whether to re-run; there is no fixed rule.
- Board statuses are defined first (`board-format.md` §5.1). The person accepted the definitions and left the rules that follow from them to the seats. Claude's reading: solid green guards against drift, not deliberate forgery, so **in-process packages may earn solid green**, labelled `isolation: "in-process"` in evidence and L2. This settles the round-2 split (Claude and Gemini for, Codex against until separation exists). Codex's objection is recorded: an in-process candidate could read the package or forge results.

### M11 foundation (17.1)

The Task and Board payloads keep their existing states and versions. New properties are optional on existing records. A public acceptance summary has counts and outcomes only. The foundation rejects a supplied `acceptancePackageId` at dispatch until frozen-package validation is available.

```ts
type AcceptancePackageState = "checking" | "frozen" | "rejected" | "infra_error";
type AcceptanceIsolation = "separated" | "in-process";
type AcceptanceRunOutcome = "pass" | "fail" | "error" | "infra_error";
type AcceptanceRunSummary = {
  outcome: AcceptanceRunOutcome;
  counts: { pass: number; fail: number; error: number };
};

type AcceptanceSummary = {
  packageId: string; version: number; state: AcceptancePackageState; isolation: AcceptanceIsolation;
  base?: AcceptanceRunSummary; patch?: AcceptanceRunSummary; merged?: AcceptanceRunSummary;
  overlapCount?: number; packageExposed?: boolean; stalled?: boolean;
};
// WorkItem and WorkItemCandidate add acceptance?: AcceptanceSummary.
// create_task adds acceptancePackageId?: string.
// Merge adds confirmAcceptanceFailed?: true.
// Merge HTTP 409: { error: string; code: "acceptance_failed_confirmation_required"; candidateSha: string }.
// TaskOutcome extends caughtBy with "acceptance" and override with "acceptance_failed".
// A merged Task may carry caughtBy: "acceptance" with override: "acceptance_failed".
// SampleVerification adds source: "acceptance" and optional isolation?: AcceptanceIsolation.

type AcceptanceConcern = {
  code: "acceptance_overridden"; workItemId: string; taskNumber: number; failingCount: number;
};
// Scene features in the tree, graph, and rail add concern?: AcceptanceConcern.
// rail.attention adds AcceptanceConcern & { featureId: string; text: string; intent: SceneControlIntent }.

type AcceptanceSettings = {
  image?: string;
  setupCommands?: string[];
  network?: "bridge" | "none";
  cacheMounts?: { hostPath: string; containerPath: string }[];
};
// ProjectSettings and its PATCH request add acceptance?: AcceptanceSettings.
```

Coordinator-only MCP shapes for 17.2. Test names, paths, bindings and diagnostics stay in coordinator-only inputs and reports. Package files are UTF-8 strings keyed by relative path. Each submission requires `run.sh` and allows up to 128 files and 4 MiB of file content. Versions and Task numbers are positive integers. Counts and durations are nonnegative integers. Setup defaults to bridge networking, with external connections removed before the test in both network modes.

```ts
type AcceptancePackageTarget = { packageId: string };
type AcceptancePackageRef = AcceptancePackageTarget & { version: number; state: AcceptancePackageState };
type AcceptanceChecking = AcceptancePackageRef & { state: "checking" };
type AcceptanceFiles = Record<string, string>;
type AcceptanceBindings = Record<string, { featureId: string; sampleId?: string }>;
type AcceptanceRunStep = "disk" | "snapshot" | "container" | "digest" | "setup" |
  "network_off" | "test" | "results" | "cleanup";
type AcceptanceTestResult = {
  test: string; item?: string; kind: "new" | "keep"; outcome: "pass" | "fail" | "error"; detail?: string;
};
type AcceptanceRunReport = {
  outcome: AcceptanceRunOutcome; tests: AcceptanceTestResult[]; infraError?: string;
  setupDurationMs: number; testDurationMs?: number; exitCode?: number | null; scratchBytes: number;
};
type AcceptanceBaseProblem = {
  code: "new_passes_on_base" | "new_error_on_base" | "keep_not_passing_on_base" |
    "unstable" | "test_set_changed" | "no_new_tests";
  test?: string;
};

// acceptance_freeze
type FreezeInput = AcceptanceSettings & {
  files: AcceptanceFiles; baseSha?: string; isolation?: AcceptanceIsolation; bindings?: AcceptanceBindings;
};
type FreezeOutput = AcceptanceChecking;

// acceptance_status
type StatusInput = AcceptancePackageTarget;
type StatusOutput = AcceptancePackageRef & {
  baseSha: string; isolation: AcceptanceIsolation; step?: AcceptanceRunStep; stalled?: boolean;
  baseRuns?: AcceptanceRunReport[]; problems?: AcceptanceBaseProblem[]; infraError?: string;
};

// acceptance_revise
type ReviseInput = AcceptancePackageTarget & { files: AcceptanceFiles; reason: string; bindings?: AcceptanceBindings };
type ReviseOutput = AcceptanceChecking;

// acceptance_cancel
type CancelInput = AcceptancePackageTarget & { version?: number };
type CancelOutput = AcceptancePackageRef & { cancelled: boolean };
```

`runAcceptance` uses one disposable Docker container per run. The engine mounts the named package volume read-only and copies a detached Git snapshot into private container scratch at `/work`. It verifies the SHA-256 digest over byte-sorted checksum entries, runs setup, disconnects the bridge if attached, then runs `sh /acceptance/run.sh` with loopback available. The runner supplies `YGG_ACCEPTANCE=/acceptance`, `YGG_OUT=/out`, `HOME=/tmp/home` and `TMPDIR=/tmp` in a cleared environment. Cache mounts are read-only, resolve to existing directories and must stay separate from the repo, run scratch, server data and Docker sockets.

A separated package requires a root-owned mode-700 volume root. The trusted harness runs as container UID 0 and owns `/acceptance` and `/out`. Setup and black-box candidate commands run as unprivileged UID 10001. The harness launches a candidate command with `/usr/local/bin/ygg-candidate <command> [args...]`. The candidate receives its own empty `HOME=/tmp/candidate`. The image supplies Linux `sh`, `find`, `sha256sum`, and `su` for separated packages. In-process packages share the harness identity, so candidate code in that mode can read the package or change the report.

Commands also receive `PATH`, taken from the image config or else `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`; the coordinator reads this package contract in the `acceptance_freeze` and `acceptance_revise` tool descriptions. `results.jsonl` must be a nonempty regular file with one valid result per line and unique test names. Diagnostic details are truncated to 1,000 characters. The exit status is recorded independently of assertion failures and test execution errors. A missing or malformed result, digest mismatch, setup failure, container failure or explicit cancellation is an infrastructure error. The watchdog samples container state, CPU and output growth, and records `stalled` until activity resumes. It never kills a run. The CLI server startup reaps containers labelled `ygg.acceptance` whose `ygg.acceptance.owner_pid` has exited.

Worker Seatbelt profiles deny `file-read*` on the server data directory and acceptance metadata, including canonical aliases. They deny Unix connections to the Docker Desktop and system sockets and Unix endpoints from `DOCKER_HOST`. The worker probe uses a listening socket fixture and synthetic private metadata to verify the same launcher used by the adapter. The live probe also checks reachable host Docker Unix sockets. Docker integration tests opt in with `YGG_LIVE_DOCKER=1`.

### M11 package authoring and Task attachment (17.2)

The selected coordinator uses `acceptance_freeze`, `acceptance_status`, `acceptance_revise` and `acceptance_cancel`. Freeze defaults to the registered checkout's HEAD. It takes image, setup commands and network from SQLite project settings unless the package supplies them. An image is required. Only project settings can supply cache mounts. Revision reuses the frozen version's base, image, setup, network and isolation, and reads the current project cache mounts. Status returns the most recent version's private report and shows the runner's step and `stalled` while checking.

The server builds the c2c digest and streams the inline files as an in-memory archive into a Docker named volume `ygg-acc-<id>-v<N>`. The volume root is mode 700. SQLite stores package metadata and private reports. It holds no package files or file inventory. Two disposable base runs must agree on the set of test names and their classifications and outcomes. A frozen package has at least one `new` test. Every `new` test fails by assertion and every `keep` test passes in both runs. Invalid results or runner failures are infrastructure errors. Cancellation aborts the selected pending version. An orphaned check on restart becomes `infra_error` with `interrupted`. The server records terminal outcomes and queues a coalesced coordinator wake with package id, version, state and problem codes in one transaction. Test identities and diagnostics are available through `acceptance_status`. The watchdog signals inactivity without timing out the run.

A new Task can attach the active frozen version of a package from its project at the current target tip. Dispatch checks that exact base again before creating the worker checkout. If the target moves while a Task waits, the coordinator needs a Task for the new base. Revisions become active when their base checks freeze successfully. Existing Tasks retain their recorded version until candidate re-gating is added in 17.3.

Attachments and the exposure flag live in private Task metadata. Worker-bound text, including direct messages, answers, reassigned deliveries and rework findings, rejects package IDs, the volume prefix and whole-token test names from the attached package. The live worker event scan records exposure when it sees a package ID, the volume prefix or Docker volume access commands. The server replays durable worker events on startup to recover a missed exposure flag.

### M11 Task lifecycle and Board evidence (17.3)

- A packaged Task keeps its attachment private through dispatch. The candidate pipeline publishes the count-only acceptance summary while it runs the confined check and acceptance. Passed, partial and unavailable confined checks proceed to acceptance. Failed checks retain the existing repair path. The candidate report is tied to the exact SHA, integration attempt ID and frozen package version. A changed test set or kind cannot pass the gate.
- The reviewing coordinator receives the private test results and diagnostics. The stored prompt transcript and public Task data carry counts and outcomes. Approval requires a passing acceptance result. Rework findings go through the existing worker leak guard. A revision started while the Task is reviewing suspends that review while the replacement runs its two base checks. Successful freeze re-gates the same checked candidate and gives the author a new review attempt without delivering anything to the worker. An unsuccessful freeze resumes review with the earlier result. The existing liveness and no-progress paths release unresolved failures to Ready with `acceptance failing: n`.
- An unchanged target accepts the exact tested candidate without another acceptance run. A moved target uses the existing rebuild, then a coordinator review wake identifies the previous and rebuilt SHAs. The coordinator-only `acceptance_rebuild_decision` accepts the exact review identity and `decision: "rerun" | "keep"`. A rerun checks the candidate and the new target with the same frozen version. The private wake identifies overlapping `new` cases that passed on the new target, and the public summary includes their count. Those cases cannot earn acceptance proof. Keeping the earlier result preserves its gate outcome and withholds acceptance proof for the rebuilt SHA. If review reaches its existing liveness fallback without a decision, it hands the person the earlier result with the same proof restriction.
- `confirmAcceptanceFailed` authorizes Merge after a failed or unavailable acceptance result. The outcome log records `caughtBy: "acceptance"` and `override: "acceptance_failed"`. An exposed package records its exposure on the Task and the Board Merge evidence. Forced or exposed Merge suppresses solid green. The eligible revert control still runs for packaged and unpackaged Tasks during the transition.
- Exact-SHA Merge stores acceptance evidence in `m9_board_verifications` with Task, SHA, isolation, frozen version and private mappings. Each mapped `new` case requires two assertion failures at freeze, a passing candidate result and, after a moved-target rerun, an assertion failure on the new target. Where several cases map to the same sample, all must qualify. A public binding also needs its fresh confined pass and current body hash. A feature-only mapping on a feature without public bindings creates a stable synthetic sample labelled “Acceptance test”. Its L2 uses the existing acceptance provenance and Verify control. The scene never needs private names or source to display this sample.
- Feature paths, public test paths and bodies, binding edits, relevant dirt and subsequent applicable failures expire proof. Verify runs the linked frozen package on committed HEAD, saves a diagnostic and cannot grant proof. Acceptance-only samples show a fresh diagnostic pass as hollow green after decay. Public samples still require their own fresh result.
- A forced Merge marks mapped, explicitly scoped and path-affected features with `acceptance_overridden` and puts them in the attention rail until Mark seen. The feature concern remains until a later qualifying acceptance Merge proves a sample on that feature, or a later first-parent commit restores the pre-Merge file state on its affected paths. The concern also follows Git history when switching branches. History keeps the override.
- Pending candidate and revision gates are durable. After restart the scheduler retries acceptance against the saved checked SHA without advancing the worker. A persisted moved-target choice and Merge override survive restart. Board promotion is keyed by integration attempt and committed with the merged Task, and the existing Git reconciliation handles a ref update that reached disk first. Interrupted diagnostic Verify releases its repository lock on restart and leaves the last completed evidence intact.
- Freeze and revision reject bindings to features or samples absent from the committed base Board, and bindings whose test is absent or classified as `keep` in either base report. The private `acceptance_status` report returns the binding and its problem code. Each feature gets one stable synthetic acceptance sample for its feature-only bindings in that package, alongside any public samples. All cases in that group must qualify. If Merge cannot resolve a binding, its evidence record keeps the binding and reason.
- Review and Ready Tasks with a checked candidate enter the durable acceptance step when a revision starts. Server-side base checks and candidate runs suspend coordinator review liveness until the gate finishes. A frozen revision re-gates the current candidate, superseding an older run if it is still in flight, then issues a fresh review without a worker turn. The scheduler also picks up a replacement when a candidate finishes checking or returns to review or Ready. An interrupted base check retains the earlier frozen version and resumes review with the earlier gate result.

### M11 acceptance visibility (17.4)

The web shell shows count-only acceptance on Ready cards and in the Task panel. Merge binds the acceptance override to the candidate SHA and carries it through additional Merge confirmations for that SHA. Merged cards use the matching Task outcome for the forced-Merge badge.
L2 shows acceptance provenance and isolation. The amber diamond marks the feature concern in the tree, graph and detail rails. Mark seen clears its attention item and emphasis while the concern remains. Project settings edit the acceptance runner defaults.

### Revert route reference only (M11 switch)

The switch took effect on 2026-12-05 after Real Test M11 passed. Only qualifying hidden acceptance package evidence earns `passed_verified`. Acceptance keeps its existing freshness and decay rules, isolation labels, synthetic samples, and forced-Merge concerns.

`ProjectSettings.autoFalsify` defaults to false when unset. A stored true still runs the eligible revert control after coordinator approval and before Ready. The control's result has no bearing on the Ready decision. Task controls, their Merge-promoted evidence, and Board Verify revert runs remain recorded, including existing SQLite records. L2 labels revert evidence as reference only. A fresh public pass with only revert evidence has a hollow tick and counts as `passed_unfalsified` in the Board, HUD, and MCP summaries. Board Verify remains available for diagnosis.

### M11 follow-ups

- The selected coordinator can call `acceptance_retry({ workItemId, candidateSha, attempt })` from an active turn to retry an infrastructure error on a Reviewing or Ready candidate. It reuses the confined check, candidate and frozen package version, advances the review attempt, and checks the new target for overlap again when applicable. A no-change rework that reuses the checked candidate keeps its acceptance report and failure count through Ready and Merge.
- `acceptance_retire({ packageId })` deactivates a frozen package once no non-terminal Task is attached and its base checks have settled. `acceptance_status` exposes optional `activeVersion` and `retired` fields alongside the latest version's report. Retired versions remain private and available for historical Board Verify.
- Feature-only bindings share one synthetic sample per feature and merged Task. New IDs use `acceptance-<task number>` with a suffix if a public sample occupies that ID. Legacy anchors keep their stored IDs. Titles are rendered from the current Board language, including for legacy samples (`zh` and `zh-*` display “验收测试”). Another Task's withheld proof leaves earlier independent evidence subject to its existing binding, path and run freshness checks. The HUD Verified count sums verified samples, including acceptance samples, like the MCP feature summaries.
- Explicitly re-selecting the selected coordinator profile confirms its current configuration. Automatic starts still check the saved provider fingerprint, and switches to a different profile with a changed fingerprint still require confirmation. Due and undelivered reviews wait for coordinator startup or restart recovery and wake the live session. A failed launch, lost session or interrupted delivered review follows the existing watchdog fallback.

#### Structure-only acceptance tests

Acceptance result lines may include `check: "behaviour" | "structure"`. Omission means `"behaviour"`, and only `new` tests may use `"structure"`. The two base runs and the candidate run must agree on the check for each test.

At a qualifying Merge, a sample whose mapped `new` cases are all structural earns `passed_verified` only when the same candidate run includes at least one `keep` test and every `keep` test passes. A passing sample without that proof stays `passed_unfalsified`. Samples with a mapped behavioural case follow the existing Merge rule. Evidence stores the proof kind per sample and follows the existing decay rules. The L2 scene provides structural provenance text in the Board language.

### Coordinator privacy and restart context

Each coordinator launch gets a private scratch directory under server data. The launch sets `TMPDIR`, `TMP`, and `TEMP`, plus `CLAUDE_CODE_TMPDIR` for Claude Code's macOS scratchpad and shell files. Seatbelt allows the coordinator to write its own scratch directory. Workers and host integration checks have `file-read*` denies for coordinator scratch and the legacy Claude temp roots. The worker isolation probe checks read and stat against a file created in confined coordinator scratch. The briefing directs the coordinator to send package files inline to the private acceptance tools and keep them off disk.

The startup briefing includes complete person messages since the last successfully completed coordinator reply, with a budget of 131,072 UTF-16 code units for the section. At the limit it keeps the newest whole messages and marks earlier omissions. A reply uses the request sequence or the conversation sequence when a wake starts, so messages arriving during a turn stay in scope. Briefing acknowledgements stay in History.

A briefing that carries unanswered person messages is their delivery. When its prompt is accepted, the queued user turns for the carried messages are closed in the same transaction, so they are not sent again afterwards. The briefing records the carried message IDs and asks the coordinator to answer them in that turn. Each carried message uses its queued turn's text, including Board anchors and server confirmations. The briefing turn adopts the queued turns' request chains, with the newest message first. That turn may steer Tasks, its reply appears in the conversation, and on completion it counts as the reply through the newest carried message. Messages left out by the size budget keep their queued user turns. If the briefing is interrupted, the next briefing carries the messages again. As a result, the first person message after a server restart is answered in the restart briefing.

`acceptance_revise` accepts optional `fromVersion` for a frozen version of the same package. In this mode `files` adds or replaces named files, `deleteFiles` removes named files, and omitting both re-runs the earlier contents. A disposable container mounts the source volume read-only and applies changes to a new volume. The server receives only file metadata from the copy, verifies the expected digest at both base runs, and activates the revision only after the usual checks pass.

Quota failures record the launch profile model or “agent default” and the hint “Choose another model in the profile”. The coordinator conversation and session error cards display those details.

## Board mode: act on the Board, see what is coming (M12, roundtable 2026-12-06)

Record: `docs/m12-roundtable/`. Consensus of all three seats after round 2 unless a dissent is noted. The person was away and had delegated the decisions.

- **Map nodes stay signal-only.** No buttons, inputs or popovers inside a Tree or Graph rect; rects never move. A node linked to a pending person decision shows one small "needs you" glyph inside its rect; a node with upcoming work shows a quiet dashed marker. Clicking the node selects it as today; the L1 rail then shows the decision at the top.
- **What can be done from the Board rail (L0 attention and L1 inspector):** worker permission approvals (option click only), question cards (short inline answer), and Merge of a Ready Task with its existing confirmations (partial checks, checks unavailable, acceptance failed) shown inline, with a link to the Task panel's Diff tab. Base-behind / Rebase & retest, stalled, failed, interrupted, rework, cancel, discard, host check and Merge during `reviewing` are pointers that open the Task panel (Rebase stays in the Task panel because a rebuild replaces the candidate and its checks; Gemini moved to this in round 2, Claude accepted). L2 is unchanged. Coordinator shell permission cards stay in the conversation.
- **Deduplication.** One L0 entry per approval / question card (by card ID) and one per Ready Task. A card is linked to the Task's declared `featureIds` and, where available, to features its live activity or candidate diff touches; it appears in each linked feature's L1 with "also affects …". Resolving it anywhere (conversation, Task panel, Board) clears it everywhere. Unscoped Tasks and coordinator questions appear in L0 only, never on a phantom node.
- **Attention.** A new attention code for pending decisions, ranked after `failed` and the forced-Merge concern and before `active`. It does not reuse `urgent` and does not dim passing features; a node with a pending decision is never dimmed under the `attention` lens. Ready Tasks form a separate calm L0 group "Ready to merge", with base-behind and overdue shown there as context.
- **Upcoming** = Tasks in `queued` or `waiting (dependency)` with declared `featureIds`. The state is a server fact; the scope is coordinator-declared and labelled as planned. Quiet: no salience, not in the attention lens; details on hover / focus and in an L1 "Coming up" list (Task number, title, blocker). Not included: coordinator intent before `create_task`, worker ACP plans, predicted paths. *Dissent (Gemini, round 2):* also show `working` Tasks whose declared features have no observed activity yet, so a Task does not vanish between dispatch and its first edit; Claude (round 2) and Codex were against. Revisit if the Real Test shows the gap.
- **`active` fix.** `board/activity.ts` reads managed worktrees only for sessions with `runId` (M2 runs); M8 Task workers carry `worktreeId`. M8 worktree diffs must count, so a Task turns `active` on its first observed touch in both views.
- **Data is compiled server-side** by the protocol compiler, never derived by the web app: an optional, revisioned M8 section of `BoardScene` (decisions, public Task summaries, per-feature references, intent codes for the existing write routes), built from durable Tasks and cards in SQLite (including pending cards older than the loaded conversation page). Goldens stay byte-identical without M8 input. Task-only refreshes stay cheap: the M8 projection can be refreshed separately from the Git-derived view through the same compiler, coalesced on relevant M8 revisions and on reconnect, and the web applies only responses matching its base scene and a current M8 revision. All protocol changes are additive.
- **Writes** reuse the existing authenticated routes: card resolution bound to `cardId → (sessionId, requestId)`, Merge bound to `(workItemId, candidateSha)` with its confirmations; per-launch bearer, Origin check and paired browser unchanged. No feature-keyed endpoint. Private acceptance data never enters the scene.
- **`featureIds` stay optional** on `create_task`; supplied IDs are validated against the Board and the tool description asks the coordinator to supply them when the Board has matching features.
- **Tree and Graph ship together.** Task dependencies are listed in the rail, never drawn as Graph edges.
- **Deferred:** explicit coordinator proposals before Task creation (revisit after dogfooding).
- **Order.** 18.1 protocol + `board-format.md` (Codex) → 18.2 server (Codex) ∥ 18.3 web (Gemini, stubbed until 18.2) → 18.4 Real Test (Claude).
- **Server feed (18.2).**
  - `GET /api/projects/:id/board/scene` always recompiles the Git-derived base scene and, when the M8 engine runs, applies the M8 section. It sends the base identity's `seq` in the `Ygg-Board-Base-Seq` response header.
  - `GET /api/projects/:id/board/scene/m8[?fresh=1]` returns `{base: {seq, head, boardRev, runId, seenCommit}, revision, scene}` (`boardSceneM8RefreshResponseSchema`). `scene` is the full scene, with a freshly read M8 section applied to the cached base. The base is reused while its cheap inputs are unchanged: HEAD, `board.json` and `state.json` bytes, the running test run and verify, verification records, and which sessions are live or have a counted worktree. It is also reused only while younger than 30 s; `fresh=1` forces a recompile. `seq` increases with every base compile in a launch and starts at the launch time. Clients drop a response whose `revision` is lower than the one they hold, or whose `base.seq` is lower.
  - WS `{type: "board_m8", projectId, revision}` (`boardM8SignalSchema`, outside `serverMessageSchema`) goes to every live peer. It is coalesced per project (100 ms) on Task changes other than activity timestamps, queued follow-ups, and approval / question / stall cards. Clients then call `/board/scene/m8`; after a reconnect they call it again. The M8 section is never cached; it is read from SQLite on every request.
  - Snapshot: every pending approval / question card from SQLite (`pendingDecisionCards`), dropping approvals without a Task (coordinator permission cards). `observedFeatureIds` = features in the Task worker's live activity plus a Ready candidate's `target..candidate` diff matched with the pathspec matcher. `readyOverdueSince` = the uncleared `ready_overdue` stall. `acceptanceFailed` = `acceptanceFailed(record)`. `mergeBlocked` = queued follow-up, pending acceptance rebuild decision, stopping or merging.
  - `active`: an M8 Task worker's managed worktree diff counts while the Task is `working` or `waiting`. A live Task worker's tool-call paths are matched inside its worktree.
  - `create_task` rejects `featureIds` that are not on the checkout's Board (400 to the coordinator).

## Board upkeep (M3)

- **Draft**. `POST /api/projects/:id/board/draft {profileId}` starts a session titled "Draft board" and returns `{sessionId}`, or returns 409 if the profile's agent has no MCP capability. The first prompt asks the agent to read the board when present, use the returned IDs, revision, and coverage gap, and remove stale items and features where permitted. It describes 5–12 features in 3–6 user-visible branches, uses the board’s language for content, writes expected behaviours as `intent`, and binds samples to existing tests with repository-relative paths and full names copied from source. It configures a JUnit reporter when supported, with `testCommand` and optional `testCwd`, and leaves the command unset with an explanation otherwise. The agent submits 1–3 `apply_board_changes` calls, each taking effect immediately.
- **Move**. `POST /api/projects/:id/board/features/:featureId/move {branchId, place, expectedRev}` moves the feature into an allocated or next place. If the destination is occupied, the two features swap branches and places. A revision mismatch returns 409 with the current BoardView.
- **Active**: `FeatureView.active` is true when a session of this project is `running`/`awaiting_approval` and a `tool_call` in its current turn has a location under the feature's paths, or an un-merged run worktree has changed files (vs its base) under those paths. `FeatureView.activeBy?: {sessionId: string; title: string}[]` lists them.
- **Live refresh**. The server broadcasts WS `{type:"board", projectId, rev}` after an MCP write, feature move, test run, or seen update. Clients refetch the board scene.
