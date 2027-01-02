## ADDED Requirements

### Requirement: Queued message
A message that waits behind a running turn SHALL say that the coordinator gets to it soon. The line goes away when the message is delivered.

#### Scenario: Second wish
- **WHEN** the person writes while the coordinator works
- **THEN** the message says that it is queued, and not that it waits for the end of the turn

## MODIFIED Requirements

### Requirement: Collapsed resolved questions
Resolved or cancelled questions SHALL collapse in the transcript to a muted Q/A entry with the origin, the question's first line and the answer or status, absorbing the linked answer message so it is not shown twice. A click shows the whole question in its own formatting.

#### Scenario: Answering a question card
- **WHEN** a pending question is answered
- **THEN** it disappears from the pending-decisions tray and appears in the transcript as one muted Q/A entry

#### Scenario: Long proposal
- **WHEN** the answered card held a plan of twenty lines
- **THEN** the transcript shows its first line and the answer, and the plan only after a click
