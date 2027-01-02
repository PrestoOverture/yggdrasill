## ADDED Requirements

### Requirement: Waiting for a draft
While the coordinator drafts a Board, the Board SHALL say what comes: first the outline, then each branch with its tests. It doesn't ask for a test command in this time and calls no feature without samples "not tested".

#### Scenario: Nothing there yet
- **WHEN** the person has clicked "Draft the Board" and no feature exists
- **THEN** the page says that the outline comes after about a minute

### Requirement: Number of features
The Board's header SHALL show how many features the Board has.

#### Scenario: Existing project
- **WHEN** nine features are drafted and no Task exists
- **THEN** the header says nine features beside the counts of work, which are zero

### Requirement: Not tested in the menu
"Not tested" in the More menu SHALL count and highlight exactly the features whose state is not tested.

#### Scenario: Passed with skips
- **WHEN** a feature passed and one of its samples has only skipped tests
- **THEN** it isn't among the features that are not tested

### Requirement: Examples over several lines
Behaviours and samples SHALL keep their line breaks and spaces, in a fixed-width font when they have more than one line.

#### Scenario: Agreed table
- **WHEN** a behaviour holds the sample output of a table
- **THEN** its lines stand below each other as they were agreed

### Requirement: Feature beside an open Task
A click on a feature SHALL show that feature in the rail, also while a Task is open there.

#### Scenario: Task panel open
- **WHEN** a Task is open beside the Board and the person clicks a feature
- **THEN** the rail shows the feature
