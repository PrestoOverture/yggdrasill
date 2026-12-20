# Board Format v4 (BoardScene)

Status: v1 decided 2026-11-26 (Claude, after independent proposals from Codex and Gemini; the user decided the three open questions). v1.1 2026-11-27: no approval layer (6.6). **v2 2026-11-27: tree map (M5)** — the user chose layout "A, a tree growing to the right" so the trunk and branches are readable at a glance. **v3 2026-11-29: real tree (M6)** — one row per feature, samples drawn as leaves on the map, trunk and branches centred (roundtable Claude/Codex/Gemini; the user decided O1 = wrap, O2 = centred). **v4 2026-11-30: relation Graph (M7)** — a second view, section 11; the tree is unchanged (roundtable; the user decided layout, arrow, unverified edges, Re-arrange). **M12 2026-12-06: Board mode** — an optional, additive M8 section (4.7); still `version: 4` (roundtable record `docs/m12-roundtable/`). This file is the contract between the scene compiler and every renderer. A renderer that needs something the scene does not say must change this file first.

## 1. Purpose and scope

The board is drawn by more than one renderer over time (the web app now, a desktop app later). All of them must show **the same map, the same words, the same signals and the same actions**. Those rules live in a platform-neutral **BoardScene** that renderers only draw.

- Target: **desktop only** (large screen, mouse + keyboard). No phone layout.
- **One primary map, auxiliary views.** The tree is the primary drawing; the relation Graph (section 11) is an auxiliary view that answers a question the tree cannot. Every view has its own stable positions; names, status tokens and selection are shared. "Only failures" / "only what changed" are **lenses**: they change salience, never positions. (Vision principle 7.)
- **A tree.** The map reads left to right: the **trunk** (one sentence: what this project is), the **branches** (3–6 areas, each a short name), the **features** (one row each, a short name), and the **leaves** (samples, one dot each). Someone who has never seen the project should get its shape from the trunk and branch names alone, without reading any leaf.
- The data model (`board.json`, `state.json`, `BoardView`) stays the source; BoardScene is a projection of it.

## 2. Pipeline

```
local Board ref (fallback board.json) + state.json + git + session activity
   → createBoardView()            (server: facts + statuses)
   → compileBoardScene(view, opts) (pure function, packages/protocol)
   → GET /api/projects/:id/board/scene                          (map + rail + branch + L1 details)
   → GET /api/projects/:id/board/scene/samples/:featureId/:sampleId   (L2 detail, on demand)
   → renderer draws; user actions are sent as BoardIntents
```

- `compileBoardScene` is pure and deterministic (same input → byte-identical JSON). It lives in `packages/protocol/src/board-scene.ts` with its zod schema, so any JS renderer can reuse it and a non-JS renderer can consume the endpoint.
- L2 needs file reads (test source) and run history, so the server builds it (`apps/server/src/board/scene-sample.ts`) and validates it with the protocol schema.
- Live updates: on the existing board WS notification the renderer refetches the scene.

## 3. Layout

### 3.1 Screen areas

The board screen has two fixed areas: **map** (left) and **rail** (right). The rail is always present at every level. Opening or closing a branch, L1 or L2 changes only the rail's content. **The map's position, scale and scroll offset never change when the level changes.** The rail width is the renderer's choice but must be constant across levels.

The board's header (counts, HEAD, last run, buttons) is described by `scene.hud`. The trunk sentence is `scene.map.trunk` and is drawn as the first line above the map (it is not in gu).

### 3.2 Map coordinates (tree)

- Unit: **gu**. Origin top-left, x right, y down. No pixels in the scene.
- Constants: `MAP_W = 30`, `ROW_H = 1.5`, `BRANCH_GAP = 0.5`, `NODE_H = 1.5`; trunk `x 0, w 2.6`; branch `x 4.6, w 4.8`; feature `x 11.4, w 5.6`; first sample column `x 17.75`, pitch `0.5`; `SAMPLE_COLS = 24`, so `SAMPLES_PER_ROW = 48`. The renderer picks one scale (24–38 px/gu, from the map width) and keeps it.
- Branches stack top to bottom in `board.branches` order, separated by `BRANCH_GAP`. **Unsorted** (`_unsorted`) comes last, only while it has a live feature. It keeps its rows like any branch until it empties; then it disappears and its `rowSpans` entry resets (nothing is below it, so only the trunk re-centres).
- **Rows.** A feature with `place` p occupies `span[p]` rows; the row of place p starts at `branchTop + ROW_H * sum(span[0..p-1])`. `span` comes from `board.rowSpans` (6.8) and is never less than `1 + floor(maxSamplePlace / 48)` for the feature there; an unoccupied place has the span kept for it. Branch height = `ROW_H * sum(span)`, at least one row.
- **Feature** rect: `{x: 11.4, y: rowTop, w: 5.6, h: NODE_H}` (always its first row). Feature rects are the only strictly fixed nodes besides samples.
- **Branch** rect: `h: NODE_H`, vertically centred on the branch's band. **Trunk** rect: `h: NODE_H`, centred on the whole tree.
- **Sample** point: with `i = place % 48`, `row = floor(place / 48)`: `x = 17.75 + 0.5 * floor(i / 2)`, `y = rowTop + ROW_H * row + ROW_H / 2 + (i even ? -0.3 : +0.3)`.
- **Twigs** (`features[].twigs`): each segment is `{from: {x, y}, to: {x, y}}`. Horizontal segments go in sample row order through each occupied row's centre, from `x 17.25` to the last used column. If samples occupy an extra row, the last segment runs vertically at `x 17.25` from the feature's first row centre to the last occupied row centre.
- **Edges** (`map.edges`): trunk→branch and branch→feature, `from`/`to` anchors on the right-middle and left-middle of the rects. Every renderer draws the cubic `C (mx, y1), (mx, y2)` with `mx = (x1 + x2) / 2`.
- `map.bounds = {x: 0, y: 0, w: 30, h: total height}`, with a minimum height of `NODE_H` for a board with only the trunk. If it is taller than the area, the map scrolls vertically; never horizontally.
- Empty places are not drawn. `map.freePlaces` lists every unoccupied place `0..span.length` of each branch (retained gaps plus the next place), with the feature rect at that row; used as drop targets. The next place uses the first unallocated row and does not add to the bounds until a feature moves there. No coordinates are ever shown.

