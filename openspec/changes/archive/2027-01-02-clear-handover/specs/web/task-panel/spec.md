## MODIFIED Requirements

### Requirement: Discarding a Task with confirmation
When a Task is queued, ready, failed, interrupted, or cancelled and no host check is running, the Task panel SHALL offer Discard. Clicking Discard SHALL require an inline confirmation that names the Task number and, when others build on it, those Tasks, before its work is deleted.

#### Scenario: Confirming Discard
- **WHEN** the person clicks Discard on a cancelled or ready Task
- **THEN** an inline confirmation appears showing the Task number, and the Task is discarded only after confirming

#### Scenario: Others build on it
- **WHEN** the person clicks Discard on #4, and #5 and #6 build on it
- **THEN** the confirmation names both and says that the coordinator will propose what happens to them

## ADDED Requirements

### Requirement: Messages at their place in the Thread
The Thread SHALL show messages to a Task among its worker's steps in order of time.

#### Scenario: Message to a Ready Task
- **WHEN** the person sends a Ready Task a change from its panel
- **THEN** the message is at once the newest entry, and the steps it causes follow below it
