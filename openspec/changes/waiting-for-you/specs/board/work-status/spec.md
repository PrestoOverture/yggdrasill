# Spec Delta

## ADDED Requirements

### Requirement: Work without a feature
The scene SHALL list working, reviewing, merging, queued and dependency-waiting Tasks that name no feature and touch none, with their state. The filter counts stay counts of features.

#### Scenario: README work
- **WHEN** two workers change only the README and no feature is declared
- **THEN** the scene lists both Tasks as running

### Requirement: Finished without Task history
A feature SHALL also count as Merged when every agreed sample is bound and passes in a clean, successful run on the current commit, even if no recorded Task delivered it. At least one agreed sample is needed, and partial scope rules it out.

#### Scenario: Fresh clone
- **WHEN** a teammate opens a clone of a finished project and runs the tests
- **THEN** the features whose agreed samples pass are Merged and not Planned

#### Scenario: Local edits
- **WHEN** the same tests pass with uncommitted changes in the checkout
- **THEN** that run doesn't make a feature Merged

## MODIFIED Requirements

### Requirement: Planned
Planned SHALL include declared upcoming work and agreed non-deferred scope that isn't Merged. Explicit partial scope always stays Planned, including after a passing candidate.

#### Scenario: Undispatched phase
- **WHEN** a planned feature has no Task
- **THEN** it still appears in Planned
