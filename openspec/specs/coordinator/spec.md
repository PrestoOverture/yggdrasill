# coordinator Specification

## Purpose

Defines who can act for a project, how the conversation survives a lost session and when the coordinator asks for decisions.

## Requirements

### Requirement: One project conversation
The server SHALL keep one ordered conversation per project across sessions and coordinator changes. Streamed replies, decisions and route updates retain their original positions. History returns the newest eligible page in chronological order and includes pending decisions even outside that page.

#### Scenario: Earlier decision
- **WHEN** a question remains open while newer messages fill the page
- **THEN** the question is still listed among pending decisions

### Requirement: Starting a coordinator
The server SHALL wait for a person message or the person's start after a changed selection, including across restart, unless the selection replaces a coordinator with a quota error. It SHALL refuse a coordinator message without a configured choice and a switch while busy. A fresh session MUST support HTTP or stdio MCP and verify its required mode before briefing. The profile mode takes precedence over Claude's default and Codex's read-only mode. Other agents need an explicit mode.

#### Scenario: Missing capability
- **WHEN** the new coordinator supports neither MCP transport
- **THEN** startup fails before the briefing

### Requirement: Provider consent
The server SHALL check the saved provider configuration before automatically sending context. Explicitly reselecting the same profile confirms its current configuration. Switching profiles with a different fingerprint requires single-use confirmation valid for five minutes for this project, selection and target configuration. The fingerprint covers the launch command, arguments, profile environment and inherited provider settings.

#### Scenario: Edited profile
- **WHEN** the selected endpoint changes before automatic startup
- **THEN** the server requires reselection before sending context

#### Scenario: Expired confirmation
- **WHEN** the person confirms a different provider after five minutes
- **THEN** the server asks again

### Requirement: Coordinator filesystem access
The coordinator and its descendants SHALL require macOS confinement. It MUST deny direct writes to the registered checkout, listed linked checkouts and shared Git directory, protect their ancestors from removal, and deny server data writes except to its own private scratch. Registry, secret and database file contents are protected. Other host access, including network access, remains possible.

#### Scenario: Repository edit
- **WHEN** a coordinator command tries to edit a project file even with approval
- **THEN** the filesystem denies the write

### Requirement: Project tools
Only the selected coordinator session SHALL have coordinator tool access for its project. It can inspect Tasks, candidate diffs and permitted worker choices without profile environment values. Creating, messaging or cancelling Tasks and posting questions require an active person turn, a briefing carrying requests or a wake. Coordinator Board writes MUST still belong to the same active turn when applied.

#### Scenario: Late write
- **WHEN** a Board edit is preparing when the person stops the coordinator
- **THEN** the edit cannot advance the Board

### Requirement: Managed tool approvals
For managed sessions the server SHALL allow a recognized scoped MCP request once when offered, matching the live session's own server and a registered tool. It uses Claude tool metadata, a marked Codex execution with a matching tool call, or the server and tool named in the input of an Antigravity MCP call. On Claude coordinator cards it SHALL remove always-allow only if allow-once remains.

#### Scenario: Different server
- **WHEN** a coordinator asks for an identically named tool on another server
- **THEN** the scoped shortcut does not apply

#### Scenario: Antigravity coordinator
- **WHEN** an Antigravity coordinator reads the Board or asks the person a question with Yggdrasill's tools
- **THEN** no approval is asked

### Requirement: Quiet command requests
Only recognized foreground Claude Bash or Codex execution requests from the confined coordinator itself SHALL qualify for a one-time read approval. Codex must report the project root and no extra content or inputs. Claude may omit the directory until the person allows a tool outside read, search, think and fetch. Unrecognized requests, extra permissions and subagent commands require a decision.

#### Scenario: Uncertain directory
- **WHEN** Claude requests a simple read after an approved shell command
- **THEN** the missing working directory prevents automatic approval

### Requirement: Single command syntax
Quiet reads SHALL accept at most 64 words and 4,096 characters. They allow literal single quotes, adjacent segments and double quotes without dollars, backticks or escapes other than doubled backslashes. Unquoted shell operators, assignments, globbing, redirects, substitutions and newlines require approval. A matching Codex search may unwrap one literal mixed-quote word around an rg command before validation.

#### Scenario: Chained commands
- **WHEN** an otherwise permitted read is followed by a pipe
- **THEN** the person must approve the request

