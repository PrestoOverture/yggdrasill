# Tasks

## 1. Codex: protocol and server

- [x] 1.1 Protocol: the list of changes on the refusal and the conversation, the reset time and start of a quota error; old records still parse
- [x] 1.2 Keep the parts of the confirmed configuration and derive the changes; tests for Success Conditions 1 and 2
- [x] 1.3 Read the reset time from the adapters and end quota errors; tests for Success Conditions 3 and 4
- [x] 1.4 Run the server and protocol checks; all green

## 2. Gemini: web

- [x] 2.1 The changes in the composer's notice, the coordinator notice, the cards and the Board; no contradicting note
- [x] 2.2 The reset time or start time in the quota banner
- [x] 2.3 Agents whose check failed in Settings → Agents
- [x] 2.4 Demo states for all three, tests for Success Conditions 5 and 6, and the full checks; all green

## 3. Claude: review and acceptance

- [x] 3.1 Review the diff and rerun the checks in the worktree and on `main`
- [x] 3.2 Browser check with `acceptance/scenarios.md`; record it in `acceptance/`
