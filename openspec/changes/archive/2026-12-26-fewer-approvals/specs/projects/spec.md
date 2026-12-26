# Spec Delta

## MODIFIED Requirements

### Requirement: Local project settings
The server SHALL let the person read and export project settings as JSON and edit instructions and decisions independently as Markdown. Both texts SHALL start empty and persist locally across restarts. Worker autonomy SHALL start as Autonomous in a new project. A project that already has a setting keeps it.

#### Scenario: Partial update
- **WHEN** the person changes decisions alone and restarts the server
- **THEN** the new decisions and the previous instructions and autonomy setting are returned

#### Scenario: Project from before
- **WHEN** a project was registered while Ask was the default
- **THEN** it stays Ask
