## 2026-11-29 — M6 real tree: roundtable

- User decisions: drop "only one map" (vision principle 7 rewritten: one primary map plus auxiliary views); build the real tree first, the Graph later as its own milestone. The user left and told Claude to start.
- Mode: roundtable (starts a milestone, non-additive `packages/protocol` change). Round 1 blind: Claude wrote its position first; Codex and Gemini got the same brief read-only.
- Round 2: consensus on 8 of 10 points (recorded in `board-format.md` section 11). Concessions: Claude dropped its objection to a persisted branch span; Codex accepted edges as anchors if the formula is fixed and the nested sample shape; Gemini dropped the `+N` pill and the `views[]` registry. Dissent that stays open for the user: O1 (more than 48 samples: wrap vs horizontal growth) and O2 (centred vs pinned nodes). 8.1 (sample place) does not depend on them and started; 8.2 waits.

| Task | Worker | Result |
|---|---|---|
| 8.1 Sample `place` | Codex (T3 worktree, `23c6b08`) | Claude re-ran install/test/typecheck/build (218 tests, was 200). Three mutations each fail tests: allocation from set size (6 fail), `place` accepted from agents (2 fail), no derivation on read (5 fail). Goldens byte-identical. Merged `3ae7b99`; re-run on `main` green. This repo's `board.json` gets its places on the next board write |

Status: 8.2 (scene v3 compiler) waits for the user's choice on O1 (over 48 samples) and O2 (node alignment); both options were rendered for the user. Nothing pushed.

- User decided O1 = wrap at 48, O2 = centred. `board-format.md` rewritten to v3 (sections 1, 3.2, 3.3, 4.2, 5, 6.8, 6.9, 8). Retained rows are modelled as `board.rowSpans` (spans per place, never shrinking), which covers wrapped features as well as removed tail features. 8.2 renames scene fields, so it lands on local branch `m6` together with 8.3; `main` stays green.

| Task | Worker | Result |
|---|---|---|
| 8.2 Row spans + scene v3 | Codex (T3 worktree, `9be26b9`) + Claude fix `7e6b4a6` | Claude re-ran protocol/server tests (161) and typecheck; 5 mutations (span max, branch centring, row accumulation, write-time and read-time span derivation) each fail 3–15 tests. Codex kept an empty Unsorted visible forever; Claude changed it to disappear when empty (nothing is below it). Merged to local branch `m6` (`f37beb0`); `apps/web` red there until 8.3 |
| 8.3 Web draws the tree | Gemini (Orchestrator Neon `16b0853`; rework Neon `148db53`) | Claude re-ran all checks (225, then 239 tests) and drove the live page in headless Chrome at 1280×800. First pass found: trunk name clipped, two status vocabularies and shifting labels, gaps in the tree, card fills, tooltip over its own row, a test tied to the live `board.json`, dropped test coverage → rework. Mutations (dot shape, stroke width, curve control point) each fail tests. Merged to `m6` (`e0a40b1`, `65aa6c4`) |

| M6 | PASS 2026-11-29 | Headless Chrome at 1280×800 against clones of this repo. All 180 dots drawn, no scrolling; node rects and dot centres identical across map / branch / L1 / L2 / lens; one Tab stop and arrow keys from trunk to samples; a broken auth check → 3 failed dots visible at L0 without hover, all urgent, everything passing dimmed, rail lists them; grayscale: all four shapes distinct; adding a sample adds one dot and moves nothing; adding a feature to 多智能体对话 moves only the branches below it (its own branch node re-centres); moving it out again keeps its row and moves nothing else; a move to a non-existing place returns 400; drag (CDP drag events) swapped two features; the move dialog lists one column per branch. 1440×800 and 1920×800 scroll vertically (scale follows width); not tested at 900+ px heights. |
| 8.4 Board upkeep | Claude Opus 5.5 in Yggdrasill (clone, session mode `auto`) | 27 tool calls, rev 12 → 14, only `board.json` changed: 48 untested/stale samples rebound, 4 golden samples merged into one, 15 new samples for v3 behaviour, coverage gap 2 → 0. Re-run: 12 features passed, 191 samples, nothing stale / untested. Branches, places and short names unchanged. The session's default mode was `auto`, so the scripted approval filter was never used |

## Status at end of 2026-11-29

`main` = the merge of `m6` (scene v3) plus this note; 239 tests, typecheck and build green; nothing pushed. M6 done: board format v3, sample places, row spans, real-tree web renderer, Real Test PASS.

Known gaps: retired samples leave visible gaps in a twig (by design, places never move); at 1440×800 the map scrolls vertically; renderer chrome is still English beside zh-CN content.

Next session: the relation Graph (roundtable first, once the user has used the tree for a few days); falsification design; other agents' logins last.

