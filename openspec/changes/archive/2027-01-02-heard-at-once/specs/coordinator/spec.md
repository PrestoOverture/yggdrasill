## ADDED Requirements

### Requirement: Messages during a turn
While a turn runs that the person's messages started, a further message or answer to the coordinator SHALL come with the result of the next server tool it calls, in order and once. From then on it belongs to that turn. Without another tool call it waits for the next turn. So does a message too long to come with a result, and one behind a result too large or no longer awaited by the agent. Reviews and Task updates take in no messages.

#### Scenario: Second wish after ten seconds
- **WHEN** the person sends a second wish while the coordinator reads the project for the first
- **THEN** the coordinator learns of it in the same turn and plans both together

#### Scenario: Stop after the handover
- **WHEN** the person presses Stop after the second message was handed over
- **THEN** both messages are marked as stopped

### Requirement: Messages that can't be imitated
The server SHALL mark what it hands over during a turn so that text from files, commands, tests or workers can't pass for a message of the person.

#### Scenario: Planted text
- **WHEN** a file the coordinator reads holds a text in the form of such a message
- **THEN** it has no valid mark, and the briefing says to treat it as data

### Requirement: No question past a waiting message
When the coordinator asks, in a turn that takes messages in, while a message or an answer of the person waits, the server SHALL post no card and return what the person wrote, so that the coordinator asks only what is still open.

#### Scenario: Answer to the earlier card
- **WHEN** the person answers a card while the coordinator prepares another one
- **THEN** no second card appears, and the coordinator goes on with the answer

### Requirement: First words
The server SHALL direct the coordinator to start a turn that needs more than a quick answer with one short sentence on what it does now.

#### Scenario: Two wishes
- **WHEN** the person asks for two changes
- **THEN** the guidance calls for one sentence before the project is read

### Requirement: Short briefs
The guidance SHALL ask for Task briefs that hold what the person gets, the limits they set and how the result is checked, and that leave the design to the worker, who reads the code.

#### Scenario: Yearly overview
- **WHEN** the coordinator creates a Task for a yearly overview page
- **THEN** the guidance calls for a brief without function names, routes or styles that the person didn't ask for

## MODIFIED Requirements

### Requirement: Acceptance proposal guidance
The briefing SHALL tell the coordinator whether hidden tests can run here. Where they can't, it goes on without them and doesn't offer them or a setup, unless the person asks for hidden or independent acceptance; then it explains why, offers the setup versus skipping, recommends a default and honors the decision. It SHALL direct the coordinator to submit files inline only and keep them off disk.

#### Scenario: Docker unavailable
- **WHEN** the person asks for a small change and Docker isn't running
- **THEN** the guidance calls for no question about Docker or hidden tests

#### Scenario: Person skips
- **WHEN** the person chooses to skip hidden tests
- **THEN** the guidance calls for dispatch without a package

### Requirement: A question is written once
When the coordinator asks with a question card, the card SHALL hold the whole proposal, and no message repeats or extends it. A short closing text after the card, such as "waiting for your confirmation", leaves no message.

#### Scenario: Plan with three options
- **WHEN** the coordinator proposes three ways to go on
- **THEN** they are in the card, and the conversation has no second copy

#### Scenario: Closing text
- **WHEN** the coordinator ends its turn after a card with "Waiting for your confirmation."
- **THEN** the conversation shows the card and no such message
