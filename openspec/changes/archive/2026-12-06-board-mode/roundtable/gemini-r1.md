# M12 round 1 — Gemini

## 1. What can be acted on from the Board

Map nodes (`5.6 × 1.5 gu`, ≤ 2 lines in board-format §3.2, §4.2) must stay **purely navigational and signal-bearing**: never put buttons or inputs inside a map rect. Clicking a node selects L1 in the docked 340 px right rail (`apps/web/src/state/m8-layout.ts:54-56`, `BoardView.tsx:2651-2698`), so map coordinates never move.

**Act directly in the Board rail (L0 Attention and L1 Feature):**
- **Permission approvals** (option clicks only) and **question cards** (short inline reply): high-frequency, low-context decisions; resolving them inline avoids switching to Conversation or `TaskPanel`.
- **Ready Merge** (plus **Rebase & retest** when `baseBehindBy > 0`): show `#n`, diff stat, review verdict, and check/acceptance summary. Clean candidates merge in one click; candidates requiring confirmations (`confirmPartialChecks`, `confirmChecksUnavailable`, `confirmAcceptanceFailed`) show the same confirmation block and `diffFlags` inline with a "Diff / Task #n" link to `TaskPanel` via existing `rightPanelOverride` (`App.tsx:1182`).

**Keep in `TaskPanel` / Conversation (pointer only on the Board):**
- **Stalled, failed, interrupted, blocked-dependency, cancel, discard, rework, host check, and Merge during `reviewing`**: these require logs, thread context, or full diff inspection. Surface a link ("#n stalled · Open Task →") that opens `TaskPanel` in the same docked rail.
- **Forced-Merge concern** (`acceptance_overridden`): remains a passive amber diamond + L0 attention entry (`BoardNodeContent.tsx:19-40`), cleared only by a qualifying Merge or file restore (architecture.md:789).
- **L2 Sample rail**: stays focused on sample evidence and Verify; no Task controls.

**Multi-feature and unscoped Tasks:**
- **Several `featureIds`**: L0 deduplicates **one entry per card / Task** (showing feature chips, hovering highlights all scoped nodes). Every scoped feature's L1 rail shows the same card with an explicit "Also affects …" note; resolving once settles all of them.
- **No `featureIds` / coordinator-level cards**: appear in L0 Attention rail only (and raise Trunk salience if blocking); never invent a phantom node or hijack `_unsorted`.

## 2. "About to change"

Keep knowledge layers honest (board-vision principle 3, board-format §5.3):
- **Include (server-known Task state + declared/observed scope):**
  1. `queued` and `waiting(dependency)` Tasks with `featureIds` → **Upcoming**. The queued/waiting state is a server **fact**; `featureIds` is the coordinator's **declared scope (`inference`)** and must be labelled as planned/declared in L1 until files change.
  2. `ready` / `reviewing` Tasks → **Pending merge / reviewing**, matched against `feature.paths` from the candidate diff (**fact**) plus declared `featureIds`.
  3. **Fix existing `active` gap:** `activity.ts:63-74` inspects worktrees only for `session.runId` (M2 runs), missing M8 Task workers created with `worktreeId` and no `runId` (`tasks.ts:384`). Include M8 worktrees so `active` reflects real live diffs.
- **Exclude:** coordinator prose before `create_task`, worker ACP `plan` entries (architecture.md:59), and predicted paths. They are noisy, pathless, or speculative.

**Visual distinction (zero rect movement, ≤ 2 lines):**
- `changed` (past): `+N commits`, `changed` salience.
- `active` (now): existing pulsing dot (`BoardNodeContent.tsx:225`), `Working now` / `Reviewing`, `active` salience.
- `upcoming` (future): **dashed node border** (echoing hypothesis/unverified grammar, never pulsing), muted line-2 signal (`Queued #n` / `After #m`) only when no higher signal is present.
- `needs_action` / `ready`: compact non-layout-shifting marker on line 1 (alongside `ConcernMarker`), keeping failures visible even when a Task is also waiting.

## 3. Interruption budget

Preserve principle 8 ("interrupt only for what agents cannot resolve"):
- **Loud (`urgent` salience, top of L0 Attention, stays visible under `attention` lens):** unresolved approvals/questions, failed samples on HEAD, blocked dependencies (`wait.blocker`), unseen forced-Merge concerns.
- **Calm actionable (separate L0 "Ready to merge" subsection; non-pulsing indicator):** `ready` Tasks. Merge happens on the person's schedule; only elevate on `base_behind` or `ready_overdue`. `reviewing` is agent-owned and stays calm `active`—never interrupts.
- **Quiet (never in L0 Attention, never dims passing features to `quiet`):** `upcoming` (`queued` / `waiting(dependency)`). Visible on the map via dashed border / fallback line-2 signal, on hover, and in a dedicated L1 "Upcoming" section. Under the `attention` lens, `upcoming`-only features dim to `quiet`.

