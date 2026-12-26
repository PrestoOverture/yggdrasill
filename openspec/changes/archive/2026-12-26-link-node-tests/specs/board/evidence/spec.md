## ADDED Requirements

### Requirement: Results without a file name
When a Node report names no file for a result, the server SHALL look for it among the test sources under the test directory: first by the test’s full name, then by its enclosing suites or tests from the inside out. The first name found decides. If exactly one file declares it, the result belongs to that file. Otherwise the result is counted but stays unidentified, and an unmatched report says so.

#### Scenario: Unique name
- **WHEN** Node reports a passing test without a file and one test file declares that name
- **THEN** a sample bound to that file and name shows the result

#### Scenario: Same name twice
- **WHEN** two test files declare the same full name
- **THEN** neither gets the result, and the report problem explains that the name is in more than one file

### Requirement: Node results outside a suite
The server SHALL count and identify Node tests that are not inside a suite under their own title, and subtests under their parent’s title.

#### Scenario: Top-level test
- **WHEN** a Node report has one passing test outside any suite
- **THEN** the run has one result, named by the test’s title alone

## MODIFIED Requirements

### Requirement: Failure kinds
The Board SHALL distinguish assertion failures from test errors. An error wins when a JUnit case reports both. In Bun reports only failures explicitly marked as assertion errors count as assertions. In Node reports only failures caused by an assertion error do; load failures, hooks, timeouts and other exceptions are errors. A failing Node test marked `todo` counts as skipped, because it doesn’t fail Node’s run.

#### Scenario: Error after failure
- **WHEN** a case has both an assertion failure and an error
- **THEN** the case fails with the error classification

#### Scenario: Node exception
- **WHEN** a Node test throws a TypeError
- **THEN** the case fails with the error classification

#### Scenario: Node todo
- **WHEN** a Node test marked `todo` fails and the command exits zero
- **THEN** the case is skipped and no failure is counted
