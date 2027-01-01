## ADDED Requirements

### Requirement: Work after waiting for the person
The time a worker has worked SHALL start anew when a Task that was Ready goes back to work.

#### Scenario: Conflict an hour later
- **WHEN** a Task was Ready for an hour and the person's Merge meets a conflict
- **THEN** the repair shows seconds, not an hour
