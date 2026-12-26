# Tasks

## 1. Codex: protocol and server

- [x] 1.1 The two optional marks on conversation messages; old entries still parse
- [x] 1.2 Set `stopped` on Stop and `failure` on a failed turn; tests for Success Conditions 1 and 2
- [x] 1.3 Readable reason, briefing without repeated messages, empty model; tests for Success Conditions 3 to 5
- [x] 1.4 Run the server and protocol checks; all green

## 2. Gemini: web

- [x] 2.1 Both marks in the transcript, with demo states; tests for Success Conditions 1 and 2
- [x] 2.2 Model names and the header's reason; tests for Success Condition 6
- [x] 2.3 Focus after Stop, settings and notice buttons; tests for Success Condition 7
- [x] 2.4 Run the full checks; all green

## 3. Claude: review and acceptance

- [ ] 3.1 Review the diff and rerun the checks in the worktree and on `main`
- [ ] 3.2 Browser check with `acceptance/scenarios.md`; record it in `acceptance/`
