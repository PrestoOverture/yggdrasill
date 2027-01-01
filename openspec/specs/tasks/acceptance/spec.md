# tasks/acceptance Specification

## Purpose

Defines how the coordinator authors private tests, how the server checks them and what evidence an exact Merge can supply to the Board.

## Requirements

### Requirement: Local readiness
The briefing and coordinator readiness tool SHALL report whether the local Docker daemon responds and a default image is configured. The probe allows 1.5 seconds, uses only a local Unix endpoint, caches daemon results for five seconds and never pulls an image. Image choice is evaluated per request. Freeze reports advisory readiness for the effective image. Submission alone proves no test ran.

#### Scenario: Remote endpoint
- **WHEN** Docker points to a remote daemon
- **THEN** the readiness probe reports that it cannot check locally

### Requirement: Private authoring
Only the selected coordinator SHALL have package tools for its project. Mutation requires an active authorized turn. Freeze rechecks authority before submission, defaults to the registered checkout's HEAD and refuses a missing image or invalid explicit base commit. The package can override project image, setup and network. Only project settings may supply cache mounts.

#### Scenario: Missing image
- **WHEN** neither project nor submission selects an image
- **THEN** freeze is refused

### Requirement: Package contents
A complete package SHALL contain run.sh at the root, at most 128 files and at most 4 MiB of UTF-8 content. Relative paths are limited to 1,024 UTF-16 units. Empty, dot or parent components, backslashes, control characters and file-directory collisions are refused. The server streams submissions from memory to a private versioned volume and keeps metadata and reports separately from the files.

#### Scenario: Escaping path
- **WHEN** a submitted path contains a parent component
- **THEN** the submission fails validation

### Requirement: Disposable runs
Each run SHALL check free space, start a disposable container with a detached snapshot and read-only package, verify the package digest before setup and copy the project into private working space without its Git link. Setup uses bridge networking by default or none. Before running sh /acceptance/run.sh the server clears old results and verifies external networking is disconnected. Loopback remains available.

#### Scenario: Digest mismatch
- **WHEN** the mounted package differs from the frozen contents
- **THEN** setup and tests do not run and the container is removed

### Requirement: Read-only caches
Acceptance cache sources SHALL be absolute existing directories resolved before mounting read-only. The server rejects overlap with the registered checkout, common Git directory, run scratch, server data, acceptance storage or recognized Docker sockets. Container destinations must be absolute, free of dot and parent components and separate from one another and reserved workspace, temporary and system locations.

#### Scenario: Linked cache
- **WHEN** a cache directory resolves inside server data
- **THEN** the run stops before mounting it

### Requirement: Execution identities
Commands SHALL receive a cleared environment with package and output paths, temporary directory, home and safe image or default search path. In-process execution is the default and shares the harness identity, allowing candidate code to read tests or alter results. Separated runs require root-only package and output directories. Setup and commands launched through ygg-candidate use an unprivileged identity with its own home. The trusted harness runs as root.

#### Scenario: Separated setup
- **WHEN** the root-only directory checks fail
- **THEN** the run stops with an infrastructure error

### Requirement: Result contract
The harness SHALL produce a nonempty regular, non-symlink results.jsonl in the output directory with one valid UTF-8 JSON result per line and unique test names. Each case is new or keep and reports pass, assertion failure or error. Behaviour is the default. Only new cases may be structural. Errors take precedence over failures, independent of script exit code. Private details are limited to 1,000 UTF-16 units.

#### Scenario: Duplicate result
- **WHEN** two lines identify the same test
- **THEN** the report is invalid

### Requirement: Infrastructure errors
Insufficient space, invalid snapshots or mounts, container, digest, setup or network isolation failure, interrupted execution, malformed or missing results, cancellation and failed cleanup SHALL produce infrastructure errors without crediting test results. The server attempts cleanup on failure. CLI startup reaps labelled containers only for known exited owners.

#### Scenario: Unknown owner
- **WHEN** a leftover container's owner cannot be established
- **THEN** startup leaves the container alone

