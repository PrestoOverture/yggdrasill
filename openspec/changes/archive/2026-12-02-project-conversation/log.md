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

