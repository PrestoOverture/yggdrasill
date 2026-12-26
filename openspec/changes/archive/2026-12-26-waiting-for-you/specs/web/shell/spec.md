# Spec Delta

## ADDED Requirements

### Requirement: Waiting count in the tab
The browser tab's title SHALL start with the number of things that wait for the person across all projects, and show no number at zero or while the number is unknown.

#### Scenario: Working elsewhere
- **WHEN** two approvals and one Ready Task wait while the person is in another tab
- **THEN** the title reads "(3) Yggdrasill"

### Requirement: Waiting projects
The project list and its icon rail SHALL mark every project that has something waiting, with the number and an accessible name that says what it means.

#### Scenario: Second project open
- **WHEN** the person looks at project B while project A waits for an approval
- **THEN** project A's entry shows the mark

### Requirement: Notifications
When the person has turned notifications on and the page is hidden, a new waiting item SHALL bring one system notification that names the project and the kind of item, without commands or message text. Clicking it opens that project. Several items within a few seconds share one, and several open tabs show it once.

#### Scenario: Hidden page
- **WHEN** a worker asks for an approval while the page is hidden
- **THEN** one notification appears, and none appears while the page is visible
