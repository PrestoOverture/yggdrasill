# Tasks

## 1. Codex: protocol and server

- [x] 1.1 Coordinator guidance; tests for Success Conditions 1 and 3
- [x] 1.2 Note with an approval; tests for Success Condition 2
- [x] 1.3 Processes left behind; tests for Success Condition 4
- [x] 1.3b From the live acceptance of `clean-history`: the process of a finished "Draft board" session ends with it (it still ran 18 minutes later); the draft takes over the project's own test command (such as the `test` script) instead of a wider one that fails; tests for both
- [x] 1.4 Run the server and protocol checks; all green

## 2. Gemini: the Board as the place to work

- [x] 2.1 Composer on the Board and "Ask an agent" in place, with demo states; tests for Success Condition 5
- [x] 2.2 Waiting items on an empty Board, unread replies, activity in the header, return without a loading screen; tests for Success Condition 6 and the first part of 7
- [x] 2.3 Up next, "Working now"; tests for Success Condition 8
- [x] 2.4 Run the full checks; all green

## 3. Gemini: before Merge

- [x] 3.1 Note before Merge in all four places (needs group 1); tests for the rest of Success Condition 7
- [x] 3.2 Diff tab; tests for Success Condition 9
- [x] 3.3 Agents that couldn't be checked start collapsed
- [x] 3.4 Run the full checks; all green

## 3b. Gemini: rework after the live acceptance (`acceptance/report.md`)

- [x] 3b.1 One entry per working Task in the rail, and a unit for the filter pills; tests (finding 2)
- [x] 3b.2 After a failed start the line above the composer doesn't show a green "sent" (finding 1, second half); test
- [x] 3b.3 English in the Chinese interface: the change summary on Ready cards and the Merge tab, "WORKER", "主 AGENT", the mode name in the Task log, the path example; one word for the diff everywhere (findings 4 and 8)
- [x] 3b.4 Units in "6 项 · 10 项未验证"; feature names cut off although there is room; the selection box of a branch with two lines; in the Merge tab the note and the button visible without scrolling at 1440×900 (findings 6 and 7)
- [x] 3b.5 Run the full checks; all green

## 4. Claude: review and acceptance

- [x] 4.1 Review each diff and rerun the checks in the worktree and on `main`
- [x] 4.1b Fix by Claude: a switch such as `..._TOKEN_...=1` in the server's environment is no secret to hide; it broke every session (finding 1)
- [x] 4.2 Live check with real agents with `acceptance/scenarios.md`; record it in `acceptance/`
