# Yggdrasill dogfood report: conduit backend

**Tester profile:** a developer new to Yggdrasill, working from the README and the running app at `127.0.0.1:4502`. Coordinator was Claude Code; workers were Claude Code and Codex, in "Ask" mode.
**Wall time:** about 80 minutes (23:15–00:35).
**Outcome:** all three scenarios were completed. `main` now has a working Fastify/TypeScript/SQLite RealWorld backend (everything except comments, which I deferred on purpose). All 102 tests pass. I ran the API myself and exercised it with curl.

Screenshots are in `shots/`. Severity labels: **P0** blocks the core flow, **P1** wrong or misleading, **P2** friction, **P3** polish.

---

## TL;DR: the most important problems

1. **P0: Merge fails silently.** I clicked Merge and then "Confirm Merge without checks". The server answered `202`, then refused the merge (`land_refused`). The UI showed nothing: the card just went from "Attempt 3" to "Attempt 4" and stayed **Ready**. The reason ("The registered checkout has local changes…", and later "An ignored local file overlaps the candidate…") exists only as `task_failed` cards in the API, which the UI never renders. This happened 4 times on T1. It happened again later from the Board's "Ready to merge" rail, after my own README-prescribed `npm install` modified `package-lock.json`. (`shots/11`, `shots/19`)
2. **P1: Writing "#1" in plain prose sends the whole message to that Task.** My first alignment message said "…pause or cancel Task #1…". The app sent all of it to worker #1, which was blocked on an approval, instead of to the coordinator. The only sign was a small "→ Conduit backend API from spec" label. (`shots/05`)
3. **P1: A vague request goes straight to a running Task, with no alignment step.** "build the backend from the spec" queued Task #1 immediately, with a stack the coordinator picked itself (Express). It then said "tell me if you want a different stack… before the worker gets far". That is the opposite of aligning before work is sent out. (`shots/04`) Once I pushed back, alignment was very good (see below).
4. **P1: "Add project" depends on a native macOS folder window.** From the browser, the window never appeared. `POST /api/system/pick-directory` returned `{"status":"cancelled"}` after a few seconds, and the UI went quietly back to "+ Add project": no error, and nowhere to type a path. The README says "Add a local Git repo by absolute path", but the UI has no path field. Workaround (extra work): I called `POST /api/projects {"path": "/…/conduit"}` from devtools.
5. **P1: The Board was wrong about what is tested until I asked about it.** After everything merged, Profiles and Articles showed "untested" even though 90–100 tests passed. The chips read `Merged 5 · Verified 0`, and "Merged 5" counted the deferred Comments feature, which was never built. The deferred feature looked exactly like the others and even showed a "working" spinner. The coordinator fixed all of this only after I asked "what exactly is done / untested / in progress?". (`shots/13`, `shots/15`, `shots/20`)

---

## What worked well

- **Alignment once I asked for it.** Coordinator re-plan: shown in `shots/06`. After my pushback, the coordinator cancelled Task #1 and came back with a clear plan:
  - stack, port, env vars and error codes;
  - endpoint groups;
  - T1 skeleton first, then T2 and T3 in parallel, with explicit file ownership so they wouldn't conflict;
  - how to run and check the result.
  It then waited for my "go". It also caught that its first brief had some status codes wrong.
- **The coordinator's reviews are real.** It ran the build and tests and probed a live server. It sent T1 back for a committed `.DS_Store`, and it explained the single judgement call the worker made (invalid token on optional-auth routes returns 401).
- **Changing my mind mid-flight worked.** Coordinator scope change: `shots/12`, `shots/13`. With T2 and T3 running, "drop comments this round" was relayed to #4. #4 came back with `comments.ts` untouched, and the Board marked Comments as deferred.
- **`#n` handling is good at the edges.** `#99` gives "Task #99 not found" and keeps the draft. `#5` on a merged Task offers "Send to coordinator instead / Keep editing" (`shots/21`).
- **"Ask an agent" from a Board feature** opens the conversation with a feature context chip ("Articles, favorites & tags rev 5"). The fix I sent from there became Task #5, which was reviewed, came back with "Checks passed 100", and merged from the Board's right-hand rail (`shots/16`, `shots/18`).
- **Codex worker:** the coordinator gave Codex the health-check Task as I asked. Codex got it right on the first try in about 2 minutes, and the coordinator reported how it did.
- **The product works.** Verified by hand: register 201, duplicate 409, login, wrong password 401, create article 201, the `#3` redirect (numbered slugs `-2`, `-3` on create and on edit), list and filters, tags, follow, feed, favorite, 403 on someone else's article, 401 without a token, CORS preflight, the accent fix (`Héllo Wörld` → `hello-world`), and `/api/health`.

