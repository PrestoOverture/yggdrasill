# Spec Delta

## ADDED Requirements

### Requirement: Waiting time
An open approval or question and a Ready Task SHALL show how long they have waited once that is at least a minute, in the tray, the Task panel and the Board rail, and keep it current.

#### Scenario: Coming back
- **WHEN** the person returns after 14 minutes and an approval came in one minute after they left
- **THEN** its card says that it has waited 13 minutes

### Requirement: Kept draft
A half-typed message SHALL survive a reload or a closed tab in the same browser, per project, with its Board anchors. Sending or clearing it removes it.

#### Scenario: Reload
- **WHEN** the person types half a message and reloads the page
- **THEN** the text is back in the composer and nothing was sent

## MODIFIED Requirements

### Requirement: Pending decisions tray
Directly above the live bar, the conversation SHALL display a tray with every unresolved approval and question card, oldest first, expanding the oldest and collapsing the rest behind a count toggle. Below them, each Ready Task has one line with its title and Merge button. Clicking a Task origin or title SHALL open that Task, a settled entry leaves, and controls SHALL be disabled while disconnected.

#### Scenario: Multiple pending decisions
- **WHEN** three decisions are pending across Tasks and the coordinator
- **THEN** the tray shows the oldest decision inline and a toggle button indicating two more decisions that expands or collapses the remaining cards

#### Scenario: Ready Task far up
- **WHEN** a Task created long ago becomes Ready
- **THEN** the person can merge it from the tray without scrolling, with the same confirmations as on its row
