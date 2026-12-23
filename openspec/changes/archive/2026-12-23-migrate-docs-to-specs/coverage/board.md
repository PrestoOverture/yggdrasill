# Board coverage

## Sections

Line numbers refer to the original documents. Board destinations below use the `board/` prefix. Renderer actions and presentation belong to `web/board`. The Board truth decision informs the server rules here. Its proposed web controls are outside this group.

### Board format

| Old section | Destination or reason for omission |
|---|---|
| 1 · Board Format v4 | Version history belongs in the archive. The shared output contract is in `scene`. |
| 5 · 1. Purpose and scope | `scene`, `relations`. Device and lens controls go to `web/board`. |
| 14 · 2. Pipeline | `scene`, `work-status` refresh. Omit endpoints and compiler internals. |
| 29 · 3. Layout | `scene` for tree organization and stability. |
| 31 · 3.1 Screen areas | `web/board` for map, rail, scrolling and scale. |
| 37 · 3.2 Map coordinates (tree) | `scene` for order, gaps, wrapping, centring, connectors and move targets. Omit drawing formulas. |
| 51 · 3.3 Stability rules | `scene` for placement and legacy order, `editing` for moves and branch changes. |
| 60 · 4. Levels and content budgets | `scene` for shared detail and visible limits. |
| 62 · 4.1 HUD | `scene` overview, `editing` publication, `evidence` Verify and frozen bindings, `work-status` counts. |
| 79 · 4.2 Map nodes | `scene` node content, emphasis and names, `work-status` markers. |
| 99 · 4.3 Rail at L0 | `scene` attention list, `work-status` decisions, Ready and summary. |
| 113 · 4.4 Rail at branch level | `scene` branch counts and detail. |
| 117 · 4.5 Rail at L1 | `scene` feature detail, `relations` neighbours, `work-status` linked decisions and upcoming work. |
| 133 · 4.6 Rail at L2 | `scene` sample detail, source, history and availability, `evidence` diagnostics. |
| 139 · 4.7 M8 section | `work-status` Tasks, links, filters, markers and actions, `evidence` health and unbound tests. Omit wire shapes. |
| 166 · 5. Semantic tokens | `scene` for generated text and signals. Styling goes to `web/board`. |
| 170 · 5.0 Language | `scene` language, `editing` metadata. |
| 174 · 5.1 Status | `evidence` status, proof and concerns, `scene` aggregation. Colours and shapes go to `web/board`. |
| 198 · 5.2 Reasons | `evidence` freshness and missing results, `scene` primary and full explanations. |
| 204 · 5.3 Layers | `editing` protection, `scene` expected behaviours and labels. |
| 216 · 5.4 Salience | `scene` attention priority, `work-status` markers. Lens rendering goes to `web/board`. |
| 224 · 6. Board data | `editing` for observable changes. Drop storage shapes. |
| 226 · 6.1 Intent layer | `editing` immediate edits and legacy approvals. |
| 229 · 6.2 Agent writes | `editing` reads, changes and batches, `relations` focused evidence. |
| 241 · 6.3 Stale/untested reasons | `evidence` latest public result and freshness. |
| 244 · 6.4 Coverage gap | `scene` coverage gap, `editing` mappings and exclusions. |
| 247 · 6.5 Seen snapshot | `scene` Mark seen and changes since seen. |
| 250 · 6.6 Tree data | `editing` metadata, `scene` order and placement. |
| 253 · 6.7 Parameterised tests | `editing` binding, `evidence` matching and aggregation. |
| 256 · 6.8 Row spans | `scene` wrapping and retained space. Omit representation. |
| 259 · 6.9 Sample place | `scene` sample places. |
| 262 · 6.10 Relations | `relations` authorship, validation, freshness, reading and removal. |
| 272 · 7. Intents | `editing`, `evidence`, `relations`, `work-status` for outcomes, `scene` for availability. Drop route bindings. Navigation, input and conflict prompts go to `web/board`. |
| 301 · 8. Conformance | `scene` deterministic output. Fixtures are evidence. Renderer checks belong to `web/board`. |
| 307 · 9. Not in the format | Exclusions only. Visual style and shell go to the web group. |
| 311 · 10. Deferred | Ideas and history. Shipped verification belongs to `evidence`. |
| 315 · 11. Relation Graph | `relations` graph membership and arrow direction. |
| 319 · 11.1 Coordinates | `relations` columns and overflow. Omit gutter arithmetic and renderer scale. |
| 323 · 11.2 Positions | `relations` arrangement, stability, repair and rearrangement. Omit optimization details. |
| 332 · 11.3 Edges | `relations` overview, limits and routes. Hover, focus and drawing go to `web/board`. |
| 347 · 11.4 Nodes | `relations` membership, `scene` feature signals. Line rendering goes to `web/board`. |
| 351 · 11.5 Attention | `relations` Check next. Lens and focus effects go to `web/board`. |
| 357 · 11.6 Scene and rail | `relations` empty state and feature lists. View switching goes to `web/board`. |

