## MODIFIED Requirements

### Requirement: Sidebar Task groups
The sidebar SHALL group the selected project's Tasks into Needs you (approvals, questions, and failed, interrupted or blocked Tasks the coordinator isn't handling), Working (merging, reviewing, working, and those the coordinator handles), Up next (queued Tasks and those that wait for another Task), and Ready, plus collapsed Done (merged) and Closed (cancelled, discarded). Empty groups aren't shown. A Task whose worker runs shows what it does. Clicking any Task SHALL open its Task panel and highlight the row.

#### Scenario: Clicking a Task in the sidebar
- **WHEN** the person clicks a Task row in the sidebar
- **THEN** the right panel opens to that Task's Thread tab and highlights the row as selected

#### Scenario: Chain of Tasks
- **WHEN** one Task is Ready and two wait for it to merge
- **THEN** the two are under Up next and nothing is counted as working

#### Scenario: Two cancelled, none merged
- **WHEN** the coordinator cancelled two Tasks and nothing has merged
- **THEN** no group says that anything is done

#### Scenario: Coordinator repairs
- **WHEN** a Task's checks couldn't run and the coordinator handles it
- **THEN** it stays under Working, says so, and offers no Continue

## ADDED Requirements

### Requirement: Adding a folder that doesn't exist yet
When the entered path doesn't exist but its parent folder does, the dialog SHALL offer to create the folder and its repository instead of only refusing it.

#### Scenario: New folder
- **WHEN** the person enters a new path inside an existing folder and confirms the offer
- **THEN** the project opens without a step outside the app
