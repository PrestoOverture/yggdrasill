# Spec Delta

## ADDED Requirements

### Requirement: Messages before the first turn
A worker's first prompt SHALL contain the brief and every message waiting for the Task, in order, and state that the messages override the brief where they differ. In later turns all waiting messages SHALL also arrive together, answers to the worker's questions first, with their sender and time.

#### Scenario: Change of mind before the start
- **WHEN** a Task waits for another and gets a message that changes a requirement
- **THEN** its worker starts with the brief and the change, and builds the changed version first

#### Scenario: Restart
- **WHEN** the server stops after the prompt was accepted
- **THEN** none of its messages is delivered again
