# sessions Specification

## Purpose

Covers agent sessions, permissions and durable transcripts. Free sessions and preset runs use direct session controls. The project conversation and Tasks manage their own agents.

## Requirements

### Requirement: Starting a session
The server SHALL start a separate agent for a free session using the chosen project and profile, defaulting to the registered checkout and profile name. An explicit working directory SHALL be absolute, exist and resolve to a directory.

#### Scenario: Invalid directory
- **WHEN** a client supplies a relative path or a regular file
- **THEN** the server answers 400 before starting the agent

#### Scenario: Unavailable agent
- **WHEN** the selected profile exists but its agent is unavailable
- **THEN** the server answers 409

#### Scenario: Missing project
- **WHEN** a client requests a session for an unknown project
- **THEN** the server answers 404

### Requirement: One prompt at a time
An idle free session SHALL accept a nonblank prompt, resuming a missing connection first. The server SHALL reserve that turn during startup, answer 202 on acceptance and stream the outcome.

#### Scenario: Second prompt during startup
- **WHEN** another prompt arrives while an idle session reconnects for its first prompt
- **THEN** the server answers 409 for the competing prompt

#### Scenario: Empty prompt
- **WHEN** an idle session receives only whitespace
- **THEN** the server answers 400

### Requirement: Turn completion
The session SHALL record how a turn ended, distinguishing normal completion, cancellation, refusal, token limit and error. A failed prompt SHALL report an error. A normally completed turn with no pending approvals SHALL return to idle.

#### Scenario: Request limit
- **WHEN** the agent reports that its limit on turn requests was reached
- **THEN** the transcript records the limit and the turn ends in error

### Requirement: Empty reply
When a turn ends normally without an agent message or tool call, the server SHALL flag the lack of output and include any redacted login descriptions the agent supplied.

#### Scenario: No reply or tool use
- **WHEN** the agent finishes after sending only thoughts
- **THEN** the status explains that the turn produced no output

### Requirement: Pending permissions
A permission sent to the person SHALL stay pending until resolved or cancelled. The server SHALL record both events in the originating session. A direct session reply SHALL accept an offered choice or, for a free session, cancellation. A missing pending request SHALL return 404.

#### Scenario: Unknown choice
- **WHEN** the client supplies an option the agent did not offer
- **THEN** the server answers 400 and the request stays pending

#### Scenario: Last decision
- **WHEN** the person resolves the last outstanding permission during a prompt
- **THEN** the agent receives the choice and the session resumes running

### Requirement: Child permissions
Child permission requests SHALL be answered through the parent session. Unresolved child requests SHALL survive normal completion of the parent turn and keep the session waiting for approval.

#### Scenario: Parent has finished
- **WHEN** the person answers a child request after the parent's turn ends
- **THEN** the server sends the choice to the child and records the resolution in the parent transcript

### Requirement: Background activity
After startup, transcript activity outside a prompt SHALL mark the session as running in the background unless it is awaiting approval. After three seconds of quiet the server SHALL finalize open replies and return to idle if no approvals remain.

#### Scenario: Late reply
- **WHEN** a child sends another chunk two seconds after its previous update
- **THEN** the quiet period starts again from the new chunk

### Requirement: Cancelling a prompt
Cancelling an active prompt SHALL notify the agent and cancel outstanding approvals. The server SHALL record the turn as cancelled when the prompt settles. Cancelling without an active prompt SHALL return 409.

#### Scenario: Waiting for permission
- **WHEN** the person cancels while the prompt is waiting for permission
- **THEN** the approval is cancelled and the person need not choose an option

### Requirement: Closing a session
Closing a free session SHALL end its live connection, settle pending permissions and any current turn as cancelled, and preserve its transcript. A closed session SHALL reject resume with 409.

#### Scenario: Close twice
- **WHEN** a client closes an already closed session
- **THEN** the operation succeeds and its history remains readable

### Requirement: Interruption at restart
On startup the server SHALL cancel unresolved permissions in sessions left starting, running or awaiting approval and mark those sessions interrupted.

#### Scenario: Restart during approval
- **WHEN** a prompt was waiting for a decision when the server stopped
- **THEN** the old decision is no longer pending and the session shows an interruption

### Requirement: Restoring context
When reconnecting a free session the server SHALL load the saved agent session if it has an identifier and the agent supports loading. Otherwise it SHALL start fresh and record that context was not restored. A changed profile agent SHALL prevent reconnection.

#### Scenario: Agent cannot reload
- **WHEN** an interrupted session resumes with an agent that lacks loading support
- **THEN** the new context starts with a warning and the old transcript remains available

#### Scenario: Load fails
- **WHEN** the agent supports loading but rejects the saved session
- **THEN** startup fails without silently starting a fresh context

### Requirement: Permission mode
A free session SHALL report the current and available permission modes from startup or reload, preferring a mode selector over the legacy mode list. Reported changes from the agent or a person's selection SHALL persist and be broadcast.

#### Scenario: Agent changes mode
- **WHEN** the agent announces a different current mode mid-turn
- **THEN** the live session update and a later session read show that mode

### Requirement: Changing mode
A connected free session SHALL accept a mode offered by the agent. The server SHALL answer 400 for an unknown choice from a list, 409 for an absent connection, no available modes or a concurrent switch, and 502 if the agent rejects the request.

#### Scenario: No modes
- **WHEN** the person requests a switch and the agent advertised no modes
- **THEN** the server answers 409

### Requirement: Managed session controls
The server SHALL reject direct prompt, cancel, mode and close requests for coordinators and Task workers with 409. Direct approval replies for these sessions SHALL require a choice. Coordinator resume SHALL be refused and worker resume routed through its Task.

#### Scenario: Bypass a Task
- **WHEN** a client sends a prompt directly to a Task's session
- **THEN** the server refuses it and directs the client to project controls

### Requirement: Durable event order
The server SHALL store each session event before broadcasting it and assign positions that increase across all sessions and survive restarts.

#### Scenario: Two sessions
- **WHEN** one session emits an event, the server restarts and a different session emits the next event
- **THEN** the second position is greater than the first

### Requirement: Session replay
Clients SHALL be able to read one session's transcript in order, either in full or strictly after a nonnegative integer position. An invalid cursor SHALL return 400 and a missing session with a valid cursor SHALL return 404.

#### Scenario: Interleaved events
- **WHEN** a client requests one session's events after the last position it saw
- **THEN** it receives only newer events for that session

### Requirement: Reconnecting to the live stream
The first WebSocket message SHALL request a subscription. The server SHALL send current sessions and projects, then all session events after the requested position in order, then live updates. Omitting the position SHALL replay all events.

#### Scenario: Reconnect
- **WHEN** a client reconnects with the position of the last event it saw
- **THEN** replay excludes that event and live updates cannot overtake the replay

#### Scenario: Invalid subscription
- **WHEN** the first message is malformed
- **THEN** the server closes the connection with code 1008
