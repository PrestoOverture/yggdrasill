## ADDED Requirements

### Requirement: Comparing with the work below
For a Task that builds on unmerged work, the diff, its flags, the review and the revert control SHALL compare with the candidate below, so that they show this Task's change alone. The reviewer is told which Task it builds on. The person can also read the diff of the whole line.

#### Scenario: Diff of the second Task
- **WHEN** #3 builds on #2 and the coordinator reads the diff of #3
- **THEN** it contains no change of #2

### Requirement: Approval after a change below
A Task rebuilt on a changed lower candidate SHALL keep its approval only when the content below is the same and the ordinary rule for a carried approval holds. Otherwise it is reviewed again.

#### Scenario: Only the message changed below
- **WHEN** the person edits the commit message of #2
- **THEN** #3 is rebuilt and checked, and its approval is carried over

#### Scenario: Content changed below
- **WHEN** a rework changes a file in #2
- **THEN** #3 gets a fresh review even if it was rebuilt without a conflict
