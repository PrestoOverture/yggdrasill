# Ideas

Not decided and not scheduled. When one is picked, it becomes a change and leaves this page. Decided work is in `openspec list`.

## Waiting for the person's choice

- **The coordinator can probably reach Docker** and write the shared worker adapter cache. Suspected from the code, not tested.

- **What "unverified" means on the Board without Docker.** In the second trial every green feature carried "11 unverified", and binding more passing tests raised the number. The newcomer read it as a fault (`openspec/changes/archive/2027-01-01-second-trial/trial/report-a2.md`, P1). Options: say "19 passed" in the overview and keep the missing proof to the feature's details; or keep it as it is. The rule that solid green needs independent proof stays in both.

## Found in use, not planned yet

- **Small Board leftovers** are at the end of `openspec/changes/archive/2026-12-25-board-truth-ui/acceptance/report-2.md`.

- **Leftovers of results that can't be tied to a file:** a sample's history doesn't show such a run, so its newest entry can still say "passed"; the Problems filter dims the affected feature and counts 0.
- **A Task whose checks only run again** after a Merge was taken back still counts as "Working", next to the line that says so.
- **A review that waits for the usage limit** still counts as "Working", and its timer includes the wait.
- **A second choice after a usage limit:** if nothing waits and the person picks one model and then another before the first has started, a Task that finishes later is not reviewed. The same when the server restarted before the choice and the limit had no known reset time.
- **"Your next message starts the coordinator"** is also shown when a running Task will start it by itself.
- **The Ready list** says "Checks unavailable" but not that a Task wasn't reviewed.
- **Four Tasks at once can time out each other's tests**, which costs retries and a question.
- **What an Autonomous worker can still reach:** the network, Keychain items that command-line tools stored, and the command lines of other processes.
- **Merge leftover:** links to tests made after the last merge are committed with the next one.
- **Dialogs don't keep the keyboard focus:** Tab leaves the Move dialog and the settings for the page behind them.
- **Board on a phone:** the list gets about a third of the height and scrolls apart from the rail.
- **A collapsed command** can hide one line more than its count says, when its first line wraps; the sidebar's second line is cut without "…".
- **A test that needs a calm machine:** "every confined role can stop its own processes and nobody else's" failed once while five test groups ran at the same time.
- **Small header leftovers:** a reload shows "No coordinator" for a moment; the "Stopped." bar stays after the next message was answered.
- **Small conversation leftovers:** the answer to a `#n` message appears late in the conversation; a half-written message is recognised as sent by its text only.
- **The Board's Working filter** doesn't count Tasks without a feature.
- **From the acceptance of `stay-on-the-board`:** a Task keeps its title when more requests are added to it; a feature lights up as in progress because a shared file was touched; right after a Merge a feature reads as stale until the tests have run; Settings checks all agents again each time it opens; an agent that couldn't be checked is offered as a worker but not as a coordinator.

- **From the live run of `second-trial`:** a later Task that changes bound tests leaves their features "outdated" until someone confirms them, and the coordinator doesn't do it in its update after the Merge; the coordinator writes "the card above" although the card is below; words such as JUnit and hidden acceptance reach someone who wants a small web page; the worker list in Settings offers agents that couldn't be checked, the coordinator list doesn't; an Antigravity coordinator shows nothing of what it does for the first minute.

- **From the trials of 2027-01-02** (reports in the changes `existing-project`, `runs-the-tests` and `heard-at-once`): a run doesn't say which Python or Node it used, so its numbers can differ from the person's own terminal without an explanation; nobody looks at a generated page in a browser before it is called Ready; for about a second after a Merge the Board shows the state before it; workers of Go projects probably can't write Go's build cache (not tested); the coordinator's thoughts could be shown in one line, but the activity was designed to be free of content.

Other smaller findings from 2026-12-23 are under Findings in `openspec/changes/archive/2026-12-23-migrate-docs-to-specs/coverage/`.

## Using it

- **Three trial users on 2027-01-01** (`openspec/changes/archive/2027-01-01-stay-on-the-board/trial/`) set the order: `first-use`, `clean-history`, `stay-on-the-board` (all done), then `unattended-chains`. Left from their reports: a message that waits for the coordinator can't be taken back; repeated error lines don't name their agent and model; a Board drafted for an existing project shows only the new features; the Graph has no relations unless someone asks; a failed start of Gemini CLI shows a stack trace. The person's own trial on a real project is still open.
- **Use Board mode on real work,** in the same trial. Then decide whether the coordinator should propose Tasks before dispatch, and whether an outdated question needs a Dismiss button.
- **A second project for daily use**, chosen with the person: a read-later app, an expense tracker, or a podcast library.
- **Try the other agents live**, once the person has signed in: Qwen, Kimi, MiniMax, OpenCode, MiMo, DeepSeek. Gemini CLI is never tested on the personal account.

## Proving it

- **Does it save attention?** Do the same work once through chat (with the best one-page explainer) and once through Yggdrasill. Measure the time to understand and the time to instruct, and count clarifications and rework. This is the core claim, and nothing has tested it yet.
- **Does it lower maintenance cost** over many changes to one project?

## Product

- More presets: pipeline, best-of-N.
- The roundtable preset has no screen since the project conversation replaced the old view.
- A desktop app, or the Board as an MCP App inside other clients.
- Token use per Task and per project.
- What the Board shows for software with no interface.
- Hidden acceptance on a remote Docker host over SSH, if local disk gets tight.
