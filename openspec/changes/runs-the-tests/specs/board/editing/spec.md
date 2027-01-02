## MODIFIED Requirements

### Requirement: Draft request
Drafting SHALL be a message to the project's coordinator that carries an intent. The conversation shows one line, and the server adds the instructions: inspect the project and the existing Board, reuse identities, map user-visible features, cite relations, bind existing tests in groups and set the test command, with a report where the runner can write one. The request counts as the go-ahead for writing the Board. Adding a project doesn't start it.

#### Scenario: No reporter
- **WHEN** the project's runner can't write a report the server reads
- **THEN** the draft instructions ask the agent to set the plain command, whose exit code counts

#### Scenario: Stop
- **WHEN** the person presses Stop while the Board is drafted
- **THEN** the turn ends like any other, and the button can be used again
