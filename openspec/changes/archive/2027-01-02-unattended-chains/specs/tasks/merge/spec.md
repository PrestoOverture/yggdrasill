## MODIFIED Requirements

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

## ADDED Requirements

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
