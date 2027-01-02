## MODIFIED Requirements

### Requirement: Working
Working SHALL include declared or observed features of Tasks working, in review or merging. A Task that is Ready doesn't put a feature in Working, also not through the changes in its checkout. The scene distinguishes declared and observed scope and whether a worker turn, integration, exact review turn or Merge is executing. Stalled or approval-blocked reviews are not executing.

#### Scenario: Queued review
- **WHEN** the coordinator is running another turn
- **THEN** the linked waiting review still contributes to Working without claiming execution

#### Scenario: Waiting for the click
- **WHEN** the only open Task of two features is Ready
- **THEN** Working counts neither of them, and both show the Ready Task

### Requirement: Planned
Planned SHALL include declared upcoming work and agreed non-deferred scope that is neither Merged, being worked on nor waiting for its Merge in a Ready Task. Explicit partial scope always stays Planned, including after a passing candidate.

#### Scenario: Undispatched phase
- **WHEN** a planned feature has no Task
- **THEN** it still appears in Planned

#### Scenario: Two running Tasks
- **WHEN** both features of a project are being worked on
- **THEN** Working counts two and Planned none

#### Scenario: Built and not merged
- **WHEN** the only Task of a planned feature is Ready
- **THEN** the feature is in neither Working nor Planned
