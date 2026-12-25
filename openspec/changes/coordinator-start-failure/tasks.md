# Tasks

## 1. Codex: protocol and server

- [ ] 1.1 Report the waiting messages in the conversation, additively in `packages/protocol`, on reads and on live updates; the tests for Success Condition 3 pass
- [ ] 1.2 Keep a useful reason when startup fails, also for errors that aren't written for the person; a test shows that no secret or environment value reaches it
- [ ] 1.3 Add the start request with its refusals, each with a code the web app can tell apart; the tests for Success Conditions 1 and 2 pass
- [ ] 1.4 Run the full checks; all green

## 2. Gemini: web

- [ ] 2.1 Show the notice in the conversation, with "Try again" and the way to the agent settings, and the waiting note for a coordinator that isn't running; tests cover Success Condition 4
- [ ] 2.2 Show the notice at L0 of the Board and the waiting state on request buttons; tests cover Success Condition 5
- [ ] 2.3 Say the error in words in the header pill; a test covers both languages
- [ ] 2.4 Give the demo each state, reachable by clicking or by a documented URL parameter, and list them in the handoff
- [ ] 2.5 Run the full checks; all green

## 3. Claude: review and acceptance

- [ ] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [ ] 3.2 Write the UI scenarios in `acceptance/`; another worker runs them on the demo and live, together with those of `confirm-changed-coordinator`
