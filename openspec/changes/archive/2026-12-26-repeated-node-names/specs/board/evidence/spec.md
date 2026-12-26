## ADDED Requirements

### Requirement: Repeated names with one outcome
When several files declare a full name, there are as many Node results of that name as declarations, and all ended the same way, the server SHALL give each file its share. It leaves out what it can’t assign: durations, and messages that differ.

#### Scenario: Both pass
- **WHEN** two files each declare “starts empty” and both results passed
- **THEN** samples linked to either file show a pass

### Requirement: Results that can’t be tied to a file
A run SHALL keep and count named results without a file, with the files that could own them, and SHALL NOT use them as evidence. The Board reports a problem that names them when one failed or when a linked sample could be one of them. That sample is untested with its own reason.

#### Scenario: One of two fails
- **WHEN** a name in two files has one pass and one failure
- **THEN** a sample linked to either file says that its result can’t be told apart, and the Board names the test and both files

#### Scenario: Nothing affected
- **WHEN** results without a file all passed and no linked sample could be one of them
- **THEN** no problem appears

## MODIFIED Requirements

### Requirement: Results without a file name
When a Node report names no file for a result, the server SHALL look for it among the test sources under the test directory: first by the test’s full name, then by its enclosing suites or tests from the inside out. The first name found decides. If exactly one file declares it, the result belongs to that file. Otherwise it is counted but stays unidentified, unless all results of that name ended the same way.

#### Scenario: Unique name
- **WHEN** Node reports a passing test without a file and one test file declares that name
- **THEN** a sample bound to that file and name shows the result

#### Scenario: Same name twice
- **WHEN** two test files declare the same full name and only one of the results passed
- **THEN** neither file gets a result

### Requirement: Recorded runs
A manual run whose command finishes SHALL be recorded with its start time, commit, exit status and named test results, also when tests fail. A run without a fresh report records the problem and no results. Results that can’t be matched or identified don’t make a run that exited zero a failed one.

#### Scenario: Failing tests
- **WHEN** the command exits nonzero and writes a fresh report with one failed case
- **THEN** the run keeps the exit status and the failed result

#### Scenario: Passing but unmatched
- **WHEN** the command exits zero and no result matches a sample
- **THEN** the Board shows the report problem and doesn’t say that the run failed

### Requirement: Latest public result
For ordinary public evidence the Board SHALL use the latest run and distinguish no binding, no run, no matching result, a result that can’t be tied to a file and a skipped test as reasons for Untested.

#### Scenario: Test absent
- **WHEN** an earlier run passed but the latest report omits the bound case
- **THEN** the sample is untested with the missing-result reason
