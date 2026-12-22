# Roadmap — Yggdrasill MVP

Claude is architect and reviewer; Codex (via c2c contracts, isolated worktrees, evidence-gated merge) and Gemini (via Antigravity, in a worktree Claude creates; Claude re-runs the checks and merges) implement. Parallel tasks touch disjoint directories; shared files (`packages/protocol`, server route table, web `App`) are edited additively.

## M1 — One window, many agents, one real card (Complete — Real Test PASS 2026-11-22)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 1.1 Scaffold: workspaces, protocol types, server skeleton (auth, store, WS replay), web skeleton | Codex | — | everything (first) |
| 1.2 ACP adapter, agent registry + detection, profiles, SessionManager, fake ACP agent | Codex | 1.1 | `apps/server/src/{agents,profiles,sessions}`, protocol additions |
| 1.3 Web chat mode: grid, session pane, new-session dialog, approvals inbox | Gemini | 1.1 | `apps/web` |
| 1.4 Board backend: board.json, local state, JUnit ingestion, bodyHash, statuses, since-last-seen, REST; this repo's own board | Codex | 1.1 | `apps/server/src/board`, `.yggdrasill/` |
| 1.5 Web board mode: toggle, L0/L1/L2, mark as read | Gemini | 1.3, 1.4 | `apps/web` |
| 1.6 Integration + e2e through WS with the fake agent | Codex | 1.2–1.5 | tests, glue |

Parallel window: 1.2 ∥ 1.3 ∥ 1.4, then 1.5, then 1.6.

**Real Test M1**: start the server, open the printed URL; create a Claude session and a Codex session on this repo side by side, prompt both, see streaming and an approval, cancel one; reload the page and see the history replayed; toggle to Board, run tests, click card → sample → test detail.

## M2 — Orchestration presets (Complete — Real Test PASS 2026-11-22, after fix 2.5)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 2.1 Built-in MCP server + stdio bridge + injection; board write tools | Codex | M1 | `apps/server/src/mcp` |
| 2.2 Protocol + API stubs for presets, runs, worktrees | Codex | M1 | protocol, routes |
| 2.3 Orchestration engine: worktrees, lead–workers, roundtable | Codex | 2.1, 2.2 | `apps/server/src/orchestration` |
| 2.4 Web: profile editor, preset picker / run launcher, lead–workers view (merge/discard), roundtable view | Gemini | 2.2 | `apps/web` |

Parallel window: 2.1 ∥ 2.2, then 2.3 ∥ 2.4.

**Real Test M2**: roundtable with Claude + Codex on a design question (2 rounds + synthesis); lead–workers with Claude as lead delegating one small change to Codex in a worktree, then merge from the UI.

## M3 — Board fills itself (Complete — Real Test PASS 2026-11-22)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 3.1 Board bootstrap & upkeep: "draft board" session using MCP tools, confirm/reject API, slot assignment, active (construction) signal, unlinked list | Codex | M2 | `apps/server/src/board` |
| 3.2 Web: draft review / confirm, construction pulse, unlinked list, zoom transitions, anchored "ask agent" | Gemini | 3.1 API (stubbed first) | `apps/web` |
| 3.3 e2e, README, polish | Codex | 3.1, 3.2 | — |

**Real Test M3**: on this repo, "draft board" produces unconfirmed cards; confirm them; make a commit touching one feature; reopen → only that card is marked changed; mark as read clears it.

## M4 — Board format (BoardScene v1) (Complete — Real Test PASS 2026-11-26 after 6.5)

