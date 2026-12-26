# Tasks

## 1. Codex: server

- [x] 1.1 Reproduce with red tests: an update, upkeep, an acceptance signal and a review, each taken by a turn that ends in a usage limit
- [x] 1.2 Queue failed updates again, merge them, let them start at the reset time; tests for Success Conditions 1 to 4
- [x] 1.3 Keep a review waiting while a quota error with a reset time stands; tests for Success Conditions 5 and 6
- [x] 1.4 Recognise error code -32003 as quota; tests for Success Condition 7
- [x] 1.5 Run the server checks; all green

## 2. Gemini: web

- [x] 2.1 The waiting review in the Task panel, the tray and on the Board, with a demo state; tests for Success Condition 8
- [x] 2.2 Run the full checks; all green

## 3. Claude: review and acceptance

- [x] 3.1 Review the diff and rerun the checks in the worktree and on `main`
- [x] 3.2 Browser check with `acceptance/scenarios.md`; record it in `acceptance/`
