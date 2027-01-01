# Spec Delta

## MODIFIED Requirements

### Requirement: Autonomous eligibility
The registry and coordinator's worker list SHALL identify which agents are eligible for autonomous work. Only Claude, Codex and Antigravity SHALL be eligible. Other agents can be dispatched in any project and ask the person before acting.

#### Scenario: Ineligible worker
- **WHEN** a request selects a Gemini CLI worker while autonomy is enabled
- **THEN** the Task is created and its worker asks

### Requirement: Login state
The server SHALL ask the adapter for login status without initiating ACP authentication. Missing status support SHALL yield unknown, except for Antigravity, where an isolated session/new confirms sign-in or reports authentication required. An initial unknown reply SHALL allow up to six seconds for a definitive update within the overall deadline.

#### Scenario: Late response
- **WHEN** an adapter reports unknown and then authenticated two seconds later during the check
- **THEN** the result reports authenticated

#### Scenario: Antigravity lacks auth/status
- **WHEN** the isolated Antigravity session starts successfully
- **THEN** the check reports authenticated and uses that session's models without sending a prompt
