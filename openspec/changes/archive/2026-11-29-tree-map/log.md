## 2026-11-27 — M5 tree map

- User, looking at the board after 6.6: cards one by one give no sense of the whole; asked for a tree/map where trunk and branches are readable. Mockups A (tree growing right), B (districts), C (radial) → user chose **A**. Also: board content in the user's language; "AI-flavoured" UI polish later. User then left and handed the whole M5 to Claude ("OK").
- Spec `docs/board-format.md` v2 + roadmap M5, commit `2af4dd0`. Claude's calls made without the user: leaves are two lines (short name + status, signal only when present); 6 leaves per line, wrap inside the branch; agents append, only the human moves/reorders; a branch moves down as a whole when a branch above grows a line (accepted trade-off); compiler text tables en + zh, renderer chrome stays English for now; non-feature files go to `coverageIgnore`.

| Task | Worker | Result |
|---|---|---|
| 7.1 Tree data, MCP, scene | Codex `18273023` (216k) | Claude re-ran checks (198 tests, typecheck, build); the 8 required tests fail on `2af4dd0` (Codex ran them against an archived baseline); Claude's mutation `LEAVES_PER_LINE 6 → 5` fails 7 protocol tests. Template matching for `test.each` uses literal-part matching, no regex built from input. Accepted deviation: removing the last leaf of a wrapped line lets lower branches move up. Merged `3e74bd5` |

## 2026-11-27 — board redraft in zh-CN (agent session, after 7.2)

Board rev 7 → 10 via 3 `apply_board_changes` batches (MCP only). Trunk set; 5 branches (启动与配置 / 多智能体对话 / 编排运行 / 项目地图 / 测试与变化) holding the same 12 features, each with a short name; all intent text rewritten in zh-CN (3 protected English facts left as is). Docs, prototypes, root/package config, `.yggdrasill` and `packages/protocol/src/index.ts` moved out of `server-auth`/`board-map` into `coverageIgnore`; coverage gap 0. 17 bindings broken by the v2 renames rebound, 15 bindings with changed test bodies refreshed, 12 new samples added and bound (v2 MCP/tree tests, goldens busy/stale-reasons/tree, coverageIgnore), plus the 6 previously unbound samples now bound to `test.each` templates (7 template bindings in all). Every bound name was checked against a local `bun test` JUnit report (200 pass). Test command unchanged (`bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"`).

| 7.2 Web draws the tree | Gemini (`m5/7.2`, `87b4bd2`) | Claude re-ran checks (200 tests, typecheck, build). Live at 1280×800 on the legacy board (all Unsorted): leaf rects identical across map / branch / L1 / L2, Esc steps L2 → L1 → branch, no horizontal scroll. No new colour variables. Merged `38acc8b` |
| 7.3 Chinese redraw of this repo | Claude Opus in Yggdrasill (`language: zh-CN` set by Claude, `f4704fe`) | 3 batches, rev 7 → 10: trunk, 5 branches (启动与配置 / 多智能体对话 / 编排运行 / 项目地图 / 测试与变化), 12 short names (3–5 chars), docs/config moved to `coverageIgnore`, all samples bound incl. 7 `test.each` templates. The agent again appended its own note to this file (kept). Committed `17ce4cb` |

| M5 | PASS 2026-11-27 | This repo, HEAD `17ce4cb`, run 200 results: 12 passed, 0 stale/untested/failed, gap 0, rail "暂无需要关注的事项。". At 1280×800 the trunk and all 5 branches are visible with no scrolling (map scrollHeight = clientHeight, last branch ends at y=468). Leaf names ≤ 5 CJK chars. Leaf + branch rects identical across map → branch (项目地图) → L1 → L2. Agent probe: asked the draft session to `upsert_feature` `realtest-probe` into `board` → it appeared at place 2 (end of the 项目地图 row), no other leaf moved, only the branch node text changed (2 项 → 3 项 · 1 项没测); then the agent removed it (board.json differs only in rev, 10 → 12). Branch view lists its leaves with status. |

Minor follow-ups seen (not blocking): the trunk line repeats the project name (renderer prints the project name, the agent's sentence starts with it too) and the sentence wraps to two lines; renderer chrome is still English beside Chinese content; "AI-flavoured" UI polish (user, later).

## Status at end of 2026-11-27 (M5)

`main` = this commit; 200 tests green. M5 done: tree map spec v2, data/MCP/scene (7.1), web renderer (7.2), Chinese tree board for this repo (7.3), Real Test PASS. Open: the minor follow-ups above; older items (other agents live after logins — never Gemini CLI, falsification design, Step 1b).

## 2026-11-28 — session end

User reviewed the M5 tree board in the T3 preview: "好多了" (much better). No changes requested; session closed. Board format v2 stands as is.

Next session, pick up from:
1. Minor follow-ups (only when the user asks): trunk line repeats the project name and wraps; renderer chrome still English beside zh-CN content; "AI-flavoured" UI polish.
2. Older items: live-test other agents after logins (never Gemini CLI on the personal account), falsification design, Step 1b.

## 2026-11-29 — status review, next step discussed

- `main` re-checked: 200 tests and typecheck green (build not re-run). No code changed.
- User: agent logins go last; **Step 1b** is research in another project (which automated tests are mandatory, which the lead agent decides) and needs nothing here. `roadmap.md` "Next" updated.
- Uncommitted `board.json` change (rev 13, `event-replay` and `orchestration-runs` swapped between `chat` and `runs`) restored to the committed rev 12 at the user's request.
- User: the M5 map is really a kanban; asked whether to add a real tree, a Graph or other styles. Measured on this repo (78 non-test source files, relative imports only): 47 of 66 feature pairs are linked (65 of 132 counting direction), so an unfiltered Graph is unreadable. Proposal in `roadmap.md` "Next" 1; waiting for the user's decision.

## 2026-11-29 — workflow moved from c2c to T3 Code

`CLAUDE.md` and `AGENTS.md` rewritten. Claude plans and reviews only. Codex (`gpt-6.2-sol`) owns the backend (`apps/server`, `packages/protocol`); Gemini (`gemini-4-neon`, or Orchestrator Neon for large tasks) owns the frontend (`apps/web`). Small tasks: orchestrator mode (Claude routes Goal Contracts via `delegate_task` in worktrees). Decisions: roundtable with three equal seats (blind round 1, one reply round, user breaks ties).

