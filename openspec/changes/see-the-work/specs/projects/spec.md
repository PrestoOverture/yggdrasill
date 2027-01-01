## ADDED Requirements

### Requirement: Folder that doesn't exist yet
When the path names a folder that doesn't exist in a folder that does, the server SHALL say so, and create it with a repository only after the person confirmed. It creates one level and nothing when the path exists as something else.

#### Scenario: New project by path
- **WHEN** the person enters a new name inside an existing folder and confirms
- **THEN** the folder and its repository are created and the project opens

#### Scenario: Parent missing
- **WHEN** the folder above doesn't exist either
- **THEN** nothing is created and the message names the missing folder
