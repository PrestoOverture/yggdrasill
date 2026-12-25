# tasks/merge Specification

## Purpose

Defines how committed work becomes a candidate and when the person can advance the registered checkout to that exact commit.

## Requirements

### Requirement: Conflict markers
Before building a candidate the server SHALL reject regular text files where the same worker line is new against both dispatch base and current target and starts with exactly seven opening or closing angle brackets followed by a space or line end. The failure identifies the worker tip and up to 50 files and follows conflict repair.

#### Scenario: Inherited marker
- **WHEN** a marker line was already present at dispatch
- **THEN** that line alone does not block integration

### Requirement: Integration candidate
The server SHALL build a commit in a fresh detached worktree with the current recorded branch tip as first parent and the committed worker tip as second parent when a merge is needed. It keeps the worker branch unchanged, compares the candidate to the tested target and retains candidate commits for History.

#### Scenario: Concurrent work
- **WHEN** another Task has already advanced the target
- **THEN** integration includes that target before checking this worker's changes

### Requirement: Pinned Board
Integration SHALL refuse a diverged Board. It captures the target branch's local Board revision or falls back to the tested target. A local Board snapshot is included in the candidate before checking it. Later local Board edits alone neither invalidate Ready nor trigger a rebuild. Merge publishes the checked snapshot and leaves subsequent edits pending.

#### Scenario: Edit after Ready
- **WHEN** the coordinator adds a feature after checks finish and the target stays put
- **THEN** Merge retains the checked Board and the newer edit stays local

### Requirement: Lockfile conflicts
If only bun.lock, bun.lockb, package-lock.json, yarn.lock or pnpm-lock.yaml conflict, the server SHALL attempt regeneration from the target versions alongside merged package manifests. It requires regular inputs and uses confined setup, scratch caches, the pinned timeout and disabled lifecycle scripts. It stages only regenerated locks, notes the rebuild and checks a fresh checkout. Unsupported conflicts or regeneration failure follow ordinary repair.

#### Scenario: Manifest also conflicts
- **WHEN** the same merge conflicts in package.json
- **THEN** the server does not attempt lock regeneration

### Requirement: Integration repair
Eligible failures SHALL get one automatic repair turn in the same worker session, subject to the private text guard. A repeated failure parks the Task interrupted with the latest eligible diagnostic queued and wakes the coordinator. A person or coordinator message can continue it, and once delivered restores the one repair. History resume alone is refused after a failed integration that was not repaired.

#### Scenario: Repair fails
- **WHEN** the repaired candidate again has failing cases
- **THEN** the worker waits for a new instruction

### Requirement: Conflict guidance
An unresolved merge conflict SHALL post the conflicting paths without a candidate. Repair guidance identifies the branch and exact target commit and directs the worker to read the target versions and edit its own files, preserving both sides' intent without merging, rebasing or checking out other refs. A paused retry sends updated guidance to the coordinator.

#### Scenario: Conflicting edits
- **WHEN** the target and worker changed the same lines
- **THEN** the worker can read the precise target version for repair

### Requirement: Ready snapshot
When review and any pending controls settle, the server SHALL record the exact candidate, target, worker evidence, Board snapshot, diff summary and warnings, check results, verdict, rework and instruction counts and applicable acceptance and revert evidence. Earlier cards retain their snapshots. A failure preparing Ready interrupts the Task with guidance.

#### Scenario: Another attempt
- **WHEN** a later candidate becomes Ready
- **THEN** the previous card still identifies its original candidate

### Requirement: Candidate selection
Merge SHALL require a person request for the current Ready or Reviewing SHA. Rebase and retest requires the current Ready SHA. A mismatch returns 409 with the current candidate if any. Stopping, landing, a running host check or queued follow-up blocks either action. A pending acceptance rebuild decision also blocks Merge.

#### Scenario: Old card
- **WHEN** the person clicks Merge for an earlier candidate
- **THEN** the server refuses the stale SHA without advancing the branch

### Requirement: Check confirmations
Merge SHALL require separate explicit confirmation for unavailable checks or for partial checks on the chosen SHA, even after coordinator approval. The partial challenge reports the skipped count. A passing host result for the same candidate waives only the partial confirmation. Confirmation challenges return 409 without posting a Git refusal.

#### Scenario: Partial host run
- **WHEN** both confined and host checks skipped cases
- **THEN** the person must still confirm the skipped checks

### Requirement: Review and acceptance overrides
Merge during review SHALL require explicit unreviewed confirmation. Failed or unavailable acceptance requires its own confirmation. Each applies to the selected SHA alongside all other required confirmations and Git checks. A successful override is logged, with failed acceptance taking precedence if both apply. Either override suppresses acceptance proof.

#### Scenario: Two overrides
- **WHEN** a person confirms failed acceptance while review is still open
- **THEN** Merge still requires unreviewed confirmation

