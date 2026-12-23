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
The server SHALL wait for a person message after a changed selection, including across restart. It SHALL refuse a coordinator message without a configured choice and a switch while busy. A fresh session MUST support HTTP or stdio MCP and verify its required mode before briefing. The profile mode takes precedence over Claude's default and Codex's read-only mode. Other agents need an explicit mode.

#### Scenario: Missing capability
- **WHEN** the new coordinator supports neither MCP transport
- **THEN** startup fails before the briefing

### Requirement: Provider consent
The server SHALL check the saved provider configuration before automatically sending context. Explicitly reselecting the same profile confirms its current configuration. Switching profiles with a different fingerprint requires single-use confirmation valid for five minutes for this project, selection and target configuration. The fingerprint covers the launch command, arguments, profile environment and selected inherited provider and credential settings.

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
For managed sessions the server SHALL allow a recognized scoped MCP request once when offered, matching the live session's own server and a registered tool. It uses Claude tool metadata or a marked Codex execution with a matching tool call. On Claude coordinator cards it SHALL remove always-allow only if allow-once remains.

#### Scenario: Different server
- **WHEN** a coordinator asks for an identically named tool on another server
- **THEN** the scoped shortcut does not apply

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
The briefing SHALL direct the coordinator to disclose local readiness when proposing hidden tests. If unavailable it must explain why, offer starting Docker or providing an image versus skipping, recommend a default and honor a decision to skip. It SHALL direct the coordinator to submit files inline only and keep them off disk.

#### Scenario: Docker unavailable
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
