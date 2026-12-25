# Tasks

## 1. Codex: server

- [x] 1.1 Limit signals to the own sandbox for every confined role; tests for Success Condition 2 run in the real sandbox and fail before the change
- [x] 1.2 Add the `inspect` tool, and mention it in the briefing and the review wake; tests cover Success Condition 1
- [x] 1.3 Give the worker's shell its here-document and report locations; tests cover Success Condition 3
- [x] 1.4 Default new projects to Autonomous and let other agents ask instead of being refused; tests cover Success Condition 4
- [x] 1.5 Save the first worker with the first coordinator; tests cover Success Condition 5
- [x] 1.6 Drop the confirmation in turns the person started, and let the web app recognise a Task confirmation card (additive protocol field); tests cover Success Condition 6
- [x] 1.7 Run the full checks; all green

## 2. Gemini: web

- [x] 2.1 Show the default and "Asks before acting" in the settings; tests cover both
- [x] 2.2 Put Confirm and Decline on the Task confirmation in the tray, the Task panel and the Board rail, with the double-click guard; tests cover them
- [x] 2.3 Run the full checks; all green

## 3. Claude: review and acceptance

- [ ] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [ ] 3.2 Update both READMEs: Autonomous by default, the first worker
- [ ] 3.3 Run Success Condition 7 live and record it in `acceptance/`
