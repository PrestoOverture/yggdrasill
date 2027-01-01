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
