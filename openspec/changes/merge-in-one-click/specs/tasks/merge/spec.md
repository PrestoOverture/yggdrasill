# Spec Delta

## ADDED Requirements

### Requirement: Remembered Merge
When a moved target makes a Merge that needed no confirmation rebuild, the server SHALL remember the click and merge once the rebuilt candidate has the same worker commit, a full pass, an approved review and no acceptance concern. Otherwise it stays Ready with the reason and needs a new click. The click survives a restart. Several remembered clicks on one branch are worked off in order.

#### Scenario: Three clicks
- **WHEN** the person clicks Merge once on each of three Ready Tasks that don't conflict
- **THEN** all three merge without another click

#### Scenario: Rebuilt checks skip cases
- **WHEN** the rebuilt candidate passes with skipped cases
- **THEN** it is Ready, not merged, and says why

### Requirement: Taking a click back
The person SHALL be able to take back a remembered click until the merge itself starts. A message delivered or queued to the Task also ends it.

#### Scenario: Changed mind
- **WHEN** the person takes the click back during the rebuild
- **THEN** the rebuild finishes and the Task waits at Ready

### Requirement: Approval carried over
A rebuilt candidate SHALL keep the coordinator's approval when the worker commit is unchanged, the target merged in without a conflict, no hidden package is attached and the checks fully pass. The summary says that it was carried over.

#### Scenario: Only main moved
- **WHEN** another Task merges and an approved Task is rebuilt with a full pass
- **THEN** it is Ready again without a new review

### Requirement: Commit subjects
Worker commits SHALL be titled with the Task's title and number, and integration commits as the merge of that Task. Internal identifiers stay out of the subject.

#### Scenario: Reading the history
- **WHEN** the person reads the one-line log after a merge
- **THEN** each commit names its Task by title and number

## MODIFIED Requirements

### Requirement: Conflict guidance
An unresolved merge conflict SHALL post the conflicting paths without a candidate. For the repair the server merges the exact target commit into the worker's own checkout: clean files are in place, and conflicting files hold both versions. The worker edits them to keep both sides' intent, without Git commands. At the end of its turn the server commits the result with the target as a parent. A paused retry sends updated guidance to the coordinator.

#### Scenario: Conflicting edits
- **WHEN** the target and worker added different lines at the same place
- **THEN** the worker's edit settles it and the next integration has no conflict

#### Scenario: Restart during a repair
- **WHEN** the server is killed while the worker is resolving the conflict
- **THEN** the repair can continue and no work of the target or the worker is lost

### Requirement: Moved target
A moved target detected at Merge SHALL trigger a rebuild from the worker tip and fresh checks. The server posts a rebuild notice naming the refused candidate and observed target without waking the coordinator for the notice. Explicit retest also rebuilds. Both clear current host evidence. A Merge that needed a confirmation requires a fresh click with the confirmations that then apply.

#### Scenario: Old confirmation
- **WHEN** a previously confirmed partial candidate is rebuilt and skips cases again
- **THEN** the new candidate requires fresh confirmation

### Requirement: Merged cleanup
The server SHALL close the merged worker and retry cleanup at startup. It removes a verified managed checkout only after checking that the candidate contains the recorded worker tip. It deletes the branch only at that tip. Ignored files don't keep the checkout. Uncommitted files, hidden index entries, moved branches and unverifiable checkouts are kept with a logged reason. History remains.

#### Scenario: Installed dependencies
- **WHEN** a merged worker's checkout holds only committed work and ignored files
- **THEN** the checkout and its branch are removed

#### Scenario: Dirty worker checkout
- **WHEN** it also contains a file that is neither committed nor ignored
- **THEN** cleanup leaves it in place
