# Spec Delta

## ADDED Requirements

### Requirement: Questions always as cards
The server SHALL direct the coordinator to put every decision it waits for into a question card, including the first alignment on a new request. The card holds the recommended plan in a few lines and what a short "yes" starts. Details can stand in the reply.

#### Scenario: First request on an empty project
- **WHEN** the person asks for a new app and the coordinator needs a go-ahead
- **THEN** the project counts one open question, and answering "可以" on the card starts the work

### Requirement: Only agreed work
The server SHALL direct the coordinator to start only Tasks that the person asked for or agreed to. Tests that the Board can't match stay unbound or are bound differently. Changing the project's code or tests for the Board's sake needs the person's agreement.

#### Scenario: Unmatched tests after a Merge
- **WHEN** some results of a merged Task match no sample
- **THEN** the guidance is to adjust the Board or leave them unbound, not to start a Task

### Requirement: Few Tasks for small requests
The server SHALL direct the coordinator to make small requests that touch the same files one Task, and to run independent ones in parallel. A Task waits for another only if it can't be built without the other's result.

#### Scenario: Three small changes in one screen
- **WHEN** the person sends three small requests for the same page
- **THEN** the guidance is one Task that covers them, not a chain with a Merge after each

### Requirement: Widening the test command
The server SHALL direct the coordinator to add tests to the Board's test command only after they passed on the target branch, because the command gates every open Task.

#### Scenario: Broken test file
- **WHEN** a test file that isn't part of the command yet can't load
- **THEN** the guidance is to leave it out until a Task has repaired it
