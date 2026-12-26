## ADDED Requirements

### Requirement: Known server messages in Chinese
With the Chinese interface, a server message that the web app knows SHALL be shown in Chinese. An unknown message is shown as the server wrote it.

#### Scenario: Missing base commit
- **WHEN** a sample check is refused because the feature has no base commit and the interface is Chinese
- **THEN** the reason is shown in Chinese
