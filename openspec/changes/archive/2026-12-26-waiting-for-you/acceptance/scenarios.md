# Acceptance: waiting for you

The rules are in `../../fewer-approvals/acceptance/scenarios.md`. The live steps use the same server with a second project, for example a clone of the finished first one.

## Live

| Step | Do | Expect |
|---|---|---|
| L1 | Open project B while a Task in project A becomes Ready or asks something | Within seconds project A shows a number and the tab reads "(1) Yggdrasill" |
| L2 | Settle it in project A | The mark and the number in the tab are gone |
| L3 | Leave an approval, a question or a Ready Task open for two minutes | It says "waiting 2 min" in the tray, the Task panel and the Board rail |
| L4 | Type half a message, reload; switch to project B and back; send it, reload | The text is there after the reload, isn't in project B, and doesn't come back after sending |
| L5 | Type a message with a Chinese input method if possible, otherwise with composition events | No lost or doubled characters |
| L6 | Run a Task that names no feature, for example "tidy the README" | The Board rail lists it as running |
| L7 | Look at the Board right after the first Task's tests passed and before any test is linked | No "matches no sample" problem |
| L8 | Add the clone of the finished project, run its tests on the Board | Features whose agreed samples all pass count as Merged and not as Planned. A feature with only inferred samples stays Planned, as the spec says |
| L9 | Look at the filters of the Board | No "Verified" while nobody set up hidden acceptance |

## Demo

| Step | Do | Expect |
|---|---|---|
| D1 | Conversation with several Ready Tasks | Each has one line with Merge above the composer, and nothing needs scrolling to be found |
| D2 | Double-click Merge on the first line | Only that Task merges |
| D3 | Settings → Browsers: turn notifications on, once allowed and once refused | On, or off with an explanation. No permission is asked before that click |
| D4 | With notifications on, hide the tab until an item arrives, once with one and once with two tabs open | One notification with project and kind, no command text. Clicking it opens the project |
| D5 | Board with work that names no feature, with and without decisions | The rail lists it, and "No decisions pending" doesn't stand alone |
| D6 | Icon rail, 400 px, dark, Chinese | Marks are readable, nothing overflows, no English left |
