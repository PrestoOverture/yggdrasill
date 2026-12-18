# Dogfood Report: Yggdrasill

## Verdict

**Fix first**

**One change best supported by what happened:** Make the Coordinator and post-merge pipeline actually maintain `.yggdrasill/board.json` end-to-end — emitting a JUnit-compatible `testCommand` from the start and automatically binding newly merged source/test files to Board features and samples on merge. Across all four feature merges (`#1`, `#3`, `#5`, `#6`), the Board failed to reflect completed work (`Merged 0`, `5 untested`, `Run tests` failing for lack of a JUnit report; and even after manually running `Draft board`, merging `#5` Profiles and `#6` Comments left `Social` showing `3 features · 3 untested` and `Unmapped 3` despite 113 passing tests).

---

## Run Summary & Environment

- **Product under test:** Yggdrasill running locally at `http://127.0.0.1:4504/` (paired via one-time link, staying signed in across reloads).
- **Repo:** `/Users/kwang/projects/dogfood-runs/run-d/conduit` (started at commit `43e3e06` with only `README.md`, `spec/openapi.yml`, and `spec/SELECTORS.md`; no remote).
- **Duration:** 53 minutes wall time (`17:25`–`18:18`), 6 Tasks created (`#1`–`#6`: 5 merged, 1 cancelled), final `main` HEAD `2432076` with 113 passing `bun test` tests and clean `tsc --noEmit`.
- **Agents configured:** Coordinator = Claude Code; Worker pool = Claude Code + Codex (both `Logged in`). Task workers started on default `Ask` mode and were switched live to `Autonomous` at `17:38` after 6 approval prompts.
- **Screenshots:** Saved in `/Users/kwang/projects/dogfood-runs/run-d/shots/` (`01` through `28`).

---

## Jobs

### Job 1 — Vague request → align on scope/stack before dispatch → mid-flight change of mind → merge and verify live API
- **Origin:** Starting job, inferred from README by the run requester.
- **Outcome:** **Done with rescue**
- **Decisive evidence:**
  - Sending `"build the backend from the spec"` (`17:29`) did **not** trigger alignment. After one read-only approval (`git ls-files && wc -c $(git ls-files)`), the Coordinator immediately committed a 5-feature `.yggdrasill/board.json`, chose Node.js 22 + Express + `node:sqlite`, wrote 16 hidden Docker acceptance tests assuming `npm install`/`npm start`, and announced `"Now writing the hidden acceptance package, then dispatching the build."` ([shots/06-coordinator-rushing-no-alignment.png](/Users/kwang/projects/dogfood-runs/run-d/shots/06-coordinator-rushing-no-alignment.png)). There was no Stop/Cancel button; we had to race the Coordinator by sending `"Hold on — don't dispatch any Tasks yet!"` while it was `Using Tool…`.
  - The hidden acceptance test runner then failed because Docker Desktop was not running (`"Could not write or run the acceptance package"`), even though the README Quick Start does not list Docker as a requirement ([shots/07-alignment-proposal-and-docker-approval.png](/Users/kwang/projects/dogfood-runs/run-d/shots/07-alignment-proposal-and-docker-approval.png)).
  - Once we explicitly told the Coordinator to skip Docker and use Bun + TypeScript + `bun:sqlite` for Auth, Articles & Feeds, and Profiles, it respected the stack/scope and dispatched `#1` (Bun scaffold + Auth), queued `#2` (Profiles), and asked confirmation for `#3` (Articles) ([shots/09-two-pending-and-third-task-confirm.png](/Users/kwang/projects/dogfood-runs/run-d/shots/09-two-pending-and-third-task-confirm.png)).
  - When we sent our mid-flight change of mind to the Coordinator (`"Change of mind mid-flight: let's drop Profiles & follow from this round (cancel #2 ...) ... (either in #1 or #3)"`), the `#n` parser matched `#2` in mid-sentence and **silently routed the entire message to queued Task `#2`** instead of the Coordinator ([shots/10-hash-n-hijacked-coordinator-message.png](/Users/kwang/projects/dogfood-runs/run-d/shots/10-hash-n-hijacked-coordinator-message.png)). Clicking `Reassign` only listed other Tasks (`#1`, `#3`), not the Coordinator.
  - After re-sending without `#`, the Coordinator cancelled `#2`, added `GET /api/health` to `#1`, updated `#3`, and both `#1` (`4f34199`) and `#3` (`9421611`) merged cleanly into `main`.
  - **External verification:** Running `bun install && bun test && bun run typecheck` on `main` passed 76/76 tests and typecheck. Starting `bun run start` on port `4599` and testing with `curl` confirmed all 11 checks: `GET /api/health` → `200 {"status":"ok"}`, `POST /api/users` → `201`, `POST /api/users/login` → `200`, `GET /api/user` → `200`, `GET /api/profiles/alice` → `404` (dropped mid-flight), `POST /api/articles` → `201`, `GET /api/articles` → `200` (omits `body`), `GET/PUT/DELETE /api/articles/:slug` → `200`/`200`/`204`, followed by `404`.
