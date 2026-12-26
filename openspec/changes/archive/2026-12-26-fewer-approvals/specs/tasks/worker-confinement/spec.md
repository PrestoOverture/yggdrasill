# Spec Delta

## ADDED Requirements

### Requirement: Signals
Coordinators, workers, confined checks and the coordinator's reading commands SHALL be able to signal only processes inside their own sandbox.

#### Scenario: Someone else's server
- **WHEN** a worker runs a kill by name that matches a server the person started
- **THEN** the worker's own processes stop and the person's server keeps running

### Requirement: Other processes
Every confined role SHALL be denied the environment, memory and process details of processes outside its own sandbox, and SHALL still manage its own. Another process's command line can stay visible to the system's process search.

#### Scenario: Key in another process
- **WHEN** a worker asks for the environment of the person's server
- **THEN** it is denied, and the same request for the worker's own child works

### Requirement: Shell temporary files
A worker's shell SHALL have writable locations for its here-documents and for the test report that the Board's test command writes.

#### Scenario: Here-document
- **WHEN** a worker writes a file with a here-document in zsh
- **THEN** the command works without a workaround

## MODIFIED Requirements

### Requirement: Ask mode
In Ask, Claude defaults to default mode and Codex to workspace-write. Manual overrides are read-only or workspace-write for Codex and default, plan or read-only for others. Other adapters require an explicit manual mode. Apart from scoped tools and eligible local edits, requests SHALL go to the person with the offered options. Adapters can perform actions without requesting permission.

#### Scenario: Command permission
- **WHEN** an Ask worker requests permission to run a shell command
- **THEN** the person receives the adapter's choices

### Requirement: Autonomous workers
Only Claude in bypassPermissions and Codex in agent-full-access SHALL run Autonomous, independent of profile mode. For them the server selects an offered allow-once for remaining requests automatically and records that decision. Requests without it still require a person. In an Autonomous project a worker of any other agent runs in Ask.

#### Scenario: Only persistent grant offered
- **WHEN** an Autonomous worker requests permission with no allow-once option
- **THEN** the request remains pending

#### Scenario: Agent that doesn't qualify
- **WHEN** an Autonomous project starts a worker of another agent
- **THEN** the worker starts and its requests go to the person
