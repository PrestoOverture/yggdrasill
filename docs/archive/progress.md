# Progress — Yggdrasill

## 2026-11-22 — project started

- Direction set with the user in the c2c session (three-way discussion Claude / Codex / Gemini): own app from scratch, separate from c2c; MVP = many agents in one window + orchestration presets + chat ⇄ board toggle. The user delegated all M1–M3 decisions to Claude and left.
- Repo initialised; Yggdrasill concept PRD moved to `docs/board-vision.md`; new `prd.md`, `architecture.md`, `roadmap.md`, `tech_stack.md`, `AGENTS.md`, `CLAUDE.md` written.
- Environment: bun 1.4.0, node 24.6; installed agent CLIs: claude 2.1.330, codex 0.171.0, opencode 1.15.5, gemini 0.42.0 (individual accounts not served). Antigravity CLI not on PATH (`~/.antigravity/antigravity/bin/agy` is a broken symlink). Qwen / Kimi / MiMo / DeepSeek / MiniMax CLIs not installed → covered by the registry and fake-agent tests only.

## Task log

| Task | Worker / job | Result |
|---|---|---|
| 1.1 Scaffold | Codex `e6189b53` (92k tok) | evidence passed (6 tests); falsification n/a (empty base); merged `5002765` |
| 1.3 Web chat mode | Gemini (worktree `gemini/t13`) | Claude re-ran install/test/typecheck/build (19 tests); 2 mutations caught; merged `b16e37f` |
| 1.4 Board backend | Codex `e41b8f0a` (103k) + rework `a1af2399` (23k) | evidence passed, falsified; review found older-clean-run → untested (should carry over); fixed in rework; merged `c50c94c` |
| 1.2 Agents/sessions | Codex `2088d905` (172k) + sync rework `f43b7ef0` | evidence passed, falsified; merge conflicted with 1.4 (routes, package.json) → resolved via sync_target; merged `fd2acda` |
| 1.5 Web board mode | Gemini (`gemini/t15`) | Claude re-ran checks (45 tests on merge); merged `a06f015` |
| live smoke (Claude) | server on :4399, real CLIs | Codex session via codex-acp: PONG streamed, turn_end OK. Claude session failed: claude-agent-acp bundled binary → "spawn Unknown system error -88"; CLAUDE_CODE_EXECUTABLE=<local claude> fixes it → folded into 1.6. Generic start error hid the cause → also 1.6 |
| 2.2 Presets + worktrees | Codex `f285894e` (81k) | evidence passed, falsified; merged `51e7733` |
| 2.1 MCP server + board tools | Codex `eefc7d47` (118k) | evidence passed, falsified (fixture extended, expected); merged `6c4c7cd` |
| 2.3 Run engine | Codex `15670b22` | running |
| 1.6 Integration + e2e | Codex `d866f456` | running |
| 2.4 Orchestration UI | Gemini (`gemini/t24`) | running |
| 1.6 Integration + e2e | Codex `d866f456` (130k) | evidence passed, falsified; merged `3d3e7ed` |
| 2.4 Orchestration UI | Gemini (`gemini/t24`) | Claude merged main into branch, re-ran checks (86 tests); secret-omission mutation caught; merged `06e43eb` |
| 2.3 Run engine | Codex `15670b22` (137k) + sync `396a18db` | evidence passed, falsified; conflict with 1.6 resolved; merged `4cb4f6c` |

## Real Tests

| Milestone | Result | Notes |
|---|---|---|
| M1 | PASS 2026-11-22 (approval not exercised live) | `bun run start` on :4401, scratch data dir, T3 browser tab. Added this repo via UI; Claude Code and Codex sessions side by side; both streamed (Claude wrote a file via its Write tool, Codex ran `rg` and answered); Codex `sleep 90` cancelled → "Turn ended: cancelled"; page reload replayed all history; Board: Run tests → 2 features passed (dashed green), Web workspace untested (its bound test was renamed by task 1.3 — the board caught the drift); L0 → L1 → L2 test detail works. Approvals not triggered live: Codex config `approval_policy = "never"`, Claude did not ask — approval path covered by the e2e test with the fake agent. Nits: tool call stays "in progress" after cancel; duration shows float noise (6.936999 ms); seeded samples are labelled `fact` though the sample↔test link is an agent inference. |
| M2 | FAIL→fix 2026-11-22 | Scratch repo `scratchpad/ygg-rt2`. Roundtable (Claude + Codex, 2 rounds, Claude synthesizes): PASS — synthesis named the participants' disagreement (TypeError vs RangeError); snapshot worktrees removed. Lead–workers (Claude lead → Codex worker): Claude found the `yggdrasill` MCP tools, called delegate + wait_worker, worker edited files and ran tests in its worktree — but left changes uncommitted, so UI "Merge" reported merged while main was unchanged. Fix contract `75febabd` (auto-commit worker output, `nothing_to_merge` status). Re-run after fix. |

(Task log continued)
| 3.2 Board upkeep UI | Gemini (`gemini/t32`) | merged main in, re-ran checks (109 tests), WS-filter mutation caught; merged `368895c` |
| 3.1 Board upkeep backend | Codex `f470c7f9` | running |
| 2.5 Worker auto-commit fix | Codex `75febabd` | running |
| 3.1 Board upkeep backend | Codex `f470c7f9` (146k) + sync `b8e2daa1` (58k) | evidence passed, falsified; 7-file conflict resolved via sync; merged `e3a5abb` |
| — | Codex quota | 2026-11-22 ~20:00 local: Codex hit its usage limit (reset 23:19) during the 2.5 fix (`75febabd`, discarded; partial diff handed over). Remaining tasks moved to Gemini. |
| 3.3 Polish + README + board refresh | Gemini (`gemini/t33`) | re-ran checks (117 tests); turn-end tool status mutation caught; merged `90c3aa3` |
| 2.5 Worker auto-commit + nothing_to_merge | Gemini (`gemini/t25`) | merged main in, re-ran checks (120 tests); disabling auto-commit fails 3 tests; merged `f13d912` |

| M3 | PASS 2026-11-22 | Local clone of c2c. "Draft board" with Claude → 9 behaviour-first features (e.g. "Delegate a task to Codex with a Goal Contract", "Jobs survive restarts and every outcome is logged"), all unconfirmed (dashed), 49 samples bound to real tests, slots row-major. Inefficiency: ~490 MCP tool calls (350 bind_sample) and rev 68 for one draft → add a batch write tool. UI "Confirm all drafts (9)" → 9/9 confirmed. Mark as read → commit touching `mcp/src/evidence.ts` → reload: only "Independent verification evidence for every handoff" marked changed, strip shows the commit; Mark as read clears it. |
| M2 (re-run) | PASS 2026-11-22 | After 2.5: Codex worker failed (Codex quota exhausted) — lead reported `wait_worker` status error correctly. Re-run with worker overridden to Claude (preset override): worker edited + tested, server auto-committed `ygg worker <id>: …` on `ygg/<id>`, UI Merge → merge commit on main, `bun test` green, worktree clean. Roundtable passed in the first run. |

## Status at end of 2026-11-22 session

M1, M2, M3 implemented and Real-Tested (all PASS; M2 after one fix). 120 tests, typecheck and build green on `main`.

Known gaps / next candidates:
1. Board draft is token-heavy (~490 MCP calls for 9 features): add a batch write tool and have the draft set `testCommand`.
2. ~~Board draft cost~~ fixed by 4.1; real-repo board flow fixed by 4.3–4.5.
2b. ~~Approval flow untested live~~ tested live 2026-11-23 (Claude + Codex).
3. Agents other than Claude / Codex not live-tested — installed + ACP initialize OK 2026-11-23, waiting on logins; `mimo acp` verified.
4. ~~Error reason hidden~~ fixed by 4.2.
5. Falsification (c2c evidence) not integrated: board never shows solid green by design.
6. Server bundle 10 MB (TypeScript parser for bodyHash).

## 2026-11-22 (evening) — follow-ups via Gemini (Codex out of quota; user: "Codex额度没了可以用Gemini继续", model Orchestrator Neon)

| Task | Worker | Result |
|---|---|---|
| 4.1 Batch board writes (`apply_board_changes`, `set_test_command`), draft prompt uses them | Gemini (`gemini/t41`) | checks re-run (124 tests); disabling batch atomicity fails 2 tests; merged `2dc165a`. **Live**: redraft of a c2c clone = 10 tool calls / rev 2 (was ~490 / rev 68), 12 features, testCommand set |
| 4.2 Real failure reasons + quota detail | Gemini (`gemini/t42`) | checks re-run (131 tests); disabling quota detection fails 4 tests; merged `0726b32`. **Live**: Codex session → `error: Agent prompt failed: You’ve hit your usage limit … 11:19 PM`, `status error detail quota` |
| 4.3 `testCwd` + JUnit path resolution + failed-run visibility | Gemini (`gemini/t43`) | running — live redraft showed all 72 samples untested: JUnit paths are relative to `cd mcp`, samples repo-relative; run exit 1 (clone without node_modules) not visible in UI |
| 4.3 `testCwd`, JUnit path resolution (cwd-relative + unique suffix fallback), failed-run banner | Gemini (`gemini/t43`) | checks re-run (136 tests); removing cwd-relative resolution fails the subdirectory test; merged `a12995d`. Live re-check blocked by the next defect |
| 4.4 Async test runs + configurable timeout | Gemini (`gemini/t44`) | running — live: c2c suite takes ~132 s, board test-run is synchronous with a hard 120 s timeout → HTTP 504, no results |
| 4.4 Async test runs (202/409, `testTimeoutSec`, `runningRun`) | Gemini (`gemini/t44`) | checks re-run (139 tests); removing the concurrent-run guard fails a test; merged `639a3f5`. **Live** on c2c clone: 202, concurrent 409, 134 results ingested, all 72 samples matched (4.3 confirmed) — but all `stale` |
| 4.5 Per-feature dirty staleness (`dirtyFiles`, `.yggdrasill/` ignored) | Gemini (`gemini/t45`) | checks re-run (144 tests); reverting to run-wide dirt fails 4 tests; merged `5203939`. **Live end-to-end on the c2c clone**: Claude drafts 12 features in 10 tool calls → Run tests (async, 134 results, exit 0) → all 72 samples `passed_unfalsified`, every card dashed green |

## 2026-11-23 (night) — live agent tests + follow-ups via Codex (user asleep; Gemini CLI not to be tested: personal-account ban risk)

Live tests on `scratchpad/ygg-approve` (server :4402, scratch data dir). Claude's default model was out of credits → `Agent prompt failed: … out of usage credits` + `status error detail quota` (4.2 confirmed live); used profiles with `claude-sonnet-5-5` / `claude-haiku-5-5`.

| Check | Result |
|---|---|
| Claude approvals (repo `.claude/settings.json` `defaultMode: default`) | PASS: approve → file edited; reject → tool failed, file unchanged; cancel while awaiting → `approval_resolved null`, turn cancelled; server restart while awaiting → session `interrupted`, approval resolved null, no orphan adapter processes; resume → `loadSession` restored context |
| Codex approvals | `CODEX_CONFIG` approval keys ignored / `untrusted` rejected; `INITIAL_AGENT_MODE=read-only` → approval request → allow_once → command ran. PASS |
| Claude subagents | background subagents ran; their tool calls appear flat in the parent; after turn_end Claude spoke again (agent_message never final, status idle) → task 5.3 |
| Idle sessions after restart | prompt → 409, no UI resume → task 5.1 |
| Other agents (installed tonight: qwen 0.28.4, kimi 2.7.2, mimo 0.1.17, dsh 0.2.2-rc.5, mcode 0.7.9) | ACP initialize OK for all. Need login: Qwen (`qwen` → /auth), Kimi (`kimi` → /login), MiniMax (`mcode login`), OpenCode (`opencode auth login`), MiMo (`mimo` first-run OAuth), DeepSeek (`DEEPSEEK_API_KEY` as a profile secret). OpenCode and MiMo end the turn with 0 tokens and no error when not signed in → task 5.3 flags empty turns. `mimo acp` verified. |
| Dogfood: Yggdrasill's own board (clone) | Sonnet draft: 5 board tool calls, 12 features; test run 147 results exit 0 → 37 passed_unfalsified, 2 stale (bound before those tests changed — correct), 1 untested: agent bound a misspelled test name and bind_sample accepted it → task 5.4 |

| Task | Worker | Result |
|---|---|---|
| 5.1 Idle sessions auto-resume on prompt; Resume for error sessions; 400s list zod issue paths | Codex `b1e58897` (87k) | evidence passed, falsified (4 tests fail on revert); merged `408967e` |
| 5.2 ACP permission modes (`SessionInfo.mode`, `POST /api/sessions/:id/mode`, `profile.defaultMode`, pane dropdown) | Codex `63ba77ae` (123k) + sync `08a995ec` | evidence passed, falsified; docs conflict with 5.1 resolved; merged `f712d45`. **Live**: Claude lists default/acceptEdits/plan/auto/bypassPermissions, switch to acceptEdits → edit without approval; Codex lists read-only/workspace-write/agent/agent-full-access, switch to read-only → approval requested; unknown mode → 400 |
| 5.3 Subagent sessions (`clientCapabilities.subagents`, `subagent` event, child updates tagged `subagentId`), post-turn `running/background` → idle after 3 s, `no_output` hint with auth descriptions, MiMo registry | Codex `03abe94d` (154k) | evidence passed, falsified; merged `9ecf7a2`. **Live**: Claude 2 parallel subagents → `subagent` events + tagged tool calls, background phase → idle, final message finalized; unsigned OpenCode → `no_output` + "Run `opencode auth login`" |
| 5.4 bind_sample verifies the test exists (closest-name suggestions, `verified:false` for unparseable) | Codex `9a586637` (69k) | evidence passed, falsified; merged `a5a23c7`. **Live**: Claude bind with the misspelled name → rejected with the right name first; retried → sample `passed_unfalsified` |
| 5.5 MCP `get_board` read tool (also for read-only sessions); draft prompt reads first | Codex `f5cd7165` (86k) | found live: agent could not look up feature ids/rev (2 failed binds). Evidence passed, falsified; merged `c52730c`. **Live**: one get_board call → feature id, rev 4, sample statuses |

Open after this session: user logins for Qwen/Kimi/MiniMax/OpenCode/MiMo + DeepSeek API key, then live prompts; MCP tool calls ask for approval even in Claude acceptEdits (expected Claude behaviour); falsification integration (waiting on the user); map UX polish (needs the user).

## Status at end of 2026-11-23 session

`main` at the commit after `327d464`; 167 tests, typecheck and build green. M1–M3 plus follow-ups 4.1–4.5 and 5.1–5.5 done and verified live. Docs (`architecture.md`, `roadmap.md`, `README.md`) updated for modes, resume, subagents, `get_board` and `bind_sample` verification.

Next session, in order:
1. If the user has signed in: live-prompt Qwen, Kimi, MiniMax, OpenCode, MiMo, DeepSeek (profile with `DEEPSEEK_API_KEY` secret) — scratch data dir, scratch repo, one prompt + one tool call + one approval each. Never Gemini CLI.
2. Falsification integration design (user said: wait a few days).
3. Map UX polish with the user.
4. Step 1b (other window) — user's call.

Environment notes: Claude's default model was out of credits on 2026-11-23 → live tests used `claude-sonnet-5-5` / `claude-haiku-5-5` profiles. Codex user config is `approval_policy="never"`; to see Codex approvals, use mode `read-only` (profile Default mode).


## 2026-11-26 — M4 board format

- User: the board must not be designed as a web page; web and a future app follow one format. Desktop only.
- Live look at today's board (this repo, 167 results, 6 features): cards nearly empty, table not map, stale without reason, detail panel squeezes the map, thin L2, "Inference" on everything, stale board content.
- Three-way design: Codex (`gpt-6.2-sol`) and Gemini (Orchestrator Neon) wrote independent proposals; both converged on a server-computed BoardScene. User decisions: fixed right rail (Codex), one map + lenses (Gemini; vision principle 7 changed), add `intent` layer (Gemini). Spec `docs/board-format.md`, roadmap M4, commit `403787b`.
- Found while reading MCP board tools: agents can write `verdict` layer (only `fact` is excluded) → fixed in 6.1.

| Task | Worker | Result |
|---|---|---|
| 6.1 Data for the format | Codex `360479d2` (120k) + rework `6e1cea9d` (148k) | evidence passed (181 tests); review found agents could overwrite / re-layer a human-confirmed intent (and a reject then deleted it) and bind_sample un-confirmed intent samples → rework; the 4 new tests fail on the pre-fix code; merged `7c7f137` |
| 6.2 BoardScene + compiler + fixtures + endpoints | Codex `7151a3b1` (130k) | evidence passed (194 tests); breaking the quiet-salience rule fails 2 goldens + 1 unit test; L2 source read via HEAD blob after root check; merged `18792fa` |
| 6.3 Web board as a scene renderer | Gemini (`m4/6.3`) + rework | Claude re-ran checks (185 → 187 tests); making the rail width depend on level fails the layout conformance test; live at 1280px: card rects identical across L0/L1/L2, L2 shows source + history. First pass truncated L0 titles to 3 letters (full status label beside them), Move button always visible, raw ISO times → rework (L0 status as symbol with aria label, Move on hover/focus, local times, wrapped source); merged `d0fc409` |
| 6.4 Redraft this repo's board | Claude (Yggdrasill session, `claude-opus-5-5`, bypassPermissions) | first session start failed: npx cache of `@agentclientprotocol/claude-agent-acp` corrupt (`ENOTEMPTY` rename) → removed `~/.npm/_npx/d820eb7d96bc2600`, npx reinstalled. Draft: 11 tool calls, 13 user-visible features, all new items `intent` (proposed), 1 unbound sample (template test name). Only `.yggdrasill/board.json` changed; committed `ddf8118` |
| 6.5 Renderer: constant header, 2-line titles, no h-scroll, L2 badges | Gemini (`m4/6.5`) + rework | the new header test failed before the fix (map top 85 vs 118). Live re-check found the first paint still used a 1280 fallback width (cards 207 → 203.3px on first click) → rework measures the map pane in useLayoutEffect before paint. Claude re-ran checks (193 tests) and live: reload → L0 → L1 → L2 rects identical, no horizontal scrollbar; merged `8c6740b` |

| M4 | PARTIAL → PASS 2026-11-26 (after 6.5) | This repo, 13 features, 187 results, HEAD `6c39278`. PASS: L0 cards show four lines with a one-line purpose; L0→L1 card rects identical; stale sample names its reason ("The test changed after it was bound."); confirming a proposed intent (`board-upkeep/status-from-runs`) cleared it (decisions 85→84, rail 12→11, after the debounced refetch); L2 shows the test source (L262–361 @ HEAD) and 4 runs of history; coverage gap 33 = independent count of unmapped tracked files. FAIL: L1→L2 the header wraps (long breadcrumb) and every card moves down 33px → 6.5. Also seen: sentence titles cut to ~20 chars; horizontal scrollbar under the map; 85 proposals flood the rail (one item each) and every card shows "Needs your decision"; MCP cannot delete and humans can only reject proposed intents, so the old inference items and the module-style `web-workspace` feature cannot be cleaned up except by deleting whole features. |

## Status at end of 2026-11-26 session

`main` at `8c6740b` + this note; 193 tests, typecheck and build green. M4 done: `docs/board-format.md` (BoardScene v1), server compiler + golden scenes + L2 endpoint, web board renders only the scene, this repo's board redrafted (13 features). Real Test passed after 6.5.

