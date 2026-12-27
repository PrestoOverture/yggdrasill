## MODIFIED Requirements

### Requirement: Review during a usage limit
While the coordinator's quota error with a known reset time stands, a candidate in review or ready for review SHALL wait in review, also across a restart. After that time the coordinator reviews the same candidate and attempt. If the person chooses another coordinator before that, the new one reviews them at once. The person can still merge it without a review after confirming.

#### Scenario: Limit during a review
- **WHEN** a review turn ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator reviews the same candidate, and the Task was never marked not reviewed

#### Scenario: Unknown reset
- **WHEN** a review turn ends in a usage limit without a reset time
- **THEN** the candidate goes to Ready as not reviewed

#### Scenario: Another choice while it waits
- **WHEN** a review waits for the reset time and the person chooses another model without sending a message
- **THEN** the new coordinator reviews the same candidate, and the Task was never marked not reviewed
