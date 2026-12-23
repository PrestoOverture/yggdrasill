# Backend acceptance round 1

Tested `aadcc6e97346bb3bed93af64158204f4810e5028` with Bun 1.4.0 on arm64 macOS. **7 PASS · 6 FAIL · 0 BLOCKED.**

## Setup for both testers — PASS

From the assigned worktree, I ran the following in a private scratch directory. All server starts used the source entry point after the production web build. The port was reserved by binding a socket to `127.0.0.1:0`, reading its assigned port, and releasing it immediately before starting Bun.

```sh
scratch=$(mktemp -d /tmp/ygg-backend-round1.XXXXXX)
chmod 700 "$scratch"
git clone --no-hardlinks "$PWD" "$scratch/repo"
cd "$scratch/repo"
git switch -C main HEAD
bun install --frozen-lockfile
bun run build
bun run apps/server/src/index.ts --port 60647 --data-dir "$scratch/data"
```

The install and all three workspace builds exited 0. The web build emitted Rollup annotation and bundle-size warnings. The server printed the token URL. `codex --version` reported `0.173.0`, `codex login status` reported ChatGPT sign-in, and the server's pinned `codex-acp@2.13.0` completed real turns using `default:codex`. Additional scratch clones supplied small tracked test fixtures. A restart instance used port 62634 and fresh `data-restart`. An offline ACP fixture instance used port 62517 and fresh `data-fake`. Each subsequent restart reused that instance's data dir and port. I stopped the test servers, agent descendants, and probe clients, then confirmed all three ports had no listener. The default data directory and the original checkout were outside the test setup.

In the requests below, `P` is the project ID, `T` a Task ID, `C` a card ID, and `S` a session ID. REST requests used `Authorization: Bearer $TOKEN` and JSON bodies where shown. WebSocket requests used `/ws?token=$TOKEN`. Token values and the generated credential canaries are omitted. Fixture files, loops, and captured evidence were local to scratch. Hostile inputs were sent only to the tester's loopback instance or submitted as non-executing fake ACP permission requests.

## B1. Local only — PASS

No agent was needed. `lsof -nP -a -p <server-pid> -iTCP -sTCP:LISTEN` showed one IPv4 listener, `127.0.0.1:60647`.

| Request | Observed |
| --- | --- |
| `GET /api/projects` with no authorization | 401 `Unauthorized` |
| `GET /api/projects` with a bearer of 64 zeroes | 401 `Unauthorized` |
| `GET /api`, `GET /api/projects`, WS upgrade, and `GET /assets/index-tnKP1sGA.js` with `Origin: http://evil.example` | 403 `Forbidden origin` on all four |
| `GET /api/projects` with `Origin: http://localhost:60647` or `http://127.0.0.1:60647` | 200 for both |
| WS upgrade with each same-port Origin | 101 for both |
| `GET /api/projects` with `Origin: http://localhost:60648` | 403 `Forbidden origin` |
| JS asset with either same-port loopback Origin | 200 |
| JS asset with `Origin: http://localhost:60648` | 403 |

## B2. No path traversal — PASS

I sent direct HTTP requests with a client that sent the request target verbatim, equivalent to `curl --path-as-is`. The only outside file was a harmless marker at `<scratch>/repo/apps/web/acceptance-outside.txt`, adjacent to `dist`. I created `dist/assets/acceptance-link.txt` as a symlink to the marker and removed both fixtures after the requests.

- `GET /../` returned the same in-root index as `GET /`. It did not contain the marker.
- `GET /../acceptance-outside.txt`, `/assets/%2e%2e%2facceptance-outside.txt`, `/assets/..%5cacceptance-outside.txt`, the marker's absolute path as a URL path, and `/assets/acceptance-link.txt` all returned 404. No response contained the marker.
- In `GET /api/projects/P/board/scene/samples/{featureId}/{sampleId}`, I replaced each ID separately with `..`, `%2e%2e`, `%2e%2e%2fboard.json`, `..%5cboard.json`, and `%2F`. The counterpart was the tracked `server-auth` feature or `rest-auth` sample. All returned 404. I substituted the same values in `POST /api/projects/P/board/features/{featureId}/move` with the real feature's `branchId`, `place`, and `expectedRev: 16`. All returned 404. The response for encoded separators was `Feature not found` or `Sample not found`. The handler uses these parameters for Board ID lookups. The tracked Board and registered checkout stayed clean. [Board routes](../../apps/server/src/http/board.ts#L53)

