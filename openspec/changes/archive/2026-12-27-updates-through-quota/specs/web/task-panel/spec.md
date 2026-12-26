## ADDED Requirements

### Requirement: Review waiting for a usage limit
While a Task in review waits for the coordinator's usage limit to reset, the Task panel, the sidebar, its row in the conversation and the Board SHALL say so with the reset time instead of showing a running review. An unresolved coordinator approval or a refused merge is shown first. Lists and labels give the wait and the time in short form, so that the time stays visible.

#### Scenario: Limit with a reset time
- **WHEN** a Task is in review and the coordinator reports a quota error that resets at 14:20
- **THEN** the Task says that its review waits for the usage limit until 14:20, without a running animation
