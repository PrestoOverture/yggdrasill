## ADDED Requirements

### Requirement: Output without control codes
The interface SHALL show command output, check output, failure messages and commands without terminal control codes and keep their text and line breaks. Text that only looks like such a code stays.

#### Scenario: Coloured test output
- **WHEN** a failed check's output contains terminal colours
- **THEN** the Thread and Checks tabs show the plain text

### Requirement: Long commands in the Thread tab
A command in the Thread tab that spans more than two visual lines SHALL start collapsed behind a two-line preview with the number of hidden lines and a toggle, as on approval cards.

#### Scenario: Very long command
- **WHEN** a worker ran a command of forty lines
- **THEN** the thread shows two lines and the number of hidden lines, and the toggle shows the rest
