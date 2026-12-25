# Spec Delta

## MODIFIED Requirements

### Requirement: Starting a coordinator
The server SHALL wait for a person message or the person's start after a changed selection, including across restart. It SHALL refuse a coordinator message without a configured choice and a switch while busy. A fresh session MUST support HTTP or stdio MCP and verify its required mode before briefing. The profile mode takes precedence over Claude's default and Codex's read-only mode. Other agents need an explicit mode.

#### Scenario: Missing capability
- **WHEN** the new coordinator supports neither MCP transport
- **THEN** startup fails before the briefing

## ADDED Requirements

### Requirement: Waiting messages
The conversation SHALL report how many of the person's messages to the coordinator are queued and not yet delivered, including after a restart. Wakes and messages to Tasks don't count. When startup or a turn fails, the conversation keeps the reason as a short message without secrets, and the waiting messages stay queued.

#### Scenario: Refused model
- **WHEN** the coordinator's agent refuses the selected model while a message waits
- **THEN** the conversation reports the error, its reason and one waiting message

### Requirement: Messages of a failed turn
Messages that a turn had taken when it ended in an error, including a quota error, SHALL count as waiting again. Messages the person stopped don't. The error text the agent sends as a reply is not an answer. Such a message never starts the coordinator by itself. When the person or other queued work starts it, the message is delivered with it.

#### Scenario: Failed turn
- **WHEN** the agent fails with an error while answering two messages
- **THEN** the conversation reports the error and two waiting messages, and one start delivers both once

#### Scenario: Server restart after a failed turn
- **WHEN** the server restarts after a turn failed and no other message or Task update is queued
- **THEN** the messages still count as waiting and are not sent until the person starts the coordinator or sends another message

### Requirement: Starting again
The person SHALL be able to start a coordinator that isn't running without sending a new message. The start delivers every waiting message once and passes the same provider check as a message. The server refuses it when nothing waits or the coordinator is already starting or active.

#### Scenario: Corrected model
- **WHEN** the person selects a working model after a failed start and starts the coordinator again
- **THEN** the message that was waiting is answered once and none is left waiting

#### Scenario: Two clicks
- **WHEN** two start requests arrive together
- **THEN** one session starts
