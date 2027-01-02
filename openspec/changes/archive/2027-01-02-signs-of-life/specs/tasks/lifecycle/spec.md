## MODIFIED Requirements

### Requirement: Activity of a running Task
While a worker's turn runs, its Task SHALL say whether the worker is thinking or which kind of tool it uses, which kind of step it finished last and when, when the last sign of any kind arrived from it, and how many files its checkout has changed. The activity ends with the turn. It SHALL NOT contain commands, paths or any other content.

#### Scenario: Long first turn
- **WHEN** a worker runs commands for several minutes
- **THEN** the Task reports the kind of its current tool, and nothing after the turn ended

#### Scenario: Silent minute
- **WHEN** a worker edited four files and then nothing arrives from it for a minute
- **THEN** the Task reports thinking, an edit as the last step with its time, a last sign a minute ago, and four changed files

#### Scenario: Three minutes of thoughts
- **WHEN** a worker uses no tool for three minutes but sends thoughts
- **THEN** the time of its last sign stays a few seconds old
