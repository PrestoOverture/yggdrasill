## ADDED Requirements

### Requirement: Thinking or silent
While an agent thinks, the coordinator's bar and the row of a Task SHALL tell recent signs from silence. With a sign in the last moments the text says that it goes on. After a minute without any sign it says for how long nothing came. The last finished step may stand beside it, but its age alone SHALL NOT be the only thing that changes.

#### Scenario: Long thought
- **WHEN** the worker read a file two minutes ago and has sent thoughts since, the last three seconds ago
- **THEN** the row reads as still thinking with recent signs

#### Scenario: Nothing arrives
- **WHEN** no sign of any kind arrived for 80 seconds
- **THEN** the text says that nothing came for 1 minute
