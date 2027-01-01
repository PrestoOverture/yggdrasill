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

## MODIFIED Requirements

### Requirement: Branch counts
The live branch line SHALL give the total feature count, nonzero failed, stale and untested counts in that order, then the number of samples that passed, proven or not, and the number of proven samples if there are any. Older standalone views without command information keep legacy pass labels and sample totals.

#### Scenario: Mixed feature
- **WHEN** one feature has a verified sample and an untested sample
- **THEN** that feature contributes to Untested, and the line counts one passed and one verified sample
