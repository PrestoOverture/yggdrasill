# UI acceptance 34.2: screenshots (web, demo stub, ZH)

> Taken by a Claude worker standing in for Gemini (out of quota). Gemini reviews this change when it returns.

Headless Google Chrome via Python Playwright (`uv run --with playwright`, `channel="chrome"`), 1280×800, dark theme, against `apps/web/dist` served with `vite preview` on `/?demo=m8&lang=zh`. Each numbered step started from a fresh page, so from the stub's initial state. Clicks only; text was read with `innerText`. Zero console errors.

| # | File | Steps | What the UI showed |
|---|---|---|---|
| 1 | `01-seeded-table-zh.png` | Load the conversation. | New seeded coordinator message: a 3-row table whose cells break onto two lines. No literal `<br>` in the text. |
| 2 | `02-clock-t0-zh.png`, `02-clock-t5s-zh.png` | Read the acceptance line, wait 5 s, read it again. | `正在 main 上跑隐藏验收测试 · 2 分 1 秒` → `… · 2 分 6 秒`. The demo clock ticks. |
| 3 | `03-review-summary-id-zh.png` | Open `Add formatBytes helper` (#28) → `检查`. | Review summary reads `… errors name the record as <id>.` (seeded as `&lt;id&gt;`). |
| 4 | `04-rebuild-task-thread-zh.png` | Click `合并` on `Add empty-query lookup tests` (#19), then open the Task. | Ready card header reads `正在重建` (not `可以合并`). The rebuild event under it reads `目标分支有了新提交，正在新的目标上重建并重新测试。` The only Latin text in that card is the Task title. |
| 5 | `05-board-rail-tool-call-zh.png` | `看板` → rail `任务 #1` → `对话`, open the tool output. | Tool card `bun test test/records.test.ts` · `已完成` · `输出`. |
| 6 | `06-settings-autonomous-chosen-zh.png` | `设置` → `项目` → click `自主`. | Inline `已保存 · 已生效` under the options; nothing else to press. |
| 7 | `07-settings-reopened-zh.png` | Close the dialog with ×, reopen `设置` → `项目`. | No discard prompt on close. `自主` is still selected. |
| 8 | `08-merged-task-merge-tab-zh.png` | Open #1 → `变基重测` → `合并` tab → `合并`. | Merge tab reads `已合并到 main · 3333333` (it used to read "只有就绪时才能合并（当前状态：已合并）"). |
| 9 | `09-refusal-settled-after-merge-zh.png` | Close the Task panel and scroll to #1's `合并被拒绝` card. | The card is muted, with a green `后来已合并` tag and the old reason struck through. `data-settled="true"`, `data-merged-later="true"`. |

Script: `shots34.py` (in the worker's scratchpad; not committed). It asserted the values above and printed them as JSON.
