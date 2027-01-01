# Spec Delta

## ADDED Requirements

### Requirement: Repository without commits
The Board of a repository without commits SHALL load as a project that has no Board yet, not as an error.

#### Scenario: New repository
- **WHEN** the person opens the Board of a project whose branch has no commit
- **THEN** the server answers that there is no Board yet
