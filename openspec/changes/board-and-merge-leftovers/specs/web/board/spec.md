## ADDED Requirements

### Requirement: Unmapped files
The `Unmapped` entry of the More menu SHALL be named as a number of files. Choosing it dims no feature and lists the files that belong to no feature in the rail, with the number of those not shown.

#### Scenario: One unmapped file
- **WHEN** one tracked file belongs to no feature and the person chooses the entry
- **THEN** the rail names that file and every feature keeps its full prominence

### Requirement: Unverified passes of a branch
A branch's status line SHALL give the number of its samples that passed without proof whenever there are any, also when none of its samples is verified.

#### Scenario: Nothing verified
- **WHEN** a branch has three passing samples and none is verified
- **THEN** its line says that three are unverified
