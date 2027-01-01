# Tasks

## 1. Codex: protocol and server

- [x] 1.1 Checkouts outside `.git` and outside the project. First look at how comparable tools place them and what the sandbox, `npx` caches, path lengths and disk boundaries need, and write the choice with its reasons into `design.md`; tests for Success Condition 1
- [x] 1.2 Activity of a running Task in the protocol and its updates; tests for Success Condition 3
- [x] 1.3 Binding a merged Task's tests; tests for Success Condition 4
- [x] 1.4 Coordinator wording; tests for Success Condition 5
- [x] 1.5 Run the server and protocol checks; all green
- [ ] 1.6 From the review: the integration checkout of a merged Task goes once nothing needs it, also those left from before; now each stays, with its installed packages
  Two checkouts of a repository with the same ID: neither is removed
- [x] 1.7 From Codex's review, each with a test that fails first:
  - A resumed Task runs only in its own checkout, also when its saved path now leads to another one
  - A profile check can't write in the checkout folder or read a checkout in the earlier place
  - Parameterised tests: the tests of a Merge are matched with the declaration, as the Board does; when more are new than the coordinator gets, it is told how many

## 2. Gemini: web without protocol changes

- [x] 2.1 Scrolling and the bars at the bottom; tests for Success Condition 6
- [x] 2.2 Commit subject next to every Merge button, the coordinator's reply on the Board, the worker pool before saving; tests for those parts of Success Condition 7
- [x] 2.3 Run the full web checks; all green

## 3. Gemini: web on top of group 1

- [x] 3.1 Activity of a running Task in its row and on the Board, with demo states; tests for that part of Success Condition 7
- [x] 3.2 Run the full web checks; all green

## 4. Claude: review and acceptance

- [x] 4.1 Small fixes found in the report: the first commit and the README (Docker is optional), the commit guidance
- [ ] 4.2 Review each diff and rerun the checks in the worktree and on `main`
- [ ] 4.3 Live run for Success Condition 2 and the web steps; record it in `acceptance/`