### Requirement: Progress
The coordinator SHALL be able to inspect the latest version, active frozen version, retirement status, private base reports, problems and current step. By default the watchdog samples each minute and flags a running container after ten minutes of observed inactivity. CPU activity or output clears a stall. The watchdog does not kill the run.

#### Scenario: Slow test
- **WHEN** a stalled container resumes producing output
- **THEN** the stalled indication clears

### Requirement: Freezing
A version SHALL activate only after two base runs agree on test names, classifications and outcomes. At least one new case is required. Every new case must fail by assertion and every keep case must pass both times. Violations reject the version. Infrastructure errors take precedence. A failed replacement leaves the previous frozen version active.

#### Scenario: Unstable baseline
- **WHEN** a new case fails once and passes once
- **THEN** the package does not freeze

### Requirement: Frozen mappings
Before either base run, freeze and revision SHALL capture mapped features, paths and public bindings from the current local Board snapshot or committed base fallback. Each mapping must name a new test in both runs, an existing feature and, if specified, an existing sample. Violations reject the version and identify the problem privately.

#### Scenario: Pending local edit
- **WHEN** the mapped sample exists only in the local Board revision
- **THEN** the server checks the mapping against that revision

### Requirement: Completion notices
The server SHALL show unattached base checks in the conversation with package identity, baseline or revision and start time. Attachment or completion clears that activity. Completion records the outcome and queues a coordinator wake together. Each rejected or infrastructure-failed version posts one persistent notice with a server-authored reason, omitting private tests, files and raw runner diagnostics.

#### Scenario: Rejected baseline
- **WHEN** a new case passes on the base
- **THEN** the public notice explains baseline rejection without naming the case

### Requirement: Cancellation and recovery
The coordinator SHALL be able to cancel a checking version, defaulting to the latest. A settled version stays unchanged. Restart marks orphaned base checks interrupted with an infrastructure error. Pending candidate checks resume against saved evidence without another worker turn.

#### Scenario: Interrupted revision
- **WHEN** a restart interrupts the replacement's base checks
- **THEN** the former frozen version remains active and its saved gate can return to review

### Requirement: Task attachment
A Task SHALL attach only an active frozen version from its project matching the target tip, or the candidate below when the Task builds on one. The server rechecks that base before worker checkout and keeps the attachment private during dispatch. The worker prompt receives no package identifier.

#### Scenario: Target advances
- **WHEN** a packaged Task waits until its dispatch base has moved
- **THEN** dispatch fails and the coordinator needs a Task for the new base

#### Scenario: Candidate below
- **WHEN** a package was frozen on the candidate of #2 and a Task that depends on #2 attaches it
- **THEN** it is accepted, and a package frozen on the branch tip is not

### Requirement: Worker text guard
The server SHALL refuse worker-bound text containing a recognized package identifier or the ygg-acc- volume prefix, case-insensitively. For attached Tasks it also rejects exact whole-token test names from package bindings, base reports across versions and available candidate results. Letters, numbers and underscores extend tokens. The guard covers briefs, messages, answers, reassignment, repair prompts and rework.

#### Scenario: Private finding
- **WHEN** the coordinator includes a hidden case name as a whole token in findings
- **THEN** the worker receives no rework message

### Requirement: Exposure
The server SHALL flag an attached package as exposed on detecting a package identifier, volume prefix or recognized Docker volume, copy or run-with-volume command in worker output. The scan includes adjacent message fragments and replays stored worker events at startup. Exposure withholds proof even on a passing result.

#### Scenario: Worker reports volume access
- **WHEN** the worker output contains a Docker volume command
- **THEN** the exposure is recorded and a passing run cannot grant proof

### Requirement: Candidate gate
For a newly checked packaged Task, passed, partial and unavailable confined results SHALL lead to acceptance on the checked candidate before review. Failed confined checks follow ordinary repair. The server ties results to the candidate, target, integration attempt and version. A differing test set or classification cannot pass. A failed gate still reaches review for rework or revision.

#### Scenario: Changed classification
- **WHEN** a frozen behavioural case becomes structural on the candidate
- **THEN** the result cannot authorize approval

