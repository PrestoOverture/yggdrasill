# Tasks

## 1. Codex: protocol and server

- [x] 1.1 One-parent candidates, the candidate record, cleanup and recovery; tests for Success Conditions 1 to 3
- [x] 1.2 Message tool, fallback, identity and message edit; tests for Success Conditions 4 and 5
- [x] 1.3 Checks and evidence from the pinned local Board, Merge without the Board file, deleted Board file, Tasks from before; tests for Success Conditions 6 and 7
- [x] 1.4 Run the server and protocol checks; all green

## 2. Gemini: web

- [x] 2.1 Commit preview and message edit in the Merge tab, with demo states; tests for Success Condition 8
- [x] 2.2 Badge only for a shared Board, and sharing from a menu, with demo states; tests for Success Condition 9
- [x] 2.3 Run the full checks; all green

## 4. Gemini: fixes from the live acceptance

Findings and screenshots: `acceptance/report.md`.

- [ ] 4.1 An unsaved message edit disables every Merge button of that Task in this browser (Merge tab, conversation card, ready tray, Board card), each with the reason and a way to the edit; a test for it
- [ ] 4.2 The texts of a project without a Board no longer tell the person about a file in the repository: the Board is kept on this computer until they share it; both languages
- [ ] 4.3 The diff summary in the Merge tab isn't cut off at 340 px panel width
- [ ] 4.4 Run the full web checks; all green

## 3. Claude: review and acceptance

- [ ] 3.1 Review each diff and rerun the checks in the worktree and on `main`
- [x] 3.2 README in both languages: what a Merge writes and when the Board is shared
- [x] 3.3 Live check with real agents with `acceptance/scenarios.md`; record it in `acceptance/`
