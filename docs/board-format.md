# Board Format v2 (BoardScene)

Status: v1 decided 2026-11-26 (Claude, after independent proposals from Codex and Gemini; the user decided the three open questions). v1.1 2026-11-27: no approval layer (6.6). **v2 2026-11-27: tree map (M5)** — the user chose layout "A, a tree growing to the right" so the trunk and branches are readable at a glance. This file is the contract between the scene compiler and every renderer. A renderer that needs something the scene does not say must change this file first.

## 1. Purpose and scope

The board is drawn by more than one renderer over time (the web app now, a desktop app later). All of them must show **the same map, the same words, the same signals and the same actions**. Those rules live in a platform-neutral **BoardScene** that renderers only draw.

- Target: **desktop only** (large screen, mouse + keyboard). No phone layout.
- **One map.** There is exactly one spatial drawing of a board. Other views ("only failures", "only what changed") are **lenses** on the same map: they change salience, never positions. (Vision principle 7.)
- **A tree.** The map reads left to right: the **trunk** (one sentence: what this project is), the **branches** (3–6 areas, each a short name), and the **leaves** (features, each a short name). Someone who has never seen the project should get its shape from the trunk and branch names alone, without reading any leaf.
- The data model (`board.json`, `state.json`, `BoardView`) stays the source; BoardScene is a projection of it.

## 2. Pipeline

