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
The server SHALL merge the worker's commit into the current branch tip, or into the candidate the Task builds on, in a fresh detached worktree and make the result one commit with that as its only parent. Building keeps the worker's branch unchanged, except where it moves a Task onto changed work below. It compares the candidate to the tested target and retains candidate and worker commits for History. A candidate built before this rule lands as it was checked.

#### Scenario: Concurrent work
- **WHEN** another Task has already advanced the target
- **THEN** integration includes that target before checking this worker's changes

#### Scenario: Several worker turns
- **WHEN** a Task with three worker turns is merged
- **THEN** the branch gains one commit

#### Scenario: On top of another Task
- **WHEN** #3 builds on the unmerged candidate of #2
- **THEN** that candidate is the only parent of #3's candidate and its tested target

### Requirement: Pinned Board
Integration SHALL capture the target branch's local Board, or the tested target's without one, and refuse a diverged Board. Checks and evidence use this pin. The candidate leaves the branch's Board file as the target has it. Later Board edits alone neither invalidate Ready nor trigger a rebuild.

#### Scenario: Edit after Ready
- **WHEN** the coordinator adds a feature after checks finish and the target stays put
- **THEN** Merge keeps the results for the checked Board and the newer edit stays local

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
An unresolved merge conflict SHALL post the conflicting paths without a candidate. For the repair the server merges the exact target commit into the worker's own checkout: clean files are in place, and conflicting files hold both versions. The worker edits them to keep both sides' intent, without Git commands. At the end of its turn the server commits the result with the target as a parent. A paused retry sends updated guidance to the coordinator.

#### Scenario: Conflicting edits
- **WHEN** the target and worker added different lines at the same place
- **THEN** the worker's edit settles it and the next integration has no conflict

#### Scenario: Restart during a repair
- **WHEN** the server is killed while the worker is resolving the conflict
- **THEN** the repair can continue and no work of the target or the worker is lost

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
Merge SHALL require separate explicit confirmation for unavailable checks or for partial checks that aren't clean on the chosen SHA, even after coordinator approval. The partial challenge names the new skips, or says why they couldn't be compared. A passing host result for the same candidate waives only the partial confirmation. Confirmation challenges return 409 without posting a Git refusal.

#### Scenario: Partial host run
- **WHEN** both confined and host checks skipped a test that the target runs
- **THEN** the person must still confirm the skipped checks

#### Scenario: Known skips
- **WHEN** all skipped tests are skipped on the target too
- **THEN** one click merges

### Requirement: Review and acceptance overrides
Merge during review SHALL require explicit unreviewed confirmation. Failed or unavailable acceptance requires its own confirmation. Each applies to the selected SHA alongside all other required confirmations and Git checks. A successful override is logged, with failed acceptance taking precedence if both apply. Either override suppresses acceptance proof.

#### Scenario: Two overrides
- **WHEN** a person confirms failed acceptance while review is still open
- **THEN** Merge still requires unreviewed confirmation

### Requirement: Moved target
A moved target detected at Merge SHALL trigger a rebuild from the worker tip and fresh checks. The server posts a rebuild notice naming the refused candidate and observed target without waking the coordinator for the notice. Explicit retest also rebuilds. Both clear current host evidence. A Merge that needed a confirmation requires a fresh click with the confirmations that then apply.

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
The server SHALL close the merged worker and retry cleanup at startup. It removes a managed checkout only when the candidate's record names exactly the recorded worker commit and the candidate landed, and deletes the branch only at that commit. Ignored files don't keep the checkout. Uncommitted files, hidden index entries, moved branches and unverifiable checkouts are kept with a logged reason. Startup doesn't wait. History remains.

#### Scenario: Installed dependencies
- **WHEN** a merged worker's checkout holds only committed work and ignored files
- **THEN** the checkout and its branch are removed

#### Scenario: Dirty worker checkout
- **WHEN** it also contains a file that is neither committed nor ignored
- **THEN** cleanup leaves it in place

