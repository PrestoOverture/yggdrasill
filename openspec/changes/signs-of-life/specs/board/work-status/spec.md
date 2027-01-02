## MODIFIED Requirements

### Requirement: Working
Working SHALL include declared or observed features of Tasks working, in review or merging. A Task that is Ready doesn't put a feature in Working, also not through the changes in its checkout. The scene distinguishes declared and observed scope and whether a worker turn, integration, exact review turn or Merge is executing. Stalled or approval-blocked reviews are not executing.

#### Scenario: Queued review
- **WHEN** the coordinator is running another turn
- **THEN** the linked waiting review still contributes to Working without claiming execution

#### Scenario: Waiting for the click
- **WHEN** the only open Task of two features is Ready
- **THEN** Working counts neither of them, and both show the Ready Task