---

## Scenario results

### 1. From a vague request to merged and running
| Step | Result |
|---|---|
| Add project | ❌ The native window did nothing from the browser; I added the repo through the API (P1 above). |
| Coordinator / worker setup | ✅ Settings → Agents was clear, with "Logged in" checks. |
| Vague request | ❌ A Task was queued immediately with a self-chosen stack (P1 above). |
| Align on scope and stack | ✅ After pushback: a good plan, and it waited for "go". |
| Private acceptance tests | ⚠️ They need Docker, which the README never mentions. I got a question card and chose "skip" (`shots/07`). |
| Change my mind after Tasks started | ✅ Dropped comments; it was handled correctly (see the caveat under minor issues). |
| Merge to `main` | ❌ The first merge failed silently 4 times. It needed terminal work: I added `.DS_Store` to `.git/info/exclude`, moved the file out, then committed "Untrack .DS_Store" myself. |
| Run the API and curl it | ✅ All flows worked (see above). |

### 2. Board: done / failing / untested / in progress, then a fix
- **Before I asked:** Foundation and Users were green. Profiles, Articles and Comments showed "untested" (Comments even showed a spinner and a "merged" icon). Nothing was failing. "Needs your attention" listed ACTIVE Tasks that needed nothing from me. On its own, the Board could not answer "what is done?".
- **After I asked the coordinator:** 4 features passed; Comments moved to a "Deferred (not started)" track; nothing in progress. The chips still read `Merged 5 / Verified 0`. "Verified" needs Docker acceptance tests or "revert falsification", which the coordinator explained but the UI does not.
- **Fix from the Board:** the fix (accented slugs) went through Task #5. The first Merge from the rail was refused silently (P0); the second merged. I verified it with curl ✅.

### 3. Redirect a running Task with `#n`
- With #3 and #4 running, I sent `#3` to replace the 409 on a duplicate title with numbered slugs. The worker applied it.
- **However, the coordinator didn't know about it.** It flagged the change as a deviation from the spec and asked me: "The worker says it was told to change this, but I sent no such instruction. Did you message #3 directly?" That is safe, but it cost an extra question, and the review "timed out" while it waited.
- Merged result verified with curl ✅ (create and edit both give `-2`/`-3`).

---

## All findings

### P0
1. **Merge failures are invisible in the UI.** The server emits `task_failed` with `failure.kind: land_refused` and a clear `detail`. The UI shows only "Ready" and a higher Attempt number, in the conversation card, the Task panel and the Board rail alike. The coordinator also said the reason is visible only "in the Task's details", and I couldn't find it there either; I had to read `/api/projects/…/conversation`. Reproduced twice, with different causes. (`shots/11`, `shots/19`)

### P1
2. **`#n` in prose routes the message.** "pause or cancel Task #1" sent the whole message to the worker. Routing should only trigger on a leading `#n`, or the app should show a "send to Task #1?" confirmation or a visible routing chip *before* sending. (`shots/05`)
3. **No alignment step by default.** A vague request goes straight to a dispatched Task with assumed choices. For the user's main concern (agree first, then dispatch), the coordinator should propose and wait, at least when the repo is empty or the request is vague. (`shots/04`)
4. **Add project has no browser path.** The native picker returns `cancelled` with no message, the README's "by absolute path" has no matching field, and there is no visible error. Workaround: devtools `POST /api/projects`.
5. **A normal checkout state blocks Merge.**
   - An untracked `.DS_Store` (from Finder) counts as "local changes".
   - Once it was ignored, it was refused again as "an ignored local file overlaps the candidate", because the worker had committed `.DS_Store`.
   - Later, a plain `npm install` (as the README says) changed `package-lock.json`, because the worker's lockfile lacks `"hasInstallScript": true` for better-sqlite3, so `main` became dirty again.
   Any developer who runs the project from `main` will hit this. The Codex worker hit the same lockfile drift and restored the file by hand.
