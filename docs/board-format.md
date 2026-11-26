# Board Format v1 (BoardScene)

Status: decided 2026-11-26 (Claude, after independent proposals from Codex and Gemini; the user decided the three open questions). This file is the contract between the scene compiler and every renderer. A renderer that needs something the scene does not say must change this file first.

## 1. Purpose and scope

The board is drawn by more than one renderer over time (the web app now, a desktop app later). All of them must show **the same map, the same words, the same signals and the same actions**. Today those rules live in React (`apps/web/src/state/board.ts`, `BoardView.tsx`); v1 moves them into a platform-neutral **BoardScene** that renderers only draw.

- Target: **desktop only** (large screen, mouse + keyboard). No phone layout.
- **One map.** There is exactly one spatial drawing of a board. Other views ("only failures", "only what changed") are **lenses** on the same map: they change salience, never positions. (Replaces vision principle 7, see `board-vision.md`.)
- The data model (`board.json`, `state.json`, `BoardView`) stays the source; BoardScene is a projection of it.

## 2. Pipeline

```
board.json + state.json + git + session activity
   → createBoardView()            (server, unchanged role: facts + statuses)
   → compileBoardScene(view, opts) (pure function, packages/protocol)
   → GET /api/projects/:id/board/scene                          (map + rail + L1 details)
   → GET /api/projects/:id/board/scene/samples/:featureId/:sampleId   (L2 detail, on demand)
   → renderer draws; user actions are sent as BoardIntents
```

- `compileBoardScene` is pure and deterministic (same input → byte-identical JSON). It lives in `packages/protocol/src/board-scene.ts` with its zod schema, so any JS renderer can reuse it and a non-JS renderer can consume the endpoint.
- L2 needs file reads (test source) and run history, so the server builds it (`apps/server/src/board/scene-sample.ts`) and validates it with the protocol schema.
- Live updates: unchanged. On the existing board WS notification the renderer refetches the scene.

## 3. Layout

### 3.1 Screen areas

The board screen has two fixed areas: **map** (left) and **rail** (right). The rail is always present at every level. Opening or closing L1/L2 changes only the rail's content. **The map's position, scale and scroll offset never change when the level changes.** The rail width is the renderer's choice but must be constant across levels.

The board's header (counts, HEAD, last run, buttons) is described by `scene.hud`.

### 3.2 Map coordinates

- Unit: **gu** (grid unit). Origin top-left, x right, y down. No pixels in the scene.
- v1 card size is fixed: `w = 3, h = 2`. A feature at `slot {row, col}` gets `rect = { x: col*3, y: row*2, w: 3, h: 2 }`. Gutters are drawn by the renderer inside the rect.
- `map.bounds` = the smallest rect covering all cards **plus one empty card row below**, at least 4 cards wide (`w ≥ 12`).
- The renderer picks one scale (px per gu) from the map area's width and keeps it; if the map is taller than the area, it scrolls vertically. Window resize may change the scale; level changes may not.
- Empty slots are **not drawn**. During a move, the renderer may show `map.freeSlots` as drop targets. No coordinates ("1,2") are ever shown.
- `map.regions` exists in the schema and is **empty in v1** (renderers may ignore it). Relation lines are not in v1.

### 3.3 Stability rules

1. A confirmed feature's rect changes only through the human `move_feature` intent.
2. New features (drafts) take the first free slot (row-major, 4 columns) — unchanged from today.
3. Rejecting a draft frees its slot; neighbours do not move.
4. Retired (tombstone) features: `lifecycle: "retired"` is reserved in the schema, not produced in v1.

## 4. Levels and content budgets

### 4.1 HUD (always)

`hud.counts`: `needsDecision, failed, stale, untested, passed, changed, active`. Renderers emphasise non-zero `needsDecision` and `failed`.
`hud.head`, `hud.lastRun` (commit, time, result count, exit/timeout/error), `hud.running` (bool).
`hud.coverageGap`: number of tracked files not covered by any feature's paths (see 6.4).
`hud.intents`: `run_tests`, `mark_seen`, `draft_board`, `confirm_all_drafts` with enabled/disabled reason.

### 4.2 L0 — map card (exactly four lines, top to bottom)

