# 32 · Stop, Leading `#n` Destination Chip, Coordinator Reassign & Person Instruction Count (UI Acceptance)

Headless Chrome screenshots captured at `1280×800` (2× DPR) against the built demo stub (`/?demo=m8&project=records`, `/?demo=m8&project=records&view=board`, and `/?demo=m8&project=records&view=chat&task=task-1&lang=zh`), with zero console or page errors.

## Screenshots

1. [`01-live-bar-stop.png`](./01-live-bar-stop.png) — Coordinator running (`activeTurnId` set): the one-click **Stop** button sits right beside coordinator activity (`Using Search…`) in the live bar above the composer, keeping **Send** a separate control. The composer placeholder notes starting with `#n` routes to a Task.
2. [`02-live-bar-after-stop.png`](./02-live-bar-after-stop.png) — Immediately after clicking **Stop**: the live bar shows the concise running-Tasks line (`Stopped. Tasks #2, #7, #15, #32 keep running.`), the coordinator status updates to `Not running`, and the composer remains usable.
3. [`03-dest-chip-ready-warning.png`](./03-dest-chip-ready-warning.png) — Typing a leading `#1 …` draft targeting Ready Task #1 shows the destination chip above the textarea (`→ #1 · Search by record ID`), the reset warning (`Sending resets its Ready result.`), and the **Send to Coordinator** control.
4. [`04-dest-chip-coordinator-override.png`](./04-dest-chip-coordinator-override.png) — After clicking **Send to Coordinator** on the chip: the draft text (`#1 normalize leading and trailing spaces`) stays unchanged, the chip reads `→ Coordinator` with a `Route to #1` toggle, and sending dispatches with `route: "coordinator"`.
5. [`05-reassign-menu-coordinator.png`](./05-reassign-menu-coordinator.png) — Clicking **Reassign** on the queued routed message (`#2 Include the keyboard shortcut.`) opens the inline Reassign menu with **Coordinator** listed first.
6. [`06-instruction-count-task-merge.png`](./06-instruction-count-task-merge.png) — Task #1 panel **Merge** tab displays the quiet clickable `Your instructions · 2` link (switching to the **Thread** tab on click), alongside the Merge refusal notice.
7. [`07-instruction-count-board-ready.png`](./07-instruction-count-board-ready.png) — Board **Ready to merge** card for Task #1 displays the quiet clickable `Your instructions · 2` link (opening Task #1's **Thread** tab on click).
8. [`08-zh-stop-chip-instructions.png`](./08-zh-stop-chip-instructions.png) — Chinese locale (`lang=zh`) showing **停止** in the live bar (`正在使用搜索…`), the Ready destination chip (`→ #1 · Search by record ID`, `发送会重置当前的就绪结果。`, `发给主 Agent`), and `你的指令 · 2` on Task #1's **合并** tab.
