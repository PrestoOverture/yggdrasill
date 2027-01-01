# Proposal

## Goal

The person can choose Antigravity like Claude Code and Codex: as the coordinator and as a worker that runs without approval prompts. Antigravity is in the list of agents since the first version, but it isn't found on a normal installation, has never run as a real worker or coordinator, and doesn't qualify for Autonomous work. The person asked for it on 2027-01-01, after Google's terms began to allow other tools to run the unmodified Antigravity CLI.

The person can also sign in to the Google account they want from Settings, as in T3 Code: each account is its own entry with **Sign in** and **Sign out**, next to the sign-in that `agy` already has on this computer, and every project chooses among them.

## Background

Read on 2027-01-01:

- [Terms](https://antigravity.google/terms), additional terms, clause 6, and the [FAQ](https://antigravity.google/docs/faq): allowed is "running the unmodified Antigravity harness through its supported interfaces", also as a subagent of another harness or with one's own interface. Not allowed: using its sign-in or tokens outside that runtime, changing or bypassing the runtime, using it as a plain model proxy, sharing one plan between people. No limit on parallel sessions is stated.
- [ACP page](https://antigravity.google/docs/cli/acp.md): `agy acp`, protocol version 1, MCP over stdio and HTTP, modes `default`, `accept-edits`, `auto`, `plan`, options `model` and `thought_level`.

Tried with `agy` 1.5.26, without sending a prompt: the installer puts it into `~/.gemini/bin`, which may not be on PATH. `session/new` worked with the person's existing sign-in and an empty `--gemini-dir`, so settings and sign-in are separate; it listed models and modes. Flags that may help: `--gemini-dir`, `--app-data-dir`, `--include-default-customizations=false`, `--dangerously-skip-permissions`, `--process-per-session`.

Sign-in, tried the same day without finishing one:

- With its own `--gemini-dir` and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, `agy` 1.5.26 doesn't see the sign-in in the Keychain: `session/new` answers `-32000 Authentication required`. So one folder holds one account. Without the variable all folders share one Keychain entry. The variable isn't in Google's documentation; T3 Code (MIT, [`antigravityAuthSupport.ts`](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/provider/antigravityAuthSupport.ts), [`AntigravityAuth.ts`](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/provider/AntigravityAuth.ts)) uses it the same way.
- `agy acp --login` is documented. It prints a link on `accounts.google.com` and waits on standard input for the code, or the address of the page on `antigravity.google/oauth-callback` that shows it. It opens no browser, so it also works when the person uses Yggdrasill from another device. ACP `authenticate` runs `/usr/bin/open` on the server's computer even when `BROWSER` is set.
- `--app-data-dir` is joined beneath `--gemini-dir`, also when it is absolute.
- ACP offers `auth.logout`.

Decided on 2026-12-03 (`openspec/changes/archive/2026-12-03-worker-autonomy`): such a worker runs with the agent's own prompts and own sandbox off, inside our sandbox, and only after the probe passes.

## Constraints

- **Owners:** Codex for `apps/server` and `packages/protocol`; Gemini for `apps/web`.
- **Out of scope:** sign-in from Settings for other agents, Gemini Enterprise and API keys for Antigravity, showing the account's address, switching accounts automatically when a quota is used up, Gemini CLI, the pilot that lets other apps use a Google plan directly, showing the remaining quota unless ACP reports it in a structured form.
- **Terms:** start only the unmodified `agy`. Never read, copy, log or pass on its tokens or Keychain items; a check for "signed in" goes through ACP.
- **Accounts:** the unmodified `agy` does the whole sign-in and keeps the result in a private folder of that entry (mode 0700) in the server's data. Yggdrasill only passes on the link and the code. The link is shown only if it is Google's sign-in page with the expected return address. The code is treated as a secret: not stored, logged, or sent back.
- Signing in or out of an entry never touches the sign-in that `agy` has on this computer. That one is the built-in entry; it has no Sign out in Yggdrasill.
- No worker reads another entry's folder, and no other agent reads any of them.
- The same protection as for Claude Code and Codex workers. Whatever Antigravity can't be stopped from doing keeps it out of Autonomous, and the reason is written down.
- Don't change the person's `~/.gemini` or Antigravity settings. A worker and a coordinator start without the person's own MCP servers, hooks and rules, as the other two do.
- Starts after `stay-on-the-board` group 1. Real runs use the person's quota: keep them small, with the Neon model.

## Success Conditions

1. A server test shows that `agy` is found in its usual install folder when it isn't on PATH, that PATH and `agents.json` win over that, and that nothing is run or installed to find it.
2. `bun run probe:worker -- --profile default:antigravity` passes every check with the real `agy`. If a check can't pass, the agent stays in Ask, and `design.md` says which check and why.
3. Server tests show the modes for each role: a coordinator that can't write to the project, an Ask worker whose requests reach the person, and an Autonomous worker without requests.
4. Server tests show that a session of any role starts without the person's MCP servers, hooks and rules, and that no token, Keychain item or account name reaches logs, the database or the browser.
5. Server tests with a fake agent show the texts for not signed in, quota used up and an unknown model, and that the chosen model is the one that runs.
6. In a live run Antigravity is the coordinator of a small project and its worker: a request, a Task with a question, a commit message, a review, a Merge, and a stop and restart in between. No process is left afterwards.
7. Server tests with a fake `agy` show a sign-in that succeeds, a wrong code, a cancelled one, one that expires after 15 minutes, a restart in the middle, and two entries at once. No process is left, and neither link nor code is in the logs or the database.
8. Server tests show that two entries run with two different folders at the same time, that an entry without a sign-in can't be chosen, that signing out is refused while a session of the entry works, and that it and deleting the entry remove the folder.
9. Web tests and the demo show adding an account, signing in with link and code, each failure, signing out, and the choice of the account for coordinator and worker, in both languages.
10. In a live run the person signs in to an account of their choice; a Task runs on it, and the sign-in that `agy` had before still works after signing out.
11. Both READMEs name Antigravity where they name the agents that can work on their own, if condition 2 holds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agents/connections`: finding an agent outside PATH
- `agents/settings`: which agents qualify for Autonomous; accounts with their own sign-in
- `tasks/worker-confinement`: Autonomous mode of Antigravity, and who can read an account's folder
- `coordinator`: approvals of Yggdrasill's own tools for Antigravity
- `web/settings`: signing in and out of an account
