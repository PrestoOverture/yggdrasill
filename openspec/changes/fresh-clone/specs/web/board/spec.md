## ADDED Requirements

### Requirement: Why the tests didn't run
When the last run has no results, the rail SHALL show its reason once, with the request to the coordinator to repair it.

#### Scenario: Package manager refused
- **WHEN** the run ended because the package manager refused the project
- **THEN** the rail shows that line of the output

### Requirement: No requests during a draft
While the coordinator drafts the Board, the Board SHALL NOT offer to run or bind tests and SHALL NOT list features as not run or not tested.

#### Scenario: First branch written
- **WHEN** three of ten features have their samples and the draft goes on
- **THEN** the rail says that the draft goes on and names nothing to do
