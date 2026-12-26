## ADDED Requirements

### Requirement: Stopped messages are marked
When Stop ends a turn, the conversation SHALL mark the person's messages that the turn covered as stopped, also after a restart. Messages queued for a later turn are not marked. A message that is delivered again loses the mark.

#### Scenario: Two messages
- **WHEN** the person stops the turn for one message while a second one is queued
- **THEN** only the first message is marked as stopped

### Requirement: Failure text is not a reply
When a turn ends in an error and the agent's last message of that turn is the error text, the conversation SHALL mark that message as a failure. A partial answer before the error is not marked.

#### Scenario: Error sent as a reply
- **WHEN** the agent sends "API Error: 400 rejected" as its reply and the turn fails with that error
- **THEN** the message is marked as a failure

#### Scenario: Half an answer
- **WHEN** the agent writes part of an answer and the turn then fails with another text
- **THEN** the partial answer stays a reply

### Requirement: Waiting messages once in a briefing
A briefing SHALL contain each unanswered message that it delivers in full only once. The recent conversation turns leave those messages out.

#### Scenario: One waiting message
- **WHEN** a coordinator starts with one unanswered message
- **THEN** the briefing contains the text of that message once
