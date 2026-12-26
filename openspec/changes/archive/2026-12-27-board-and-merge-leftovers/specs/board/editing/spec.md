## ADDED Requirements

### Requirement: Changes made outside the app
While a browser is connected, the server SHALL notice within a few seconds when the checked-out branch or its tip changed outside the app, and tell connected clients that the Board changed. It starts no process while nothing changes and does not look while no browser is connected.

#### Scenario: Commit in a terminal
- **WHEN** the person commits in a terminal while the Board is open
- **THEN** the open Board receives a notice and shows the state of the new commit without a reload

#### Scenario: Nothing changes
- **WHEN** a browser stays connected and the branch doesn't move
- **THEN** no notice is sent and no Git process is started for this purpose