| Line | Content | Budget |
|---|---|---|
| 1 | `title` + status token | title ≤ 40 chars, renderer ellipsizes |
| 2 | `oneLine`: feature `summary`, else first behaviour text | ≤ 80 chars, one line, ellipsized by compiler |
| 3 | `sampleCounts`: count per sample status, plus at most **one** `primaryReason` (the first stale reason) | — |
| 4 | `signal`: the **single** highest-priority dynamic signal, or `null` (line not drawn) | — |

`signal` priority: `needs_decision` > `failed_since_seen` > `active` (agent working here; names of sessions) > `changed_since_seen` (`+N commits`). Only one is shown; the rest are in L1.

Never on L0: paths, layer labels, test names, coordinates.

Card frame = `lifecycle` (`draft` | `confirmed`). Card emphasis = `salience` (6.3).

### 4.3 Rail at L0 — "needs your attention"

Ordered list, each item is a link (`zoom_to_feature` / `zoom_to_sample`):
1. Decisions waiting (drafts to confirm, proposed intents on confirmed features).
2. Failed samples.
3. Features where an agent is working now.
4. Features changed since last seen (with commit count).
5. Coverage gap (count + up to 5 example paths).
If empty: "Nothing needs you." plus the last-run line.

### 4.4 Rail at L1 — one feature

Top to bottom:
1. Title, status token, `statusSentence` (plain sentence: e.g. "2 of 4 samples are stale: the test changed after it was bound."), feature intents (`ask_agent`, `run_tests`, `confirm_feature`/`reject_feature` for drafts).
2. **Decision block** (only if any): draft confirmation; proposed intents with confirm/reject each.
3. **Since you last looked** (only if any): commits touching this feature (≤ 5, rest counted), and samples whose status changed (`before → now`, from the seen snapshot, 6.5).
4. **Working now** (only if any): sessions active here.
5. **Expected behaviours** (intent layer) — up to 8, rest collapsed.
6. **Samples** — each: text, input → output if present, status token, one-line reason or failure summary. Up to 8, rest collapsed.
7. **Paths** — collapsed by default, count shown.

### 4.5 Rail at L2 — one sample (`/scene/samples/...`)

Back link to the feature, sample text, input → output, layer token + who bound it, status token with **all** reasons in plain sentences, full failure message (if failed), **test source** (the `test(...)` block located by the same AST walk as `bodyHash`, with file, line range and the commit it was read at; "source not found" stated explicitly), **history** (last 5 runs that contain this test: commit, time, result, duration), and the `ask_agent` intent anchored on this sample.

## 5. Semantic tokens

Scenes carry **codes plus display text**; renderers map codes to visuals. Renderers never derive a token themselves.

### 5.1 Status (sample and feature)

| Code | Meaning | Required visual properties |
|---|---|---|
| `failed` | failed on HEAD | danger hue, cross symbol |
| `passed_unfalsified` | passed on HEAD, not falsified | positive hue, **hollow** tick, label "passed · not falsified"; never solid |
| `stale` | result may not hold for HEAD | warning hue, clock symbol, always with reasons |
| `untested` | no bound test or no result | neutral, hollow circle, with reason |
| `passed_verified` | reserved (falsification), not produced in v1 | — |

Feature status = worst sample status (failed > stale > untested > passed_unfalsified), unchanged.

### 5.2 Reasons

Stale: `test_changed_since_binding` (bodyHash differs from bound hash), `test_changed_since_run` (test body differs between run commit and HEAD), `feature_code_changed_since_run` (feature paths changed between run commit and HEAD), `run_had_uncommitted_changes` (dirty files in this feature or the test file, or run-wide dirty without a file list).
Untested: `no_test_bound`, `not_in_last_run`, `skipped`, `no_run_yet`.
A sample may have several reasons; all are listed in L1/L2, the first one is `primaryReason` on L0. Each reason has a fixed sentence (table in `board-scene.ts`).

### 5.3 Layers (knowledge layer of a behaviour or sample)

| Code | Who may write | Visual |
|---|---|---|
| `intent` | human; agent may **propose** (`proposed: true`) | plain; proposed → "proposed" badge + decision |
| `fact` | scripts only | solid rail + "fact" mark |
| `inference` | agent | **no label** (the default; faint dotted rail at most) |
| `hypothesis` | agent or human | dashed rail + "unverified" label |
| `verdict` | human only | strong rail + "decided by human" mark |

Only non-default layers get a visible label. Agents can never write `fact` or `verdict` (MCP rejects them).

