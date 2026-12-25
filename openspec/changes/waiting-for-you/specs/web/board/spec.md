# Spec Delta

## ADDED Requirements

### Requirement: Work without a feature in the rail
The L0 rail SHALL list running and waiting Tasks that name no feature next to the active features, each opening its Task.

#### Scenario: Only README work runs
- **WHEN** two Tasks without a feature are running and nothing waits for the person
- **THEN** the rail says "No decisions pending" and lists both Tasks as running

### Requirement: Verified filter
The Board header SHALL offer the Verified filter only while the project has independent proof or a hidden acceptance package.

#### Scenario: Project without hidden acceptance
- **WHEN** ten features pass and nobody set up hidden acceptance
- **THEN** no "Verified 0" stands beside them