#### Scenario: Missing record
- **WHEN** the record of the landed candidate is missing
- **THEN** cleanup leaves the checkout and logs why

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

### Requirement: Remembered Merge
When a moved target makes a Merge that needed no confirmation rebuild, the server SHALL remember the click and merge once the rebuilt candidate has the same worker commit, a clean check, an approved review and no acceptance concern. Otherwise it stays Ready with the reason and needs a new click. The click survives a restart. Several remembered clicks on one branch are worked off in order.

#### Scenario: Three clicks
- **WHEN** the person clicks Merge once on each of three Ready Tasks that don't conflict
- **THEN** all three merge without another click

#### Scenario: Rebuilt checks skip cases
- **WHEN** the rebuilt candidate passes with newly skipped cases
- **THEN** it is Ready, not merged, and says why

### Requirement: Order of remembered clicks
Merges SHALL start in the order of the clicks. The rebuild for a remembered click SHALL start once the click before it on the same branch has merged or ended. A Task whose candidate is built on the current target merges at once, even while an earlier click still rebuilds, and that rebuild starts over.

#### Scenario: Earlier click still rebuilding
- **WHEN** two clicks wait on one branch
- **THEN** the later Task names the one it waits for and rebuilds once, after that one settles

### Requirement: Remembered Merge that cannot finish
A Git refusal of a remembered Merge SHALL end the click and leave the ordinary refusal on the Ready Task. A remembered Merge interrupted by a restart continues without a new click.

#### Scenario: Local edit
- **WHEN** the person edits a file the candidate changes while it rebuilds
- **THEN** the Task stays Ready with the refusal, and the edit is untouched

### Requirement: Taking a click back
The person SHALL be able to take back a remembered click until the merge itself starts. A message delivered or queued to the Task also ends it, as does anything the worker has to change. The Task keeps the reason until it merges or gets a new click or message. The mark that the person took the click back also ends when the checks fail or the worker has to change something.

#### Scenario: Changed mind
- **WHEN** the person takes the click back during the rebuild
- **THEN** the rebuild finishes and the Task waits at Ready

#### Scenario: Checks fail after the click was taken back
- **WHEN** the person takes the click back and the rebuilt checks fail
- **THEN** the Task no longer counts as one whose checks only run again

### Requirement: Approval carried over
A rebuilt candidate SHALL keep the coordinator's approval when the worker commit is unchanged, the target merged in without a conflict, no hidden package is attached and the check is clean. The summary says that it was carried over.

#### Scenario: Only main moved
- **WHEN** another Task merges and an approved Task is rebuilt with a clean check
- **THEN** it is Ready again without a new review

### Requirement: Repair merge
The merge in the worker's checkout SHALL take the Board file from the target. Guidance names files that cannot hold both versions, such as deleted or binary ones, and what is in place. Once committed, the target is the worker's base for later comparisons. After a restart a repair the worker was not told about continues by itself. A Git lock or unfinished merge the server cannot resolve stops the Task and is named.

#### Scenario: Deleted on the target
- **WHEN** the target deleted a file that the worker changed
- **THEN** the guidance names the file and the worker decides whether it stays

### Requirement: Commit message of a Task
The landed commit SHALL carry the message the worker wrote for the whole change, or the person's edit of it. Without one the server derives a short subject from the changed paths. The message contains no internal identifiers, is limited in length, and is refused with control characters.

#### Scenario: English repository, Chinese request
- **WHEN** the person asks in Chinese for a fix in a repository whose subjects read like `fix: …`
- **THEN** the landed commit has an English subject in that style, while the Task's title stays Chinese

#### Scenario: No message
- **WHEN** the worker wrote no message
- **THEN** the subject names what changed, from the changed paths

### Requirement: Commit identity
Author and committer of a landed commit SHALL be the identity Git is configured with for the person's repository. Without one the server uses its own and the Task says so. The Task also says when the repository asks for signed commits, because landed commits aren't signed.

