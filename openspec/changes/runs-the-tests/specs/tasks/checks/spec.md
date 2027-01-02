## ADDED Requirements

### Requirement: Dependencies of Go modules
When the check directory has no recognized JavaScript lockfile, a committed regular `go.mod` and `go.sum` and no vendored modules, the setup phase SHALL fetch and verify the modules before the offline test phase, without running their code. The test phase reads them from scratch storage and can't change them for later runs. A failed fetch is a setup failure, and changed module files count as changed dependencies.

#### Scenario: New library
- **WHEN** a Task adds a Go module that this Mac has never fetched
- **THEN** its check downloads the module in the setup phase and the tests run without a network

#### Scenario: Module that doesn't exist
- **WHEN** `go.mod` names a version that can't be fetched
- **THEN** the setup fails with that reason and the worker gets the repair turn

### Requirement: Reports of go test
The server SHALL read the event stream of `go test -json` as a test report wherever it reads JUnit, with the same rules for freshness, limits and failures. Tests, subtests and skips become named cases with their messages; a test with subtests counts as one of its own only where it has more to say than they do. A package that fails to build or exits outside a test is a failure.

#### Scenario: Build failure
- **WHEN** one package doesn't compile and the tests of another pass
- **THEN** the check fails and names the package

#### Scenario: Subtests
- **WHEN** a test has three subtests and one fails
- **THEN** the failure is counted once, at the subtest, with its message
