## ADDED Requirements

### Requirement: Own features of a Ready Task
The entry of a Ready Task SHALL name only the features the Task names, or what it touches if it names none.

#### Scenario: Shared script
- **WHEN** three Ready Tasks changed the same script
- **THEN** each entry names one feature

## MODIFIED Requirements

### Requirement: Working
Working SHALL include declared or observed features of Tasks working, in review, Ready or merging. The scene distinguishes declared and observed scope and whether a worker turn, integration, exact review turn or Merge is executing. Ready Tasks and stalled or approval-blocked reviews are not executing.

#### Scenario: Queued review
- **WHEN** the coordinator is running another turn
- **THEN** the linked waiting review still contributes to Working without claiming execution

#### Scenario: Waiting for the Merge
- **WHEN** three Tasks are Ready
- **THEN** their features are in Working and not in Planned or Merged
