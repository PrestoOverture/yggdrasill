# UI acceptance 30b — Re-verification after rework 30.2

Tested on clean checkout of `main` at commit `e4373a2` (which merges rework 30.2 from `0dbb5b3` on top of 30.1) in headless Google Chrome `158.0.8127.108` via Python Playwright (`uv run --with playwright`, `channel="chrome"`), using real mouse and keyboard input. No product code or repo dependencies were modified.

All six findings from `30-report.md` targeted by rework 30.2 (#1 inline user code, #2 relative-time aging without reload, #3 1 s live timer cadence, #4 bottom live bar clearing on idle, #6 localized `Started HH:MM:SS` tooltip, and #7 Chinese `需要审批` wording consistency) **PASS**.

## Part A — demo stub `?demo=m8`

| Step | Result | What was seen | Screenshot |
|---|---|---|---|
| A5 | **PASS** | Tested in both dark and light themes at `1280×800` via real keyboard input (`Shift+Enter` + `Enter`):<br>• **Fenced block + 200-char line + inline `` `code` `` spans:** Rendered `<pre class="md-pre"><code>` (`ts`) with monospace font (`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`), zero literal triple or single backticks, and three inline `<code class="md-codespan">` pills (`myHelperFn()`, `config.timeout`, `secondInline()`) matching agent styling. The >200-char line (`_END_MARKER_200`) scrolled horizontally inside `<pre>` (`overflow-x: auto`, `scrollWidth=1711 > clientWidth=792`, scrolled `scrollLeft: 0 → 919`), with zero page horizontal scroll (`pageScrollWidth=1280 <= pageClientWidth=1280`).<br>• **Literal safety (`<script>x</script>` and `*stars*`):** Both a mixed message (`Literal check: <script>x</script> and *stars* plus inline \`safeFn()\` here.`) and a plain message (`Plain literal only: <script>x</script> and *stars* must stay literal.`) rendered `<script>x</script>` and `*stars*` as exact literal text (`0` `<script>` nodes in transcript, `0` `<em>`/`<i>` tags), while `safeFn()` rendered as `<code class="md-codespan">` with no backticks and the plain message rendered without `.md-root` or `<code>`. | `shots/30/acc2-a5-fenced-dark.png`, `shots/30/acc2-a5-user-code-scrolled-dark.png`, `shots/30/acc2-a5-fenced-light.png`, `shots/30/acc2-a5-user-code-dark.png`, `shots/30/acc2-a5-user-code-light.png` |
| A1 | **PASS** | At `900×700` (dark) with Task panel (`#24`) open, scrolled to `#20 Merge tag filter helpers`: full title readable (`Merge tag filter helpers`, `144.8px`, `titleTruncated=false`), red failure reason truncated with `"…"` (`statusScrollWidth=331 > statusClientWidth=170`, `statusWidth=169.6px`), full reason exposed on hover (`title="Failed: merge conflict in src/records.ts, test/records.test.ts"`), single line (`rowHeight=36.8px`, `sameLine=true`). | `shots/30/acc2-a1-900x700-dark.png` |
| A2 | **PASS** | At `1280×800`, real `Tab` traversal reached `button[data-worker-mark="true"]` (`Update the fixture`, 1 Tab stop per mark: next `Tab` moved to `.m8-live-task-row-btn`, `Shift+Tab` returned to the mark). `Enter` opened the Task panel once (`enterOpens=1`). After closing and scrolling `.m8-transcript` to `scrollTop=973`, focusing a visible worker mark and pressing `Space` opened the Task panel once (`spaceOpens=1`) with **zero transcript scroll** (`scrollTop: 973 → 973`, `delta=0`). Mouse click on the mark also opened the panel once (`clickOpens=1`). | `shots/30/acc2-a2-enter-dark.png`, `shots/30/acc2-a2-space-dark.png` |
| A3 | **PASS** | At `1280×800`, hovered worker marks across all three positions:<br>• **Middle (`Tighten record ID validation`):** `placement="above"`, `tipRect.top=244.8..270.3` (`8px` above `markRect.top=278.3`), `overlapsIcon=false`, `overlapsTitle=false`, inside viewport & transcript.<br>• **Top visible row (`Update the fixture` at top of transcript):** flipped to `placement="below"`, `tipRect.top=84.9..110.5` (`8px` below `markRect.bottom=76.9`), `overlapsIcon=false`, `overlapsTitle=false`, inside viewport & transcript.<br>• **Bottom row above composer (`Normalize CSV filter query`):** `placement="above"`, `tipRect.top=437.1..462.6` (`8px` above `markRect.top=470.6`), `overlapsIcon=false`, `overlapsTitle=false`, inside viewport & transcript. | `shots/30/acc2-a3-middle-dark.png`, `shots/30/acc2-a3-top-dark.png`, `shots/30/acc2-a3-bottom-dark.png` |
| A7 | **PASS** | At `900×700`, collapsed approval command `.m8-approval-command-pre.is-collapsed` showed **exactly 2 whole lines** (`preHeight=45.59px`, `codeHeight=33.59px`, `lineHeight=16.8px`, `linesRatio=2.0`, zero line-3 pixels peeking) with `+47 lines` and `Show full command` (`aria-expanded="false"`). Clicking expanded (`is-expanded`, `preHeight=182px`, `aria-expanded="true"`, `Hide`); clicking again restored `45.59px` / `33.59px` / `linesRatio=2.0`. | `shots/30/acc2-a7-900x700-collapsed-dark.png`, `shots/30/acc2-a7-900x700-expanded-dark.png` |
| A8 | **PASS** | Reloaded `/?demo=m8` with console and network listeners attached: **0 console errors**, **0 console warnings**, **0 page errors**, **0 HTTP >= 400 responses (no 404)**, **0 failed requests**. | `shots/30/acc2-a8-reload-dark.png` |
| A9 | **PASS** | Checked at all three viewports with Task panel open, tray expanded (`Show all (4)`), mouse wheel + `End`/`PageDown`, and Settings opened and closed:<br>• `1280×800`: `scrollHeight=800 === clientHeight=800`, `scrollY=0`, `composerBottom=800` (before/during/after Settings).<br>• `900×700`: `scrollHeight=700 === clientHeight=700`, `scrollY=0`, `composerBottom=700` (before/during/after Settings).<br>• `640×500`: `scrollHeight=500 === clientHeight=500`, `scrollY=0`, `composerBottom=500` (before/during/after Settings). | `shots/30/acc2-a9-1280x800-dark.png`, `shots/30/acc2-a9-1280x800-settings-dark.png`, `shots/30/acc2-a9-900x700-dark.png`, `shots/30/acc2-a9-640x500-dark.png` |
| A10 | **PASS** | Loaded `/?demo=m8&lang=zh` in both dark and light themes (`1280×800`): `#3 Add a migration` reads **`需要审批`** consistently in all three locations — **conversation Task row** (`row3Status="需要审批"`), **pending-decisions tray** (`tray3Tag="需要审批"`), and **Task panel pill** (`panelPillText="需要审批"`). Zero occurrences of old wording `需要批准` anywhere on the page. Also verified `#20` Chinese failure status (`失败：src/records.ts, test/records.test.ts 存在合并冲突`, `rowHeight=36.8px`), Chinese worker tooltip (`执行 Agent：Codex`), and `#10` Interrupted (`已中断`). | `shots/30/acc2-a10-zh-needs-approval-dark.png`, `shots/30/acc2-a10-zh-needs-approval-light.png`, `shots/30/acc2-a10-zh-a3-dark.png` |

## Part B — live server (port `4492`, Autonomous worker)

| Step | Result | What was seen | Screenshot |
|---|---|---|---|
| B1 | **PASS** | Ran live Task `#1 Add three-line CONTRIBUTING.md` on `ygg-accept-30b-repo` with Claude Code coordinator + Autonomous worker across **`Working → Integrating → Reviewing → Ready → Merging → Merged`** (`25.6 s` total, full ~2 s timestamped table below). While live, the row time ticked smoothly every second (`0s → 2s → 4s → 6s → 8s → 10s → 12s → 13s → 15s → 17s`) and **never dropped back to `0s`** across `Working → Integrating → Reviewing` or when entering `Merging` (`25s`, resumed from `createdAt`). Once `Merged`, it switched immediately to quiet `just now` (`data-time-kind="relative"`). *(In an earlier probe run where `Reviewing` lasted >3 min, the timer also ticked cleanly 1 s up to `1m`, then switched to 15 s cadence: `1m → 1m 15s → 1m 30s → …`.)* | `shots/30/acc2-b1-working.png`, `shots/30/acc2-b1-reviewing.png`, `shots/30/acc2-b1-ready.png`, `shots/30/acc2-b1-merging.png`, `shots/30/acc2-b1-merged.png` |
| B1b | **PASS** | Kept the page open **without reloading** for `155 s` after `Merged` (`21:31:33.3` → `21:34:08.7`). The finished row aged naturally on its own: `just now` (0–50.7 s) → **`1m ago`** at `21:32:33.1` (`+59.8 s`) → **`2m ago`** at `21:33:33.1` (`+119.8 s`). | `shots/30/acc2-b1b-1m-ago.png`, `shots/30/acc2-b1b-2m-ago.png` |
| B1c | **PASS** | Tracked coordinator messages, header status (`data-coordinator-status`), and `.m8-live-bar` without reloading: `"Thinking…"` cleared at `21:31:32.4` — **0.0 s** (same 300 ms poll tick) after the coordinator's final message update (`21:31:32.4`) and header switching `running → idle`, leaving only `1 ready` until `Merged` (`21:31:33.3`), when the entire live bar disappeared (`liveBarPresent=false`). After reloading at `21:34:11.1`, state matched identically (`pillStatus="idle"`, `liveBarPresent=false`, `liveBarActivity=null`, row time `2m ago`). | `shots/30/acc2-b1c-livebar-idle-before-reload.png`, `shots/30/acc2-b1c-livebar-after-reload.png` |
| B2 | **PASS** | Hovered `.m8-live-task-elapsed` (`5s`) with real mouse at `21:31:13.1` (`+5.0 s`, while `Working`): both `title` and `data-time-tooltip` showed localized **`Started 21:31:07`** (no raw ISO string), rendered visibly via CSS `::after` (`content: "Started 21:31:07"`, `opacity: 1`, `visibility: visible`, `placement="above"`). Finished rows also localized completion time (`21:31:27`, `21:31:33`) without raw ISO strings. | `shots/30/acc2-b2-live-tooltip.png` |
| B3 | **PASS** | Sent a live conversation message containing inline `` `renderCode()` ``, a fenced `ts` code block with a >200-char line (`_LIVE_END_200`), and literal `<script>x</script>` / `*stars*`. Rendered `<pre class="md-pre"><code>` (`scrollWidth=1674 > clientWidth=792`, scrolled `scrollLeft: 0 → 882`, page `scrollWidth=1280 <= clientWidth=1280`), inline `<code class="md-codespan">renderCode()</code>` with no literal backticks, and literal `<script>x</script>` / `*stars*` (`0` `<script>` or `<em>` tags). Zero console/page errors throughout Part B. | `shots/30/acc2-b3-live-fenced-code.png` |
| B4 | **PASS** | Verified `CONTRIBUTING.md` (3 lines) landed on `main` (`59f4372`), then stopped the live server (`port 4492`) and deleted `~/projects/ygg-accept-30b-data` and `~/projects/ygg-accept-30b-repo`. Confirmed `lsof -i :4492`, `lsof -i :58560`, and `ps` for `ygg-accept-30b`, `apps/server`, `vite`, `claude-agent-acp`, `codex-acp`, and `mcp/bridge` are all empty. | *(terminal verification)* |

### B1 — Live Task row timing table (`#1 Add three-line CONTRIBUTING.md`, sampled every ~2 s & on phase changes)

| Local time | Elapsed since row | State | Status label | Row time label | `data-time-kind` | Tooltip (`data-time-tooltip`) | Header status | Bottom live bar |
|---|---|---|---|---|---|---|---|---|
| 21:31:07.7 | +0.0 s | `working` | `Working` | `0s` | `elapsed` | `Started 21:31:07` | `running` | `Thinking…` · `1 working` |
| 21:31:09.9 | +2.2 s | `working` | `Working` | `2s` | `elapsed` | `Started 21:31:07` | `running` | `Thinking…` · `1 working` |
| 21:31:12.1 | +4.4 s | `working` | `Working` | `4s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:13.1 | +5.4 s *(B2 hover)* | `working` | `Working` | `5s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:14.2 | +6.5 s | `working` | `Working` | `6s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:16.3 | +8.7 s | `working` | `Working` | `8s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:18.5 | +10.8 s | `working` | `Working` | `10s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:20.6 | +13.0 s | `working` | `Integrating` | `12s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:20.9 | +13.3 s | `reviewing` | `Reviewing` | `13s` | `elapsed` | `Started 21:31:07` | `running` | `Thinking…` · `1 working` |
| 21:31:23.2 | +15.5 s | `reviewing` | `Reviewing` | `15s` | `elapsed` | `Started 21:31:07` | `running` | `Thinking…` · `1 working` |
| 21:31:25.3 | +17.6 s | `reviewing` | `Reviewing` | `17s` | `elapsed` | `Started 21:31:07` | `running` | `Thinking…` · `1 working` |
| 21:31:27.1 | +19.5 s | `ready` | `Ready` | `just now` | `relative` | `21:31:27` | `running` | `Thinking…` · `1 ready` |
| 21:31:29.4 | +21.7 s | `ready` | `Ready` | `just now` | `relative` | `21:31:27` | `running` | `Thinking…` · `1 ready` |
| 21:31:31.5 | +23.8 s | `ready` | `Ready` | `just now` | `relative` | `21:31:27` | `running` | `Thinking…` · `1 ready` |
| 21:31:32.9 | +25.2 s | `landing` | `Merging` | `25s` | `elapsed` | `Started 21:31:07` | `idle` | `1 working` |
| 21:31:33.3 | +25.6 s | `landed` | `Merged` | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |

### B1b — Post-merge relative-time aging without reload (`#1 Add three-line CONTRIBUTING.md`)

| Local time | Seconds since Merged | Row time label | `data-time-kind` | Tooltip | Header status | Bottom live bar |
|---|---|---|---|---|---|---|
| 21:31:33.4 | +0.1 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:31:43.4 | +10.1 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:31:53.5 | +20.2 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:32:03.7 | +30.4 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:32:13.8 | +40.5 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:32:24.0 | +50.7 s | `just now` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| **21:32:33.1** | **+59.8 s** | **`1m ago`** | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:32:43.4 | +70.1 s | `1m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:32:53.5 | +80.2 s | `1m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:33:03.7 | +90.3 s | `1m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:33:13.8 | +100.5 s | `1m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:33:24.0 | +110.6 s | `1m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| **21:33:33.1** | **+119.8 s** | **`2m ago`** | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:33:43.3 | +130.0 s | `2m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:33:53.5 | +140.2 s | `2m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:34:03.6 | +150.3 s | `2m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |
| 21:34:11.1 *(reloaded)* | +157.8 s | `2m ago` | `relative` | `21:31:33` | `idle` | *(hidden)* |

### B1c — Coordinator idle & bottom live bar clearing timeline

| Local time | Event | Header `data-coordinator-status` | Live bar activity text | Live bar counts |
|---|---|---|---|---|
| 21:31:20.9 | Review started | `running` | `Thinking…` | `1 working` |
| 21:31:21.6 | Tool call during review | `running` | `Using Tool…` | `1 working` |
| 21:31:27.1 | Task marked `Ready` | `running` | `Thinking…` | `1 ready` |
| 21:31:31.8 | Coordinator's final message (#3) begins | `running` | `Thinking…` | `1 ready` |
| 21:31:32.1 | Coordinator's final message (#3) streaming | `running` | `Thinking…` | `1 ready` |
| **21:31:32.4** | **Final message (#3) completed & header idle** | **`idle`** | **`null` (cleared in 0.0 s)** | `1 ready` |
| **21:31:33.3** | **Task `#1` Merged (`landed`)** | **`idle`** | **`null` (live bar hidden)** | **`null`** |
| 21:31:36.5 | Pre-reload idle snapshot (`+3.1 s` post-merge) | `idle` | `null` (`liveBarPresent=false`) | `null` |
| 21:34:11.1 | Post-reload verification snapshot | `idle` | `null` (`liveBarPresent=false`) | `null` |

*(Coordinator activity also cleared cleanly on the earlier mid-task idle transition at `21:31:10.8`: `running` + `Thinking…` → `idle` + `null` in the same poll tick when coordinator message #1 completed while Task #1 was `Working`.)*

## Other findings

1. **Sending a new message in `?demo=m8` shifts existing demo Task row ages by ~11 days (Low, demo-mode only):** `resolveDemoClockMs` derives the demo clock from the newest entry timestamp. When a user sends a new message stamped with `Date.now()` (`Dec 15`), the fixture's `Dec 4` Task rows jump from `3m ago` / `11m` (`shots/30/acc2-a7-900x700-collapsed-dark.png`) to `11d ago` / `268h 18m` (`shots/30/acc2-a5-fenced-dark.png`). Does not affect live server sessions.
2. **Permission option button labels in `?demo=m8&lang=zh` remain English (Cosmetic, demo fixture):** While `#3`'s approval status is consistently `需要审批` across the conversation row, pending-decisions tray, and Task panel pill (and surrounding chrome is localized), the fixture's option buttons still read `Allow once` / `Reject once` (`shots/30/acc2-a10-zh-needs-approval-dark.png`).
3. **Message-card timestamps (`.m8-card-time`) still use raw UTC ISO-8601 strings in native `title` tooltips (Cosmetic):** Live and finished Task rows now show localized `Started HH:MM:SS` / `HH:MM:SS`, whereas `.m8-card-time` on user/coordinator message headers still sets `title="2026-12-15T13:16:32.443Z"`.

## How it was run

- **Checkout & build:** Clean worktree on branch `t3/ui-acceptance-30b` at commit `e4373a2` (`bun install` + `bun run --filter @ygg/web build` with Bun `1.4.0`, Vite `7.3.8`). No product files or dependencies were modified.
- **Part A server:** Vite dev server in `apps/web` (`bun --bun vite --port 58560 --strictPort --host 127.0.0.1`), tested `/?demo=m8` (and `&lang=zh` for A10) across `1280×800`, `900×700`, and `640×500` in dark and light `prefers-color-scheme`, then stopped.
- **Part B server & repo:** Built `@ygg/web` served by `bun run apps/server/src/index.ts --port 4492 --data-dir ~/projects/ygg-accept-30b-data`, paired via the server's one-time `/pair` URL. Created fresh throwaway git repo `~/projects/ygg-accept-30b-repo` (`README.md` + `package.json` with passing `test` script), added via `POST /api/projects`, configured Coordinator and Worker to `default:claude` via `PATCH /api/settings/agents`, and set `workerAutonomy: "autonomous"` via `PATCH /api/projects/:id/settings`. Stopped the server and deleted both test directories afterward; confirmed `lsof` and `ps` clean. Never touched `~/.yggdrasill`, `~/projects/conduit`, port `4317`, or any agent login/settings files.
- **Browser & interactions:** Python Playwright `1.66.0` (`uv run --with playwright`) launching headless Google Chrome `158.0.8127.108` (`channel="chrome"`), using real mouse hover/clicks/wheel and keyboard input (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Shift+Enter`, `End`, `PageDown`, `Escape`).
