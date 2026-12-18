# UI Acceptance 33 — Board Localization & Merge Rebuild Notice

Headless Chrome screenshots (`1280×800`, 2× DPR) captured against the built demo stub (`apps/web/dist`, `/?demo=m8` and `/?demo=m8&lang=zh`) verifying the web-only fixes from [32-report.md](../32-report.md). Zero console errors and zero page errors.

## Screenshots

1. [01-board-rail-zh-en-board.png](./01-board-rail-zh-en-board.png) — `/?demo=m8&lang=zh` in Board mode (L0 rail). HUD, filter pills, view/lens switches, action buttons, and L0 rail chrome (`需要关注`, `失败`, `需要你处理`, `执行命令`, `展开完整命令`, `允许一次`, `拒绝一次`, `输入你的回复…`, `回复`, `主 Agent`, `全项目`) render in Chinese while English agent-written board content (`Records`, `Export`, `Record lookup`, question text, task titles) stays as written.
2. [02-board-rail-zh-ready-to-merge.png](./02-board-rail-zh-ready-to-merge.png) — `/?demo=m8&lang=zh` scrolled to the `可合并` (Ready to merge) section of the L0 rail, showing `任务 #1`, `就绪 · 合并被拒绝`, `检查通过`, `你的指令 · 2`, `基准落后 2 个提交`, `合并`, `改动`, `合并被拒绝`, and `没有检查结果，仍要合并`.
3. [03-board-l1-zh-en-board.png](./03-board-l1-zh-en-board.png) — `/?demo=m8&lang=zh` zoomed into feature `lookup` (L1 rail). Breadcrumb (`看板 > Records > Search by record ID`), status badge (`待重检`), stale reason sentence, action buttons (`询问 Agent`, `运行测试`), and `等你处理` / `也影响` cards render in Chinese while English feature title and description stay as written.
4. [04-board-empty-zh.png](./04-board-empty-zh.png) — `/?demo=m8&lang=zh` switched to `New Project (Empty)` in Board mode. Empty Board screen renders in Chinese (`New Project (Empty) 暂无看板`, `起草看板`, `刷新`).
5. [05-merge-rebuild-conversation-en.png](./05-merge-rebuild-conversation-en.png) — `/?demo=m8` after clicking `Merge` on Task #19 (`Add empty-query lookup tests`), simulating a moved target branch (`task_rebuilding`). The Conversation Task row and Sidebar show `Rebuilding` with the plain-English notice (`main moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.`) right where `Merge` was.
6. [06-merge-rebuild-task-panel-en.png](./06-merge-rebuild-task-panel-en.png) — `/?demo=m8` with Task #19 open on the `Merge` tab, showing the `Rebuilding` status pill in the header and the rebuild notice right where the `Merge` button was.
7. [07-merge-rebuild-board-rail-zh.png](./07-merge-rebuild-board-rail-zh.png) — `/?demo=m8&lang=zh` in Board mode after clicking `合并` on Task #19. The L0 rail `可合并` section keeps Task #19 visible with the Chinese rebuild notice (`正在重建并重测` / `上次检查后 main 分支已有新提交，正在重建并重新测试；就绪后再点击“合并”。`).
