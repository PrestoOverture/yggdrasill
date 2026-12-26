# Spec Delta

## MODIFIED Requirements

### Requirement: Report validation
Board and integration runs SHALL assess JUnit separately from command success. Missing includes unchanged output, empty includes blank reports and zero cases, and invalid covers unreadable or malformed reports. Unmatched means the Board has at least one bound test, cases exist and none match a binding. Without any binding the results are kept and no problem is reported.

#### Scenario: Old report
- **WHEN** a command exits successfully without updating an existing report
- **THEN** the report is missing and its old results are ignored

#### Scenario: Nothing linked yet
- **WHEN** the first Task's tests pass before any test is linked on the Board
- **THEN** no report problem appears and the tests are listed as unbound