- **Extra work (cost supplied by user):**
  - Had to configure Workers in `Settings → Agents` even though the README only says `"pick a coordinator agent, and start talking"` (default was `"Coordinator only — No workers are configured in the allowed pool"`).
  - Raced the Coordinator with `"Hold on"` because it skipped alignment and lacked a Stop button.
  - Instructed the Coordinator to bypass the undocumented Docker acceptance requirement.
  - Re-wrote the change-of-mind message without `#` after `#2` hijacked it.
  - Clicked through 8 manual approval prompts (4 Coordinator shell commands including read-only `git ls-files`, `docker info`, and `awk` on its own scratchpad patch; 4 Worker `#1` commands before switching Workers to `Autonomous`), plus switched out of Board mode when a hidden Coordinator approval stalled `#1`'s review ([shots/13-coordinator-review-approval.png](/Users/kwang/projects/dogfood-runs/run-d/shots/13-coordinator-review-approval.png)).
  - Opened `#1` and `#3`'s Task panels to find the `Merge` button because Conversation mode did not post a Ready-to-Merge card at the bottom of the transcript (it updated an inline row ~1000 px higher up) ([shots/14-task1-ready-to-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/14-task1-ready-to-merge.png)).

### Job 2 — Board-only situational awareness & fix instruction from the Board
- **Origin:** Starting job, inferred from README by the run requester.
- **Outcome:** **Done with rescue**
- **Decisive evidence:**
  - **During `#1` (`17:40`):** The Board accurately answered *"what is in progress"*: `Working 1` (`Auth` with spinner, listed under `Needs your attention → ACTIVE`), `Planned 1` (`Articles` dashed circle) ([shots/12-board-during-task1.png](/Users/kwang/projects/dogfood-runs/run-d/shots/12-board-during-task1.png)).
  - **After merging `#1` and `#3` (`17:54`):** Strictly from the Board, it was **impossible** to tell what was done vs. unbuilt: the Board showed `Working 0 · Planned 0 · Merged 0 · Problems 0 · Verified 0`, `HEAD 9421611 · No test runs yet`, and `Backend API · 5 features · 5 untested` — all 5 features (built `Auth`/`Articles` and unbuilt `Profiles`/`Comments`/`Fav+Tags`) rendered identically ([shots/15-board-after-round1-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/15-board-after-round1-merge.png)).
  - Clicking **`Run tests`** on the Board failed with: `Last run failed · 9421611 · 0 results · Board test command did not write a new JUnit report` because the Coordinator had written `"testCommand": "bun test"` without a JUnit reporter, and left all feature `paths: []` and all samples unbound ([shots/16-board-run-tests-junit-fail.png](/Users/kwang/projects/dogfood-runs/run-d/shots/16-board-run-tests-junit-fail.png), [shots/17-board-auth-card-untested.png](/Users/kwang/projects/dogfood-runs/run-d/shots/17-board-auth-card-untested.png)). Despite the failed test run, `Problems` stayed `0` and the right rail displayed `Nothing needs you.`.
  - Manually running **`Draft board`** (`17:59`–`18:02`) rewrote `.yggdrasill/board.json` with `bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"`, 11 features across 4 branches, bound tests, and 8 cross-feature relations. Clicking **`Run tests`** then populated 76 results: `Accounts`, `Articles`, and `Service` turned green (`Passed · unverified`), while `Social` showed `3 features · 3 untested` ([shots/19-board-after-draft-and-run-tests.png](/Users/kwang/projects/dogfood-runs/run-d/shots/19-board-after-draft-and-run-tests.png), [shots/20-board-graph-populated.png](/Users/kwang/projects/dogfood-runs/run-d/shots/20-board-graph-populated.png)). However, `Merged` read `10` (counting unimplemented `Profiles` and `Favorites & tags` because `#1` touched stub/schema files) and `Verified` read `0` with no explanation of `"Passed · unverified"` / `"unfalsified"` in the UI or README.
  - **Fix from the Board:** Clicking `Write articles` → **`Ask an agent`** attached a feature chip `[Write, edit and delete articles · rev 5]` in Conversation ([shots/21-board-ask-an-agent.png](/Users/kwang/projects/dogfood-runs/run-d/shots/21-board-ask-an-agent.png)). We instructed alphabetical `tagList` sorting across all article endpoints. `#4` finished in ~1 minute with 0 approvals, appeared directly in the Board's `Needs your attention` rail with a one-click **`Merge`** button ([shots/22-board-ready-to-merge-rail.png](/Users/kwang/projects/dogfood-runs/run-d/shots/22-board-ready-to-merge-rail.png)), merged to `a1f0019`, and automatically updated the Board test count to `77 results`.
  - **External verification:** Live `curl` `POST /api/articles` with `["zebra","apple","mango"]` returned `["apple","mango","zebra"]` on both create and `GET /api/articles`.
