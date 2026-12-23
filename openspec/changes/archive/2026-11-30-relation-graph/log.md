## 2026-11-30 — M7 relation Graph: roundtable

- User reviewed the tree ("good enough to show to others") and asked for the Graph. Mode: roundtable (starts a milestone, changes `packages/protocol`). Round 1 blind (Claude wrote first), round 2 one reply each.
- Consensus: drawn edges are agent-written inferences in `board.json`, never raw imports or co-change (imports link 48 of 66 feature pairs, co-change 47); one kind; evidence = 1–3 `{path, quote}`, checked against the files (Gemini measured 0.4 of 80 commits falsely staling a relation, against 8.1 for whole-file digests and 24 for endpoint paths; Codex measured 0 against 3 and 10 over 40 commits); all features drawn, no branch nodes, no sample dots; server-owned persisted positions on a 5-column lattice, relations never move nodes; edges run in the gutters, never behind nodes; overview cap `min(24, N)`, ranked without status; labels only on hover/focus and in the rail; neighbours come forward only on focus or under the Attention lens and keep their own status; Tree | Graph switch sharing level, selection, rail and lens; script-found candidates deferred; empty board shows a message plus Draft; no library.
- Changed views: all three dropped their own staleness rule for quotes; Gemini dropped three kinds and the always-on risk ring; Codex raised its cap; Claude took the impact arrow, dropped human drag and the per-feature cap.
- Not settled, for the user: arrow direction (Codex, Claude: impact; Gemini: dependency); initial layout (Codex tree order, Claude layered, Gemini edge-length minimisation); drag in M7 (Gemini yes; Codex, Claude no) and "Re-arrange" (Claude yes; the others defer); an unverified relation on the canvas (Claude, Gemini dashed; Codex removed). Minor: incident cap 3 / 4, focus shows all (Claude, Gemini) or six (Codex), scene v4 (Claude, Gemini) or v3 + optional `graph` (Codex), and hypothesis relations without evidence (Gemini allows; 6.10 requires evidence for now, loosening later is additive).
- 9.1 (relation data, `board-format.md` 6.10) depends on none of these and started.

| Task | Worker | Result |
|---|---|---|
| 9.1 Relation data | Codex (T3 worktree, `2b1780d`) | Claude re-ran install/test/typecheck/build (243 tests, was 239). Six of seven mutations fail tests (every→some, tracked check, symlinked directory, size limit, duplicate pair, replace by pair); dropping `--literal-pathspecs` is not caught, but the exact index-path comparison behind it still rejects. Goldens unchanged. Merged; 9.2 waits for the user's five decisions |

- User decided: layout = edge-length minimisation; arrow = impact (points at the feature that relies); an unverified relation stays on the canvas dashed; M7 has a human-only "Re-arrange", no drag; minor items as the majority (incident cap 4, focus shows all, scene v4 with `graph` always included, evidence required). Told Claude to commit and push, then continue.

- 2026-11-30, user: Gemini's weekly quota is used up. It recovers in about 3 days (around 2026-12-03). Until then Codex also does `apps/web` (so 9.3 goes to Codex). Once Gemini is back it can revise the frontend pages. `CLAUDE.md` is unchanged: this is temporary. A roundtable in this period has no Gemini seat; tell the user before starting one.

| Task | Worker | Result |
|---|---|---|
| 9.2 Graph positions, routing, scene v4 | Codex (T3 worktree, `17ecdd7`) + Claude fix | Claude re-ran protocol/server tests (181 after the fix), typecheck and build; web red only for v4 (one version assertion, two unhandled intents). Claude's own geometry fuzz (400 boards, 15,095 edges): no segment in or on a foreign node, no collinear overlap, caps hold. Nine mutations: seven fail tests at once; two survived (cells stored without relations, the further row) and got tests. Arrange tried only one round above 24 features → now 60 (40 features: mean relation distance 2.72 → 2.05, 13 ms). Merged to local branch `m7` |
| 9.3 Web renders the Graph | Codex (T3 worktree, `ecad24c`) + Claude fixes | Claude re-ran all checks (271 tests). Nine mutations: six fail tests, one equivalent, two survivors (dashed unverified edges, attention scope) got tests; one more (409 retry) was stopped because it looped forever. Live data led to four small Claude changes, each tested: the overview gives every related feature an edge first; it no longer ranks by verification (that moved an unverified edge off the canvas, against the user's decision); the toolbar says how many relations are shown; Attention draws every edge to check. Section 11 updated accordingly |
| 9.4 Relations and upkeep | Claude Opus 5.5 in Yggdrasill (clones, mode set to `default`, approval filter active) | Three sessions; the first result was dropped (Graph samples inside `board-map`). Kept: new feature `board-graph` (关系图), 21 relations with quotes, all verified; rebinding; coverage gap 10 → 0. Only `board.json` changed. Approvals in the two kept sessions: 20 allowed, 6 rejected (shell chains) |

| M7 | PASS 2026-11-30 (user still to look) | Headless Chrome at 1280×800, clone of this repo, 274 results, 13 features passed. All 13 nodes drawn, no Graph scroll, no clipped name; 13 of 21 relations in the overview, no related feature isolated; node rects and routes identical at map / L1 / L2 and after lens and view switches; Tree ⇄ Graph keeps rail, breadcrumbs and lens and is remembered after reload; selecting `board-map` drew all its edges and the rail had every sentence; one Tab stop, arrows reach all nodes, Enter opens; a broken quote made its edge dashed and moved nothing, restoring it verified it again; breaking reconnect backoff failed exactly `event-replay` and marked exactly `web-workspace`, whose edge is drawn under Attention; adding a feature with a relation moved nothing (done by editing the file); Re-arrange asks, cancel writes nothing, confirm writes one revision, stale 409, no token 401; grayscale distinguishable. Geometry fuzz: see 9.2. Not run: branch level rects in the live page (covered by renderer tests) |

## Status at end of 2026-11-30

`main` = the merge of `m7` plus the board and this note; 274 tests, typecheck and build green. Pushed (the user said so after seeing the Graph).

Known gaps:
- The tree of this repo now has 13 features and needs 17 px of vertical scroll at 1280×800 (32 px at 1440×900, none at 1920×1080). M6's "no scrolling" no longer holds for this board.
- ~~`get_board` without a filter is too large for one agent read~~ fixed by 10.1.
- A test bound by a title built in a loop stays unverified (one sample).

For Gemini when it is back (about 2026-12-03), renderer only:
1. Tree: fit the height as well as the width (first gap above).
2. Graph: the two-line toolbar hint and the `R` shortcut text; unused space right and below at 1920 px; weak contrast of the checked edge under Attention; a same-row edge is cut by the casing of a crossing line right before its arrowhead.
3. Edge sentence falls back to the toolbar when there is no room; long signals truncate in the node's second line.
4. English chrome beside zh-CN content, rail width 380 → 340 px (from M6).

