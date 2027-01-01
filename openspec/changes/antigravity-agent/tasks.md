# Tasks

## 1. Codex: server

- [x] 1.1 Find `agy` in its install folder; tests for Success Condition 1
- [x] 1.2 Start options and modes for each role, without the person's own settings; tests for Success Conditions 3 and 4
- [x] 1.3 The probe for Antigravity and its run with the real `agy`; the result with reasons in `design.md` (Success Condition 2)
- [x] 1.4 Sign-in, quota and model texts; tests for Success Condition 5
- [x] 1.5 Run the server and protocol checks; all green

## 2. Codex: accounts (after group 1 is merged)

- [x] 2.1 Protocol: a profile with its own sign-in, the state of a sign-in, and the requests to start, answer, cancel and sign out
- [x] 2.2 The account folder in the start options of every role and of the check; who can read it; tests for Success Condition 8
- [x] 2.2b A session keeps its conversation across a new connection and a server restart, as Claude Code and Codex do: its state folder in the server's data lives as long as the session, for accounts and for the built-in entry. Group 1 starts every connection with an empty folder and reports "Context could not be restored"
- [x] 2.3 Sign-in and sign-out through `agy`; tests for Success Condition 7
- [ ] 2.4 The probe with an account folder, and the result in `design.md`. The probe accepts such a profile (tested with the fake agent) and passes for the built-in one. Left for the lead, after the person signs in: `YGG_NO_FOLDER_PICKER=1 bun run probe:worker -- --profile <account profile ID> --data-dir <the server's data dir>`
- [x] 2.4b From `acceptance/report-1.md`: the CLI's own reads of its tool descriptions don't appear as tool calls, and a tool of Yggdrasill is shown by its name instead of "MCP Tool …" (finding 4)
- [x] 2.5 Run the server and protocol checks; all green
- [ ] 2.6 From Codex's review of groups 1 and 2, each with a test that fails first:
  - The probe never removes or changes the state of sessions in the data folder it is given (its empty database made the startup sweep delete all of them)
  - Whoever signs in to an account again starts without the earlier sign-in's processes and conversations, however that sign-in ended, and nothing prompts on a signed-out account
  - A sign-in that was cancelled, expired or cut off by a crash leaves nothing that a later check accepts; only a check that confirms the sign-in makes it a success
  - A free session on an account can't write the person's `agy` settings either
  - A signed-out account isn't offered to the coordinator and is refused before a Task is prepared
  - A conversation that can't be loaded for a passing reason keeps its ID; only one that is gone is replaced

## 3. Gemini: accounts in Settings (after group 2 is merged)

- [x] 3.1 Account entries, adding one, the sign-in steps and signing out, in the demo too; tests for Success Condition 9
- [x] 3.3 Run the web checks; all green

## 3a. Gemini: findings of the first live run (`acceptance/report-1.md`; can start now)

- [x] 3a.1 An interrupted Task offers **Continue**, in all places that show it, with a text in the interface's language (finding 2)
- [x] 3a.2 Changing coordinator and worker in one save keeps the worker's model (finding 9): reproduce it first
- [x] 3a.3 English in the Chinese interface: the Profiles tab, "Coordinator is busy", the interrupted and lost-context notes, Antigravity's mode name; long model names readable; the candidate SHA inside its card (findings 4, 5, 6, 7)
- [x] 3a.4 Simple Markdown in question cards (finding 10)
- [x] 3a.5 Run the web checks; all green

## 4. Claude: review and acceptance

- [ ] 4.1 Review each group, rerun the checks and the probe
- [x] 4.1b Fix by Claude: an Antigravity coordinator asked before each of Yggdrasill's own tools, 21 times in one run (finding 1); now none, tried with the real `agy`
- [ ] 4.2 Live run with `acceptance/scenarios.md`; record it in `acceptance/`. The person does the Google sign-in
- [x] 4.3 README in both languages
