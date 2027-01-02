## ADDED Requirements

### Requirement: First version without dead ends
When the coordinator splits a wish into phases, each Task's brief SHALL ask that nothing the person can click leads nowhere: what a later phase brings is left out or says so. The coordinator tells the person what the phase leaves out.

#### Scenario: Blog in two phases
- **WHEN** the first phase brings sign in and articles but no settings page
- **THEN** its navigation has no link to settings, and signing out works if signing in does
