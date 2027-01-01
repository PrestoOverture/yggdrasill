## ADDED Requirements

### Requirement: Results in the person's terms
Messages to the person SHALL say what they can now do and what happens next. They name functions, Board ids, environment variables or report files only when the person asked about the code.

#### Scenario: Ready Task in a small tool
- **WHEN** a Task that added three functions is Ready
- **THEN** the message says what the tool can do now and how to try it, without the functions' names

### Requirement: A question is written once
When the coordinator asks with a question card, the card SHALL hold the whole proposal, and no message repeats or extends it.

#### Scenario: Plan with three options
- **WHEN** the coordinator proposes three ways to go on
- **THEN** they are in the card, and the conversation has no second copy
