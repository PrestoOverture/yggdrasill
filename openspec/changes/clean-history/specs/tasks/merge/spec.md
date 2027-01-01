# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Integration candidate
The server SHALL merge the worker's commit into the current branch tip in a fresh detached worktree and make the result one commit with that tip as its only parent. It keeps the worker's branch unchanged, compares the candidate to the tested target and retains candidate and worker commits for History. A candidate built before this rule lands as it was checked.

#### Scenario: Concurrent work
- **WHEN** another Task has already advanced the target
- **THEN** integration includes that target before checking this worker's changes

#### Scenario: Several worker turns
- **WHEN** a Task with three worker turns is merged
- **THEN** the branch gains one commit

### Requirement: Pinned Board
Integration SHALL capture the target branch's local Board, or the tested target's without one, and refuse a diverged Board. Checks and evidence use this pin. The candidate leaves the branch's Board file as the target has it. Later Board edits alone neither invalidate Ready nor trigger a rebuild.

#### Scenario: Edit after Ready
- **WHEN** the coordinator adds a feature after checks finish and the target stays put
- **THEN** Merge keeps the results for the checked Board and the newer edit stays local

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

## REMOVED Requirements

### Requirement: Commit subjects
**Reason**: Titles with Task numbers and a second merge commit are internal wording in the person's history.
**Migration**: "Commit message of a Task" and "Candidate record". Trailers in older commits stay readable.