### Architecture

| Old section or passage | Destination or reason for omission |
|---|---|
| 213 · API, WebSocket replay | `sessions` owns replay. Board-specific notifications are in `scene` and `work-status`. |
| 215 · Board | `editing` live Board, revisions and legacy data, `relations` saved links and positions, `scene` tree. Omit type declarations. |
| 245–257 · Local state, identity and manual runs | `evidence` shared history, launch, timeout and reports. |
| 259–276 · Test bodies, statuses and agent upserts | `evidence` matching and freshness, `editing` protected content. |
| 278–297 · View model | `scene` coverage and changes, `work-status` activity, `relations` freshness. Omit wire records. |
| 299 · BoardScene verification | `scene` availability and branch totals, `evidence` Verify lock and checks. Includes the branch line at 303. |
| 305 · Orchestration, Board tools at 319–332 | `editing` session access, reads, revisions, settings, binding and batch outcomes, `relations` ordered pairs. Presets and transport belong to group 2. |
| 345 · Project conversation and Tasks, Board commits at 358 | `editing` local history and publication. Task lifecycle belongs to group 3. |
| 361 · Server implementation, Board history, sync, publish and subjects at 369–372 | `editing`. Omit Git plumbing. |
| 377 · Integration and Merge, Board pinning | `editing` checked snapshot, `evidence` promoted results. `tasks/merge` owns candidate construction and checkout recovery. |
| 455 · Coordinator questions | `work-status` scoped links. `coordinator` owns asking, answering and supersession. |
| 587 · WebSocket, recovery at 599 | Shared delivery and client recovery belong to groups 2, 3 and 5. `work-status` owns Board refresh. |
| 601 · Solid green and test gates | `evidence` current proof and decay only. Earlier promotion scheme, rollout and votes are historical. |
| 618 · M9.1 wire records | `evidence` failure kinds. Drop record layouts. Task outcomes belong to group 3. |
| 626 · M9.1 server evidence and scheduling | `evidence` report results. `tasks/checks` and `tasks/lifecycle` own integration and scheduling. |
| 633 · M9.2 revert evidence and Board verification | `evidence` public Verify and comparison, `scene` detail. Automatic controls belong to `tasks/review`. |
| 645 · M9.2 follow-up (15.7) | `evidence` late binding. Task summary caps belong to `tasks/review`. Omit experiment results. |
| 652 · M9.2 follow-up (15.9) | `evidence` comparison summaries. The proposed proof rule was superseded. |
| 660 · Coordinator review instead of hidden gates | `evidence` diagnostic role. `tasks/review` owns eligibility and controls. |
| 676 · M10 candidate evidence and coordinator command approvals | `tasks/review` and `coordinator` own access and approval policy. |
| 683 · M10 server implementation | `work-status` Ready verdict projection only. Review transitions belong to `tasks/review`. |
| 692 · M10 review eligibility and quoted quiet reads | `tasks/review` and `coordinator`. No separate Board rule. |
| 698 · M10 Merge rebuild notices and line reads | `tasks/merge` and `coordinator`. No separate Board rule. |
| 703 · M10 acceptance follow-up | Command display and patch redaction belong to groups 3 and 5. |
| 708 · Solid green from hidden acceptance packages | `evidence` proof, expiry, diagnosis and concerns. Package execution belongs to `tasks/acceptance`. |
| 737 · M11 foundation | `evidence` provenance, `work-status` public summaries. Omit schemas and runner internals. |
| 835 · M11 package authoring and Task attachment | `tasks/acceptance` owns authoring and attachment. `evidence` covers the effect of exposure. |
| 847 · M11 Task lifecycle and Board evidence | `evidence` frozen bindings, moved targets, synthetic samples and overrides. `tasks/acceptance` owns gate recovery. |
| 860 · M11 acceptance visibility | `work-status` Ready summary and `evidence` concerns. Card and marker presentation belongs to group 5. |
| 869 · Revert route reference only | `evidence` current verification rule. Project settings and automatic review controls belong to groups 2 and 3. |
| 875 · M11 follow-ups | `evidence` feature-only mappings and diagnosis, `work-status` Verified. Retirement and retries belong to `tasks/acceptance`. |
| 882 · Structure-only acceptance tests | `evidence` structural proof and provenance. |
| 888 · Coordinator privacy and restart context | `coordinator` owns restart messages including Board anchors. |
| 906 · Board mode | `work-status` decisions, approvals, review waits, Ready, upcoming, activity and markers. `scene` language and attention, `relations` Graph membership. Group 3 owns Task creation, validation and alignment. |
| 927 · Server feed | `work-status` refresh and observations, `scene` notifications. Drop transport fields and cache implementation. |
| 935 · Agents and models in Settings | `agents/settings`, `projects` and `web/settings`. No Board policy. |
| 955 · Legibility | `work-status` filters, declared and observed scope, execution and actual candidate changes. Conversation, motion and interaction belong to group 5. |
| 978–980 · Wire shapes and server | `work-status` refresh and membership. Drop wire types. |
| 982 · Board truth and check evidence | `editing` test setup, `evidence` report health, `work-status` scope, counts and upkeep, `scene` legacy display. |
| 994 · Board upkeep | `editing` Draft and Move, `work-status` activity, `scene` live notifications including the continuation at 998–999. |

