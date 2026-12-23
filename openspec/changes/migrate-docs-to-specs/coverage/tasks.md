# Coordinator and Tasks

## Sections

## Evidence

Source paths start in `apps/server/src/`. Test and script paths start in `apps/server/`. Line numbers identify tests or narrow a source reference.

### `coordinator`

| Requirement | Evidence |
|---|---|
| One project conversation | `m8/index.ts`, `m8/project-state.ts`, `m8/coordinator.ts`, `test/m8.test.ts:4653` |
| Starting a coordinator | `m8/coordinator.ts`, `sessions/manager.ts`, `test/m8.test.ts:466`, `test/m8.test.ts:1615`, `test/m8.test.ts:7007`, `test/m8.test.ts:7051` |
| Provider consent | `m8/coordinator.ts`, `sessions/manager.ts:302`, `test/m8.test.ts:466`, `test/m8.test.ts:516` |
| Coordinator filesystem access | `m8/confinement.ts`, `test/m8.test.ts:1633`, `test/m8.test.ts:1649`, `test/m8.test.ts:1885` |
| Project tools | `mcp/server.ts`, `mcp/task-tools.ts`, `m8/index.ts`, `test/m8.test.ts:726`, `test/m8.test.ts:4246` |
| Managed tool approvals | `sessions/manager.ts`, `agents/acp/adapter.ts`, `mcp/server.ts`, `test/m8.test.ts:701`, `test/m8.test.ts:1202` |
| Quiet command requests | `agents/acp/shell-permission.ts`, `sessions/manager.ts`, `test/m8.test.ts:1118` |
| Single command syntax | `m8/coordinator-reads.ts`, `agents/acp/shell-permission.ts`, `test/m8.test.ts:1118` |
| Local read operands | `m8/coordinator-reads.ts`, `test/m8.test.ts:1118` |
| Listing and reading lines | `m8/coordinator-reads.ts`, `test/m8.test.ts:1100`, `test/m8.test.ts:1118` |
| Quiet searches | `m8/coordinator-reads.ts`, `test/m8.test.ts:1118` |
| Quiet Git reads | `m8/coordinator-reads.ts`, `m8/confinement.ts`, `test/m8.test.ts:1118` |
| Fresh briefing | `m8/coordinator.ts:227`, `test/m8.test.ts:837`, `test/m8.test.ts:3986`, `test/m8.test.ts:6962` |
| Alignment guidance | `m8/alignment.ts`, `m8/coordinator.ts`, `mcp/task-tools.ts` |
| Acceptance proposal guidance | `m8/alignment.ts`, `m8/coordinator.ts` |
| Blocking questions | `m8/index.ts`, `m8/coordinator.ts`, `test/m8.test.ts:6822`, `test/m8.test.ts:6881` |
| Superseding questions | `m8/index.ts`, `m8/coordinator.ts`, `test/m8.test.ts:6922` |
| Wake scheduling | `m8/coordinator.ts`, `m8/index.ts`, `test/m8.test.ts:4025`, `test/m8.test.ts:4084`, `test/m8.test.ts:6881` |
| Unanswered requests | `m8/coordinator.ts:227`, `m8/coordinator.ts:455`, `test/m8.test.ts:627`, `test/m8.test.ts:664`, `test/m8.test.ts:3986` |
| Conversation recovery | `m8/coordinator.ts:655`, `m8/coordinator.ts:717`, `test/m8.test.ts:531`, `test/m8.test.ts:572`, `test/m8.test.ts:608`, `test/m8.test.ts:6962` |
| Stop the current turn | `m8/coordinator.ts:594`, `m8/index.ts`, `test/m8.test.ts:799`, `test/m8.test.ts:871`, `test/m8.test.ts:920`, `test/m8.test.ts:943` |
| Stopped context | `m8/coordinator.ts:209`, `m8/coordinator.ts:594`, `test/m8.test.ts:837`, `test/m8.test.ts:920`, `test/m8.test.ts:965` |

### `tasks/lifecycle`

