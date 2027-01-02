## ADDED Requirements

### Requirement: Messages in a row
Messages of the person that wait when a turn begins SHALL go into that turn together, in order, each once, so that the coordinator plans them as a whole. Stop, an error and a restart treat all messages of such a turn alike. Questions' answers and messages to Tasks keep their own way.

#### Scenario: Four wishes in half a minute
- **WHEN** the person sends three more messages while the coordinator handles the first one
- **THEN** the next turn holds all three, and their Tasks are created in it

### Requirement: What a new Task does
The result of creating or changing a Task SHALL tell the coordinator whether it runs, is queued for a free place or waits for another Task. Messages to the person follow it.

#### Scenario: Two places, three Tasks
- **WHEN** the coordinator creates a third Task while two run
- **THEN** it learns that the third one is queued, and doesn't call it running

### Requirement: Confirmed once
A Merge that the coordinator has already confirmed SHALL NOT be confirmed in a later message. A turn after a Merge without anything new for the person ends without a message.

#### Scenario: Reply that covered the Merge
- **WHEN** the coordinator's reply to a message mentions that #3 is merged, and its turn for that Merge follows
- **THEN** the second turn updates the Board and sends no second confirmation

### Requirement: Stop covers what waits
After Stop the coordinator SHALL NOT start because of messages, reviews or updates that were already waiting. They go along with its next start, which a new message, the person's start or something that happens after the Stop causes. Waiting messages say that they go along with the next one.

#### Scenario: Two messages and Stop
- **WHEN** the person sends two messages two seconds apart and presses Stop while the first is being handled
- **THEN** the first is marked as stopped, the second as waiting for the next message, and nothing starts

### Requirement: Stopped messages stay unanswered
The next briefing SHALL tell the coordinator which messages the person stopped and not to answer or carry them out unless a later message asks for it. It also names the reviews that go on right after the turn, so that the coordinator doesn't promise to wait with them.

#### Scenario: Next message after Stop
- **WHEN** the person stopped "how many tests are there?" and later asks something else
- **THEN** the reply answers only the later message

### Requirement: No empty messages
A reply without visible text SHALL NOT appear in the conversation.

#### Scenario: Quiet update
- **WHEN** a turn after a Merge only updates the Board
- **THEN** the conversation shows no message of it
## MODIFIED Requirements

### Requirement: Stopped messages are marked
When Stop ends a turn, the conversation SHALL mark the person's messages that the turn covered as stopped. Messages queued for a later turn are not marked as stopped; they are marked as waiting for the next one. Either mark stays across a restart, and a message that is delivered loses it.

#### Scenario: Two messages
- **WHEN** the person stops the turn for one message while a second one is queued
- **THEN** only the first message is marked as stopped, and the second as waiting until it is delivered
