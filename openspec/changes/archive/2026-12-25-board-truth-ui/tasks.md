# Tasks

## 1. Gemini: web

- [x] 1.1 Highlight the server's feature lists for the five counts, add the "N Tasks merged" line and list, and the clickable facts under "No decisions pending"; unit tests cover a planned feature without a Task and a problem that exists only on a Task
- [x] 1.2 Add the publication badge with "Commit to <branch>", the diverged state and its three choices; tests cover one request on a double click, a refusal with a path, and a stale choice
- [x] 1.3 Show check health, unbound tests and the one-click requests to the coordinator; tests cover each state, a request sent once, a failure and no coordinator
- [x] 1.4 Show the older-binding note on the Ready card, the Task panel and L2, and replace the "unfalsified" wording; tests cover English and Chinese
- [x] 1.5 Give the demo every state above, reachable by clicking or by a documented URL parameter, and list them in the handoff
- [x] 1.6 Run the full checks; all green

## 2. Claude: review and acceptance

- [x] 2.1 Review the diff and rerun the checks in the worktree and on `main`
- [x] 2.2 Write the UI scenarios in `acceptance/`, including the coordinator approvals and blocked reviews from 35.1–35.3
- [x] 2.3 Another worker runs them in headless Chrome on the demo and on a live server; every step passes, with screenshots (2026-12-25: first run 18 pass and 6 fail, `acceptance/report.md`; after group 3 the failed steps and the ones it touched all pass, `acceptance/report-2.md`)

## 3. Gemini: rework after acceptance

Each item names the step or finding in `acceptance/report.md`. A unit test covers each one that can fail in a test.

- [x] 3.1 Steps 8, 9, 12: with a filter on, the Tree shows every matching feature at full strength and every other one dimmed, whatever its salience, as the Graph does; a selected or needs-you feature that doesn't match is dimmed too
- [x] 3.2 Step 18: the Ready row in the coordinator conversation shows "Checked with frozen binding (rev N)" next to Merge
- [x] 3.3 Step 19: no "unfalsified" text a person can see, in subtitles, tooltips, labels and rails; a test covers a branch with both verified and unverified passes
- [x] 3.4 Step 22: at 720×800 the two-versions panel, the refusal and the Tree's branch subtitles are fully readable in both languages; check 1280 and 1024 again
- [x] 3.5 The two versions can be told apart when both have the same revision number, using only what the server already sends; if it sends nothing to tell them apart, say so in the handoff
- [x] 3.6 "No coordinator is set up" disappears once a coordinator is set
- [x] 3.7 After an action removes or disables the control that had the keyboard focus, the focus moves to a sensible place nearby and not to the page body
- [x] 3.8 Run the full checks; all green
- [x] 3.9 (Claude, after 3.1–3.8 are merged) When an interrupted publication needs review, the refusal next to the badge says so in the interface language and gives the server's next step, instead of "Local changes are in the way"; a test covers English and Chinese
