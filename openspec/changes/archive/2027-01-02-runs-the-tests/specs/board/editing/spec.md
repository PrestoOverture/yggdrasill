## MODIFIED Requirements

### Requirement: Draft request
Drafting SHALL be a message to the project's coordinator that carries an intent. The conversation shows one line, and the server adds the instructions: inspect the project and the existing Board, reuse identities, map user-visible features, cite relations, bind existing tests in groups and set the test command, with a report where the runner can write one. The request counts as the go-ahead for writing the Board. Adding a project doesn't start it.

#### Scenario: No reporter
- **WHEN** the project's runner can't write a report the server reads
- **THEN** the draft instructions ask the agent to set the plain command, whose exit code counts

#### Scenario: Stop
- **WHEN** the person presses Stop while the Board is drafted
- **THEN** the turn ends like any other, and the button can be used again

### Requirement: Draft guidance
The draft instructions SHALL request 5–12 user-visible features in 3–6 branches, each with a few samples in plain words that together cover the existing tests, content in the Board language, an outline of all branches and features as the first write, then one write per branch, and a run of the tests at the end. They ask for obsolete entries to be removed and unrelated files to be excluded from coverage.

#### Scenario: Gaps in tooling
- **WHEN** unmapped files support development only
- **THEN** the draft instructions direct the agent to exclude them from coverage

#### Scenario: First minute
- **WHEN** the coordinator has seen the README and the list of tests of a project without a Board
- **THEN** the instructions ask for the outline now, before the details of any branch