### 3.3 Stability rules

1. Within a branch a feature's place changes only through the human `move_feature` intent; a sample's place never changes (6.9). Agents never set either.
2. A new feature, or one an agent moves to another branch, takes `max(live place) + 1` in that branch (0 if none), reusing a retained tail row if there is one. A new sample takes `max(live place) + 1`.
3. Removing a feature or sample leaves a gap; everything else keeps its position. Spans never shrink: removing or moving out the last feature, or the samples of a wrapped feature, pulls nothing up.
4. Rows move down (whole, with their samples) only when a branch above or the same branch above gains rows: a new place, or a feature crossing 48 samples. Branch nodes and the trunk re-centre only when such a row count changes. Agents append new branches before Unsorted; only the human reorders branches. `remove_branch` (empty branches only) may lift the branches below.
5. Selection, lens, zoom level, status and salience never change a coordinate.
6. Legacy boards (v1 `slot`, no branches): every feature goes to Unsorted, in legacy row-major slot order, then by id. The `slot` field is stripped on the next board write.

## 4. Levels and content budgets

### 4.1 HUD (always)

`hud.counts` contains `failed, stale, untested, passed, changed, active`. Renderers emphasise a non-zero `failed` count.
`hud.head`, `hud.lastRun` (commit, time, result count, exit/timeout/error), `hud.running` (bool).
`hud.coverageGap`: number of tracked files not covered by any feature's paths (see 6.4).
`hud.intents` contains `run_tests`, `mark_seen`, and `draft_board`, each with its availability.

`hud.boardSync?` mirrors `BoardView.boardSync` and carries `{state, branch, refSha?, refRev?, branchRev?, pendingRevs?}`. Its actions are in `hud.boardSyncIntents?` (`BoardSyncIntent[]`). The branch is the Git branch. Older scenes may omit both fields.

- `in_sync` needs no badge or action.
- `pending` gives the number of local revisions waiting to land. Show “Board edits pending merge” and “Commit to <branch>”. Merge includes the snapshot checked with that Task, leaving any later edits pending.
- `diverged` shows “Board diverged · Compare”. Show the local and tracked revisions, including equal numbers when their files differ. A deleted branch Board has revision 0 and an unreadable revision is omitted. Offer “Keep Board edits”, “Use the branch version” and a prompt to ask the coordinator to reconcile. Both choices preserve both histories. Keeping local edits leaves publication pending.

Ready entries can include `boardRefSha` and `boardRev` for the checked Board. When a public test binding or mapped paths differ from the frozen acceptance binding, `frozenBindingRev` on the Ready entry and L2 sample gives N for “Checked with frozen binding (rev N)”. Private test names and source stay off the scene.

While Verify holds the repository lock, `hud.runningVerify` carries `{id, startedAt, featureId, sampleId, head, baseSha}`. `hud.running` is true and `run_tests` is disabled in the HUD and feature rail. Idle scenes omit `hud.runningVerify`.

### 4.2 Map nodes

**Trunk** (`map.trunk` sentence above the map, `map.trunkNode {rect, status, salience, intents}`): the node shows the project name (from the renderer, not the scene) and offers `zoom_to_map`. Its status is the worst live feature status and its salience is the highest live feature salience. With no features, status is `untested` and salience is `normal`.

**Branch node** (`map.branches[]`): `name` (≤ 8 CJK chars or ≤ 24 Latin chars; the compiler ellipsizes), `statusLine` (feature count plus the non-zero worst counts in failed > stale > untested order), `status`, `salience` (max of its features), `sampleCount`, intents `zoom_to_branch`.

For current views with command information, when any feature is verified the branch status line appends its verified feature count and any passing, unverified feature count. Older standalone views without command information retain legacy sample totals and status labels.

**Feature node** (`map.features[]`, formerly `leaves`), at most two lines: line 1 `name` (`shortName`, else `title`; ≤ 6 CJK or ≤ 20 Latin chars) + status token; line 2 `signal`, the single highest-priority dynamic signal or `null`: `failed_since_seen` > `active` > `changed_since_seen` (`+N commits`). Also `sampleCount`, `twigs`, and `samples`.

**Sample leaf** (`features[].samples[]`): `{sampleId, place, point, status, salience, intents: [zoom_to_sample]}`, in place order. Text, reasons and the accessible name come from `rail.features[].samples` by the id pair.

Sample salience: `urgent` if failed; else `changed` if its status changed since last seen; else `quiet` if it passed and something on the board is `urgent`, `active` or `changed`; else `normal`.

**Edge** (`map.edges[]`): `{from, to, kind: "trunk_branch" | "branch_feature", branchId, featureId?, weightClass, status, salience}`. `weightClass` from the live descendant sample count: 1 (≤ 7), 2 (8–19), 3 (20–39), 4 (≥ 40). Status and salience are those of the child node.

