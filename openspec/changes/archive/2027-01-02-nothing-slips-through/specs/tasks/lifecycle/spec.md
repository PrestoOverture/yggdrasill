## ADDED Requirements

### Requirement: Move that outlasts a repair
Once the coordinator has moved a Task's own work to the branch, the server SHALL carry it out also when a repair, a check or a restart comes in between. The Task's candidate then holds its own changes only, never those of an ended Task below.

#### Scenario: Discard during a conflict repair
- **WHEN** #2 is being repaired after a conflict with #1, and #1 is discarded and #2 moved to the branch
- **THEN** #2's next candidate is built on the branch and doesn't contain what #1 added

### Requirement: Waiting for a Task that has ended
When a Task ends that others build on, the coordinator SHALL be woken for them also if they were already blocked for another reason.

#### Scenario: Paused and then discarded
- **WHEN** #2 waits because #1's repair is used up, and the person discards #1
- **THEN** the coordinator is asked what happens to #2
