# Tasks

## 1. Codex: server

- [x] 1.1 Deliver waiting messages with the first prompt and together later; tests cover Success Condition 4
- [x] 1.2 Repair conflicts by merging the target into the worker's checkout; tests cover Success Condition 3, and kills at each step
- [x] 1.3 Remember the Merge click, let it be taken back, and carry over the approval; tests cover Success Conditions 1 and 2
- [x] 1.4 Clean up merged workers that hold only ignored files; tests cover Success Condition 5
- [x] 1.5 Write readable commit subjects; tests cover Success Condition 6
- [x] 1.6 Run the full checks; all green

## 2. Gemini: web

- [x] 2.1 Show the waiting merge, its take-back and its fallback reason on the Task row, the Task panel and the Board rail, in the app and the demo; tests cover Success Condition 7
- [x] 2.2 Run the full checks; all green

## 3. Claude: review and acceptance

- [x] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [x] 3.2 UI acceptance on the demo and a live server, with a real conflict and three merges in a row