### Requirement: Local read operands
Quiet reads SHALL require only absolute search path entries and reject executables in the checkout or common Git directory. Explicit filesystem operands must resolve unchanged inside the project, without absolute paths, parent traversal or Git metadata components. Only regular single-link files and, where allowed, directories qualify. Unsupported forms go to the person.

#### Scenario: Linked file
- **WHEN** a cat operand is a symlink or a hard-linked file
- **THEN** the person must approve

### Requirement: Listing and reading lines
Quiet reads SHALL allow system ls with only 1, a, A, d and n options, and system cat with only b and n options. File reads require at least one file. For line reads only the named binary in /bin or /usr/bin, both as selected and resolved, qualifies. Allowed forms are sed -n with a decimal line or range followed by p, head or tail with -n and a decimal count, and head with a dash-prefixed count.

#### Scenario: Shadowed utility
- **WHEN** a different sed occurs first on the search path
- **THEN** even a simple line range needs approval

### Requirement: Quiet searches
The server SHALL limit quiet rg searches to file listing, fixed-string, line-number, case, word, matching-file, context, type, match-count and no-config options plus quoted relative glob filters. Counts must be decimal. Absolute globs, parent or Git metadata segments, glob escapes and unsupported flags require approval.

#### Scenario: Search scope
- **WHEN** the coordinator uses a quoted glob containing a parent traversal
- **THEN** the request goes to the person

### Requirement: Quiet Git reads
Quiet Git approval SHALL cover only restricted diff, show and log forms with recognized display options, local revisions and paths. Unexpected Git environment overrides, configuration for helpers, alternate trees, signatures, submodules or lazy fetch, and working-tree diffs with active clean filters or unignored submodules disqualify the request. The launch disables paging, optional Git locks, lazy fetch and ripgrep configuration.

#### Scenario: External diff
- **WHEN** Git is configured to launch an external diff helper
- **THEN** the coordinator needs approval

### Requirement: Fresh briefing
A new coordinator SHALL receive project instructions and decisions, a bounded Board summary or unavailability notice, recent conversation, open questions, Task summaries and delivered amendments. The briefing identifies up to 16 open Tasks as its own dispatches with available request context. It reports runner readiness and the latest 24 non-retired packages with states, active versions, up to eight recent Task links each and omission counts.

#### Scenario: Lost context
- **WHEN** a new session replaces a disconnected coordinator
- **THEN** the briefing identifies existing work and unanswered questions

### Requirement: Alignment guidance
The server SHALL instruct the coordinator to use the person's language, investigate material open choices, propose options and a recommendation and wait for alignment before dispatch, Board writes or freezing acceptance. Explicit direction, adjustment or delegation can settle the choice. A wake or restart conveys no consent. Small specific work can proceed directly. This is guidance without a server gate.

#### Scenario: Open scope
- **WHEN** a broad goal leaves the stack undecided
- **THEN** the briefing directs the coordinator to ask and end the turn

### Requirement: Acceptance proposal guidance
The briefing SHALL tell the coordinator whether hidden tests can run here. Where they can't, it goes on without them and doesn't offer them or a setup, unless the person asks for hidden or independent acceptance; then it explains why, offers the setup versus skipping, recommends a default and honors the decision. It SHALL direct the coordinator to submit files inline only and keep them off disk.

#### Scenario: Docker unavailable
- **WHEN** the person asks for a small change and Docker isn't running
- **THEN** the guidance calls for no question about Docker or hidden tests

#### Scenario: Person skips
- **WHEN** the person chooses to skip hidden tests
- **THEN** the guidance calls for dispatch without a package

### Requirement: Blocking questions
The server SHALL direct the coordinator to decide routine details and post blocking decisions as questions without duplicating them in prose. A question may name current Board features. Unknown features are refused. An answer settles the card once and queues the linked reply with the original question and request chains for the currently authorized coordinator.

#### Scenario: Repeated answer
- **WHEN** a second answer arrives for the same question
- **THEN** the server returns 409 without queuing another turn

### Requirement: Superseding questions
A composer message queued to the coordinator, including a reassigned person route, SHALL cancel all open coordinator questions and carry their text and request chains with its own. Worker routes and permission hints leave those questions open. Worker questions and extra Task confirmations remain independent.

