# Spec Delta

## MODIFIED Requirements

### Requirement: Coordinator and worker pool selection
Each scope in Settings → Agents SHALL allow choosing one tool-capable coordinator (profile and optional model) and zero or more worker pool entries (allowing multiple models of one profile, or an empty pool showing "Coordinator only"). In an Autonomous project, workers that don't qualify SHALL be selectable and show "Asks before acting".

#### Scenario: Empty worker pool
- **WHEN** the person leaves the worker pool empty in a scope
- **THEN** the worker pool displays "Coordinator only"

#### Scenario: Agent that doesn't qualify
- **WHEN** the project is Autonomous and the person adds an agent that doesn't qualify
- **THEN** it can be saved and its entry says that it asks before acting