## 4. Data and protocol

- **Compiler-side, not web-side:** board-format §1 and §5 require every renderer to consume identical tokens, signals, salience, and intents from `compileBoardScene` (`board-scene.ts:637`). Path matching for candidate diffs also requires server Git access.
- **Strictly additive protocol (`version: 4`):** extend `BoardSceneOptions` with an optional M8 work/decision snapshot; add optional fields on `map.features[]` (e.g. `upcoming`, `decisionMarker`), `rail.features[]` (`decisions`, `upcoming`, `readyTasks`), `rail.attention` / `hud.counts`, and additive intent codes (`resolve_approval`, `answer_question`, `merge_task`, `rebase_task`, `open_task`). Golden fixtures stay byte-identical when M8 input is omitted. *(Risk: new `signal.code` / `attention.code` variants touch web switches—land protocol before web.)*
- **Server changes:**
  - Do **not** make `featureIds` required on `create_task` (`m8-api.ts:128`)—infra/new-module Tasks legitimately have none (progress.md:798). Do validate supplied IDs against the Board and remind the coordinator in the tool description to supply them.
  - Today `publishBoard` fires only on Merge (`tasks.ts:1005`). Emit throttled board refreshes on Task state/card transitions, and cache Git facts in `http/board.ts:88-105` by `(head, boardRev, lastRunId, lastSeenTs)` so Task updates never trigger full Git rescans.
- **Security & API:** add **no** feature-keyed approval endpoint. Board intents execute existing authenticated M8 routes bound to `cardId` → `(sessionId, requestId)` (`m8-routes.ts:43-45`, `m8/index.ts:302-309`) or `(workItemId, candidateSha)`.

## 5. Graph view

**Same behaviour in both Tree and Graph from day one.** `BoardGraph.tsx:241-255` already renders `BoardNodeContent` from `scene.map.features`, and the right rail is shared (board-format §11.6). Keep `checkNext` edges bound strictly to `failed` / `changed` facts (`board-scene.ts:581,702`) so upcoming work doesn't flood Graph edges; hovering an upcoming node already reveals all its direct edges (§11.3).

## 6. Cost and order

1. **Protocol + `board-format.md` (Codex):** additive scene fields, tokens, signals, intents, and compiler tests.
2. **Server (Codex):** fix M8 worktree matching in `activity.ts`, feed M8 Tasks/cards into `compileBoardScene`, validate `featureIds`, cache Git facts on Task-only refreshes, emit board refresh on Task/card transitions.
3. **Web (Gemini):** dashed upcoming & line-1 decision markers in Tree + Graph (`BoardNodeContent`), inline approval/question/Merge/Rebase cards and L1 Upcoming section in the rail (reusing `m8-cards.ts` / `m8-tasks.ts`), pure state tests proving zero rect drift and L0 deduplication.
4. **Real Test (repo clone, `maxConcurrentTasks: 1`, live coordinator + workers):**
   - Dispatch Task #1 (features A + B) and dependent Task #2 (`dependsOn: [#1]`, feature B); verify #1 `active`, #2 dashed `upcoming` (absent from L0 Attention) in Tree and Graph with fixed rects.
   - Have #1 call `ask_question` (and optionally one `"ask"`-mode permission): answer/approve once in the Board rail; verify both A and B clear and #1 continues.
   - Merge #1 directly from the Board rail (confirming partial checks if needed): verify #1 lands, Board refreshes, and #2 shifts `upcoming` → `active`.
   - Dispatch one unscoped Task (`featureIds: []`) with a question: verify L0 shows it cleanly with no phantom node.

*(What would change my mind: if Git-fact caching in `http/board.ts` proves too complex, I would accept a lightweight separate Board overlay endpoint—never web-derived tokens—provided every renderer consumes the same pre-compiled tokens.)*

## Recommendation

1. Keep map rects immutable and ≤ 2 lines; execute **approvals, questions, Ready Merge, and Rebase & retest** directly in the docked L0/L1 Board rail via existing `cardId`/`candidateSha` endpoints, and link exception flows to `TaskPanel`.
2. Show `queued` and `waiting(dependency)` Tasks as **quiet dashed upcoming** indicators (declared scope labelled as inference), while fixing M8 worktree tracking in `activity.ts` so `active` and candidate-matched `ready` reflect real diffs.
3. Compile all new tokens, signals, salience, and intents in `BoardScene` (additive `version: 4`), shipping Tree and Graph together in order: **Protocol → Server → Web → Real Test**.

## Open for the person

1. **Merge confirmations on the Board:** should Ready Tasks with partial/unavailable/failed-acceptance checks confirm inline in the L1 Board rail, or open `TaskPanel` (Diff tab) automatically before confirming?
2. **Ready Tasks in L0 Attention:** should `ready` Tasks always appear in the L0 rail ("Ready to merge"), or only on the feature node / L1 until they go `base_behind` or `ready_overdue`?
