## ADDED Requirements

### Requirement: Skipped tests by name
Where the interface asks the person to confirm skipped tests, and in the Checks tab, it SHALL list them by name, new ones apart from those the target skips too.

#### Scenario: Known skips
- **WHEN** a Ready Task skips 31 tests as the target does
- **THEN** it reads as passed with 31 skipped as on the target, and the list opens on demand

## MODIFIED Requirements

### Requirement: Revert falsification evidence in Checks tab
When revert falsification ran for a Task, the Checks tab SHALL show its outcome, a reference-only label, Task-scoped case verdicts, and a collapsible full case list. When it is off or was skipped, nothing is shown.

#### Scenario: Inspecting revert falsification results
- **WHEN** a Task has revert falsification results
- **THEN** the Checks tab displays the outcome, reference-only label, Task-scoped case verdicts, and a toggle to expand the full case list

#### Scenario: Turned off
- **WHEN** automatic falsification is off
- **THEN** the Checks tab has no section for it
