# Acceptance Round 1 — Frontend Report (2026-12-04)

- **Tester**: Gemini (frontend)
- **Tested commit**: `aadcc6e` (`t3/frontend-acceptance-round-1`)
- **Browser**: Real Chromium browser via T3 Code `preview_*` automation (`1280×800` desktop, `390×844` narrow)
- **Summary**: **8 PASS · 3 FAIL · 0 BLOCKED**

---

## Setup

- Cloned the repo without hardlinks into an isolated scratch directory outside the repo:
  ```bash
  git clone --no-hardlinks /Users/kwang/.t3/worktrees/yggdrasill/t3-61990bba-3791362536f78ddb "$SCRATCH/repo"
  cd "$SCRATCH/repo" && bun install && bun run build
  ```
  Build succeeded cleanly (`@ygg/protocol`, `@ygg/server`, `@ygg/web` built in `2.86 s`).
- Started the built product on free port `4417` with fresh `--data-dir "$SCRATCH/data"` (`~/.yggdrasill` untouched):
  ```bash
  bun run apps/server/src/index.ts --port 4417 --data-dir "$SCRATCH/data"
  ```
- Used **real `codex` (`Codex · default`, `codex-cli 0.173.0` via `@agentclientprotocol/codex-acp@2.13.0`)** for the primary end-to-end flow (F1–F7, F8 live updates & restart, F9, F10, F11 empty/server-down).
- Used the server's **fake ACP agent** (`apps/server/test/fixtures/fake-acp-agent.ts` on free port `4418`, fresh `--data-dir "$SCRATCH/data-fake"`, and a tiny scratch git repo `$SCRATCH/repo-fake`) for deterministic fast scenarios: Task panel reply/cancel/Land (F4), live failing Board feature at L0 (F5), live mid-Task server restart (F8), and live failed check / failed worker cards (F11).
- Used the built-in **`?demo=m8`** stub additionally to inspect `Concern` / `2 review rounds` / `Not reviewed` / `reviewing` Land confirmation (F3) and all 5 Board statuses simultaneously in grayscale (F9).
- Stopped every server, agent process, and browser tab before finishing (verified `lsof -i :4417 -i :4418` and `ps aux` clean).
- Scratch screenshots live in `$SCRATCH/screenshots/`; 5 key evidence screenshots are committed under `docs/acceptance/round-1-frontend/`.

---

## F1. First run — **PASS**

- **Agent**: Real `codex` (`Codex · default`).
- **Steps**:
  1. Opened `http://127.0.0.1:4417/?token=<token>` at `1280×800`.
  2. Clicked `+ Add project`, submitted invalid path `/nonexistent/ygg-bad-path`.
  3. Replaced input with absolute clone path `$SCRATCH/repo` and clicked `Add project`.
  4. In the coordinator picker (no default pre-selected), selected `Codex · default` and clicked `Start coordinator`.
- **What was seen**:
  - Initial page rendered cleanly (`Yggdrasill`, `Connected`, `No project selected`, `+ Add project`) with **0 console errors** and HTTP 200 for `/`, CSS/JS bundles, `/api/agents`, `/api/profiles`, `/api/presets`, `/api/runs`.
  - Invalid path returned HTTP 400 and showed readable alert `Path must be an absolute, existing Git repository root`.
  - Valid clone path returned HTTP 201 and loaded `Choose a coordinator for this project`.
  - Starting `Codex · default` returned `PUT /api/projects/.../conversation/coordinator` 200 in ~5s and entered `Conversation ready` with header badge `Coordinator: Codex · default`.
  - Scratch screenshots: `f1-initial.png`, `f1-bad-path.png`, `f1-coordinator-picker.png`, `f1-coordinator-ready.png`.

---

## F2. Conversation — **PASS**

- **Agent**: Real `codex` (`Codex · default`).
- **Steps**:
  1. Sent `"Start a Task to add a clamp(n, lo, hi) helper in packages/protocol/src/clamp.ts with unit tests in packages/protocol/src/clamp.test.ts. Keep your reply brief."` (and followed up instructing Codex to call `create_task` directly with `default:codex` after rejecting a shell command that attempted `ls -la ~/.yggdrasill`).
  2. Observed streaming reply and `TASK CREATED #1` card.
  3. Sent `#1 Include an edge case test where lo === hi.` in the main composer while Task `#1` was running.