Decided 2026-11-26 after independent proposals from Codex and Gemini: one platform-neutral board format (`docs/board-format.md`) that every desktop renderer draws; fixed right rail; one map (other views are lenses); new `intent` layer.

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 6.1 Data for the format: `intent` layer + `proposed`, agent layer limits (no fact/verdict), stale/untested reasons, coverage gap, seen snapshot, confirm/reject intent endpoints, draft prompt | Codex | — | protocol `board.ts`, `apps/server/src/{board,mcp,http}` |
| 6.2 BoardScene schema + pure `compileBoardScene` + golden fixtures + scene / L2 endpoints | Codex | 6.1 | `packages/protocol/src/board-scene.ts`, fixtures, server routes |
| 6.3 Web board as a scene renderer: fixed map + rail, four-line cards, tokens, intents, conformance tests | Gemini | 6.2 | `apps/web` |
| 6.4 Redraft this repo's board with an agent; Real Test | Claude | 6.3 | `.yggdrasill/board.json` |
| 6.5 Renderer fixes from the Real Test (constant header, 2-line titles, first-paint width) | Gemini | 6.4 | `apps/web` |
| 6.6 Trust the agent: remove the approval layer (no proposed/draft/needs_decision, no confirm/reject); agents may remove non-fact items and features; coverage gap → HUD + get_board | Codex | 6.5 | docs, protocol scene, server, web |

**Real Test M4**: on this repo after a fresh draft: L0 cards each show four lines with a one-line purpose; opening L1 and L2 leaves every card rect unchanged; a stale sample names its reason; a proposed intent shows in the rail as a decision and confirming it clears it; L2 shows the test source and run history; the coverage gap count matches unmapped files.

## M5 — Tree map (Complete — Real Test PASS 2026-11-27)

The user, after 6.6: cards one by one give no sense of the whole; each must be read to know what it is about. Decision: layout "A" — a tree that grows to the right: trunk (one sentence), branches (short names), leaves (features with short names, status, one signal). Board content in the user's language. Spec: `docs/board-format.md` v2.

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 7.1 Tree data + scene: trunk/branches/shortName/place/language, MCP `set_board_meta`/`upsert_branch`/`remove_branch`, tree layout + branch rail, zh/en compiler text, legacy → Unsorted, goldens incl. `tree`; fixes: `coverageIgnore` via MCP, `test.each` binding, `remove_item` kind | Codex | 6.6 | protocol, server |
| 7.2 Web renderer for the tree: trunk line, branch nodes + connectors, two-line leaves, branch rail, move by branch/place, rect stability | Gemini | 7.1 | `apps/web` |
| 7.3 Redraw this repo's board in Chinese with an agent; Real Test | Claude | 7.2 | `.yggdrasill/board.json` |

**Real Test M5**: on this repo after the agent redraw: at 1280×800 the trunk and every branch are visible without scrolling; every leaf name is ≤ 6 CJK chars; leaf rects are identical across map / branch / L1 / L2; after an agent adds a feature it appears at the end of its branch and no other leaf moves; the branch view opens and lists its leaves.

## M6 — Real tree (Complete — Real Test PASS 2026-11-29)

The user (2026-11-29): M5 is a kanban, not a tree; "one map only" is dropped (vision principle 7). Build the real tree first; the relation Graph is a later milestone. Spec: `docs/board-format.md` v3 (roundtable; O1 = wrap at 48, O2 = centred, user 2026-11-29).

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 8.1 Sample `place`: schema, derivation on read, writers (done) | Codex | — | `packages/protocol`, `apps/server` |
| 8.2 Row spans, scene v3 compiler, goldens, server | Codex | 8.1 | protocol, server |
| 8.3 Web renderer for the real tree | Gemini | 8.2 | `apps/web` |
| 8.4 Real Test | Claude | 8.3 | — |

**Real Test M6**: this repo at 1280×800: all 5 branches, 12 features and every sample glyph drawn, no scrolling; with a failing test its dot is visible at L0 without hovering; adding a sample adds one dot and moves nothing else; adding a feature moves no feature in its branch or above; rects and scroll identical across lenses and L0 / branch / L1 / L2; statuses distinguishable in grayscale; every sample reachable by keyboard.

## M7 — Relation Graph (Complete — Real Test PASS 2026-11-30; the user looks last)

The second view. It answers "if this feature changes or fails, what else should I check, and why?" Spec: `docs/board-format.md` 6.10 and 11; roundtable and user decisions in `progress.md`. 

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 9.1 Relation data: schema, evidence check, MCP, BoardView (done) | Codex | — | `packages/protocol`, `apps/server` |
| 9.2 Graph positions and compiler, goldens, endpoint (done) | Codex | 9.1 | protocol, server |
| 9.3 Web renders the Graph (done) | Codex (Gemini out of quota; Gemini polishes later) | 9.2 | `apps/web` |
| 9.4 Agent writes this repo's relations; Real Test (done) | Claude | 9.3 | `.yggdrasill/board.json` |