| Requirement | Evidence |
|---|---|
| Task identity | `m8/task-git.ts`, `m8/tasks.ts:188`, `m8/tasks.ts:405`, `test/m8.test.ts:1996`, `test/m8.test.ts:2220` |
| Worker selection | `profiles/settings.ts`, `m8/index.ts`, `m8/tasks.ts`, `sessions/manager.ts`, `test/m8.test.ts:7156`, `test/m8.test.ts:7191`, `test/m8.test.ts:7214` |
| Feature overlap | `m8/task-git.ts`, `m8/tasks.ts:188`, `test/m8.test.ts:1996`, `test/m8.test.ts:6802` |
| Additional Tasks | `m8/index.ts:259`, `m8/coordinator.ts`, `test/m8.test.ts:1996`, `test/m8.test.ts:7191` |
| Capacity | `store/m8.ts`, `../../../packages/protocol/src/project-conversation.ts`, `m8/index.ts`, `m8/tasks.ts:1296`, `test/m8.test.ts:1996` |
| Prerequisites | `m8/tasks.ts:153`, `m8/tasks.ts:1301`, `test/m8.test.ts:2220`, `test/m8.test.ts:2238`, `test/m8.test.ts:2293` |
| Composer destination | `../../../packages/protocol/src/m8-api.ts`, `m8/index.ts:205`, `test/m8.test.ts:758`, `test/m8.test.ts:2086` |
| Task delivery | `m8/tasks.ts:235`, `m8/tasks.ts:405`, `m8/index.ts`, `test/m8.test.ts:4558` |
| Reassignment | `m8/tasks.ts:285`, `m8/index.ts:185`, `test/m8.test.ts:1996`, `test/m8.test.ts:2140` |
| Candidate preemption | `m8/tasks.ts:275`, `m8/tasks.ts:405`, `m8/tasks.ts:1056`, `test/m8.test.ts:2174`, `test/m8.test.ts:5571` |
| Worker questions | `m8/index.ts:285`, `m8/index.ts:453`, `m8/tasks.ts:103`, `test/m8.test.ts:3962`, `test/m8.test.ts:4025` |
| Approval decisions | `m8/index.ts:71`, `m8/index.ts:205`, `sessions/manager.ts`, `test/m8.test.ts:4025` |
| Wait ownership | `m8/tasks.ts:119`, `m8/tasks.ts:1474`, `test/m8.test.ts:4025` |
| Watchdog | `m8/index.ts`, `m8/tasks.ts:1433`, `m8/tasks.ts:1638`, `test/m8.test.ts:4140`, `test/m8.test.ts:4182` |
| Worker completion | `m8/task-git.ts`, `m8/tasks.ts:405`, `orchestration/worktrees.ts`, `test/m8.test.ts:1536` |
| Worker failure | `m8/tasks.ts:374`, `m8/tasks.ts:405`, `test/m8.test.ts:1520`, `test/m8.test.ts:1593` |
| Cancellation and discard | `m8/tasks.ts:39`, `m8/tasks.ts:1356`, `m8/tasks.ts:1389`, `test/m8.test.ts:1996` |
| Restart verification | `m8/tasks.ts:1492`, `m8/tasks.ts:1718`, `m8/task-git.ts`, `test/m8.test.ts:4558` |
| Task evidence | `m8/task-git.ts`, `m8/tasks.ts:1709`, `sessions/manager.ts`, `test/m8.test.ts:1004`, `test/m8.test.ts:1996` |
| Outcome history | `m8/tasks.ts`, `m8/index.ts`, `store/m8.ts`, `test/m8.test.ts:2551`, `test/m8.test.ts:5274`, `test/m8.test.ts:5539` |

### `tasks/worker-confinement`

