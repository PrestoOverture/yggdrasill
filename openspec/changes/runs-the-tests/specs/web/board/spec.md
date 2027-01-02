## ADDED Requirements

### Requirement: Numbers of a run add up
Where the Board shows the numbers of a run, they SHALL add up without an explanation: the tests of the run, and of these the ones not linked to a feature. A count of merged features says "features", and it doesn't stand where a count of merged Tasks is expected.

#### Scenario: Tests without a feature
- **WHEN** a run has 250 passing tests of which 27 aren't linked
- **THEN** the Board says 250 passed and 27 not linked, and no other total stands beside them

### Requirement: Coordinator's activity once on the Board
While the bar above the Board's composer shows what the coordinator does, the rail SHALL NOT repeat it.

#### Scenario: Board being drafted
- **WHEN** the coordinator drafts the Board
- **THEN** its activity and Stop stand in the bar, and the rail shows only what needs attention

### Requirement: Not run yet
While the project has no recorded run, a feature or sample that has tests SHALL say that they haven't run yet, and not that it is untested. The same holds for the counts in branches, the overview and the rail.

#### Scenario: Board just drafted
- **WHEN** a draft has linked tests to nine features and nothing has run
- **THEN** no feature reads "not tested", and the Board says that the tests haven't run yet