- **Extra work:** Manually ran `Draft board` (~2.5 min) and `Run tests` to recover a usable Board after Round 1.

### Job 3 — Parallel Tasks + `#n` mid-flight redirect
- **Origin:** Starting job, inferred from README by the run requester.
- **Outcome:** **Done with rescue**
- **Decisive evidence:**
  - Requested Round 2 in parallel; `#5` (`Profiles and follow API`) and `#6` (`Article comments API`, originally briefed for *oldest-first* listing) started concurrently ([shots/23-parallel-tasks-running.png](/Users/kwang/projects/dogfood-runs/run-d/shots/23-parallel-tasks-running.png)).
  - While both were `Working`, sent: `"#6 Redirect: list comments newest-first (createdAt DESC, id DESC) instead of oldest-first, and include an X-Comments-Count response header on GET /api/articles/:slug/comments..."` ([shots/24-hash-6-redirect-sent.png](/Users/kwang/projects/dogfood-runs/run-d/shots/24-hash-6-redirect-sent.png)).
  - `#6`'s worker received and implemented both changes cleanly.
  - **Then the Coordinator reviewed `#6`, could not see our `#6` message, treated both changes as unrequested spec violations, and automatically sent `#6` back for rework to undo them** ([shots/25-coordinator-reverted-hash-6-redirect.png](/Users/kwang/projects/dogfood-runs/run-d/shots/25-coordinator-reverted-hash-6-redirect.png)), asking: *"did you ask the #6 worker directly for newest-first ordering or the count header? ... To skip this mix-up next time, tell me when you send something straight to a task, so I don't treat it as an unrequested change."*
  - We intervened (carefully writing `"hash-6"` instead of `#6` so our reply reached the Coordinator), `#6` re-applied/kept the changes, `#5` merged to `b3556c1`, `#6` ran `Rebase & retest` cleanly onto `b3556c1` (113 passing tests), and `#6` merged to `2432076`.
  - **External verification:** `bun test` passed 113/113. Live `curl` confirmed `POST /api/profiles/bob/follow` (`following: true`), Bob's article appearing in Alice's `/api/articles/feed`, and `GET /api/articles/parallel-merge-test/comments` returning header `X-Comments-Count: 2` with `"second comment"` (id 2) before `"first comment"` (id 1).
