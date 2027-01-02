# tasks/review Specification

## Purpose

Defines how the coordinator inspects a checked candidate, how rework ends and what a revert comparison can establish.

## Requirements

### Requirement: Review eligibility
Passed, partial and unavailable confined checks SHALL qualify for review after any required candidate acceptance run, even if acceptance fails. A review wake identifies the exact Task, candidate and attempt, brief, amendments, flags, checks, round count, previous findings, whether the tree changed and how to request the diff. Worker output is escaped as untrusted data.

#### Scenario: Skipped cases
- **WHEN** a partial candidate receives approval
- **THEN** its skipped checks still count at Merge

### Requirement: Person amendments
Review, coordinator Task reads and restart context SHALL treat delivered person messages at their final Task as amendments in submission order. Later instructions prevail over earlier ones and the brief. Worker questions are untrusted context. The coordinator is told to revise conflicting hidden tests and never request rework to undo an amendment.

#### Scenario: Redirected instruction
- **WHEN** a person route moves to a different Task before delivery
- **THEN** only the receiving Task gets the amendment

### Requirement: Bounded instructions
The server SHALL include the latest 12 delivered amendments in the requested scope, count earlier omissions, redact known credentials and mark truncation after 1,000 UTF-16 units per instruction and 400 per linked question. Ready records the full delivered count for the candidate.

#### Scenario: Long thread
- **WHEN** a Task has 15 delivered person instructions
- **THEN** review receives the last 12 and the omission count is three

### Requirement: Candidate diff
The selected project's coordinator SHALL be able to read the unified patch from tested target to candidate, capped at 64 KiB of UTF-8 and 100 files with truncation indicated. It uses local commits with external diff, text conversion, lazy fetch and transports disabled. Known launch and stored profile secrets are redacted and patch text is marked untrusted. An absent candidate or out-of-project Task is refused.

#### Scenario: Large patch
- **WHEN** the patch reaches the byte limit mid-hunk
- **THEN** the tool may end inside the hunk and reports truncation

### Requirement: Diff evidence
The diff tool SHALL return matching check summaries for the same snapshot, keeping host results separate. It includes available counts, setup and failure information, confined assertion, error and unknown failure totals for the attempt, diff flags and revert totals. Check summaries omit commands, case names and runner output.

#### Scenario: No matching result
- **WHEN** an older host result belongs to a different candidate
- **THEN** the diff summary does not present it as current

### Requirement: Changed tests
The server SHALL flag changed tests, snapshots, mocks, recognized runner configuration, test scripts and dependency files against the tested target, counting both sides of renames. A server-supplied Board snapshot is exempt from the entry point flag. Package script comparisons ignore formatting and key order but flag unreadable manifests. Candidate evidence lists up to 100 sorted changed test paths.

#### Scenario: Script change
- **WHEN** a package manifest changes only its test command
- **THEN** both dependency and entry point flags are raised

### Requirement: Existing tests
Editing, deleting or moving away an existing test SHALL raise a separate warning. When named declarations can be compared, adding cases alongside unchanged cases alone does not raise it. Unanalyzable modifications retain the file-level warning. The warning alone cannot prevent Merge.

#### Scenario: New case
- **WHEN** a worker appends a new literal case to an otherwise unchanged parseable test suite
- **THEN** tests changed but existing cases are unmodified

### Requirement: Verdict authority
A verdict SHALL require an active authorized coordinator turn, the reviewing session and the exact Task, candidate SHA and attempt. A superseded or stale verdict is refused. Approval requires any pending rebuild choice to be settled and the acceptance gate to pass if attached. The server reduces the approval summary to one line before Ready.

#### Scenario: Stale attempt
- **WHEN** a coordinator approves a prior attempt for the same SHA
- **THEN** the server refuses the verdict

### Requirement: Rework
The server SHALL retain findings and queue them to the worker, recording a failed outcome attributed to acceptance when its gate failed and to review otherwise. Changed work receives a new check and review without a fixed round cap. The count tracks requested rounds.

#### Scenario: Continued progress
- **WHEN** a third round produces a different candidate tree
- **THEN** the coordinator can review it again

### Requirement: No progress
Rework ending at the same tip with no queued follow-up SHALL reuse the checked candidate and any acceptance result. A rebuilt identical tree uses fresh evidence. Both proceed toward Ready with a concern instead of another review. On packaged Tasks repeated findings after whitespace normalization also produce a concern without another worker turn.

#### Scenario: Unchanged tip
- **WHEN** the worker makes no changes after findings
- **THEN** the same checked SHA reaches Ready with a concern

### Requirement: Review liveness
The server SHALL use activity instead of a fixed review deadline. A completed review without a verdict or a stall triggers one reminder. A stalled review turn is asked to cancel. If the reminder also ends without a verdict or a stall prevents progress, the candidate proceeds to Ready with a reason. Only an active review links its coordinator's pending approval to the Task.

#### Scenario: No decision
- **WHEN** the coordinator finishes both review turns without a verdict
- **THEN** the person receives a Ready candidate marked unreviewed unless acceptance failed