#### Scenario: Change of direction
- **WHEN** a new coordinator message arrives while two coordinator questions are open
- **THEN** both cards close and the next request includes both questions

### Requirement: Wake scheduling
The server SHALL serialize coordinator turns and prefer queued person turns in order over wakes. It batches ordinary project signals for two seconds, inherits contributing request chains and keeps up to 12 Task signals. Stale Ready notices drop before delivery. An empty batch causes no prompt. Worker reports are escaped and marked untrusted. Worker approvals and questions go directly to the person.

#### Scenario: Candidate discarded
- **WHEN** the only queued signal concerns a Ready candidate that was discarded
- **THEN** the coordinator receives no update for it

### Requirement: Unanswered requests
The fresh briefing SHALL include the newest whole unanswered coordinator requests that fit within 131,072 UTF-16 units, in chronological order, with anchors and server confirmations. It marks omissions. Acceptance of the briefing consumes the included turns together and carries their request chains. Omitted queued turns remain queued. Worker routes and answers are excluded unless explicitly redirected to the coordinator.

#### Scenario: First message
- **WHEN** a message starts a new coordinator
- **THEN** the coordinator answers in the briefing and receives no duplicate user turn

### Requirement: Conversation recovery
The server SHALL keep plain briefing acknowledgements in session History and include replies to carried messages, ordinary turns and wakes in the conversation. Restart marks partial replies interrupted and reports lost sessions as closed or interrupted with a next-message hint, preserving errors when idle. Unanswered requests can return in a later briefing. Interrupted question replies or supersessions are requeued unless stopped.

#### Scenario: Interrupted answer
- **WHEN** a crash interrupts a briefing carrying an unanswered coordinator question reply
- **THEN** recovery can deliver it again without another person message

### Requirement: Stop the current turn
Stop SHALL require the current turn, reject an idle or stale request with 409, revoke authority, abort startup or cancel the prompt, retire the session, cancel pending coordinator approvals and interrupt partial replies. It preserves existing Tasks, committed edits and submitted acceptance checks. It reports working, merging and host-checking Task numbers and the number of running package checks.

#### Scenario: Late creation
- **WHEN** Task creation finishes preparation after Stop
- **THEN** the server refuses to create the Task

### Requirement: Stopped context
The server SHALL exclude stopped requests from redelivery. Before briefing acceptance Stop covers the initiating request and leaves later queued messages alone. After acceptance it covers all carried requests. A later briefing may quote the prior proposal, question and reply as history only, limited to 4,000 UTF-16 units each.

#### Scenario: Decision before Stop
- **WHEN** a new request follows a stopped turn that answered a question
- **THEN** the coordinator can see the decision without restarting the stopped work

### Requirement: Waiting messages
The conversation SHALL report how many of the person's messages to the coordinator are queued and not yet delivered, including after a restart. Wakes and messages to Tasks don't count. When startup or a turn fails, the conversation keeps the reason as a short message without secrets, and the waiting messages stay queued.

#### Scenario: Refused model
- **WHEN** the coordinator's agent refuses the selected model while a message waits
- **THEN** the conversation reports the error, its reason and one waiting message

### Requirement: Messages of a failed turn
Messages that a turn had taken when it ended in an error, including a quota error, SHALL count as waiting again. Messages the person stopped don't. The error text the agent sends as a reply is not an answer. Such a message never starts the coordinator by itself. When the person or other queued work starts it, the message is delivered with it.

#### Scenario: Failed turn
- **WHEN** the agent fails with an error while answering two messages
- **THEN** the conversation reports the error and two waiting messages, and one start delivers both once

#### Scenario: Server restart after a failed turn
- **WHEN** the server restarts after a turn failed and no other message or Task update is queued
- **THEN** the messages still count as waiting and are not sent until the person starts the coordinator or sends another message

### Requirement: Starting again
The person SHALL be able to start a coordinator that isn't running without sending a new message. The start delivers every waiting message once and passes the same provider check as a message. The server refuses it when nothing waits or the coordinator is already starting or active.

#### Scenario: Corrected model
- **WHEN** the person selects a working model after a failed start and starts the coordinator again
- **THEN** the message that was waiting is answered once and none is left waiting

#### Scenario: Two clicks
- **WHEN** two start requests arrive together
- **THEN** one session starts