**Real Test M7**: this repo with agent-written relations at 1280×800: all features in the Graph without scrolling, at most as many overview edges as features (24 at most), no edge through a node and no two edges on top of each other; node rects and routes identical across map / branch / L1 / L2 and lenses; switching Tree ⇄ Graph keeps level, selection, lens and rail; selecting a feature shows all its relations with the sentences in the rail; breaking a quote in a clone makes that edge dashed and moves nothing; a failing feature marks exactly the features that rely on it under Attention and changes no other status; adding a relation or feature moves no node; Re-arrange asks first and is the only thing that moves nodes; every node reachable by keyboard; verified, unverified and all statuses distinguishable in grayscale. The user looks last.

## M8 — App shell, one conversation per project (Real Test PASS 2026-12-02; follow-ups, worker autonomy and review fixes done 2026-12-03; project paused by the user)

Roundtable 2026-12-03 (`progress.md`, `docs/m8-roundtable/`), contract in `architecture.md` → "Project conversation and Tasks (M8)".

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 11.1 Protocol: project conversation, coordinator, `WorkItem`, cards, API and WS shapes | Codex | — | `packages/protocol` |
| 11.2 Server: conversation + coordinator, Task engine (durable, wakes, watchdog, restart), confinement, Board commits | Codex | 11.1 | `apps/server` |
| 11.3 Server: integration worktree, checks, Land | Codex | 11.2 | `apps/server` |
| 11.4 Web: shell (sidebar, conversation ⇄ Board, right panel, cards, Task panel, Land) | Gemini | 11.1 (API stubbed until 11.2/11.3) | `apps/web` |
| 11.5 Real Test | Claude | 11.2–11.4 | — |

**Real Test M8**: on a clone of this repo, opening the project asks for a coordinator; one message with two unrelated changes starts two Tasks in two worktrees; their cards show routing, diff and checks without the coordinator relaying them; an approval answered in the conversation resolves the worker's request; a stalled worker is flagged; a follow-up `#n` reaches that Task; Land fast-forwards only after checks pass on the combined candidate, and a second ready Task then shows "base behind"; a Board change by the coordinator becomes one `ygg board:` commit; the coordinator cannot change a file in the checkout; restarting the server loses no Task; at 1280×800 the sidebar, the conversation or Board and the right panel fit, and Board rects stay identical with the panel open.

## Follow-ups after the Real Tests (Complete)

| Batch | Who | Scope |
|---|---|---|
| 4.1–4.5 (2026-11-22) | Gemini | batch board writes, real failure reasons + quota detail, `testCwd` + JUnit path resolution, async test runs, per-feature dirty staleness |
| 5.1–5.5 (2026-11-23) | Codex | auto-resume on prompt, ACP permission modes + profile default, subagent grouping + background phase + `no_output` hint, `bind_sample` verification, MCP `get_board` |

All verified live (see `progress.md`). Approval flow now live-tested on Claude and Codex.

## M9 — Take over c2c's automated testing (roundtable 2026-12-03; M9.1 and M9.2 done, M9.3 open)

The person (2026-12-03): Yggdrasill replaces c2c for every agent; c2c stays a separate lab. Queue, stall detection and safety already exist in M8; M9 brings solid green (falsification) and the c2c test gates. Brief and positions: `docs/m9-roundtable/`; decision in `architecture.md` → "Solid green and test gates (M9)".

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 15.1 Protocol for M9.1: JUnit failure kind, existing-tests-modified flag, conflict-marker failure, dependency blocker, outcome log API | Codex | — | `packages/protocol` |
| 15.2 Server M9.1: per-case results in SQLite, flags, conflict-marker check, outcome log, immediate dependency-blocker wake | Codex | 15.1 | `apps/server` |
| 15.3 Web M9.1: test-flag split, conflict-marker card, blocker cause, assertion vs error in L2 | Gemini | 15.1 | `apps/web` |
| 15.4 Protocol + server M9.2: automatic revert run, Land promotion, `passed_verified`, decay, Verify | Codex | 15.2, 15.3 | `packages/protocol`, `apps/server` |
| 15.5 Web M9.2: solid glyph, L2 provenance, Verify, Falsification block, `autoFalsify` toggle | Gemini | 15.4 | `apps/web` |
| 15.6 Board view: bounded, memoized git reads (Real Test run 1) | Codex | 15.4 | `apps/server` |
| 15.7 Server: Land proof for samples bound after Land, per-case control verdicts on nonzero exit, summary keeps falsified cases, MCP counts (Real Test run 2) | Codex | 15.6 | `apps/server` |
| 15.8 Server: merge-conflict repair names the target and how to resolve without `git merge`; late ready wake after Land (Real Test run 2) | Codex | 15.6 | `apps/server` |
| 15.9 Server: samples bound after Land also say why they are not proven | Codex | 15.7 | `apps/server` |
| M9.3 hidden-package pilot after an isolation probe | — | M9.2 | — |

