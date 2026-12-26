# Acceptance: merge in one click

The rules are in `../../fewer-approvals/acceptance/scenarios.md`. The live steps continue on the same server and project.

## Live

| Step | Do | Expect |
|---|---|---|
| L1 | Ask for three small independent changes "in parallel", each touching its own file. Wait until all three are Ready | Three Merge buttons, in the tray too |
| L2 | Click Merge once on each, top to bottom, within a few seconds | The first merges. The others say "Merges when checks pass". **All three merge without another click** |
| L3 | *(verify)* `git log --oneline` in the project | Subjects name the Tasks with title and number, no internal IDs |
| L4 | Get two Tasks Ready again. Merge both, and take the second one back while it waits | It isn't merged, and Merge is back when its checks end. Clicking it merges |
| L5 | *(setup)* While a Task that adds a line at the end of `README.md` is running, commit another line at the end of `README.md` on `main` in the terminal. When the Task is Ready, click Merge | The Task repairs the conflict without a question to you. After its new Ready, one click merges. `README.md` holds both lines |
| L6 | Create a Task that has to wait for another one. While it waits, send a message that changes one of its requirements | The worker builds the changed version first and doesn't ask about it |
| L7 | While a merge waits for its rebuild, restart the server *(setup)* and reload the page | It still merges by itself |
| L8 | *(verify)* Look at `.git/yggdrasill/worktrees` and `git branch` after the merges | No folder and no `ygg/` branch of a merged Task is left |

## Demo

| Step | Do | Expect |
|---|---|---|
| D1 | Open the state with a waiting merge | The same quiet line and "Take back" on the Task row, the tray, the Task panel and the Board rail. No Merge button, no warning colour |
| D2 | Take it back in each of the four places | Merge is back everywhere |
| D3 | Double-click Merge on a Task that will wait | The merge isn't taken back by the second click |
| D4 | Open the fallback state | One line says why, and Merge is offered |
| D5 | Repeat D1 and D4 in Chinese, dark and at 400 px | Nothing overflows, no English left |
