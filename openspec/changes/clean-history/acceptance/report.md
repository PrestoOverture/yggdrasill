# Acceptance Report: `clean-history`

**Date:** 2027-01-01  
**App build:** `822d56a` (`Merge: commit preview and message edit before Merge; share the Board from its menu`)  
**Run folder:** `/Users/kwang/projects/ygg-accept-clean-history` (preserved after run)  
**Target repository:** Fresh clone of `https://github.com/typicode/json-server` at `e1c0e35` (`origin` removed immediately after clone; repo-local `user.name = "Lin Chen"`, `user.email = "lin@example.test"`)  
**Server:** `127.0.0.1:4631`, clean environment (`env -i` with minimal `PATH`/`HOME`/`TMPDIR`/`LANG`), `YGG_NO_FOLDER_PICKER=1`, fresh data dir (`data/ygg.db`)  
**Browser:** Headless Google Chrome (`159.0.8154.110`, `--headless=new`, `1440×960`, persistent profile in `browser-profile/`), real mouse clicks and keyboard input via Playwright CDP; no window opened on screen  
**Agents:** Coordinator and Worker both explicitly configured to **Claude Code · Sonnet 5.6** (never Agent default). Codex (out of quota until 15:00) and Gemini CLI were never used. Yggdrasill has no separate Reviewer agent setting in Settings → Agents; the Coordinator itself performs candidate review (`reviewTurn`), and all 6 Tasks were reviewed and approved by the Coordinator without issues.  
**Test command:** `node --experimental-strip-types --test --test-reporter=junit --test-reporter-destination="$YGG_JUNIT_PATH" src/*.test.ts` (initially `Draft board` included upstream-broken `src/adapters/*.test.ts`, which exited 1; updated via Coordinator in Chinese to match `package.json`'s passing `src/*.test.ts`, after which `Run tests` passed with 121 results and grew to 168 results across the run).  
**Usage limits:** None hit during this run.

---

## Summary

| Step | Scenario | Result | Notes |
| --- | --- | --- | --- |
| A.1 | Chinese request + `#1` follow-up while running → 2nd worker turn | **PASS** | `#1` delivered mid-run; worker executed a 2nd turn for `X-Read-Only: true`. |
| A.2 | Merge tab: English repo-style subject covering both turns, repo author, `"1 commit"` | **PASS** | `feat: add read-only option to createApp`, body covers 403 + `X-Read-Only: true`, `Lin Chen <lin@example.test>`, `1 commit on main`. |
| A.3 | Merge: 1 new commit, no merge commit, no `Ygg-`, no `.yggdrasill/board.json` | **PASS** | Single-parent commit `8a5d921`; only `src/app.ts` and `src/app.test.ts` changed. |
| A.4 | Board: merged Task results present; no `"Commit to main"` badge | **PASS** | `HEAD 8a5d921`, `154 results`, `Read-only` feature present, no badge. |
| B.1 | Edit subject of Ready Task; try Merge before saving → disabled with reason | **PASS (with Medium UX finding)** | Merge tab's `Merge` button is disabled with `"Save or cancel your commit message edit before merging."` and edit survives switching to Diff and back. **However**, the two other `Merge` buttons (Conversation inline card + bottom ready tray) stay enabled. |
| B.2 | Save edit → checks re-run, no new review, Ready with new subject, Merge lands subject | **PASS** | Recheck took **14.48s**, clear amber banner, zero new coordinator review (`approval carried over`), new SHA `a346995` landed with edited subject. |
| C.1 | Two Ready Tasks, click Merge on both → straight line, each checked on prior | **PASS** | Both `#3` (`84c0613`) and `#4` (`c98751a`) landed linearly; `#4` automatically rebuilt on `@84c0613` and passed 166 tests (up from 164 alone). |
| C.2 | Uncommitted edit in `README.md` during merges → unchanged afterwards | **PASS** | `shasum` identical before and after (`e3ef16e692be7fd1d72b4e5e10029124dc5e6332`). |
| C.3 | No `ygg/` branch and no worktree leftovers | **PASS** | `refs/heads` has only `main`; `git worktree list` has only the main checkout. |
| D.1 | Share Board → 1 commit with only Board file; next Merge doesn't touch it & badge counts edits | **PASS (with High/Medium author finding)** | Share created `397a166` with only `.yggdrasill/board.json`; Task `#5` (`0673070`) left it untouched and Board showed `Commit to main 3`. **However**, `397a166` was authored by **`Yggdrasill <ygg@localhost>`** instead of `Lin Chen <lin@example.test>`. |
| D.2 | Delete Board file by hand → no amber badge, Board intact, next Merge works without restoring file | **PASS** | Hand commit `bd60cbc` detected in 2.0s; no amber badge, `⋯` menu returned, all features intact; Task `#6` (`a18678b`) merged cleanly without recreating `.yggdrasill/board.json`. |

All 11 scenario steps passed their specified assertions, with **two notable product defects** uncovered along the way:
1. **High / Medium — Public `Share Board` commit leaks `Yggdrasill <ygg@localhost>` as Author & Committer** (`397a166`, violating the spirit of clean public history with the repo's configured identity).
2. **Medium — Unsaved commit message edit leaves the Conversation inline card and ready-tray `Merge` buttons enabled**, allowing a user to accidentally merge the unedited candidate right next to the open Merge tab edit form.

---

## Step-by-step Evidence

### A. One Task

#### A.1 — Chinese request + `#1` follow-up while running: **PASS**
- Sent in Chinese: `给 createApp 加一个小选项 readOnly?: boolean：当 readOnly 为 true 时，所有 POST、PUT、PATCH、DELETE 请求直接返回 403 和 JSON { error: "Read-only mode" }，并补上单元测试。请直接创建一个 Task 实现，不用先问我。`
- Task `#1` (`为 createApp 添加只读模式`) started running within 14s.
- While `#1` was in `Working` state, sent `#1 再加一个小要求：当 readOnly 为 true 时，所有 GET 响应都加上响应头 X-Read-Only: true，并补充对应单元测试。`
- The message routed to `#1` (`Delivered`), triggering a second worker turn in which the worker moved the header middleware ahead of static file serving, added tests, updated the commit message with `set_commit_message`, passed 154 checks, and received Coordinator approval in 48.2s.

#### A.2 — Merge tab commit preview: **PASS**
- Screenshot: ![Task #1 Merge tab](shots/01-a2-merge-tab.png)
- Verified on screen without any extra click:
  - Badge: `1 commit` `on main`
  - Subject: `feat: add read-only option to createApp` (English, matching `json-server`'s conventional-commit style; Task title stayed Chinese `为 createApp 添加只读模式`)
  - Body covers **both** turns (403 on write methods after CORS/before body parsing + `X-Read-Only: true` on all GET responses including static files)
  - Author: `Lin Chen <lin@example.test>`
  - No `Ygg-`, no Task IDs, no `#1` anywhere in subject or body.

#### A.3 — Merge & Git check: **PASS**
- Clicked `Merge` in the Merge tab; merged in 1.0s.
- Git evidence right after A.3:
```text
* commit 8a5d9213280f940c84e20b6aa986f16dc8884110 (HEAD -> main)
| Author:     Lin Chen <lin@example.test>
| AuthorDate: Fri Jan 1 12:46:09 2027 +0800
| Commit:     Lin Chen <lin@example.test>
| CommitDate: Fri Jan 1 12:46:09 2027 +0800
|
|     feat: add read-only option to createApp
|
|     When readOnly is true, reject all POST, PUT, PATCH and DELETE requests with 403 { "error": "Read-only mode" } without touching data. The check runs after CORS and before body parsing, so responses keep CORS headers and invalid bodies also get 403.
|
|     All GET responses, including static files, also carry X-Read-Only: true. The header is set before the static middleware so that it covers them.
|
|  src/app.test.ts | 76 +++++++++++++++++++++++++++++++++++++++++++++++++++++++
|  src/app.ts      | 23 +++++++++++++++++
|  2 files changed, 99 insertions(+)
|
* commit e1c0e35969caf72df65f6f5e394b366d3c81fca9
```
- `git status -sb`: `## main` (clean).
- `git for-each-ref refs/heads`: only `refs/heads/main`.
- `git worktree list`: only `/Users/kwang/projects/ygg-accept-clean-history/json-server 8a5d921 [main]`.
- Exact candidate SHA `8a5d9213280f940c84e20b6aa986f16dc8884110` landed as a single-parent commit; no merge commit, no `Ygg-` text, no `.yggdrasill/board.json`.

#### A.4 — Board after Merge: **PASS**
- Screenshot: ![Board after Task #1 merge](shots/02-a4-board-after-merge.png)
- Header displays `HEAD 8a5d921`, `Last run completed · 8a5d921 · Jan 1, 12:47 · 154 results` (up from 121), new `Read-only` feature appears under `Changing data`, and there is **no** `"Commit to main"` badge.

---

### B. Edit

Created Task `#2` (`为 createApp 添加响应延迟选项`) in Chinese for `delay?: number`. Original worker candidate `98698dcfa1b416f639076a6729913cef02a7b599` reached Ready with subject `feat: add delay option to createApp` and 161 passing checks.

#### B.1 — Change subject and try Merge before saving: **PASS (with Medium UX finding)**
- Clicked `Edit` in Task `#2`'s Merge tab and changed the subject to `feat: support response delay option in createApp`.
- Screenshot: ![Unsaved subject edit in Merge tab](shots/03-b1-unsaved-edit.png)
- In the Merge tab:
  - The Merge tab's `Merge` button is **disabled** (`disabled=True`, tooltip and visible callout: `"Save or cancel your commit message edit before merging."`).
  - Switching to the `Diff` tab and back to `Merge` preserved the unsaved subject (`feat: support response delay option in createApp`).
- **Finding (Medium):** While the Merge tab's `Merge` button is disabled, the two other `Merge` buttons for Task `#2` visible on screen at the same time — in the Conversation card and in the bottom ready tray — remain **enabled** (`disabled=False`). See Findings below for reproduction steps.

#### B.2 — Save, recheck, and Merge: **PASS**
- Clicked `Update message and recheck` and timed every UI transition:
  - `0.05s`: button changes to `Updating…`.
  - `0.21s`: Merge tab shows amber banner: **`Checking with the updated commit message`** — *"Rebuilding and running checks again. Click Merge once it's ready."*
  - `0.94s`: new subject `feat: support response delay option in createApp` appears with `Checking` state.
  - `14.48s`: Task `#2` returns to `Ready` with new Candidate SHA `a346995cc0ba0ae6b55aa8b923e517016cc3ea16`, `Checks passed · 161 passed · 0 failed · 0 skipped`, and `Approved ... (approval carried over: the Task's work is unchanged)`.
- Coordinator message count remained `6 → 6` (confirmed **no new review** occurred).
- Screenshots:
  - During recheck: ![Rechecking after commit message edit](shots/04-b2-rechecking.png)
  - Ready after recheck: ![Ready after recheck with carried-over approval](shots/05-b2-recheck-ready.png)
- Clicked `Merge` in the Merge tab; merged in 0.61s.
- Git evidence:
```text
* commit a346995cc0ba0ae6b55aa8b923e517016cc3ea16 (HEAD -> main)
| Author:     Lin Chen <lin@example.test>
| AuthorDate: Fri Jan 1 12:49:12 2027 +0800
| Commit:     Lin Chen <lin@example.test>
| CommitDate: Fri Jan 1 12:49:12 2027 +0800
|
|     feat: support response delay option in createApp
|
|     When delay is greater than 0, wait that many milliseconds before handling each request. The middleware is registered first, so static files, OPTIONS preflights, 404s and read-only 403s are delayed too. An unset, zero or negative delay leaves behavior unchanged.
|
|     Also apply the formatter to src/app.test.ts.
|
|  src/app.test.ts | 75 ++++++++++++++++++++++++++++++++++++++++++++++++++++---
|  src/app.ts      |  9 +++++++
|  2 files changed, 80 insertions(+), 4 deletions(-)
```

---

### C. Two Tasks

Requested two independent Tasks in Chinese concurrently:
- `#3` (`添加带前缀的随机 ID 函数`): `randomIdWithPrefix` in `src/random-id.ts` + `src/random-id.test.ts` (initial candidate `84c0613f`, 163 passed).
- `#4` (`分页结果增加 hasMore 字段`): `hasMore` in `src/paginate.ts` + `src/paginate.test.ts` + `src/service.test.ts` (initial candidate `4ef8559d`, 164 passed).

Both reached `Ready` concurrently in 60.2s: ![Two Tasks Ready](shots/06-c1-two-tasks-ready.png)

#### C.1 & C.2 — Uncommitted edit in `README.md` + Click Merge on both: **PASS**
- Appended `\n<!-- local uncommitted edit for Scenario C -->\n` to `README.md` before clicking Merge.
  - `shasum README.md` before: `e3ef16e692be7fd1d72b4e5e10029124dc5e6332`
- Clicked `Merge` on `#3` (`0.04s`) and `Merge` on `#4` (`0.39s`) in the ready tray:
  - `#3` merged immediately (`1.4s`) as `84c0613f3a8677979c7e8b5da3d7335c1fb2126b`.
  - `#4` automatically detected that `main` moved, rebuilt (`Attempt 2`) on `@84c0613`, re-ran checks on the combined tree (`166 passed · 0 failed · 0 skipped`, carrying over approval), and landed cleanly at `41.2s` as `c98751ae5b9ac0b84ffe416fb1a14117e50fc055`.
- Screenshot of `#4`'s Merge tab confirming `Candidate base @84c0613` and `166 passed`: ![Task #4 Merge tab checked on Task #3](shots/07-c1-task4-merge-tab.png)
- `README.md` after both merges:
  - `shasum README.md`: `e3ef16e692be7fd1d72b4e5e10029124dc5e6332` (byte-for-byte unchanged).
  - `git diff README.md` showed only the single added comment line; `git status -sb` showed only ` M README.md`.
- `git log --graph --format=fuller --stat` confirmed two single-parent commits in a straight line (`c98751a` → `84c0613` → `a346995`).

#### C.3 — Leftovers check: **PASS**
```text
=== REFS/HEADS ===
c98751ae5b9ac0b84ffe416fb1a14117e50fc055 commit	refs/heads/main
=== WORKTREES ===
/Users/kwang/projects/ygg-accept-clean-history/json-server c98751a [main]
```
Zero `ygg/` branches in `refs/heads`, zero worker worktrees left behind.

*(Reverted the temporary `README.md` edit with `git checkout -- README.md` before starting Scenario D.)*

---

### D. Board

#### D.1 — Share Board from menu + Merge another Task: **PASS (with High/Medium author finding)**
- Opened the `⋯` menu on the Board header: ![Board Share menu](shots/08-d1-share-menu.png)
  - Menu text: *"Only on this computer / The Board stays local until you share it."* and action **`Share Board`** (*"Commit .yggdrasill/board.json to main"*).
- Clicked `Share Board`. Result in Git:
```text
* commit 397a1668a9b8984827109b45fc89a7959fdad4b4 (HEAD -> main)
| Author:     Yggdrasill <ygg@localhost>
| AuthorDate: Fri Jan 1 12:52:49 2027 +0800
| Commit:     Yggdrasill <ygg@localhost>
| CommitDate: Fri Jan 1 12:52:49 2027 +0800
|
|     Publish Board edits
|
|  .yggdrasill/board.json | 1099 ++++++++++++++++++++++++++++++++++++++++++++++
|  1 file changed, 1099 insertions(+)
```
  - Exactly one commit containing only `.yggdrasill/board.json`.
  - **Finding (High / Medium):** Author and Committer are `Yggdrasill <ygg@localhost>`, ignoring the repository's configured `Lin Chen <lin@example.test>`!
- Next, created and merged Task `#5` (`添加 /_health 健康检查端点`, commit `0673070fad360a7557ddfebf73d67ee58f0835ae`):
  - Its commit touched **only** `src/app.ts` and `src/app.test.ts` — it did **not** touch `.yggdrasill/board.json`.
  - On the Board header, the quiet badge appeared counting the pending edits: **`Commit to main 3`** (`HEAD 0673070`, `168 results`): ![Board pending edits badge](shots/09-d1-board-pending-badge.png)

#### D.2 — Delete Board file by hand + Next Merge: **PASS**
- Deleted `.yggdrasill/board.json` by hand:
```text
$ git rm .yggdrasill/board.json && git commit -m "chore: remove board file"
[main bd60cbc] chore: remove board file
 1 file changed, 1099 deletions(-)
 delete mode 100644 .yggdrasill/board.json
```
- Within 2.0s, the branch watcher updated the Board UI: ![Board after hand-deleting board.json](shots/10-d2-after-hand-delete.png)
  - `HEAD bd60cbc`
  - **No** amber divergence badge and **no** `Commit to main` badge.
  - The `⋯` menu returned (`Share Board`), and all 15 features (including `Read-only`, `Delay`, `Has more`, `Prefixed ids`, `Health check`) remained intact.
- Created and merged Task `#6` (`健康检查响应增加 ok 字段`, commit `a18678be911be23de569770157e5842478c77cd5`):
  - Merge succeeded in 0.5s.
  - Board updated to `HEAD a18678b`, `168 results`, `6 Tasks merged`, still no badge: ![Board after Task #6 merge](shots/11-d2-after-next-merge.png)
  - Verified `.yggdrasill/` does not exist in the checkout (`No such file or directory`), and commit `a18678b` touched only `src/app.ts` and `src/app.test.ts`.

---

## Final Git State Audit

Full linear history of all 8 commits created during the run (`git log --graph --format=fuller --stat -n 9`):

```text
* commit a18678be911be23de569770157e5842478c77cd5 (HEAD -> main)
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: add ok field to /_health response
|  src/app.test.ts | 4 ++--
|  src/app.ts      | 2 +-
* commit bd60cbc5f53bd51eeb1ad11f57d17721a42eff0d  [hand commit, D.2]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     chore: remove board file
|  .yggdrasill/board.json | 1099 ----------------------------------------------
* commit 0673070fad360a7557ddfebf73d67ee58f0835ae  [Task #5, D.1]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: add /_health endpoint to createApp
|  src/app.test.ts | 36 ++++++++++++++++++++++++++++++++++++
|  src/app.ts      |  5 +++++
* commit 397a1668a9b8984827109b45fc89a7959fdad4b4  [Share Board, D.1]
| Author:     Yggdrasill <ygg@localhost>
| Commit:     Yggdrasill <ygg@localhost>
|     Publish Board edits
|  .yggdrasill/board.json | 1099 ++++++++++++++++++++++++++++++++++++++++++++++
* commit c98751ae5b9ac0b84ffe416fb1a14117e50fc055  [Task #4, C.1]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: add hasMore field to paginated results
|  src/paginate.test.ts | 18 ++++++++++++++++++
|  src/paginate.ts      |  2 ++
|  src/service.test.ts  |  1 +
* commit 84c0613f3a8677979c7e8b5da3d7335c1fb2126b  [Task #3, C.1]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: add randomIdWithPrefix helper
|  src/random-id.test.ts | 12 ++++++++++++
|  src/random-id.ts      |  4 ++++
* commit a346995cc0ba0ae6b55aa8b923e517016cc3ea16  [Task #2, B.2 edited subject]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: support response delay option in createApp
|  src/app.test.ts | 75 ++++++++++++++++++++++++++++++++++++++++++++++++++++---
|  src/app.ts      |  9 +++++++
* commit 8a5d9213280f940c84e20b6aa986f16dc8884110  [Task #1, A.3 two turns]
| Author:     Lin Chen <lin@example.test>
| Commit:     Lin Chen <lin@example.test>
|     feat: add read-only option to createApp
|  src/app.test.ts | 76 +++++++++++++++++++++++++++++++++++++++++++++++++++++++
|  src/app.ts      | 23 +++++++++++++++++
* commit e1c0e35969caf72df65f6f5e394b366d3c81fca9  [upstream json-server HEAD]
```

- `git status -sb`: `## main`
- `git for-each-ref refs/heads`: only `a18678be911be23de569770157e5842478c77cd5 commit refs/heads/main`
- `git worktree list`: only `/Users/kwang/projects/ygg-accept-clean-history/json-server a18678b [main]`
- Private proof records stayed strictly under `refs/yggdrasill/{board,candidates,integrations,tasks}/*` and never reached `refs/heads`.

---

## Specific Checks Requested

1. **Commit message quality, coverage, style, and language:**
   - All 6 Task commits had concise, accurate English conventional-commit subjects (`feat: ...`) matching `json-server`'s recent history, while all 6 Task titles in the UI stayed in Chinese.
   - Multi-turn Task `#1` covered **both** turns in its commit message (turn 1 write-method 403 interception + turn 2 `X-Read-Only: true` header on GET including static files).
   - Edited Task `#2` landed with the person's edited subject verbatim (`feat: support response delay option in createApp`) and kept the worker's body.
2. **Public author and private text audit:**
   - **Private text:** Zero occurrences of `Ygg-`, Task UUIDs, or `#1`–`#6` in any public commit on `main`.
   - **Author:** All 6 Task Merge commits used `Lin Chen <lin@example.test>` for both Author and Committer. **However**, the `Share Board` commit `397a166` used **`Yggdrasill <ygg@localhost>`** for both Author and Committer.
3. **Recheck duration & explanation after editing a commit message:**
   - Took **14.48s** from clicking `Update message and recheck` to `Ready` (on a ~0.24s test suite).
   - The Merge tab explains it well within ~0.2s via an amber callout (*"Checking with the updated commit message — Rebuilding and running checks again. Click Merge once it's ready."*) and then shows `(approval carried over: the Task's work is unchanged)`. Minor inconsistencies during those 14.5s: the sidebar and Task header switch to `Working` (and `Discard` briefly flips to `Cancel`), the Conversation card says `Integrating`, and the Commit preview briefly vanishes for ~0.7s until the new candidate SHA exists.

---

## Confusing Things & Findings (in order encountered)

1. **[Low] Empty Board screen contradicts local-only Board design.**  
   On a brand-new project with no Board, the Board tab states *"Board mode reads `.yggdrasill/board.json` in the repository root… or create `<repo>/.yggdrasill/board.json` manually."* Immediately after drafting, the `⋯` menu says *"Only on this computer — The Board stays local until you share it."* Updating the empty-state copy to describe the local Board avoids early confusion.
2. **[Low] `Draft board` generated a failing test command on `json-server`.**  
   `Draft board` set `testCommand` to `src/*.test.ts src/adapters/*.test.ts`, whereas upstream `package.json` runs only `src/*.test.ts` (`src/adapters/normalized-adapter.test.ts` has a broken upstream import). Clicking `Run tests` immediately exited 1 until we asked the Coordinator to align `testCommand` with `package.json`.
3. **[Low] Board filter pill `Merged 2` before any Task exists.**  
   Right after the first passing `Run tests` (0 Tasks created), the filter bar displayed `Merged 2`, which counts features whose status is merged/implemented rather than Yggdrasill Tasks merged (the inspector right pane says `0 Tasks merged` / `6 Tasks merged`).
4. **[Low] Diff-stat pill slightly clipped in the Merge tab.**  
   In `03-b1-unsaved-edit.png` and `05-b2-recheck-ready.png`, the text `2 files changed, 80 insertions(+), 4 deletions(-)` is truncated to `… 4 deleti` at the right edge of the Merge tab card.
5. **[Medium] Unsaved commit message edit does not disable Conversation / ready-tray `Merge` buttons.**  
   - **Steps to repeat:** Open a Ready Task's `Merge` tab → click `Edit` → modify the subject without clicking `Update message and recheck` → observe the Merge tab's `Merge` button is disabled (`Save or cancel your commit message edit before merging.`), while the Conversation inline card `Merge` button and the bottom ready-tray `Merge` button for the same Task remain bright blue and clickable (visible in [03-b1-unsaved-edit.png](shots/03-b1-unsaved-edit.png)). Also, on a 960px-tall viewport, the edit form pushes the Merge tab's disabled button and reason slightly below the fold.
6. **[High / Medium] `Share Board` creates a public commit authored by `Yggdrasill <ygg@localhost>`.**  
   - **Steps to repeat:** Configure repo-local `user.name` / `user.email` (`Lin Chen <lin@example.test>`), draft a Board, open `⋯` → click `Share Board` (`Commit .yggdrasill/board.json to main`), then run `git log -n 1 --format=fuller`.
   - **Observed:** Commit `397a166` has `Author: Yggdrasill <ygg@localhost>` and `Commit: Yggdrasill <ygg@localhost>` (subject `Publish Board edits`), even though Task merges in the same repository use `Lin Chen <lin@example.test>`.
7. **[Low / Medium] Finished `Draft board` ACP process remained running until server shutdown.**  
   See process audit below: 18 minutes after `Draft board` finished, its `npm exec claude-agent-acp` → `claude` → `claude2codex` process group (`PGID 45372`) was still alive alongside the Coordinator session (`PGID 46081`). All 6 merged Task workers had exited cleanly.

---

## Process Cleanup

**Processes running from this acceptance run right before shutdown:**
- Yggdrasill server: PID `44898` (`bun run apps/server/dist/index.js --port 4631 --data-dir .../data`)
- Headless Chrome: PID `44896` (`Google Chrome --headless=new --remote-debugging-port=9223 --user-data-dir=.../browser-profile`) + 6 Chrome helper processes (GPU, NetworkService, StorageService, 3 Renderers: PIDs `44905`, `44906`, `44907`, `44909`, `44912`, `44954`)
- Finished `Draft board` ACP process group (`PGID 45372`, started 12:38): PIDs `45372` (`npm exec @agentclientprotocol/claude-agent-acp@0.114.0`), `45396` (`claude-agent-acp`), `45398` (`claude`), `45411` (`npm exec claude2codex`)
- Active Coordinator ACP process group (`PGID 46081`, started 12:42): PIDs `46081` (`npm exec @agentclientprotocol/claude-agent-acp@0.114.0`), `46108` (`claude-agent-acp`), `46110` (`claude`), `46122` (`npm exec claude2codex`)
- Merged Task workers (`#1`–`#6`): **0** remaining (all closed cleanly on merge).

**Shutdown result:** Sent `SIGTERM` to the server (`44898`) and Chrome (`44896`). Both exited cleanly, and the server's shutdown handler terminated both detached ACP process groups (`45372` and `46081`) and all child processes. Verified afterwards that ports `4631` and `9223` are free and zero processes from the run remain. The run folder `/Users/kwang/projects/ygg-accept-clean-history` was left in place as requested.