### 5.4 Salience (attention)

`urgent` (needs decision or failed) > `active` (agent working; renderers may pulse, must respect reduced motion) > `changed` (since last seen) > `normal` > `quiet`. `quiet` is assigned to unchanged, passing cards **only when** at least one card is `urgent`, `active` or `changed`; otherwise everything is `normal`.

Lenses (renderer-side filter of salience only): `all` (default), `attention` (only urgent/active/changed are normal, rest quiet). Positions never change under a lens.

### 5.5 Lifecycle

`draft` (unconfirmed: bracketed frame + "draft" label), `confirmed`, `retired` (reserved).

## 6. Data changes needed by v1

### 6.1 Intent layer
`layerSchema` gains `intent`. Behaviours and samples gain optional `proposed: boolean`. The draft prompt writes expected behaviours as `intent` (proposed). Confirming a draft feature confirms its proposed intents. On a confirmed feature, new agent-written intents stay `proposed` until the human confirms or rejects each (`confirm_intent` / `reject_intent`). Existing data is valid unchanged.

### 6.2 Agent layer limits
MCP board tools accept only `intent` (stored as proposed), `inference`, `hypothesis`. Today they also accept `verdict` — that is a bug; fix it.

### 6.3 Stale/untested reasons
`createBoardView` already computes each condition; it returns them as `reasons` on `SampleView` instead of collapsing to one status.

### 6.4 Coverage gap
Tracked files (`git ls-files`) not matched by any feature path, ignoring `.yggdrasill/`, lockfiles and paths in optional `board.coverageIgnore` (pathspecs). Count + first 20 paths.

### 6.5 Seen snapshot
`mark_seen` also stores each sample's status at that moment (`state.lastSeen.sampleStatuses`). The scene's "before → now" compares against it. Older states without it show no status changes.

## 7. Intents

Renderers send intents; they never call REST directly from UI code. Each scene node lists its available intents with `enabled` and `disabledReason`.

| Intent | Params | Server call |
|---|---|---|
| `zoom_to_map` / `zoom_to_feature` / `zoom_to_sample` / `zoom_out` | ids | none (renderer state) |
| `set_lens` | `all` \| `attention` | none |
| `run_tests` | — | `POST …/board/test-run` |
| `mark_seen` | — | `POST …/board/seen` |
| `draft_board` | profileId | `POST …/board/draft` |
| `confirm_feature` / `reject_feature` | featureId, expectedRev | `POST …/features/:id/confirm`, `DELETE …/features/:id` |
| `confirm_all_drafts` | expectedRev | one confirm per draft |
| `confirm_intent` / `reject_intent` | featureId, itemId, expectedRev | new endpoints |
| `move_feature` | featureId, slot, expectedRev | `POST …/features/:id/move` |
| `ask_agent` | anchor `{featureId, sampleId?}` | opens chat with the anchor attached |

Gestures, shortcuts and menus are renderer-specific; every intent must be reachable by mouse and by keyboard. On a 409 the renderer shows the returned state and asks again.

## 8. Conformance

- **Golden scenes**: `packages/protocol/fixtures/board-scene/<name>/{view.json, scene.json}` for: `calm` (all passing), `stale-reasons` (each stale reason once), `failed-and-decision` (failure + draft + proposed intent), `busy` (two active features + changed since seen + coverage gap), `twelve` (12 features, high density). `compileBoardScene(view)` must equal `scene.json` exactly.
- **Renderer checks** (each renderer, against the golden scenes): card rects identical (in gu) at L0, L1 and L2; L0 cards render only the four lines; no layer label for `inference`; every stale sample shows a reason; every interactive control emits the intent listed in the scene.
- Renderers may add their own visual regression tests; cross-renderer pixel diffs are not required.

## 9. Not in the format

Colours, fonts, sizes in px, radii, shadows, animation timing, CSS class names, input bindings, scroll/drag transient state, and the app shell around the board (project picker, Chat ⇄ Board toggle, session grid).

## 10. Deferred (not v1)

Regions and relation lines; card sizes other than 3×2; retired tombstones; "before → changed → now → open" semantic change summaries beyond sample status; falsification (`passed_verified`); UI previews of features; three-option decisions ("上中下三策") for agent questions — the decision block in v1 covers drafts and proposed intents only.
