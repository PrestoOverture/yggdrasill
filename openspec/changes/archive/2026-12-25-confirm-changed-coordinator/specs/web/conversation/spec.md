# Spec Delta

## ADDED Requirements

### Requirement: Confirm and send
When a message is refused because the coordinator's configuration changed, the composer SHALL keep the draft and its anchors, say that the profile changed since this project last used it, and offer "Confirm and send" and the agent settings. Confirming selects the same coordinator again and sends the message once. A failure keeps the draft and shows the reason.

#### Scenario: Edited endpoint
- **WHEN** the person sends a message after the coordinator's profile got another endpoint and clicks "Confirm and send"
- **THEN** the message is sent once, and the coordinator starts with the new configuration

#### Scenario: Not now
- **WHEN** the person edits the draft instead of confirming
- **THEN** nothing is confirmed, and the next send is refused in the same way

### Requirement: Confirming an answer or redirect
When an answer to the coordinator's question, a Task confirmation or a redirect to the coordinator is refused because its configuration changed, the card SHALL keep what the person entered or chose, say why, and offer to confirm and send it. Confirming sends it once.

#### Scenario: Answer after an edited profile
- **WHEN** the person answers the coordinator's question after the profile changed and confirms
- **THEN** the answer is sent once and the question closes

### Requirement: Confirming from the error notice
When the coordinator isn't running because its configuration changed, the coordinator notice SHALL say so and offer "Confirm and start" in place of "Try again" while messages wait. While a refused draft offers "Confirm and send", the notice shows only the count, without a button of its own.

#### Scenario: Changed while messages wait
- **WHEN** a message waits and the profile changes before the coordinator starts
- **THEN** one click confirms the coordinator and delivers the message once
