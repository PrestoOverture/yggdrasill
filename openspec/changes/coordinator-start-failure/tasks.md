# Tasks

## 1. Codex: protocol and server

- [x] 1.1 Report the waiting messages in the conversation, additively in `packages/protocol`, on reads and on live updates; the tests for Success Condition 3 pass
- [x] 1.2 Keep a useful reason when startup fails, also for errors that aren't written for the person; a test shows that no secret or environment value reaches it
- [x] 1.3 Add the start request with its refusals, each with a code the web app can tell apart; the tests for Success Conditions 1 and 2 pass
- [x] 1.4 Run the full checks; all green

## 2. Gemini: web

- [x] 2.1 Show the notice in the conversation, with "Try again" and the way to the agent settings, and the waiting note for a coordinator that isn't running; tests cover Success Condition 4
- [x] 2.2 Show the notice at L0 of the Board and the waiting state on request buttons; tests cover Success Condition 5
- [x] 2.3 Say the error in words in the header pill; a test covers both languages
- [x] 2.4 Give the demo each state, reachable by clicking or by a documented URL parameter, and list them in the handoff
- [x] 2.5 Run the full checks; all green

## 4. Codex: server rework after acceptance

- [x] 4.1 When a turn fails with an error, the person's messages it carried count as waiting again, so the notice offers "Try again" and one start delivers them once; stopped messages stay dropped, and a server restart alone doesn't run a failed turn again. Tests cover a user turn, a briefing that carried two messages, a restart, Stop, and a new message instead of the start
- [x] 4.2 Run the full checks; all green

## 5. Gemini: web rework after acceptance

- [x] 5.1 After "Try again", "Start now" or "Confirm and start", by keyboard or mouse, the focus goes to the composer (on the Board: a lasting element of the rail) and never to the page body, also when banner and note replace each other
- [x] 5.2 While the coordinator starts, the Board shows the same quiet "Starting…" line as the conversation, and a request button whose message still waits reads "Waiting for the coordinator", never "Sent" first
- [x] 5.3 The demo gets a quota error with nothing waiting and a start slow enough to click Stop; list the URLs in the handoff
- [x] 5.4 Run the full checks; all green

## 3. Claude: review and acceptance

- [x] 3.1 Review both groups and rerun the checks in the worktrees and on `main`
- [ ] 3.2 Write the UI scenarios in `acceptance/`; another worker runs them on the demo and live, together with those of `confirm-changed-coordinator`