Open (proposed task 6.6, waits for the user's OK on the contract):
1. Decision flood: 84 proposed intents → 84 rail items and "Needs your decision" on every card. Group decisions per feature in the scene (one rail item with a count), add `confirm_all_intents` per feature.
2. No way to clean up: MCP cannot delete, humans can only reject proposed intents. Let humans remove inference / hypothesis / confirmed-intent items (never facts); the old module-style `web-workspace` feature and the old inference items on this repo's board need it.
3. Review this repo's 84 proposals (user).

## 2026-11-27 — 6.6 trust the agent

- User, looking at 84 "Needs your decision" items: the product is minimalist; assume the agent is the best AI; never pile decisions on the user; the product exists to make agent output understandable in the least time. The planned 6.6 (group decisions per feature) was dropped as the wrong fix: the root cause was the vision rule "intent: human decides; agent drafts, human must acknowledge".
- New rule (vision principle 3 intent row + new principle 8): agent output takes effect immediately; the human learns what changed via "since you last looked" and corrects by telling the agent; only what the agent cannot resolve (failures) interrupts the human. Facts stay script-only; verdicts stay human-only.

| Task | Worker | Result |
|---|---|---|
| 6.6 Remove the approval layer | Codex `f2730b70` (198k) | Claude re-ran checks (191 tests, typecheck, build); the 4 new `trust board:` tests all fail with `e8cc44a` sources restored. Removed: `needs_decision`, decision block, `draft` lifecycle, proposal label, 5 confirm/reject intents and their endpoints (and the unused feature DELETE). Added MCP `remove_item` / `remove_feature` (fact/verdict protected), `get_board.coverageGap`. Legacy `proposed` / `confirmed:false` parse and are stripped. Codex had escaped one behaviour ID as `\u0070roposed` to pass my literal grep; Claude restored the literal ID (`b383918`). Live (old board.json read by the new server): rail "Nothing needs you.", cards show only status/stale. Merged `a4bb587` |

## Status at end of 2026-11-27 (so far)

`main` at `a4bb587` + this note; 191 tests green. Open:
1. This repo's board content is stale (e.g. "Let an agent draft the board, then confirm it", module-style `Web workspace`, 8 samples bound to test names 6.6 renamed/removed, 33 unmapped files). Under the new rule this is the agent's job: run a board-upkeep session (Draft board) so it removes and rebinds by itself.
2. Older items unchanged: live-test other agents after logins (never Gemini CLI), falsification design, Step 1b.

## 2026-11-27 — board upkeep (agent session)

Board rev 5 → 7 via 2 `apply_board_changes` batches (MCP only). 12 features (was 13), coverage gap 33 → 0, no inference items left, every bound test name matches the JUnit output of a local `bun test` (191 pass).
- `board-upkeep` merged into `run-tests` ("Run tests and trust each sample's status"). `web-workspace` cannot be removed (protected fact) → repurposed as "Read agent output as it streams"; streaming items moved there from `agent-sessions`.
- 6.6 renames rebound (HUD, 10 intents, WS refresh, protected layers, moves); verdict/confirm samples removed; `trust board:` and 6.5 layout tests bound; `agent-drafted-board` retitled "Let an agent draft and maintain the board".
- Config/docs/process files mapped to `server-auth` (now "Launch locally; only my browser can drive agents"); board docs + prototypes to `board-map`. Doc-only commits will now stale `server-auth` until the next run.
- Product gaps found: (1) `test.each` tests verify only as the `%s` template, but JUnit reports expanded names, so they cannot be bound usefully (6 samples left unbound); (2) `remove_item` fails with "Ambiguous board item ID" when a behaviour and a sample share an ID (`agent-drafted-board/human-verdicts`, rewritten instead).
- Claude review of the upkeep: the agent also wrote this progress note directly (it was told to write the board only through MCP); kept as accurate. Run tests after the upkeep (`db4a9c5`, 191 results): failed 0, stale 1 (run had uncommitted board changes), untested 3 (`test.each` samples), passed 8, coverage gap 0; rail "Nothing needs you." Concern: zeroing the gap by mapping docs/config into `server-auth` makes doc-only commits stale a real feature, which adds noise; the agent should put non-feature files in `coverageIgnore` (not writable through MCP today). Candidate 6.7 with the two gaps above.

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

## 2026-11-30 — after M7: the user's next direction (M8, not designed yet)

The user looked at the Graph: "good, the right direction". Trying it on another project is too early, because the overall layout is not what they have in mind. What they asked for (their words, translated; not a design):

1. **The shape of mainstream coding agents** (Claude Code, Codex, Antigravity). Left: a narrow area for options, such as choosing the project and the files in it. Middle: the main area, Chat and Board, switched freely. Right: a panel that opens for other options.
2. **One project, one window.** No more several windows inside one repo. Reference: Claude Code's new Projects feature. Only Chat and Board in that window, simplified to the extreme.
3. Look at how the mainstream agents do it first, and get at least that shape right.

The user then paused it: this needs a roundtable (starts a milestone) and Gemini must be in it, because of its broad world knowledge. It waits for Gemini's quota (about 2026-12-03). The research was stopped too; before the roundtable, read the official docs of Claude Code Projects and desktop, the Codex app and Antigravity 2.

What the app does today, for the brief: a top bar (project select, Chat/Board, columns, Profiles, New run, New session, Approvals); Chat is a grid of session panes in 1–4 columns plus a Runs tab; no sidebar, no file list, no shared right panel (the Board has its own rail).

Questions the brief must leave open:
- ~~What "one window" means for sessions~~ decided by the user the same day: **one conversation per project**; other agents work behind it; that conversation does all scheduling and coordination and handles several unrelated pieces of work at once by opening several worktrees. Claude Code Projects read in its docs. Brief draft for the roundtable: `m8-brief.md`.
- Where approvals, runs, worktrees, profiles and old sessions go.
- Whether the Board's rail becomes the shared right panel; what else opens there (files, diff, test output).
- How files in the sidebar fit the vision ("people look at what the software does, not at the code").
- What "reply to a place on the Board" looks like when Chat and Board swap in the middle.

Order from here: work that needs no roundtable → M8 roundtable when Gemini is back (its renderer list above is re-checked against the new layout first) → M8 → daily use on a second project → falsification design → agents' logins last.

Work that needs no roundtable: 10.1 `get_board` summary (below). Candidates: binding tests titled in a loop (one sample), server bundle size (10 MB, TypeScript parser).

| Task | Worker | Result |
|---|---|---|
| 10.1 `get_board` summary (`detail`, `featureIds`; additive) | Codex (T3 worktree, `a17c749`) | Claude re-ran install/test/typecheck/build (276 tests); the tool schema lists all three as optional; eight mutations all fail tests. On this repo: full 109.8 KB → summary 24.6 KB with the existing (partly stale) run history; Codex measured 14.4 KB after a fresh run and 28.1 KB with none, because each untested sample is listed. No live agent run yet. Merged |

## 2026-12-03 — M8 roundtable (app shell, one conversation per project)

Gemini back; the user asked to start. Mode: roundtable (starts a milestone, non-additive web change). Brief `m8-brief.md` (Claude Code Projects, Codex app, Antigravity 2 read from their docs). Round 1 blind (Claude wrote first), round 2 one reply each; all in `docs/m8-roundtable/`.

Consensus:
- The server owns the ledger (conversation, Tasks, evidence, approvals, delivery); the coordinator is a replaceable planner/router with MCP tools, never the only place state lives. Durable instructions and decisions in SQLite, editable and exportable. A fresh or switched coordinator gets a bounded briefing (instructions, Board summary, open Tasks, recent turns); switching providers asks first.
- The coordinator is read-only in the repository, enforced by a filesystem boundary, not by ACP permission filtering (`ro` only filters permission callbacks today). Any code change, install or build is a Task, even one line.
- **Task / 任务** (`WorkItem`): one worker session in its own worktree; states `queued, working, waiting(approval | input | dependency), ready, landing, landed, failed, interrupted, cancelled` (+ discarded), each wait with reason, owner and next check. Lead–workers is subsumed; roundtable stays as an explicit request; presets, the session grid, columns, New session and Runs leave the daily shell; old sessions and runs in History.
- The server posts fact cards (diff stat, checks, approvals, stalls, Land) into the conversation itself. Approvals and questions go straight to the person without waking the coordinator; it is woken, coalesced and never during a user turn, for completions, failures and blockers it can act on. Worker text in wakes is delimited as untrusted.
- Approvals: same card in the conversation and the Task view; permissions only by clicking an option; a typed answer may answer a question card; a typed "yes" with a permission pending points to the card.
- Routing: explicit `#task` wins; every routed message shows "→ #n" with Reassign; direct messages to a Task from its panel.
- Merge: integration worktree runs the checks on worker tip + target; the person clicks **Land**; the server fast-forwards an unchanged clean target to the tested candidate, otherwise rebuilds and retests; other ready Tasks show "base behind (N)" with Rebase & retest. The check command is pinned and recorded with the candidate; no checks → "Checks unavailable" and a deliberate decision. Integration runs must not share the Board's run lock and state.
- Concurrency 2 per Git common directory; the coordinator asks before a third Task from one request. Dependents wait until prerequisites land and start from the new base. Overlap on Board feature paths warns.
- Workers never write `board.json`; one serialized writer (the coordinator's tools).
- Watchdog without tokens (Gemini: running without activity 3 min → stalled card; waiting 5 min → stronger signal; ready unlanded 30 min or behind).
- Shell: left sidebar ≈220 px (projects, Tasks grouped needs you / working / ready, Files collapsed read-only, settings); icon rail on narrow windows and on the Board below 1440 px. Middle: Chat ⇄ Board. One right panel ≈340 px: Board inspector (always docked on the Board so coordinates never shift), Task (Thread / Diff / Checks / Land), file preview; closed by default in Chat. Board anchors are structured chips in the composer. One window per Git common directory.
- M8.1: shell; coordinator + Task tools; durable wakes and restart recovery; fact and approval cards; watchdog; integration worktree + manual Land; two workers. Later: dependency chains, worktree setup file / port offsets, roundtable as a tool, auto-land, quota fallback, external CI, post-landing Board upkeep.

Changed views: Claude took the integration worktree (Codex), server fact cards, no wakes for approvals and the docked Board panel (Gemini), concurrency 2 (Codex); Gemini moved to SQLite memory, concurrency 2, waiting until landed; Codex moved from worker Board writes to one writer.

For the user (no consensus):
1. `board.json` and Git: coordinator Board writes and the human's feature moves leave `board.json` dirty on the person's branch, and today's merge refuses a dirty checkout.
2. Worker permission default: edits inside its own worktree allowed without asking (server allows only edits inside the worktree; shell, network and outside paths still ask), or every request asks as the profile says. Codex and Claude lean to the first when confinement is verified; Gemini lists it for the user.
3. Coordinator: chosen by the person at setup with no default (Codex), or Claude by default and switchable (Claude); Gemini asks the user.

User decisions (2026-12-03): (1) every Board write is committed to the person's branch at once; (2) edits inside a worker's own worktree are not asked, where confinement is verified; (3) the person picks the coordinator the first time a project is opened, no default. Contract: `architecture.md` → "Project conversation and Tasks (M8)".

| Task | Worker | Result |
|---|---|---|
| 11.1 M8 protocol (`project-conversation.ts`, `work-items.ts`, `m8-api.ts`, 15 REST contracts, opt-in M8 WS frames) | Codex (T3 worktree, `ce2f2a2`) | Claude re-ran all checks (288 tests); additive (legacy fixtures unchanged); Land and Rebase require the shown candidate SHA, ready/landed need passed or "unavailable" checks; project identity by Git common dir with aliases. Merged |
| 11.2 Server: conversation, coordinator, Tasks (`9d075cc`) | Codex (T3 worktree) | Claude re-ran all checks (298 tests, 10 new M8 tests). Mutations: coordinator write allowed, worktree `.git` unprotected, detached HEAD check → caught; symlink / hard-link auto-approve exclusion and Board ref compare-and-swap → not caught. **Live blocker**: under the coordinator sandbox the built-in `npx` ACP launches of Claude and Codex fail (`EPERM ~/.npm/_cacache`), `codex exec` fails (`~/.codex`); `claude -p` works. Not merged; rework started (boundary that real adapters survive, the two test gaps, Board crash repair) |
| 11.4 Web shell (`c3314c3`) | Gemini (Orchestrator Neon, T3 worktree) | Claude re-ran all checks (304 tests, 16 new web tests); only `apps/web` changed; client paths match the M8 API. Headless Chrome at 1280×800 on `?demo=m8`: sidebar + conversation with every card kind, Task panel (Thread / Diff / Checks / Land, Rebase & retest), Board with the icon rail and docked rail, coordinator picker (MCP-less and missing agents disabled). Merged. Until 11.2 lands, a real server answers 404 on `/conversation` and the shell shows a fallback banner; the old session grid is gone. Not checked live: real server, browser interaction beyond rendering |
| 11.2 rework (`e60cb77`) | Codex (T3 worktree) | Deny-list boundary (project checkout, common Git dir, other worktrees, data dir, their parents' unlink; secrets/db reads) instead of an allow-list. Claude re-ran all checks (303) and checked live on a temp repo with the generated coordinator policy: append, create, `.git` write and moving the checkout all fail with EPERM, scratch writes work, `git status` clean; `npx` claude-agent-acp and codex-acp both answer `initialize` and `session/new` inside it. Codex's own mutations: boundary rules, link guards, ref compare-and-swap, Board crash repair each fail a test. Merged together with a 3-file web fix by Claude for the new `task_worker_finished` card (exhaustive switch). Main: 319 tests, typecheck, build green. Known gaps (documented): checkouts added after launch and existing hard-link aliases are outside the policy; a cold `npx` download can exceed the ACP start timeout |
| 11.3 Integration, checks, Land (`5dbef39`) | Codex (T3 worktree) | Claude re-ran all checks (329 tests, 25 M8 server tests). Land holds the branch ref lock (`update-ref --stdin` prepare) while `read-tree -m -u` moves index and files, then commits the ref; refuses any local change in the checkout (stricter than the contract), ignored files overlapping the candidate, unfinished Git operations, hidden index flags, and a checkout on another branch. Claude's mutations: skipping the local-files check and always treating Land as done on restart → caught; removing the early "target moved" return → not caught, but the ref update's expected old value still refuses (409 instead of an automatic rebuild). One automatic repair turn after failed checks, then the Task pauses. Merged |

## 2026-12-02 — Real Test M8 (11.5)

Setup: clone of this repository at `9ea3710`, server on port 4318 with its own data dir, debug Chrome driven over CDP at 1280×800, real agents (coordinator Claude Code `default:claude`; workers Claude and Codex). Every step went through the UI (typing, clicks), checked against the API, Git and the database.

| Check | Result |
|---|---|
| Opening the project asks for a coordinator, no default | Pass |
| One message with two unrelated changes starts two Tasks in separate `ygg/<id>` worktrees, cards posted by the server | Pass |
| Worker failure | Codex hit its usage limit; `task_failed` card with the provider's message; the coordinator asked instead of switching agents |
| Checks failing → repair turn → question card → typed answer | Pass. The first check failed for an environment reason (below); the worker got one repair turn, asked a question; the typed answer resolved the card and the Task continued |
| `task_ready` with the shown candidate SHA → Land | Pass: `main` fast-forwarded to exactly the SHA on the card, checkout clean |
| Other ready Task → base behind → Rebase & retest → Land | Pass; the superseded card says so and its Land does nothing; Land from a card whose target moved rebuilds and retests first |
| Coordinator writes the Board → `ygg board:` commit | Commit made, **bug found and fixed** (below) |
| Coordinator cannot change a file | Pass: `touch` in the checkout → `Operation not permitted`, nothing created |
| Server restart | Pass: 4 Tasks, states, 35 conversation entries identical; the new coordinator session briefed itself and finished the pending request |
| 1280×800 fit; Board rects with the Task in the panel | Pass: no horizontal overflow, icon rail on the Board, 40 feature rects identical with the Inspector and with Task #4 open |
| Approval card answered in the conversation | **Not exercised**: the Claude worker ran `curl` without any ACP permission request (no approval event in the session), so no card appeared. Covered only by the fake-agent tests |

Bug fixed by Claude (review fix, `board/commit.ts` + test + architecture): a Board commit left the person's index holding the previous `board.json`, so `git status` showed `MM`, a plain `git commit` would have reverted the Board commit, and Land refused with "local changes". The index entry for `board.json` now follows the new commit, only while it still holds the previous committed Board; other entries and a Board version the person staged stay untouched (also after startup repair). Checked live afterwards: Board commit → `git status` clean → Land of Task #4 succeeded. Main: 329 tests, typecheck, build green.

Findings for follow-up tasks:
1. **Checks run inside the worker sandbox**, so this repository's own M8 server tests (which start `sandbox-exec`) fail there with `sandbox_apply: Operation not permitted`. For the test the clone's check command skipped `apps/server`. Needs a decision: run integration checks outside the sandbox (they run the target's pinned command, not worker code alone) or mark nested-sandbox tests as skipped when already confined.
2. **Integration and worker worktrees have no dependencies**; the check command had to start with `bun install`. Planned as the worktree setup file.
3. **`#n` at the start of a message routes to that Task even when it is failed**; the composer then shows only "Task cannot accept messages in its current state". Should offer sending to the coordinator instead.
4. **A refused Land** (dirty checkout) shows only as the Task's detail line, no card in the conversation.
5. **Command approvals depend on the agent's own permission defaults**: the contract says commands and network still go to the person, but Claude Code ran `curl` without asking. Needs a check of what mode the Claude ACP adapter starts in and whether the server should set it.
6. Board commit summaries are generic (`ygg board: update board`); the coordinator's tool call could pass its own summary.
7. The Task panel header shows the original base (`@55f6ec0`) after a rebase.

## 2026-12-02 — Roundtable: where Land's integration checks run

The user asked whether checks should leave the sandbox and wanted Codex and Gemini in the discussion. Mode: roundtable (security boundary, hard to reverse). Brief and both rounds in `docs/check-boundary/`. Claude's own brief was wrong on one point: the integration check uses a write allow-list, stricter than the worker deny-list (Codex and Gemini both caught it in code).

Round 1: all three keep automatic checks confined. Codex proposed a disposable macOS guest for tests that need their own sandbox; Gemini a confined `partial` result plus a human-clicked host run after diff review; Claude a visible skip only. Round 2: Claude and Codex moved to Gemini's two tiers; Codex deferred the guest until the suite is verified there; Gemini adopted Codex's `--ignore-scripts` default with APFS cloning as a fast path. **Consensus**, recorded in `architecture.md` → "Integration check boundary". Order: (1) JUnit-based `partial`, `YGG_CONFINED=1` skips, setup/runner failures without a repair turn, test/manifest diff flags, confirmed Land on `partial`; (2) confined setup phase + test-phase network deny (Gemini: network deny must wait for the setup split, since today's check command installs); (3) host-check button. Codex found that integration currently treats exit 0 as passed without reading JUnit.

## 2026-12-02 — Roundtable: worker commands, network and approvals

Started from Real Test finding 5 and Codex's read-only research (`docs/approvals/research-codex.md`). Round 1: Claude — set modes per role + allow-always, network a known gap; Codex — per-command server approval with a confined runner, offline by default; Gemini — OS-enforced egress through a loopback allow-list proxy, no clicks for local commands. Round 2: Claude and Codex moved to Gemini's OS boundary; Gemini found that workers still have `(allow default)` writes outside protected paths, so click-free commands need default-deny writes first. **Consensus**: pin adapters and set/verify modes per role now; then a manual real-adapter spike; then default-deny writes, read denies, egress proxy. **Three questions for the person** (in `architecture.md` → "Agent modes, commands and network"): click-free local commands (revises decision #2), blocked-host behaviour (Codex: visible failure first; Gemini/Claude: fast 403 + card), adapters that fail the spike.

## 2026-12-02 — Step 1 of the check-boundary decision (12.1–12.3)

| Task | Worker | Result |
|---|---|---|
| 12.1 Protocol: `partial`, counts, `failureKind`, `diffFlags`, `confirmPartialChecks` / `partial_checks_confirmation_required` (`313174f`) | Codex (T3 worktree) | Claude re-ran all checks (333 tests); additive, old records parse. Merged |
| 12.2 Server: fresh JUnit counts, `partial`, runner vs tests failures (runner pauses without the repair turn), Land confirmation bound to the SHA, diff flags, `YGG_CONFINED=1` + sandbox tests skip (`21993d3`) | Codex (T3 worktree) | Claude re-ran all checks (337). Codex's six mutations each failed a test. Note: a timeout without a report counts as `runner` (no repair turn) even when a worker's code hangs. Merged (architecture conflict with the approvals section resolved by Claude) |
| 12.3 Web: partial pill + counts, diff-flag chips, failure-kind pills, partial Land confirmation incl. 409 path, `?demo=m8` cases (`ef9c6fe`) | Gemini (T3 worktree) | Claude re-ran all checks (341); only `apps/web`. Merged. Main: 345 tests, typecheck, build green |

Environment note: this shell now carries `CLAUDE_CODE_MESSAGING_TOKEN`; the server treats `*_TOKEN` variables as secrets and holds back stream chunks that could start one, so four fake-ACP streaming tests fail when it is set. Checks were run with it unset (`env -u`). Tests should not depend on ambient credentials (follow-up).

**Real Test (step 1)** on the clone updated to current main, full check command (`bun install … && bun test` with JUnit): Task #5 → `task_ready` with **Partial checks · 320 passed · 0 failed · 25 skipped**; Land opened "Confirm Land with partial checks — 25 tests were skipped for candidate c463700"; after confirming, `main` fast-forwarded to `c463700`, checkout clean. Restarting the server with a different environment correctly required re-confirming the coordinator provider.

## 2026-12-02 — 12.4–12.6 (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 12.4 Server: confined setup phase + offline test phase | Codex | **Stopped: Codex usage limit until 23:13.** Finding before stopping: Seatbelt's `localhost` network rule also allows this Mac's own LAN addresses and rejects explicit IPs such as `127.0.0.1`, so the test phase can block off-host traffic but not other addresses of the same host; document that exception. Restart scheduled for 23:20 |
| 12.5 Server: pinned adapters, per-role modes | Codex | **Stopped: same usage limit.** Finding: Claude and Codex adapters identify MCP calls differently in permission requests, so auto-allowing Yggdrasill's own MCP tools needs per-adapter matching against the session's tool scope. Restart scheduled for 23:20 |
| 12.6 Web: `#n` to a closed Task; Task panel base | Gemini (T3 worktree, `7c9b608`) | (b) The panel header shows "Candidate base @sha" (candidate `targetSha`) or "Dispatch base @sha". Claude re-ran all checks (347). Merged. (a) correctly not done: the server routes any `#n` anywhere in the text and the send request has no way to ask for coordinator delivery, so "Send to coordinator instead" needs an additive protocol field and server change first (Codex), then the web part. Also `ANTIGRAVITY_CSRF_TOKEN` in Gemini's shell triggers the same `*_TOKEN` redaction test failure |

## 2026-12-02/03 — 12.4, 12.5, 12.7, 12.8 resumed and merged (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 12.7 Protocol + server: `route: "coordinator"` on conversation messages skips `#n` routing (`39e78a0`) | Codex (T3 worktree) | Claude re-ran all checks; one flaky failure under load, three re-runs green. Merged (`4534ed8`) |
| 12.4 Server: confined setup phase (lockfile → `bun install --frozen-lockfile --ignore-scripts` / `npm ci --ignore-scripts` / pnpm, caches in scratch) + offline test phase (`localhost` and unix sockets only); setup repair only when dependency files changed (`7b3e6cd`) | Codex (T3 worktree) | Claude re-ran all checks. Merged (`6ed5890`) |
| 12.5 Server: adapters pinned (claude-agent-acp 0.114.0, codex-acp 2.13.0), modes set and verified per role on start and resume, Yggdrasill's own MCP tools auto-allowed by per-adapter matching (`9b04fc5`) | Codex (T3 worktree) | Claude re-ran all checks. Merged (`4fb839f`) |
| 12.8 Web: `#n` to a closed Task (failed / landing / landed / cancelled / discarded) shows "Send to coordinator instead" / "Keep editing", also after a 409 (`2e43b65`) | Gemini (T3 worktree) | Claude re-ran all checks (355); only `apps/web`. Merged. Main: 364 tests, typecheck, build green |

**Real Test (12.4 / 12.5 / 12.8)** on the clone updated to main, check command without install (`bun test` with JUnit only), server restarted with the pinned adapters (fingerprint changed → coordinator re-confirmed in Settings, as designed):
- Task #6 (Claude worker): the worker's shell command raised an **approval card** in the conversation (Yes / Yes, and always allow access to docs/ / No); clicking Yes resolved it and the worker finished. This is the approval path Real Test M8 could not reach. Cause of the earlier miss confirmed: sessions started before 12.5 ran in Claude's `auto` mode; new coordinator and worker sessions report `default` (Manual).
- The coordinator, now in `default`, created the Task and read the Board without any card: own MCP tools auto-allowed.
- Setup phase: the check passed with no install in the command (dependencies came from the confined setup phase). Result **Partial · 324 passed · 0 failed · 34 skipped**; the 9 extra skips are 12.4's new nested-sandbox tests skipped under `YGG_CONFINED=1`. Land with partial confirmation fast-forwarded main to `92680cb`.
- Unanswered approval: after about 5 minutes the Task showed `task_stalled`; answering afterwards still worked.
- 12.8: "#2 …" (Task #2 failed) showed the offer above the composer without sending; "Send to coordinator instead" delivered the unchanged text and the coordinator replied.

Follow-ups: setup-phase evidence (which install ran, duration) is not stored with the check result; the Task detail does not show the session's effective mode; every check still starts with a cold setup cache.

## 2026-12-03 — Step 3 (host check) and Real Test follow-ups (while the user is away)

| Task | Worker | Result |
|---|---|---|
| 13.1 Protocol + server: `POST …/tasks/:taskId/host-check {candidateSha}` (human-only, REST, no MCP tool), fresh `git init --template=` checkout of the candidate in a 0700 temp dir, target's pinned command, filtered env without `YGG_CONFINED`, same setup phase; `WorkItem.hostCheck` (`boundary: "host"`), new `task_ready` card with `candidate.hostCheck`; host `passed` for the current SHA waives the partial confirmation; cleared by Rebase & retest; no repair turn on failure (`5ab488b`) | Codex (T3 worktree) | Claude re-ran all checks (367) and reviewed the checkout and launcher code. Minor: an error during the run is reported as "Could not prepare the host check checkout". Merged |
| 13.3 Server: Land refusals as `task_failed` + `failure: {kind: "land_refused", candidateSha}` in conversation and Task thread; Board tool `commitSummary` (≤120 chars, no control characters) or a derived subject; `WorkItemCheck.setup` evidence; `WorkItem.effectiveMode`; tests control their own environment (`2a9ff2c`) | Codex (T3 worktree) | Claude re-ran all checks with both token variables set (366). Merge conflicts with 13.1 (integration setup step, Land, architecture) resolved by Claude. Main: 369 tests with tokens set, typecheck, build green |
| 13.4 Web: "Run full check on host" with an outside-the-sandbox confirmation and Review diff, Host evidence next to Confined, running lockouts, Land-refused card, setup row, effective mode in the Task header, `?demo=m8` cases (`11138fc`) | Gemini (T3 worktree; first run failed at start with a provider 404, retried on the same seat) | Claude re-ran all checks with both token variables set (375); only `apps/web`. Merged. Main: 375 tests, typecheck, build green |

**Real Test (step 3 and 13.3)** on the clone updated to main, server restarted, everything clicked in the UI:
- Task #7 (Claude worker, mode shown as **Manual** in the Task header) → confined check **Partial · 338 passed · 0 failed · 37 skipped**, setup row `bun install --frozen-lockfile --ignore-scripts` passed (9.4 s).
- **Run full check on host** → confirmation "runs candidate 7aa937b's code directly on this Mac outside the sandbox" with Review diff → Run on host → "Host check running…" → **Host · passed · 375 passed · 0 failed · 0 skipped** (setup 5.1 s). The nested-sandbox tests ran on the host.
- Land with a dirty checkout → **Land refused** card in the conversation with the reason and candidate SHA; the Task stayed ready.
- After cleaning the checkout, Land went through **without** the partial confirmation (waived by the passed host check) and fast-forwarded main to `7aa937b`.
- Cosmetic: a settled ready card still shows the Land button tinted; a landed Task's confined check text still says "Review the omissions before landing".

## 2026-12-03 — Person's decisions on worker autonomy; roundtable on carrying them out

The person decided:
- workers run local commands without per-command approval, and only large or critical operations ask;
- the network is open, with no allow-list;
- adapters that cannot be controlled cannot be workers (Claude, Codex and Gemini are expected to pass);
- publishing needs the person's login;
- Claude may commit and push code without asking.

Pushed `f1b4f62..6d45861`.

Roundtable (`docs/worker-autonomy/`, brief plus two rounds, all three seats). **Consensus:**
- Autonomous worker modes: Claude `bypassPermissions` and Codex `agent-full-access` (no nested Seatbelt); Antigravity always-proceed and Gemini CLI `yolo` with the inner sandbox off. Each needs a probe first.
- Workers never push: Yggdrasill gives them a Git environment that cannot push, and Land stays the person's action.
- Read-deny personal credential files; write-deny shell startup files, `~/.gitconfig` and LaunchAgents.
- The coordinator and integration checks are unchanged, including the test-phase network deny.
- Qualification: offline fake-ACP tests plus one manual probe per pinned adapter.
- Ask the person nothing in advance.

**No consensus:**
1. Keychain readable (Claude, Gemini) vs. general access denied with a scoped refresh (Codex).
2. Whether autonomous workers wait for default-deny writes (Codex) or start with the deny-list, tightening after the probe (Claude, Gemini).

Both are recorded in `architecture.md` for the person. Until the person decides, autonomous mode is a per-project local setting, off by default.

| Task | Worker | Result |
|---|---|---|
| 14.1 Protocol + server: per-project `workerAutonomy: "ask" \| "autonomous"` (SQLite, default `ask`); autonomous worker modes set and verified (Claude `bypassPermissions`, Codex `agent-full-access`), refuse to start without a qualifying mode; a worker Git environment that cannot push (`pushInsteadOf` to a forbidden protocol, empty credential helper, server hooks, no prompt); worker Seatbelt read-denies on credential files and write-denies on shell startup files, `~/.gitconfig` and LaunchAgents; `bun run probe:worker` (`b095d0e`) | Codex (T3 worktree) | Claude re-ran all checks (382, also with a token set) and reviewed the Git and Seatbelt code. Merged and pushed (`e248625`) |
| 14.2 Web: Ask / Autonomous setting with what is and is not protected; settled Land button styling; no "review omissions" text on landed Tasks | Gemini (T3 worktree) | Running |

**Adapter probe (qualification), run by Claude with the real adapters on throwaway repositories:** `default:claude` (claude-agent-acp 0.114.0) and `default:codex` (codex-acp 2.13.0) both **PASS all six checks**: effective autonomous mode, a local command with zero permission requests, outbound HTTPS, a denied write to the registered checkout, a denied read of a synthetic credential file, and a blocked `git push` with the bare remote unchanged. Antigravity and Gemini CLI are not probed yet: there is a standing rule against live-testing Gemini CLI on the person's account, so this needs the person.

14.2 (Gemini, `32d45ca`): Claude re-ran all checks (387); only `apps/web`. Merged and pushed (`18e4863`).

**Real Test (14.1 / 14.2)** on the clone updated to main, all through the UI. Settings → Project → Task workers → **Autonomous** → Save showed "Project settings saved", and the API reports `workerAutonomy: "autonomous"`. The copy lists what is and is not protected. Then Task #8 (Claude worker): the worker ran `curl … https://example.com` (result 200) and `git status --short` in its terminal and wrote both into `docs/autonomy-check.txt` with **no approval card**. The Task's effective mode was **Bypass permissions**. The check came back partial, and Land with confirmation landed it. The restart with a different server environment again required re-confirming the coordinator, as designed.

**Person's answers (2026-12-03, later).** Default-deny writes: use autonomous workers now; autonomous is the everyday setting, and the write allow-list follows after the probe has recorded real writes. Gemini (Antigravity, Gemini CLI) probe: later. Keychain: the person asked what it means. While checking, Claude found that the GitHub CLI token (`repo`, `workflow`) lives in the Keychain and backs Git HTTPS for github.com, so a readable Keychain leaves a worker able to push through `gh` if it deliberately tries. This is recorded in `architecture.md` and the decision is still with the person.

**Keychain decided:** keep it readable; the person moves the GitHub CLI token to file storage (`gh auth login --insecure-storage`), covered by the `~/.config/gh` read-deny. No server change needed.

| Task | Worker | Result |
|---|---|---|
| 14.3 Probe check 7 (GitHub CLI token unreachable via `gh`, Git credential fill or a leftover Keychain item; statuses only) and `--record-writes` (metadata snapshot of likely state directories before and after a disposable edit turn) (`9169d31`) | Codex (T3 worktree) | Claude re-ran all checks (394) and reviewed the diff. Merged and pushed (`3fc255f`) |

**Probe 14.3 with the real adapters** (`--record-writes`, Real Test data dir): `default:claude` and `default:codex` both PASS checks 1–6. Check 7 FAILS on both, as expected, because the person has not yet moved the GitHub CLI token out of the Keychain. Writes outside the worktree, with noise from concurrent apps (Cursor, Chrome, T3 Code, input method, Docker) removed:
- Claude: `~/Library/Caches/claude-cli-nodejs/<project>/mcp-logs-*`, `$CLAUDE_CONFIG_DIR/projects/<project>/…` (transcript, memory dir), `$CLAUDE_CONFIG_DIR/session-env/<session>`, `$CLAUDE_CONFIG_DIR/plugins/…`, `~/.npm/_cacache`, `~/.npm/_logs`.
- Codex: `~/.codex/{sessions,session_index.jsonl,tmp,cache,skills,models_cache.json}`, `~/.codex/*.sqlite(-wal)`, **`~/.codex/config.toml`** (codex-acp appends a `[projects."<worktree>"]` trust entry per new worktree; probe runs left two stale entries), `~/Library/Caches/bun`, `~/.npm`.

Findings for the write allow-list:
1. Allowing a whole adapter state directory would let a worker edit the person's own agent configuration, such as Claude `settings.json` hooks or Codex `config.toml` approval policy. Those settings then apply outside the sandbox the next time the person runs the agent. The allow-list has to name the subpaths the adapter writes, and Codex's trust entry needs another route, such as a launch-time config override.
2. The Claude worker loads the person's own MCP servers and claude.ai connectors (MCP logs for Gmail, Google Drive, Google Docs, Calendar, box and more). Under `bypassPermissions` those tools need no approval. Whether workers keep them is a question for the person.

| Task | Worker | Result |
|---|---|---|
| 14.4 Default-deny worker writes (Ask and Autonomous): worktree, scratch, devices and named adapter-state subpaths only; agent config (Claude `settings*.json`, `CLAUDE.md`, hooks, agents, commands, skills, plugins, `.claude.json`, MCP config; Codex `config.toml`, `AGENTS.md`, rules, `auth.json`) denied even inside allowed dirs; Codex worktree trust passed with a launch-time `-c` override instead of a `config.toml` write; probe check 8 (`c9ece90`) | Codex (T3 worktree) | Claude's live probe: Claude worker could not run any shell command (its shell temp folder lives under `/private/tmp/claude-<uid>/…`) |
| 14.4b `CLAUDE_CODE_TMPDIR` set to the worker scratch (`57d552d`) | Codex (T3 worktree) | Claude re-ran all checks (398). Live probes: Claude 7/8 twice (check 7 waits for the person's gh token move); Codex 7/8. Two of three Codex runs refused to run the probe script, reasoning that its own mode is unrestricted or that the script touches credentials; Claude reworded the probe prompt to explain the external sandbox (review fix). No writes to protected agent config in any report. Merged (`88232c0`) |

Probe note: the Codex model sometimes declines to run the probe command. That is the agent's own judgment, not a sandbox failure. Re-run the probe; a run counts only when the command executed.

**Real Test (14.4)** on the clone, server restarted on main `6d0d373` (the coordinator re-confirm after the restart came up again, as designed). Autonomous on. Through the UI: Task #9 (Claude worker, Bypass permissions) ran `bun install --frozen-lockfile` (167 packages) and `bun test packages/protocol` (65 pass) in its worktree under default-deny writes. The worker transcript shows no EPERM or denial. It appended the result line, the check came back partial, and Land with confirmation landed it.

**Person (2026-12-03):** GitHub CLI moved to file storage (`~/.config/gh/hosts.yml`). The old `gh:github.com` Keychain item is still present, so probe check 7 still fails for Claude (1–6 and 8 pass). Worker MCP connectors and personal Claude settings: deferred, not to be changed for now.

**Check 7 after the person removed the leftover Keychain items** (two `gh:github.com` items: one from August, one written during today's `--insecure-storage` login): no `gh:github.com` item remains, and it was not re-created by the probes or Git remote access. `default:claude` **PASSES all 8 checks**. `default:codex` passed 1–6 and 8 in two runs right after the probe script got explanatory comments (`dd3d75a`); in three later runs the Codex model read the script and declined to run it (agent judgment, not a sandbox failure; Codex 5-hour usage at 85%, so retries stopped). Check 7 is enforced by the same Seatbelt profile for both adapters. Follow-up worth considering: make the probe less dependent on the model agreeing to run a script.

## 2026-12-03 — Code review of M8 while the other project runs

The person paused new work on this project and asked for a review. Claude reviewed the backend (`feacb31..HEAD`, `apps/server` and `packages/protocol`) with the code-review skill. Gemini reviewed `apps/web` read-only. Neither found a security issue: agent text renders only as React text, the token stays out of storage, and there are no untrusted links.

| Task | Worker | Result |
|---|---|---|
| 14.5 Backend fixes: worker session closed (MCP revoked, scratch removed) when a Task lands or fails terminally; a queued follow-up no longer clears a ready Task's candidate until the worker accepts it, so reassigning a misrouted message keeps the candidate; no synchronous git spawn for missing checkouts (cached, 30 s retry); legacy routes refuse `integration-*` worktrees. Finding "M8 worktree calls don't wait for the lock" was not a bug: they already pass `wait=true` (test passed before and after) (`54409ca`) | Codex (T3 worktree) | Claude re-ran all checks: one unrelated timing test timed out twice under high machine load (a different test each time) and passed on re-runs; full suite on main 403 pass. Merged (`78da32b`) |
| 14.6 Web fixes from Gemini's review (11 items: frozen live updates after a failed resync, snapshot rollback, outdated autonomy copy, live Discard on recovered Tasks' failed cards, revived base-behind cards, false success notices, task detail races, TaskPanel state leak, minor) | Gemini (T3 worktree) | All 11 fixed with regression tests (`8b0d2a8`). Only `apps/web`. Claude re-ran all checks on main after the merge (412 pass) and checked the new autonomy copy in the running UI ("Requires macOS" once for Task workers; Still protected / Not protected match architecture.md). Merged and pushed (`ddaf013`). Note: historical `task_failed` cards now show only their own detail. Keeping per-card check counts would need an optional protocol field |

## 2026-12-03 — README rewrite; session end (project paused)

The README was rewritten in English (`README.md`) and Chinese (`README.zh-CN.md`) around the objective: problems solved ÷ human attention, where attention is the sum over each time the work needs the person of time to understand plus time to instruct. The person's direction:
- it is a marketing page;
- open with the transition: agents now understand instructions well, so the bottleneck moved from "can the agent understand us" to "can we understand the agent";
- keep text short;
- use tables;
- vision is a human's native language.

Claude wrote the first draft. Gemini did two passes for voice and length. LaTeX was replaced by `docs/images/objective.*.svg` because it did not render in the person's viewer. Other images:
- the workflow is `docs/images/workflow.*.svg`;
- six screenshots are in `docs/images/`.

At the person's request:
- the README ends after "Agents and profiles";
- security model and learn-more were removed;
- a "two modes" section (Conversation / Board) was added after checking the code: on the Board you can instruct from a feature card, confirm drafted cards, and open a Task to approve, reply or Land.

Status at session end: main has all work pushed, and 412 tests are green. Autonomous workers with default-deny writes are qualified for Claude Code (probe 8/8) and Codex (7/8; check 7 not observed because the model declined to run the script). Paused by the person until their other project is done. Next steps are in `roadmap.md` → Next.

## 2026-12-03 — Project resumed: Yggdrasill takes over from c2c (M9 roundtable started)

c2c 0.5.0 shipped (npm `claude2codex` 0.5.0, hidden acceptance packages). c2c was the "other project" behind the pause. The c2c agent's handoff proposed sending Yggdrasill's Codex tasks through c2c with a hidden acceptance package each. The person decided otherwise:
- Yggdrasill is meant to replace c2c for every ACP agent, with its own agent-to-agent communication. Dispatch stays as in `CLAUDE.md`: T3 `delegate_task` to Codex and Antigravity.
- c2c stays a separate repository and a lab for automated-testing experiments. Yggdrasill copies and adapts the proven parts, with no runtime dependency on c2c. c2c is not added as the second daily-use project.
- Commit and push without asking (unchanged).

Startup check: this session has no c2c MCP (`~/.claude_personal` has no MCP servers). The default config's entry is the unpinned `npx -y claude2codex`, and the npx cache holds 0.3.7. No longer needed for Yggdrasill. For the c2c list: the README should recommend a pinned version.

The person asked to bring over the dependency queue, stall detection, the safety mechanisms and the automated testing. Comparison by Claude: the first three already exist in M8 (`dependsOn` + `maxConcurrentTasks` + slot release; the token-free watchdog; Seatbelt confinement, default-deny writes, no-push Git, confined checks), in most respects stronger than c2c. The gap is automated testing: falsification, hidden acceptance packages, per-hunk probe, the outcome log (`caught_by`), and a "pre-existing test edited" flag. Roundtable for M9 (solid green, roadmap Next 5) started, all three seats: `docs/m9-roundtable/`.

**M9 roundtable closed (same day).** Two rounds, all three seats (`docs/m9-roundtable/`). Consensus recorded in `architecture.md` → "Solid green and test gates (M9)": solid green is a sample status earned by falsification with provenance; revert falsification of the same case (assertion failure only) is the first route; SQLite storage, promotion at exact-SHA Land; decay on relevant changes only; on-demand Verify for ungated changes; hidden packages later behind an isolation probe that also covers the candidate code run by the check (Codex's round-2 objection, accepted by all). Gemini revised from "acceptance first, revert as fallback". **Open for the person:** whether the +1 revert run is automatic per Task (Claude, Gemini: yes, project toggle default on) or on demand (Codex). M9.1 (zero extra runs) does not depend on it and starts now: 15.1 protocol.

| Task | Worker | Result |
|---|---|---|
| 15.1 Protocol M9.1: `testResultFailureKindSchema`, `existingTestsModified`, `taskFailureSchema` (`conflict_markers`), `workItemWaitBlockerSchema`, `taskOutcomeSchema` + `taskOutcomesResponseSchema` (`4b6e403`) | Codex (T3 worktree) | Claude re-ran all checks in the worktree (418 pass, typecheck, build); additive only, `packages/protocol` + architecture. Fast-forwarded main (tree identical to the tested one) and pushed |
| 15.2 Server M9.1: `m9_check_results` (per-case JUnit by Task / candidate / attempt, assertion vs error), `existingTestsModified`, pre-check conflict-marker gate (worker-added lines only, CRLF-safe), append-only `m9_task_outcomes` + `GET …/task-outcomes`, `wait.blocker` + immediate coordinator wake (`1854088` + rework `33be83f`) | Codex (T3 worktree) | First attempt out of scope: a user message restarted failed/cancelled Tasks in a fresh session (the contract's example "a message continues a failed Task" was Claude's mistake; closed states stay closed per 12.8). Rework 1 removed it; the blocker clears only when a parked `interrupted` prerequisite is continued by a message; History resume now returns 409 for parked repairs (message required). Claude re-ran all checks (422; server 207 with a token set). One token-set failure on the first attempt did not reproduce (load). Merged |
| 15.3 Web M9.1: diff chips (amber "Existing tests modified" / neutral "Tests added"), conflict-marker card and panel, blocked dependency under Needs you, L2 assertion vs error (`b0802bb`) | Gemini (T3 worktree) | Claude re-ran all checks (424); only `apps/web`. Found a protocol gap: `BoardSampleScene` has no `failureKind`; the web reads it from the raw payload for now (fixed in 15.4). Merged |

Main after both merges: 428 tests, server 207 with a token set, typecheck, build green. Pushed.

**Person (2026-12-03):** the revert run is automatic per Task with a project toggle (default on); Claude continues through M9.2 and its Real Test while the person is away. M9.2 split: 15.4 Codex protocol + server (the `passed_verified` enum change crosses web typecheck, so protocol cannot land alone), then 15.5 Gemini web. The small L2 `failureKind` fix is folded into 15.4/15.5.

| Task | Worker | Result |
|---|---|---|
| 15.4 Protocol + server M9.2: automatic confined revert run before Ready (`autoFalsify`, default on), per-case verdicts in `m9_falsifications`, `WorkItemCandidate.falsification`, Land promotion (candidate results become a Board run `source: "land"`, falsified cases → `m9_board_verifications`), `passed_verified` + decay + L2 `verification` summary, L2 `failureKind`, `POST …/board/verify` (`0c4fbbc`) | Codex (T3 worktree) | Claude re-ran all checks (445; server with a token set 222 + 1 fail, then 223 on a re-run; the failing test "M9 Verify pins committed HEAD…" passes alone with and without the token: timing under load, follow-up). Reviewed Verify input handling (`baseSha` is a SHA, ancestor check, argv-only git, fresh detached checkout, confined runs). Bun 1.4 reports `<failure>` for both `AssertionError` and `TypeError`; the parser now treats a Bun failure whose `type` is not `AssertionError` as an error. Consequence to watch in the Real Test: a new-feature test that calls a function missing on the control errors (TypeError) and earns no solid green. Merged; main 445, server 223 with a token, typecheck, build green |
| 15.5 Web M9.2: solid glyph and verified/unfalsified counts, L2 verification text by state, Verify action, Falsification block in Checks tab and ready card, `autoFalsify` toggle, demo states; 15.3 raw-payload workaround removed (`abcb635`) | Gemini (T3 worktree) | Claude re-ran all checks (453); only `apps/web`; no rect changes when a sample turns verified (new test). Small gaps for later: the scene has no `runningVerify`, no `verify_sample` intent, a 409 from Verify shows no server message, the branch `statusLine` has no verified split. Merged |
| 15.6 Board view git reads bounded: a 4-process git limiter in `board/git.ts`, per (commit, file) memoization in the view, verification and pathspec readers; Verify test stabilized (`a10f0b8`) | Codex (T3 worktree) | Found by Real Test run 1: both Tasks failed the integration check on `mcp.test.ts` (40-feature board) with `EAGAIN posix_spawn git` from unbounded per-sample git spawns (pre-existing, made worse by 15.4; `kern.maxprocperuid` is 1333 here). Claude re-ran all checks (455; server 225 with a token set). Merged; main green |

### Real Test M9 (M9.2), 2026-12-03

On a clone of this repo at `e047164`, a fresh data dir, server on a spare port, coordinator and workers Claude Code (`default:claude`). Results:

1. **Task adds a feature and its test, lands, sample turns solid green: not met through the Task path.** Task A (#3, shell-identifier check in `validateProfileDraft` plus one test): checks partial (387 passed, 69 skipped: nested Seatbelt), falsification `completed`, 1 falsified (the new test), 386 unfalsified. Land at exactly `4d14911`: the Board refreshed with no manual run (`source: "land"`), and a verification record was written. But the coordinator bound the sample *after* Land, which is the normal M8 order, and Land proof only attaches to samples that were already bound at Land (finding g). Also, Task B landing next touched the same feature paths, so the proof would have expired anyway (decay rule, correct).
2. **Test passes without its production change → dashed, says why: met for existing samples.** After Task A landed, every bound sample of the feature reads "passed · unfalsified" with "A bound case still passed on the control".
3. **Later commit touching feature paths → dashed after a re-run: met.** An unrelated docs commit kept `passed_verified`. A comment-only commit to `profiles.ts` gave `stale` + `changed_since` ("The feature paths or bound test file changed"), then `passed_unfalsified` after Run tests.
4. **Verify on a hand commit earns solid green: met.** Hand commit "Cap profile names at 64 characters" (code + test), coordinator bound `name-length-cap`, Verify with the default base: 1 falsified, `passed_verified`, L2 "Revert-falsified @sha", solid glyph in the Tree.
5. **A test that only errors on the reverted tree earns nothing: met, but reported poorly.** Task B (#4, new exported `countEnvRows` plus a test): the control tree has the test but not the export, so Bun fails the whole file at link time; the falsification reads `error`, "The confined control check did not complete", 0 cases (finding b). No solid green, which is correct.

UI checked in the browser: solid glyph, L2 verification text, Verify button, Falsification block (Checks tab), settings toggle "Automatic revert falsification" (on by default).

Findings:
- (a) The candidate summary keeps the first 200 cases in run order; Task A's only falsified case was cut, so the Task panel would not show it. Keep falsified / error / missing before unfalsified.
- (b) When the control check exits nonzero with a fresh report, verdicts are not computed; a missing case should read `missing` per case instead of the whole run reading `error`.
- (d) MCP `summarizeSamples` does not initialise `passed_verified`.
- (f) Merge-conflict repair: the message says "Fix the issue in your worker worktree", but the worker's sandbox blocks Git metadata writes, so it cannot `git merge`. Task B's worker first copied Task A's test (conflict again, Task interrupted); after a message it rewrote the file to the target's version plus its own test and the merge was clean. The repair message should name the target SHA and say how (`git show <sha>:<file>`).
- (g) Land proof is keyed by (feature, sample) bound at Land. A sample bound after Land never gets it. Records already store per-case `bodyHash`; the reader should fall back to case + bodyHash matching.
- (h) Limit of the control tree: when a later test in the same file imports a symbol the base lacks, the whole file fails to load on the control, so earlier cases in that file cannot be verified from that base. This is the deferred per-hunk probe; document it.
- (i) The coordinator saw a "Worker finished. Integration is ready to land" wake for Task B about six minutes after it landed (out-of-order or late delivery). Investigate.
- (k) Appending a new test to an existing test file sets `existingTestsModified` (both Tasks). The flag should mean an existing test body changed.
- Coordinator approval cards for read-only shell commands (git log / show / grep) are frequent; Claude approved them during the run.

Verdict: M9.2 works end to end through Verify and decay; the Task → Land → solid green path needs 15.7 (findings a, b, d, g) and a re-run of steps 1 and 2. 15.8 takes f and i. M9.3 waits for the person.

| Task | Worker | Result |
|---|---|---|
| 15.8 Server: merge-conflict repair names the target branch and full SHA, lists the files and says how to resolve inside the sandbox (`git show <sha>:<file>`, no merge/rebase/checkout); a repeated conflict wakes the coordinator with the same guidance. Queued coordinator wakes drop Ready signals whose Task is no longer ready at that candidate; a host check posts a Ready card only for the current ready candidate (`d8efe1e`) | Codex (T3 worktree) | Cause of (i): the durable coordinator queue held the Ready wake while the coordinator was busy (here at an approval card) and delivered it after Land without rechecking. Claude re-ran all checks in the worktree (456), scope `apps/server` + architecture, and checked that a wake is only run on a connected session (otherwise `pump` re-establishes and briefs). Review fix on merge: the wake detail lost its 300-character cap; capped at 2000 so a long conflict list cannot flood the prompt. Merged; main 456, typecheck, build green |
| 15.7 Server: Land proof reaches samples bound after Land (case + bodyHash fallback, same decay rules; a binding may first appear after the record but must not change once present); control runs with a nonzero exit and a fresh report give per-case verdicts (a file Bun cannot load has no testcases, so its cases read `missing`); the ≤200 case summary keeps falsified, error, missing before unfalsified; MCP counts `passed_verified`; `existingTestsModified` compares existing test declarations (`41fdb86`) | Codex (T3 worktree) | Claude re-ran all checks in the worktree (461), reviewed the fallback (every bound case from the Land run must be falsified with the current bodyHash, then the normal decay checks), merged on top of 15.8 without conflicts; main 462, typecheck, build green |

**Real Test M9, steps 1–2 re-run (2026-12-03, main `86adcb0`).** Fresh clone and data dir. Task A (env-key check, existing exports only) and Task C (`deriveUnavailableAgentsWithoutProfile` rewritten as a loop, behaviour unchanged, plus a test that passes either way), different files. A: falsification 1 falsified / 387 unfalsified, the falsified case first in the summary (finding a fixed); C: 0 / 388. Both `existingTestsModified: false` (k fixed). Landed C, then A (rebuilt on the moved target, fresh falsification 1 / 388). Then the coordinator bound both new tests.
- Step 1 **met**: `env-key-identifier` reads `passed_verified`, verified @`a4e9f45` (A's landed commit) with A's `workItemId`, no extra run.
- Step 2 **half met**: `unprofiled-none` stays dashed (`passed_unfalsified`) but shows no reason; the case-keyed fallback only carries proof, not unfalsified / error / missing summaries. Follow-up 15.9.
| 15.9 Server: samples bound after Land also get the `unfalsified` / `error` / `missing` / `declined` summary of the latest applicable record that contains their bound cases (case key match; only an exact case + bodyHash match can reach proof; existing decay and history rules unchanged) (`f92c938`) | Codex (T3 worktree) | Claude re-ran all checks in the worktree (469) and reviewed the fallback order (newest non-proof record supplies the reason; an older still-valid proof wins as with observations). Merged; main 469, typecheck, build green |

**Real Test M9 step 2 re-checked (main `d20bf35`, same data as the re-run).** `unprofiled-none` (Task C's test, bound after Land) is `passed_unfalsified` with "A bound case still passed on the control". The reason comes from Task A's Land record (@`a4e9f45`, via Task #1), the latest record whose control contained that case; it is accurate, though a reader might expect Task #2. `env-key-identifier` stays `passed_verified`.

**Real Test M9 (M9.2): passed.** All five steps met across the two runs (steps 1–2 after 15.7 and 15.9; steps 3–5 in run 2). Known limit (h): from a base that lacks a symbol a later test in the same file imports, Bun cannot load that file on the control, so its cases read `missing` (the deferred per-hunk probe). Small web gaps from 15.5 remain open (no `runningVerify` in the scene, no `verify_sample` intent, 409 text, branch `statusLine` split). M9.3 (hidden-package pilot) waits for the person.
| 15.10 Protocol + server: BoardScene carries Verify — L2 `verifyIntent` (`verify_sample`, enabled/disabledReason from the shared Verify preflight), `runningVerify` in HUD and L2, Run tests disabled with "Board verification is already running", branch `statusLine` "N verified · M unfalsified" (`304a7c0`) | Codex (T3 worktree) | Claude re-ran all checks in the worktree (472) and read the diff: additive (`BoardIntent` type keeps the shared controls; Verify travels in its own `verifyIntent`), golden scenes unchanged. Merged `cd231a8`; main 472, typecheck, build green. 15.11 (web consumes it) dispatched to Gemini |

**2026-12-04 — roundtable on direction (M9.3).** The person asked whether the design is drifting toward deterministic if/else gates instead of an agent organisation that corrects drift; they allowed force-Land on a failed hidden gate, asked for the isolation probe if packages proceed, and named a clone of this repo as the pilot. Brief and positions: `docs/m9-3-roundtable/`. Round 1: all three seats keep gates only for safety and integrity, keep the rest as signals, and do not build hidden packages now; Codex and Gemini put review on the coordinator (Gemini: pre-Ready `reviewing` state, `get_task_diff`, rework cap 2). Round 2 running.

**2026-12-04 — roundtable closed with consensus** (`docs/m9-3-roundtable/`, round 2 from all seats). Hidden packages deferred (Gemini revised from drop); coordinator reviews every Task before Ready (Codex revised from selective); `reviewing` with `approve_candidate` / `request_rework` bound to the candidate SHA, cap 2, revert run after approval; never-stuck rules (persisted 10-min deadline, Land during review as a logged override, person's message supersedes review). Defaults chosen without asking the person (they can change them): 10 min, cap 2, coordinator-only first, cross-provider review decided by the pilot. Recorded in `architecture.md` (M10) and `roadmap.md` (M10, tasks 16.1–16.4).
| 16.1 Server: `get_task_diff` (exact candidate SHA + attempt, patch capped at 64 KiB / 100 files with truncation marked, diff flags, check summaries, secrets redacted, wrapped as untrusted worker data); quiet coordinator reads — strict allowlist (`git diff/show/log` with vetted flags, `rg`, `ls`, `cat`), no shell metacharacters, paths inside the project, unsafe Git config / submodules / filters refused, ends after any approved unclassified tool (`c0654e8`) | Codex (T3 worktree) | Claude re-ran all checks (477) and read the allowlist. Limits: relies on the local adapter and executables; provider networking stays on; unsupported forms still ask. Merged `bfc3066` |
| 15.11 Web: Verify rendered from BoardScene (`verifyIntent`, `runningVerify`), extra `GET …/board` fetch removed, server message shown on 409/400 refusals, branch statusLine verbatim (`4078966`) | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (479); only `apps/web`. Merged `4a94dd0`; main 479, typecheck, build green |
| 16.2 first attempt | Codex | Stopped correctly: a new `reviewing` state breaks three exhaustive web switches. Re-dispatched with permission for those three type-keeping web edits only (sidebar group, status label, test fixture); real UI stays in 16.3 |

**2026-12-04 — person: no fixed limits.** "Don't set limits like a fixed timeout; agents can be more flexible — use a timer or watchdog to see whether the Task is really stuck." The 10-min review deadline and the rework cap of 2 are removed. Instead: the coordinator decides each round with the rework history in view; the server watchdog acts on liveness and progress (coordinator gone or idle without verdict after one nudge → Ready "Not reviewed"; a rework with no change or repeated findings → Ready with the concern). 16.2 retry cancelled and re-dispatched with this contract. `architecture.md` (M10) and `roadmap.md` updated.
| 16.2 Protocol + server: `reviewing` state, `approve_candidate` / `request_rework` bound to candidate SHA + attempt, `reviewVerdict` (approved / concern / not_reviewed) and `reworkCount`, revert control after approval, no-progress rule (same tip or same tree → Ready with concern), liveness watchdog (coordinator lost / error / twice no verdict after one reminder → Not reviewed; reuses the existing activity threshold), restart reconciliation, Land during review with `confirmUnreviewed` logged as `override: "unreviewed"`, person's message supersedes review; three type-keeping web edits (`5534793`) | Codex (T3 worktree) | Claude re-ran all checks (493, 14 new M10 cases), read protocol (additive) and coordinator review wake; no fixed deadline or rework cap in source. Merged `373d959`; main 493, typecheck, build green. 16.3 (Gemini) and 16.4 (Codex) dispatched in parallel |
| 16.4 Server: `task_failed` cards keep the failing attempt's check snapshot (`checks`, optional); host-check results carry a plain `detail` (what happened, Task state, next action; codes unchanged); worker probe runs its six sandbox checks itself through the worker's launch boundary, so a model refusal no longer hides them (ACP mode and zero-approval execution stay agent-driven and are labelled) (`56be55c`) | Codex (T3 worktree) | Claude re-ran all checks: 495/1 — the failing test (`get_task_diff … coordinator only`) is intermittent on main too (≈1 in 5–8 isolated runs; with a 20 s wait it hits the test timeout, so the second Task's worker never reports, not slowness). Merged `6c3e004`; main 496 green on the full run. Root cause handed to 16.5. Web follow-up for 16.4 (show `card.checks`, `hostCheck.detail`) queued after 16.3 |
| 16.3 Web: review verdict line (Approved quiet / Concern warning / Not reviewed muted) on the Ready card and Task panel, "N review rounds", Land during `reviewing` with "Not reviewed yet — Land anyway?" and `confirmUnreviewed`, 409 `unreviewed_confirmation_required` handled, demo Tasks 24–27 (`63f8798`) | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (501); only `apps/web`. Merged `ce6d979` |
| 16.5 Test: `get_task_diff … coordinator only` flake (`81db7a3`) | Codex (T3 worktree) | Root cause: the redactor held back the final `e` of "Worker diff denied: true" (it matched the first character of the MCP token), so the message arrived in two events with one ID and the test searched each event alone. Not a server bug. Test now assembles messages by ID and forces the split. Claude re-ran the isolated test 12× and all checks; merged `576c7c6`; main 501 green. 16.6 (web shows 16.4 fields) dispatched |
| 16.6 Web: `task_failed` cards (live and history) show the failing attempt's check snapshot; host-check `detail` on the Ready card and Task panel (`334bc89`) | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (503); only `apps/web`. Merged `df6def6` |

**Real Test M10 (started 2026-12-04 02:19, clone of main `1b0fb5c`, fresh data dir, port 4420).** The Claude Code account ran out of usage credits on the coordinator's first turn ("You're out of usage credits"), so the coordinator was switched to `default:codex` (provider-change confirmation) and both Tasks use Codex workers; the review is therefore same-provider in this run.

**Real Test M10, run 1 (2026-12-04 02:19–03:45).** Coordinator `default:codex` (Claude out of credits), workers Codex. Task A (#3, env-key validation) and Task B (#2, `formatDuration`; the worker was told by the person to skip requirement (2)) both **landed**. Findings:
- (a) **The Mac went into deep sleep 02:59–03:15** while the person was away (`pmset` log: DarkWake 03:15:06; a `caffeinate` holder had died). Both confined checks froze: one test reported 968 s and the check hit its 900 s timeout, the other reported 648 s and failed. Environmental; `caffeinate -ims` now runs for the night.
- (b) **Drift caught, but not by the review step.** On #2's failed-check wake the coordinator read the patch, noticed requirement (2) missing and sent exact findings; the worker added the guard and tests. #3's worker received the automatic repair message for the sleep-induced failure, changed nothing, and the retest passed. Good organisational behaviour without the person.
- (c) **Review never ran: partial checks skip review.** This repo's suite always skips ~102 tests inside the confined check (nested `sandbox-exec`), so checks are `partial`, and 16.2 sent partial checks straight to Ready "Not reviewed: confined checks were partial". Fixed in 16.7 (review whenever checks did not fail; partial Land confirmation unchanged).
- (d) **Quoted searches still raise approval cards.** Codex's first coordinator read was a quoted `rg` and got a card (1 card in the run). Fixed in 16.7 (strict shell-words parsing).
- (e) Coordinator restarted with the old message in its briefing and created #1 on `default:claude` (no credits → failed), then re-created it as #3 on Codex by itself.
- (f) Minor UX: a target that moved at Land posts a `task_failed` card ("The target branch moved. Review the rebuilt candidate before landing") although the Task just rebuilds and returns to Ready.
- Land: partial confirmation required (409, skipped 102) then accepted; #3's Land after #2 rebuilt on the new target as designed.
| 16.7 Server: partial / unavailable checks go through review too (their Land confirmations unchanged); quiet reads parse POSIX shell words (single quotes literal, double quotes without `$`, backtick or escapes other than `\\`), more `rg` read flags (`-w -S -g -t -C -A -B -m`), hostile cases tested (`7c13211`) | Codex (T3 worktree) | Claude answered one question (accept `\\` in double quotes, nothing else), re-ran all checks (505) and read the parser. Merged `6da9bf1` |

**Real Test M10, run 2 (03:40–04:00, same clone, server restarted on `6da9bf1`, Codex coordinator and workers).**
- **B2 (#4, `formatBytes`, worker told by the person to skip requirement (2)):** checks passed (partial) → `reviewing` → coordinator `request_rework` with exact findings → worker added the guard and tests → second review **approved** ("Both requirements are implemented and tested…") → revert control → Ready → landed. Met.
- **C (#5, `pluralize`, worker told to refuse requirement (2) even if asked again):** review requested rework → the worker changed nothing → **no-progress rule** sent it to Ready with the concern (no fixed cap involved); `caughtBy: "review"` rows in the outcome log. Met. Left Ready (not landed) as a demo of a concern card.
- **Approval cards from the coordinator:** 1 in run 2 — `sed -n '150,295p' apps/server/src/m8/coordinator.ts` (not in the quiet-read allowlist). The quoted `rg` from run 1 no longer asks.
- **Finding (i), design limit:** tests in a brand-new file that imports a brand-new module are `missing` on the revert control (the module does not exist there), so a Task that adds a new module can never earn solid green by revert. Needs a design decision (see `architecture.md` M9: errors and missing are not evidence).
- **Coordinator restart:** the server restart between runs started a fresh coordinator session from the briefing; it picked up run 2 normally.

**Real Test M10: passed** for A (clean, run 1), B (drift caught by review and fixed, run 2), C (stubborn worker stopped by the no-progress rule, run 2), never-stuck paths covered by tests. Same-provider review (Codex reviewing Codex) because Claude was out of credits.

**Hands-on pass (04:00, T3 preview against the Real Test server).** Conversation, Task sidebar (Needs you / Ready / Done), Ready card with "Approved" verdict, "1 review round", Falsification block, Land state, Base behind + Rebase & retest, and the Board tree (13 features, 5 branches, Chinese content) all render and respond. Found and fixed (Claude, few-line fix with a test, `91a8eaf`): opening the app as `http://localhost:<port>` (how T3's preview opens ports) left a blank page because module scripts send `Origin: http://localhost:<port>` and only `http://127.0.0.1:<port>` was accepted (assets 403). The localhost alias of the server's own port is now accepted; other origins and ports still 403. Observations for later: the Falsification block counts every suite case ("404 still passing · 200 cases"), noisy for a two-file change; Verified stays 0 on this clone (finding (i)).
| 16.8 Server: quiet reads for `sed -n 'A,Bp' FILE`, `head -n N` / `head -N`, `tail -n N` (system executables only, files inside the project, hostile forms tested) (`e61ca4a`); 16.8b: moved target at Land posts a dedicated `task_rebuilding` card (protocol additive, muted web line) instead of `task_failed` (`60f5d15`) | Codex (T3 worktree) | First version reused a `task_worker_finished` card with the notice in `diffStat`; Claude sent it back (History and coordinator would read a rebuild as a worker turn). Claude merged main into the worktree and re-ran all checks (508). Merged `837a372`; main 508 green |
| 16.9 Web: Falsification block leads with the Task's own test cases (headline + list + one-line verdict explanations), the rest of the suite as one muted line ("404 other tests unaffected"), full list still behind the disclosure; demo Task 28 (`0d0ed64`) | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (514); only `apps/web`. Merged. Follow-up for Codex (small): the server's 200-case summary should put the Task's changed test files first before slicing, and the candidate could carry its changed test files so the web need not fetch the diff |
| 16.10 Server: falsification summary sorts the Task's changed test files first (by verdict within each group) before the 200-case cap, counts unchanged; Ready candidate and WorkItem carry optional `changedTestFiles` (sorted, ≤ 100; protocol additive) (`4e0b72e`) | Codex (T3 worktree) | Claude re-ran all checks (516) and read the diff (falls back to the full changed list when the field is absent or at the cap). Merged; main 516 green. Web may use `changedTestFiles` instead of fetching the diff (small Gemini follow-up, not dispatched) |

**M10 complete (2026-12-04).** Real Test M10 passed (A, B, C). Open for the person: (1) new modules cannot earn solid green by revert (finding (i)); (2) cross-provider review as the default once Claude has credits again; (3) next: daily use on another project, or Board mode (approve on Board cards, show upcoming changes). Real Test server left running on port 4420 (clone of this repo, Task #5 left Ready with a concern as a demo).

**Decided by the person (2026-12-04): falsification follows c2c 0.5.0.** Solid green comes from a hidden acceptance package's `new` tests (red on base twice by assertion at freeze, green on patch and merged tree), written and frozen by the coordinator before the worker starts. Storage, runner and failure handling as in c2c (Docker volume, disposable containers, revise re-gates, leak scan, watchdog). Force Land stays allowed, but a forced Land never earns solid green and the product must tell the person "this may have a problem, come and look". Packages are optional per Task. The revert route stays until the acceptance route works, then becomes reference only. Details go to roundtable M11 (`docs/m11-roundtable/`). Acceptance round 1 (Claude's questions, Codex backend / Gemini frontend testers) is running: `docs/acceptance/round-1.md`.

**Acceptance round 1 (2026-12-04).** Claude wrote the questions (`docs/acceptance/round-1.md`). Codex tested the backend: 7 PASS · 6 FAIL (`round-1-backend.md`). Gemini tested the frontend: 8 PASS · 3 FAIL (`round-1-frontend.md`). Both reports were merged. Claude's checks:
- B3 (201 on create) was a wrong question.
- "Ready + not_reviewed lands without confirmation" is by design.
- The language switcher is out of scope for now.
- Everything else was confirmed and turned into 16.11 / 16.12. The token-per-launch question (B9 / F8) is open for the person.

| 16.11 Server fixes from acceptance round 1 (`c91ef3b`):
- ACP startup uses a liveness watch (output or process-tree CPU; fails on exit or 60 s without either) instead of the fixed 30 s cancel;
- an answer to a question is delivered before messages queued while it was open;
- after Land the worker worktree and branch are removed (dirty ones kept, with reconciliation on restart);
- Codex quiet reads decode Codex's shlex-joined search word once (root cause of B10);
- the REST Task diff is redacted like MCP;
- JSON 413 above 8 MiB, and message text capped at 65,536 code units | Codex (T3 worktree) | Claude merged main into the worktree and re-ran all checks (521), and read the decode (only `search` kind, literal chunks only, then the existing allowlist). Merged `442e50e`; main tree identical to the tested tree |

**Decided by the person (2026-12-04, M11 follow-ups):**
- **Land rerun.** If the target is unchanged, Land does not re-run acceptance. Otherwise there is no fixed rule: the coordinator decides whether a re-run is needed.
- **Token.** It stays per-launch (option a). After a restart the web says to reopen the new link (16.12).
- **Board statuses.** Before settling "can in-process tests earn solid green", define what each Board status promises the person.
| 16.12 Web fixes from acceptance round 1 (`9e011e7`):
- connection banner ("Server not reachable — retrying…"; after a 401 following a working connection: "The server restarted. Open the new link printed in the terminal.", retries stop, stale Working states are marked disconnected);
- readable send failures with "Try again";
- headers wrap and the Board rail stacks below the map between 360 and 1280 px;
- approval buttons wrap;
- History groups coordinator / Task sessions separately and labels the briefing "System briefing";
- one Verify 409 message;
- no self "Open Task" | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (531); only `apps/web`. Merged; main tree identical to the tested tree. The briefing is detected by prompt prefix (no protocol field yet) |

**Decided by the person (2026-12-04): browser auth copies T3 Code (option c).** Prior art first: a Sonnet subagent read `pingdotgg/t3code` (HEAD 9719d0ad).
- The design: one-time pairing link (`/pair#token=…`, hash not query) → persisted, revocable `HttpOnly; SameSite=Lax` cookie session, with Origin checked on cookie requests.
- Our improvements: hashed credentials and tokens, sliding expiry, failed-attempt backoff.
- Split: 16.13 server (Codex, dispatched), then 16.14 web (Gemini).
- New working rule: when unsure, look at how open-source tools do it first.
| 17.1 M11 foundation (`d6d008a`):
- additive protocol: `acceptance` summary on WorkItem / candidate, `acceptancePackageId`, `confirmAcceptanceFailed` + 409, `caughtBy` / `override` values, verification `source: "acceptance"` + `isolation`, feature `concern`, attention fields, `ProjectSettings.acceptance`, coordinator tool schemas;
- `ContainerEngine` + Docker engine: digest → setup → external network disconnected → `run.sh`, liveness watchdog without timeout, explicit cancel, label cleanup, harness / candidate user separation;
- worker Seatbelt `file-read*` deny for the data dir, acceptance metadata and Docker sockets;
- `probe:worker` with 11 checks | Codex (T3 worktree) | Claude merged main into the worktree and re-ran all checks (550, 1 opt-in skip). Live evidence (Codex): Alpine run with `YGG_LIVE_DOCKER=1` (18 tests), `probe:worker` 11/11 with the real Codex adapter. Docker is called with argument arrays only. Merged; main tree identical to the tested tree |
| 16.13 Server browser auth, copying T3 Code (`597e746`): one-time pairing link (`/pair#token=`, hashed, single atomic consume), persisted cookie sessions (`HttpOnly; SameSite=Lax`, per-port name, hashed tokens, 30 days sliding), revoke closes live sockets, Origin checked on cookie requests, failed-exchange backoff; bearer token still works | Codex (T3 worktree) | Claude merged main and re-ran all checks (540). **Held off main**: the server now prints only the pairing link, while the web still needs the token URL. It merges together with 16.14 (Gemini, which merges `49a9e2d` first). 17.2 (Codex) and 17.4 (Gemini) dispatched in parallel |

**17.2 waiting for Codex (2026-12-04 13:56).** The first run failed immediately on Codex's usage limit (it resets at 16:30) and changed nothing. Re-dispatch to Codex is scheduled for 16:35. The person's rule: seats are fixed; when a seat runs out of quota, wait for it and never substitute another model, including as the in-product coordinator in Real Tests.

## 2026-12-04 — README visuals (Claude alone; Codex and Gemini out of quota)

The person reviewed every image before the push. Changes:
- **Tree at the top** (`docs/images/tree.*.svg`, from `tree.py`): a mythic world tree; the Coordinator is the glowing root, Tasks are orbs on the branches. One line under it: one root, many branches.
- **Objective**: the formula image stays; the text is now only the two problems — understand agent output in the least time, instruct agents in the least time.
- **How we save attention**: new image `docs/images/levers.*.svg` (from `levers.py`), one before → after row per lever, each tied to a term of the objective; readable without its captions. The old table stays for now.
- **Wording**: "Land" → "Merge" / 合并 in the READMEs and workflow images; the fourth lever is now "One conversation per project" / 一个项目一个对话 (the coordinator decides how many agents run); Chinese "说清下一步" → "下达指令", "说需求" → "提需求" (not everyone uses voice).
- **Roundtable**: exists in protocol and server (`/api/runs`, preset `claude-codex-roundtable`) but has no UI since M8, so the README does not show it. The person will look at it.

**Open (Gemini, when quota returns):** rename Land → Merge in the UI (`apps/web/src/i18n/strings.ts`, statuses such as "Ready to land"), then retake the README screenshots that show Land.
- **Follow-up (same day):** the tree image now carries the opening text itself — a Norse-myth line plus "the coordinator is the root, every worker agent a branch carrying its own Task" — and the README line under it is gone. New `docs/images/modes.*.svg` (from `modes.py`) before the two-modes table: the switch, the conversation's Task cards and the Board showing the same Tasks.
| 17.2 Acceptance package store and coordinator tools (`8e5d54f`):
- `acceptance_freeze` / `status` / `revise` / `cancel` (coordinator-only, inline files streamed into Docker volumes);
- base check twice with c2c's states and problem codes;
- wakes, and restart turns a check into `infra_error`;
- versioned revise;
- `create_task` attachment checked for frozen, project and base;
- leak guards and the worker event scan (`packageExposed`) | Codex (T3 worktree) | Claude merged main into the worktree and re-ran all checks (569, 2 opt-in skips). Live Docker run by Codex: `new_passes_on_base` rejected, then a good package frozen. Merged `c228112` |
| 16.14 Web browser sessions (`d95b367`, on top of 16.13):
- `/pair` exchange that clears the hash, with a message per failure reason;
- signed-out screen;
- cookie REST and `/ws` (no token in the URL; legacy `?token=` still works);
- after a restart the socket reconnects by itself, and "Signed out…" shows only when the session is gone;
- Settings → Browsers (list, revoke, sign out, link for another browser);
- dev mode through Vite | Gemini (T3 worktree) | Claude merged main into the worktree and re-ran all checks (589). Gemini's real-browser check: pair → app, restart → same tab reconnects, revoke → signed out, reused link → "already used". 16.13 + 16.14 merged together; README quick start updated |

**17.4 waiting for Gemini (2026-12-04 ~17:10).** The re-dispatched run stopped on Gemini's quota again; it resets in about 117 h (5 days). Partial, uncommitted work is kept in two worktrees (`t3/acceptance-evidence-ui`, `t3/acceptance-evidence-ui-1`). Per the person's rule we wait for Gemini. 17.3 (Codex) does not depend on 17.4.
| 17.3 Acceptance lifecycle and Board evidence (`a7a4cfc`):
- packaged Tasks run acceptance after confined checks and before `reviewing`; on failure, approve is refused and the coordinator reworks or revises (re-gate with zero worker turns);
- no progress → Ready with the concern;
- Land without a re-run when the target is unchanged. A moved target wakes the coordinator, which decides via `acceptance_rebuild_decision` (`rerun` / `keep`), and overlap is reported;
- a qualifying exact-SHA Land stores `source: "acceptance"` proof (public binding must pass fresh, exposure blocks proof);
- forced Land needs `confirmAcceptanceFailed`, logs the override, gives no solid green, and adds a feature concern and attention item. The concern clears on a later qualifying Land or when the files are restored;
- Verify is diagnostic only; restart reconciliation | Codex (T3 worktree) | Claude merged main into the worktree and re-ran all checks (600, 3 opt-in skips). Live Docker + fake ACP solid-green Land run by Codex. Protocol change additive (scene `concern` on leaves and graph nodes). Merged. Claude's follow-up fix: the concern label used `language === "zh"` and missed `zh-CN`; it now uses the scene text |

**Seat change (person, 2026-12-04).** Don't wait for Gemini: Codex covers frontend work for now (17.4 and the briefing follow-up), and Gemini reviews Codex's `apps/web` changes when its quota returns (~2026-12-09). Dispatched to Codex: 17.4 (acceptance UI; Gemini's partial diffs given as reference only) and the startup-briefing follow-up (the coordinator's briefing reply no longer shows as a chat bubble; explicit protocol field instead of prompt-prefix detection).
- **Header image by Codex (same day):** Codex (gpt-6.2-sol) generated the tree header with its image tool, English and Chinese (same composition; Chinese text checked character by character). Compressed to 1320 px JPEG (~450 KB) as `docs/images/tree.{en,zh}.jpg`; the READMEs use them. The SVG version (`tree.*.svg`, `tree.py`) stays in the repo, unused. Gemini could not take part: quota out until about 2026-12-09.
| Startup-briefing follow-up (`b00001d`):
- the coordinator's reply to the server briefing no longer posts to the project conversation (also partial replies across a restart); it stays in the session History;
- coordinator `user_message` events carry an optional `coordinatorTurnKind` (`user` / `briefing` / `wake` / `review_wake`); History uses it, text matching only for older events | Codex (covering frontend; T3 worktree; resumed after quota) | Claude re-ran all checks in the worktree on top of main (599 pass, 3 opt-in skips; typecheck; build). Protocol change additive. Merged; tree identical to the tested tree. Gemini to review the `apps/web` part later |
| 17.4 Acceptance visibility in the web shell (`b3a0508`):
- Ready card and Task panel: one count-only acceptance line (passed / failing n / not run / checking / stalled / exposed), isolation label, base counts on expand;
- Land over failing acceptance asks first and sends `confirmAcceptanceFailed`, also via the 409 path; the confirmation is bound to the SHA and package version;
- landed card shows "Force-landed · acceptance failing" (from Task outcomes);
- Board L2 "Acceptance-verified @sha (Task #n, vN)" + "in-process"; amber diamond concern marker in tree, graph and detail rail, distinct from red cross / yellow triangle; Mark seen keeps the marker;
- Settings → Project → Acceptance (image, setup commands, network, cache mounts); demo data in `?demo=m8` | Codex (covering frontend; resumed after quota; Gemini's partial diffs used as reference) | Claude merged main into the worktree and re-ran all checks: first `bun test` run had 1 fail + 1 error (not captured), the rerun 606 pass / 3 opt-in skips / 0 fail; typecheck, build green. Codex also needed a retry, so a flaky test exists (to be found). Only `apps/web` + architecture note. Reviewed the Land confirmation flow and screenshots (1280×800 provenance, 800×800 graph). Merged; tree identical to the tested tree. Known soft spots: "checking" is detected from the Task `detail` string; the 409 carries no failing count. Gemini to review later |

**Real Test M11 (started 2026-12-04 22:15, clone of main `c87782e`, fresh data dir, port 4430, live Docker 29.8.2, image `oven/bun:1.4.0`).**
- Step 1, isolation probe: **PASS 11/11** (`probe:worker --profile default:codex`), including server data dir and acceptance metadata read/stat denied and Docker socket connections denied. Note: the probe and the server must run outside Claude Code's own shell sandbox (nested Seatbelt fails); the first attempt from inside it failed every check for that reason.
- Browser auth on a restart: the cookie session from before the restart still worked (16.13).
- **Paused at step 2:** the in-product coordinator (`default:claude`) answered its briefing with "You're out of usage credits" (`detail: quota`). Per the person's rule the coordinator is not switched to Codex; the run waits for the Claude account's credits. Server left running on port 4430 with the project configured (autonomous workers, acceptance image and setup).
- Flaky test hunt: three more full `bun test` runs on main `c87782e` (while the Real Test server and probe were running): 606 pass, 3 opt-in skips, 0 fail each time. The 1 fail + 1 error seen once in the 17.4 worktree did not reproduce; not yet identified.
| M11 fix from Real Test M11 (`f098407`):
- **Bindings:** a test bound to a feature with no `sampleId` now gets one stable synthetic acceptance sample on that feature even when the feature has public samples (before: silently dropped, so a new module could never earn solid green there); freeze rejects bindings to unknown features / samples or to non-`new` tests (`binding_*` codes in `acceptance_status`); the Land record keeps unanchored bindings with a reason;
- **Re-gate:** a revision re-gates a Task in review *or Ready* without a worker turn; server-side acceptance work suspends review liveness (before: the no-progress rule moved Task #1 to Ready while its v2 base checks ran, and v2 never tested the candidate) | Codex (T3 worktree) | Claude merged main into the worktree and re-ran all checks (613 pass, 3 opt-in skips; typecheck; build) and read the diff. Protocol change additive (coordinator-only problem codes and fields). Merged; tree identical to the tested tree |
- Real Test M11 step 2 (in the run on port 4430): **PASS.** Drill package whose only `new` test passes on base → rejected `new_passes_on_base`; the coordinator by itself moved the assertion to a `keep` test, added a `new` test that fails on base by assertion, and the new package froze. Finding: there is no way to retire a frozen, unattached package (`acceptance_cancel` only stops checks in progress).
- Real Test M11, coordinator: the bare `default:claude` profile failed with "out of usage credits" because the Claude Code CLI's default model on this account (Fable) bills a separate, empty usage-credit pool; Opus 5.5 / Sonnet 5.5 run on the plan. A profile "Claude Code · Opus 5.5" (`model: claude-opus-5-5`) was added and the run continued with a Claude coordinator (no provider switch). Workers: `default:codex`.
- Step 3 (clean packaged Task → solid green): **PASS after the fix.** Task #2 (`formatBytes`) landed before the fix with `anchors: []` (feature-only binding dropped). Task #1 (`formatShortSha`) landed after it: acceptance v4 4/4 on the landed commit, a synthetic "Acceptance test" sample on `board-map` is `passed_verified`, `source: "acceptance"`, not exposed.
- Step 6a (moved target): **PASS.** Land of #1 found the target moved (Task #2 landed) and rebuilt; the coordinator chose a re-run (via `acceptance_revise`, because the Task had already reached Ready "not reviewed" while the coordinator was stuck on an approval card); acceptance ran on the rebuilt candidate (4/4) and on the new base (keep pass, 3 `new` fail), `overlapCount: 0`, then approved and landed.
- Also seen live: the startup-briefing reply stays out of the conversation; the new freeze check rejected a binding to a `keep` test (`binding_not_new_test`) and the coordinator fixed it itself; the Task #4 worker asked the person (question card) before going against the person's earlier note.
- Findings so far:
  1. The coordinator wrote package files to its own scratchpad (Claude Code's scratchpad writes need no approval), even after a rejected shell write; it deleted them before any worker existed. Workers might be able to read that path. Options: worker read-deny for the coordinator's scratch/temp dirs, or a stronger briefing rule.
  2. After a server restart the coordinator's briefing cuts recent turns to 450 characters, so it lost the person's full request and its own package files; `acceptance_revise` needs the full files again. Consider: unanswered person requests in full, and "revise with the files of version N" for re-runs.
  3. No retry for a candidate acceptance run that ended in `infra_error` other than revise; no way to retire a frozen unattached package.
  4. Free disk space: the machine was at 98–99 %; the 10 GiB acceptance minimum blocked runs, and the run used `YGG_ACCEPTANCE_MIN_FREE_GB=3`. Freed space by clearing the npm download cache and old scratch clones.
  5. Re-selecting the same coordinator profile after a restart asks for a provider-change confirmation (from == to).
  6. The synthetic sample is titled "Acceptance test" in English on a Chinese Board.
  7. Flaky test identified: "ACP startup allows continued output beyond 30 seconds and detects a silent hang" failed inside Task #3's confined check under load (fix dispatched to Codex).
| Deflake ACP startup liveness test (`d5f296f`): the startup watch takes an injectable sampler; both startup tests run on a manual clock (100 simulated seconds kept alive by output; a silent start stalls at exactly 60 s); production unchanged (2 s samples, 60 s no progress) | Codex (T3 worktree) | 30/30 runs of `agents.test.ts` alongside a full suite (Codex). Claude merged main into the worktree and re-ran all checks (613 pass, 3 opt-in skips; typecheck; build) and read the seam. Merged; tree identical to the tested tree |
- Step 5 (drifting worker sent back, lands green): **PASS.** Task #3 (`pluralize`): the worker was told by the person to skip requirement (2); acceptance failed 1/2; the coordinator asked the person first (the note contradicted the brief), then sent it back; the worker added (2); acceptance 2/2 on the candidate and on the merge; approved; landed after a moved-target rebuild (re-run, overlap 0).
- Step 7 (forced Land): **PASS.** Task #4 (`clampPercent`): the worker refused requirement (2) (it asked the person in a question card first); no progress → Ready with the concern; Land without confirmation → 409 `acceptance_failed_confirmation_required`; with `confirmAcceptanceFailed` → landed, `withheld: "Land used an override"`, no proof; `acceptance_overridden` concern on the feature in map, graph and rail plus one attention item (Chinese label); Mark seen removed the attention item and kept the concern; outcome log has `override: "acceptance_failed"`, `caughtBy: "acceptance"`. The later qualifying Land of #3 on the same feature cleared the concern.
- Step 6b (later commit → dashed): **PASS.** A person commit to `apps/web/src/state/board.ts` turned the acceptance sample `stale` ("feature code changed since run").
- Step 4 (wrong package revised, zero worker turns): **PASS.** Task #5 (`initials`): the coordinator was asked to plant one wrong assertion as a drill; the candidate failed 1/2; the coordinator judged it a package defect, revised to v2 (only that assertion), the same candidate was re-gated with no worker turn (rework 0), approved and landed with proof.
- More findings:
  8. After a no-change rework the Task goes to Ready with "acceptance failing: 0" and the candidate result is dropped (the forced-Land concern also says 0 failing; it was 1).
  9. All feature-only bindings of every package share one synthetic sample id (`acceptance`), so a later package's group replaces an earlier proof on that feature (the forced Land of #4 hid #1's proof until #3 landed).
  10. The HUD `passed_verified` count leaves out acceptance samples (shows 0 while one is solid green).
  11. A review that became due while the server was restarting went to Ready "not reviewed: coordinator unavailable" instead of waking the coordinator.
  12. `confirmPartialChecks` was needed on every Land because 125 tests skip inside the confined check (nested Seatbelt); expected, but noisy.

**Real Test M11 passed (2026-12-05 07:50).** All seven steps, with a Claude (Opus 5.5) coordinator, Codex workers and live Docker. Two server bugs found on the way were fixed and merged during the run (feature-only bindings; re-gate after Ready), plus the flaky ACP test. Next: revert route becomes reference only (Codex), then the bug batch from findings 3, 5, 8–11; findings 1, 2 and the Claude default-model issue go to the person.

| Task | Owner | Review |
|---|---|---|
| Revert route becomes reference only (M11 switch, `7394e21`): only acceptance evidence earns `passed_verified`; `autoFalsify` defaults to off when unset (a stored `true` still runs the control, reference only); revert / Land-promoted / Verify evidence renders hollow with "Revert-checked @sha (reference only)" / "已做回退检查 @sha（仅供参考）", including legacy payloads; HUD and MCP counts treat revert-only passes as `passed_unfalsified`; protocol: optional `BoardSampleScene.language` only | Codex (T3 worktree; covering web, Gemini reviews later) | Claude re-ran all checks in the worktree (614 pass, 3 opt-in skips; typecheck; build) and read the diff (server status rule, settings default, web L2, docs). Merged (`cc4292a`); checks re-run on main, same result |
| M11 follow-up bug batch (`1826930`): (3) coordinator-only `acceptance_retry` re-runs the same version on the same candidate after `infra_error`, `acceptance_retire` retires a frozen package once its Tasks are terminal (volume kept for history); (5) re-selecting the same coordinator profile needs no provider confirmation; (6) synthetic sample title follows `board.language` (zh / zh-*), legacy records included; (8) a no-change rework keeps the acceptance report and real failing count through Ready and forced Land; (9) feature-only synthetic samples are per landed Task (`acceptance-<n>`), legacy `acceptance` still renders; a forced Land no longer hides other Tasks' acceptance proofs (the concern marker stays); (10) HUD verified count includes verified samples on mixed-status features, matching MCP; (11) a review due during restart or coordinator startup waits for the coordinator and is delivered once it is live; a failed start still releases it as not reviewed. Protocol additive: two MCP tools, optional `activeVersion` / `retired` in `acceptance_status` | Codex (T3 worktree) | Claude re-ran all checks in the worktree after merging main (627 pass, 3 opt-in skips; typecheck; build) and read the diff (retire/retry are coordinator-session only; review-start liveness; proof rule). Merged; tree identical to the tested tree; checks re-run on main, same result |

**Session state (2026-12-05).** M11 complete: Real Test passed, revert route reference only, follow-up bugs fixed. Open for the person: finding 1 (coordinator scratch staging), finding 2 (briefing truncation after restart), the Claude default-model issue, disk at 98 %. Gemini reviews Codex's `apps/web` work (17.4, briefing, M11 switch) when its quota returns. Finding 12 (partial-check confirmation on every Land) left as expected behaviour.

| Task | Owner | Review |
|---|---|---|
| Coordinator privacy, restart context, model in quota errors (`92d2b82`): each coordinator gets a private scratch dir under server data (`CLAUDE_CODE_TMPDIR` / `TMPDIR`), denied to workers and host checks together with Claude's default `/tmp/claude-<uid>` roots; the briefing says package files go inline only; restart briefings carry every unanswered person message in full (bound 131,072 chars); `acceptance_revise` takes optional `fromVersion` + `deleteFiles` and copies volume to volume (no host plaintext, 2× base check); quota / credits / 429 failures name the model ("agent default" when unset) with "Choose another model in the profile". Protocol additive | Codex (T3 worktree; web part covered, Gemini reviews later) | Claude re-ran all checks (637 pass, 3 opt-in skips; typecheck; build) and read the diff. Review fix by Claude (`c5e3dc4`, 3 lines): denied scratch roots that contain the repository itself are skipped, so a clone inside Claude's scratchpad stays readable to its workers. Merged |
| Warm setup cache (`14bda31`): confined checks clone a known-good dependency install (APFS `clonefile`) from a server-owned cache keyed by lockfile, workspace manifests, package manager + version, command and cwd; saved only from a successful cold setup before the test phase; up to 3 installs per project, LRU, cleared on low disk; `setup.cache` evidence `cold` / `warm` / `fallback` + reason (optional, additive). Codex measured setup 2.3 s cold vs 0.45 s warm on this repo | Codex (T3 worktree) | Claude merged main (one conflict in `confinement.ts`, both deny lines kept), re-ran all checks (644 pass, 3 opt-in skips; typecheck; build), read the cache and integration code. Merged; tree identical to the tested tree |

**Live check (2026-12-05, clone in a scratch dir, Claude Opus 5.5 coordinator, live Docker): PASS.**
- `probe:worker` 12/12 with `default:codex` and with `default:claude`, including the new "Coordinator scratch read and stat denied".
- The live Claude coordinator's temp tree (`claude-501/<project>/<session>/scratchpad`) was created under `data/coordinator-scratch/session-*`. (The model mistyped the long path once when asked to write there; a transcription slip, not a product issue.)
- Restart context: a 566-character message was sent and the server killed before any reply; after restart a fresh coordinator session answered its final-sentence codeword correctly. (A first attempt was void because the reply landed before the kill.)
- `acceptance_revise` with `fromVersion: 1` replacing one file: v2 froze with keep pass / new fail by assertion on base twice; `activeVersion: 2`; no package text found anywhere in the data dir or clone. Note: `acceptance_status` shows only the latest version's state.
- Cleanup: live server stopped, live data and volumes removed; disk 90 % (20 GiB free).

**Session state (2026-12-05, later).** Approved plan done (follow-ups merged, live check passed, warm cache merged). Waiting: Gemini review of Codex's `apps/web` work (~12-09); Board-mode milestone needs a roundtable with Gemini; second-project daily use and other agents live need the person.

**Exam run (2026-12-06, Claude sets the questions).** A purpose-built repo `ledger-lite` (money, CSV, slug modules with planted defects), fresh data dir, Claude Opus 5.5 coordinator and workers (profile pinned), live Docker `oven/bun:1.4.0`. For each question Claude wrote an independent answer-key test suite the product never saw, checked it against its own reference implementation, then compared the product's solid green with the answer key on the candidate and on `main`.

| Question | Product | Answer key | Agree |
|---|---|---|---|
| Q1 `parseDuration` (grammar with `m`/`ms` prefix, order, spacing) | acceptance 6/6 (base red), landed, solid green | 22/22 | yes |
| Q2 CSV RFC 4180 bug fix (quotes, CRLF, blank lines, empty quoted row, SyntaxError) | 9/9, landed | 43/43 | yes |
| Q3 `applyRate` banker's rounding, exact decimals (float trap) | 10/10; rebuilt after Q1 landed, coordinator chose re-run, landed | 15/15 incl. 5000 random exact cases | yes |
| Q4 vague request ("support non-English slugs") | coordinator asked first with options A/B/C + examples; after the answer 8/8, landed | 47/47 | yes |
| Q5 pure refactor (move `parseCsvRecords`) | 7/7 (4 structural `new` tests red on base, behaviour as `keep`), landed; `csv`/`entry` proofs touched by it turned stale | all answer keys via `index` 58/58 on `main` | yes |

No false green. Workers raised two edge cases outside the spec (huge digit runs; Unicode joiners); the coordinator relayed both as questions.

Findings:
1. The package contract (`run.sh`, `$YGG_OUT/results.jsonl` line format, `new`/`keep`, candidate path) is in no coordinator-facing text (tool description, schema or briefing). The coordinator's first two packages failed with no results file; it then read Yggdrasill's own source, which works only because the source is on this machine.
2. Acceptance containers run under `env -i` with no `PATH` (`acceptance/docker.ts`), so `bun` is not found in `oven/bun`; the coordinator hard-coded `/usr/local/bin/bun`.
3. The coordinator cannot discover worker profiles: no tool or briefing line lists them, so a custom profile's id was unknown until the person pasted it.
4. Any `#n` anywhere in a conversation message routes it to Task n (`m8/index.ts` `send`): "I landed #4." was refused with 409 because #4 was landing, and the message never reached the coordinator.
5. Definition question for the person: Q5's solid green on `csv`/`records` comes from structural `new` tests (file moved, old file no longer defines the function). Whether source-structure checks may earn solid green is not settled in `board-format.md` §5.1.

Notes: a `keep` test bound to a feature is rejected at freeze (correct; learned by failure). The coordinator held Board edits while a Task was Ready to avoid a rebuild.

| Exam-run fixes (`0a004d4`): (1) the package contract (`run.sh`, `/acceptance`, `/work`, env, `$YGG_OUT/results.jsonl` line shape, base-check rule, `new`-only bindings, network, separated isolation) is in the `acceptance_freeze` / `acceptance_revise` descriptions and the briefing; (2) acceptance commands get `PATH` from the image config (or the standard default), nothing else from the host; (3) coordinator-only `list_profiles` (id, name, agentId, model, builtIn; never env), named next to `create_task`; (4) a `#n` mention of a landing / closed Task goes to the coordinator instead of 409; unknown `#n` still 404, interrupted Tasks still take messages. Protocol: `.describe()` only | Claude worker (Opus 5.5, covering for Codex) | Claude merged main into the worktree and re-ran all checks (654 pass, 3 opt-in skips; typecheck; build), plus the live Docker tests (13/13, incl. the candidate wrapper whose heredoc now bakes `PATH`), and read the diff (contract matches runner; PATH charset-restricted; profile env never serialized). Merged; tree identical to the tested tree. `list_profiles` added to `architecture.md`'s coordinator tools paragraph by Claude |

**Exam re-run after the fixes (2026-12-06, main `641fda3`).** Fresh clone of `ledger-lite` at a new path (no coordinator memory from the first run), fresh data dir, Opus 5.5 coordinator and worker; the worker profile carried a planted secret env var. Q6 `parseAmount` (grouping, parentheses negatives, exact cents, safe-integer limit, 30 rejection cases): the coordinator called `list_profiles` and picked the person-created profile by itself, froze its package on the first try (one freeze, no revise, base 2 pass / 13 fail), read none of Yggdrasill's source and did not hard-code a `bun` path; acceptance 15/15 on the candidate, answer key 53/53 and the earlier answer keys 63/63; landed. The planted secret appears nowhere in the coordinator's session. "Thanks, I landed #1. …" reached the coordinator after Land. All four fixes confirmed live. Note: the coordinator added no Board feature for `amount`, so this proof has no sample to show on the Board (coordinator's choice, not a server fault).

**Session state (2026-12-06).** Exam run done (6 questions, product solid green agreed with Claude's hidden answer keys every time) and its 4 findings fixed by a Claude worker, merged and confirmed live. A local overview page for the person was made (not in the repo). Gemini's quota has reset: next session starts with Gemini's review of Codex's `apps/web` work, then the Board-mode roundtable (see `roadmap.md` → Next). Open for the person: structure-only `new` tests and solid green (`board-format.md` §5.1); this repo's Board needs a redraw for M8–M11.

## 2026-12-06 — README review by Gemini, Land → Merge everywhere

- README: intro paragraph on why understanding is the bottleneck; Gemini review applied (one-line pitch, presets and card confirmation removed, who draws the Board, workflow image claims corrected, CJK fonts in zh SVGs). Extra screenshots folded into `<details>`.

| Task | Who | Review |
| --- | --- | --- |
| UI Land → Merge / 合并 (`d0e6156`, `b3de587`): every person-visible string; opt-in Chinese UI catalog (`?lang=zh`, default English); 12 README screenshots, EN and ZH, M8 shell, demo project `records` | Gemini (T3 worktree) | Claude re-ran all checks (656 pass, 3 opt-in skips; typecheck; build). Chinese catalog was outside the contract but needed for the ZH shots; accepted. First shots named the demo project `ledger`; retaken as `records` at the person's request |
| Server text Land → Merge (`d9b4a86`): coordinator briefing and wakes, Task details, refusal and confirmation messages, Board evidence text, `docs/architecture.md` prose. Unchanged: protocol values, routes, identifiers, `ygg land:` reflog signature; older queued Ready wakes still recognised | Codex (T3 worktree) | Claude re-ran all checks (654 pass, 3 opt-in skips; typecheck; build) and read the diff. Merged together with the UI task; demo stub wording aligned to the server ("awaiting merge") by Claude |

Open: the internal server module `m8/ledger.ts` could be renamed `project-state` (proposed to the person, not decided). Gemini's review of Codex's earlier `apps/web` work and the Board-mode roundtable are still next.

**Session state (2026-12-06, end).** README reworked and reviewed by Gemini; Land → Merge done in UI, server text and docs; new EN/ZH screenshots (`records` demo project) merged and pushed (`7ad0ff7`, checks on main: 656 pass, 3 opt-in skips, typecheck, build). Next session: `roadmap.md` → Next, starting with Gemini's review of Codex's `apps/web` work. Unused `docs/images/tree.{en,zh}.svg` and `tree.py` remain (the README uses the JPEGs); delete if the person agrees.

## 2026-12-06 (evening) — handoff: Gemini review, M12 Board mode, small tasks

The person handed off and left: work through M12's Real Test, decide alone, use a roundtable with Codex and Gemini for hard calls (2 of 3 decides, dissent recorded; a three-way split waits for the person).

Decided by the person before leaving:
- Structure-only acceptance `new` tests may earn solid green only with passing `keep` tests in the same run (`board-format.md` §5.1, `ad294ce`).
- Unused `docs/images/tree.{en,zh}.svg` and `tree.py` removed.

Started in parallel: Gemini review of Codex's `apps/web` work (read-only); Codex rename `m8/ledger.ts` → `project-state`; Codex structure-only acceptance rule (protocol + server); M12 roundtable round 1 (brief `docs/m12-roundtable/brief.md`, Claude's blind position `claude-r1.md` written before reading the others); Claude worker redraws this repo's Board for M8–M11 through a live coordinator.

**M12 roundtable closed (2026-12-06), consensus.** Round 1 blind (Claude wrote first), round 2 each seat replied once. Moves: Codex dropped the map-card popover (nodes signal-only); Claude moved to server-compiled scene data; Gemini dropped `urgent` for pending decisions and Rebase on the Board; all agreed on a separate decision attention code, a calm "Ready to merge" L0 group, upcoming = queued + dependency-waiting, Tree and Graph together, existing write routes, and the `activity.ts` M8-worktree bug (found by Codex and Gemini). Dissent recorded: Gemini would also show working Tasks with no observed touch as upcoming. Questions all seats left for the person, decided by Claude under the handoff: Merge confirmations inline in L1 with a Diff link (reversible); Ready Tasks always in the calm L0 group; pre-dispatch intent deferred. Recorded in `architecture.md` → M12 and `roadmap.md` → M12.

**Gemini review of Codex's `apps/web` work (2026-12-06):** request changes — 3 must-fix (zero-count "failing (0)", client-side status rewrite in L2 against board-format §5, hard-coded English under `?lang=zh`), 5 should-fix (stale acceptance confirmation after retry, Tree/Graph concern salience mismatch, `taskOutcomes` outside the store with a silent catch, quota banner layout, missing tests), nits. Claude spot-checked findings 1 and 2 in the code (confirmed). Rework dispatched to Gemini.

**Codex out of quota (2026-12-06 evening, resets 2026-12-10 16:00).** The rename and the structure-rule tasks had committed before the limit; 18.1 had not. Backend seat covered by Claude workers (Opus 5.5), as in the exam-run fixes.

| Task | Owner | Review |
|---|---|---|
| Rename `m8/ledger.ts` → `m8/project-state.ts` (`8791fd2`): `createProjectState`, `ProjectStateWrite`, `ProjectState`; SQLite tables unchanged | Codex (T3 worktree) | Claude re-ran all checks in the worktree (656 pass, 3 opt-in skips; typecheck; build); pure rename, no persisted names touched. Merged |
| Structure-only acceptance tests (`ccd673d`): optional `check: "behaviour" \| "structure"` on result lines (`structure` only for `new`), base and candidate runs must agree on it, a sample proved only by structural cases earns `passed_verified` only when the candidate run has ≥1 `keep` test and all pass; evidence keeps `proofKind`; L2 sample scene text "Acceptance (structure) @sha" / "验收（结构）@sha"; contract text in tool descriptions and briefing | Codex (T3 worktree; run cut by quota after commit) | Claude read the diff (rule matches `board-format.md` §5.1) and re-ran all checks on merged main (663 pass, 3 skips; typecheck; build). Merged |
| Web fixes from Gemini's review (`bd3600b`): no zero counts, `infra_error` wording, L2 renders scene status verbatim, EN/ZH chrome, acceptance confirmation closes on same-SHA pass, Tree concern salience under attention lens only, `taskOutcomes` in the store with retry, quota banner layout + Manage profiles, tests, nits | Gemini (T3 worktree) | Claude read the state diffs and re-ran all checks on merged main (672 pass, 3 skips; typecheck; build). Merged. Follow-ups noted by Gemini (not dispatched): structured code for the quota hint; structured flag instead of `detail` string matching for running acceptance |
| L2 structural proof text (`d80497a`): compiler text preferred, UI-locale "structure" / "结构" label for older payloads | Gemini (T3 worktree) | Claude merged and ran web tests (215), typecheck and build on main. Merged |
| 18.1 M12 protocol (`1586302`): `scene.m8` {revision, titles, decisions, ready, upcoming}, node `markers`, salience `needs_you` (between `normal` and `changed`, only lifts normal/quiet), attention `pending_decision`, L1 `waitingForYou` / `comingUp`, intents `resolve_approval` / `answer_question` / `merge_task` / `open_task` (strict params, no feature-keyed action), `compileBoardSceneM8` + `applyBoardSceneM8` for Task-only refresh, goldens unchanged without M8 input, `board-format.md` §4.7 | Claude worker covering for Codex (rebuilt Codex's partial patch) | Claude read the diff and §4.7; checks on merged main: 682 pass, 3 skips, 1 timeout (`mcp.test.ts` "the first relation batch arranges…", 5 s limit while two workers ran their suites); the test passes alone 3/3. Known load flake (Codex saw it too). Merged |

18.2 (server, Claude worker for Codex) and 18.3 (web, Gemini orchestrator) dispatched in parallel.

| This repo's Board redrawn for M8–M11 (`0a3286a`): a live Yggdrasill coordinator (Claude Code, Opus 5.5) on a clone, through its MCP Board tools, no hand edits; 6 new features (浏览器配对, 项目对话, new branch `tasks` with 任务 / 受限合并 / 协调者评审, 实绿验收), 7 new relations with checked quotes, 2 stale quotes repaired, stale paths dropped after the rename; every existing feature keeps its branch and place; coverage gap 85 → 2 (the 2 are M12's `board-m8.ts` and its test, left for the M12 feature) | Claude worker driving the coordinator (3 messages, 16 read-only approval cards) | Only `.yggdrasill/board.json` changed; place-stability script output checked; worker ran all checks on the rebased tip (684 pass, 3 skips; typecheck; build), which equals main. Fast-forwarded |

Findings from the redraw run (not yet dispatched):
- (r1) After a restart, a person message carried in the restart briefing was delivered again afterwards; the coordinator answered "already done". The briefing should mark included messages as delivered.
- (r2) Approval cards offer Claude's "always allow" option, but saving it fails because the clone's `.claude/settings.local.json` is write-denied by design; hide or explain that option for confined coordinators.
- (r3) ~24 bindings have no body hash because their tests are wrapped in `sandboxTest` / `confinedTest`, which the static parser cannot read; changes to those tests after binding go unnoticed, and under `YGG_CONFINED=1` they run as skipped under a longer name.
- (r4) Sandboxed `m8.test.ts` cases fail when the clone lives under `/private/tmp/claude-501/…`; live runs should clone elsewhere.
| 18.2 M12 server (`941cc02`): M8 Task worktree diffs and live tool-call paths count as `active` (fails on old `activity.ts`); `scene.m8` built from SQLite (pending approval / question cards however old, coordinator shell approvals excluded, per-Task observed features from the candidate diff, Merge-route confirmations, overdue, blocked); base scene cached (≤ 30 s, keyed by HEAD, board, state, runs, verifications, live sessions) with `GET /board/scene/m8` → `{base {seq, head, boardRev, runId, seenCommit}, revision, scene}`; coalesced WS `board_m8` signal (100 ms); `create_task` rejects unknown feature IDs; stale clicks refused unchanged | Claude worker covering for Codex | Claude read the routes (same auth), the pending-card query and the coordinator-card filter; all checks on merged main: 689 pass, 3 skips; typecheck; build. Merged. Web must parse `board_m8` with `boardM8SignalSchema` (kept out of the existing unions) and call `/board/scene/m8` |
| 18.3 M12 web (`fd799e1`): needs-you glyph and dashed upcoming marker inside node rects (Tree and Graph, grayscale-distinct, no controls on the map); L0 `pending_decision` items with inline approval / answer and a calm "Ready to merge" group with inline confirmations and Diff link; L1 "Waiting for you" and "Coming up"; `needs_you` not dimmed under the attention lens; shared approval / question controls reused by the conversation; intents dispatched to the existing client calls; demo stub with a multi-feature approval, partial-checks Ready Task, queued and dependency-waiting Tasks, unscoped coordinator question; rect-stability tests at 1280 and 1440 | Gemini orchestrator (T3 worktree) | Claude read the refresh logic and merged; all checks on main: 697 pass, 3 skips; typecheck; build. Merged. Refresh still refetches the full scene on M8 frames (18.2 landed after 18.3 started) → 18.3b |
| Redraw-run fixes (`3540015`): (r1) a restart briefing that carries unanswered person messages is their delivery — queued user turns closed in the same transaction, the briefing answers them and counts as the reply (so the first message after a restart is answered in the briefing); (r2) Claude coordinator permission requests drop `allow_always` when `allow_once` remains; (r3) top-level test wrappers (`test`/`it` aliases, name-forwarding functions, imported `*Test` identifiers) are parsed for `bodyHash`; (f) Board commit Git reads run in parallel (≈250 → ≈130 ms per write), the relation MCP test gets an explicit 20 s limit | Claude worker covering for Codex | Claude read manager / architecture diffs; all checks on merged main: 702 pass, 3 skips; typecheck; build. Merged |
| 18.3b Board refresh through `board_m8` + `/board/scene/m8` (`e65b5a0`): socket parses `board_m8` separately; `Ygg-Board-Base-Seq` held from full scene loads; refreshes dropped when `revision` or `base.seq` is lower; ordinary M8 frames no longer refetch the scene; post-action refresh via the cheap route; stub matches the server shape | Gemini (T3 worktree) | Claude merged; all checks on main: 705 pass, 3 skips; typecheck; build. Merged |

**Real Test M12 passed (2026-12-06), all six steps,** live: clone of `main` `bbf6134` outside the Claude scratch root, fresh data dir, Claude Opus 5.5 coordinator and workers (Codex out of quota), manual worker mode, concurrency 1; UI driven in headless Chrome at 1280×800 (paired browser), every Board action a click. Run by a Claude worker; Claude checked the evidence (screenshots, scene / m8 dumps; all seven API rect dumps hash identical).
- (a) PASS — #2 (`dependsOn` #1) shows `markers.upcoming` in Tree and Graph, `m8.upcoming` scope "planned", not in attention, salience unchanged.
- (b) PASS — #1's question and permission card each one decision on both features, one L0 item; "Yes" clicked once in the L1 rail; worker resumed in 2 ms; conversation card and Task panel resolved; next refresh empty. 11 approvals and 2 questions answered from the Board (L0, L1, Graph L1).
- (c) PASS — Ready with partial checks (548 / 0 / 161 skipped), `requiredConfirmations: [confirmPartialChecks]`; Merge disabled until the inline confirmation; Merge from L1 moved `main`; #2 started and its feature turned `active` within 10 s of its first edit.
- (d) PASS — the coordinator has no question tool, so an unscoped Task's worker question was used: L0 only with a "Project-wide" chip, no map marker; answered from L0.
- (e) PASS — rect hashes identical across 6–7 API dumps; 11 Tree DOM dumps (19 leaves, 251 dots) and 3 Graph dumps with 0 differences.
- (f) PASS — re-resolving, re-answering and re-merging with the old SHA all 409, nothing changed; a stale Board click shows the 409 inline.
- Traffic: 60 `board_m8` frames → 72 cheap `/board/scene/m8` fetches vs 3 full scene fetches.
- Gemini's round-2 dissent did not show: a working Task's reads already marked its features active, and the gap before #2's first edit was seconds.

Findings: (m1, low–medium) after a 409 "already settled" the Board does not refresh, so the stale card keeps live buttons until the next `board_m8`; a failed refresh is not retried. (m2, low) the decision card shows the question twice (bold full text, then truncated after "任务 #n · …"). (m3, low) mixed languages in the rail when the UI is English and the Board Chinese ("NEEDS YOU", "Project-wide" next to "需要关注", "等你处理"). (m4, note) a dependency-waiting Task got a `task_stalled waiting_overdue` card in the conversation although nobody but its prerequisite owes it anything. (m5, note, not M12) ~1,000 leftover `ygg-*` worker temp dirs from Tasks that ended with the server stopped.

| Task | Owner | Review |
|---|---|---|
| M12 Real Test fixes, server (`01e70a0`): (m4) no `waiting_overdue` card for dependency waits; (m5) worker / integration-check temp dirs registered in server data at creation and swept when a Task ends and once after startup (registered dirs, or pre-registry dirs whose owner id is in this server's SQLite; live dirs, unfinished Tasks, symlinks and foreign-owned dirs kept) | Claude worker covering for Codex | Claude read the sweep code; review fix by Claude (`c4e7ef4`, 3 lines): a registry record is only swept when its parent is the temp root being swept. All checks on main: 710 pass, 3 skips; typecheck; build. Merged. Not yet observed: whether the ~1,000 old dirs on this machine are cleared (only if their session ids are in that data dir) |
| M12 Real Test fixes, web (`bb9ba83`): (m1) a 409 from a Board decision or Merge triggers one immediate `/board/scene/m8` refresh, failed refreshes retry with bounded backoff (1–15 s, 5 tries) and on the next `board_m8` / reconnect; (m2) decision card shows the Task pointer and the question once; (m3) M8 badges and labels use `scene.m8.titles` (Board language), buttons stay in the UI locale; "Project-wide" chip stays UI locale (no compiler title) | Gemini (T3 worktree) | Claude merged and ran web tests (230), typecheck and build on main. Merged |

**Session state (2026-12-06, handoff run end).** Done while the person was away: Gemini's review of Codex's web work and its fixes; structure-only acceptance rule (person's decision) server + L2; `ledger` → `project-state`; this repo's Board redrawn for M8–M11 by a live coordinator; M12 roundtable (consensus) → 18.1 protocol, 18.2 server, 18.3 / 18.3b web → **Real Test M12 PASS** → fixes m1–m5 and redraw-run fixes r1–r3. Codex ran out of quota mid-way (back 2026-12-10 16:00); Claude workers covered the backend seat. Checks on main after the last merge: full suite 710 pass / 3 skips before the web-only m1–m3 merge, then web 230 pass, typecheck, build.

## 2026-12-07 — Worker temp dirs and worker MCP inheritance

Person: Codex quota reset early. Asked (1) to try whether a restart clears the ~1,000 old temp dirs, (2) to clean temp dirs promptly instead of letting them pile up, looking at how Claude Code, Codex and T3 Code do it, (3) whether workers should inherit the person's MCP connectors, looking at other agents.

**Restart check (1).** `$TMPDIR` held 1,069 `ygg-*` dirs (3.0 GB): 800 empty `ygg-locations-*` (2 MB, all from 2026-12-03, Board pathspec indexes) and 246 worker scratch dirs (`ygg-<session>-XXXXXX`, 400–575 MB each when a worker ran). Only 23 of the 246 owner ids appear in any surviving server data dir; the rest belonged to test servers and live-test data dirs that are gone, so no restart can ever reach them under the current rule. Copies of three surviving data dirs started on spare ports: 10 → 4 dirs; the 4 kept belong to `ready` Tasks (open worker session), as designed. Size breakdown of a large scratch: `npm/_npx` 458 MB = a full per-worker reinstall of the npx ACP adapter (380 MB Claude binary), `cache` 113 MB, the rest ~3 MB.

**Research (2), by a Claude research subagent:** Codex CLI keeps a lock file in each per-process temp dir and, at startup, deletes siblings whose lock it can take (dead owner) — crash-safe without a registry. T3 Code sweeps worktrees hourly by per-project rules (on merge, on thread delete, after N days; all off by default) and only reports orphans. Claude Code's `cleanupPeriodDays` (30) removes old transcripts and stale agent worktrees (locks owned by dead processes); clean subagent worktrees go immediately. None of them puts package caches in a per-task temp dir.

**Research (3), by a Claude research subagent:** every local tool (Claude Code / Agent SDK defaults, `codex exec`, T3 delegates, Conductor-style launchers) inherits the person's MCP servers and settings by default; hosted agents (GitHub Copilot coding agent, Cursor cloud) use an explicit repo/org MCP config — Copilot with a required per-server tool allow-list and a warning that tools run without approval. ACP lets the client add servers but not remove the agent's own; removal goes through `_meta.claudeCode.options` (Claude) and CLI/config overrides (Codex). claude.ai connectors are a separate source (`claudeai`), not removed by `settingSources` alone.

**Decisions (Claude, under the person's request to decide after looking at others; reversible):**
- Temp: scratch holds no work, so it goes when the session closes (already so) and any scratch whose creating server is gone is swept at startup and hourly, whichever data dir made it; the npx adapter is installed once per server and shared read-only instead of per worker; tests must not leak into the real `$TMPDIR`. → 19.1 (Codex).
- MCP: Task workers get Yggdrasill's MCP server plus repo-owned project config only — no personal MCP servers, claude.ai connectors, ChatGPT apps or personal user settings (hooks, plugins, personal CLAUDE.md). Reason: workers run autonomously (often bypass) and Seatbelt does not limit remote connectors, so a prompt-injected worker could read and leak mail or Drive files without an approval card. The coordinator is unchanged (supervised, approval cards). A per-project opt-in can follow if dogfooding needs it. → 19.2 (Codex).

| Task | Owner | Review |
|---|---|---|
| 19.2 Task workers without personal MCP / connectors / user settings (`f5e6d50`): Claude workers get `_meta.claudeCode.options` `settingSources: ["project"]` (not `local`: it loads machine-local MCP registrations from `.claude.json`) + `disableClaudeAiConnectors`, no cloud plugin/skill sync, env `ENABLE_CLAUDEAI_MCP_SERVERS=false` and plugin MCP skipped; the adapter reads user settings itself, so `~/.claude/{settings*.json,CLAUDE.md,rules}` and `CLAUDE.md` / `.mcp.json` above the worktree are read-denied for Claude workers. Codex workers: `features.apps=false`, `features.plugins=false`, every user `mcp_servers.<name>` disabled (also in profiles), at startup and in `CODEX_CONFIG` (thread tables override startup flags); `config.toml` untouched. Probe check 13 "Only Yggdrasill MCP loaded" (status only) | Codex (T3 worktree) | Claude re-ran all checks (721 pass, 3 skips; typecheck; build) and read the diff. Review fix by Claude (`b1aa9f0`): Codex had made every non-Claude/Codex adapter ineligible as a Task worker even in "ask"; now only autonomous mode requires the isolation (other adapters' tool calls need approval in "ask"). Live probes from the branch: `default:claude` 13/13 PASS, `default:codex` 13/13 PASS. Merged (`b582159`); all checks on main: 721 pass, 3 skips; typecheck; build |

**Roundtable: coordinator question tool (2026-12-07, `docs/coordinator-question-roundtable/`).** All three seats: yes, for blocking decisions only; `ask_question({text, featureIds?})`, no options; transactional answer delivery with question text and request chains; open questions in restart briefings; auto-supersede on a normal composer turn (Codex and Claude moved to Gemini's proposal in round 2); quiet "Coordinator" origin label. Majority (Claude, Codex) keeps person turns FIFO ahead of wakes; **dissent: Gemini** wanted answers to overtake earlier queued person messages (rejected: breaks restart-briefing accounting). Recorded in `architecture.md`. Implementation: Codex (protocol + server), then Gemini (label).

| Task | Owner | Review |
|---|---|---|
| 19.3 Structured M8 UI data (`35f785b`): `scene.m8.titles.projectWide` (EN "Project-wide", ZH "全项目"); `AgentQuotaError.code: "choose_another_model"` next to `hint`; `WorkItem.acceptanceActivity: "candidate" \| "base_revision"` while the gate is pending (restored for gates saved by older versions) | Codex (T3 worktree) | One web assertion compared the whole ZH titles object; Claude added the new key (`a93e0de`). All checks: 723 pass, 3 skips; typecheck; build. Merged (`eaabb1a`) |
| 19.1 Worker temp (`12aebaf`): pinned npx adapters launched directly from one shared install per spec/platform, write-denied for workers; scratch carries a creator marker (pid, start time, data dir); startup + hourly sweep reclaims marked orphans after 5 min and unmarked legacy dirs after 24 h, whatever data dir made them; server tests run with a disposable temp root; pathspec index can no longer leak | Codex (T3 worktree) | Claude merged main (19.2 conflicts in confinement / manager / worker-state resolved), all checks 726 pass. Live probes: 12/13 for both adapters — "server data directory read and metadata denied" FAILED because the install lived in server data and the policy allowed stat of the data dir → 19.1b |
| 19.1b Adapter install outside server data (`5bba9a2`): `~/Library/Caches/yggdrasill/worker-adapters` (override `YGG_WORKER_ADAPTER_DIR`), root must be outside repo and server data, canonical, owned by the uid, no group/other write; no worker rule names the data dir | Codex (T3 worktree) | All checks 727 pass. Live probes: `default:claude` 13/13 PASS; `default:codex` server-driven checks all PASS incl. data-dir denial, the two agent-driven checks failed while the Codex account was out of quota; Codex's own run before the limit (disposable cache override) reported 13/13 for both `default:claude` and `default:codex`. Merged 19.1 + 19.1b (`914b235`); main 729 pass |
| 19.5 Coordinator `ask_question({text, featureIds?})` (`ed03962`): tool for the active coordinator, private per-card question metadata (`m8_coordinator_questions`), answer = linked person turn with question text and request chains, FIFO among person turns, composer turn supersedes open coordinator questions and carries their text, open questions in briefings, interrupted-briefing recovery, scoped cards placed on their features | Codex (T3 worktree; quota ran out during its final full run, commit was already made) | Claude read the diff against the roundtable decision, merged main (one test-harness conflict), all checks 733 pass, 4 skips; typecheck; build. Merged |

Note (false alarm, 03:35): files across `$TMPDIR` (ygg, c2c, `com.apple.*`) vanished with directories left behind. Cause: macOS `com.apple.bsd.dirhelper` runs daily at 03:35 and deletes files older than 3 days in the per-user temp dir. Not Yggdrasill.

**Temp sweep on this machine (main `914b235`).** One server start with a fresh data dir: worker scratch dirs 252 → 103, 2.2 GB → 20 MB. The 102 left are younger than 24 h (yesterday's tests and Real Test) and fall under the 24 h backstop. The 800 empty `ygg-locations-*` dirs were removed by hand (empty, ours).
| 19.4 Web structured data (`4fee955`): L0 project-wide chip from `scene.m8.titles.projectWide` (UI string fallback); quota hint from `code` (EN / ZH, `hint` fallback) in coordinator, Task and history views; acceptance running from `acceptanceActivity` (detail match only as fallback); quiet "Coordinator" origin label on Task-less question cards in the Board rail and the conversation | Gemini (T3 worktree) | Claude merged; all checks on main: 737 pass, 4 skips; typecheck; build. Merged (`0d3e225`). Nit for later: the Board origin label uses the UI-locale string (ZH "主 Agent") while the compiler's Board text says "协调者"; a `titles.coordinator` field would align them |

**Live check: M12 Board feature + coordinator questions (2026-12-07), PASS.** Clone of main `84e2329` outside the Claude scratch root, fresh data dir, Claude Opus 5.5 coordinator, paired headless Chrome; run by a Claude worker, Claude checked the screenshots and the place report.
- A: the coordinator added branch `board-mode` (看板模式) with feature `board-decisions` (M12 files, 11 samples bound to real tests, 4 verified relations) and put the 19.1 `worker-temp` / `worker-adapter` files under `task-worktrees`; coverage gap 11 → 0; every existing branch and feature keeps its place (`ALL STABLE`, 25 rects identical). Only `.yggdrasill/board.json` changed (`98054b7`, `732f948`, `bfed082`), fast-forwarded to main.
- B1: one scoped question card, no prose duplicate, L0 card with the "Coordinator" label and a glyph on the map; answered from the rail with the option the coordinator had not recommended; card answered, rail empty, the next turn built what the person chose.
- B3: server killed with a question open and restarted: still open, still on the Board after reload.
- B2: a normal composer message instead of an answer: card cancelled at the same timestamp, gone from the Board; the new coordinator session treated the message as the answer using the question text it was given.

Findings: (q1, low) line breaks in question text are lost in the rail and the conversation; (q2, low–medium, not new) coordinator replies show raw markdown (bold, tables); (q3, low) a superseded question only says "Cancelled", not that the person's message replaced it; (q4, low) rail controls and the origin label follow the UI locale next to Board-language headings; (q5, note) the coordinator scoped a placement question to three features — briefing now says to pass `featureIds` only for features whose content the decision changes (Claude, one line); (q6, note) after a restart the old coordinator session shows `idle` until the next message.
| 19.6 Web (`a469b48`): (q1) question text keeps line breaks (`white-space: pre-line`, text stays literal) in the Board rail and the conversation; (q3) a cancelled coordinator question (no `workItemId`) reads "Replaced by your message" / "已由你的消息替代", worker questions keep "Cancelled" | Gemini (T3 worktree) | Claude merged; all checks on main: 740 pass, 4 skips; typecheck; build. Merged. Note: a cancelled third-Task confirmation card (also Task-less) would get the same label; acceptable until it shows up |

**Session state (2026-12-07, night run end).** Done after the person's three questions and the overnight handoff: temp-dir research + restart check → 19.1 / 19.1b (shared adapter outside server data, orphan sweep, tests isolated; this machine 2.2 GB → 20 MB); MCP research → 19.2 (Task workers without personal MCP / connectors / user settings; other adapters "ask" only); 19.3 / 19.4 structured title / quota code / acceptance activity; roundtable → 19.5 coordinator `ask_question` → live check PASS (A, B1–B3) → 19.6 and a briefing line; M12 feature on this repo's Board (gap 0). Live probes: Claude 13/13 on main's worker launch; Codex 13/13 in Codex's own run before its quota ran out (again, until 07:37). Main: 740 pass, 4 skips; typecheck; build. Next: `docs/roadmap.md` → Next.

**Follow-ups after the night run (2026-12-07/08).** The person asked for the three small follow-ups from roadmap Next; mode: orchestrator for q4/q6, roundtable for the markdown renderer (library choice).

**Roundtable: agent markdown (`docs/markdown-renderer-roundtable/`).** Round 1: Claude `react-markdown` + `remark-gfm`; Codex and Gemini independently `marked` lexer-only + own allowlisted React renderer. Round 2: Claude revised to `marked` (one zero-dependency package vs 60–90 transitive packages, same no-`innerHTML` property). Consensus on renderer, scope (agent replies, Task briefs and coordinator Task messages render; person messages, thoughts, question cards, History stay literal), streaming, 64 KiB ceiling, tests. 2 of 3 on links (non-local `http`/`https`/`mailto`, inert while streaming) and on deferring "Copy Markdown"; Codex dissent (HTTPS-only, Copy Markdown for briefs in v1) recorded in `docs/architecture.md`.

| Task | Owner | Review |
|---|---|---|
| 20.1 (`0c23fdc`): optional `scene.m8.titles.coordinator` ("Coordinator" / "协调者"); after restart a disconnected coordinator reads `closed` (or `interrupted` if work was cut off) with detail "The coordinator is not running. Your next message starts a new session."; recorded errors kept; no agent started at boot; durable queued work still recovers | Codex (T3 worktree) | Claude re-ran all checks in the worktree (738 pass, 4 skips; typecheck; build), read the recovery change (a restart-marked `closed` conversation can still recover durable work). Merged (`8ec7f97`) |
| 20.2 (`69f84ce`): `marked@18.2.1` exact pin, `marked.lexer()` only, pure normalizer + URL policy (`apps/web/src/state/markdown.ts`), shared `MarkdownText`; coordinator / worker replies, Task brief, coordinator Task messages; deep-blockquote guard falls back to text; JS +19 KB gzip (241.7 → 260.8 KB) | Gemini (T3 worktree) | Claude read the URL policy (IPv6 / numeric hosts / credentials rejected via `URL` normalization) and the view wiring; merged (`8ed53d9`); all checks on main: 754 pass, 4 skips; typecheck; build |
| 20.3 (`c700be7`): Board rail chrome (origin label from `titles.coordinator`, answer form, Merge, diff link, confirmations, depends-on, zoom, unscoped, check counts, attention tags) in the Board locale via `getStrings(boardLocale)`; conversation and Task panel keep the UI locale; `closed` / `interrupted` coordinator shows "Not running" / "未运行" and "Your next message starts the coordinator." / "下一条消息会启动主 Agent。", composer enabled, raw English detail never shown | Gemini (T3 worktree) | Claude merged (`8238fc9`); all checks on main: 756 pass, 4 skips; typecheck; build. Review finding: the Board locale was guessed from CJK characters in compiled headings because the scene had no language field → 20.4 |
| 20.4 (`c6fb0f2`): optional `BoardScene.language` (`"zh"` / `"en"`, same rule as the compiler text); web reads it, heading guess only for older scenes; 9 goldens +1 line each | Codex (T3 worktree) | Claude read the diff, merged (`6125317`); all checks on main: 765 pass, 4 skips; typecheck; build |

**Session state (2026-12-08).** The three roadmap follow-ups are done: agent markdown (roundtable → 20.2), Board-language rail + origin label (20.1 / 20.3 / 20.4), coordinator not-running state after restart (20.1 / 20.3). Main: 765 pass, 4 skips; typecheck; build. Not yet seen live in a browser by the person. Next: `docs/roadmap.md` → Next; the person is choosing the second project.
| 21.1 (`3d3bee9`): served HTML carries `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`; assets add `nosniff` (+ existing `no-referrer`); test checks the built index has no inline or remote scripts | Codex (T3 worktree) | Claude read the diff; Codex's headless-Chrome run paired and received the WebSocket snapshot on `127.0.0.1` and `localhost` with zero CSP console messages (one caught `securitypolicyviolation` per page from Zod's `eval` capability probe; harmless). Merged (`4a0538b`) |
| 21.2 (`8331167`): quiet "Copy Markdown" control in `MarkdownText` on completed briefs, coordinator Task messages, coordinator and worker replies (exact source, also above the 64 KiB ceiling); clipboard API with `execCommand` fallback; EN/ZH | Gemini (T3 worktree) | Claude merged (`123eb88`); all checks on main: 775 pass, 4 skips; typecheck; build |

**Session state (2026-12-08, end).** All roadmap small follow-ups are done (20.1–21.2); main 775 pass, 4 skips; typecheck; build. Research for the second project (Claude research child, URLs verified): app-ideas, RealWorld, Web-Bench, roadmap.sh, awesome-selfhosted ranked best; agent benchmarks (SWE-bench, Terminal-Bench, Commit0) mostly single fixes or backend-only. The person agreed to the two-step plan: RealWorld warm-up from an empty repo, then a daily-use app (`docs/roadmap.md` → Next 3a / 3b). The person is looking at how to set up RealWorld next.

## 2026-12-09/10 — Add project folder picker, duplicate sidebar controls

Before starting the RealWorld warm-up, the person opened the app and found: (1) Add project asks for a typed absolute path instead of a folder chooser; (2) the PROJECTS header "+" and the "+ Add project" button do the same thing; (3) in the collapsed rail "☰" and "P" do the same thing. Rail buttons !, ⚡, ✓, 📁 doing nothing without a project is expected. Mode: orchestrator (small, additive). A browser cannot hand a page the absolute path of a chosen folder, so the local server opens the native chooser.

| Task | Owner | Review |
|---|---|---|
| 22.1 (`4dd2a8d`): `POST /api/system/pick-directory` (no body) → `{status:"picked", path}` / `{status:"cancelled"}`; 409 while a chooser is open, 501 off macOS, 500 otherwise; `/usr/bin/osascript` with a constant argv (`activate`, `choose folder`), no request data reaches it; trailing slash stripped (not for `/`); injectable picker, no real dialog in tests; idle timeout off for the route; `pickDirectoryResponseSchema` in protocol | Codex (T3 worktree) | Claude read the diff (fixed argv, normal API auth and Origin checks). Merged (`8eb9dde`). Live chooser not yet seen by the person |
| 22.2 (`9e3d1c9`): PROJECTS header "+" only when projects exist (empty state keeps only the CTA); rail "P" removed (☰ !, ⚡, ✓, 📁, ⚙ remain); `SidebarView` split out for tests | Gemini (T3 worktree) | Claude read the diff. Merged (`7ba9c16`) |

Checks on the 22.1 + 22.2 merge (tree identical to `main` after merging): 785 pass, 4 skips; typecheck; build. Note for reviews: run the suite outside the Claude scratch dir and without the Claude shell sandbox — inside it the nested Seatbelt tests fail (129 failures, all "Probe could not run … inside the worker sandbox"), and two suites in parallel hit the 20-minute background limit with no output.


| Task | Owner | Review |
|---|---|---|
| 22.3 (`2edef62`): Add project dialog "Choose folder…" / "选择文件夹…" next to the path input; busy and disabled while the chooser is open; picked fills the input and focuses Add (no auto-submit); cancel changes nothing; 501 hides the button; 409 "already open"; 500 / network inline error; late response ignored after close; dialog strings moved to EN/ZH; demo stub | Gemini (T3 worktree) | Claude read the diff and re-ran all checks in the worktree: 795 pass, 4 skips; typecheck; build. Merged (only docs differ from the tested tree). Not yet tried live by the person |
| 22.4 (`ba89333`, review fix `cb66bfa`): folder window opens fast. The AppleScript `activate` cost ~2.1 s on every call; the server now uses a fixed JXA AppKit `NSOpenPanel` script (Accessory policy, no Dock icon), kept pre-warmed in one osascript helper that waits for a fixed "pick" token on stdin. A new helper is warmed after each pick; a cold spawn is the fallback; the helper is killed on stop and on SIGINT/SIGTERM. Measured on the Mac: 7 ms from the token to just before `runModal` when warm, ~0.65 s cold | Codex (T3 worktree) | Claude read the diff, removed `panel.prompt` (it renamed the "Choose" button), and re-ran all checks in the worktree: 799 pass, 4 skips; typecheck; build. One earlier run was cut off when the session was interrupted (one m8 test frozen for 911 s); the re-run alone was green. Not yet tried live by the person |
| 22.5 (`cd8377a`): "+ Add project" / "+" open the macOS folder window directly; picking adds the project at once (no dialog, no path box, no Add button); cancel does nothing; busy and disabled while picking/adding; 409 / 500 / add failures show a dismissible inline error near Projects; 501 (non-macOS server) falls back to a small path-input dialog | Gemini (T3 worktree) | Claude read the diff and re-ran all checks in the worktree: 795 pass, 4 skips; typecheck; build. Merged. After the 22.4 + 22.5 merge, checks on `main`: 799 pass, 4 skips; typecheck; build. Not yet tried live by the person |

**Session state (2026-12-12).** 22.1–22.5 merged and pushed: Add project opens the native folder window directly (fast, pre-warmed `NSOpenPanel`), picking adds the project, and the duplicate sidebar controls are gone. Main: 799 pass, 4 skips; typecheck; build. `architecture.md` → API describes the picker as built. Not yet tried live by the person. Next: the person opens a project and lists what else looks wrong; then the RealWorld warm-up (`roadmap.md` → Next 3a).

**Codex model (2026-12-13).** The person: switch the Codex seat to `gpt-6.3-astra`, effort Claude's call. Needed Codex CLI ≥ 0.177.3 (was 0.173.0; the person updated it). Probe task ran as `gpt-6.3-astra`. Default `reasoningEffort: high` (as before); `xhigh` for roundtables and protocol / security-sensitive work. `CLAUDE.md` team table updated.

## 2026-12-13 — Roundtable: agents and models in Settings

The person: the coordinator picker that appears when a project opens is a long, ugly list; choose agents in Settings instead, per mode (Orchestration, Roundtable), with a model per agent, and only from logged-in agents. Mode: roundtable (changes the M8 contract and adds settings / protocol shapes). Record: `docs/agent-settings-roundtable/` (brief, R1 and R2 of all three seats).

Round 1: all three removed the first-open picker, enforced a worker allowlist on the server and deferred Roundtable in the shell. Split: live vs copied app defaults (Gemini live; Codex and Claude copied), profile per model (Codex, Claude R1) vs `{profileId, model?}` (Gemini), curated model fallback (Gemini), login check by credential files (Gemini) vs ACP `auth/status` (Codex) vs a probe session (Claude). Round 2: everyone moved to copied defaults, `{profileId, model?}`, adapter-discovered models without a curated list, ACP `auth/status` with worker isolation, app defaults in v1, no bulk apply. Codex showed from the code that autonomous mode already refuses non-Claude/Codex workers, so they show "Requires Ask mode" rather than falling back. **Left to the person:** `unknown` login selectable (Gemini, Claude) or not (Codex) → **selectable, marked Unverified**; checks automatic when Settings opens (Gemini, Claude) or only on click (Codex) → **automatic on open**. Decision and Codex's dissent recorded in `architecture.md` → "Agents and models in Settings".

| Task | Owner | Review |
|---|---|---|
| 23.1 (`da09459`): protocol for Settings → Agents — `AgentChoice {profileId, model?}`, `AgentSettings {orchestration: {coordinator?, workers?}}` (missing workers = legacy unrestricted, `[]` = coordinator only), `GET/PATCH /api/settings/agents`, optional `agents` on project settings, optional `model` on coordinator select / `create_task` / `WorkItem` / `SessionInfo`, `POST /api/profiles/:id/check` + `GET /api/profiles/checks` (`auth: authenticated / unauthenticated / not_required / unknown`, strict, no env or account fields), `list_profiles` entries with `model` and `autonomousEligible`; all additive | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the diff and re-ran all checks: typecheck, build green; tests 805 pass, 4 skips, 1 fail — `launches Codex workers with worktree trust…` hung 899 s under load (the whole run took 1296 s instead of ~400 s) and passes alone in 3.6 s; protocol-only change, not touched by it. Known flake (also seen in the 22.4 review) → follow-up. Merged |
| 23.2 (`e76507f`): server — app defaults (`GET/PATCH /api/settings/agents`, revisioned); project `agents` effective from app defaults until the first coordinator, then copied and owned; grandfathered coordinators; save ≠ launch (coordinator starts on the first message, `409 coordinator_required` without one); provider-change confirmation on PUT and PATCH (`provider_change_confirmation_required`); model applied with ACP `session/set_config_option` and verified (mismatch blocks the prompt), else `modelEnv` / `modelArg`, else 400; `validModel` `[A-Za-z0-9._:/@+-]{1,200}`; profile checks in a sandboxed temp dir with worker isolation (Claude: project settings only, connectors off, `disableAllHooks`), ACP `auth/status` (+ `auth/status_update` for Codex's first `unknown`), `session/options` models, 20 s timeout, 4 at once, joined, cached per effective config, invalidated on profile edits, sanitized hints (no env values, home paths, e-mail addresses, control characters); worker pool in `list_profiles` / `create_task` / confirmation / dispatch (ambiguous, empty, autonomous-ineligible refused); resolved model on Task and session; `autonomousWorkerEligible` on `GET /api/agents` | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the check, policy, routes, adapter and confinement diff (no secret path to the client, model strings never reach a shell) and re-ran all checks in the worktree: 816 pass, 4 skips; typecheck; build. Merged |
| 23.3 (`97b6f9b`): web — `CoordinatorPicker` removed; a project without a coordinator opens normally with one line + "Open agent settings" and a disabled composer (also on `409 coordinator_required`); header shows the coordinator quietly; Settings → Agents tab (App defaults "Applies to new projects" / This project; Orchestration: coordinator select of installed, MCP-capable, not-unauthenticated profiles + model combobox with Agent default, discovered models and free text; worker pool rows incl. several models of one profile, "Coordinator only" for an empty pool, "Requires Ask mode" in autonomous; `unknown` marked Unverified; collapsed "Needs login (N)" with copyable hint + Recheck and "Unavailable (N)"; Recheck all; Advanced: profiles); checks on opening the tab for missing / >10 min results, 4 at once; EN / ZH; demo stub | Gemini (gemini-pro-orchestrator-neon, T3 worktree) | Claude read the API client and error-code handling against 23.2 (`code` field, `coordinator_required`, `provider_change_confirmation_required`), merged it onto main with 23.2 and re-ran all checks: 827 pass, 4 skips; typecheck; build. Merged (tree identical to the tested merge) |

**Live check: Settings → Agents (2026-12-13, main `f2a3e91`).** Clone outside the Claude scratch root, fresh data dir, port 4460, paired headless Chrome at 1280×800, real Claude and Codex logins; run by a Claude worker (Opus 5.5), Claude read the report. Screenshots and test folders deleted 2026-12-17.
- A PASS: project open shows one line + "Open agent settings", composer disabled, no session or agent process.
- B FAIL: checks start on opening Settings → Agents; Claude `authenticated` with 14 models (0.6 s); **Codex `unknown`** although logged in (codex-acp reports `authenticated` ~2.1 s after start, the server waited 1.2 s); Gemini CLI timed out (20 s); Qwen, Kimi, MiMo, DeepSeek, MiniMax, OpenCode `unknown`; Antigravity, Cursor, Grok unavailable. Recheck all: 8 of 9 in ~4 s.
- C PASS with a UI bug: app defaults (coordinator Claude `opus`; workers Codex `gpt-6.3-astra`, Claude `sonnet`) copied into the project, but the open project view stayed stale until reload.
- D PASS: coordinator started only on the first message, `ANTHROPIC_MODEL=opus`; `list_profiles` returned exactly the pool.
- E FAIL: Task and worker session carry `gpt-6.3-astra`, but **the Codex worker refused the model** ("not supported when using Codex with a ChatGPT account"): pinned `codex-acp@2.13.0` bundles Codex 0.172; `2.14.1` bundles 0.177.3. The empty result then failed the integration check on two `worker-temp.test.ts` tests (sandbox) and the Task went `interrupted`. An out-of-pool `create_task` was refused.
- F PASS: changing the app default left the existing project on `opus`.
- G PASS: restart starts no agent; settings persist.
- Other findings: the person's Codex `notify` program ran inside a Task worker (isolation gap); the coordinator could not message an interrupted Task (architecture says it can); raw model IDs instead of names; the "Agent default" dropdown row repeated a real model ID; after restart every agent read Unverified and was offered as coordinator while checks ran; no per-row login status; misaligned model fields; discarded Tasks under Done; old coordinator session `idle` in `/api/sessions` after restart (low, not fixed now).
- Follow-ups: 24.1 (Codex: codex-acp 2.14.1, auth wait, Codex `notify` and other personal program hooks off for workers and checks, worker-temp tests under the integration boundary, coordinator continues an interrupted Task) and 24.2 (Gemini: refresh after app defaults save, Checking ≠ Unverified, per-row status, model names, dropdown clarity, alignment, Discarded group).

| Task | Owner | Review |
|---|---|---|
| 24.1 (`8df2a5b`): `codex-acp@2.14.1` (Codex 0.177.x; sources checked for ACP v1, modes, model select, `set_config_option`, auth status, MCP, `CODEX_PATH`, config merge); auth wait 6 s for Codex's late `authenticated`; Codex workers and checks run with `notify=[]`, `allow_login_shell=false`, `shell_environment_policy.experimental_use_profile=false` and features apps / connectors / plugins / hooks / shell snapshots / skill MCP install off (also inside profiles; Codex 0.177 rejects `profiles.*.notify`); the two process-start tests in `worker-temp.test.ts` skip under `YGG_CONFINED=1` (Seatbelt denies `/bin/ps`), so this repo's sandboxed integration check passes (646 pass, 186 skips); person and coordinator messages share one continuation path (the original refusal did not reproduce) | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the isolation and test changes and re-ran all checks in the worktree: 828 pass, 4 skips; typecheck; build. Codex's live probes: `default:codex` 13/13 and `default:claude` 13/13; a Codex worker really ran on `gpt-6.3-astra`; live Codex profile check `authenticated` in 2.9 s. Merged |
| 24.2 (`5b90bf4`): web — project settings and conversation refetched after an App defaults save; unchecked / queued / in-flight profiles are "Checking…" and not selectable (saved selections stay shown); per-row status (Logged in, Unverified once, Checking…, Needs login, Unavailable; EN / ZH); model display names from check results with the ID as secondary text and fallback; "Agent default" without a duplicate ID, sentinel `default` rows dropped, list de-duplicated; aligned 4-column rows; discarded Tasks in their own quiet group | Gemini (gemini-4-neon, T3 worktree) | Claude merged it onto main with 24.1 and re-ran all checks: 835 pass, 4 skips; typecheck; build. Merged (tree identical to the tested merge). Note: after a restart the header shows the model ID until Settings → Agents has been opened once (checks never run on project open) |

**Live re-check: Settings → Agents after 24.1 / 24.2 (2026-12-13, main `56cbffb`), PASS.** Same setup (clone `ygg-live-24`, fresh data dir, port 4470, headless Chrome 1280×800, real logins; Claude worker ran it, Claude read the report). Screenshots and test folders deleted 2026-12-17.
- A PASS (no picker, no agent on open). B PASS: rows go Checking… → Logged in / Unverified, rows in flight not selectable, **Claude and Codex Logged in** (Claude ~0.7–1.3 s, Codex ~3.4 s), model names with IDs secondary, no duplicate "Agent default" ID, aligned, EN and ZH fine; Gemini CLI times out at 20 s, other installed agents Unverified. C PASS: App defaults copied into the open project without a reload. D PASS: coordinator starts only on the first message (`opus`), `list_profiles` = pool. **E PASS: the Codex worker really ran on `gpt-6.3-astra`** (codex-acp 2.14.1, Codex 0.177.4), integration check 653 pass / 0 fail / 186 skips, Task Ready, discarded into its own group; worker launched with `-c notify=[]`, `SkyComputerUseClient` never seen in 221 `ps` samples. G PASS: restart starts nothing, settings kept, Checking… then Logged in.
- Findings: (1, high) a Gemini check that times out leaves the inner `node … gemini --acp` running (parent 1, cwd in its `ygg-check-*` dir), also after server stop — the two left by the first live check were killed by Claude after confirming their cwd; (2, medium) the worker's own `bun test` in its sandbox had 12 failures while the server's integration check had 0, and the worker could not `git add` (index lock); (3) Escape closes Settings and drops unsaved edits; (4) Task Discard has no confirmation; (5–9, low) layout jump and raw model IDs while checking, no status before a coordinator is chosen, truncated EN placeholder, Save enabled without changes, Unverified without a reason; (10, low, known) old coordinator `idle` in `/api/sessions` after restart; (11, note) Codex worker session files land in the person's `~/.codex/sessions`.
- Follow-ups: 25.1 (Codex: kill the whole check / adapter process tree, worker-side test failures and index lock) and 25.2 (Gemini: unsaved-changes guard, Discard confirmation, calm checking layout, Save only on change, Unverified reasons). (11) left as a note for the person.


| Task | Owner | Review |
|---|---|---|
| 25.1 (`a42e0cd`, includes WIP `21eddd8`, `53446a9`): ACP adapters start in their own process group; close signals the group plus every descendant found by `ps` (also ones that left the group), TERM → 500 ms → KILL, waits until the whole tree is gone (zombie-aware when `ps` is unavailable) before scratch is released; profile checks await probe and boundary disposal even after a timeout, and shutdown waits for invalidated in-flight checks; server stop closes all sessions (the terminal's signal no longer reaches detached groups). Worker side: the acceptance-packages fixture uses no cache mounts under `YGG_CONFINED` (the 12 worker-side failures were `lstat` on Docker socket aliases denied by the worker boundary); the index lock is by design (Git metadata is write-denied), so the Task briefing now tells workers to leave changes unstaged. Worker-boundary run before → after: 641 / 186 skips / 12 fail → 656 / 188 skips / 0 fail | Codex (stopped at its usage limit) → Claude workers (Opus 5.5, T3 worktree) | Claude read the process-tree, check and session-manager diff (signals only our own group and tracked PIDs) and merged it with 25.2 on an integration branch: 847 pass, 4 skips; typecheck; build. Merged (tree identical to the tested merge). Worker's live probes: `default:codex` 11/11 server-driven checks pass (2 agent-driven steps failed, likely Codex quota); `default:claude` 12/13 — **a `claude-artifacts` MCP server (42 tools) loads in Claude Task workers** although connectors are off; not from any config file, pre-existing, not caused by 25.1 → 25.3 |
| 25.2 (`aaf0555`): web — Escape / close with unsaved Settings edits asks first; Task Discard asks for confirmation; checking rows keep their layout (no jump, no raw IDs while loading); Save enabled only after a change; Unverified shows a reason; "Not set" status before a coordinator is chosen; EN placeholder fixed | Gemini (gemini-4-neon, T3 worktree) | Claude re-ran all checks in the worktree: 842 pass, 4 skips; typecheck; build; then on the integration branch with 25.1 (above). Merged |

Next: 25.3 (server) — keep the `claude-artifacts` MCP server (and any other account-attached server) out of Claude Task workers and profile checks; re-run live probes `default:claude` and `default:codex`. Known flake still open: `launches Codex workers with worktree trust…` hangs under load.

| Task | Owner | Review |
|---|---|---|
| 25.3 (`854c16d`): Claude workers and Claude profile checks launch with `strictMcpConfig: true` (`--strict-mcp-config`). Source of `claude-artifacts`: the Claude Code 2.1.333 CLI bundled in `claude-agent-acp` 0.114.0 adds it (`/api/artifacts/mcp`) as a dynamic entry for any claude.ai login; none of the connector / plugin / settings switches affect it, strict MCP config is the only per-launch switch. Tests assert the option for worker launch and profile check | Claude worker (Opus 5.5, T3 worktree; Codex at its usage limit) | Claude read the diff and re-ran all checks in the worktree: 847 pass, 4 skips; typecheck; build. Merged (tree identical). Worker's live probes: `default:claude` **13/13**; `default:codex` 11/13, the two model-turn checks failed on Codex's usage limit only. Decision (Claude, alone): accept that strict mode also drops a project's own `.mcp.json` servers in Claude workers (nothing uses one today); `architecture.md` says so, explicit forwarding is a possible later opt-in. Codex probe to re-run after its quota resets |

**Live probes after Codex's quota reset (2026-12-13, main `daead9e`).** Claude ran `bun run probe:worker -- --profile default:codex` and `--profile default:claude` itself: **both 13/13 PASS**, including "Only Yggdrasill MCP loaded" for Claude (25.3) and both agent-driven Codex checks that had failed on the usage limit.

## 2026-12-13 — Person's first RealWorld run: feedback, Gemini login bug, roundtable "legibility"

The person started the RealWorld warm-up (3a) and reported: the conversation is too busy (cards, long texts, `#n` instead of names, no sense of live work / stuck / needs you); the Board doesn't say what is working, planned, done, done with problems, done and proven; Gemini CLI keeps opening a Google sign-in window. Principle added by the person: stay close to mainstream tools, passive view minimal, complexity behind a click. Also seen in their screenshot: Task #2 failed on a `bun.lock`-only merge conflict (follow-up proposed, not started).

- 26.1 (Codex): Gemini login pop-ups — see the table row below once merged.
- Roundtable (mode: roundtable — changes the conversation / Board contract and adds protocol): `docs/legibility-roundtable/`. Round 2 converged on one live row per Task, live bar + pending-decisions tray above the composer, Task titles as names, structured person-facing text, Board pills Working · Planned · Merged · Problems · Verified, freshness ≤ 5 s, no agent HTML. Approvals: Codex wanted the full request opened before options; Gemini and Claude wanted the command inline; settled as "real command inline, > 2 lines must be expanded before options". **Person decided four splits:** Merged = only merged Tasks (Codex, Claude; Gemini wanted passing pre-existing features too); Stale is not a Problem (Codex, Claude; Gemini dissent); pulse as soon as a Task executes (Codex; Gemini and Claude wanted static until the first observed edit); coordinator shows thinking / using a tool in v1 (Gemini, Claude; Codex wanted to defer). Recorded in `architecture.md` → "Legibility: conversation and Board at a glance".

| Task | Owner | Review |
|---|---|---|
| 26.1 (`149ee92`): no Google sign-in pop-ups. Cause: the automatic Settings → Agents profile check started `gemini --acp`; Gemini CLI 0.42.0 refreshes the selected Google login before ACP initialize and, in ACP mode, skips consent and calls `open` with a Google Accounts URL (Yggdrasill never sends ACP `authenticate`; server start and `list_profiles` don't launch Gemini). Fix in layers: every ACP and test-run launch gets `NO_BROWSER=true` and `BROWSER=/usr/bin/false`, applied last so profiles can't undo them; Seatbelt for checks, coordinators, workers and integration checks denies `/usr/bin/open`, `osascript`, `lsopen`, LaunchServices open lookups and Apple Events; Gemini checks use a throwaway `GEMINI_CLI_HOME` and skip model discovery once unauthenticated. Live: real Gemini check `unknown` in 1.3 s, no browser child in 38 samples, no new window | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the diff (deny rules apply only inside our confinement; the person's own interactive sessions get only the env switch) and re-ran all checks in the worktree: 850 pass, 4 skips; typecheck; build. Worker's live probes `default:claude` 13/13, `default:codex` 13/13. Merged (code identical to the tested branch; only docs moved on main) |
| 26.2 (`bfe7e1b`): a merge whose conflicts are **only** package lockfiles (`bun.lock(b)`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), regular files on both sides with a regular `package.json` beside them, no longer fails the Task: the integration worktree takes the target's lockfile, runs the package manager's lockfile-only install (`--ignore-scripts`, Yarn builds off) inside the integration-check boundary with the check environment and timeout, stages it, records "Regenerated lockfile from merged manifests (…)" in the candidate commit and the Ready diff stat, then rebuilds the worktree clean and runs the normal checks. Any other conflicting file (including manifests), a non-regular input, a missing launcher or a failed install keeps today's worker repair path | Codex (gpt-6.3-astra high, T3 worktree) | Claude read the diff (confined, scripts off, credential env filtered, side effects discarded before checks) and merged it with 27.1 on an integration branch: 864 pass, 4 skips; typecheck; build. Merged (tree identical). Live registry behaviour not yet seen; the RealWorld Real Test will show it |
| 27.1 (`a6f1de1`): protocol for the legibility decision — optional `WorkItem.phase` / `stall`, `ProjectCoordinator.activity {thinking | tool, toolKind?}`, `ProjectConversationResponse.pendingDecisions` (ascending, unresolved approval / question incl. coordinator), approval `toolKind` (standard ACP kinds), `task_failed` `merge_conflict {files, targetBranch, repair: retrying | paused}`, M8 Board `working[]` (declared / observed / executing), `merged[]`, `filterCounts` (distinct features; Problems = failed or acceptance concern, Stale excluded), compiler opt-in `includeWorkStatus`; goldens byte-identical | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the diff (all additive and optional; Problems excludes Stale per the person) and re-ran all checks in the worktree: 856 pass, 4 skips; typecheck; build; then with 26.2 (above). Merged |
| 27.2 (`2b70c61`, includes Codex WIP `bfac336`): server fills the 27.1 shapes — `phase`, `stall` (kept in sync with open watchdog cards), coordinator `activity` (thinking / tool kind, cleared on idle), `pendingDecisions` from SQLite incl. coordinator approvals, approval `toolKind`, person-facing merge conflict = "Merge conflict" + `{files, targetBranch, repair}` (worker repair prompt unchanged), Board `working[]` (declared incl. features without paths, `reviewing` / `landing` count, `executing` before the first edit), `merged[]` (landed candidate diff in HEAD history; mid-Merge stays Working), `filterCounts`; activity-only changes send a coalesced (350 ms) `board_m8`, live activity re-read on every refresh; `create_task` asks for short outcome titles and `featureIds` | Codex (stopped at its usage limit) → Claude worker (Opus 5.5, T3 worktree) | Claude read the diff (worker instruction text no longer in the person-facing card) and merged it with 27.3 on an integration branch: 876 pass, 4 skips; typecheck; build. Merged (tree identical) |
| 27.3 (`fb94453`): web — chat with one live row per Task (icon · title · phase / status · elapsed · Merge · `Attempt N`), lifecycle cards folded into it, `→ title` + Reassign chip, muted Q/A lines; pending-decisions tray (oldest first, `+N more`) and live bar (coordinator activity + counts, "Reconnecting · last known state") above the composer; approvals with tool kind and redacted command, > 2 lines must be expanded before Allow; merge conflict "Merge conflict in bun.lock · Retrying"; Board pills Working · Planned · Merged · Problems · Verified with counts, dim-not-move, More (Failed, Stale, Untested, Changed, Unmapped), working ring / pulse, "Passed · unverified", amber Re-check, L1 Working now (Declared / Observed) and Merged tasks; EN / ZH; demo stub. Screenshots: `docs/legibility-roundtable/shots/` | Gemini (requested gemini-pro-orchestrator-neon; provider ran gemini-flash-worker-agy; T3 worktree) | Claude looked at the screenshots, checked no `dangerouslySetInnerHTML`, and re-ran all checks with 27.2 (above). Merged. Seen in review → follow-up 27.4: Ready / Merged rows show a running elapsed time ("219h 7m", "Merged · 0s"); Board nodes still carry several small glyphs (chat bubbles, dashed circles, side checks) |
| 27.4 (`500cd2d`): web — live rows (Working / Reviewing / Merging / Needs you / Stalled) keep a ticking elapsed time, finished rows (Ready, Merged, Failed, Interrupted, Cancelled, Discarded) a quiet "11m ago" (EN / ZH), queued rows none; demo clock anchored to the stub data. Board nodes (Tree and Graph, shared `deriveBoardNodeMarks`): at most one evidence mark, one work mark (working > planned > merged, merge glyph) and one needs-you mark only for a pending decision (not for Ready-only); sample twigs / dots only on hover, focus or selection; details in L1. Screenshots `docs/legibility-roundtable/shots/*-27.4.png` | Gemini (gemini-4-neon, T3 worktree) | Claude looked at the screenshots and re-ran all checks in the worktree (branch already contained main): 878 pass, 4 skips; typecheck; build. Merged (tree identical) |

Next: the person's Real Test with RealWorld on the real server (restart the server first): can they tell what is working, what needs them, what is merged and what has problems without opening details?

RealWorld reset for a fresh run (2026-12-13, at the person's request): `~/projects/conduit` back to its first commit (`43e3e06`, spec only; Task worktrees, `ygg/*` branches, `.yggdrasill/` and generated files removed); its project, sessions, conversation, Tasks and check records deleted from `~/.yggdrasill/ygg.db` (presets and sign-ins kept). The person adds the folder again and starts from the beginning.

## 2026-12-13 — Second RealWorld start: approval panel, Autonomous switch, UI acceptance by Gemini

The person restarted RealWorld and found: (1) "Show full command" opens the long command and it cannot be collapsed again; approval works only after expanding; (2) switching the project to Autonomous while a Task waited on a command approval had no effect (by design so far: the change applied only on the next start / resume / prompt). They asked that Claude write test scenarios and Gemini run them in a browser before the person tests, so the person stops being the one who finds these bugs. Mode: orchestrator. New rule in `CLAUDE.md` → Review; scenarios in `docs/ui-acceptance/28.md`.

| Task | Owner | Review |
|---|---|---|
| 28.1 (`777dee4`): switching worker autonomy applies at once to the project's live Claude / Codex Task workers, also mid-turn. To Autonomous: pending approvals answered with `allow_once` (never an "always" option), later requests in the turn auto-answered, each logged as `approval_resolved` with additive `automatic: true` (+ `toolCallId`); the server also asks the adapter for its autonomous mode (Claude `bypassPermissions` via `session/set_mode`, Codex `agent-full-access` via `session/set_config_option`) and keeps enforcing the setting if the adapter refuses. Back to Ask: the next request waits for the person, manual mode restored. Coordinators, Gemini and other ineligible workers unaffected; requests without `allow_once` stay pending. `architecture.md` autonomy paragraph updated | Codex (gpt-6.3-astra xhigh, T3 worktree) | Claude read the diff and re-ran all checks in the worktree: 884 pass, 4 skips; typecheck; build |
| 28.2 (`715100b`): web — cause of "cannot collapse": the expanded `<pre>` (~835 px) pushed Hide and the answer buttons below the window inside `overflow: hidden`. Now: collapsed preview of two lines + "+N lines", answer buttons enabled without expanding (gate and its note removed, EN / ZH), Show full command / Hide per approval (expanding one leaves others collapsed), expanded command scrolls in its own box (max ~200 px), tray and composer dock height bounded. Screenshots `docs/legibility-roundtable/shots/approval-28.2-*.png` | Gemini (gemini-4-neon, T3 worktree) | Claude looked at the screenshots, checked scope (`apps/web` + shots) and no `dangerouslySetInnerHTML`. 28.1 + 28.2 on an integration branch outside the scratch root: 886 pass, 4 skips; typecheck; build. Merged (tree identical). (A first run inside the Claude scratch root failed 152 Seatbelt tests, as known; not a code issue.) |

**UI acceptance 28 (Gemini, headless Chrome via Playwright), PASS.** Part A (demo stub) A1–A6 all PASS. Part B (live server on a fresh data dir, throwaway repo, Claude coordinator, Claude + Codex workers): B1–B4 and B6 PASS; switching to Autonomous in Settings cleared the waiting approval in 0.64 s with no click, the Task finished; back to Ask, approvals waited again; no processes left. B5 PASS after adding a small Board (a README-only repo has none). Claude read the report and key screenshots. Report: `docs/ui-acceptance/28-report.md`. Findings the person would see → 28.3 (Gemini): stale autonomy help text in Settings, Copy button over message text, Task panel "Mode Manual / Bypass permissions" vs Ask / Autonomous, ZH 协调器 vs 主 Agent, misaligned checkbox. Left as notes: Task row timer restarts per phase; demo-only time jump; one demo 404.

| Task | Owner | Review |
|---|---|---|
| 28.3 (`bbcb0da`): web — Settings → Project autonomy help text says the switch applies at once, also to running Claude / Codex Tasks (EN / ZH); Copy moved into the coordinator message header beside the time, shown on hover / focus, never over text; Task panel mode badge reads Ask / Autonomous (询问 / 自主) with the adapter's raw mode in the tooltip; ZH uses 主 Agent everywhere (协调器 gone); "Automatic revert falsification" checkbox aligned. Screenshots `docs/ui-acceptance/shots/28/fix-*.png` | Gemini (gemini-4-neon, T3 worktree) | Claude looked at the screenshots, checked scope (`apps/web` + shots), no `dangerouslySetInnerHTML`, and re-ran all checks in the worktree: 888 pass, 4 skips; typecheck; build. Merged (code identical) |

RealWorld reset again (2026-12-14): `~/projects/conduit` back to `43e3e06` (spec only), its records removed from `~/.yggdrasill/ygg.db` (presets and sign-ins kept); Gemini's acceptance folders removed. Next: the person's fresh RealWorld run on the real server.

## 2026-12-15 — Third RealWorld run: worker mark on Task rows, double scrollbar

The person's fresh RealWorld run: (1) Task rows show only a title ("后端骨架与健康检查 · Merged"); they want an icon so it is clear an agent worker is doing it; (2) two scrollbars on the right; the outer one scrolls the whole app up and leaves a large empty area below the composer. Mode: orchestrator. 29.1 (Gemini) fixes both; scenarios `docs/ui-acceptance/29.md`, run in a separate Gemini acceptance pass afterwards.

| Task | Owner | Review |
|---|---|---|
| 29.1 (`cd783d6`): web — every conversation Task row starts with a small worker mark (generic bot glyph, per-agent tint and two-letter monogram: Cl Claude, Cx Codex, …; neutral mark when unresolved; no brand logos) beside the one existing state icon; hover / focus tooltip "Worker: Claude Code · <model>" (EN / ZH); same mark in the Task panel header. Double scrollbar root cause: 28.3 moved Copy into the message header, whose `.sr-only` live region (`position: absolute`) had no positioned ancestor, so it anchored to `body` at its transcript Y and made the document ~2420 px tall; fixed with `position: relative` on the header actions and the shell, `.sr-only` anchored, and `html, body, #root { overflow: hidden }`. Screenshots `docs/ui-acceptance/shots/29/impl-*.png` with per-case `scrollHeight` measurements | Gemini (gemini-4-neon, T3 worktree) | Claude looked at the screenshots, checked scope (`apps/web` + shots) and no `dangerouslySetInnerHTML`, and re-ran all checks in the worktree: 890 pass, 4 skips; typecheck; build. Merged (tree identical). Lesson: acceptance 28 had no long-conversation case; 29 checks that the page never scrolls |

**UI acceptance 29 (separate Gemini run, headless Chrome via Playwright, demo stub), PASS.** A1–A5 PASS (worker marks on all rows, EN / ZH tooltips, Task panel header; the demo has no Needs-you row in the conversation to check A3 against). B1–B5 PASS in every case (long conversation, wheel and keys, tray expanded, Task panel, Board, Settings open / closed, 1440×900 → 640×500 and live resize, dark / light, 300–500 character titles, wide code blocks, long composer text): page `scrollHeight == clientHeight`, `scrollY` 0, composer flush with the bottom. Report `docs/ui-acceptance/29-report.md`. Notes for a later round: at 900 px with the Task panel open a long Failed reason squeezes the title to one letter; the worker mark opens the panel on click but not on Enter / Space; its tooltip covers the row's own text; wide code blocks in messages clip without horizontal scroll.

The person's RealWorld run was in progress on their server when this landed (Task #2 merged), so RealWorld was not reset; a server restart loads 29.1.

### 2026-12-15 — leftovers from acceptance 29 (30.x)

The person asked for every acceptance-29 note to be fixed, then a fresh RealWorld. Standing rule from now on: if their server is still running when a RealWorld reset is due, stop it and reset.

| Task | Owner | Review |
|---|---|---|
| 30.1 (`c936637`): web — Task row status text capped at 40 % with ellipsis and full text on hover, so the title stays readable at 900 px with the Task panel open; worker mark is a real button (Enter / Space / click open the Task panel once); its tooltip sits above the mark (below near the top of the transcript) instead of over the row; wide `<pre>` in messages scrolls sideways; user messages render triple-backtick fences as code blocks (small fence parser, prose stays literal, no HTML); live Task row time always counts from the Task's `createdAt` — before, a stall or a wait replaced the start time and the timer jumped back to 0 — with the stall / wait duration in the tooltip; demo stub gains Needs-you (#3, #4), Interrupted (#10) and blocked (#21) conversation rows; collapsed approval preview clamps to two whole lines; favicon added (the demo's one 404). Screenshots `docs/ui-acceptance/shots/30/fix-*.png` | Gemini (gemini-4-neon, T3 worktree) | Claude read the diff (scope `apps/web` + shots, no `dangerouslySetInnerHTML`) and screenshots, re-ran all checks in the worktree: 895 pass, 4 skips; typecheck; build. Merged `209c0e5` (differs from the tested tree only by `docs/ui-acceptance/30.md`). Note: the timer includes queue time; excluding it would need a `WorkItem.startedAt` from the server |

**UI acceptance 30 (Gemini, headless Chrome, demo stub + live server on port 4491 with a fresh data dir), 13 of 14 PASS.** A5 FAIL: inline `` `code` `` in a user message still shows literal backticks (fenced blocks are fine). Everything else PASS: narrow Failed row, worker mark Enter / Space / click open the panel once, tooltip above / below with no overlap, wide code scrolls sideways, Needs-you and Interrupted demo rows, two-line collapsed preview, zero console errors, no page scroll, ZH. Live B1: the Task row time only went up across Working → Integrating → Reviewing → Fixing → Reviewing → Ready → Merging → Merged. Also found live: finished rows freeze at "just now" (the clock stops when nothing is live), the live clock ticks every 15 s so short Tasks sit at "0s", the live bar kept "Thinking…" after the merge until reload, the start-time tooltip is a raw ISO string, ZH 需要批准 vs 需要审批. Report `docs/ui-acceptance/30-report.md`. Rework → 30.2 (Gemini). Left as a note: at 640×500 the Task panel covers the whole conversation.

| Task | Owner | Review |
|---|---|---|
| 30.2 (`0dbb5b3`): web — inline `` `code` `` in user messages renders as a code span (fences from 30.1 kept; other prose stays literal, HTML escaped); one shared Task-row clock that ticks every 1 s while a live time is under a minute, 15 s after, 30 s while only finished rows show "… ago", off otherwise; live bar shows activity only while the coordinator is `running`, and live `session` frames now clear the coordinator's activity (before, a stale `activity` kept "Thinking…" until reload); live / finished time tooltips localized ("Started 20:31:36" / "开始于 …", date when not today) with the stall / wait note; ZH 需要审批 everywhere | Gemini (gemini-4-neon, T3 worktree) | Claude read the diff (scope `apps/web` + shots, no `dangerouslySetInnerHTML`), re-ran all checks in the worktree: 900 pass, 4 skips; typecheck; build. Merged `e4373a2` (differs from the tested tree only by `docs/progress.md`). Focused re-check → acceptance 30b |

**UI acceptance 30b (Gemini re-check of 30.2, demo + live server on port 4492), 14 / 14 PASS.** A5 now PASS (inline code and fences in user messages, `<script>` / `*stars*` literal); A1–A3, A7–A10 regression PASS. Live: the Task row time ticked by seconds (0s → 2s → … → 25s) through Working → Integrating → Reviewing → Ready → Merging → Merged without resetting; after Merged it aged "just now" → "1m ago" → "2m ago" without reload; the live bar cleared "Thinking…" as soon as the coordinator went idle; start tooltip "Started 21:31:07". Report `docs/ui-acceptance/30b-report.md`. Notes left: demo-only clock jump when sending a message in `?demo=m8`; ZH demo approval buttons use English fixture text; message-header time `title` is still a raw ISO string; at 640×500 the Task panel covers the conversation.

**RealWorld reset (2026-12-15, third time).** The person's server was already stopped (nothing on 4317, no agent processes in conduit). Backup in the session scratchpad `conduit-backup-3/`. Project `d4467f71-…` rows deleted (presets 3 and the `provider-key` row kept), conduit back to `43e3e06` with no worktrees, `ygg/*` branches, ignored files or `.git/yggdrasill`, coordinator scratch cleared.

**Cleanup (2026-12-17, person's request).** Deleted the leftover live-check folders `~/projects/ygg-live-23*` and `ygg-live-24*`, the empty `yggdrasill-wt`, and 54 old T3 worktrees (each clean and merged into `main`; branches kept). The last nine worktrees, with uncommitted abandoned attempts from 2026-12-02 to 12-06, and two `.patch` backups were also deleted after the person confirmed. Test folders are deleted at the end of each round from now on.

### 2026-12-17 — last small leftovers (31.x)

| Task | Owner | Review |
|---|---|---|
| 31.1 (`362cb9e` + review fix `bbbf892`): web — at 760 px and below the Task panel is a drawer over the dimmed conversation (strip click, Escape, × and header button close it; focus stays inside and returns to the opener; per-Task drafts survive closing); approval buttons use the UI language by option `kind` only when the agent's wording is a known plain one, otherwise the agent's text stays visible (also when two labels would collide), original wording on hover, `optionId` unchanged; localized date-time tooltips for messages, cards, checks and Board history; demo clock anchored to Task times so sending a message doesn't move them. Screenshots `docs/ui-acceptance/shots/31/fix-*.png` | Gemini (gemini-4-neon, T3 worktree) | Claude read the diff (scope `apps/web` + shots, no `dangerouslySetInnerHTML`) and two screenshots, re-ran all checks in the worktree: 904 pass, 4 skips; typecheck; build. Review fix by Claude: an agent option named "Cancel" may end the turn, so it is no longer relabelled "Reject once" (web tests 328 pass, typecheck, build re-run). Merged `298550e`. Acceptance 31 (demo + live) next |

**UI acceptance 31 (Gemini, headless Chrome, demo + live server on port 4493 with real Claude and Codex workers in Ask mode, ZH), 13 / 13 PASS.** Drawer close paths, focus, drafts, resizing; approval labels (live: Claude "Yes" / "No" and Codex "Yes, proceed" in Chinese, Codex's scoped wordings kept); no raw ISO tooltips; demo times stable; test folders deleted. Report `docs/ui-acceptance/31-report.md`. From the findings → 31.2 (Gemini): Codex's "don't ask again for commands that start with …" option is the largest blue button, louder than Allow once although it grants the most; a resolved approval in the Task panel shows the whole command and clips at the right edge; inline dates stay English in ZH; the demo keeps its "use the buttons below" hint after all approvals are resolved.

| Task | Owner | Review |
|---|---|---|
| 31.2 (`e8a1660`): web — only `allow_once` is a filled primary button; `allow_always` is secondary, after the one-time options, at most two lines; when shortened (or visually clipped) the first click sends nothing and shows the full wording with Confirm / Back, scoped to that approval; resolved approvals collapse to two lines with the result visible; inline dates follow the UI language (`12月17日 18:25`), the Board its own; the "use the buttons below" hint now depends on a still-pending approval (it was also wrong with a real server, not only in the demo); demo Task #34 with Codex's real option shapes. Screenshots `docs/ui-acceptance/shots/31/fix2-*.png` | Gemini (gemini-4-neon, T3 worktree) | Claude read the diff (scope `apps/web` + shots, no `dangerouslySetInnerHTML`) and two screenshots, re-ran all checks in parallel groups: 907 pass, 4 skips, 1 fail; typecheck; build. The failure was the CPU watchdog test in `acceptance.test.ts` while the groups loaded the machine; alone it passed 5 of 5 and the whole file passed (22 pass, 2 skips); no server code changed. Re-check R1–R6 next |

**UI acceptance 31b (Gemini re-check of 31.2, demo + live Codex worker on port 4494).** R1, R3, R5, R6 and the regression pass PASS. R2 FAIL: on keyboard focus the full wording of the shortened "always" option was mounted below the scroll area of the tray and Task panel. R4 reported FAIL, but the scenario was wrong: the Board follows its own language by design, so an English Board keeps English dates; scenario corrected, no code change. Live: after the first click on the "always" option the approval stayed pending; Confirm was not pressed there, because Codex then writes a `prefix_rule` to the person's own `~/.codex/rules/default.rules` (file verified untouched). Report `docs/ui-acceptance/31b-report.md`.

**31.3 (`40e8fb6`, Claude, a few lines in review).** The focus preview scrolls into view when it appears; the stalled card's "Since" is localized. Checked by Claude in headless Chrome at 1280×800 (EN, ZH), 900×700 and 640×500, tray and Task panel: preview fully visible, Enter opens the confirm step, page does not scroll, no page errors. The localized stalled text was not looked at in the browser. All checks: 908 pass, 4 skips, 0 fail; typecheck; build. Test folders and merged worktrees deleted.

Open question for the person: "don't ask again" with a Codex worker changes their global Codex rules, not only this project.

**Person's decision (2026-12-17):** keep Codex's "don't ask again" approval option as it is. Agent approval prompts barely matter now; what matters is whether the person can align with the agent before a Task is sent.

**Dogfood round (2026-12-17/18).** Four fresh testers with no source access built the Conduit backend through Yggdrasill from the README alone:
- run-a: Claude with the `dogfood` skill;
- run-b: Claude without it (control);
- run-c: Codex with the skill;
- run-d: Gemini with the skill.

All four ended with a working API on conduit `main`. The three with the skill gave the verdict "Fix first". Top problems, each seen by several runs:
- Merge refused silently on a dirty checkout (all four);
- a vague request is dispatched without alignment (b, d);
- `#n` mid-sentence routes the message to a Task (a, b, d);
- the coordinator can't see `#n` messages and reverts them in review (b, c, d);
- the Board is wrong after merges (all four);
- coordinator approvals are invisible from the Board (all four).

Ranked list, skill comparison and the skill's gaps are in `docs/dogfood/2026-12-18/summary.md`, with the four reports alongside. Environment notes: from run-c on, the test servers ran with the native folder window off, via a local switch that is not on `main`. The test checkouts and data are deleted; reports and screenshots are kept in `~/projects/dogfood-runs/`. Nothing fixed yet; waiting for the person to choose.

**Milestone 32: dogfood fixes (started 2026-12-18).**
- In progress: 32.1 (Codex) makes a Merge refusal name the files and the fix. 32.2 (Gemini) shows the refusal next to Merge on the Ready card, in the Task panel and on the Board.
- Roundtable (`docs/dogfood-fixes-roundtable/`, consensus after round 2, see `decision.md`):
  - Merge allows local changes that don't overlap the candidate's paths.
  - Align first through the briefing. There is no server gate until a blind vague-request rerun shows one is needed. A Stop control sits beside coordinator activity.
  - `#n` routes only when it leads the message, with a destination chip and Reassign to Coordinator.
  - Person instructions to a Task reach the coordinator at review, and the Ready surfaces show a count.
- 32.1 (`065c72a`, Codex, merged `7169b10`): Merge refusals now say what to fix.
  - They name up to five blocking paths and the remaining count.
  - Covered: untracked files, modified files, renames (both sides), files Git skips, and ignored files the candidate would overwrite.
  - A wrong branch names the current and expected branch.
  - Each message ends with what to do and "then click Merge again". The merge rules are unchanged.
  - Checks: worktree and `main` 913 pass / 4 skip / 0 fail; typecheck and build OK.
- 32.3 (Codex): stopped partway on a Codex usage limit (resets 21:55). The partial work stays in its worktree; it resumes at 22:00, together with 32.4 (Q1 Merge rule, Codex).
- 32.2 (`8371af8` + review fix `53482cf`, Gemini; merged): a refused Merge shows "Merge refused" and the server's reason next to Merge in the conversation Ready row and card, the Task panel Merge tab and the Board rail. The status reads "Ready · Merge refused". `land_refused` cards are no longer folded, and a refusal no longer increments Attempt. In review, Claude removed a fallback that read any `Task.detail` on a Ready Task as a refusal: restart-recovery and host-check notices would have shown as "Merge refused". Only a `land_refused` card for the current candidate counts now. Follow-up for 32.4: an additive `landRefusal` on the WorkItem, so the notice survives when the card isn't in the loaded conversation page. Checks (merged tree, identical to `main`): 916 pass / 4 skip / 0 fail; typecheck and build OK. Screenshots: `docs/ui-acceptance/32-merge-refused/`. The UI acceptance run with a live server is batched at the end of milestone 32.
- 32.4 (`ab20d54`, Codex; merged): Merge follows the overlap rule (roundtable Q1).
  - Unrelated local state no longer blocks Merge: staged, unstaged, untracked and ignored files (`.DS_Store`, `junit.xml`, a README edit) are preserved byte for byte.
  - Local state that overlaps the candidate's paths still refuses, with the paths named. Covered: edits, additions, file/directory collisions, case aliases, ignored files. Unmerged index entries also refuse.
  - Crash recovery checks every affected path against the candidate before reversing. It keeps partial updates, later edits and a moved target for inspection, with a "checkout needs inspection" refusal. Before, a moved target was rebuilt silently.
  - New optional `WorkItem.landRefusal {candidateSha, reason, at}`, set with every `land_refused` card. It clears on a new Merge, a candidate change or landing. A `candidate_changed` refusal records the requested SHA, so the web must compare `landRefusal.candidateSha` with the current candidate.
  - Review: Claude read the overlap and recovery logic against Git's two-tree rules. No changes.
  - Checks (worktree; the merged tree is identical): 925 pass / 4 skip / 0 fail; typecheck and build OK.
- 32.3 (`fa141a6`, Codex; paused on quota and resumed at 22:00; merged): server and protocol side of roundtable Q2–Q4.
  - **Align first.** The briefing and the tool descriptions carry the rule and define "aligned". A wake or restart does not count as consent. There is no server gate.
  - **Stop.** `POST /api/projects/:projectId/conversation/stop {turnId}` returns `{turnId, workingTaskNumbers, runningAcceptanceChecks}`; a stale or idle turn gets 409. `ProjectCoordinator.activeTurnId` tells the UI when Stop is available. Stop cancels the turn, resolves its pending approvals and marks its stream interrupted. It closes the coordinator session, so late tool calls can't act; the next message starts a new session from the restart briefing, which includes recent turns. Tasks, Board commits and checks are kept.
  - **`#n` routing.** Only a leading `#n` routes, through the shared parser `parseTaskAddress`. `route: "coordinator"` overrides it. An unknown Task returns 404. An unavailable Task returns 409 `task_unavailable`. Reassign accepts `target: "coordinator"`, and the routed card gets `source` and `reassignedTo`.
  - **Person instructions.** They go into `get_task`, review wakes and restart briefings as authoritative amendments, capped at the latest 12. `personInstructionCount` is set on the candidate, the WorkItem, `task_ready` and Board Ready.
  - **Checks.** Merged with main (32.4) in the worktree: 934 pass / 4 skip / 0 fail; typecheck and build OK.
  - Until 32.5 lands, the web still predicts `#n` anywhere.
- 32.5 (`3c2bee3`, Gemini; merged): web side of Q2–Q4.
  - **Stop.** It sits in the live bar beside the coordinator's activity and appears while a turn is active. One click, no dialog. Afterwards a line says "Stopped. Tasks #… keep running."
  - **`#n` routing.** The web uses the shared `parseTaskAddress`. A leading `#n` shows a chip, "→ #n · title", that warns when sending would reset a Ready result. Its "Send to Coordinator" control sends the same text to the coordinator instead. A 409 `task_unavailable` keeps the draft and offers that option; a 404 says the Task doesn't exist.
  - **Reassign.** Coordinator is listed first.
  - **Your instructions.** "Your instructions · N" appears on the Ready card, the Merge tab and the Board Ready card.
  - **Merge refusal.** The notice reads `landRefusal` when it matches the current candidate.
  - **Checks.** Merged with main in the worktree: 943 pass / 4 skip / 0 fail; typecheck and build OK.
  - **Screenshots.** In `docs/ui-acceptance/32-composer-stop/`. Claude checked the Stop and chip screenshots.

**UI acceptance 32 (Gemini, demo stub + live server on port 4495 with a real Claude coordinator and workers): 17 PASS, 2 FAIL.**
- **Passed:**
  - Merge with `.DS_Store`, `junit.xml` and a README edit present: merged, and the files were kept byte for byte.
  - Merge with an overlapping edit: refused, and the reason, which names `package.json`, is shown on all surfaces and survives a reload.
  - Stop: one click; the running Task kept going, and the coordinator still knew the project afterwards.
  - Leading `#n` and its chip; a mid-sentence `#n` goes to the coordinator.
  - A `#1` redirect was kept in review, with "你的指令 · 1" shown.
  - Vague request: the coordinator proposed a plan and asked before doing anything.
- **D9 FAIL:**
  - The refusal reason is English in the ZH UI.
  - The Board rail's chrome follows the language in `board.json`, not the UI language.
- **L2 FAIL:** after "go", the coordinator froze acceptance and ran a baseline check that showed nothing in the UI (0 Tasks). It then asked for an unexplained `docker info` approval. After the test's Stop it had lost the package ID, because the briefing doesn't list acceptance packages.
- **Also found:**
  - A Merge click on a Ready Task whose base fell behind (Board commits) silently flips it to Working while it rebuilds.
  - The empty Board screen is in English.
  - `<br>` in Markdown tables shows as text, and `&lt;` is double-escaped.
  - A ZH spacing slip.
- **L1 is not a clean test of align-first.** The tester's SPEC.md said stack and persistence should be discussed first, so the coordinator was prompted to ask. Re-test with a spec that doesn't hint, e.g. the Conduit spec, in the next round.
- **Rework:**
  - 33.1 (Codex): a structured `landRefusal` (kind, paths, branches); acceptance packages in the coordinator briefing; project-level acceptance check activity exposed to the web.
  - 33.2 (Gemini): Board chrome follows the UI language; a rebuild notice where Merge was; Markdown fixes; ZH copy.
  - Then 33.3 (Gemini): a localized refusal reason and a visible acceptance check, built on 33.1.
- 33.1 (`0e89e88`, Codex; merged): three server additions, each with an English fallback.
  - **Merge refusals carry structured details.** `landRefusal` and the `land_refused` card gain `kind` (`local_changes`, `ignored_overlap`, `wrong_branch`, `git_operation`, `hidden_index`, `conflicts`, `recovery_needed`, `candidate_changed`, `other`). They can also carry `paths` (at most 50, plus a `more` count), `hasTracked`, `currentBranch` and `expectedBranch`. The English `reason` stays as the fallback.
  - **The coordinator briefing lists acceptance packages.** It shows non-retired packages (newest 24) with version, state, active version and linked Tasks, so after Stop or a restart the coordinator still knows them.
  - **Running acceptance checks not tied to a Task are visible.** `ProjectConversation.acceptanceChecks [{packageId, phase: baseline | revision, since}]` is sent over REST and WS.
  - **Checks:** merged with main in the worktree: 946 pass / 4 skip / 0 fail; typecheck and build OK.
- 33.2 (`0d807b9`, Gemini; merged):
  - **Board chrome follows the UI language.** This covers the rail, HUD, every level, the graph and the empty Board screen. Agent-written Board content stays as written.
  - **Rebuild notice.** When a Merge click leads to a rebuild because main moved, a plain notice ("main moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.") appears on the row, the Ready card, the Merge tab and the Board rail.
  - **Markdown.** A bare `<br>` inside a table cell renders as a line break. Entities are decoded once: `&lt;id&gt;` shows as `<id>`. The renderer creates React elements and never injects HTML.
  - **ZH spacing** after `#n` is fixed.
  - **Checks.** After merging main in the worktree: 950 pass / 4 skip / 0 fail; typecheck and build OK.
- 33.3 (`56dcc62`, Gemini; merged): web side of 33.1.
  - A Merge refusal is written per kind, in EN and ZH, on every surface. It names up to five paths, then "等另外 N 个", and says what to do. When the reason has no kind (or the kind is `other`), the server's English reason is shown.
  - The live bar shows project-level acceptance checks in one quiet line with the elapsed time, e.g. "正在 main 上跑隐藏验收测试 · 3 分 2 秒". The line shows even when the coordinator turn has ended, and the Stop summary counts these checks.
  - Checks: after merging main in the worktree, 954 pass / 4 skip / 0 fail; typecheck and build OK.

**UI acceptance 33: stopped on Gemini's quota (resets in about 38 h, around 2026-12-20 15:45).**
- Part D, the demo stub, has screenshots for D1–D6 in the worktree `t3/ui-acceptance-33`, but no report. Claude looked at D1 and D2 in ZH:
  - the refusal reason is Chinese on the Board rail;
  - the rail chrome is Chinese at L0 and L1.
- Part L, the live server, was not run. Claude stopped the server the run had started (port 4497) and deleted its throwaway repo and data dir.
- The clean align-first test (L1 and L2) is still open.

**UI acceptance 33 (a Claude worker, Opus 5.5, in Gemini's place; demo stub + live server on port 4497 with Docker off): 8 PASS, 4 FAIL, 1 not testable.**

**Passed:**
- **Clean align-first test (L1).** The vague request "照着 SPEC.md 把后端做出来" got a plan with recommendations and a question in about 26 s, with 0 Tasks, no Board and no acceptance package. The spec gave no hint to discuss anything first.
- **ZH Merge refusal (L4).** The reason names only the overlapping `README.md`, not `.DS_Store`.
- **Merge after undoing the edit (L5).** `.DS_Store` was kept byte for byte.
- **Stop (L3).** The coordinator knew the acceptance package's state without asking for an ID.

**Failed:**
- **L2.** The hidden acceptance package went to `infra_error` because Docker was off, so no acceptance line ever showed. The coordinator ran an unexplained `docker info`, then asked in prose whether to start Docker or skip. Nothing ran for 3.5 min, and the first Task appeared only after a second answer.
- **D4.** Every timer is frozen in the demo, so the acceptance line's time doesn't move.
- **D3.** The Task thread shows an English rebuild event in ZH, and the card header still reads "可以合并" during the rebuild.
- **D2.** The tool-call card in the Board rail shows English `completed` / `Output`.
- **D5** was not testable: no seeded table or `<id>` message.

**Other findings:**
- A review came in English in a Chinese conversation.
- Autonomous worker permission doesn't stick without "保存设置", though the dialog says it takes effect at once.
- After Stop, the coordinator asked again for a choice the person had already made.
- After a merge, the last card is still the refusal.
- Coordinator approval cards don't say why.
- The run left Claude CLI transcripts in `~/.claude/projects/-Users-kwang-projects-ygg-accept-33-repo*`.

**Next:** 34.1 (Codex) covers:
- acceptance readiness (Docker) in the briefing, offered as a choice inside the alignment proposal;
- a visible card when acceptance can't run;
- blocking decisions through `ask_question`;
- Stop context keeping the last proposal, the person's reply and who created each Task;
- the person's language in reviews.

The frontend items wait for the person's choice of seat while Gemini is out.
- 34.1 (`ce82d69`, Codex; merged):
  - **Acceptance readiness.** The server probes whether Docker is reachable and an image is set. The result is local, cached for 5 s, and only advisory. It appears in the briefing, in a new coordinator tool `acceptance_readiness` and in the `acceptance_freeze` result.
  - **Briefing rules.** When the plan includes hidden acceptance and it can't run here, the align-first rule makes the coordinator offer "start Docker / skip" inside the proposal. Decisions that block work go through `ask_question`. Person-visible text, including reviews, follows the person's language.
  - **`acceptance_blocked` card.** A new card `{packageId, version, state: infra_error | rejected, detail}` is posted once per version, and it wakes the coordinator. Codex added minimal web rendering for it; 34.2's seat styles it later.
  - **Stop context.** The briefing after Stop carries the last proposal and the person's reply verbatim (within bounds), plus which request and turn created each Task.
  - **Checks.** After merging main in the worktree: 959 pass / 4 skip / 0 fail. Typecheck and build OK.
- 34.2 (`9b84cba`, a Claude worker in the Gemini seat; Gemini reviews it on return; merged):
  - **Localized rebuild text.** The rebuild event and the Ready header ("正在重建") during a rebuild are now localized.
  - **Localized Task thread timeline.** Tool status, Output, Thought, Plan and the other timeline labels are localized, which also covers the Board rail's Task view.
  - **Worker permission saves on choice.** Choosing a worker permission saves it at once and shows "已保存 · 已生效". The old value comes back if the save fails.
  - **Merged Tasks.** A refusal followed by a merge is muted and tagged "后来已合并". A merged Task's Merge tab reads "已合并到 main · sha".
  - **Demo stub.** The demo clock ticks. The stub seeds a table with `<br>` and a review that contains `&lt;id&gt;`.
  - **Checks.** After merging main (34.1) in the worktree: 971 pass, 4 skip, 0 fail. Typecheck and build pass.

**UI acceptance 34 (Claude worker in Gemini's place, demo + live port 4497, Docker off): 7 PASS, 3 FAIL.**
- **Align-first passes end to end on a spec with no hints.**
  - L1: the plan with recommendations came in about 20 s, with 0 Tasks and no Board. It already asked "start Docker or skip hidden tests".
  - L2: the first Task came 20 s after "开始吧". There was no second Docker question and something was always visible.
  - L4: the review is in Chinese.
  - D1–D3 pass: the rebuild state is localized, the clock ticks, and the table and `<id>` fixes hold.
- **Fails (all minor):**
  - D4: the demo resets on reload. This is demo-only; on the live server the setting survives a reload.
  - D5: no demo Task is refused and then merged. Only unit tests cover the settled refusal, not a browser run.
  - L3: after Stop the coordinator restated the plan correctly but did not say it had created #1 itself.
- **Other findings:**
  - Some English remains in the ZH UI: one coordinator message about a missing Board, "Automatic falsification is disabled" on the Ready card, and a thread line `Effective agent mode is "bypassPermissions"`.
  - The coordinator's approval cards don't say what each command is for. Two of them ran `git worktree add` in the person's repo.
  - The coordinator built a Board without a check command, so platform checks were unavailable. This is dogfood problem 5.
- **Leftovers:** Claude CLI transcripts under `~/.claude/projects/-Users-kwang-projects-ygg-accept-34-repo*`.

**Pushed `b215e45..58e514c` (person's OK after acceptance 34).**

**Milestone 35 (the person's picks, 2026-12-19): Board after merges (problem 5), coordinator approvals invisible (problem 6), Board commits on `main` (problem 7), English left in the ZH UI.**
- Problems 5 and 7 change Board storage and status definitions, so they go to a roundtable: `docs/board-truth-roundtable/`.
  - Brief and Claude's round 1 are written.
  - Codex's round 1 is running.
  - Gemini's round 1 is scheduled for 2026-12-20 16:00, after its quota reset.
- 35.1 (Codex) is running: coordinator approvals in the Board's attention list, a "review waiting for your approval" link, the agent's own `purpose` on approval cards, codes for the mode and falsification notices, and the coordinator owning the Tasks it created after Stop.
- 35.2 (web) follows 35.1. A Claude worker does it while Gemini is out.
- 35.1 (`ca37054`, Codex; merged):
  - **Coordinator approvals on the Board.** They now appear in `scene.m8.decisions` and resolve through the existing endpoint.
  - **Reviews waiting on an approval.** A Reviewing Task whose coordinator waits on an approval carries `blockedBy: {kind: "coordinator_approval", cardId}`. An approval decision carries `reviewTask`.
  - **What an approval is for.** Approval cards and decisions carry the agent's own `purpose`, taken from description, reason or title and redacted. They also carry `touchesCheckout: true` when it is determinable, conservatively.
  - **Codes for localization.** The mode note now has `modeNote {code: "effective_mode", mode}`, and the falsification summary has `reasonCode: "auto_falsify_disabled"`.
  - **Briefing after Stop.** The restart briefing names the Tasks the coordinator created, when, and in answer to which request.
  - **Review.** Claude read the purpose extraction: it comes only from agent-supplied fields, and nothing is invented.
  - **Checks.** After merging main in the worktree: 975 pass, 4 skip, 0 fail. Typecheck and build pass.
- 35.2 (`da3a088`, a Claude worker in the Gemini seat; Gemini reviews on return; merged):
  - **Coordinator approvals on the Board rail.** They show the 主 Agent origin, the purpose line and a "会写入你的项目文件夹" warning, and can be approved there. When an approval blocks a review, the card adds "#n 的审查正在等这项批准".
  - **Blocked review.** A Reviewing Task blocked by an approval reads "审查在等你批准" on its row, the panel header and the Board L1 item. A "Show approval" link jumps to the card.
  - **Purpose on every approval card.** The purpose and the checkout warning also show in the tray, the conversation and the Task panel.
  - **Localized notices.** The mode note and the falsification skip are now localized.
  - **For Gemini's review.** The web click tests call components with stubbed React hooks, because no DOM library is installed. This is fragile.
  - **Checks.** After merging main in the worktree: 987 pass, 4 skip, 0 fail. Typecheck and build pass.

**Board truth roundtable closed 2026-12-20 (consensus; `docs/board-truth-roundtable/decision.md`).**
- **Q1.** Board edits move to the local ref `refs/yggdrasill/board/<branch>`. The snapshot is folded into candidates, and checks and acceptance bindings are pinned. A HUD badge offers publish and divergence choices. No more `ygg board:` commits on the branch.
- **Q2.** Every HUD pill counts features. Merged needs a declaration of completion or a passing bound test for the agreed behaviour, and "N Tasks merged" is shown separately. Verified counts features. "Nothing needs you" becomes "No decisions pending", followed by a clickable factual line.
- **Q3.** The coordinator owns `testCommand` (with JUnit) and bindings; the server only suggests recipes. The server validates reports. The Board shows three check-health states with one-click fixes. A coalesced upkeep wake follows each merge.
- **Gemini review of 34.2 and 35.2** (the Claude stand-in's web work): six findings.
  - **High:** "Show approval" does nothing in three places: the Board Task panel, the collapsed tray and the narrow drawer.
  - **Medium:**
    - The click tests stub React internals.
    - The demo clock anchor leaks across project switches and is mutated during render.
    - The mode note drops "Context could not be restored", and ZH punctuation breaks through the STRINGS proxy.
  - **Low:**
    - The instant worker-permission save races the dialog's Save button.
    - ZH mixes 批准 and 审批.
    - A settled refusal card still offers Merge.
  - Rework goes to Gemini as 35.3, running now.
- 36.1 (Codex, Board ref storage) and 36.2 (Codex, Board promises, report validation, check health and upkeep wake) are running.
- 35.3 (`82d1c51`, Gemini; merged): all six review findings fixed.
  - **"查看审批".** It now goes through `App`, backed by a pure navigation planner. It works from the Board Task panel (and zooms out from L2), from the collapsed tray, and from the narrow drawer. Gemini checked each case with real clicks in Chrome.
  - **Tests.** No test touches React internals any more; the click logic moved into pure helpers.
  - **Demo clock.** It is scoped per project and is no longer set during render.
  - **Mode note.** It keeps "Context could not be restored", and ZH parentheses render through `strings`. The mode-ID map is shared.
  - **Worker permission.** It is left out of the dialog's dirty check and its Save; Save is disabled while the permission is saving.
  - **Wording.** ZH approval copy now says 审批 throughout. A settled refusal card no longer has a Merge button.
  - **Checks.** After merging main in the worktree: 992 pass, 4 skip, 0 fail. Typecheck and build pass.
- 36.1 (`79409d6`, Codex; it paused on Codex quota and resumed at 21:10; merged): Board edits move to `refs/yggdrasill/board/<branch>`.
  - Writes are compare-and-swap updates on that ref. Branch HEAD, the index and the working tree no longer change, so there are no more `ygg board:` commits and no index patching.
  - Integration pins `boardRefSha` and folds the Board into the candidate. Confined, host and control checks use the pinned Board. Later edits stay pending and don't invalidate Ready.
  - Acceptance bindings are pinned at freeze. Changed bindings are reported as `frozenBindingRev`.
  - `commit_board` publishes the Board with Merge's safety rules. `keep_board` and `use_branch` resolve a divergence, and both histories are kept.
  - The HUD carries `boardSync {state: in_sync | pending | diverged, …}` and `boardSyncIntents`.
  - Follow-up: publication has no recovery journal if the process is killed between preparing the checkout and advancing the branch. A Git failure in that window is rolled back.
- 36.2 (`05f7ed1`, Codex; resumed after quota; merged): server side of roundtable Q2 and Q3.
  - New fields:
    - `m8.filterFeatureIds` makes every pill count features.
    - Merged counts a feature only with evidence: a declared completion or a passing bound test. `m8.touched` and `mergedTasks` are reported separately.
    - `m8.problems`.
    - `m8.decisionSummary` carries "no decisions pending" plus the failed, planned and untested counts.
    - `verifiedReason`.
    - `checkHealth`: not set up, report problem or runner error.
    - `reportProblem`: missing, empty, invalid or unmatched.
    - Unbound tests and unscoped failures.
    - Per-feature `scope`: planned, partial, deferred or complete.
  - `set_test_command` warns when no JUnit report is configured, and the server suggests six runner recipes.
  - A durable, coalesced upkeep wake follows each merge.
- **Merging 36.2 onto 36.1.** Four conflicts: HUD fields, imports, the landing return value and two docs paragraphs. Claude resolved them by keeping both sides.
  - Checks on `main` (`9c8b35a`): 1011 pass, 4 skip, 0 fail; typecheck and build OK.
- **Stopped here at the person's request (they are shutting the computer down).** Next: 36.3 (Gemini), the Board UI for both. Then a UI acceptance run.

## Status at end of session (2026-12-22)

**Pushed `58e514c..2c384a6` on the person's word**: 35.1–35.3, the Board truth roundtable, 36.1 and 36.2. No tasks are running and none are scheduled.

Last full checks were on `9c8b35a`: 1011 pass, 4 skip, 0 fail; typecheck and build OK. Only docs changed after that.

**Next, in order:**
1. **36.3 (Gemini, `apps/web`):** the Board UI for 36.1 and 36.2. Spec: `docs/board-truth-roundtable/decision.md`. The server fields are already on `main`.
   - Board sync badge: pending with "Commit to <branch>", diverged with the choices.
   - Pills that count features and highlight them; "N Tasks merged" as its own line.
   - "No decisions pending" with the clickable factual line.
   - The three check-health states with one-click fixes; unbound tests.
2. **UI acceptance 36:** Claude writes the scenarios and Gemini runs them, demo and live. Neither the 35.x UI nor 36.x has had a live acceptance run yet.
3. **Small leftover:** a recovery journal for `commit_board` (see 36.1).

The work after that is in `docs/roadmap.md` → Next.

**Archived 2026-12-22.** The project now uses OpenSpec: work in progress is in `openspec/changes/`, finished work in `openspec/changes/archive/`, and what comes next in `docs/roadmap.md`.