**Real Test M9** (for M9.2): on a clone of this repo, a Task that adds a feature and its test lands; the bound sample turns solid green with "Revert-falsified @sha" in L2; a Task whose test passes without its production change stays dashed and says why; a later commit touching the feature paths turns it dashed after a re-run; Verify on a hand commit earns solid green; a test that only errors on the reverted tree earns nothing.

Run 2026-12-03 (`progress.md`): decay, Verify and error cases met; Task → Land → solid green not met (sample bound after Land, finding g). Re-run steps 1–2 after 15.7.

**M9.2 Real Test passed** 2026-12-03 after 15.7–15.9 (steps 1–2 re-run on a fresh clone). M9.3 waits for the person.

## M10 — Coordinator review, agents correct drift (roundtable 2026-12-04, consensus; Complete — Real Test PASS 2026-12-04)

Replaces M9.3 for now (hidden packages deferred). Design: `architecture.md` → "Coordinator review instead of hidden gates (M10)".

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 15.11 Web: Verify from BoardScene | Gemini | 15.10 | `apps/web` |
| 16.1 Coordinator sees the work: `get_task_diff`, quiet read-only coordinator commands | Codex | — | `packages/protocol`, `apps/server` |
| 16.2 Review before Ready: `reviewing`, `approve_candidate` / `request_rework`, progress watchdog (no fixed deadline or cap), Land during review, message preemption, revert run after approval | Codex | 16.1 | `packages/protocol`, `apps/server` |
| 16.3 Web: reviewing state, verdict line on the ready card, Land-unreviewed confirmation | Gemini | 16.2 | `apps/web` |
| 16.4 Small leftovers before dogfooding: failed-card check snapshot, host-check wording, worker probe independent of the model | Codex | 16.2 | `apps/server` |
| 16.5 Test flake in `get_task_diff … coordinator only` (redactor split) | Codex | 16.4 | `apps/server` |
| 16.6 Web: failed-card check snapshot, host-check detail | Gemini | 16.4 | `apps/web` |
| 16.7 Partial checks go through review; quiet reads parse shell words (Real Test run 1) | Codex | 16.2 | `apps/server` |
| 16.8 Quiet `sed -n` / `head` / `tail`; `task_rebuilding` card for a moved target at Land | Codex | 16.7 | `packages/protocol`, `apps/server` |
| 16.9 Web: Falsification block leads with the Task's own tests | Gemini | 16.8 | `apps/web` |
| 16.10 Server: falsification summary keeps the Task's own tests before the cap; candidate carries changed test files | Codex | 16.9 | `packages/protocol`, `apps/server` |

**Real Test M10:** on a clone of this repo with a fresh data dir: (A) a clean Task reaches Ready with a review verdict and lands with zero approval cards from the coordinator; (B) a Task whose brief has two requirements and whose worker omits one, with tests still passing, is sent back by the coordinator and lands corrected without the person; (C) a worker that keeps the defect is stopped by the coordinator's judgement or the no-progress rule and shows Ready with the concern, and Land still works; a coordinator that goes away mid-review leaves the Task Ready with "Not reviewed". Record turns, suite runs and latency.

**Real Test M10 passed** 2026-12-04 (A run 1; B and C run 2; details in `progress.md`). Same-provider review (Codex reviewing Codex) because the Claude account was out of credits. Open design question: a Task that adds a new module cannot earn solid green by revert (finding (i)).