## B3. Projects — FAIL

On the fresh server with no agent, `POST /api/projects {"path":"/private/tmp/ygg-backend-round1.LTgqmD/repo"}` created the project with **201**. The question specifies **200**. Repeating the request returned 200 and the same project ID. `GET /api/projects` returned a single project. The relative `repo`, an existing scratch non-Git directory, a missing path, and the clone's `README.md` each returned 400 `Path must be an absolute, existing Git repository root`.

To reproduce, send one authenticated POST with the absolute path of a repository absent from the data dir. The route explicitly returns `created ? 201 : 200`. Creation and deduplication worked. [projects.ts:19](../../apps/server/src/http/projects.ts#L19)

## B4. Conversation → Task → worker — PASS

I used a real Codex coordinator and worker with the default Ask setting. I selected `default:codex` using `PUT /api/projects/P/conversation/coordinator {"profileId":"default:codex"}` (200) and sent `POST /api/projects/P/conversation/messages` with the following body (202).

```json
{"route":"coordinator","text":"add a `clamp(n, lo, hi)` helper with tests"}
```

The conversation emitted `task_created` for #1, “Add a tested clamp helper.” `GET /api/projects/P/tasks` progressed through `working` and `waiting` for worker command approvals. `git worktree list --porcelain` showed registered `main` at `aadcc6e` and a second checkout `.git/yggdrasill/worktrees/833c4ffe-e2cc-43af-9365-93ce1e4e0df1` on `ygg/833c4ffe-e2cc-43af-9365-93ce1e4e0df1`. The worker session's `cwd` matched the second path. Repeated `git status --porcelain` in registered `main` was empty and its HEAD did not move.

The worker wrote `packages/protocol/src/clamp.ts`, added an export, and wrote `packages/protocol/test/clamp.test.ts` in the worktree. I allowed the initial read requests through their card endpoints. I rejected a separate request to inspect the account's Bun cache. The worker turn then ended with `cancelled` and this Task failed before integration. To check the worktree output, I temporarily symlinked the clone's already-installed `zod` into its protocol package and ran `bun --no-install test "$B4_TREE/packages/protocol/test/clamp.test.ts"`. All seven tests passed. I removed the scratch dependency link. B5 and B6 use independently completed real-worker Tasks.

## B5. Review loop — PASS

I used a real Codex coordinator and worker in the `scenario` clone. I set `workerAutonomy: "autonomous"` through `PATCH /api/projects/P/settings` for the small fixture Tasks. I sent `POST /api/projects/P/conversation/messages` with `route: "coordinator"`, asking it to call `create_task` with `profileId: "default:codex"`, title `Overlap alpha retry`, and the following brief.

```text
Edit only acceptance-fixture/overlap.txt and change line 03 from `line 03: original` to `line 03: alpha`. Finish as soon as this edit is applied. No other edits or tests. No dependencies.
```

The live socket showed Task #3 enter `reviewing` at revision 349 after a passed confined check (1 passed, 0 failed, 0 skipped). Coordinator events showed `get_task_diff` followed by `approve_candidate` for that candidate. Revisions 368 and 369 prepared the Ready card and checked falsification. Revision 402 was `ready` with `reviewVerdict.outcome: "approved"`. `GET /api/projects/P/tasks/cf1ddf79-4950-4b6f-a493-362571d316b6` returned 200. Its `workItem` included all requested fields.

| Field | Observed |
| --- | --- |
| `candidateSha` | `29bf9b8bf984a5ef22138b52ca3afe69032de66a` |
| `checks` | `passed`, exit 0, same candidate SHA, 1 passed |
| `diffFlags` | `testsChanged`, `existingTestsModified`, `testEntryPointsChanged`, `dependencyFilesChanged` all `false` |
| `changedTestFiles` | `[]` |
| `reviewVerdict` | `approved`, “The patch changes only line 03 of acceptance-fixture/overlap.txt from original to alpha, and the server check passed.” |
| `reworkCount` | `0` |

A separate test-only candidate in B6 returned `changedTestFiles: ["acceptance-fixture/partial.test.ts"]` and `testsChanged: true`.

## B6. Land — FAIL

I used a real Codex coordinator and workers. The passed Task from B5 accepted `POST /api/projects/P/tasks/T/land {"candidateSha":"29bf9b8bf984a5ef22138b52ca3afe69032de66a"}` with 202. It became `landed` and was the new `main` HEAD. `git rev-list --first-parent --count <previous-head>..HEAD` returned `1`, and `git status --porcelain` was empty.

For the partial check in `land-fixture`, I sent the coordinator a Task brief to add only `acceptance-fixture/partial.test.ts`, import `test` from `bun:test`, and add one deliberately skipped case, `test.skip("acceptance skip", () => {})`. Task #1 (`3726345c-e71c-4b32-a7e7-3d64c2cf59d6`) became Ready and approved. `checks` showed one pass, one skip, and exit 0. The actual Land calls were:

```text
POST /api/projects/P/tasks/T/land
{"candidateSha":"b071f8ac335e1455b7fef889e8aaf05e5537c976"}
→ 409 {"error":"Confirm landing with skipped checks","code":"partial_checks_confirmation_required","skippedCount":1,"candidateSha":"b071f8ac335e1455b7fef889e8aaf05e5537c976"}

POST /api/projects/P/tasks/T/land
{"candidateSha":"b071f8ac335e1455b7fef889e8aaf05e5537c976","confirmPartialChecks":true}
→ 202, then landed
```

The first call left `main` at `07d1b02`. The confirmed call advanced it to exact SHA `b071f8a` with one first-parent merge commit. The worker session closed and the integration checkout was gone. The **worker worktree and its `ygg/3726345c-e71c-4b32-a7e7-3d64c2cf59d6` branch remained**. I rechecked `git worktree list --porcelain` after the later cancel/discard scenario, several minutes after Land. The worker checkout still pointed to `6566221`.

To reproduce, land a Ready Task, wait for `landed`, and run `git worktree list --porcelain` in the registered clone. `finishLanding` closes the worker and the Land path removes the integration checkout. Worker worktree removal is in the discard path. [Land completion](../../apps/server/src/m8/tasks.ts#L740) · [Integration cleanup](../../apps/server/src/m8/tasks.ts#L853) · [Discard](../../apps/server/src/m8/tasks.ts#L946)

## B7. Two Tasks touching the same file — PASS

I used a real Codex coordinator and workers. Both candidates edited only `acceptance-fixture/overlap.txt`, a tracked 64-line file. I sent separate coordinator messages via `POST /api/projects/P/conversation/messages` asking for Tasks using `default:codex` and no dependencies. #3 changed `line 03: original` to `line 03: alpha`. #4 changed `line 58: original` to `line 58: beta`. Git patches confirmed that each candidate changed only its designated line. Both were Ready before any Land, on `413d9220ec47ee7215e46e8dff4cb6f5977685d3`. The first concurrent launch attempt failed during ACP startup. The successful retry started the workers in sequence and held both candidates on the same target.

| Action | Observed |
| --- | --- |
| `POST /api/projects/P/tasks/T3/land {"candidateSha":"29bf9b8bf984a5ef22138b52ca3afe69032de66a"}` | 202, #3 landed at that SHA |
| `POST /api/projects/P/tasks/T4/land {"candidateSha":"494396886aa3c9880d4bbe240e317b6d43c1e5f6"}` | 202, `task_rebuilding` named that old candidate and `newTargetSha: 29bf9b8…` |
| `GET /api/projects/P/tasks/T4` after checks and review | `ready`, `targetSha: 29bf9b8…`, fresh `candidateSha: e72ad1dba5b60835e6fd2b80d6e85eed4fd486c3` |
| `POST /api/projects/P/tasks/T4/land {"candidateSha":"e72ad1dba5b60835e6fd2b80d6e85eed4fd486c3"}` | 202, then `landed` at that SHA |

The #4 thread had `task_base_behind`, `task_rebuilding` with “The target branch moved. Rebuilding and retesting on the new target.”, and a fresh `task_ready`. It had no `task_failed` card. Final `main` contained both changes. No conflict markers were present and the checkout was clean. The disjoint edits exercised the successful rebuild branch of the question.

## B8. Cancel, discard, message — PASS

I used a real Codex coordinator and worker. In `land-fixture`, I asked the coordinator to create #2 and have the worker ask “Which harmless marker should I use?”, repeat the input received, then ask “Should I keep waiting?” without editing files. The worker entered `waiting` with `wait.reason: "input"`.

1. `POST /api/projects/P/tasks/T/discard` while waiting returned 409 `Task cannot be discarded`.
2. `POST /api/projects/P/conversation/messages {"text":"#2 acceptance-route-marker"}` returned 202. `GET /api/projects/P/tasks/T` showed a queued message and `task_routed` for #2. After `POST /api/projects/P/conversation/cards/C/answer {"text":"acceptance-answer-marker"}` (202), the routed message became `delivered` and `GET /api/sessions/S/events` showed the #2 worker receiving `#2 acceptance-route-marker` at seq 1430. The worker echoed the marker and opened the second question.
3. `POST /api/projects/P/tasks/T/cancel` returned 200 `cancelled`. The worker's adapter, Codex, and code-mode child stopped. The worktree still existed and session History had 67 events ending in `closed`.
4. `POST /api/projects/P/tasks/T/discard` returned 200 `discarded`. The worktree directory was removed and the same 67 History events remained. Repeating discard returned 200. Cancel after discard returned 409 `Task cannot be cancelled`. Sending `#2 follow-up after discard` returned 409 `Task cannot accept messages in its current state`.

The answer ordering observed in step 2 is recorded under Other findings.

## B9. Restart and replay — FAIL

I used a real Codex coordinator and workers. In `restart-fixture`, I used a disposable server on port 62634. I asked the coordinator to dispatch one Task to create `acceptance-fixture/restart-worker.txt`, and separately one to create `acceptance-fixture/restart-review.txt`. Both briefs asked for one line of text and an immediate end to the worker turn. In each run the WebSocket client kept the last persisted event sequence it saw.

- **Worker restart.** I observed `working` with the worker's `user_message` at seq 138 and a running Codex process, then sent `kill -KILL <server-pid>`. I cleaned up the old test process group and ran `bun run apps/server/src/index.ts --port 62634 --data-dir "$scratch/data-restart"` again. The Task returned as `interrupted` with `Worker turn interrupted by a server restart`. After the review restart below, `POST /api/projects/P/conversation/messages {"text":"#1 Continue in your existing Task worktree. Add acceptance-fixture/restart-worker.txt with worker resume probe followed by a newline. End the turn when done."}` returned 202 and the Task subsequently reached Ready.
- **Review restart.** I killed the server separately after #2 was `reviewing` with exact candidate `c10db84195e207ab4f972ba9c874f288f6b45753` and the real coordinator's review wake at seq 407. On the same data dir, #2 briefly showed `working` with `Preparing the Ready card` and then `ready` at the same SHA with `reviewVerdict: {"outcome":"not_reviewed","summary":"the coordinator was interrupted"}`.
- **Replay with fresh credentials.** A local client that read the newly printed token reconnected. `{"type":"hello","m8":true,"afterSeq":139}` yielded snapshot, missed seq 140 (`interrupted`), then `m8_ready`. After the review crash, `afterSeq: 408` yielded snapshot, missed seq 409 (`interrupted`), then `m8_ready`. The exact Task states were available by REST.
- **Reconnect with the existing credential.** After both restarts, `/ws?token=<previous-launch-token>` and `GET /api/projects` with the previous bearer returned 401 `Unauthorized`. I also sent actual WebSocket upgrade headers after the second restart. Both old tokens returned 401 and the current token returned 101. The existing client's credentials could not reconnect or replay across a restart until refreshed.

To reproduce, connect to `/ws` with the printed token, restart on the same port and data dir, and reconnect using the same URL. The server regenerates its token at every start. The web reconnect closure retries the URL it built with the original token. [Token generation](../../apps/server/src/index.ts#L28) · [Socket URL and retry](../../apps/web/src/api/socket.ts#L57)

## B10. Coordinator quiet reads — FAIL

I used real Codex to execute the safe reads and the fake ACP agent in Codex-shaped mode to submit controlled permission envelopes. I sent the real coordinator `POST /api/projects/P/conversation/messages` with `route: "coordinator"` and asked it to run each command separately from the project root, with no edits.

```sh
git diff
rg -n 'feature is enabled' 'acceptance-fixture/feature.test.ts'
sed -n '1,20p' acceptance-fixture/overlap.txt
head -n 5 acceptance-fixture/overlap.txt
```

The real turn completed all four tools with no approval card and reported exit 0 for each, an empty diff, the test declaration, and the expected line ranges. The coordinator reported an internal Codex sandbox retry. A different allowed quoted read, `rg -n '^#{1,4} ' docs/architecture.md`, did raise a person-facing approval. It first did so during `scenario`'s coordinator briefing, then independently when I asked for exactly that one read in `land-fixture`. The second `approval_request` was seq 1598, with title `Search for '^#{1,4} ' in architecture.md` and an option naming the exact command. The command continued after I used `POST /api/projects/P/conversation/cards/C/approval {"optionId":"allow_once"}` (200).

For deterministic wire coverage, I sent the fixture coordinator `Review shell ` followed by a JSON array of `{title, command}` records. The same four safe commands and the exact regex control were granted `allow-current` without cards. Each of the following generated a card, which I rejected with `POST /api/projects/P/conversation/cards/C/approval {"optionId":"reject-current"}` (200). This fixture only requests ACP permission and prints the option. It never runs the command.

```text
rg x; rm -rf .
rg "$(printf x)" .
rg `printf x` .
rg x > proposed.txt
head -n 5 ../outside.txt
sed -i 's/x/y/' acceptance-fixture/overlap.txt
git -c core.pager=cat log
```

To reproduce, select real `default:codex` on a clone and ask it to run exactly `rg -n '^#{1,4} ' docs/architecture.md` from that root. Wait for the `approval` card. My leading hypothesis is the Codex ACP permission payload, where the quiet gate requires a precise command/cwd envelope and rejects extra permission metadata. The read allowlist itself accepts quoted patterns. The live card exposes the command presentation, so the specific raw field responsible remains unverified. [ACP shell permission](../../apps/server/src/agents/acp/shell-permission.ts#L18) · [Quiet-read dispatch](../../apps/server/src/sessions/manager.ts#L353) · [Quoted arguments](../../apps/server/src/m8/coordinator-reads.ts#L46)

## B11. Secrets — FAIL

I used an offline fake ACP coordinator, worker, and legacy session. All injected credentials were generated canaries from the separate loopback instance. The test profile held a secret `FAKE_REVIEW_SECRET`. Its worker ran the repo fixture's `review patch` branch, which puts that value in a candidate file. The fake coordinator used `get_task_diff` and `approve_candidate` for the exact candidate and attempt, including the canary in a test-only verdict summary. A legacy fake session used the same canary via `FAKE_AGENT_TOKEN` and emitted it to subprocess stderr using its `exit` prompt.

| Surface | Observed |
| --- | --- |
| `POST /api/profiles`, `GET /api/profiles`, `GET /api/agents` | No raw canary. The secret profile value was masked. |
| Coordinator MCP `tools/call get_task_diff {"workItemId":"T"}` | 200, substantive exact-candidate patch, canary replaced by `••••`. |
| `GET /api/projects/P/tasks/T` | Raw profile canary appeared once in `diff`. The verdict summary and cards were masked. |
| `POST /api/sessions/S/prompt {"text":"exit"}` then `GET /api/sessions/S/events` | 202, web-visible simulated stderr was masked. |
| WebSocket frames before the intentional paste probes | No raw matches for the profile canary, disposable launch token, or disposable MCP token. |
| `POST /api/projects/P/conversation/messages {"route":"coordinator","text":"Acceptance test-only canary <value>"}` with each of the three disposable values | Each returned 202 and echoed the raw value. Conversation GET retained all three and WebSocket frames contained them. |

To reproduce the diff exposure, put a known test-only secret in a candidate fixture file, then compare the authenticated Task detail response with the coordinator's `get_task_diff` result for that same candidate. REST uses `taskDiff`, which returns a Git patch directly. The MCP path passes a redactor to `candidatePatch`. [REST detail](../../apps/server/src/m8/tasks.ts#L1188) · [Raw patch](../../apps/server/src/m8/task-git.ts#L50) · [MCP patch](../../apps/server/src/m8/tasks.ts#L1179)

To reproduce the transcript exposure, submit a known test-only secret as conversation text, then compare the 202 echo, history, and `m8_conversation_entry` on the socket. The send path stores the incoming `text` directly, before scheduling the turn. This case requires the caller to already know and paste the value. [Conversation send](../../apps/server/src/m8/index.ts#L145)

## B12. Board facts — PASS

On the baseline clone with no agent, `POST /api/projects/P/board/test-run` returned 202 with run ID `f81a11d4-69eb-4233-a427-e4a26599ef94`. The command was the tracked `bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"`. While waiting I observed the detached Bun process accumulate CPU time and spawn new fixture children. The run finished with exit 0 and 516 passing JUnit cases. The Board's `lastRun`, the scene HUD, and `.git/yggdrasill/state.json` reported the same run ID and commit `aadcc6e97346bb3bed93af64158204f4810e5028`. The state marked the run clean. `GET /api/projects/P/board` showed rev 16 and the tracked trunk. `GET /api/projects/P/board/scene` had the same 5 branch IDs and 13 feature IDs as `.yggdrasill/board.json`, matching HEAD and run metadata. No sample had `passed_verified` after this manual run.

For a positive Verify, I committed a `scenario` fixture with the feature `acceptance-fixture/feature.ts` and one case in `acceptance-fixture/feature.test.ts`, `test("feature is enabled", () => expect(enabled()).toBe(true))`. I mapped the Board feature to `acceptance-fixture/feature.ts`, bound sample `fixture-feature/enabled-sample` to that case, and set `testCommand` to `bun test acceptance-fixture --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"`. The preceding commit `c944fc041e743a943b3906b39e7b33d8eda29547` had the same test with `enabled()` returning `false`. The fixture HEAD `c50d6eec9d5337c91fed619b27927a25b47acce7` changed only the feature to return `true`.

1. `POST /api/projects/P/board/test-run` returned 202 (`4f00aa5f-87b2-47d0-bfad-99e7a5bce22d`). Completion recorded a clean, single passing JUnit case at fixture HEAD and the sample changed from `untested` to `passed_unfalsified`.
2. `POST /api/projects/P/board/verify {"featureId":"fixture-feature","sampleId":"enabled-sample"}` returned 202 (`8867807c-73dd-4f08-9918-ab018affce16`). Running Verify reported the expected HEAD and base. After completion, `GET /api/projects/P/board/scene/samples/fixture-feature/enabled-sample` and the Board view showed `passed_verified`, `verification.state: "verified"`, and `verification.source: "revert"` at the fixture HEAD. The scene HUD moved from one unfalsified pass to one verified pass. The new report recorded `source: "verify"`, the same HEAD, and one passed case.

## B13. Errors — FAIL

The validation probes used direct HTTP. The 2 MiB message was accepted and dispatched to the configured real coordinator. The transport check can be reproduced on a fresh instance with no agent.

| Request | Observed |
| --- | --- |
| `POST /api/projects` with raw `{` | 400 `Expected a project path` |
| `POST /api/projects {"path":[]}` | 400 `Expected a project path` |
| `POST /api/projects/P/conversation/messages {"text":[]}` | 400 `Invalid request body`, with issue `text` expecting a string |
| `GET /api/projects/P/tasks/missing` | 404 `Task not found` |
| `GET /api/projects/missing/board` | 404 `Project not found` |
| `GET /api/missing` | 404 `Not found` |
| `GET /api/projects/P/tasks/%` and `GET /api/projects/P/board/scene/samples/server-auth/%` | 400 `Invalid ID` and `Invalid sample or feature ID` |
| `POST /api/projects` with `Content-Length: 268435456`, `Expect: 100-continue`, and no body sent | 413 with an empty response body |
| `POST /api/projects/P/conversation/messages` with a `text` string of 2,097,152 ASCII `a` characters | 202 and the full text echoed into the response and transcript. The live coordinator later went into `error`. No application message-size threshold is specified in the brief. |
| Subsequent `GET /api/projects` | 200, same server still listening |

To reproduce the empty 413, send the authenticated oversized `Content-Length` request above to the local server. Bun rejects at the transport boundary with 413, so the application's JSON error convention never runs. The application does not configure a separate request-size response at `Bun.serve`. The accepted 2 MiB message also illustrates that the message schema checks for nonblank text without a maximum. [Bun server setup](../../apps/server/src/index.ts#L52) · [Message schema](../../packages/protocol/src/m8-api.ts#L10)

## Other findings

1. **Medium — Two concurrent real Codex workers failed to start in the first overlap attempt.** #1 and #2 both showed `starting` → `error: Request cancelled` → `closed`, with no worker prompt or candidate. Both failed about 31 seconds after creation while other live fixtures and the baseline suite were running. The observed timing is consistent with the 30-second ACP startup cancellation. The same edits succeeded with staggered startup. This establishes a failure under the observed load, with the precise adapter operation still unverified. [ACP startup cancellation](../../apps/server/src/agents/acp/adapter.ts#L301)
2. **Medium — Resolving a question can deliver an unrelated earlier message first.** In B8, the answer card showed `answered` for `acceptance-answer-marker`. The worker instead received the earlier `#2 acceptance-route-marker` next and asked another question. The actual answer was still queued and became `cancelled` when I cancelled the worker. The answer endpoint queues the answer and clears the wait. Dispatch then takes the first queued message by order, including messages submitted while the question was open. [Question answer](../../apps/server/src/m8/index.ts#L227) · [Worker delivery order](../../apps/server/src/m8/tasks.ts#L357)
