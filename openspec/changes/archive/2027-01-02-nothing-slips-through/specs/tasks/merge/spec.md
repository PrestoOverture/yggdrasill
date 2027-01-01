## ADDED Requirements

### Requirement: Errors after the branch has moved
Once Git has moved the branch, an error in anything that follows SHALL NOT leave the Task in Merge or hide that it merged. The server settles the Task from Git.

#### Scenario: Count fails after the second of four
- **WHEN** a Git command that only counts commits fails right after #2 of a line reached the branch
- **THEN** #2 is merged, and the line goes on or stops with a reason

### Requirement: Update names all that merged
The coordinator's update after a click SHALL name every Task that the click merged, also one without changes and also when preparing the Board's data fails.

#### Scenario: Task without changes
- **WHEN** a line of #1 and #2 merges and #2 changed nothing
- **THEN** the update names both
