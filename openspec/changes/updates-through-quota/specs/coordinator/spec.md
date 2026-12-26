## ADDED Requirements

### Requirement: Updates of a failed turn
Task signals, upkeep and finished acceptance base checks that a turn had taken when it ended in an error SHALL wait again as one update, with at most the newest 12 Task signals. Such an update starts the coordinator by itself only when a quota error reaches its known reset time. Otherwise it is delivered with the next start or new Task work. When it is delivered again, its text says that part of it may already be done.

#### Scenario: Limit during an update
- **WHEN** a turn that took a Task update ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator starts once and receives the update once

#### Scenario: No known reset
- **WHEN** a turn that took a Task update ends in an error without a reset time and the server restarts
- **THEN** the update waits and is delivered after the person starts the coordinator

## MODIFIED Requirements

### Requirement: End of a quota error
A coordinator's quota error with a known reset time SHALL last until that time, also across a restart. Then the coordinator counts as not running, and Task work that is queued or waits after a failed turn can start it as after a restart. Without a known time it lasts until the coordinator starts, another choice is made or the server restarts.

#### Scenario: Limit resets
- **WHEN** the reset time of a quota error passes while a Task update is queued
- **THEN** the error ends and the coordinator starts once with that update

#### Scenario: Still limited
- **WHEN** the server restarts before the known reset time
- **THEN** the conversation still reports the quota error

#### Scenario: Limited again
- **WHEN** the start at the reset time ends in another usage limit with a later reset time
- **THEN** the same work waits for that time, without a start in between
