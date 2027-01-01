# Tasks

## 1. Codex: server

- [x] 1.1 A passing error while a worker's state folder is opened or linked leaves the Task, its messages and its conversation for another try (`sessions/manager.ts`, `m8/tasks.ts`); tests for Success Condition 1
- [x] 1.2 A connected worker whose checkout has moved gets a new connection with the permissions for the present one before the prompt; test for Success Condition 2
- [x] 1.3 The update after a Merge uses the case title that the report gives (`board/junit.ts`, `board/upkeep.ts`); test for Success Condition 3
- [ ] 1.4 Run the affected server suites and the typecheck; all green

## 2. Claude: review

- [ ] 2.1 Review, rerun all checks, merge, rerun on `main`