| Requirement | Evidence |
|---|---|
| Verified worktree | `m8/confinement.ts`, `sessions/manager.ts`, `test/m8.test.ts:1649` |
| Write boundary | `m8/confinement.ts`, `m8/worker-state.ts`, `test/m8.test.ts:1649`, `test/m8.test.ts:1730` |
| Home protection | `m8/confinement.ts`, `test/m8.test.ts:1649`, `test/m8.test.ts:1730` |
| Private data | `m8/confinement.ts`, `test/m8.test.ts:1782`, `test/m8.test.ts:1885`, `scripts/probe-worker-isolation.ts` |
| Network and Docker | `m8/confinement.ts`, `acceptance/docker-sockets.ts`, `scripts/probe-worker-isolation.ts` |
| Browser helpers | `m8/confinement.ts`, `no-browser.ts`, `agents/acp/adapter.ts`, `m8/integration.ts`, `test/m8.test.ts:1916` |
| Git safeguards | `m8/worker-git.ts`, `m8/tasks.ts:405`, `test/m8.test.ts:1536` |
| Worker tools | `mcp/server.ts`, `mcp/task-tools.ts`, `m8/index.ts`, `test/m8.test.ts:1004` |
| Ask mode | `sessions/manager.ts`, `store/m8.ts`, `test/m8.test.ts:441`, `test/m8.test.ts:1202`, `test/m8.test.ts:1485` |
| Local edit approval | `agents/acp/adapter.ts`, `sessions/manager.ts`, `m8/confinement.ts`, `test/m8.test.ts:4025`, `test/m8.test.ts:4118` |
| Autonomous workers | `agents/registry.ts`, `profiles/settings.ts`, `sessions/manager.ts`, `test/m8.test.ts:1470`, `test/m8.test.ts:1505`, `test/m8.test.ts:1520` |
| Live changes | `sessions/manager.ts`, `m8/index.ts`, `test/m8.test.ts:1264`, `test/m8.test.ts:1425`, `test/m8.test.ts:1442`, `test/m8.test.ts:1485` |
| Verified mode | `sessions/manager.ts`, `m8/tasks.ts:1433`, `test/m8.test.ts:1308`, `test/m8.test.ts:1566`, `test/m8.test.ts:1593` |
| Claude configuration | `agents/acp/adapter.ts`, `m8/confinement.ts`, `m8/worker-state.ts`, `test/m8.test.ts:1868` |
| Codex configuration | `m8/worker-codex.ts`, `test/m8.test.ts:1375` |
| Writable state | `m8/worker-state.ts`, `m8/confinement.ts`, `test/m8.test.ts:1730` |
| Claude state | `m8/worker-state.ts`, `test/m8.test.ts:1730` |
| Codex state | `m8/worker-state.ts`, `test/m8.test.ts:1730` |
| Pinned adapters | `m8/worker-adapter.ts`, `m8/confinement.ts`, `test/m8.test.ts:1782`, `test/m8.test.ts:1842` |
| Scratch cleanup | `m8/worker-temp.ts`, `m8/index.ts`, `m8/tasks.ts:325`, `test/worker-temp.test.ts`, `test/m8.test.ts:4201` |
| Worker probe | `scripts/probe-worker.ts`, `scripts/probe-worker-writes.ts`, `test/probe-worker.test.ts` |
| Credential probe | `scripts/probe-worker-credentials.ts`, `test/probe-worker.test.ts` |

### `tasks/checks`

| Requirement | Evidence |
|---|---|
| Pinned command | `m8/integration.ts`, `board/files.ts`, `../../../packages/protocol/src/board.ts`, `test/m8.test.ts:2349`, `test/m8.test.ts:3754` |
| Confined execution | `m8/confinement.ts`, `m8/integration.ts`, `test/m8.test.ts:1885`, `test/m8.test.ts:1953`, `test/m8.test.ts:2462` |
| Phase networks | `m8/confinement.ts`, `m8/integration.ts`, `test/m8.test.ts:2431` |
| Dependency setup | `m8/integration.ts`, `test/m8.test.ts:2480`, `test/m8.test.ts:3812` |
| Reusing installs | `m8/setup-inputs.ts`, `m8/setup-cache.ts`, `m8/integration.ts`, `test/setup-cache.test.ts` |
| Cache limits | `m8/setup-cache.ts`, `disk-space.ts`, `test/setup-cache.test.ts` |
| Fresh test evidence | `m8/integration.ts`, `board/run.ts`, `board/junit.ts`, `test/m8.test.ts:2403` |
| Check result | `m8/integration.ts`, `board/junit.ts`, `test/m8.test.ts:2403`, `test/m8.test.ts:2551`, `test/m8.test.ts:2617`, `test/m8.test.ts:2642` |
| Check failure handling | `m8/tasks.ts:566`, `m8/tasks.ts:620`, `m8/index.ts`, `test/m8.test.ts:2480`, `test/m8.test.ts:2551`, `test/m8.test.ts:2617` |
| Host authorization | `m8/tasks.ts:1056`, `mcp/task-tools.ts`, `test/m8.test.ts:3325` |
| Host execution | `m8/integration.ts`, `board/run.ts`, `test/m8.test.ts:3325`, `test/m8.test.ts:3502`, `test/m8.test.ts:3754` |
| Host result | `m8/tasks.ts:1086`, `m8/tasks.ts:1492`, `test/m8.test.ts:3325`, `test/m8.test.ts:3448`, `test/m8.test.ts:3502` |

