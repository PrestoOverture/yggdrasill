# Foundation and agents

## Sections

| Architecture lines | Disposition |
|---|---|
| 1–6 · Architecture | Drop the migration and worker instructions from product behaviour. |
| 7–32 · Repository layout | Drop directory tree, packages and historical view names. |
| 33–41 · Process model and security | `browser-access` for loopback and authentication, `projects` and `sessions` for paths, `agents/settings` for secrets, `agents/connections` for overrides. Board file safety belongs to group 4. Drop CLI syntax and storage layout. |
| 42–49 · Browser pairing and sessions | `browser-access`. Drop generation algorithms, database operations and reference links. See qualifications below. |
| 50–75 · Normalized event model | `agents/connections` for text, tools, children and permissions. `sessions` for event order, turns and status. Drop schemas. |
| 76–105 · Agents and registry | `agents/connections` for registry and discovery. Package versions, launch commands and vendor links stay with the registry. |
| 106–130 · Agent adapter | `agents/connections` for ACP, cleanup, launch and permissions. Drop interface listings. |
| 131–141 · Profiles | `agents/settings` for editing, secrets and default modes. Drop example payload. |
| 142–162 · Sessions | `sessions` for controls, recovery and background turns. `agents/connections` for liveness. Managed mode policy belongs to group 3. |
| 163–166 · Projects | `projects` for Git roots and registration. |
| 167–181 · API and browser routes | `browser-access` for sign-in, pairing failures, renewal and revocation. Drop route and response tables. |
| 182–185 · Validation and limits | `projects` for shared request, message and validation limits. |
| 186–187 · Directory picker | `projects` for platform, concurrency, outcomes and validation. Drop helper details. The fallback dialog belongs to group 5. |
| 188–201 · Agent, profile, project and session API | `agents/connections`, `agents/settings`, `projects` and `sessions`. Drop route catalogue. |
| 202–212 · Board API | Board editing, evidence, scene and relations belong to group 4. |
| 213–214 · WebSocket | `sessions` for replay and subscription, `browser-access` for authentication. Client reconnect belongs to `web/shell`. |
| 305–319 · Orchestration | `orchestration-presets` per task 2.1. Drop preset types and Git storage details. |
| 320–332 · Built-in MCP | `agents/connections` for transports and access. Board tools belong to group 4. |
| 345–350 · Project conversation and Tasks | `projects` for identity and settings, `agents/settings` for selection, `sessions` for interruption. Conversation and briefing belong to `coordinator`. |
| 351–360 · Project roles and shell | Coordinator, Tasks and Merge belong to group 3, Board publishing to group 4 and shell behaviour to group 5. |
| 476–482 · Project identity and wire records | Turn classification and delivery belong to `coordinator`. Drop wire fields. |
| 483–485 · Identity, settings and coordinator | `projects` for checkout, aliases, History and settings. `agents/settings` for agent choices. Provider consent and turn controls belong to `coordinator`. |
| 486–491 · Conversation and Task records | Group 3 owns ordering, lifecycle, candidate evidence and checks. Drop record definitions. |
| 492–527 · Cards and Merge refusals | `sessions` for permission settlement. Cards, checks and Merge refusals belong to group 3. Drop type listings. |
| 528–537 · Composer routing and tools | `agents/settings` for worker choices. Routing, reassignment, questions and Task tools belong to group 3. |
| 538–561 · Project REST API | `projects` for settings and validation, `agents/settings` for selection. Drop route names and payloads. Conversation and Task actions belong to group 3. |
| 562–575 · History, Stop and workers | Paging and Stop belong to `coordinator`. Task messaging, worker confinement, installation and recovery belong to group 3. |
| 576–586 · Errors, confirmations and Merge | `projects` for invalid input, `sessions` for approval options. Provider confirmations, stale actions and Merge outcomes belong to group 3. |
| 587–600 · Project WebSocket | `projects` for readiness and revisions, `sessions` for shared replay. Client buffering and refresh belong to group 5. Drop frame table. |
| 935–941 · Agents and models in Settings | `agents/settings` for passive configuration and defaults. Controls belong to `web/settings`. Drop the future mode and archive the decision record. |
| 942–945 · Worker pool, models and login | `agents/settings` for choices, discovery and checks. Scheduling checks from the panel belongs to group 5. Archive the dissent. |
| 946–950 · Wire shapes and server behaviour | `agents/settings` for saving choices and copying defaults. `coordinator` owns provider confirmation and briefing. Drop schema catalogue. |
| 951–954 · Checks and Gemini | `agents/settings` for limits, login, capabilities, model syntax, dispatch eligibility and Gemini isolation. Drop external CLI history. |

