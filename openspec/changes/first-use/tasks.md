# Tasks

## 1. Codex: protocol and server

- [x] 1.1 Consent and refusal codes for adding a folder; tests for Success Conditions 1 and 2
- [x] 1.2 Board of a repository without commits; test for Success Condition 3
- [x] 1.3 Draft with the project's coordinator and model; tests for Success Condition 4
- [x] 1.4 Run the server and protocol checks; all green

## 2. Gemini: web without protocol changes

- [x] 2.1 Interface language from the browser and Settings; tests for Success Condition 5
- [x] 2.2 Remove the Files section with its texts, demo data and styles; Success Condition 8
- [x] 2.3 History opens at the newest event with the briefing collapsed; tests for that part of Success Condition 7
- [x] 2.4 Run the full checks; all green

## 3. Gemini: web on top of group 1

- [x] 3.1 Offer to create the repository or the first commit, with demo states; tests for Success Condition 6
- [x] 3.2 Draft without a dialog and the reason of a failed draft, with demo states; tests for the rest of Success Condition 7
- [x] 3.3 Run the full checks; all green

## 5. Gemini: fixes from the browser acceptance

Findings and screenshots: `acceptance/report.md`.

- [x] 5.1 A failed draft is readable inside the narrow empty Board card: reason and agent at full width, buttons below, nothing overlapping, in both languages and at 768 px (C4)
- [x] 5.2 History shows the text of every status event that has one, so a failed draft's reason is there, also after a reload (C5); a test for it
- [x] 5.3 No internal names on screen: "M8", "M1–M7" and "?demo=m8" leave the texts a person sees, in both languages; the history notice describes what the list holds now
- [x] 5.4 In Chinese, History's status badges, event labels and the "Draft board" title are Chinese
- [x] 5.5 Run the full web checks; run C4 and C5 again in the browser in both languages and append the result with screenshots to `acceptance/report.md`

## 4. Claude: review and acceptance

- [ ] 4.1 Review each diff and rerun the checks in the worktree and on `main`
- [x] 4.2 README in both languages: the new first steps
- [ ] 4.3 Browser check with `acceptance/scenarios.md`; record it in `acceptance/`
