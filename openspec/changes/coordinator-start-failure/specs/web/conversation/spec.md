# Spec Delta

## MODIFIED Requirements

### Requirement: Inactive coordinator status note
When a configured coordinator is closed or interrupted, the conversation SHALL show a status note explaining that the next message starts it. When a message is already waiting, the note says so instead and offers to start the coordinator now.

#### Scenario: Coordinator is closed after restart
- **WHEN** the person opens a project whose configured coordinator is closed or interrupted
- **THEN** the conversation displays a status note explaining that sending a message will start the coordinator

#### Scenario: Message already waiting
- **WHEN** the person corrects the coordinator's model after a failed start
- **THEN** the note says that a message is waiting, and one click starts the coordinator with it

## ADDED Requirements

### Requirement: Coordinator error notice
When the coordinator is in an error other than a quota error, the conversation SHALL show a notice that it isn't running, with the server's reason, how many messages wait, and a button that opens the agent settings. While messages wait, it and the quota banner also offer "Try again". The button is disabled while the start runs, and a refusal is shown in the notice.

#### Scenario: Unknown model
- **WHEN** a message can't be delivered because the agent refuses the model
- **THEN** the conversation says that the coordinator isn't running and why, and that the message is waiting

#### Scenario: Try again
- **WHEN** the person clicks "Try again" twice quickly
- **THEN** one start request is sent, and the notice goes away once the coordinator runs