- **What was seen**:
  - Coordinator reply streamed live with the `Streaming` caret (`f2-streaming.png`).
  - `TASK CREATED #1` (`Add a clamp helper and unit tests`) appeared with only the valid `Open Task` action (`f2-task-created.png`).
  - `#1 Include an edge case test where lo === hi.` routed directly to Task `#1`: `ROUTED MESSAGE #1` card appeared with `→ #1` chip and `Queued` badge, which updated live to `Delivered` once the worker picked it up (`f2-routed-message.png`).
  - *(Note: long Codex `allow_always` approval option labels overflow out of the approval card and off the viewport — tracked in Other Findings #1.)*

---

## F3. Ready card — **PASS**

- **Agent**: Real `codex` for Task `#1` end-to-end; `?demo=m8` additionally inspected for `Concern`, `2 review rounds`, `Not reviewed`, and `reviewing`-state unreviewed Land.
- **Steps**:
  1. Waited for real `codex` Task `#1` to complete integration checks (`bun test`), provisional falsification, and coordinator review.
  2. Inspected the `READY TO LAND #1` card (`f3-ready-card.png`).
  3. Clicked `Land` on the Ready card (which had partial checks: 104 skipped in sandbox).
  4. Confirmed `Confirm Land with partial checks` (`f3-partial-land-confirm.png`).
  5. Opened `?demo=m8` in a separate tab to inspect `Concern` + review rounds (`#26`), `Not reviewed` (`#27`), and clicking `Land` on `reviewing` Task `#24` vs `not_reviewed` Task `#27`.
- **What was seen**:
  - Real `codex` Ready card (`#1`) showed:
    - Candidate SHA `395585e`
    - Checks pill & counts: `Partial checks`, `418 passed · 0 failed · 104 skipped` (and `Checks` tab explained `"104 tests were skipped during integration checks. Review the omissions before landing."`)
    - Review verdict line: `Approved` + summary (`"The two-file patch implements inclusive clamping and covers all six requested cases..."`)
    - Diff flag chip: `Tests added`
    - Falsification block: `Falsification Completed`, `Provisional — becomes Board proof when landed`, leading with the Task's own 6 tests (`Your 6 tests: 6 missing on the control — their module does not exist without the change`, listing all 6 `clamp > ...` cases, followed by `412 other tests unaffected`)
    - Diff stat: `2 files changed, 35 insertions(+)` and working `Diff` button
  - Clicking `Land` on `#1` opened an inline plain-language confirmation box: `"Confirm Land with partial checks — 104 tests were skipped for candidate 395585e. Confirm landing with partial check coverage."`
  - Confirming landed `395585e` onto the clone's branch (`git log -2` confirmed `395585e ygg integration: task #1` and `packages/protocol/src/clamp.{ts,test.ts}` present), posted `LANDED #1`, settled the Ready card (`Land` disabled), and moved `#1` to `Done`.
  - In `?demo=m8`: `#26` showed `Concern`, summary, and `2 review rounds`; `#27` showed `Not reviewed` + summary; `#24` (`reviewing`) asked in plain words before landing (`"Not reviewed yet — Land anyway? Coordinator review is still in progress for candidate 2424242. Confirm landing without waiting for a review verdict."`).
  - *(Caveat: in `?demo=m8`, `#27` (`state: "ready"`, `reviewVerdict.status: "not_reviewed"`) landed directly without asking — only `state === "reviewing"` triggers unreviewed confirmation in `apps/web/src/state/m8-checks.ts:339-346` and `apps/server/src/m8/tasks.ts:820`. Noted in Other Findings #3.)*

---

## F4. Task panel — **PASS**

- **Agent**: Real `codex` (open from card & sidebar, Thread/Diff/Checks/Land, close); `fake-acp-agent.ts` on port `4418` (reply, cancel, Land from panel).
- **Steps**:
  1. On real `codex` Task `#1`, opened panel from card (`Open Task` and `Diff` buttons), inspected `Thread`, `Diff`, `Checks`, `Land` tabs, closed via `×`, and reopened from the sidebar (`#1 Add a clamp helper and uni...`).
  2. On `fake-acp-agent.ts` (`repo-fake`), opened Ready Task `#1` (`Write alpha`), sent `"Direct reply from Task panel"` in `.m8-right-panel textarea`, waited for worker reply (`Worker received Direct reply from Task panel`) and rebuilt candidate `1d5a6fd`, then switched to `Land` tab and clicked `Land`.
  3. On `fake-acp-agent.ts`, created holding Task `#4` (`brief: "hold"`), opened its Task panel while `Working`, and clicked `Cancel`.
- **What was seen**:
  - Opens cleanly from both conversation cards (`Open Task`, `Diff`, `Checks`, `#n`) and sidebar Task rows.
  - `Thread` shows brief, user messages, Task lifecycle/approval cards, and worker tool calls/messages; `Diff` shows diffstat and colorized unified diff; `Checks` shows setup, command, counts, and falsification details; `Land` shows target branch, full SHA, checks summary, and Land controls.
  - Closing via `×` returned cleanly to Conversation mode with the right panel closed.
  - Direct reply from the Task panel delivered to the worker and rebuilt the candidate; `Land` from the Task panel landed `1d5a6fd` onto `main`; `Cancel` from the Task panel stopped `#4` (`Cancelled`, `Turn ended: cancelled`, `Discard` button shown).
  - *(Note: `TaskPanel.tsx` has tabs `Thread`, `Diff`, `Checks`, `Land` — there is no dedicated `History` tab inside the Task panel; Task event/card history appears inside `Thread`, while legacy/session history lives in `Settings → History`. Noted in Other Findings #2.)*

---

## F5. Board tree — **PASS**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`) for layout/zoom/stability; `fake-acp-agent.ts` (`$SCRATCH/repo-fake`) for live failing feature at L0.
- **Steps**:
  1. Switched `Conversation → Board → Conversation → Board` while real Task `#1` was active.
  2. Measured Board L0 container scroll dimensions at `1280×800` (`f5-board-l0.png`).
  3. Recorded sample/feature coordinates (`[558, 167]`), toggled `← Board inspector` vs Task panel, zoomed L0 → branch (`启动与配置`) → L1 (`本地安全`, `f5-board-l1.png`) → L2 (first sample, `f5-board-l2.png`), pressed `Escape` 3× back to L0, and re-measured coordinates.
  4. In `repo-fake`, committed a failing assertion in `existing.test.ts`, switched to Board, and clicked `Run tests` (`f5-board-failing-l0.png`).
- **What was seen**:
  - Mode switch `Conversation ⇄ Board` kept the active project and Tasks (icon rail showed `P 1`, `⚡ 1`, and later `✓ 1`).
  - At `1280×800`, all 5 branches and all 13 features fit in L0 with **zero scroll** (`scrollWidth === clientWidth === 877`, `scrollHeight === clientHeight === 632`).
  - Zoom path `Board` → `Board › 启动与配置` → `Board › 启动与配置 › 本地启动，只有我的浏览器能驱动智能体` → `Board › ... › 不带令牌或来自其他站点 Origin 的请求得到 401/403。` and back via `Escape` worked smoothly; node coordinates stayed pixel-identical (`[558, 167]`) across all views and inspector toggles.
  - On `repo-fake`, after `Run tests`, the failing feature was immediately visible at L0 (`Failed 1`, `Core: 1 feature · 1 failed`, `Existing` marked with failed `✕`, and `Needs your attention → FAILED Existing test feature · existing passes`).

---

## F6. Graph — **PASS**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`).
- **Steps**:
  1. At Board L1 with feature `本地安全` selected, switched lens from `All` to `Attention`.
  2. Clicked `Graph` (`f6-graph-l1-attention.png`), inspected selection, lens, arrows, and inspector relations.
  3. Switched back to `Tree` and verified level, selection, and `Attention` lens remained intact.
- **What was seen**:
  - `Tree ⇄ Graph` preserved L1 breadcrumb (`Board › 启动与配置 › 本地启动，只有我的浏览器能驱动智能体`), selected feature (`本地安全`), and `Attention` lens (`aria-pressed="true"`).
  - Graph highlighted incident edges for `本地安全` and displayed its relations and sentences in the inspector (`接下来检查 → 断线重连: 重连时要带启动令牌，令牌校验变了就连不上。`, `依赖于 → 智能体起草: /mcp/ 请求不验启动令牌，只靠 MCP 会话令牌拦截。`) with expandable `Evidence`.

---

## F7. Verify — **PASS**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`).
- **Steps**:
  1. Opened L2 for bound sample `server-auth` / `不带令牌或来自其他站点 Origin 的请求得到 401/403。` (`apps/server/test/http.test.ts L13–37`).
  2. Clicked `Verify` (`[data-action="verify-sample"]`).
  3. Observed running state in L2 and Board HUD (`f7-verify-running.png`), switched briefly to sample 2 to check lock state, then waited for completion.
  4. After Verify finished, triggered a real server-side lock race: started `POST /api/projects/:id/board/test-run` (HTTP 202) and immediately clicked `Verify` in L2 before the WS refresh disabled the button, producing a real HTTP 409 (`f7-verify-409.png`).
- **What was seen**:
  - While running: Board HUD showed `Verifying sample…`, L2 showed disabled `Verifying…` + `Verifying @395585e against @f6984fd…`, `Run tests` was disabled, and other samples disabled `Verify` with `"Board verification is already running"`.
  - On completion: running indicator cleared, HUD timestamp updated (`Dec 4, 11:49`), and L2 displayed the falsification result (`Still passes without the change @395585e — A bound case still passed on the control`, accurate because `395585e` only added `clamp.ts`).
  - On HTTP 409: L2 displayed `<div class="inline-error board-verify-error" role="alert">Board tests are already running.</div>`. *(Minor polish note: `.board-verify-note` and `.board-verify-error` briefly show nearly duplicate text back-to-back — see Other Findings #4.)*

---

## F8. Live updates and reconnect — **FAIL**

- **Agent**: Real `codex` (live updates + first server restart on port `4417`); `fake-acp-agent.ts` (mid-Task server restart on port `4418`).
- **Steps**:
  1. **Live updates**: Observed real `codex` Task `#1` transition `Working → Needs you → Working → Ready → Landed` across Conversation cards, sidebar groups, Board icon rail (`⚡ 1 → ✓ 1`), and Board HUD (`HEAD aadcc6e → 395585e`, `Unmapped 56 → 58`) without reloading. (This part passed.)
  2. **Server restart mid-Task**: On port `4418` (`repo-fake`), started Task `#5` (`Hold during restart`, `brief: "hold"`) and confirmed sidebar showed `Working 1 / #5 Hold during restart`.
  3. Killed the server process and restarted it on the same port `4418` with the same `--data-dir "$SCRATCH/data-fake"`.
  4. Waited >5 seconds on the existing browser tab (URL still holding old token `?token=356ba3e0...`).
  5. Then manually navigated to the newly printed launch URL (`?token=26b271f8...`).
- **What was seen**:
  - **FAIL on reconnect**: Restarting the server generated a brand new launch token (`26b271f8...`), while the already-open browser tab kept retrying `ws://localhost:4418/ws?token=356ba3e0...` with exponential backoff, receiving HTTP 401 on every attempt (console errors: repeated `WebSocket connection to 'ws://localhost:4418/ws?token=...' failed:`).
  - The app **never reconnected by itself**, stayed permanently stuck on `Reconnecting…`, and **continued showing stale `Working` state for Task `#5`** (`docs/acceptance/round-1-frontend/f8-stale-working-after-restart.png`). The UI gave no indication that the launch token rotated on restart.
  - Same behavior reproduced on port `4417` with real `codex` (`token=25dffbec...` → `token=79e9cbb5...`).
  - Manually opening the new token URL connected immediately and showed Task `#5` reconciled to `Interrupted` (no stale `Working` state).
- **Smallest reproduction**:
  1. Start server (`bun run apps/server/src/index.ts --port 4418 --data-dir /tmp/d`), open the printed `?token=<A>` URL, start any running Task (`Working`).
  2. Kill and restart the server with the same `--port` and `--data-dir` (it prints `?token=<B>`).
  3. Observe the open tab: it loops on `Reconnecting…` indefinitely with stale `Working` state.
- **Suspected components**:
  - `apps/server/src/index.ts:28` (`const token = randomBytes(32).toString("hex")` rotates on every server process start, preventing an existing tab from reconnecting across a restart).
  - `apps/web/src/api/socket.ts:52-105` (`connectSocket` retries `/ws?token=<old>` blindly on every `onclose` without detecting an auth failure or surfacing a token-expired / re-open URL state).
  - `apps/web/src/App.tsx` (retains stale `working` Task state in memory while disconnected/reconnecting).

---

## F9. Keyboard and accessibility — **PASS**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`) for keyboard traversal; `?demo=m8` for grayscale audit covering all 5 statuses.
- **Steps**:
  1. On Board Tree L0, focused trunk (`.board-tree-trunk`) and traversed `ArrowRight` → branch (`启动与配置`) → `ArrowRight` → feature (`本地安全`) → `ArrowRight` → sample 1 dot → `ArrowDown` → sample 2 dot → `Enter` (opened L2) → `Escape` ×3 back to L0.
  2. Audited `BoardGraph.tsx` keyboard edge navigation (`R`, `ArrowLeft`/`ArrowRight`, `Escape`) and CSS `:focus-visible` rules (`styles.css:220, 1684, 1867-1889`, `BoardGraph.css:142`).
  3. Pressed `Tab` across Conversation header/sidebar/cards and verified visible focus outline.
  4. Applied `filter: grayscale(100%)` to `?demo=m8` Board L0 (which displays Failed, Stale, Untested, Verified, and Unfalsified simultaneously) and Conversation (`docs/acceptance/round-1-frontend/f9-board-grayscale.png`).
- **What was seen**:
  - Every branch, feature, sample dot, and card action was keyboard-reachable without a mouse.
  - Focus indicators were clearly visible on buttons, tabs, tree nodes, sample dots (`.board-sample-ring`), and graph nodes.
  - In grayscale, all 5 Board statuses remained unambiguously distinguishable by shape and border style: Failed (`✕`), Stale (`△`), Untested (`○`), Verified (solid `✓` circle & solid pill), Unfalsified (hollow dashed `✓` circle & dashed pill). Conversation/sidebar Task statuses all include explicit text labels.

---

## F10. Narrow window and language — **FAIL**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`).
- **Steps**:
  1. Resized viewport to `390×844` in Board mode (`docs/acceptance/round-1-frontend/f10-board-390px.png`) and audited `document.documentElement.scrollWidth` and element bounding boxes (`getBoundingClientRect().right > 390`).
  2. Switched to Conversation mode at `390×844` (`docs/acceptance/round-1-frontend/f10-conversation-390px.png`) and ran the same bounding-box audit.
  3. Opened `Settings` (`Coordinator`, `Project`, `Profiles`, `History`) and searched the UI & `apps/web/src/i18n/strings.ts` for any language switcher or 中文 localization.
- **What was seen**:
  - **FAIL — Narrow window (`390×844`)**: While `documentElement.scrollWidth === 390` (no horizontal page scrollbar because containers clip overflow), critical controls are **cut off and unreachable**:
    - **Board at 390px**: Top header `Board` tab clips past `390px` (`left: 351, right: 405`), project heading `repo` collapses to `width: 0`; Board toolbar buttons `Running tests…` (`right: 400`), `Mark as read` (`406..496`), and `Draft board` (`502..584`) are clipped off-screen and unreachable; right-side HUD status pills (`Unfalsified`, `Changed`, `Active`, `Unmapped`, `HEAD`) are clipped; and the docked `board-rail-pane` obscures the tree map behind it.
    - **Conversation at 390px**: `Task panel` button (`left: 383, right: 460`) is clipped off the right edge and unreachable; `Coordinator: Codex · default` pill is overlapped by the `Conversation | Board` tablist; project heading `repo` collapses to `width: 0`.
  - **FAIL — Language switching (English ⇄ 中文)**:
    - There is **no UI language switcher** anywhere in the app (`Settings` only has `Coordinator`, `Project`, `Profiles`, `History`).
    - `apps/web/src/i18n/strings.ts` contains English strings only (no Chinese dictionary or locale state).
    - Consequently, on a repo whose `.yggdrasill/board.json` sets `"language": "zh-CN"`, the Board renders mixed untranslated English chrome (`Board`, `Tree`, `Graph`, `All`, `Attention`, `Run tests`, `Mark as read`, `Draft board`, `Failed`, `Stale`, `Untested`, `Verified`, `Unfalsified`, `Ask an agent`, `Verify`, `TEST SOURCE`, `HISTORY`) alongside Chinese scene text (`需要关注`, `没测`, `通过 · 未证伪`, `尚未运行测试。`).
- **Smallest reproduction**:
  1. Resize browser to `390×844` on any project with a coordinator → inspect top header in Conversation (`Task panel` clipped, coordinator pill overlapped) and Board (`Board` tab and `Run tests` / `Mark as read` / `Draft board` clipped off-screen).
  2. Open `Settings` or inspect the shell → no language toggle exists to switch between English and 中文.
- **Suspected components**:
  - `apps/web/src/views/MiddleHeader.tsx:31-69` and `apps/web/src/views/M8Shell.css:423-441` (non-wrapping header row overflows 390px).
  - `apps/web/src/styles.css:1510-1516` (`.board-header-actions { flex-wrap: nowrap; flex-shrink: 0; }`) and `apps/web/src/styles.css:2092` (`.board-rail-pane` layout on narrow viewports).
  - `apps/web/src/i18n/strings.ts:1` and `apps/web/src/views/ProjectSettingsDialog.tsx:227-230` (missing i18n locale switching & Chinese UI translations).

---

## F11. Empty and error states — **FAIL**

- **Agent**: Real `codex` clone (`$SCRATCH/repo`) for No projects, No Tasks, Server down; `fake-acp-agent.ts` (`$SCRATCH/repo-fake`) for Failed check and Failed worker.
- **Steps**:
  1. Checked fresh launch with no projects (`f1-initial.png`).
  2. Checked newly added project with coordinator and 0 Tasks (`f1-coordinator-ready.png`).
  3. Stopped the server on port `4417` while browser remained open, waited 2s, and attempted to send a message (`f11-server-down.png`).
  4. On `repo-fake` (port `4418`), created Task `#2` (`brief: "review patch"`, breaks `existing.test.ts`) for a live **failed check** card, and sent `#2 fail this fixture turn` to Task `#3` for a live **failed worker** card (`f11-failed-check-and-worker.png`).
- **What was seen**:
  - **No projects (PASS)**: Clear message (`No project selected — Add a local Git repository to start a project conversation and feature board.`) + single clear CTA (`+ Add project`).
  - **No Tasks (PASS)**: Sidebar shows `No tasks yet.`; Conversation shows `Conversation ready — Ask the coordinator to explore the codebase, update the Board, or spin up background Tasks.` + composer ready.
  - **Failed check (PASS)**: `TASK FAILED #2`, SHA `1c6e766`, `Tests failed`, `0 passed · 1 failed · 0 skipped`, readable failure summary, and `Open Task` action; no raw JSON.
  - **Failed worker (PASS)**: `TASK FAILED #3`, readable error `Fixture worker failure`, and `Open Task` / `Discard` actions; no raw JSON.
  - **Server down (FAIL)**:
    - Stopping the server only changes the tiny sidebar pill from `Connected` to `Reconnecting…` (`apps/web/src/views/Sidebar.tsx:109`). When the sidebar is collapsed to the 48px icon rail (default on Board below `1440px` and on narrow windows), **there is no visible disconnected/server-down indicator at all**.
    - Sending a message while the server is down displays raw browser error text `"Failed to fetch"` (`apps/web/src/views/ConversationView.tsx:466-472`) with only a dismiss `×` button — no clear explanation that the local server is unreachable and no next action (e.g., retry / check server / reopen launch URL).
- **Smallest reproduction**:
  1. Open a project in Conversation (or Board where the sidebar is collapsed to the icon rail).
  2. Stop the Yggdrasill server process.
  3. Observe no server-down banner or next action; type a message and press Send → raw `"Failed to fetch"` alert appears.
- **Suspected components**:
  - `apps/web/src/views/Sidebar.tsx:109` (connection status only rendered in expanded sidebar, absent in icon rail).
  - `apps/web/src/views/ConversationView.tsx:466-472` and `apps/web/src/api/client.ts` (surfaces raw `TypeError: Failed to fetch` without user-friendly copy or a Retry/Reconnect action).
  - `apps/web/src/App.tsx` (no top-level server-unreachable banner with next action when WS disconnects).

---

## Other findings (ranked by severity)

### 1. [High] Long approval option buttons overflow the card border and clip off the right edge of a 1280×800 viewport
- **Evidence**: `docs/acceptance/round-1-frontend/finding-approval-button-overflow.png` (captured during real `codex` coordinator approval).
- **What happened**: Codex's `allow_always` approval option label (`Yes, and don't ask again for commands that start with \`rg -n -C 4 ...\``) rendered as a **1200 px wide button** (`box=353,414,1200,24`) inside an `820 px` card, bursting past the card's right border and clipping off the right side of the `1280×800` viewport.
- **Suspected components**: `apps/web/src/styles.css:287-303` (`.btn` sets `height: 28px; white-space: nowrap;` with no `max-width: 100%`) and `apps/web/src/views/ConversationCardView.tsx:621-635` (`.approval-actions` / `.approval-btn`).

### 2. [Medium] `Settings → History` lists active M8 coordinator and Task worker sessions under "Legacy sessions" and exposes the internal coordinator system prompt
- **What happened**: Opening `Settings → History` displays `"Read-only archive of legacy M1–M7 sessions and orchestration runs for this project."`, yet lists the live M8 `Project coordinator` (`Idle`) and `#1 Add a clamp helper and unit tests` (`Closed`) under `Legacy sessions (2)`. Selecting `Project coordinator` shows the server's internal system briefing (`You are this project's coordinator...`) labeled as a `user message`.
- **Also related to F4**: `TaskPanel.tsx` exposes `Thread`, `Diff`, `Checks`, `Land` (no dedicated `History` tab; Task card/event history is interleaved inside `Thread`).
- **Suspected components**: `apps/web/src/views/HistoryView.tsx:27-29`, `apps/web/src/views/ProjectSettingsDialog.tsx:543-544`, `apps/web/src/views/TaskPanel.tsx:40`.

### 3. [Medium] Ready Task with `Not reviewed` verdict lands without confirmation
- **What happened**: In `?demo=m8`, clicking `Land` on `#24` (`state: "reviewing"`) properly asks `"Not reviewed yet — Land anyway?"`, but clicking `Land` on `#27` (`state: "ready"`, `reviewVerdict.status: "not_reviewed"`, `"Coordinator session ended before returning a verdict."`) lands immediately without asking for confirmation.
- **Suspected components**: `apps/web/src/state/m8-checks.ts:339-346` (only checks `workItemState === "reviewing"`, not `reviewVerdict?.status === "not_reviewed"`; matches backend `apps/server/src/m8/tasks.ts:820`).

### 4. [Low] Verify 409 conflict displays duplicate message lines stacked together
- **Evidence**: Scratch screenshot `f7-verify-409.png` (and visible in `docs/acceptance/round-1-frontend/f10-board-390px.png`).
- **What happened**: When `POST /board/verify` returns 409 and `refetchScene()` refreshes `verifyIntent.disabledReason`, L2 renders both `.board-verify-note` (`Board tests are already running`) and `.board-verify-error` (`Board tests are already running.`) immediately above each other.
- **Suspected component**: `apps/web/src/views/BoardView.tsx:1118-1127`.

### 5. [Low] Redundant `Open Task` button inside the already-open Task panel, and startup briefing reply appears in user conversation
- **What happened**:
  - Inside `TaskPanel`'s `Thread` tab, the rendered `TASK CREATED #1` card still shows an enabled `Open Task` button even though Task `#1`'s panel is already open. (`apps/web/src/views/TaskPanel.tsx` / `apps/web/src/views/ConversationCardView.tsx:195-202`.)
  - On first coordinator start with real `codex`, Codex's acknowledgement to the server's internal startup briefing (`已了解。我会用 \`get_board\` 核实看板事实...`) appears as a visible coordinator chat bubble before the user has typed anything.
