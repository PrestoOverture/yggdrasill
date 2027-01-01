# Spec Delta

## ADDED Requirements

### Requirement: Newest message in view
When the person sends a message, or a message arrives while they are at the end of the conversation, the newest message SHALL be in view. If they have scrolled up, the conversation SHALL stay where it is. The bars at the bottom SHALL NOT cover any part of the conversation, also when they grow.

#### Scenario: Reply and Ready bar arrive together
- **WHEN** the person is at the end, and a reply and a Ready Task arrive
- **THEN** the whole reply can be read above the bar

#### Scenario: Reading further up
- **WHEN** the person has scrolled up and a reply arrives
- **THEN** the text they read doesn't move

### Requirement: Activity in the Task row
The row of a running Task SHALL say in one short text what its worker does now, next to the elapsed time.

#### Scenario: Worker runs a command
- **WHEN** the worker runs commands
- **THEN** the row says so in the interface language, without showing the command

### Requirement: Commit subject before a one-click Merge
Where a Ready Task can be merged with one click, the subject of its commit SHALL be readable next to the button, with a way to its edit. It SHALL NOT add a click to the Merge.

#### Scenario: Merging from the list
- **WHEN** a Task is Ready in the conversation's list
- **THEN** its commit subject is shown there and Merge still takes one click
