# Spec Delta

## ADDED Requirements

### Requirement: Note before Merge in the Merge tab
The Merge tab SHALL show the coordinator's note above the Merge button.

#### Scenario: Backup
- **WHEN** a Ready Task carries a note to back up a file
- **THEN** the Merge tab shows it

## MODIFIED Requirements

### Requirement: Task Diff tab
The Diff tab SHALL list the changed files with their added and removed lines, and show each file's patch in its own section with distinct styling for hunks, additions, deletions and context. Clicking a file goes to its section. Lock files and the Board file come last and start folded. Long lines wrap. The panel can be widened for reading. Without a patch it shows an empty notice.

#### Scenario: Task with no diff yet
- **WHEN** the person opens the Diff tab on a queued or newly started Task that has no patch yet
- **THEN** the Diff tab displays an empty-diff notice

#### Scenario: Small change with a large lock file
- **WHEN** a Task changes three lines of code and 400 lines of a lock file
- **THEN** the code is visible first and the lock file is one folded line with its counts
