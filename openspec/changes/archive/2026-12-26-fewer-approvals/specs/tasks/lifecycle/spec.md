# Spec Delta

## MODIFIED Requirements

### Requirement: Additional Tasks
In a turn the person started, the coordinator SHALL create Tasks without a confirmation. In a wake, after two Tasks in any contributing request chain, the server asks before creating another. A repeated identical proposal under the same primary request reuses its open confirmation. Acceptance creates the Task after revalidation. Declining creates none. Both decisions queue the result for the coordinator.

#### Scenario: Agreed plan
- **WHEN** the person answers a plan of four Tasks with "go"
- **THEN** all four are created and nothing more is asked

#### Scenario: No decision
- **WHEN** the person answers the confirmation with unrecognized text
- **THEN** the server rejects the answer and leaves the question open