### Requirement: Saves that don't confirm
A project settings save that leaves the coordinator choice as it is, such as a change to the worker list, SHALL keep the provider configuration confirmed earlier and the coordinator's session.

#### Scenario: Worker list after an edited profile
- **WHEN** the coordinator's profile changed and the person saves only the worker list
- **THEN** the save succeeds and the next message to the coordinator is still refused until the person confirms

### Requirement: Recognisable refusal
A message or start refused because the coordinator's configuration changed SHALL carry its own code. When an automatic start meets the change, the conversation reports that reason separately from other errors.

#### Scenario: Wake after an edited profile
- **WHEN** a Task needs the coordinator after its profile changed
- **THEN** nothing is sent and the conversation reports that the configuration needs confirmation

### Requirement: Changed configuration while messages wait
While a coordinator is closed or interrupted, or messages wait for one that isn't running, the conversation SHALL report a changed configuration without a refused start first. An earlier error keeps its reason: next to that report while messages wait, alone when nothing does. Undoing the edit clears the report, and a coordinator that stopped only because of the change then counts as not running instead of failed.

#### Scenario: Profile edited while a message waits
- **WHEN** a message waits for a coordinator that isn't running and the person edits its profile
- **THEN** the conversation reports that the configuration needs confirmation, also after a reload or a server restart, until the person confirms or undoes the edit

#### Scenario: Profile edited with nothing waiting
- **WHEN** the person edits the profile of a closed coordinator and no message waits
- **THEN** the conversation reports that the configuration needs confirmation, and nothing says that the next message starts the coordinator

### Requirement: Looking at the project
The coordinator SHALL have a tool that runs a shell command for reading the project, its Git history and Task candidates without an approval. The command runs in a sandbox where only a temporary folder is writable, the network is denied, and server data, credentials, agent sign-ins and the Keychain are unreadable. Time and output are limited, and a cut is stated.

#### Scenario: Comparing a candidate
- **WHEN** the coordinator runs several Git commands with variables and pipes to review a candidate
- **THEN** it gets the output and the person sees no card

#### Scenario: Attempted write
- **WHEN** such a command tries to change a project file or reach a server on this Mac
- **THEN** that part fails and nothing changes

### Requirement: Reading without cards
The coordinator's briefing and review requests SHALL tell it to read through that tool, and that commands in its own shell ask the person each time.

#### Scenario: Review
- **WHEN** a candidate is ready for review
- **THEN** the request names the tool for looking further than the supplied diff

### Requirement: Inherited provider settings
For Claude Code and Codex with their built-in command, the provider configuration SHALL include only those inherited variables that select the account, key, service address or proxy the agent uses. For any other agent or command it includes every inherited variable that looks like a credential or an endpoint. What the profile or the agent’s definition sets always counts.

#### Scenario: Token of a terminal session
- **WHEN** the server restarts and only a per-session token of the terminal differs
- **THEN** the Claude coordinator continues without a confirmation

#### Scenario: Another service address
- **WHEN** the server restarts with a different inherited base URL for Claude
- **THEN** it asks for a confirmation before sending context

#### Scenario: Unknown agent
- **WHEN** an inherited credential changes and the coordinator’s agent has no list
- **THEN** the server asks for a confirmation

### Requirement: What changed
When the coordinator's configuration has to be confirmed again, the refusal and the conversation SHALL list what changed since it was last confirmed: the agent, the command, or a variable with its kind and name, and whether it is new, gone or different. They SHALL NOT contain a value or a hash of one. A project confirmed before the parts were kept reports the change without a list.

#### Scenario: Another address
- **WHEN** only the inherited service address of the coordinator changed
- **THEN** the refusal lists one change, a service address with its variable's name

#### Scenario: One change undone
- **WHEN** two variables changed and the person restores one of them
- **THEN** the conversation lists the other

### Requirement: End of a quota error
A coordinator's quota error with a known reset time SHALL last until that time, also across a restart. Then the coordinator counts as not running, and Task work that is queued or waits after a failed turn can start it as after a restart. Without a known time it lasts until the coordinator starts, another choice is made or the server restarts.

#### Scenario: Limit resets
- **WHEN** the reset time of a quota error passes while a Task update is queued
- **THEN** the error ends and the coordinator starts once with that update

