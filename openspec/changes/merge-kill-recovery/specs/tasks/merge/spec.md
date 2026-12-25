# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Safe reversal
For a recorded checkout update without a committed advance the server SHALL reverse only under the original branch and tested target lock, with affected index and working files matching the candidate including deletions and no untracked or ignored obstruction. After a refusal, a new Merge click also accepts affected paths that are back as the branch has them. It preserves unrelated edits. Unsafe or unverifiable reversal leaves the checkout for inspection with a recovery refusal.

#### Scenario: Edit after crash
- **WHEN** a person changes an affected file before restart
- **THEN** recovery refuses to overwrite that edit
