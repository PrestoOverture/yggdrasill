## ADDED Requirements

### Requirement: Passes without proof in the overview
The overview and a branch line SHALL count samples that passed without independent proof as passed, not as unverified. That the proof is missing stays in the feature's and the sample's own detail, and proven samples are counted on their own.

#### Scenario: No hidden acceptance
- **WHEN** sixteen samples of a branch pass and none has independent proof
- **THEN** the line says that sixteen passed

### Requirement: Deferred features in the overview
Features that were put off SHALL be counted as deferred in the overview and not as untested, so that its counts add up to the features on the map.

#### Scenario: One of nine put off
- **WHEN** eight features are merged and one is deferred
- **THEN** the overview names eight and one, and nothing is called untested