## Evidence

Paths starting with `src/` or `test/` are relative to `apps/server/`. Parentheses identify a test by subject or a source location by name.

### projects

| Requirement | Test or source |
|---|---|
| Choosing a folder | `src/http/pick-directory.ts`, `test/pick-directory.test.ts` |
| Registering a Git root | `test/http.test.ts`, `src/http/projects.ts`, `src/board/git.ts` (openRepository) |
| Linked checkouts | `test/m8.test.ts` (canonicalizes linked checkouts), `src/store/index.ts` (addProject), `src/store/project-identity.ts` |
| Earlier registrations | `src/store/project-identity.ts` (remember, resolve), `src/store/m8.ts` (moveAlias, hasActivity), `test/m8.test.ts` (preserves a conversation) |
| History across aliases | `src/store/index.ts` (projectIds, listSessions), `src/http/orchestration-routes.ts` (run listing), `test/m8.test.ts` (canonicalizes linked checkouts) |
| Local project settings | `src/store/m8.ts` (project), `src/m8/coordinator.ts` (save), `src/http/m8-routes.ts`, `test/m8.test.ts` (worker autonomy is local) |
| Concurrent Task limit | `packages/protocol/src/project-conversation.ts`, `src/store/m8.ts`, `src/m8/index.ts` (settings) |
| Request size | `src/http/handler.ts`, `src/http/browser-auth.ts`, `src/http/errors.ts` (limitRequestBody), `src/mcp/server.ts`, `test/http.test.ts` |
| Message validation | `packages/protocol/src/m8-api.ts`, `src/http/m8-routes.ts`, `src/http/errors.ts` (readRequestBody), `test/m8.test.ts` (oversized messages) |
| Project subscription | `src/ws/hub.ts` (message, publishM8), `src/m8/index.ts` (status, history, list) |
| Project revisions | `src/m8/project-state.ts` (stage, write), `src/m8/index.ts`, `src/ws/hub.ts` |

### sessions

