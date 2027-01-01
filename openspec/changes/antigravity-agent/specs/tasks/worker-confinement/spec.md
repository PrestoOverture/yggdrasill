# Spec Delta

## ADDED Requirements

### Requirement: Antigravity sessions
Yggdrasill SHALL start the unmodified Antigravity CLI and SHALL NOT read, copy or pass on its sign-in. Its coordinators and workers SHALL start without the person's own MCP servers, hooks and rules, and leave the person's Antigravity settings unchanged.

#### Scenario: Free session on an account
- **WHEN** a free session on a separate Antigravity account tries to write personal Antigravity settings
- **THEN** the system denies the write and the built-in entry's free sessions keep their existing permissions

#### Scenario: Settings file that is a link
- **WHEN** the person's MCP or hooks file of Antigravity is a link to a file elsewhere and a session on an account writes through it
- **THEN** the system denies the write

#### Scenario: Person has own MCP servers
- **WHEN** the person configured MCP servers in Antigravity and a worker starts
- **THEN** the worker has only the tools Yggdrasill gives it

### Requirement: Account folders
Only sessions and checks of an Antigravity profile SHALL be able to read that profile's account folder, and a session only its sign-in. Workers of other profiles and other agents, coordinators of other profiles and the inspect tool SHALL be denied its contents and metadata, and every session the state of every other session. Nothing of a profile with its own sign-in SHALL reach the Keychain.

#### Scenario: Another worker looks
- **WHEN** a Codex worker or a worker on another Antigravity account lists the folder
- **THEN** the request fails

#### Scenario: Two sessions of one account
- **WHEN** a worker looks for the coordinator's conversation on the same account
- **THEN** the request fails

## MODIFIED Requirements

### Requirement: Autonomous workers
Only Claude in bypassPermissions, Codex in agent-full-access and Antigravity with its own prompts and sandbox off SHALL run Autonomous, independent of profile mode. For them the server selects an offered allow-once for remaining requests automatically and records that decision. Requests without it still require a person. In an Autonomous project a worker of any other agent runs in Ask.

#### Scenario: Only persistent grant offered
- **WHEN** an Autonomous worker requests permission with no allow-once option
- **THEN** the request remains pending

#### Scenario: Agent that doesn't qualify
- **WHEN** an Autonomous project starts a worker of another agent
- **THEN** the worker starts and its requests go to the person

### Requirement: Ask mode
In Ask, Claude and Antigravity default to default mode and Codex to workspace-write. Manual overrides are read-only or workspace-write for Codex, default or plan for Antigravity, and default, plan or read-only for others. Other adapters require an explicit manual mode. Apart from scoped tools and eligible local edits, requests SHALL go to the person with the offered options. Adapters can perform actions without requesting permission.

#### Scenario: Command permission
- **WHEN** an Ask worker requests permission to run a shell command
- **THEN** the person receives the adapter's choices

### Requirement: Live changes
Switching an eligible worker to Autonomous SHALL apply to pending and new requests immediately. Switching back to Ask restores normal handling for the next request. For a launch-only bypass the server SHALL stop the process on return to Ask and report an interrupted turn if one was active. A refused or slow adapter mode change does not delay this policy. Other projects, ineligible live workers and coordinators keep their own rules.

#### Scenario: Pending approval
- **WHEN** the person enables Autonomous while an eligible request offers allow-once
- **THEN** the server resolves it once and records the choice

#### Scenario: Antigravity bypass
- **WHEN** the person switches an Autonomous Antigravity worker to Ask
- **THEN** the bypass process stops and the next turn starts with approvals
