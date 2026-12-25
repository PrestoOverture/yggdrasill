# Spec Delta

## ADDED Requirements

### Requirement: Waiting messages
The conversation SHALL report how many of the person's messages to the coordinator are queued and not yet delivered, including after a restart. Wakes and messages to Tasks don't count. When startup or a turn fails, the conversation keeps the reason as a short message without secrets, and the waiting messages stay queued.

#### Scenario: Refused model
- **WHEN** the coordinator's agent refuses the selected model while a message waits
- **THEN** the conversation reports the error, its reason and one waiting message

### Requirement: Starting again
The person SHALL be able to start a coordinator that isn't running without sending a new message. The start delivers every waiting message once and passes the same provider check as a message. The server refuses it when nothing waits or the coordinator is already starting or active.

#### Scenario: Corrected model
- **WHEN** the person selects a working model after a failed start and starts the coordinator again
- **THEN** the message that was waiting is answered once and none is left waiting

#### Scenario: Two clicks
- **WHEN** two start requests arrive together
- **THEN** one session starts