- **Extra work:** Intervened in Conversation to stop the Coordinator from reverting our `#6` redirect, waited through an extra rework + review cycle, and avoided typing `#6` in the reply.

### Job 4 — README promises & real-world corner cases
- **Origin:** Inferred by me from README promises before opening the app.
- **Outcome:** **Done** (mixed pass/fail across sub-checks; all verified directly).
- **Decisive evidence:**
  - **4a. Pairing, Browsers tab, reload persistence:** Paired cleanly on first open; `Settings → Browsers` listed `Chrome on macOS · This browser` with sign-in/expiry timestamps and `Revoke` / `Create link for another browser`; reloading `http://localhost:4504/` preserved login, selected project, Board mode, and all 6 tasks. **Worked.**
  - **4b. Live switch to `Autonomous` workers (`Settings → Project → Task workers`):** Switched from `Ask` to `Autonomous` while `#1` was blocked on approval #6; `#1`'s pending approval resolved immediately (`Needs you 1` → `Working`) and all subsequent worker tasks (`#1`, `#3`, `#4`, `#5`, `#6`) ran with **0 worker approval prompts**. However, Coordinator shell commands still raised manual approval prompts (and had no Autonomous option). **Worked for workers; gap for Coordinator.**
  - **4c. Moving `main` + dirty working tree on Merge:**
    - *Stale candidate / moving `main`:* After merging `#5`, `#6` immediately showed `Base behind (2)` in the sidebar and `Target branch is ahead by 2 commits. Rebase & retest is recommended before merging.` with a working `Rebase & retest` button ([shots/27-task6-base-behind.png](/Users/kwang/projects/dogfood-runs/run-d/shots/27-task6-base-behind.png)). **Worked well.** (Minor UX gap: when `#5` itself was behind a Coordinator board commit `0ac5781`, clicking `Merge` on the Board rail flipped `#5` back to `Working` to re-integrate with no explanation toast, then required clicking `Merge` again.)
    - *Dirty working tree:* Adding a 1-line uncommitted edit to `conduit/README.md` (a file `#5` did not touch) caused clicking `Merge` on `#5` in both the Board rail and the Task panel's Merge tab to **fail completely silently** — zero toast, alert, or message anywhere in the UI. Reverting `README.md` (`git checkout -- README.md`) made the exact same `Merge` click succeed immediately (`b3556c1`). **Broken error feedback.**
  - **4d. Post-merge Board sync & Graph view:** Even after `Draft board` fixed the JUnit `testCommand`, merging `#5` (15 tests) and `#6` (21 tests) ran `113 results` on `2432076` but left `Social` showing `3 features · 3 untested` (`Profiles`, `Comments`, `Favorites & tags`) and `More ▾ → Unmapped 3` ([shots/28-board-after-round2-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/28-board-after-round2-merge.png)). Graph view rendered 8 clear relations only after manual `Draft board`.
  - **4e. Sidebar `Files` & auto-commits to `main`:** Expanding `Files` in the sidebar showed an unimplemented placeholder: `"Read-only project files will appear here once the files API is available."` Also, Yggdrasill committed `.yggdrasill/board.json` directly onto `main` 7 times (`ygg board: ...` as `Yggdrasill <ygg@localhost>`) before and between user merges, which caused `#5`'s candidate to go stale when the Coordinator updated the board for `#6`.