## Evidence

Paths are relative to `apps/server/src/` except `test/` for `apps/server/test/`, `protocol/` for `packages/protocol/src/` and `ptest/` for `packages/protocol/test/`. Line numbers point to test declarations.

### `board/editing`

| Requirement | Test or source |
|---|---|
| Live Board per Git branch | `board/files.ts`, `board/commit.ts`, `test/m8.test.ts:4369` |
| Starting a Board | `board/write.ts`, `test/m8.test.ts:4407` |
| Revision conflicts | `board/write.ts`, `board/commit.ts`, `mcp/board-tools.ts`, `test/mcp.test.ts:1619` |
| Whole edits and history | `board/commit.ts`, `test/m8.test.ts:4369` |
| Unsafe checkout | `board/commit.ts`, `test/m8.test.ts:4294` |
| Agent access | `mcp/server.ts`, `test/m8.test.ts:4246`, `test/mcp.test.ts:1472` |
| Focused reads | `mcp/board-tools.ts`, `test/mcp.test.ts:1393` |
| Summary and detail | `mcp/board-tools.ts`, `test/board.test.ts:430` |
| Draft request | `http/board.ts`, `board/draft-prompt.ts`, `test/board-upkeep.test.ts:275` |
| Board description | `mcp/board-tools.ts`, `board/view.ts`, `test/mcp.test.ts:1034` |
| Board branches | `mcp/board-tools.ts`, `board/write.ts`, `test/mcp.test.ts:904` |
| Immediate edits | `mcp/board-tools.ts`, `protocol/board.ts`, `test/mcp.test.ts:1090` |
| Protected entries | `mcp/board-tools.ts`, `test/mcp.test.ts:1120` |
| Item removal | `mcp/board-tools.ts`, `test/mcp.test.ts:1120` |
| Feature mappings | `board/files.ts`, `mcp/board-tools.ts`, `test/board.test.ts:1007` |
| Test binding | `board/body-hash.ts`, `mcp/board-tools.ts`, `test/mcp.test.ts:1559` |
| Saving test settings | `mcp/board-tools.ts`, `protocol/board.ts`, `test/mcp.test.ts:2025` |
| Atomic batches | `mcp/board-tools.ts`, `test/mcp.test.ts:1814` |
| Acknowledging a feature | `mcp/board-tools.ts`, `board/write.ts`, `test/mcp.test.ts:1619` |
| Moving a feature | `http/board.ts`, `test/board-upkeep.test.ts:114` |
| Publication state | `board/ref.ts`, `test/m8.test.ts:4500` |
| Publication safeguards | `board/sync.ts`, `board/commit.ts`, `m8/land.ts` |
| Explicit publication | `board/sync.ts`, `board/commit.ts`, `m8/land.ts`, `test/m8.test.ts:4434` |
| Resolving divergence | `board/sync.ts`, `board/commit.ts`, `m8/integration.ts`, `protocol/board-scene.ts` |
| Publication through Merge | `m8/integration.ts`, `m8/falsification.ts`, `board/ref.ts`, `test/m8.test.ts:4527` |
| Edit summaries | `mcp/board-tools.ts`, `mcp/server.ts`, `test/m8.test.ts:4278` |
| Draft guidance | `board/draft-prompt.ts`, `test/board-upkeep.test.ts:503` |

