## MODIFIED Requirements

### Requirement: Coordinator's last step
While the coordinator works, its activity SHALL also say what it finished last in this turn and when, and when the last sign of any kind arrived from it. What it finished is: looked at the project, changed the Board, created or changed a Task, reviewed, or asked. It SHALL NOT contain its text or tool input.

#### Scenario: Planning takes minutes
- **WHEN** the coordinator has changed the Board and prepares Tasks for a minute while it sends thoughts
- **THEN** the activity says that it is thinking, that the Board was changed, with the time, and that the last sign is seconds old

## ADDED Requirements

### Requirement: Agreed examples
The coordinator's instructions SHALL say that an example or sample output the person agreed to goes word for word into the Task's brief and into an agreed behaviour on the Board, and that the review compares the candidate with it.

#### Scenario: Example in a question card
- **WHEN** the person accepts a plan that shows a table with three-wide borders
- **THEN** the instructions call for that table in the brief, for a test of it, and for a comparison at review
