## ADDED Requirements

### Requirement: Reports that can't all be read
Every failing case the server can read SHALL fail the check, whatever happens to other reports. When reports are left out because of a limit or can't be read, the check is not a pass and says what is missing.

#### Scenario: Unreadable entry beside a failure
- **WHEN** one entry can't be read and another report holds a failing case
- **THEN** the check fails and names the case

#### Scenario: Too many reports
- **WHEN** a command writes more reports than one check reads
- **THEN** the check isn't shown as passed

### Requirement: Reports of this run only
The server SHALL count only reports written into the folder it made for the run. A folder that was replaced or linked counts as unreadable, and one file counts once.

#### Scenario: Linked old results
- **WHEN** a command replaces the reports folder with a link to last week's results
- **THEN** none of them counts

### Requirement: Cases stay in their package
A case that a report assigns to a package SHALL only match files of that package. Without a match it is reported as unmatched.

#### Scenario: Deleted backend test
- **WHEN** a backend report names `a.test.ts` and only the frontend has such a file
- **THEN** the frontend's sample gets no result from it
