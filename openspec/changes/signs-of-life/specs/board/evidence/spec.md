## ADDED Requirements

### Requirement: Agreed behaviours of an open Task
While a Task that names a feature is not yet merged, cancelled or discarded, an agreed behaviour of that feature without a test SHALL NOT change the state or the counts of the feature, its branch or the overview, if the feature has other tests. The behaviour itself says that it is planned. Failures always count.

#### Scenario: Ready and not merged
- **WHEN** a feature has 40 passing tests and a Ready Task adds an agreed behaviour that has no test on the target yet
- **THEN** the feature stays passed and the behaviour reads as planned

#### Scenario: Nothing else to show
- **WHEN** a new feature has only agreed behaviours without a test
- **THEN** it stays without tests, as today
