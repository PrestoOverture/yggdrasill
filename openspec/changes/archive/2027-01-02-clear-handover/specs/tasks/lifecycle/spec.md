## MODIFIED Requirements

### Requirement: End of a prerequisite that was built on
When a Task that others build on is discarded, cancelled or fails, those others SHALL keep their work, and the coordinator is woken once for the whole line. A worker that runs there finishes its turn first; the update says which Tasks still run and which wait. The coordinator can move a Task's own work to the branch, with fresh checks and review, or discard it.

#### Scenario: Lowest Task discarded
- **WHEN** the person discards #2 and three Tasks build on it
- **THEN** the coordinator gets one wake naming the three, and nothing of them is lost or merged

#### Scenario: Next one is running
- **WHEN** #4 is discarded while #5 works on top of it and #6 waits
- **THEN** the update says that #5 still works and #6 waits