### Requirement: Moved target
A moved target detected at Merge SHALL trigger a rebuild from the worker tip and fresh checks. The server posts a rebuild notice naming the refused candidate and observed target without waking the coordinator for the notice. Explicit retest also rebuilds. Both clear current host evidence and require a fresh Merge action with applicable confirmations.

#### Scenario: Old confirmation
- **WHEN** a previously confirmed partial candidate is rebuilt and skips cases again
- **THEN** the new candidate requires fresh confirmation

### Requirement: Checkout integrity
Merge SHALL advance only the recorded branch checked out at the exact tested target to the selected descendant candidate. A detached or wrong branch, lock failure, unresolved or hidden index entries, or a pending merge, cherry-pick, revert, rebase or sequencer operation prevents the advance. A successful advance uses the checked commit without rerunning tests or acceptance.

#### Scenario: Hidden index
- **WHEN** Git is set to ignore changes to an indexed file
- **THEN** Merge refuses even if the candidate changes other files

### Requirement: Local changes
Merge SHALL preserve unrelated staged, unstaged, untracked and ignored changes. Overlap with candidate changes against the tested target blocks the update, including file-directory collisions in either direction and case aliases when Git ignores case. Both ends of renames count independently. Siblings can coexist.

#### Scenario: Ignored file
- **WHEN** a candidate addition would overwrite a local ignored file
- **THEN** Merge stops and names the obstruction

### Requirement: Refusal evidence
Stale Merge selections and Git refusals SHALL record the attempted candidate, time and reason on the Task and a shared failure card. Branch mismatches identify the expected and available current branch. Path refusals retain up to 50 paths and a remaining count, with up to five in the English explanation. A candidate change, new Merge start or successful landing clears the current refusal.

#### Scenario: Local conflict
- **WHEN** a local edit blocks a Ready candidate
- **THEN** it stays Ready with the refusal and can be retried after the edit is moved

### Requirement: Landing completion
A successful Merge SHALL mark the Task landed, record the exact commit, make dependents eligible and update other still-Ready Tasks on the same branch with the number of commits behind. A behind notice preserves the original Ready watchdog start. Board promotion uses the confined report and available evidence for that integration attempt, excluding host reports.

#### Scenario: Second Ready Task
- **WHEN** one of two Ready Tasks on the branch lands
- **THEN** the other remains Ready and shows the newer base distance

### Requirement: Interrupted Merge
Restart SHALL reconcile an interrupted Merge before retrying work. A matching branch tip or Task-specific reflog record completes the landing once. Without a committed advance, an interrupted build or Merge rebuilds for a new click after any required checkout recovery. The server keeps tested patches available even after temporary integration checkouts are removed.

#### Scenario: Advance already committed
- **WHEN** the server stopped after Git advanced but before posting the landed card
- **THEN** restart records one landing

### Requirement: Safe reversal
For a recorded checkout update without a committed advance the server SHALL reverse only under the original branch and tested target lock, with affected index and working files matching the candidate including deletions and no untracked or ignored obstruction. After a refusal, a new Merge click also accepts affected paths that are back as the branch has them. It preserves unrelated edits. Unsafe or unverifiable reversal leaves the checkout for inspection with a recovery refusal.

#### Scenario: Edit after crash
- **WHEN** a person changes an affected file before restart
- **THEN** recovery refuses to overwrite that edit

### Requirement: Merged cleanup
The server SHALL close the merged worker and retry cleanup at startup. It removes a verified clean managed checkout without force only after checking that the candidate contains the recorded worker tip. It deletes the branch only at that tip. Uncommitted or ignored files, hidden index entries, moved branches and unverifiable checkouts are kept with a logged reason. History remains.

#### Scenario: Dirty worker checkout
- **WHEN** a leftover worker checkout contains ignored files
- **THEN** cleanup leaves it in place

### Requirement: Recovery covers the whole update
Merge SHALL record the checkout update durably before its first change to the index or files. After a restart, an update that changed nothing needs no recovery and no attention. While a Git command from before the restart still runs, recovery waits for it briefly. If its lock remains, recovery refuses and names the lock and the next step.

#### Scenario: Killed right after Git updated the files
- **WHEN** the server is killed after Git updated the checkout and before the branch moved, and nothing was edited since
- **THEN** the restart puts the affected files and index entries back and the Task can be merged again

#### Scenario: Killed before any change
- **WHEN** the server is killed after recording the update and before Git changed the checkout
- **THEN** the restart changes nothing in the checkout and shows no refusal

### Requirement: Refused recovery is tried again
A refused recovery SHALL keep the recorded update until it has landed or nothing of it is left in the checkout. The next Merge of that Task or the next start tries again first, even if the Task has a new candidate by then. The refusal names the affected paths the server cannot tell from the person's own changes and how to clear them.

#### Scenario: Lock removed
- **WHEN** recovery refused because of a leftover lock, and the person deletes it and clicks Merge again
- **THEN** the server puts the files back and merges the Task

#### Scenario: Edited file
- **WHEN** the person puts back only the file that the refusal names and clicks Merge again
- **THEN** the server puts the other files of the interrupted Merge back itself and merges the Task
