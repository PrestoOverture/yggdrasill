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

## 4. Codex: server rework after acceptance

- [x] 4.1 A coordinator that isn't running reports the changed configuration on every read while messages wait, and open pages learn of it when the profile is saved, without a refused start first. It is worked out from the confirmed and the current configuration, so undoing the edit clears it. Tests cover save, reload, server restart, undo and confirm
- [x] 4.2 Run the full checks; all green

## 5. Gemini: web rework after acceptance

- [x] 5.1 A double click in the Board's rail never acts on something that moved under the pointer after the first click. This holds for "Confirm and send", card answers and approval options: a second click must never reach another card's "Allow once". A later, separate click works as usual. Check it in a real browser at 80, 300 and 500 ms
- [x] 5.2 While a refused draft or request offers "Confirm and send", the waiting notice shows only the count, without its own button
- [x] 5.3 Run the full checks; all green

## 3. Claude: review and acceptance

- [x] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [x] 3.2 Write the UI scenarios in `acceptance/`; another worker runs them on the demo and live
