# Spec Delta

## ADDED Requirements

### Requirement: Unread replies
In Board mode the Conversation switch SHALL show a mark when the coordinator has replied since this browser last showed the project's conversation. The mark has an accessible name. It isn't part of the count of things that wait for the person.

#### Scenario: Reply while on the Board
- **WHEN** the coordinator replies while the person is on the Board
- **THEN** the switch is marked until the person opens the conversation

### Requirement: Coordinator activity in the header
While the coordinator is starting or working, the header pill SHALL say so in words in both modes.

#### Scenario: Thinking
- **WHEN** the coordinator works on a message and the person is on the Board
- **THEN** the pill reads that it is thinking

## MODIFIED Requirements

### Requirement: Sidebar Task groups
The sidebar SHALL group the selected project's Tasks into Needs you (approvals, questions, failed, interrupted, and blocked dependencies), Working (merging, reviewing and working), Up next (queued Tasks and those that wait for another Task), and Ready, plus collapsed Done (merged, cancelled) and Discarded sections. Empty groups aren't shown. Clicking any Task SHALL open its Task panel and highlight the row.

#### Scenario: Clicking a Task in the sidebar
- **WHEN** the person clicks a Task row in the sidebar
- **THEN** the right panel opens to that Task's Thread tab and highlights the row as selected

#### Scenario: Chain of Tasks
- **WHEN** one Task is Ready and two wait for it to merge
- **THEN** the two are under Up next and nothing is counted as working