#### Scenario: Still limited
- **WHEN** the server restarts before the known reset time
- **THEN** the conversation still reports the quota error

#### Scenario: Limited again
- **WHEN** the start at the reset time ends in another usage limit with a later reset time
- **THEN** the same work waits for that time, without a start in between

### Requirement: Updates of a failed turn
Task signals, upkeep and finished acceptance base checks that a turn had taken when it ended in an error SHALL wait again as one update, with at most the newest 12 Task signals. Such an update starts the coordinator by itself only when a quota error reaches its known reset time or another choice replaces the coordinator that had it. Otherwise it is delivered with the next start or new Task work. When it is delivered again, its text says that part of it may already be done.

#### Scenario: Limit during an update
- **WHEN** a turn that took a Task update ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator starts once and receives the update once

#### Scenario: No known reset
- **WHEN** a turn that took a Task update ends in an error without a reset time and the server restarts
- **THEN** the update waits and is delivered after the person starts the coordinator

### Requirement: Stopped messages are marked
When Stop ends a turn, the conversation SHALL mark the person's messages that the turn covered as stopped. Messages queued for a later turn are not marked as stopped; they are marked as waiting for the next one. Either mark stays across a restart, and a message that is delivered loses it.

#### Scenario: Two messages
- **WHEN** the person stops the turn for one message while a second one is queued
- **THEN** only the first message is marked as stopped, and the second as waiting until it is delivered

### Requirement: Failure text is not a reply
When a turn ends in an error and the agent's last message of that turn is the error text, the conversation SHALL mark that message as a failure. A partial answer before the error is not marked.

#### Scenario: Error sent as a reply
- **WHEN** the agent sends "API Error: 400 rejected" as its reply and the turn fails with that error
- **THEN** the message is marked as a failure

#### Scenario: Half an answer
- **WHEN** the agent writes part of an answer and the turn then fails with another text
- **THEN** the partial answer stays a reply

### Requirement: Waiting messages once in a briefing
A briefing SHALL contain each unanswered message that it delivers in full only once. The recent conversation turns leave those messages out.

#### Scenario: One waiting message
- **WHEN** a coordinator starts with one unanswered message
- **THEN** the briefing contains the text of that message once

### Requirement: Another choice during a quota error
When the person's changed choice replaces a coordinator with a quota error, the new one SHALL count as not running, and Task work that waits or arrives later can start it without a message, also across a restart. The person's messages don't start it but are delivered with such a start. A choice that is refused or not yet confirmed changes nothing.

#### Scenario: Update waits
- **WHEN** a Task update waits after a usage limit and the person chooses another model
- **THEN** the new coordinator starts once and receives the update once

#### Scenario: Nothing waits
- **WHEN** the person chooses another model during a quota error while no Task work waits
- **THEN** no session starts until Task work, a message or the person's start needs it

### Requirement: Questions always as cards
The server SHALL direct the coordinator to put every decision it waits for into a question card, including the first alignment on a new request. The card holds the recommended plan in a few lines and what a short "yes" starts. Details can stand in the reply.

#### Scenario: First request on an empty project
- **WHEN** the person asks for a new app and the coordinator needs a go-ahead
- **THEN** the project counts one open question, and answering "可以" on the card starts the work

### Requirement: Only agreed work
The server SHALL direct the coordinator to start only Tasks that the person asked for or agreed to. Tests that the Board can't match stay unbound or are bound differently. Changing the project's code or tests for the Board's sake needs the person's agreement.

#### Scenario: Unmatched tests after a Merge
- **WHEN** some results of a merged Task match no sample
- **THEN** the guidance is to adjust the Board or leave them unbound, not to start a Task

### Requirement: Few Tasks for small requests
The server SHALL direct the coordinator to make small requests that touch the same files one Task, and to run independent ones in parallel. A Task waits for another only if it can't be built without the other's result.

#### Scenario: Three small changes in one screen
- **WHEN** the person sends three small requests for the same page
- **THEN** the guidance is one Task that covers them, not a chain with a Merge after each

### Requirement: Widening the test command
The server SHALL direct the coordinator to add tests to the Board's test command only after they passed on the target branch, because the command gates every open Task.

#### Scenario: Broken test file
- **WHEN** a test file that isn't part of the command yet can't load
- **THEN** the guidance is to leave it out until a Task has repaired it