**M8 markers** (M12, only with M8 input, 4.7): `map.features[].markers` and `graph.nodes[].markers` = `{needsYou?: {count, text}, upcoming?: {count, text}}`. `needsYou` counts the pending decisions and Ready Tasks linked to the feature and is drawn as one small glyph inside the rect; `upcoming` counts its planned Tasks and is drawn as a quiet dashed marker, with details on hover or focus. `text` is the tooltip; the count is not drawn on the map. Markers never move or resize a rect, and nodes stay signal-only: no buttons, inputs or popovers inside them. Clicking the node selects it as today.

Never on the map: paths, layer labels, test names, coordinates, full sentences (beyond tooltips).

### 4.3 Rail at L0 — "needs your attention"

Each item links to its feature or sample. Entries appear in this order.

1. Failed samples.
2. Forced-Merge concerns (`acceptance_overridden`, M11).
3. Pending decisions (`pending_decision`, M12, only with M8 input): one item per pending approval or question card, `{code, cardId, featureIds, text, intent}`. `text` is one line, "Task #3 · …" or "Coordinator · …". The renderer shows the matching `m8.decisions[]` entry inline (approval options; question with a short answer field). `intent` zooms to the first linked feature, or is `zoom_to_map` when `featureIds` is empty. An unscoped decision appears only here, never on a node.
4. Features where an agent is working now.
5. Features changed since last seen (with commit count).

Below the list, when `m8.ready` is not empty, a separate calm group titled `m8.titles.readyToMerge` lists each Ready Task once (4.7), with base-behind and overdue as context. Ready Tasks are never attention items.

Show “No decisions pending” whenever no approval, question or Ready Merge waits, even with outstanding problems. Use `m8.decisionSummary` for the factual line and keep the last-run line available.

### 4.4 Rail at branch level — one branch

Branch name, `summary` (one sentence, if any), `statusLine`, then each leaf in place order: name, status token, and one short line (its signal, else the primary reason, else nothing), each linking to `zoom_to_feature`.

### 4.5 Rail at L1 — one feature

Sections appear in this order.

1. Title, status token, branch name (link back to the branch), `summary`, sample counts with the primary reason, plain-language `statusSentence`, and feature intents (`ask_agent`, `run_tests`).
2. **Since you last looked** shows up to 5 commits touching this feature, a count of the rest, and any sample status changes (`before → now`, from the seen snapshot, 6.5).
3. **Working now** lists sessions active here, when present.
4. **Expected behaviours** shows up to 8 items from the intent layer, with the rest collapsed.
5. **Samples** shows text, input → output if present, a status token, and a one-line reason or failure summary. Up to 8 are visible, with the rest collapsed.
6. **Paths** shows a count and is collapsed by default.

With M8 input (4.7), two sections come first, right after the title block, when present:

- **Waiting for you** (`rail.features[].waitingForYou = {title, items}`): `{kind: "decision", cardId, alsoAffects}` refers to `m8.decisions[]`; `{kind: "ready", workItemId, alsoAffects}` refers to `m8.ready[]`. Decisions come first, in conversation order, then Ready Tasks by number. `alsoAffects` lists the decision's other linked feature IDs, shown after `m8.titles.alsoAffects`. Approvals show their options; questions show a short answer field; a Ready Task shows candidate SHA, diff stat, review verdict, check and acceptance counts, its required confirmations inline, and the Diff link next to them.
- **Coming up** (`rail.features[].comingUp = {title, items: {workItemId}[]}`) refers to `m8.upcoming[]`: Task number, title, state, blocker and `dependsOnNumbers`, with the scope labelled planned.

### 4.6 Rail at L2 — one sample (`/scene/samples/...`)

Back link to the feature, sample text, input → output, layer token + who bound it, status token with **all** reasons in plain sentences, full failure message (if failed), **test source** (the `test(...)` block located by the same AST walk as `bodyHash`, with file, line range and the commit it was read at; "source not found" stated explicitly), **history** (last 5 runs that contain this test: commit, time, result, duration), and the `ask_agent` intent anchored on this sample.

L2 carries `verifyIntent` with code `verify_sample`. It reports whether the server can start Verify with the default base for this selection. Its disabled reason comes from the server's preflight. L2 also carries optional `runningVerify` with the same shape as the HUD record. Use its feature and sample IDs to identify the running selection and its commits to display “Verifying @head against @base…”.

### 4.7 M8 section (Board mode, M12)

`BoardSceneOptions.m8` is an optional M8 snapshot. Without it, the scene has no `m8` field and is byte-identical to the goldens. With it, `scene.m8` is:

