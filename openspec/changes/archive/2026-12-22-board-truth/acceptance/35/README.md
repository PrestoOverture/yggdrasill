# UI acceptance 35.2: screenshots (web, demo stub, EN + ZH)

> Taken by a Claude worker standing in for Gemini (out of quota). Gemini reviews this change when it returns.

Headless Google Chrome via Python Playwright (`uv run --with playwright`, `channel="chrome"`), 1280×800, dark theme, against `apps/web/dist` served with `vite preview` on `/?demo=m8&lang=<en|zh>&view=board`. Each language started from a fresh page (the stub's initial state). Clicks only; text was read with `innerText`. Zero console errors.

Demo seed: coordinator approval `approval-review-24` (`git worktree add … && bun test`) with a `purpose` and `touchesCheckout: true`; Task #24 is Reviewing with `blockedBy: {kind: "coordinator_approval", cardId: "approval-review-24"}`.

| # | Files | Steps | What the UI showed |
|---|---|---|---|
| 1 | `01-board-rail-coordinator-approval-{en,zh}.png`, `01b-coordinator-approval-card-{en,zh}.png` | Open the Board; scroll the "Needs attention" rail to the last decision. | Card tagged `Needs you` / `需要你处理`, origin `Coordinator` / `主 Agent`, feature chip `Search by record ID`, pill `Review of #24 is waiting for this approval` / `#24 的审查正在等这项审批`, then the agent's purpose line, then `⚠ Writes in your project folder` / `⚠ 会写入你的项目文件夹`, then the command, `Allow once` / `允许一次`, `Reject once` / `拒绝一次`, and the "always" option as a separate secondary button (existing confirm rule). |
| 2 | `02-board-rail-blocked-review-{en,zh}.png` | Click `Record lookup` on the map (L1 rail). | Under "Working now", #24 is not pulsing and has its own line: `Review waiting for your approval · Show approval →` / `审查在等你审批 · 查看审批 →`. |
| 3 | `03-show-approval-jumps-to-card-{en,zh}.png` | Click that line. | The rail scrolls to the approval card in "Waiting for you"; focus lands on a button inside the card (`document.activeElement` is inside `[data-card-id="approval-review-24"]`). |
| 4 | `04-task-panel-header-blocked-{en,zh}.png` | Back to the Board, click the `Review of #24 …` pill on the approval card. | Task #24 opens; the status pill reads `Review waiting for your approval` / `审查在等你审批`, with `Show approval →` / `查看审批 →` under the title. |
| 5 | `05-board-task-panel-show-approval-zh.png` | From the open Task #24 panel in Board mode, click `查看审批 →`. | The Task panel closes, the Board rail returns with `approval-review-24` visible, and focus lands inside `[data-card-id="approval-review-24"]` (also verified from L2 → L1 zoom and clicking `允许一次` to resolve). |
| 6 | `06-chat-collapsed-tray-show-approval-zh.png` | Open Chat (`/?demo=m8&lang=zh`) with the pending-decisions tray collapsed; click `查看审批` on Task #24's row. | The tray expands (`aria-expanded="true"`), scrolls to `approval-review-24`, and focuses a button inside `[data-tray-decision="approval-review-24"]`. |
| 7 | `07-chat-narrow-drawer-show-approval-zh.png` | Open Chat at `720×800` (narrow drawer mode), open Task #24 drawer (`main` is `inert`), click `查看审批` in the drawer header. | The drawer closes (`main` is no longer `inert`), the tray expands, and focus lands inside `[data-tray-decision="approval-review-24"]`. |
| 8 | `08-settled-refusal-no-merge-zh.png` | In Chat (`lang=zh`), rebase & merge Task #1, close the Task panel, and scroll to Task #1's `合并被拒绝` card. | Muted card with `后来已合并` pill, struck-through reason, `data-merged-later="true"` only on `<article>`, and no `打开合并` button. |

Not shown in screenshots, covered by `apps/web/src/state/coordinator-approvals-35.test.tsx` and `apps/web/src/state/acceptance-34.test.tsx`: the approval navigation planner (Board L0/L1/L2/branch + open Task panel, Chat collapsed tray, narrow drawer), DOM jump helper, Board decision dispatch helpers, demo clock across project switches, compound context-loss + localized mode note, and isolated worker autonomy saving.

The purpose text is the agent's own (English in this demo) and is shown as written.

Script: `shots35.py` (in the worker's scratchpad; not committed). It printed the texts above as JSON.
