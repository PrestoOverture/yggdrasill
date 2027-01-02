## MODIFIED Requirements

### Requirement: Building on unmerged work
A Task SHALL build on an unmerged prerequisite only when that one is Ready with a clean confined check, an approved review and, if attached, passed acceptance, and has no waiting message, running host check or open decision. The worker then starts on exactly that candidate.

#### Scenario: No checks configured
- **WHEN** the prerequisite is Ready with unavailable checks
- **THEN** its dependent waits for the Merge

#### Scenario: Skips known from the target
- **WHEN** the prerequisite is Ready and skips only what the target skips
- **THEN** its dependent starts

#### Scenario: Message to the prerequisite
- **WHEN** a message waits for a Ready prerequisite
- **THEN** nothing new starts on it
