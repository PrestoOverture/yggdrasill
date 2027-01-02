# tasks/checks Specification

## Purpose

Defines what runs on an integration candidate, how reports count, when repair is attempted and what a person authorizes by running a host check.

## Requirements

### Requirement: Pinned command
Automatic checks SHALL use the command, working directory, timeout, report path and bindings pinned from the target branch's Board snapshot. The directory defaults to the checkout root and must resolve inside it. Each phase defaults to 900 seconds. No command means checks unavailable. Task checks run independently of manual Board runs.

#### Scenario: Later Board edit
- **WHEN** the person changes the command after the candidate was built
- **THEN** a check of that candidate still uses the pinned settings

### Requirement: Confined execution
Automatic setup and tests SHALL require macOS confinement and expose YGG_CONFINED=1. Writes are confined to the integration worktree, scratch and /dev/null, protecting Git metadata, other checkouts, server data and the scratch marker. Denials for private data, home credentials and container engines are the ones Task workers get. The runner does not inherit the worker's adapter state or Git safeguards.

#### Scenario: Sandbox unavailable
- **WHEN** a configured check cannot launch under confinement
- **THEN** the check reports an error without falling back to host execution

### Requirement: Phase networks
Confined setup SHALL permit outbound network access. The test phase and package manager version lookup SHALL deny off-host outbound connections while allowing local Unix sockets and addresses of this host, except container engine endpoints. Version lookup also denies writes.

#### Scenario: Registry access
- **WHEN** a test tries an off-host connection that worked during installation
- **THEN** the sandbox denies it

#### Scenario: Local service
- **WHEN** a test connects to a loopback server that is not a container engine
- **THEN** the connection succeeds

### Requirement: Dependency setup
Before a configured test the server SHALL select the first recognized regular lockfile committed in the resolved check directory. Bun text or binary locks take priority over npm package-lock and then pnpm. It uses frozen Bun or pnpm installation or npm ci, with lifecycle scripts disabled and scratch caches. With no recognized lock it skips setup. Attempt evidence reports command flags, duration, outcome and available exit code.

#### Scenario: Only a Yarn lock
- **WHEN** a candidate has only yarn.lock in the check directory
- **THEN** the command runs without dependency setup

### Requirement: Reusing installs
Only a successful confined cold install with verifiable inputs and outputs SHALL populate the server cache, before testing. Reuse requires matching lock and manifest contents, platform, architecture, manager identity and version, install command, directory and relevant environment. Each run gets separate copies. Unverifiable or scratch-bound layouts, corruption or cloning errors fall back to installation. Evidence distinguishes warm, cold and fallback with a reason.

#### Scenario: Test edits dependencies
- **WHEN** a test modifies its restored dependencies
- **THEN** later runs still receive the original install

### Requirement: Cache limits
The server SHALL retain at most three installs per project, evicting least recently used entries. Insufficient space on the cache or checkout volume clears the shared cache and bypasses reuse. The minimum defaults to 10 GiB.

#### Scenario: Fourth install
- **WHEN** a project caches a fourth distinct install
- **THEN** the least recently used one is removed

### Requirement: Fresh test evidence
The server SHALL expose the configured report or a scratch path through YGG_JUNIT_PATH and check file identity and modification stamps from the start of testing. It counts individual cases independently of suite totals and Board matches, preserving report order, failures and errors by candidate, attempt and execution boundary. Missing, empty, invalid or unmatched reports carry a diagnostic.

#### Scenario: Installer wrote a report
- **WHEN** the test command leaves the setup report unchanged
- **THEN** the old cases do not count

### Requirement: Check result
A zero exit with no reported failures SHALL pass even without a usable report, except that skipped cases make it partial. Fresh failing cases fail the check even on zero exit. Failures include assertion and execution errors. A timeout, launch error or nonzero exit without failing cases is a runner failure. Setup failure stops before testing.

#### Scenario: Skipped tests
- **WHEN** the command exits zero with two skips and no failures
- **THEN** the check is partial with a skipped count of two

### Requirement: Check failure handling
The server SHALL retain each failed check snapshot on its failure card, available in Task detail and coordinator Task reads, with diagnostics and any redacted output tail. Test failures and setup failures with changed dependency files qualify for the integration repair turn. Other setup and runner failures interrupt the Task without using that turn.

#### Scenario: Unchanged dependencies
- **WHEN** setup fails and the candidate changed no recognized dependency files
- **THEN** the Task pauses with its repair opportunity intact

### Requirement: Host authorization
Only a person's authenticated request for the exact Ready candidate SHALL authorize one host check. A stale candidate, queued follow-up, busy or ineligible Task or duplicate run is refused with guidance. While running, Merge, retest, discard and follow-ups are refused. Coordinator and worker tools cannot grant this exception.

#### Scenario: Second request
- **WHEN** a host check is running and the person requests another
- **THEN** the server returns 409 and keeps the first running

### Requirement: Host execution
A configured host check SHALL use a disposable detached copy of the selected commit with independent Git storage. It uses pinned setup and test settings, scratch caches, a filtered environment and the same report rules. It omits the confined marker and runs with ordinary host filesystem and network access. Browser opening is disabled by environment only. Stored host diagnostics omit command output.

#### Scenario: No command
- **WHEN** a person requests a host check for unavailable confined checks
- **THEN** the result explains that no test ran

