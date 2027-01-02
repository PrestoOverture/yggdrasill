## ADDED Requirements

### Requirement: Skipped tests against the target
When a candidate's check skips tests, the server SHALL compare them by file, name and number with a confined run of the target commit with the same command, directory and setup. It uses a stored result of that commit or runs it once. New skips are tests that ran there and are now skipped, tests that are missing while the number of skips rose, and new tests that are skipped. Without a comparison the record says why.

#### Scenario: Optional package missing
- **WHEN** the candidate skips the same 31 tests as the target
- **THEN** the check has no new skips

#### Scenario: Silenced test
- **WHEN** a Task marks a failing test as skipped
- **THEN** the check names it as newly skipped

#### Scenario: Target can't be run
- **WHEN** the run of the target times out
- **THEN** the check says that the skips couldn't be compared

### Requirement: Clean check
A check SHALL count as clean when it passed fully, or when it is partial, at least one test passed and every skip is known from the target. Dependent Tasks, lines, remembered clicks, carried approvals and the interface all use this rule. A stored partial check without a comparison isn't clean.

#### Scenario: Known skips
- **WHEN** 531 tests pass and 31 are skipped as on the target
- **THEN** the check is clean
