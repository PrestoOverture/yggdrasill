## ADDED Requirements

### Requirement: Results of a group
A sample that covers a group SHALL take a failure if any of its tests failed, otherwise a pass if any passed, and give the numbers of passed, failed and skipped tests. Each test counts for one sample only: an exact binding first, then the longest prefix, the suite, the file. A result that may belong to the group but can't be tied to its file leaves the group untested. A group gets no independent proof.

#### Scenario: One of 42 fails
- **WHEN** one test of a group of 42 fails
- **THEN** the sample is failed and names that test

#### Scenario: Hidden case for a group
- **WHEN** a hidden acceptance case passes for a sample that covers a group
- **THEN** the sample isn't verified

### Requirement: Classes of a report
The Board SHALL keep tests of the same name in different classes of a file apart. Where a report doesn't tell them apart, the worst result counts.

#### Scenario: Two pytest classes
- **WHEN** `TestA.test_x` fails and `TestB.test_x` passes in the same file
- **THEN** no sample for `TestA` shows a pass

## MODIFIED Requirements

### Requirement: Feature status
A feature SHALL take its worst sample status in descending order of failed, stale, untested, passed without verification and verified. A sample whose tests were only skipped doesn't lower a feature in which another sample passed; the skips are counted beside the state. Deferred features stay neutral. Task trouble alone SHALL NOT turn a feature red.

#### Scenario: Mixed evidence
- **WHEN** a feature has one verified sample and one sample without a test
- **THEN** the feature is untested

#### Scenario: Optional packages missing
- **WHEN** 98 tests of a feature pass and 3 are skipped
- **THEN** the feature is passed, with 3 skipped beside it

#### Scenario: Only skips
- **WHEN** all tests of a feature were skipped
- **THEN** the feature is untested and says that they were skipped
