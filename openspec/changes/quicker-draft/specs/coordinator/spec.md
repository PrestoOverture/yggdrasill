## ADDED Requirements

### Requirement: What the person did to a Task
When the person cancelled, discarded or retried a Task, the coordinator's next turn SHALL say so once. If agreed behaviours of a cancelled Task stay on the Board without a test, the turn asks the coordinator to settle them.

#### Scenario: Cancelled in the panel
- **WHEN** the person cancels a Task in its panel and then asks about something else
- **THEN** the coordinator knows that the Task is cancelled and doesn't call it running

#### Scenario: Restart in between
- **WHEN** the server restarts between the click and the next message
- **THEN** the next turn still says it, and the one after it doesn't