| Requirement | Test or source |
|---|---|
| Starting a session | `src/sessions/manager.ts` (create, checkedCwd, launch), `src/http/agent-routes.ts` |
| One prompt at a time | `src/sessions/manager.ts` (beginPrompt), `src/http/agent-routes.ts`, `test/agents.test.ts` (prompt auto-resume) |
| Turn completion | `src/sessions/manager.ts` (runTurn, finishTurn), `test/agents.test.ts` (fake ACP prompt) |
| Empty reply | `test/agents.test.ts` (end_turn without a message), `src/sessions/manager.ts` (transition, runTurn) |
| Pending permissions | `src/sessions/manager.ts` (listPendingApprovals, resolveApproval), `test/agents.test.ts` (POST approval) |
| Child permissions | `test/agents.test.ts` (a background child permission), `src/sessions/manager.ts` (finishTurn, afterApproval) |
| Background activity | `test/agents.test.ts` (a post-turn message), `src/sessions/manager.ts` (noteBackgroundActivity) |
| Cancelling a prompt | `test/agents.test.ts` (cancel sends an ACP notification), `src/sessions/manager.ts` (cancel, runTurn) |
| Closing a session | `src/sessions/manager.ts` (close, resume), `src/http/agent-routes.ts` |
| Interruption at restart | `test/agents.test.ts` (recovers active statuses and stale approvals), `src/sessions/manager.ts` (interrupted) |
| Restoring context | `test/agents.test.ts` (resume loads ACP history), `src/sessions/manager.ts` (resume, start) |
| Permission mode | `src/agents/acp/adapter.ts` (configSelect, updateConfigMode, setMode), `test/agents.test.ts` (session modes advertised) |
| Changing mode | `src/sessions/manager.ts` (setMode), `test/agents.test.ts` (session modes advertised, a profile's mode) |
| Managed session controls | `src/http/agent-routes.ts` (legacyOnly, approval, resume), `src/m8/index.ts` (managedSession) |
| Durable event order | `test/store.test.ts`, `test/agents.test.ts` (fake ACP prompt), `src/store/index.ts` (appendEvent), `src/ws/hub.ts` |
| Session replay | `src/http/agent-routes.ts` (events), `src/store/index.ts` (replayEvents) |
| Reconnecting to the live stream | `test/ws.test.ts`, `src/ws/hub.ts` (message) |

### orchestration-presets

| Requirement | Test or source |
|---|---|
| Saved presets | `test/orchestration.test.ts` (preset CRUD), `src/orchestration/presets.ts`, `src/store/index.ts` |
| Preset roles | `packages/protocol/src/orchestration.ts` (validatedPresetSchema), `src/http/orchestration-routes.ts` |
| Run overrides | `src/orchestration/runs.ts` (create, overridePreset), `test/runs.test.ts` (solo prompts) |
| Run history | `test/orchestration.test.ts` (run listing), `src/orchestration/runs.ts` (save), `src/http/orchestration-routes.ts` |
| Solo prompts | `test/runs.test.ts` (solo prompts), `src/orchestration/runs.ts` (execute) |
| Lead capability | `src/sessions/manager.ts` (start), `test/runs.test.ts` (a lead without HTTP or stdio MCP) |
| Delegation queue | `src/mcp/run-tools.ts`, `src/orchestration/runs.ts` (toolsFor, startQueuedWorkers), `test/runs.test.ts` (lead delegates) |
| Worker checkout | `src/orchestration/runs.ts` (startSession, workerTurn), `src/orchestration/worktrees.ts` (addWorktree), `test/runs.test.ts` (lead delegates) |
| Worker results | `src/orchestration/runs.ts` (workerTurn, execute), `src/orchestration/worktrees.ts` (finishWorkerWorktree), `test/runs.test.ts` (lead completion, failed worker reason) |
| Saving uncommitted work | `src/orchestration/worktrees.ts` (commitPendingChanges, mergeWorktree), `test/orchestration.test.ts` (fallback identity) |
| Manual merge | `src/orchestration/worktrees.ts` (mergeWorktree), `test/orchestration.test.ts` (two parents, nothing_to_merge), `src/http/orchestration-routes.ts` |
| Merge conflicts | `test/orchestration.test.ts` (merge reports conflicting paths), `src/orchestration/worktrees.ts` (mergeWorktree) |
| Discarding a worktree | `src/orchestration/worktrees.ts` (discardWorktree), `src/http/orchestration-routes.ts` (projectFor), `test/orchestration.test.ts` |
| Roundtable discussion | `src/orchestration/runs.ts` (roundtable, discussionPrompt), `test/runs.test.ts` (roundtable passes the other answer) |
| Roundtable snapshots | `src/orchestration/runs.ts` (roundtable, cleanupSnapshots, execute), `test/runs.test.ts` (roundtable passes the other answer) |
| Read-only permissions | `src/sessions/manager.ts` (onPermission), `src/mcp/server.ts` (registerSessionTools), `test/runs.test.ts` (roundtable passes the other answer) |
| Run cancellation | `src/orchestration/runs.ts` (cancel, cancelStoredRun), `test/runs.test.ts` (cancelling a run, cancelling a stored roundtable) |

### agents/connections

| Requirement | Test or source |
|---|---|
| Agent registry | `src/agents/registry.ts` (builtIns, readOverrides), `test/agents.test.ts` (agents.json replaces) |
| Availability | `src/agents/registry.ts` (loadAgentRegistry), `src/http/agent-routes.ts`, `test/agents.test.ts` (registry launch arguments, missing executable) |
| Launch environment | `src/sessions/manager.ts` (launch, start), `src/agents/registry.ts`, `src/agents/acp/adapter.ts` (spawnAcp), `src/no-browser.ts` |
| ACP negotiation | `src/agents/acp/adapter.ts` (initialize, newSession), `test/agents.test.ts` (announced ACP subagents) |
| MCP transport | `src/agents/acp/adapter.ts` (initialize), `src/mcp/server.ts` (serversFor), `test/runs.test.ts` (lead delegates) |
| MCP access | `src/http/handler.ts`, `src/mcp/server.ts` (issue, handle), `src/sessions/manager.ts` (start, close) |
| Streamed text | `src/agents/acp/updates.ts` (update, flush), `test/agents.test.ts` (fake ACP prompt, announced ACP subagents) |
| Plan updates | `src/agents/acp/updates.ts` (update), `test/agents.test.ts` (fake ACP prompt) |
| Tool updates | `src/agents/acp/updates.ts` (updateTool, update), `test/agents.test.ts` (announced ACP subagents) |
| Permission context | `src/agents/acp/updates.ts` (permissionText), `src/agents/acp/adapter.ts` (request_permission), `test/approval-context.test.ts`, `test/agents.test.ts` (missing ACP description) |
| Child activity | `src/agents/acp/adapter.ts` (updatesFor, subagent_update), `test/agents.test.ts` (announced ACP subagents, background child permission) |
| Child metadata | `src/agents/acp/updates.ts` (mapSubagentUpdate), `apps/web/src/state/viewModels.ts`, `packages/protocol/src/events.ts` |
| Reloaded transcript | `src/agents/acp/adapter.ts` (loadSession, session/update), `test/agents.test.ts` (resume loads ACP history) |
| Startup progress | `src/agents/acp/adapter.ts` (startupRequest), `src/agents/acp/startup-liveness.ts`, `test/agents.test.ts` (ACP startup), `src/index.ts` |
| Unexpected exit | `test/agents.test.ts` (profile secrets are write-only), `src/agents/acp/adapter.ts` (disconnected, exitDetail), `src/sessions/manager.ts` (onEvent) |
| Process cleanup | `src/agents/acp/adapter.ts` (terminate, stopProcess), `src/agents/acp/startup-liveness.ts`, `test/agents.test.ts` (reaps a descendant) |
| Server shutdown | `src/index.ts`, `src/m8/index.ts` (shutdown), `src/sessions/manager.ts` (shutdown), `test/m8.test.ts` (a hanging profile check) |

### agents/settings

| Requirement | Test or source |
|---|---|
| Default profiles | `src/profiles/store.ts` (defaults, editable), `src/http/agent-routes.ts` |
| Custom profiles | `src/profiles/store.ts` (save, update, delete), `src/http/agent-routes.ts`, `test/agents.test.ts` (POST profiles) |
| Secret values | `src/profiles/store.ts` (publicProfile, updateSecrets, launch), `test/agents.test.ts` (profile secrets are write-only) |
| Private secret storage | `src/profiles/store.ts` (readSecrets, writeSecrets), `test/agents.test.ts` (profile secrets are write-only) |
| Redacted agent output | `src/agents/acp/updates.ts` (createRedactor, createUpdateMapper), `src/sessions/manager.ts` (launch, beginPrompt), `test/agents.test.ts` (profile secrets are write-only) |
| Default permission mode | `src/profiles/store.ts` (save), `src/sessions/manager.ts` (start), `test/agents.test.ts` (a profile's mode) |
| App defaults | `src/store/m8.ts` (effectiveSettings), `src/m8/coordinator.ts` (snapshot, activate, save), `src/m8/index.ts` (send), `test/m8.test.ts` (agent settings are passive) |
| Passive selection | `src/http/projects.ts`, `src/m8/coordinator.ts` (save, activate), `test/m8.test.ts` (agent settings are passive, project PATCH confirms provider changes) |
| Coordinator capability | `src/profiles/settings.ts` (validate), `src/sessions/manager.ts` (start), `test/m8.test.ts` (selects an MCP coordinator) |
| Worker choices | `src/profiles/settings.ts` (worker), `src/mcp/task-tools.ts` (coordinatorProfiles), `test/m8.test.ts` (MCP exposes only allowed pairs) |
| Worker selection | `src/profiles/settings.ts` (worker), `src/m8/index.ts` (createTask), `src/m8/tasks.ts`, `test/m8.test.ts` (changing the pool blocks stale third-Task confirmations) |
| Autonomous eligibility | `src/agents/registry.ts` (autonomousWorkerEligible), `src/profiles/settings.ts` (worker), `src/mcp/task-tools.ts` |
| Model precedence | `src/profiles/settings.ts` (validate, worker), `src/sessions/manager.ts` (launch, create), `test/m8.test.ts` (MCP exposes only allowed pairs) |
| Model identifiers | `src/agents/registry.ts` (validModel), `src/profiles/settings.ts` (validateModel), `test/m8.test.ts` (project PATCH confirms provider changes) |
| Model verification | `src/agents/acp/adapter.ts` (applyModel), `src/sessions/manager.ts` (start), `test/m8.test.ts` (a mismatched model, an unverified worker model, MCP exposes only allowed pairs) |
| Isolated profile check | `src/profiles/checks.ts` (probe), `src/m8/confinement.ts` (confineProfileCheck), `src/agents/acp/adapter.ts`, `test/m8.test.ts` (isolated profile checks, Codex workers and profile checks) |
| Check scheduling | `src/profiles/checks.ts` (run, check), `test/m8.test.ts` (only four checks, a hanging profile check) |
| Login state | `src/agents/acp/adapter.ts` (authStatus), `src/profiles/checks.ts` (probe), `test/m8.test.ts` (isolated profile checks) |
| Login and selection | `src/profiles/settings.ts` (validate), `src/profiles/checks.ts` (probe), `test/m8.test.ts` (isolated profile checks) |
| Model discovery | `src/agents/acp/adapter.ts` (discoverModels), `src/profiles/checks.ts` (probe), `test/m8.test.ts` (isolated profile checks) |
| Gemini login isolation | `src/m8/confinement.ts` (confineProfileCheck), `src/agents/acp/adapter.ts` (discoverModels), `test/agents.test.ts` (Gemini without auth/status) |
| Check invalidation | `src/profiles/checks.ts` (invalidate, cached, list), `src/sessions/manager.ts` (transition), `test/agents.test.ts` (a no_output turn), `test/m8.test.ts` (only four checks) |
| Prompt diagnostics | `src/agents/acp/adapter.ts` (promptFailure), `test/agents.test.ts` (prompt failure redacts secrets) |
| Quota failures | `src/agents/acp/adapter.ts` (isQuotaFailure), `src/sessions/manager.ts` (runTurn), `test/agents.test.ts` (model guidance only for quota errors), `test/m8.test.ts` (coordinator credits error) |

### browser-access

| Requirement | Test or source |
|---|---|
| Loopback only | `src/index.ts` (startServer) |
| Origin check | `src/http/auth.ts` (allowsOrigin), `src/http/handler.ts`, `test/http.test.ts` (localhost), `test/browser-auth.test.ts` (Origin policy) |
| Sign-in required | `src/index.ts` (startServer), `src/http/handler.ts`, `src/http/browser-auth.ts` (route), `test/http.test.ts` (REST and WebSocket authentication) |
| Pairing link at startup | `src/index.ts` (CLI startup), `test/browser-auth.test.ts` (one-time hash, abrupt exit), `apps/web/src/App.tsx`, `apps/web/src/i18n/strings.ts` |
| Pairing another browser | `src/http/browser-auth.ts` (issuePairingLink), `src/store/browser-auth.ts` (exchange), `test/browser-auth.test.ts` (minted pairing links expire), `apps/web/src/i18n/strings.ts` |
| Pairing secret leaves the address bar | `apps/web/src/main.tsx`, `apps/web/src/state/browser-auth.ts` (consumePairingHash), `apps/web/src/App.tsx` (executePairingExchange) |
| Failed pairing slows down | `src/http/browser-auth.ts` (recordFailure, rateLimited), `test/browser-auth.test.ts` (pairing attempts back off) |
| Browser sessions last while used | `src/http/handler.ts`, `src/store/browser-auth.ts` (renewSession), `test/browser-auth.test.ts` (session expiry slides, persisted cookie) |
| Ending a session | `src/http/browser-auth.ts` (revoke), `src/ws/hub.ts` (closeBrowserSession), `test/browser-auth.test.ts` (mint, list, revoke, and logout) |
| Secrets are stored as hashes | `src/http/browser-auth.ts` (digest, cookie), `test/browser-auth.test.ts` (only hashes, HttpOnly session cookie) |
| Separate data folders keep separate sessions | `src/store/index.ts` (openStore), `test/browser-auth.test.ts` (each database gets its own cookie name) |

## Findings

### Browser access

- **Cookie-only operations (169–178, Sign-in required).** `src/http/browser-auth.ts` requires a valid browser cookie to read the current session or log out. A launch bearer alone returns 401 there. The old route table shows this exception. The pattern's general sign-in rule could suggest either credential suffices everywhere. Agent MCP uses a separate credential.
- **Sliding expiry (45, Browser sessions last while used).** In `src/http/handler.ts` a WebSocket upgrade renews a cookie session. Messages on an open socket do not. `src/ws/hub.ts` checks expiry on open but has no expiry timer or subsequent expiry check. An expired connection may continue receiving updates until disconnected. Explicit logout and revocation do close sockets. Requests authenticated by bearer alone do not renew cookies.
- **Origin alias (37, Origin check).** `src/http/auth.ts` constructs the localhost alias with an unconditional port separator. On the default HTTP port, the URL exposes an empty port and the alias ends in a colon. A browser's `http://localhost` origin would fail this check.
- **Pairing failures and body limits (180–184).** In `src/http/browser-auth.ts`, malformed exchanges get 400 and count toward backoff. The documented 401 is for rejected credentials that pass body validation. Auth operations such as mint, revoke and logout bypass the normal 8 MiB limit for ignored bodies. The exchange itself uses the limit.
- **Server count (35).** `src/index.ts` supports different ports and data folders. It does not enforce one process per user. The pairing tests exercise separate instances.

### Projects and runs

- **Project consolidation (483).** A previously missing earlier checkout can remain separate until restart if the current project has activity. `src/store/project-identity.ts` defers switching the active project ID. A known common directory is also reused without rechecking it if the repository at the same path is replaced. The latter could associate old History with a different repository.
- **Preset worktrees (316).** `src/orchestration/worktrees.ts` merges into Git's main worktree even when a linked checkout was registered. It uses the first nonblank task line for the automatic commit. The commit at turn end is specific to the delegated turn in `src/orchestration/runs.ts`. Later direct prompts on that worker session do not invoke it.
- **Shared stream (589–599).** `src/ws/hub.ts` sends Board work-status signals to all live peers, including History-only clients. Neither general server message schema covers that signal. `apps/web/src/api/socket.ts` handles it separately. Changing app defaults also changes effective reads for unconfigured projects without increasing individual project revisions or broadcasting project frames (`src/store/m8.ts`).
- **Worker failure (318).** In `src/orchestration/runs.ts` the lead can observe worker failure, but a successful lead turn can still yield a completed run after failed workers settle. Worker errors do not automatically fail the whole run.
- **Preset scope (318–319).** An explicit delegated profile can fall outside the preset's worker roles. `src/orchestration/runs.ts` falls back to the first role's settings while retaining the requested profile. The read-only rule in `src/sessions/manager.ts` filters approvals and MCP tools for snapshots but provides no filesystem confinement for preset agents.
- **Prompt visibility (39, 311–313).** `src/orchestration/runs.ts` saves and publishes the original prompt before a session redacts it. A profile secret pasted into a run prompt could appear in run history even when masked in the session transcript. Project conversation text is also stored verbatim in `src/m8/index.ts`. Profile masking does not cover arbitrary user input.

### Sessions and connections

- **Registry (89–90, 104).** The launch table leaves out the Claude and Codex version pins. The later paragraph and `src/agents/registry.ts` agree on pinned versions.
- **Event model (50–74, 127).** The old type sketch omits quota guidance, coordinator prompt classification and automatic approval details. Token usage is optional in the protocol but `src/agents/acp/adapter.ts` only returns the stop reason. `src/sessions/manager.ts` records no token counts.
- **Background state (155).** In `src/sessions/manager.ts`, pending approvals take precedence over running, and updates while starting do not start the quiet timer. An empty normal turn can still be waiting for a child approval. A late update after a failed prompt can also move the still-connected session out of error.
- **Modes (140, 157–159).** `src/agents/acp/adapter.ts` also recognizes mode selectors by category. For free sessions a successful legacy switch can assume the requested mode without an agent report. A selector response with a different current mode can still succeed. Managed startup separately verifies its required mode in `src/sessions/manager.ts`.
- **Approval cancellation (576).** Direct free-session approval replies allow cancellation. Managed sessions require an option. Unknown options return 400, but `src/sessions/manager.ts` returns 404 for a missing or settled pending request. The project card path has its own conflict handling.
- **Exit and cleanup (127–129).** `src/agents/acp/adapter.ts` bounds its waits after forced termination and for zombie processes. `src/agents/acp/startup-liveness.ts` may miss detached descendants if process listing fails or they have already been reparented. Cleanup cannot guarantee that every descendant has been reaped. Quota exits publish the diagnostic on an error event and a quota marker on status.
- **Startup progress (161).** In `src/agents/acp/adapter.ts` the first CPU sample is compared with zero for each operation. Previously accumulated CPU can extend a silent operation's wait. The 60-second threshold is measured from observed progress and checked periodically.

### Settings

- **Provider consent (349, 485, 949).** `src/m8/coordinator.ts` blocks a message after an in-place provider edit, but saving the same profile again updates the stored fingerprint without the explicit confirmation challenge. The challenge requires a different profile ID as well as a different fingerprint. Its key also omits explicit model choices. `test/m8.test.ts` covers rejection of the message and challenges across profiles.
- **When defaults apply (485, 939–941, 949).** Earlier text suggests an initially empty selection or a copy on project creation. `src/store/m8.ts` and `src/m8/coordinator.ts` project current defaults until a project selection or activation. Saving alone does not brief an agent. The later settings section matches this.
- **Provider and model identity (942–943, 947).** `src/m8/coordinator.ts` compares the old effective model with the resolved choice but saves the supplied choice in settings. Defaults and older projects can omit an inherited profile model from conversation metadata. In `src/sessions/manager.ts` the provider fingerprint includes launch arguments and environment, so profile model edits can affect identity differently depending on the adapter mapping.
- **Verification (943).** `src/agents/acp/adapter.ts` accepts launch argument or environment mappings without readback when there is no ACP selector. `src/sessions/manager.ts` records the requested model before verification, including on a failed start. A recorded name alone does not establish which model ran. `src/profiles/settings.ts` checks model syntax and available selection mechanisms, without requiring membership in the discovered list.
- **Pool and login (937, 942–944, 951).** `src/profiles/settings.ts` checks for a cached signed-out state when saving choices. A saved pool match bypasses that check at dispatch. `src/mcp/task-tools.ts` can list profiles that are currently unavailable or ineligible for autonomous work. Duplicate pool entries are accepted and can make an otherwise identical choice ambiguous.
- **Check reuse (943–944, 951).** `src/profiles/checks.ts` joins pending requests by profile alone, even for different requested models. It retains one result per profile, compares against the configuration for the last checked model and has no server age limit. A check of one model can therefore inform another model's selection. The deadline includes queue time but cleanup can delay the response.
- **Check isolation (944, 953).** `src/m8/confinement.ts` requires macOS sandbox support. Without it, `src/profiles/checks.ts` returns an error and unknown login state. The extra exclusions for personal settings, hooks and connectors in `src/m8/worker-state.ts` and `src/agents/acp/adapter.ts` are adapter-specific. They do not establish equivalent guarantees for arbitrary custom agents.
