## ADDED Requirements

### Requirement: Counts beside a state
The line of a feature SHALL give its state and the numbers behind it: tests passed, failed and skipped, and behaviours without a test. A branch and the overview give their skipped tests too.

#### Scenario: Agreed behaviour without a test
- **WHEN** 98 tests of a feature pass and one agreed behaviour has no test
- **THEN** the line says not tested, one without a test and 98 passed