### Requirement: Private review data
The reviewing coordinator SHALL receive private per-test reports and diagnostics. The saved review prompt omits that private block. Public Task summaries may identify the package, version, isolation, state, counts, outcomes, overlap, exposure and stalls, excluding private files, mappings and test details. Recognized freeze, status, revision and cancellation calls are masked in coordinator tool events.

#### Scenario: Review transcript
- **WHEN** a failed report contains a private diagnostic
- **THEN** the saved review prompt omits the diagnostic

### Requirement: Revision contents
The coordinator SHALL supply a reason and either a complete replacement or a frozen source version of the same active package. A copy may add, replace or delete files, or repeat the contents unchanged. The source stays read-only. The new version inherits its base, image, setup, network, isolation and omitted mappings and uses current project caches. A concurrent base check prevents revision.

#### Scenario: Invalid deletion
- **WHEN** the copy would omit run.sh
- **THEN** the new version cannot activate

### Requirement: Revision during review
A replacement check SHALL suspend applicable Reviewing and Ready candidates and their review watchdog. Successful freeze checks the same candidate again, superseding an older in-flight gate and starting fresh review without worker delivery. A failed replacement resumes review with available earlier results. The scheduler also checks for replacements as candidates finish checking.

#### Scenario: Ready revision
- **WHEN** the coordinator corrects a package on a Ready Task
- **THEN** the same confined check is reused for the replacement

### Requirement: Infrastructure retry
An active coordinator SHALL be able to retry a matching candidate or moved-base infrastructure error for the exact Reviewing or Ready SHA and attempt. The retry keeps the checked commit, confined evidence and package version, advances the attempt and repeats applicable target comparison. A stale result, pending replacement, queued follow-up or ordinary test failure is ineligible.

#### Scenario: Earlier attempt
- **WHEN** the coordinator retries an error after a new attempt began
- **THEN** the server refuses the stale retry

### Requirement: Moved target
When rebuilding against a different target with a previous result, the coordinator SHALL receive the old and new candidate identities and may keep the earlier gate or rerun against the rebuilt candidate and new target. The decision requires the exact review attempt. Keeping or falling back without a decision supplies no proof for the new SHA. Reruns report new cases already passing on the target privately and expose their count publicly.

#### Scenario: Overlapping implementation
- **WHEN** a mapped new case already passes on the new target
- **THEN** it cannot establish proof for this change

### Requirement: Merge evidence
Only qualifying acceptance at Merge SHALL supply verification evidence. The exact version and attempt must pass on the merged candidate without exposure or Merge override. Every mapped new case for the sample must fail by assertion on both frozen base runs and on a different tested target, if any. Both isolation modes qualify and the evidence records which was used.

#### Scenario: Forced Merge
- **WHEN** the person overrides failed acceptance
- **THEN** the server records the override without granting proof

### Requirement: Binding integrity
Merge SHALL withhold proof for changed feature paths or public bindings and retain unresolved mappings with reasons. Ready identifies the frozen revision when mappings differ. A mapped public test requires a resolvable matching body and a fresh confined pass for every matching case. Feature-only mappings share one synthetic sample per feature and merged Task, even alongside public tests.

#### Scenario: Missing public evidence
- **WHEN** the private case passes but no fresh public case matches the binding
- **THEN** the sample does not earn proof

### Requirement: Structural proof
If every mapped new test for a sample is structural, the same candidate run SHALL also contain at least one keep case and all keep cases must pass to establish proof. A mapped behavioural case removes this extra condition.

#### Scenario: Structure alone
- **WHEN** the candidate passes structural cases without a keep case
- **THEN** the result supplies no verification for that sample

### Requirement: Retirement
Only a frozen package with settled base checks and no attached non-terminal Tasks SHALL be eligible for retirement. Retirement deactivates it for new work, excludes it from fresh briefing lists and preserves private versions for historical evidence and diagnosis.

#### Scenario: Interrupted worker
- **WHEN** the coordinator tries to retire the package of an interrupted Task
- **THEN** retirement is refused
