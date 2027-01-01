# Spec Delta

## MODIFIED Requirements

### Requirement: Autonomous eligibility
The registry and coordinator's worker list SHALL identify which agents are eligible for autonomous work. Only Claude, Codex and Antigravity SHALL be eligible. Other agents can be dispatched in any project and ask the person before acting.

#### Scenario: Ineligible worker
- **WHEN** a request selects a Gemini CLI worker while autonomy is enabled
- **THEN** the Task is created and its worker asks
