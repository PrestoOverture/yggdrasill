# Spec Delta

## MODIFIED Requirements

### Requirement: Unpublished Board edits
If the branch has a Board file and there are unpublished edits, the header SHALL show a quiet badge offering "Commit to <branch>". One click publishes once, and the action is disabled while it runs. A refusal shows the reason and the blocking path and keeps the edits pending. A published Board shows no badge. Without a Board file there is no badge: sharing the Board is an item in a menu that says the Board is only on this computer.

#### Scenario: Double click
- **WHEN** the person double-clicks "Commit to main"
- **THEN** one commit is made and the badge disappears

#### Scenario: Local file in the way
- **WHEN** the tracked Board file has uncommitted local changes
- **THEN** the refusal names that file and the badge stays

#### Scenario: Board never shared
- **WHEN** a new project's Board has edits and the branch has no Board file
- **THEN** the header shows no badge, and the menu offers to share the Board in the repository