### `tasks/review`

| Requirement | Evidence |
|---|---|
| Review eligibility | `m8/tasks.ts:620`, `m8/tasks.ts:718`, `m8/coordinator.ts:376`, `test/m8.test.ts:5172`, `test/m8.test.ts:6112` |
| Person amendments | `m8/person-instructions.ts`, `store/m8.ts`, `m8/coordinator.ts`, `test/m8.test.ts:2140`, `test/m8.test.ts:3986` |
| Bounded instructions | `m8/person-instructions.ts`, `m8/tasks.ts:963`, `store/m8.ts`, `test/m8.test.ts:3986` |
| Candidate diff | `m8/task-git.ts`, `m8/tasks.ts:1686`, `mcp/task-tools.ts`, `test/m8.test.ts:1004`, `test/m8.test.ts:1064`, `test/m8.test.ts:1083` |
| Diff evidence | `m8/tasks.ts:56`, `m8/tasks.ts:1686`, `test/m8.test.ts:1004` |
| Changed tests | `m8/diff-flags.ts`, `m8/integration.ts`, `test/m8.test.ts:3568` |
| Existing tests | `m8/diff-flags.ts`, `m8/tasks.ts:1213`, `test/m8.test.ts:3568` |
| Verdict authority | `m8/index.ts`, `m8/tasks.ts:915`, `test/m8.test.ts:5358`, `test/m8.test.ts:6112` |
| Rework | `m8/tasks.ts:939`, `test/m8.test.ts:5274`, `test/m8.test.ts:6112` |
| No progress | `m8/tasks.ts:412`, `m8/tasks.ts:718`, `m8/tasks.ts:939`, `test/m8.test.ts:5315`, `test/m8.test.ts:5942`, `test/m8.test.ts:6254` |
| Review liveness | `m8/tasks.ts:1588`, `m8/project-state.ts`, `test/m8.test.ts:5388`, `test/m8.test.ts:6657` |
| Lost review | `m8/tasks.ts:709`, `m8/tasks.ts:1492`, `m8/coordinator.ts:717`, `test/m8.test.ts:5124`, `test/m8.test.ts:5412`, `test/m8.test.ts:5429`, `test/m8.test.ts:5468`, `test/m8.test.ts:5522` |
| Optional revert control | `m8/falsification.ts`, `m8/tasks.ts:963`, `store/m8.ts`, `test/m8.test.ts:5215`, `test/m8.test.ts:5232` |
| Control comparison | `m8/falsification.ts`, `m8/integration.ts`, `board/junit.ts`, `test/m8.test.ts:4838`, `test/m8.test.ts:4890` |
| Control summary | `m8/falsification.ts`, `m8/tasks.ts:963`, `test/m8.test.ts:4812`, `test/m8.test.ts:4826` |

### `tasks/acceptance`