6. **The Board is misleading until it is manually fixed up.** Examples aren't linked to tests until the coordinator does it (and it held off "because Board edits make ready Tasks rebuild"). "Merged 5" counted a deferred, never-built feature. A deferred feature kept its "working" spinner and its link to Task #4, and the coordinator said it "can't change the features a Task is linked to after it starts". Two feature nodes had green checks while the Verified chip read 0. An example backed by a parametrized test can't be matched to its result, so the coordinator dropped the "Straße" example.
7. **`#n` messages bypass the coordinator.** It has no idea what I told a worker directly, so it treats the worker's change as a deviation and opens a question card.

### P2
8. **Board edits by the coordinator invalidate ready Tasks.** Every `ygg board:` commit moves `main` (8 such commits in this session), so clicking Merge on a ready Task triggers "target branch moved, rebuilding" (status flips to Working). I then had to wait and click Merge a second time (#4 and #3). The coordinator ended up delaying Board updates on purpose to avoid this.
9. **Board commits go straight to `main` without my Merge**, which runs against the README's "Merge stays your action". They also clutter history: 8 of 23 commits are Board edits.
10. **Numbering mismatch.** The coordinator plans in T1/T2/T3, but the app numbers Tasks #2/#3/#4, because the cancelled one took #1. With `#n` routing, it's easy to message the wrong Task. (`shots/09`)
11. **Docker is a hidden prerequisite for private acceptance tests and for "Verified".** It is not in the README's Requirements.
12. **Many approvals in Ask mode.** About 50 "Allow once" clicks over about an hour, including heredoc file writes, `ls`, `node -v`, and the coordinator's own read-only `sed`/`grep` on the spec. That's at odds with "only pings you for decisions only you can make". Every Claude prompt also offered "Yes, and don't ask again for …" right next to "Allow once", and Codex prompts had the same option (I never clicked it).
13. **Cleanup.** After all Tasks merged, 5 `ygg/*` branches and 5 worktrees remained in `.git/yggdrasill/worktrees`, including the cancelled #1: **503 MB**, mostly `node_modules`.
14. **The Ready card stays where the Task was queued.** It appears far up the conversation, not at the bottom, so you have to scroll to find the Merge button. The dock only says "1 ready".
15. **"Checks unavailable" on T1.** The Board had no test command yet, so the first merge needed "Confirm Merge without checks", even though the coordinator had run the tests.

### P3
16. A cancelled Task is listed under "Done" in the sidebar.
17. "Needs your attention" lists ACTIVE/working items that need nothing from me.
18. The candidate SHA overflows the Task panel's Checks tab and is cut off (`shots/10`).
19. An unsent draft in the composer is lost on page reload.
20. The server's default `HOST=0.0.0.0` exposes the dev API on the LAN (logs show `192.168.1.11:3000`). That's a worker default, but worth flagging.
21. The coordinator tried to write `.git/info/exclude` and couldn't ("my sandbox can't write to .git/"), so it gave me shell steps to run. That's reasonable, but a UI action would avoid sending me to the terminal.

---

## Extra work I had to do outside the app
- Added the project with devtools: `POST /api/projects`.
- Diagnosed the silent merge failure by reading the conversation API JSON.
- `printf '.DS_Store' >> .git/info/exclude`, moved `.DS_Store` out of the repo, and committed "Untrack .DS_Store" with a `.gitignore` entry.
- `git checkout -- backend/package-lock.json` after `npm install`, then switched to `npm ci`.

## Safety notes
- I never clicked any "don't ask again / always allow" option, for either Claude or Codex. I didn't touch `~/.claude`, `~/.codex`, the Yggdrasill server, or other ports.
- The API server I started on port 3000 has been stopped. Nothing was pushed (conduit has no remote).
- On the native folder window: I only listed process names once through System Events. I never sent keystrokes to it, and all three picker calls returned `cancelled`.
