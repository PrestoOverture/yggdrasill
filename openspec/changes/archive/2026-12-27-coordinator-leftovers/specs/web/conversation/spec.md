## ADDED Requirements

### Requirement: Stopped messages and failure lines
The conversation SHALL say under a stopped message that it won't be answered. It shows a coordinator message marked as a failure as a muted error line, without the look or actions of a reply.

#### Scenario: Message after Stop
- **WHEN** the person stops the turn that was answering a message
- **THEN** that message says that it was stopped and won't be answered

#### Scenario: Failed turn
- **WHEN** a turn fails and its last message is the error text
- **THEN** the transcript shows one muted error line and no reply

### Requirement: Focus after coordinator actions
After Stop and after a start or confirmation from a notice, the keyboard focus SHALL be in the composer. The second click of a double click on such a button SHALL do nothing.

#### Scenario: Typing after Stop
- **WHEN** the person clicks Stop and types
- **THEN** the text goes into the composer

#### Scenario: Double click on a notice button
- **WHEN** the person double clicks "Start now" and the notice disappears after the first click
- **THEN** one start is sent and nothing under the pointer is clicked