### Requirement: Tests of a merged Task
After a Merge, tests that the Task added and that no sample uses SHALL be bound to fitting samples of the Task's features without the person's click. Where a feature describes the behaviour and no sample is free for the test, a sample is added for it. This happens once per Merge. A test that fits none SHALL be left unbound without a message.

#### Scenario: New tests after a Merge
- **WHEN** a merged Task added tests for behaviour that its feature describes
- **THEN** the samples show these tests and their results without a request by the person

#### Scenario: Parameterised tests
- **WHEN** a sample is bound to a parameterised test of one suite
- **THEN** only the results of that declaration count as its tests, and a title that merely holds a `$` or `%` stands for itself

#### Scenario: More new tests than fit
- **WHEN** a Task added more unused tests than one update lists
- **THEN** the coordinator is told how many more there are

#### Scenario: Nothing fits
- **WHEN** an added test fits no sample of the Task's features
- **THEN** it stays listed as unbound and the person gets no message

### Requirement: Words the person knows
The coordinator SHALL name buttons as they read in the language of the conversation, such as "合并" in Chinese, and only those the person needs: Merge rebuilds a moved Task by itself, so it doesn't send the person to retest first. It SHALL NOT send the person messages about its own tool calls or their limits.

#### Scenario: Chinese conversation
- **WHEN** a Task is Ready and the person writes Chinese
- **THEN** the coordinator refers to "合并", not "Merge"

#### Scenario: Board edit that has to wait
- **WHEN** the coordinator can't complete a Board edit before a Merge
- **THEN** the person gets no message about it

#### Scenario: Second of two Ready Tasks
- **WHEN** one of two Ready Tasks has merged
- **THEN** the coordinator tells the person to merge the other, without another button before it

### Requirement: Guidance on lines of Tasks
The briefing SHALL tell the coordinator that a dependent Task goes on by itself once its prerequisite is Ready with passed checks, and that the person can merge the line in one click. It directs the coordinator to cut Tasks by what the person may want to accept or refuse alone, and not to join them only to save clicks.

#### Scenario: Five requests for the night
- **WHEN** the person leaves five requests of which each builds on the one before, in a project with checks
- **THEN** the guidance calls for a line of Tasks

### Requirement: Coordinator's last step
While the coordinator works, its activity SHALL also say what it finished last in this turn and when, and when the last sign of any kind arrived from it. What it finished is: looked at the project, changed the Board, created or changed a Task, reviewed, or asked. It SHALL NOT contain its text or tool input.

#### Scenario: Planning takes minutes
- **WHEN** the coordinator has changed the Board and prepares Tasks for a minute while it sends thoughts
- **THEN** the activity says that it is thinking, that the Board was changed, with the time, and that the last sign is seconds old

### Requirement: Title of a Task that grows
When a message adds work to a Task, the coordinator SHALL be able to change its title in the same step, and is told to do so when the old title no longer covers the work.

#### Scenario: Second request joins
- **WHEN** favourites are added to the running Task "Article comments"
- **THEN** the Task can be renamed to cover both, and the Board lists it by the new title

### Requirement: Results in the person's terms
Messages to the person SHALL say what they can now do and what happens next. They name functions, Board ids, environment variables or report files only when the person asked about the code.

#### Scenario: Ready Task in a small tool
- **WHEN** a Task that added three functions is Ready
- **THEN** the message says what the tool can do now and how to try it, without the functions' names

### Requirement: A question is written once
When the coordinator asks with a question card, the card SHALL hold the whole proposal, and no message repeats or extends it. A short closing text after the card, such as "waiting for your confirmation", leaves no message.

#### Scenario: Plan with three options
- **WHEN** the coordinator proposes three ways to go on
- **THEN** they are in the card, and the conversation has no second copy

#### Scenario: Closing text
- **WHEN** the coordinator ends its turn after a card with "Waiting for your confirmation."
- **THEN** the conversation shows the card and no such message

### Requirement: Messages in a row
Messages of the person that wait when a turn begins SHALL go into that turn together, in order, each once, so that the coordinator plans them as a whole. Stop, an error and a restart treat all messages of such a turn alike. Questions' answers and messages to Tasks keep their own way.

#### Scenario: Four wishes in half a minute
- **WHEN** the person sends three more messages while the coordinator handles the first one
- **THEN** the next turn holds all three, and their Tasks are created in it

