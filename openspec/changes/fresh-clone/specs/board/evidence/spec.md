## ADDED Requirements

### Requirement: Reason of a run without results
A run that ends before any test result SHALL be recorded with its reason from the end of its output, redacted and at most 300 characters long, also if the dependency setup failed or the coordinator started it.

#### Scenario: Setup refused
- **WHEN** the coordinator runs the tests and the package manager refuses the project
- **THEN** the Board names that refusal and doesn't say that nothing has run
