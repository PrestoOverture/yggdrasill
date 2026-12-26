## MODIFIED Requirements

### Requirement: Taking a click back
The person SHALL be able to take back a remembered click until the merge itself starts. A message delivered or queued to the Task also ends it, as does anything the worker has to change. The Task keeps the reason until it merges or gets a new click or message. The mark that the person took the click back also ends when the checks fail or the worker has to change something.

#### Scenario: Changed mind
- **WHEN** the person takes the click back during the rebuild
- **THEN** the rebuild finishes and the Task waits at Ready

#### Scenario: Checks fail after the click was taken back
- **WHEN** the person takes the click back and the rebuilt checks fail
- **THEN** the Task no longer counts as one whose checks only run again
