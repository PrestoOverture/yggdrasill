# UI acceptance report: Board truth

Run on 2026-12-25 in headless Google Chrome (Playwright, `channel: "chrome"`, 1280×800 unless noted), mouse and keyboard only. Code: `3bc22db`.
**D** = demo (`apps/web/dist`, `?demo=m8&view=board`). **L** = live server from this checkout, fresh data folder, throwaway Git project, coordinator on `claude-sonnet-5-6`.

**18 pass, 6 fail, 0 not reached** (24 steps).

**Setup deviations (live).** The "Add project" button opens a native macOS folder dialog. It opened once on the person's screen; I closed it by ending that dialog process. To register the project by keyboard I then started the same server from a small script with the picker off (`directoryPicker: null`), which gives the typed-path dialog. Hand edits and commits in the throwaway project were made with Git, as the scenarios ask. To pin the model, the settings say "Sonnet 5.6" (`sonnet`) and the server ran with `ANTHROPIC_DEFAULT_SONNET_MODEL=claude-sonnet-5-6`, because the typed ID failed to start (see below).

| Step | Where | Result | What I saw | Screenshot |
|---|---|---|---|---|
| 1 | D+L | pass | No badge on either Board with nothing unpublished. | ![](16-no-coordinator.png) |
| 2 | L | pass | Dragging a feature in the Tree shows a quiet "Commit to main" badge; `git log` gains nothing. (The Graph has no dragging.) | ![](02-commit-badge.png) |
| 3 | L | pass | A double click adds one commit ("Publish Board edits"), changing only `.yggdrasill/board.json`; the badge goes. | |
| 4 | L | pass | With a hand edit in the file the click answers "Not done: Local changes are in the way: .yggdrasill/board.json. …", the badge stays, the edit is intact; after undoing it the click publishes. | ![](04-refusal.png) |
| 5 | L | pass | After a hand commit the badge turns amber, but only once the Board is loaded again: 23 s on the open Board changed nothing until I switched to Conversation and back. The panel shows both revisions and three choices; Escape changes nothing. | ![](05-two-versions.png) |
| 6 | L | pass | "Keep Board edits" returns the quiet badge and publishing works. On the second round "Use the branch version" shows the hand-committed feature name ("Hand Two"). | ![](06-branch-version.png) |
| 7 | L | pass | After one more hand commit, the pick is refused with "The Board or the branch just changed. This is the latest state…", and the panel's revisions refresh (6 → 7). | ![](07-refreshed-choices.png) |
| 8 | D | **fail** | Graph: all five pills light exactly their count, no node moves, second click clears. Tree: no node moves, but filtered-out features that need you (Permalinks, CSV export, Export headers) stay at full strength, and the matching Audit log is faded. With `Merged 1` the three wrong ones look selected and the right one does not. | ![](08-tree-merged-filter.png) |
| 9 | D | **fail** (Tree) | `Planned 3` counts the Task-less `CSV import` and `Problems 3` counts CSV export (Task-only problem); Graph lights both. In Tree, one of the three planned features (Export headers) looks as faded as the non-matching ones. Same cause as step 8. | ![](12-tree-planned-fact.png) |
| 10 | D | pass | `▸ 4 Tasks merged` is its own line; choosing a Task opens its panel, `← Board inspector` returns, `Merged 1` unchanged. The list is collapsed again after going back. | ![](10-merged-list.png) |
| 11 | D | pass | `Verified 0` shows the reason on hover and on Tab focus. | ![](11-verified-reason.png) |
| 12 | D | **fail** (Tree) | The rail says "No decisions pending" with `2 failed Tasks · 3 planned · 2 untested`; failed opens Problems, the others filter. Graph is right. In Tree, "3 planned" shows only two features at full strength. Nothing says that nothing needs you. | ![](12-tree-planned-fact.png) |
| 13 | L (not reachable on D) | pass | While the coordinator's question waits there is no "No decisions pending" line; after answering it on the Board the line returns. The demo can't reach this: it has no state with a single question. | ![](13-question-waiting.png) |
| 14 | D | pass | "Checks not set up" (Ask coordinator to configure), "No test report" and "The check run failed" (Ask coordinator to fix): header badge plus one rail button each. Healthy shows nothing. | ![](14-runner-error.png) |
| 15 | L | pass | A double click sends exactly one message, the Board stays, the button reads "Sent to coordinator". The coordinator then failed to start and nothing said so (see "Confusing or ugly"). | ![](15-sent.png) |
| 16 | L | pass | Without a coordinator the click shows "No coordinator is set up. Open agent settings", and that link opens Settings → Agents. | ![](16-no-coordinator.png) |
| 17 | D | pass | CSV export's rail shows `▸ 3 unbound tests`; expands, collapses; a double click on "Ask coordinator to bind" sends one message naming the three tests, the Board stays put and the button reads "Sent to coordinator". | ![](17-unbound-sent.png) |
| 18 | D | **fail** (conversation) | "Checked with frozen binding (rev 4)" is on the Board rail's Ready entry, the Task panel (Thread's ready card and Checks) and the sample detail, and Merge asks nothing extra. In the coordinator conversation the Ready Task is a compact row with a Merge button and no note; expanding it shows only "Merge refused". | ![](18-conversation-row-no-note.png) |
| 19 | D | **fail** | "Passed · unverified" with its one-line explanation is right. But the English Board still says "unfalsified": under the branch nodes, in their tooltips and labels, and in the branch rail ("… 1 verified · 3 unfalsified"). Chinese is clean. | ![](19-unfalsified.png) |
| 20 | L | pass | The coordinator's command appears on the Board as "Coordinator · Project-wide" with its purpose. "Allow once" there removes the card from the Board and the conversation, and the turn finishes. | ![](20-coordinator-approval.png) |
| 21 | L | pass | With the coordinator's review command waiting, the Task reads "Review waiting for your approval" (feature rail and Task panel) and the card says "Review of #1 is waiting for this approval". "Show approval" goes to the card from both places. | ![](21-review-blocked.png) |
| 22 | D | **fail** | At 720×800 the two-versions panel and the refusal message run off the right edge (panel spans x=600–920 of 720; choices and the blocking path unreadable). Both languages. Tree branch subtitles are also sliced in half vertically at 720. In Chinese the new labels are translated (check detail lines follow the project's language, so this English demo project shows "The check timed out."). Pills, facts and the binding note behave as in English. | ![](22-diverged-720-zh.png) ![](22-refusal-720.png) |
| 23 | D | pass | Commit badge, versions panel and its three choices, the check button, the facts, the merged list and its rows, and the bind button are all reachable with Tab/Enter/Space with visible focus; Escape returns focus to the badge. | ![](23-keyboard-focus.png) |
| 24 | D+L | pass | Demo: no console errors. Live: no exceptions or app `console.error`; the only red lines are Chrome's own network entries for expected refusals (409 on send without coordinator, refused commit, stale choice) and for my test setup (folder picker, invalid fixture, server restart). | |

## Failures

### 8, 9, 12: Tree filters highlight the wrong features
1. Demo, `?demo=m8&view=board`, Tree view.
2. Click `Merged 1`.
3. Permalinks, CSV export and Export headers stay at full strength; Audit log, the one merged feature, is faded.

With `&decisions=none`, click "3 planned": only Record lookup and CSV import look lit; Export headers looks like the non-matches.
Cause: in `apps/web/src/styles.css`, `.board-tree-feature[data-salience="needs_you"]` (opacity 1) and `[data-salience="quiet"]` (0.45) come after `[data-filter-dimmed="true"]` (0.24) with equal specificity and win. The rules predate this change, but success condition 3 fails on them. Graph is correct.

### 18: no binding note in the coordinator conversation
1. Demo, open Conversation.
2. Find "Search by record ID · Ready · Merge refused".
3. The row offers Merge and says nothing about the frozen binding. The note appears only after opening the Task panel.

### 19: "unfalsified" is still in the English UI
1. Demo, `?demo=m8&view=board`, click the Records branch.
2. The rail reads "3 features · 1 failed · 1 stale · 1 verified · 3 unfalsified"; the same text is in the node subtitles and tooltips.

Source: `branchStatusCount` in `apps/web/src/i18n/strings.ts:204`, so a live Board shows it too when a branch has both verified and unverified passes (not seen live: nothing there was verified).

### 22: broken at 720×800
1. Demo, window 720×800, `?demo=m8&view=board&sync=diverged` (or `&lang=zh`).
2. Click the amber badge: the panel starts at x≈580–600 and runs to ≈900–920. Choices are cut off.
3. With `&sync=blocked`, click "Commit to main": the refusal is cut the same way and the blocking path can't be read.

Also at 720 the Tree's branch subtitles are sliced in half.

## Confusing or ugly (step passed, or outside the steps)

- **A coordinator that fails to start is silent.** With the model typed as `claude-sonnet-5-6` (not in the agent's list), "Ask coordinator to configure" said "Sent to coordinator", the message sat queued and the only sign was a red dot in the header. The server log of events had "Could not apply and verify the requested model". Not a `web`-only matter. ![](15-silent-agent-error.png)
- **"No coordinator is set up" stays after one is set.** After saving a coordinator the check card still showed it, through view switches, until the button was clicked again. ![](15-stale-no-coordinator.png)
- After a reload the check button offers "Ask coordinator to configure" again, although the message is already waiting.
- A commit made outside the app turns the badge amber only when the Board is loaded again.
- The two versions can both read "Revision 4", which does not tell them apart.
- "Needs your attention" sits directly above "No decisions pending".
- After Enter on a commit, a choice, an ask button or a merged Task, keyboard focus drops to the page body.
- The merged list is collapsed again after `← Board inspector`.
- An untested sample also carries an "unverified" tag in the feature rail.
- "The test report matches no sample" shows beside "No test runs yet" (live, after a Task's checks).
