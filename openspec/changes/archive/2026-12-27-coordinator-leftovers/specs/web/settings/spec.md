## ADDED Requirements

### Requirement: Name of the agent default
Where the check of a profile reported the agent's current model, Settings → Agents SHALL name it next to "Agent default".

#### Scenario: Known default
- **WHEN** the check reports that the agent's current model is Opus 5.6
- **THEN** the first choice reads "Agent default (Opus 5.6)"

### Requirement: Focus after closing Settings
When Settings closes, the focus SHALL return to the control that opened it, or to the coordinator status pill if that control is gone.

#### Scenario: Notice gone after a save
- **WHEN** the person opens Settings from the error notice, saves another model and closes Settings
- **THEN** the focus is on the coordinator status pill
