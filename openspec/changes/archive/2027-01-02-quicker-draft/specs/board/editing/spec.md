## MODIFIED Requirements

### Requirement: Draft guidance
The draft instructions SHALL request 5–12 user-visible features in 3–6 branches, each with a few samples in plain words that together cover the existing tests, content in the Board language, an outline of all branches and features with the test command as the first write, then a run of the tests, then one write per branch that binds the tests by the groups of that run. They ask for obsolete entries to be removed and unrelated files to be excluded from coverage.

#### Scenario: Gaps in tooling
- **WHEN** unmapped files support development only
- **THEN** the draft instructions direct the agent to exclude them from coverage

#### Scenario: First minute
- **WHEN** the coordinator has seen the README and the list of tests of a project without a Board
- **THEN** the instructions ask for the outline now, before the details of any branch

#### Scenario: No run
- **WHEN** the tests can't run or write no report
- **THEN** the instructions ask for the groups to be taken from the test files

## ADDED Requirements

### Requirement: Overview without a Board
Reading the Board of a project that has none SHALL return revision zero and an overview of the repository in at most 9,000 bytes: the start of its README, its tracked files, its test files and the test script or runner that the build configuration names.

#### Scenario: Large repository
- **WHEN** a project without a Board has 20,000 tracked files
- **THEN** the overview names folders with counts and stays within its limit

#### Scenario: Untracked file
- **WHEN** the checkout holds a file that Git doesn't track
- **THEN** the overview doesn't name it

### Requirement: Replies to Board writes
The reply to a Board write SHALL give the revision, what was applied, the identities the server created and what the agent has to act on, without repeating the texts it was sent.

#### Scenario: Whole branch
- **WHEN** an agent writes nine features with sixty samples in one call
- **THEN** the reply stays under 9,000 bytes and has the counts of each group
