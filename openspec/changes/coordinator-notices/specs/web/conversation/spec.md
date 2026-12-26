## ADDED Requirements

### Requirement: Named changes before confirming
Wherever the app offers to confirm a changed coordinator, it SHALL say what changed in plain words, with variable names but no values. It shows up to three changes and then how many more there are. Without a list it says only that the profile changed. While a confirmation is needed, the conversation SHALL NOT say that the next message starts the coordinator.

#### Scenario: Two changes
- **WHEN** a message is refused after the service address and a key changed
- **THEN** the notice names both next to "Confirm and send"

## MODIFIED Requirements

### Requirement: Coordinator quota error banner
When the coordinator fails due to a quota limit, the conversation SHALL display an alert banner with localized guidance to switch models and a button that opens Settings → Profiles. The banner says when the limit resets, or else since when it was reached. It goes away by itself when the server ends the error.

#### Scenario: Coordinator hits a quota error
- **WHEN** the coordinator ends in a quota error
- **THEN** the conversation shows an alert banner with the localized model-change hint and a button that opens Settings → Profiles

#### Scenario: Reset time passes
- **WHEN** the shown reset time passes while the conversation is open
- **THEN** the banner disappears without a reload
