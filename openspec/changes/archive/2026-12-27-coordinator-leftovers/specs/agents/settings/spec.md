## ADDED Requirements

### Requirement: Readable failure reason
The reason that the conversation gives for a failed turn SHALL leave out the server's own prefix, a leading "Internal error" and trailing JSON data, unless nothing else is left. The session's History keeps the full redacted text.

#### Scenario: Provider error with data
- **WHEN** a turn fails with "Internal error: API Error: 400 rejected" followed by JSON data
- **THEN** the conversation gives the reason "API Error: 400 rejected"

### Requirement: Clearing a profile's model
An empty model in a profile SHALL mean no model. Saving a custom profile with an empty model removes the earlier one, and the profile uses the agent's default.

#### Scenario: Model removed
- **WHEN** the person empties the model field of a profile that had a model and saves
- **THEN** the profile is saved without a model
