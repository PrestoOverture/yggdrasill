## ADDED Requirements

### Requirement: Names and reasons in the coordinator pill
The coordinator status pill SHALL show a model's display name whenever this browser has seen it for that profile and model, also before a check has finished after a reload. In an error its tooltip gives the same reason as the notice in the conversation.

#### Scenario: Reload
- **WHEN** the person reloads a page whose header showed "Opus 5.6"
- **THEN** the header shows "Opus 5.6" and never the raw model ID

#### Scenario: Profile changed after an error
- **WHEN** a turn failed and the coordinator's profile has changed since
- **THEN** the tooltip and the notice both say that the profile changed