| Requirement | Evidence |
|---|---|
| Local readiness | `acceptance/packages.ts`, `acceptance/docker.ts`, `test/acceptance-packages.test.ts:56`, `test/acceptance.test.ts:304` |
| Private authoring | `mcp/task-tools.ts`, `m8/index.ts`, `acceptance/packages.ts`, `test/m8.test.ts:871`, `test/m8.test.ts:5659` |
| Package contents | `../../../packages/protocol/src/acceptance.ts`, `acceptance/packages.ts`, `acceptance/docker.ts`, `test/acceptance-packages.test.ts:69` |
| Disposable runs | `acceptance/runner.ts`, `acceptance/docker.ts`, `test/acceptance.test.ts:152`, `test/acceptance.test.ts:172` |
| Read-only caches | `acceptance/runner.ts`, `acceptance/docker.ts`, `../../../packages/protocol/src/acceptance.ts` |
| Execution identities | `acceptance/packages.ts`, `acceptance/docker.ts`, `acceptance/runner.ts`, `test/acceptance.test.ts:286` |
| Result contract | `acceptance/runner.ts`, `../../../packages/protocol/src/acceptance.ts`, `test/acceptance.test.ts:202` |
| Infrastructure errors | `acceptance/runner.ts`, `acceptance/docker.ts`, `index.ts`, `test/acceptance.test.ts:254`, `test/acceptance.test.ts:271` |
| Progress | `acceptance/packages.ts`, `acceptance/runner.ts`, `test/acceptance.test.ts:215` |
| Freezing | `acceptance/packages.ts`, `test/acceptance-packages.test.ts:127`, `test/acceptance-packages.test.ts:154`, `test/acceptance-packages.test.ts:165` |
| Frozen mappings | `acceptance/packages.ts`, `test/m8.test.ts:6002`, `test/m8.test.ts:6334` |
| Completion notices | `m8/tasks.ts:772`, `acceptance/packages.ts`, `test/m8.test.ts:5611`, `test/m8.test.ts:5646`, `test/m8.test.ts:5819` |
| Cancellation and recovery | `acceptance/packages.ts`, `m8/tasks.ts:843`, `m8/tasks.ts:1492`, `test/m8.test.ts:5743`, `test/m8.test.ts:6472`, `test/m8.test.ts:6519` |
| Task attachment | `acceptance/packages.ts`, `m8/tasks.ts:188`, `m8/tasks.ts:405`, `test/m8.test.ts:5659` |
| Worker text guard | `acceptance/packages.ts`, `m8/tasks.ts:188`, `m8/tasks.ts:270`, `m8/tasks.ts:566`, `m8/index.ts`, `test/m8.test.ts:5766`, `test/m8.test.ts:6112` |
| Exposure | `acceptance/packages.ts`, `m8/tasks.ts:1453`, `m8/index.ts`, `acceptance/board-evidence.ts`, `test/m8.test.ts:5766`, `test/m8.test.ts:6399` |
| Candidate gate | `acceptance/packages.ts`, `m8/tasks.ts:620`, `m8/tasks.ts:843`, `acceptance/task-evidence.ts`, `test/acceptance-packages.test.ts:138`, `test/m8.test.ts:6112` |
| Private review data | `m8/coordinator.ts:376`, `m8/coordinator.ts:455`, `agents/acp/updates.ts`, `acceptance/task-evidence.ts`, `test/m8.test.ts:6071` |
| Revision contents | `acceptance/packages.ts`, `acceptance/docker.ts`, `acceptance/runner.ts`, `test/acceptance-packages.test.ts:198` |
| Revision during review | `m8/tasks.ts:741`, `m8/tasks.ts:843`, `m8/tasks.ts:1301`, `test/m8.test.ts:6160`, `test/m8.test.ts:6223`, `test/m8.test.ts:6519` |
| Infrastructure retry | `m8/index.ts`, `m8/tasks.ts:816`, `test/m8.test.ts:5861` |
| Moved target | `m8/tasks.ts:709`, `m8/tasks.ts:803`, `m8/tasks.ts:843`, `m8/coordinator.ts:376`, `acceptance/board-evidence.ts`, `test/m8.test.ts:6292` |
| Merge evidence | `acceptance/board-evidence.ts`, `m8/tasks.ts:1179`, `test/m8.test.ts:6071`, `test/m8.test.ts:6254`, `test/m8.test.ts:6399` |
| Binding integrity | `acceptance/board-evidence.ts`, `m8/tasks.ts:963`, `test/m8.test.ts:6033`, `test/m8.test.ts:6334`, `test/m8.test.ts:6367`, `test/m8.test.ts:6417` |
| Structural proof | `acceptance/board-evidence.ts:140`, `../../../packages/protocol/src/acceptance.ts` |
| Retirement | `acceptance/packages.ts`, `m8/coordinator.ts`, `test/m8.test.ts:5900` |

