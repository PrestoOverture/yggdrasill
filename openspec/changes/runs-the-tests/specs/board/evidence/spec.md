## ADDED Requirements

### Requirement: Go results in their files
A Go result names a package and no file. The server SHALL assign it to the test file of that package that declares the test. Subtests belong to the file of their test. Without exactly one such file the result counts but stays without a file.

#### Scenario: Same name in two packages
- **WHEN** two packages each declare `TestParse`
- **THEN** each result belongs to the file of its own package

### Requirement: A run by the coordinator
A complete run of the Board's configured command that the coordinator started SHALL be recorded for its commit like a manual run, with the same rules for an older commit. A run with another command SHALL NOT be recorded.

#### Scenario: Board after the answer
- **WHEN** the coordinator has run the configured command and answered with the numbers
- **THEN** the Board shows that run with the same numbers
