# Demo acceptance: fewer approvals

Run 2026-12-26 on commit `6aaabc1`. Web app in demo mode (Vite, port 4631), headless Chrome 159, real mouse and keyboard events, 1440×900 and 400×860. Shots are in `shots/`.

**Result: D1–D4 pass, D5 fails on one word.**

| Step | Result | What the screen showed | Shots |
|---|---|---|---|
| D1 `?demo=m8&project=records&decisions=confirm` | pass | Tray and Board rail: "Start another Task, “Add CSV import for records”?" with Confirm and Decline, no text field. The question names the Task; the buttons read only Confirm / Decline | `demo-d1-conv.jpg`, `demo-d1-board.jpg` |
| D2 Confirm; reload, Decline; reload, double-click Confirm | pass | One card settles each time ("A: Confirmed" / "A: Declined"), the second card stays open. Double-click gaps of 10, 80, 250 and 450 ms, in the tray and the rail, never reached the next card | `demo-d2-conv-confirm.jpg`, `demo-d2-board-dbl.jpg` |
| D3 Autonomous project, add Kimi Code as worker | pass | Settings → Project → Autonomous ("Saved · in effect now"); the Kimi Code entry says "Asks before acting"; it saves and is still there after reopening | `demo-d3-proj.jpg`, `demo-d3-reopened.jpg` |
| D4 Save another default, worker list untouched | pass | App defaults has only Coordinator and Workers, so the coordinator was changed to Codex. A saved Codex worker stays. With `setup=new` (never saved) the list reads "Coordinator only" before and after; choosing New Project's first coordinator (no default set) still adds it as worker | `demo-d4-reopen.jpg`, `demo-d4-reopen-new.jpg`, `demo-d4-newproj-saved.jpg` |
| D5 D1 in Chinese, dark, 400 px | **fail** | Nothing overflows. The question reads "要再创建一个 **Task**“…”吗？"; everywhere else in the Chinese UI a Task is "任务" | `demo-d5-1440-conv.jpg`, `demo-d5-1440-board.jpg`, `demo-d5-400-conv.jpg`, `demo-d5-400-board.jpg` |

## D5 failure

Steps: open `?demo=m8&project=records&lang=zh&decisions=confirm`; read the question in the tray or the Board rail.

Cause: `apps/web/src/i18n/strings.ts:2150`, `taskConfirmationQuestion` says `Task`.

## Other observations

- With `setup=new`: if the person first picks a coordinator in **App defaults** (workers never saved), new projects inherit it, and picking another coordinator in such a project adds no worker. It stays "Coordinator only". `apps/server/src/m8/coordinator.ts:178-181` has the same condition (`!from`) as the stub; not checked on a live server. It matches the spec's words ("first coordinator"), but may not be what is wanted.
- A never-saved worker list reads "Coordinator only — No workers are configured", although the first coordinator of a project will add one.
- At 400 px the Board tree is unreadable: names are squeezed into a narrow column and overlap (`demo-d5-400-board.jpg`). No step of this change covers it.

## Rerun

2026-12-26 on commit `ee26963`, same setup, demo only. **Both pass.**

| Check | Result | What the screen showed | Shots |
|---|---|---|---|
| First default coordinator | pass | No demo URL starts without a default coordinator, so with `setup=new` it was cleared in App defaults ("Choose coordinator", saved) and then chosen. Codex and, in a second run, Claude Code appear as App default worker, and New Project has the same coordinator and worker | `demo-rerun-defaults-first.jpg`, `demo-rerun-newproj-first.jpg` |
| "Coordinator only" saved on purpose | pass | Worker removed and saved, coordinator cleared, then chosen again: App defaults and New Project still say "Coordinator only" | `demo-rerun-defaults-only.jpg`, `demo-rerun-newproj-only.jpg` |
| D5 wording | pass | "要再创建一个任务“…”吗？" in the tray (1440 px light, 400 px dark), the Board rail and the settled line "问：… — 答：已确认" | `demo-rerun-zh-tray.jpg`, `demo-rerun-zh-rail.jpg`, `demo-rerun-zh-400.jpg` |

The server side of the first-default fix (`apps/server/src/http/agent-routes.ts`) is not exercised by the demo.
