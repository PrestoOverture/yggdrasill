## ADDED Requirements

### Requirement: Another choice during a quota error
When the person's changed choice replaces a coordinator with a quota error, the new one SHALL count as not running, and Task work that waits or arrives later can start it without a message, also across a restart. The person's messages don't start it but are delivered with such a start. A choice that is refused or not yet confirmed changes nothing.

#### Scenario: Update waits
- **WHEN** a Task update waits after a usage limit and the person chooses another model
- **THEN** the new coordinator starts once and receives the update once

#### Scenario: Nothing waits
- **WHEN** the person chooses another model during a quota error while no Task work waits
- **THEN** no session starts until Task work, a message or the person's start needs it

## MODIFIED Requirements

### Requirement: Starting a coordinator
The server SHALL wait for a person message or the person's start after a changed selection, including across restart, unless the selection replaces a coordinator with a quota error. It SHALL refuse a coordinator message without a configured choice and a switch while busy. A fresh session MUST support HTTP or stdio MCP and verify its required mode before briefing. The profile mode takes precedence over Claude's default and Codex's read-only mode. Other agents need an explicit mode.

#### Scenario: Missing capability
- **WHEN** the new coordinator supports neither MCP transport
- **THEN** startup fails before the briefing

### Requirement: Updates of a failed turn
Task signals, upkeep and finished acceptance base checks that a turn had taken when it ended in an error SHALL wait again as one update, with at most the newest 12 Task signals. Such an update starts the coordinator by itself only when a quota error reaches its known reset time or another choice replaces the coordinator that had it. Otherwise it is delivered with the next start or new Task work. When it is delivered again, its text says that part of it may already be done.

#### Scenario: Limit during an update
- **WHEN** a turn that took a Task update ends in a usage limit with a reset time, and that time passes
- **THEN** the coordinator starts once and receives the update once

#### Scenario: No known reset
- **WHEN** a turn that took a Task update ends in an error without a reset time and the server restarts
- **THEN** the update waits and is delivered after the person starts the coordinator
