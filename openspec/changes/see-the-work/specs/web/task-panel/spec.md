## MODIFIED Requirements

### Requirement: Task brief and active blockers in Thread
The Thread tab SHALL display the Task brief rendered as Markdown with Copy Markdown, along with any active wait or blocked-prerequisite notice and active conflict-markers summary. Once the worker has started, a long brief is folded to a few lines and the tab opens at the newest step.

#### Scenario: Viewing a blocked Task's brief
- **WHEN** a Task is waiting on a blocked prerequisite
- **THEN** the Thread tab shows the Task brief as Markdown with Copy Markdown alongside the blocked-prerequisite notice

#### Scenario: Looking in while it works
- **WHEN** the person opens a Task that has been running for three minutes
- **THEN** its newest steps are in view without scrolling, and the brief can be unfolded

## ADDED Requirements

### Requirement: Diff while the worker writes
The Diff tab of a running Task SHALL show the files changed so far, say that the worker is still writing, and keep up without losing the place where the person reads.

#### Scenario: Two minutes in
- **WHEN** the worker has written ten files and isn't finished
- **THEN** the tab lists the ten files with their lines and says that this isn't the final state
