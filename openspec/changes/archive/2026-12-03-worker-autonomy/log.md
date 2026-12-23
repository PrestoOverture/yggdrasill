## 2026-12-03 — Person's decisions on worker autonomy; roundtable on carrying them out

The person decided:
- workers run local commands without per-command approval, and only large or critical operations ask;
- the network is open, with no allow-list;
- adapters that cannot be controlled cannot be workers (Claude, Codex and Gemini are expected to pass);
- publishing needs the person's login;
- Claude may commit and push code without asking.

Pushed `f1b4f62..6d45861`.

Roundtable (`docs/worker-autonomy/`, brief plus two rounds, all three seats). **Consensus:**
- Autonomous worker modes: Claude `bypassPermissions` and Codex `agent-full-access` (no nested Seatbelt); Antigravity always-proceed and Gemini CLI `yolo` with the inner sandbox off. Each needs a probe first.
- Workers never push: Yggdrasill gives them a Git environment that cannot push, and Land stays the person's action.
- Read-deny personal credential files; write-deny shell startup files, `~/.gitconfig` and LaunchAgents.
- The coordinator and integration checks are unchanged, including the test-phase network deny.
- Qualification: offline fake-ACP tests plus one manual probe per pinned adapter.
- Ask the person nothing in advance.

**No consensus:**
1. Keychain readable (Claude, Gemini) vs. general access denied with a scoped refresh (Codex).
2. Whether autonomous workers wait for default-deny writes (Codex) or start with the deny-list, tightening after the probe (Claude, Gemini).

Both are recorded in `architecture.md` for the person. Until the person decides, autonomous mode is a per-project local setting, off by default.

| Task | Worker | Result |
|---|---|---|
| 14.1 Protocol + server: per-project `workerAutonomy: "ask" \| "autonomous"` (SQLite, default `ask`); autonomous worker modes set and verified (Claude `bypassPermissions`, Codex `agent-full-access`), refuse to start without a qualifying mode; a worker Git environment that cannot push (`pushInsteadOf` to a forbidden protocol, empty credential helper, server hooks, no prompt); worker Seatbelt read-denies on credential files and write-denies on shell startup files, `~/.gitconfig` and LaunchAgents; `bun run probe:worker` (`b095d0e`) | Codex (T3 worktree) | Claude re-ran all checks (382, also with a token set) and reviewed the Git and Seatbelt code. Merged and pushed (`e248625`) |
| 14.2 Web: Ask / Autonomous setting with what is and is not protected; settled Land button styling; no "review omissions" text on landed Tasks | Gemini (T3 worktree) | Running |

**Adapter probe (qualification), run by Claude with the real adapters on throwaway repositories:** `default:claude` (claude-agent-acp 0.114.0) and `default:codex` (codex-acp 2.13.0) both **PASS all six checks**: effective autonomous mode, a local command with zero permission requests, outbound HTTPS, a denied write to the registered checkout, a denied read of a synthetic credential file, and a blocked `git push` with the bare remote unchanged. Antigravity and Gemini CLI are not probed yet: there is a standing rule against live-testing Gemini CLI on the person's account, so this needs the person.

14.2 (Gemini, `32d45ca`): Claude re-ran all checks (387); only `apps/web`. Merged and pushed (`18e4863`).

**Real Test (14.1 / 14.2)** on the clone updated to main, all through the UI. Settings → Project → Task workers → **Autonomous** → Save showed "Project settings saved", and the API reports `workerAutonomy: "autonomous"`. The copy lists what is and is not protected. Then Task #8 (Claude worker): the worker ran `curl … https://example.com` (result 200) and `git status --short` in its terminal and wrote both into `docs/autonomy-check.txt` with **no approval card**. The Task's effective mode was **Bypass permissions**. The check came back partial, and Land with confirmation landed it. The restart with a different server environment again required re-confirming the coordinator, as designed.

**Person's answers (2026-12-03, later).** Default-deny writes: use autonomous workers now; autonomous is the everyday setting, and the write allow-list follows after the probe has recorded real writes. Gemini (Antigravity, Gemini CLI) probe: later. Keychain: the person asked what it means. While checking, Claude found that the GitHub CLI token (`repo`, `workflow`) lives in the Keychain and backs Git HTTPS for github.com, so a readable Keychain leaves a worker able to push through `gh` if it deliberately tries. This is recorded in `architecture.md` and the decision is still with the person.

