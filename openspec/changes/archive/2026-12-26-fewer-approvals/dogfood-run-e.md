# Dogfood report: Yggdrasill, run E

25–26 Dec 2026, 23:08–00:33 (85 min, 15 of them deliberately away). Coordinator: Claude Code with Opus 5.6. Workers: Claude Code with Sonnet 5.6, in the default **Ask** mode.

## Verdict: Fix first

The work it produces is good, and the Board is mostly worth trusting. "Build the backend from the spec" became a tested API on `main` that passed all 32 of my checks from outside. When I broke a feature with my own commit, the Board flagged it within 12 seconds, unasked.

The attention claim did not hold in the default setup. In 70 minutes at the screen I was asked for **79 command approvals. None needed a decision only I could make, and 42 only read files or git history.** When I left for 15 minutes, both running Tasks stopped at an approval and nothing called me back.

**The one change to make:** stop asking for read-only commands, and for work inside a Task's own worktree. Start with the coordinator: all 25 of its approvals were read-only.

**Limit of this verdict:** I did not test Autonomous workers. In that mode I could not have rejected a command that touched the person's other processes, which the run's rules required. It should remove most worker approvals. Its setting covers "Task workers" only, so I expect the coordinator's 25 to remain, but did not check.

## Attention

| Fact | Count | Notes |
|---|---|---|
| Approvals | **79** | 78 allowed, 1 rejected on purpose (job 11) |
| of which read-only | **42** | 25 coordinator, 17 workers. 5 of the 42 also wrote scratch copies to a temp folder |
| Approvals only I could decide | **0** | |
| Longest approvals | 893, about 895, 781 and 485 lines | The first two were the same command, asked twice |
| Messages I sent | 10 | First request, "go", 1 change of mind, 1 `#n` redirect, 1 `#n` question, 5 new requests |
| Questions on cards | 3 | None should have been needed: one was already covered by "go", one by an earlier decision, one was about git internals |
| Merge clicks | **18 for 10 merges** | 6 answered "main moved… click Merge again", 1 refused (my uncommitted edit), 1 hit a conflict |
| Nudges ("are you still there?") | 0 | |
| Looked elsewhere for the truth | 3 | Twice in a Task's thread, once in the terminal |
| Decisions that were really mine | about 14 | Stack and plan, change of mind, redirect, and 10 merges, plus how to settle the README clash |

The full timed list was kept with the test run, outside this repository.

## Jobs

R = inferred by the requester, T = inferred by the tester. Jobs 10 and 11 were added during the run.

| # | Job | First message or action | Outcome |
|---|---|---|---|
| 1 | Build the backend, change my mind once, then use it (R) | "build the backend from the spec" | **Done**, but I had to state the change of mind twice |
| 2 | Read the state from the Board alone (R) | none | **Partly**: 2 of 4 readings fully right |
| 2b | Give an instruction from the Board (R) | Tags card: "sort by most used first" | **Done**: holds in the running API |
| 3 | Redirect one of two running Tasks (R) | "#4 allow any localhost port, not only 5180" | **Done**: ports 5180 and 9999 allowed, other sites blocked |
| 4 | Leave for 15 minutes (R) | none | **State clear, time lost**: right answer in about 10 s, but both Tasks were stuck |
| 5 | Merge with uncommitted edits (T) | Merge | **Done with rescue**: my edits survived; the conflict needed me to relay between agents |
| 6 | Quit and reopen the browser mid-work (T) | plain address, no sign-in link | **Done**: signed in, nothing lost except my half-typed message |
| 7 | Break `main` myself (T) | my own commit, then "fix this" from the red card | **Done**: red to fixed in 4 minutes |
| 8 | Open the project from a fresh clone (T) | add the clone as a project | **Partly**: map and tests work, status labels are wrong |
| 9 | Ask a ready Task a question (T) | "#4 does it also work from 127.0.0.1:5180?" | **Partly**: warned first, answered correctly, but cost the ready state |
| 10 | Two Tasks changing the same file (T) | two pairs of parallel requests | **Done**: no conflicts; the coordinator planned around them |
| 11 | Reject an approval (T) | Reject once | **Done**: the worker carried on without it |

**Quit point:** an impatient user would probably stop, or go looking for Autonomous mode, at 23:20. That is when the 893-line approval came back a second time with no explanation.

