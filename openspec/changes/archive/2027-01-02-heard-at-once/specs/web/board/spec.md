## ADDED Requirements

### Requirement: Entries of Tasks on the Board
The Board's entries of running and merged Tasks SHALL name only the Task's own features, not others whose files it touched.

#### Scenario: Files shared by all features
- **WHEN** four merged Tasks changed the same script
- **THEN** no entry lists the other three features