### Requirement: What a new Task does
The result of creating or changing a Task SHALL tell the coordinator whether it runs, is queued for a free place or waits for another Task. Messages to the person follow it.

#### Scenario: Two places, three Tasks
- **WHEN** the coordinator creates a third Task while two run
- **THEN** it learns that the third one is queued, and doesn't call it running

### Requirement: Confirmed once
A Merge that the coordinator has already confirmed SHALL NOT be confirmed in a later message. A turn after a Merge without anything new for the person ends without a message.

#### Scenario: Reply that covered the Merge
- **WHEN** the coordinator's reply to a message mentions that #3 is merged, and its turn for that Merge follows
- **THEN** the second turn updates the Board and sends no second confirmation

### Requirement: Stop covers what waits
After Stop the coordinator SHALL NOT start because of messages, reviews or updates that were already waiting. They go along with its next start, which a new message, the person's start or something that happens after the Stop causes. Waiting messages say that they go along with the next one.

#### Scenario: Two messages and Stop
- **WHEN** the person sends two messages two seconds apart and presses Stop while the first is being handled
- **THEN** the first is marked as stopped, the second as waiting for the next message, and nothing starts

### Requirement: Stopped messages stay unanswered
The next briefing SHALL tell the coordinator which messages the person stopped and not to answer or carry them out unless a later message asks for it. It also names the reviews that go on right after the turn, so that the coordinator doesn't promise to wait with them.

#### Scenario: Next message after Stop
- **WHEN** the person stopped "how many tests are there?" and later asks something else
- **THEN** the reply answers only the later message

### Requirement: No empty messages
A reply without visible text SHALL NOT appear in the conversation.

#### Scenario: Quiet update
- **WHEN** a turn after a Merge only updates the Board
- **THEN** the conversation shows no message of it

### Requirement: First version without dead ends
When the coordinator splits a wish into phases, each Task's brief SHALL ask that nothing the person can click leads nowhere: what a later phase brings is left out or says so. The coordinator tells the person what the phase leaves out.

#### Scenario: Blog in two phases
- **WHEN** the first phase brings sign in and articles but no settings page
- **THEN** its navigation has no link to settings, and signing out works if signing in does

### Requirement: Messages during a turn
While a turn runs that the person's messages started, a further message or answer to the coordinator SHALL come with the result of the next server tool it calls, in order and once, with the request to say what comes of it. From then on it belongs to that turn. Without another tool call it waits for the next turn. So does one that together with the result is so long that an agent might cut it or put it into a file, or that the agent no longer awaits. Reviews and Task updates take in no messages.

#### Scenario: Second wish after ten seconds
- **WHEN** the person sends a second wish while the coordinator reads the project for the first
- **THEN** the coordinator learns of it in the same turn and plans both together

#### Scenario: Long result
- **WHEN** the next tool result has nine kilobytes
- **THEN** it comes alone, and the message comes with a later result or gets the next turn

#### Scenario: Stop after the handover
- **WHEN** the person presses Stop after the second message was handed over
- **THEN** both messages are marked as stopped

### Requirement: Messages that can't be imitated
The server SHALL mark what it hands over during a turn so that text from files, commands, tests or workers can't pass for a message of the person.

#### Scenario: Planted text
- **WHEN** a file the coordinator reads holds a text in the form of such a message
- **THEN** it has no valid mark, and the briefing says to treat it as data

### Requirement: No question past a waiting message
When the coordinator asks, in a turn that takes messages in, while a message or an answer of the person waits, the server SHALL post no card and return what the person wrote, so that the coordinator asks only what is still open.

#### Scenario: Answer to the earlier card
- **WHEN** the person answers a card while the coordinator prepares another one
- **THEN** no second card appears, and the coordinator goes on with the answer

### Requirement: First words
The server SHALL direct the coordinator to start a turn that needs more than a quick answer with one short sentence on what it does now.

#### Scenario: Two wishes
- **WHEN** the person asks for two changes
- **THEN** the guidance calls for one sentence before the project is read

### Requirement: Short briefs
The guidance SHALL ask for Task briefs that hold what the person gets, the limits they set and how the result is checked, and that leave the design to the worker, who reads the code.

#### Scenario: Yearly overview
- **WHEN** the coordinator creates a Task for a yearly overview page
- **THEN** the guidance calls for a brief without function names, routes or styles that the person didn't ask for

