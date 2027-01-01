# Spec Delta

## ADDED Requirements

### Requirement: Place of worker checkouts
The server SHALL create checkouts for workers and integration outside the project folder and outside any `.git` folder, so that the project's tools treat them like an ordinary clone. Checkouts that exist from earlier versions SHALL keep working until their Task ends. Cleanup and recovery cover both places.

#### Scenario: Tool that refuses files under .git
- **WHEN** a worker runs the tests of a project whose tools refuse to read below `.git`
- **THEN** they run without a change to the project

#### Scenario: Task from before
- **WHEN** the server is updated while a Task has a checkout in the earlier place
- **THEN** the Task continues there, can be merged, and its checkout is removed afterwards

### Requirement: Activity of a running Task
While a worker's turn runs, its Task SHALL say whether the worker is thinking or which kind of tool it uses. The activity ends with the turn. It SHALL NOT contain commands, paths or any other content.

#### Scenario: Long first turn
- **WHEN** a worker runs commands for several minutes
- **THEN** the Task reports the kind of its current tool, and nothing after the turn ended
