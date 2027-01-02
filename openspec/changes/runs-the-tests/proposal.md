# The coordinator runs the tests

## Goal

"Do the tests pass? Run them for me" gets an answer with numbers in well under a minute, in any language with a test command, and adding a dependency doesn't stop a Task. In trial s (`trial/report-s.md`, a Go command-line tool) that first question took three minutes and ended with a request to install a report converter; the test run itself takes two seconds. The coordinator then wrote a converter of its own, twice, to fit it into the test command, and a Task that added a Go library failed its check because only JavaScript projects get their dependencies before the offline test phase. A Python maintainer met the first problem in trial q.

## Constraints

- Codex's seat: groups 1 and 2 (`apps/server`, `packages/protocol`, additive). Gemini: group 3 (`apps/web`), only what group 1 makes visible.
- A run for an answer has the limits of a Task's automatic check: a disposable checkout of a commit, the same sandbox, environment, setup phase and offline test phase. It needs no approval because checks need none. It never runs on the host and never touches the person's checkout.
- It is not a way around the Board: the configured command is the default, and a command the coordinator names for one run is not stored by it.
- The setup phase runs no code of a dependency: `go mod download` only fetches and verifies.
- No converter to install, no script in the person's project, no new setting.
- Out of scope: reports and setup for Rust, Ruby, Java or Python. They keep the exit code and the words of the output.

## Capabilities

### Modified Capabilities

- `coordinator`: a tool that runs the tests
- `tasks/checks`: dependencies of Go modules, reports of `go test -json`
- `board/evidence`: Go results belong to their files; a complete run of the configured command counts as a run of the Board
- `board/editing`: what the instructions say when there is no reporter
- `web/board`: numbers that add up, the activity once

## Success Conditions

1. Tests: the tool runs the configured command on the target branch's commit in the sandbox of a check, without a card, and returns outcome, counts, failing tests by name with their messages, and the end of the output as data, bounded and redacted. Stop ends it and leaves no checkout, also after a killed server. A second call while one runs for the same project waits or says so.
2. Tests: without a configured command the coordinator can name one for this run. Uncommitted changes in the person's checkout aren't included, and the result says so when there are some.
3. Tests: a complete run of the configured command on the current commit shows on the Board like a run by the button; another command's run doesn't.
4. Tests with real `go test -json` output (subtests, a skip, a failure with its message, a build failure, two packages with a test of the same name, a package without tests): results are named, counted and tied to their files; a build failure fails the check even if nothing else did, and its reason reaches the worker. A test that listens on a local port passes in the sandbox. The recipe for Go needs no extra tool and fits the limit of a test command.
5. Tests: a candidate whose `go.mod` and `go.sum` add a module passes its offline tests after `go mod download`; without `go.sum` or Go nothing changes; a failed download is a setup failure, as for the other package managers.
6. Web tests: after a run of 250 tests of which 27 aren't linked, the Board's own numbers add up at a glance; counts of what waits for the person are the same in the tray, the sidebar and the bar.
7. Live with the account "Work" on a fresh clone of the same Go tool: the answer to the first question has numbers and comes in under 60 seconds without asking for anything, and a Task that adds a library becomes Ready without a question.
