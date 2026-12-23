# Acceptance round 1 (2026-12-04)

Cross review as the person defined it: the question-setter checks. Claude set these questions; Codex answers the backend part and Gemini the frontend part on the running product. **Testers report, they do not change product code.** Claude checks every answer and turns confirmed bugs into fix Tasks.

The yardstick is the PRD and README promise: one project, one conversation; agents work in parallel in worktrees; the person appears only to say what they want, read the Ready card and Land; the Board shows what agents did at a glance; nothing local is exposed.

## Setup for both testers

- Work on a **clone** of this repo (`git clone --no-hardlinks <repo> <scratch>/repo`) and a **fresh data dir** (`--data-dir <scratch>/data`), on a free port. Never touch `~/.yggdrasill`.
- Start the product with `bun run start -- --port <port> --data-dir <dir>` (or `bun run apps/server/src/index.ts` after `bun run build`). The token URL is printed on start.
- Real agents: use them if your environment can launch `codex` (signed in, network). If it cannot, drive the scenario with the fake ACP agent used by the server tests (`apps/server/test/fixtures/fake-acp-agent.ts`, `server-env.ts`) and say so per question. Claude account has no credits: do not pick Claude Code.
- For each question answer: **PASS / FAIL / BLOCKED**, the exact steps or commands, what you saw (HTTP status, card, screenshot path, log line), and for FAIL the smallest reproduction. Also list anything wrong you noticed that no question asked about.

## Backend (Codex)

B1. **Local only.** The server listens on 127.0.0.1 only. `/api/*` without the token → 401; with a wrong token → 401. A request with `Origin: http://evil.example` → 403 on `/api`, `/ws` and a static asset. `Origin: http://localhost:<port>` and `http://127.0.0.1:<port>` → allowed; `http://localhost:<other port>` → 403.

B2. **No path traversal.** Static assets: `/../`, `%2e%2e%2f`, encoded backslashes, absolute paths, symlinks out of the web root → never serve a file outside it. Board sample and feature routes with `..` or encoded separators in `featureId` / `sampleId` → 4xx, no file read outside the project.

B3. **Projects.** Add the clone by absolute path → 200; a relative path, a non-Git dir, a missing dir, a file → clear 4xx error. Adding the same repo twice behaves sensibly (no duplicate project or a clear error).

B4. **Conversation → Task → worker.** Send "add a `clamp(n, lo, hi)` helper with tests" to the coordinator. A Task is created, its worker runs in its own git worktree (not the clone's main checkout), the main checkout stays clean throughout.

B5. **Review loop.** After checks pass, the Task goes `reviewing` → a verdict (`approved` or `concern` with summary) → `ready`. `GET` the Task shows `candidateSha`, `checks`, `diffFlags`, `changedTestFiles`, `reviewVerdict`, `reworkCount`.

B6. **Land.** Land the Ready Task → `landed`; the clone's `main` has the change as one commit/merge; worktree cleaned up; a partial check run asks for confirmation (409 with a reason) and Land succeeds after confirming.

B7. **Two Tasks touching the same file.** Land the first; the second rebuilds on the new target (`task_rebuilding` card, not `task_failed`) and returns to Ready or reports a real conflict with instructions; never lands a conflict marker.

B8. **Cancel / discard / message.** `#n` message reaches the right Task; cancel stops the worker and keeps History; discard removes the worktree; actions not allowed in the current state → 409 with a reason, never a 500.

B9. **Restart.** Kill the server mid-work (worker running, and separately during `reviewing`), restart on the same data dir: no Task stuck forever; `reviewing` resolves (verdict or `not_reviewed`); WebSocket clients reconnect and replay missed events.

B10. **Coordinator quiet reads.** Allowed read-only commands (`git diff`, quoted `rg`, `sed -n '1,20p' f`, `head -n 5 f`) run without an approval card. Hostile forms (`rg x; rm -rf .`, `$(…)`, backticks, `>` redirects, paths outside the project, `sed -i`, `git -c core.pager=… log`) are **not** quiet (approval card or refusal).

B11. **Secrets.** No token, API key or MCP token appears in any `/api` response, WebSocket event, card, `get_task_diff` output or log line sent to the web.

B12. **Board facts.** Run the test suite from the Board (`test-run`); JUnit results bind to the commit they ran on; `board/scene` is consistent with `board.json`; Verify on a sample produces a falsification result or a clear reason; samples never go solid green without falsification.

B13. **Errors.** Malformed JSON, wrong types, oversize bodies, unknown IDs → 4xx with a message, no 500, server keeps running.

## Frontend (Gemini)

Drive the real built app in a real browser (Chrome is installed at `/Applications/Google Chrome.app`). Screenshot each step into your scratch dir. Check at 1280×800 and at a narrow width (~390 px). Check English and 中文.

F1. **First run.** Open the token URL: the app loads (no blank page, no console errors). Add the clone as a project by absolute path; a bad path shows a readable error. Pick a coordinator agent.

F2. **Conversation.** Send a message; the reply streams; Task cards appear with only the actions valid now. `#n` in the composer routes to that Task.

F3. **Ready card.** Shows candidate SHA, checks (counts, partial explained), the review verdict line (Approved / Concern / Not reviewed), review rounds, the Falsification block leading with the Task's own tests, diff. Land works; a partial or unreviewed Land asks first, in plain words.

F4. **Task panel.** Opens from a card and from the sidebar; shows thread, diff, checks, history; reply, cancel and Land work from it; closing it returns where you were.

F5. **Board tree.** Mode switch Conversation ⇄ Board keeps the project and Tasks. L0 shows all branches and features without scrolling at 1280×800; zoom L0 → branch → L1 → L2 and back; a failing feature is visible at L0; positions do not move between views.

F6. **Graph.** Tree ⇄ Graph keeps level, selection and lens; selecting a feature shows its relations and sentences.

F7. **Verify.** Verify from L2 and from the Board scene: running state shows, the result appears, a 409 shows a message.

F8. **Live updates and reconnect.** While a Task runs, the Board and cards update without reload. Restart the server: the app reconnects by itself and shows no stale "working" state.

F9. **Keyboard and accessibility.** Every feature, sample and card action is reachable by keyboard; focus is visible; statuses are distinguishable in grayscale.

F10. **Narrow window and language.** At ~390 px nothing is cut off or unreachable, no horizontal page scroll; switching language changes UI text everywhere with no leftover English/Chinese keys.

F11. **Empty and error states.** No projects, no Tasks, server down, failed check, failed worker: each shows a clear message and one next action, never a blank area or raw JSON.
