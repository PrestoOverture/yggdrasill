# Tasks

## 1. Codex: server

- [x] 1.1 Record a publication durably before it touches the checkout, and clear the record when it ends; a test kills the publish at each point named in Success Conditions 1–3 and fails on the current code where recovery is missing
- [x] 1.2 Recover at startup with Merge's reversal rules and before other work on the project; the tests from 1.1 pass
- [x] 1.3 Refuse unsafe recovery with the path and the next step; the test for Success Condition 4 passes
- [x] 1.4 Run the full checks; all green

## 2. Claude: review and acceptance

- [ ] 2.1 Review the diff and rerun the checks in the worktree and on `main`