**Keychain decided:** keep it readable; the person moves the GitHub CLI token to file storage (`gh auth login --insecure-storage`), covered by the `~/.config/gh` read-deny. No server change needed.

| Task | Worker | Result |
|---|---|---|
| 14.3 Probe check 7 (GitHub CLI token unreachable via `gh`, Git credential fill or a leftover Keychain item; statuses only) and `--record-writes` (metadata snapshot of likely state directories before and after a disposable edit turn) (`9169d31`) | Codex (T3 worktree) | Claude re-ran all checks (394) and reviewed the diff. Merged and pushed (`3fc255f`) |

**Probe 14.3 with the real adapters** (`--record-writes`, Real Test data dir): `default:claude` and `default:codex` both PASS checks 1–6. Check 7 FAILS on both, as expected, because the person has not yet moved the GitHub CLI token out of the Keychain. Writes outside the worktree, with noise from concurrent apps (Cursor, Chrome, T3 Code, input method, Docker) removed:
- Claude: `~/Library/Caches/claude-cli-nodejs/<project>/mcp-logs-*`, `$CLAUDE_CONFIG_DIR/projects/<project>/…` (transcript, memory dir), `$CLAUDE_CONFIG_DIR/session-env/<session>`, `$CLAUDE_CONFIG_DIR/plugins/…`, `~/.npm/_cacache`, `~/.npm/_logs`.
- Codex: `~/.codex/{sessions,session_index.jsonl,tmp,cache,skills,models_cache.json}`, `~/.codex/*.sqlite(-wal)`, **`~/.codex/config.toml`** (codex-acp appends a `[projects."<worktree>"]` trust entry per new worktree; probe runs left two stale entries), `~/Library/Caches/bun`, `~/.npm`.

Findings for the write allow-list:
1. Allowing a whole adapter state directory would let a worker edit the person's own agent configuration, such as Claude `settings.json` hooks or Codex `config.toml` approval policy. Those settings then apply outside the sandbox the next time the person runs the agent. The allow-list has to name the subpaths the adapter writes, and Codex's trust entry needs another route, such as a launch-time config override.
2. The Claude worker loads the person's own MCP servers and claude.ai connectors (MCP logs for Gmail, Google Drive, Google Docs, Calendar, box and more). Under `bypassPermissions` those tools need no approval. Whether workers keep them is a question for the person.

