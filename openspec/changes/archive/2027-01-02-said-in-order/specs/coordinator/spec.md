## ADDED Requirements

### Requirement: Reply after messages came in
What the coordinator writes after it took in a message of the person during its turn SHALL stand below that message, as a message of its own.

#### Scenario: Third wish during the turn
- **WHEN** the coordinator has written a first sentence, takes in the person's third message and then answers all three
- **THEN** the answer stands below the third message, and the first sentence stays where it was

### Requirement: Answer that accepts the recommendation
A question SHALL be able to carry one short answer, in the person's language, that accepts its recommendation. Giving it is the same as typing it. The guidance asks for it where one "yes" starts the recommended plan, and not where the person has to choose or fill in something.

#### Scenario: Plan with a recommendation
- **WHEN** the coordinator proposes a plan and recommends option A
- **THEN** the card carries an answer such as "按推荐的做"

### Requirement: Updates make way for the person
When the person writes while the coordinator handles a Task update, the server SHALL tell it with the result of its next tool call to finish the edit it is in and end the turn, without the message itself, which stays data of the next turn. Words that such a turn writes after the person's message SHALL NOT appear in the conversation, except a question card. A review, and an update about a Task that needs help, run to their end.

#### Scenario: Wish after a Merge
- **WHEN** the coordinator binds tests after a Merge and the person writes a new wish
- **THEN** the turn ends after the current edit, the next one starts with the wish, and no older sentence stands below it

#### Scenario: Board edit not finished
- **WHEN** the turn ended before all tests of the Merge were bound
- **THEN** the remaining ones are handed over again in a later update

## MODIFIED Requirements

### Requirement: Messages during a turn
While a turn runs that the person's messages started, a further message or answer to the coordinator SHALL come with the result of the next server tool it calls, in order and once, with the request to say what comes of it. From then on it belongs to that turn. Without another tool call it waits for the next turn. So does one that together with the result is so long that an agent might cut it or put it into a file, or that the agent no longer awaits. Reviews and Task updates take in no messages.

#### Scenario: Second wish after ten seconds
- **WHEN** the person sends a second wish while the coordinator reads the project for the first
- **THEN** the coordinator learns of it in the same turn and plans both together

#### Scenario: Long result
- **WHEN** the next tool result has nine kilobytes
- **THEN** it comes alone, and the message comes with a later result or gets the next turn

#### Scenario: Stop after the handover
- **WHEN** the person presses Stop after the second message was handed over
- **THEN** both messages are marked as stopped
