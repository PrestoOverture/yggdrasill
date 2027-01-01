## MODIFIED Requirements

### Requirement: Merged and Touched
A landed candidate in HEAD history SHALL count a feature as Merged only with actual target-to-candidate path overlap outside Board metadata and either completion naming that candidate, qualifying candidate evidence, or its Task's own declaration of a feature that is complete by now. Partial scope rules out Merged. Other eligible overlaps are Touched.

#### Scenario: Scaffolding
- **WHEN** a candidate touches a planned feature with no qualifying evidence or completion
- **THEN** the scene lists the overlap as Touched only

#### Scenario: Two Tasks for one feature
- **WHEN** #2 builds a feature and #3, which also names it, extends it later
- **THEN** both are listed as merged for the feature