---

## Comparison Against Simplest Alternative

- **Simplest alternative:** Running `claude` (or two `claude` sessions in separate `git worktree` checkouts) directly in a Mac terminal, running `bun test` manually, and merging branches with `git merge`.
- **Actual cost observed in Yggdrasill (not directly benchmarked against CLI here):**
  - **Wall time:** 53 minutes for 5 merged tasks (Auth + Health, Articles & Feeds, alphabetical `tagList` fix, Profiles & Follow, Comments + redirect) totaling 113 passing tests and verified live endpoints.
  - **Overhead attributable to Yggdrasill:** 8 manual approval clicks (4 from Coordinator even after Autonomous workers were enabled), 2.5 minutes + manual intervention for `Draft board` + `Run tests`, 1 wasted rework/review cycle from `#6` split-brain, 1 re-sent message after `#2` hijack, 1 silent-Merge troubleshooting cycle from dirty `README.md`, and 7 unrequested `ygg board:` commits on `main`.
  - **Where Yggdrasill genuinely beat raw terminals:** Once workers were set to `Autonomous` and `Draft board` had run, `#4` (Board `Ask an agent` → 1-click Merge from Board rail → automatic 77-test refresh) and `#5`/`#6` parallel execution with `Rebase & retest` required almost zero attention and kept git worktrees cleanly isolated.

---

## Issues Ranked by Consequence to the User

1. **[High] `#n` direct-to-Task routing fights the Coordinator — both on send and on review.**
   - *Observed:* (a) Mentioning `#2` mid-sentence in a message to the Coordinator (`"... (cancel #2 ...) ..."`) silently hijacked the message to queued Task `#2`, and `Reassign` did not offer Coordinator as a destination ([shots/10-hash-n-hijacked-coordinator-message.png](/Users/kwang/projects/dogfood-runs/run-d/shots/10-hash-n-hijacked-coordinator-message.png)). (b) Using `#6` as documented to redirect a running Task succeeded on the worker, but the Coordinator could not see the `#6` message, flagged the user's changes as unrequested deviations, and sent `#6` back for rework to revert them — explicitly advising the user to also tell the Coordinator separately ([shots/25-coordinator-reverted-hash-6-redirect.png](/Users/kwang/projects/dogfood-runs/run-d/shots/25-coordinator-reverted-hash-6-redirect.png)).
   - *Consequence:* Directly contradicts the README's `#n` promise; silently drops coordinator instructions or wastes agent cycles undoing user redirects.

