# board/evidence Specification

## Purpose

Explains what a run proves, why a result may be missing or stale, and when a sample earns independent verification.

## Requirements

### Requirement: Manual test run
On a person’s request the server SHALL start a background run using the live Board’s command, working directory, timeout and bindings at launch. It supplies an absolute JUnit output path, temporary by default. A missing command SHALL prevent launch.

#### Scenario: Subdirectory
- **WHEN** the command runs in a package directory with a configured report location
- **THEN** the server resolves the configured path from the repository root

### Requirement: Shared repository history
Run history and the last seen snapshot SHALL be local to the repository and shared by its linked worktrees. A manual run started before a newer Merge run SHALL NOT displace it on finishing late.

#### Scenario: Delayed report
- **WHEN** a slow manual check completes after a later Merge report was recorded
- **THEN** the Merge report remains the latest run

### Requirement: Exclusive Board runs
Within a server, manual runs and Verify SHALL share one repository slot. While either runs, another such request returns 409 identifying the active operation. The scene disables Run tests and identifies a running Verify’s sample, HEAD and base.

#### Scenario: Verify in progress
- **WHEN** another worktree requests a manual run
- **THEN** the server identifies the existing Verify instead of starting a second run

### Requirement: Run context
A manual run SHALL record the starting commit and tracked changes and untracked files at launch, excluding Board metadata. If HEAD differs at completion the run SHALL be treated as dirty everywhere.

#### Scenario: Branch advances during tests
- **WHEN** HEAD changes before a passing report finishes
- **THEN** even a passing public sample outside the changed paths has a dirty-run reason

### Requirement: Recorded runs
A manual run whose command finishes SHALL be recorded with its start time, commit, exit status and named test results, also when tests fail. A run without a fresh report records the problem and no results. Results that can’t be matched or identified don’t make a run that exited zero a failed one.

#### Scenario: Failing tests
- **WHEN** the command exits nonzero and writes a fresh report with one failed case
- **THEN** the run keeps the exit status and the failed result

#### Scenario: Passing but unmatched
- **WHEN** the command exits zero and no result matches a sample
- **THEN** the Board shows the report problem and doesn’t say that the run failed

### Requirement: Timeout
On timeout the server SHALL stop the manual command and its process group on Unix, record the timeout without an exit code and retain usable results already written.

#### Scenario: Partial report
- **WHEN** a command writes a valid report with identifiable cases before hanging
- **THEN** the recorded run includes those results and the timeout

### Requirement: Report validation
Board and integration runs SHALL assess JUnit separately from command success. Missing includes unchanged output, empty includes blank reports and zero cases, and invalid covers unreadable or malformed reports. Unmatched means the Board has at least one bound test, cases exist and none match a binding. Without any binding the results are kept and no problem is reported.

#### Scenario: Old report
- **WHEN** a command exits successfully without updating an existing report
- **THEN** the report is missing and its old results are ignored

#### Scenario: Nothing linked yet
- **WHEN** the first Task's tests pass before any test is linked on the Board
- **THEN** no report problem appears and the tests are listed as unbound

### Requirement: Retained results
An unmatched report SHALL retain identifiable public cases. The live Board warning clears as soon as a binding matches a retained case, without rewriting the run.

#### Scenario: Bind after Merge
- **WHEN** an agent links a sample to a retained passing test
- **THEN** the Board evaluates the result without a new run

### Requirement: Test identity
The Board SHALL match public tests by repository file and full name, joining enclosing suites and title with ` > `. It resolves report paths from the test directory, then the project root, and can recover a missing path by a unique whole-segment suffix among bound files.

#### Scenario: Ambiguous suffix
- **WHEN** two bound files end in the same reported path and neither resolves directly
- **THEN** the server does not choose between them

### Requirement: Parameterised tests
For a parameterised binding the Board SHALL match expanded names against the template’s literal parts within the exact suite. Failure takes precedence over pass, then skip. Reported durations are summed.

#### Scenario: Mixed results
- **WHEN** two cases of the same template pass and a third fails
- **THEN** the sample reports failure with the failing case’s available detail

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

### Requirement: Check health
The live scene SHALL report missing configuration first, then a timeout or runner error, then a report problem. A nonzero manual exit without reported failures counts as a runner error. With no Board issue, the latest outstanding candidate or host issue can supply health.

#### Scenario: Two problems
- **WHEN** a manual run times out without a report
- **THEN** health reports the timeout and the run retains the missing-report explanation

### Requirement: Latest public result
For ordinary public evidence the Board SHALL use the latest run and distinguish no binding, no run, no matching result, a result that can’t be tied to a file and a skipped test as reasons for Untested.

