## ADDED Requirements

### Requirement: Several test reports
A check SHALL also read every report that the test command writes into a folder it is given for that, as one result. Paths in a report resolve from the package it names, so that two packages with the same file names stay apart. A single report works as before.

#### Scenario: Backend and frontend
- **WHEN** a command tests two packages and writes one report for each
- **THEN** the cases of both count and can be bound to their own files

#### Scenario: One report missing
- **WHEN** one of the two packages exits with an error before it writes its report
- **THEN** the check fails, and the cases of the other are kept
