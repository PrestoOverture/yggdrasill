# Design

## Looking at the project

All 25 coordinator approvals in the run were shell commands that read: `n=<sha>; b=$(git merge-base main $n); git diff $b $n -- src`, loops over `git show`, trial merges in a temporary folder. The quiet-read rules accept one plain command and will never cover this. Three ways out:

- **A wider parser.** Rejected: a shell parser that decides what is harmless is a long list of holes.
- **Allow every coordinator command and confine the coordinator like a worker.** Rejected: the coordinator runs with the person's own settings and connectors, which need their files and the network.
- **A server tool, `inspect`.** Chosen. The server runs the command itself, in its own sandbox that is stricter than any approval: nothing writable except a temporary folder that is removed afterwards, no network at all, credentials, agent sign-ins, Keychain and server data unreadable, no signals to other processes, a time limit and an output limit. The coordinator's scoped tools are already allowed without a card.

The coordinator's own shell keeps its rules and its cards. The briefing, the review wake and the tool's description say to use `inspect` for reading, and that the own shell asks the person each time.

`inspect` starts in the registered checkout, with the environment of a confined check: no server or provider credentials. Git helpers a repository configures run inside the same sandbox, so they need no extra list.

## Signals

An Autonomous worker could so far run `pkill -f` against the person's own processes. The tester stayed in Ask for that reason. Seatbelt can limit signals to the same sandbox. Checked by hand on this Mac (macOS 27.3): child, grandchild and shell-job kills work, and `kill`, `kill -0` and `pkill` against an outside process fail with "Operation not permitted". Check that agents which start their own nested sandbox can still stop their children.

## Shell temporary files

zsh writes here-documents to `/tmp/zsh…`, which the worker's sandbox denies. Each worker found that out by itself and asked again for the same command of about 900 lines. `TMPPREFIX` in the worker's scratch solves it. The Board's test command uses `$YGG_JUNIT_PATH`, which is empty in the worker's shell; it gets a path in the scratch too.

## Autonomous by default

The setting applies to agents that qualify; others ask, whatever the setting. That replaces the refusal to pick them.