#### Scenario: Test absent
- **WHEN** an earlier run passed but the latest report omits the bound case
- **THEN** the sample is untested with the missing-result reason

### Requirement: Public result freshness
For a stale public pass or older failure the Board SHALL list all applicable reasons in order. These are a changed bound body, a changed body or test file since the run, mapped code differences and uncommitted changes affecting the run. A matching failure on HEAD wins over staleness.

#### Scenario: Unchanged body
- **WHEN** another test in the same file changes in a later commit
- **THEN** the earlier pass is stale

### Requirement: Test body changes
The Board SHALL recognize literal JavaScript and TypeScript tests, including supported aliases and wrappers. It compares the arguments of ordinary tests and the whole declaration for parameterised tests, including inline case tables.

#### Scenario: Wrapper
- **WHEN** a bound test declared through a recognized wrapper changes its assertions
- **THEN** the earlier pass becomes stale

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

### Requirement: Failures without samples
A non-deferred feature without samples SHALL be untested unless it alone owns the path of a failing case on HEAD. Unmatched HEAD failures without such an owner are project-wide.

#### Scenario: Shared file
- **WHEN** a failing unbound test is under two features’ paths
- **THEN** neither feature inherits the failure

### Requirement: Unbound tests
The Board SHALL list unmatched public tests and suggest features by mapped path, matching test file or file suffix. A suggestion SHALL NOT bind a sample.

#### Scenario: Similar files
- **WHEN** a report has a possible file match but the test name does not match
- **THEN** the feature detail includes the unbound test and the sample gets no result from it

### Requirement: Merge evidence
On Merge the server SHALL use the landed candidate’s own confined attempt for Board results, including report problems. Host checks SHALL NOT supply this evidence.

#### Scenario: Host check after partial checks
- **WHEN** a person merges after a host pass
- **THEN** the Board uses the confined report for the merged candidate

### Requirement: Frozen bindings
Acceptance freeze and revision SHALL pin the then-live Board’s mapped paths and public bindings, falling back to the committed base. Ready and sample detail SHALL identify the frozen revision for changed explicit bindings. A mismatched binding on the landed candidate cannot earn proof.

#### Scenario: Rebinding
- **WHEN** the live Board rebinds a mapped sample to another test after freeze
- **THEN** the Ready scene flags the earlier binding revision

### Requirement: Independent proof
Only Merge SHALL grant verification. The hidden package must pass on the exact candidate and attempt. All new cases mapped to the sample must fail by assertion on both frozen base runs and any moved target, then pass on the candidate. Exposure, override or keeping an earlier candidate’s result withholds proof.

#### Scenario: Rebuilt candidate
- **WHEN** a mapped case also passes on the new target
- **THEN** it cannot prove the sample

### Requirement: Public binding proof
A publicly bound sample SHALL additionally require an identifiable matching test body and passing confined results for every matching case at Merge. Fresh public passes without qualifying proof remain unverified.

#### Scenario: Skipped expansion
- **WHEN** one matching expansion was skipped in the candidate report
- **THEN** a later public pass alone cannot earn verification

### Requirement: Structural proof
When all mapped new cases test structure, verification SHALL also require at least one preservation test in the same candidate run and a pass for every preservation test. Sample detail identifies structural proof.

#### Scenario: Refactor without behaviour checks
- **WHEN** only structural cases pass and no preservation tests ran
- **THEN** the passing sample remains unverified

### Requirement: Proof isolation
A package run in-process or in a container SHALL be able to earn verification under the same rules. The sample's proof SHALL say which isolation it ran under.

#### Scenario: In-process package
- **WHEN** a qualifying in-process package is merged
- **THEN** the sample is verified and its proof is labelled in-process

### Requirement: Feature-only acceptance
The Board SHALL group feature-only mappings from a merged Task into one acceptance sample per feature, alongside any public samples. Its title follows the current Board language and its detail omits private test names and source.

#### Scenario: Several cases
- **WHEN** two hidden cases map to the same feature without naming samples
- **THEN** one extra sample represents both and both must qualify for proof

### Requirement: Proof freshness
Proof SHALL require the Merge in HEAD history, unchanged bindings and paths, no later commits or uncommitted changes affecting the mapped paths or test file and no later applicable failure. Unrelated commits preserve proof. A fresh public pass alone cannot restore expired proof.

#### Scenario: Reverted edit
- **WHEN** a mapped file changes after verification and a later commit restores its contents
- **THEN** the original proof no longer qualifies

### Requirement: Acceptance diagnosis
For a linked sample Verify SHALL run the applicable frozen package on committed HEAD for diagnosis only. A fresh mapped failure takes precedence over public results. A diagnostic pass after code change can give an acceptance-only sample an unverified pass.

