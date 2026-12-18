# 32 · Merge Refused Visibility (UI Acceptance)

Headless Chrome screenshots captured at `1280×800` against the built demo stub (`/?demo=m8&project=records` and `/?demo=m8&project=records&lang=zh`) after clicking **Merge** on Ready Task #1 (`Search by record ID`), which is refused with:

> `Merge needs a clean checkout. Local changes in: .DS_Store. Commit, stash or remove them, then click Merge again.`

## Screenshots

1. [`01-conversation-ready-row.png`](./01-conversation-ready-row.png) — Conversation Ready task row after clicking **Merge**: status reads `Ready · Merge refused` (without incrementing `Attempt`), and the inline **Merge refused** label plus full wrapping server reason appear directly next to **Merge**.
2. [`02-conversation-land-refused-card.png`](./02-conversation-land-refused-card.png) — The existing `land_refused` conversation card (`MERGE REFUSED`) remains visible in the conversation transcript (neither hidden nor collapsed by default).
3. [`03-task-panel-merge-tab.png`](./03-task-panel-merge-tab.png) — Task #1 panel **Merge** tab: header status pill reads `Ready · Merge refused`, and the inline **Merge refused** label plus full wrapping reason appear right below the **Merge** button.
4. [`04-board-rail-ready-card.png`](./04-board-rail-ready-card.png) — Board rail (`Ready to merge`) item for Task #1 after clicking **Merge**: status reads `Ready · Merge refused`, and the inline **Merge refused** label plus full wrapping reason appear directly below the **Merge** button.
5. [`05-zh-conversation-and-task-panel.png`](./05-zh-conversation-and-task-panel.png) — Chinese locale (`lang=zh`) showing `已就绪 · 合并被拒绝` / `就绪 · 合并被拒绝` and `合并被拒绝` plus the full wrapping server reason across the Conversation row and Task panel Merge tab.
