## ADDED Requirements

### Requirement: Review during a usage limit
While the coordinator's quota error with a known reset time stands, a candidate in review or ready for review SHALL wait in review, also across a restart. After that time the coordinator reviews the same candidate and attempt. The person can still merge it without a review after confirming.

#### Scenario: Limit during a review
- **WHEN** a review turn ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator reviews the same candidate, and the Task was never marked not reviewed

#### Scenario: Unknown reset
- **WHEN** a review turn ends in a usage limit without a reset time
- **THEN** the candidate goes to Ready as not reviewed

## MODIFIED Requirements

### Requirement: Lost review
Undelivered reviews SHALL wait through coordinator startup or restart recovery. Missing, lost, interrupted or failed coordinators release checked work with an unreviewed reason, except while a usage limit with a known reset time stands. Unresolved acceptance failure takes precedence as a concern with a failure count. Restart can resume a pending verdict and control on the exact checked attempt.

#### Scenario: Delivered review interrupted
- **WHEN** the server restarts during a review without a verdict
- **THEN** the checked candidate can reach Ready without a second worker turn
