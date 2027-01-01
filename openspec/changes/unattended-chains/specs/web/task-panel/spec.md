## ADDED Requirements

### Requirement: Task on top of another
The panel of a Task that builds on unmerged work SHALL name and link the Task below, show this Task's diff alone by default, and offer the diff of the whole line. Its Merge tab explains what has to merge first.

#### Scenario: Switching the diff
- **WHEN** the person opens the diff of #3, which builds on #2, and chooses the whole line
- **THEN** it shows the changes of both against the branch, and says so