### `tasks/merge`

| Requirement | Evidence |
|---|---|
| Conflict markers | `m8/integration.ts`, `m8/tasks.ts:620`, `test/m8.test.ts:2877` |
| Integration candidate | `m8/integration.ts`, `test/m8.test.ts:2349`, `test/m8.test.ts:3615` |
| Pinned Board | `m8/integration.ts`, `board/ref.ts`, `test/m8.test.ts:4500`, `test/m8.test.ts:4527` |
| Lockfile conflicts | `m8/integration.ts`, `test/m8.test.ts:2687`, `test/m8.test.ts:2735`, `test/m8.test.ts:2780` |
| Integration repair | `m8/tasks.ts:566`, `m8/tasks.ts:1718`, `test/m8.test.ts:2293`, `test/m8.test.ts:2528`, `test/m8.test.ts:2551` |
| Conflict guidance | `m8/tasks.ts:566`, `m8/tasks.ts:620`, `test/m8.test.ts:2803` |
| Ready snapshot | `m8/tasks.ts:963`, `m8/tasks.ts:1086`, `test/m8.test.ts:5172`, `test/m8.test.ts:5232`, `test/m8.test.ts:3325` |
| Candidate selection | `m8/tasks.ts:1056`, `m8/tasks.ts:1213`, `test/m8.test.ts:3032`, `test/m8.test.ts:3325`, `test/m8.test.ts:5539` |
| Check confirmations | `m8/tasks.ts:1213`, `test/m8.test.ts:3210`, `test/m8.test.ts:3272`, `test/m8.test.ts:3325`, `test/m8.test.ts:5172` |
| Review and acceptance overrides | `m8/tasks.ts:1213`, `m8/tasks.ts:1125`, `acceptance/task-evidence.ts`, `acceptance/board-evidence.ts`, `test/m8.test.ts:5539`, `test/m8.test.ts:6254` |
| Moved target | `m8/land.ts`, `m8/tasks.ts:1034`, `m8/tasks.ts:1213`, `test/m8.test.ts:3272`, `test/m8.test.ts:3448`, `test/m8.test.ts:3615` |
| Checkout integrity | `m8/land.ts`, `m8/tasks.ts:1213`, `test/m8.test.ts:3111`, `test/m8.test.ts:3130`, `test/m8.test.ts:3195`, `test/m8.test.ts:6071` |
| Local changes | `m8/land.ts`, `test/m8.test.ts:2966`, `test/m8.test.ts:3017`, `test/m8.test.ts:3094`, `test/m8.test.ts:3251` |
| Refusal evidence | `m8/land.ts`, `m8/tasks.ts:123`, `m8/tasks.ts:676`, `../../../packages/protocol/src/work-items.ts`, `test/m8.test.ts:2996`, `test/m8.test.ts:3032`, `test/m8.test.ts:3073` |
| Landing completion | `m8/tasks.ts:1125`, `m8/tasks.ts:1179`, `test/m8.test.ts:2220`, `test/m8.test.ts:3615`, `test/m8.test.ts:5098` |
| Interrupted Merge | `m8/tasks.ts:1492`, `m8/land.ts`, `m8/integration.ts`, `test/m8.test.ts:3829` |
| Safe reversal | `m8/land.ts`, `m8/tasks.ts:690`, `test/m8.test.ts:3884` |
| Merged cleanup | `orchestration/worktrees.ts:320`, `m8/tasks.ts:1168`, `test/m8.test.ts:2203`, `test/m8.test.ts:3939` |

## Findings
