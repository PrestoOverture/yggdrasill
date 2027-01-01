# Spec Delta

## ADDED Requirements

### Requirement: Worker writes the commit message
The server SHALL give the worker a tool to set the subject and body of the Task's commit, and direct it to describe the whole change so far, including the person's later instructions, in the language and style of the repository: its contribution guide, then recent subjects, else English. A later turn replaces the message.

#### Scenario: Instruction in a later turn
- **WHEN** the person adds a requirement with `#n` and the worker finishes another turn
- **THEN** the message covers the change as a whole and not only the last turn
