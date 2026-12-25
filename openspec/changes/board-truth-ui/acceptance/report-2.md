# UI acceptance rerun: Board truth

Run on 2026-12-25 in headless Google Chrome (Playwright, `channel: "chrome"`, 1280×800 unless noted), mouse and keyboard only. Code: `40cf801`.
**D** = demo (`apps/web/dist`, `?demo=m8&view=board`). **L** = live server from this checkout, fresh data folder, throwaway Git project, coordinator on `claude-sonnet-5-6`.
Page internals were only read (opacity, the scene's feature lists), never changed.

**18 pass, 0 fail, 0 not reached** (the 18 steps asked for: 3–10, 12, 15–19, 22–24).

| Step | Where | Result | What I saw | Screenshot |
|---|---|---|---|---|
| 3 | L | pass | A double click on "Commit to main" adds exactly one commit ("Publish Board edits"), changing only `.yggdrasill/board.json`; the badge goes, the tree is clean, focus moves to the Working pill. | |
| 4 | L | pass | After a drag (quiet badge, no new commit) plus an uncommitted hand edit, the click answers "Not done: Local changes are in the way: .yggdrasill/board.json. …"; the badge stays and the file is byte for byte unchanged. After undoing the edit the next click publishes and the message goes. | ![](rerun/04-refusal.png) |
| 5 | L | pass | After a drag, then a hand commit with the same `rev` (4) and a renamed feature, the badge turns amber (on the next load of the Board). The panel reads "Revision 4 · commit d7daa0c" against "Revision 4 · commit 5261302" with three choices; Escape changes nothing. | ![](rerun/05-same-rev.png) |
| 6 | L | pass | "Keep Board edits" returns the quiet badge and publishing works (one commit). On a second round "Use the branch version" shows the hand-committed name ("Hand Two") and order, and the badge goes. | ![](rerun/06-branch-version.png) |
| 7 | L | pass | With the panel open, one more hand commit, then "Use the branch version": refused with "The Board or the branch just changed. This is the latest state…", the panel stays open with the new revision (6 → 7) and commit id; picking again then applies it ("Hand Four"). | ![](rerun/07-refreshed-choices.png) |
| 8 | D | pass | Tree and Graph, light and dark, with and without `&decisions=none`: each of the five pills leaves exactly the server's listed features at full strength, as many as its count; all others at 0.24; no node moves; a second click clears. Hovering, clicking (selecting) or arrowing onto a dimmed feature leaves it dimmed, its twigs and samples too, in both lenses. | ![](rerun/08-tree-merged-selected-dark.png) |
| 9 | D | pass | `Planned 3` lights the Task-less `CSV import`; `Problems 3` lights CSV export (Task-only problem). Tree and Graph agree. | ![](rerun/09-tree-planned.png) |
| 10 | D | pass | `▸ 4 Tasks merged` is its own line; choosing a Task opens its panel, `← Board inspector` returns, `Merged 1` unchanged, focus lands on the list toggle. The list is collapsed again. | ![](rerun/10-merged-list.png) |
| 12 | D | pass | "No decisions pending" with `2 failed Tasks · 3 planned · 2 untested`. Failed turns on Problems; the other two light exactly their lists (3 and 2) in Tree and Graph, light and dark. Nothing says that nothing needs you. | ![](rerun/12-tree-untested-fact.png) |
| 15 | L | pass | A double click sends exactly one message, the Board stays, the button reads "Sent to coordinator"; the coordinator (Sonnet 5.6) answered and set a test command. | ![](rerun/15-sent.png) |
| 16 | L | pass | With no coordinator, a double click on "Ask coordinator to configure" shows "No coordinator is set up. Open agent settings"; the link opens Settings → Agents for this project. | ![](rerun/16-no-coordinator.png) |
| 17 | D | pass | CSV export's rail shows `▸ 3 unbound tests`; expands, collapses and expands again; a double click on "Ask coordinator to bind" sends one message naming the three tests, the Board stays and the button reads "Sent to coordinator". | ![](rerun/17-unbound-sent.png) |
| 18 | D | pass | "Checked with frozen binding (rev 4)" on the Board rail's Ready entry, under the Ready row's Merge button in the conversation, in the Task panel (ready card and checks) and in the passing sample's detail. Merge needs no extra step. | ![](rerun/18-conversation-row-note.png) |
| 19 | D | pass | "Passed · unverified" with its one-line explanation. No "unfalsified" in text, tooltips or labels on the Board (Tree, Graph, branches, features, samples), conversation, Settings or any of the 35 Task panels, in English and Chinese. | ![](rerun/19-unverified.png) |
| 22 | D | pass | Steps 5, 8, 12, 14, 18 in English and Chinese at 720×800 (also 1024 and 1280 for the panels): versions panel and refusal fully on screen, branch subtitles wrap without being cut, filters and facts match the server lists, binding note readable in the rail, conversation, Task panel and sample detail. New labels are Chinese; check detail lines and the Verified reason follow the demo project's language (English). | ![](rerun/22-narrow-720.png) |
| 23 | D (+L link in 16) | pass | Commit badge (Enter and Space), versions panel, `×`, its three choices, the three check badges and their buttons, the facts, the merged list, a Task and `← Board inspector`, the unbound toggle and bind button, and the Verified reason all work from the keyboard with a visible ring. After an action removes its control, focus lands on a nearby control, never the page body. | ![](rerun/23-keyboard-focus.png) |
| 24 | D+L | pass | Demo: no console errors or warnings in any run. Live: no exceptions or app errors; the only red lines are Chrome's network entries for the folder picker being off (501) and for the expected refusals (send without a coordinator, refused commit, stale choice; 409). | |

Both fixed findings hold live: two versions with the same revision number are told apart by commit id (step 5), and "No coordinator is set up" disappears as soon as the coordinator is saved and Settings is closed (steps 16, then 15).

**Not exercised:** the interrupted-publication message (task 3.9) is in none of these steps.

## Failures

None.

## Confusing or ugly (step passed, or outside the steps)

- **A branch with no verified sample says nothing about its unverified ones.** With `&verified=none` the subtitle is only "3 features · 1 failed · 1 stale" (`apps/web/src/state/board-scene.ts:1095` adds the unverified count only when something is verified).
- **More ▸ "Unmapped 1" highlights nothing** and dims all six demo features: the number is not a count of features.
- A commit made outside the app leaves the quiet "Commit to main" until the Board is loaded again. Clicking it then commits nothing and only turns the badge amber, with no message.
- Commit ids tell the two versions apart, but say nothing about which is newer or what differs.
- The message "Local changes are in the way" stays after the hand edit is undone, until the next click.
- Two demo Task panels still say "Falsified" / "0 falsified" (已证伪), next to a Board that now says "unverified".
- In the conversation the binding note sits under the row, outside its card, and looks detached (see the step 18 screenshot).
- At 960×800 the Tree is squeezed by the rail: feature titles wrap to two lines and crowd each other. 960 is not one of the tested sizes, and I did not check whether this predates the change.
- In the Chinese demo, the check detail lines and the Verified reason are English (they follow the project's language).
- "Needs your attention" still sits directly above "No decisions pending".
- At 720×800 the breadcrumbs on a sample shrink to "看板 › F… › S… › Exact r…".
- By keyboard, the merged list is 118 Tabs from the top of the demo Board.
- The merged list is still collapsed again after `← Board inspector`.