2. **[High] Board does not stay updated across merges and ships a broken `testCommand` from the Coordinator.**
   - *Observed:* Coordinator created `.yggdrasill/board.json` with `"testCommand": "bun test"` (missing JUnit flags), `paths: []`, and unbound samples. After merging `#1` and `#3`, the Board showed `Merged 0`, `5 untested`, and `Run tests` failed (`Board test command did not write a new JUnit report`) while still reporting `Problems 0` and `Nothing needs you.` ([shots/15-board-after-round1-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/15-board-after-round1-merge.png), [shots/16-board-run-tests-junit-fail.png](/Users/kwang/projects/dogfood-runs/run-d/shots/16-board-run-tests-junit-fail.png)). Even after manual `Draft board` fixed the JUnit command, merging `#5` and `#6` left `Profiles` and `Comments` stuck as `untested` with `Unmapped 3` ([shots/28-board-after-round2-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/28-board-after-round2-merge.png)).
   - *Consequence:* A user relying on the Board to see what is done vs. untested gets false status after every new feature merge unless they re-run `Draft board` (which also replaces node layout, breaking the README's `"same positions"` promise).

3. **[High] Clicking `Merge` with a dirty working tree fails completely silently.**
   - *Observed:* With an uncommitted edit in `README.md` (untouched by `#5`), clicking `Merge` in both the Board rail and `#5`'s Task panel produced zero error toast, alert, or status text; `main` simply did not move. Reverting `README.md` allowed the exact same click to merge immediately.
   - *Consequence:* Any developer with an uncommitted local edit or untracked scratch file experiences a dead `Merge` button with no clue why.

4. **[High] Coordinator skips alignment on a vague prompt, with no Stop/Cancel button, and assumes Docker (undocumented in README).**
   - *Observed:* On `"build the backend from the spec"`, the Coordinator immediately picked Node 22/Express/`node:sqlite`, committed `.yggdrasill/board.json`, wrote 16 Docker-dependent acceptance tests, and prepared to dispatch without asking. There was no Stop button to halt it ([shots/06-coordinator-rushing-no-alignment.png](/Users/kwang/projects/dogfood-runs/run-d/shots/06-coordinator-rushing-no-alignment.png)). The acceptance check then failed because Docker Desktop wasn't running — a dependency absent from the README's requirements list ([shots/07-alignment-proposal-and-docker-approval.png](/Users/kwang/projects/dogfood-runs/run-d/shots/07-alignment-proposal-and-docker-approval.png)).
   - *Consequence:* Directly undermines users who want to align on stack/scope before work runs, and stalls non-Docker macOS setups on the first turn.

5. **[Medium] Pending Coordinator approvals are invisible in Board mode and persist even when Workers are set to `Autonomous`.**
   - *Observed:* While in Board mode, `#1` sat in `Reviewing` because the Coordinator was blocked on a shell approval (`awk` on its scratchpad patch) that only appeared in Conversation mode (`1 needs you`). Board mode showed no indicator on the `Conversation` tab, sidebar, or `Needs your attention` rail ([shots/13-coordinator-review-approval.png](/Users/kwang/projects/dogfood-runs/run-d/shots/13-coordinator-review-approval.png)).
   - *Consequence:* Tasks stall indefinitely if the user stays in Board mode as promoted by the README.

6. **[Medium] Setup & Conversation ergonomics mismatches vs. README.**
   - *Observed:*
     - README Quick Start says `"pick a coordinator agent, and start talking"`, omitting that `Workers` defaults to `"Coordinator only — No workers are configured in the allowed pool"` ([shots/03-settings-agents-initial.png](/Users/kwang/projects/dogfood-runs/run-d/shots/03-settings-agents-initial.png)).
     - When a Task becomes Ready in Conversation mode, no Ready-to-Merge card is appended at the bottom of the transcript; the `Merge` button only appears on an older inline row scrolled off-screen (~1000 px up) or inside the Task panel (`Merge` tab) ([shots/14-task1-ready-to-merge.png](/Users/kwang/projects/dogfood-runs/run-d/shots/14-task1-ready-to-merge.png)). By contrast, Board mode's right rail surfaces a clean `Merge` button immediately ([shots/22-board-ready-to-merge-rail.png](/Users/kwang/projects/dogfood-runs/run-d/shots/22-board-ready-to-merge-rail.png)).
     - User messages sent to the Coordinator that triggered a Coordinator-to-Task forward rendered a `→ <Task>` routing badge (and `Reassign`) under the user's own message bubble (`17:37`, `18:10`), making it look as if the user's message had been misrouted.

7. **[Medium] Auto-committing `.yggdrasill/board.json` directly onto `main` surprises git state and invalidates ready candidates.**
   - *Observed:* Yggdrasill made 7 direct commits to `main` (`Author: Yggdrasill <ygg@localhost>`) before and between user merges. Updating the board for `#6` (`0ac5781`) moved `main` ahead of already-approved `#5`, causing our first `Merge` click on `#5` to silently re-enter `Working` for re-integration instead of merging.
   - *Consequence:* Adds noise to `main` git history, contradicts `"read-only, never edits"` / `"Merge stays your action"` in the README, and forces extra re-integration cycles on ready tasks.

8. **[Low] Unexplained `Verified 0` / `Passed · unverified` terminology, inflated `Merged 10` count, and placeholder `Files` panel.**
   - *Observed:* All 76–113 passing tests displayed dashed green `Passed · unverified` with `Verified 0` at the top and no tooltip/README explanation of `"unfalsified"` / revert falsification. `Merged 10` included unimplemented `Profiles` and `Favorites & tags` stubs. Sidebar `Files` displayed `"Read-only project files will appear here once the files API is available."`

---

## About the skill

Concrete moments from this run where `.agents/skills/dogfood/SKILL.md` was unclear, missing guidance, or didn't fit cleanly, and what I did instead:

1. **Pre-defined jobs vs. "Pick jobs before you look at the product":**
   - *Gap:* The skill instructs picking jobs before looking at the product, while this run arrived with 3 pre-inferred starting jobs plus the README (with screenshots of the UI inside `yggdrasill-readme/docs/images/`). Reading the README images counts as "looking at the product" visually, yet the README is also the user's starting resource.
   - *What I did:* Wrote down the complete 4-job plan (labeling the 3 requester-inferred jobs and my 4th README-derived corner-case job) *after* reading the README and *before* opening the live app in the browser. Clarifying in the skill that README/marketing screenshots count as starting resources (not "looking at the product") would remove that ambiguity.

2. **Deciding when to stop vs. rescue ("Don't rescue the product" vs. finishing downstream jobs):**
   - *Gap:* The skill says *"Make the attempts this user would make, then stop and mark the job Gave up."* In a multi-job run where Job 2 and Job 3 depend on Job 1's merged repo, giving up at the first blocker (e.g., Coordinator rushing without alignment, Docker acceptance failure, `#2` hijack, or broken Board `Run tests`) would have prevented testing `Ask an agent`, `Rebase & retest`, `#6` redirect, and dirty-tree `Merge` — where our highest-severity bugs lived!
   - *What I did:* Treated each recovery that a competent Mac developer with only the README could plausibly try (`"Hold on"`, skipping Docker, re-sending without `#`, clicking `Draft board`, switching to `Autonomous`, reverting dirty `README.md`) as a **rescue** (marking Jobs 1, 2, and 3 `Done with rescue` and itemizing every rescue as product cost) rather than stopping early. The skill would benefit from explicit guidance on chained/staged jobs: record the rescue cost and keep going when the user *can* recover without insider knowledge, vs. give up when recovery would require source/implementation knowledge.

3. **Distinguishing user-owned artifacts inside the repo from product internals ("Stay on the user's side of the interface"):**
   - *Gap:* `.yggdrasill/board.json` lives inside the user's own `conduit` repo and is explicitly named in the README, so reading it to understand why `Run tests` failed on `bun test` felt borderline between "normal developer inspection of their own repo" and "peeking at implementation details."
   - *What I did:* Only read `conduit/.yggdrasill/board.json` *after* the UI itself showed `Board test command did not write a new JUnit report` and `No test is bound to this sample`, treating it as a repo file the README explicitly documents, while never touching Yggdrasill's source, server logs, or data directory.

4. **Comparing against the simplest alternative ("compare only where you can show both, otherwise report the actual cost"):**
   - *Gap:* In a 3-hour single-repo run where building Conduit once took ~53 minutes, actually running the baseline alternative (rebuilding Conduit from scratch in raw `claude` CLI terminals) wasn't practical or clearly expected inside the same repo.
   - *What I did:* Followed the fallback clause literally — named the simplest alternative and reported Yggdrasill's concrete observed costs (wall time, approval counts, rework cycles, manual rescues) without fabricating a side-by-side timing comparison. The skill's phrasing worked well here, though explicitly noting that single-run dogfoods should default to actual-cost reporting unless a baseline run is budgeted would make it even clearer.