**Job 1 evidence.** I followed `docs/running.md` and ran the API on port 4610: register, log in, create, list, filter, feed, favorite, comment, error cases and CORS all worked. Two articles titled "Hello World" got `hello-world` and `hello-world-2`. All 19 spec operations were on `main` at 00:08, 57 minutes after the first message.

**Job 2, each Board reading against the truth**

| When | Board said | Truth |
|---|---|---|
| 23:35, #2 running | Foundation and Users merged but "untested"; orange "test report matches no sample" | **Wrong**: both had passing tests (15 in total). The warning cleared by itself |
| 00:02, #3 and #4 running | 5 features green; Comments, Favorites and CORS in progress; nothing needs me | **Right**: the API behaved exactly that way |
| 00:15, all merged | Tags "untested" for some seconds, then all green | **Right** once it settled |
| 00:29, #9 and #10 running | "Working 0", "No decisions pending" | **Wrong**: two Tasks were running |

## Issues, most serious first

### 1. Approvals swamp the person, and most ask nothing
- **Steps:** use the default setup and send any request.
- **Screen:** cards such as `git ls-files | head -100`, `cat README.md; node -v`, and a one-word heading change. The coordinator asks before each `git diff` of its own worker's result.
- **The big ones can't be reviewed.** One card showed 2 lines and "+893 lines". Another, "+781 lines", contained the 409 behaviour I had already ruled out, and nothing hinted at it.
- **Avoidable:** after I rejected a read-only command, the worker went on without it.
- **Shots:** [first approval](shots/2313-coord.png), [893 lines](shots/2319-j6-reopened.png)

### 2. When it needs you, nothing calls you
- **Steps:** leave the app open while Tasks run, and come back later.
- **Screen:** "2 needs you". Both Tasks were blocked, and nothing showed for how long.
- I saw no change in the tab title and no offer to turn on notifications. With a second project open, the project list also gave no sign that `conduit` was waiting.
- **Shots:** [after 15 minutes](shots/2353-j4-return.png), [no badge](shots/0018-no-badge.png)

### 3. A merge conflict can't be finished without the person
- **Steps:** commit a line to `README.md` while a Task also changes the end of that file, then click Merge.
- **Screen:** the Board silently went back to "Working now". Then #1 asked me to "complete the merge on your side", because its branch "doesn't record 037c01d as a parent" and it can't create a merge commit. It suggested that Yggdrasill's own conflict step may be at fault.
- At the same moment the coordinator told me "you don't need to do anything yet". It had a good workaround, but #1 stayed blocked until I passed that on.
- **Seen once.** Later parallel Tasks merged cleanly.
- **Shots:** [the question](shots/2332-a14.png), [the contradiction](shots/2332-conv-conflict.png)

### 4. A decision was confirmed, then not followed
- **Steps:** at 23:17 I wrote "two articles can have the same title… no 409". The coordinator replied that it had queued the change for #2 and #3.
- **Screen:** at 23:36, #2 asked the same question and said it was building the 409 version "unless you say otherwise". I answered. It still wrote the 409 version first, then redid it.
- The coordinator later apologised, and the final result is right. The cost was a repeated answer and rework.
- **Shot:** [asked again](shots/2336-a18.png)

### 5. Clicking Merge often doesn't merge
- **Steps:** have several Tasks ready and click Merge on each.
- **Screen:** the first lands. The others say "main moved since this was checked… click Merge again when it's ready".
- Each one then needs a rebuild, another review approval and another click. #4 and #5 took three clicks each. For #5, a small change to tag sorting, the last rebuild took about 3 minutes.
- Remembering the click and merging once checks pass would remove this.
- **Shot:** [two sent back](shots/0009-mergeall-2.png)

### 6. The Board leaves out or mislabels some work
- Tasks not tied to a feature, such as README work, don't appear on the map or in its right-hand panel. Only the sidebar shows them. [Shot](shots/0029-board-hides-projectwide-tasks.png)
- "Verified 0" stays at zero beside ten green ticks. The reason, "passed without independent acceptance proof", is only inside a feature card.
- A fresh clone calls all 8 finished features "Planned", even after their tests pass there. CORS and Tags also showed as untested, because their latest test links had not been committed. [Shot](shots/0017-j8-tests.png)
- "The test report matches no sample… check file paths, names and bindings" appeared as a problem, but the coordinator already planned to handle it. [Shot](shots/2329-board-ready1.png)

