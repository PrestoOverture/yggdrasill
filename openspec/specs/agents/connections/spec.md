# agents/connections Specification

## Purpose

Describes which agents are offered, how an ACP connection gains access to project tools, and how its output and lifetime appear to clients.

## Requirements

### Requirement: Agent registry
The server SHALL include Claude Code, Codex, Antigravity, Gemini CLI, Qwen Code, Kimi Code, MiMo Code, DeepSeek Harness, MiniMax Code, OpenCode, Cursor CLI and Grok Build. The optional `agents.json` in the data folder SHALL allow partial overrides by ID and complete definitions for new agents.

#### Scenario: Override a command
- **WHEN** an entry replaces only a built-in command
- **THEN** the agent keeps its other configured attributes and detection uses the replacement

#### Scenario: Invalid registry
- **WHEN** the overrides file is malformed
- **THEN** startup fails

### Requirement: Availability
Startup SHALL check for executables on PATH, and for Antigravity also in the folder its installer uses, without running or installing them for detection. A command on PATH or in `agents.json` wins. The registry listing SHALL give a reason for missing commands and omit launch environment values. The built-in Claude and Codex launches SHALL request pinned adapter versions through npx.

#### Scenario: Only npx was found
- **WHEN** the launcher is available but its adapter package is absent
- **THEN** the listing reports launcher availability and warns that launch may fetch the package

#### Scenario: Antigravity installed but not on PATH
- **WHEN** `agy` is only in its installer's folder
- **THEN** Antigravity is listed as available and starts from there

### Requirement: Launch environment
A free session SHALL inherit the server environment with agent settings applied first and profile values taking precedence over them. Launch SHALL set browser suppression even when the profile requests browser login.

#### Scenario: Endpoint override
- **WHEN** the registry and profile specify different values for the same endpoint
- **THEN** the agent receives the profile's endpoint

### Requirement: ACP negotiation
The server SHALL connect over standard input and output, announce child agent support without offering client filesystem or terminal operations, and reject an incompatible ACP version.

#### Scenario: Unsupported version
- **WHEN** the adapter returns a different protocol version at initialization
- **THEN** startup fails before a prompt is sent

### Requirement: MCP transport
The server SHALL prefer HTTP for built-in MCP tools when advertised and otherwise offer a stdio bridge unless the agent explicitly opts out of stdio. An agent with neither transport SHALL receive no built-in MCP server.

#### Scenario: No transport advertised
- **WHEN** an ACP agent reports no HTTP capability and does not opt out of stdio
- **THEN** it receives the stdio bridge

### Requirement: MCP access
The built-in MCP service SHALL apply the server's Origin policy and require a credential scoped to the agent session and its project. The credential SHALL be revoked when the connection ends.

#### Scenario: Closed connection
- **WHEN** a client presents the old session credential after close from an allowed origin
- **THEN** the service answers 401

### Requirement: Streamed text
The server SHALL keep replies and thoughts separate, group consecutive chunks of the same message and mark the end of a reply when the message changes or the stream is finalized.

#### Scenario: Multiple chunks
- **WHEN** the agent sends a reply in pieces and finishes the turn
- **THEN** the transcript associates the pieces with one reply and marks its end

### Requirement: Plan updates
The server SHALL report the text, progress and priority of the entries in an agent's plan.

#### Scenario: Progress changes
- **WHEN** the agent sends a new plan with one completed step
- **THEN** the transcript records the updated plan with that step marked complete

### Requirement: Tool updates
The server SHALL merge updates to a tool call within its own agent's stream. A status update SHALL retain previously supplied tool details that it omits.

#### Scenario: Repeated tool identifier
- **WHEN** a child and parent reuse an identifier and only the child's tool completes
- **THEN** the completion retains the child's tool title and leaves the parent call unchanged

### Requirement: Permission context
For an execution permission in a free session the server SHALL use the supplied command when available and include the agent's explanation when provided. It SHALL preserve the offered decisions and return the selected one to the agent.

#### Scenario: No explanation
- **WHEN** the agent supplies no command, title or explanation and there is no prior tool context
- **THEN** the request uses a generic tool title and omits the purpose

### Requirement: Child activity
The server SHALL route announced children and their descendants into the root transcript, preserving the originating child for messages, thoughts, tools, plans and permissions. It SHALL discard updates and cancel permission requests from unknown sessions.

#### Scenario: Unannounced child
- **WHEN** an unknown agent sends a message and asks for permission
- **THEN** neither appears in the transcript and no permission is granted

### Requirement: Child metadata
An update to a child's title, description or work state SHALL leave omitted details unchanged and clear any detail explicitly set to null.

#### Scenario: State alone changes
- **WHEN** an announced child with a title reports that it is idle
- **THEN** the child retains its title

### Requirement: Reloaded transcript
The server SHALL suppress transcript updates replayed by an agent during reload so stored events are not duplicated.

#### Scenario: History replay from the adapter
- **WHEN** a reload streams a previous reply before completing
- **THEN** the stored transcript still contains that reply only once

### Requirement: Startup progress
During session initialization, creation, reload and mode or model selection, the server SHALL treat stdout or stderr activity and observed CPU time increases in the adapter or its descendants as progress. It SHALL report a live adapter as stalled after 60 seconds without progress.

#### Scenario: Slow but active
- **WHEN** startup exceeds a minute with continuing output or observed CPU progress
- **THEN** the server continues waiting

#### Scenario: Silent hang
- **WHEN** a live adapter stops producing output and making observable CPU progress for a minute
- **THEN** the pending operation fails as stalled

### Requirement: Unexpected exit
Unexpected adapter exit SHALL move a live session to error and end its active turn. For an ordinary process failure the server SHALL report the exit code or signal and the available redacted tail of standard error.

#### Scenario: Launcher fails during a turn
- **WHEN** the adapter exits with a nonzero code after writing a diagnostic
- **THEN** the session reports the failure and no longer waits for a reply

### Requirement: Process cleanup
On POSIX, close, broken stdio or launcher exit SHALL trigger termination of the adapter process group and identifiable descendants, including detached ones. The server SHALL allow 500 ms for graceful exit before forcing remaining live processes to stop.

#### Scenario: Unresponsive descendant
- **WHEN** a tracked child ignores termination during session close
- **THEN** the server forcibly stops it

### Requirement: Server shutdown
Server shutdown, including interruption or termination from the terminal, SHALL stop active profile checks and close live agent connections.

#### Scenario: Shutdown during a check
- **WHEN** the server is stopped while an isolated check is running
- **THEN** shutdown waits for the check's cleanup
