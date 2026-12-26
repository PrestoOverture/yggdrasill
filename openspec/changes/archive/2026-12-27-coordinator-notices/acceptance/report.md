# Acceptance report: coordinator-notices

2026-12-27, at `7dd921b` (contains "Merge: coordinator notices say what changed and end when they should"). Steps 1–9 pass. **Step 10 fails:** the Chinese quota banner shows the English words "agent default".

## Setup

- Server from this worktree after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and the data dirs in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, port 47311, the two `FAKE_COORDINATOR_*_GATE` switches, and `YGG_WORKER_ADAPTER_DIR` pointing into the temp `HOME` (stand-in adapters for the profile check). No `agents.json`.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`. Before the first message `/api/agents` gave `claude`: `resolvedCommand: <temp>/bin/npx`.
- The fake agent's own failure files produced both usage limits (with and without a reset time); no wrapper was needed.
- Headless Chrome with its own profile, driven over CDP with mouse and key events. A second CDP client recorded responses and WebSocket frames. "Sent" counts come from the server's database.
- Screenshots of steps 1–7 are at the headless default width (about 756 px), except the two Board shots of step 4; those and steps 8–10 are at 1280×800 or 400×800. All are scaled down.

## Steps

| # | Result | Seen |
|---|---|---|
| 1 | **Pass** | Sent with `…/a`, reply "Acknowledged" ([shot](shots/1-answer.png); [project added](shots/1-added.png)). After the restart with `…/b` and `HTTPS_PROXY`: "The profile “Claude Code” changed since this project last used it. / What changed: service address (ANTHROPIC_BASE_URL), new proxy (HTTPS_PROXY). / Your next message asks you to confirm it first." Nothing claims that the next message starts the coordinator. [shot](shots/1-restarted.png) |
| 2 | **Pass** | Refused, draft kept, 0 sent: "…changed since this project last used it, and confirming sends this project's conversation to it as it is now. / What changed: service address (ANTHROPIC_BASE_URL), new proxy (HTTPS_PROXY)." with "Confirm and send" and "Open agent settings". [shot](shots/2-refused.png) No address or proxy value on screen, in any recorded response or frame, or in the server log; none of the 16 stored hashes in any response or frame. |
| 3 | **Pass** | Without the proxy: "What changed: service address (ANTHROPIC_BASE_URL)." only ([after reload](shots/3-restarted.png), [refused](shots/3-refused.png), 0 sent). "Confirm and send": "Acknowledged", draft empty, sent exactly once. [shot](shots/3-confirmed.png) |
| 4 | **Pass** | The default profile is read-only, so I made a custom profile "My Claude" (Claude Code), chose it as coordinator, then added `PLAIN` ([saved](shots/4-saved.png)). Refused, 0 sent: "What changed: new setting (PLAIN)." [shot](shots/4-refused.png) For the Board I had the fake agent ask a question, changed `PLAIN`, and pressed "Answer": "What changed: setting (PLAIN)." with "Confirm and send" [shot](shots/4-board-refused.png); after it the answer was sent once. [shot](shots/4-board-confirmed.png) The notices never showed a value of `PLAIN`; the profiles API does return it, as `PLAIN` was saved without "Secret". |
| 5 | **Pass** | Reset set 120 s ahead (00:19:21). Banner: "Coordinator quota exhausted / Model: agent default / Choose another model in the profile / Limit resets: 00:20 / 1 message is waiting for the coordinator." with "Try again" and "Manage profiles". [shot](shots/5-banner.png) The header shows "Error"; its tooltip says "Status: Error — Coordinator quota exhausted · Limit resets: 00:20". A message sent with Enter meanwhile was counted as a second waiting one. [shot](shots/5-typed.png) |
| 6 | **Pass** | After the restart at 00:17:54 the same banner and tooltip, "2 messages are waiting" [shot](shots/6-after-restart.png). Without a reload: still there at 00:19:13, gone at 00:19:26, leaving "2 messages are waiting for the coordinator." and "Start now"; header "Not running". [shot](shots/6-after-reset.png) One click: reply "Acknowledged", no notice. [shot](shots/6-started.png) |
| 7 | **Pass** | "… / Limit reached: 00:19 / 1 message is waiting for the coordinator." [shot](shots/7-banner.png) After the restart no quota banner, only "1 message is waiting for the coordinator." with "Start now". [shot](shots/7-after-restart.png) |
| 8 | **Pass** | Fresh data dir, the stand-in adapter for Claude Code exiting at once. "Claude Code" can be chosen: "Unverified", "Check could not complete", "Recheck" [shot](shots/8-claude-chosen.png) ([before choosing](shots/8-agents.png)); Save gave "Project agent settings saved." [shot](shots/8-saved.png) In a side run Codex with a failing check was selectable and "Unverified" too (no screenshot kept). |
| 9 | **Pass** | `gemini` stand-in exiting at once: "Couldn't be checked (1) / Gemini CLI / Check could not complete / Recheck" [shot](shots/9-failed.png). "Recheck" sent a new check; still failing, still listed [shot](shots/9-rechecked-still-failing.png). With a working stand-in, "Recheck" removed the group and "Gemini CLI" joined the coordinator list [shot](shots/9-works.png); chosen, it shows "Unverified / This agent does not report login status" [shot](shots/9-gemini-chosen.png). |
| 10 | **Fail** | See below. |

### Step 10 (`?lang=zh`)

**Fails on one text.** The quota banner reads "主 Agent 配额已用尽 / 模型： agent default / 请在配置中改用其他模型 / 限额恢复时间： 00:30 / 1 条消息正在等待主 Agent。" "agent default" is neither a variable, an agent nor a model name, and the app already has "Agent 默认" for it. [1280 px](shots/10-5-banner.png), [400 px](shots/10-5-banner-400.png). The text comes from the server (`apps/server/src/sessions/manager.ts:392`, older than this change); the web banner prints it as it is.

Everything else is Chinese and the layout holds, also at 400 px (no horizontal overflow):

- Step 2: "配置“Claude Code”在本项目上次使用后有改动。/ 改动：服务地址（ANTHROPIC_BASE_URL）、新增代理（HTTPS_PROXY）。/ 发送下一条消息时会先请你确认。" [opened](shots/10-2-opened.png). Refused: "…确认后本项目的对话会按它现在的设置发给它。" with "确认并发送" and "打开 Agent 设置" [1280](shots/10-2-refused.png), [400](shots/10-2-refused-400.png).
- Step 5: header tooltip "状态: 出错 — 主 Agent 配额已用尽 · 限额恢复时间： 00:30"; after the time, "1 条消息正在等待主 Agent。" and "立即启动" [shot](shots/10-5-after.png).
- Step 9: "未能检查（1） / Gemini CLI / 检查未能完成 / 重新检查" [first open](shots/10-9-agents.png), [400, first open](shots/10-9-agents-400.png), [rechecked](shots/10-9-failed.png), [400](shots/10-9-failed-400.png); after the stand-in works the group is gone [shot](shots/10-9-works.png).

The English replies in the shots ("Acknowledged", "You've hit your usage limit") are the fake agent's own.

## Problems outside the steps, ranked

1. **An agent that "couldn't be checked" can still be picked as a Worker.** While Gemini CLI was listed under "Couldn't be checked (1)", the Workers row offered "Claude Code / Codex / Gemini CLI". The new requirement says such agents "can't be chosen"; if that means only the coordinator, the wording should say so. Seen in the page text; a closed native list doesn't show in a screenshot.
2. **The banner can end up to a minute before the time it shows.** The time is rounded up to the next minute (`formatLimitTime`): a reset at 00:19:21 reads "00:20", and the banner was gone at 00:19:26. It looks deliberate.
3. **The reset time is visible in the header only on hover.** The header says "Error"; the time is in the tooltip. Step 5 passes on the tooltip.

## Verdict (Claude, after review)

**Accepted after one fix.** Step 10: the web app now shows the server's "agent default" as "Agent 默认" in the banner, with a test in both languages.

- Problem 1: the server lets an agent with a failed check be a worker, so the requirement now says that such an agent can't be the coordinator.
- Problem 2 is intended: at the shown minute the limit has reset for certain.
- Problem 3 stays: the banner below the header gives the time in full.
