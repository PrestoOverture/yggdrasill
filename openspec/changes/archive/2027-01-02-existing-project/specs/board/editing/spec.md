## ADDED Requirements

### Requirement: Groups of tests
A sample SHALL be able to cover a group instead of one test: a file, a suite or class in it, or the tests of a file or suite whose names start with a prefix that ends at a separator. A write returns how many tests each group caught. A prefix that ends inside a word or catches nothing is refused with the nearest groups.

#### Scenario: File without classes
- **WHEN** an agent covers the tests of `test/test_output.py` that start with `test_grid_`
- **THEN** the sample stands for all of them, and the write says how many there are

#### Scenario: Older Board
- **WHEN** a Board without groups is read
- **THEN** its bindings work as before

### Requirement: Unbound tests as groups
For agents the server SHALL list unbound tests as files, suites and common prefixes with their counts, instead of one by one.

#### Scenario: Hundreds of tests
- **WHEN** 549 tests in nine files are unbound
- **THEN** the agent sees groups with counts that together hold all of them

## MODIFIED Requirements

### Requirement: Draft request
Drafting SHALL be a message to the project's coordinator that carries an intent. The conversation shows one line, and the server adds the instructions: inspect the project and the existing Board, reuse identities, map user-visible features, cite relations, bind existing tests in groups and configure JUnit where supported. The request counts as the go-ahead for writing the Board. Adding a project doesn't start it.

#### Scenario: No reporter
- **WHEN** the project cannot produce JUnit
- **THEN** the draft instructions ask the agent to leave the command unset and explain why

#### Scenario: Stop
- **WHEN** the person presses Stop while the Board is drafted
- **THEN** the turn ends like any other, and the button can be used again

### Requirement: Draft guidance
The draft instructions SHALL request 5–12 user-visible features in 3–6 branches, each with a few samples in plain words that together cover the existing tests, content in the Board language and one write per branch. They ask for obsolete entries to be removed and unrelated files to be excluded from coverage.

#### Scenario: Gaps in tooling
- **WHEN** unmapped files support development only
- **THEN** the draft instructions direct the agent to exclude them from coverage