### Requirement: Host result
The server SHALL keep the latest matching host result separate from confined evidence and append a new card only for the still-current Ready candidate. Failure leaves it Ready without automatic repair. Restart clears interrupted runs, cleans temporary checkouts and retains earlier completed evidence. Retrying requires a new request.

#### Scenario: Failed host test
- **WHEN** a host test fails after a partial confined check
- **THEN** the Task stays Ready with both outcomes and retry guidance

### Requirement: Private data in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the contents and metadata of server data, acceptance storage and coordinator scratch, including resolved aliases at launch.

#### Scenario: Hidden acceptance test
- **WHEN** candidate code tries to read a file of a stored acceptance package during a check
- **THEN** the read is denied

### Requirement: Credentials in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the contents of the same home credential paths that are denied to Task workers. An unreadable package manager configuration in the home directory MUST NOT by itself fail an install from a public registry.

#### Scenario: Package manager hook
- **WHEN** a repository's package manager hook tries to read an SSH key during setup
- **THEN** the read is denied

#### Scenario: Personal registry settings
- **WHEN** the home directory has a .npmrc and the candidate needs only public packages
- **THEN** setup installs them

### Requirement: Container engines in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the same container engine endpoints as Task workers.

#### Scenario: Docker during a test
- **WHEN** a candidate's test tries to list containers while Docker is running
- **THEN** it cannot connect

### Requirement: Several test reports
A check SHALL also read every report that the test command writes into a folder it is given for that, as one result. Paths in a report resolve from the package it names, so that two packages with the same file names stay apart. A single report works as before.

#### Scenario: Backend and frontend
- **WHEN** a command tests two packages and writes one report for each
- **THEN** the cases of both count and can be bound to their own files

#### Scenario: One report missing
- **WHEN** one of the two packages exits with an error before it writes its report
- **THEN** the check fails, and the cases of the other are kept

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

### Requirement: Skipped tests against the target
When a candidate's check skips tests, the server SHALL compare them by file, name and number with a confined run of the target commit with the same command, directory and setup. It uses a stored result of that commit or runs it once. New skips are tests that ran there and are now skipped, tests that are missing while the number of skips rose, and new tests that are skipped. Without a comparison the record says why.

#### Scenario: Optional package missing
- **WHEN** the candidate skips the same 31 tests as the target
- **THEN** the check has no new skips

#### Scenario: Silenced test
- **WHEN** a Task marks a failing test as skipped
- **THEN** the check names it as newly skipped

#### Scenario: Target can't be run
- **WHEN** the run of the target times out
- **THEN** the check says that the skips couldn't be compared

### Requirement: Clean check
A check SHALL count as clean when it passed fully, or when it is partial, at least one test passed and every skip is known from the target. Dependent Tasks, lines, remembered clicks, carried approvals and the interface all use this rule. A stored partial check without a comparison isn't clean.

#### Scenario: Known skips
- **WHEN** 531 tests pass and 31 are skipped as on the target
- **THEN** the check is clean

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

### Requirement: Why a test was skipped
Where a report says why a test was skipped, the Task's list of skipped tests and the tests behind a Board sample SHALL show the first line of it, at most 200 characters, with known secrets redacted wherever the report's other text is. Tests that passed or are gone carry no reason.

#### Scenario: Missing dependency
- **WHEN** a report skips a test because a library can't be imported
- **THEN** the skipped test says so in one line, before and after the Merge

### Requirement: Installed package manager
Dependency setup and the test command SHALL use the package manager that is installed, also if the project names another version of it. It doesn't download the named one, and the frozen lockfile still decides what is installed.

#### Scenario: Older pnpm
- **WHEN** a project names pnpm 10.33.2 and the computer has 9.0.0
- **THEN** the packages are installed from the lockfile with 9.0.0 and the tests run

### Requirement: Python packages from a lockfile
For a check directory with a committed `uv.lock` and no lockfile of a JavaScript package manager, the server SHALL install the locked packages before the tests: first with network the wheels alone and the project's build requirements, then without network the project itself. Project code and source distributions never run while the network is open. A host check installs the same way in its own scratch, without a sandbox: there only uv's offline mode holds.

#### Scenario: Library with dependencies
- **WHEN** a candidate of a project with `uv.lock` is checked and its tests import the project and a dependency
- **THEN** both are there and the tests run without network

#### Scenario: uv too old or no matching Python
- **WHEN** uv is older than 0.8.15, or no installed Python matches what the project asks for
- **THEN** the setup fails and says so, and no Python is downloaded

#### Scenario: Only a source distribution
- **WHEN** a locked package has no wheel for this computer
- **THEN** the setup fails and names that package

### Requirement: Environment of Python tests
The test command SHALL run with the environment made for this check first in its path, and uv SHALL neither sync it nor use the network. The person's own environments are never used.

#### Scenario: Plain pytest
- **WHEN** the command is `pytest` and another pytest is installed on the computer
- **THEN** the one from the lockfile runs

### Requirement: Reusing Python packages
A store of packages SHALL be reused only if it was filled before any project code ran, for the same lockfile, platform, Python and uv version.

#### Scenario: Next candidate
- **WHEN** a second candidate changes only code
- **THEN** its packages are installed without a download