### `board/evidence`

| Requirement | Test or source |
|---|---|
| Manual test run | `board/run.ts`, `http/board.ts`, `test/board.test.ts:1071` |
| Shared repository history | `board/state.ts`, `test/board.test.ts:1025` |
| Exclusive Board runs | `board/run.ts`, `http/board.ts`, `protocol/board-scene.ts`, `test/board.test.ts:494` |
| Run context | `board/run.ts`, `board/git.ts`, `test/board.test.ts:1461` |
| Recorded runs | `board/run.ts`, `test/board.test.ts:1071`, `test/board.test.ts:944` |
| Timeout | `board/run.ts`, `test/board-upkeep.test.ts:414` |
| Report validation | `board/junit.ts`, `board/run.ts`, `m8/integration.ts`, `test/board.test.ts:1531` |
| Retained results | `board/view.ts`, `board/junit.ts`, `test/board.test.ts:1594` |
| Test identity | `board/junit.ts`, `test/board.test.ts:915`, `test/board.test.ts:1133` |
| Parameterised tests | `board/junit.ts`, `board/body-hash.ts`, `test/mcp.test.ts:946` |
| Failure kinds | `board/junit.ts`, `test/board.test.ts:944` |
| Check health | `board/run.ts`, `protocol/board-scene.ts`, `protocol/board-m8.ts`, `test/board.test.ts:1531` |
| Latest public result | `board/view.ts`, `test/board.test.ts:834` |
| Public result freshness | `board/view.ts`, `test/board.test.ts:641` |
| Test body changes | `board/body-hash.ts`, `test/board.test.ts:808` |
| Feature status | `board/view.ts`, `test/board.test.ts:430` |
| Failures without samples | `board/view.ts`, `test/board.test.ts:1553` |
| Unbound tests | `board/view.ts`, `protocol/board-scene.ts` |
| Merge evidence | `m8/tasks.ts`, `board/state.ts`, `test/m8.test.ts:5098` |
| Frozen bindings | `acceptance/packages.ts`, `acceptance/board-evidence.ts`, `board/scene-cache.ts`, `board/scene-sample.ts`, `test/m8.test.ts:6334` |
| Independent proof | `acceptance/board-evidence.ts`, `m8/tasks.ts`, `test/m8.test.ts:6292` |
| Public binding proof | `acceptance/board-evidence.ts`, `board/verification.ts`, `test/m8.test.ts:6417` |
| Structural proof | `acceptance/board-evidence.ts`, `board/scene-sample.ts`, `test/board.test.ts:336` |
| Proof isolation | `acceptance/board-evidence.ts`, `board/verification.ts` |
| Feature-only acceptance | `acceptance/board-evidence.ts`, `board/scene-sample.ts`, `test/m8.test.ts:6033` |
| Proof freshness | `board/verification.ts`, `board/view.ts`, `test/m8.test.ts:6071` |
| Acceptance diagnosis | `board/verify.ts`, `board/verification.ts`, `board/view.ts`, `test/m8.test.ts:6071` |
| Public Verify | `board/verify.ts`, `m8/falsification.ts`, `test/m8.test.ts:4953` |
| Comparison base | `board/verify.ts`, `test/m8.test.ts:4953` |
| Prior comparisons | `board/verification.ts`, `test/board.test.ts:192` |
| Acceptance concerns | `acceptance/board-evidence.ts`, `protocol/board-scene.ts`, `test/m8.test.ts:6254`, `test/m8.test.ts:6452` |

### `board/scene`