#### Scenario: Expired proof
- **WHEN** a diagnostic passes on a changed feature
- **THEN** the diagnostic does not create new proof

### Requirement: Public Verify
Without linked acceptance, Verify SHALL require a bound sample and configured check on the local Board or committed HEAD. It runs a confined HEAD check without requiring a prior pass and can record a fresh public report. The comparison with production changes removed is reference only.

#### Scenario: Changed runner
- **WHEN** the range changes a test entry point
- **THEN** the comparison is declined with a reason

### Requirement: Comparison base
Public Verify SHALL default to the first parent of the latest first-parent commit touching a mapped path outside tests and Board metadata. An explicit base must be an ancestor of the captured HEAD.

#### Scenario: No suitable parent
- **WHEN** no default base exists
- **THEN** Verify asks for a base commit

### Requirement: Prior comparisons
A later binding SHALL be able to reuse a recorded revert comparison from current history covering all matching cases in one run. A valid matching comparison takes priority over a later inconclusive summary. Even a successful comparison cannot grant independent proof.

#### Scenario: Late binding
- **WHEN** the agent binds an already compared test with unchanged body and paths
- **THEN** the sample can explain that comparison while remaining unverified

### Requirement: Acceptance concerns
A Merge overriding failed acceptance SHALL flag affected non-deferred features by mapping, declaration or changed paths separately from sample status. Mark seen clears the attention entry. A later proof on that feature or a first-parent restoration of the affected paths clears the concern.

#### Scenario: After Mark seen
- **WHEN** the override has been seen but its effect remains
- **THEN** the feature retains the concern without the attention entry

### Requirement: Results without a file name
When a Node report names no file for a result, the server SHALL look for it among the test sources under the test directory: first by the test’s full name, then by its enclosing suites or tests from the inside out. The first name found decides. If exactly one file declares it, the result belongs to that file. Otherwise it is counted but stays unidentified, unless all results of that name ended the same way.

#### Scenario: Unique name
- **WHEN** Node reports a passing test without a file and one test file declares that name
- **THEN** a sample bound to that file and name shows the result

#### Scenario: Same name twice
- **WHEN** two test files declare the same full name and only one of the results passed
- **THEN** neither file gets a result

### Requirement: Node results outside a suite
The server SHALL count and identify Node tests that are not inside a suite under their own title, and subtests under their parent’s title.

#### Scenario: Top-level test
- **WHEN** a Node report has one passing test outside any suite
- **THEN** the run has one result, named by the test’s title alone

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

### Requirement: Go results in their files
A Go result names a package and no file. The server SHALL assign it to the test file of that package that declares the test. Subtests belong to the file of their test. Without exactly one such file the result counts but stays without a file.

#### Scenario: Same name in two packages
- **WHEN** two packages each declare `TestParse`
- **THEN** each result belongs to the file of its own package

### Requirement: A run by the coordinator
A complete run of the Board's configured command that the coordinator started SHALL be recorded for its commit like a manual run, with the same rules for an older commit. A run with another command SHALL NOT be recorded.

#### Scenario: Board after the answer
- **WHEN** the coordinator has run the configured command and answered with the numbers
- **THEN** the Board shows that run with the same numbers

### Requirement: Agreed behaviours of an open Task
While a Task that names a feature is not yet merged, cancelled or discarded, an agreed behaviour of that feature without a test SHALL NOT change the state or the counts of the feature, its branch or the overview, if the feature has other tests. The behaviour itself says that it is planned. Failures always count.

#### Scenario: Ready and not merged
- **WHEN** a feature has 40 passing tests and a Ready Task adds an agreed behaviour that has no test on the target yet
- **THEN** the feature stays passed and the behaviour reads as planned

#### Scenario: Nothing else to show
- **WHEN** a new feature has only agreed behaviours without a test
- **THEN** it stays without tests, as today

### Requirement: Reason of a run without results
A run that ends before any test result SHALL be recorded with its reason from the end of its output, redacted and at most 300 characters long, also if the dependency setup failed or the coordinator started it.

#### Scenario: Setup refused
- **WHEN** the coordinator runs the tests and the package manager refuses the project
- **THEN** the Board names that refusal and doesn't say that nothing has run

### Requirement: What a Python project lacks
When the tests of a Python project can't run because its packages aren't installed, the recorded reason SHALL say in one sentence what is missing: uv on this computer or a lockfile that the server can install.

#### Scenario: No lockfile
- **WHEN** a Python project with dependencies has no `uv.lock` and its tests fail to import one
- **THEN** the reason says so
