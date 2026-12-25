# Spec Delta

## MODIFIED Requirements

### Requirement: Candidate evidence
For Merged the server SHALL accept a qualifying hidden proof on that candidate, or its clean, successful promoted confined run when every agreed sample of the feature is bound and passes there. Agreed samples are those marked as intent or decided by a human, and at least one is needed. When a binding records a test body, it must match the candidate for the public pass to count.

#### Scenario: Later binding
- **WHEN** a feature gains a binding to a test body different from the one on the landed candidate
- **THEN** that pass cannot establish completion

#### Scenario: Unrelated passing test
- **WHEN** the only passing bound test on a touched feature belongs to an inferred sample
- **THEN** the feature is Touched and not Merged

#### Scenario: Agreed behaviour still missing
- **WHEN** one agreed sample passes on the landed candidate and another has no test
- **THEN** the feature is not Merged and planned scope stays Planned
