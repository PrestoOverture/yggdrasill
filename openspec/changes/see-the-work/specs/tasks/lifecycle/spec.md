## MODIFIED Requirements

### Requirement: Activity of a running Task
While a worker's turn runs, its Task SHALL say whether the worker is thinking or which kind of tool it uses, which kind of step it finished last and when, and how many files its checkout has changed. The activity ends with the turn. It SHALL NOT contain commands, paths or any other content.

#### Scenario: Long first turn
- **WHEN** a worker runs commands for several minutes
- **THEN** the Task reports the kind of its current tool, and nothing after the turn ended

#### Scenario: Silent minute
- **WHEN** a worker edited four files and then nothing arrives from it for a minute
- **THEN** the Task reports thinking, an edit as the last step with its time, and four changed files

## ADDED Requirements

### Requirement: Diff of a running Task
While a Task has no candidate, its diff SHALL show what its checkout holds at that moment against its base, including uncommitted and new files, and say that it isn't finished. Reading it doesn't change the checkout.

#### Scenario: Worker still writing
- **WHEN** the worker has written three new files and committed nothing
- **THEN** the Task's diff lists the three files and is marked as unfinished

### Requirement: Interrupted Task in the coordinator's hands
An interrupted or failed Task SHALL say that the coordinator handles it while the wake about it waits for the coordinator or the coordinator works on it. Otherwise it needs the person.

#### Scenario: Coordinator repairs the test command
- **WHEN** a Task's checks can't run and the coordinator is woken to look at it
- **THEN** the Task doesn't count as needing the person

#### Scenario: Coordinator does nothing
- **WHEN** the coordinator's turn ends and the Task is still interrupted
- **THEN** it needs the person
