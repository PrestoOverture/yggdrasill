# Spec Delta

## ADDED Requirements

### Requirement: Antigravity sessions
Yggdrasill SHALL start the unmodified Antigravity CLI and SHALL NOT read, store or pass on its sign-in. Its coordinators and workers SHALL start without the person's own MCP servers, hooks and rules, and leave the person's Antigravity settings unchanged.

#### Scenario: Person has own MCP servers
- **WHEN** the person configured MCP servers in Antigravity and a worker starts
- **THEN** the worker has only the tools Yggdrasill gives it

## MODIFIED Requirements

### Requirement: Autonomous workers
Only Claude in bypassPermissions, Codex in agent-full-access and Antigravity with its own prompts and sandbox off SHALL run Autonomous, independent of profile mode. For them the server selects an offered allow-once for remaining requests automatically and records that decision. Requests without it still require a person. In an Autonomous project a worker of any other agent runs in Ask.

#### Scenario: Only persistent grant offered
- **WHEN** an Autonomous worker requests permission with no allow-once option
- **THEN** the request remains pending

#### Scenario: Agent that doesn't qualify
- **WHEN** an Autonomous project starts a worker of another agent
- **THEN** the worker starts and its requests go to the person
