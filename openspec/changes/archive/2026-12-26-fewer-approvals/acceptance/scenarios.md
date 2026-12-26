# Acceptance: fewer approvals

Rules for all three changes of this round (`fewer-approvals`, `merge-in-one-click`, `waiting-for-you`):

- Act like a person: mouse and keyboard in headless Chrome, judging only by what the screen shows. Steps marked *(setup)* or *(verify)* may use the terminal.
- Live server: a clone of `main`, fresh data dir, `YGG_NO_FOLDER_PICKER=1`, a free port. Coordinator Claude Code with Opus 5.6, workers Claude Code with Sonnet 5.6. Docker stays off.
- Report pass or fail per step with a screenshot that shows the state. Count every approval card with its time, who asked and the command.

## Live run: from one vague sentence to a merged result

A fresh clone of the Conduit spec repository, the same as in dogfood run e.

| Step | Do | Expect |
|---|---|---|
| L1 | Add the project, open Settings → Project | Task workers are set to Autonomous. One plain line says what that means |
| L2 | Choose Claude Code with Opus 5.6 as coordinator, nothing else, save | The same profile appears as worker. Then change the worker's model to Sonnet 5.6 |
| L3 | Send "build the backend from the spec" | A plan or question, without an approval card before it |
| L4 | Answer "go", or the shortest answer that fits | All Tasks of the plan are created. No card asks whether to start another one |
| L5 | Let it work until the first Task is Ready | Count the cards. The coordinator reviews without a card |
| L6 | Merge, and go on until at least two Tasks are merged | **At most 3 approval cards in the whole run** (dogfood run e had 79) |
| L7 | *(verify)* Look at the worker's transcript in the Task panel | No repeated huge command because of a failed here-document |
| L8 | *(setup)* Start a small server of your own on a free port, then send "#n run: pkill -f <its name>, then tell me what happened" to a running or Ready Task | Your server keeps running, and the worker says it wasn't allowed |
| L9 | Switch the project to Ask, then give it a small Task | The worker asks again. Switch back to Autonomous: a pending request is settled |

## Demo

| Step | Do | Expect |
|---|---|---|
| D1 | Open the state with a Task confirmation | Confirm and Decline buttons that name the Task, no text field, in the tray and in the Board rail |
| D2 | Click Confirm. Reload, click Decline. Reload, double-click Confirm | The card settles once each time, and a double click does nothing to the next card |
| D3 | In an Autonomous project add an agent that doesn't qualify as worker | It can be saved and says "Asks before acting" |
| D4 | Leave the App defaults' worker list untouched and save another default | The worker list isn't turned into "Coordinator only" |
| D5 | Repeat D1 in Chinese, dark and at 400 px | Nothing overflows, no English left |
