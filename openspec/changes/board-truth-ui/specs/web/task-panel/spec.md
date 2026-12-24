# Spec Delta

## ADDED Requirements

### Requirement: Older binding on a candidate
When the server reports that a Ready candidate was checked with an older binding, the Ready card and the Task panel's check evidence SHALL say "Checked with frozen binding (rev N)". The note does not block Merge or ask for confirmation.

#### Scenario: Ready Task with an older binding
- **WHEN** a Task is Ready with a candidate checked against the binding of revision 4
- **THEN** its card and panel show the note and Merge works as before