- `revision` — the M8 revision the snapshot was read at. Clients drop a scene or section older than the revision they hold, or built on a different base scene.
- `titles` — `needsYou, readyToMerge, waitingForYou, comingUp, alsoAffects, upcomingMarker, projectWide?`. The compiler supplies `projectWide` in the Board language for L0 chips with empty `featureIds`.
- `decisions[]` — one per pending approval or question card ID, in conversation order: `{cardId, featureIds, text, task?, kind}` plus, for `approval`, `title` and `options[] {optionId, name, kind, intent: resolve_approval}`, and for `question`, `question` and `intent: answer_question`. `task = {workItemId, number, label, title, openIntent: open_task}` when the card belongs to a Task.
- `ready[]` — one per Ready Task, by number: the Task fields above plus `featureIds, candidateSha, diffStat, diffFlags?, reviewVerdict? {code, text, summary}, checks {code: passed | partial | unavailable, text, counts?, hostCheckPassed?}, acceptance? {outcome, counts, text}` (the candidate's run: outcome and counts only, never package IDs, test names or details), `baseBehind? {commits, text}, overdue? {since, text}, requiredConfirmations[] {flag, text}, mergeIntent: merge_task, diffIntent: open_task (Diff tab)`.
- `upcoming[]` — `queued` Tasks and `waiting` Tasks with reason `dependency` that declare at least one Board feature, by number: the Task fields plus `featureIds` (declared only), `scope {code: "planned", text}`, `state {code, text}`, `blocker? {workItemId, taskNumber, state, text}`, `dependsOnNumbers`.

With work status enabled the following fields are also available.

- `filterFeatureIds` lists distinct active feature IDs in tree order for `working`, `planned`, `merged`, `problems` and `verified`. Each list length equals its `filterCounts` entry. Highlight exactly the IDs in the selected list. Filters may overlap.
- Feature `scope?` on map nodes and L1 records agreed work before dispatch. Planned includes queued and dependency-waiting work plus unfinished scope, even without Tasks. Partial stays Planned. Deferred stays grey and outside the filters.
- `merged[]` and `touched[]` each carry `{featureId, task}`. Both require a landed candidate in HEAD history with actual path overlap. Merged additionally requires a complete declaration naming that candidate SHA or a passing bound behaviour sample on it. Touched is the remaining overlap. Use `mergedTasks.length` for the separate L0 Task total and each Task’s `openIntent` for its link.
- `problems[]` carries `{kind, featureIds, task?, text?}` for `failure`, `acceptance`, `failed_task`, `parked_task`, `runner_error` and `report_problem`. Show empty ID lists project-wide. Multiple causes for one feature count once. Stale alone is separate.
- `decisionSummary? {text, failedTasks, planned, untested, untestedFeatureIds}` appears only with no pending decision or Ready Merge. Link the factual counts to failed Task references in problems, planned filter IDs and untested IDs respectively.
- `hud.counts.passed_verified` and the Verified filter count features with one or more samples, all verified by fresh qualifying hidden acceptance. L1 retains sample counts. `hud.verifiedReason` (also `m8.verifiedReason`) explains zero using the latest known acceptance readiness or the proof requirement.
- `hud.checkHealth? {state, text, kind?}` reports `not_set_up`, `runner_error` (including timeout), or `report_problem` with kind `missing | empty | invalid | unmatched`. Healthy checks omit it. A candidate issue can supply `m8.checkHealth` when the base has no issue. `ready[].checks.reportProblem?` and `hud.lastRun.reportProblem?` carry the same kind and plain explanation. Offer coordinator configuration or repair from L0.
- `hud.unboundTests` lists unmatched public identities `{file, name}`. L1 `unboundTests` lists possible matches by path or file suffix. Label these “Unbound test” and offer coordinator binding. Ambiguous ownership never assigns a result. `hud.unscopedFailures` lists unmatched HEAD failures without a unique zero-sample owner.

Linking. A decision or Ready Task links to the Task's declared `featureIds` plus the IDs the server observed for it (live activity, candidate diff), deduplicated, limited to features on the Board, in tree order. A coordinator question, or a Task with no linked feature, has empty `featureIds` and appears in L0 only. Coordinator approvals are included. A blocked review can link them to a Task. A card resolved anywhere disappears on the next compile.

Confirmations. `requiredConfirmations` mirrors the Merge route, in its order: `confirmAcceptanceFailed` (the server's acceptance decision for the candidate), `confirmChecksUnavailable`, `confirmPartialChecks` (unless a host check passed on this candidate). `mergeIntent.params` already carries each listed flag, so the renderer shows every confirmation inline and sends the intent only after the person accepts them. Merge during `reviewing`, Rebase & retest, stalled, failed, rework, cancel, discard and host checks are not Board actions; the Task's `openIntent` points to the Task panel.

Compiling. `compileBoardScene(view, {m8})` equals `applyBoardSceneM8(base, compileBoardSceneM8(base, m8, view.language))` with `base = compileBoardScene(view)`. A Task-only refresh reuses the cached base scene and runs only these two pure functions; `applyBoardSceneM8` adds the markers, `needs_you` salience, `pending_decision` items and L1 references, and refuses a scene that already has an M8 section.

## 5. Semantic tokens

Scenes carry **codes plus display text**; renderers map codes to visuals. Renderers never derive a token themselves.

### 5.0 Language

`board.language` (BCP 47, default `en`) is the language of the board's content. Agents write the trunk, branch names and summaries, feature titles, short names, summaries, behaviours and sample texts in it. The compiler uses Chinese for its status lines, reasons, status sentences, empty-rail message, section titles and M8 text (4.7) when the language is `zh` or starts with `zh-`. It uses English for other languages. Renderers supply their own interface text, such as buttons and header labels.

### 5.1 Status (sample, feature, branch)

| Code | Meaning | Required visual properties |
|---|---|---|
| `failed` | failed on HEAD | danger hue, cross symbol |
| `passed_unfalsified` | passed on HEAD without independent acceptance proof | positive hue, **hollow** tick, label "passed · unverified"; never solid |
| `stale` | result may not hold for HEAD | warning hue, clock symbol, always with reasons |
| `untested` | no bound test or no result | neutral, hollow circle, with reason |
| `passed_verified` | passed with independent proof (see below) | positive hue, **solid** tick |

Feature colour follows HEAD evidence. Failed is red, stale or a concern amber, missing evidence grey, and passes hollow or solid green. Deferred features are grey. A feature without samples is grey with reason `no_samples`, except when a failing HEAD test lies under paths only it owns, which makes it red. A Task failure alone changes Problems, never HEAD colour. Branch status uses the worst feature status.

**What each status promises the person (definitions, the person 2026-12-04; revisable).** Rules for earning a status follow from these, not the other way round.
- `failed` (red): in the latest run that applies to the current code, this behaviour's test **failed**. Something needs fixing.
- `stale` (yellow): there was a result, but code or test changed since, so the result **may no longer hold**. Needs a re-run.
- `untested` (hollow ring): **no test, or no result yet**.
- `passed_unfalsified` (hollow green): the test **passes** on the current code, but nothing independent shows it really tests this behaviour (for example only the implementer's own tests, or an expired proof).
- `passed_verified` (solid green): passes **and has independent proof**. A test written and hidden by the question-setter before the work fails without this change and passes with it, and nothing has touched it since. Promise: "this behaviour really exists and this change brought it". Claude's reading, open to the person: it guards against drift (tests and code wrong the same way), not against an implementer deliberately forging results.
- Revert evidence is reference only. A fresh pass backed only by a revert check is `passed_unfalsified`.
- **Structure-only `new` tests (the person, 2026-12-06): allowed with a condition.** A pure refactor has no new behaviour, so its package may prove a sample with structural `new` tests (for example: the function now lives in a new file and the old file no longer defines it). Such a test is marked `check: "structure"` in its result line. It earns `passed_verified` only when the same package run on the candidate also has at least one `keep` test and every `keep` test passes; otherwise the sample stays `passed_unfalsified`. L2 names the proof "structure". Structural tests alone, without passing `keep` behaviour tests, never earn solid green.
- Forced-Land concern (amber, M11): a forced Land left a doubt here. **This may have a problem; come and look.** It is not a test status and does not change the sample's status.

**Sample dots** (10–12 px): colour and shape carry status only; shape alone must distinguish all four. `failed` = cross (largest); `stale` = triangle; `untested` = small plain hollow ring; `passed_unfalsified` = hollow ring with a tick, never filled. Connectors and twigs are neutral, never branch-coloured; width carries `weightClass` (renderer px: 1.5 / 2.5 / 4 / 6). Selection is an outline, distinct from status.

### 5.2 Reasons

Stale: `test_changed_since_binding` (bodyHash differs from bound hash), `test_changed_since_run` (test body differs between run commit and HEAD), `feature_code_changed_since_run` (feature paths changed between run commit and HEAD), `run_had_uncommitted_changes` (dirty files in this feature or the test file, or run-wide dirty without a file list).
Untested: `no_test_bound`, `not_in_last_run`, `skipped`, `no_run_yet`.
A sample may have several reasons; all are listed in L1/L2, the first one is `primaryReason`. Each reason has a fixed sentence per language (table in `board-scene.ts`).

### 5.3 Layers (knowledge layer of a behaviour or sample)

| Code | Who may write | Visual |
|---|---|---|
| `intent` | human or agent | plain |
| `fact` | scripts only | solid rail + "fact" mark |
| `inference` | agent | **no label** (the default; faint dotted rail at most) |
| `hypothesis` | agent or human | dashed rail + "unverified" label |
| `verdict` | human only | strong rail + "decided by human" mark |

Only non-default layers get a visible label. Agents cannot write or remove `fact` or `verdict` entries.

### 5.4 Salience (attention)

`urgent` (failed) > `active` (agent working, may pulse with reduced motion respected) > `changed` (feature or sample status changed since last seen) > `normal` > `quiet`. The highest applicable salience wins for each feature. Unchanged, passing features and samples are `quiet` only when something on the board is `urgent`, `active`, or `changed`. A branch node's salience is the highest of its features, or `normal` for an empty branch.

`needs_you` (M12, only with M8 input) ranks between `changed` and `normal`: a feature with a pending decision or Ready Task whose salience would be `normal` or `quiet` becomes `needs_you`. It never raises a feature to `urgent`, never outranks a higher salience, and never makes other features `quiet`. Branch, trunk and edge salience follow their features as above. Samples keep their own salience. Upcoming work changes no salience.

Lenses (renderer-side filter of salience only): `all` (default), `attention` (only urgent/active/changed/needs_you keep their salience, rest quiet). Positions never change under a lens.

## 6. Board data

### 6.1 Intent layer
Agent-written intents and features take effect immediately. Stored `proposed` and `confirmed` fields are legacy, ignored on read, and stripped on the next successful board write.

### 6.2 Agent writes
MCP board tools can write and re-layer items within `intent`, `inference`, and `hypothesis`.

- `remove_item {featureId, itemId, kind?}` removes a behaviour or sample. `kind` (`behaviour` | `sample`) is required only when a behaviour and a sample of that feature share the id; without it that case returns 400 naming both. A `fact` or `verdict` item returns 400.
- `remove_feature {featureId}` removes a feature and leaves a gap. A feature containing `fact` or `verdict` items returns 400.
- `set_board_meta {trunk?, language?, coverageIgnore?}` sets the trunk sentence, the board language and the coverage-ignore pathspecs (validated like feature paths).
- `upsert_branch {branchId, name, summary?}` creates (appended at the bottom) or renames a branch. `remove_branch {branchId}` removes an **empty** branch; a non-empty one returns 400.
- `upsert_feature` gains `branchId?` and `shortName?`. An unknown `branchId` returns 400. Changing `branchId` moves the feature to the end of the new branch (3.3).
- All of these are standalone tools and `apply_board_changes` ops, with the same `expectedRev` and conflict rules as other board writes. A batch supplies one revision for the whole change.
- `get_board({ detail?: "summary" | "full", featureId?, featureIds? })` returns the revision, test settings, `trunk`, `language`, `branches`, features, relations, `coverageIgnore`, and `coverageGap`. Start with `detail: "summary"`, then fetch the features you plan to change with `featureIds` and the default `"full"` detail. The optional filters are mutually exclusive. `featureIds` must be non-empty and unique, and unknown IDs return a 404 naming the missing IDs.
- Both detail levels include each feature's identity, placement, paths, and status. Summary adds optional `junitPath` and `testTimeoutSec` to the board fields and returns `behaviourCount`, `sampleCounts` per status, and `attentionSamples` with IDs, statuses and reasons for all samples other than fresh passes.

### 6.3 Stale/untested reasons
`createBoardView` computes each condition and returns them as `reasons` on `SampleView`.

### 6.4 Coverage gap
The gap counts tracked files (`git ls-files`) outside all feature paths, excluding `.yggdrasill/`, lockfiles, and `board.coverageIgnore` pathspecs. Files that belong to no user-visible feature (docs, config, tooling) go in `coverageIgnore`, not into an unrelated feature's paths — mapping them into a feature makes doc-only commits stale that feature. The HUD shows the count. MCP `get_board` returns `coverageGap { count, paths }` with up to 20 paths.

### 6.5 Seen snapshot
`mark_seen` also stores each sample's status at that moment (`state.lastSeen.sampleStatuses`). The scene's "before → now" compares against it. Older states without it show no status changes.

### 6.6 Tree data
`board.json` gains `trunk?: string`, `language?: string`, `branches: {id, name, summary?}[]` (order = top to bottom; default `[]`), and per feature `branchId?: string`, `shortName?: string`, `place?: number`. `place` is assigned by the server (3.3), never by an agent.

### 6.7 Parameterised tests
A sample may bind a parameterised test (`test.each` / `it.each`) by its **template** name (e.g. `"parses %s"`, `"adds $a + $b"`). The binding is verified against the template found by the AST walk. A JUnit result matches the binding when its name matches the template with each placeholder (`%s %d %i %f %j %o %p %#`, `$name`, `$obj.path`) standing for any text, and the enclosing describe titles match exactly. The sample's result aggregates every matching case: any failed → failed; else any passed → passed; else skipped.

### 6.8 Row spans
`board.rowSpans?: Record<branchId, int[]>` includes `_unsorted`. The server alone assigns `rowSpans[b][p]`, the number of rows allocated to place p of branch b, at least 1. On read, missing or invalid values derive as `max(1, 1 + floor(maxSamplePlace / 48))` for occupied places and 1 for gaps before the last occupied or retained place. Invalid trailing entries without a live feature or valid span are discarded. The next board write derives spans from the pre-edit board and persists them with the edits. After every write, each occupied place's span is raised as needed and the array grows to cover the highest place. A removed branch loses its entry. Swapping two features keeps each place's span at the larger of what it had and what its new feature needs.

### 6.9 Sample place
`sample.place?: int ≥ 0` in `board.json`, per feature, assigned by the server, never by an agent or client. Reading a board where samples lack a valid place (missing, or a duplicate within the feature) derives places: valid unique places are kept, the rest are assigned in array order after the highest place; a feature without any gets the array index. The next board write persists them, before applying its edits. A new sample takes `max(live place) + 1` (0 if none). Updating, re-layering, binding a sample, or moving its feature keeps the place; removing a sample leaves a gap and moves nothing else.

### 6.10 Relations (M7, roundtable 2026-11-30)
`board.relations?: Relation[]` in `board.json`: `{featureId, reliesOn, text, evidence}`. It means "`featureId` relies on `reliesOn`: if `reliesOn` changes or fails, check `featureId`". One kind. At most one relation per ordered pair; both directions may exist; a feature never relies on itself. The stored fields say nothing about how an arrow is drawn.

- Written by agents; the layer is always `inference`. It takes effect immediately (principle 8). Never derived from imports or co-change.
- `text`: one sentence in the board language naming the behaviour at stake (1–120 characters after trimming, single line).
- `evidence`: 1–3 `{path, quote}`. `path` is a repo-relative tracked regular file (no symlink, no escape, at most 1 MiB). `quote` is copied verbatim from it: at most 200 characters, single line, at least 8 non-whitespace characters. On write every quote must occur in the working-tree file, otherwise 400 naming the path.
- **Freshness** is computed by `createBoardView`, never stored: each evidence item is `found: boolean` (the quote still occurs verbatim in that tracked working-tree file); a relation is `verified` only when all are found. A missing or unreadable file is `found: false`, never an error for the whole board. An unverified relation is a hypothesis (5.3) until every quote is found again, either because the files match again or because an agent rewrote the relation. `remove_relation` on an absent pair returns 404.
- `remove_feature` removes every relation with that endpoint in the same write. Branch moves, renames and path changes leave relations alone. On read, a relation whose endpoint does not exist, a self-relation, and a duplicate pair after the first are ignored and dropped on the next write.
- MCP: `upsert_relation {featureId, reliesOn, text, evidence}` (replaces that ordered pair) and `remove_relation {featureId, reliesOn}`, as standalone tools and `apply_board_changes` ops, with the same `expectedRev` and conflict rules. A feature-filtered `get_board` returns every relation incident to any selected feature. Full reads include `verified` and evidence with each item's `found`. Summary reads include `featureId`, `reliesOn`, `text`, and `verified` for every relation, with evidence for unverified relations.

## 7. Intents

Renderers send intents; they never call REST directly from UI code. Each scene node lists its available intents with `enabled` and `disabledReason`.

| Intent | Params | Server call |
|---|---|---|
| `zoom_to_map` / `zoom_to_branch` / `zoom_to_feature` / `zoom_to_sample` / `zoom_out` | ids | none (renderer state) |
| `set_lens` | `all` \| `attention` | none |
| `set_view` | `tree` \| `graph` | none (renderer state) |
| `rearrange_graph` | expectedRev | `POST …/board/graph/rearrange` `{expectedRev}` (human only, 11.2) |
| `commit_board` | branch, expectedHead, expectedRefSha, expectedRev | `POST …/board/commit` with those params |
| `keep_board` / `use_branch` | same plus `choice` equal to the intent code | `POST …/board/resolve` with those params |
| `run_tests` | — | `POST …/board/test-run` |
| `verify_sample` | featureId, sampleId | `POST …/board/verify` `{featureId, sampleId}` |
| `mark_seen` | — | `POST …/board/seen` |
| `draft_board` | profileId | `POST …/board/draft` |
| `move_feature` | featureId, branchId, place, expectedRev | `POST …/features/:id/move` `{branchId, place, expectedRev}`; targets are occupied places or `map.freePlaces`. An occupied target swaps the two features. |
| `ask_agent` | anchor `{featureId, sampleId?}` | opens chat with the anchor attached |
| `resolve_approval` | cardId, optionId | `POST …/conversation/cards/:cardId/approval` `{optionId}` (M12) |
| `answer_question` | cardId | `POST …/conversation/cards/:cardId/answer` `{text}`; the person types the text (M12) |
| `merge_task` | workItemId, candidateSha, `confirmAcceptanceFailed?`, `confirmChecksUnavailable?`, `confirmPartialChecks?` | `POST …/tasks/:workItemId/land` with the same body minus `workItemId` (M12) |
| `open_task` | workItemId, `tab?: "diff"` | none (opens the Task panel) |

Board sync requests send the exact intent params. A 200 returns BoardSync and triggers a Board refresh. On a 409 show the error and any blocking `paths`, refresh the scene and ask again.

M8 intents are never keyed by a feature, and their params are strict.

`zoom_out` goes L2 → L1 → branch (the feature's branch) → map. Gestures, shortcuts and menus are renderer-specific; every intent must be reachable by mouse and by keyboard. On a 409 the renderer shows the returned state and asks again.

## 8. Conformance

- **Golden scenes** live in `packages/protocol/fixtures/board-scene/<name>/{view.json, scene.json}`: `calm` (all passing), `stale-reasons` (each stale reason once; legacy v1 input → all Unsorted), `failed` (a failure and legacy input flags), `busy` (two active features, changes since last seen, a coverage gap), `twelve` (12 features in 4 branches), `tree` (a gap from a removed feature, a feature with an unknown branch → Unsorted, `language: "zh-CN"`), `relations` (section 11: every routing case, a mutual pair, a hub above the incident cap, an edge outside the overview, an unverified relation, a failed feature others rely on), and `dense` (a feature with more than 48 samples whose late sample failed, a removed tail feature that keeps its row). `compileBoardScene(view)` must equal `scene.json` exactly. `m8/` holds `snapshot.json` and `scene.json` = `compileBoardScene(failed view, {m8: snapshot})`: a multi-feature approval and question on one Task, an unscoped coordinator question, a resolved card and a coordinator shell approval (both dropped), a Ready Task with partial checks, base-behind and overdue, an unscoped Ready Task with Merge disabled, and queued and dependency-waiting upcoming Tasks.
- **Renderer checks** (each renderer, against the golden scenes): feature rects, branch and trunk rects and sample points identical (in gu) at map, branch, L1 and L2 levels and under every lens; every scene sample is drawn; feature nodes render at most two lines; no layer label for `inference`; every stale sample shows a reason; every interactive control emits the intent listed in the scene.
- Renderers may add their own visual regression tests; cross-renderer pixel diffs are not required.

## 9. Not in the format

Colours, fonts, sizes in px, radii, shadows, animation timing, CSS class names, input bindings, scroll/drag transient state, and the app shell around the board (project picker, Chat ⇄ Board toggle, session grid).

## 10. Deferred

Dragging Graph nodes, script-found relation candidates, multi-hop impact, editing relations in the UI, relations between samples, branch reordering UI, more than two tree levels, other leaf sizes, retired tombstones, semantic change summaries beyond sample status ("before → changed → now → open"), falsification (`passed_verified`), UI previews, three-option choices ("上中下三策") for unresolved agent questions, and translated renderer chrome.

## 11. Relation Graph

**Question:** "If this feature changes or fails, what else should I check, and why?" The Graph draws `board.relations` (6.10) and nothing else: no imports, no co-change, no branch nodes, no sample dots. Every live feature is drawn, with or without relations.

### 11.1 Coordinates

Unit gu, same scale rule as the tree (3.2). A lattice of 5 columns: `CELL_W = 6`, `CELL_H = 3`, node `w 4.6, h 1.5` at `x = 6 * col, y = 3 * row`. Column gutter `g` is `x` from `6g + 4.6` to `6g + 6` (g = 0..4; gutter 4 is the right margin). Row gutter `r` is `y` from `3r + 1.5` to `3r + 3`. `graph.bounds = {x: 0, y: 0, w: 30, h: 3 * rows}`, `rows = max row + 1`, at least 1. Taller than the area scrolls vertically, never horizontally.

### 11.2 Positions

- `board.graphPlaces?: Record<featureId, {col, row}>` (col 0..4, row 0..199), assigned by the server only. Never set by agents.
- **Arrange** (deterministic, integer cost, no library): place N features on a `5 × ceil((N + 2) / 5)` lattice, minimising `10 * sum of Manhattan distance over relations + 3 * sum over same-branch pairs`. Starts from tree order (branch order, then place, row-major) and never ends worse than it. Unverified relations count. A mutual pair counts twice.
- **When.** Without stored `graphPlaces`: a board with no relation is shown in tree order and nothing is stored; the first write that leaves at least one relation arranges everything from the board as it is after that write and stores it. Read and write derive the same positions for the same board.
- With stored `graphPlaces`: every stored feature keeps its cell. A feature without a valid cell (new, or invalid/duplicate in the file: the first feature in board order keeps a duplicate) takes, in id order, the free cell of the used rows plus one further row with the lowest added cost, ties row-major. Removing a feature frees its cell and moves nothing. Adding, changing, removing or unverifying relations, branch moves, renames, status and selection move nothing. Removing the last relation keeps the stored cells. The entry of a removed feature is dropped by that write.
- **Re-arrange**: the human intent `rearrange_graph` runs Arrange over the current board and replaces all cells. The renderer asks for confirmation first. Disabled with a reason when there is no relation. Agents have no tool for it.
- A board with more than 1,000 features overflows the stored rows: a fresh arrangement is tree order, and the overflow cells are derived on read and may move.

### 11.3 Edges

- `graph.edges[]`, one per relation, drawn from `reliesOn` to `featureId`: **the arrow points at the feature to check** when its tail changes or fails. One kind, one arrowhead.
- **Overview** edges are chosen greedily: cross-branch first, then `(from, to)`; an edge is taken while fewer than `min(24, N)` are taken and both endpoints have fewer than 4. A first pass takes only edges with an endpoint that has none yet (so a related feature does not look isolated), a second pass takes the rest. Status, salience and verification never influence the choice, so an edge that becomes unverified stays where it is, dashed. Other edges have `overview: false` and, apart from `checkNext` edges under Attention (11.5), are drawn only while one of their endpoints is selected, hovered or keyboard-focused; then **all** direct edges of that feature are drawn.
- **Routes** are computed over all relations, so selection never changes a route. `points[]` is a polyline of horizontal and vertical segments; renderers round the corners and draw a background-coloured casing so crossings stay readable. For A at `(c1, r1)` to B at `(c2, r2)`:
  1. Same column, adjacent rows: one vertical segment between the facing bottom and top sides.
  2. Same column, further apart: A's right side → column gutter `c1` → B's right side.
  3. Adjacent columns: A's facing side → column gutter `min(c1, c2)` → B's facing side.
  4. Further columns: A's facing side → the column gutter beside A → row gutter `r1` (`r1 - 1` if `r2 < r1`) → the column gutter beside B → B's facing side.
- **Lanes.** In each gutter the k edges that run along it get distinct lanes, offset `((i + 0.5) / k - 0.5) * 0.7 * gutter size` from its centre.
- **Ports.** For one column gutter and one row, the right side of the left node and the left side of the right node share one set of slots: the k distinct edges attached to either side get distinct `y = node centre + ((i + 0.5) / k - 0.5) * 0.7 * 1.5`; an edge joining the two directly has the same slot at both ends, so it is straight. Case 1 edges share `x` slots the same way over the node width.
- Lane and slot order is a fixed geometric order of the compiler's choice with `(from, to)` as the final tie. Consequence, which tests assert: no segment enters a node rect other than at its own endpoint's side, and no two edges share a collinear overlapping segment.
- `verified: false` edges are dashed and faint; they stay on the canvas.
- The renderer says how many relations the overview shows out of how many. Edge text is never drawn on the map by default. It appears on edge hover/focus, and in the rail.

### 11.4 Nodes

`graph.nodes[]`: `{featureId, cell: {col, row}, rect, branchName, checkNext}`. Name, status, signal, salience and intents come from `map.features` by id. At most two lines: name + status token; then the signal, else the branch name.

### 11.5 Attention

- `checkNext` on a node: it relies on a feature that is `failed` or `changed` since last seen, through any relation; `checkNext` on an edge: its tail is such a feature. They never change a node's own status, salience or text.
- Lens `all`: salience as in the tree; edges are neutral. Lens `attention`: nodes and edges with `checkNext` are `normal` too; other edges are quiet; `checkNext` edges outside the overview are drawn as well, so a highlighted feature always shows why.
- Focus (a selected feature, or L2 of one of its samples): the feature and its direct neighbours keep their salience, the rest is quiet; its edges come to the front. Branch level: that branch's features stay, the rest is quiet.

### 11.6 Scene and rail

- `version: 4`. `scene.graph = {bounds, nodes, edges, empty: {text} | null, intents}`; `edges[] = {from, to, points, overview, verified, checkNext, text}`; `graph.intents` contains `rearrange_graph`; `map.intents` gains both `set_view` intents. With no relation, `empty.text` says so and the renderer offers the existing `draft_board` intent beside it; nodes are still drawn.
- `rail.features[].relations = {checkNext, dependsOn}`, each `countAndItems` (up to 8 visible): `{featureId, name, status, text, verified, recheck: string | null, evidence: {path, quote, found}[], intent: zoom_to_feature}`, in tree order. `checkNext` lists the features that rely on this one, `dependsOn` those it relies on. `recheck` is the "needs recheck" sentence when unverified. Titles (`rail.titles`): `checkNext`, `dependsOn`. The section is shown at L1 in both views, after "Working now", only when not empty. Evidence is collapsed by default.
- Levels, selection, lens, rail, breadcrumbs and `zoom_out` are shared between views; `set_view` changes none of them. The trunk sentence stays above both.
- BoardView gains `graphPlaces` (resolved).
