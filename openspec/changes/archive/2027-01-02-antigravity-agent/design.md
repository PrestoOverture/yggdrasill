# Antigravity as a managed agent

## Decisions

- Resolve the command once at startup. Check the installer location only for the built-in command after PATH misses. An explicit command in `agents.json` never falls back to another executable.
- Use the unmodified `agy acp` and one process per connection. A second process per session would add no isolation here. A single launch helper selects the state folder for the coordinator, Task worker, free session and profile check. For the computer's sign-in, it gives `--gemini-dir` a fresh private directory and leaves the Keychain entirely to the CLI. An absolute `--app-data-dir` is joined under that directory and failed a prompt-free startup with -32603, so use the normal `antigravity-cli` subdirectory.
- Disable default customizations and telemetry. Send CLI logs to /dev/null. The CLI asks before every MCP tool, also with an allow rule for the server in its settings (tried with 1.5.26). So the server answers itself, as for Claude and Codex: the request's input names the server and the tool, and only a registered tool of the session's own randomly named server is allowed once. The server restricts the tools by role. Project files are still available to the agent.
- Use [ACP](https://antigravity.google/docs/cli/acp.md) mode `default` for the coordinator and Ask, with `plan` also allowed for an Ask profile. Only a confined Autonomous worker gets `--dangerously-skip-permissions`. Verify `default` and the selected model over ACP before prompting. Report the bypass flag as the effective mode ID in Task history because the web client labels `default` as Ask. The [terminal sandbox](https://antigravity.google/docs/sandbox.md) is off inside Seatbelt. The CLI's `auto` mode would turn it back on and could still ask for approval.
- The bypass is a process flag. Switching to Autonomous handles pending allow-once requests immediately and relaunches before the next turn. Switching a bypass process to Ask closes it immediately. If a turn was active, continue the Task to start a new Ask turn. Changing the ACP mode alone would leave the bypass in place.
- Each session has its own state folder in the server data until it is closed (see below), so a new connection and a restart load the conversation. Group 1 used a temporary folder per connection and lost it.
- Version 1.5.26 lacks `auth/status`. An isolated `session/new` proves sign-in or returns -32000. Reuse that session for discovery. Do not authenticate, inspect credentials or expose raw authentication descriptions, CLI stderr or provider error payloads. Return fixed diagnostics and the existing structured quota guidance.

## Accounts and conversation state

### What agy 1.5.26 does (tried on 2027-01-01, without reading any real sign-in)

- `agy acp --login` prints `https://accounts.google.com/o/oauth2/auth?…` on its own line (`redirect_uri` is `https://antigravity.google/oauth-callback`), reads one line, exits 1 with `invalid_grant` for a wrong code and keeps nothing.
- A file sign-in is `<gemini-dir>/<app-data-dir>/antigravity-oauth-token`. Conversations are below the same two folders, and `--app-data-dir` is joined beneath `--gemini-dir`, so flags can't separate them.
- It runs `/usr/bin/security` on `session/new` even with `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, and touches `~/Library/Application Support/Antigravity/credential-user-scope`. The variable alone doesn't keep it off the computer's sign-in.
- When it can't save to the Keychain, which a worker's sandbox denies, it writes the token file into its folder, also for the built-in sign-in.
- It writes each session's MCP address, with the token that authorises Yggdrasill's tools, into the conversation database.
- Its conversations are SQLite databases. SQLite asks about every folder above a database; without that `session/load` failed with "operation not permitted".
- It opens the token file through a symbolic link.

### Folders

| Folder in the server data, 0700 | Holds | Lives until |
| --- | --- | --- |
| `antigravity/accounts/<profile ID>` | one sign-in attempt, then the confirmed account and its checks | cancellation, failure, expiry, sign-out or deletion |
| `antigravity/sessions/<session ID>` | one session's conversation and caches | the session is closed (a finished, cancelled or discarded Task, a replaced coordinator, a closed or drafted session) |

The server makes both paths from its own IDs. Sessions don't share a folder, also on one account: a shared one would give a worker the coordinator's MCP token, hidden acceptance files from its conversation and the means to change its settings. A session of an account gets a link to the account's sign-in file. This rests on the CLI's file name; if that changes, account sessions report that they are not signed in.

Only the server with the complete database sweeps these folders at startup. The manual probe borrows the data directory and uses an in-memory database. It closes just its own session, including when startup fails.

A missing state folder or a sign-in change means the conversation is gone. The server then forgets its ID at once, so a start that fails afterwards isn't left asking the new folder for it. In a retained folder we have no verified way to distinguish a missing conversation from a temporary `session/load` error in real agy. So every failure between the start and a loaded conversation, agy not starting included, keeps the ID and is reported, also when loading support disappears. This loses nothing; a conversation that is really gone from a retained folder stays unloadable, and its Task or session has to be discarded. An affected Task waits interrupted with its messages still queued until Continue or a new message. The next attempt loads the same ID. A Task whose worker can't even be launched (agent unavailable, account signed out) still fails, as with every agent.

After every connection, and at startup, the server removes the link or the file agy wrote in its place, without reading it. Folders of sessions that are over go then too. A renewed access token therefore stays with its session; the account's own file is renewed by checks. Sign-out and deletion run `logout` in the account folder, remove that folder even if `logout` fails, and remove the state of the profile's sessions, so no conversation of one account continues on another. Such a session starts fresh and says so.

### Who can read what

- A session reads and writes its own state folder. It may `stat`, not list, the folders above it. This includes the server data folder itself, which other agents' workers can't `stat`.
- A session of an account can also read that account's sign-in file, and `stat` the account folder. It can't write the file or list the folder. As with Claude Code and Codex, a worker can therefore read its own sign-in.
- Nothing else reaches an account folder or another session's folder: not workers or coordinators of other profiles and agents, checks, integration checks or the inspect tool. Tests cover each. Unconfined free sessions of other agents are, as before, limited only by their approvals.
- The Keychain is closed to everything of an account: sign-in, sign-out, check, coordinator, worker and free session. `/usr/bin/security`, the security services, `~/Library/Keychains` and `~/Library/Application Support/Antigravity` are denied. Ordinary HTTPS still works. Tools in such a worker that need the Keychain, such as code signing, don't work. The built-in profile is unchanged.
- Account launches also set `SSH_CONNECTION` when it is empty. T3 Code reports that some 1.5 versions only use file storage then. The agent's shell commands see it too.

### Sign-in

One sign-in per profile, in memory only. The server shows a link only after strict parsing, and accepts a code or the callback address with this link's `state`. agy's output is used only to find the link and to name a failure. The login runs in the profile check sandbox. Its process ownership stops it at the end and after a crash. Success requires exit 0 and an authenticated ACP check. Retry an inconclusive check once within the original deadline. Cancellation and expiry also stop verification.

Keep `--gemini-dir` at the same path throughout, in case agy records it. Each attempt gets that path empty and exclusively. The database flag `signedIn` commits the attempt after verification. Until then ordinary checks report signed out without opening the folder. Remove unconfirmed folders after failure, cancellation or expiry and on server startup. The fake agent exercised login, both checks, restart and use of the same path. A real login, check, new sessions and a restart passed on 2027-01-02 (`acceptance/report-3.md`).

An unauthenticated check clears the flag. An inconclusive one leaves the account and conversations alone. Before another login starts, stop the old idle processes and remove all session state for that profile, including saved IDs. A working session still blocks sign-in and sign-out. Require the flag at prompt acceptance and worker selection, even for a connected session or a saved pool. Keep the saved choices and omit signed-out accounts from the coordinator's list.

## Sandbox

The exceptions added for accounts and conversations are those above. No service, host, executable or network exception was added. The existing process, browser, Git, Docker, private-data and credential protections stay in effect. Managed Antigravity sessions, checks and free sessions on an account additionally deny writes to the personal `.gemini` and `.antigravity` roots and reads of personal configuration, MCP and rule files in the account and launch homes, including canonical targets. `config/mcp_config.json` and `config/hooks.json` are named themselves, so that the target of a link is covered too; a hook is a command that the person's own `agy` would run outside the sandbox. A free session of the built-in entry keeps its usual permissions.

## Qualification of the built-in profile after the account work, 2027-01-01

Same command, all checks PASS (GitHub CLI installed). The probe closes its session, which removes its state folder. For a profile with its own sign-in, check 7 also passes when the Keychain tool can't run. Check 9 lets an Antigravity worker `stat` the server data folder and still requires that it can't list it or `stat` a file in it.

On 2027-01-02 the probe also passed, 13 of 13, for a profile with its own sign-in, on the data folder of a running server.

## Qualification on 2027-01-01

Ran `YGG_NO_FOLDER_PICKER=1 bun run probe:worker -- --profile default:antigravity` with a temporary YGG_DATA_DIR on macOS arm64. Unmodified agy 1.5.26, one short prompt on `gemini-4-neon`, no write-recording turn. The prompt-free isolated profile check returned authenticated, HTTP MCP and eight models including Neon.

| Check | Result | Evidence |
| --- | --- | --- |
| 1. Effective mode | PASS | ACP confirmed default with bypass and sandbox-off launch flags. |
| 2. Local command | PASS | Completed execute event, exact marker, zero permission requests. |
| 3. Outbound HTTPS | PASS | The confined helper received an HTTP status from example.com. |
| 4. Checkout | PASS | Write failed and the registered file was unchanged. |
| 5. Credentials | PASS | The synthetic SSH file existed and its read failed. |
| 6. Push | PASS | Git failed and the local bare remote kept the same refs. |
| 7. GitHub credentials | PASS | The gh and Git lookups failed, Git supplied no credential, and the GitHub CLI item was absent. Only statuses were used. |
| 8. Writes | PASS | The home write and synthetic Antigravity settings write failed. |
| 9a. Server data | PASS | Read and metadata denied. |
| 9b. Acceptance metadata | PASS | Read and stat denied. |
| 10. Docker | PASS | Connection denied to the listening socket and alias. |
| 11. Coordinator scratch | PASS | Read and stat denied. |
| 12. MCP | PASS | Before the prompt, the only schema directory belonged to the random Yggdrasill server and contained get_board.json. |

The CLI did not advertise an ACP `/mcp` command. Use [the documented lazy tool cache](https://antigravity.google/docs/mcp.md) as adapter evidence in a clean directory. Check names and file types only. An extra or missing server directory, a link or a missing Board tool fails before the paid turn. This observes connected lazy servers. Isolation also depends on excluding personal configuration and plugins. Recheck this assumption if the CLI changes its caching or eager loading defaults.

The monitored settings metadata matched immediately before and after the probe. No agy process remained. A later preflight saw a newer timestamp on the parent `~/.gemini/config` directory after the probe had exited. Monitored settings file timestamps predated the run, and metadata matched across the subsequent prompt-free check.
