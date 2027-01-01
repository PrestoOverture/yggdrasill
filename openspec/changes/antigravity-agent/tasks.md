# Tasks

## 1. Codex: server

- [x] 1.1 Find `agy` in its install folder; tests for Success Condition 1
- [x] 1.2 Start options and modes for each role, without the person's own settings; tests for Success Conditions 3 and 4
- [x] 1.3 The probe for Antigravity and its run with the real `agy`; the result with reasons in `design.md` (Success Condition 2)
- [x] 1.4 Sign-in, quota and model texts; tests for Success Condition 5
- [ ] 1.5 Run the server and protocol checks; all green

## 2. Codex: accounts (after group 1 is merged)

- [ ] 2.1 Protocol: a profile with its own sign-in, the state of a sign-in, and the requests to start, answer, cancel and sign out
- [ ] 2.2 The account folder in the start options of every role and of the check; who can read it; tests for Success Condition 8
- [ ] 2.2b A session keeps its conversation across a new connection and a server restart, as Claude Code and Codex do: its state folder in the server's data lives as long as the session, for accounts and for the built-in entry. Group 1 starts every connection with an empty folder and reports "Context could not be restored"
- [ ] 2.3 Sign-in and sign-out through `agy`; tests for Success Condition 7
- [ ] 2.4 The probe with an account folder, and the result in `design.md`
- [ ] 2.5 Run the server and protocol checks; all green

## 3. Gemini: accounts in Settings (after group 2 is merged)

- [ ] 3.1 Account entries, adding one, the sign-in steps and signing out, in the demo too; tests for Success Condition 9
- [ ] 3.2 Gaps that the review of group 1 finds in Settings and the Task row
- [ ] 3.3 Run the web checks; all green

## 4. Claude: review and acceptance

- [ ] 4.1 Review each group, rerun the checks and the probe
- [ ] 4.2 Live run with `acceptance/scenarios.md`; record it in `acceptance/`. The person does the Google sign-in
- [ ] 4.3 README in both languages
