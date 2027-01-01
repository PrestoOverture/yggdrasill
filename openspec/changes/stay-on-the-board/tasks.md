# Tasks

## 1. Codex: protocol and server

- [ ] 1.1 Coordinator guidance; tests for Success Conditions 1 and 3
- [ ] 1.2 Note with an approval; tests for Success Condition 2
- [ ] 1.3 Processes left behind; tests for Success Condition 4
- [ ] 1.3b From the live acceptance of `clean-history`: the process of a finished "Draft board" session ends with it (it still ran 18 minutes later); the draft takes over the project's own test command (such as the `test` script) instead of a wider one that fails; tests for both
- [ ] 1.4 Run the server and protocol checks; all green

## 2. Gemini: the Board as the place to work

- [x] 2.1 Composer on the Board and "Ask an agent" in place, with demo states; tests for Success Condition 5
- [x] 2.2 Waiting items on an empty Board, unread replies, activity in the header, return without a loading screen; tests for Success Condition 6 and the first part of 7
- [x] 2.3 Up next, "Working now"; tests for Success Condition 8
- [x] 2.4 Run the full checks; all green

## 3. Gemini: before Merge

- [ ] 3.1 Note before Merge in all four places (needs group 1); tests for the rest of Success Condition 7
- [x] 3.2 Diff tab; tests for Success Condition 9
- [x] 3.3 Agents that couldn't be checked start collapsed
- [ ] 3.4 Run the full checks; all green

## 4. Claude: review and acceptance

- [ ] 4.1 Review each diff and rerun the checks in the worktree and on `main`
- [ ] 4.2 Live check with real agents with `acceptance/scenarios.md`; record it in `acceptance/`
