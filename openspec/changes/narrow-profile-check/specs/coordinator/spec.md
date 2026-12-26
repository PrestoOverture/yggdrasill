## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Provider consent
The server SHALL check the saved provider configuration before automatically sending context. Explicitly reselecting the same profile confirms its current configuration. Switching profiles with a different fingerprint requires single-use confirmation valid for five minutes for this project, selection and target configuration. The fingerprint covers the launch command, arguments, profile environment and inherited provider settings.

#### Scenario: Edited profile
- **WHEN** the selected endpoint changes before automatic startup
- **THEN** the server requires reselection before sending context

#### Scenario: Expired confirmation
- **WHEN** the person confirms a different provider after five minutes
- **THEN** the server asks again
