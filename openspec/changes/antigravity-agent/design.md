# Antigravity as a managed agent

## Decisions

- Resolve the command once at startup. Check the installer location only for the built-in command after PATH misses. An explicit command in `agents.json` never falls back to another executable.
- Use the unmodified `agy acp` and one process per connection. A second process per session would add no isolation here. A single launch helper selects the state folder for the coordinator, Task worker, free session and profile check. For the computer's sign-in, it gives `--gemini-dir` a fresh private directory and leaves the Keychain entirely to the CLI. An absolute `--app-data-dir` is joined under that directory and failed a prompt-free startup with -32603, so use the normal `antigravity-cli` subdirectory.
- Disable default customizations and telemetry. Send CLI logs to /dev/null. The CLI asks before every MCP tool, also with an allow rule for the server in its settings (tried with 1.5.26). So the server answers itself, as for Claude and Codex: the request's input names the server and the tool, and only a registered tool of the session's own randomly named server is allowed once. The server restricts the tools by role. Project files are still available to the agent.
- Use [ACP](https://antigravity.google/docs/cli/acp.md) mode `default` for the coordinator and Ask, with `plan` also allowed for an Ask profile. Only a confined Autonomous worker gets `--dangerously-skip-permissions`. Verify `default` and the selected model over ACP before prompting. Report the bypass flag as the effective mode ID in Task history because the web client labels `default` as Ask. The [terminal sandbox](https://antigravity.google/docs/sandbox.md) is off inside Seatbelt. The CLI's `auto` mode would turn it back on and could still ask for approval.
- The bypass is a process flag. Switching to Autonomous handles pending allow-once requests immediately and relaunches before the next turn. Switching a bypass process to Ask closes it immediately. If a turn was active, continue the Task to start a new Ask turn. Changing the ACP mode alone would leave the bypass in place.
- The built-in launch uses temporary conversation storage. A new connection starts fresh and reports the context loss. The server retains Task history and worktree edits. Do not load an old session ID against a different directory.
- Version 1.5.26 lacks `auth/status`. An isolated `session/new` proves sign-in or returns -32000. Reuse that session for discovery. Do not authenticate, inspect credentials or expose raw authentication descriptions, CLI stderr or provider error payloads. Return fixed diagnostics and the existing structured quota guidance.

## Sandbox

No path, service, host, executable, Keychain or network exception was added. The existing worker scratch and coordinator scratch allowances cover the CLI state. The existing process, browser, Git, Docker, private-data and credential protections stay in effect. Managed Antigravity sessions and checks additionally deny writes to the personal `.gemini` and `.antigravity` roots and reads of personal configuration, MCP and rule files in the account and launch homes, including canonical targets.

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
