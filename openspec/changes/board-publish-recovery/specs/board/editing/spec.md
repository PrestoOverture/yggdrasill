# Spec Delta

## ADDED Requirements

### Requirement: Interrupted publication
After a restart the server SHALL finish or reverse an explicit publication that was cut short, before it accepts new Board edits or Merges for that project. If the branch advanced, the publication counts as done once. Otherwise the checkout returns to its previous state and the edits stay pending. Unrelated local changes are preserved.

#### Scenario: Stopped before the branch moved
- **WHEN** the server is killed after updating the checkout and before advancing the branch, and then restarts
- **THEN** the index and the Board file match the branch and the Board edits are still pending

#### Scenario: Stopped after the branch moved
- **WHEN** the server is killed right after advancing the branch and then restarts
- **THEN** the Board reads as published with one publication commit

### Requirement: Unsafe publication recovery
When the interrupted update is still in the checkout, and local changes since then overlap the Board file or the branch has moved elsewhere, recovery SHALL leave the checkout as it is. The next publication attempt is refused with the path in the way and what to do. The same applies while a Git lock left by the interruption prevents recovery.

#### Scenario: Edit before restart
- **WHEN** a person edits the Board file after the server was killed and before it restarts
- **THEN** their edit is intact and publishing names the Board file as needing review

#### Scenario: Git stopped as well
- **WHEN** the server and its Git commands are killed together and Git leaves its lock files behind
- **THEN** publishing asks the person to delete the lock files, and once they are gone the next attempt recovers or names the Board file
