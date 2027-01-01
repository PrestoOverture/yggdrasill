## MODIFIED Requirements

### Requirement: Activity in the Task row
The row of a running Task SHALL say in one short text what its worker does now and how many files it changed, next to the elapsed time. When nothing was reported for a while it says what was finished last and how long ago.

#### Scenario: Worker runs a command
- **WHEN** the worker runs commands
- **THEN** the row says so in the interface language, without showing the command

#### Scenario: Worker silent for forty seconds
- **WHEN** the last finished step was an edit forty seconds ago and twelve files are changed
- **THEN** the row says that it is thinking, twelve files changed, last step 40 s ago

### Requirement: Inline routed message chips
A routed message SHALL appear as a quiet `→ title` chip beneath its originating message, one for each Task it went to, or standalone when that message is on an earlier unloaded page.

#### Scenario: Message routed to a Task
- **WHEN** a message is routed to a Task
- **THEN** a quiet `→ title` chip appears beneath its originating message

#### Scenario: Message for two Tasks
- **WHEN** the coordinator passes one message on to #4 and #5
- **THEN** both are named beneath it

## ADDED Requirements

### Requirement: Coordinator's steps in the live bar
While the coordinator works, the live bar SHALL show what it does now, what it finished last in this turn, and for how long the turn has been running.

#### Scenario: After an answered question
- **WHEN** the person answered a question and the coordinator plans for two minutes
- **THEN** the bar shows the running time and, once the Board was changed, says so

### Requirement: Way to the diff next to Merge
Where a Ready Task can be merged, the person SHALL be able to open its diff with one click from the same place.

#### Scenario: Looking before merging
- **WHEN** the coordinator writes that the person can look at the changes first
- **THEN** the changes are one click away next to Merge, without opening the panel first
