## MODIFIED Requirements

### Requirement: Coordinator quota error banner
When the coordinator fails due to a quota limit, the conversation SHALL display an alert banner with localized guidance to choose another agent or model and a button that opens the project's settings under Agents, where that is done. The banner says when the limit resets, or else since when it was reached. It goes away by itself when the server ends the error.

#### Scenario: Coordinator hits a quota error
- **WHEN** the coordinator ends in a quota error
- **THEN** the conversation shows an alert banner with that hint and a button that opens Settings → Agents for this project

#### Scenario: Reset time passes
- **WHEN** the shown reset time passes while the conversation is open
- **THEN** the banner disappears without a reload