### Requirement: Lost review
Undelivered reviews SHALL wait through coordinator startup or restart recovery. Missing, lost, interrupted or failed coordinators release checked work with an unreviewed reason, except after the person's Stop or while a usage limit with a known reset time stands. Unresolved acceptance failure takes precedence as a concern with a failure count. Restart can resume a pending verdict and control on the exact checked attempt.

#### Scenario: Delivered review interrupted
- **WHEN** the server restarts during a review without a verdict
- **THEN** the checked candidate can reach Ready without a second worker turn

### Requirement: Optional revert control
The project SHALL default automatic revert comparison off. When enabled, approval, no-progress and no-coordinator outcomes can trigger one confined control before Ready; a Task with a hidden package is eligible under any outcome. It declines changed test entry points and skips unavailable checks, changes with no production paths outside Board metadata and coverage ignores, or missing identified passing cases. This evidence is diagnostic only and cannot prevent Ready or establish verified status.

#### Scenario: Disabled comparison
- **WHEN** a normal candidate is approved in a new project
- **THEN** the server records a skipped control

### Requirement: Control comparison
The control SHALL run the pinned check on the exact target with the candidate's test changes and server Board snapshot. It compares identified passing cases by file, full name and expansion after a finished exit with a fresh report, even on nonzero exit. Assertion failure alone falsifies. Errors, another pass and missing or skipped peers give distinct verdicts. Setup failure, timeout or no fresh report gives a control error.

#### Scenario: Runtime error
- **WHEN** a Bun test reports a TypeError instead of an assertion failure
- **THEN** the comparison records an error

### Requirement: Control summary
The server SHALL retain complete comparison evidence and counts while limiting the Task summary to 200 cases. Cases from changed test files come first. Within each group the order is falsified, error, missing, unfalsified.

#### Scenario: Large suite
- **WHEN** a changed test would otherwise fall beyond the limit
- **THEN** its group has priority over unchanged files

### Requirement: Review during a usage limit
While the coordinator's quota error with a known reset time stands, a candidate in review or ready for review SHALL wait in review, also across a restart. After that time the coordinator reviews the same candidate and attempt. If the person chooses another coordinator before that, the new one reviews them at once. The person can still merge it without a review after confirming.

#### Scenario: Limit during a review
- **WHEN** a review turn ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator reviews the same candidate, and the Task was never marked not reviewed

#### Scenario: Unknown reset
- **WHEN** a review turn ends in a usage limit without a reset time
- **THEN** the candidate goes to Ready as not reviewed

#### Scenario: Another choice while it waits
- **WHEN** a review waits for the reset time and the person chooses another model without sending a message
- **THEN** the new coordinator reviews the same candidate, and the Task was never marked not reviewed

### Requirement: Note before Merge
With an approval the coordinator SHALL be able to give the person a note of at most 300 characters on what to do or know before merging, such as a backup. The server redacts secrets in it and shows it with that candidate. A rebuild that keeps the approval keeps the note. It doesn't block Merge. The guidance reserves it for consequences the person can't see in the diff summary.

#### Scenario: Database upgrade
- **WHEN** the coordinator approves a candidate that upgrades the person's database at the next start
- **THEN** the Ready Task carries the note to back up the file first

### Requirement: Comparing with the work below
For a Task that builds on unmerged work, the diff, its flags, the review and the revert control SHALL compare with the candidate below, so that they show this Task's change alone. The reviewer is told which Task it builds on. The person can also read the diff of the whole line.

#### Scenario: Diff of the second Task
- **WHEN** #3 builds on #2 and the coordinator reads the diff of #3
- **THEN** it contains no change of #2

### Requirement: Approval after a change below
A Task rebuilt on a changed lower candidate SHALL keep its approval only when the content below is the same and the ordinary rule for a carried approval holds. Otherwise it is reviewed again.

#### Scenario: Only the message changed below
- **WHEN** the person edits the commit message of #2
- **THEN** #3 is rebuilt and checked, and its approval is carried over

#### Scenario: Content changed below
- **WHEN** a rework changes a file in #2
- **THEN** #3 gets a fresh review even if it was rebuilt without a conflict

### Requirement: Review the person stopped
When the person stops the coordinator during a review, the candidate SHALL stay in review and say that it waits because of the Stop, also after a restart. A review that waited behind the stopped turn waits with it. It doesn't start the coordinator by itself. The coordinator's next start, for whatever reason, reviews the same candidate. The person can merge it meanwhile without a review after confirming.

#### Scenario: Stop during a review
- **WHEN** the person presses Stop while the coordinator reviews #2, and then asks what is left
- **THEN** #2 isn't shown as Ready before the coordinator has reviewed it in the session that answers

### Requirement: Reason for a missing review
A verdict of "not reviewed" SHALL carry a code for its reason besides the summary, so that the person reads it in the language of the interface.

#### Scenario: No coordinator
- **WHEN** a Task is Ready without a review because the project has no coordinator
- **THEN** the verdict has the code for it, and a Chinese interface shows a Chinese reason
