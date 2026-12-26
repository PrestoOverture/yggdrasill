# Spec Delta

## ADDED Requirements

### Requirement: First worker
When the person chooses a project's first coordinator and no worker choice was ever saved for it or in the defaults, the server SHALL also save that profile and model as the project's worker, if it can be one. The first coordinator chosen in the defaults SHALL become the default worker by the same rule.

#### Scenario: New project
- **WHEN** the person picks Claude Code as the coordinator of a new project and nothing else
- **THEN** the coordinator can dispatch Tasks to Claude Code

#### Scenario: Chosen in the defaults
- **WHEN** the person picks the first default coordinator and no worker list was ever saved in the defaults
- **THEN** a new project can dispatch Tasks to that agent

#### Scenario: Coordinator only on purpose
- **WHEN** the person saved an empty worker list before
- **THEN** it stays empty

## MODIFIED Requirements

### Requirement: Autonomous eligibility
The registry and coordinator's worker list SHALL identify which agents are eligible for autonomous work. Only Claude and Codex SHALL be eligible. Other agents can be dispatched in any project and ask the person before acting.

#### Scenario: Ineligible worker
- **WHEN** a request selects a Gemini worker while autonomy is enabled
- **THEN** the Task is created and its worker asks
