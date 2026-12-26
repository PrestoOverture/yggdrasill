# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. A clean environment, stand-ins that run the fake agent, no real agent, npm or provider. D = demo mode is enough.

| # | Steps | Expected |
|---|---|---|
| 1 | Open the Board. In a terminal, change a feature's name in `.yggdrasill/board.json` and commit it. Don't touch the page. | Within a few seconds the Board shows the new name. |
| 2 | Drag a feature in the app (quiet badge), then commit another Board change in the terminal. Don't touch the page. | The badge turns amber by itself and its panel shows both versions. |
| 3 | Commit a change of a source file in the terminal; switch the branch and back. | The short commit in the header follows each time. |
| 4 | Commit several times in a row, with the network log open. | A few scene requests, no storm, and none while nothing changes for a minute. |
| 5 | With two Ready Tasks, merge one and click Merge on the other, so that it waits. Take the click back. | The Task stays in the tray, the Board group and its row, and says that its checks run again. No Merge button. |
| 6 | Wait for the checks. | Merge is back by itself in all places; one click merges. |
| 7 | D. More ▸ "Unmapped files". | Nothing is dimmed; the rail lists the files. "Show all" or a second click closes it. |
| 8 | D. `&verified=none`: look at a branch with passing samples. | Its line gives the number of unverified passes. |
| 9 | Repeat 2, 5, 7 and 8 with `?lang=zh`, wide and at 720 px. | All of it in Chinese except names. The layout holds. |