```
board.json + state.json + git + session activity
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

- Unit: **gu** (grid unit). Origin top-left, x right, y down. No pixels in the scene.
- Constants: branch node column `BRANCH_W = 5`; leaf `LEAF_W = 4`, `LEAF_H = 2`; `LEAVES_PER_LINE = 6`. Map width is always `BRANCH_W + LEAVES_PER_LINE * LEAF_W = 29`.
- Branches are stacked top to bottom in `board.branches` order, then the **Unsorted** branch (id `_unsorted`, only when some feature has no valid `branchId`).
- Inside a branch, each leaf has a `place` (0, 1, 2, …). Leaf rect: `x = BRANCH_W + (place % 6) * LEAF_W`, `y = branchTop + floor(place / 6) * LEAF_H`, `w = LEAF_W`, `h = LEAF_H`.
- A branch's height = `LEAF_H * max(1, ceil((maxPlace + 1) / 6))`. Its node rect = `{x: 0, y: branchTop, w: BRANCH_W, h: branchHeight}`. The next branch starts at `branchTop + branchHeight`.
- `map.bounds = {x: 0, y: 0, w: 29, h: total height + LEAF_H}` (one empty leaf line below the last branch).
- The renderer picks one scale (px per gu) from the map area's width and keeps it; if the map is taller than the area, it scrolls vertically. Window resize may change the scale; level changes may not.
- The renderer draws a connector from each branch node to its leaves and a trunk bar on the far left spanning all branches. Empty places are **not drawn**. During a move, the renderer may show `map.freePlaces` (gaps plus the next place at each branch's end) as drop targets. No coordinates are ever shown.

### 3.3 Stability rules

1. A leaf's place within its branch changes only through the human `move_feature` intent. Agents never set `place`.
2. A new feature, or a feature an agent moves to another branch, takes the next place at the **end** of that branch (`maxPlace + 1`, or 0 if empty).
3. Removing a feature leaves a gap; other leaves keep their places.
4. A branch moves down (whole, with its leaves) only when a branch above it gains a new leaf line or a new branch is inserted above it. Agents append new branches at the bottom (before Unsorted); only the human reorders branches.
5. Legacy boards (v1 `slot`, no branches): every feature goes to Unsorted, places assigned in legacy row-major slot order, then by id. The `slot` field is legacy, ignored on read, and stripped on the next board write.

## 4. Levels and content budgets

### 4.1 HUD (always)

`hud.counts` contains `failed, stale, untested, passed, changed, active`. Renderers emphasise a non-zero `failed` count.
`hud.head`, `hud.lastRun` (commit, time, result count, exit/timeout/error), `hud.running` (bool).
`hud.coverageGap`: number of tracked files not covered by any feature's paths (see 6.4).
`hud.intents` contains `run_tests`, `mark_seen`, and `draft_board`, each with its availability.

### 4.2 Map nodes

**Branch node** (`map.branches[]`): `name` (≤ 8 CJK chars or ≤ 24 Latin chars; the compiler ellipsizes), `statusLine` (compiler sentence, e.g. "4 项 · 1 项没测" / "4 features · 1 untested": feature count plus the non-zero worst counts in failed > stale > untested order), `status` (worst leaf status), `salience` (max of its leaves), intents `zoom_to_branch`.

**Leaf** (`map.leaves[]`, one per feature) has **at most two lines**:

| Line | Content |
|---|---|
| 1 | `name` (feature `shortName`, else `title`; ≤ 6 CJK chars or ≤ 20 Latin chars, ellipsized by the compiler) + status token |
| 2 | `signal`: the **single** highest-priority dynamic signal, or `null` (line not drawn) |

The `signal` priority is `failed_since_seen` > `active` (agent working here) > `changed_since_seen` (`+N commits`). Title, summary, sample counts and reasons move to the rail (branch view and L1).

Never on the map: paths, layer labels, test names, coordinates, full sentences.

Leaf emphasis follows `salience` (5.4).

### 4.3 Rail at L0 — "needs your attention"

Each item links to its feature or sample. Entries appear in this order.

1. Failed samples.
2. Features where an agent is working now.
3. Features changed since last seen (with commit count).

When the list is empty, the rail shows "Nothing needs you." and the last-run line.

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

### 4.6 Rail at L2 — one sample (`/scene/samples/...`)

Back link to the feature, sample text, input → output, layer token + who bound it, status token with **all** reasons in plain sentences, full failure message (if failed), **test source** (the `test(...)` block located by the same AST walk as `bodyHash`, with file, line range and the commit it was read at; "source not found" stated explicitly), **history** (last 5 runs that contain this test: commit, time, result, duration), and the `ask_agent` intent anchored on this sample.

## 5. Semantic tokens

Scenes carry **codes plus display text**; renderers map codes to visuals. Renderers never derive a token themselves.

### 5.0 Language

`board.language` (BCP 47, default `en`) is the language of the board's content. Agents write the trunk, branch names and summaries, feature titles, short names, summaries, behaviours and sample texts in it. The compiler's own sentences (status lines, reasons, status sentences, "Nothing needs you.", rail section titles it supplies) come from a table with `en` and `zh` entries; any `zh-*` language uses `zh`, anything else uses `en`. Renderer chrome (buttons, header labels) is out of scope for v2.

### 5.1 Status (sample, feature, branch)

| Code | Meaning | Required visual properties |
|---|---|---|
| `failed` | failed on HEAD | danger hue, cross symbol |
| `passed_unfalsified` | passed on HEAD, not falsified | positive hue, **hollow** tick, label "passed · not falsified"; never solid |
| `stale` | result may not hold for HEAD | warning hue, clock symbol, always with reasons |
| `untested` | no bound test or no result | neutral, hollow circle, with reason |
| `passed_verified` | reserved (falsification), not produced | — |

Feature status = worst sample status (failed > stale > untested > passed_unfalsified). Branch status = worst feature status.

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

`urgent` (failed) > `active` (agent working, may pulse with reduced motion respected) > `changed` (since last seen) > `normal` > `quiet`. Unchanged, passing leaves are `quiet` only when at least one leaf is `urgent`, `active`, or `changed`. A branch node's salience is the highest of its leaves.

Lenses (renderer-side filter of salience only): `all` (default), `attention` (only urgent/active/changed are normal, rest quiet). Positions never change under a lens.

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
- `get_board` returns `trunk`, `language`, `branches`, each feature's `branchId`, `shortName` and `place`, `coverageIgnore`, and `coverageGap`.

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

## 7. Intents

Renderers send intents; they never call REST directly from UI code. Each scene node lists its available intents with `enabled` and `disabledReason`.

| Intent | Params | Server call |
|---|---|---|
| `zoom_to_map` / `zoom_to_branch` / `zoom_to_feature` / `zoom_to_sample` / `zoom_out` | ids | none (renderer state) |
| `set_lens` | `all` \| `attention` | none |
| `run_tests` | — | `POST …/board/test-run` |
| `mark_seen` | — | `POST …/board/seen` |
| `draft_board` | profileId | `POST …/board/draft` |
| `move_feature` | featureId, branchId, place, expectedRev | `POST …/features/:id/move` `{branchId, place, expectedRev}`; an occupied target place swaps the two leaves |
| `ask_agent` | anchor `{featureId, sampleId?}` | opens chat with the anchor attached |

`zoom_out` goes L2 → L1 → branch (the feature's branch) → map. Gestures, shortcuts and menus are renderer-specific; every intent must be reachable by mouse and by keyboard. On a 409 the renderer shows the returned state and asks again.

## 8. Conformance

- **Golden scenes** live in `packages/protocol/fixtures/board-scene/<name>/{view.json, scene.json}`: `calm` (all passing), `stale-reasons` (each stale reason once; legacy v1 input → all Unsorted), `failed` (a failure and legacy input flags), `busy` (two active features, changes since last seen, a coverage gap), `twelve` (12 features in 4 branches), and `tree` (a branch that wraps to a second leaf line, a gap from a removed feature, a feature with an unknown branch → Unsorted, `language: "zh-CN"`). `compileBoardScene(view)` must equal `scene.json` exactly.
- **Renderer checks** (each renderer, against the golden scenes): leaf and branch-node rects identical (in gu) at map, branch, L1 and L2 levels; leaves render at most two lines; no layer label for `inference`; every stale sample shows a reason; every interactive control emits the intent listed in the scene.
- Renderers may add their own visual regression tests; cross-renderer pixel diffs are not required.

## 9. Not in the format

Colours, fonts, sizes in px, radii, shadows, animation timing, CSS class names, input bindings, scroll/drag transient state, and the app shell around the board (project picker, Chat ⇄ Board toggle, session grid).

## 10. Deferred

Relation lines between leaves, branch reordering UI, more than two tree levels, other leaf sizes, retired tombstones, semantic change summaries beyond sample status ("before → changed → now → open"), falsification (`passed_verified`), UI previews, three-option choices ("上中下三策") for unresolved agent questions, and translated renderer chrome.

## 11. v3 — real tree (M6, in progress)

Sections 1–10 describe v2, which is what the code does until M6 lands. Decided in the 2026-11-29 roundtable (Claude, Codex, Gemini); it replaces section 3.2 and the leaf parts of 4.2 and 5 when implemented.

Agreed:

- One row per feature; left to right: trunk, branch, feature, sample twig. Samples are the leaves and are drawn on the map (column-major, two per column, above and below the twig).
- **Sample `place`** (11.1). Feature rects and sample points obey strict stability; selection, lens, zoom level and status never change a coordinate.
- Connectors: the compiler emits edges with `from`/`to` anchors and a `weightClass`; the curve formula and control points are fixed in this document, so two renderers draw the same curve.
- Thickness = sample count in 4 compiler-emitted classes. Connectors are neutral, never branch-coloured. Dots carry status only, by colour and shape: failed = cross, stale = triangle, untested = small hollow ring, passed_unfalsified = hollow ring with tick, never solid.
- A branch keeps its allocated rows: removing or moving out its last feature does not pull lower branches up. The allocated span is persisted.
- Scene: keep `scene.map`; `leaves` → `features`, each with `samples[] {sampleId, place, point, status, salience, intents}`; text and reasons stay in the rail, resolved by id pair; `map.edges[]`. No `views[]` registry until a second view exists; selection is keyed by entity ids, independent of layout. No dual v2/v3 runtime.
- Scale: baseline width 30 gu, row 1.5 gu, branch gap 0.5 gu, dot pitch 0.5 gu; constants are checked against the Real Test.
- Interaction: one Tab stop, arrows move parent/child/sibling, Enter selects, Esc steps back; move by drag or picker.

Open, waiting for the user (no consensus; nothing below may be implemented yet):

- **O1** a feature with more than 48 samples: wrap to a second row (Claude, Gemini) or a longer twig with horizontal scroll (Codex). Codex blocks wrapping, Gemini blocks horizontal growth.
- **O2** node alignment: trunk and branches centred on their rows, re-centring when a row count changes (Claude, Gemini; blocking for Gemini), or pinned to the first row (Codex).

### 11.1 Sample place
`sample.place?: int ≥ 0` in `board.json`, per feature, assigned by the server, never by an agent or client. Reading a board where samples lack a valid place (missing, or a duplicate within the feature) derives places: valid unique places are kept, the rest are assigned in array order after the highest place; a feature without any gets the array index. The next board write persists them, before applying its edits. A new sample takes `max(live place) + 1` (0 if none). Updating, re-layering, binding a sample, or moving its feature keeps the place; removing a sample leaves a gap and moves nothing else.