## M11 — Solid green from hidden acceptance packages (roundtable 2026-12-04, consensus + person; Complete — Real Test PASS 2026-12-05; exam run 2026-12-06)

The person corrected what falsification means (c2c 0.5.0): solid green comes from the coordinator's hidden acceptance package, not from the implementer's tests on revert. Design: `architecture.md` → "Solid green from hidden acceptance packages (M11)". Status definitions: `board-format.md` §5.1.

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 17.1 Protocol (additive) for M11, `ContainerEngine` (Docker + fake), isolation probe and worker read-deny for the Docker socket and data dir | Codex | — | `packages/protocol`, `apps/server` |
| 17.2 Package store, inline freeze / status / revise / cancel MCP tools, 2× base check, watchdog, wake, leak guards | Codex | 17.1 | `apps/server` |
| 17.3 Lifecycle (acceptance before review, revision re-gate, Land confirmation and override, moved target), Board `source: "acceptance"`, mapping, forced-Land concern | Codex | 17.2 | `apps/server` |
| 17.4 Web: acceptance block on Ready and Task panel, Land confirmation, L2 provenance, amber feature marker and rail item, settings | Codex (covering; Gemini reviews later) | 17.1 | `apps/web` |
| 17.5 Real Test M11 (**passed 2026-12-05**), then revert becomes reference only (**done 2026-12-05**) | Claude | 17.3, 17.4 | — |

**Real Test M11** (clone of this repo, live Docker, no person):
1. The isolation probe passes.
2. A package whose `new` test passes on base is rejected; the coordinator re-freezes it by itself.
3. A clean packaged Task lands, and its sample turns solid green with `source: "acceptance"`, with no exposure.
4. A wrong package is revised and re-gates with zero worker turns.
5. A drifting worker is sent back by the coordinator and lands green.
6. A moved target reports `overlap`, and a later commit to the feature turns it dashed.
7. A forced Land gives no solid green; the amber marker and the rail item show, and Mark seen clears the emphasis only.

## M12 — Board mode: act on the Board, see what is coming (roundtable 2026-12-06, consensus; Complete — Real Test PASS 2026-12-06)

Design: `architecture.md` → "Board mode: act on the Board, see what is coming (M12)". Record: `docs/m12-roundtable/`.

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 18.1 Protocol: optional revisioned M8 section in `BoardScene` (decisions, Ready Tasks, upcoming, per-feature references, decision attention code, intent codes), compiler + goldens; `board-format.md` text | Codex | — | `packages/protocol`, `docs/board-format.md` |
| 18.2 Server: M8 worktrees count as `active`; durable Tasks and cards into the compiler; candidate-diff feature match; cheap Task-only refresh; `featureIds` validated and asked for; fake-ACP tests for stale / duplicate clicks and reconnect | Codex | 18.1 | `apps/server` |
| 18.3 Web: needs-you glyph and dashed upcoming marker in Tree and Graph; L0 groups (decisions, Ready to merge); L1 "Waiting for you" (approval, question, Merge + confirmations) and "Coming up"; EN + ZH; demo stub; rect-stability tests | Gemini | 18.1 (stub until 18.2) | `apps/web` |
| 18.4 Real Test | Claude | 18.2, 18.3 | — |

**Real Test M12** (clone of this repo, live coordinator and workers, manual worker mode, concurrency 1): (a) Task #1 on two features and Task #2 depending on #1: #2's feature shows the upcoming marker, not in the attention lens, in Tree and Graph; (b) a permission request or question from #1 shows the needs-you glyph on both features and one L0 item; answering it once from the Board rail resumes the worker and clears it in the conversation and Task panel; (c) Merge #1 from the L1 rail (with a confirmation if checks are partial); #2 leaves upcoming and turns `active` on its first edit; (d) an unscoped Task's question appears in L0 only; (e) all Tree leaf and Graph node rects are identical before, during and after; (f) a stale click (card already resolved elsewhere) is refused cleanly.

## Next

