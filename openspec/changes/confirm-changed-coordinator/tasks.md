# Tasks

## 1. Codex: server

- [x] 1.1 A settings save that leaves the coordinator choice as it is keeps the confirmed provider and the session; the tests for Success Conditions 1 and 2 fail before the change where they should and pass after it
- [x] 1.2 Give the refusal its own code on messages and the start request, and report it in the conversation when no message is involved; the tests for Success Condition 3 pass
- [x] 1.3 Run the full checks; all green

## 2. Gemini: web

- [x] 2.1 Add "Confirm and send" to the refused message; tests cover Success Condition 4
- [x] 2.2 Add the same confirmation to the Board's request buttons and the coordinator notice; tests cover Success Condition 5
- [x] 2.3 Add it to refused answers, Task confirmations and redirects to the coordinator; tests cover the rest of Success Condition 5
- [x] 2.4 Give the demo the changed-profile state, reachable by a documented URL parameter (`?demo=m8&coordinator=changed`, `changed-wake`, `changed-busy`; see `apps/web/src/api/m8-stub-board.ts`)
- [x] 2.5 Run the full checks; all green

## 3. Claude: review and acceptance

- [ ] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [ ] 3.2 Write the UI scenarios in `acceptance/`; another worker runs them on the demo and live