| Requirement | Test or source |
|---|---|
| Shared scene | `protocol/board-scene.ts`, `http/board.ts`, `ptest/board-m8.test.ts:317` |
| Private acceptance data | `protocol/board-m8.ts`, `board/verification.ts`, `acceptance/board-evidence.ts`, `board/upkeep.ts`, `test/m8.test.ts:6033` |
| Language | `protocol/board-scene.ts`, `protocol/board-m8.ts`, `ptest/board-scene.test.ts:104` |
| Tree order | `protocol/board.ts`, `protocol/board-scene.ts`, `board/files.ts` |
| Feature places | `mcp/board-tools.ts`, `protocol/board-scene.ts`, `test/mcp.test.ts:1619` |
| Sample places | `protocol/board.ts`, `board/files.ts`, `mcp/board-tools.ts`, `test/mcp.test.ts:779` |
| Wrapped rows | `protocol/board-scene.ts`, `protocol/board.ts`, `ptest/board-scene.test.ts:62` |
| Retained space | `protocol/board.ts`, `board/write.ts`, `ptest/board-scene.test.ts:243`, `test/board-upkeep.test.ts:114` |
| Stable positions | `protocol/board-scene.ts`, `ptest/board-m8.test.ts:135` |
| Tree connectors | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:195` |
| Map names | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:345` |
| Feature signal | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:357` |
| Attention priority | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:220`, `ptest/board-m8.test.ts:202` |
| Branch and trunk | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:132` |
| Branch detail | `protocol/board-scene.ts` |
| Branch counts | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:404` |
| Overview | `protocol/board-scene.ts`, `test/board.test.ts:442` |
| Attention list | `protocol/board-scene.ts`, `ptest/board-m8.test.ts:184` |
| Coverage gap | `board/view.ts`, `mcp/board-tools.ts`, `test/board.test.ts:853` |
| Mark seen | `http/board.ts`, `board/view.ts`, `test/board.test.ts:881` |
| Changes since seen | `board/view.ts`, `board/scene-cache.ts`, `protocol/board-scene.ts`, `test/board.test.ts:972` |
| Feature detail | `protocol/board-scene.ts` |
| Sample summaries | `protocol/board-scene.ts` |
| Sample detail | `board/scene-sample.ts`, `test/board.test.ts:549` |
| Test source | `board/scene-sample.ts`, `board/body-hash.ts`, `test/board.test.ts:612` |
| Verify availability | `board/scene-sample.ts`, `board/verify.ts`, `http/board.ts`, `test/board.test.ts:494` |
| Board notifications | `http/board.ts`, `mcp/server.ts`, `board/verify.ts`, `test/board-upkeep.test.ts:320` |
| Sample labels | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:399` |

### `board/relations`

| Requirement | Test or source |
|---|---|
| Directed dependencies | `board/relations.ts`, `mcp/board-tools.ts`, `test/mcp.test.ts:352` |
| Evidence limits | `board/relations.ts`, `test/mcp.test.ts:424` |
| Evidence files | `board/relations.ts`, `test/mcp.test.ts:424` |
| Relation freshness | `board/relations.ts`, `test/mcp.test.ts:500` |
| Focused relation reads | `mcp/board-tools.ts`, `test/mcp.test.ts:1393` |
| Relation lifetime | `protocol/board.ts`, `board/files.ts`, `mcp/board-tools.ts`, `test/mcp.test.ts:553` |
| Graph membership | `protocol/board-scene.ts`, `ptest/board-graph.test.ts:42` |
| First arrangement | `protocol/board-graph-places.ts`, `board/write.ts`, `test/mcp.test.ts:224` |
| Stable Graph cells | `protocol/board-graph-places.ts`, `board/write.ts`, `test/mcp.test.ts:306` |
| Rearrangement | `board/write.ts`, `http/board.ts`, `mcp/board-tools.ts`, `test/board-upkeep.test.ts:164` |
| Overflow | `protocol/board-graph-places.ts`, `board/write.ts`, `ptest/board-graph.test.ts:129` |
| Overview edges | `protocol/board-scene.ts`, `ptest/board-graph.test.ts:231` |
| Arrow routes | `protocol/board-graph-routes.ts`, `ptest/board-graph.test.ts:197` |
| Check next | `protocol/board-scene.ts`, `ptest/board-graph.test.ts:269` |
| Relation detail | `protocol/board-scene.ts`, `ptest/board-scene.test.ts:77` |

### `board/work-status`

| Requirement | Test or source |
|---|---|
| Agreed scope | `m8/coordinator.ts` |
| Scope updates | `mcp/board-tools.ts`, `protocol/board.ts` |
| Activity | `board/activity.ts`, `test/m8.test.ts:7281` |
| Task links | `board/scene-cache.ts`, `protocol/board-m8.ts`, `test/m8.test.ts:6688` |
| Pending decisions | `m8/board-snapshot.ts`, `protocol/board-m8.ts`, `test/m8.test.ts:6822` |
| Approval context | `protocol/board-m8.ts`, `test/m8.test.ts:6657` |
| Ready group | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:229` |
| Merge action | `protocol/board-m8.ts`, `m8/tasks.ts`, `test/m8.test.ts:6688` |
| Blocked Merge | `protocol/board-m8.ts`, `m8/tasks.ts` |
| Upcoming Tasks | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:256` |
| Feature markers | `protocol/board-scene.ts`, `ptest/board-m8.test.ts:147` |
| Filter membership | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:87` |
| Working | `m8/tasks.ts`, `board/scene-cache.ts`, `protocol/board-m8.ts` |
| Planned | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:365` |
| Merged Tasks | `board/scene-cache.ts`, `protocol/board-m8.ts` |
| Merged and Touched | `board/scene-cache.ts`, `protocol/board-m8.ts`, `ptest/board-m8.test.ts:365` |
| Candidate evidence | `board/scene-cache.ts` |
| Problems | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:386` |
| Verified | `protocol/board-m8.ts`, `protocol/board-scene.ts`, `board/view.ts`, `m8/index.ts`, `acceptance/packages.ts`, `test/board.test.ts:430` |
| No decisions pending | `protocol/board-m8.ts`, `ptest/board-m8.test.ts:386` |
| Refresh | `m8/index.ts`, `m8/board-snapshot.ts`, `board/scene-cache.ts`, `http/board.ts`, `test/m8.test.ts:6744` |
| Runner suggestions | `board/upkeep.ts`, `m8/coordinator.ts`, `test/board.test.ts:1569` |
| Upkeep after Merge | `m8/tasks.ts`, `m8/coordinator.ts`, `test/m8.test.ts:7391` |
| Upkeep evidence | `board/upkeep.ts`, `m8/coordinator.ts`, `test/m8.test.ts:7391` |
| Upkeep priority | `m8/coordinator.ts` |

