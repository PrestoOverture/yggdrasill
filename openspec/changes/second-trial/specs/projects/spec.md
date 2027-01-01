# Spec Delta

## ADDED Requirements

### Requirement: Identity of the first commit
The empty first commit that the server creates with the person's consent SHALL carry the person's Git identity for that folder. Without one it uses Yggdrasill's own.

#### Scenario: Configured name
- **WHEN** the person has a Git name and email and consents to a first commit
- **THEN** the commit names them as author and committer
