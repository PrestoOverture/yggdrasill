# Acceptance report: coordinator-leftovers

2026-12-27, at `ea7a76f`. **Steps 1–11 pass.** One gap near step 8: "Agent default" can lose its model name until "Recheck" (problem 1).

## Setup

- Server from this worktree after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and the data dir in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, port 47613, `YGG_WORKER_ADAPTER_DIR` in the temp `HOME`.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`; `agents.json` only sets the fake agent's gate variables. Before the first message `/api/agents` gave `claude` and `codex` `resolvedCommand: <temp>/bin/npx`.
- Profile checks use the worker adapter, not `npx`, so both pinned adapters were stand-ins running the fake agent in the adapter dir. No npm ran and no real agent was started.
- Headless Chrome with its own profile, driven over CDP with mouse and key events. Sessions were counted in the database (read only).
- Everything ran on the live server; the demo was not needed. The fake agent's only model names are `FIXTURE-DEFAULT`, `SMALL` and `LARGE`.

## Steps

| # | Result | Seen |
|---|---|---|
| 1 | **Pass** | Under the message: "Stopped, won't be answered". The partial reply is tagged "Interrupted", a "Stopped." bar shows. Focus in the composer; typed text went there. [shot](shots/1-en-stopped.png) |
| 2 | **Pass** | Stop marked only "hold coordinator"; "Queued second message" was answered "Acknowledged". The same marks after a server restart and reload. [queued](shots/2-en-queued.png), [stopped](shots/2-en-after-stop.png), [restarted](shots/2-en-after-restart.png) |
| 3 | **Pass** | Notice: "Coordinator isn't running / API Error: 400 rejected / 1 message is waiting for the coordinator." The reply is one muted line "API Error: 400 rejected", without name or Copy. [shot](shots/3-en-failed.png) |
| 4 | **Pass** | "The export has three" stays a normal reply under "Coordinator" with Copy; the notice gives the reason. [shot](shots/4-en-half-answer.png) |
| 5 | **Pass** | A model change is not a changed profile (notice and tooltip both kept the API error), so a variable was added to the profile. Then both said "The profile “Mine” changed since this project last used it."; the notice adds "What changed: new service address (OPENAI_BASE_URL)." The tooltip ends with "· large". [shot](shots/5-en-profile-changed.png) |
| 6 | **Pass** | "Saved changes to \"Mine\".", reopened field empty, the profile has no model. "not a model" gives "Invalid model ID" and is not saved. [empty](shots/6-en-emptied-reopened.png), [invalid](shots/6-en-invalid.png) |
| 7 | **Pass** | 5 reloads, a server restart, 5 more: the pill read "Claude Code · SMALL" every time. The tooltip also carries the ID ("… · small"). [shot](shots/7-en-after-reloads.png) |
| 8 | **Pass** | "Agent default (FIXTURE-DEFAULT)" in the box and the list. See problem 1. [box](shots/8-en-default-box.png), [list](shots/8-en-default-list.png) |
| 9 | **Pass** | After Escape the focus is on the opener: header pill, or "Open agent settings" when the notice stayed (no change saved). After a new model was saved from the notice, the notice was gone and the focus was on the pill. Sidebar "Settings" got it back too (Escape, and × after a profile save). [pill](shots/9-en-header-focus.png), [notice stayed](shots/9-en-notice-opener-focus.png), [notice gone](shots/9-en-notice-gone-focus.png) |
| 10 | **Pass** | "Try again", "Start now", "Confirm and start", each at 120 and 300 ms: one new session, focus in the composer, no dialog or copy. The second click landed on a time stamp, the live bar beside "Stop", or a message header, never on a control. So no run put a button under the pointer. [try](shots/10-en-try-again-120.png), [start](shots/10-en-start-now-after-300.png), [confirm](shots/10-en-confirm-before-120.png), [after](shots/10-en-confirm-after-120.png) |
| 11 | **Pass** | `?lang=zh`, 1280 and 400 px: "已停止，不会再回答", "主 Agent 未运行", "1 条消息正在等待主 Agent。", "重试", "Agent 默认（FIXTURE-DEFAULT）" (after "重新检查"). No horizontal overflow. Stop: [1280](shots/11-zh-1-stopped-1280.png), [400](shots/11-zh-1-stopped-400.png). Failure: [1280](shots/11-zh-3-failed-1280.png), [400](shots/11-zh-3-failed-400.png). Default: [1280](shots/11-zh-8-after-recheck-1280.png), [400](shots/11-zh-8-400.png) |

Extra: a double click on "Stop" (120 and 300 ms) left the focus in the composer and triggered nothing else.

## Problems outside the steps, ranked

1. **"Agent default" loses its model name.** Choose "LARGE", press "Recheck", choose "Agent default" again: the box says only "Agent default", also after a reload, until "Recheck" is pressed once more. A check run with another model drops the default and replaces the cached result. In the Chinese run the box was unnamed at first for this reason. [shot](shots/11-zh-8-default-unnamed-1280.png)
2. **After "Save" in Settings the focus falls to the page body** while the dialog is open, and Tab then goes to "Collapse sidebar" behind it.
3. **The switch confirmation is partly English in Chinese:** "From" and "To" (`AgentSettingsPanel.tsx:655`, `:662`).
4. **The pill's tooltip shows internal words:** "Status: idle", "状态: idle", and the raw model ID after the sentence.
5. **The header flashes "No coordinator"** for a moment on every reload, before the pill fills in.
6. **The "Stopped." bar stays** after the queued message has been answered, until closed or reloaded.

Whether 2–6 are older than this change was not checked.

## Verdict (Claude, after review)

**Accepted.** All eleven steps pass. Fixed after the run, with the test suites but not looked at in a browser again:

- Problem 1: a check with another model keeps the default that an earlier check saw (with a test).
- Problem 2: after "Save" the focus goes to the open settings tab.
- Problem 3: "From" and "To" are Chinese now.
- Problem 4: the state in the tooltip is in the interface language. The raw model ID stays there on purpose.

Problems 5 and 6 are in `openspec/ideas.md`.