## Findings

None of these was reproduced by running the product. Specs describe what the code does.

### Confirmed differences from the old docs or the Board truth decision

The source shows these.

- **First edit can differ from the displayed Board.** Architecture 221 and 369 describe different starting points. Before a local ref exists, ordinary reads, manual runs and Task scope use the checkout. The first write prefers the tracked Board. Verify and integration use committed versions. See `board/files.ts`, `board/write.ts`, `board/verify.ts`, `m8/task-git.ts` and `test/m8.test.ts:4407`.
- **Fallback snapshot differs from Architecture 379.** Without a local ref the target supplies pinned settings, but integration only replaces the candidate Board file when a local blob exists. A worker change to that file can survive the merge while checks still use the target settings. See `m8/integration.ts` and `test/m8.test.ts:3754`.
- **A run from a different branch can supply ordinary status.** Architecture 265–272 and Board format 5.1 refer to applicable results. `board/state.ts` shares runs across worktrees. `board/view.ts` uses the latest one without an ancestry check and compares endpoint differences. A non-ancestor run with identical relevant files can count. A change followed by a revert can also leave an ordinary result fresh. Acceptance proof checks intervening history in `board/verification.ts`.
- **Missing body and current dirt.** Architecture 266 describes a matching body for a pass. A binding without a recorded body can still pass when both body lookups are unavailable. Ordinary freshness checks launch dirt and the current test body, not all later uncommitted production edits. Acceptance checks current dirt as well. Board format 5.2 omits the committed test-file change that stales even an unchanged body. See `board/view.ts`, `board/verification.ts` and `test/board.test.ts:641`.
- **Some report errors bypass run recording.** Architecture 257 and 990 describe recording every finished run and classifying unreadable output. In `board/run.ts` an existing directory or inaccessible output can fail the initial report inspection before the command runs. The background request can already have returned 202. The error is caught without appending a run in `http/board.ts`. Also, only identifiable cases enter Board history, even when integration counts additional unnamed or fileless cases.
- **Public Verify has narrower report handling.** Architecture 643 and 648 promise a completed HEAD report and comparison after any finished exit with a fresh report. `board/verify.ts` and `m8/falsification.ts` restrict qualifying HEAD checks to passes, partial passes or test failures with exit 0 or 1. The control itself can compare other finished exits. Verify can decline before a second run. It pins the command but does not inject unpublished Board bytes into the detached HEAD tree.
- **Proof is independent of the revert control.** Architecture 601–656 describes older automatic controls and promotion, including a proposed rerun at Merge. The switch at 869 supersedes them. `m8/tasks.ts`, `acceptance/board-evidence.ts` and `board/view.ts` use qualifying hidden proof at exact Merge, with no extra acceptance run for an unchanged target. In-process proof is eligible. Feature-only mappings add a sample even beside public ones, superseding the narrower example at 847–859.
- **Stale and untested explanations have exceptions.** Board format 5.2 lists public reasons. In `board/verification.ts` an acceptance-only sample can receive the missing-result explanation for a diagnostic error or the binding-change explanation for a path edit. A live Board read can clear an unmatched warning after a new binding. A Ready check still carries its original diagnostic in `protocol/board-m8.ts`.
- **Agent summaries.** Architecture 323 describes four statuses and excludes just unverified passes from attention. `mcp/board-tools.ts` counts five and excludes both passes, as Board format 6.2 suggests. Full detail omits report and timeout overrides and sample inputs and outputs. A missing single feature gives a generic 404, while a list error names all missing features (`test/mcp.test.ts:1385`).
- **Guidance versus enforcement.** Architecture 986–988, 996 and Board format 5.0, 6.10 include authoring instructions. `m8/coordinator.ts` and `board/draft-prompt.ts` request alignment, scope, runner setup, language, draft size and batch limits. They are not dispatch or save gates. `mcp/server.ts` also permits ordinary writable agents to edit settings and bindings. `mcp/board-tools.ts` requires a nonempty language, without validating BCP 47. `board/relations.ts` checks length, line breaks and quotes, without checking the language or sentence meaning.
- **Human branch reordering and layer authorship.** Board format 3.3 mentions reordering, which 10 defers. There is no branch reorder action in `http/board.ts` or `protocol/board-scene.ts`. The agent restrictions in 5.3 are enforced, but stored layers alone cannot establish authorship. For 4.6, `board/scene-sample.ts` and `protocol/board-scene.ts` give an unknown binding author. Failure text is available only when a public result carries it. Private failures and Verify results with stripped diagnostics can lack a message.
- **Synthetic leaves can move.** Board format 3.3 and 6.8–6.9 describe permanent sample places and retained wrap rows. `acceptance/board-evidence.ts` adds synthetic samples at read time. `protocol/board-scene.ts` appends them after stored places, while `board/write.ts` persists only the underlying allocation. Adding public samples or switching history can shift those leaves and change wrapping.
- **Deferred features affect some aggregates.** Board format 4.2 and 5.1 simplify rollups. `protocol/board-scene.ts` excludes deferred features from branch worst-status and header status counts, yet includes them in branch size, the trunk’s worst status, activity and change totals. A deferred feature can make a fully passing tree’s trunk untested. Its samples retain their own evidence and emphasis. The trunk requirement is therefore stated only for Boards without deferred features. A zero-sample owned failure gets a feature-level attention item even though 4.3 lists only sample failures.
- **Graph limits and labels.** Board format 11.2's extra layout space is capped at 200 saved rows, even at 999 or 1,000 features (`protocol/board-graph-places.ts`). Board format 6.10 calls unverified relations hypotheses. The Graph supplies verification, missing quotes and recheck text, without assigning a knowledge layer. For an absent pair, unknown endpoints or self-links return 400 before the 404 lookup (`board/relations.ts`).
- **Older conformance descriptions.** Board format 5.1 lists four dot shapes despite five statuses. Section 8 says the coordinator shell approval is dropped, but the pending approval survives in the golden scene (`ptest/board-m8.test.ts:167`, `packages/protocol/fixtures/board-scene/m8/scene.json`). Section 10 still defers verification and translated chrome. Verification is implemented and the web has English and Chinese strings.
- **Scope and counts.** Board format 4.7’s short Merged description omits qualifying hidden proof and the candidate body comparison. `board/scene-cache.ts` also accepts any matching bound sample on a successful promoted run, without testing its knowledge layer or connection to a specific agreed behaviour, while decision Q2 asks for the bound test of the agreed behaviour. The spec states what the code does; the coordinator should decide which is wanted. `protocol/board-m8.ts` keeps partial work Planned, treats interrupted Tasks as parked and counts outstanding check issues separately from failed evidence. Completion naming a candidate outside current history alone cannot earn Merged.
- **Links and refresh.** Board format 4.7 calls coordinator questions unscoped. `protocol/board-m8.ts` accepts their own feature links. Architecture 927–932 describes Ready-only candidate observation, working and waiting worktrees, a 100 ms delay and live-session cache keys. `board/scene-cache.ts`, `board/activity.ts` and `m8/board-snapshot.ts` also observe review and Merge, match available failed and interrupted candidate diffs, coalesce at 350 ms and reread activity. This supersedes the older freshness note at 972 and the path-only description at 293 and 998. There is no end-to-end five-second guarantee.
- **Localization gaps.** Board format 5.0 describes translated generated text. JUnit explanations in `board/junit.ts`, candidate health in `protocol/board-m8.ts`, unavailable acceptance reasons in `acceptance/packages.ts` and several Verify refusal reasons in `board/verify.ts` remain English on Chinese Boards.

