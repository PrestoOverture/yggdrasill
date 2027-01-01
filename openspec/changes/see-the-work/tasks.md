# Tasks

## 1. Server (Sonnet 5.6 for Codex)

- [x] 1.1 Last step, its time and the number of changed files in a Task's activity; the last step of the coordinator; Success Condition 1
- [x] 1.2 The diff of a running Task from its checkout; Success Condition 2
- [x] 1.3 Who handles an interrupted or failed Task; Success Condition 3
- [x] 1.4 A folder for several reports (`$YGG_JUNIT_DIR`) in checks and Board runs, the tools' texts and the recipes for runners in several packages; Success Condition 4
- [x] 1.5 Merged Tasks of a feature; passes and deferred features in the overview; Success Condition 5
- [x] 1.6 The coordinator's words; a new title with `message_task`
- [x] 1.7 Creating a folder that doesn't exist yet
- [x] 1.8 Affected server suites and the typecheck; all green
- [x] 1.9 From the live run: a Task says since when its worker has been working on it (`workStartedAt`, additive), which starts when its first turn starts and doesn't count the wait for another Task

## 2. Gemini: web (after group 1 and group 5 of `unattended-chains`)

- [x] 2.1 Activity of Tasks and of the coordinator, in the row, the live bar, the header and the Board
- [x] 2.2 Panel: folded brief, newest step, diff while the worker writes; the way to the diff next to Merge
- [x] 2.3 Sidebar groups; a Task the coordinator handles; chips for every Task a message went to
- [x] 2.4 Board: wording of passes, deferred features, the More menu
- [x] 2.5 Adding a folder that doesn't exist yet
- [x] 2.6 Demo for all of it; Success Condition 6; web checks green
- [x] 2.7 From the demo run (`acceptance/report-demo.md`, defects 2 to 7 and the notes beside the scenarios): a Task the coordinator handles is on the Board too; the Diff tab is never older than the count beside it, however it was opened; "Deferred" in the chosen language; "needs you" counts the same Tasks in the sidebar, and the live bar, the heading above the cards counts the cards, and a review that waits for an approval belongs to them; the Copy button never covers text; reading further up isn't interrupted by an update. The demo shows what it couldn't: the worker finishes while its Diff is open, the coordinator leaves a Task, a message to three Tasks, a feature built by two Tasks. Folding the other sidebar groups isn't wanted
- [x] 2.8 From the live run (`unattended-chains/acceptance/report-live-k.md` P1 and `report-live-l.md` 1 and 4): what each running Task does stays in view at the end of the conversation, in the live bar and in the sidebar, also when its row is far above and the coordinator is idle; the elapsed time starts with the work

## 3. Claude: review and acceptance

- [x] 3.1 Review, rerun the checks, merge, rerun on `main`
- [ ] 3.2 `acceptance/scenarios.md`; demo and live run (Success Condition 7)
