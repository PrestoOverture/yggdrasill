# Spec Delta

## ADDED Requirements

### Requirement: Coordinator's reply on the Board
After the person sent a message from the Board, the Board SHALL show the beginning of the coordinator's latest reply at the composer, with a way to the whole text in the conversation. Opening the conversation or sending the next message clears it.

#### Scenario: Reply without a Task
- **WHEN** the coordinator answers a message from the Board with text only
- **THEN** the person can read its beginning without leaving the Board

### Requirement: Running and Ready Tasks on the Board
A running Task on the Board SHALL say what its worker does now. A Ready card SHALL show the subject of its commit.

#### Scenario: Ready card
- **WHEN** a Task is Ready on the Board
- **THEN** its card shows the commit subject and Merge still takes one click
