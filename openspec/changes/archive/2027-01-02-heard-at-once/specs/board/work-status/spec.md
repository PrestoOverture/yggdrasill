## MODIFIED Requirements

### Requirement: Planned
Planned SHALL include declared upcoming work and agreed non-deferred scope that is neither Merged nor being worked on. Explicit partial scope always stays Planned, including after a passing candidate.

#### Scenario: Undispatched phase
- **WHEN** a planned feature has no Task
- **THEN** it still appears in Planned

#### Scenario: Two running Tasks
- **WHEN** both features of a project are being worked on
- **THEN** Working counts two and Planned none