### Suspected bugs

The source allows these, but the effect needs a test, or whether it is wrong is a judgement.

- **A staged edit can drop out of view.** A staged Board edit with an unchanged revision is visible before the first agent write. It can leave the live view after that write while remaining staged (`board/files.ts`, `board/write.ts`).
- **Interrupted publication can leave a prepared checkout.** `m8/land.ts` restores the staged and working files on a caught failure after preparing the checkout. The explicit Board publish path has no durable recovery record if the process exits before advancing HEAD. The local edit restart guarantee in Architecture 369 does not cover publication. `test/m8.test.ts:4466` exercises a reported Git failure, not a process crash.
- **Adopting a deletion can leave no scene.** Board format 4.1 describes revision zero for a deleted branch Board. `board/sync.ts` accepts an absent committed Board when choosing the branch. `board/commit.ts` then adopts its tree and `board/files.ts` returns 404 on a subsequent read. An invalid Board instead fails parsing on adoption. An empty tracked blob can also report zero rather than an unknown revision in `board/ref.ts`.
- **Equal revisions do not protect ordinary edits across a switch.** Publication and resolution check both Git tips, but moves, rearrangements and agent edits check the revision of the Board selected when the write begins. Switching branches or adopting different content at the same revision before the request can apply an old edit to new content. See `board/write.ts`, `board/sync.ts` and `http/board.ts`.
- **Duplicate or partial case sets deserve review.** `board/junit.ts` takes the last exact-name row for an ordinary test, while template matches aggregate failures first. `board/verification.ts` checks that all current public rows are passing members of the proved set. It does not require every previously proved expansion to be present. A shortened report can preserve verification despite the all-cases wording in Architecture 642. A missing declaration can still trigger placeholder matching by name.
- **Evidence promotion and upkeep can be lost.** Architecture 847 and 992 describe durable outcomes. `m8/tasks.ts` catches failures preparing Board evidence and upkeep separately and can still finish landing. The public run is appended before the transaction saving the Task and proof. The transaction protects successfully prepared data only.
- **Proof selection and override scope.** Architecture 875 says other withheld proof preserves independent evidence. `board/verification.ts` selects the newest in-history acceptance mapping for the same sample even when withheld. Distinct synthetic samples keep separate evidence as in `test/m8.test.ts:5972`. Also, a public sample can retain an ordinary pass when its acceptance proof expires. Only a fresh mapped acceptance failure overrides public status.
- **Cached working-tree evidence.** Live activity refreshes even with a cached base. Uncommitted quote or test edits and current dirt need not change the base key in `board/scene-cache.ts`. A Task refresh can therefore show older relation or proof freshness for up to the reuse interval. A full read recomputes it.

### Not built, or left to other specs

- **Pending web work.** Board format 4.1, 4.3, 4.7 and 7, Architecture 965–992 and the Board truth decision include planned presentation. The scene offers publish or two divergence choices. Asking for reconciliation is not a third server action. The web does not yet implement that flow, the frozen-binding notices, new health and binding prompts, separate merged Task list or full decision summary. `apps/web/src/state/board-filters.ts` uses server totals but derives highlights locally, so Planned without a Task and Task-only Problems can disagree with the counts. `apps/web/src/i18n/strings.ts` still contains the older “Nothing needs you” and “unfalsified” wording. These are follow-ups for the web group.
- **Left to other specs.** For `web/board` and `web/conversation`: screen areas, scroll and scale, colours and shapes, lenses and focus, rail order, keyboard access, zoom order, conflict handling, Re-arrange confirmation, and inline decision and Merge confirmations (Board format 3.1, 4, 5, 7, 8, 11; Architecture 906–992). For Tasks and the coordinator: rejecting or asking for feature IDs on new Tasks, marking the reviewed Task blocked during an approval, and Task phase, stall and merge-conflict records.
