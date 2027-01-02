## ADDED Requirements

### Requirement: Running the tests
The coordinator SHALL have a tool that runs the project's tests on a disposable checkout of the target branch's commit, with the sandbox, environment and phases of an automatic check and without an approval. It uses the Board's command, or one the coordinator names for that run. The result holds the outcome, counts, failing tests with their messages and the end of the output, bounded, redacted and marked as data.

#### Scenario: First question about the tests
- **WHEN** the person asks whether the tests pass and no run is recorded for the commit
- **THEN** the coordinator runs them and answers with the numbers, and no card appears

#### Scenario: Uncommitted work
- **WHEN** the person's checkout has changes that aren't committed
- **THEN** the result says that they weren't part of the run

#### Scenario: Stop during the run
- **WHEN** the person presses Stop while the tests run
- **THEN** the run ends and its checkout is removed

### Requirement: No tools to install for a report
The server SHALL direct the coordinator to answer a question about the tests by running them, and never to ask the person to install a report tool or add a converter to the project. Where a runner writes no report, the command is set without one and its exit code counts.

#### Scenario: Runner without a reporter
- **WHEN** a project's runner can't write a report the server reads
- **THEN** the coordinator sets the plain command, and says only that there are no numbers per test if the person asks for them
