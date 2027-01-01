# Spec Delta

## MODIFIED Requirements

### Requirement: Managed tool approvals
For managed sessions the server SHALL allow a recognized scoped MCP request once when offered, matching the live session's own server and a registered tool. It uses Claude tool metadata, a marked Codex execution with a matching tool call, or the server and tool named in the input of an Antigravity MCP call. On Claude coordinator cards it SHALL remove always-allow only if allow-once remains.

#### Scenario: Different server
- **WHEN** a coordinator asks for an identically named tool on another server
- **THEN** the scoped shortcut does not apply

#### Scenario: Antigravity coordinator
- **WHEN** an Antigravity coordinator reads the Board or asks the person a question with Yggdrasill's tools
- **THEN** no approval is asked