### Requirement: Where the tests are started
When the coordinator tells the person to run the tests, the guidance SHALL have it say that the button is on the Board.

#### Scenario: Question about the tests
- **WHEN** the person asks in the conversation whether the tests pass and there is no run yet
- **THEN** the answer names the Board and the button there

### Requirement: Reply after messages came in
What the coordinator writes after it took in a message of the person during its turn SHALL stand below that message, as a message of its own.

#### Scenario: Third wish during the turn
- **WHEN** the coordinator has written a first sentence, takes in the person's third message and then answers all three
- **THEN** the answer stands below the third message, and the first sentence stays where it was

### Requirement: Answer that accepts the recommendation
A question SHALL be able to carry one short answer, in the person's language, that accepts its recommendation. Giving it is the same as typing it. The guidance asks for it where one "yes" starts the recommended plan, and not where the person has to choose or fill in something.

#### Scenario: Plan with a recommendation
- **WHEN** the coordinator proposes a plan and recommends option A
- **THEN** the card carries an answer such as "按推荐的做"

### Requirement: Updates make way for the person
When the person writes while the coordinator handles a Task update, the server SHALL tell it with the result of its next tool call to finish the edit it is in and end the turn, without the message itself, which stays data of the next turn. Words that such a turn writes after the person's message SHALL NOT appear in the conversation, except a question card. A review, and an update about a Task that needs help, run to their end.

#### Scenario: Wish after a Merge
- **WHEN** the coordinator binds tests after a Merge and the person writes a new wish
- **THEN** the turn ends after the current edit, the next one starts with the wish, and no older sentence stands below it

#### Scenario: Board edit not finished
- **WHEN** the turn ended before all tests of the Merge were bound
- **THEN** the remaining ones are handed over again in a later update

### Requirement: Running the tests
The coordinator SHALL have a tool that runs the project's tests on a disposable checkout of the target branch's commit, with the sandbox, environment and phases of an automatic check and without an approval. It uses the Board's command, or one the coordinator names for that run. The result holds the outcome, counts, failing tests with their messages and the end of the output, bounded, redacted and marked as data.

#### Scenario: First question about the tests
- **WHEN** the person asks whether the tests pass and no run is recorded for the commit
- **THEN** the coordinator runs them and answers with the numbers, and no card appears

#### Scenario: Uncommitted work
- **WHEN** the person's checkout has changes that aren't committed
- **THEN** the result says that they weren't part of the run

#### Scenario: Stop during the run
- **WHEN** the person presses Stop while the tests run
- **THEN** the run ends and its checkout is removed

### Requirement: No tools to install for a report
The server SHALL direct the coordinator to answer a question about the tests by running them, and never to ask the person to install a report tool or add a converter to the project. Where a runner writes no report, the command is set without one and its exit code counts.

#### Scenario: Runner without a reporter
- **WHEN** a project's runner can't write a report the server reads
- **THEN** the coordinator sets the plain command, and says only that there are no numbers per test if the person asks for them

### Requirement: Agreed examples
The coordinator's instructions SHALL say that an example or sample output the person agreed to goes word for word into the Task's brief and into an agreed behaviour on the Board, and that the review compares the candidate with it.

#### Scenario: Example in a question card
- **WHEN** the person accepts a plan that shows a table with three-wide borders
- **THEN** the instructions call for that table in the brief, for a test of it, and for a comparison at review

### Requirement: What the person did to a Task
When the person cancelled, discarded or retried a Task, the coordinator's next turn SHALL say so once. If agreed behaviours of a cancelled Task stay on the Board without a test, the turn asks the coordinator to settle them.

#### Scenario: Cancelled in the panel
- **WHEN** the person cancels a Task in its panel and then asks about something else
- **THEN** the coordinator knows that the Task is cancelled and doesn't call it running

#### Scenario: Restart in between
- **WHEN** the server restarts between the click and the next message
- **THEN** the next turn still says it, and the one after it doesn't

### Requirement: Limits of a default
When the coordinator chooses a default without asking, it SHALL name a common input that the default gets wrong, if there is one.

#### Scenario: Two labels of a domain
- **WHEN** it decides that the last two labels are the domain
- **THEN** its message says what happens to `a.b.example.co.uk`