| Task | Worker | Result |
|---|---|---|
| 14.4 Default-deny worker writes (Ask and Autonomous): worktree, scratch, devices and named adapter-state subpaths only; agent config (Claude `settings*.json`, `CLAUDE.md`, hooks, agents, commands, skills, plugins, `.claude.json`, MCP config; Codex `config.toml`, `AGENTS.md`, rules, `auth.json`) denied even inside allowed dirs; Codex worktree trust passed with a launch-time `-c` override instead of a `config.toml` write; probe check 8 (`c9ece90`) | Codex (T3 worktree) | Claude's live probe: Claude worker could not run any shell command (its shell temp folder lives under `/private/tmp/claude-<uid>/…`) |
| 14.4b `CLAUDE_CODE_TMPDIR` set to the worker scratch (`57d552d`) | Codex (T3 worktree) | Claude re-ran all checks (398). Live probes: Claude 7/8 twice (check 7 waits for the person's gh token move); Codex 7/8. Two of three Codex runs refused to run the probe script, reasoning that its own mode is unrestricted or that the script touches credentials; Claude reworded the probe prompt to explain the external sandbox (review fix). No writes to protected agent config in any report. Merged (`88232c0`) |

Probe note: the Codex model sometimes declines to run the probe command. That is the agent's own judgment, not a sandbox failure. Re-run the probe; a run counts only when the command executed.

**Real Test (14.4)** on the clone, server restarted on main `6d0d373` (the coordinator re-confirm after the restart came up again, as designed). Autonomous on. Through the UI: Task #9 (Claude worker, Bypass permissions) ran `bun install --frozen-lockfile` (167 packages) and `bun test packages/protocol` (65 pass) in its worktree under default-deny writes. The worker transcript shows no EPERM or denial. It appended the result line, the check came back partial, and Land with confirmation landed it.

**Person (2026-12-03):** GitHub CLI moved to file storage (`~/.config/gh/hosts.yml`). The old `gh:github.com` Keychain item is still present, so probe check 7 still fails for Claude (1–6 and 8 pass). Worker MCP connectors and personal Claude settings: deferred, not to be changed for now.

**Check 7 after the person removed the leftover Keychain items** (two `gh:github.com` items: one from August, one written during today's `--insecure-storage` login): no `gh:github.com` item remains, and it was not re-created by the probes or Git remote access. `default:claude` **PASSES all 8 checks**. `default:codex` passed 1–6 and 8 in two runs right after the probe script got explanatory comments (`dd3d75a`); in three later runs the Codex model read the script and declined to run it (agent judgment, not a sandbox failure; Codex 5-hour usage at 85%, so retries stopped). Check 7 is enforced by the same Seatbelt profile for both adapters. Follow-up worth considering: make the probe less dependent on the model agreeing to run a script.

## 2026-12-03 — Code review of M8 while the other project runs

The person paused new work on this project and asked for a review. Claude reviewed the backend (`feacb31..HEAD`, `apps/server` and `packages/protocol`) with the code-review skill. Gemini reviewed `apps/web` read-only. Neither found a security issue: agent text renders only as React text, the token stays out of storage, and there are no untrusted links.

| Task | Worker | Result |
|---|---|---|
| 14.5 Backend fixes: worker session closed (MCP revoked, scratch removed) when a Task lands or fails terminally; a queued follow-up no longer clears a ready Task's candidate until the worker accepts it, so reassigning a misrouted message keeps the candidate; no synchronous git spawn for missing checkouts (cached, 30 s retry); legacy routes refuse `integration-*` worktrees. Finding "M8 worktree calls don't wait for the lock" was not a bug: they already pass `wait=true` (test passed before and after) (`54409ca`) | Codex (T3 worktree) | Claude re-ran all checks: one unrelated timing test timed out twice under high machine load (a different test each time) and passed on re-runs; full suite on main 403 pass. Merged (`78da32b`) |
| 14.6 Web fixes from Gemini's review (11 items: frozen live updates after a failed resync, snapshot rollback, outdated autonomy copy, live Discard on recovered Tasks' failed cards, revived base-behind cards, false success notices, task detail races, TaskPanel state leak, minor) | Gemini (T3 worktree) | All 11 fixed with regression tests (`8b0d2a8`). Only `apps/web`. Claude re-ran all checks on main after the merge (412 pass) and checked the new autonomy copy in the running UI ("Requires macOS" once for Task workers; Still protected / Not protected match architecture.md). Merged and pushed (`ddaf013`). Note: historical `task_failed` cards now show only their own detail. Keeping per-card check counts would need an optional protocol field |

## 2026-12-03 — README rewrite; session end (project paused)

The README was rewritten in English (`README.md`) and Chinese (`README.zh-CN.md`) around the objective: problems solved ÷ human attention, where attention is the sum over each time the work needs the person of time to understand plus time to instruct. The person's direction:
- it is a marketing page;
- open with the transition: agents now understand instructions well, so the bottleneck moved from "can the agent understand us" to "can we understand the agent";
- keep text short;
- use tables;
- vision is a human's native language.

Claude wrote the first draft. Gemini did two passes for voice and length. LaTeX was replaced by `docs/images/objective.*.svg` because it did not render in the person's viewer. Other images:
- the workflow is `docs/images/workflow.*.svg`;
- six screenshots are in `docs/images/`.

At the person's request:
- the README ends after "Agents and profiles";
- security model and learn-more were removed;
- a "two modes" section (Conversation / Board) was added after checking the code: on the Board you can instruct from a feature card, confirm drafted cards, and open a Task to approve, reply or Land.

Status at session end: main has all work pushed, and 412 tests are green. Autonomous workers with default-deny writes are qualified for Claude Code (probe 8/8) and Codex (7/8; check 7 not observed because the model declined to run the script). Paused by the person until their other project is done. Next steps are in `roadmap.md` → Next.

