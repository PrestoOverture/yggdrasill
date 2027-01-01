# Tasks

One group at a time, in order. Each ends with the affected server suites and the typecheck green.

## 1. Codex: start and proof

- [x] 1.1 Protocol, additive: what a Task builds on (Task and candidate); what a wait waits for, as a code and not only as an English text; merging a line with its exact candidates and its result; the Ready entry of the Board (Task below, line that can be merged, reason when not). All of it now, so that the web can start after this group
- [x] 1.2 Eligibility, one line, the limits and the order of the queue
- [x] 1.3 Worker base, candidate, diff, flags, review and revert control against the candidate below; hidden packages
- [x] 1.4 The server refuses a Merge, and a rebase and retest, of an upper Task while the lower is unmerged
- [x] 1.5 Tests: Success Conditions 1 (four clicks), 4, 6, 7

## 2. Codex: changes below

- [x] 2.1 Leaving Ready, dropping checks and reviews, late results, restart
- [x] 2.2 Rebuild from the bottom up with the recorded base as the merge base; approval; conflicts
- [x] 2.3 Discarded, cancelled, failed: one wake; the coordinator's choice to move to the branch or discard
- [x] 2.4 Tests: Success Conditions 2 and 3

## 3. Codex: merging a line

- [x] 3.1 One request for the named candidates, one by one, stop and notice, restart in between
- [x] 3.2 The Board's Ready entries; no credit before the Merge
- [x] 3.3 Tests: Success Conditions 1 (one click) and 5

## 4. Codex: coordinator

- [x] 4.1 Briefing and the tool's texts; the project's list of Tasks names what each builds on

## 5. Gemini: web (after group 1 is merged)

- [x] 5.1 Waiting texts, "On top of #n", "Merge #n first"
- [x] 5.2 Merging a line, with its list and the notice when it stops, in the conversation, the Ready bar, the panel and the Board
- [x] 5.3 The diff of the whole line
- [x] 5.4 Demo with a line of four, one of them waiting; tests: Success Condition 8

- [x] 5.5 From the review: in the Ready bar a line is one group. Its first row names the line ("3 个任务，按顺序合并") and holds the main button, "Merge #2 to #4"; below it each Task takes one compact row (number, title, subject, its own Merge or "Merge #n first"), and a note before Merge is one line that opens on a click. The list before the click opens right there. Nobody has to scroll in the bar to find the line's button, at 1440 and at 900 px, with five Tasks that all have notes. A Task outside a line looks as before
- [ ] 5.6 From the demo run (`acceptance/report-demo.md`): at 900 px with the panel open no text of a Ready row lies under its buttons and the title stays readable; the list before "Merge #2 to #6" shows all five Tasks with their notes or makes it obvious that it goes on, and its button stays in reach; readable text on the open button; Escape and a click outside close the list; a line that stopped says so once in each place

## 6. Claude: review and acceptance

- [x] 6.1 `acceptance/scenarios.md`
- [x] 6.2 Review each group, rerun the checks, merge, rerun on `main`
- [ ] 6.3 Live run (Success Condition 9); README in both languages
