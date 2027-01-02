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
