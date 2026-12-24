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
- [ ] 2.3 Another worker runs them in headless Chrome on the demo and on a live server; every step passes, with screenshots (first run stopped on 2026-12-24 during the live steps, before a report; run it again)
