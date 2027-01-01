## ADDED Requirements

### Requirement: Waiting for another Task
A Task that waits for another SHALL say in the interface's language what it waits for: that the other is Ready, that it has merged, or that it changed and is checked again. A full line says so.

#### Scenario: Chinese interface
- **WHEN** #2 waits for #1 to be ready and the interface is Chinese
- **THEN** the sidebar, the row and the panel say so in Chinese

### Requirement: Merging a line from the conversation
Where a Ready Task offers Merge, a Task on top of others SHALL show "On top of #n" and "Merge #n first", and for a line that can be merged at once a button naming the first and last Task. Before the click the person can see every Task, commit subject and note it covers. If the line stops, the notice says what has merged.

#### Scenario: Morning after
- **WHEN** #2 to #5 are cleanly Ready in a line
- **THEN** one click on "Merge #2 to #5" merges all four

#### Scenario: Lower Task changes while the list is open
- **WHEN** #3 gets a message before the click
- **THEN** the button goes away and the click merges nothing
