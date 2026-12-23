# Dogfood notes (start: see date below)
## Jobs
J1 (given) vague request -> align on scope/stack before Tasks; change mind once after Tasks start; merged to main; run API myself + curl register/login/create/list articles.
   Starts with: README, running app, spec-only repo. Next use: run the API. Done: curl flow works on main.
J2 (given) From Board only: done / failing-untested / in progress. Fix instruction from Board; verify fix holds.
J3 (given) 2+ Tasks running: redirect one via #n; merged result reflects redirect.
Own (from README promises):
J4 "Only pings you for decisions only you can make" - count interruptions/approvals over whole run.
J5 Board truth: "test results and git changes set colours" - break something by hand in terminal on main; does Board notice?
J6 Merge when main moved underneath (I commit by hand on main while Task running).
J7 Sign-in: pair link one-time; Settings→Browsers lists/revokes.
J8 Add repo corner cases: relative path, non-git dir, same repo twice.
## Log
23:18 Add project -> native NSOpenPanel via osascript; screen locked (frontmost=loginwindow) -> silently returns {"status":"cancelled"}; UI just resets button, no message, no path field. README says "add by absolute path" but UI has no path input. ENV BLOCK + finding (no fallback).
23:19 RESCUE: guessed POST /api/projects {path} from devtools. Errors good: relative/non-git/subdir -> 400 "must be absolute existing Git repo root"; trailing slash dedup -> 200 same id.
23:21 sent vague request (asked to align first). Autonomous mode on, coord=Claude, workers Claude+Codex, max concurrent 2
23:21 APPROVAL #1 coordinator: 'git ls-files | head && wc -c' read-only cmd needs Allow once (autonomous applies to workers only)
23:22 Coordinator posted scope/stack question card (good: nothing sent yet, phases, alternatives). Markdown shown raw (**bold**) in card. Answer box is single-line input at bottom of card.
23:24 Answered scope 'go with defaults + PORT env + README'. Coordinator made Task #1 (Claude) only (phase A), Board created w/ 1 feature. Worker asked: brief says 422 dup, spec says 409 -> answered 409 (coordinator brief contradicted spec = coordinator miss, worker caught it). INTERRUPTION #3
23:24 Yggdrasill committed 3 'ygg board:' commits directly on user's main (no prompt). Board behaviour still says dup->422 after I answered 409 (check if updated later).
23:33 CHANGE OF MIND sent via conversation while #1 running: drop comments completely.
23:35 Coordinator handled change well: board trunk updated, forwarded to #1, phase B list updated, will check in review.
23:41 #1 'Interrupted'. Checks failed (Runner): confined check 'npm ci && npm test' -> prisma generate postinstall downloads engine from binaries.prisma.sh -> EPERM (no net in check sandbox). Coordinator's recommended stack (Prisma) clashes with its own check sandbox. Coordinator asking approvals #4,#5 for read-only 'ls ~/.cache/prisma'. Status 'Interrupted' gives no reason at top of panel; reason only in Checks tab.
23:42 approval #6 (git show ...) coordinator.
23:44 Decision card (legit): Prisma engine offline. Options A/B/C clear. Chose A. Interruption #7
23:45 approval #8 (prisma warm, rm -rf own scratch; needed 'Show full command' to vet - truncated by default)
23:49 approval #9 (ls/cat read-only)
23:50 approval #10 (find/env read-only). Coordinator debugging prisma cache location (sandbox HOME?)
23:51 approvals #11 (ls), #12 (cp engine into ~/.cache/prisma). Total coordinator approvals so far ~10.
23:52 approval #13 offline verification run (scratch).
23:54 #1 working again after cache fix. Coordinator's explanation clear.
23:58 Option A FAILED: rerun check same EPERM download error. Coordinator's offline verification didn't model the real check runner.
23:59 approval #14: coordinator debug harness (local http server on 18999 as fake mirror). Rabbit hole on env issue.
00:01 Coordinator changed Board testCommand to hard-code ~/.cache path + engine id (flagged limitation honestly). No approval asked for changing test command.
00:05 Check passed presumably; #1 Reviewing. approval #15 (coordinator review git show).
00:06 approval #16 (review read-only)
00:08 approval #17 (coordinator smoke test server on 4567 in scratch, good practice)
00:09 approval #18 REJECTED: coordinator used broad 'pkill -f "node --import tsx src/server.ts"' (could kill unrelated servers). Sent message asking for PID kill. Earlier approved cmd #17 used pkill -f "$W" (scoped, OK).
00:11 Coordinator review sent #1 back for rework: .env PORT ignored; PUT /user dup should be 422 per spec (my answer said 409 for PUT too; it applied my own rule 'spec wins'). Good review quality. approval #19 (ps).
00:13 FINDING: coordinator wrote memory to ~/.claude/projects/<conduit>/memory/ (user's personal Claude Code dir, outside repo; README says agents never write to your agent settings - that's about workers but still). Not done by me. Also: run-b exists on the same machine -> broad pkill could have hit another project's server. Coordinator's first smoke server hit port 3000 'taken'.
00:15 Set Max concurrent Tasks 2->4.
00:17 approval #20 smoke test w/ PID kill (learned).
00:18 #1 Ready (attempt 6, 45 tests). Coordinator claimed 'no such instruction (409 on both) was given' - FALSE, I gave it via worker's question card. Coordinator misreports history. Merge button lives on the task row ~1800px up in conversation; footer '1 ready' text.
00:19 Clicked Merge (3 clicks total incl. 2 JS clicks with no visible feedback for a few seconds). Task -> 'Merging', Attempt 8 (was 6). Unclear whether extra clicks made extra attempts.
00:22 MERGE FAILS SILENTLY: POST .../land 202, task flips Merging->Ready, Attempt++ (6->12), main unchanged, no error anywhere in UI. Asked coordinator.
00:23 TRAP: my message to coordinator contained '#1' mid-sentence -> routed to Task #1 worker (→ Backend skeleton...), which per panel hint 'clears its current candidate and starts a new turn'. #1 now Working again.
00:25 Worker diagnosed untracked .DS_Store in main checkout (created ~00:15, not by me). Removed it.
00:26 MERGE LANDED after removing .DS_Store -> root cause confirmed: untracked file in main checkout makes Merge silently bounce. main=bca50fb. ~25 min lost.
00:29 Coordinator did NOT start phase B after merge (said it would). Nudged.
00:29 J1 partial: Phase A API from main works from outside via curl on 4610 (register 201, login 200, dup 409, no token 401). node_modules/.env/dev.db in main checkout (ignored).
00:31 Coordinator split phase B into #2 profiles -> #3 articles+fav+tags (sequential, waits for #2 merge) - silently changed agreed 'parallel' plan; also count '13 + 4 = all 16' inconsistent. Asked to run in parallel.
00:34 Coordinator cancelled #3 (can't remove dependency) and recreating. Sidebar 'Done 2' seems to include cancelled #3. #2 Reviewing already.
16:55 RESUME after usage-limit stop (00:35) + Mac restart (16:23). Server restarted by operator.
16:56 After restart: browser still signed in (no re-pair needed). #2 Ready, #4 Failed 'Internal error: 5-hour limit', banner 'Coordinator quota exhausted - choose another model in the profile' still shown though limit reset at 04:10. Coordinator header dot red.
16:57 J2 Board read: Merged 0 / Verified 0 / Problems 0 / Working 0; Auth, Profiles, Articles all 'untested'; 'No test runs yet'. Attention rail only shows #2 ready ('Not reviewed' tooltip 'coordinator session is unavailable'). #4 Failed NOT on Board. Board cannot answer 'what is done' (Auth merged w/45 tests shows untested).
16:56 Clicked Board 'Run tests' (running). Sent coordinator resume msg (avoided '#n').
16:58 Send failed: first 'Coordinator configuration changed. Select coordinator again', then 'server not reachable' - OPERATOR RESTARTED SERVER around then -> treat as environment, not finding. Operator also changed Add project to path-field fallback.
16:58 J8 path field: '~/...' rejected w/ generic 'must be absolute...' (no tilde expansion/hint); trailing-slash duplicate -> dialog closes, no duplicate project. 'Coordinator configuration changed. Select the coordinator again' recurs after reload -> real state, blocks sending.
16:59 STUCK: stale quota banner (reset 04:10, now 17:0x) + 'Coordinator configuration changed. Select the coordinator again' on every send. Re-selecting Codex->Claude leaves Save disabled; Recheck says Logged in; Try again does nothing.
17:00 Unblocked by typing explicit coordinator model 'opus' + Save (Save had been disabled when only re-selecting). Workaround = product knowledge user wouldn't have unless reading banner literally. Resent resume msg.
17:01 J3: sent '#5 tags sorted A-Z + test' and '#2 unknown profile 404 {errors:{profile:[not found]}} + test'.
17:02 Board Run tests on main: 'Last run failed · 0 results · did not write a new JUnit report'. Problems stays 0, features stay untested.
17:02 J2 fix instruction via Board feature 'Ask an agent' (chip 'Project skeleton and user auth rev 7' on composer): make Board test run report results. Auth feature behaviours shrank from 6 to 3 (register/login/current-user lines gone).
17:04 #2 redirect result: worker made NO changes, claims existing tests cover 404 unknown user; coordinator approved 'identical patch'. Need to verify body matches {errors:{profile:[not found]}}. Approved coordinator npm test w/ junit in main checkout.
17:05 #2 merged first click. curl: unknown profile 404 body matches redirect (already). follow/profile 500 until I ran prisma generate (stale client after merge changed schema; no hint from app/README to regenerate).
17:05 approvals continue for Board-fix investigation (npm test/vitest runs). Done count 3 now.
17:07 #5 worker done: merged main into 4 conflicting files, 122 tests pass. But status 'Interrupted', 'No integration checks recorded yet', no reason shown.
17:08 Coordinator Board fix: testCommand w/ JUnit -> node_modules/.cache/junit.xml + 8 samples linked to tests. Clicked Run tests to verify.
17:10 J2 FIX HOLDS: Board run 69 results, Auth 'passed · not falsified' green. Profiles/Articles still untested (no samples). Merged 1 (#1 not counted?).
17:10 J6: committed d3d302c (README note) by hand on main while #5 open. #5 still 'Interrupted'; coordinator investigating merge-tree.
17:14 #5 can't merge (conflict fixes on stale base; no rebase possible) -> coordinator made #6 'Land articles...' copying #5 files onto current main. Task churn: #3 cancelled, #4 failed, #5 stuck, #6. J3 redirect must survive the copy.
17:16 J3: #6 candidate tags.ts sorts A->Z case-insensitive (redirect carried through #5->#6 copy). Candidate lacks my d3d302c README commit (base older) -> merge will test main-moved.
17:21 J6 GOOD: coordinator review caught #6 overwriting my hand commit's README section; sent back; fixed. #6 Ready.
17:22 #6 merged first click; my README note preserved.
17:22 J1 DONE: curl on main: register 201, login, create 201 x2, list 2 (no body), ?tag filter, get, tags A-Z [Alpha,beta,gamma,zeta] (J3 holds), favorite, feed 401 no token, comments 404.
17:23 J5: committed break 5100460 (register 201->200) on main; Board still showed HEAD f80a6b3 3s later; clicked Run tests.
17:24 J5: Board run on 5100460 -> Auth FAILED, Problems 1, 5 failed samples in rail; Profiles/Articles stay 'untested' (no samples) though their tests too fail. Reverted break.
17:26 Second Board run labelled '5100460 completed 17:24' (first on same SHA failed 17:22) - revert was written mid-run; run may read working tree but label old SHA (uncertain). After revert Auth shows 'stale'. Resolved approvals leave no trace in conversation (no audit of what I allowed). Approx total coordinator approvals: ~33 (1 rejected); worker approvals 0 (autonomous).
17:28 Report written; tab closed.