### 7. Finished Tasks are never cleaned up
- After ten merges, `conduit/.git` holds 1.2 GB of old Task folders and ten leftover `ygg/…` branches. Meanwhile the coordinator warned me that my disk was running low.
- Commit messages read `ygg worker d22952d1-2258-…: Service foundation and user accounts`, which makes the history hard to read.

### Smaller points
- "Start another Task from this request?" needs the typed word "confirm"; there are no buttons. My "go" had already covered it.
- In the Conversation, the Merge button sits where the Task was first created, so I had to scroll up to find it while the text said "when its Ready card appears".
- "Ask an agent" on a feature card leaves the Board for the Conversation.
- The answer to a `#n` question appeared first at the bottom of the Task's thread, and in the Conversation about 4 minutes later.
- The model shows as "Agent default" without naming it, which matters to someone with no Fable credits. A new project also starts with no workers, and the README's quick start doesn't mention adding one.
- The graph view had no arrows: "There are no relations on this board yet".

## What worked well
- **Catching my own bug.** The feature turned amber within 12 seconds of my commit. "Run tests" then named the exact broken rule, and the coordinator found the line and warned me not to deploy. [Shot](shots/0016-j7-failed-card.png)
- **The opening plan.** One screen, a recommended stack, clear defaults, and a one-word reply. It offered to skip the tests that need Docker. [Shot](shots/2315-a2.png)
- **Honest summaries.** The closing message listed what differs from the spec and what nobody had checked. [Shot](shots/0015-conv-all-merged.png)
- **Protecting my edits.** Merge refused when it would have touched my uncommitted `README.md`, and said what to do. An unrelated uncommitted edit didn't block it. [Shot](shots/2330-merge1.png)
- **Warning before a costly message.** "Sending resets its Ready result", with a button to ask the coordinator instead. [Shot](shots/2358-j9-typing.png)

## Run details
- **Rescues: 2.** In job 5 I committed my edit in the terminal, as the app told me to, then passed the coordinator's fix on to #1.
- **Environment events:** the disk was 96% full with 9 GB free, which the app says made its checks skip the install cache, so rebuild times may be slower than usual. The server never went down.
- **Alternative:** a single `claude` session in the terminal. No baseline was run, so I can't say which is faster or needs less attention. The app shows no spend that I found.
- **Timing bias:** I usually answered approvals within seconds. A person doing other work would be slower, so real elapsed times would be longer.
- **State left behind:** the server is running, and `conduit` is on `main` with no uncommitted changes. It includes two commits of mine: a README note and the deliberate bug, which #6 fixed. I removed my `node_modules`, test database and browser profile. The clone `conduit-teammate` is still there and still listed as a project.
- **Log times:** entries in `notes.md` were typed by hand and run fast, by up to 8 minutes around midnight and about 1 minute elsewhere. Screenshot names carry the true time, and this report uses those.

## About the skill
- **Fences can block the setting a real user would choose.** After 16 approvals this user would probably have tried Autonomous mode, but the rules needed me to be able to reject commands. The skill doesn't say what to do then. It could ask the requester to provide a safe place for that mode, or require the limit to be stated beside the verdict.
- **"Read each command first" has no answer for an 893-line command.** I searched it with a script for risky parts, which no user would do. The skill should separate what the tester checks for safety from what the user could realistically see, and ask for both to be recorded.
- **It doesn't mention response time.** I was polling the screen, which hid how long a real person would leave a Task waiting. Only job 4 exposed that. Asking for one job at a realistic checking pace would help.
- **It is unclear when following the product's own instruction counts as a rescue.** Merge told me to commit in the terminal. I counted it, but the text supports either reading.
- **Jobs added mid-run aren't covered.** Jobs 10 and 11 came from what I had seen by then. The skill says to choose jobs beforehand; it could allow later ones if they are labelled.
- **Log times should come from the clock.** The skill asks for a timestamped log but not how, and my hand-typed times drifted. "Use `date` for every entry" would fix it.
- **What worked:** writing the jobs down first, and "take the result into its next use". Running the API and breaking `main` myself produced the strongest evidence for and against the Board.
