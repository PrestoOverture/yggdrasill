## ADDED Requirements

### Requirement: Focus in dialogs
While a dialog is open, Tab and Shift+Tab SHALL move the focus only inside it. When it closes, the focus returns to the element that opened it, if that still exists.

#### Scenario: Tab at the last control
- **WHEN** the focus is on the last control of the settings and the person presses Tab
- **THEN** the first control of the settings gets the focus

### Requirement: Header before the data
Before a project's data has arrived, the header SHALL NOT claim that the project has no coordinator.

#### Scenario: Reload
- **WHEN** the person reloads the page of a project with a coordinator
- **THEN** "No coordinator" never appears