#### Scenario: Repository with its own address
- **WHEN** the repository sets another address than the global configuration
- **THEN** the landed commit carries the repository's address

### Requirement: Editing the commit message
The person SHALL be able to change the message of a Ready Task. The server then builds and checks a new candidate, keeps the approval under the conditions that hold for any rebuild, and waits for a Merge click. The edit stays through rebuilds for a moved target and ends when the worker's commit changes.

#### Scenario: Corrected subject
- **WHEN** the person changes the subject of an approved Ready Task
- **THEN** the checks run again, and the Task is Ready with the new subject and without a new review

#### Scenario: Worker continues
- **WHEN** the worker changes the Task after the person's edit
- **THEN** the new candidate carries the worker's new message

### Requirement: Candidate record
The server SHALL keep a private record for each candidate that ties it to its Task, attempt, target, worker commit and pinned Board. The record can't change, and no two builds share a commit. It never reaches a branch of the person.

#### Scenario: Identical rebuild
- **WHEN** a Task is rebuilt without any change in content within the same second
- **THEN** the new candidate is another commit and the old card can't be merged

### Requirement: Order of a line
Merge SHALL refuse a Task that builds on unmerged work until the Task below has merged, whatever the person confirmed, and names the one to merge first. When the lower candidate merges unchanged, the upper one merges as it was checked.

#### Scenario: Upper Task first
- **WHEN** a Merge of #3 is requested while #2 is unmerged
- **THEN** it is refused, names #2, and neither is rebuilt

#### Scenario: One by one
- **WHEN** the person merges #2 and then #3 on a branch that didn't move otherwise
- **THEN** both merge at once without new checks

### Requirement: Merging a line
The person SHALL be able to merge a Task with all unmerged Tasks below it in one click when each of them is cleanly Ready and none needs a confirmation. The click names every candidate and covers only those. They merge in order, each as its own commit.

#### Scenario: Four Tasks
- **WHEN** the person clicks "Merge #2 to #5"
- **THEN** the branch gains the four checked commits in order

#### Scenario: One needs a confirmation
- **WHEN** a Task in the line has a check result that needs a confirmation
- **THEN** the line can't be merged in one click and the reason names that Task

### Requirement: Line that stops
When a Task of a clicked line can't merge or its candidate is no longer the named one, the server SHALL stop there, keep what has merged, and tell the person which merged and why the next didn't. The rest needs a new click. A restart in between leads to the same result.

#### Scenario: Second Task refused
- **WHEN** #2 has merged and a local edit blocks #3
- **THEN** #3 to #5 stay unmerged, and the notice names #2 as merged and the edit as the reason

### Requirement: One update for a merged line
The coordinator SHALL hear of the Tasks that one click on a line merged in a single update, after the last of them has merged or the line has stopped.

#### Scenario: Five Tasks in one click
- **WHEN** a click merges #1 to #5
- **THEN** the coordinator is woken once with all five, and the person gets one summary

### Requirement: Errors after the branch has moved
Once Git has moved the branch, an error in anything that follows SHALL NOT leave the Task in Merge or hide that it merged. The server settles the Task from Git.

#### Scenario: Count fails after the second of four
- **WHEN** a Git command that only counts commits fails right after #2 of a line reached the branch
- **THEN** #2 is merged, and the line goes on or stops with a reason

### Requirement: Update names all that merged
The coordinator's update after a click SHALL name every Task that the click merged, also one without changes and also when preparing the Board's data fails.

#### Scenario: Task without changes
- **WHEN** a line of #1 and #2 merges and #2 changed nothing
- **THEN** the update names both

### Requirement: New skips in the review
The review request SHALL name the tests that are newly skipped or missing, and the coordinator sends the Task back or approves it with the reason.

#### Scenario: Test skipped by the worker
- **WHEN** a candidate skips a test that passed on the target
- **THEN** the review names the test