**Current (2026-12-22): Board truth** (from dogfooding; roundtable closed 2026-12-20, `docs/board-truth-roundtable/decision.md`). Server side done (36.1 Board edits on a local ref, 36.2 Board counts, report validation, check health, upkeep after Merge). Open: 36.3 the Board UI (Gemini), then UI acceptance 36. Details: end of `progress.md`. This comes before the list below.

Updated 2026-12-12. Since 2026-12-09: Add project opens the macOS folder window directly and fast, duplicate sidebar controls removed (tasks 22.1–22.5), found by the person while opening the app before the RealWorld warm-up. Since the 2026-12-07 night run: agent markdown, Board-language rail, coordinator "not running" state, Copy Markdown, CSP (tasks 20.1–21.2). Earlier (night run): Done since M12: worker temp cleanup (shared adapter install outside server data, orphan scratch sweep; this machine 2.2 GB → 20 MB), Task workers without the person's MCP servers / connectors / user settings (decision after looking at other agents), structured project-wide title / quota code / acceptance activity, coordinator `ask_question` (roundtable, live check PASS), M12 feature on this repo's Board (gap 0).

1. **Dogfood Board mode** on real work and decide, from use, whether pre-dispatch coordinator proposals are worth adding (deferred by the M12 roundtable), whether Gemini's M12 dissent ever matters, and whether moot coordinator questions need a Dismiss control.
2. **Small follow-ups:** none open. Done 2026-12-08: agent markdown rendering, Board-language rail and origin label, coordinator "not running" state after restart, Copy Markdown, Content-Security-Policy.
3. **Second project, in two steps** (person agreed 2026-12-08; c2c is not it, it stays a separate lab):
   - **3a. Warm-up: RealWorld "Conduit" from an empty repo (1–2 days).** Source: [realworld-apps/realworld](https://github.com/realworld-apps/realworld) (MIT). It ships `specs/api/openapi.yml`, a Hurl API suite (`specs/api/hurl/`, `HOST=http://localhost:3000/api ./run-api-tests-hurl.sh`; Bruno collection generated from it) and Playwright end-to-end specs for the frontend (`specs/e2e/*.spec.ts` with `SELECTORS.md`). Plan: new empty repo, the person picks the stack; the coordinator drafts the Board from the spec; Codex builds the backend and Gemini the frontend in parallel; the Hurl suite becomes the backend's hidden acceptance package and the e2e specs the frontend's. It exercises empty-repo start, parallel split, acceptance and Merge end to end. What to watch: how the Board grows from nothing, whether the Hurl / Playwright runners fit the acceptance container (Hurl binary, a browser image), cross-side dependencies (frontend waiting on API), and anything the coordinator gets wrong.
   - **3b. Long-term daily-use app**, chosen after the warm-up. Candidates from the 2026-12-08 research: a read-later app with highlights and full-text search (shape of linkding / wallabag, from awesome-selfhosted), an expense tracker with a dashboard (roadmap.sh brief), or an app-ideas advanced-tier app (e.g. podcast library). Spec and hidden tests written by the coordinator with the person. Other sources: [florinpop17/app-ideas](https://github.com/florinpop17/app-ideas) (likely the "GitHub that collected tasks" the person remembered), [bytedance/web-bench](https://github.com/bytedance/web-bench) (50 projects × 20 dependent tasks with tests, a stress test), [roadmap.sh projects](https://roadmap.sh/full-stack/projects), [awesome-selfhosted](https://github.com/awesome-selfhosted/awesome-selfhosted).
4. **Other agents live** (last, user 2026-11-29): after the user signs in to Qwen / Kimi / MiniMax / OpenCode / MiMo and adds a DeepSeek key, live-prompt each through Yggdrasill. Gemini CLI is never live-tested on the personal account. Other adapters can be Task workers in "ask" mode; autonomous needs MCP isolation (Claude and Codex only today).
5. **Optional:** run acceptance Docker on the person's VPS over SSH if local disk gets tight (needs the address and SSH access).

**Step 1b** (runs outside this repo, nothing to do here): research in another project into which automated tests must always be added and which are left to the lead agent's judgement.

## Later

Falsification via c2c, pipeline and best-of-N presets, MCP App packaging, desktop shell, token/usage dashboard, maintenance-cost and Wizard-of-Oz experiments (`board-vision.md`).
