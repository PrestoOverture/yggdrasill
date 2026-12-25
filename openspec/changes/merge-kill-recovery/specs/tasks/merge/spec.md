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
